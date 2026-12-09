// Análise anual do Dashboard (Simplificado): acumulado do ano, mês a mês, canais de destaque, produtos mais vendidos e picos.
// Cada mês usa o MESMO cálculo do Dashboard/Início (calcularResumoCanais), então o acumulado é a soma exata dos meses que a tela mensal mostra.

import { calcularResumoCanais, dataISO, isoDoMesRef, parseCurrency, type BancoDash, type ResumoCanal } from "./resumoCanais";

export type ModalidadeAnual = "TODAS" | "FISICO" | "DIGITAL";
export interface FiltrosAnuais { canal: string; modalidade: ModalidadeAnual }

export interface MesAnual {
  mes: string;                 // "2026-03"
  numero: number;              // 1..12
  faturado: number;            // faturamento efetivo (bruto − devoluções − cancelamentos), como no Dashboard
  bruto: number; cancelados: number; devolucoes: number; pedidos: number; unidades: number;
  meta: number;                // meta cadastrada para o mês (mesmo filtro), mesmo nos meses que ainda não começaram
  obsoleto: number;            // vendas líquidas (sem cancelamentos/devoluções) dos produtos com status Obsoleto no catálogo
  vendasLiquidas: number;      // bruto − cancelamentos − devoluções do mês: a base do % de obsoletos
  obsoletoPct: number | null;  // obsoleto ÷ vendasLiquidas (null sem venda no mês ou sem catálogo de status)
  obsoletoSkus: number;        // quantos SKUs obsoletos venderam no mês
  contado: boolean;            // entra no acumulado (já começou)
  parcial: boolean;            // é o mês em andamento
}
export interface CanalAnual {
  canal: string; isFisico: boolean; logoUrl: string | null;
  faturado: number; participacao: number;     // % do total do ano
  meta: number; progressoMetaPct: number | null;   // meta acumulada do canal (meses já iniciados) e % atingido
  pedidos: number; unidades: number;
  porMes: number[];                           // 12 posições
  melhorMes: { numero: number; valor: number } | null;
  anoAnterior: number | null;                 // mesmo período do ano anterior
  variacaoPct: number | null;
}
export interface ProdutoAnual {
  sku: string; produto: string; qtd: number; faturamento: number;
  qtdPorMes: number[]; faturamentoPorMes: number[];     // 12 posições
  obsoleto: boolean;                                     // status Obsoleto no catálogo (status_skus_catalogo)
  picoMes: { numero: number; qtd: number } | null;      // mês em que mais saiu
  participacao: number;                                  // % do faturamento bruto dos produtos
}
export interface AnaliseAnual {
  ano: number;
  ateMes: number;                                       // último mês contado (1..12)
  anoEmAndamento: boolean;
  acumulado: number; acumuladoAnoAnterior: number | null; variacaoPct: number | null;
  metaAcumulada: number;                                // soma das metas de janeiro até o mês atual (inclusive)
  metaAno: number;                                      // soma das metas dos 12 meses
  progressoMetaPct: number | null;                      // acumulado ÷ meta acumulada (null se não há meta)
  progressoMetaAnoPct: number | null;                   // acumulado ÷ meta do ano inteiro
  bruto: number; cancelados: number; devolucoes: number;
  pedidos: number; unidades: number; ticketMedio: number;
  fisico: number; digital: number;
  meses: MesAnual[];
  melhorMes: { numero: number; valor: number } | null;
  piorMes: { numero: number; valor: number } | null;
  mediaMensal: number;                                   // média dos meses fechados (ou do mês em andamento, se for o único)
  projecaoAnual: number | null;                          // só no ano em andamento: faturado + ritmo médio dos meses que faltam
  canais: CanalAnual[];                                  // do maior para o menor
  produtos: ProdutoAnual[];                              // do que mais saiu (unidades) para o que menos
  obsoletos: ResumoObsoletos;
  picos: PicosAnuais;
}
export interface ResumoObsoletos {
  disponivel: boolean;                                   // o banco trouxe o status dos SKUs (sem ele não dá para dizer quem é obsoleto)
  valor: number; vendasLiquidas: number; pct: number | null;   // no ano, até o último mês contado
  skus: number;                                          // SKUs obsoletos que venderam no ano
}
export interface PicosAnuais {
  disponivel: boolean;                                   // há vendas com data de NF-e no ano
  diaSemana: { indice: number; valor: number; pedidos: number }[];   // 0 = domingo
  melhorDiaSemana: { indice: number; valor: number } | null;
  melhorDia: { data: string; valor: number } | null;
  melhorSemana: { inicio: string; valor: number } | null;           // semana que começa na segunda-feira
}

export const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const NOMES_DIA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const chaveCanal = (v: any) => { const n = norm(v); return n.includes("magazine luiza") || n.includes("magalu") ? "magalu" : n; };
const normPedido = (v: any) => String(v ?? "").trim().replace(/\.0$/, "").replace(/\s+/g, "").toLowerCase();
const normSku = (v: any) => String(v ?? "").trim().toUpperCase();
/** Mesma chave do catálogo e das vendas: só letras e números, minúsculas ("30001-01" e "3000101" são o mesmo SKU). */
const chaveStatusSku = (v: any) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** SKUs com status Obsoleto no catálogo; `null` quando o banco não trouxe a tabela de status. */
export function skusObsoletos(db: BancoDash): Set<string> | null {
  const linhas = db.status_skus_catalogo;
  if (!Array.isArray(linhas) || linhas.length === 0) return null;
  const out = new Set<string>();
  for (const l of linhas) if (norm(l.status) === "obsoleto") { const k = chaveStatusSku(l.sku); if (k) out.add(k); }
  return out;
}
const mesIso = (ano: number, m: number) => `${ano}-${String(m).padStart(2, "0")}`;

const passaFiltro = (r: ResumoCanal, f: FiltrosAnuais) => {
  if (f.modalidade === "FISICO" && !r.isFisico) return false;
  if (f.modalidade === "DIGITAL" && r.isFisico) return false;
  if (f.canal && f.canal !== "TODOS" && chaveCanal(r.canal) !== chaveCanal(f.canal)) return false;
  return true;
};

/** Meses de um ano que já começaram em `agora` (ano passado: 12; ano em andamento: até o mês atual; ano futuro: 0). */
function mesesContados(ano: number, hojeIso: string): number {
  const anoHoje = Number(hojeIso.slice(0, 4)), mesHoje = Number(hojeIso.slice(5, 7));
  if (ano < anoHoje) return 12;
  if (ano > anoHoje) return 0;
  return mesHoje;
}

const dataDeHoje = (agora: Date) => new Date(agora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);   // data de Brasília

export function calcularAnaliseAnual(db: BancoDash, ano: number, filtros: FiltrosAnuais, agora: Date = new Date()): AnaliseAnual {
  const hoje = dataDeHoje(agora);
  const ateMes = mesesContados(ano, hoje);
  const anoEmAndamento = ano === Number(hoje.slice(0, 4));

  const meses: MesAnual[] = [];
  const canais = new Map<string, CanalAnual>();
  const produtos = new Map<string, ProdutoAnual>();
  let bruto = 0, cancelados = 0, devolucoes = 0, pedidos = 0, unidades = 0, acumulado = 0, fisico = 0, digital = 0;

  for (let m = 1; m <= 12; m++) {
    const contado = m <= ateMes;
    const mes: MesAnual = { mes: mesIso(ano, m), numero: m, obsoleto: 0, vendasLiquidas: 0, obsoletoPct: null, obsoletoSkus: 0, faturado: 0, bruto: 0, cancelados: 0, devolucoes: 0, pedidos: 0, unidades: 0, meta: 0, contado, parcial: anoEmAndamento && m === ateMes };
    {
      // Meses que ainda não começaram só entram para a meta do ano (produtosLimite 0: não precisa de produtos)
      const linhas = calcularResumoCanais(db, mes.mes, agora, undefined, { produtosLimite: contado ? 100000 : 0 }).filter((r) => passaFiltro(r, filtros));
      for (const r of linhas) {
        mes.meta += r.metaMes;
        if (!contado) continue;
        mes.faturado += r.faturadoComRedutor; mes.bruto += r.faturadoBruto; mes.cancelados += r.canceladosValor; mes.devolucoes += r.devolucoesValor;
        mes.pedidos += r.pedidos; mes.unidades += r.unidades;
        if (r.isFisico) fisico += r.faturadoComRedutor; else digital += r.faturadoComRedutor;
        const k = chaveCanal(r.canal);
        const c = canais.get(k) || { canal: r.canal, isFisico: r.isFisico, logoUrl: r.logoUrl, faturado: 0, participacao: 0, meta: 0, progressoMetaPct: null, pedidos: 0, unidades: 0, porMes: new Array(12).fill(0), melhorMes: null, anoAnterior: null, variacaoPct: null };
        c.meta += r.metaMes; c.faturado += r.faturadoComRedutor; c.pedidos += r.pedidos; c.unidades += r.unidades; c.porMes[m - 1] += r.faturadoComRedutor;
        if (!c.logoUrl && r.logoUrl) c.logoUrl = r.logoUrl;
        canais.set(k, c);
        for (const p of r.topProdutos) {
          const ks = normSku(p.sku);
          if (!ks || ks === "SEM SKU" || ks === "SEM-SKU") continue;
          const e = produtos.get(ks) || { sku: p.sku, produto: p.produto, qtd: 0, faturamento: 0, qtdPorMes: new Array(12).fill(0), faturamentoPorMes: new Array(12).fill(0), picoMes: null, participacao: 0, obsoleto: false };
          e.qtd += p.qtd; e.faturamento += p.faturamento; e.qtdPorMes[m - 1] += p.qtd; e.faturamentoPorMes[m - 1] += p.faturamento;
          if (!e.produto && p.produto) e.produto = p.produto;
          produtos.set(ks, e);
        }
      }
      acumulado += mes.faturado; bruto += mes.bruto; cancelados += mes.cancelados; devolucoes += mes.devolucoes; pedidos += mes.pedidos; unidades += mes.unidades;
    }
    meses.push(mes);
  }

  // Mesmo período do ano anterior (para dizer se está acima ou abaixo)
  let acumuladoAnterior: number | null = null;
  const anterior = new Map<string, number>();
  if (ateMes > 0) {
    let soma = 0, achou = false;
    for (let m = 1; m <= ateMes; m++) {
      const linhas = calcularResumoCanais(db, mesIso(ano - 1, m), agora).filter((r) => passaFiltro(r, filtros));
      for (const r of linhas) { soma += r.faturadoComRedutor; anterior.set(chaveCanal(r.canal), (anterior.get(chaveCanal(r.canal)) || 0) + r.faturadoComRedutor); if (r.faturadoComRedutor > 0) achou = true; }
    }
    acumuladoAnterior = achou ? soma : null;
  }
  const variacao = (atual: number, antes: number | null) => (antes !== null && antes > 0 ? ((atual - antes) / antes) * 100 : null);

  const metaAcumulada = meses.filter((m) => m.contado).reduce((t, m) => t + m.meta, 0);
  const metaAno = meses.reduce((t, m) => t + m.meta, 0);
  const listaCanais = Array.from(canais.values()).filter((c) => c.faturado > 0 || c.pedidos > 0).sort((a, b) => b.faturado - a.faturado);
  for (const c of listaCanais) {
    c.participacao = acumulado > 0 ? (c.faturado / acumulado) * 100 : 0;
    c.progressoMetaPct = c.meta > 0 ? (c.faturado / c.meta) * 100 : null;
    let melhor: { numero: number; valor: number } | null = null;
    c.porMes.forEach((v, i) => { if (v > 0 && (!melhor || v > melhor.valor)) melhor = { numero: i + 1, valor: v }; });
    c.melhorMes = melhor;
    const ant = anterior.get(chaveCanal(c.canal));
    c.anoAnterior = ant !== undefined && ant > 0 ? ant : null;
    c.variacaoPct = variacao(c.faturado, c.anoAnterior);
  }

  // Produtos líquidos: o que foi cancelado ou devolvido sai da quantidade e do faturamento do produto, no mês em que aconteceu
  const estorno = (tab: any[], mesDe: (l: any) => string, valorDe: (l: any) => number) => {
    for (const l of tab || []) {
      const mes = mesDe(l); if (!mes.startsWith(String(ano))) continue;
      const m = Number(mes.slice(5, 7)); if (!(m >= 1 && m <= ateMes)) continue;
      const nome = String(l.canal || "");
      const n = norm(nome), fis = n.includes("clube") || n.includes("loja fisica");
      if (filtros.modalidade === "FISICO" && !fis) continue;
      if (filtros.modalidade === "DIGITAL" && fis) continue;
      if (filtros.canal && filtros.canal !== "TODOS" && chaveCanal(nome) !== chaveCanal(filtros.canal)) continue;
      const e = produtos.get(normSku(l.sku)); if (!e) continue;
      const q = parseCurrency(l.quantidade) || 1, v = valorDe(l);
      e.qtd = Math.max(0, e.qtd - q); e.qtdPorMes[m - 1] = Math.max(0, e.qtdPorMes[m - 1] - q);
      e.faturamento = Math.max(0, e.faturamento - v); e.faturamentoPorMes[m - 1] = Math.max(0, e.faturamentoPorMes[m - 1] - v);
    }
  };
  estorno(db.cancelados, (c) => isoDoMesRef(c.mes_referencia), (c) => parseCurrency(c.valor));
  estorno(db.devolucoes, (d) => isoDoMesRef(d.mes_referencia) || dataISO(d.data_retorno || d.data || d.data_devolucao).slice(0, 7), (d) => parseCurrency(d.pdv || d.valor));
  for (const [k, p] of Array.from(produtos)) if (p.qtd <= 0) produtos.delete(k);

  const totalProdutos = Array.from(produtos.values()).reduce((t, p) => t + p.faturamento, 0);
  const listaProdutos = Array.from(produtos.values()).sort((a, b) => b.qtd - a.qtd || b.faturamento - a.faturamento);
  for (const p of listaProdutos) {
    p.participacao = totalProdutos > 0 ? (p.faturamento / totalProdutos) * 100 : 0;
    let pico: { numero: number; qtd: number } | null = null;
    p.qtdPorMes.forEach((q, i) => { if (q > 0 && (!pico || q > pico.qtd)) pico = { numero: i + 1, qtd: q }; });
    p.picoMes = pico;
  }

  // Obsoletos no faturamento de cada mês: vendas líquidas dos SKUs com status Obsoleto ÷ vendas líquidas do mês (mesma base dos produtos)
  const setObsoletos = skusObsoletos(db);
  const resumoObsoletos: ResumoObsoletos = { disponivel: setObsoletos !== null, valor: 0, vendasLiquidas: 0, pct: null, skus: 0 };
  if (setObsoletos) {
    for (const p of listaProdutos) p.obsoleto = setObsoletos.has(chaveStatusSku(p.sku));
    for (const mes of meses) {
      if (!mes.contado) continue;
      mes.vendasLiquidas = Math.max(0, mes.bruto - mes.cancelados - mes.devolucoes);
      for (const p of listaProdutos) if (p.obsoleto && (p.faturamentoPorMes[mes.numero - 1] || 0) > 0) { mes.obsoleto += p.faturamentoPorMes[mes.numero - 1]; mes.obsoletoSkus++; }
      mes.obsoletoPct = mes.vendasLiquidas > 0 ? (mes.obsoleto / mes.vendasLiquidas) * 100 : null;
      resumoObsoletos.valor += mes.obsoleto; resumoObsoletos.vendasLiquidas += mes.vendasLiquidas;
    }
    resumoObsoletos.pct = resumoObsoletos.vendasLiquidas > 0 ? (resumoObsoletos.valor / resumoObsoletos.vendasLiquidas) * 100 : null;
    resumoObsoletos.skus = listaProdutos.filter((p) => p.obsoleto).length;
  }

  const contados = meses.filter((m) => m.contado);
  const comVenda = contados.filter((m) => m.faturado > 0);
  let melhorMes: { numero: number; valor: number } | null = null, piorMes: { numero: number; valor: number } | null = null;
  comVenda.filter((m) => !m.parcial || comVenda.length === 1).forEach((m) => {
    if (!melhorMes || m.faturado > melhorMes.valor) melhorMes = { numero: m.numero, valor: m.faturado };
    if (!piorMes || m.faturado < piorMes.valor) piorMes = { numero: m.numero, valor: m.faturado };
  });
  // Média dos meses fechados: do primeiro mês com venda até o último mês fechado (meses sem venda no meio contam como zero)
  const primeiro = comVenda.length ? comVenda[0].numero : 0;
  const fechados = primeiro ? contados.filter((m) => !m.parcial && m.numero >= primeiro) : [];
  const baseMedia = fechados.length > 0 ? fechados : comVenda;
  const mediaMensal = baseMedia.length > 0 ? baseMedia.reduce((t, m) => t + m.faturado, 0) / baseMedia.length : 0;
  // Projeção: o que já foi faturado + o ritmo médio para os meses que faltam (o mês em andamento vale o maior entre o que já fez e a média)
  let projecaoAnual: number | null = null;
  if (anoEmAndamento && fechados.length > 0) {
    const emAndamento = contados.find((m) => m.parcial);
    projecaoAnual = acumulado - (emAndamento?.faturado || 0) + Math.max(emAndamento?.faturado || 0, emAndamento ? mediaMensal : 0) + mediaMensal * (12 - ateMes);
  }

  return {
    ano, ateMes, anoEmAndamento, acumulado, acumuladoAnoAnterior: acumuladoAnterior, variacaoPct: variacao(acumulado, acumuladoAnterior),
    metaAcumulada, metaAno, progressoMetaPct: metaAcumulada > 0 ? (acumulado / metaAcumulada) * 100 : null, progressoMetaAnoPct: metaAno > 0 ? (acumulado / metaAno) * 100 : null,
    bruto, cancelados, devolucoes, pedidos, unidades, ticketMedio: pedidos > 0 ? bruto / pedidos : 0, fisico, digital,
    meses, melhorMes, piorMes, mediaMensal,
    projecaoAnual,
    canais: listaCanais, produtos: listaProdutos, obsoletos: resumoObsoletos, picos: calcularPicos(db, ano, filtros),
  };
}

/** Picos por dia: só e-commerce (a data vem da NF-e dos faturados; as lojas físicas são lançadas por mês). Pedidos cancelados ficam de fora. */
export function calcularPicos(db: BancoDash, ano: number, filtros: FiltrosAnuais): PicosAnuais {
  const vazio: PicosAnuais = { disponivel: false, diaSemana: NOMES_DIA.map((_, indice) => ({ indice, valor: 0, pedidos: 0 })), melhorDiaSemana: null, melhorDia: null, melhorSemana: null };
  if (filtros.modalidade === "FISICO") return vazio;
  const regras = (db.config_regras_canais || []).filter((r: any) => r.ativo_dashboard !== false).map((r: any) => String(r.canal || ""));
  const fisicos = new Set(["clube hebraica", "clube paineiras"]);
  const ehFisico = (canal: string) => { const n = norm(canal); return fisicos.has(n) || n.includes("clube") || n.includes("loja fisica"); };
  const oficiais = new Set<string>([...regras.map(chaveCanal), ...Array.from(fisicos)]);
  const dataDoPedido = new Map<string, string>();
  (db.faturados || []).forEach((f: any) => { const p = normPedido(f.id_pedido), d = dataISO(f.data_faturamento); if (p && d) dataDoPedido.set(p, d); });
  const cancelados = new Set<string>();
  (db.cancelados || []).forEach((c: any) => { const p = normPedido(c.id_pedido); if (p && isoDoMesRef(c.mes_referencia).startsWith(String(ano))) cancelados.add(p); });

  const porDia = new Map<string, number>();
  const pedidosDoDia = new Map<string, Set<string>>();
  for (const s of db.vendas_canais || []) {
    const canal = String(s.canal || "");
    if (!oficiais.has(chaveCanal(canal)) || ehFisico(canal)) continue;
    if (filtros.canal && filtros.canal !== "TODOS" && chaveCanal(canal) !== chaveCanal(filtros.canal)) continue;
    const ped = normPedido(s.id_pedido);
    const data = dataDoPedido.get(ped);
    if (!data || !data.startsWith(String(ano)) || cancelados.has(ped)) continue;
    const valor = parseCurrency(s.preco_venda || s.valor);
    porDia.set(data, (porDia.get(data) || 0) + valor);
    (pedidosDoDia.get(data) || pedidosDoDia.set(data, new Set()).get(data)!).add(ped);
  }
  if (porDia.size === 0) return vazio;

  const diaSemana = NOMES_DIA.map((_, indice) => ({ indice, valor: 0, pedidos: 0 }));
  const porSemana = new Map<string, number>();
  let melhorDia: { data: string; valor: number } | null = null;
  for (const [data, valor] of porDia) {
    const d = new Date(data + "T00:00:00Z"); const idx = d.getUTCDay();
    diaSemana[idx].valor += valor; diaSemana[idx].pedidos += pedidosDoDia.get(data)?.size || 0;
    if (!melhorDia || valor > melhorDia.valor) melhorDia = { data, valor };
    const seg = new Date(d.getTime() - ((idx + 6) % 7) * 86400000).toISOString().slice(0, 10);
    porSemana.set(seg, (porSemana.get(seg) || 0) + valor);
  }
  let melhorDiaSemana: { indice: number; valor: number } | null = null;
  diaSemana.forEach((d) => { if (d.valor > 0 && (!melhorDiaSemana || d.valor > melhorDiaSemana.valor)) melhorDiaSemana = { indice: d.indice, valor: d.valor }; });
  let melhorSemana: { inicio: string; valor: number } | null = null;
  for (const [inicio, valor] of porSemana) if (!melhorSemana || valor > melhorSemana.valor) melhorSemana = { inicio, valor };
  return { disponivel: true, diaSemana, melhorDiaSemana, melhorDia, melhorSemana };
}

// ---------- Evolução por período (mês a mês, trimestre a trimestre, semestre a semestre) ----------

export type Granularidade = "MES" | "TRIMESTRE" | "SEMESTRE";
export interface PeriodoCanal { canal: string; isFisico: boolean; valor: number; variacaoPct: number | null }
export interface PeriodoProduto { sku: string; produto: string; qtd: number; faturamento: number; participacao: number }   // participacao: % das vendas líquidas do período
export interface PeriodoAnalise {
  chave: string;                       // "M01", "T1", "S2"
  rotulo: string;                      // "Janeiro", "1º trimestre", "2º semestre"
  descricao: string;                   // "jan a mar"
  meses: number[];                     // meses do ano que o período cobre (1..12)
  parcial: boolean;                    // ainda não terminou (mês em andamento ou meses futuros dentro do período): a variação não é comparável
  faturado: number;
  variacaoPct: number | null;          // contra o período anterior (null no primeiro período ou quando o anterior foi zero)
  canais: PeriodoCanal[];              // do que mais faturou para o que menos (só canais com faturamento no período)
  canalLider: { canal: string; valor: number; participacao: number } | null;
  produtos: PeriodoProduto[];          // os que mais venderam no período, por unidades
  vendasLiquidas: number;              // vendas (preço de venda) do período já sem cancelamentos e devoluções: base do % de cada produto
}

const variacaoPct = (atual: number, antes: number | null) => (antes !== null && antes > 0 ? ((atual - antes) / antes) * 100 : null);

/** Agrupa a análise anual em meses, trimestres ou semestres e compara cada período com o anterior (por canal e no total). */
export function agruparPeriodos(a: AnaliseAnual, gran: Granularidade, topProdutos = 5): PeriodoAnalise[] {
  const tam = gran === "MES" ? 1 : gran === "TRIMESTRE" ? 3 : 6;
  const grupos: number[][] = [];
  for (let ini = 1; ini <= 12; ini += tam) grupos.push(Array.from({ length: tam }, (_, i) => ini + i));
  const rotulos = (g: number[], idx: number) => gran === "MES"
    ? { rotulo: NOMES_MES[g[0] - 1].charAt(0).toUpperCase() + NOMES_MES[g[0] - 1].slice(1), descricao: "" }
    : { rotulo: gran === "TRIMESTRE" ? `${idx + 1}º trimestre` : `${idx + 1}º semestre`, descricao: `${NOMES_MES[g[0] - 1].slice(0, 3)} a ${NOMES_MES[g[g.length - 1] - 1].slice(0, 3)}` };
  const soma = (arr: number[], meses: number[]) => meses.reduce((t, m) => t + (arr[m - 1] || 0), 0);

  const iniciados = grupos.filter((g) => g[0] <= a.ateMes);
  const valoresCanal = (g: number[]) => new Map(a.canais.map((c) => [c.canal, soma(c.porMes, g)] as const));

  return iniciados.map((g, idx) => {
    const anterior = idx > 0 ? iniciados[idx - 1] : null;
    const faturado = soma(a.meses.map((m) => m.faturado), g);
    const faturadoAnt = anterior ? soma(a.meses.map((m) => m.faturado), anterior) : null;
    const atuais = valoresCanal(g), antes = anterior ? valoresCanal(anterior) : null;
    const canais: PeriodoCanal[] = a.canais
      .map((c) => ({ canal: c.canal, isFisico: c.isFisico, valor: atuais.get(c.canal) || 0, variacaoPct: variacaoPct(atuais.get(c.canal) || 0, antes ? antes.get(c.canal) || 0 : null) }))
      .filter((c) => c.valor > 0 || (antes?.get(c.canal) || 0) > 0)
      .sort((x, y) => y.valor - x.valor);
    const lider = canais.find((c) => c.valor > 0) || null;
    // Os produtos são contados pelo preço de venda (sem cancelamentos/devoluções), então o % usa a mesma base e não o faturamento com redutores
    const vendasLiquidas = Math.max(0, soma(a.meses.map((m) => m.bruto), g) - soma(a.meses.map((m) => m.cancelados), g) - soma(a.meses.map((m) => m.devolucoes), g));
    const produtos: PeriodoProduto[] = a.produtos
      .map((p) => ({ sku: p.sku, produto: p.produto, qtd: soma(p.qtdPorMes, g), faturamento: soma(p.faturamentoPorMes, g), participacao: 0 }))
      .filter((p) => p.qtd > 0)
      .sort((x, y) => y.qtd - x.qtd || y.faturamento - x.faturamento)
      .slice(0, topProdutos)
      .map((p) => ({ ...p, participacao: vendasLiquidas > 0 ? (p.faturamento / vendasLiquidas) * 100 : 0 }));
    const parcial = g.some((m) => m > a.ateMes) || (a.anoEmAndamento && g.includes(a.ateMes));
    return {
      chave: gran === "MES" ? `M${String(g[0]).padStart(2, "0")}` : gran === "TRIMESTRE" ? `T${grupos.indexOf(g) + 1}` : `S${grupos.indexOf(g) + 1}`,
      ...rotulos(g, grupos.indexOf(g)), meses: g, parcial, faturado, variacaoPct: variacaoPct(faturado, faturadoAnt), canais,
      canalLider: lider ? { canal: lider.canal, valor: lider.valor, participacao: faturado > 0 ? (lider.valor / faturado) * 100 : 0 } : null,
      produtos, vendasLiquidas,
    };
  });
}
