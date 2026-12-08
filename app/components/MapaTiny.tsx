"use client";
// Relatórios > Mapa GCA / Mapa Best: os produtos e as notas de uma conta do Tiny (GCA ou Best Fit), lidos pela API v3 e guardados no Supabase.
// A mesma tela serve às duas contas; o que muda (tabelas, conexão, nome) vem de lib/contasTiny.ts.
// A v3 ainda não tem rota de anúncios; por isso a coluna Canais só será preenchida quando o Tiny passar a informar os canais de cada produto.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { CAMPOS_FICHA } from "../../lib/fichaTecnica";
import { SITUACOES_NOTA, lerMapeamentos, nomeDoCanal, type NotaGca, type ProdutoGca } from "../../lib/tinyGca";
import { atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa } from "../../lib/tarefasEmAndamento";
import Navbar from "./Navbar";
import Paginacao from "./Paginacao";
import { paginar } from "../../lib/cadastroCanais";
import { CONTAS, mesAtual, nomeDoMes, type ContaTiny } from "../../lib/contasTiny";

const OPCOES_PAGINA = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const TAMANHO_PADRAO = 20;
const chaveMes = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, "0")}`;
const rotuloMes = (k: string) => { const [a, m] = k.split("-").map(Number); const n = nomeDoMes(m); return `${n.charAt(0).toUpperCase()}${n.slice(1)} de ${a}`; };
const SEM_CANAL = "__sem_canal__";
const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const brl = (n: number | null) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const dataBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const TIPOS: Record<string, string> = { N: "Normal", P: "Pai", V: "Variação" };
const motivosDa = (nome: string, vars: { id: string; segredo: string }): Record<string, { ok: boolean; texto: string }> => ({
  ok: { ok: true, texto: `Conta ${nome} conectada. Já dá para ler os produtos.` },
  negado: { ok: false, texto: "A autorização foi negada no Tiny. Tente conectar de novo." },
  estado: { ok: false, texto: `A conexão não pôde ser confirmada (a página expirou ou foi aberta de outro navegador). Clique em “Conectar à ${nome}” de novo.` },
  erro: { ok: false, texto: "O Tiny não aceitou a conexão. Confira se a URL de redirecionamento cadastrada no aplicativo é exatamente a mostrada abaixo, e se o Client ID e o Client Secret da Vercel são deste aplicativo." },
  sem_config: { ok: false, texto: `Faltam as variáveis ${vars.id} e ${vars.segredo} na Vercel.` },
  sem_servico: { ok: false, texto: "Falta a variável SUPABASE_SERVICE_ROLE_KEY na Vercel (é onde a conexão fica guardada, protegida)." },
});
const campo = "bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const botao = "px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

interface Status { configurado: boolean; servico: boolean; conectado: boolean; conta?: string | null; renovacaoAte?: number | null }

export default function MapaTiny({ conta }: { conta: ContaTiny }) {
  const info = CONTAS[conta];
  const MOTIVOS = useMemo(() => motivosDa(info.nome, info.variaveis), [info]);
  const router = useRouter();
  const [produtos, setProdutos] = useState<ProdutoGca[]>([]);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  const [carregando, setCarregando] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [origem, setOrigem] = useState("");
  const cancelar = useRef(false);
  const [sonda, setSonda] = useState<any[] | null>(null);
  const [sondando, setSondando] = useState(false);
  const [aba, setAba] = useState<"produtos" | "notas" | "editar">("produtos");
  const [notas, setNotas] = useState<any | null>(null);
  const [consultandoNotas, setConsultandoNotas] = useState(false);
  const [nfDe, setNfDe] = useState(""); const [nfAte, setNfAte] = useState(""); const [nfSit, setNfSit] = useState("");
  // Editar: ficha técnica do anúncio
  const [edBusca, setEdBusca] = useState("");
  const [edProd, setEdProd] = useState<ProdutoGca | null>(null);
  const [edContexto, setEdContexto] = useState("");
  const [edTitulo, setEdTitulo] = useState("");
  const [edCampos, setEdCampos] = useState<Record<string, string>>({});
  const [edExtras, setEdExtras] = useState<string[]>([]);
  const [edNovo, setEdNovo] = useState("");
  const [edPorIa, setEdPorIa] = useState<Set<string>>(new Set());
  const [edOcupado, setEdOcupado] = useState<"" | "lendo" | "ia" | "salvando">("");
  const [edSalvoEm, setEdSalvoEm] = useState<string | null>(null);
  const [nfTodas, setNfTodas] = useState<NotaGca[] | null>(null);
  const hoje = useMemo(() => mesAtual(), []);
  const [nfMes, setNfMes] = useState(chaveMes(hoje.ano, hoje.mes));
  const [nfMeses, setNfMeses] = useState<string[]>([chaveMes(hoje.ano, hoje.mes)]);
  const [pgProd, setPgProd] = useState(1); const [tamProd, setTamProd] = useState(TAMANHO_PADRAO);
  const [pgNotas, setPgNotas] = useState(1); const [tamNotas, setTamNotas] = useState(TAMANHO_PADRAO);
  const [nfUltima, setNfUltima] = useState<string | null>(null);
  const [buscandoNotas, setBuscandoNotas] = useState(false);

  const [busca, setBusca] = useState("");
  const [canal, setCanal] = useState("");
  const [situacao, setSituacao] = useState("");
  const [tipo, setTipo] = useState("");
  const [estoqueFiltro, setEstoqueFiltro] = useState("");
  const [lendoEstoque, setLendoEstoque] = useState(false);

  const carregar = useCallback(async () => {
    const [prods, cans] = await Promise.all([
      buscarTudo(info.tabelas.produtos, "id,sku,nome,situacao,tipo_variacao,id_pai,preco,preco_custo,unidade,mapeamentos,canais,detalhado_em,atualizado_em,estoque_saldo,estoque_reservado,estoque_em"),
      supabase.from(info.tabelas.canais).select("id,nome"),
    ]);
    setProdutos(prods as ProdutoGca[]);
    setNomes(new Map(((cans.data || []) as any[]).filter((c) => c.nome).map((c) => [String(c.id), String(c.nome)])));
  }, [info]);

  const chamar = useCallback(async (corpo: any) => {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, conta, email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) { const e: any = new Error(j?.erro || `Erro ${r.status}`); e.reconectar = !!j?.reconectar; throw e; }
    return j;
  }, [conta]);

  useEffect(() => {
    if (!localStorage.getItem("usuario_logado")) { router.push("/login"); return; }
    setOrigem(window.location.origin);
    const v3 = new URLSearchParams(window.location.search).get("v3");
    if (v3 && MOTIVOS[v3]) { setAviso(MOTIVOS[v3]); window.history.replaceState(null, "", info.rota); }
    Promise.all([carregar(), chamar({ acao: "status" }).then(setStatus).catch(() => setStatus(null))])
      .catch((e) => setAviso({ ok: false, texto: "Não consegui carregar os dados: " + (e?.message || e) })).finally(() => setCarregando(false));
  }, [carregar, chamar, router, MOTIVOS, info.rota]);

  /** Lê da conta, pela v3, os produtos ativos e os inativos, de 100 em 100. */
  async function sincronizar() {
    cancelar.current = false; setSincronizando(true); setAviso(null);
    const tarefa = iniciarTarefa(`Lendo a ${info.nome} no Tiny`, "Listando os produtos…");
    let lidos = 0;
    try {
      for (const sit of ["A", "I"]) {
        let offset: number | null = 0;
        while (offset !== null && !cancelar.current) {
          const r: any = await chamar({ acao: "listar", situacao: sit, offset });
          if (r.limite) {
            for (let s = Number(r.esperarS) || 60; s > 0 && !cancelar.current; s--) { atualizarTarefa(tarefa, { detalhe: `O Tiny pediu uma pausa; retomando em ${s}s` }); await dormir(1000); }
            continue;
          }
          lidos += r.lidos || 0;
          atualizarTarefa(tarefa, { detalhe: `Listando produtos ${sit === "A" ? "ativos" : "inativos"} (${lidos} lidos)` });
          offset = r.proximo ?? null;
          if (offset !== null) await dormir(300);
        }
      }
      await carregar();
      if (cancelar.current) { concluirTarefa(tarefa, "Interrompido"); setAviso({ ok: true, texto: `Leitura interrompida; ${lidos} produto(s) lidos.` }); }
      else { concluirTarefa(tarefa, "Concluído"); setAviso({ ok: true, texto: `Leitura concluída: ${lidos} produto(s) da ${info.nome}.` }); }
    } catch (e: any) {
      falharTarefa(tarefa, String(e?.message || e)); setAviso({ ok: false, texto: String(e?.message || e) });
      if (e?.reconectar) chamar({ acao: "status" }).then(setStatus).catch(() => {});
      await carregar().catch(() => {});
    } finally { setSincronizando(false); }
  }

  /** Testa, com a conexão da conta, se o Tiny já libera os anúncios em alguma rota da v3. Só leitura. */
  async function sondar() {
    setSondando(true); setSonda(null);
    try { setSonda((await chamar({ acao: "sondar" })).resultados || []); }
    catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    finally { setSondando(false); }
  }

  const edTodosCampos = useMemo(() => [...CAMPOS_FICHA, ...edExtras.filter((e) => !(CAMPOS_FICHA as readonly string[]).includes(e))], [edExtras]);

  /** Escolhe o produto: carrega a ficha salva (se houver) e lê no Tiny o texto do produto. */
  async function escolherProduto(p: ProdutoGca) {
    setEdProd(p); setEdContexto(""); setEdTitulo(p.nome); setEdCampos({}); setEdExtras([]); setEdPorIa(new Set()); setEdSalvoEm(null); setAviso(null); setEdOcupado("lendo");
    try {
      const { data: salva } = await supabase.from(info.tabelas.fichas).select("campos,atualizado_em").eq("produto_id", p.id).maybeSingle();
      if (salva) {
        const c = (salva as any).campos || {}; setEdCampos(c); setEdSalvoEm((salva as any).atualizado_em);
        setEdExtras(Object.keys(c).filter((k) => !(CAMPOS_FICHA as readonly string[]).includes(k)));
      }
      const r = await chamar({ acao: "produto_detalhe", id: p.id });
      if (r.limite) throw new Error("O Tiny pediu uma pausa; tente de novo em instantes.");
      setEdContexto(r.contexto || ""); if (r.titulo) setEdTitulo(r.titulo);
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); if (e?.reconectar) chamar({ acao: "status" }).then(setStatus).catch(() => {}); }
    finally { setEdOcupado(""); }
  }

  /** Preencher com IA: só preenche campos que ainda estão vazios (o que você digitou não é trocado). */
  async function preencherComIa() {
    setEdOcupado("ia"); setAviso(null);
    try {
      const r = await chamar({ acao: "ficha_ia", contexto: edContexto, campos: edTodosCampos });
      const novos: Record<string, string> = {}; const marcados = new Set(edPorIa);
      Object.entries(r.campos || {}).forEach(([k, v]) => { if (!String(edCampos[k] || "").trim() && String(v || "").trim()) { novos[k] = String(v); marcados.add(k); } });
      setEdCampos((a) => ({ ...a, ...novos })); setEdPorIa(marcados);
      const faltam = edTodosCampos.filter((k) => !String({ ...edCampos, ...novos }[k] || "").trim()).length;
      setAviso({ ok: true, texto: `A IA preencheu ${Object.keys(novos).length} campo(s); ${faltam} ficaram em branco por não estarem na descrição. Revise antes de usar.` });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    finally { setEdOcupado(""); }
  }

  async function salvarFicha() {
    if (!edProd) return;
    setEdOcupado("salvando");
    const limpos = Object.fromEntries(Object.entries(edCampos).filter(([, v]) => String(v || "").trim()).map(([k, v]) => [k, String(v).trim()]));
    const { error } = await supabase.from(info.tabelas.fichas).upsert({ produto_id: edProd.id, sku: edProd.sku, campos: limpos, preenchido_ia: edPorIa.size > 0, atualizado_em: new Date().toISOString() }, { onConflict: "produto_id" });
    setEdOcupado("");
    if (error) return setAviso({ ok: false, texto: "Não consegui salvar a ficha: " + error.message });
    setEdSalvoEm(new Date().toISOString()); setAviso({ ok: true, texto: "Ficha salva no app." });
  }

  async function copiarFicha() {
    const txt = edTodosCampos.filter((k) => String(edCampos[k] || "").trim()).map((k) => `${k}: ${edCampos[k].trim()}`).join("\n");
    try { await navigator.clipboard.writeText(txt); setAviso({ ok: true, texto: "Ficha copiada." }); } catch { setAviso({ ok: false, texto: "Não consegui copiar; selecione o texto à mão." }); }
  }

  /** Notas já guardadas no app para um mês (o atual, se não vier outro). O agendador atualiza o mês atual sozinho. */
  const carregarNotas = useCallback(async (chave: string) => {
    const [ano, mes] = chave.split("-").map(Number);
    const r = await chamar({ acao: "notas_salvas", ano, mes });
    setNfTodas(r.notas || []); setNfUltima(r.ultima || null); setNfMeses(r.meses?.length ? r.meses : [chave]); setNfMes(chave); setPgNotas(1);
  }, [chamar]);

  useEffect(() => { if (aba === "notas" && nfTodas === null && status !== null) carregarNotas(nfMes).catch((e) => setAviso({ ok: false, texto: String(e?.message || e) })); }, [aba, nfTodas, status, carregarNotas, nfMes]);

  const mesCorrente = chaveMes(hoje.ano, hoje.mes);

  /** "Atualizar agora": lê no Tiny SÓ as notas do mês atual (o servidor não aceita outro período) e mostra esse mês. */
  async function atualizarNotas() {
    setBuscandoNotas(true); setAviso(null);
    const tarefa = iniciarTarefa(`Atualizando as notas da ${info.nome}`, `Consultando o Tiny (${rotuloMes(mesCorrente)})…`);
    let lidos = 0;
    try {
      let offset: number | null = 0;
      while (offset !== null) {
        const r: any = await chamar({ acao: "sincronizar_notas", offset });
        if (r.limite) { for (let s = Number(r.esperarS) || 60; s > 0; s--) { atualizarTarefa(tarefa, { detalhe: `O Tiny pediu uma pausa; retomando em ${s}s` }); await dormir(1000); } continue; }
        lidos += r.lidos || 0; atualizarTarefa(tarefa, { detalhe: `${lidos} de ${r.total} nota(s)` });
        offset = r.proximo ?? null; if (offset !== null) await dormir(1500);
      }
      await carregarNotas(mesCorrente); concluirTarefa(tarefa, "Concluído"); setAviso({ ok: true, texto: `${lidos} nota(s) de ${rotuloMes(mesCorrente)} lidas no Tiny.` });
    } catch (e: any) { falharTarefa(tarefa, String(e?.message || e)); setAviso({ ok: false, texto: String(e?.message || e) }); if (e?.reconectar) chamar({ acao: "status" }).then(setStatus).catch(() => {}); }
    finally { setBuscandoNotas(false); }
  }

  function baixarCsv() {
    if (!nfLista) return;
    const cab = ["Nota", "Série", "Emissão", "Situação", "Canal", "Pedido e-commerce", "Pedido canal", "Origem", "Valor", "Chave de acesso"];
    const lin = nfLista.map((n) => [n.numero, n.serie, n.dataEmissao.slice(0, 10), n.situacaoNome, n.canal, n.pedidoEcommerce, n.pedidoCanal, n.origemTipo ? `${n.origemTipo} ${n.origemId}` : "", n.valor === null ? "" : String(n.valor).replace(".", ","), n.chaveAcesso]);
    const csv = [cab, ...lin].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })); a.download = `notas-${conta}-${nfMes}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  /** Testa, só em leitura, o que a v3 devolve de notas fiscais e pedidos e se há ligação entre eles. */
  async function consultarNotas() {
    setConsultandoNotas(true); setNotas(null);
    try { setNotas(await chamar({ acao: "sondar_notas" })); }
    catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    finally { setConsultandoNotas(false); }
  }

  /** Lê o estoque no Tiny (a lista vem de 100 em 100; o que faltar, um por chamada) e atualiza a tela. O servidor também faz isso sozinho. */
  async function atualizarEstoque() {
    cancelar.current = false; setLendoEstoque(true); setAviso(null);
    const tarefa = iniciarTarefa(`Lendo o estoque da ${info.nome}`, "Consultando o Tiny…");
    let feitos = 0, antesDe: string | undefined;
    try {
      for (;;) {
        const r: any = await chamar({ acao: "estoque", antesDe });
        feitos += r.feitos || 0;
        if (r.limite) { for (let s = Number(r.esperarS) || 60; s > 0 && !cancelar.current; s--) { atualizarTarefa(tarefa, { detalhe: `O Tiny pediu uma pausa; retomando em ${s}s` }); await dormir(1000); } if (cancelar.current) break; continue; }
        antesDe = r.antesDe;
        atualizarTarefa(tarefa, { detalhe: `${feitos} lido(s); faltam ${r.restantes}` });
        if (!r.restantes || cancelar.current || !r.feitos) break;
        carregar().catch(() => {});
      }
      await carregar(); concluirTarefa(tarefa, cancelar.current ? "Interrompido" : "Concluído"); setAviso({ ok: true, texto: `Estoque lido para ${feitos} produto(s).` });
    } catch (e: any) { falharTarefa(tarefa, String(e?.message || e)); setAviso({ ok: false, texto: String(e?.message || e) }); await carregar().catch(() => {}); }
    finally { setLendoEstoque(false); }
  }

  async function salvarNome(chave: string, nome: string) {
    const limpo = nome.trim();
    if ((nomes.get(chave) || "") === limpo) return;
    const { error } = await supabase.from(info.tabelas.canais).upsert({ id: chave, nome: limpo, atualizado_em: new Date().toISOString() }, { onConflict: "id" });
    if (error) return setAviso({ ok: false, texto: "Não consegui salvar o nome: " + error.message });
    setNomes((m) => { const n = new Map(m); if (limpo) n.set(chave, limpo); else n.delete(chave); return n; });
  }

  const ativos = useMemo(() => produtos.filter((p) => p.situacao === "A").length, [produtos]);
  const inativos = useMemo(() => produtos.filter((p) => p.situacao === "I").length, [produtos]);
  const variacoes = useMemo(() => produtos.filter((p) => p.tipo_variacao === "V").length, [produtos]);
  const ultimoEstoque = useMemo(() => produtos.reduce((m, p) => ((p.estoque_em || "") > m ? p.estoque_em! : m), ""), [produtos]);
  const ultimaLeitura = useMemo(() => produtos.reduce((m, p) => ((p.detalhado_em || "") > m ? p.detalhado_em! : m), ""), [produtos]);
  // Estoque automático: ao abrir a página, se a última leitura tem mais de 6 h (ou nunca houve), a leitura começa sozinha.
  const autoEstoque = useRef(false);
  useEffect(() => {
    if (autoEstoque.current || carregando || !status?.conectado || produtos.length === 0 || lendoEstoque || sincronizando) return;
    const velho = !ultimoEstoque || Date.now() - new Date(ultimoEstoque).getTime() > 6 * 3600e3;
    autoEstoque.current = true;
    if (velho) atualizarEstoque();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, status, produtos.length, ultimoEstoque, lendoEstoque, sincronizando]);

  const contagemCanais = useMemo(() => {
    const m = new Map<string, number>();
    produtos.forEach((p) => (p.canais || []).forEach((c) => m.set(c, (m.get(c) || 0) + 1)));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [produtos]);
  const temCanais = contagemCanais.length > 0;

  const nfLista = useMemo(() => (nfTodas || []).filter((n) => (!nfDe || n.dataEmissao.slice(0, 10) >= nfDe) && (!nfAte || n.dataEmissao.slice(0, 10) <= nfAte) && (!nfSit || String(n.situacao) === nfSit)), [nfTodas, nfDe, nfAte, nfSit]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => {
      if (q && !(p.sku.toLowerCase().includes(q) || p.nome.toLowerCase().includes(q))) return false;
      if (situacao && (p.situacao || "") !== situacao) return false;
      if (tipo && (p.tipo_variacao || "") !== tipo) return false;
      if (estoqueFiltro === "com" && !((p.estoque_saldo ?? 0) > 0)) return false;
      if (estoqueFiltro === "sem" && !(p.estoque_em && (p.estoque_saldo ?? 0) <= 0 && p.tipo_variacao !== "P")) return false;
      if (estoqueFiltro === "nao" && (p.estoque_em || p.tipo_variacao === "P")) return false;
      if (canal === SEM_CANAL) return !(p.canais || []).length;
      if (canal && !(p.canais || []).includes(canal)) return false;
      return true;
    });
  }, [produtos, busca, canal, situacao, tipo, estoqueFiltro]);

  useEffect(() => { setPgProd(1); }, [busca, canal, situacao, tipo, estoqueFiltro]);
  useEffect(() => { setPgNotas(1); }, [nfDe, nfAte, nfSit]);
  const pagProd = paginar(filtrados.length, pgProd, tamProd);
  const pagNotas = paginar(nfLista.length, pgNotas, tamNotas);
  const cartao = "bg-slate-900/90 p-4 rounded-2xl border border-slate-800";
  const prontoParaLer = !!status?.conectado;

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">{info.titulo}</h1>
            <p className="text-sm font-medium text-slate-400">Produtos e notas da conta {info.nome} do Tiny (API v3)</p>
          </div>
          <Navbar />
        </div>

        {status && (!status.configurado || !status.servico) && (
          <div data-aviso-config className="p-4 rounded-xl border border-amber-900/60 bg-amber-950/40 text-amber-300 text-sm font-semibold space-y-1">
            <p>A conexão com a API v3 do Tiny ainda não está configurada.</p>
            <p className="text-xs font-medium opacity-90">
              {!status.configurado && <>Faltam as variáveis <code className="text-white">{info.variaveis.id}</code> e <code className="text-white">{info.variaveis.segredo}</code> na Vercel. </>}
              {!status.servico && <>Falta a variável <code className="text-white">SUPABASE_SERVICE_ROLE_KEY</code> (é onde a conexão fica guardada, protegida). </>}
              Depois de cadastrar, faça um novo deploy.
            </p>
          </div>
        )}

        {status && status.configurado && status.servico && !status.conectado && (
          <div data-aviso-conectar className="p-4 rounded-xl border border-indigo-900/60 bg-indigo-950/30 text-indigo-200 text-sm space-y-2">
            <p className="font-bold">Conecte o app à conta {info.nome} para ler os produtos.</p>
            <p className="text-xs text-indigo-200/80">Você vai entrar no Tiny com o login da {info.nome} e autorizar o aplicativo. Antes, confira se no aplicativo do Tiny (Configurações › Geral › Aplicativos) a URL de redirecionamento é exatamente:</p>
            <p><code data-redirect className="text-white text-xs break-all">{origem}/api/tiny-v3/callback</code></p>
            <a data-conectar href={`/api/tiny-v3/conectar?conta=${conta}`} className={`${botao} inline-block bg-indigo-600 text-white hover:bg-indigo-500`}>Conectar à {info.nome}</a>
          </div>
        )}

        {aviso && (
          <div data-aviso className={`p-4 rounded-xl border text-sm font-semibold flex items-start justify-between gap-3 ${aviso.ok ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-rose-900/60 bg-rose-950/40 text-rose-300"}`}>
            <span>{aviso.texto}</span>
            <button type="button" onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>
          </div>
        )}

        <div className="flex gap-2" data-abas>
          {([["produtos", "Produtos"], ["notas", "Notas e pedidos"], ["editar", "Editar"]] as const).map(([id, nome]) => (
            <button key={id} data-aba={id} onClick={() => setAba(id)} className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer border ${aba === id ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500"}`}>{nome}</button>
          ))}
        </div>

        {aba === "notas" && (
          <div data-painel-notas className="space-y-4">
            <div className="flex flex-wrap gap-3 items-end bg-slate-900/90 p-4 rounded-2xl border border-slate-800">
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Mês</label>
                <select data-nf-mes value={nfMes} onChange={(e) => { setNfDe(""); setNfAte(""); carregarNotas(e.target.value).catch((er) => setAviso({ ok: false, texto: String(er?.message || er) })); }} className={campo + " cursor-pointer"}>
                  {nfMeses.map((k) => <option key={k} value={k}>{rotuloMes(k)}{k === mesCorrente ? " (atual)" : ""}</option>)}
                </select></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">De</label><input data-nf-de type="date" value={nfDe} min={nfMes + "-01"} max={nfMes + "-31"} onChange={(e) => setNfDe(e.target.value)} className={campo} /></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Até</label><input data-nf-ate type="date" value={nfAte} min={nfMes + "-01"} max={nfMes + "-31"} onChange={(e) => setNfAte(e.target.value)} className={campo} /></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Situação</label>
                <select data-nf-situacao value={nfSit} onChange={(e) => setNfSit(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todas</option>{Object.entries(SITUACOES_NOTA).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                </select></div>
              <button data-buscar-notas onClick={atualizarNotas} disabled={buscandoNotas || !prontoParaLer} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`} title={`Relê no Tiny só as notas de ${rotuloMes(mesCorrente)}`}>{buscandoNotas ? "Atualizando…" : "Atualizar agora"}</button>
              {nfLista.length > 0 && <button data-csv onClick={baixarCsv} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Baixar CSV</button>}
              {!prontoParaLer && <p className="text-[11px] text-amber-300 pb-2">Conecte a {info.nome} primeiro (aba Produtos).</p>}
            </div>
            <p data-nf-ultima className="text-[11px] text-slate-500">{nfUltima ? `Última atualização deste mês: ${dataBr(nfUltima)}. ` : "Nenhuma nota guardada neste mês. "}O app relê o Tiny sozinho, só o mês atual ({rotuloMes(mesCorrente)}), para pegar cancelamentos; “Atualizar agora” faz o mesmo na hora. Meses anteriores mostram só o que já estava guardado e não são relidos.</p>

            {nfTodas && (
              <>
                <p data-nf-conferencia className="text-[11px] text-slate-500">Guardadas em {rotuloMes(nfMes)}: {nfTodas.length} nota(s); com os filtros atuais: {nfLista.length}.</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-nf-resumo>
                  <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Notas</p><p className="text-2xl font-black text-white">{nfLista.length}</p></div>
                  <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Canceladas</p><p className="text-2xl font-black text-rose-400">{nfLista.filter((n) => n.situacao === 3).length}</p></div>
                  <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Autorizadas / emitidas</p><p className="text-2xl font-black text-emerald-400">{nfLista.filter((n) => n.situacao !== null && [2, 6, 7, 8].includes(n.situacao)).length}</p></div>
                  <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Sem número de pedido</p><p className="text-2xl font-black text-amber-300">{nfLista.filter((n) => !n.pedidoEcommerce && !n.pedidoCanal).length}</p></div>
                </div>
                <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-x-auto">
                  <table className="w-full text-xs" data-tabela-notas>
                    <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-800">
                      <th className="p-3">Nota</th><th className="p-3">Série</th><th className="p-3">Emissão</th><th className="p-3">Situação</th><th className="p-3">Canal</th><th className="p-3">Pedido (e-commerce)</th><th className="p-3">Pedido (canal)</th><th className="p-3">Origem</th><th className="p-3 text-right">Valor</th>
                    </tr></thead>
                    <tbody>
                      {nfLista.slice(pagNotas.inicio, pagNotas.fim).map((n) => (
                        <tr key={n.id} data-nota={n.numero} className="border-b border-slate-800/60 align-top">
                          <td className="p-3 font-mono text-slate-200">{n.numero || "—"}</td>
                          <td className="p-3 text-slate-400">{n.serie || "—"}</td>
                          <td className="p-3 text-slate-300 whitespace-nowrap">{n.dataEmissao ? n.dataEmissao.slice(0, 10).split("-").reverse().join("/") : "—"}</td>
                          <td className={`p-3 font-bold ${n.situacao === 3 ? "text-rose-400" : n.situacao === 5 || n.situacao === 10 ? "text-amber-300" : "text-emerald-400"}`}>{n.situacaoNome}</td>
                          <td className="p-3 text-slate-300">{n.canal || "—"}</td>
                          <td className="p-3 font-mono text-slate-200">{n.pedidoEcommerce || "—"}</td>
                          <td className="p-3 font-mono text-slate-300">{n.pedidoCanal || "—"}</td>
                          <td className="p-3 text-slate-500">{n.origemTipo ? `${n.origemTipo}${n.origemId ? " #" + n.origemId : ""}` : "—"}</td>
                          <td className="p-3 text-right text-slate-300 whitespace-nowrap">{brl(n.valor)}</td>
                        </tr>
                      ))}
                      {nfLista.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-slate-500">Nenhuma nota encontrada com esses filtros.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div data-paginacao-notas><Paginacao total={nfLista.length} pagina={pgNotas} tamanho={tamNotas} onPagina={setPgNotas} onTamanho={(t) => { setTamNotas(t); setPgNotas(1); }} rotulo="notas" opcoes={OPCOES_PAGINA} /></div>
              </>
            )}

            <details className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4">
              <summary className="text-xs font-bold text-slate-300 cursor-pointer">Diagnóstico da API (campos que o Tiny devolve)</summary>
              <div className="mt-3 space-y-3">
                <button data-consultar-notas onClick={consultarNotas} disabled={consultandoNotas || !prontoParaLer} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>{consultandoNotas ? "Consultando o Tiny…" : "Rodar diagnóstico"}</button>
                {notas && (
                  <div data-resultado-notas className="space-y-2">
                    {notas.passos?.map((p: any) => (
                      <div key={p.rotulo} className="text-[11px] space-y-1 border-b border-slate-800/60 pb-2">
                        <p><strong className="text-slate-200">{p.rotulo}</strong> <span className="font-mono text-slate-500">{p.caminho}</span> · <span className={p.status === 200 ? "text-emerald-400 font-bold" : "text-rose-300 font-bold"}>{p.status || "—"}</span>{typeof p.total === "number" && <span className="text-slate-400"> · {p.total} no total</span>}</p>
                        {p.status !== 200 && <p className="text-rose-300">{p.mensagem || p.motivo}</p>}
                        {p.campos?.length > 0 && <p className="text-slate-400 break-words"><span className="text-slate-500">Campos:</span> {p.campos.join(", ")}</p>}
                      </div>
                    ))}
                    {notas.ligacao && (
                      <div data-ligacao className="text-[11px] space-y-1">
                        <p className="text-slate-300">Campos da nota que apontam para o pedido: <strong className="text-emerald-300">{notas.ligacao.notaParaPedido.join(", ") || "nenhum"}</strong></p>
                        <p className="text-slate-300">Campos do pedido que apontam para a nota: <strong className="text-emerald-300">{notas.ligacao.pedidoParaNota.join(", ") || "nenhum"}</strong></p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </details>
          </div>
        )}

        {aba === "editar" && (
          <div data-painel-editar className="space-y-4">
            <p className="text-[11px] text-slate-500">Escolha o produto, deixe a IA preencher a ficha técnica a partir da descrição dele no Tiny e revise. A ficha fica salva no app. O Tiny ainda não tem rota para alterar anúncios por API; por isso a edição no TikTok em si é feita copiando a ficha para o anúncio.</p>
            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3">
              <label className="block text-[10px] font-bold text-slate-400 uppercase">Produto</label>
              <input data-ed-busca value={edBusca} onChange={(e) => setEdBusca(e.target.value)} placeholder="Busque por SKU ou nome (ex.: 22813 ou mochila)" className={campo + " w-full"} />
              {edBusca.trim().length >= 2 && (
                <div data-ed-lista className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/60">
                  {produtos.filter((p) => { const q = edBusca.trim().toLowerCase(); return p.sku.toLowerCase().includes(q) || p.nome.toLowerCase().includes(q); }).slice(0, 25).map((p) => (
                    <button key={p.id} type="button" data-ed-item={p.sku} onClick={() => { setEdBusca(""); escolherProduto(p); }} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-800 cursor-pointer flex gap-3">
                      <span className="font-mono text-slate-200 shrink-0">{p.sku || "—"}</span><span className="text-slate-400 truncate">{p.nome}</span>
                      {p.tipo_variacao && <span className="ml-auto text-[10px] text-slate-500 shrink-0">{TIPOS[p.tipo_variacao] || p.tipo_variacao}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {!prontoParaLer && <p className="text-[11px] text-amber-300">Conecte a {info.nome} primeiro (aba Produtos) para ler a descrição no Tiny.</p>}
            {edProd && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-2">
                  <p className="text-xs font-bold text-slate-200">{edTitulo || edProd.nome}</p>
                  <p className="text-[10px] text-slate-500">SKU {edProd.sku} · texto lido no Tiny (a IA só usa o que está aqui)</p>
                  <pre data-ed-contexto className="whitespace-pre-wrap text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-[28rem] overflow-y-auto font-sans">{edOcupado === "lendo" ? "Lendo o produto no Tiny…" : edContexto || "Sem descrição no Tiny."}</pre>
                </div>
                <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button data-ed-ia onClick={preencherComIa} disabled={!!edOcupado || edContexto.length < 20} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>{edOcupado === "ia" ? "Lendo a descrição…" : "✨ Preencher com IA"}</button>
                    <button data-ed-salvar onClick={salvarFicha} disabled={!!edOcupado} className={`${botao} bg-emerald-700 text-white hover:bg-emerald-600`}>{edOcupado === "salvando" ? "Salvando…" : "Salvar ficha"}</button>
                    <button data-ed-copiar onClick={copiarFicha} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Copiar</button>
                    <button onClick={() => { setEdCampos({}); setEdPorIa(new Set()); }} className={`${botao} bg-slate-800 text-slate-400 hover:bg-slate-700`}>Limpar</button>
                    {edSalvoEm && <span className="text-[10px] text-slate-500">Salva em {dataBr(edSalvoEm)}</span>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-ed-ficha>
                    {edTodosCampos.map((k) => (
                      <div key={k}>
                        <label className="block text-[10px] font-bold text-slate-400 mb-1">{k}{edPorIa.has(k) && <span className="ml-1 text-indigo-300 font-normal">· IA</span>}</label>
                        <input data-ed-campo={k} value={edCampos[k] || ""} onChange={(e) => { const v = e.target.value; setEdCampos((a) => ({ ...a, [k]: v })); setEdPorIa((s) => { if (!s.has(k)) return s; const n = new Set(s); n.delete(k); return n; }); }} className={campo + " w-full" + (edPorIa.has(k) ? " border-indigo-700" : "")} />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 items-end pt-1">
                    <div className="grow"><label className="block text-[10px] font-bold text-slate-500 mb-1">Acrescentar campo à ficha</label><input data-ed-novo value={edNovo} onChange={(e) => setEdNovo(e.target.value)} placeholder="Ex.: Voltagem" className={campo + " w-full"} /></div>
                    <button type="button" data-ed-add onClick={() => { const n = edNovo.trim().slice(0, 60); if (n && !edTodosCampos.some((c) => c.toLowerCase() === n.toLowerCase())) setEdExtras((e) => [...e, n]); setEdNovo(""); }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Adicionar</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {aba === "produtos" && (<>
        <div className="flex flex-wrap items-center gap-3 bg-slate-900 p-3 rounded-2xl border border-slate-800">
          <button data-atualizar onClick={sincronizar} disabled={sincronizando || !prontoParaLer} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>
            {sincronizando ? `Lendo a ${info.nome}…` : produtos.length ? `🔄 Atualizar da ${info.nome}` : `🔄 Ler a ${info.nome} no Tiny`}
          </button>
          <button data-atualizar-estoque onClick={atualizarEstoque} disabled={sincronizando || lendoEstoque || !prontoParaLer || produtos.length === 0} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`} title="Lê o saldo de estoque de cada produto no Tiny">{lendoEstoque ? "Lendo o estoque…" : "📦 Atualizar estoque"}</button>
          {(sincronizando || lendoEstoque) && <button onClick={() => { cancelar.current = true; }} className={`${botao} bg-rose-900/60 text-rose-200 hover:bg-rose-800`}>Parar</button>}
          {prontoParaLer && <a data-reconectar href={`/api/tiny-v3/conectar?conta=${conta}`} className={`${botao} bg-slate-800 text-slate-300 hover:bg-slate-700`}>Reconectar</a>}
          <span className="text-[11px] text-slate-500">
            {prontoParaLer && <>Conta conectada: <strong data-conta className="text-slate-300">{status?.conta || info.nome}</strong> · </>}
            {ultimaLeitura ? `Última leitura: ${dataBr(ultimaLeitura)}` : "Nada lido ainda"}{ultimoEstoque ? ` · Estoque lido até ${dataBr(ultimoEstoque)}` : ""}
          </span>
        </div>

        {carregando ? <p className="text-sm text-slate-400">Carregando…</p> : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-resumo>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Produtos na {info.nome}</p><p className="text-2xl font-black text-white">{produtos.length.toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Ativos</p><p className="text-2xl font-black text-emerald-400">{ativos.toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Inativos</p><p className="text-2xl font-black text-slate-300">{inativos.toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Variações</p><p className="text-2xl font-black text-white">{variacoes.toLocaleString("pt-BR")}</p></div>
            </div>

            {!temCanais && produtos.length > 0 && (
              <div data-aviso-canais className="text-[11px] text-slate-500 space-y-2">
                <p>A API v3 do Tiny ainda não informa em quais canais cada produto está anunciado (não existe rota de anúncios na documentação). A coluna Canais será preenchida quando o Tiny liberar esse dado.</p>
                {prontoParaLer && (
                  <details className="bg-slate-900/90 rounded-xl border border-slate-800 p-3">
                    <summary className="font-bold text-slate-300 cursor-pointer">Verificar se o Tiny já libera os anúncios</summary>
                    <div className="mt-3 space-y-2">
                      <button data-sondar onClick={sondar} disabled={sondando} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>{sondando ? "Testando as rotas…" : "Testar rotas da v3"}</button>
                      {sonda && (
                        <table data-sonda className="w-full text-[11px]"><tbody>
                          {sonda.map((r) => (
                            <tr key={r.caminho} className="border-b border-slate-800/60 align-top">
                              <td className="py-1 pr-3 font-mono text-slate-300">{r.caminho}</td>
                              <td className={`py-1 pr-3 font-bold ${r.status === 200 ? "text-emerald-400" : "text-slate-500"}`}>{r.status || "—"}</td>
                              <td className="py-1 text-slate-400 break-all">{r.status === 200 ? `${r.itens !== null ? r.itens + " item(ns) · " : ""}campos: ${(r.campos || []).join(", ")}` : r.mensagem || r.motivo}</td>
                            </tr>
                          ))}
                        </tbody></table>
                      )}
                    </div>
                  </details>
                )}
              </div>
            )}

            {temCanais && (
              <div className="flex flex-wrap gap-2" data-canais>
                {contagemCanais.map(([c, n]) => (
                  <button key={c} onClick={() => setCanal(canal === c ? "" : c)} className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${canal === c ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500"}`}>
                    {nomeDoCanal(c, nomes)} <span className="opacity-70">· {n}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-3 items-end bg-slate-900/90 p-4 rounded-2xl border border-slate-800">
              <div className="grow min-w-[220px]"><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Buscar por SKU ou nome</label>
                <input data-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: 22813 ou mochila" className={campo + " w-full"} /></div>
              {temCanais && (
                <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Canal</label>
                  <select data-filtro-canal value={canal} onChange={(e) => setCanal(e.target.value)} className={campo + " cursor-pointer"}>
                    <option value="">Todos</option>
                    <option value={SEM_CANAL}>Sem canal informado</option>
                    {contagemCanais.map(([c]) => <option key={c} value={c}>{nomeDoCanal(c, nomes)}</option>)}
                  </select></div>
              )}
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Situação</label>
                <select data-filtro-situacao value={situacao} onChange={(e) => setSituacao(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todas</option><option value="A">Ativo</option><option value="I">Inativo</option>
                </select></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Tipo</label>
                <select data-filtro-tipo value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todos</option><option value="N">Normal</option><option value="P">Pai</option><option value="V">Variação</option>
                </select></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Estoque</label>
                <select data-filtro-estoque value={estoqueFiltro} onChange={(e) => setEstoqueFiltro(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todos</option><option value="com">Com estoque</option><option value="sem">Sem estoque</option><option value="nao">Ainda não lido</option>
                </select></div>
              <p className="text-[11px] text-slate-500 pb-2">{filtrados.length.toLocaleString("pt-BR")} produto(s)</p>
            </div>

            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-x-auto">
              <table className="w-full text-xs" data-tabela>
                <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-800">
                  <th className="p-3">SKU</th><th className="p-3">Produto</th><th className="p-3">Tipo</th><th className="p-3">Situação</th><th className="p-3 text-right">Preço</th><th className="p-3 text-right">Estoque</th><th className="p-3">Canais</th>
                </tr></thead>
                <tbody>
                  {filtrados.slice(pagProd.inicio, pagProd.fim).map((p) => {
                    const mapas = lerMapeamentos(p.mapeamentos);
                    return (
                      <tr key={p.id} data-linha={p.sku} className="border-b border-slate-800/60 align-top">
                        <td className="p-3 font-mono text-slate-200 whitespace-nowrap">{p.sku || "—"}</td>
                        <td className="p-3 text-slate-300 min-w-[260px]">{p.nome}</td>
                        <td className="p-3 text-slate-400">{p.tipo_variacao ? TIPOS[p.tipo_variacao] || p.tipo_variacao : "—"}</td>
                        <td className="p-3">{p.situacao === "A" ? <span className="text-emerald-400">Ativo</span> : p.situacao === "I" ? <span className="text-slate-500">Inativo</span> : <span className="text-slate-600">—</span>}</td>
                        <td className="p-3 text-right text-slate-300 whitespace-nowrap">{brl(p.preco)}</td>
                        <td data-estoque className="p-3 text-right whitespace-nowrap" title={p.estoque_em ? `Reservado: ${p.estoque_reservado ?? 0} · lido em ${dataBr(p.estoque_em)}` : undefined}>
                          {p.tipo_variacao === "P" ? <span className="text-slate-600" title="O estoque fica nas variações">—</span>
                            : p.estoque_em && p.estoque_saldo !== null ? <span className={(p.estoque_saldo ?? 0) > 0 ? "text-slate-200 font-bold" : "text-rose-400 font-bold"}>{Number(p.estoque_saldo).toLocaleString("pt-BR")}</span>
                            : <span className="text-slate-600">{p.estoque_em ? "sem cadastro" : "não lido"}</span>}
                        </td>
                        <td className="p-3">
                          {(p.canais || []).length
                            ? <div className="flex flex-wrap gap-1">{(p.canais || []).map((c) => {
                                const sku = mapas.find((m) => m.chave === c)?.skuAnuncio;
                                return <span key={c} title={sku ? `SKU no canal: ${sku}` : undefined} className="px-2 py-0.5 rounded-full bg-indigo-950/60 border border-indigo-900/60 text-indigo-200 text-[10px] font-bold">{nomeDoCanal(c, nomes)}</span>;
                              })}</div>
                            : <span className="text-slate-600" title="O Tiny não informa os canais pela API">não informado</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {filtrados.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-slate-500">{produtos.length ? "Nenhum produto com esses filtros." : "Nenhum produto lido ainda. Conecte a {info.nome} e use “Ler a {info.nome} no Tiny”."}</td></tr>}
                </tbody>
              </table>
            </div>
            <div data-paginacao-produtos><Paginacao total={filtrados.length} pagina={pgProd} tamanho={tamProd} onPagina={setPgProd} onTamanho={(t) => { setTamProd(t); setPgProd(1); }} rotulo="produtos" opcoes={OPCOES_PAGINA} /></div>

            {contagemCanais.some(([c]) => /^\d+$/.test(c)) && (
              <details className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4" data-nomes-canais>
                <summary className="text-xs font-bold text-slate-300 cursor-pointer">Nomes dos canais</summary>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                  {contagemCanais.filter(([c]) => /^\d+$/.test(c)).map(([c]) => (
                    <div key={c}><label className="block text-[10px] font-bold text-slate-500 mb-1">Código {c}</label>
                      <input defaultValue={nomes.get(c) || ""} placeholder={nomeDoCanal(c, new Map())} onBlur={(e) => salvarNome(c, e.target.value)} className={campo + " w-full"} /></div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
        </>)}
      </div>
    </div>
  );
}
