// "KPI antigo": o variável de janeiro a agosto de 2026 do Felipe, quando ele ainda era analista (planilha "KPI E-C").
// Mesma lógica dos analistas (pesos, faixas, redutor de cancelamento, ROAS médio dos canais com Ads), com três diferenças da planilha:
// os canais são os dele (ML 1, ML 2, Shopee e Centauro), o variável máximo do ano é de 2 salários (3.500 × 2 = 7.000), repartido em 12 meses como no KPI novo (que é de 1 salário)
// e a meta de margem pode ser diferente por canal e por mês. Os números (receita, margem, Ads, cancelamentos) vêm do app.
import { mesesDoCiclo, somarMeses, calcularKpiAnalista, type DadosMes, type KpiConfig, type ResultadoKpi } from "./kpi";

export const CAMPO_KPI_ANTIGO = "kpi_antigo_config";

export interface KpiAntigoCfg {
  /** primeiro e último mês do ciclo antigo (AAAA-MM) */
  inicio: string; fim: string;
  /** canais (chaves normalizadas) que entram no KPI dele */
  canais: string[];
  /** salário bruto mensal e quantos salários o variável paga, no máximo, no ano (antigo = 2; o KPI novo é 1). Variável de cada mês = salário × nº de salários ÷ 12 */
  salario: number; salarios: number;
  /** valor máximo de um mês específico, quando for diferente de salário × salários ÷ 12 */
  basePorMes: Record<string, number>;
  /** meta de margem (%) por mês e por canal; o que não estiver aqui usa a meta do mês definida em "Margem de cada mês" */
  margemCanal: Record<string, Record<string, number>>;
}

export const CANAIS_PLANILHA_ANTIGA = ["mercado livre 1", "mercado livre 2", "shopee", "centauro"];

/** Metas de margem que estão na planilha antiga (usadas só como referência/atalho na configuração). */
export const MARGEM_PLANILHA_ANTIGA: Record<string, Record<string, number>> = {
  "2026-01": { "mercado livre 1": 14.46, "mercado livre 2": 10.15, shopee: 12.36, centauro: 19.8 },
  "2026-02": { "mercado livre 1": 15.1, "mercado livre 2": 15.59, shopee: 10, centauro: 15.93 },
  "2026-03": { "mercado livre 1": 13.44, "mercado livre 2": 14.99, shopee: 10, centauro: 15.72 },
  "2026-04": { "mercado livre 1": 11.79, "mercado livre 2": 13.89, shopee: 10.44, centauro: 16.18 },
  "2026-05": { "mercado livre 1": 10, "mercado livre 2": 15.84, shopee: 14.25, centauro: 10.94 },
  "2026-06": { "mercado livre 1": 15, "mercado livre 2": 15, shopee: 15, centauro: 15 },
  "2026-07": { "mercado livre 1": 15, "mercado livre 2": 15, shopee: 15, centauro: 15 },
};

export const CONFIG_ANTIGO_PADRAO: KpiAntigoCfg = {
  inicio: "2026-01", fim: "2026-08", canais: CANAIS_PLANILHA_ANTIGA, salario: 3500, salarios: 2, basePorMes: {}, margemCanal: {},
};

const ehMes = (v: any) => /^\d{4}-\d{2}$/.test(String(v || ""));
const numOk = (v: any) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);

export function lerConfigAntigo(bruto: any): KpiAntigoCfg {
  let j: any = bruto;
  if (typeof bruto === "string") { try { j = JSON.parse(bruto); } catch { j = null; } }
  const d = CONFIG_ANTIGO_PADRAO;
  if (!j || typeof j !== "object") return { ...d, basePorMes: {}, margemCanal: {} };
  const inicio = ehMes(j.inicio) ? j.inicio : d.inicio; let fim = ehMes(j.fim) ? j.fim : d.fim;
  if (fim < inicio) fim = inicio;
  const basePorMes: Record<string, number> = {};
  if (j.basePorMes && typeof j.basePorMes === "object") Object.entries(j.basePorMes).forEach(([m, v]) => { const n = numOk(v); if (ehMes(m) && n !== null) basePorMes[m] = n; });
  const margemCanal: Record<string, Record<string, number>> = {};
  if (j.margemCanal && typeof j.margemCanal === "object") Object.entries(j.margemCanal).forEach(([m, o]) => {
    if (!ehMes(m) || !o || typeof o !== "object") return;
    Object.entries(o as any).forEach(([k, v]) => { const n = numOk(v); if (n !== null && n <= 100) (margemCanal[m] ||= {})[k] = n; });
  });
  return {
    inicio, fim,
    canais: Array.isArray(j.canais) && j.canais.length ? j.canais.map(String) : d.canais,
    salario: numOk(j.salario) ?? d.salario, salarios: numOk(j.salarios) ?? d.salarios, basePorMes, margemCanal,
  };
}

export const mesesAntigo = (c: KpiAntigoCfg) => mesesDoCiclo({ inicio: c.inicio, fim: c.fim });
/** Variável máximo do ano (salário × nº de salários). */
export const variavelAnoAntigo = (c: Pick<KpiAntigoCfg, "salario" | "salarios">) => Math.round(c.salario * c.salarios * 100) / 100;
/** Variável máximo de um mês: o valor próprio do mês ou o do ano ÷ 12. */
export const baseAntigo = (c: KpiAntigoCfg, mes: string) => c.basePorMes[mes] ?? Math.round((variavelAnoAntigo(c) / 12) * 100) / 100;

/** Troca a meta de margem de cada canal pela definida para ele naquele mês (o que não foi definido mantém a meta do mês). */
export function aplicarMargensAntigo(d: DadosMes, c: KpiAntigoCfg): DadosMes {
  const por = c.margemCanal[d.mes];
  if (!por) return d;
  return { ...d, canais: d.canais.map((x) => (por[x.chave] !== undefined ? { ...x, margemMeta: por[x.chave] } : x)) };
}

export interface MesAntigo { mes: string; base: number; r: ResultadoKpi }
export interface ResultadoAntigo { meses: MesAntigo[]; total: number; maximo: number }

/** Resultado de cada mês e acumulado (soma dos meses). `dados` são os números do app de cada mês do ciclo. */
export function calcularKpiAntigo(dados: DadosMes[], c: KpiAntigoCfg, cfg: KpiConfig): ResultadoAntigo {
  const meses = dados.map((d) => {
    const base = baseAntigo(c, d.mes);
    return { mes: d.mes, base, r: calcularKpiAnalista(somarMeses([aplicarMargensAntigo(d, c)]), c.canais, base, cfg) };
  });
  return { meses, total: meses.reduce((s, m) => s + m.r.total, 0), maximo: meses.reduce((s, m) => s + m.r.maximo, 0) };
}
