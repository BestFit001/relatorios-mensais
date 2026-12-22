// Custo de Ads das lives, registrados por mês (tabela metricas_lives, coluna mes = AAAA-MM).
// Linhas sem mês são da planilha antiga (valiam para a base inteira): só contam quando nenhum mês foi registrado.

export interface MetricaLive { mes: string | null; custoTotal: number }
export interface CustoLivesPeriodo { tem: boolean; custo: number; /** só existe planilha antiga, sem mês */ soSemMes: boolean }

/**
 * Custo para um mês (AAAA-MM) ou, com `mes` vazio, para todos os meses somados. O ROI não é guardado: a tela calcula com vendas e liquidez reais.
 * `aceitarSemMes`: usa a planilha antiga como se fosse do mês pedido (só enquanto nenhum mês foi registrado).
 */
export function metricaDoMes(linhas: MetricaLive[], mes: string, aceitarSemMes = false): CustoLivesPeriodo {
  const mensais = linhas.filter((l) => l.mes);
  const antigas = linhas.filter((l) => !l.mes);
  const nenhum: CustoLivesPeriodo = { tem: false, custo: 0, soSemMes: mensais.length === 0 && antigas.length > 0 };
  const daAntiga = (): CustoLivesPeriodo => ({ tem: true, custo: antigas.reduce((a, l) => a + l.custoTotal, 0), soSemMes: true });
  if (mes) {
    const r = mensais.find((l) => l.mes === mes);
    if (r) return { tem: true, custo: r.custoTotal, soSemMes: false };
    return aceitarSemMes && mensais.length === 0 && antigas.length > 0 ? daAntiga() : nenhum;
  }
  if (mensais.length) return { tem: true, custo: mensais.reduce((a, l) => a + l.custoTotal, 0), soSemMes: false };
  return antigas.length ? daAntiga() : nenhum;
}

/** Linhas cruas do banco (custo_total, mes) -> MetricaLive. */
export const metricasDoBanco = (rows: any[] | null | undefined): MetricaLive[] =>
  (rows || []).map((m) => ({ mes: m.mes ? String(m.mes) : null, custoTotal: Number(m.custo_total) || 0 }));
