// Tarefa vencida (só as de PRAZO, que têm data): passou do dia e/ou horário e o responsável não concluiu → o app trava até ele
// escolher uma nova data, no máximo 7 dias à frente. Cada troca fica guardada em home_tarefas_adiamentos; vale a mais recente.
// Tarefas cíclicas (diária/semanal/mensal), tarefas sem data e tarefas que a pessoa colocou para si mesma não travam nada.
import { ehAutoAtribuida } from "./tarefasPessoais";
import { addDias, agoraSP, concluiu, ehCiclica, hhmm, type Conclusao, type TarefaBase } from "./tarefas";

export const JANELA_ADIAMENTO_DIAS = 7;

export interface Adiamento {
  id?: number | string;
  tarefa_id: number | string;
  email: string;
  data_anterior?: string | null;
  hora_anterior?: string | null;
  nova_data: string;
  nova_hora?: string | null;
  /** justificativa de por que a entrega não saiu no prazo (obrigatória a partir de dez/2026; linhas antigas não têm) */
  motivo?: string | null;
  created_at?: string | null;
}
type TarefaComLegado = TarefaBase & { titulo?: string; descricao?: string; legado?: boolean | null; criado_por?: string | null };

const norm = (e: string) => String(e || "").trim().toLowerCase();

/** A troca de data mais recente desta pessoa para esta tarefa (ou null). */
export function ultimoAdiamento(tarefaId: number | string, email: string, adiamentos: Adiamento[]): Adiamento | null {
  const e = norm(email);
  let achado: Adiamento | null = null;
  for (const a of adiamentos) {
    if (String(a.tarefa_id) !== String(tarefaId) || norm(a.email) !== e) continue;
    if (!achado || Number(a.id ?? 0) > Number(achado.id ?? 0) || (a.id == null && String(a.created_at || "") > String(achado.created_at || ""))) achado = a;
  }
  return achado;
}

/** A tarefa com o prazo que vale para esta pessoa (o novo, se ela já trocou a data). */
export function comPrazoDe<T extends TarefaBase>(t: T, email: string, adiamentos: Adiamento[]): T {
  if (!email || ehCiclica(t)) return t;
  const a = ultimoAdiamento(t.id, email, adiamentos);
  return a ? { ...t, data_entrega: String(a.nova_data).slice(0, 10), hora_entrega: a.nova_hora ? hhmm(a.nova_hora) : null } : t;
}

/** Já passou do prazo? Com horário: vence nele. Sem horário: vence ao fim do dia. */
export function prazoPassou(t: TarefaBase, agora: Date = new Date()): boolean {
  if (ehCiclica(t) || !t.data_entrega) return false;
  const data = String(t.data_entrega).slice(0, 10);
  const hora = hhmm(t.hora_entrega);
  const { data: hoje } = agoraSP(agora);
  if (hora) return new Date(`${data}T${hora}:00-03:00`).getTime() < agora.getTime();
  return data < hoje;
}

export interface TarefaTravando { tarefa: TarefaComLegado; data: string; hora: string | null; titulo: string }

/** Tarefas que travam o app para esta pessoa: ela é responsável, não concluiu e o prazo (já com a troca de data) passou. Mais antigas primeiro. */
export function tarefasTravando(tarefas: TarefaComLegado[], email: string, conclusoes: Conclusao[], adiamentos: Adiamento[], agora: Date = new Date()): TarefaTravando[] {
  const e = norm(email);
  if (!e) return [];
  const hoje = agoraSP(agora).data;
  const lista: TarefaTravando[] = [];
  for (const t of tarefas) {
    if (t.legado || ehCiclica(t) || !t.data_entrega) continue;
    if (ehAutoAtribuida(t)) continue;   // tarefa que a própria pessoa colocou para si não trava o app (ela mesma conclui, edita ou exclui)
    if (!(t.responsaveis || []).some((r) => norm(r) === e)) continue;
    if (concluiu(t, e, conclusoes, hoje)) continue;
    const v = comPrazoDe(t, e, adiamentos);
    if (!prazoPassou(v, agora)) continue;
    lista.push({ tarefa: t, data: String(v.data_entrega).slice(0, 10), hora: hhmm(v.hora_entrega) || null, titulo: String(t.titulo || "Tarefa") });
  }
  return lista.sort((a, b) => `${a.data} ${a.hora || "23:59"}`.localeCompare(`${b.data} ${b.hora || "23:59"}`) || Number(a.tarefa.id) - Number(b.tarefa.id));
}

/** Limites do calendário da troca de data: de hoje até hoje + 7 dias. */
export function limitesNovaData(agora: Date = new Date()): { min: string; max: string } {
  const hoje = agoraSP(agora).data;
  return { min: hoje, max: addDias(hoje, JANELA_ADIAMENTO_DIAS) };
}

/** Confere a nova data/hora escolhida. Devolve o texto do erro, ou null se está tudo certo. `exigeHora` = a tarefa tinha horário. */
export function validarNovoPrazo(novaData: string, novaHora: string, exigeHora: boolean, agora: Date = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novaData)) return "Escolha a nova data.";
  const { min, max } = limitesNovaData(agora);
  if (novaData < min) return "A nova data não pode ser no passado.";
  if (novaData > max) return `A nova data pode ser, no máximo, daqui a ${JANELA_ADIAMENTO_DIAS} dias.`;
  if (exigeHora) {
    if (!/^\d{2}:\d{2}$/.test(novaHora)) return "Escolha o novo horário.";
    if (new Date(`${novaData}T${novaHora}:00-03:00`).getTime() <= agora.getTime()) return "Escolha um horário que ainda não passou.";
  }
  return null;
}

/** Justificativa mínima: o analista explica por que a entrega não foi feita no prazo. */
export const MOTIVO_MIN_CARACTERES = 10;
export function validarMotivo(motivo: string): string | null {
  const t = String(motivo || "").replace(/\s+/g, " ").trim();
  if (!t) return "Explique por que a entrega não foi feita no prazo.";
  if (t.length < MOTIVO_MIN_CARACTERES) return `Descreva o motivo com um pouco mais de detalhe (mínimo ${MOTIVO_MIN_CARACTERES} caracteres).`;
  return null;
}
