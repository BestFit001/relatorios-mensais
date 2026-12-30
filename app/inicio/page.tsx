"use client";
import { acessoTotal, veCanais } from "../../lib/perfis";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import Navbar from "../components/Navbar";
import Avatar from "../components/Avatar";
import LinksClicaveis from "../components/LinksClicaveis";
import DatasComerciais from "./DatasComerciais";
import AgentesRelatorios from "../components/AgentesRelatorios";
import FormularioEvento from "./FormularioEvento";
import FormularioMinhaTarefa from "./FormularioMinhaTarefa";
import { ehAutoAtribuida, ehTarefaPropria, formDaTarefa, linhaDaTarefaPropria, podeMexerNaTarefa, type FormTarefaPropria } from "../../lib/tarefasPessoais";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { corpoEvento, diasDoPeriodo, eventosDoDia, podeEditarEvento, type EventoCal } from "../../lib/eventosCalendario";
import { classificarTarefa, contarPorSituacao, ROTULO_SITUACAO, type AbaTarefa } from "../../lib/tarefasSituacao";
import AcompanhamentoAnalitico, { type SubAnalitica } from "../components/AcompanhamentoAnalitico";
import { calcularResumoCanais, TABELAS_RESUMO, type ResumoCanal } from "../../lib/resumoCanais";
import { registrarAbasDaTela } from "../../lib/planilhaDaTela";
import {
  agoraSP, concluiu, statusPorResponsavel, vencimento, estaAtrasada, ehCiclica, textoCiclo, emFolga,
  textoAntecedencia, hhmm, diferencaDias, DIAS_SEMANA, inicioCiclo, ocorreNoDia, addDias, diaDaSemana, type Conclusao,
} from "../../lib/tarefas";
import { nomeFeriado, feriadosExtras, diaUtilAPartirDe } from "../../lib/diasUteis";
import { carregarFeriadosExtras } from "../../lib/diasUteisDb";
import { compartilharNoChat } from "../../lib/chatCliente";
import { nomeDeExibicao, useNomes } from "../../lib/nomes";
import { registrarPush, temAssinaturaAtiva, suportaPush } from "../../lib/push";
import { correcoesVisiveis, correcaoConcluida, podeMarcarCanal, type Correcao, type CorrecaoCanal } from "../../lib/videoCorrecoes";
import { campoResolucao, campoSemAcaoLinha, lerResolucoes, lerSemAcaoLinhas, resolucaoVale, rotuloStatus, serializarResolucao, type Resolucao, type StatusResolucao } from "../../lib/notifResolucao";
import { comPrazoDe, ultimoAdiamento, type Adiamento } from "../../lib/tarefasVencidas";
import { EVENTO_TAREFAS_ALTERADAS } from "../components/BloqueioTarefaVencida";
import TarefaExtras from "../components/TarefaExtras";
import { FILTROS_VAZIOS, passaFiltros, temFiltro, type Comentario, type FiltrosTarefas, type Subtarefa } from "../../lib/tarefasRicas";
import { resumirDevolucoesPorCanal, type ResumoCanalDev } from "../../lib/devolucaoMotivos";
import { foraDePromocao, type PromoValidade, type MarcaPromovido } from "../../lib/foraPromocao";
import { avisoPendente, type Monitorado } from "../../lib/estoqueConcorrencia/regras";
import { canalEstoque } from "../../lib/estoqueConcorrencia/links";
import { CAMPO_CANAIS_ESTOQUE, canaisVisiveis as canaisEstoqueVisiveis } from "../../lib/estoqueConcorrencia/config";

// ---------------------------------------------------------------------------------------------
// Tela inicial: canais de cada analista (números do Dashboard), notificações e tarefas do administrador
// ---------------------------------------------------------------------------------------------

const DEV_ATENCAO = 5;     // % de devolução que gera aviso (mesmo padrão da aba Full)
const DEV_CRITICO = 10;    // % a partir da qual o envio ao Full não é recomendado
const DEV_AMOSTRA_MIN = 5; // vendas mínimas para a taxa ser considerada

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const moeda = (v: number) => "R$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number) => (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dataBR = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const nomeDoEmail = (email: string) => nomeDeExibicao(email);

async function buscarTudo(tabela: string, colunas = "*"): Promise<any[]> {
  const todas: any[] = [];
  const passo = 1000;
  for (let de = 0; ; de += passo) {
    const { data, error } = await supabase.from(tabela).select(colunas).range(de, de + passo - 1);
    if (error || !data) break;
    todas.push(...data);
    if (data.length < passo) break;
  }
  return todas;
}

type Notificacao = {
  id: string; tipo: "full" | "devolucao" | "tarefa" | "promocao" | "correcao" | "estoque"; nivel: "critico" | "atencao" | "info"; titulo: string; detalhe: string; canal?: string;
  /** situação que a marcação "Resolvido / Sem ação efetiva" encerra: se mudar, a notificação volta a aparecer */
  ref?: string;
  estoqueId?: string; url?: string;
  /** só informa (ex.: devoluções que não afetaram a reputação): não conta nem aparece em "Todas" */
  informativa?: boolean;
  /** card de devoluções do canal por motivo */
  devMotivos?: ResumoCanalDev;
  correcaoId?: number;
};

export default function InicioPage() {
  useNomes();
  const router = useRouter();
  const [usuario, setUsuario] = useState<{ email: string; perfil: string } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [db, setDb] = useState<Record<string, any[]>>({});
  const [mapeamentos, setMapeamentos] = useState<any[]>([]);
  const [tarefas, setTarefas] = useState<any[]>([]);
  const [conclusoes, setConclusoes] = useState<Conclusao[]>([]);
  const [adiamentos, setAdiamentos] = useState<Adiamento[]>([]);
  const [anexos, setAnexos] = useState<any[]>([]);
  const [subtarefas, setSubtarefas] = useState<Subtarefa[]>([]);        // checklist de todas as tarefas (carregado uma vez)
  const [comentariosT, setComentariosT] = useState<Comentario[]>([]);   // comentários de todas as tarefas
  const [filtros, setFiltros] = useState<FiltrosTarefas>(FILTROS_VAZIOS);
  const [usuariosLista, setUsuariosLista] = useState<any[]>([]);
  const [saldoFull, setSaldoFull] = useState<any[]>([]);
  const [lancFull, setLancFull] = useState<any[]>([]);
  const [lancPropria, setLancPropria] = useState<any[]>([]);
  const [faltaMigration, setFaltaMigration] = useState(false);

  const [mesModo, setMesModo] = useState<"atual" | "anterior">("atual");
  const [analistaFiltro, setAnalistaFiltro] = useState("TODOS");
  // Olhinho "Ocultar informações": esconde faturamento, metas, % líquido e os cards dos canais (sobram só notificações e tarefas)
  const [ocultarInfo, setOcultarInfo] = useState(false);
  useEffect(() => { try { const q = new URLSearchParams(window.location.search); if (q.get("aba") === "agentes") { setAbaInicio("agentes"); setAgenteInicial(String(q.get("agente") || "").replace(/[^a-z0-9]/gi, "").slice(0, 30)); } } catch { /* sem query */ } }, []);
  useEffect(() => { try { setOcultarInfo(localStorage.getItem("inicio_ocultar_info") === "1"); } catch { /* sem armazenamento */ } }, []);
  const alternarOcultar = () => setOcultarInfo((v) => { const n = !v; try { localStorage.setItem("inicio_ocultar_info", n ? "1" : "0"); } catch { /* ignora */ } return n; });

  // Tarefas
  // Lista de tarefas: Vencidos / No prazo / Concluído / Todos (abre em Vencidos; se não houver nenhum, em No prazo)
  const [aba, setAba] = useState<AbaTarefa>("vencidos");
  const abaEscolhida = useRef(false);
  const pagTarefas = usePaginacao("inicio_tarefas", 10);
  const [filtroResp, setFiltroResp] = useState("TODOS");
  const [filtroNotif, setFiltroNotif] = useState<"todas" | "full" | "devolucao" | "tarefa" | "promocao" | "correcao" | "estoque">("todas");
  // Início = duas abas: Tarefas (agenda e ações) e Acompanhamento (avisos do Full/Devoluções/Vídeos + análises dos canais)
  // Abas do Início: Tarefas, as seis visões do antigo "Acompanhamento" (cada uma agora é uma aba) e as Datas comerciais
  const [abaInicio, setAbaInicio] = useState<"tarefas" | "notificacoes" | SubAnalitica | "datas" | "agentes">("tarefas");
  const [agenteInicial, setAgenteInicial] = useState("");
  // Correções de vídeo: produtos marcados "Com problemas" na aba Vídeos, por canal (cada analista marca o(s) canal(is) dele)
  const [correcoes, setCorrecoes] = useState<Correcao[]>([]);
  const [resolucoes, setResolucoes] = useState<Map<string, Resolucao>>(new Map());   // marcações "Resolvido / Sem ação efetiva" das notificações
  const [semAcaoLinhas, setSemAcaoLinhas] = useState<Set<number>>(new Set());          // linhas de correção de vídeo encerradas como "sem ação efetiva"
  const [verResolvidas, setVerResolvidas] = useState(false);
  const [correcoesCanais, setCorrecoesCanais] = useState<CorrecaoCanal[]>([]);
  const [erroCorrecao, setErroCorrecao] = useState("");
  // Itens fora de promoção (Mercado Livre): validade das promoções registrada ao salvar as campanhas + marcações "já promovi"
  const [validadesMl, setValidadesMl] = useState<PromoValidade[]>([]);
  const [marcasMl, setMarcasMl] = useState<(MarcaPromovido & { id?: number })[]>([]);
  const [buscaPromo, setBuscaPromo] = useState("");
  const [qtdPromoVisivel, setQtdPromoVisivel] = useState(100);
  const [verMarcados, setVerMarcados] = useState(false);
  const [erroPromo, setErroPromo] = useState("");
  const [subAbaTarefas, setSubAbaTarefas] = useState<"lista" | "calendario">("lista");
  // Eventos pessoais e férias no calendário (tabela home_eventos)
  const [eventos, setEventos] = useState<EventoCal[]>([]);
  const [eventosFaltam, setEventosFaltam] = useState(false);
  const [formEvento, setFormEvento] = useState<EventoCal | null>(null);
  const [salvandoEvento, setSalvandoEvento] = useState(false);
  // "Nova tarefa para mim": a pessoa coloca tarefas só para si (fixa ou cíclica)
  const [formMinhaTarefa, setFormMinhaTarefa] = useState<{ editar: any | null } | null>(null);
  const [salvandoMinha, setSalvandoMinha] = useState(false);
  const [erroMinha, setErroMinha] = useState("");
  const [erroEvento, setErroEvento] = useState("");
  const [mesCal, setMesCal] = useState(() => agoraSP().data.slice(0, 7));   // YYYY-MM exibido no calendário
  const [diaSel, setDiaSel] = useState<string | null>(null);                  // dia aberto (lista completa)
  const [temPush, setTemPush] = useState(false);                              // este navegador recebe alertas com o sistema fechado
  const [msgPush, setMsgPush] = useState("");
  // "Agora" renovado a cada 30 s: faz a tarefa virar "atrasada" e dispara os alertas sem precisar recarregar
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setAgora(new Date()), 30000); return () => clearInterval(i); }, []);
  const [permissaoNotif, setPermissaoNotif] = useState<"indisponivel" | "default" | "granted" | "denied">("indisponivel");
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) setPermissaoNotif(Notification.permission as any);
  }, []);

  useEffect(() => {
    const salvo = localStorage.getItem("usuario_logado");
    if (!salvo) { router.push("/login"); return; }
    try {
      const u = JSON.parse(salvo);
      setUsuario({ email: String(u.email || "").trim().toLowerCase(), perfil: String(u.perfil || "") });
    } catch { router.push("/login"); return; }
    carregarTudo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const carregarPromoMl = async () => {
    const vs: any[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await supabase.from("promocoes_validade_ml").select("id, conta, mlb, sku, promocao, data_inicio, data_fim").order("id").range(de, de + 999);
      if (error || !data) { if (error) setErroPromo(error.message); break; }
      vs.push(...data);
      if (data.length < 1000) break;
    }
    setValidadesMl(vs as PromoValidade[]);
    const { data: m } = await supabase.from("promocoes_ml_marcados").select("id, mlb, conta, marcado_em");
    setMarcasMl((m || []) as any[]);
  };
  useEffect(() => { carregarPromoMl(); }, []);

  const carregarCorrecoes = async () => {
    const [c, k] = await Promise.all([
      supabase.from("video_correcoes").select("*").eq("status", "aberta").order("id", { ascending: false }),
      supabase.from("video_correcoes_canais").select("*").order("id"),
    ]);
    if (c.error || k.error) { setErroCorrecao((c.error || k.error)!.message); return; }
    setErroCorrecao("");
    setCorrecoes((c.data || []) as Correcao[]);
    setCorrecoesCanais((k.data || []) as CorrecaoCanal[]);
  };
  useEffect(() => { carregarCorrecoes(); }, []);

  // "Acabou na concorrência": anúncios acompanhados (Ferramentas > Acompanhamento de estoque) que esgotaram e ainda não foram marcados como vistos.
  // Só aparece para quem tem acesso à página e só nos canais deixados à vista na sub-aba Configurações.
  const [acabouConc, setAcabouConc] = useState<Monitorado[]>([]);
  const carregarAcabouConc = async () => {
    try {
      const u = JSON.parse(localStorage.getItem("usuario_logado") || "{}");
      const pode = acessoTotal(String(u.perfil || "")) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/estoque-concorrencia"));
      if (!pode) { setAcabouConc([]); return; }
      const [m, c] = await Promise.all([
        supabase.from("estoque_monitorados").select("*").eq("ativo", true).eq("status", "esgotado").is("aviso_visto_em", null).order("esgotou_em", { ascending: false }).limit(200),
        supabase.from("config_regras_tiny").select("coluna").eq("campo", CAMPO_CANAIS_ESTOQUE).maybeSingle(),
      ]);
      if (m.error) { setAcabouConc([]); return; }
      const visiveis = canaisEstoqueVisiveis(c.data ? String((c.data as any).coluna ?? "") : null);
      setAcabouConc(((m.data || []) as Monitorado[]).filter((x) => avisoPendente(x) && visiveis.includes(x.canal)));
    } catch { setAcabouConc([]); }
  };
  useEffect(() => { carregarAcabouConc(); }, []);
  const marcarAcabouVisto = async (id: string) => {
    try {
      const r = await fetch("/api/estoque-concorrencia/itens", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id], visto: true }) });
      if (!r.ok) throw new Error();
    } catch { /* a lista recarrega abaixo e o aviso continua se não salvou */ }
    await carregarAcabouConc();
  };

  // Encerra UMA linha (canal) da correção como "Resolvido" ou "Sem ação efetiva", ou reabre. Quando todos os canais estão encerrados, a correção fecha:
  // com pelo menos um "Resolvido" o produto volta para os pendentes da aba Vídeos, com a tag "Corrigido".
  const marcarLinhaCorrecao = async (linha: CorrecaoCanal, acao: StatusResolucao | "reabrir") => {
    if (!usuario || !podeMarcarCanal(usuario, mapeamentos, linha.canal)) return;
    const feito = acao !== "reabrir";
    const campos = { feito, feito_por: feito ? usuario.email : null, feito_em: feito ? new Date().toISOString() : null };
    // a marca "sem ação" é gravada ANTES de fechar a correção, para a aba Vídeos já enxergar o resultado certo
    if (acao === "sem_acao") {
      const { error: eFlag } = await supabase.from("config_regras_tiny").upsert({ campo: campoSemAcaoLinha(linha.id as number), coluna: "1" }, { onConflict: "campo" });
      if (eFlag) return alert("Erro ao marcar: " + eFlag.message);
    } else {
      const { error: eFlag } = await supabase.from("config_regras_tiny").delete().eq("campo", campoSemAcaoLinha(linha.id as number));
      if (eFlag) return alert("Erro ao marcar: " + eFlag.message);
    }
    const { error } = await supabase.from("video_correcoes_canais").update(campos).eq("id", linha.id);
    if (error) return alert("Erro ao atualizar a correção: " + error.message);
    setSemAcaoLinhas((prev) => { const n = new Set(prev); if (acao === "sem_acao") n.add(linha.id as number); else n.delete(linha.id as number); return n; });
    const novos = correcoesCanais.map((x) => (x.id === linha.id ? { ...x, ...campos } : x));
    setCorrecoesCanais(novos);
    if (feito && correcaoConcluida(novos.filter((x) => x.correcao_id === linha.correcao_id))) {
      const { error: e2 } = await supabase.from("video_correcoes").update({ status: "concluida", concluido_em: new Date().toISOString() }).eq("id", linha.correcao_id);
      if (e2) return alert("Erro ao concluir a correção: " + e2.message);
      setCorrecoes((prev) => prev.filter((c) => c.id !== linha.correcao_id));
    }
  };

  // Notificação de Full / devolução: o responsável do canal (ou o admin) marca "Resolvido" ou "Sem ação efetiva"; "reabrir" desfaz.
  const marcarNotificacao = async (n: Notificacao, status: StatusResolucao | "reabrir") => {
    if (!usuario || !n.canal || !podeMarcarCanal(usuario, mapeamentos, n.canal)) return;
    const campo = campoResolucao(n.id);
    if (status === "reabrir") {
      const { error } = await supabase.from("config_regras_tiny").delete().eq("campo", campo);
      if (error) return alert("Erro ao reabrir: " + error.message);
      setResolucoes((prev) => { const m = new Map(prev); m.delete(n.id); return m; });
      return;
    }
    const r: Resolucao = { id: n.id, status, por: usuario.email, em: new Date().toISOString(), ref: n.ref ?? "" };
    const { error } = await supabase.from("config_regras_tiny").upsert({ campo, coluna: serializarResolucao(r) }, { onConflict: "campo" });
    if (error) return alert("Erro ao marcar: " + error.message);
    setResolucoes((prev) => new Map(prev).set(n.id, r));
  };

  const carregarTudo = async () => {
    setCarregando(true);
    const [tabelas, usuarios, adsLanc] = await Promise.all([
      Promise.all(TABELAS_RESUMO.map(async (t) => [t, await buscarTudo(t)] as const)),
      buscarTudo("usuarios_permissoes", "id, email, perfil, paginas_permitidas, agendas"),
      buscarTudo("ads_campanhas_lancamentos", "canal, mes_referencia, investimento").catch(() => [] as any[]),   // investimento lançado no Adsense
    ]);
    const resultado: Record<string, any[]> = {};
    tabelas.forEach(([t, linhas]) => { resultado[t] = linhas; });
    resultado.ads_campanhas_lancamentos = adsLanc;
    setDb(resultado);
    setResolucoes(lerResolucoes(resultado.config_regras_tiny));
    setSemAcaoLinhas(lerSemAcaoLinhas(resultado.config_regras_tiny));
    setUsuariosLista(usuarios);
    await carregarHome();

    const [saldo, lf, lp] = await Promise.all([
      supabase.from("vw_fulfillment_saldo_sku").select("*"),
      supabase.from("full_lancamentos").select("canal, mes_referencia, sku, produto, qtd_vendida, taxa_devolucao, qtd_devolucoes"),
      supabase.from("vendas_padrao_lancamentos").select("canal, mes_referencia, sku, produto, qtd_vendida, taxa_devolucao, qtd_devolucoes"),
    ]);
    setSaldoFull(saldo.data || []);
    setLancFull(lf.data || []);
    setLancPropria(lp.data || []);
    setCarregando(false);
  };

  // o painel de tarefa vencida (em qualquer tela) avisa quando alguém troca a data: a lista daqui se atualiza
  useEffect(() => {
    const recarregar = () => { carregarHome(); };
    window.addEventListener(EVENTO_TAREFAS_ALTERADAS, recarregar);
    return () => window.removeEventListener(EVENTO_TAREFAS_ALTERADAS, recarregar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // checklist e comentários das tarefas; se as tabelas ainda não existirem, as tarefas seguem normais, sem essa parte
  const carregarExtrasTarefas = async () => {
    const [sb, cm] = await Promise.all([
      supabase.from("home_tarefas_subtarefas").select("*").order("ordem").order("id"),
      supabase.from("home_tarefas_comentarios").select("*").order("created_at").order("id"),
    ]);
    setSubtarefas(sb.error ? [] : (sb.data as Subtarefa[]) || []);
    setComentariosT(cm.error ? [] : (cm.data as Comentario[]) || []);
  };

  const carregarHome = async () => {
    const [m, t, c, a] = await Promise.all([
      supabase.from("home_responsaveis_canais").select("*"),
      supabase.from("home_tarefas").select("*").order("id", { ascending: false }),
      supabase.from("home_tarefas_conclusoes").select("*"),
      supabase.from("home_tarefas_anexos").select("*").order("id"),
    ]);
    if (m.error || t.error || c.error || a.error) { setFaltaMigration(true); return; }
    setFaltaMigration(false);
    await carregarFeriadosExtras(supabase);   // antes das tarefas: o cálculo de dias úteis já usa os feriados extras
    setMapeamentos(m.data || []);
    // linhas antigas repetidas (uma por analista) ficam escondidas: a tarefa agora é uma só, com vários responsáveis
    setTarefas((t.data || []).filter((x: any) => !x.legado).map((x: any) => ({ ...x, responsaveis: (x.responsaveis || []).map((e: string) => String(e).trim().toLowerCase()) })));
    setConclusoes(c.data || []);
    setAnexos(a.data || []);
    await carregarExtrasTarefas();
    // trocas de data feitas pelos analistas (tarefa vencida); se a tabela ainda não existir, segue sem elas
    const ad = await supabase.from("home_tarefas_adiamentos").select("*").order("id");
    setAdiamentos(ad.error ? [] : ad.data || []);
    // eventos e férias do calendário; se a tabela ainda não existir, o calendário segue só com as tarefas
    const ev = await supabase.from("home_eventos").select("*").order("data_inicio");
    setEventosFaltam(!!ev.error);
    setEventos(ev.error ? [] : (ev.data || []).map((x: any) => ({ ...x, email: String(x.email || "").trim().toLowerCase(), data_inicio: String(x.data_inicio).slice(0, 10), data_fim: String(x.data_fim).slice(0, 10), hora: x.hora ? String(x.hora).slice(0, 5) : null })));
  };

  const isAdmin = acessoTotal(usuario?.perfil);
  const hoje = agoraSP(agora).data;
  const usuarioCal = usuario ? { email: usuario.email, perfil: usuario.perfil } : null;

  // ---- Mês (mesma regra do Dashboard)
  const mesIso = useMemo(() => {
    if (mesModo === "atual") return new Date().toISOString().slice(0, 7);
    const d = new Date(); d.setMonth(d.getMonth() - 1);
    return d.toISOString().slice(0, 7);
  }, [mesModo]);
  const mesBarra = `${mesIso.slice(5, 7)}/${mesIso.slice(0, 4)}`;

  // ---- Resumo por canal (mesmos números do Dashboard)
  const resumo: ResumoCanal[] = useMemo(() => {
    if (!db.vendas_canais) return [];
    try { return calcularResumoCanais(db, mesIso); } catch (e) { console.error("Erro no resumo dos canais:", e); return []; }
  }, [db, mesIso]);

  // ---- Analistas disponíveis (e-mails únicos)
  const analistas = useMemo(() => {
    const mapa = new Map<string, { email: string; perfil: string }>();
    usuariosLista.forEach((u: any) => {
      const email = String(u.email || "").trim().toLowerCase();
      if (!email) return;
      const atual = mapa.get(email);
      if (!atual || (acessoTotal(u.perfil) && !acessoTotal(atual.perfil))) mapa.set(email, { email, perfil: String(u.perfil || "") });
    });
    return Array.from(mapa.values()).sort((a, b) => nomeDoEmail(a.email).localeCompare(nomeDoEmail(b.email)));
  }, [usuariosLista]);
  const analistasNaoAdmin = analistas.filter((a) => !acessoTotal(a.perfil));

  const canaisDoEmail = (email: string) => new Set(mapeamentos.filter((m: any) => String(m.email).trim().toLowerCase() === email).map((m: any) => norm(m.canal)));

  // canais vinculados ao usuário logado (calendário de datas comerciais: cada analista vê as datas dos canais dele)
  const meusCanaisNomes = useMemo(() => mapeamentos.filter((m: any) => String(m.email).trim().toLowerCase() === String(usuario?.email || "").trim().toLowerCase()).map((m: any) => String(m.canal)), [mapeamentos, usuario]);
  // abas de canais, faturamento e metas: só admin, analista (ou quem tem canal atribuído); os demais ficam com Tarefas e Notificações
  const podeVerCanais = veCanais(usuario?.perfil, meusCanaisNomes.length);
  useEffect(() => {
    if (usuario && !podeVerCanais && abaInicio !== "tarefas" && abaInicio !== "notificacoes" && abaInicio !== "agentes") setAbaInicio("tarefas");
  }, [usuario, podeVerCanais, abaInicio]);
  const emailAlvo = isAdmin ? (analistaFiltro === "TODOS" ? "" : analistaFiltro) : (usuario?.email || "");
  const canaisVisiveis: ResumoCanal[] = useMemo(() => {
    if (!usuario) return [];
    if (isAdmin && analistaFiltro === "TODOS") return resumo;
    const meus = canaisDoEmail(emailAlvo);
    return resumo.filter((c) => meus.has(norm(c.canal)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumo, mapeamentos, usuario, isAdmin, analistaFiltro, emailAlvo]);
  const nomesVisiveis = useMemo(() => new Set(canaisVisiveis.map((c) => norm(c.canal))), [canaisVisiveis]);

  // Baixar planilha: o resumo dos canais (só os que esta pessoa pode ver) vai para o botão "Baixar planilha"
  const abasParaPlanilha = useRef<() => any[]>(() => []);
  useEffect(() => registrarAbasDaTela(() => abasParaPlanilha.current()), []);
  abasParaPlanilha.current = () => (!podeVerCanais ? [] : [{
    nome: "Resumo por canal",
    linhas: canaisVisiveis.map((c) => ({
      "Canal": c.canal, "Responsável": c.responsavel, "Mês": mesBarra,
      "Meta (R$)": c.metaValor, "% da meta": c.progressoMetaPct / 100,
      "Faturamento bruto (R$)": c.faturadoBruto, "Faturamento c/ redutor (R$)": c.faturadoComRedutor, "Repasse líquido (R$)": c.repasseLiquidoTotal,
      "Lucro líquido real (R$)": c.lucroLiquidoReal, "Projeção (R$)": c.projecaoFaturamento,
      "Margem bruta": c.margemBrutaPct / 100, "Margem líquida": c.margemLiquidaPct / 100,
      "Pedidos": c.pedidos, "Unidades": c.unidades, "Ticket médio (R$)": c.ticketMedio, "Ads gasto (R$)": c.adsGasto,
      "Devoluções (R$)": c.devolucoesValor, "Cancelados (R$)": c.canceladosValor,
    })),
  }, {
    nome: "Top produtos por canal",
    linhas: canaisVisiveis.flatMap((c) => c.topProdutos.map((t) => ({ "Canal": c.canal, "SKU": t.sku, "Produto": t.produto, "Quantidade": t.qtd, "Faturamento (R$)": t.faturamento }))),
  }]);

  // Evolução dos canais do analista contra a meta (cartões do topo da aba Tarefas)
  const totais = useMemo(() => {
    const fat = canaisVisiveis.reduce((a, c) => a + c.faturadoComRedutor, 0);
    const meta = canaisVisiveis.reduce((a, c) => a + c.metaValor, 0);
    const lucro = canaisVisiveis.reduce((a, c) => a + c.lucroLiquidoReal, 0);
    const bruto = canaisVisiveis.reduce((a, c) => a + c.faturadoBruto, 0);
    return { fat, meta, lucro, margem: bruto > 0 ? (lucro / bruto) * 100 : 0, progresso: meta > 0 ? (fat / meta) * 100 : 0 };
  }, [canaisVisiveis]);
  const analistasDoCanal = (canal: string) =>
    mapeamentos.filter((m: any) => norm(m.canal) === norm(canal)).map((m: any) => nomeDoEmail(m.email).split(" ")[0]);

  // ---- Tarefas
  // Cada tarefa é UMA só, com vários responsáveis; cada um tem o próprio status (por ciclo, nas cíclicas).
  const hojeInfo = agoraSP(agora);
  const hojeData = hojeInfo.data;
  const emailRef = isAdmin ? (filtroResp === "TODOS" ? "" : filtroResp) : (usuario?.email || "");

  const minhasTarefas = useMemo(() => {
    if (!usuario) return [];
    // com uma pessoa em foco, vale o prazo dela (o novo, se ela trocou a data da tarefa vencida)
    return tarefas.filter((t: any) => (emailRef ? (t.responsaveis || []).includes(emailRef) : isAdmin)).map((t: any) => (emailRef ? comPrazoDe(t, emailRef, adiamentos) : t));
  }, [tarefas, usuario, isAdmin, emailRef, adiamentos]);

  // "feita": para o analista (ou admin filtrando alguém) vale o status dele; para o admin sem filtro, só quando TODOS concluíram
  const tarefaFeita = (t: any) => {
    if (emailRef) return concluiu(t, emailRef, conclusoes, hojeData);
    const st = statusPorResponsavel(t, conclusoes, hojeData);
    return st.length > 0 && st.every((s) => s.concluida);
  };

  // Situação de cada tarefa para o usuário em foco: Vencidos (passou do prazo e não concluiu), No prazo (pendente dentro do prazo), Concluído.
  // Diária em fim de semana/feriado fica de folga: não é pendência nem concluída (só aparece em "Todos").
  const situacaoDe = (t: any) => classificarTarefa({ folga: emFolga(t, hojeData), feita: tarefaFeita(t), atrasada: estaAtrasada(t, hojeData, hojeInfo.hora) });
  const contagem = contarPorSituacao(minhasTarefas.map(situacaoDe));
  const qtdVencidos = contagem.vencidos, qtdNoPrazo = contagem.no_prazo, qtdConcluidas = contagem.concluidas;
  const qtdAndamento = qtdVencidos + qtdNoPrazo;   // selo da aba "Tarefas" e do resumo: tudo o que ainda está pendente
  // abre em Vencidos; sem nenhum vencido, em No prazo (só na primeira carga: depois vale a escolha da pessoa)
  useEffect(() => {
    if (carregando || abaEscolhida.current) return;
    abaEscolhida.current = true;
    if (qtdVencidos === 0 && qtdNoPrazo > 0) setAba("no_prazo");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, qtdVencidos, qtdNoPrazo]);
  const chaveVenc = (t: any) => {
    const v = vencimento(t, hojeData);
    return v.data ? `${v.data} ${v.hora || "23:59"}` : "9999-12-31 23:59";
  };
  const canaisDaPessoa = useMemo(() => {
    const m = new Map<string, string[]>();
    mapeamentos.forEach((x: any) => { const e = String(x.email || "").trim().toLowerCase(); m.set(e, [...(m.get(e) || []), String(x.canal || "")]); });
    return m;
  }, [mapeamentos]);
  const canaisDoFiltro = useMemo(() => Array.from(new Set(mapeamentos.map((x: any) => String(x.canal || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [mapeamentos]);
  const subsDaTarefa = useMemo(() => {
    const m = new Map<string, Subtarefa[]>();
    subtarefas.forEach((x) => { const k = String(x.tarefa_id); m.set(k, [...(m.get(k) || []), x]); });
    return m;
  }, [subtarefas]);
  const comentariosDaTarefa = useMemo(() => {
    const m = new Map<string, Comentario[]>();
    comentariosT.forEach((x) => { const k = String(x.tarefa_id); m.set(k, [...(m.get(k) || []), x]); });
    return m;
  }, [comentariosT]);
  const tarefasFiltradas = useMemo(() => {
    const ctx = { meuEmail: usuario?.email || "", canaisDe: (e: string) => canaisDaPessoa.get(e) || [], nomeDe: (e: string) => nomeDoEmail(e), subsDe: (id: number | string) => subsDaTarefa.get(String(id)) || [] };
    const base = minhasTarefas.filter((t: any) => {
      const sit = situacaoDe(t);
      const naAba = aba === "todos" ? true : aba === "vencidos" ? sit === "vencida" : aba === "no_prazo" ? sit === "no_prazo" : sit === "concluida";
      return naAba && passaFiltros(t, filtros, ctx);
    });
    return base.slice().sort((a: any, b: any) => {
      const fa = tarefaFeita(a), fb = tarefaFeita(b);
      if (fa !== fb) return fa ? 1 : -1;
      return chaveVenc(a).localeCompare(chaveVenc(b)) || Number(a.id) - Number(b.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minhasTarefas, aba, conclusoes, hojeData, hojeInfo.hora, emailRef, filtros, canaisDaPessoa, subsDaTarefa, usuario]);
  const pgT = paginar(tarefasFiltradas.length, pagTarefas.pagina, pagTarefas.tamanho);
  const tarefasPagina = tarefasFiltradas.slice(pgT.inicio, pgT.fim);

  // Marca/desmarca a conclusão de UM responsável na ocorrência vigente. O analista só mexe na própria; o admin em qualquer uma.
  const alternarConclusao = async (t: any, email: string) => {
    if (!usuario || (!isAdmin && email !== usuario.email)) return;
    const ciclo = inicioCiclo(t, hojeData);
    const jaFeita = concluiu(t, email, conclusoes, hojeData);
    if (jaFeita) {
      const { error } = await supabase.from("home_tarefas_conclusoes").delete().eq("tarefa_id", t.id).eq("email", email).eq("ciclo", ciclo);
      if (error) return alert("Erro ao reabrir a tarefa: " + error.message);
      setConclusoes((prev) => prev.filter((c) => !(String(c.tarefa_id) === String(t.id) && c.email === email && String(c.ciclo).slice(0, 10) === ciclo)));
      try { window.dispatchEvent(new Event(EVENTO_TAREFAS_ALTERADAS)); } catch { /* ignora */ }
    } else {
      const nova = { tarefa_id: t.id, email, ciclo, concluida_em: new Date().toISOString(), concluida_por: usuario.email };
      const { error } = await supabase.from("home_tarefas_conclusoes").upsert(nova, { onConflict: "tarefa_id,email,ciclo" });
      if (error) return alert("Erro ao concluir a tarefa: " + error.message);
      setConclusoes((prev) => [...prev, nova]);
      try { window.dispatchEvent(new Event(EVENTO_TAREFAS_ALTERADAS)); } catch { /* ignora */ }
    }
  };

  /** Cria ou edita uma tarefa que a pessoa coloca para si mesma. O responsável é sempre ela (nunca outra pessoa nem um administrador). */
  const salvarMinhaTarefa = async (f: FormTarefaPropria) => {
    if (!usuario) return;
    const editar = formMinhaTarefa?.editar || null;
    if (editar && !podeMexerNaTarefa(isAdmin, editar, usuario.email)) return setErroMinha("Você só pode editar as tarefas que criou para si.");
    setSalvandoMinha(true); setErroMinha("");
    const linha = linhaDaTarefaPropria(f, usuario.email);
    const { error } = editar
      ? await supabase.from("home_tarefas").update(linha).eq("id", editar.id)
      : await supabase.from("home_tarefas").insert({ ...linha, criado_por: usuario.email, concluida: false });
    setSalvandoMinha(false);
    if (error) return setErroMinha("Não consegui salvar a tarefa: " + error.message);
    setFormMinhaTarefa(null);
    await carregarHome();
    try { window.dispatchEvent(new Event(EVENTO_TAREFAS_ALTERADAS)); } catch { /* ignora */ }
  };

  const excluirTarefa = async (t: any) => {
    if (!usuario || !podeMexerNaTarefa(isAdmin, t, usuario.email)) return;
    if (!confirm(`Excluir a tarefa "${t.titulo}" para ${(t.responsaveis || []).map(nomeDoEmail).join(", ")}?`)) return;
    const arquivos = anexos.filter((a: any) => String(a.tarefa_id) === String(t.id)).map((a: any) => a.caminho);
    if (arquivos.length) await supabase.storage.from("anexos").remove(arquivos);
    const { error } = await supabase.from("home_tarefas").delete().eq("id", t.id);
    if (error) return alert("Erro ao excluir: " + error.message);
    setTarefas((prev) => prev.filter((x) => x.id !== t.id));
    setAnexos((prev) => prev.filter((a: any) => String(a.tarefa_id) !== String(t.id)));
    setConclusoes((prev) => prev.filter((c) => String(c.tarefa_id) !== String(t.id)));
  };

  // criar/editar tarefas agora é na Área do gestor; o lápis leva direto para a tarefa certa
  const iniciarEdicao = (tVista: any) => router.push(`/area-gestor?aba=tarefas&editar=${encodeURIComponent(String(tVista.id))}`);

  const urlAnexo = (a: any) => supabase.storage.from("anexos").getPublicUrl(a.caminho, { download: a.nome }).data.publicUrl;
  const tamanhoLegivel = (b?: number | null) => (!b ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

  // ---- Alertas no Windows
  // 1) Web Push: o servidor avisa mesmo com o sistema FECHADO (o navegador só precisa estar em execução).
  // 2) Plano B (Notification API): se o push não estiver ativo neste navegador, avisa enquanto a aba estiver aberta.
  const ativarAlertas = async () => {
    if (!("Notification" in window)) return;
    const r = await Notification.requestPermission();
    setPermissaoNotif(r as any);
    if (r !== "granted" || !usuario) return;
    const reg = await registrarPush(usuario.email);
    setTemPush(reg.ok);
    setMsgPush(reg.ok ? "Alertas ativos: você será avisado mesmo com o sistema fechado." : "Alertas ativos só com o sistema aberto. " + (reg.motivo || ""));
    if (reg.ok) await enviarTeste(); else { try { new Notification("Alertas ativados", { body: "Você será avisado enquanto o sistema estiver aberto." }); } catch { /* ignora */ } }
  };
  const enviarTeste = async () => {
    if (!usuario) return;
    try {
      const r = await fetch("/api/tarefas/alertas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ teste: usuario.email }) });
      const j = await r.json().catch(() => ({}));
      setMsgPush(r.ok && j.ok ? "Teste enviado: a notificação deve aparecer em instantes." : "Não consegui enviar o teste: " + (j.erro || r.status));
    } catch (e: any) { setMsgPush("Não consegui enviar o teste: " + (e?.message || e)); }
  };

  // Navegador que já tem permissão: garante a assinatura (renova se mudou) e descobre se o push está ativo
  useEffect(() => {
    if (!usuario || permissaoNotif !== "granted" || !suportaPush()) return;
    registrarPush(usuario.email).then(async (r) => setTemPush(r.ok || (await temAssinaturaAtiva())));
  }, [usuario, permissaoNotif]);

  // Pop-up + som + notificação do Windows ao chegar no horário de aviso: ver app/components/AlertaTarefasGlobal.tsx (vale em todas as páginas e abas)
  const testarPopup = () => window.dispatchEvent(new Event("bestfit-testar-alerta"));

  // ---- Itens fora de promoção: promoção vencida e sem outra campanha (só das contas que o usuário enxerga)
  const foraPromo = useMemo(
    () => foraDePromocao(validadesMl.filter((v) => nomesVisiveis.has(norm(v.conta))), marcasMl, hoje),
    [validadesMl, marcasMl, nomesVisiveis, hoje],
  );
  const foraPromoFiltrado = useMemo(() => {
    const t = norm(buscaPromo);
    return t ? foraPromo.filter((i) => norm(i.mlb).includes(t) || norm(i.sku).includes(t) || norm(i.ultimaPromocao).includes(t)) : foraPromo;
  }, [foraPromo, buscaPromo]);
  const marcadosVisiveis = useMemo(() => marcasMl.filter((m) => !m.conta || nomesVisiveis.has(norm(m.conta))), [marcasMl, nomesVisiveis]);

  const marcarPromovido = async (item: { mlb: string; conta: string }) => {
    const { error } = await supabase.from("promocoes_ml_marcados").upsert({ mlb: item.mlb, conta: item.conta, marcado_em: new Date().toISOString(), marcado_por: usuario?.email || null }, { onConflict: "mlb" });
    if (error) { setErroPromo("Não consegui marcar: " + error.message); return; }
    await carregarPromoMl();
  };
  const desmarcarPromovido = async (mlb: string) => {
    const { error } = await supabase.from("promocoes_ml_marcados").delete().eq("mlb", mlb);
    if (error) { setErroPromo("Não consegui desfazer: " + error.message); return; }
    await carregarPromoMl();
  };

  // ---- Notificações
  const notificacoes: Notificacao[] = useMemo(() => {
    const lista: Notificacao[] = [];

    // Anúncios do Mercado Livre fora de promoção: um aviso-resumo (a lista por MLB fica na aba "Itens fora de promoção")
    if (foraPromo.length > 0) {
      lista.push({ id: "promo-fora", tipo: "promocao", nivel: "atencao", titulo: `${foraPromo.length} anúncio(s) do Mercado Livre fora de promoção`, detalhe: "A promoção venceu e eles não estão em outra campanha. Veja a lista na aba “Itens fora de promoção”." });
    }

    // Anúncios da concorrência que acabaram (um aviso por anúncio, até alguém marcar como visto)
    acabouConc.forEach((m) => {
      lista.push({ id: `estoque-${m.id}`, estoqueId: m.id, tipo: "estoque", nivel: "atencao", titulo: `Acabou na concorrência${m.canal !== "mercadolivre" ? " (" + (canalEstoque(m.canal)?.nome ?? m.canal) + ")" : ""}: ${m.titulo || m.item_id}`, detalhe: `${m.vendedor ? m.vendedor + " · " : ""}${m.item_id}${m.esgotou_em ? " · visto em " + new Date(m.esgotou_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : ""}`, url: m.url });
    });

    // Vídeos com problema: um aviso por produto, com os canais que ainda faltam corrigir
    correcoesVisiveis(correcoes, correcoesCanais, mapeamentos, { admin: isAdmin, email: emailAlvo }).forEach(({ correcao, canais }) => {
      const faltam = canais.filter((c) => !c.feito).map((c) => c.canal);
      if (faltam.length === 0) return;
      lista.push({ id: `correcao-${correcao.id}`, correcaoId: correcao.id, tipo: "correcao", nivel: "atencao", titulo: `Pai ${correcao.sku_pai}${correcao.produto ? " · " + correcao.produto : ""} — corrigir anúncio`, detalhe: `Corrigir em: ${faltam.join(", ")}. Depois de corrigir, marque “Resolvido” (ou “Sem ação efetiva”) em cada canal.` });
    });

    // Estoque no Full (armazenagem): do mais urgente para o menos
    saldoFull
      .filter((s: any) => (s.nivel === "ALERTA" || s.nivel === "COBRANDO") && nomesVisiveis.has(norm(s.canal)))
      .sort((a: any, b: any) => (a.nivel === b.nivel ? Number(a.dias_para_cobranca) - Number(b.dias_para_cobranca) : a.nivel === "COBRANDO" ? -1 : 1))
      .forEach((s: any) => {
        const qtd = Number(s.nivel === "COBRANDO" ? s.qtd_cobrando : s.qtd_em_alerta) || Number(s.saldo_lotes) || 0;
        const dias = Number(s.dias_para_cobranca);
        lista.push(s.nivel === "COBRANDO"
          ? { id: `full-${s.canal}-${s.sku}`, ref: `cobrando:${qtd}`, tipo: "full", nivel: "critico", canal: s.canal, titulo: `${s.sku} — armazenagem em cobrança`, detalhe: `${s.canal}: ${qtd} un. no Full passaram do prazo (lote mais antigo com ${s.lote_mais_antigo_dias} dias).` }
          : { id: `full-${s.canal}-${s.sku}`, ref: `alerta:${qtd}`, tipo: "full", nivel: "atencao", canal: s.canal, titulo: `${s.sku} — ${dias <= 1 ? "falta 1 dia" : `faltam ${dias} dias`} para cobrar armazenagem`, detalhe: `${s.canal}: ${qtd} un. com ${s.lote_mais_antigo_dias} dias no Full.` });
      });

    // Devoluções do mês por motivo: "Arrependimento da compra" não afeta a reputação; qualquer outro motivo afeta
    resumirDevolucoesPorCanal(db.devolucoes || [], mesIso, (c) => nomesVisiveis.has(norm(c)), norm).forEach((r) => {
      lista.push({
        id: `devmot-${norm(r.canal)}-${mesIso}`, ref: String(r.afetou), tipo: "devolucao", nivel: r.afetou > 0 ? "atencao" : "info", canal: r.canal, devMotivos: r, informativa: r.afetou === 0,
        titulo: `${r.canal} — devoluções de ${mesBarra}`, detalhe: "",
      });
    });

    // Devoluções altas (análises salvas da aba Full e da Logística Própria, no mês selecionado)
    const melhor = new Map<string, any>();
    [...lancFull, ...lancPropria].forEach((l: any) => {
      if (String(l.mes_referencia) !== mesBarra || !nomesVisiveis.has(norm(l.canal))) return;
      const taxa = Number(l.taxa_devolucao) || 0, dev = Number(l.qtd_devolucoes) || 0, vend = Number(l.qtd_vendida) || 0;
      if (dev <= 0 || taxa < DEV_ATENCAO || vend < DEV_AMOSTRA_MIN) return;
      const k = `${norm(l.canal)}|${l.sku}`;
      if (!melhor.has(k) || taxa > Number(melhor.get(k).taxa_devolucao)) melhor.set(k, l);
    });
    Array.from(melhor.values()).sort((a, b) => Number(b.taxa_devolucao) - Number(a.taxa_devolucao)).forEach((l: any) => {
      const taxa = Number(l.taxa_devolucao);
      lista.push({
        id: `dev-${l.canal}-${l.sku}-${mesBarra}`, ref: String(l.qtd_devolucoes), tipo: "devolucao", nivel: taxa >= DEV_CRITICO ? "critico" : "atencao", canal: l.canal,
        titulo: `${l.sku}${l.produto && l.produto !== "Produto Desconhecido" ? " · " + l.produto : ""} — ${pct(taxa)} de devolução`,
        detalhe: `${l.canal}: ${l.qtd_devolucoes} devolvida(s) em ${l.qtd_vendida} vendida(s) em ${mesBarra}.${taxa >= DEV_CRITICO ? " Envio ao Full não recomendado." : ""}`,
      });
    });

    // Tarefas pendentes que estão atrasadas ou vencem nos próximos 2 dias (cíclicas pendentes aparecem no dia do vencimento)
    minhasTarefas.filter((t: any) => !emFolga(t, hoje) && !tarefaFeita(t)).forEach((t: any) => {
      const v = vencimento(t, hoje);
      if (!v.data) return;
      let dias = diferencaDias(hoje, v.data);
      const atrasadaHoje = dias === 0 && estaAtrasada(t, hoje, hojeInfo.hora);
      if (dias > 2) return;
      const quem = isAdmin && !emailRef ? ` · ${statusPorResponsavel(t, conclusoes, hoje).filter((s) => !s.concluida).map((s) => nomeDoEmail(s.email).split(" ")[0]).join(", ")} pendente(s)` : "";
      lista.push({
        id: `tarefa-${t.id}`, tipo: "tarefa", nivel: dias < 0 || atrasadaHoje ? "critico" : "atencao",
        titulo: `${t.titulo} — ${dias < 0 ? `atrasada há ${-dias} dia(s)` : atrasadaHoje ? `venceu às ${v.hora}` : dias === 0 ? `vence hoje${v.hora ? " às " + v.hora : ""}` : `vence em ${dias} dia(s)`}`,
        detalhe: `${ehCiclica(t) ? textoCiclo(t) : `Prazo ${dataBR(v.data)}${v.hora ? " às " + v.hora : ""}`}${quem}`,
      });
    });
    return lista;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saldoFull, lancFull, lancPropria, nomesVisiveis, mesBarra, mesIso, db.devolucoes, minhasTarefas, conclusoes, hoje, hojeInfo.hora, isAdmin, emailRef, foraPromo, correcoes, correcoesCanais, mapeamentos, emailAlvo, acabouConc]);

  // marcadas como "Resolvido" / "Sem ação efetiva" saem da lista (e voltam se a situação mudar, ex.: chegaram mais devoluções)
  const estaResolvida = (n: Notificacao) => n.ref !== undefined && resolucaoVale(resolucoes.get(n.id), n.ref);
  const pendentes = notificacoes.filter((n) => !estaResolvida(n));
  const resolvidasLista = notificacoes.filter((n) => estaResolvida(n));
  // As notificações de tarefa ficam na aba Tarefas (lá o prazo e o atraso já aparecem em cada cartão): o Acompanhamento mostra só o resto
  const notifFiltradas = pendentes.filter((n) => (filtroNotif === "todas" ? !n.informativa && n.tipo !== "tarefa" : n.tipo === filtroNotif));
  const contar = (tipo: string) => pendentes.filter((n) => n.tipo === tipo && !n.informativa).length;
  const totalPendentes = pendentes.filter((n) => !n.informativa && n.tipo !== "tarefa").length;
  const listaCorrecoes = useMemo(() => correcoesVisiveis(correcoes, correcoesCanais, mapeamentos, { admin: isAdmin, email: emailAlvo }), [correcoes, correcoesCanais, mapeamentos, isAdmin, emailAlvo]);

  // ---------------------------------------------------------------------------------------------
  const corNivel = (nivel: string) => (nivel === "critico" ? "border-rose-800/60 bg-rose-950/30 text-rose-200" : nivel === "atencao" ? "border-amber-800/60 bg-amber-950/20 text-amber-200" : "border-slate-700 bg-slate-900 text-slate-200");
  const iconeTipo = (tipo: string) => (tipo === "full" ? "📦" : tipo === "devolucao" ? "↩️" : tipo === "promocao" ? "🏷️" : tipo === "correcao" ? "🛠️" : tipo === "estoque" ? "🚨" : "📝");
  const devs = (n: number) => `${n} ${n === 1 ? "devolução" : "devoluções"}`;
  // uma linha (canal) da correção de vídeo, com "Resolvido" e "Sem ação efetiva"
  const linhaCorrecao = (c: CorrecaoCanal) => {
    const pode = podeMarcarCanal(usuario, mapeamentos, c.canal);
    const sem = semAcaoLinhas.has(c.id as number);
    const dica = pode ? "" : "Só o responsável por este canal marca";
    return (
      <div key={c.id} data-correcao-linha={c.canal} className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${pode ? "" : "opacity-60"}`}>
        <span className={`min-w-[7rem] ${c.feito ? "text-slate-500" : "text-slate-200 font-bold"}`}>{c.canal}</span>
        <label className={`flex items-center gap-1.5 ${pode ? "cursor-pointer" : ""}`} title={dica}>
          <input type="checkbox" data-correcao-resolvido={c.canal} checked={c.feito && !sem} disabled={!pode} onChange={() => marcarLinhaCorrecao(c, c.feito && !sem ? "reabrir" : "resolvido")} className="accent-emerald-500 w-4 h-4" />
          <span className="text-emerald-300 font-semibold">Resolvido</span>
        </label>
        <label className={`flex items-center gap-1.5 ${pode ? "cursor-pointer" : ""}`} title={dica}>
          <input type="checkbox" data-correcao-sem-acao={c.canal} checked={c.feito && sem} disabled={!pode} onChange={() => marcarLinhaCorrecao(c, c.feito && sem ? "reabrir" : "sem_acao")} className="accent-slate-400 w-4 h-4" />
          <span className="text-slate-300 font-semibold">Sem ação efetiva</span>
        </label>
        {c.feito && <span className="text-[10px] text-slate-400">{sem ? "Sem ação" : "✔"} {c.feito_por ? nomeDoEmail(c.feito_por).split(" ")[0] : ""} {dataBR(c.feito_em)}</span>}
      </div>
    );
  };
  // controles "Resolvido / Sem ação efetiva" de uma notificação (Full, devolução)
  const controlesNotif = (n: Notificacao) => {
    if (!n.canal || n.informativa) return null;
    const pode = podeMarcarCanal(usuario, mapeamentos, n.canal);
    return (
      <div data-controles-notif={n.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 pt-2 border-t border-white/10 text-[11px] ${pode ? "" : "opacity-60"}`} title={pode ? "" : "Só o responsável por este canal marca"}>
        <label className={`flex items-center gap-1.5 ${pode ? "cursor-pointer" : ""}`}>
          <input type="checkbox" data-notif-resolvido={n.id} checked={false} disabled={!pode} onChange={() => marcarNotificacao(n, "resolvido")} className="accent-emerald-500 w-4 h-4" />
          <span className="font-semibold text-emerald-300">Resolvido</span>
        </label>
        <label className={`flex items-center gap-1.5 ${pode ? "cursor-pointer" : ""}`}>
          <input type="checkbox" data-notif-sem-acao={n.id} checked={false} disabled={!pode} onChange={() => marcarNotificacao(n, "sem_acao")} className="accent-slate-400 w-4 h-4" />
          <span className="font-semibold text-slate-300">Sem ação efetiva</span>
        </label>
      </div>
    );
  };
  const corPrioridade = (p: string) => (p === "Alta" ? "bg-rose-950/60 text-rose-300 border-rose-800/50" : p === "Baixa" ? "bg-slate-800 text-slate-300 border-slate-700" : "bg-amber-950/50 text-amber-300 border-amber-800/50");

  // ---- Calendário do mês: resumo em cada dia; clicando no dia abre a lista completa
  const tarefaFeitaEm = (t: any, dia: string) => {
    if (emailRef) return concluiu(t, emailRef, conclusoes, dia);
    const st = statusPorResponsavel(t, conclusoes, dia);
    return st.length > 0 && st.every((x) => x.concluida);
  };
  const tarefasDoDia = (dia: string) =>
    minhasTarefas
      .map((t: any) => ({ t, o: ocorreNoDia(t, dia) }))
      .filter((x) => x.o.ocorre)
      .sort((a, b) => (hhmm(a.t.hora_entrega) || "99:99").localeCompare(hhmm(b.t.hora_entrega) || "99:99") || String(a.t.titulo).localeCompare(String(b.t.titulo)));
  const NOMES_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const mudarMes = (delta: number) => {
    const [a, m] = mesCal.split("-").map(Number);
    const d = new Date(Date.UTC(a, m - 1 + delta, 1));
    setMesCal(d.toISOString().slice(0, 7)); setDiaSel(null);
  };
  const rotuloPapel = (papel: string | null) => (papel === "renova" ? "renova hoje" : papel === "vence" ? "vence hoje" : papel === "diaria" ? "diária" : papel === "mensal" ? "mensal · 1º dia útil" : "entrega");

  // ---- Eventos pessoais e férias (home_eventos): cada um cria e edita os próprios; o administrador mexe em qualquer um
  const primeiroNome = (email: string) => nomeDoEmail(email).split(" ")[0];
  const pessoasEvento = useMemo(() => {
    const lista = analistas.map((a) => ({ email: a.email, nome: nomeDoEmail(a.email) }));
    if (usuario && !lista.some((p) => p.email === usuario.email)) lista.unshift({ email: usuario.email, nome: nomeDoEmail(usuario.email) });
    return lista;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analistas, usuario]);
  const abrirNovoEvento = (tipo: "evento" | "ferias") => {
    if (!usuario) return;
    const dia = diaSel || hojeData;
    // administrador com uma pessoa em foco cria para ela; sem foco, para si
    const dono = isAdmin && emailRef ? emailRef : usuario.email;
    setErroEvento(""); setFormEvento({ email: dono, tipo, titulo: "", descricao: "", data_inicio: dia, data_fim: dia, hora: null, criado_por: usuario.email });
  };
  const abrirEdicaoEvento = (e: EventoCal) => { if (podeEditarEvento(usuarioCal, e)) { setErroEvento(""); setFormEvento({ ...e }); } };
  const salvarEvento = async (e: EventoCal) => {
    if (!usuario) return;
    const original = e.id ? eventos.find((x) => x.id === e.id) : undefined;
    if (original && !podeEditarEvento(usuarioCal, original)) return setErroEvento("Você só pode editar os seus próprios eventos.");
    // quem não é administrador só cria em nome próprio
    const dono = isAdmin ? e.email : usuario.email;
    const corpo = corpoEvento({ ...e, email: dono, criado_por: original?.criado_por || e.criado_por || usuario.email });
    setSalvandoEvento(true); setErroEvento("");
    const r = e.id
      ? await supabase.from("home_eventos").update(corpo).eq("id", e.id).select().single()
      : await supabase.from("home_eventos").insert(corpo).select().single();
    setSalvandoEvento(false);
    if (r.error || !r.data) {
      return setErroEvento(`Não consegui salvar: ${r.error?.message || "sem resposta"}${/home_eventos|relation|does not exist/i.test(r.error?.message || "") ? " (rode o SQL 20261215140000_home_eventos.sql no Supabase)" : ""}`);
    }
    const salvo: EventoCal = { ...(r.data as any), email: String((r.data as any).email).trim().toLowerCase(), data_inicio: String((r.data as any).data_inicio).slice(0, 10), data_fim: String((r.data as any).data_fim).slice(0, 10), hora: (r.data as any).hora ? String((r.data as any).hora).slice(0, 5) : null };
    setEventos((prev) => (e.id ? prev.map((x) => (x.id === e.id ? salvo : x)) : [...prev, salvo]));
    setEventosFaltam(false); setFormEvento(null);
    setMesCal(salvo.data_inicio.slice(0, 7)); setDiaSel(salvo.data_inicio);
  };
  const excluirEvento = async () => {
    const e = formEvento;
    if (!e?.id || !usuario) return;
    const original = eventos.find((x) => x.id === e.id);
    if (original && !podeEditarEvento(usuarioCal, original)) return setErroEvento("Você só pode excluir os seus próprios eventos.");
    if (!confirm(e.tipo === "ferias" ? `Excluir as férias de ${primeiroNome(e.email)} (${dataBR(e.data_inicio)} a ${dataBR(e.data_fim)})?` : `Excluir o evento "${e.titulo}"?`)) return;
    setSalvandoEvento(true); setErroEvento("");
    const { error } = await supabase.from("home_eventos").delete().eq("id", e.id);
    setSalvandoEvento(false);
    if (error) return setErroEvento("Não consegui excluir: " + error.message);
    setEventos((prev) => prev.filter((x) => x.id !== e.id)); setFormEvento(null);
  };

  const renderCalendario = () => {
    const [ano, mes] = mesCal.split("-").map(Number);
    const primeiro = `${mesCal}-01`;
    const qtdDias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const inicioGrade = addDias(primeiro, -diaDaSemana(primeiro));
    const semanas = Math.ceil((diaDaSemana(primeiro) + qtdDias) / 7);
    const dias = Array.from({ length: semanas * 7 }, (_, i) => addDias(inicioGrade, i));
    const doDiaSel = diaSel ? tarefasDoDia(diaSel) : [];
    const eventosSel = diaSel ? eventosDoDia(eventos, diaSel, usuarioCal, emailRef) : [];
    return (
      <div data-calendario>
        {eventosFaltam && <p data-eventos-faltam className="mb-3 text-[11px] text-amber-200 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">⚠️ Eventos e férias ainda não estão ativos no banco. Execute o SQL <strong>20261215140000_home_eventos.sql</strong> no Supabase.</p>}
        <div className="flex items-center justify-between mb-3">
          <button type="button" data-cal-anterior onClick={() => mudarMes(-1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer">‹</button>
          <div className="text-sm font-black text-white capitalize" data-cal-titulo>{NOMES_MESES[mes - 1]} de {ano}</div>
          <div className="flex gap-2">
            <button type="button" data-novo-evento onClick={() => abrirNovoEvento("evento")} className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-cyan-800 bg-cyan-950/40 text-cyan-300 hover:text-white cursor-pointer">+ Evento</button>
            <button type="button" data-novas-ferias onClick={() => abrirNovoEvento("ferias")} className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-amber-800 bg-amber-950/40 text-amber-300 hover:text-white cursor-pointer">🏖️ Férias</button>
            <button type="button" onClick={() => { setMesCal(hojeData.slice(0, 7)); setDiaSel(hojeData); }} className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer">Hoje</button>
            <button type="button" data-cal-proximo onClick={() => mudarMes(1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer">›</button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 mb-1">
          {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => <div key={d} className="text-center text-[10px] font-bold uppercase text-slate-500">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {dias.map((dia) => {
            const lista = tarefasDoDia(dia);
            const evs = eventosDoDia(eventos, dia, usuarioCal, emailRef);
            const temFerias = evs.some((e) => e.tipo === "ferias");
            const foraDoMes = dia.slice(0, 7) !== mesCal;
            const ehHoje = dia === hojeData;
            const sel = dia === diaSel;
            const pendentes = lista.filter((x) => !tarefaFeitaEm(x.t, dia)).length;
            return (
              <div key={dia} role="button" tabIndex={0} data-dia={dia} onClick={() => setDiaSel(sel ? null : dia)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setDiaSel(sel ? null : dia); } }}
                className={`text-left min-h-[5.5rem] rounded-lg border p-1.5 cursor-pointer transition-all overflow-hidden ${sel ? "border-indigo-400 bg-indigo-950/40" : ehHoje ? "border-cyan-600 bg-cyan-950/20" : temFerias ? "border-amber-800/60 bg-amber-950/20 hover:border-amber-600" : "border-slate-800 bg-slate-950/60 hover:border-slate-600"} ${foraDoMes ? "opacity-40" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[11px] font-black ${ehHoje ? "text-cyan-300" : "text-slate-300"}`}>{Number(dia.slice(8))}{nomeFeriado(dia) && <span data-feriado={dia} title={nomeFeriado(dia) || ""} className="ml-1 text-[8px] font-bold text-amber-400">feriado</span>}</span>
                  {lista.length > 0 && <span data-dia-total className={`text-[9px] font-bold px-1.5 rounded ${pendentes === 0 ? "bg-emerald-900/50 text-emerald-300" : dia < hojeData ? "bg-rose-900/50 text-rose-300" : "bg-amber-900/40 text-amber-300"}`}>{pendentes === 0 ? "✔" : pendentes}</span>}
                </div>
                <div className="mt-1 space-y-0.5">
                  {evs.slice(0, 2).map((e) => (
                    <div key={`ev-${e.id}`} data-dia-evento={e.tipo} role={podeEditarEvento(usuarioCal, e) ? "button" : undefined}
                      onClick={podeEditarEvento(usuarioCal, e) ? (ev) => { ev.stopPropagation(); abrirEdicaoEvento(e); } : undefined}
                      className={`truncate text-[9px] leading-tight font-bold rounded px-1 ${e.tipo === "ferias" ? "bg-amber-900/40 text-amber-300" : "bg-cyan-900/40 text-cyan-300"} ${podeEditarEvento(usuarioCal, e) ? "hover:brightness-125" : ""}`}
                      title={e.tipo === "ferias" ? `${nomeDoEmail(e.email)} de férias (${dataBR(e.data_inicio)} a ${dataBR(e.data_fim)})` : `${e.titulo}${podeEditarEvento(usuarioCal, e) ? " — clique para editar" : ""}`}>
                      {e.tipo === "ferias" ? `🏖️ ${primeiroNome(e.email)}` : `${e.hora ? e.hora + " " : ""}${e.titulo}`}
                    </div>
                  ))}
                  {lista.slice(0, Math.max(0, 2 - Math.min(evs.length, 2))).map(({ t }) => {
                    const feita = tarefaFeitaEm(t, dia);
                    return (
                      <div key={t.id} data-dia-item className={`truncate text-[9px] leading-tight ${feita ? "text-emerald-400/80 line-through" : dia < hojeData ? "text-rose-300" : "text-slate-300"}`} title={t.titulo}>
                        {hhmm(t.hora_entrega) ? hhmm(t.hora_entrega) + " " : ""}{t.titulo}
                      </div>
                    );
                  })}
                  {evs.length + lista.length > 2 && <div className="text-[9px] text-slate-500 font-bold">+{evs.length + lista.length - 2} mais</div>}
                </div>
              </div>
            );
          })}
        </div>

        {diaSel ? (
          <div data-dia-detalhe className="mt-4 border border-indigo-900/50 bg-slate-950/70 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-black text-indigo-300 uppercase tracking-wider">
                {DIAS_SEMANA[diaDaSemana(diaSel)]}, {dataBR(diaSel)} — {doDiaSel.length} tarefa(s){eventosSel.length > 0 ? ` · ${eventosSel.length} evento(s)` : ""}
              </h3>
              <div className="flex items-center gap-3">
                <button type="button" data-evento-neste-dia onClick={() => abrirNovoEvento("evento")} className="text-[11px] font-bold text-cyan-300 hover:text-white cursor-pointer">+ Evento neste dia</button>
                <button type="button" onClick={() => setDiaSel(null)} className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer">✕ Fechar</button>
              </div>
            </div>
            {doDiaSel.length === 0 && eventosSel.length === 0 && <p className="text-xs text-slate-500">Nenhuma tarefa ou evento neste dia.</p>}
            <div className="space-y-2">
              {eventosSel.map((e) => {
                const pode = podeEditarEvento(usuarioCal, e);
                return (
                  <div key={`ev-${e.id}`} data-dia-evento-detalhe={e.tipo} className={`rounded-lg border p-3 ${e.tipo === "ferias" ? "border-amber-900/50 bg-amber-950/15" : "border-cyan-900/50 bg-cyan-950/15"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-white">{e.tipo === "ferias" ? `🏖️ ${nomeDoEmail(e.email)} — férias` : `🗓️ ${e.titulo}`}</div>
                      {pode && <button type="button" data-editar-evento onClick={() => abrirEdicaoEvento(e)} title={e.tipo === "ferias" ? "Editar férias" : "Editar evento"} className="text-slate-400 hover:text-cyan-300 text-sm cursor-pointer">✏️</button>}
                    </div>
                    {e.descricao && <div className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line break-words"><LinksClicaveis texto={e.descricao} /></div>}
                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] text-slate-400">
                      {e.tipo === "ferias"
                        ? <span>{dataBR(e.data_inicio)} a {dataBR(e.data_fim)} · {diasDoPeriodo(e)} dia(s)</span>
                        : <span>{e.data_fim !== e.data_inicio ? `${dataBR(e.data_inicio)} a ${dataBR(e.data_fim)}` : "Evento"}{e.hora ? ` · ${e.hora}` : ""}</span>}
                      {e.tipo === "evento" && isAdmin && <span className="text-slate-500">de {nomeDoEmail(e.email)}</span>}
                    </div>
                  </div>
                );
              })}
              {doDiaSel.map(({ t, o }) => {
                const feita = tarefaFeitaEm(t, diaSel);
                const resp = statusPorResponsavel(t, conclusoes, diaSel);
                const anexosT = anexos.filter((a: any) => String(a.tarefa_id) === String(t.id));
                return (
                  <div key={t.id} data-dia-tarefa className={`rounded-lg border p-3 ${feita ? "border-emerald-900/40 bg-emerald-950/10" : "border-slate-800 bg-slate-900/60"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className={`text-sm font-bold ${feita ? "text-slate-500 line-through" : "text-white"}`}>{ehCiclica(t) && "🔁 "}{t.titulo}</div>
                      {isAdmin && <button data-editar-cal onClick={() => iniciarEdicao(t)} title="Editar tarefa" className="text-slate-500 hover:text-cyan-300 text-sm cursor-pointer">✏️</button>}
                    </div>
                    {t.descricao && <div className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line break-words"><LinksClicaveis texto={t.descricao} /></div>}
                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px]">
                      <span className={`px-2 py-0.5 rounded border font-bold ${corPrioridade(t.prioridade)}`}>{t.prioridade}</span>
                      <span className="text-slate-400">{rotuloPapel(o.papel)}{hhmm(t.hora_entrega) ? ` · até ${hhmm(t.hora_entrega)}` : ""}{ehCiclica(t) ? ` · ${textoCiclo(t)}` : ""}</span>
                      {resp.map((r) => (
                        <span key={r.email} className={`px-2 py-0.5 rounded-lg font-bold border ${r.concluida ? "bg-emerald-950/50 text-emerald-300 border-emerald-800/60" : "bg-amber-950/40 text-amber-300 border-amber-800/50"}`}>
                          {r.concluida ? "✔" : "⏳"} {nomeDoEmail(r.email).split(" ")[0]} {r.concluida ? "concluiu" : "pendente"}
                        </span>
                      ))}
                    </div>
                    {anexosT.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {anexosT.map((a: any) => (
                          <a key={a.id} href={urlAnexo(a)} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg text-[10px] font-bold border border-cyan-900/60 bg-cyan-950/30 text-cyan-300 hover:text-white">⬇ {a.nome}</a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-500 mt-3">Para marcar uma tarefa como concluída, use a aba “Lista”. Os eventos e as férias você mesmo edita pelo lápis (o administrador edita os de todos).</p>
          </div>
        ) : (
          <p className="text-[10px] text-slate-500 mt-3">Clique em um dia para ver tudo dele por extenso, ou em um evento para editá-lo. Use “+ Evento” e “🏖️ Férias” para registrar os seus.</p>
        )}
        {formEvento && (
          <FormularioEvento inicial={formEvento} admin={isAdmin} pessoas={pessoasEvento} salvando={salvandoEvento} erroServidor={erroEvento}
            onSalvar={salvarEvento} onCancelar={() => { if (!salvandoEvento) setFormEvento(null); }} onExcluir={formEvento.id ? excluirEvento : undefined} />
        )}
      </div>
    );
  };

  if (!usuario) return null;


  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight flex items-center gap-3"><Avatar email={usuario.email} tamanho={40} />Olá, {nomeDoEmail(usuario.email).split(" ")[0] || "bem-vindo"} 👋</h1>
            <p className="text-sm font-medium text-slate-400">
              {isAdmin ? "Visão do administrador — todos os canais, notificações e tarefas." : podeVerCanais ? "Seus canais, avisos e tarefas." : "Seus avisos e tarefas."}
            </p>
          </div>
          <Navbar />
        </div>

        {faltaMigration && (
          <div className="mb-6 bg-amber-950/30 border border-amber-800/50 text-amber-200 text-xs rounded-xl p-4">
            ⚠️ As tabelas da tela inicial ainda não existem no banco. Execute o SQL <strong>20261104150000_tela_inicial.sql</strong> no Supabase para liberar tarefas e a divisão de canais por analista.
          </div>
        )}

        {/* ABAS DO INÍCIO */}
        <div className="flex flex-wrap gap-x-0.5 mb-6 border-b border-slate-800" role="tablist" data-abas-inicio>
          {([["tarefas", "📝 Tarefas", qtdAndamento, "em andamento"], ["notificacoes", "🔔 Notificações", totalPendentes, "aviso(s)"], ["canais", "🧭 Canais e devoluções", null, ""], ["prejuizo", "⚠️ Vendas no prejuízo", null, ""], ["margem", "💰 Margem líquida", null, ""], ["vendas", "📈 Dashboard de vendas", null, ""], ["estoque", "📦 Estoque parado", null, ""], ["datas", "🗓️ Datas comerciais", null, ""], ["agentes", "🤖 Agentes", null, ""]] as const).filter(([k]) => podeVerCanais || k === "tarefas" || k === "notificacoes" || k === "agentes").map(([k, nome, n, rot]) => (
            <button key={k} type="button" role="tab" aria-selected={abaInicio === k} data-aba-inicio={k} onClick={() => setAbaInicio(k)}
              className={`px-2 py-2.5 text-xs font-black cursor-pointer border-b-2 -mb-px transition-colors flex items-center gap-1.5 whitespace-nowrap ${abaInicio === k ? "border-indigo-400 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
              {nome}
              {n !== null && <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${(n as number) > 0 ? (abaInicio === k ? "bg-indigo-600 text-white" : "bg-slate-800 text-amber-300") : "bg-slate-800 text-slate-500"}`} title={`${n} ${rot}`}>{carregando ? "…" : n}</span>}
            </button>
          ))}
        </div>

        {/* FILTROS */}
        {abaInicio !== "datas" && abaInicio !== "agentes" && (podeVerCanais || abaInicio === "notificacoes") && (
        <div className="flex flex-wrap items-center gap-3 mb-6">
          {(abaInicio === "tarefas" || abaInicio === "notificacoes") && (<>
          <div className="flex bg-slate-900 border border-slate-800 rounded-xl p-1" data-mes-notificacoes>
            {(["atual", "anterior"] as const).map((m) => (
              <button key={m} onClick={() => setMesModo(m)} className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer transition-all ${mesModo === m ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`}>
                {m === "atual" ? "Mês atual" : "Mês anterior"}
              </button>
            ))}
          </div>
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Competência {mesBarra}</span>
          </>)}
          {podeVerCanais && <button onClick={alternarOcultar} title={ocultarInfo ? "Mostrar faturamento, metas e valores em R$" : "Esconder faturamento, metas e valores em R$"}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer border transition-all flex items-center gap-2 ${ocultarInfo ? "bg-slate-700 border-slate-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:text-white"}`}>
            <span aria-hidden>{ocultarInfo ? "🙈" : "👁️"}</span>{ocultarInfo ? "Mostrar informações" : "Ocultar informações"}
          </button>}
          {isAdmin && (
            <>
              <select value={analistaFiltro} onChange={(e) => { setAnalistaFiltro(e.target.value); setFiltroNotif("todas"); }} className="bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs font-bold text-white outline-none cursor-pointer">
                <option value="TODOS">Canais de: todos os analistas</option>
                {analistas.map((a) => <option key={a.email} value={a.email}>Canais de: {nomeDoEmail(a.email)}</option>)}
              </select>
              <button type="button" data-config-admin onClick={() => router.push("/area-gestor?aba=tarefas")} title="Criar e editar tarefas, canais de cada analista e feriados (Área do gestor)" className="ml-auto px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer border transition-all bg-slate-900 border-slate-700 text-slate-300 hover:text-white">
                ⚙️ Tarefas e configurações (Área do gestor)
              </button>
            </>
          )}
        </div>
        )}

        {formMinhaTarefa && (
          <FormularioMinhaTarefa inicial={formMinhaTarefa.editar ? formDaTarefa(formMinhaTarefa.editar) : undefined} editando={!!formMinhaTarefa.editar} salvando={salvandoMinha} erroServidor={erroMinha}
            onSalvar={salvarMinhaTarefa} onCancelar={() => { if (!salvandoMinha) setFormMinhaTarefa(null); }} />
        )}
        {abaInicio === "agentes" && usuario?.email && <AgentesRelatorios key="agentes" area="inicio" emailUsuario={String(usuario.email).trim().toLowerCase()} agenteInicial={agenteInicial} />}
        {abaInicio === "datas" && <DatasComerciais isAdmin={isAdmin} meuEmail={usuario?.email || ""} meusCanais={meusCanaisNomes} analistas={analistas} nomeDe={nomeDoEmail} />}

        {abaInicio === "tarefas" && !ocultarInfo && podeVerCanais && (
        <div data-dash-canais>
        {/* RESUMO */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Faturamento total</div>
            <div className="text-xl font-black text-white mt-1">{carregando ? "…" : moeda(totais.fat)}</div>
          </div>
          <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Meta (objetivo)</div>
            <div className="text-xl font-black text-indigo-300 mt-1">{carregando ? "…" : moeda(totais.meta)}</div>
            <div className="text-[10px] text-slate-500 mt-1">{carregando ? "" : `${pct(totais.progresso)} atingido`}</div>
          </div>
          <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">% Líquido</div>
            <div className={`text-xl font-black mt-1 ${totais.margem < 0 ? "text-rose-400" : "text-emerald-400"}`}>{carregando ? "…" : pct(totais.margem)}</div>
            <div className="text-[10px] text-slate-500 mt-1">{carregando ? "" : `Lucro ${moeda(totais.lucro)}`}</div>
          </div>
          <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Avisos ativos</div>
            <div className={`text-xl font-black mt-1 ${totalPendentes ? "text-amber-300" : "text-emerald-400"}`}>{carregando ? "…" : totalPendentes}</div>
            <div className="text-[10px] text-slate-500 mt-1">{qtdAndamento} tarefa(s) em andamento</div>
          </div>
        </div>

        {/* CANAIS */}
        <h2 className="text-sm font-black text-slate-300 uppercase tracking-wider mb-3">📊 {isAdmin && analistaFiltro === "TODOS" ? "Todos os canais" : isAdmin ? `Canais de ${nomeDoEmail(analistaFiltro)}` : "Meus canais"}</h2>
        {carregando ? (
          <div className="text-xs text-slate-500 mb-8">Calculando a evolução dos canais…</div>
        ) : canaisVisiveis.length === 0 ? (
          <div className="mb-8 bg-slate-900/60 border border-dashed border-slate-700 rounded-2xl p-6 text-xs text-slate-400">
            {isAdmin ? "Esse analista ainda não tem canais atribuídos. Use a Área do gestor (Tarefas e configurações) para marcar os canais dele." : "Você ainda não tem canais atribuídos. Peça ao administrador para marcar os seus canais."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
            {canaisVisiveis.map((c) => {
              const prog = Math.min(100, Math.max(0, c.progressoMetaPct));
              return (
                <div key={c.canal} className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-lg" data-canal={c.canal}>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-9 h-9 rounded-xl bg-slate-800 overflow-hidden flex items-center justify-center text-xs font-black text-white border border-slate-700 flex-shrink-0">
                      {c.logoUrl ? <img src={c.logoUrl} alt="" className="w-full h-full object-cover" /> : c.canal.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-black text-white truncate">{c.canal}</div>
                      {isAdmin && analistaFiltro === "TODOS" && <div className="text-[10px] text-slate-500 truncate">{analistasDoCanal(c.canal).join(", ") || "sem analista"}</div>}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex justify-between items-baseline"><span className="text-[10px] font-bold text-slate-400 uppercase">Faturamento</span><span className="text-sm font-black text-white">{moeda(c.faturadoComRedutor)}</span></div>
                    <div className="flex justify-between items-baseline"><span className="text-[10px] font-bold text-slate-400 uppercase">Meta</span><span className="text-sm font-bold text-indigo-300">{moeda(c.metaValor)}</span></div>
                    <div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden"><div className={`h-full ${c.progressoMetaPct >= 100 ? "bg-emerald-500" : c.progressoMetaPct >= 60 ? "bg-indigo-500" : "bg-amber-500"}`} style={{ width: `${prog}%` }} /></div>
                      <div className="text-[10px] text-slate-500 mt-1">{pct(c.progressoMetaPct)} da meta</div>
                    </div>
                    <div className="flex justify-between items-baseline pt-1 border-t border-slate-800"><span className="text-[10px] font-bold text-slate-400 uppercase">% Líquido</span><span className={`text-sm font-black ${c.margemLiquidaPct < 0 ? "text-rose-400" : "text-emerald-400"}`}>{pct(c.margemLiquidaPct)}</span></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        </div>
        )}

        {abaInicio !== "tarefas" && abaInicio !== "notificacoes" && abaInicio !== "datas" && abaInicio !== "agentes" && (
          <AcompanhamentoAnalitico sub={abaInicio} ocultar={ocultarInfo} usuarioEmail={usuario?.email || ""} canaisPermitidos={isAdmin && analistaFiltro === "TODOS" ? null : canaisVisiveis.map((c) => c.canal)} />
        )}

        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          {/* NOTIFICAÇÕES */}
          {abaInicio === "notificacoes" && (
          <div className="xl:col-span-5 bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
            <h2 className="text-sm font-black text-slate-200 uppercase tracking-wider mb-3">🔔 Notificações</h2>
            <div className="flex flex-wrap gap-2 mb-4">
              {([["todas", "Todas", totalPendentes], ["full", "📦 Full", contar("full")], ["devolucao", "↩️ Devoluções", contar("devolucao")], ["promocao", "🏷️ Itens fora de promoção", foraPromo.length], ["correcao", "🛠️ Correções", listaCorrecoes.length], ["estoque", "🚨 Acabou na concorrência", contar("estoque")]] as const).map(([k, nome, n]) => (
                <button key={k} data-notif-aba={k} onClick={() => setFiltroNotif(k)} className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${filtroNotif === k ? "bg-indigo-600 border-indigo-400 text-white" : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"}`}>{nome} ({n})</button>
              ))}
            </div>
            {filtroNotif === "correcao" ? (
              <div data-painel-correcoes className="space-y-3">
                {erroCorrecao && <p className="text-[11px] text-rose-400 font-bold">⚠️ Não consegui ler as correções: {erroCorrecao}</p>}
                {listaCorrecoes.length === 0 && !erroCorrecao && <p className="text-xs text-emerald-400 font-bold">✅ Nenhuma correção pendente.</p>}
                <div className="space-y-2 max-h-[30rem] overflow-y-auto pr-1">
                  {listaCorrecoes.map(({ correcao, canais }) => {
                    const todos = correcoesCanais.filter((x) => x.correcao_id === correcao.id);
                    const feitos = todos.filter((x) => x.feito).length;
                    return (
                      <div key={correcao.id} data-correcao={correcao.sku_pai} className="border border-amber-800/50 bg-amber-950/20 rounded-xl p-3 space-y-2">
                        <div>
                          <div className="text-xs font-bold text-amber-200"><span className="font-mono text-indigo-300">Pai: {correcao.sku_pai}</span>{correcao.produto ? <> — {correcao.produto}</> : null}</div>
                          <div className="text-[11px] text-slate-400">Enviado da aba Vídeos em {dataBR(correcao.criado_em)}{correcao.criado_por ? ` por ${nomeDoEmail(correcao.criado_por).split(" ")[0]}` : ""} · {feitos}/{todos.length} canal(is) feito(s)</div>
                        </div>
                        <div className="space-y-1.5">
                          {canais.map((c) => linhaCorrecao(c))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500">Quando todos os canais forem encerrados, a correção fecha: com pelo menos um “Resolvido” o produto volta aos pendentes da aba Vídeos com a tag verde “Corrigido”; só com “Sem ação efetiva” ele continua em concluído. O analista marca só os canais dele; o administrador, todos.</p>
              </div>
            ) : filtroNotif === "promocao" ? (
              <div data-painel-fora-promocao className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input value={buscaPromo} onChange={(e) => { setBuscaPromo(e.target.value); setQtdPromoVisivel(100); }} placeholder="Buscar MLB, SKU ou promoção…" className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none w-64" />
                  <span className="text-[11px] text-slate-400">{foraPromoFiltrado.length} anúncio(s) fora de promoção</span>
                  {marcadosVisiveis.length > 0 && (
                    <button type="button" data-ver-marcados onClick={() => setVerMarcados((v) => !v)} className="text-[11px] text-slate-400 underline hover:text-white cursor-pointer">{verMarcados ? "ocultar marcados" : `ver ${marcadosVisiveis.length} marcado(s) como promovido`}</button>
                  )}
                </div>
                {erroPromo && <p className="text-[11px] text-rose-400 font-bold">⚠️ {erroPromo}</p>}
                <div className="space-y-1.5 max-h-[30rem] overflow-y-auto pr-1">
                  {foraPromoFiltrado.length === 0 && <p className="text-xs text-emerald-400 font-bold">✅ Nenhum anúncio fora de promoção.</p>}
                  {foraPromoFiltrado.slice(0, qtdPromoVisivel).map((i) => (
                    <label key={i.mlb} data-item-fora={i.mlb} className="flex items-start gap-3 border border-amber-800/50 bg-amber-950/20 rounded-xl p-3 cursor-pointer hover:bg-amber-950/30">
                      <input type="checkbox" data-marcar-promovido={i.mlb} checked={false} onChange={() => marcarPromovido(i)} className="mt-0.5 accent-emerald-500 w-4 h-4 cursor-pointer" title="Marque se já colocou este anúncio em promoção fora da planilha" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-amber-200"><span className="font-mono text-indigo-300">{i.mlb}</span>{i.sku ? <> · <span className="font-mono text-slate-200">{i.sku}</span></> : null}</div>
                        <div className="text-[11px] text-slate-400">{i.conta} · “{i.ultimaPromocao || "sem nome"}” terminou em {dataBR(i.fimEm)} ({i.diasFora === 1 ? "há 1 dia" : `há ${i.diasFora} dias`})</div>
                      </div>
                    </label>
                  ))}
                  {foraPromoFiltrado.length > qtdPromoVisivel && (
                    <button type="button" onClick={() => setQtdPromoVisivel((q) => q + 100)} className="w-full text-[11px] font-bold text-slate-300 border border-slate-700 rounded-lg py-2 hover:text-white cursor-pointer">Mostrar mais ({foraPromoFiltrado.length - qtdPromoVisivel} restantes)</button>
                  )}
                </div>
                {verMarcados && (
                  <div data-lista-marcados className="space-y-1 border-t border-slate-800 pt-3">
                    <p className="text-[10px] text-slate-500 font-bold uppercase">Marcados como “já promovi”</p>
                    {marcadosVisiveis.map((m) => (
                      <div key={m.mlb} className="flex items-center justify-between text-[11px] text-slate-400">
                        <span><span className="font-mono text-indigo-300">{m.mlb}</span> · {dataBR(m.marcado_em)}</span>
                        <button type="button" onClick={() => desmarcarPromovido(m.mlb)} className="underline hover:text-white cursor-pointer">desfazer</button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-slate-500">O anúncio entra aqui quando a última promoção registrada vence e ele não está em outra campanha. Sai sozinho quando você salva uma nova promoção dele no módulo Promoções, ou ao marcar a caixinha (promovido fora da planilha).</p>
              </div>
            ) : (
            <div className="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
              {carregando ? <p className="text-xs text-slate-500">Carregando…</p> : notifFiltradas.length === 0 ? (
                <p className="text-xs text-emerald-400 font-bold">✅ Nada pendente por aqui.</p>
              ) : notifFiltradas.map((n) => (
                n.devMotivos ? (
                  <div key={n.id} data-card-devolucao={n.devMotivos.canal} className={`border rounded-xl p-3 ${corNivel(n.nivel)}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold">↩️ {n.titulo}</div>
                      <button type="button" data-enviar-chat-notif title="Enviar esta notificação no chat" onClick={() => compartilharNoChat({ tipo: "notificacao", payload: { tipo: n.tipo, nivel: n.nivel, titulo: n.titulo, detalhe: `Afetou a reputação: ${devs(n.devMotivos!.afetou)} · Não afetou: ${devs(n.devMotivos!.naoAfetou)}`, canal: n.canal } })} className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-600/60 bg-slate-900/50 text-slate-200 hover:text-white cursor-pointer">💬 Enviar no chat</button>
                    </div>
                    <div className="mt-2 space-y-1 text-[11px]">
                      <div data-dev-nao-afetou className="text-slate-200"><span className="font-bold text-emerald-300">Arrependimento da compra = Não afetou a reputação</span> — <span className="font-mono font-bold">{devs(n.devMotivos.naoAfetou)}</span></div>
                      <div data-dev-afetou className="text-slate-200"><span className="font-bold text-rose-300">Qualquer outro motivo = Afetou sua reputação</span> — <span className="font-mono font-bold">{devs(n.devMotivos.afetou)}</span></div>
                    </div>
                    {n.devMotivos.motivos.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-[11px] text-slate-300">
                        {n.devMotivos.motivos.map((m) => (
                          <li key={m.motivo} data-motivo-dev={m.motivo} className="flex items-center gap-2"><span className={`inline-block w-1.5 h-1.5 rounded-full ${m.afeta ? "bg-rose-400" : "bg-emerald-400"}`} />{m.motivo} — <span className="font-mono font-bold">{m.qtd}</span></li>
                        ))}
                      </ul>
                    )}
                    <div data-veredito-dev className={`mt-2 text-[11px] font-bold ${n.devMotivos.afetou > 0 ? "text-amber-200" : "text-emerald-300"}`}>
                      {n.devMotivos.afetou > 0 ? "Atenção: há devoluções que afetam a reputação. Avalie se precisa agir (anúncio, produto, embalagem, atendimento)." : "Nenhuma ação necessária: nenhuma devolução afetou a reputação."}
                    </div>
                    {n.devMotivos.afetou > 0 && controlesNotif(n)}
                  </div>
                ) : n.tipo === "correcao" && n.correcaoId !== undefined ? (
                  <div key={n.id} data-notif-correcao={n.correcaoId} className={`border rounded-xl p-3 ${corNivel(n.nivel)}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold">{iconeTipo(n.tipo)} {n.titulo}</div>
                        <div className="text-[11px] opacity-80 mt-0.5">{n.detalhe}</div>
                      </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-white/10 space-y-1.5">
                      {correcoesCanais.filter((x) => x.correcao_id === n.correcaoId && listaCorrecoes.some((l) => l.correcao.id === n.correcaoId && l.canais.some((k) => k.id === x.id))).map((c) => linhaCorrecao(c))}
                    </div>
                  </div>
                ) : n.tipo === "estoque" ? (
                  <div key={n.id} data-notif-estoque={n.estoqueId} className="border-2 border-rose-500/70 bg-rose-950/30 text-rose-100 rounded-xl p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold">{iconeTipo(n.tipo)} {n.titulo}</div>
                        <div className="text-[11px] opacity-80 mt-0.5">{n.detalhe}</div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {n.url && <a href={n.url} target="_blank" rel="noopener noreferrer" className="text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-600/60 bg-slate-900/50 text-slate-200 hover:text-white">Abrir anúncio</a>}
                      <a href="/estoque-concorrencia" className="text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-600/60 bg-slate-900/50 text-slate-200 hover:text-white">Ver acompanhamento</a>
                      <button type="button" data-visto-estoque={n.estoqueId} onClick={() => marcarAcabouVisto(n.estoqueId!)} className="text-[10px] font-bold px-2 py-1 rounded-lg border border-rose-700 bg-rose-900/50 text-rose-100 hover:bg-rose-800 cursor-pointer">Marcar como visto</button>
                    </div>
                  </div>
                ) : (
                <div key={n.id} className={`border rounded-xl p-3 ${corNivel(n.nivel)}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold">{iconeTipo(n.tipo)} {n.titulo}</div>
                      <div className="text-[11px] opacity-80 mt-0.5">{n.detalhe}</div>
                    </div>
                    <button type="button" data-enviar-chat-notif title="Enviar esta notificação no chat" onClick={() => compartilharNoChat({ tipo: "notificacao", payload: { tipo: n.tipo, nivel: n.nivel, titulo: n.titulo, detalhe: n.detalhe, canal: n.canal } })} className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-600/60 bg-slate-900/50 text-slate-200 hover:text-white cursor-pointer">💬 Enviar no chat</button>
                  </div>
                  {(n.tipo === "full" || n.tipo === "devolucao") && controlesNotif(n)}
                </div>
                )
              ))}
              {resolvidasLista.length > 0 && (
                <div data-resolvidas className="pt-2 border-t border-slate-800">
                  <button type="button" data-ver-resolvidas onClick={() => setVerResolvidas((v) => !v)} className="text-[11px] text-slate-400 underline hover:text-white cursor-pointer">{verResolvidas ? "ocultar resolvidas" : `ver ${resolvidasLista.length} resolvida(s) / sem ação`}</button>
                  {verResolvidas && (
                    <div className="mt-2 space-y-1.5">
                      {resolvidasLista.filter((n) => filtroNotif === "todas" || n.tipo === filtroNotif).map((n) => {
                        const r = resolucoes.get(n.id)!;
                        const pode = !!n.canal && podeMarcarCanal(usuario, mapeamentos, n.canal);
                        return (
                          <div key={n.id} data-notif-resolvida={n.id} className="flex items-start justify-between gap-2 border border-slate-700 bg-slate-900 rounded-xl p-2.5 text-[11px] text-slate-400">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-300">{iconeTipo(n.tipo)} {n.titulo}</div>
                              <div><span className={r.status === "resolvido" ? "text-emerald-400 font-bold" : "text-slate-300 font-bold"}>{rotuloStatus(r.status)}</span> · {r.por ? nomeDoEmail(r.por).split(" ")[0] : ""} {dataBR(r.em)}</div>
                            </div>
                            {pode && <button type="button" data-reabrir-notif={n.id} onClick={() => marcarNotificacao(n, "reabrir")} className="shrink-0 underline hover:text-white cursor-pointer">reabrir</button>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
            )}
            <p className="text-[10px] text-slate-500 mt-3">Cards de devolução por motivo: “Arrependimento da compra” não afeta a reputação; qualquer outro motivo afeta (mês selecionado). Marcado como Resolvido / Sem ação efetiva, o aviso sai da lista e volta se a situação mudar (ex.: nova devolução). Devolução por SKU: avisa a partir de {DEV_ATENCAO}% (crítico a partir de {DEV_CRITICO}%), com no mínimo {DEV_AMOSTRA_MIN} vendas, usando as análises salvas na aba Fulfillment. Full: prazos configurados por canal na aba Regras.</p>
          </div>
          )}

          {/* TAREFAS */}
          {abaInicio === "tarefas" && (
          <div className="xl:col-span-5 bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-black text-slate-200 uppercase tracking-wider">📝 Tarefas</h2>
              <div className="flex flex-wrap items-center gap-2">
              {permissaoNotif === "default" && (
                <button type="button" data-ativar-alertas onClick={ativarAlertas} className="px-3 py-2 rounded-lg text-[11px] font-bold border border-cyan-700 bg-cyan-950/40 text-cyan-300 hover:text-white cursor-pointer">🔔 Ativar alertas no Windows</button>
              )}
              {permissaoNotif === "granted" && (
                <span data-status-alertas className={`text-[10px] font-bold flex items-center gap-2 ${temPush ? "text-emerald-400" : "text-amber-300"}`}>
                  🔔 {temPush ? "Alertas ativos (funcionam com o sistema fechado)" : "Alertas só com o sistema aberto"}
                  <button type="button" data-testar-alerta onClick={temPush ? enviarTeste : ativarAlertas} className="underline text-slate-400 hover:text-white cursor-pointer">{temPush ? "enviar teste" : "ativar com o sistema fechado"}</button>
                </span>
              )}
              <button type="button" data-testar-popup onClick={testarPopup} className="px-3 py-2 rounded-lg text-[11px] font-bold border border-amber-700 bg-amber-950/30 text-amber-300 hover:text-white cursor-pointer">🔊 Testar pop-up e som</button>
              {permissaoNotif === "denied" && (
                <span className="text-[10px] text-amber-300" title="Clique no cadeado ao lado do endereço do site e libere as Notificações">🔕 Alertas bloqueados no navegador</span>
              )}
              <button type="button" data-nova-minha-tarefa onClick={() => { setErroMinha(""); setFormMinhaTarefa({ editar: null }); }} title="Colocar uma tarefa só para você (fixa ou cíclica)" className="px-3 py-2 rounded-lg text-[11px] font-bold border border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer">➕ Nova tarefa para mim</button>
              {isAdmin && (
                <select value={filtroResp} onChange={(e) => { setFiltroResp(e.target.value); pagTarefas.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">
                  <option value="TODOS">Todos os responsáveis</option>
                  {analistas.map((a) => <option key={a.email} value={a.email}>{nomeDoEmail(a.email)}</option>)}
                </select>
              )}
              </div>
            </div>
            {msgPush && <p data-msg-push className="text-[10px] text-slate-400 mb-3">{msgPush}</p>}
            <div className="flex gap-1 mb-4 border-b border-slate-800">
              {([["lista", "📋 Lista"], ["calendario", "🗓️ Calendário"]] as const).map(([k, nome]) => (
                <button key={k} data-subaba-tarefas={k} onClick={() => setSubAbaTarefas(k)} className={`px-4 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer border-b-2 -mb-px ${subAbaTarefas === k ? "border-indigo-400 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>{nome}</button>
              ))}
            </div>
            {subAbaTarefas === "calendario" && renderCalendario()}
            {subAbaTarefas === "lista" && (<>
            <div className="flex flex-wrap gap-2 mb-4">
              {([["vencidos", "Vencidos", qtdVencidos], ["no_prazo", "No prazo", qtdNoPrazo], ["concluidas", "Concluído", qtdConcluidas], ["todos", "Todos", minhasTarefas.length]] as const).map(([k, nome, n]) => (
                <button key={k} data-aba-tarefas={k} onClick={() => { abaEscolhida.current = true; setAba(k); pagTarefas.voltarAoInicio(); }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border cursor-pointer transition-all ${aba === k ? (k === "concluidas" ? "bg-emerald-600 border-emerald-400 text-white" : k === "vencidos" ? "bg-rose-600 border-rose-400 text-white" : "bg-indigo-600 border-indigo-400 text-white") : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"}`}>
                  {nome} <span data-contagem-tarefas={k} className={`ml-1 px-1.5 rounded ${aba === k ? "bg-black/25" : k === "vencidos" && n > 0 ? "bg-rose-950 text-rose-300" : "bg-slate-800"}`}>{n}</span>
                </button>
              ))}
            </div>

            {/* busca e filtros das tarefas */}
            <div className="flex flex-wrap items-center gap-2 mb-4" data-filtros-tarefas>
              <input data-filtro-busca type="search" value={filtros.busca} onChange={(e) => { setFiltros({ ...filtros, busca: e.target.value }); pagTarefas.voltarAoInicio(); }} placeholder="🔎 Buscar por título, descrição, pessoa ou passo…"
                className="flex-1 min-w-[14rem] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-indigo-500" />
              <select data-filtro-prioridade value={filtros.prioridade} onChange={(e) => { setFiltros({ ...filtros, prioridade: e.target.value }); pagTarefas.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">
                <option value="todas">Toda prioridade</option><option value="Alta">Alta</option><option value="Média">Média</option><option value="Baixa">Baixa</option>
              </select>
              <select data-filtro-canal value={filtros.canal} onChange={(e) => { setFiltros({ ...filtros, canal: e.target.value }); pagTarefas.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">
                <option value="todos">Todos os canais</option>{canaisDoFiltro.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select data-filtro-tipo value={filtros.tipo} onChange={(e) => { setFiltros({ ...filtros, tipo: e.target.value as FiltrosTarefas["tipo"] }); pagTarefas.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">
                <option value="todos">Todos os tipos</option><option value="prazo">Com prazo</option><option value="ciclica">Cíclicas</option><option value="minhas">Só minhas (para mim)</option>
              </select>
              <select data-filtro-checklist value={filtros.checklist} onChange={(e) => { setFiltros({ ...filtros, checklist: e.target.value as FiltrosTarefas["checklist"] }); pagTarefas.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">
                <option value="todos">Com ou sem checklist</option><option value="com">Com checklist</option><option value="pendente">Com passos pendentes</option>
              </select>
              {temFiltro(filtros) && <button type="button" data-filtro-limpar onClick={() => { setFiltros(FILTROS_VAZIOS); pagTarefas.voltarAoInicio(); }} className="px-3 py-2 rounded-lg text-[11px] font-bold border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer">Limpar filtros</button>}
            </div>

            <div className="space-y-2">
              {tarefasPagina.length === 0 && <p data-tarefas-vazio className="text-xs text-slate-500 py-6 text-center">{temFiltro(filtros) ? "Nenhuma tarefa com esses filtros nesta aba." : ROTULO_SITUACAO[aba].vazio}</p>}
              {tarefasPagina.map((t: any) => {
                const v = vencimento(t, hoje);
                const cicl = ehCiclica(t);
                const feita = tarefaFeita(t);
                const folga = emFolga(t, hoje);
                const atrasada = !feita && !folga && estaAtrasada(t, hoje, hojeInfo.hora);
                const resp = statusPorResponsavel(t, conclusoes, hoje);
                const meuEmail = usuario.email;
                const souResp = (t.responsaveis || []).includes(meuEmail);
                const minhaFeita = souResp && concluiu(t, meuEmail, conclusoes, hoje);
                const anexosDaTarefa = anexos.filter((a: any) => String(a.tarefa_id) === String(t.id));
                return (
                  <div key={t.id} data-tarefa={t.id} className={`flex items-start gap-3 border rounded-xl p-3 ${feita ? "border-emerald-900/40 bg-emerald-950/10" : atrasada ? "border-rose-800/60 bg-rose-950/20" : "border-slate-800 bg-slate-950/60"}`}>
                    {souResp && (
                      <input type="checkbox" data-minha-conclusao checked={minhaFeita} disabled={folga} onChange={() => alternarConclusao(t, meuEmail)} title={minhaFeita ? "Reabrir a minha parte" : "Marcar a minha parte como concluída"} className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer flex-shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className={`text-sm font-bold ${feita ? "text-slate-500 line-through" : "text-white"}`}>{cicl && <span title={textoCiclo(t)}>🔁 </span>}{t.titulo}{ehAutoAtribuida(t) && <span data-tarefa-propria title={ehTarefaPropria(t, meuEmail) ? "Criada por você, só para você" : `Criada por ${nomeDoEmail(String(t.criado_por))}, só para si`} className="ml-2 align-middle text-[9px] font-bold px-1.5 py-0.5 rounded border border-indigo-800/60 bg-indigo-950/40 text-indigo-300">{ehTarefaPropria(t, meuEmail) ? "👤 minha" : "👤 própria"}</span>}</div>
                        <button type="button" data-enviar-chat-tarefa title="Enviar esta tarefa no chat" onClick={() => compartilharNoChat({ tipo: "tarefa", tarefa_id: t.id })} className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer">💬 Enviar no chat</button>
                      </div>
                      {t.descricao && <div className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line break-words"><LinksClicaveis texto={t.descricao} /></div>}

                      {/* status de cada responsável */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {resp.map((r) => {
                          const podeMexer = isAdmin || r.email === meuEmail;
                          const nome = nomeDoEmail(r.email).split(" ")[0];
                          return (
                            <button key={r.email} type="button" data-status={`${r.email}:${r.concluida ? "concluida" : "pendente"}`} disabled={!podeMexer || folga}
                              onClick={() => alternarConclusao(t, r.email)}
                              title={podeMexer ? (r.concluida ? "Clique para reabrir" : "Clique para marcar como concluída") : undefined}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${podeMexer ? "cursor-pointer" : "cursor-default"} ${r.concluida ? "bg-emerald-950/50 text-emerald-300 border-emerald-800/60" : "bg-amber-950/40 text-amber-300 border-amber-800/50"}`}>
                              {r.concluida ? "✔" : "⏳"} {nome} {r.concluida ? "concluiu" : "pendente"}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px]">
                        <span className={`px-2 py-0.5 rounded border font-bold ${corPrioridade(t.prioridade)}`}>{t.prioridade}</span>
                        {folga ? (
                          <span data-folga className="text-slate-400">{textoCiclo(t)} · de folga hoje ({nomeFeriado(hoje) || "fim de semana"}) · volta {dataBR(diaUtilAPartirDe(hoje))}</span>
                        ) : cicl ? (
                          <span className={atrasada ? "text-rose-300 font-bold" : "text-slate-400"}>{textoCiclo(t)} · vence {v.data === hoje ? "hoje" : dataBR(v.data)}{v.hora ? ` às ${v.hora}` : ""}{atrasada ? " (atrasada)" : ""}</span>
                        ) : (
                          <span className={atrasada ? "text-rose-300 font-bold" : "text-slate-400"}>Entrega: {v.data ? dataBR(v.data) : "sem prazo"}{v.hora ? ` às ${v.hora}` : ""}{atrasada ? " (atrasada)" : ""}</span>
                        )}
                        {!cicl && emailRef && (() => { const ad = ultimoAdiamento(t.id, emailRef, adiamentos); return ad ? <span data-adiada className="px-2 py-0.5 rounded border border-amber-800/60 bg-amber-950/40 text-amber-300 font-bold" title="Data trocada depois que a tarefa venceu">📅 data trocada (era {dataBR(String(ad.data_anterior).slice(0, 10))}{ad.hora_anterior ? " às " + hhmm(ad.hora_anterior) : ""})</span> : null; })()}
                        {t.aviso_minutos ? <span className="text-slate-500" title="Aviso na tela do Windows">🔔 {textoAntecedencia(Number(t.aviso_minutos))} antes</span> : null}
                      </div>

                      {anexosDaTarefa.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {anexosDaTarefa.map((a: any) => (
                            <a key={a.id} data-anexo href={urlAnexo(a)} target="_blank" rel="noopener noreferrer" title="Baixar"
                              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border border-cyan-900/60 bg-cyan-950/30 text-cyan-300 hover:text-white">
                              ⬇ {a.nome} <span className="text-cyan-500 font-normal">{tamanhoLegivel(a.tamanho)}</span>
                            </a>
                          ))}
                        </div>
                      )}
                      <TarefaExtras tarefa={t} subs={subsDaTarefa.get(String(t.id)) || []} comentarios={comentariosDaTarefa.get(String(t.id)) || []} meuEmail={meuEmail} admin={isAdmin}
                        podeEditar={podeMexerNaTarefa(isAdmin, t, meuEmail)} nomeDe={nomeDoEmail} aoMudar={carregarExtrasTarefas} />
                    </div>
                    {podeMexerNaTarefa(isAdmin, t, meuEmail) && (
                      <div className="flex flex-col items-center gap-2 flex-shrink-0">
                        <button data-editar onClick={() => (isAdmin ? iniciarEdicao(t) : (setErroMinha(""), setFormMinhaTarefa({ editar: t })))} title="Editar tarefa" className="text-slate-500 hover:text-cyan-300 text-sm cursor-pointer">✏️</button>
                        <button data-excluir-tarefa onClick={() => excluirTarefa(t)} title="Excluir tarefa" className="text-slate-500 hover:text-rose-400 text-sm cursor-pointer">🗑️</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {tarefasFiltradas.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-800">
                <Paginacao total={tarefasFiltradas.length} pagina={pagTarefas.pagina} tamanho={pagTarefas.tamanho} onPagina={pagTarefas.setPagina} onTamanho={pagTarefas.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="tarefas" />
              </div>
            )}
            </>)}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
