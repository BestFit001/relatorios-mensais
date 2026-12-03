// "KPI gestor": variável de coordenador/gestor de e-commerce (planilha "KPIs E-C ALVARO2", assumido pelo Felipe em setembro de 2026).
// Indicadores da empresa toda (só e-commerce): Receita 50%, ROAS 25% e Margem líquida total 25%, com redutor pelo SLA de envio.
// O variável do ano é de 2 salários, repartido em 12 meses; a meta só vale a partir do dia em que a pessoa assumiu a função.
import { diasNoMes, escolherFaixa, foraDoKpi, mesesDoCiclo, type DadosMes, type KpiConfig, type LinhaKpi } from "./kpi";

export const CAMPO_KPI_GESTOR = "kpi_gestor_config";

export interface KpiGestorCfg {
  /** dia em que assumiu a função (AAAA-MM-DD): antes disso não há KPI; no mês do início o variável é proporcional aos dias */
  inicio: string;
  /** último mês do ciclo (AAAA-MM); o primeiro é janeiro do ano do início */
  fim: string;
  /** salário bruto mensal (a planilha do Álvaro usa 5.500; o do Felipe precisa ser informado) */
  salario: number | null;
  /** quantos salários o variável paga, no máximo, no ano (planilha = 2). Variável de cada mês = salário × nº ÷ 12 */
  salarios: number;
  /** reajuste: salário bruto que vale a partir do mês (AAAA-MM) */
  brutoPorMes: Record<string, number>;
  /** pesos em % (somam 100) */
  pesos: { receita: number; roas: number; margem: number };
  metaRoas: number;
  /** média = média do ROAS dos canais com Ads (como nos analistas); total = retorno ÷ investimento de todos os canais */
  roasModo: "media" | "total";
  /** SLA de envio no prazo (%) de cada mês; mês sem valor = sem redutor */
  slaPorMes: Record<string, number>;
}

export const CONFIG_GESTOR_PADRAO: KpiGestorCfg = {
  inicio: "2026-09-01", fim: "2026-12", salario: null, salarios: 2, brutoPorMes: {},
  pesos: { receita: 50, roas: 25, margem: 25 }, metaRoas: 15, roasModo: "media", slaPorMes: {},
};

/** Faixas da planilha: receita e ROAS 100/95/90% da meta; margem 100/95/92%. */
export const FAIXAS_GESTOR = { receita: [1, 0.95, 0.9], roas: [1, 0.95, 0.9], margem: [1, 0.95, 0.92] };

/** Redutor do SLA (envio dentro do prazo): 98% ou mais = sem redutor; 96 a 97,99 = −20%; 94 a 95,99 = −50%; abaixo de 94 = −100%. */
export const FAIXAS_SLA: { de: number; reducao: number; rotulo: string }[] = [
  { de: 98, reducao: 0, rotulo: "98% ou mais" },
  { de: 96, reducao: 0.2, rotulo: "de 96% a 97,99%" },
  { de: 94, reducao: 0.5, rotulo: "de 94% a 95,99%" },
  { de: -Infinity, reducao: 1, rotulo: "abaixo de 94%" },
];
export const faixaSla = (pct: number) => FAIXAS_SLA.find((f) => pct + 1e-9 >= f.de)!;

const ehMes = (v: any) => /^\d{4}-\d{2}$/.test(String(v || ""));
const ehData = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const numOk = (v: any) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);

export function lerConfigGestor(bruto: any): KpiGestorCfg {
  let j: any = bruto;
  if (typeof bruto === "string") { try { j = JSON.parse(bruto); } catch { j = null; } }
  const d = CONFIG_GESTOR_PADRAO;
  if (!j || typeof j !== "object") return { ...d, brutoPorMes: {}, slaPorMes: {}, pesos: { ...d.pesos } };
  const inicio = ehData(j.inicio) ? j.inicio : d.inicio; let fim = ehMes(j.fim) ? j.fim : d.fim;
  if (fim < inicio.slice(0, 7)) fim = inicio.slice(0, 7);
  const mapa = (o: any, max = Infinity) => { const r: Record<string, number> = {}; if (o && typeof o === "object") Object.entries(o).forEach(([m, v]) => { const n = numOk(v); if (ehMes(m) && n !== null && n <= max) r[m] = n; }); return r; };
  const p = j.pesos && typeof j.pesos === "object" ? j.pesos : {};
  const pesos = { receita: numOk(p.receita) ?? d.pesos.receita, roas: numOk(p.roas) ?? d.pesos.roas, margem: numOk(p.margem) ?? d.pesos.margem };
  return {
    inicio, fim, salario: numOk(j.salario), salarios: numOk(j.salarios) ?? d.salarios, brutoPorMes: mapa(j.brutoPorMes),
    pesos, metaRoas: numOk(j.metaRoas) ?? d.metaRoas, roasModo: j.roasModo === "total" ? "total" : "media", slaPorMes: mapa(j.slaPorMes, 100),
  };
}

/** Meses do KPI gestor: de janeiro do ano do início até o último mês. */
export const mesesGestor = (c: KpiGestorCfg) => mesesDoCiclo({ inicio: `${c.inicio.slice(0, 4)}-01`, fim: c.fim });

export function brutoGestorDoMes(c: KpiGestorCfg, mes: string): number | null {
  const m = Object.keys(c.brutoPorMes).filter((k) => k <= mes).sort().pop();
  return m ? c.brutoPorMes[m] : c.salario;
}

export interface VariavelGestor {
  /** false = ele ainda não estava na função neste mês */
  valido: boolean;
  base: number; bruto: number | null; fracaoDoMes: number; inicio?: string;
  /** salário ainda não informado: os indicadores aparecem, mas os valores em R$ ficam zerados */
  semSalario: boolean;
}

/** Variável do mês = salário × nº de salários ÷ 12; no mês em que assumiu, proporcional aos dias (do dia do início ao fim do mês). */
export function variavelGestorDoMes(c: KpiGestorCfg, mes: string): VariavelGestor {
  if (mes < c.inicio.slice(0, 7)) return { valido: false, base: 0, bruto: null, fracaoDoMes: 0, inicio: c.inicio, semSalario: false };
  const bruto = brutoGestorDoMes(c, mes);
  let fracao = 1;
  if (c.inicio.slice(0, 7) === mes) { const dia = Number(c.inicio.slice(8, 10)); fracao = Math.min(1, Math.max(0, (diasNoMes(mes) - dia + 1) / diasNoMes(mes))); }
  const cheio = bruto !== null ? (bruto * c.salarios) / 12 : 0;
  return { valido: true, base: Math.round(cheio * fracao * 100) / 100, bruto, fracaoDoMes: fracao, inicio: c.inicio, semSalario: bruto === null };
}

export interface ResultadoGestor {
  linhas: LinhaKpi[]; base: number; subtotal: number; maximo: number;
  sla: { pct: number | null; reducao: number; faixa: string };
  reducaoValor: number; total: number;
}

/** Calcula um mês. `margemMeta` é a meta de margem líquida (%) do mês, a mesma definida em "Margem de cada mês". */
export function calcularKpiGestor(d: DadosMes, c: KpiGestorCfg, kcfg: Pick<KpiConfig, "canaisForaDoKpi">, base: number, margemMeta: number, mes = d.mes): ResultadoGestor {
  const canais = d.canais.filter((x) => !foraDoKpi(x.chave, kcfg));
  const pesos = { r: c.pesos.receita / 100, a: c.pesos.roas / 100, m: c.pesos.margem / 100 };
  const linhas: LinhaKpi[] = [];
  const montar = (l: Omit<LinhaKpi, "pct" | "fator" | "maximo" | "aReceber">, faixas: number[]) => {
    const { fator, pct } = escolherFaixa(l.atingido, l.meta, faixas);
    const maximo = base * l.peso;
    linhas.push({ ...l, pct, fator, maximo, aReceber: maximo * fator, semMeta: !(l.meta > 0) });
  };
  montar({ id: "receita", tipo: "receita", rotulo: "Receita total do e-commerce (Dashboard)", peso: pesos.r, formato: "moeda", meta: d.metaEmpresa, atingido: d.faturadoEmpresa }, FAIXAS_GESTOR.receita);

  const comAds = canais.filter((x) => x.adsInvest > 0);
  const roas = !comAds.length ? 0
    : c.roasModo === "total" ? comAds.reduce((s, x) => s + x.adsRetorno, 0) / comAds.reduce((s, x) => s + x.adsInvest, 0)
    : comAds.reduce((s, x) => s + x.adsRetorno / x.adsInvest, 0) / comAds.length;
  montar({ id: "roas", tipo: "roas", rotulo: c.roasModo === "total" ? "Retorno de campanhas (ROAS total)" : "Retorno de campanhas (ROAS médio dos canais)", peso: pesos.a, formato: "x", meta: c.metaRoas, atingido: roas, semDados: comAds.length === 0,
    detalhe: comAds.length ? `${comAds.length} canal(is) com Ads lançado` : "nenhum canal com Ads lançado" }, FAIXAS_GESTOR.roas);

  const bruto = canais.reduce((s, x) => s + x.brutoMargem, 0), lucro = canais.reduce((s, x) => s + x.lucroMargem, 0);
  const brutoR = canais.reduce((s, x) => s + x.brutoReal, 0), lucroR = canais.reduce((s, x) => s + x.lucroReal, 0);
  montar({ id: "margem", tipo: "margem", rotulo: "Margem líquida total (“liquidíssima”)", peso: pesos.m, formato: "pct", meta: margemMeta, atingido: bruto > 0 ? (lucro / bruto) * 100 : 0, semDados: bruto <= 0,
    atingidoSemAjuste: brutoR > 0 ? (lucroR / brutoR) * 100 : 0 }, FAIXAS_GESTOR.margem);

  const subtotal = linhas.reduce((s, l) => s + l.aReceber, 0), maximo = linhas.reduce((s, l) => s + l.maximo, 0);
  const pct = c.slaPorMes[mes] ?? null;
  const f = pct === null ? null : faixaSla(pct);
  const reducao = f ? f.reducao : 0;
  const rotuloSla = f === null ? "SLA não informado: sem redutor" : reducao <= 0 ? "Sem redutor" : `Redutor de ${Math.round(reducao * 100)}% no total`;
  return { linhas, base, subtotal, maximo, sla: { pct, reducao, faixa: rotuloSla }, reducaoValor: subtotal * reducao, total: subtotal * (1 - reducao) };
}

export interface MesGestor { mes: string; v: VariavelGestor; r: ResultadoGestor | null }
export interface PeriodoGestor { meses: MesGestor[]; total: number; maximo: number }

/** Todos os meses do ciclo; o acumulado soma só os meses em que já estava na função e que já começaram (`ate` = mês limite, inclusive). */
export function calcularKpiGestorPeriodo(dados: DadosMes[], c: KpiGestorCfg, kcfg: Pick<KpiConfig, "canaisForaDoKpi">, margemDoMes: (mes: string) => number, ate: string): PeriodoGestor {
  const meses = dados.map((d) => {
    const v = variavelGestorDoMes(c, d.mes);
    return { mes: d.mes, v, r: v.valido ? calcularKpiGestor(d, c, kcfg, v.base, margemDoMes(d.mes)) : null };
  });
  const conta = meses.filter((m) => m.r && m.mes <= ate);
  return { meses, total: conta.reduce((s, m) => s + m.r!.total, 0), maximo: conta.reduce((s, m) => s + m.r!.maximo, 0) };
}
