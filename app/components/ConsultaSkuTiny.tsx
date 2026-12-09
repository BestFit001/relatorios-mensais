"use client";
// Mapa Best > Consulta por SKU: a pessoa joga um ou vários SKUs e vê a data da última ENTRADA (lançamento da nota de entrada no Tiny)
// e a data da última SAÍDA (NF-e de venda emitida). O Tiny não filtra notas por produto: lê as notas da mais nova para a mais antiga e procura os SKUs
// nos itens, vários de uma vez. A cada rodada há um limite de chamadas; se não achou, “Procurar mais” continua de onde parou. Só leitura.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { normalizarEan, notaContaEntrada, type LinhaEntrada } from "../../lib/tinyEntradas";
import { casaPorNome, casaPorVinculo, dataBrIso, lerListaSkus, normalizarSkuConsulta, notaGerada, type ProdutoConsulta, type ResultadoEntradaSku, type ResultadoSaidaSku } from "../../lib/tinyConsultaSku";
import { SITUACOES_NOTA } from "../../lib/tinyGca";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const botao = "px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const CHAMADAS_POR_RODADA = 60;   // por tipo de nota (entrada e saída); o Tiny aceita ~30 chamadas por minuto

type Busca = "achou" | "procurando" | "nao_achou" | "esgotou";
interface Linha {
  sku: string; chave: string; produto: ProdutoConsulta | null;
  entrada: ResultadoEntradaSku | null; saida: ResultadoSaidaSku | null; bEntrada: Busca; bSaida: Busca;
}
interface Varredura { offset: number | null; notasLidas: number; chamadas: number }

export default function ConsultaSkuTiny({ chamar, produtos, pronto, nomeConta, pedido }: {
  chamar: (corpo: any) => Promise<any>;
  produtos: { id: string; sku: string; nome: string; gtin?: string | null }[];
  pronto: boolean; nomeConta: string;
  /** vindo do Histórico de entrada: preenche os SKUs e já consulta */
  pedido: { id: number; skus: string } | null;
}) {
  const [texto, setTexto] = useState("");
  const [rigoroso, setRigoroso] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [resumo, setResumo] = useState<{ entrada: Varredura; saida: Varredura } | null>(null);
  const cancelar = useRef(false);
  const linhasRef = useRef<Linha[]>([]);
  const varrE = useRef<Varredura>({ offset: 0, notasLidas: 0, chamadas: 0 });
  const varrS = useRef<Varredura>({ offset: 0, notasLidas: 0, chamadas: 0 });
  const eans = useRef(new Map<string, string>());            // "nota:item" -> EAN do item
  const detalhes = useRef(new Map<string, any>());           // nota -> detalhe lido
  const gtinProduto = useRef(new Map<string, string>());     // id do produto -> EAN
  const atual = (l: Linha[]) => { linhasRef.current = l; setLinhas(l); };

  const porSku = useMemo(() => { const m = new Map<string, ProdutoConsulta>(); for (const p of produtos) { const k = normalizarSkuConsulta(p.sku); if (k && !m.has(k)) m.set(k, p); } return m; }, [produtos]);

  /** uma chamada ao Tiny com o espaçamento do plano e a pausa quando ele pede; devolve null se a pessoa parou */
  const ler = useCallback(async (corpo: any, aviso: string) => {
    for (;;) {
      if (cancelar.current) return null;
      setMsg(aviso); await dormir(2100);
      const r = await chamar(corpo);
      if (r.limite) { for (let s = Number(r.esperarS) || 60; s > 0 && !cancelar.current; s--) { setMsg(`O Tiny pediu uma pausa; retomando em ${s}s`); await dormir(1000); } continue; }
      return r;
    }
  }, [chamar]);

  const mexer = (chave: string, mudanca: Partial<Linha>) => atual(linhasRef.current.map((l) => (l.chave === chave ? { ...l, ...mudanca } : l)));

  async function varrerEntradas() {
    const v = varrE.current; let chamadas = 0;
    const pendentes = () => linhasRef.current.filter((l) => l.produto && !l.entrada && l.bEntrada !== "esgotou");
    // EAN dos produtos pendentes (o cadastro guardado no app pode não ter)
    for (const l of pendentes()) {
      const p = l.produto!;
      if (normalizarEan(p.gtin) || gtinProduto.current.has(p.id)) continue;
      const r = await ler({ acao: "produto_gtin", id: p.id }, `Lendo o EAN de ${p.sku}…`); if (!r) return;
      chamadas++; gtinProduto.current.set(p.id, String(r.gtin || ""));
    }
    const eanDe = (p: ProdutoConsulta) => normalizarEan(p.gtin) || normalizarEan(gtinProduto.current.get(p.id));
    while (v.offset !== null && pendentes().length && !cancelar.current && chamadas < CHAMADAS_POR_RODADA) {
      const pg = await ler({ acao: "notas_pagina", tipo: "E", offset: v.offset, limite: 100 }, `Notas de entrada: lidas ${v.notasLidas}… (${pendentes().length} SKU(s) ainda sem entrada)`); if (!pg) return;
      chamadas++; v.chamadas++;
      for (const nota of pg.notas as any[]) {
        if (!pendentes().length || cancelar.current) break;
        v.notasLidas++;
        if (!notaContaEntrada(nota) || nota.devolucao) continue;   // só entrada de fornecedor: devolução de cliente não conta
        let linhasNota: LinhaEntrada[] = nota.linhas || []; let det: any = detalhes.current.get(nota.id) || null;
        if (!nota.temItens || !linhasNota.length) {
          if (chamadas >= CHAMADAS_POR_RODADA) { v.notasLidas--; return; }
          det = det || (await ler({ acao: "entrada_detalhe", id: nota.id }, `Abrindo a nota ${nota.numero || nota.id}…`)); if (!det) return;
          if (!detalhes.current.has(nota.id)) { chamadas++; v.chamadas++; detalhes.current.set(nota.id, det); }
          linhasNota = det.linhas || [];
        }
        if (det?.devolucao) continue;
        for (const l of pendentes()) {
          const p = l.produto!; let como: ResultadoEntradaSku["como"] | null = null; let achada: LinhaEntrada | null = null;
          for (const it of linhasNota) {
            if (casaPorVinculo(it, p)) { como = "vinculo"; achada = it; break; }
            if (!(rigoroso || casaPorNome(it, p))) continue;
            const ean = eanDe(p);
            if (!ean) { como = "nome"; achada = it; break; }   // produto sem EAN no Tiny: só o nome confirma
            const chaveItem = `${nota.id}:${it.idItem}`; let eanItem = eans.current.get(chaveItem);
            if (eanItem === undefined) {
              if (!it.idItem || chamadas >= CHAMADAS_POR_RODADA) continue;
              const r = await ler({ acao: "entrada_item", nota: nota.id, item: it.idItem }, `Conferindo o EAN de ${it.descricao.slice(0, 40)}…`); if (!r) return;
              chamadas++; v.chamadas++; eanItem = String(r.gtin || r.gtinEmbalagem || ""); eans.current.set(chaveItem, eanItem);
            }
            if (normalizarEan(eanItem) === ean) { como = "ean"; achada = it; break; }
          }
          if (!achada || !como) continue;
          if (!det && chamadas < CHAMADAS_POR_RODADA + 5) {   // a data de lançamento só vem ao abrir a nota
            det = await ler({ acao: "entrada_detalhe", id: nota.id }, `Abrindo a nota ${nota.numero || nota.id} para ler a data de lançamento…`); if (!det) return;
            chamadas++; v.chamadas++; detalhes.current.set(nota.id, det);
          }
          if (det?.devolucao) break;   // o detalhe mostrou que é devolução: esta nota não vale
          const dl: LinhaEntrada | undefined = (det?.linhas || []).find((x: LinhaEntrada) => x.idItem === achada!.idItem) || det?.linhas?.[0];
          const incl = dl?.dataInclusao || achada.dataInclusao || "";
          mexer(l.chave, { entrada: {
            data: incl || nota.dataEmissao || achada.dataEmissao, daEmissao: !incl, numero: nota.numero, serie: nota.serie, quantidade: achada.quantidade, unidade: achada.unidade,
            fornecedor: achada.fornecedor || dl?.fornecedor || det?.linhas?.[0]?.fornecedor || "", natureza: achada.natureza || dl?.natureza || "", como,
          }, bEntrada: "achou" });
        }
      }
      v.offset = pg.proximo ?? null;
    }
    if (v.offset === null) pendentes().forEach((l) => mexer(l.chave, { bEntrada: "esgotou" }));
    else pendentes().forEach((l) => mexer(l.chave, { bEntrada: "nao_achou" }));
  }

  async function varrerSaidas() {
    const v = varrS.current; let chamadas = 0;
    const pendentes = () => linhasRef.current.filter((l) => l.produto && !l.saida && l.bSaida !== "esgotou");
    while (v.offset !== null && pendentes().length && !cancelar.current && chamadas < CHAMADAS_POR_RODADA) {
      const pg = await ler({ acao: "notas_pagina", tipo: "S", offset: v.offset, limite: 100 }, `Notas de saída: lidas ${v.notasLidas}… (${pendentes().length} SKU(s) ainda sem saída)`); if (!pg) return;
      chamadas++; v.chamadas++;
      for (const nota of pg.notas as any[]) {
        if (!pendentes().length || cancelar.current) break;
        v.notasLidas++;
        if (!notaGerada(nota.situacao) || nota.devolucao) continue;   // devolução ao fornecedor não é venda
        let linhasNota: LinhaEntrada[] = nota.linhas || []; let canal = String(nota.canal || "");
        if (!nota.temItens || !linhasNota.length) {
          if (chamadas >= CHAMADAS_POR_RODADA) { v.notasLidas--; return; }
          let det = detalhes.current.get(nota.id);
          if (!det) { det = await ler({ acao: "entrada_detalhe", id: nota.id }, `Abrindo a nota de saída ${nota.numero || nota.id}…`); if (!det) return; chamadas++; v.chamadas++; detalhes.current.set(nota.id, det); }
          linhasNota = det.linhas || []; canal = canal || String(det.canal || "");
          if (det.devolucao) continue;
        }
        for (const l of pendentes()) {
          const achada = linhasNota.find((it) => casaPorVinculo(it, l.produto!));
          if (!achada) continue;
          const sit = Number(nota.situacao);
          mexer(l.chave, { saida: { data: nota.dataEmissao || achada.dataEmissao, numero: nota.numero, serie: nota.serie, quantidade: achada.quantidade, unidade: achada.unidade, canal, natureza: achada.natureza || "", situacao: Number.isFinite(sit) ? SITUACOES_NOTA[sit] || "" : "" }, bSaida: "achou" });
        }
      }
      v.offset = pg.proximo ?? null;
    }
    if (v.offset === null) pendentes().forEach((l) => mexer(l.chave, { bSaida: "esgotou" }));
    else pendentes().forEach((l) => mexer(l.chave, { bSaida: "nao_achou" }));
  }

  /** novo = recomeça do zero (notas mais novas); senão continua de onde a última rodada parou */
  async function consultar(novo: boolean, skusTexto?: string) {
    setErro(""); cancelar.current = false;
    if (novo) {
      const skus = lerListaSkus(skusTexto ?? texto);
      if (!skus.length) { setErro("Escreva ao menos um SKU."); return; }
      varrE.current = { offset: 0, notasLidas: 0, chamadas: 0 }; varrS.current = { offset: 0, notasLidas: 0, chamadas: 0 };
      atual(skus.map((sku) => { const p = porSku.get(normalizarSkuConsulta(sku)) || null; return { sku, chave: normalizarSkuConsulta(sku), produto: p ? { id: p.id, sku: p.sku, nome: p.nome, gtin: p.gtin } : null, entrada: null, saida: null, bEntrada: p ? "procurando" : "esgotou", bSaida: p ? "procurando" : "esgotou" } as Linha; }));
    } else {
      atual(linhasRef.current.map((l) => (l.produto ? { ...l, bEntrada: l.entrada ? l.bEntrada : "procurando", bSaida: l.saida ? l.bSaida : "procurando" } : l)));
    }
    setRodando(true);
    try {
      await varrerEntradas();
      if (!cancelar.current) await varrerSaidas();
    } catch (e: any) { setErro(String(e?.message || e)); }
    finally { setRodando(false); setMsg(""); setResumo({ entrada: { ...varrE.current }, saida: { ...varrS.current } }); atual(linhasRef.current.map((l) => ({ ...l, bEntrada: l.bEntrada === "procurando" ? "nao_achou" : l.bEntrada, bSaida: l.bSaida === "procurando" ? "nao_achou" : l.bSaida }))); }
  }

  // pedido vindo do Histórico de entrada
  const ultimoPedido = useRef(0);
  useEffect(() => {
    if (!pedido || pedido.id === ultimoPedido.current) return;
    ultimoPedido.current = pedido.id; setTexto(pedido.skus);
    if (pronto && produtos.length) consultar(true, pedido.skus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const faltaAcharMais = linhas.some((l) => l.produto && ((!l.entrada && l.bEntrada === "nao_achou") || (!l.saida && l.bSaida === "nao_achou")));
  const celulaBusca = (b: Busca, achou: boolean) => achou ? null : b === "procurando" ? <span className="text-slate-500">procurando…</span> : b === "esgotou" ? <span className="text-slate-500">sem registro em todas as notas</span> : <span className="text-amber-300">não achei nas notas lidas</span>;

  return (
    <div data-painel-consulta-sku className="space-y-4">
      <div className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-3">
        <p className="text-xs text-slate-300">Jogue um ou mais <strong className="text-white">SKUs</strong> (um por linha) e veja a <strong className="text-white">última entrada</strong> (quando a nota de entrada foi lançada no Tiny) e a <strong className="text-white">última saída</strong> (NF-e de venda emitida) de cada um, na conta {nomeConta}.</p>
        <textarea data-consulta-skus rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={"22938002280\n22939003280"} className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-mono text-white outline-none focus:border-indigo-500" />
        <div className="flex flex-wrap items-center gap-3">
          <button data-consultar-sku onClick={() => consultar(true)} disabled={rodando || !pronto || !texto.trim()} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>{rodando ? "Consultando…" : "Consultar"}</button>
          {rodando && <button data-parar-consulta onClick={() => { cancelar.current = true; }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Parar</button>}
          {!rodando && faltaAcharMais && <button data-procurar-mais onClick={() => consultar(false)} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Procurar mais</button>}
          <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer" title="Por padrão só o EAN dos itens com o mesmo nome do produto é conferido (mais rápido). Marcando, confere o EAN de todos os itens das notas de entrada.">
            <input type="checkbox" checked={rigoroso} onChange={(e) => setRigoroso(e.target.checked)} disabled={rodando} /> Conferir o EAN de todos os itens da entrada (mais lento)
          </label>
          {!pronto && <p className="text-[11px] text-amber-300">Conecte a {nomeConta} primeiro (aba Produtos).</p>}
        </div>
        {rodando && <p data-consulta-andamento className="text-[11px] text-slate-400">{msg}</p>}
        {erro && <p data-consulta-erro className="text-[11px] text-rose-300">{erro}</p>}
        <p className="text-[10px] text-slate-500">O Tiny não deixa filtrar notas por produto, então o app lê as notas da mais nova para a mais antiga (a cada ~2 s) e para quando acha. SKU parado há muito tempo pode precisar de “Procurar mais”.</p>
      </div>

      {linhas.length > 0 && (
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-x-auto">
          <table className="w-full text-xs" data-tabela-consulta>
            <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-800">
              <th className="p-3">SKU / Produto</th><th className="p-3">Última entrada</th><th className="p-3">Última saída (NF-e)</th>
            </tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.chave} data-consulta-linha={l.sku} className="border-b border-slate-800/60 align-top">
                  <td className="p-3"><div className="font-mono font-bold text-emerald-300">{l.produto?.sku || l.sku}</div>{l.produto ? <div className="text-slate-300">{l.produto.nome}</div> : <div className="text-amber-300 text-[11px]">SKU não encontrado nos produtos guardados (aba Produtos, “Atualizar da Best Fit”).</div>}</td>
                  <td className="p-3" data-consulta-entrada>
                    {l.entrada ? (<>
                      <div className="font-bold text-white">{dataBrIso(l.entrada.data)}{l.entrada.daEmissao && <span className="ml-1 text-[10px] font-normal text-amber-300">(emissão; o Tiny não informou o lançamento)</span>}</div>
                      <div className="text-slate-300 font-mono">NF {l.entrada.numero || "—"}{l.entrada.serie ? <span className="text-slate-500"> / {l.entrada.serie}</span> : null} · {l.entrada.quantidade === null ? "—" : `${l.entrada.quantidade.toLocaleString("pt-BR")}${l.entrada.unidade ? " " + l.entrada.unidade : ""}`}</div>
                      {l.entrada.fornecedor && <div className="text-slate-400">{l.entrada.fornecedor}{l.entrada.natureza ? <span className="text-slate-500"> · {l.entrada.natureza}</span> : null}</div>}
                      <div className="text-[10px] text-slate-500">{l.entrada.como === "vinculo" ? "achado pelo vínculo do Tiny" : l.entrada.como === "ean" ? "achado pelo EAN" : "achado só pelo nome (produto sem EAN)"}</div>
                    </>) : l.produto ? celulaBusca(l.bEntrada, false) : <span className="text-slate-600">—</span>}
                  </td>
                  <td className="p-3" data-consulta-saida>
                    {l.saida ? (<>
                      <div className="font-bold text-white">{dataBrIso(l.saida.data)}</div>
                      <div className="text-slate-300 font-mono">NF {l.saida.numero || "—"}{l.saida.serie ? <span className="text-slate-500"> / {l.saida.serie}</span> : null} · {l.saida.quantidade === null ? "—" : `${l.saida.quantidade.toLocaleString("pt-BR")}${l.saida.unidade ? " " + l.saida.unidade : ""}`}</div>
                      <div className="text-slate-400">{[l.saida.canal, l.saida.natureza].filter(Boolean).join(" · ") || "—"}</div>
                      {l.saida.situacao && <div className="text-[10px] text-slate-500">{l.saida.situacao}</div>}
                    </>) : l.produto ? celulaBusca(l.bSaida, false) : <span className="text-slate-600">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {resumo && !rodando && (
        <p data-consulta-resumo className="text-[11px] text-slate-500">Notas lidas até agora: {resumo.entrada.notasLidas.toLocaleString("pt-BR")} de entrada e {resumo.saida.notasLidas.toLocaleString("pt-BR")} de saída. “Saída” é a NF-e emitida (cancelada, rejeitada, denegada, pendente e devolução não contam). A entrada só conta NF-e de fornecedor: devolução de cliente é ignorada.</p>
      )}
    </div>
  );
}
