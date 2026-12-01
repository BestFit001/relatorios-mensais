// Custo e ROI de Ads das lives, registrados por mês (tabela metricas_lives, coluna mes = AAAA-MM).
// Linhas sem mês são da planilha antiga (valiam para a base inteira): só contam quando nenhum mês foi registrado.

export interface MetricaLive { mes: string | null; custoTotal: number; roiMedio: number }
export interface CustoLivesPeriodo { tem: boolean; custo: number; roi: number; /** só existe planilha antiga, sem mês */ soSemMes: boolean }

const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/**
 * Custo/ROI para um mês (AAAA-MM) ou, com `mes` vazio, para todos os meses somados (ROI = média dos meses).
 * `aceitarSemMes`: usa a planilha antiga como se fosse do mês pedido (só enquanto nenhum mês foi registrado).
 */
export function metricaDoMes(linhas: MetricaLive[], mes: string, aceitarSemMes = false): CustoLivesPeriodo {
  const mensais = linhas.filter((l) => l.mes);
  const antigas = linhas.filter((l) => !l.mes);
  const nenhum: CustoLivesPeriodo = { tem: false, custo: 0, roi: 0, soSemMes: mensais.length === 0 && antigas.length > 0 };
  const daAntiga = (): CustoLivesPeriodo => ({ tem: true, custo: antigas.reduce((a, l) => a + l.custoTotal, 0), roi: antigas[0]?.roiMedio || 0, soSemMes: true });
  if (mes) {
    const r = mensais.find((l) => l.mes === mes);
    if (r) return { tem: true, custo: r.custoTotal, roi: r.roiMedio, soSemMes: false };
    return aceitarSemMes && mensais.length === 0 && antigas.length > 0 ? daAntiga() : nenhum;
  }
  if (mensais.length) return { tem: true, custo: mensais.reduce((a, l) => a + l.custoTotal, 0), roi: media(mensais.map((l) => l.roiMedio).filter((x) => x > 0)), soSemMes: false };
  return antigas.length ? daAntiga() : nenhum;
}

/** Linhas cruas do banco (custo_total, roi_medio, mes) -> MetricaLive. */
export const metricasDoBanco = (rows: any[] | null | undefined): MetricaLive[] =>
  (rows || []).map((m) => ({ mes: m.mes ? String(m.mes) : null, custoTotal: Number(m.custo_total) || 0, roiMedio: Number(m.roi_medio) || 0 }));
