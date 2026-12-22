// Padrão de mercado para anúncios:
//  ROAS = receita bruta ÷ investimento (em "x": quantos reais vendidos para cada R$ 1 investido). Ex.: 15.900,48 ÷ 793,50 = 20,04x.
//  ROI  = (lucro − investimento) ÷ investimento, em %. Nas telas o "lucro após anúncio" (margem líquida/liquidez) já vem com o anúncio descontado,
//         então ROI = lucro após anúncio ÷ investimento × 100: quanto sobrou de lucro para cada R$ 1 investido.
// Sem investimento não há razão (null).
export const calcularRoas = (receita: number, investimento: number): number | null => (investimento > 0 ? (Number(receita) || 0) / investimento : null);
export const calcularRoi = (lucroAposAds: number, investimento: number): number | null => (investimento > 0 ? ((Number(lucroAposAds) || 0) / investimento) * 100 : null);

/** ROAS de um conjunto (canais, campanhas, meses): retorno TOTAL ÷ investimento TOTAL. Nunca a média dos ROAS de cada item:
 *  um item com investimento minúsculo (R$ 0,01 que "gerou" R$ 300) teria ROAS enorme e distorceria a média. Só entram itens com investimento. */
export const calcularRoasTotal = (itens: { retorno: number; investimento: number }[]): number | null => {
  const com = itens.filter((i) => (Number(i.investimento) || 0) > 0);
  return calcularRoas(com.reduce((s, i) => s + (Number(i.retorno) || 0), 0), com.reduce((s, i) => s + (Number(i.investimento) || 0), 0));
};

const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
/** "20,04x" */
export const formatarRoas = (v: number | null | undefined): string => (ok(v) ? `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x` : "—");
/** "150,0%" (negativo com "-") */
export const formatarRoi = (v: number | null | undefined): string => (ok(v) ? `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—");
