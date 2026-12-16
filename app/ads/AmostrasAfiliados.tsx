"use client";
// Afiliados > Envio de amostras: registra a amostra enviada a cada afiliado (canal, afiliado, SKU) e mede o retorno dele depois do envio:
// quanto vendeu do produto enviado e quanto vendeu de outros produtos, contra o custo da amostra (puxado sozinho da base de custos).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { normHandle } from "../../lib/afiliados";
import { carregarCanaisAfiliados, listarAfiliadosVistos } from "../../lib/afiliadosDb";
import { carregarVendasDoCanal, custoDoSku, resumoPorAfiliado, retornoDaAmostra, totaisDeAmostras, type Amostra, type CustoSku, type LinhaVendaAfil, type VendasDoCanal } from "../../lib/afiliadosAmostras";
import { normSku } from "../../lib/afiliadosLiquido";
import { agoraSP } from "../../lib/tarefas";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";

const R$ = (v: number) => "R$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PCT = (v: number) => ((v || 0) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const X = (v: number | null) => (v === null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "x");
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-purple-500";
const rotulo = "text-[10px] font-bold uppercase text-slate-500 space-y-1 block";

type EstadoVendas = { desde: string; carregando: boolean; erro?: string; dados?: VendasDoCanal };

export default function AmostrasAfiliados({ canalAtual }: { canalAtual: string }) {
  const hoje = agoraSP().data;
  const [canais, setCanais] = useState<string[]>([canalAtual]);
  const [amostras, setAmostras] = useState<Amostra[]>([]);
  const [faltaTabela, setFaltaTabela] = useState(false);
  const [custos, setCustos] = useState<Map<string, CustoSku>>(new Map());
  const [vendas, setVendas] = useState<Record<string, EstadoVendas>>({});
  const [carregado, setCarregado] = useState(false);
  const [filtroCanal, setFiltroCanal] = useState(canalAtual);
  const [filtroAfil, setFiltroAfil] = useState("");
  // formulário
  const [fCanal, setFCanal] = useState(canalAtual);
  const [fAfil, setFAfil] = useState("");
  const [fSku, setFSku] = useState("");
  const [fQtd, setFQtd] = useState("1");
  const [fData, setFData] = useState(hoje);
  const [fObs, setFObs] = useState("");
  const [afiliadosVistos, setAfiliadosVistos] = useState<string[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const pgAfil = usePaginacao("afil_amostras_por_afiliado", 10);
  const pgAm = usePaginacao("afil_amostras_envios", 10);

  const carregarAmostras = useCallback(async () => {
    const { data, error } = await supabase.from("afiliados_amostras").select("*").order("data_envio", { ascending: false }).order("id", { ascending: false });
    if (error) { setFaltaTabela(true); return; }
    setFaltaTabela(false);
    setAmostras((data || []).map((r: any) => ({ ...r, data_envio: String(r.data_envio).slice(0, 10), quantidade: Number(r.quantidade) || 1 })));
  }, []);

  useEffect(() => {
    (async () => {
      const [cfg, cst] = await Promise.all([
        supabase.from("config_regras_canais").select("canal").order("id"),
        buscarTudo("tabela_custos_skus", "id, sku, custo_unitario, produto").catch(() => [] as any[]),
      ]);
      const vistos = new Set<string>(); const todos: string[] = [];
      for (const c of (cfg.data as any[]) || []) { const n = String(c.canal || "").trim(); if (n && !vistos.has(n)) { vistos.add(n); todos.push(n); } }
      const visiveis = await carregarCanaisAfiliados(supabase, todos);
      setCanais(Array.from(new Set([canalAtual, ...visiveis])));
      const m = new Map<string, CustoSku>();
      for (const c of cst as any[]) { const k = normSku(c.sku); const v = Number(c.custo_unitario) || 0; if (k && (v > 0 || !m.has(k))) m.set(k, { custo: v, produto: String(c.produto || "") }); }
      setCustos(m);
      await carregarAmostras();
      setCarregado(true);
    })();
  }, [canalAtual, carregarAmostras]);

  // afiliados que já venderam no canal escolhido no formulário (sugestões ao digitar)
  useEffect(() => { let ativo = true; listarAfiliadosVistos(supabase, fCanal).then((l) => { if (ativo) setAfiliadosVistos(l.map((x) => x.nome)); }); return () => { ativo = false; }; }, [fCanal]);

  const visiveis = useMemo(() => amostras.filter((a) => (!filtroCanal || a.canal === filtroCanal) && (!filtroAfil || normHandle(a.afiliado) === filtroAfil)), [amostras, filtroCanal, filtroAfil]);
  const afiliadosDasAmostras = useMemo(() => {
    const m = new Map<string, string>();
    amostras.filter((a) => !filtroCanal || a.canal === filtroCanal).forEach((a) => { const h = normHandle(a.afiliado); if (!m.has(h)) m.set(h, a.afiliado.trim()); });
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [amostras, filtroCanal]);

  // vendas dos afiliados de cada canal, desde o primeiro envio dele (recarrega se entrou um envio mais antigo)
  const desdePorCanal = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of visiveis) { const atual = m.get(a.canal); if (!atual || a.data_envio < atual) m.set(a.canal, a.data_envio); }
    return m;
  }, [visiveis]);
  useEffect(() => {
    desdePorCanal.forEach((desde, canal) => {
      const atual = vendas[canal];
      if (atual && atual.desde <= desde) return;
      setVendas((v) => ({ ...v, [canal]: { desde, carregando: true } }));
      carregarVendasDoCanal(supabase, canal, desde, hoje)
        .then((dados) => setVendas((v) => ({ ...v, [canal]: { desde, carregando: false, dados } })))
        .catch((e) => setVendas((v) => ({ ...v, [canal]: { desde, carregando: false, erro: String(e?.message || e) } })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desdePorCanal, hoje]);

  const linhasPorCanal = useMemo(() => { const m = new Map<string, LinhaVendaAfil[]>(); Object.entries(vendas).forEach(([c, v]) => m.set(c, v.dados?.linhas || [])); return m; }, [vendas]);
  const calculando = Array.from(desdePorCanal.keys()).some((c) => !vendas[c] || vendas[c].carregando);
  const porAfiliado = useMemo(() => resumoPorAfiliado(visiveis, linhasPorCanal, custos), [visiveis, linhasPorCanal, custos]);
  const totais = useMemo(() => totaisDeAmostras(visiveis, porAfiliado), [visiveis, porAfiliado]);
  const retornos = useMemo(() => new Map(visiveis.map((a) => [String(a.id), retornoDaAmostra(a, linhasPorCanal.get(a.canal) || [], custos)])), [visiveis, linhasPorCanal, custos]);
  const avisosVendas = useMemo(() => {
    const out: string[] = [];
    Object.entries(vendas).forEach(([c, v]) => {
      if (!desdePorCanal.has(c)) return;
      if (v.erro) out.push(`${c}: não consegui ler as vendas (${v.erro}).`);
      if (v.dados?.mesesSemDados.length) out.push(`${c}: sem planilha de afiliados lida em ${v.dados.mesesSemDados.join(", ")}; as vendas desses meses não entram no retorno.`);
    });
    const semData = porAfiliado.reduce((t, x) => t + x.semData, 0);
    if (semData > 0) out.push(`${semData} pedido(s) dos afiliados ainda não têm data de faturamento e ficaram de fora do retorno.`);
    return out;
  }, [vendas, desdePorCanal, porAfiliado]);

  const previa = useMemo(() => (fSku.trim() ? custoDoSku(fSku, custos) : null), [fSku, custos]);

  const registrar = async (e: React.FormEvent) => {
    e.preventDefault();
    const ps: string[] = []; const afil = fAfil.trim().replace(/^@/, ""); const sku = fSku.trim(); const qtd = Number(fQtd);
    if (!fCanal) ps.push("Escolha o canal.");
    if (!afil) ps.push("Informe o nome (user) do afiliado.");
    if (!sku) ps.push("Informe o SKU do produto enviado.");
    if (!Number.isInteger(qtd) || qtd < 1) ps.push("A quantidade precisa ser um número inteiro de 1 em diante.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fData)) ps.push("Informe a data do envio."); else if (fData > hoje) ps.push("A data do envio não pode ser no futuro.");
    setErros(ps); if (ps.length) return;
    let email = ""; try { email = JSON.parse(localStorage.getItem("usuario_logado") || "{}")?.email || ""; } catch { /* ignora */ }
    setSalvando(true);
    const { error } = await supabase.from("afiliados_amostras").insert({ canal: fCanal, afiliado: afil, sku, quantidade: qtd, data_envio: fData, observacao: fObs.trim() || null, criado_por: email || null });
    setSalvando(false);
    if (error) return setErros(["Não consegui registrar: " + error.message]);
    setFAfil(""); setFSku(""); setFQtd("1"); setFObs(""); setFiltroCanal(fCanal);
    pgAm.voltarAoInicio(); pgAfil.voltarAoInicio();
    await carregarAmostras();
  };
  const excluir = async (a: Amostra) => {
    if (!confirm(`Excluir o envio de ${a.sku} para ${a.afiliado} (${dataBR(a.data_envio)})?`)) return;
    const { error } = await supabase.from("afiliados_amostras").delete().eq("id", a.id);
    if (error) return alert("Não consegui excluir: " + error.message);
    setAmostras((l) => l.filter((x) => x.id !== a.id));
  };

  const pa = paginar(porAfiliado.length, pgAfil.pagina, pgAfil.tamanho);
  const pm = paginar(visiveis.length, pgAm.pagina, pgAm.tamanho);
  const Cartao = ({ id, titulo, valor, sub, cor = "text-white" }: { id: string; titulo: string; valor: string; sub?: string; cor?: string }) => (
    <div data-amostra-cartao={id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <p className="text-[10px] font-bold uppercase text-slate-500">{titulo}</p>
      <p className={`text-xl font-black mt-1 ${cor}`}>{valor}</p>
      {sub && <p className="text-[10px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );

  return (
    <div className="space-y-6" data-amostras-afiliados>
      {faltaTabela && <div className="bg-amber-950/30 border border-amber-800/50 text-amber-200 text-xs rounded-xl p-4">⚠️ A tabela de amostras ainda não existe no banco. Execute o SQL <strong>20261216180000_afiliados_amostras.sql</strong> no Supabase.</div>}

      <div className="flex flex-wrap items-end gap-3">
        <label className={rotulo}>Canal
          <select data-am-filtro-canal value={filtroCanal} onChange={(e) => { setFiltroCanal(e.target.value); setFiltroAfil(""); pgAm.voltarAoInicio(); pgAfil.voltarAoInicio(); }} className={campo + " !w-auto font-bold cursor-pointer"}>
            <option value="">Todos os canais</option>{canais.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className={rotulo}>Afiliado
          <select data-am-filtro-afil value={filtroAfil} onChange={(e) => { setFiltroAfil(e.target.value); pgAm.voltarAoInicio(); pgAfil.voltarAoInicio(); }} className={campo + " !w-auto font-bold cursor-pointer"}>
            <option value="">Todos os afiliados</option>{afiliadosDasAmostras.map(([h, n]) => <option key={h} value={h}>{n}</option>)}
          </select>
        </label>
        {calculando && <span data-am-calculando className="text-[11px] font-bold text-purple-300 pb-2">⏳ Calculando o retorno das vendas…</span>}
      </div>

      {/* topo: amostras, custo e retorno */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3" data-amostras-topo>
        <Cartao id="enviadas" titulo="Amostras enviadas" valor={`${totais.unidades}`} sub={`${totais.envios} envio(s) · ${totais.afiliados} afiliado(s)`} />
        <Cartao id="custo" titulo="Custo das amostras" valor={R$(totais.custo)} sub={totais.semCusto ? `${totais.semCusto} envio(s) sem custo na base` : "custo da base de SKUs"} cor="text-amber-300" />
        <Cartao id="vendas" titulo="Vendas depois do envio" valor={R$(totais.receita)} sub="de todos os produtos dos afiliados" cor="text-emerald-300" />
        <Cartao id="sku" titulo="Do produto enviado" valor={R$(totais.receitaSku)} sub={totais.receita > 0 ? `${PCT(totais.receitaSku / totais.receita)} das vendas` : ""} cor="text-sky-300" />
        <Cartao id="outros" titulo="De outros produtos" valor={R$(totais.receitaOutros)} sub={totais.receita > 0 ? `${PCT(totais.receitaOutros / totais.receita)} das vendas` : ""} cor="text-purple-300" />
        <Cartao id="roi" titulo="Retorno (vendas ÷ custo)" valor={X(totais.roi)} sub="quantas vezes o custo voltou em vendas" cor="text-emerald-300" />
        <Cartao id="lucro" titulo="Resultado após o custo" valor={totais.lucro === null ? "—" : R$(totais.lucro)} sub="lucro dos pedidos − custo da amostra (antes da comissão)" cor={totais.lucro !== null && totais.lucro < 0 ? "text-rose-300" : "text-emerald-300"} />
      </div>
      {avisosVendas.length > 0 && <ul data-am-avisos className="text-[11px] text-amber-200 bg-amber-950/30 border border-amber-800/50 rounded-xl px-4 py-3 space-y-0.5 list-disc list-inside">{avisosVendas.map((a) => <li key={a}>{a}</li>)}</ul>}

      {/* registrar envio */}
      <form onSubmit={registrar} noValidate data-am-form className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-black text-white">📦 Registrar envio de amostra</h3>
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <label className={rotulo + " md:col-span-1"}>Canal
            <select data-am-canal value={fCanal} onChange={(e) => setFCanal(e.target.value)} className={campo + " cursor-pointer"}>{canais.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>
          <label className={rotulo + " md:col-span-2"}>Afiliado (user)
            <input data-am-afiliado list="amostras-afiliados-vistos" value={fAfil} onChange={(e) => setFAfil(e.target.value)} placeholder="Ex.: FeFe13" className={campo} />
            <datalist id="amostras-afiliados-vistos">{afiliadosVistos.map((n) => <option key={n} value={n} />)}</datalist>
          </label>
          <label className={rotulo}>SKU do produto
            <input data-am-sku value={fSku} onChange={(e) => setFSku(e.target.value)} placeholder="Ex.: 30001" className={campo} />
          </label>
          <label className={rotulo}>Quantidade
            <input data-am-qtd type="number" min={1} step={1} value={fQtd} onChange={(e) => setFQtd(e.target.value)} className={campo} />
          </label>
          <label className={rotulo}>Data do envio
            <input data-am-data type="date" max={hoje} value={fData} onChange={(e) => setFData(e.target.value)} className={campo} />
          </label>
        </div>
        {previa && (
          <p data-am-previa className={`text-xs ${previa.custo === null ? "text-amber-300" : "text-emerald-300"}`}>
            {previa.produto ? `${previa.produto} · ` : ""}{previa.custo === null ? "SKU sem custo na base de custos: o custo desse envio ficará em branco até cadastrar." : `custo unitário ${R$(previa.custo)}${previa.aproximado ? " (de uma variação do SKU)" : ""} · ${R$(previa.custo * (Number(fQtd) > 0 ? Number(fQtd) : 1))} no envio`}
          </p>
        )}
        <label className={rotulo}>Observação (opcional)
          <input data-am-obs value={fObs} onChange={(e) => setFObs(e.target.value)} maxLength={200} className={campo} />
        </label>
        {erros.length > 0 && <ul data-am-erros className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">{erros.map((e) => <li key={e}>{e}</li>)}</ul>}
        <button type="submit" data-am-salvar disabled={salvando} className="px-5 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer disabled:opacity-40">{salvando ? "Registrando…" : "Registrar envio"}</button>
      </form>

      {/* retorno por afiliado */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3" data-am-por-afiliado>
        <div>
          <h3 className="text-sm font-black text-white">🏆 Retorno por afiliado</h3>
          <p className="text-[11px] text-slate-500">Vendas do afiliado desde o 1º envio. “Outros produtos” mostra o peso dele além do que foi enviado.</p>
        </div>
        {porAfiliado.length === 0 ? <p data-am-vazio className="text-xs text-slate-500 py-4 text-center">{carregado ? "Nenhuma amostra registrada ainda." : "Carregando…"}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-[10px] uppercase text-slate-500 border-b border-slate-800">
                {["Afiliado", "Canal", "Envios", "Custo", "Vendas após o envio", "Do produto enviado", "De outros produtos", "% outros", "Retorno", "Resultado após custo"].map((h, i) => <th key={h} className={`py-2 px-2 ${i < 2 ? "text-left" : "text-right"}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {porAfiliado.slice(pa.inicio, pa.fim).map((x) => (
                  <tr key={x.canal + x.afiliado} data-am-afil-linha={normHandle(x.afiliado)} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                    <td className="py-2 px-2 font-bold text-white">{x.afiliado}<div className="text-[10px] text-slate-500 font-normal">{x.skus.join(", ")} · desde {dataBR(x.primeiroEnvio)}</div></td>
                    <td className="py-2 px-2 text-slate-400">{x.canal}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{x.envios} ({x.unidadesEnviadas} un.)</td>
                    <td className="py-2 px-2 text-right text-amber-300">{R$(x.custo)}{x.semCusto > 0 && <span title="Há envio sem custo na base" className="ml-1 text-rose-300">⚠</span>}</td>
                    <td className="py-2 px-2 text-right font-bold text-emerald-300">{R$(x.receita)}</td>
                    <td className="py-2 px-2 text-right text-sky-300">{R$(x.receitaSku)}</td>
                    <td className="py-2 px-2 text-right text-purple-300">{R$(x.receitaOutros)}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{x.receita > 0 ? PCT(x.pctOutros) : "—"}</td>
                    <td className="py-2 px-2 text-right font-bold text-white">{X(x.roi)}</td>
                    <td className={`py-2 px-2 text-right font-bold ${x.lucro !== null && x.lucro < 0 ? "text-rose-300" : "text-emerald-300"}`}>{x.lucro === null ? "—" : R$(x.lucro)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Paginacao total={porAfiliado.length} pagina={pgAfil.pagina} tamanho={pgAfil.tamanho} onPagina={pgAfil.setPagina} onTamanho={pgAfil.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="afiliados" />
      </div>

      {/* cada envio */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3" data-am-envios>
        <div>
          <h3 className="text-sm font-black text-white">📋 Amostras enviadas</h3>
          <p className="text-[11px] text-slate-500">Retorno de cada envio: vendas do afiliado a partir do dia do envio (data de faturamento do pedido).</p>
        </div>
        {visiveis.length === 0 ? <p className="text-xs text-slate-500 py-4 text-center">Nenhum envio neste filtro.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-[10px] uppercase text-slate-500 border-b border-slate-800">
                {["Envio", "Canal", "Afiliado", "SKU / produto", "Qtd", "Custo", "Vendas após o envio", "Do produto enviado", "De outros produtos", "Retorno", "Resultado após custo", ""].map((h, i) => <th key={h + i} className={`py-2 px-2 ${i < 4 ? "text-left" : "text-right"}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {visiveis.slice(pm.inicio, pm.fim).map((a) => {
                  const r = retornos.get(String(a.id))!;
                  return (
                    <tr key={a.id} data-am-envio={a.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                      <td className="py-2 px-2 text-slate-300 whitespace-nowrap">{dataBR(a.data_envio)}</td>
                      <td className="py-2 px-2 text-slate-400">{a.canal}</td>
                      <td className="py-2 px-2 font-bold text-white">{a.afiliado}{a.observacao && <div className="text-[10px] text-slate-500 font-normal">{a.observacao}</div>}</td>
                      <td className="py-2 px-2 text-slate-300">{a.sku}<div className="text-[10px] text-slate-500">{r.produto}</div></td>
                      <td className="py-2 px-2 text-right text-slate-300">{a.quantidade}</td>
                      <td className="py-2 px-2 text-right text-amber-300">{r.custo === null ? <span className="text-rose-300" title="SKU sem custo na base">sem custo</span> : R$(r.custo)}{r.custoAproximado && <span title="Custo de uma variação do SKU" className="ml-1 text-slate-500">~</span>}</td>
                      <td className="py-2 px-2 text-right font-bold text-emerald-300">{R$(r.receita)}<div className="text-[10px] text-slate-500 font-normal">{r.pedidos} pedido(s)</div></td>
                      <td className="py-2 px-2 text-right text-sky-300">{R$(r.receitaSku)}</td>
                      <td className="py-2 px-2 text-right text-purple-300">{R$(r.receitaOutros)}{r.receita > 0 && <div className="text-[10px] text-slate-500">{PCT(r.pctOutros)}</div>}</td>
                      <td className="py-2 px-2 text-right font-bold text-white">{X(r.roi)}</td>
                      <td className={`py-2 px-2 text-right font-bold ${r.lucro !== null && r.lucro < 0 ? "text-rose-300" : "text-emerald-300"}`}>{r.lucro === null ? "—" : R$(r.lucro)}</td>
                      <td className="py-2 px-2 text-right"><button type="button" data-am-excluir onClick={() => excluir(a)} title="Excluir envio" className="text-slate-500 hover:text-rose-400 cursor-pointer">🗑️</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Paginacao total={visiveis.length} pagina={pgAm.pagina} tamanho={pgAm.tamanho} onPagina={pgAm.setPagina} onTamanho={pgAm.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="envios" />
      </div>
    </div>
  );
}
