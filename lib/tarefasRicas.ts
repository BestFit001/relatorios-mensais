// Tarefas mais ricas: checklist (subtarefas), comentários, modelos e filtros/busca. Só regras puras (sem rede), usadas pela tela Início e pela Área do gestor.
import { addDias } from "./tarefas";

export interface Subtarefa { id: number | string; tarefa_id: number | string; titulo: string; ordem: number; feita: boolean; feita_por?: string | null; feita_em?: string | null; criado_por?: string | null }
export interface Comentario { id: number | string; tarefa_id: number | string; autor_email: string; texto: string; created_at?: string | null }
export interface ModeloTarefa {
  id: number | string; nome: string; titulo: string; descricao?: string | null; prioridade: string; tipo: "prazo" | "ciclica";
  ciclo?: string | null; ciclo_dia_semana?: number | null; hora_entrega?: string | null; aviso_minutos?: number | null;
  /** para tarefa com prazo: quantos dias depois de hoje vence (0 = hoje); null = a pessoa escolhe a data */
  dias_prazo?: number | null; responsaveis?: string[] | null; subtarefas?: string[] | null; criado_por?: string | null; created_at?: string | null;
}

export const MAX_SUBTAREFAS = 30;
export const MAX_TITULO_SUBTAREFA = 140;
export const MAX_COMENTARIO = 1000;
export const MAX_NOME_MODELO = 60;
export const MAX_MODELOS = 100;

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const email = (v: any) => String(v ?? "").trim().toLowerCase();

// ---------------------------------------------------------------- checklist
export interface Progresso { feitas: number; total: number; pct: number }
export function progresso(subs: Pick<Subtarefa, "feita">[]): Progresso {
  const total = subs.length, feitas = subs.filter((s) => s.feita).length;
  return { feitas, total, pct: total ? Math.round((feitas / total) * 100) : 0 };
}

/** Texto digitado (um passo por linha, aceita "- ", "* ", "[ ]", "1." na frente) → lista limpa, sem repetidos e com limite. */
export function linhasDeChecklist(texto: string, max = MAX_SUBTAREFAS): string[] {
  const vistos = new Set<string>(), saida: string[] = [];
  for (const bruto of String(texto ?? "").split(/\r?\n/)) {
    const l = bruto.replace(/^\s*(?:[-*•]|\[[ xX]?\]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TITULO_SUBTAREFA);
    const k = norm(l);
    if (!l || vistos.has(k)) continue;
    vistos.add(k); saida.push(l);
    if (saida.length >= max) break;
  }
  return saida;
}

export const ordenarSubtarefas = <T extends Pick<Subtarefa, "ordem" | "id">>(l: T[]): T[] => l.slice().sort((a, b) => a.ordem - b.ordem || Number(a.id) - Number(b.id));

/** Quem pode marcar um passo: administrador, quem criou a tarefa ou um dos responsáveis. */
export function podeMarcarPasso(t: { responsaveis?: string[] | null; criado_por?: string | null }, quem: string, admin: boolean): boolean {
  const e = email(quem);
  return !!e && (admin || email(t.criado_por) === e || (t.responsaveis || []).some((r) => email(r) === e));
}
/** Comentar: as mesmas pessoas que podem marcar passos. */
export const podeComentar = podeMarcarPasso;
export const podeApagarComentario = (c: Pick<Comentario, "autor_email">, quem: string, admin: boolean) => !!email(quem) && (admin || email(c.autor_email) === email(quem));

export function sanearComentario(t: string): string {
  return String(t ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_COMENTARIO);
}

// ---------------------------------------------------------------- modelos
/** Data de entrega que o modelo sugere (hoje + dias_prazo); "" quando o modelo deixa a data em aberto. */
export function prazoDoModelo(m: Pick<ModeloTarefa, "tipo" | "dias_prazo">, hoje: string): string {
  if (m.tipo !== "prazo" || m.dias_prazo === null || m.dias_prazo === undefined || !Number.isFinite(Number(m.dias_prazo))) return "";
  return addDias(hoje, Math.max(0, Math.min(365, Math.round(Number(m.dias_prazo)))));
}
/** Quantos dias faltam para a data (para guardar o prazo relativo no modelo); null se não tiver data ou já passou. */
export function diasAte(data: string, hoje: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^\d{4}-\d{2}-\d{2}$/.test(hoje)) return null;
  const d = Math.round((Date.parse(data + "T12:00:00Z") - Date.parse(hoje + "T12:00:00Z")) / 86400000);
  return d >= 0 && d <= 365 ? d : null;
}
export function nomeDeModeloValido(n: string): string { return String(n ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NOME_MODELO); }

// ---------------------------------------------------------------- filtros e busca
export interface FiltrosTarefas {
  busca: string;
  prioridade: "todas" | string;
  /** canal de um dos responsáveis (pelo vínculo analista × canal) */
  canal: "todos" | string;
  tipo: "todos" | "prazo" | "ciclica" | "minhas";
  /** "pendente" = só as que ainda têm passos do checklist por fazer */
  checklist: "todos" | "pendente" | "com";
}
export const FILTROS_VAZIOS: FiltrosTarefas = { busca: "", prioridade: "todas", canal: "todos", tipo: "todos", checklist: "todos" };
export const temFiltro = (f: FiltrosTarefas) => !!f.busca.trim() || f.prioridade !== "todas" || f.canal !== "todos" || f.tipo !== "todos" || f.checklist !== "todos";

export interface ContextoFiltro {
  meuEmail: string;
  /** canais de uma pessoa (vínculo analista × canal) */
  canaisDe: (email: string) => string[];
  nomeDe: (email: string) => string;
  subsDe: (tarefaId: number | string) => Subtarefa[];
}

/** A tarefa passa pelos filtros? A busca procura no título, na descrição, nos nomes dos responsáveis e nos passos do checklist (sem acento, sem diferença de maiúscula). */
export function passaFiltros(t: any, f: FiltrosTarefas, c: ContextoFiltro): boolean {
  if (f.prioridade !== "todas" && norm(t.prioridade) !== norm(f.prioridade)) return false;
  const ehCicl = t.tipo === "ciclica";
  if (f.tipo === "prazo" && ehCicl) return false;
  if (f.tipo === "ciclica" && !ehCicl) return false;
  if (f.tipo === "minhas" && !(email(t.criado_por) === email(c.meuEmail) && (t.responsaveis || []).length === 1 && email(t.responsaveis[0]) === email(c.meuEmail))) return false;
  const resp: string[] = (t.responsaveis || []).map(email);
  if (f.canal !== "todos" && !resp.some((r) => c.canaisDe(r).some((x) => norm(x) === norm(f.canal)))) return false;
  const subs = c.subsDe(t.id);
  if (f.checklist === "com" && !subs.length) return false;
  if (f.checklist === "pendente" && !subs.some((s) => !s.feita)) return false;
  const termos = norm(f.busca).split(" ").filter(Boolean);
  if (termos.length) {
    const palheiro = norm([t.titulo, t.descricao, ...resp.map(c.nomeDe), ...subs.map((s) => s.titulo)].join(" "));
    if (!termos.every((x) => palheiro.includes(x))) return false;
  }
  return true;
}
