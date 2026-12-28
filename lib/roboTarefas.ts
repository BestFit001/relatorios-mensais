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
const duracao = (min: number) => (min < 60 ? plural(min, "minuto", "minutos") : (min % 60 === 0 ? plural(min / 60, "hora", "horas") : `${Math.floor(min / 60)} h ${min % 60} min`));

/** Cor/clima do robô conforme a pior urgência. */
export const humorDe = (u: Urgencia): "alerta" | "atencao" | "calmo" => (u === "atrasada" ? "alerta" : u === "hoje" ? "atencao" : "calmo");

/** A fala do robô. `variacao` escolhe uma das frases (o componente sorteia; os testes passam o número). `nome` = primeiro nome, opcional. */
export function falaDoRobo(pendentes: TarefaPendente[], variacao = 0, nome = ""): string {
  if (!pendentes.length) return nome ? `Oi, ${nome}! Você está em dia com as tarefas. Parabéns! 🎉` : "Você está em dia com as tarefas. Parabéns! 🎉";
  const p = pendentes[0];
  const t = `"${cortar(p.titulo)}"`;
  const v = (opcoes: string[]) => opcoes[Math.abs(variacao) % opcoes.length];
  const atrasadas = pendentes.filter((x) => x.urgencia === "atrasada").length;
  const outras = pendentes.length - 1;
  const mais = outras > 0 ? ` E tem mais ${plural(outras, "tarefa pendente", "tarefas pendentes")}.` : "";
  const saud = nome ? `Oi, ${nome}!` : "Oi!";

  let base: string;
  if (p.urgencia === "atrasada") {
    const quando = p.diasAtraso > 0 ? `venceu há ${plural(p.diasAtraso, "dia", "dias")}` : "passou do horário";
    base = atrasadas > 1
      ? v([
          `${saud} Você tem ${atrasadas} tarefas atrasadas. A mais antiga é ${t}.`,
          `Atenção, ${atrasadas} tarefas passaram do prazo! Vamos começar por ${t}?`,
          `${atrasadas} tarefas atrasadas esperando por você. Que tal resolver ${t} agora?`,
        ])
      : v([
          `${saud} Você tem a tarefa ${t} para concluir, e ela está atrasada.`,
          `Psiu! ${t} ${quando} e ainda está pendente.`,
          `Atenção: a tarefa ${t} está atrasada. Dá para resolver agora?`,
        ]);
  } else if (p.urgencia === "hoje") {
    const hora = p.hora ? ` às ${p.hora}` : "";
    const resto = p.minutosRestantes !== null && p.minutosRestantes <= 120 ? ` Faltam ${duracao(p.minutosRestantes)}!` : "";
    base = v([
      `${saud} A tarefa ${t} vence hoje${hora}.${resto}`,
      `Lembrete: ${t} precisa ser entregue hoje${hora}.${resto}`,
      `O prazo de ${t} é hoje${hora}. Ainda dá tempo.${resto}`,
    ]);
  } else if (p.urgencia === "amanha") {
    base = v([
      `${saud} ${t} vence amanhã${p.hora ? ` às ${p.hora}` : ""}. Que tal adiantar?`,
      `O prazo de ${t} é amanhã. Vamos deixar pronto hoje?`,
      `Passando para lembrar: ${t} vence amanhã.`,
    ]);
  } else {
    const dias = diferencaDias(agoraSP().data, p.data);
    base = v([
      `${saud} O prazo de ${t} está chegando: vence em ${plural(dias, "dia", "dias")}.`,
      `${saud} ${t} vence em ${plural(dias, "dia", "dias")}. Vale começar logo!`,
    ]);
  }
  return base + (p.urgencia === "atrasada" && atrasadas > 1 ? "" : mais);
}
