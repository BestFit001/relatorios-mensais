// Quanto do faturamento bruto veio de ADS: por canal e por produto (SKU pai ou SKU).
// Cruza o Dashboard de vendas (faturamento do período e dos canais escolhidos) com os lançamentos de ADS (ads_campanhas_lancamentos:
// uma linha por anúncio e mês, com SKU, investimento e retorno bruto = venda atribuída ao anúncio). Só funções puras, para poder testar.
//  - ADS é lançado por mês. Fora do mês fechado entra proporcional aos dias do período (mesma regra do Ranking). No mês em andamento,
//    se o período começa no dia 1 e vai até hoje, entra inteiro (o lançado até agora já é "o mês até hoje").
//  - "Com ADS" nunca passa do faturamento da linha (canal, produto ou SKU): quando o valor informado pela plataforma é maior, vale o faturamento.
//  - Venda via ADS de um SKU que não aparece nas vendas do período não tem a que produto ser atribuída: fica de fora dos produtos e é informada à parte.
import { normalizarSkuLinha, normalizarTextoLinha } from "./vendasLinhas";
import { paiDoSku } from "./skuPai";
import { isoDoMesRef, mesesDoPeriodo } from "./resumoCanais";
import type { ItemRanking, Periodo } from "./acompanhamento";

export interface ItemComAds extends ItemRanking {
  /** venda atribuída a ADS (já limitada ao faturamento) */
  ads: number;
  semAds: number;
  /** ads ÷ faturamento (0 a 100) */
  pctAds: number;
  investimento: number;
  /** retorno informado ÷ investimento; null sem investimento */
  roas: number | null;
}
export interface CanalComAds { canal: string; faturamento: number; unidades: number; ads: number; semAds: number; pctAds: number; investimento: number; roas: number | null; limitado: boolean }
export interface ResumoAds {
  /** false = não há lançamento de ADS nenhum nos meses e canais escolhidos */
  temAds: boolean;
  faturamento: number; ads: number; semAds: number; pctAds: number; investimento: number; roas: number | null;
  canais: CanalComAds[];
  produtos: ItemComAds[];
  skus: ItemComAds[];
  /** meses (AAAA-MM) do período que tocam vendas mas não têm lançamento de ADS nos canais escolhidos: o % pode estar subestimado */
  mesesSemAds: string[];
  /** algum mês entrou proporcional aos dias */
  proporcional: boolean;
  /** venda via ADS de SKUs sem venda no período/canais (não aparece em nenhum produto) */
  adsSemProduto: number;
  /** canais em que o ADS informado passou do faturamento e foi limitado */
  canaisLimitados: string[];
}

export interface EntradaAds {
  periodo: Periodo;
  /** um canal (nome) ou "TODOS" */
  canal: string;
  canaisPermitidos: string[] | null;
  paiManual?: Map<string, string> | null;
  /** hoje (AAAA-MM-DD, horário de Brasília) */
  hoje: string;
}
/** O que o Dashboard de vendas já calculou (analisarDashboard). */
export interface DashboardParaAds {
  faturamentoTotal: number;
  canais: { canal: string; unidades: number; faturamento: number }[];
  produtosTodos: ItemRanking[];
  skusTodos: ItemRanking[];
  porDia: { data: string }[];
}

const num = (v: any) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

export function analisarAdsNoFaturamento(d: DashboardParaAds, e: EntradaAds, lancamentos: any[]): ResumoAds {
  const vazio: ResumoAds = { temAds: false, faturamento: d.faturamentoTotal, ads: 0, semAds: d.faturamentoTotal, pctAds: 0, investimento: 0, roas: null, canais: [], produtos: [], skus: [], mesesSemAds: [], proporcional: false, adsSemProduto: 0, canaisLimitados: [] };
  if (!d.porDia.length) return vazio;

  // período efetivo (em "todo o histórico" começa na primeira venda)
  const inicio = e.periodo.inicio === "0000-01-01" ? d.porDia[0].data : e.periodo.inicio;
  const fim = e.periodo.fim;
  const mesAtual = e.hoje.slice(0, 7);
  const meses = mesesDoPeriodo({ inicio, fim });
  const peso = new Map<string, number>();
  let proporcional = false;
  for (const m of meses) {
    if (m.dias <= 0) continue;
    let w = m.dias / m.total;
    if (m.iso === mesAtual && inicio <= `${m.iso}-01` && fim >= e.hoje) w = 1;
    if (w < 0.999) proporcional = true;
    peso.set(m.iso, Math.min(1, w));
  }

  const permitidos = e.canaisPermitidos ? new Set(e.canaisPermitidos.map(normalizarTextoLinha)) : null;
  const canalOk = (c: any) => { const n = normalizarTextoLinha(c); if (permitidos && !permitidos.has(n)) return false; return e.canal === "TODOS" || normalizarTextoLinha(e.canal) === n; };

  type Soma = { retorno: number; invest: number };
  const porCanal = new Map<string, Soma>(), porPai = new Map<string, Soma>(), porSku = new Map<string, Soma>();
  const mesesComAds = new Set<string>();
  const somar = (m: Map<string, Soma>, k: string, retorno: number, invest: number) => { const x = m.get(k) || { retorno: 0, invest: 0 }; x.retorno += retorno; x.invest += invest; m.set(k, x); };
  let temAds = false;
  for (const r of lancamentos || []) {
    const iso = isoDoMesRef(r.mes_referencia); const w = peso.get(iso) || 0;
    if (!w || !canalOk(r.canal)) continue;
    const retorno = num(r.retorno_bruto) * w, invest = num(r.investimento) * w;
    if (!(retorno > 0 || invest > 0)) continue;
    temAds = true; mesesComAds.add(iso);
    somar(porCanal, normalizarTextoLinha(r.canal), retorno, invest);
    const sku = normalizarSkuLinha(r.sku);
    if (sku) { somar(porSku, sku, retorno, invest); somar(porPai, paiDoSku(sku, e.paiManual) || sku, retorno, invest); }
  }
  if (!temAds) return { ...vazio, proporcional, mesesSemAds: [...peso.keys()].sort() };

  const comAds = (fat: number, soma?: Soma) => {
    const retorno = soma?.retorno ?? 0, invest = soma?.invest ?? 0;
    const ads = Math.min(retorno, Math.max(0, fat));
    return { ads, semAds: Math.max(0, fat - ads), pctAds: fat > 0 ? (ads / fat) * 100 : 0, investimento: invest, roas: invest > 0 ? retorno / invest : null, limitado: retorno > fat + 0.005 };
  };

  const canais: CanalComAds[] = d.canais.map((c) => ({ canal: c.canal, faturamento: c.faturamento, unidades: c.unidades, ...comAds(c.faturamento, porCanal.get(normalizarTextoLinha(c.canal))) }));
  const ads = canais.reduce((s, c) => s + c.ads, 0), investimento = canais.reduce((s, c) => s + c.investimento, 0);
  const retornoCanais = d.canais.reduce((s, c) => s + (porCanal.get(normalizarTextoLinha(c.canal))?.retorno ?? 0), 0);

  const item = (i: ItemRanking, soma?: Soma): ItemComAds => { const { limitado, ...x } = comAds(i.faturamento, soma); return { ...i, ...x }; };
  const produtos = d.produtosTodos.map((i) => item(i, porPai.get(i.chave)));
  const skus = d.skusTodos.map((i) => item(i, porSku.get(i.chave)));
  const paisVendidos = new Set(d.produtosTodos.map((i) => i.chave));
  let adsSemProduto = 0;
  porPai.forEach((s, k) => { if (!paisVendidos.has(k)) adsSemProduto += s.retorno; });

  return {
    temAds: true, faturamento: d.faturamentoTotal, ads, semAds: Math.max(0, d.faturamentoTotal - ads), pctAds: d.faturamentoTotal > 0 ? (ads / d.faturamentoTotal) * 100 : 0,
    investimento, roas: investimento > 0 ? retornoCanais / investimento : null,
    canais, produtos, skus,
    mesesSemAds: [...peso.keys()].filter((m) => !mesesComAds.has(m)).sort(),
    proporcional, adsSemProduto, canaisLimitados: canais.filter((c) => c.limitado).map((c) => c.canal),
  };
}
