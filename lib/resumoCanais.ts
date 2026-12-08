// Resumo por canal para a tela inicial. ESPELHA o cálculo de app/dashboard/page.tsx (channelAnalytics, filtros "TODOS"),
// para que faturamento, meta e % líquido da tela inicial sejam os mesmos números do Dashboard.
// Se a regra do Dashboard mudar, ajuste aqui também.

import { canaisOcultosNoDashboard } from "./canaisVisiveis";
import { avaliarFormulaPorUnidade as avaliarFormulaRepasse } from "./formulaRepasse";
import { DESCONTAR_FRETE_ADS_NO_LUCRO, mesDoEnvio } from "./regrasLucro";

export type BancoDash = Record<string, any[]>;

export interface ResumoCanal {
  canal: string;
  responsavel: string;
  metaValor: number;
  /** meta cadastrada exatamente para o mês pedido (0 se não houver); ao contrário de metaValor, não cai na meta de outro mês */
  metaMes: number;
  faturadoBruto: number;
  faturadoComRedutor: number;
  lucroLiquidoReal: number;
  progressoMetaPct: number;
  margemBrutaPct: number;
  /** lucro bruto do canal: faturamento líquido − CMV + cupom (lojas físicas: repasse); base da margem bruta */
  lucroBruto: number;
  margemLiquidaPct: number;
  projecaoFaturamento: number;
  repasseLiquidoTotal: number;
  isCurrentMonth: boolean;
  isFisico: boolean;
  logoUrl: string | null;
  /** pedidos distintos faturados no mês (linhas sem número de pedido, como as das lojas físicas, contam uma a uma) */
  pedidos: number;
  unidades: number;
  /** pedidos do mês com frete Flex lançado (aba de pedidos PLP); Full/Coleta não são registrados no banco */
  pedidosFlex: number;
  /** faturamento bruto ÷ pedidos */
  ticketMedio: number;
  /** investimento em Ads do canal no mês (aba Adsense) */
  adsGasto: number;
  devolucoesValor: number;
  canceladosValor: number;
  topProdutos: { sku: string; produto: string; qtd: number; faturamento: number }[];
}

export const TABELAS_RESUMO = [
  "vendas_canais", "faturados", "tarifas_site", "tabela_custos_skus", "config_regras_canais",
  "config_regras_tiny", "tb_metas", "devolucoes", "cancelados", "ads_faturamento_canal", "plp_pedidos",
] as const;

const MESES_MAP: Record<string, string> = {
  "01": "janeiro", "02": "fevereiro", "03": "março", "04": "abril", "05": "maio", "06": "junho",
  "07": "julho", "08": "agosto", "09": "setembro", "10": "outubro", "11": "novembro", "12": "dezembro",
};

const normalizarTexto = (v: any) =>
  String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

const canonizarCanal = (nomeCanal: any, oficiais: string[]) => {
  const limpo = String(nomeCanal || "").trim();
  const norm = normalizarTexto(limpo);
  if (norm.includes("magalu") || norm.includes("magazine luiza")) {
    const match = oficiais.find((c) => normalizarTexto(c).includes("magalu") || normalizarTexto(c).includes("magazine luiza"));
    if (match) return match;
  }
  const oficial = oficiais.find((c) => normalizarTexto(c) === norm);
  return oficial || limpo;
};

const normalizarSku = (v: any) => {
  if (v === null || v === undefined) return "";
  let s = String(v).trim().replace(/^['"]/, "").replace(/['"]$/, "").trim();
  if (s.endsWith(".0")) s = s.substring(0, s.length - 2);
  return s.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
};

const normalizarPedido = (v: any) => String(v ?? "").trim().replace(/\.0$/, "").replace(/\s+/g, "").toLowerCase();

const isChannelFisico = (canalName: string) => {
  const nome = normalizarTexto(canalName);
  return nome.includes("clube") || nome.includes("loja") || nome.includes("paineiras") || nome.includes("hebraica");
};

export const parseCurrency = (val: any): number => {
  if (val === undefined || val === null || val === "") return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  let s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{2}\/\d{2}\/\d{4}/.test(s)) return 0;
  s = s.replace(/[^\d.,-]/g, "");
  if (!s) return 0;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma && !hasDot) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (hasDot && !hasComma) {
    const parts = s.split(".");
    if (parts.length > 2) s = s.replace(/\./g, "");
  }
  const num = parseFloat(s);
  return isNaN(num) ? 0 : num;
};


/** Intervalo de datas (AAAA-MM-DD, inclusive nas duas pontas) para calcular um período que não é um mês fechado. */
export interface PeriodoDatas { inicio: string; fim: string }

/** Data em qualquer formato comum (AAAA-MM-DD..., DD/MM/AAAA) -> "AAAA-MM-DD"; vazio se não for data. */
export function dataISO(v: any): string {
  const t = String(v ?? "").trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}` : "";
}

/** Mês de referência ("2026-11", "11/2026", "novembro de 2026", ou texto que contenha um deles) -> "2026-11"; vazio se não achar. */
/** Investimento lançado no Adsense (ads_campanhas_lancamentos: manual, planilhas e ML), somado por canal e mês. Chave: `${chaveCanal}|AAAA-MM`. */
export function somarLancamentosAds(rows: any[], chaveCanal: (canal: any) => string): Map<string, number> {
  const m = new Map<string, number>();
  (rows || []).forEach((l: any) => {
    const iso = isoDoMesRef(l.mes_referencia); const v = Number(l.investimento) || 0;
    if (!iso || !(v > 0)) return;
    const k = `${chaveCanal(l.canal)}|${iso}`; m.set(k, (m.get(k) || 0) + v);
  });
  return m;
}

export function isoDoMesRef(v: any): string {
  const t = String(v ?? "").trim().toLowerCase();
  let m = t.match(/(\d{4})-(\d{2})/); if (m) return `${m[1]}-${m[2]}`;
  m = t.match(/(\d{2})\/(\d{4})/); if (m) return `${m[2]}-${m[1]}`;
  m = t.match(/([a-zçã]+) de (\d{4})/);
  if (m) { const n = Object.entries(MESES_MAP).find(([, nome]) => nome === m![1]); if (n) return `${m[2]}-${n[0]}`; }
  return "";
}

const ultimoDiaDoMes = (iso: string) => { const [a, m] = iso.split("-").map(Number); return new Date(a, m, 0).getDate(); };

/** Meses que o período toca, com quantos dias do mês cabem nele (para ratear Ads e metas, que são mensais). */
export function mesesDoPeriodo(p: PeriodoDatas): { iso: string; dias: number; total: number }[] {
  const out: { iso: string; dias: number; total: number }[] = [];
  let [a, m] = p.inicio.split("-").map(Number);
  const [fa, fm] = p.fim.split("-").map(Number);
  while (a < fa || (a === fa && m <= fm)) {
    const iso = `${a}-${String(m).padStart(2, "0")}`, total = ultimoDiaDoMes(iso);
    const ini = iso + "-01" > p.inicio ? iso + "-01" : p.inicio;
    const fimMes = `${iso}-${String(total).padStart(2, "0")}`;
    const fim = fimMes < p.fim ? fimMes : p.fim;
    const dias = Math.round((Date.UTC(+fim.slice(0, 4), +fim.slice(5, 7) - 1, +fim.slice(8, 10)) - Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1, +ini.slice(8, 10))) / 86400000) + 1;
    out.push({ iso, dias: Math.max(0, dias), total });
    if (++m > 12) { m = 1; a++; }
  }
  return out;
}

/** "2026-10" -> formatos usados pelas tabelas: 2026-10, 10/2026, "outubro de 2026" */
export function formatosDoMes(mesIso: string) {
  const [ano, mes] = mesIso.split("-");
  return { iso: mesIso, barra: `${mes}/${ano}`, extenso: `${MESES_MAP[mes] || "outubro"} de ${ano}` };
}

/**
 * Resumo por canal. Sem `periodo`: o mês fechado/corrente `mesIso` (regra do Dashboard, sem alteração).
 * Com `periodo`: só o que cai entre as datas — vendas pela data de faturamento, devoluções e frete Flex pela própria data;
 * Ads e metas (que são mensais) entram proporcionais aos dias do período; as lojas físicas (que só têm o mês de referência) entram quando o mês inteiro está dentro do período.
 */
export function calcularResumoCanais(db: BancoDash, mesIso: string, agora: Date = new Date(), periodo?: PeriodoDatas, opcoes?: { produtosLimite?: number }): ResumoCanal[] {
  const mesRefFormatos = formatosDoMes(mesIso);
  const dentro = (d: any) => { const x = dataISO(d); return !!periodo && !!x && x >= periodo.inicio && x <= periodo.fim; };
  const mesesP = periodo ? mesesDoPeriodo(periodo) : [];
  const mesInteiroNoPeriodo = (iso: string) => !!periodo && !!iso && periodo.inicio <= iso + "-01" && periodo.fim >= `${iso}-${String(ultimoDiaDoMes(iso)).padStart(2, "0")}`;

  // Canais oficiais (iguais ao Dashboard)
  const mapaOficiais = new Map<string, string>();
  const ocultos = canaisOcultosNoDashboard(db.config_regras_canais);   // ocultos em Regras Gerais: fora da lista e das somas
  const adicionar = (nome: any) => {
    let limpo = String(nome || "").trim();
    if (!limpo) return;
    if (ocultos.has(normalizarTexto(limpo))) return;
    if (normalizarTexto(limpo).includes("mercado livre 3")) return;
    if (normalizarTexto(limpo).includes("magazine luiza")) limpo = "Magalu";
    mapaOficiais.set(normalizarTexto(limpo), limpo);
  };
  (db.config_regras_canais || []).forEach((r: any) => adicionar(r.canal));
  ["Clube Hebraica", "Clube Paineiras"].forEach(adicionar);
  const canaisOficiais = Array.from(mapaOficiais.values());

  const channelRules = db.config_regras_canais || [];
  const sales = db.vendas_canais || [];
  const products = db.tabela_custos_skus || [];
  const goals = db.tb_metas || [];
  const cancelados = db.cancelados || [];

  const cfgImposto = (db.config_regras_tiny || []).find((c: any) => c.campo === "imposto_global");
  const aliquotaImpostoGlobal = cfgImposto && cfgImposto.coluna ? parseCurrency(cfgImposto.coluna) : 6.0;

  const tarifasSiteMap: Record<string, number> = {};
  (db.tarifas_site || []).forEach((t: any) => {
    const idPed = normalizarPedido(t.id_pedido);
    if (idPed) tarifasSiteMap[idPed] = parseCurrency(t.valor_tarifa);
  });

  const produtosCustoMap = new Map<string, { custo_unitario: number; custo_embalagem: number }>();
  const nomeProduto = new Map<string, string>();
  products.forEach((p: any) => {
    const sNorm = normalizarSku(p.sku);
    if (sNorm && p.produto) nomeProduto.set(sNorm, String(p.produto).trim());
    if (sNorm) {
      produtosCustoMap.set(sNorm, {
        custo_unitario: parseCurrency(p.custo_unitario || p.preco_custo || p.custo),
        custo_embalagem: parseCurrency(p.custo_embalagem),
      });
    }
  });

  const faturadosMap = new Map<string, { data_faturamento: string; mes_referencia: string }>();
  (db.faturados || []).forEach((f: any) => {
    const idPed = normalizarPedido(f.id_pedido);
    if (idPed) {
      faturadosMap.set(idPed, {
        data_faturamento: f.data_faturamento ? String(f.data_faturamento).slice(0, 10) : "",
        mes_referencia: String(f.mes_referencia || "").trim().toLowerCase(),
      });
    }
  });

  // Frete Flex pertence ao mês de ENVIO (data_envio), não ao mês do faturamento
  const flexPorPedido = new Map<string, { ped: string; valor: number; mes: string; data: string; canal: string }>();
  (db.plp_pedidos || []).forEach((p: any) => {
    const idPed = normalizarPedido(p.numero_pedido ?? p.id_pedido);
    const vFrete = parseCurrency(p.valor_frete);
    if (idPed && vFrete > 0) flexPorPedido.set(`${normalizarTexto(p.canal)}|${idPed}`, { ped: idPed, valor: vFrete, mes: mesDoEnvio(p.data_envio), data: dataISO(p.data_envio), canal: canonizarCanal(p.canal, canaisOficiais) });
  });
  const flexRows = Array.from(flexPorPedido.values());

  const adsMap = new Map<string, number>();
  if (periodo) {
    // Ads é lançado por mês: entra a parte proporcional aos dias do período
    const porMes = new Map<string, number>();
    (db.ads_faturamento_canal || []).forEach((a: any) => {
      const iso = isoDoMesRef(a.mes_referencia);
      if (iso) porMes.set(`${normalizarTexto(canonizarCanal(a.canal, canaisOficiais))}|${iso}`, parseCurrency(a.gasto_ads));
    });
    // o que foi lançado no Adsense (tempo real) vale mais que o valor digitado antes
    somarLancamentosAds(db.ads_campanhas_lancamentos || [], (c) => normalizarTexto(canonizarCanal(c, canaisOficiais))).forEach((v, k) => porMes.set(k, v));
    porMes.forEach((valor, k) => {
      const [canal, iso] = k.split("|"); const m = mesesP.find((x) => x.iso === iso);
      if (m) adsMap.set(canal, (adsMap.get(canal) || 0) + (valor * m.dias) / m.total);
    });
  } else {
    (db.ads_faturamento_canal || []).forEach((a: any) => {
      const mesRefDb = String(a.mes_referencia || "").trim().toLowerCase();
      if (mesRefDb === mesRefFormatos.iso || mesRefDb === mesRefFormatos.barra || mesRefDb === mesRefFormatos.extenso) {
        adsMap.set(normalizarTexto(canonizarCanal(a.canal, canaisOficiais)), parseCurrency(a.gasto_ads));
      }
    });
    // o que foi lançado no Adsense (tempo real) vale mais que o valor digitado antes
    somarLancamentosAds(db.ads_campanhas_lancamentos || [], (c) => normalizarTexto(canonizarCanal(c, canaisOficiais))).forEach((v, k) => {
      const [canal, iso] = k.split("|"); if (iso === mesRefFormatos.iso) adsMap.set(canal, v);
    });
  }

  const channelLogos: Record<string, string> = {};
  channelRules.forEach((r: any) => { if (r.canal && r.logo_url) channelLogos[canonizarCanal(r.canal, canaisOficiais)] = r.logo_url; });

  const mesRefCorresponde = (valor: any) => {
    const v = String(valor || "").trim().toLowerCase();
    if (!v) return false;
    return v === mesRefFormatos.iso || v === mesRefFormatos.barra || v === mesRefFormatos.extenso ||
      v.includes(mesRefFormatos.iso) || v.includes(mesRefFormatos.barra) || v.includes(mesRefFormatos.extenso);
  };

  // com período, os cancelamentos são escolhidos depois de conhecer as vendas do período (mais abaixo)
  let activeCancelados: any[] = periodo ? [] : cancelados.filter((c: any) => {
    const mRef = String(c.mes_referencia || "").trim().toLowerCase();
    if (!(mRef === mesRefFormatos.iso || mRef === mesRefFormatos.barra || mRef === mesRefFormatos.extenso)) return false;
    return canaisOficiais.includes(canonizarCanal(c.canal, canaisOficiais));
  });

  const activeDevolucoes = (db.devolucoes || []).filter((d: any) => {
    const dataDev = String(d.data_retorno || d.data || d.data_devolucao || "").trim();
    let mesDev = "";
    if (d.mes_referencia) mesDev = String(d.mes_referencia).trim().toLowerCase();
    else if (dataDev) {
      if (dataDev.includes("-")) mesDev = dataDev.slice(0, 7);
      else if (dataDev.includes("/")) {
        const parts = dataDev.split("/");
        if (parts.length === 3) mesDev = `${parts[2]}-${parts[1]}`;
      }
    }
    const matchMes = periodo ? dentro(dataDev) : (mesDev === mesRefFormatos.iso || mesDev === mesRefFormatos.barra ||
      mesDev.includes(mesRefFormatos.iso) || mesDev.includes(mesRefFormatos.extenso));
    if (!matchMes) return false;
    return canaisOficiais.includes(canonizarCanal(d.canal, canaisOficiais));
  });

  const enrichedSales = sales
    .map((s: any) => ({ ...s, canal: canonizarCanal(s.canal, canaisOficiais) }))
    .filter((s: any) => {
      if (!canaisOficiais.includes(s.canal)) return false;
      const fisico = isChannelFisico(s.canal);
      const ped = normalizarPedido(s.id_pedido);
      const fatInfo = faturadosMap.get(ped);
      if (!fisico) {
        if (!fatInfo) return false;
        if (periodo) return dentro(fatInfo.data_faturamento);
        const fatMesRef = fatInfo.mes_referencia.toLowerCase();
        const fatData = fatInfo.data_faturamento;
        const matchMes = fatData ? fatData.startsWith(mesRefFormatos.iso) : (fatMesRef.includes(mesRefFormatos.iso) || fatMesRef.includes(mesRefFormatos.barra) ||
          fatMesRef.includes(mesRefFormatos.extenso));
        if (!matchMes) return false;
      } else if (periodo ? !mesInteiroNoPeriodo(isoDoMesRef(s.mes_referencia)) : !mesRefCorresponde(s.mes_referencia)) return false;
      return true;
    })
    .map((s: any) => {
      const qtd = parseCurrency(s.quantidade) || 1;
      const precoVenda = parseCurrency(s.preco_venda || s.valor);

      let custoCMV = 0;
      if (isChannelFisico(s.canal) && s.cmv_clube !== undefined && s.cmv_clube !== null) custoCMV = parseCurrency(s.cmv_clube);
      else {
        const custoProd = produtosCustoMap.get(normalizarSku(s.sku)) || { custo_unitario: 0, custo_embalagem: 0 };
        custoCMV = (custoProd.custo_unitario + custoProd.custo_embalagem) * qtd;
      }

      const ped = normalizarPedido(s.id_pedido);
      const ruleObj = channelRules.find((r: any) => normalizarTexto(canonizarCanal(r.canal, canaisOficiais)) === normalizarTexto(s.canal)) || {};
      let repasseLiquido = parseCurrency(s.repasse_liquido);

      if (ruleObj.formula_excel && ruleObj.formula_excel.trim()) {
        const colPdv = ruleObj.col_pdv || ruleObj.col_preco_venda || "P";
        const colQtd = ruleObj.col_quantidade || "O";
        const calculado = avaliarFormulaRepasse(ruleObj.formula_excel, precoVenda, qtd, colPdv, colQtd);
        if (calculado !== null) repasseLiquido = calculado;
      }
      if (isNaN(repasseLiquido) || repasseLiquido <= 0 || (precoVenda > 0 && repasseLiquido > precoVenda * qtd * 1.5)) {
        repasseLiquido = Math.max(0, precoVenda * qtd - precoVenda * qtd * 0.16);
      }
      const nomeCanal = normalizarTexto(s.canal);
      if ((nomeCanal.includes("site") || nomeCanal.includes("loja virtual")) && tarifasSiteMap[ped]) {
        repasseLiquido = Math.max(0, repasseLiquido - parseCurrency(tarifasSiteMap[ped]));
      }
      return { ...s, preco_venda: precoVenda, custoCMV, repasse_liquido: repasseLiquido };
    });

  if (periodo) {
    const pedidosDoPeriodo = new Set(enrichedSales.map((s: any) => normalizarPedido(s.id_pedido)).filter(Boolean));
    activeCancelados = cancelados.filter((c: any) => {
      if (!canaisOficiais.includes(canonizarCanal(c.canal, canaisOficiais))) return false;
      const d = c.data_cancelamento || c.data || c.data_pedido || c.data_faturamento;
      if (dataISO(d)) return dentro(d);
      const ped = normalizarPedido(c.id_pedido);
      return !!ped && pedidosDoPeriodo.has(ped);   // sem data: vale se o pedido cancelado está nas vendas do período
    });
  }

  const [refAnoStr, refMesStr] = mesIso.split("-");
  const refAno = parseInt(refAnoStr, 10);
  const refMes = parseInt(refMesStr, 10) - 1;
  const isCurrentMonth = !periodo && agora.getFullYear() === refAno && agora.getMonth() === refMes;
  const totalDiasMes = new Date(refAno, refMes + 1, 0).getDate();
  let diasPassados = 1;
  if (isCurrentMonth) diasPassados = Math.max(1, agora.getDate());
  else if (new Date(refAno, refMes, 1) < agora) diasPassados = totalDiasMes;

  const canais = canaisOficiais.slice().sort((a, b) => {
    const aF = isChannelFisico(a), bF = isChannelFisico(b);
    if (aF && !bF) return -1;
    if (!aF && bF) return 1;
    return a.localeCompare(b);
  });

  return canais.map((channelName) => {
    const chSales = enrichedSales.filter((s: any) => s.canal === channelName);
    const ruleObj = channelRules.find((r: any) => normalizarTexto(r.canal) === normalizarTexto(channelName)) || {};

    const goalObj = goals.find((g: any) => {
      const cNome = normalizarTexto(canonizarCanal(g.canal, canaisOficiais));
      const mMes = String(g.mes_referencia || "").trim().toLowerCase();
      return cNome === normalizarTexto(channelName) && (mMes === mesRefFormatos.iso || mMes === mesRefFormatos.barra || mMes === mesRefFormatos.extenso);
    }) || goals.find((g: any) => normalizarTexto(canonizarCanal(g.canal, canaisOficiais)) === normalizarTexto(channelName))
      || { meta_valor: 0, responsavel: ruleObj.responsavel || "Equipe Best Fit" };

    const cancelamentosMes = activeCancelados
      .filter((c: any) => canonizarCanal(c.canal, canaisOficiais) === channelName)
      .reduce((sum: number, c: any) => sum + parseCurrency(c.valor), 0);

    let estRepasseCanc = 0, estCmvCanc = 0, estCupomCanc = 0;
    const pedidosCancelados = new Set<string>();
    const pedidosEstornados = new Set<string>();
    activeCancelados.forEach((c: any) => {
      if (canonizarCanal(c.canal, canaisOficiais) !== channelName) return;
      const ped = normalizarPedido(c.id_pedido);
      if (ped) pedidosCancelados.add(ped);
      const vendasDoPedido = ped ? chSales.filter((s: any) => normalizarPedido(s.id_pedido) === ped) : [];
      if (vendasDoPedido.length > 0) {
        if (pedidosEstornados.has(ped)) return;
        pedidosEstornados.add(ped);
        vendasDoPedido.forEach((s: any) => { estRepasseCanc += s.repasse_liquido || 0; estCmvCanc += s.custoCMV || 0; estCupomCanc += parseCurrency(s.cupom); });
      } else if (c.sku) {
        const custoP = produtosCustoMap.get(normalizarSku(c.sku)) || { custo_unitario: 0, custo_embalagem: 0 };
        estCmvCanc += (custoP.custo_unitario + custoP.custo_embalagem) * (parseCurrency(c.quantidade) || 1);
      }
    });

    let devPdvBruto = 0, devFreteLiquido = 0, devRepasseLiquido = 0, devCmvTotal = 0;
    activeDevolucoes.forEach((d: any) => {
      if (canonizarCanal(d.canal, canaisOficiais) !== channelName) return;
      const pdvVal = parseCurrency(d.pdv || d.valor);
      const freteVal = parseCurrency(d.custo_frete || d.frete);
      const qtdDev = parseCurrency(d.quantidade) || 1;
      devPdvBruto += pdvVal;
      devFreteLiquido += freteVal;
      let repDev = parseCurrency(d.repasse_liquido || d.repasse);
      if (ruleObj.formula_excel && ruleObj.formula_excel.trim()) {
        const colPdv = ruleObj.col_pdv || ruleObj.col_preco_venda || "P";
        const colQtd = ruleObj.col_quantidade || "O";
        const calculadoDev = avaliarFormulaRepasse(ruleObj.formula_excel, pdvVal, qtdDev, colPdv, colQtd);
        if (calculadoDev !== null) repDev = calculadoDev;
      }
      if (isNaN(repDev) || repDev <= 0 || (pdvVal > 0 && repDev > pdvVal * 1.5)) repDev = Math.max(0, pdvVal - pdvVal * 0.16);
      devRepasseLiquido += repDev;
      const custoProd = produtosCustoMap.get(normalizarSku(d.sku)) || { custo_unitario: 0, custo_embalagem: 0 };
      devCmvTotal += (custoProd.custo_unitario + custoProd.custo_embalagem) * qtdDev;
    });

    const faturadoBrutoPuro = chSales.reduce((sum: number, s: any) => sum + s.preco_venda, 0);
    const faturadoComRedutor = Math.max(0, faturadoBrutoPuro - devPdvBruto - cancelamentosMes);
    const repasseVendasCanal = chSales.reduce((sum: number, s: any) => sum + s.repasse_liquido, 0) - estRepasseCanc;
    const repasseLiquidoTotal = Math.max(0, repasseVendasCanal - devRepasseLiquido);
    const canalAds = adsMap.get(normalizarTexto(channelName)) || 0;
    const cmvVendasCanal = chSales.reduce((sum: number, s: any) => sum + s.custoCMV, 0) - estCmvCanc;
    const cmvCanalTotal = Math.max(0, cmvVendasCanal - devCmvTotal);
    const flexLinhasCanal = flexRows
      .filter((f) => (periodo ? dentro(f.data) : f.mes === mesRefFormatos.iso) && f.canal === channelName && !pedidosCancelados.has(f.ped));
    const flexCanal = flexLinhasCanal.reduce((sum, f) => sum + f.valor, 0);
    // Margem bruta como na planilha Dash antiga: (venda − devolução − CMV + cupom da plataforma) ÷ (venda − devolução).
    // Lojas físicas: o repasse informado é o lucro. Mesma conta do Dashboard e do Painel Executivo.
    const cupomCanal = Math.max(0, chSales.reduce((sum: number, s: any) => sum + parseCurrency(s.cupom), 0) - estCupomCanc);
    const lucroBruto = isChannelFisico(channelName) ? repasseLiquidoTotal : faturadoComRedutor - cmvCanalTotal + cupomCanal;
    const impostoCanal = (faturadoComRedutor * aliquotaImpostoGlobal) / 100;
    const lucroLiquidoFinal = repasseLiquidoTotal - cmvCanalTotal - impostoCanal - (DESCONTAR_FRETE_ADS_NO_LUCRO ? flexCanal + canalAds + devFreteLiquido : 0);

    const pedidosSet = new Set<string>(); let semPedido = 0, unidades = 0;
    const porSku = new Map<string, { sku: string; produto: string; qtd: number; faturamento: number }>();
    chSales.forEach((s: any) => {
      const ped = normalizarPedido(s.id_pedido);
      if (ped) pedidosSet.add(ped); else semPedido++;
      const q = parseCurrency(s.quantidade) || 1;
      unidades += q;
      const k = normalizarSku(s.sku) || "sem sku";
      const e = porSku.get(k) || { sku: String(s.sku ?? "").trim() || "sem sku", produto: nomeProduto.get(k) || String(s.produto ?? s.descricao ?? "").trim(), qtd: 0, faturamento: 0 };
      e.qtd += q; e.faturamento += s.preco_venda;
      porSku.set(k, e);
    });
    const pedidosTotal = pedidosSet.size + semPedido;
    const metaBase = periodo
      ? mesesP.reduce((acc, m) => {   // meta mensal proporcional aos dias do período
          const f = formatosDoMes(m.iso);
          const g = goals.find((x: any) => normalizarTexto(canonizarCanal(x.canal, canaisOficiais)) === normalizarTexto(channelName) && [f.iso, f.barra, f.extenso].includes(String(x.mes_referencia || "").trim().toLowerCase()));
          return acc + (g ? (parseCurrency(g.meta_valor) * m.dias) / m.total : 0);
        }, 0)
      : parseCurrency(goalObj.meta_valor);
    const metaMesExata = goals.find((g: any) => normalizarTexto(canonizarCanal(g.canal, canaisOficiais)) === normalizarTexto(channelName) && [mesRefFormatos.iso, mesRefFormatos.barra, mesRefFormatos.extenso].includes(String(g.mes_referencia || "").trim().toLowerCase()));
    return {
      canal: channelName,
      metaMes: metaMesExata ? parseCurrency(metaMesExata.meta_valor) : 0,
      responsavel: ruleObj.responsavel || goalObj.responsavel || "Equipe Best Fit",
      metaValor: metaBase,
      faturadoBruto: faturadoBrutoPuro,
      faturadoComRedutor,
      lucroLiquidoReal: lucroLiquidoFinal,
      progressoMetaPct: metaBase > 0 ? (faturadoComRedutor / metaBase) * 100 : 0,
      margemBrutaPct: faturadoComRedutor > 0 ? (lucroBruto / faturadoComRedutor) * 100 : 0,
      lucroBruto,
      margemLiquidaPct: faturadoBrutoPuro > 0 ? (lucroLiquidoFinal / faturadoBrutoPuro) * 100 : 0,
      projecaoFaturamento: isCurrentMonth ? (faturadoComRedutor / diasPassados) * totalDiasMes : faturadoComRedutor,
      repasseLiquidoTotal,
      isCurrentMonth,
      isFisico: isChannelFisico(channelName),
      logoUrl: channelLogos[channelName] || ruleObj.logo_url || null,
      pedidos: pedidosTotal, unidades, pedidosFlex: flexLinhasCanal.length,
      ticketMedio: pedidosTotal > 0 ? faturadoBrutoPuro / pedidosTotal : 0,
      adsGasto: canalAds, devolucoesValor: devPdvBruto, canceladosValor: cancelamentosMes,
      topProdutos: Array.from(porSku.values()).sort((a, b) => b.faturamento - a.faturamento).slice(0, opcoes?.produtosLimite ?? 10),
    };
  });
}
