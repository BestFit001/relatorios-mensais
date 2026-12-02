// Regras do calendário de Redes Sociais: data real de cada postagem, agrupamento em carrossel, notas (post-its) e tarefas.
// As postagens antigas não têm data real (só o dia da semana + a semana de envio), então a data é deduzida; as novas gravam
// `data_referencia` com a data exata escolhida na hora de salvar.
import { addDias, agoraSP, diaDaSemana, diferencaDias } from "./tarefas";

export const DIAS_SEMANA_MKT = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"] as const;
export type SemanaTipo = "anterior" | "atual" | "proxima";
export const DESLOCAMENTO_SEMANA: Record<SemanaTipo, number> = { anterior: -7, atual: 0, proxima: 7 };

export const CORES_NOTA = ["amarelo", "rosa", "azul", "verde", "laranja"] as const;
export type CorNota = (typeof CORES_NOTA)[number];

/** Segunda-feira (YYYY-MM-DD) da semana da data informada. */
export function segundaDaSemana(iso: string): string {
  return addDias(iso, -((diaDaSemana(iso) + 6) % 7));
}

/** Data (YYYY-MM-DD) que cai no dia da semana escolhido, dentro da semana atual / anterior / próxima em relação a `base`. */
export function dataDoDiaNaSemana(dia: string, semana: SemanaTipo, base: string): string {
  const idx = Math.max(0, DIAS_SEMANA_MKT.indexOf(dia as any));
  return addDias(segundaDaSemana(base), DESLOCAMENTO_SEMANA[semana] + idx);
}

export interface PostagemBase {
  id?: string | number;
  dia_semana?: string | null;
  semana_tipo?: string | null;
  data_referencia?: string | null;
  created_at?: string | null;
}

/** Data real da postagem: a gravada, ou (nas antigas) a deduzida pela semana de envio + dia da semana. */
export function dataDaPostagem(p: PostagemBase): string | null {
  if (p.data_referencia) return String(p.data_referencia).slice(0, 10);
  if (!p.created_at || !p.dia_semana) return null;
  const t = new Date(p.created_at);
  if (isNaN(t.getTime())) return null;
  const semana = (p.semana_tipo === "anterior" || p.semana_tipo === "proxima" ? p.semana_tipo : "atual") as SemanaTipo;
  return dataDoDiaNaSemana(p.dia_semana, semana, agoraSP(t).data);
}

/** Semana (em relação a hoje) em que a postagem cai, pela data real. */
export function semanaDaData(dia: string, hoje: string): SemanaTipo {
  const delta = diferencaDias(segundaDaSemana(hoje), segundaDaSemana(dia));
  return delta < 0 ? "anterior" : delta > 0 ? "proxima" : "atual";
}

/** Várias mídias enviadas juntas (mesmo created_at) formam um post de carrossel. */
export function agruparCarrossel<T extends { id?: string | number; created_at?: string | null }>(itens: T[]): T[][] {
  const mapa = new Map<string, T[]>();
  for (const it of itens) {
    const chave = it.created_at || `single_${it.id}`;
    const lista = mapa.get(chave);
    if (lista) lista.push(it); else mapa.set(chave, [it]);
  }
  return Array.from(mapa.values());
}

/** Postagens do período indexadas por dia (YYYY-MM-DD), já agrupadas em carrossel. */
export function postagensPorDia<T extends PostagemBase>(postagens: T[]): Map<string, T[][]> {
  const porDia = new Map<string, T[]>();
  for (const p of postagens) {
    const d = dataDaPostagem(p);
    if (!d) continue;
    const l = porDia.get(d);
    if (l) l.push(p); else porDia.set(d, [p]);
  }
  const resultado = new Map<string, T[][]>();
  for (const [d, lista] of porDia) resultado.set(d, agruparCarrossel(lista));
  return resultado;
}

export interface TarefaMkt { id: string; titulo: string; data_conclusao: string; concluida?: boolean | null }

/** Situação de uma tarefa em relação a hoje. */
export function situacaoTarefa(t: TarefaMkt, hoje: string): "concluida" | "atrasada" | "hoje" | "futura" {
  if (t.concluida) return "concluida";
  const d = String(t.data_conclusao).slice(0, 10);
  return d < hoje ? "atrasada" : d === hoje ? "hoje" : "futura";
}

/** Atrasadas primeiro, depois por data; concluídas por último. */
export function ordenarTarefas<T extends TarefaMkt>(tarefas: T[]): T[] {
  return [...tarefas].sort((a, b) =>
    Number(!!a.concluida) - Number(!!b.concluida)
    || String(a.data_conclusao).localeCompare(String(b.data_conclusao))
    || String(a.titulo).localeCompare(String(b.titulo)));
}

/** Os 42 (ou 35) dias exibidos na grade do mês (semana começando no domingo, como o calendário do Início). */
export function diasDaGrade(mes: string): string[] {
  const primeiro = `${mes}-01`;
  const [a, m] = mes.split("-").map(Number);
  const qtd = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const inicio = addDias(primeiro, -diaDaSemana(primeiro));
  const semanas = Math.ceil((diaDaSemana(primeiro) + qtd) / 7);
  return Array.from({ length: semanas * 7 }, (_, i) => addDias(inicio, i));
}
