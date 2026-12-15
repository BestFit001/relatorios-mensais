// Lista de tarefas da tela inicial: Vencidos / No prazo / Concluído / Todos. Só lógica, para poder testar.
export type AbaTarefa = "vencidos" | "no_prazo" | "concluidas" | "todos";
export type SituacaoTarefa = "vencida" | "no_prazo" | "concluida" | "folga";

/**
 * Situação de uma tarefa para a pessoa em foco:
 *  - concluída: já foi feita (vale mesmo que o prazo tenha passado);
 *  - folga: tarefa diária em fim de semana/feriado (sem pendência; só aparece em "Todos");
 *  - vencida: não foi feita e o prazo já passou;
 *  - no prazo: não foi feita e ainda está dentro do prazo (ou não tem prazo).
 */
export function classificarTarefa(o: { folga: boolean; feita: boolean; atrasada: boolean }): SituacaoTarefa {
  if (o.folga) return "folga";
  if (o.feita) return "concluida";
  return o.atrasada ? "vencida" : "no_prazo";
}

export function contarPorSituacao(lista: SituacaoTarefa[]): { vencidos: number; no_prazo: number; concluidas: number; folga: number } {
  const c = { vencidos: 0, no_prazo: 0, concluidas: 0, folga: 0 };
  for (const s of lista) { if (s === "vencida") c.vencidos++; else if (s === "no_prazo") c.no_prazo++; else if (s === "concluida") c.concluidas++; else c.folga++; }
  return c;
}

export const ROTULO_SITUACAO: Record<AbaTarefa, { nome: string; vazio: string }> = {
  vencidos: { nome: "Vencidos", vazio: "Nenhuma tarefa vencida. 🎉" },
  no_prazo: { nome: "No prazo", vazio: "Nenhuma tarefa pendente dentro do prazo." },
  concluidas: { nome: "Concluído", vazio: "Nenhuma tarefa concluída." },
  todos: { nome: "Todos", vazio: "Nenhuma tarefa." },
};
