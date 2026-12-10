// Entregas no prazo x atrasos, por analista e por tipo de tarefa (Área do gestor).
// Regras:
//  • Tarefa com data (única): CADA troca de data feita no painel de tarefa vencida conta como 1 atraso (mesmo que seja a mesma tarefa várias vezes),
//    com a justificativa. Concluída depois do prazo vigente = +1 atraso; vencida e ainda aberta = +1 atraso. "No prazo" = concluída até o prazo
//    original, sem nenhuma troca de data.
//  • Cíclicas (diária, semanal, mensal): cada ciclo é uma entrega. No prazo = concluída até o vencimento do ciclo; atraso = concluída depois ou
//    ainda não concluída com o vencimento já passado. (Ciclos só valem em dias úteis; ver lib/tarefas.ts.)
// O período filtra pela data do evento (data da troca de data, da conclusão ou do vencimento).
import { agoraSP, CICLO_FIXO, ehCiclica, hhmm, inicioCiclo, vencimento, type Conclusao, type TarefaBase } from "./tarefas";
import { comPrazoDe, type Adiamento } from "./tarefasVencidas";

export type TipoEntrega = "unica" | "diaria" | "semanal" | "mensal";
export const TIPOS_ENTREGA: TipoEntrega[] = ["unica", "diaria", "semanal", "mensal"];
export const ROTULO_TIPO: Record<TipoEntrega, string> = { unica: "Com data (única)", diaria: "Diária", semanal: "Semanal", mensal: "Mensal" };

export interface TarefaEntrega extends TarefaBase { titulo?: string | null; legado?: boolean | null; created_at?: string | null }
export interface ConclusaoEntrega extends Conclusao { concluida_em?: string | null }
export interface Ocorrencia {
  email: string; tarefaId: string; titulo: string; tipo: TipoEntrega; situacao: "no_prazo" | "atraso";
  /** dia (AAAA-MM-DD) do evento: troca de data, conclusão ou vencimento */
  data: string; motivo: string | null; detalhe: string;
  /** true = linha de troca de data: é onde o analista escreve a justificativa (nas demais não existe campo de motivo) */
  justificavel?: boolean;
}
export interface Periodo { inicio: string; fim: string }

const norm = (e: string) => String(e || "").trim().toLowerCase();
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const diaSP = (ts?: string | null) => (ts ? agoraSP(new Date(ts)).data : "");
/** Limite da entrega: no horário combinado ou, sem horário, no fim do dia (Brasília). */
const limiteMs = (data: string, hora?: string | null) => new Date(`${data}T${hhmm(hora) || "23:59"}:${hhmm(hora) ? "00" : "59"}-03:00`).getTime();
const somar = (iso: string, n: number) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);
const dentro = (d: string, p: Periodo) => !!d && d >= p.inicio && d <= p.fim;
const tipoDe = (t: TarefaBase): TipoEntrega => (ehCiclica(t) ? (t.ciclo as TipoEntrega) : "unica");

export function ocorrenciasDeEntrega(tarefas: TarefaEntrega[], conclusoes: ConclusaoEntrega[], adiamentos: Adiamento[], periodo: Periodo, agora: Date = new Date()): Ocorrencia[] {
  const out: Ocorrencia[] = [];
  const hoje = agoraSP(agora).data;
  const agoraMs = agora.getTime();
  for (const t of tarefas) {
    if (t.legado) continue;
    const titulo = String(t.titulo || "Tarefa"); const id = String(t.id); const tipo = tipoDe(t);
    for (const respRaw of t.responsaveis || []) {
      const email = norm(respRaw); if (!email) continue;
      const add = (o: Omit<Ocorrencia, "email" | "tarefaId" | "titulo" | "tipo">) => { if (dentro(o.data, periodo)) out.push({ email, tarefaId: id, titulo, tipo, ...o }); };

      if (!ehCiclica(t)) {
        if (!t.data_entrega) continue;
        const meus = adiamentos.filter((a) => String(a.tarefa_id) === id && norm(a.email) === email).sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
        meus.forEach((a) => add({ situacao: "atraso", data: diaSP(a.created_at) || String(a.nova_data).slice(0, 10), motivo: a.motivo ? String(a.motivo) : null, justificavel: true, detalhe: `Prazo era ${dataBR(String(a.data_anterior || "").slice(0, 10) || String(t.data_entrega).slice(0, 10))}${a.hora_anterior ? " " + hhmm(a.hora_anterior) : ""}; nova data ${dataBR(String(a.nova_data).slice(0, 10))}` }));
        const vigente = comPrazoDe(t, email, adiamentos);
        const dataFinal = String(vigente.data_entrega).slice(0, 10); const finalMs = limiteMs(dataFinal, vigente.hora_entrega);
        const conc = conclusoes.find((c) => String(c.tarefa_id) === id && norm(c.email) === email && String(c.ciclo).slice(0, 10) === CICLO_FIXO);
        if (conc) {
          const quando = conc.concluida_em ? new Date(conc.concluida_em).getTime() : null; const dia = diaSP(conc.concluida_em) || dataFinal;
          if (quando !== null && quando > finalMs) add({ situacao: "atraso", data: dia, motivo: null, detalhe: `Concluída depois do prazo (${dataBR(dataFinal)})` });
          else if (!meus.length) add({ situacao: "no_prazo", data: dia, motivo: null, detalhe: `Concluída no prazo (${dataBR(dataFinal)})` });
        } else if (finalMs < agoraMs) add({ situacao: "atraso", data: dataFinal, motivo: null, detalhe: `Venceu em ${dataBR(dataFinal)} e ainda não foi concluída` });
        continue;
      }

      // cíclica: cada ciclo é uma entrega
      const criada = diaSP(t.created_at) || "0000-00-00";
      const vistos = new Set<string>();
      for (let d = periodo.inicio; d <= periodo.fim && d <= hoje; d = somar(d, 1)) {
        const v = vencimento(t, d); if (!v.data) continue;
        const ciclo = inicioCiclo(t, d);
        if (vistos.has(ciclo)) continue; vistos.add(ciclo);
        if (v.data < criada || !dentro(v.data, periodo)) continue;
        const venc = limiteMs(v.data, v.hora);
        const conc = conclusoes.find((c) => String(c.tarefa_id) === id && norm(c.email) === email && String(c.ciclo).slice(0, 10) === ciclo);
        if (conc) {
          const quando = conc.concluida_em ? new Date(conc.concluida_em).getTime() : null;
          if (quando !== null && quando > venc) add({ situacao: "atraso", data: v.data, motivo: null, detalhe: `Ciclo de ${dataBR(v.data)}: concluída depois do vencimento` });
          else add({ situacao: "no_prazo", data: v.data, motivo: null, detalhe: `Ciclo de ${dataBR(v.data)}: concluída no prazo` });
        } else if (venc < agoraMs) add({ situacao: "atraso", data: v.data, motivo: null, detalhe: `Ciclo de ${dataBR(v.data)}: não concluída no prazo` });
      }
    }
  }
  return out.sort((a, b) => b.data.localeCompare(a.data) || a.email.localeCompare(b.email));
}

export type ContagemTipo = { noPrazo: number; atrasos: number };
export type ResumoEntregas = Record<TipoEntrega, ContagemTipo>;
const vazio = (): ResumoEntregas => ({ unica: { noPrazo: 0, atrasos: 0 }, diaria: { noPrazo: 0, atrasos: 0 }, semanal: { noPrazo: 0, atrasos: 0 }, mensal: { noPrazo: 0, atrasos: 0 } });

/** Totais por pessoa e por tipo. */
export function resumirEntregas(ocs: Ocorrencia[]): Map<string, ResumoEntregas> {
  const m = new Map<string, ResumoEntregas>();
  for (const o of ocs) {
    const r = m.get(o.email) || m.set(o.email, vazio()).get(o.email)!;
    if (o.situacao === "no_prazo") r[o.tipo].noPrazo++; else r[o.tipo].atrasos++;
  }
  return m;
}
export const totalDe = (r: ResumoEntregas) => TIPOS_ENTREGA.reduce((a, t) => ({ noPrazo: a.noPrazo + r[t].noPrazo, atrasos: a.atrasos + r[t].atrasos }), { noPrazo: 0, atrasos: 0 });
export const pctNoPrazo = (c: ContagemTipo) => (c.noPrazo + c.atrasos > 0 ? (c.noPrazo / (c.noPrazo + c.atrasos)) * 100 : null);
