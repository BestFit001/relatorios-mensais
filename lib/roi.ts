// ROI de anúncios: valor bruto ÷ investimento (ex.: 15.900,48 ÷ 793,50 = 20,04). Aparece como "20,04%" em todas as telas.
// Uma só definição para o app inteiro; sem investimento não há ROI (null).
export const calcularRoi = (bruto: number, investimento: number): number | null => (investimento > 0 ? (Number(bruto) || 0) / investimento : null);

/** "20,04%" (duas casas). Vazio/NaN viram "—". */
export const formatarRoi = (v: number | null | undefined): string =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

/** Com ROI abaixo de 1 o valor bruto nem cobre o investimento. */
export const roiCobreInvestimento = (v: number | null | undefined): boolean => v !== null && v !== undefined && v >= 1;
