// Padrões de acesso por FUNÇÃO (Analista, Marketing, Consultivo) e personalização por usuário. Só lógica (sem rede nem tela).
//  - cada função tem uma lista de abas padrão, que o Admin Geral edita;
//  - cada usuário pode ter abas A MAIS (extras) ou A MENOS (removidos) do que a função dá;
//  - as abas efetivas = (padrão da função + extras) - removidos. É isso que fica gravado em usuarios_permissoes.paginas_permitidas,
//    então as telas e as APIs que já conferem esse campo continuam valendo sem mudança.
import { ROTAS_DISPONIVEIS } from "./rotasMenu";
import { funcaoDe, type Funcao } from "./perfis";

export const FUNCOES_EDITAVEIS = ["analista", "marketing", "consultivo"] as const;
export type FuncaoEditavel = (typeof FUNCOES_EDITAVEIS)[number];
export const CAMPO_FUNCOES = "funcoes_config";
export const MAX_PERSONALIZADOS = 300;

/** Abas que não entram no padrão de função: /admin e /agenda dependem de decisões à parte (Admin Geral e agendas liberadas). */
const FORA_DO_PADRAO = new Set(["/admin", "/agenda"]);
const TODAS = ROTAS_DISPONIVEIS.map((r) => r.id).filter((id) => !FORA_DO_PADRAO.has(id));
const ids = (...l: string[]) => l.filter((id) => TODAS.includes(id));

/** Padrão de fábrica (até o Admin Geral mudar): ajuda a começar, não é regra. */
export function paginasDeFabrica(funcao: FuncaoEditavel): string[] {
  if (funcao === "marketing") return ids("/marketing", "/videos", "/apresentacao-time", "/marketing/ajustes", "/ranking", "/dashboard", "/informacoes/quadro", "/informacoes/calendarios", "/informacoes/sazonalidades");
  if (funcao === "consultivo") return ids("/dashboard", "/executivo", "/", "/ranking", "/reputacao", "/lives", "/informacoes/quadro", "/informacoes/calendarios", "/informacoes/sazonalidades");
  // analista: análise, promoções, ferramentas, expedição e informações gerenciais (sem Marketing, Financeiro, Gestão e Configurações)
  return ids("/dashboard", "/ads", "/afiliados", "/", "/full", "/mapeamento", "/mapa-gca", "/mapa-best", "/ranking", "/reputacao", "/lives",
    "/promocoes/ml", "/promocoes/magalu", "/promocoes/shopee", "/promocoes/tiktok", "/promocoes/amazon",
    "/calculadora", "/produtos", "/correcao-anuncios", "/concorrentes", "/estoque-concorrencia", "/devolucoes", "/plp", "/dimensoes-peso", "/compras",
    "/informacoes/quadro", "/informacoes/calendarios", "/informacoes/sazonalidades");
}

export interface Personalizacao { extras: string[]; removidos: string[] }
export interface ConfigFuncoes {
  padroes: Partial<Record<FuncaoEditavel, string[]>>;
  /** por e-mail (minúsculo): o que a pessoa tem a mais ou a menos do que a função dá */
  personalizados: Record<string, Personalizacao>;
}
export const CONFIG_FUNCOES_VAZIA: ConfigFuncoes = { padroes: {}, personalizados: {} };

const conhecidas = new Set(TODAS);
const limparIds = (l: any): string[] => Array.from(new Set((Array.isArray(l) ? l : []).map((x: any) => String(x ?? "")).filter((id) => conhecidas.has(id))));
const emailValido = (e: any): string => { const s = String(e ?? "").trim().toLowerCase(); return /^[^\s@]{1,100}@[^\s@]{1,100}$/.test(s) ? s : ""; };

/** Confere a configuração guardada: qualquer lixo vira vazio; só entram abas que existem no menu. */
export function limparConfigFuncoes(bruto: any): ConfigFuncoes {
  const b = bruto && typeof bruto === "object" ? bruto : {};
  const padroes: ConfigFuncoes["padroes"] = {};
  for (const f of FUNCOES_EDITAVEIS) if (Array.isArray(b.padroes?.[f])) padroes[f] = limparIds(b.padroes[f]);
  const personalizados: ConfigFuncoes["personalizados"] = {};
  for (const [k, v] of Object.entries(b.personalizados && typeof b.personalizados === "object" ? b.personalizados : {}).slice(0, MAX_PERSONALIZADOS)) {
    const e = emailValido(k); if (!e) continue;
    const extras = limparIds((v as any)?.extras), removidos = limparIds((v as any)?.removidos).filter((id) => !extras.includes(id));
    if (extras.length || removidos.length) personalizados[e] = { extras, removidos };
  }
  return { padroes, personalizados };
}

/** Abas que a função dá (o padrão editado pelo Admin Geral ou, se nunca editou, o de fábrica). Admin não passa por aqui: tem todas. */
export function padraoDaFuncao(cfg: ConfigFuncoes, funcao: Funcao): string[] {
  if (funcao === "admin") return [...TODAS];
  return cfg.padroes[funcao] ? [...cfg.padroes[funcao]!] : paginasDeFabrica(funcao);
}

/** O que a pessoa tem a mais e a menos, comparando as abas marcadas com o padrão da função. "/agenda" e "/admin" ficam de fora da comparação. */
export function diferencaDoPadrao(padrao: string[], marcadas: string[]): Personalizacao {
  const m = new Set(limparIds(marcadas)), p = new Set(limparIds(padrao));
  return { extras: [...m].filter((id) => !p.has(id)), removidos: [...p].filter((id) => !m.has(id)) };
}

/** Abas finais da pessoa: padrão da função + extras - removidos. Mantém "/agenda" quando ela tem agenda liberada. */
export function paginasEfetivas(cfg: ConfigFuncoes, funcao: Funcao, email: string, comAgenda: boolean): string[] {
  const pers = cfg.personalizados[String(email || "").trim().toLowerCase()];
  const base = new Set(padraoDaFuncao(cfg, funcao));
  pers?.extras.forEach((id) => base.add(id));
  pers?.removidos.forEach((id) => base.delete(id));
  const lista = TODAS.filter((id) => base.has(id));
  return comAgenda ? [...lista, "/agenda"] : lista;
}

/** Resumo para mostrar ao lado do usuário: "Padrão da função" ou "Personalizado: +2 / -1". */
export function resumoPersonalizacao(p: Personalizacao | undefined): string {
  if (!p || (!p.extras.length && !p.removidos.length)) return "Padrão da função";
  return `Personalizado: ${p.extras.length ? `+${p.extras.length}` : ""}${p.extras.length && p.removidos.length ? " / " : ""}${p.removidos.length ? `-${p.removidos.length}` : ""}`;
}

/** Função de um usuário a partir do perfil gravado (reexporta para quem só importa daqui). */
export { funcaoDe };
