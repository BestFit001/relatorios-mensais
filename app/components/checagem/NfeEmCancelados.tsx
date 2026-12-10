"use client";
// Checagem de Cancelados > NF-e em cancelados: sobe juntas as planilhas de pedidos da Netshoes, do Magalu e da Centauro, separa o que está cancelado no canal
// e confere, nas notas do Tiny (API v3, conta Best Fit), quais desses pedidos continuam com NF-e APROVADA. Mostra o pedido, a NF-e, o SKU × quantidade
// (o que saiu na nota) e a soma de saídas por SKU. Só leitura: nada é gravado no banco, então dashboards e totais não mudam.
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { useTarefaDoEstado, atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa } from "../../../lib/tarefasEmAndamento";
import { lerArquivoComoLinhas } from "../../../lib/lerArquivo";
import {
  CANAIS_PLANILHA, ROTULO_SITUACAO, lerPlanilha, montarLinha, pedidosMarcados, resumoPorSituacao, saidasPorSku, statusPadraoCancelado,
  type CanalPlanilha, type LinhaResultado, type NotaTiny, type PedidoPlanilha, type PlanilhaLida,
} from "../../../lib/canceladosNfeLogica";

const CHAVE_SALVO = "bestfit_nfe_cancelados_v1";
const LIMITE_TELA = 300;
const POR_CHAMADA = 6;           // pedidos por chamada ao servidor (cada um pode custar 2 consultas ao Tiny)
const SIMULTANEAS = 2;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const chaveDe = (p: Pick<PedidoPlanilha, "canal" | "id">) => `${p.canal}|${p.id}`;
const arquivoCls = "block w-full text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer";

type Resultado = { notas?: NotaTiny[]; erro?: string };
type Aviso = { tipo: "ok" | "erro" | "info"; linhas: string[]; reconectar?: boolean } | null;
interface Fonte { planilha: PlanilhaLida; marcados: string[] }          // marcados = status que contam como cancelado nesta planilha
type Situacao = "todos" | "aprovada" | "cancelada" | "pendente" | "sem_nota" | "falhou" | "aguardando";

export default function NfeEmCancelados() {
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [restaurados, setRestaurados] = useState<PedidoPlanilha[]>([]);           // pedidos da última verificação (depois de F5, sem as planilhas)
  const [resultados, setResultados] = useState<Record<string, Resultado>>({});
  const [lendo, setLendo] = useState(false);
  const [consultando, setConsultando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [situacao, setSituacao] = useState<Situacao>("aprovada");
  const [filtroCanal, setFiltroCanal] = useState("");
  const [busca, setBusca] = useState("");
  const cancelar = useRef(false);
  const resultadosRef = useRef(resultados);
  resultadosRef.current = resultados;
  useTarefaDoEstado(lendo ? "Lendo as planilhas dos canais…" : "", "NF-e em cancelados: planilhas");

  // lembra a última verificação (os pedidos cancelados e o que o Tiny respondeu) para não refazer tudo depois de F5
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(CHAVE_SALVO) || "null");
      if (s?.cancelados?.length) { setRestaurados(s.cancelados); setResultados(s.resultados || {}); }
    } catch { /* sem nada salvo */ }
  }, []);

  const cancelados = useMemo<PedidoPlanilha[]>(
    () => (fontes.length ? fontes.flatMap((f) => pedidosMarcados(f.planilha, new Set(f.marcados))) : restaurados),
    [fontes, restaurados],
  );
  useEffect(() => {
    if (!cancelados.length) return;
    const usados: Record<string, Resultado> = {};
    cancelados.forEach((p) => { const r = resultados[chaveDe(p)]; if (r && !r.erro) usados[chaveDe(p)] = r; });
    try { localStorage.setItem(CHAVE_SALVO, JSON.stringify({ cancelados, resultados: usados })); } catch { /* cheio: só não lembra */ }
  }, [cancelados, resultados]);

  const linhas = useMemo<LinhaResultado[]>(
    () => cancelados.map((p) => { const r = resultados[chaveDe(p)]; return montarLinha(p, r ? (r.erro ? null : r.notas || []) : undefined); }),
    [cancelados, resultados],
  );
  const resumo = useMemo(() => resumoPorSituacao(linhas), [linhas]);
  const porCanal = useMemo(() => {
    const m = new Map<string, { n: number; aprov: number }>();
    for (const l of linhas) { const x = m.get(l.pedido.canal) || { n: 0, aprov: 0 }; x.n++; if (l.situacao === "aprovada") x.aprov++; m.set(l.pedido.canal, x); }
    return Array.from(m);
  }, [linhas]);
  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return linhas.filter((l) => {
      if (situacao !== "todos" && l.situacao !== situacao) return false;
      if (filtroCanal && l.pedido.canal !== filtroCanal) return false;
      if (!q) return true;
      return [l.pedido.id, l.nota?.numero, l.pedido.status, ...l.itens.map((i) => i.sku + " " + (i.produto || ""))].some((t) => String(t ?? "").toLowerCase().includes(q));
    });
  }, [linhas, situacao, filtroCanal, busca]);
  const saidas = useMemo(() => saidasPorSku(visiveis), [visiveis]);
  const totalPecas = saidas.reduce((a, x) => a + x.quantidade, 0);
  const valorVisivel = visiveis.reduce((a, l) => a + (l.nota?.valor ?? 0), 0);

  // ---------------------------------------------------------------- planilhas
  async function subirArquivos(arquivos: File[]) {
    if (!arquivos.length) return;
    setLendo(true); setAviso(null);
    try {
      const lidas = await Promise.all(arquivos.map(async (a) => {
        try { return lerPlanilha(await lerArquivoComoLinhas(a), a.name); }
        catch (e: any) { return { canal: null, arquivo: a.name, linhas: 0, pedidos: [], status: [], avisos: [`Não consegui ler: ${e?.message || e}`] } as PlanilhaLida; }
      }));
      const novas: Fonte[] = lidas.map((planilha) => ({ planilha, marcados: planilha.status.filter((s) => statusPadraoCancelado(s.status)).map((s) => s.status) }));
      setFontes((atual) => [...atual.filter((f) => !novas.some((n) => n.planilha.arquivo === f.planilha.arquivo)), ...novas]);
      setRestaurados([]);
      const sem = lidas.filter((p) => !p.canal || !p.pedidos.length);
      if (sem.length) setAviso({ tipo: "erro", linhas: sem.map((p) => `${p.arquivo}: ${p.avisos[0] || "nenhum pedido encontrado"}`) });
    } finally { setLendo(false); }
  }
  // relê o arquivo com o canal escolhido: as colunas mudam de um canal para o outro
  const trocarCanal = (i: number, canal: CanalPlanilha) => { void reler(i, canal); };
  const arquivosOriginais = useRef<Map<string, File>>(new Map());
  async function reler(i: number, canal: CanalPlanilha) {
    const nome = fontes[i]?.planilha.arquivo; const arq = nome ? arquivosOriginais.current.get(nome) : undefined;
    if (!arq) return;
    const p = lerPlanilha(await lerArquivoComoLinhas(arq), arq.name, canal);
    setFontes((atual) => atual.map((f, k) => (k === i ? { planilha: p, marcados: p.status.filter((s) => statusPadraoCancelado(s.status)).map((s) => s.status) } : f)));
  }
  const alternarStatus = (i: number, status: string) =>
    setFontes((atual) => atual.map((f, k) => (k !== i ? f : { ...f, marcados: f.marcados.includes(status) ? f.marcados.filter((s) => s !== status) : [...f.marcados, status] })));
  const remover = (i: number) => setFontes((atual) => atual.filter((_, k) => k !== i));

  // ---------------------------------------------------------------- consulta ao Tiny
  async function chamar(corpo: any) {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, conta: "best", email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) { const e: any = new Error(j?.erro || `Erro ${r.status}`); e.reconectar = !!j?.reconectar; throw e; }
    return j;
  }

  /** Consulta no Tiny os pedidos ainda sem resposta (e, com `refazerFalhas`, os que falharam antes). Duas filas em paralelo; o limite do Tiny pausa as duas. */
  async function verificar(refazerFalhas = false) {
    if (consultando || !cancelados.length) return;
    cancelar.current = false; setConsultando(true); setAviso(null);
    const alvo = cancelados.filter((p) => { const r = resultadosRef.current[chaveDe(p)]; return !r || (refazerFalhas && r.erro); });
    const total = cancelados.length;
    const jaProntos = total - alvo.length;
    let prontos = jaProntos;
    const tarefa = iniciarTarefa("NF-e em cancelados: consultando o Tiny", `(${prontos} de ${total} prontas)`, total);
    atualizarTarefa(tarefa, { feito: prontos, total });
    const fila = alvo.slice();
    let pausaAte = 0, grave: any = null;
    const porChave = new Map(alvo.map((p) => [p.id, p]));
    const aplicar = (res: Record<string, any>) => {
      const novos: Record<string, Resultado> = {};
      for (const [id, v] of Object.entries(res || {})) { const p = porChave.get(id); if (p) novos[chaveDe(p)] = v?.erro ? { erro: String(v.erro) } : { notas: v?.notas || [] }; }
      setResultados((atual) => ({ ...atual, ...novos })); resultadosRef.current = { ...resultadosRef.current, ...novos };
      prontos += Object.keys(novos).length;
      atualizarTarefa(tarefa, { detalhe: `(${prontos} de ${total} prontas)`, feito: prontos, total });
    };
    async function fila_() {
      while (fila.length && !cancelar.current && !grave) {
        const espera = pausaAte - Date.now(); if (espera > 0) { await dormir(espera); continue; }
        const lote = fila.splice(0, POR_CHAMADA);
        try {
          const j = await chamar({ acao: "notas_dos_pedidos", pedidos: lote.map((p) => p.id) });
          aplicar(j.resultados || {});
          const pend: string[] = j.pendentes || [];
          if (pend.length) fila.unshift(...lote.filter((p) => pend.includes(p.id)));
          if (j.limite) { pausaAte = Date.now() + (Number(j.esperarS) || 60) * 1000; atualizarTarefa(tarefa, { detalhe: `O Tiny pediu uma pausa de ${Number(j.esperarS) || 60}s (${prontos} de ${total} prontas)` }); }
        } catch (e: any) { grave = e; fila.unshift(...lote); }
      }
    }
    try {
      await Promise.all(Array.from({ length: SIMULTANEAS }, () => fila_()));
      if (grave) { falharTarefa(tarefa, String(grave?.message || grave)); setAviso({ tipo: "erro", linhas: [String(grave?.message || grave)], reconectar: !!grave?.reconectar }); }
      else if (cancelar.current) { concluirTarefa(tarefa, "Interrompido"); setAviso({ tipo: "info", linhas: [`Consulta interrompida: ${prontos} de ${total} pedidos já conferidos. Clique em “Verificar” para continuar de onde parou.`] }); }
      else {
        concluirTarefa(tarefa, "Concluído");
        const falhas = Object.values(resultadosRef.current).filter((r) => r.erro).length;
        setAviso(falhas ? { tipo: "erro", linhas: [`${falhas} pedido(s) o Tiny não respondeu. Use “Tentar de novo os que falharam”.`] } : { tipo: "ok", linhas: [`${total} pedido(s) conferidos no Tiny.`] });
      }
    } finally { setConsultando(false); }
  }

  const limparResultado = () => { setResultados({}); resultadosRef.current = {}; setAviso(null); try { localStorage.removeItem(CHAVE_SALVO); } catch { /* ok */ } };

  // ---------------------------------------------------------------- Excel
  const nomeArquivo = (base: string) => `${base}${filtroCanal ? "_" + filtroCanal.replace(/[^a-zA-Z0-9]+/g, "-") : ""}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  function baixar() {
    if (!visiveis.length) return;
    // uma linha por SKU do pedido; o valor da NF-e só na primeira linha do pedido, para a soma não duplicar
    const dados: Record<string, any>[] = [];
    visiveis.forEach((l) => {
      const comum = {
        "Canal": l.pedido.canal, "Pedido": String(l.pedido.id), "Data do pedido": dataBR(l.pedido.data), "Status no canal": l.pedido.status,
        "Situação da NF-e": l.situacao === "falhou" ? "Falhou a consulta" : l.situacao === "aguardando" ? "Não consultado" : ROTULO_SITUACAO[l.situacao],
      };
      const nf = (primeira: boolean) => ({
        "NF-e": String(l.nota?.numero ?? ""), "Série": String(l.nota?.serie ?? ""), "Emissão da NF-e": dataBR(l.nota?.dataEmissao), "Situação no Tiny": l.nota?.situacaoNome ?? "",
        "Valor da NF-e": primeira && l.nota?.valor != null ? l.nota.valor : "", "Chave de acesso": String(l.nota?.chaveAcesso ?? ""),
        "NF-e de entrada (devolução)": l.devolucao ? l.devolucao.numero : "", "NF-e informada no canal": /^\d{4}-\d{2}-\d{2}/.test(l.pedido.nfNoCanal) ? dataBR(l.pedido.nfNoCanal) : l.pedido.nfNoCanal,
      });
      if (!l.itens.length) dados.push({ ...comum, "SKU": "", "Quantidade": "", "Produto": "", "Origem do SKU": "Sem SKU", ...nf(true) });
      else l.itens.forEach((it, k) => dados.push({ ...comum, "SKU": String(it.sku), "Quantidade": Number(it.quantidade), "Produto": it.produto ?? "", "Origem do SKU": it.origem ?? "", ...nf(k === 0) }));
    });
    const ws = XLSX.utils.json_to_sheet(dados);
    ws["!cols"] = [{ wch: 12 }, { wch: 24 }, { wch: 13 }, { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 11 }, { wch: 40 }, { wch: 13 }, { wch: 12 }, { wch: 8 }, { wch: 14 }, { wch: 20 }, { wch: 14 }, { wch: 46 }, { wch: 22 }, { wch: 22 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Pedidos");
    XLSX.writeFile(wb, nomeArquivo("nfe_em_cancelados"));
  }
  function baixarSaidas() {
    if (!saidas.length) return;
    const dados = saidas.map((x) => ({ "SKU": x.sku, "Produto": x.produto, "Quantidade total (unidades)": x.quantidade, "Vezes que saiu (pedidos)": x.pedidos }));
    const ws = XLSX.utils.json_to_sheet(dados);
    dados.forEach((d, i) => { const c = ws["A" + (i + 2)]; if (c) { c.t = "s"; c.v = String(d["SKU"]); } });
    const n = dados.length + 2;
    ws["A" + n] = { t: "s", v: "TOTAL" }; ws["C" + n] = { t: "n", v: totalPecas }; ws["D" + n] = { t: "n", v: dados.reduce((a, d) => a + d["Vezes que saiu (pedidos)"], 0) };
    ws["!ref"] = `A1:D${n}`; ws["!cols"] = [{ wch: 20 }, { wch: 44 }, { wch: 26 }, { wch: 24 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Saídas por SKU");
    XLSX.writeFile(wb, nomeArquivo("nfe_em_cancelados_saidas_por_sku"));
  }

  const chip = (ativo: boolean) => `px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${ativo ? "bg-indigo-600 text-white border-indigo-500" : "bg-slate-950 text-slate-300 border-slate-700"}`;
  const progresso = cancelados.length ? Math.round(((cancelados.length - resumo.aguardando) / cancelados.length) * 100) : 0;
  const temFalha = resumo.falhou > 0;

  return (
    <div className="space-y-6" data-nfe-aba>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4" data-nfe-upload>
        <div>
          <h2 className="text-sm font-black text-white uppercase tracking-wider">1. Planilhas de pedidos dos canais</h2>
          <p className="text-[11px] text-slate-400 mt-1">
            Suba <strong className="text-slate-200">juntas</strong> as planilhas da Netshoes, do Magalu e da Centauro (xlsx ou csv). O app reconhece o canal sozinho, separa os pedidos
            cancelados e confere, direto no Tiny (conta Best Fit), quais deles <strong className="text-slate-200">ainda têm NF-e aprovada</strong>. Nada é gravado no banco.
          </p>
        </div>
        <input type="file" multiple accept=".xlsx,.xls,.csv,.txt" disabled={lendo || consultando} data-nfe-arquivos
          onChange={(e) => { const a = Array.from(e.target.files || []); e.target.value = ""; a.forEach((f) => arquivosOriginais.current.set(f.name, f)); subirArquivos(a); }} className={arquivoCls} />
        {lendo && <p className="text-xs text-slate-400">Lendo as planilhas…</p>}

        {fontes.length > 0 && (
          <div className="space-y-3" data-nfe-fontes>
            {fontes.map((f, i) => (
              <div key={f.planilha.arquivo} className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3" data-nfe-fonte={f.planilha.canal || "?"}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{f.planilha.arquivo}</p>
                    <p className="text-[11px] text-slate-400">{f.planilha.linhas} linha(s) · {f.planilha.pedidos.length} pedido(s) · <strong className="text-rose-300" data-nfe-qtd-cancelados>{pedidosMarcados(f.planilha, new Set(f.marcados)).length} cancelado(s)</strong></p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select value={f.planilha.canal || ""} onChange={(e) => trocarCanal(i, e.target.value as CanalPlanilha)} disabled={consultando} data-nfe-canal
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white cursor-pointer">
                      {!f.planilha.canal && <option value="">Escolha o canal…</option>}
                      {CANAIS_PLANILHA.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <button type="button" onClick={() => remover(i)} disabled={consultando} className="text-[11px] font-bold text-rose-400 hover:text-rose-300 cursor-pointer disabled:opacity-40">Remover</button>
                  </div>
                </div>
                {f.planilha.avisos.map((a, k) => <p key={k} className="text-[11px] text-amber-300">{a}</p>)}
                {f.planilha.status.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Status que contam como cancelado (clique para marcar ou desmarcar)</p>
                    <div className="flex flex-wrap gap-2">
                      {f.planilha.status.map((s) => (
                        <button key={s.status} type="button" onClick={() => alternarStatus(i, s.status)} disabled={consultando} data-nfe-status={s.status}
                          className={chip(f.marcados.includes(s.status))}>{f.marcados.includes(s.status) ? "✔ " : ""}{s.status || "(sem status)"} · {s.pedidos}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {fontes.length === 0 && restaurados.length > 0 && (
          <p className="text-[11px] text-slate-400" data-nfe-restaurado>Mostrando a última verificação ({restaurados.length} pedidos cancelados). Suba as planilhas de novo para refazer a leitura.</p>
        )}
      </div>

      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4" data-nfe-verificar>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider">2. Conferir as NF-e no Tiny</h2>
            <p className="text-[11px] text-slate-400 mt-1" data-nfe-resumo-fila>
              {cancelados.length} pedido(s) cancelado(s) · {cancelados.length - resumo.aguardando} já conferido(s)
              {temFalha ? <> · <strong className="text-rose-300">{resumo.falhou} falharam</strong></> : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => verificar(false)} disabled={consultando || lendo || cancelados.length === 0 || resumo.aguardando === 0} data-nfe-verificar-btn
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">
              {consultando ? "Consultando o Tiny…" : resumo.aguardando === 0 && cancelados.length ? "Tudo conferido" : "🔎 Verificar NF-e no Tiny"}
            </button>
            {temFalha && !consultando && (
              <button type="button" onClick={() => verificar(true)} data-nfe-refazer className="bg-rose-700 hover:bg-rose-600 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer">Tentar de novo os que falharam</button>
            )}
            {consultando && <button type="button" onClick={() => { cancelar.current = true; }} data-nfe-parar className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer">Parar</button>}
            <button type="button" onClick={limparResultado} disabled={consultando || Object.keys(resultados).length === 0} data-nfe-limpar
              className="bg-rose-950/60 text-rose-400 border border-rose-900/50 text-[11px] font-bold py-2 px-3 rounded-xl cursor-pointer disabled:opacity-40">Limpar conferência</button>
          </div>
        </div>
        {(consultando || (progresso > 0 && progresso < 100)) && (
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden" data-nfe-barra><div className="h-full bg-indigo-500 transition-all" style={{ width: `${progresso}%` }} /></div>
        )}
        {aviso && (
          <div className={`p-3 rounded-xl border text-xs ${aviso.tipo === "erro" ? "border-rose-900/60 bg-rose-950/30 text-rose-200" : aviso.tipo === "ok" ? "border-emerald-900/60 bg-emerald-950/30 text-emerald-200" : "border-sky-900/60 bg-sky-950/30 text-sky-200"}`} data-nfe-aviso>
            {aviso.linhas.map((l, k) => <p key={k}>{l}</p>)}
            {aviso.reconectar && <p className="mt-1"><a href="/mapa-best" className="underline font-bold">Abrir o Mapa Best</a> e clicar em “Reconectar”.</p>}
          </div>
        )}
      </div>

      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4" data-nfe-resultado>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider">Cancelados com NF-e <span className="text-slate-400 font-mono" data-nfe-total>({visiveis.length})</span></h2>
            <p className="text-sm font-black text-rose-400 mt-1" data-nfe-valor>{brl(valorVisivel)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5" data-nfe-resumo>
              <strong className="text-rose-300">{resumo.aprovada} cancelado(s) com NF-e aprovada</strong> (precisam de NF-e de devolução) · <strong className="text-emerald-400">{resumo.cancelada} com NF-e já cancelada</strong> ·{" "}
              <strong className="text-amber-400">{resumo.sem_nota} sem NF-e</strong>{resumo.pendente ? <> · {resumo.pendente} com NF-e pendente</> : null}{resumo.aguardando ? <> · {resumo.aguardando} ainda não conferidos</> : null}.
            </p>
            <div className="flex flex-wrap gap-2 mt-2">
              {porCanal.map(([c, x]) => (
                <button key={c} type="button" onClick={() => setFiltroCanal(filtroCanal === c ? "" : c)} data-nfe-chip={c} className={chip(filtroCanal === c)}>{c}: {x.aprov} com NF-e aprovada / {x.n} cancelados</button>
              ))}
              {porCanal.length === 0 && <span className="text-xs text-slate-500">Nada conferido ainda.</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={situacao} onChange={(e) => setSituacao(e.target.value as Situacao)} data-nfe-situacao className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white cursor-pointer">
              <option value="aprovada">Só com NF-e aprovada</option><option value="todos">Todos</option><option value="cancelada">NF-e já cancelada</option>
              <option value="sem_nota">Sem NF-e</option><option value="pendente">NF-e pendente</option><option value="falhou">Consulta falhou</option><option value="aguardando">Não conferidos</option>
            </select>
            <input type="text" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="🔍 Pedido, NF-e ou SKU" data-nfe-busca className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none w-52" />
            <button type="button" onClick={baixar} disabled={visiveis.length === 0} data-nfe-baixar className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-4 py-2 rounded-xl text-xs uppercase cursor-pointer shadow">⬇️ Baixar Excel</button>
            <button type="button" onClick={baixarSaidas} disabled={saidas.length === 0} data-nfe-baixar-skus title="Planilha separada: cada SKU com a quantidade total e em quantos pedidos saiu (segue os filtros da tela)"
              className="bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white font-bold px-4 py-2 rounded-xl text-xs uppercase cursor-pointer shadow">⬇️ Saídas por SKU</button>
          </div>
        </div>

        <details className="rounded-xl border border-sky-900/50 bg-sky-950/20" data-nfe-saidas open>
          <summary className="cursor-pointer p-3 text-xs font-bold text-sky-200">📦 Saídas por SKU: {saidas.length} SKU(s), {totalPecas} peça(s) em {visiveis.filter((l) => l.itens.length).length} pedido(s) da lista abaixo (respeita os filtros)</summary>
          <div className="overflow-x-auto max-h-[280px]">
            <table className="w-full text-left text-xs whitespace-nowrap" data-nfe-saidas-tabela>
              <thead className="bg-slate-950 sticky top-0 text-slate-400 font-bold uppercase text-[10px]"><tr><th className="p-2.5">SKU</th><th className="p-2.5">Produto</th><th className="p-2.5 text-right">Quantidade que saiu</th><th className="p-2.5 text-right">Em quantos pedidos</th></tr></thead>
              <tbody className="divide-y divide-slate-800/60">
                {saidas.map((x) => (
                  <tr key={x.sku} data-nfe-saida-sku={x.sku}><td className="p-2.5 font-mono text-sky-300">{x.sku}</td><td className="p-2.5 text-slate-300">{x.produto}</td><td className="p-2.5 text-right font-mono font-bold text-white">{x.quantidade}</td><td className="p-2.5 text-right font-mono text-slate-300">{x.pedidos}</td></tr>
                ))}
                {saidas.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-slate-500">Nenhum SKU para somar com os filtros atuais.</td></tr>}
              </tbody>
            </table>
          </div>
        </details>

        <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[520px]">
          <table className="w-full text-left text-xs whitespace-nowrap" data-nfe-tabela>
            <thead className="bg-slate-950 sticky top-0 text-slate-400 font-bold uppercase text-[10px]">
              <tr><th className="p-3">Canal</th><th className="p-3">Pedido</th><th className="p-3">Data</th><th className="p-3">NF-e</th><th className="p-3">NF-e nº</th><th className="p-3">Emissão</th><th className="p-3">SKU × quantidade</th><th className="p-3 text-right">Valor da NF-e</th><th className="p-3">Status no canal</th><th className="p-3">Devolução (entrada)</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visiveis.slice(0, LIMITE_TELA).map((l) => (
                <tr key={chaveDe(l.pedido)} className="hover:bg-slate-800/40" data-nfe-linha-pedido={l.pedido.id} data-nfe-linha-situacao={l.situacao}>
                  <td className="p-3 font-bold text-white">{l.pedido.canal}</td>
                  <td className="p-3 font-mono text-indigo-300">{l.pedido.id}</td>
                  <td className="p-3 text-slate-400">{dataBR(l.pedido.data)}</td>
                  <td className="p-3">
                    {l.situacao === "aprovada" ? <span className="text-rose-400 font-bold">⚠ {l.nota?.situacaoNome || "Aprovada"}</span>
                      : l.situacao === "cancelada" ? <span className="text-emerald-400 font-bold">✔ Já cancelada</span>
                      : l.situacao === "sem_nota" ? <span className="text-amber-400 font-bold">Sem NF-e</span>
                      : l.situacao === "pendente" ? <span className="text-sky-300 font-bold">Pendente</span>
                      : l.situacao === "falhou" ? <span className="text-rose-300 font-bold">Falhou</span>
                      : <span className="text-slate-500">Não conferido</span>}
                  </td>
                  <td className="p-3 font-mono text-slate-300">{l.nota ? `${l.nota.numero}${l.nota.serie ? "/" + l.nota.serie : ""}` : ""}</td>
                  <td className="p-3 text-slate-400">{l.nota ? dataBR(l.nota.dataEmissao) : ""}</td>
                  <td className="p-3 font-mono text-sky-300 whitespace-normal min-w-[170px]" data-nfe-itens-pedido>
                    {l.itens.length
                      ? l.itens.map((it) => <div key={it.sku} title={`${it.produto || ""}${it.origem ? " (" + it.origem + ")" : ""}`}>{it.sku} <strong className="text-white">×{Number(it.quantidade)}</strong></div>)
                      : <span className="text-amber-400 font-sans font-bold">Sem SKU</span>}
                  </td>
                  <td className="p-3 text-right font-mono font-bold text-rose-300">{l.nota?.valor != null ? brl(l.nota.valor) : "—"}</td>
                  <td className="p-3 text-slate-400">{l.pedido.status}</td>
                  <td className="p-3 font-mono text-slate-300">{l.devolucao ? `NF ${l.devolucao.numero}` : ""}</td>
                </tr>
              ))}
              {visiveis.length === 0 && <tr><td colSpan={10} className="p-8 text-center text-slate-500">{cancelados.length === 0 ? "Suba as planilhas dos canais acima." : resumo.aguardando === cancelados.length ? "Clique em “Verificar NF-e no Tiny”." : "Nenhum pedido com esse filtro."}</td></tr>}
            </tbody>
          </table>
        </div>
        {visiveis.length > LIMITE_TELA && <p className="text-[11px] text-slate-500">Mostrando os {LIMITE_TELA} primeiros de {visiveis.length}. O Excel baixado traz todos.</p>}
      </div>
    </div>
  );
}
