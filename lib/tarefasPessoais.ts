// Tarefas que a própria pessoa coloca para si (aba Início > Tarefas). Funcionam como as do administrador (fixa com data ou cíclica,
// alerta, concluir, reabrir), mas o responsável é SEMPRE só quem criou: ninguém dá tarefa para outra pessoa nem para um administrador.
// Quem dá tarefa para os outros é o Admin (Área do gestor).
import { DIAS_SEMANA, type TarefaBase } from "./tarefas";

const norm = (e: any) => String(e ?? "").trim().toLowerCase();

export interface FormTarefaPropria {
  titulo: string; descricao: string; prioridade: "Alta" | "Média" | "Baixa";
  tipo: "prazo" | "ciclica";
  data_entrega: string; hora_entrega: string;
  ciclo: "diaria" | "semanal" | "mensal"; ciclo_dia_semana: number;
  avisoValor: string; avisoUnidade: "1" | "60" | "1440";   // minutos / horas / dias
}
export const FORM_TAREFA_PROPRIA_VAZIO: FormTarefaPropria = {
  titulo: "", descricao: "", prioridade: "Média", tipo: "prazo", data_entrega: "", hora_entrega: "",
  ciclo: "diaria", ciclo_dia_semana: 1, avisoValor: "5", avisoUnidade: "1",
};

/** Tarefa que a pessoa criou só para si (é dela, e só dela). */
export function ehTarefaPropria(t: { criado_por?: string | null; responsaveis?: string[] | null }, email: string): boolean {
  const e = norm(email);
  if (!e) return false;
  const r = (t.responsaveis || []).map(norm);
  return norm(t.criado_por) === e && r.length === 1 && r[0] === e;
}
/** Tarefa criada por alguém só para si (qualquer pessoa): para a etiqueta "criada pelo próprio analista". */
export function ehAutoAtribuida(t: { criado_por?: string | null; responsaveis?: string[] | null }): boolean {
  const r = (t.responsaveis || []).map(norm);
  return !!norm(t.criado_por) && r.length === 1 && r[0] === norm(t.criado_por);
}
/** Quem pode excluir/editar pela tela de Início: o administrador (qualquer tarefa) ou o dono de uma tarefa própria. */
export const podeMexerNaTarefa = (admin: boolean, t: { criado_por?: string | null; responsaveis?: string[] | null }, email: string) => admin || ehTarefaPropria(t, email);

export function validarTarefaPropria(f: FormTarefaPropria): string[] {
  const e: string[] = [];
  if (!f.titulo.trim()) e.push("Dê um título para a tarefa.");
  if (f.tipo === "prazo" && !/^\d{4}-\d{2}-\d{2}$/.test(f.data_entrega)) e.push("Informe a data de entrega ou escolha “Cíclica”.");
  if (f.tipo === "ciclica" && f.ciclo === "semanal" && !(f.ciclo_dia_semana >= 1 && f.ciclo_dia_semana <= 5)) e.push("Escolha o dia da semana em que a tarefa renova (segunda a sexta).");
  if (f.avisoValor !== "" && f.hora_entrega) { const n = Number(String(f.avisoValor).replace(",", ".")); if (!(n > 0)) e.push("O aviso antes do horário precisa ser maior que zero."); }
  return e;
}

/** Linha para a tabela home_tarefas: o responsável é sempre `email` (nunca vem do formulário). */
export function linhaDaTarefaPropria(f: FormTarefaPropria, email: string): Record<string, any> {
  const dono = norm(email);
  const n = Number(String(f.avisoValor).replace(",", "."));
  const aviso = f.hora_entrega && f.avisoValor !== "" && n > 0 ? Math.round(n * Number(f.avisoUnidade)) : null;
  return {
    titulo: f.titulo.trim(), descricao: f.descricao.trim(), prioridade: f.prioridade, tipo: f.tipo,
    ciclo: f.tipo === "ciclica" ? f.ciclo : null,
    ciclo_dia_semana: f.tipo === "ciclica" && f.ciclo === "semanal" ? f.ciclo_dia_semana : null,
    data_entrega: f.tipo === "prazo" ? f.data_entrega : null,
    hora_entrega: f.hora_entrega || null, aviso_minutos: aviso,
    responsaveis: [dono], responsavel_email: dono,
  };
}

/** Preenche o formulário a partir de uma tarefa já salva (editar). */
export function formDaTarefa(t: any): FormTarefaPropria {
  const m = Number(t.aviso_minutos) || 0;
  const unidade: "1" | "60" | "1440" = m > 0 && m % 1440 === 0 ? "1440" : m > 0 && m % 60 === 0 ? "60" : "1";
  return {
    titulo: t.titulo || "", descricao: t.descricao || "", prioridade: (["Alta", "Média", "Baixa"].includes(t.prioridade) ? t.prioridade : "Média") as FormTarefaPropria["prioridade"],
    tipo: t.tipo === "ciclica" ? "ciclica" : "prazo",
    data_entrega: t.data_entrega ? String(t.data_entrega).slice(0, 10) : "", hora_entrega: t.hora_entrega ? String(t.hora_entrega).slice(0, 5) : "",
    ciclo: (t.ciclo === "semanal" || t.ciclo === "mensal" ? t.ciclo : "diaria") as FormTarefaPropria["ciclo"],
    ciclo_dia_semana: Number.isInteger(t.ciclo_dia_semana) && t.ciclo_dia_semana >= 1 && t.ciclo_dia_semana <= 5 ? Number(t.ciclo_dia_semana) : 1,
    avisoValor: m > 0 ? String(m / Number(unidade)) : "5", avisoUnidade: unidade,
  };
}
export const NOME_DIA = (d: number) => DIAS_SEMANA[d];
export type { TarefaBase };
