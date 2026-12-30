"use client";
// Área do gestor: (1) desempenho dos analistas no período (faturamento bruto e líquido, SKUs excluídos, cadastros feitos e que faltam; os mesmos números do Ranking)
// e (2) SKUs com estoque que têm menos de 5 fotos no Tiny (a contagem vem da API do Tiny, produto a produto, pelo botão "Verificar fotos").
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { supabase } from "../../lib/supabase";
import { useNomes } from "../../lib/nomes";
import { acessoTotal } from "../../lib/perfis";
import Navbar from "../components/Navbar";
import { calcularResumoCanais, TABELAS_RESUMO } from "../../lib/resumoCanais";
import { agruparPorAnalista, calcularFaltamPorCanal, chaveCanal, contarEventosPorCanal, eventosDeCadastro, formatar, mesesTerminandoEm, totalizar, type EventoCadastro, type ExtraCadastro } from "../../lib/ranking";
import { carregarParaExclusao } from "../../lib/skusExclusao";
import { canalDasLivesDoBanco, pedidosDeLive, removerVendasDeLive } from "../../lib/rankingFiltros";
import { OPCOES_PERIODO, descreverPeriodo, hojeSP, resolverPeriodo, type PeriodoSel, type TipoPeriodo } from "../../lib/periodoRanking";
import PrazosEntregas from "./PrazosEntregas";
import ConfigTarefasAdmin from "../components/ConfigTarefasAdmin";
import RoboVisitaGestor from "../components/RoboVisitaGestor";
import SaudeHub from "../components/SaudeHub";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { MIN_FOTOS, SEM_MARCA, aVerificar, agruparPorPai, chaveSku, faltamFotos, filtrarLinhas, marcasDasLinhas, montarLinhas, resumirFotos, type FotoLida, type PaiInfo, type ProdutoTiny } from "../../lib/areaGestor";

async function buscarTudo(tabela: string, colunas = "*", filtro?: (q: any) => any): Promise<any[]> {
  const todas: any[] = [];
  for (let de = 0; ; de += 1000) {
    let q: any = supabase.from(tabela).select(colunas); if (filtro) q = filtro(q);
    const { data, error } = await q.order("id", { ascending: true }).range(de, de + 999);
    if (error || !data) break;
    todas.push(...data);
    if (data.length < 1000) break;
  }
  return todas;
}
/** Igual a buscarTudo, para tabelas sem coluna "id" (sem ordenar, como o Ranking faz). */
async function buscarSemId(tabela: string, colunas = "*", filtro?: (q: any) => any): Promise<any[]> {
  const todas: any[] = [];
  for (let de = 0; ; de += 1000) {
    let q: any = supabase.from(tabela).select(colunas); if (filtro) q = filtro(q);
    const { data, error } = await q.range(de, de + 999);
    if (error || !data) break;
    todas.push(...data);
    if (data.length < 1000) break;
  }
  return todas;
}

const mesAtual = () => hojeSP().slice(0, 7);
const dinheiro = (v: number) => formatar(v, "moeda");
const num = (v: number) => formatar(v, "num");
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const usuario = (): { email: string; perfil: string; paginas: string[] } | null => {
  try { const u = JSON.parse(localStorage.getItem("usuario_logado") || "null"); return u ? { email: String(u.email || "").trim().toLowerCase(), perfil: String(u.perfil || ""), paginas: Array.isArray(u.paginas_permitidas) ? u.paginas_permitidas : [] } : null; } catch { return null; }
};
const campo = "bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500 cursor-pointer";
const rotuloMes = (m: string) => resolverPeriodo({ tipo: "mes", mes: m, inicio: "", fim: "" }).rotulo;

type AbaGestor = "entregas" | "faturamento" | "visita" | "ajustes" | "saude";
const ABAS: { id: AbaGestor; rotulo: string }[] = [
  { id: "entregas", rotulo: "📋 Entregas" },
  { id: "faturamento", rotulo: "💰 Faturamento" },
  { id: "visita", rotulo: "🚶 Visitar colaboradores" },
  { id: "ajustes", rotulo: "🛠️ Ajustes e-commerce" },
  { id: "saude", rotulo: "🩺 Saúde do Hub" },
];

export default function AreaGestorPage() {
  useNomes();
  const router = useRouter();
  const [pronto, setPronto] = useState(false);
  const [permitido, setPermitido] = useState(false);
  const [email, setEmail] = useState("");
  const [editarTarefaId, setEditarTarefaId] = useState<string | null>(null);   // ?editar=<id>: vem do lápis das tarefas no Início

  // ---------------- desempenho dos analistas ----------------
  const [aba, setAba] = useState<AbaGestor>("entregas");
  function trocarAba(a: AbaGestor) {
    setAba(a);
    try { localStorage.setItem("gestor_aba", a); const u = new URL(window.location.href); u.searchParams.set("aba", a); u.searchParams.delete("editar"); window.history.replaceState(null, "", u.toString()); } catch { /* sem storage */ }
  }
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [db, setDb] = useState<Record<string, any[]>>({});
  const [mapeamentos, setMapeamentos] = useState<{ email: string; canal: string }[]>([]);
  const [livesBase, setLivesBase] = useState<any[]>([]);
  const [cad, setCad] = useState<{ faltam: Map<string, number>; feitos: EventoCadastro[]; excluidos: EventoCadastro[] } | null>(null);
  const [sel, setSel] = useState<PeriodoSel>(() => ({ tipo: "mes", mes: mesAtual(), inicio: "", fim: "" }));
  const [fora, setFora] = useState<Set<string>>(() => new Set(["shein"]));   // mesmas preferências do Ranking (canais de fora e TikTok com/sem lives)
  const [comLives, setComLives] = useState(true);

  // ---------------- fotos ----------------
  const [produtos, setProdutos] = useState<ProdutoTiny[]>([]);
  const [fotos, setFotos] = useState<FotoLida[]>([]);
  const [pais, setPais] = useState<Map<string, PaiInfo>>(() => new Map());
  const [estoqueEm, setEstoqueEm] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"abaixo" | "nao" | "todos">("abaixo");
  const [busca, setBusca] = useState("");
  const [marcaSel, setMarcaSel] = useState("");                 // "" = todas as marcas
  const [estMin, setEstMin] = useState(""); const [estMax, setEstMax] = useState("");   // faixa de estoque (vazio = sem limite)
  const [marcas, setMarcas] = useState<Map<string, string>>(() => new Map());
  const pagFotos = usePaginacao("gestor_fotos", 20);        // 10, 20, 50 ou todos os produtos pai por página
  const [rodando, setRodando] = useState(false);
  const parar = useRef(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    const u = usuario();
    if (!u) { router.push("/login"); return; }
    try {
      const q = new URLSearchParams(window.location.search); setEditarTarefaId(q.get("editar"));
      // ?aba=tarefas e ?editar=<id> (vindos do Início) abrem as Entregas; senão vale ?aba=, depois a última aba usada
      const pedida = q.get("aba"); const guardada = localStorage.getItem("gestor_aba");
      const inicial: AbaGestor = q.get("editar") || pedida === "tarefas" ? "entregas" : (ABAS.find((a) => a.id === pedida)?.id || ABAS.find((a) => a.id === guardada)?.id || "entregas");
      setAba(inicial);
      if (q.get("aba") === "tarefas") setTimeout(() => document.querySelector("[data-secao=config-tarefas]")?.scrollIntoView({ block: "start" }), 400);
    } catch { /* sem query */ }
    setEmail(u.email); setPermitido(acessoTotal(u.perfil)); setPronto(true);   // só administradores (acesso total)
    try {
      const f = localStorage.getItem("ranking_canais_fora"); if (f !== null) { const v = JSON.parse(f); if (Array.isArray(v)) setFora(new Set(v.filter((x) => typeof x === "string"))); }
      if (localStorage.getItem("ranking_com_lives") === "0") setComLives(false);
    } catch { /* sem preferência: Shein de fora e TikTok com lives */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lerFotos() {
    const [p, f, pa] = await Promise.all([
      buscarTudo("best_produtos", "id,sku,nome,situacao,tipo_variacao,id_pai,estoque_saldo,estoque_em", (q) => q.eq("situacao", "A").gt("estoque_saldo", 0)),
      buscarTudo("fotos_tiny", "id,qtd_fotos,verificado_em"),
      buscarTudo("best_produtos", "id,sku,nome", (q) => q.eq("tipo_variacao", "P")),
    ]);
    setProdutos(p as ProdutoTiny[]); setFotos(f as FotoLida[]);
    setPais(new Map((pa as any[]).map((x) => [String(x.id), { id: String(x.id), sku: String(x.sku || ""), nome: String(x.nome || "") }])));
    setEstoqueEm(p.reduce((m: string, x: any) => ((x.estoque_em || "") > m ? x.estoque_em : m), "") || null);
  }
  /** Marca de cada SKU vem da tabela de custos (a mesma usada em Novos cadastros). Lida uma vez: não muda durante a verificação. */
  async function lerMarcas() {
    const t = await buscarTudo("tabela_custos_skus", "sku,marca");
    const m = new Map<string, string>();
    t.forEach((x: any) => { const marca = String(x.marca || "").trim(); if (marca && x.sku) m.set(chaveSku(x.sku), marca); });
    setMarcas(m);
  }

  useEffect(() => {
    if (!pronto || !permitido) return;
    let vivo = true;
    (async () => {
      try {
        const [tabelas, map, lives, adsLanc] = await Promise.all([
          Promise.all(TABELAS_RESUMO.map(async (t) => [t, await buscarSemId(t)] as const)),
          supabase.from("home_responsaveis_canais").select("*"),
          buscarSemId("vendas_lives_separadas", "id_pedido, canal").catch(() => [] as any[]),
          buscarSemId("ads_campanhas_lancamentos", "canal, mes_referencia, investimento").catch(() => [] as any[]),
        ]);
        if (!vivo) return;
        const r: Record<string, any[]> = {}; tabelas.forEach(([t, l]) => { r[t] = l; }); r.ads_campanhas_lancamentos = adsLanc;
        setDb(r); setLivesBase(lives);
        setMapeamentos(((map.data as any[]) || []).map((m) => ({ email: String(m.email || "").trim().toLowerCase(), canal: String(m.canal || "") })));
        const canais = Array.from(new Set((r.config_regras_canais || []).map((c: any) => String(c.canal || "").trim()).filter(Boolean)));
        const [base, status, presentes, paraExclusao, cfgOcultos, feitos, excluidos] = await Promise.all([
          buscarSemId("cadastros_base_tiny", "sku, estoque"),
          buscarSemId("status_skus_catalogo", "sku, status"),
          buscarSemId("mapeamento_canais_skus", "canal, sku", (q) => q.eq("presente", true)),
          carregarParaExclusao(),
          supabase.from("config_regras_tiny").select("coluna").eq("campo", "mapa_canais_ocultos").maybeSingle(),
          buscarSemId("cadastros_feitos", "canal, feito_em").catch(() => [] as any[]),
          buscarSemId("skus_exclusao_canais", "canal, excluido_em").catch(() => [] as any[]),
        ]);
        const ocultos = new Set(String((cfgOcultos as any).data?.coluna ?? "").split(",").map((x) => x.trim()).filter(Boolean));
        if (vivo) setCad({ faltam: calcularFaltamPorCanal(canais, { base, status, presentes, paraExclusao, ocultos }), feitos: eventosDeCadastro(feitos, "feito_em"), excluidos: eventosDeCadastro(excluidos, "excluido_em") });
      } catch (e: any) { if (vivo) setErro(e?.message || String(e)); }
      if (vivo) setCarregando(false);
    })();
    lerFotos().catch((e) => setAviso({ ok: false, texto: "Não consegui ler os produtos: " + (e?.message || e) }));
    lerMarcas().catch(() => undefined);   // sem marcas, o filtro só mostra "(sem marca)"
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, permitido]);

  const hoje = hojeSP();
  const periodo = useMemo(() => resolverPeriodo(sel, hoje), [sel, hoje]);
  const canalLive = useMemo(() => canalDasLivesDoBanco(db), [db]);
  const pedidosLive = useMemo(() => pedidosDeLive(livesBase, canalLive), [livesBase, canalLive]);
  const dbF = useMemo(() => (comLives ? db : removerVendasDeLive(db, pedidosLive, canalLive)), [db, comLives, pedidosLive, canalLive]);
  const resumo = useMemo(() => {
    try { return dbF.vendas_canais ? calcularResumoCanais(dbF, periodo.mesIso, new Date(), periodo.datas).filter((c) => !fora.has(chaveCanal(c.canal))) : []; } catch (e) { console.error(e); return []; }
  }, [dbF, periodo, fora]);
  const extra: ExtraCadastro = useMemo(() => {
    const f = cad ? contarEventosPorCanal(cad.feitos, periodo.inicio, periodo.fim) : new Map<string, number>();
    const e = cad ? contarEventosPorCanal(cad.excluidos, periodo.inicio, periodo.fim) : new Map<string, number>();
    return (canal) => { const k = chaveCanal(canal); return { faltam: cad?.faltam.get(k) || 0, feitos: f.get(k) || 0, excluidos: e.get(k) || 0 }; };
  }, [cad, periodo]);
  const analistas = useMemo(() => agruparPorAnalista(resumo, mapeamentos, () => 0, extra).sort((a, b) => (a.email ? 0 : 1) - (b.email ? 0 : 1) || b.total.bruto - a.total.bruto), [resumo, mapeamentos, extra]);
  const geral = useMemo(() => totalizar(resumo, () => 0, extra), [resumo, extra]);
  const opcoesMes = useMemo(() => mesesTerminandoEm(mesAtual(), 18).reverse(), []);

  // ---------------- fotos: lista e verificação ----------------
  const linhas = useMemo(() => montarLinhas(produtos, fotos, marcas), [produtos, fotos, marcas]);
  const opcoesMarca = useMemo(() => marcasDasLinhas(linhas), [linhas]);
  const res = useMemo(() => resumirFotos(linhas), [linhas]);
  // a lista é por produto pai: a busca também acha o pai (mostra todos os filhos que passam no filtro)
  const grupos = useMemo(() => {
    const filtradas = filtrarLinhas(linhas, { situacao: filtro, busca, marca: marcaSel, estoqueMin: estMin, estoqueMax: estMax }, (l) => { const p = l.idPai ? pais.get(l.idPai) : undefined; return p ? `${p.sku} ${p.nome}` : ""; });
    return agruparPorPai(filtradas, pais);
  }, [linhas, filtro, busca, pais, marcaSel, estMin, estMax]);
  const pagAnalistas = usePaginacao("gestor_analistas", 20);
  const paginaAnalistas = useMemo(() => { const p = paginar(analistas.length, pagAnalistas.pagina, pagAnalistas.tamanho); return { ...p, itens: analistas.slice(p.inicio, p.fim) }; }, [analistas, pagAnalistas.pagina, pagAnalistas.tamanho]);
  const paginaFotos = useMemo(() => { const p = paginar(grupos.length, pagFotos.pagina, pagFotos.tamanho); return { ...p, itens: grupos.slice(p.inicio, p.fim) }; }, [grupos, pagFotos.pagina, pagFotos.tamanho]);

  async function verificar(modo: "pendentes" | "abaixo") {
    setRodando(true); parar.current = false; setAviso(null);
    const total = aVerificar(linhas, modo).length;
    if (!total) { setAviso({ ok: true, texto: modo === "abaixo" ? "Nenhum produto com menos de 5 fotos ou ainda sem leitura." : "Todos os produtos com estoque já foram lidos." }); setRodando(false); return; }
    const ignorar: string[] = []; const falhas: { id: string; sku: string; msg: string }[] = []; let feitos = 0, esperas = 0;
    setProgresso({ feitos: 0, total });
    try {
      while (!parar.current) {
        const r = await fetch("/api/tiny-fotos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, modo, min: MIN_FOTOS, ignorar }) });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) { setAviso({ ok: false, texto: String(j?.erro || `O servidor respondeu com erro ${r.status}.`) }); break; }
        feitos += j.feitos || 0;
        (j.erros || []).forEach((e: any) => { ignorar.push(e.id); falhas.push(e); });
        setProgresso({ feitos, total });
        await lerFotos().catch(() => undefined);
        if (j.limite) {
          if (++esperas > 40) { setAviso({ ok: false, texto: "O Tiny continuou pedindo pausa. Tente de novo em alguns minutos." }); break; }
          for (let s = Math.min(Number(j.esperarS) || 60, 90); s > 0 && !parar.current; s--) { setAviso({ ok: true, texto: `O Tiny pediu uma pausa. Continuo em ${s}s…` }); await new Promise((ok) => setTimeout(ok, 1000)); }
          setAviso(null); continue;
        }
        if (!(j.restantes > 0) || (!j.feitos && !(j.erros || []).length)) break;
      }
      setAviso({ ok: falhas.length === 0, texto: `${parar.current ? "Parado. " : ""}${num(feitos)} produto(s) lido(s) no Tiny.${falhas.length ? ` ${falhas.length} ${falhas.length === 1 ? "não pôde ser lido" : "não puderam ser lidos"} (${falhas.slice(0, 5).map((f) => f.sku || f.id).join(", ")}${falhas.length > 5 ? "…" : ""}): ${falhas[0].msg}` : ""}` });
    } catch (e: any) { setAviso({ ok: false, texto: "Erro ao ler as fotos: " + (e?.message || e) }); }
    setRodando(false); setProgresso(null);
  }

  function baixarExcel() {
    const dados = grupos.flatMap((g) => g.filhos.map((l) => ({ "SKU do pai": g.id ? g.sku : "", "Produto pai": g.id ? g.nome : "(produto simples)", SKU: l.sku, Produto: l.nome, Estoque: l.estoque, "Fotos no Tiny": l.qtd ?? "não verificado", "Marca": l.marca, "Fotos faltantes": faltamFotos(l) ?? "não verificado", "Lido em": quando(l.verificadoEm) })));
    const ws = XLSX.utils.json_to_sheet(dados); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Fotos");
    XLSX.writeFile(wb, `fotos_tiny_${hoje}.xlsx`);
  }

  if (!pronto) return null;
  const th = "px-3 py-2 text-right text-[10px] font-bold uppercase text-slate-500";
  const td = "px-3 py-2 text-right text-sm text-slate-200 tabular-nums";
  const cartao = (rot: string, v: string, dica?: string, marca?: string) => (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3" {...(marca ? { [marca]: true } : {})}><p className="text-[10px] font-bold uppercase text-slate-500">{rot}</p><p className="text-xl font-black text-white">{v}</p>{dica && <p className="text-[10px] text-slate-500 mt-0.5">{dica}</p>}</div>
  );

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">🧭 Área do gestor</h1>
            <p className="text-sm text-slate-400">Entregas das tarefas, faturamento por analista e qualidade dos cadastros no Tiny.</p>
          </div>
          <Navbar />
        </div>

        {!permitido ? <p className="text-sm text-amber-300" data-sem-acesso>A Área do gestor é exclusiva dos administradores.</p> : (<>
          {/* ---------- sub-abas ---------- */}
          <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3" role="tablist" data-gestor-abas>
            {ABAS.map((a) => (
              <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} data-gestor-aba={a.id} onClick={() => trocarAba(a.id)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${aba === a.id ? "bg-purple-700 text-white" : "bg-slate-900 text-slate-300 hover:bg-slate-800"}`}>{a.rotulo}</button>
            ))}
          </div>
          {/* o período vale para Entregas e Faturamento */}
          {aba !== "ajustes" && aba !== "saude" && aba !== "visita" && (
            <div className="flex flex-wrap items-end gap-3 bg-slate-900/60 border border-slate-800 rounded-xl px-4 py-3" data-barra-periodo>
              <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">Período
                <select data-tipo-periodo value={sel.tipo} onChange={(e) => { const tipo = e.target.value as TipoPeriodo; setSel(tipo === "custom" ? { ...sel, tipo, inicio: sel.inicio || periodo.inicio, fim: sel.fim || periodo.fim } : { ...sel, tipo }); }} className={campo + " block normal-case"}>
                  {OPCOES_PERIODO.map((o) => <option key={o.tipo} value={o.tipo}>{o.rotulo}</option>)}
                </select>
              </label>
              {sel.tipo === "mes" && <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">Mês
                <select data-mes value={sel.mes} onChange={(e) => setSel({ ...sel, mes: e.target.value })} className={campo + " block normal-case"}>{opcoesMes.map((m) => <option key={m} value={m}>{rotuloMes(m)}</option>)}</select>
              </label>}
              {sel.tipo === "custom" && <>
                <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">De<input data-de type="date" value={sel.inicio} max={hoje} onChange={(e) => setSel({ ...sel, inicio: e.target.value })} className={campo + " block"} /></label>
                <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">Até<input data-ate type="date" value={sel.fim} max={hoje} onChange={(e) => setSel({ ...sel, fim: e.target.value })} className={campo + " block"} /></label>
              </>}
              <span className="text-[11px] text-slate-400 pb-2" data-periodo-texto>{descreverPeriodo(periodo)}</span>
            </div>
          )}

          {aba === "faturamento" && (
          <section className="space-y-4" data-secao="desempenho">
            <h2 className="text-lg font-bold text-indigo-300">Desempenho dos analistas</h2>
            {erro && <p className="text-sm text-rose-300">Erro ao carregar: {erro}</p>}
            {carregando ? <p className="text-sm text-slate-400">Carregando os números…</p> : (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full" data-tabela-analistas>
                  <thead className="bg-slate-900"><tr>
                    <th className={th + " !text-left"}>Analista</th><th className={th + " !text-left"}>Canais</th>
                    <th className={th} title="Vendas faturadas no período, antes de devoluções e cancelamentos">Faturamento bruto</th>
                    <th className={th} title="Faturamento já abatido de devoluções e cancelamentos">Faturamento líquido</th>
                    <th className={th} title="Exclusões de SKU marcadas por canal no período (Mapa de Cadastros > Exclusão)">SKUs excluídos</th>
                    <th className={th} title="Cadastros marcados como feitos no período (Mapa de Cadastros ou Novos produtos)">Cadastros feitos</th>
                    <th className={th} title="SKUs com estoque que ainda não estão cadastrados nos canais do analista (posição de hoje)">Faltam cadastrar</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    {paginaAnalistas.itens.map((a) => (
                      <tr key={a.email || "sem"} data-analista={a.email || "sem"} className={a.email ? "" : "opacity-60"}>
                        <td className="px-3 py-2 text-sm font-semibold text-white">{a.nome}</td>
                        <td className="px-3 py-2 text-xs text-slate-400">{a.canais.map((c) => c.canal).join(", ")}</td>
                        <td className={td} data-bruto>{dinheiro(a.total.bruto)}</td><td className={td} data-liquido>{dinheiro(a.total.faturado)}</td>
                        <td className={td} data-excluidos>{cad ? num(a.total.cadExcluidos) : "…"}</td><td className={td} data-feitos>{cad ? num(a.total.cadFeitos) : "…"}</td><td className={td} data-faltam>{cad ? num(a.total.cadFaltam) : "…"}</td>
                      </tr>
                    ))}
                    {!analistas.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-xs text-slate-500">Nenhum analista com canais vinculados ainda (vincule os canais na tela Início).</td></tr>}
                  </tbody>
                  <tfoot className="bg-slate-900"><tr data-total>
                    <td className="px-3 py-2 text-sm font-bold text-white" colSpan={2}>Total da empresa</td>
                    <td className={td + " font-bold"}>{dinheiro(geral.bruto)}</td><td className={td + " font-bold"}>{dinheiro(geral.faturado)}</td>
                    <td className={td + " font-bold"}>{cad ? num(geral.cadExcluidos) : "…"}</td><td className={td + " font-bold"}>{cad ? num(geral.cadFeitos) : "…"}</td><td className={td + " font-bold"}>{cad ? num(geral.cadFaltam) : "…"}</td>
                  </tr></tfoot>
                </table>
              </div>
            )}
            {!carregando && <Paginacao total={analistas.length} pagina={paginaAnalistas.pagina} tamanho={pagAnalistas.tamanho} onPagina={pagAnalistas.setPagina} onTamanho={pagAnalistas.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="analistas" />}
            <p className="text-[11px] text-slate-500">Os números são os mesmos do Ranking e respeitam o que está escolhido lá (canais de fora, TikTok com ou sem lives). “Faltam cadastrar” é a posição de hoje, não varia com o período.</p>
          </section>

          )}

          {aba === "entregas" && (<>
            {/* ---------- entregas no prazo x atrasos ---------- */}
            <PrazosEntregas inicio={periodo.inicio} fim={periodo.fim} rotuloPeriodo={descreverPeriodo(periodo)} />

            {/* ---------- tarefas e configurações do administrador (alimentam a aba Início) ---------- */}
            <ConfigTarefasAdmin email={email} editarId={editarTarefaId} />
          </>)}

          {/* ---------- o robô visita os colaboradores escolhidos ---------- */}
          {aba === "visita" && <div className="bg-slate-900/90 p-6 rounded-2xl border border-cyan-900/40 shadow-xl" data-secao="visita"><RoboVisitaGestor /></div>}

          {aba === "saude" && <div className="bg-slate-900/90 p-6 rounded-2xl border border-emerald-900/40 shadow-xl"><SaudeHub /></div>}

          {/* ---------- ajustes e-commerce: fotos dos cadastros ---------- */}
          {aba === "ajustes" && (
          <section className="space-y-4" data-secao="fotos">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-bold text-indigo-300 mr-2">Fotos dos cadastros no Tiny</h2>
              <button type="button" data-verificar-pendentes disabled={rodando || !res.naoVerificados} onClick={() => verificar("pendentes")} className="px-4 py-2 rounded-lg text-sm font-semibold bg-sky-700 hover:bg-sky-600 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">📷 Verificar fotos{res.naoVerificados ? ` (${num(res.naoVerificados)} sem leitura)` : ""}</button>
              <button type="button" data-verificar-abaixo disabled={rodando || (!res.abaixo && !res.naoVerificados)} onClick={() => verificar("abaixo")} className="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">🔁 Reverificar os com menos de {MIN_FOTOS}</button>
              {rodando && <button type="button" data-parar onClick={() => { parar.current = true; }} className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-800 hover:bg-rose-700 text-white cursor-pointer">Parar</button>}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {cartao("SKUs com estoque", num(res.comEstoque), estoqueEm ? `estoque lido em ${quando(estoqueEm)}` : undefined, "data-card-estoque")}
              {cartao("Já verificados", num(res.verificados), `${num(res.naoVerificados)} sem leitura`, "data-card-verificados")}
              {cartao(`Menos de ${MIN_FOTOS} fotos`, num(res.abaixo), "entre os verificados", "data-card-abaixo")}
              {cartao("Sem nenhuma foto", num(res.semFoto), undefined, "data-card-zero")}
              {cartao(`${MIN_FOTOS} fotos ou mais`, num(res.ok), undefined, "data-card-ok")}
            </div>
            {progresso && <div data-progresso><div className="h-2 rounded bg-slate-800"><div className="h-2 rounded bg-sky-500" style={{ width: `${Math.min(100, (progresso.feitos / Math.max(1, progresso.total)) * 100)}%` }} /></div><p className="text-[11px] text-slate-400 mt-1">{num(progresso.feitos)} de {num(progresso.total)} lidos no Tiny. O Tiny libera 30 leituras por minuto; pode deixar a página aberta.</p></div>}
            {aviso && <p data-aviso-fotos className={`text-sm rounded-lg p-3 border ${aviso.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-rose-300 border-rose-900 bg-rose-950/30"}`}>{aviso.texto}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <select data-filtro-fotos value={filtro} onChange={(e) => { setFiltro(e.target.value as any); pagFotos.voltarAoInicio(); }} className={campo}>
                <option value="abaixo">Só com menos de {MIN_FOTOS} fotos</option><option value="nao">Ainda sem leitura</option><option value="todos">Todos com estoque</option>
              </select>
              <input data-busca-fotos value={busca} onChange={(e) => { setBusca(e.target.value); pagFotos.voltarAoInicio(); }} placeholder="Buscar por SKU, nome ou pai" className={campo + " w-64 cursor-text"} />
              <select data-filtro-marca value={marcaSel} onChange={(e) => { setMarcaSel(e.target.value); pagFotos.voltarAoInicio(); }} className={campo} title="Marca do produto (tabela de custos)">
                <option value="">Todas as marcas</option>
                {opcoesMarca.map((m) => <option key={m.marca} value={m.marca}>{m.marca} ({num(m.qtd)})</option>)}
              </select>
              <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-slate-500">Estoque de
                <input data-estoque-min type="number" min="0" inputMode="numeric" value={estMin} onChange={(e) => { setEstMin(e.target.value); pagFotos.voltarAoInicio(); }} placeholder="mín." className={campo + " w-20 cursor-text normal-case"} />
                até <input data-estoque-max type="number" min="0" inputMode="numeric" value={estMax} onChange={(e) => { setEstMax(e.target.value); pagFotos.voltarAoInicio(); }} placeholder="máx." className={campo + " w-20 cursor-text normal-case"} />
              </label>
              {(marcaSel || estMin || estMax) && <button type="button" data-limpar-filtros onClick={() => { setMarcaSel(""); setEstMin(""); setEstMax(""); pagFotos.voltarAoInicio(); }} className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer">Limpar filtros</button>}
              <span className="text-xs text-slate-400" data-qtd-lista>{num(grupos.filter((g) => g.id).length)} pai(s) · {num(grupos.reduce((a, g) => a + g.filhos.length, 0))} SKU(s) · {num(grupos.reduce((a, g) => a + g.faltam, 0))} foto(s) faltando</span>
              <button type="button" data-baixar-fotos disabled={!grupos.length} onClick={baixarExcel} className="ml-auto px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer disabled:opacity-40">⬇️ Baixar Excel</button>
            </div>
            <div className="space-y-3" data-lista-pais>
              {paginaFotos.itens.map((g) => (
                <div key={g.id || "simples"} data-pai={g.id ? g.sku : "simples"} className="rounded-xl border border-slate-800 overflow-hidden">
                  <div className="bg-slate-900 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-xs font-mono text-indigo-300">{g.id ? g.sku : "—"}</span>
                    <span className="text-sm font-semibold text-white">{g.nome}</span>
                    <span className="text-[11px] text-slate-400 ml-auto" data-resumo-pai>{num(g.filhos.length)} {g.id ? (g.filhos.length === 1 ? "variação" : "variações") : "produto(s)"} com estoque · {g.faltam > 0 ? <b className="text-amber-300" data-faltam-pai>faltam {num(g.faltam)} foto(s) em {num(g.abaixo)}</b> : <span className="text-emerald-300" data-faltam-pai>sem fotos faltando</span>}{g.naoLidos > 0 && <span className="text-slate-500"> · {num(g.naoLidos)} sem leitura</span>}</span>
                  </div>
                  <table className="w-full" data-tabela-fotos>
                    <thead><tr><th className={th + " !text-left"}>SKU</th><th className={th + " !text-left"}>{g.id ? "Variação" : "Produto"}</th><th className={th}>Estoque</th><th className={th}>Fotos</th><th className={th}>Faltam</th><th className={th}>Lido em</th></tr></thead>
                    <tbody className="divide-y divide-slate-800">
                      {g.filhos.map((l) => { const f = faltamFotos(l); return (
                        <tr key={l.id} data-foto-sku={l.sku}>
                          <td className="px-3 py-2 text-xs font-mono text-slate-200">{l.sku}</td><td className="px-3 py-2 text-xs text-slate-300">{l.nome}</td>
                          <td className={td}>{num(l.estoque)}</td>
                          <td className={td + (l.qtd === null ? " text-slate-500" : l.qtd === 0 ? " text-rose-400 font-bold" : l.qtd < MIN_FOTOS ? " text-amber-300 font-bold" : " text-emerald-300")} data-qtd-fotos>{l.qtd === null ? "—" : l.qtd}</td>
                          <td className={td + (f ? " text-amber-300 font-bold" : " text-slate-500")} data-faltam-fotos>{f === null ? "—" : f}</td>
                          <td className="px-3 py-2 text-right text-[11px] text-slate-500">{quando(l.verificadoEm)}</td>
                        </tr>
                      ); })}
                    </tbody>
                  </table>
                </div>
              ))}
              {!grupos.length && <p className="rounded-xl border border-slate-800 px-3 py-6 text-center text-xs text-slate-500">{filtro === "abaixo" && res.verificados === 0 ? "Ainda não li nenhum produto no Tiny. Clique em “Verificar fotos”." : "Nenhum produto neste filtro."}</p>}
            </div>
            <Paginacao total={grupos.length} pagina={paginaFotos.pagina} tamanho={pagFotos.tamanho} onPagina={pagFotos.setPagina} onTamanho={pagFotos.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="produtos pai" />
            <p className="text-[11px] text-slate-500">Entram só produtos ativos e com estoque, agrupados pelo produto pai (o pai em si não é contado: o estoque fica em cada variação). “Faltam” é quanto falta para chegar a {MIN_FOTOS} fotos. A contagem é de fotos anexadas ao SKU no Tiny e fica guardada; use “Reverificar” depois de subir fotos.</p>
          </section>
          )}
        </>)}
      </div>
    </div>
  );
}
