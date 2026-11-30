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

/** Quem faz a live do dia: a exceção do dia, senão o titular do mês, senão vazio. */
export function vendedorDoDia(escala: EscalaLives, dataIso: string): { nome: string; excecao: boolean } {
  const dia = String(dataIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return { nome: "", excecao: false };
  if (escala.dias[dia]) return { nome: escala.dias[dia], excecao: true };
  return { nome: titularDoMes(escala.titulares, mesDaData(dia))?.nome || "", excecao: false };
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
