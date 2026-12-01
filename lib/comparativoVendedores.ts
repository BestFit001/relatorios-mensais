// Comparativo de performance entre os vendedores das lives (aba oculta, só admins).
// Cada venda já chega com o vendedor da escala (dia e horário); aqui só somamos e comparamos.
import { pessoasDoDia, diasDoMes, type EscalaLives } from "./escalaLives";

export interface ItemComparativo {
  vendedor: string;
  dataIso: string;
  valorPago: number;
  comissaoVendedora: number;
  liquidez: number;
}

export interface DesempenhoVendedor {
  vendedor: string;
  vendas: number;
  valor: number;
  ticketMedio: number;
  comissao: number;
  liquidez: number;
  /** liquidez sobre o valor vendido (%) */
  margem: number;
  /** dias em que teve ao menos uma venda */
  diasComVenda: number;
  /** dias do mês (até hoje) em que estava escalado, mesmo parcialmente; null se o período não é um mês */
  diasEscalados: number | null;
  valorPorDia: number | null;
  vendasPorDia: number | null;
}

export const SEM_VENDEDOR_CMP = "__sem_vendedor__";

/** `mes` (AAAA-MM) liga o cálculo por dia escalado; `hoje` (AAAA-MM-DD) evita contar dias que ainda não aconteceram. */
export function compararVendedores(itens: ItemComparativo[], escala: EscalaLives, mes: string, hoje: string): DesempenhoVendedor[] {
  const m = new Map<string, { vendas: number; valor: number; comissao: number; liquidez: number; dias: Set<string> }>();
  itens.forEach((i) => {
    const k = i.vendedor || SEM_VENDEDOR_CMP;
    const c = m.get(k) || { vendas: 0, valor: 0, comissao: 0, liquidez: 0, dias: new Set<string>() };
    c.vendas += 1; c.valor += i.valorPago; c.comissao += i.comissaoVendedora; c.liquidez += i.liquidez;
    if (i.dataIso) c.dias.add(i.dataIso.slice(0, 10));
    m.set(k, c);
  });
  // quem estava escalado em cada dia do mês (só os dias que já passaram)
  const escalados = new Map<string, number>();
  if (/^\d{4}-\d{2}$/.test(mes)) {
    diasDoMes(mes).filter((d) => d <= hoje).forEach((d) => pessoasDoDia(escala, d).forEach((p) => escalados.set(p.nome, (escalados.get(p.nome) || 0) + 1)));
    escalados.forEach((_, nome) => { if (!m.has(nome)) m.set(nome, { vendas: 0, valor: 0, comissao: 0, liquidez: 0, dias: new Set() }); });
  }
  const temMes = /^\d{4}-\d{2}$/.test(mes);
  return Array.from(m.entries()).map(([vendedor, c]): DesempenhoVendedor => {
    const diasEscalados = temMes && vendedor !== SEM_VENDEDOR_CMP ? escalados.get(vendedor) || 0 : null;
    return {
      vendedor, vendas: c.vendas, valor: c.valor, ticketMedio: c.vendas ? c.valor / c.vendas : 0, comissao: c.comissao, liquidez: c.liquidez,
      margem: c.valor ? (c.liquidez / c.valor) * 100 : 0, diasComVenda: c.dias.size, diasEscalados,
      valorPorDia: diasEscalados ? c.valor / diasEscalados : null, vendasPorDia: diasEscalados ? c.vendas / diasEscalados : null,
    };
  }).sort((a, b) => (a.vendedor === SEM_VENDEDOR_CMP ? 1 : b.vendedor === SEM_VENDEDOR_CMP ? -1 : b.valor - a.valor));
}
