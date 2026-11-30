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
}

export const ESCALA_VAZIA: EscalaLives = { vendedores: [], titulares: {}, dias: {} };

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
}

/** Sábado ou domingo? */
export const ehFimDeSemana = (iso: string) => /^\d{4}-\d{2}-\d{2}/.test(iso) && [0, 6].includes(diaDaSemana(iso.slice(0, 10)));

/**
 * Quem faz a live do dia.
 *   • Dia com registro: "sem live" ou a pessoa escolhida (reserva se não for o titular do mês).
 *   • Dia útil sem registro: o titular do mês.
 *   • Sábado/domingo sem registro: sem live (lives de fim de semana são atípicas; só valem as marcadas).
 */
export function vendedorDoDia(escala: EscalaLives, dataIso: string): DiaEscala {
  const dia = String(dataIso || "").slice(0, 10);
  const vazio: DiaEscala = { nome: "", semLive: false, reserva: false, marcado: false };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return vazio;
  const titular = titularDoMes(escala.titulares, mesDaData(dia))?.nome || "";
  const registro = escala.dias[dia];
  if (registro === SEM_LIVE) return { nome: "", semLive: true, reserva: false, marcado: true };
  if (registro) return { nome: registro, semLive: false, reserva: registro !== titular, marcado: true };
  if (ehFimDeSemana(dia)) return { nome: "", semLive: true, reserva: false, marcado: false };
  return { ...vazio, nome: titular };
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
