// Robozinho de tarefas: escolhe quais tarefas pendentes do analista ele cita e o que ele fala.
// Usa as mesmas regras das tarefas da tela Início (vencimento, conclusão, troca de data). Não altera nada no banco.
import { agoraSP, concluiu, diferencaDias, hhmm, vencimento, type Conclusao, type TarefaBase } from "./tarefas";
import { comPrazoDe, type Adiamento } from "./tarefasVencidas";

export type Urgencia = "atrasada" | "hoje" | "amanha" | "chegando";
export const DIAS_CHEGANDO = 3;   // até quantos dias à frente o robô já avisa que o prazo está chegando

export interface TarefaPendente {
  id: number | string;
  titulo: string;
  urgencia: Urgencia;
  data: string;                 // YYYY-MM-DD do vencimento
  hora: string | null;          // HH:MM
  diasAtraso: number;           // >0 só quando atrasada
  minutosRestantes: number | null; // só quando vence hoje com hora
  ciclica: boolean;
}
type TarefaRobo = TarefaBase & { titulo?: string; legado?: boolean | null };

const norm = (e: string) => String(e || "").trim().toLowerCase();
const PESO: Record<Urgencia, number> = { atrasada: 0, hoje: 1, amanha: 2, chegando: 3 };

/** Tarefas desta pessoa ainda não concluídas e já vencidas ou perto do prazo, da mais urgente para a menos. */
export function tarefasPendentes(tarefas: TarefaRobo[], email: string, conclusoes: Conclusao[], adiamentos: Adiamento[], agora: Date = new Date()): TarefaPendente[] {
  const e = norm(email);
  if (!e) return [];
  const { data: hoje, hora: horaAgora } = agoraSP(agora);
  const lista: TarefaPendente[] = [];
  for (const t0 of tarefas) {
    if (t0.legado || !(t0.responsaveis || []).some((r) => norm(r) === e)) continue;
    const t = comPrazoDe(t0, e, adiamentos);
    if (concluiu(t, e, conclusoes, hoje)) continue;
    const v = vencimento(t, hoje);
    if (!v.data) continue;   // sem prazo (ou diária em fim de semana/feriado): nada a cobrar
    const dias = diferencaDias(hoje, v.data);
    const hora = v.hora;
    let urgencia: Urgencia | null = null;
    if (dias < 0 || (dias === 0 && hora && hora < horaAgora)) urgencia = "atrasada";
    else if (dias === 0) urgencia = "hoje";
    else if (dias === 1) urgencia = "amanha";
    else if (dias <= DIAS_CHEGANDO) urgencia = "chegando";
    if (!urgencia) continue;
    const minutosRestantes = urgencia === "hoje" && v.ms !== null ? Math.max(0, Math.ceil((v.ms - agora.getTime()) / 60000)) : null;
    lista.push({
      id: t0.id, titulo: String(t0.titulo || "Tarefa"), urgencia, data: v.data, hora: hora ? hhmm(hora) : null,
      diasAtraso: dias < 0 ? -dias : 0, minutosRestantes, ciclica: t.tipo === "ciclica",
    });
  }
  return lista.sort((a, b) => PESO[a.urgencia] - PESO[b.urgencia] || `${a.data} ${a.hora || "23:59"}`.localeCompare(`${b.data} ${b.hora || "23:59"}`) || Number(a.id) - Number(b.id));
}

const cortar = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Humor do robô: feliz quando está no prazo, pensativo quando já passou do prazo (nunca bravo). */
export const humorDe = (u: Urgencia): "feliz" | "pensativo" => (u === "atrasada" ? "pensativo" : "feliz");

/** A fala do robô, sempre gentil: lembra, oferece ajuda e nunca cobra, compara ou expõe. `variacao` escolhe uma das frases; `nome` = primeiro nome, opcional. */
export function falaDoRobo(pendentes: TarefaPendente[], variacao = 0, nome = ""): string {
  const saud = nome ? `Oi, ${nome}!` : "Oi!";
  if (!pendentes.length) return `${saud} Suas tarefas estão em dia. Bom trabalho! 🎉`;
  const p = pendentes[0];
  const t = `"${cortar(p.titulo)}"`;
  const v = (opcoes: string[]) => opcoes[Math.abs(variacao) % opcoes.length];
  const outras = pendentes.length - 1;
  const mais = outras > 0 ? ` Tem também ${plural(outras, "outra tarefa", "outras tarefas")} na lista.` : "";

  let base: string;
  if (p.urgencia === "atrasada") {
    base = v([
      `${saud} Estou aqui pensando na tarefa ${t}. Quando puder, dá uma olhadinha nela?`,
      `${saud} A tarefa ${t} ainda está aberta. Se precisar de mais tempo, é só escolher uma nova data.`,
      `${saud} Passei para lembrar da tarefa ${t}. Posso te ajudar a encontrar um tempinho para ela?`,
    ]);
  } else if (p.urgencia === "hoje") {
    const hora = p.hora ? ` até as ${p.hora}` : "";
    base = v([
      `${saud} A tarefa ${t} está marcada para hoje${hora}. Você consegue! 💪`,
      `${saud} Lembrete amigo: ${t} é para hoje${hora}.`,
      `${saud} Hoje é o dia de ${t}${hora}. Bom trabalho!`,
    ]);
  } else if (p.urgencia === "amanha") {
    base = v([
      `${saud} A tarefa ${t} é para amanhã${p.hora ? `, até as ${p.hora}` : ""}. Tudo certo por aí?`,
      `${saud} Só avisando que ${t} é para amanhã. Se der, já vá adiantando!`,
      `${saud} ${t} está chegando: é amanhã.`,
    ]);
  } else {
    const dias = diferencaDias(agoraSP().data, p.data);
    base = v([
      `${saud} A tarefa ${t} é daqui a ${plural(dias, "dia", "dias")}. Está no prazo, é só para você se organizar!`,
      `${saud} ${t} vence em ${plural(dias, "dia", "dias")}. Tem tempo para fazer com calma.`,
    ]);
  }
  return base + mais;
}
