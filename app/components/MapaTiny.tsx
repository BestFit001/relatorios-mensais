"use client";
// Relatórios > Mapa GCA / Mapa Best: os produtos e as notas de uma conta do Tiny (GCA ou Best Fit), lidos pela API v3 e guardados no Supabase.
// A mesma tela serve às duas contas; o que muda (tabelas, conexão, nome) vem de lib/contasTiny.ts.
// A v3 ainda não tem rota de anúncios; por isso a coluna Canais só será preenchida quando o Tiny passar a informar os canais de cada produto.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { SITUACOES_NOTA, lerMapeamentos, nomeDoCanal, type NotaGca, type ProdutoGca } from "../../lib/tinyGca";
import { atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa } from "../../lib/tarefasEmAndamento";
import Navbar from "./Navbar";
import ConsultaSkuTiny from "./ConsultaSkuTiny";
import Paginacao from "./Paginacao";
import { paginar } from "../../lib/cadastroCanais";
import { CONTAS, mesAtual, nomeDoMes, type ContaTiny } from "../../lib/contasTiny";
import { acharPorEan, acumularEntradas, chaveProdutoEntrada, dataDeEntrada, indicePorEan, normalizarEan, notaContaEntrada, type LinhaEntrada } from "../../lib/tinyEntradas";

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
  const [aba, setAba] = useState<"produtos" | "notas" | "entradas" | "consulta">("produtos");
  const [pedidoConsulta, setPedidoConsulta] = useState<{ id: number; skus: string } | null>(null);
  const [notas, setNotas] = useState<any | null>(null);
  const [consultandoNotas, setConsultandoNotas] = useState(false);
  const [nfDe, setNfDe] = useState(""); const [nfAte, setNfAte] = useState(""); const [nfSit, setNfSit] = useState("");
  const [nfTodas, setNfTodas] = useState<NotaGca[] | null>(null);
  const hoje = useMemo(() => mesAtual(), []);
  const [nfMes, setNfMes] = useState(chaveMes(hoje.ano, hoje.mes));
  const [nfMeses, setNfMeses] = useState<string[]>([chaveMes(hoje.ano, hoje.mes)]);
  const [pgProd, setPgProd] = useState(1); const [tamProd, setTamProd] = useState(TAMANHO_PADRAO);
  const [pgNotas, setPgNotas] = useState(1); const [tamNotas, setTamNotas] = useState(TAMANHO_PADRAO);
  const [nfUltima, setNfUltima] = useState<string | null>(null);
  const [buscandoNotas, setBuscandoNotas] = useState(false);

  // Histórico de entrada (só no Mapa Best): teste que puxa as notas de entrada até achar 5 produtos
  const [entLinhas, setEntLinhas] = useState<LinhaEntrada[] | null>(null);
  const [entRodando, setEntRodando] = useState(false);
  const [entLog, setEntLog] = useState<{ notasLidas: number; detalhes: number; itensLidos: number; camposNota: string[]; camposItem: string[]; parou: string; filtroIgnorado: boolean } | null>(null);
  const [entMsg, setEntMsg] = useState("");
  /** EAN -> produtos achados direto no Tiny (quando o cadastro guardado no app ainda não tem o EAN) */
  const [entEanTiny, setEntEanTiny] = useState<Record<string, { id: string; sku: string; nome: string }[]>>({});

  const [busca, setBusca] = useState("");
  const [canal, setCanal] = useState("");
  const [situacao, setSituacao] = useState("");
  const [tipo, setTipo] = useState("");
  const [estoqueFiltro, setEstoqueFiltro] = useState("");
  const [lendoEstoque, setLendoEstoque] = useState(false);

  const carregar = useCallback(async () => {
    const [prods, cans] = await Promise.all([
      buscarTudo(info.tabelas.produtos, "id,sku,nome,situacao,tipo_variacao,id_pai,preco,preco_custo,unidade,mapeamentos,canais,detalhado_em,atualizado_em,estoque_saldo,estoque_reservado,estoque_em,gtin"),
      supabase.from(info.tabelas.canais).select("id,nome"),
    ]);
    setProdutos(prods as ProdutoGca[]);
    setNomes(new Map(((cans.data || []) as any[]).filter((c) => c.nome).map((c) => [String(c.id), String(c.nome)])));
  }, [info]);

  const chamar = useCallback(async (corpo: any) => {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, conta, email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) { const e: any = new Error(j?.erro || `Erro ${r.status}`); e.reconectar = !!j?.reconectar; e.status = r.status; throw e; }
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
    let lidos = 0, comGtin = 0, esperado = 0, inicio = "";   // esperado = total que o Tiny informou; inicio = relógio do servidor na 1ª página
    try {
      for (const sit of ["A", "I"]) {
        let offset: number | null = 0;
        while (offset !== null && !cancelar.current) {
          const r: any = await chamar({ acao: "listar", situacao: sit, offset });
          if (r.limite) {
            for (let s = Number(r.esperarS) || 60; s > 0 && !cancelar.current; s--) { atualizarTarefa(tarefa, { detalhe: `O Tiny pediu uma pausa; retomando em ${s}s` }); await dormir(1000); }
            continue;
          }
          lidos += r.lidos || 0; comGtin += r.comGtin || 0;
          if (!inicio && r.servidorEm) inicio = String(r.servidorEm);
          if (offset === 0) esperado += Number(r.total) || 0;
          atualizarTarefa(tarefa, { detalhe: `Listando produtos ${sit === "A" ? "ativos" : "inativos"} (${lidos} lidos)` });
          offset = r.proximo ?? null;
          if (offset !== null) await dormir(300);
        }
      }
      // leitura completa: o que o Tiny não devolveu mais (excluído lá) sai do app também
      let removidos = 0, aviso2 = "";
      if (!cancelar.current && inicio) {
        atualizarTarefa(tarefa, { detalhe: "Conferindo os produtos excluídos no Tiny…" });
        try {
          let rem: any = await chamar({ acao: "remover_excluidos", inicio, lidos, esperado });
          if (rem.precisaConfirmar) {
            const ok = confirm(`${rem.obsoletos.toLocaleString("pt-BR")} de ${rem.existentes.toLocaleString("pt-BR")} produtos do app não existem mais no Tiny (mais de 20% do cadastro).\n\nRemover do app esses produtos?`);
            rem = ok ? await chamar({ acao: "remover_excluidos", inicio, lidos, esperado, confirmar: true }) : { removidos: 0, recusou: rem.obsoletos };
          }
          removidos = Number(rem.removidos) || 0;
          if (rem.pulou) aviso2 = ` Não removi excluídos: ${rem.pulou}.`;
          else if (rem.recusou) aviso2 = ` ${rem.recusou.toLocaleString("pt-BR")} produto(s) que não existem mais no Tiny foram mantidos no app.`;
        } catch (e: any) { aviso2 = ` Não consegui remover os excluídos: ${String(e?.message || e)}`; }
      }
      await carregar();
      if (cancelar.current) { concluirTarefa(tarefa, "Interrompido"); setAviso({ ok: true, texto: `Leitura interrompida; ${lidos} produto(s) lidos.` }); }
      else { concluirTarefa(tarefa, "Concluído"); setAviso({ ok: true, texto: `Leitura concluída: ${lidos} produto(s) da ${info.nome}.${lidos > 0 ? (comGtin > 0 ? ` ${comGtin} com EAN guardado.` : " O Tiny não devolveu o EAN dos produtos nesta lista.") : ""}${removidos > 0 ? ` ${removidos.toLocaleString("pt-BR")} produto(s) excluído(s) no Tiny saíram do app.` : ""}${aviso2}` }); }
    } catch (e: any) {
      falharTarefa(tarefa, String(e?.message || e)); setAviso({ ok: false, texto: String(e?.message || e) });
      if (e?.reconectar) chamar({ acao: "status" }).then(setStatus).catch(() => {});
      await carregar().catch(() => {});
    } finally { setSincronizando(false); }
  }

  /** Produtos do cadastro por EAN (para achar o SKU da Best Fit a partir do EAN da nota). */
  const indiceEan = useMemo(() => indicePorEan(produtos), [produtos]);
  const comEan = useMemo(() => produtos.filter((p) => normalizarEan(p.gtin)).length, [produtos]);
  /** Produto cadastrado que corresponde a uma linha de entrada: primeiro pelo EAN; sem EAN na nota, pelo vínculo do Tiny (idProduto). */
  const acharProduto = useCallback((l: LinhaEntrada) => {
    const porEan = acharPorEan(l.gtin, indiceEan);
    if (porEan.length) return { itens: porEan, como: "ean" as const };
    const noTiny = entEanTiny[normalizarEan(l.gtin)];
    if (noTiny?.length) return { itens: noTiny, como: "tiny" as const };
    const vinculo = l.idProduto ? produtos.filter((p) => p.id === l.idProduto) : [];
    return vinculo.length ? { itens: vinculo, como: "vinculo" as const } : { itens: [], como: "nenhum" as const };
  }, [indiceEan, produtos, entEanTiny]);

  /**
   * Histórico de entrada, TESTE: lê as notas de entrada do Tiny da mais nova para a mais antiga e PARA quando achou 5 produtos
   * (ou depois de 5 páginas / 30 notas abertas, o que vier primeiro). Cada nota é aberta (é lá que vem a data em que foi lançada no Tiny)
   * e o EAN de cada produto achado é lido no item da nota. Só mostra na tela; nada é gravado.
   */
  async function testarEntradas() {
    const LIMITE_PRODUTOS = 5, MAX_PAGINAS = 5, MAX_DETALHES = 30;
    cancelar.current = false; setEntRodando(true); setEntLinhas([]); setEntLog(null); setAviso(null);
    let linhas: LinhaEntrada[] = [];
    let notasLidas = 0, detalhes = 0, itensLidos = 0, camposNota: string[] = [], camposItem: string[] = [], parou = "";
    const esperarLimite = async (r: any) => { for (let s = Number(r.esperarS) || 60; s > 0 && !cancelar.current; s--) { setEntMsg(`O Tiny pediu uma pausa; retomando em ${s}s`); await dormir(1000); } };
    /** uma chamada ao Tiny com o espaçamento do plano (30 por minuto) e a pausa quando ele pede */
    const ler = async (corpo: any, msg: string) => {
      for (;;) {
        setEntMsg(msg); await dormir(2100);
        const r = await chamar(corpo);
        if (r.limite) { await esperarLimite(r); if (cancelar.current) return null; continue; }
        return r;
      }
    };
    const distintos = () => new Set(linhas.map(chaveProdutoEntrada)).size;
    const buscadosNoTiny: Record<string, { id: string; sku: string; nome: string }[]> = {};
    let filtroIgnorado = false;
    setEntEanTiny({});
    try {
      let offset: number | null = 0, pagina = 0;
      while (offset !== null && !parou) {
        if (cancelar.current) { parou = "interrompido por você"; break; }
        if (pagina >= MAX_PAGINAS) { parou = `limite do teste (${MAX_PAGINAS} páginas de notas)`; break; }
        const r: any = await ler({ acao: "entradas_pagina", offset }, `Lendo a lista de notas de entrada (página ${pagina + 1})… ${distintos()} de ${LIMITE_PRODUTOS} produtos`);
        if (!r) { parou = "interrompido por você"; break; }
        pagina++;
        for (const nota of r.notas as any[]) {
          if (distintos() >= LIMITE_PRODUTOS) break;
          if (!notaContaEntrada(nota) || nota.devolucao) continue;   // devolução de cliente não é entrada de fornecedor
          if (detalhes >= MAX_DETALHES) { parou = `limite do teste (${MAX_DETALHES} notas abertas)`; break; }
          const d = await ler({ acao: "entrada_detalhe", id: nota.id }, `Abrindo a nota ${nota.numero || nota.id}… ${distintos()} de ${LIMITE_PRODUTOS} produtos`);
          if (!d) { parou = "interrompido por você"; break; }
          detalhes++; notasLidas++;
          if (d.devolucao) continue;
          if (!camposNota.length) camposNota = d.campos || [];
          const antes = linhas.length;
          linhas = acumularEntradas(linhas, d.linhas || [], LIMITE_PRODUTOS);
          setEntLinhas(linhas);
          // EAN: só dos itens que entraram no teste
          for (let i = antes; i < linhas.length; i++) {
            if (!linhas[i].idItem) continue;
            const it = await ler({ acao: "entrada_item", nota: nota.id, item: linhas[i].idItem }, `Lendo o EAN de ${linhas[i].descricao.slice(0, 40)}…`);
            if (!it) { parou = "interrompido por você"; break; }
            itensLidos++;
            if (!camposItem.length) camposItem = it.campos || [];
            linhas = linhas.map((x, k) => (k === i ? { ...x, gtin: it.gtin || it.gtinEmbalagem || "" } : x));
            setEntLinhas(linhas);
            // EAN que o cadastro guardado no app não conhece: procura direto no Tiny
            const ean = normalizarEan(linhas[i].gtin);
            if (ean && !acharPorEan(ean, indiceEan).length && !(ean in buscadosNoTiny)) {
              const pe = await ler({ acao: "produto_por_ean", ean: linhas[i].gtin }, `Procurando o EAN ${linhas[i].gtin} no Tiny…`);
              if (!pe) { parou = "interrompido por você"; break; }
              buscadosNoTiny[ean] = pe.produtos || [];
              if (pe.ignorado) filtroIgnorado = true;
              setEntEanTiny({ ...buscadosNoTiny });
            }
          }
          if (parou) break;
        }
        if (!parou && distintos() >= LIMITE_PRODUTOS) parou = `achei ${LIMITE_PRODUTOS} produtos`;
        offset = r.proximo ?? null;
      }
      if (!parou) parou = "acabaram as notas de entrada";
      setEntLog({ notasLidas, detalhes, itensLidos, camposNota, camposItem, parou, filtroIgnorado });
      setEntLinhas(linhas);
    } catch (e: any) {
      setAviso({ ok: false, texto: String(e?.message || e) });
      setEntLog({ notasLidas, detalhes, itensLidos, camposNota, camposItem, parou: "erro: " + String(e?.message || e), filtroIgnorado });
      if (e?.reconectar) chamar({ acao: "status" }).then(setStatus).catch(() => {});
    } finally { setEntRodando(false); setEntMsg(""); }
  }

  /** Testa, com a conexão da conta, se o Tiny já libera os anúncios em alguma rota da v3. Só leitura. */
  async function sondar() {
    setSondando(true); setSonda(null);
    try { setSonda((await chamar({ acao: "sondar" })).resultados || []); }
    catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    finally { setSondando(false); }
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
      let tempoEsgotado = 0;
      for (;;) {
        let r: any;
        try { r = await chamar({ acao: "estoque", antesDe }); tempoEsgotado = 0; }
        catch (e: any) {
          // 502/503/504 = o servidor demorou (Tiny lento) e cortou a rodada; o que já foi lido ficou gravado, então só tenta de novo
          if ([502, 503, 504].includes(e?.status) && ++tempoEsgotado <= 3) { atualizarTarefa(tarefa, { detalhe: `O servidor demorou para responder; tentando de novo (${tempoEsgotado}/3)` }); await dormir(3000); continue; }
          throw e;
        }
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
          {([["produtos", "Produtos"], ["notas", "Notas e pedidos"], ...(conta === "best" ? [["entradas", "Histórico de entrada"] as const, ["consulta", "Consulta por SKU"] as const] : [])] as const).map(([id, nome]) => (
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

        {aba === "consulta" && conta === "best" && (
          <ConsultaSkuTiny chamar={chamar} produtos={produtos} pronto={prontoParaLer} nomeConta={info.nome} pedido={pedidoConsulta} />
        )}

        {aba === "entradas" && conta === "best" && (
          <div data-painel-entradas className="space-y-4">
            <div className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-3">
              <p className="text-xs text-slate-300">Mostra, para cada produto, <strong className="text-white">quando entrou, em qual nota fiscal e quanta quantidade</strong>, lendo as notas de <strong className="text-white">entrada</strong> da Best Fit no Tiny. A <strong className="text-white">data de entrada é a data em que a nota foi lançada no Tiny</strong> (não a emissão do fornecedor). O produto é achado pelo <strong className="text-white">EAN</strong> do item da nota, comparado com o EAN dos seus produtos, e o SKU vem do seu cadastro. O teste lê da nota mais nova para a mais antiga e <strong className="text-white">para sozinho ao achar 5 produtos</strong>. Nada é gravado.</p>
              <div className="flex flex-wrap items-center gap-3">
                <button data-testar-entradas onClick={testarEntradas} disabled={entRodando || !prontoParaLer} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>{entRodando ? "Testando…" : "Testar com 5 produtos"}</button>
                {entRodando && <button data-parar-entradas onClick={() => { cancelar.current = true; }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Parar</button>}
                {!prontoParaLer && <p className="text-[11px] text-amber-300">Conecte a {info.nome} primeiro (aba Produtos).</p>}
                {entRodando && <p data-entradas-andamento className="text-[11px] text-slate-400">{entMsg}</p>}
              </div>
              <p data-entradas-eans className={`text-[11px] ${comEan > 0 ? "text-slate-500" : "text-amber-300"}`}>
                {comEan > 0 ? `Produtos com EAN guardado: ${comEan.toLocaleString("pt-BR")} de ${produtos.length.toLocaleString("pt-BR")}.` : "Nenhum produto tem EAN guardado ainda: na aba Produtos, clique em “Atualizar da Best Fit” para guardar o EAN de cada um. Enquanto isso, o teste procura cada EAN direto no Tiny."}
              </p>
            </div>

            {entLinhas && entLinhas.length > 0 && !entRodando && (() => {
              const skus = Array.from(new Set(entLinhas.flatMap((l) => acharProduto(l).itens.map((p) => p.sku)).filter(Boolean)));
              return skus.length > 0 ? (
                <button data-ver-saida onClick={() => { setPedidoConsulta({ id: Date.now(), skus: skus.join("\n") }); setAba("consulta"); }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Ver a última saída destes {skus.length} SKU(s)</button>
              ) : null;
            })()}
            {entLinhas && entLinhas.length > 0 && (
              <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-x-auto">
                <table className="w-full text-xs" data-tabela-entradas>
                  <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-800">
                    <th className="p-3">Produto</th><th className="p-3">SKU</th><th className="p-3">EAN</th><th className="p-3">Data de entrada</th><th className="p-3">Nota</th><th className="p-3 text-right">Quantidade</th><th className="p-3">Fornecedor</th>
                  </tr></thead>
                  <tbody>
                    {entLinhas.map((l, i) => {
                      const ach = acharProduto(l); const ent = dataDeEntrada(l);
                      return (
                        <tr key={`${l.notaId}-${i}`} data-entrada={ach.itens.map((p) => p.sku).join("+") || l.codigo} className="border-b border-slate-800/60 align-top">
                          <td className="p-3 text-slate-200">{ach.itens[0]?.nome || l.descricao || "—"}{ach.itens.length > 0 && l.descricao && <span className="block text-[10px] text-slate-500">na nota: {l.descricao}</span>}</td>
                          <td className="p-3 font-mono">
                            {ach.itens.length > 0
                              ? <><span className="text-emerald-300 font-bold">{ach.itens.map((p) => p.sku || "sem SKU").join(", ")}</span>{ach.itens.length > 1 && <span className="block text-[10px] text-amber-300">EAN repetido no cadastro</span>}{ach.como === "vinculo" && <span className="block text-[10px] text-slate-500">pelo vínculo do Tiny (sem EAN)</span>}{ach.como === "tiny" && <span className="block text-[10px] text-slate-500">achado direto no Tiny pelo EAN</span>}</>
                              : <><span className="text-amber-300">não encontrado</span>{l.codigo && <span className="block text-[10px] text-slate-500">cód. do fornecedor: {l.codigo}</span>}</>}
                          </td>
                          <td className="p-3 font-mono text-slate-300">{l.gtin || (entRodando ? "lendo…" : "—")}</td>
                          <td className="p-3 text-slate-300 whitespace-nowrap">{ent.data ? ent.data.slice(0, 10).split("-").reverse().join("/") : "—"}{ent.daEmissao && ent.data && <span className="block text-[10px] text-amber-300">data de emissão (o Tiny não informou o lançamento)</span>}{!ent.daEmissao && l.dataEmissao && l.dataEmissao !== l.dataInclusao && <span className="block text-[10px] text-slate-500">emitida em {l.dataEmissao.slice(0, 10).split("-").reverse().join("/")}</span>}</td>
                          <td className="p-3 font-mono text-slate-200">{l.numero || "—"}{l.serie ? <span className="text-slate-500"> / {l.serie}</span> : null}</td>
                          <td className="p-3 text-right font-bold text-white whitespace-nowrap">{l.quantidade === null ? "—" : `${l.quantidade.toLocaleString("pt-BR")}${l.unidade ? " " + l.unidade : ""}`}</td>
                          <td className="p-3 text-slate-400">{l.fornecedor || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {entLog && entLinhas && (
              <div data-entradas-resultado className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-2 text-[11px] text-slate-400">
                <p className="text-sm font-bold text-white">{entLinhas.length > 0 ? `${new Set(entLinhas.map(chaveProdutoEntrada)).size} produto(s), ${entLinhas.length} linha(s) de entrada. SKU achado pelo EAN em ${entLinhas.filter((l) => acharProduto(l).como === "ean").length} delas.` : "Não apareceu nenhum produto com entrada."}</p>
                <p>Parou porque: {entLog.parou}. Notas abertas: {entLog.detalhes}; itens lidos para pegar o EAN: {entLog.itensLidos}.</p>
                {entLinhas.some((l) => l.gtin === "") && entLog.itensLidos > 0 && <p className="text-amber-300">Alguns itens vieram sem EAN na nota (o fornecedor não informou); esses não dá para achar pelo EAN.</p>}
                {entLog.filtroIgnorado && <p className="text-amber-300">O Tiny não aceitou filtrar produtos por EAN. O SKU só será achado depois de guardar o EAN dos produtos (aba Produtos, “Atualizar da Best Fit”).</p>}
                {entLog.camposNota.length > 0 && <p className="break-words"><span className="text-slate-500">Campos da nota aberta:</span> {entLog.camposNota.join(", ")}</p>}
                {entLog.camposItem.length > 0 && <p className="break-words"><span className="text-slate-500">Campos do item:</span> {entLog.camposItem.join(", ")}</p>}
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
