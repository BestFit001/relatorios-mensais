// Escala das lives: quem faz a live de cada dia.
//   • Titular do mês: vale para todos os dias do mês. Se o mês não tem titular salvo, vale o do último mês anterior que tem.
//   • Exceção do dia: outro vendedor assume só aquele dia (a "reserva").
// Tabelas: lives_vendedores (lista), lives_escala_titular (mes AAAA-MM -> vendedor), lives_escala_dias (data AAAA-MM-DD -> vendedor).

export interface EscalaLives {
  vendedores: string[];
  /** AAAA-MM -> nome */
  titulares: Record<string, string>;
  /** AAAA-MM-DD -> nome (exceções) */
  dias: Record<string, string>;
  /** AAAA-MM-DD -> horários (dia dividido entre dois ou mais vendedores); quando existe, vale no lugar de `dias` e do titular */
  turnos: Record<string, Turno[]>;
}

/** Horário de um vendedor no dia, em minutos desde 00:00 (fim 1440 = meia-noite do fim do dia). */
export interface Turno { vendedor: string; inicio: number; fim: number }

export const ESCALA_VAZIA: EscalaLives = { vendedores: [], titulares: {}, dias: {}, turnos: {} };

/** "HH:MM" -> minutos ("00:00" no fim do turno vale 24:00). */
export const horaParaMin = (hhmm: string, ehFim = false) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ""));
  if (!m) return NaN;
  const v = +m[1] * 60 + +m[2];
  return ehFim && v === 0 ? 1440 : v;
};
/** minutos -> "HH:MM" (1440 aparece como "00:00"). */
export const minParaHora = (min: number) => { const v = min % 1440; return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`; };

/** Confere os horários de um dia: devolve a mensagem do problema ou "" se estiver tudo certo. */
export function validarTurnos(turnos: Turno[]): string {
  if (turnos.length === 0) return "Inclua pelo menos um horário.";
  for (const t of turnos) {
    if (!t.vendedor) return "Escolha o vendedor de cada horário.";
    if (!Number.isFinite(t.inicio) || !Number.isFinite(t.fim)) return "Preencha o início e o fim de cada horário.";
    if (t.fim <= t.inicio) return `O horário de ${t.vendedor} termina antes de começar (use 00:00 para a meia-noite do fim do dia).`;
  }
  const ord = [...turnos].sort((a, b) => a.inicio - b.inicio);
  for (let i = 1; i < ord.length; i++) if (ord[i].inicio < ord[i - 1].fim) return `${ord[i - 1].vendedor} e ${ord[i].vendedor} têm horários sobrepostos.`;
  return "";
}

export const mesDaData = (iso: string) => String(iso || "").slice(0, 7);

/** Titular que vale para o mês e de onde ele vem (o próprio mês ou um anterior). */
export function titularDoMes(titulares: Record<string, string>, mes: string): { nome: string; deMes: string } | null {
  if (!/^\d{4}-\d{2}$/.test(mes)) return null;
  if (titulares[mes]) return { nome: titulares[mes], deMes: mes };
  const anteriores = Object.keys(titulares).filter((m) => m < mes && titulares[m]).sort();
  const m = anteriores[anteriores.length - 1];
  return m ? { nome: titulares[m], deMes: m } : null;
}

/** Marca gravada em lives_escala_dias para "não tem live neste dia". */
export const SEM_LIVE = "__sem_live__";

export interface DiaEscala {
  /** quem faz a live ("" quando não há live ou nada foi definido) */
  nome: string;
  /** dia sem live (marcado, ou sábado/domingo sem ninguém escalado) */
  semLive: boolean;
  /** outra pessoa que não o titular assumiu o dia */
  reserva: boolean;
  /** há um registro específico para o dia (em vez do padrão) */
  marcado: boolean;
  /** dia dividido em horários (vários vendedores) */
  dividido: boolean;
}

/** Sábado ou domingo? */
export const ehFimDeSemana = (iso: string) => /^\d{4}-\d{2}-\d{2}/.test(iso) && [0, 6].includes(diaDaSemana(iso.slice(0, 10)));

/**
 * Quem faz a live do dia.
 *   • Dia com registro: "sem live" ou a pessoa escolhida (reserva se não for o titular do mês).
 *   • Dia útil sem registro: o titular do mês.
 *   • Sábado/domingo sem registro: sem live (lives de fim de semana são atípicas; só valem as marcadas).
 */
export function vendedorDoDia(escala: EscalaLives, dataIso: string, hora?: number | null, minuto?: number | null): DiaEscala {
  const dia = String(dataIso || "").slice(0, 10);
  const vazio: DiaEscala = { nome: "", semLive: false, reserva: false, marcado: false, dividido: false };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return vazio;
  const titular = titularDoMes(escala.titulares, mesDaData(dia))?.nome || "";
  const turnos = escala.turnos[dia];
  if (turnos && turnos.length) {
    // dia dividido: vale quem estava de plantão na hora da venda (sem a hora da venda não dá para saber)
    if (hora === null || hora === undefined) return { ...vazio, marcado: true, dividido: true };
    const t = hora * 60 + (minuto || 0);
    const turno = turnos.find((x) => t >= x.inicio && t < x.fim);
    return { nome: turno?.vendedor || "", semLive: !turno, reserva: !!turno && turno.vendedor !== titular, marcado: true, dividido: true };
  }
  const registro = escala.dias[dia];
  if (registro === SEM_LIVE) return { ...vazio, semLive: true, marcado: true };
  if (registro) return { ...vazio, nome: registro, reserva: registro !== titular, marcado: true };
  if (ehFimDeSemana(dia)) return { ...vazio, semLive: true };
  return { ...vazio, nome: titular };
}

/** Quem aparece no dia (para o resumo do mês): uma pessoa, ou várias se o dia foi dividido. */
export function pessoasDoDia(escala: EscalaLives, dataIso: string): { nome: string; reserva: boolean; parcial: boolean }[] {
  const dia = String(dataIso || "").slice(0, 10);
  const turnos = escala.turnos[dia];
  if (turnos && turnos.length) {
    const titular = titularDoMes(escala.titulares, mesDaData(dia))?.nome || "";
    return Array.from(new Set(turnos.map((t) => t.vendedor))).map((nome) => ({ nome, reserva: nome !== titular, parcial: true }));
  }
  const v = vendedorDoDia(escala, dia);
  return v.nome ? [{ nome: v.nome, reserva: v.reserva, parcial: false }] : [];
}

/** Dias do mês (AAAA-MM-DD), em ordem. */
export function diasDoMes(mes: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(mes)) return [];
  const [a, m] = mes.split("-").map(Number);
  const total = new Date(a, m, 0).getDate();
  return Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`);
}

/** Dia da semana (0 = domingo) de uma data AAAA-MM-DD. */
export const diaDaSemana = (iso: string) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)).getDay();

/** Nome já existe na lista (sem diferenciar maiúsculas e acentos)? */
const base = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
export const nomeJaExiste = (lista: string[], nome: string) => lista.some((n) => base(n) === base(nome));
