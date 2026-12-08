// Padrão de mercado para anúncios (mesma conta em todas as telas):
//  ROAS = faturamento gerado ÷ investimento, em "x". Ex.: 15.900,48 ÷ 793,50 = 20,04x.
//  ROI  = (retorno − investimento) ÷ investimento × 100, em %. O "retorno" é o faturamento gerado pelos anúncios. Ex.: (14.422,96 − 925,51) ÷ 925,51 = 1.458,4%.
// Sem investimento não há razão (null).
export const calcularRoas = (retorno: number, investimento: number): number | null => (investimento > 0 ? (Number(retorno) || 0) / investimento : null);
export const calcularRoi = (retorno: number, investimento: number): number | null => (investimento > 0 ? (((Number(retorno) || 0) - investimento) / investimento) * 100 : null);

const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
/** "20,04x" */
export const formatarRoas = (v: number | null | undefined): string => (ok(v) ? `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x` : "—");
/** "1.458,4%" (negativo com "-") */
export const formatarRoi = (v: number | null | undefined): string => (ok(v) ? `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—");
