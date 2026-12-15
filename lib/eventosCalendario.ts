// Calendário da tela inicial: eventos pessoais e períodos de férias. Só lógica (sem rede nem tela), para poder testar.
//  - evento: um dia (ou vários) com título, hora opcional e descrição; só o dono e os administradores veem
//  - férias: período com início e fim; toda a equipe vê (para planejar), com o nome de quem está fora
//  - cada pessoa cria/edita/exclui os próprios; o administrador (acesso total) mexe em qualquer um
import { acessoTotal } from "./perfis";

export type TipoEvento = "evento" | "ferias";
export interface EventoCal {
  id?: number;
  email: string;
  tipo: TipoEvento;
  titulo: string;
  descricao?: string | null;
  data_inicio: string;   // YYYY-MM-DD
  data_fim: string;      // YYYY-MM-DD (igual ao início quando é de um dia só)
  hora?: string | null;  // HH:MM[:SS], só para evento
  criado_por?: string | null;
}
export interface UsuarioCal { email: string; perfil: string }

export const TITULO_FERIAS = "Férias";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const mail = (e: any) => String(e ?? "").trim().toLowerCase();
const hhmm = (h?: string | null) => (h ? String(h).slice(0, 5) : "");

/** O evento/férias cobre este dia? */
export const eventoNoDia = (e: Pick<EventoCal, "data_inicio" | "data_fim">, dia: string): boolean =>
  String(e.data_inicio).slice(0, 10) <= dia && dia <= String(e.data_fim).slice(0, 10);

/** Cada um mexe nos próprios; o administrador mexe em todos. */
export const podeEditarEvento = (u: UsuarioCal | null, e: Pick<EventoCal, "email">): boolean =>
  !!u && (acessoTotal(u.perfil) || mail(u.email) === mail(e.email));

/**
 * Quem vê o quê. Férias: todos. Evento: o dono; o administrador vê os de todos (ou só os da pessoa em foco, quando filtra alguém).
 */
export function eventoVisivel(e: Pick<EventoCal, "email" | "tipo">, u: UsuarioCal | null, emailEmFoco = ""): boolean {
  if (!u) return false;
  if (e.tipo === "ferias") return true;
  if (acessoTotal(u.perfil)) return !emailEmFoco || mail(e.email) === mail(emailEmFoco);
  return mail(e.email) === mail(u.email);
}

/** Eventos de um dia, ordenados: férias primeiro, depois por hora e título. */
export function eventosDoDia(eventos: EventoCal[], dia: string, u: UsuarioCal | null, emailEmFoco = ""): EventoCal[] {
  return eventos
    .filter((e) => eventoNoDia(e, dia) && eventoVisivel(e, u, emailEmFoco))
    .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === "ferias" ? -1 : 1)
      || (hhmm(a.hora) || "99:99").localeCompare(hhmm(b.hora) || "99:99") || String(a.titulo).localeCompare(String(b.titulo)) || mail(a.email).localeCompare(mail(b.email)));
}

/** Confere o formulário; devolve a lista de problemas (vazia = pode salvar). */
export function validarEvento(e: Partial<EventoCal>): string[] {
  const erros: string[] = [];
  const ini = String(e.data_inicio || ""), fim = String(e.data_fim || "");
  if (e.tipo !== "evento" && e.tipo !== "ferias") erros.push("Escolha o tipo.");
  if (e.tipo === "evento" && !String(e.titulo || "").trim()) erros.push("Dê um título ao evento.");
  if (!mail(e.email)) erros.push("Escolha a pessoa.");
  if (!ISO.test(ini)) erros.push(e.tipo === "ferias" ? "Informe o primeiro dia das férias." : "Informe a data do evento.");
  if (!ISO.test(fim)) erros.push(e.tipo === "ferias" ? "Informe o último dia das férias." : "Informe a data final do evento.");
  if (ISO.test(ini) && ISO.test(fim) && fim < ini) erros.push("A data final não pode ser antes da inicial.");
  if (e.tipo === "ferias" && ISO.test(ini) && ISO.test(fim) && (Date.UTC(+fim.slice(0, 4), +fim.slice(5, 7) - 1, +fim.slice(8, 10)) - Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1, +ini.slice(8, 10))) / 86400000 > 120) erros.push("Período de férias muito longo (máximo de 120 dias).");
  if (e.hora && !/^\d{2}:\d{2}(:\d{2})?$/.test(String(e.hora))) erros.push("Hora inválida.");
  return erros;
}

/** Corpo gravado no banco: título das férias fixo, hora só em evento, datas sem hora. */
export function corpoEvento(e: EventoCal): Omit<EventoCal, "id"> {
  const ferias = e.tipo === "ferias";
  return {
    email: mail(e.email), tipo: e.tipo,
    titulo: ferias ? TITULO_FERIAS : String(e.titulo || "").trim(),
    descricao: String(e.descricao || "").trim() || null,
    data_inicio: String(e.data_inicio).slice(0, 10),
    data_fim: String(e.data_fim || e.data_inicio).slice(0, 10),
    hora: !ferias && e.hora ? hhmm(e.hora) : null,
    criado_por: e.criado_por ? mail(e.criado_por) : null,
  };
}

/** Quantos dias tem o período (inclusive). */
export const diasDoPeriodo = (e: Pick<EventoCal, "data_inicio" | "data_fim">): number =>
  Math.round((Date.UTC(+e.data_fim.slice(0, 4), +e.data_fim.slice(5, 7) - 1, +e.data_fim.slice(8, 10)) - Date.UTC(+e.data_inicio.slice(0, 4), +e.data_inicio.slice(5, 7) - 1, +e.data_inicio.slice(8, 10))) / 86400000) + 1;

/** Quem está de férias neste dia (e-mails únicos). */
export const emFeriasNoDia = (eventos: EventoCal[], dia: string): string[] =>
  Array.from(new Set(eventos.filter((e) => e.tipo === "ferias" && eventoNoDia(e, dia)).map((e) => mail(e.email))));
