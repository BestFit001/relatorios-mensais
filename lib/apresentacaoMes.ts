// Apresentação Time > "Gerar apresentação do mês": monta os slides da Reunião Mensal de E-commerce já preenchidos com os números do banco.
// Usa os MESMOS cálculos das telas (calcularResumoCanais = Início/Dashboard; calcularAnaliseAnual = análise anual), então o que está no slide
// é o que o gestor vê no aplicativo. O que é texto de análise (estratégias, motivos, oportunidades) não existe no banco: vai como espaço
// em vermelho para escrever. Os slides resultantes são comuns: dá para editar texto, números, fonte, cor e posição de tudo.
import { calcularAnaliseAnual } from "./analiseAnual";
import { MESES, modeloReuniaoMensal, novoId, novoSlide, type Bloco, type BlocoMetricas, type BlocoTexto, type BlocoTabela, type Slide } from "./apresentacao";
import { calcularResumoCanais, isoDoMesRef, parseCurrency, type BancoDash, type ResumoCanal } from "./resumoCanais";
import { calcularRoas, calcularRoi, formatarRoas, formatarRoi } from "./roi";

const MES_CURTO = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const chaveCanal = (v: any) => { const n = norm(v); return n.includes("magazine luiza") || n.includes("magalu") ? "magalu" : n; };
const mesIsoDe = (ano: number, m: number) => `${ano}-${String(m).padStart(2, "0")}`;

export const brl = (v: number) => `R$ ${(Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pct = (v: number | null | undefined, casas = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);
const pctSinal = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${pct(v)}`);
const inteiro = (v: number) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** "2026-11" -> "Novembro/2026" */
export const rotuloDoMes = (mesIso: string) => `${MESES[Number(mesIso.slice(5, 7)) - 1] || ""}/${mesIso.slice(0, 4)}`;

const metricas = (itens: [string, string][]): BlocoMetricas => ({ id: novoId(), tipo: "metricas", itens: itens.map(([rotulo, valor]) => ({ rotulo, valor })) });
const texto = (t: string, extra: Partial<BlocoTexto> = {}): BlocoTexto => ({ id: novoId(), tipo: "texto", titulo: "", texto: t, cor: "normal", tamanho: "m", centralizar: false, ...extra });
const aEscrever = (t: string, titulo: string): BlocoTexto => texto(t, { titulo, cor: "vermelho" });
const tabela = (colunas: string[], linhas: string[][], destacarUltima = false): BlocoTabela => ({ id: novoId(), tipo: "tabela", colunas, linhas, destacarUltima });
const conteudo = (titulo: string, subtitulo: string, blocos: Bloco[]): Slide => ({ ...novoSlide("conteudo"), titulo, subtitulo, blocos });
const cortar = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

interface AdsCanal { investimento: number; retorno: number; unidades: number; margem: number; temMargem: boolean }

/** Lançamentos do Adsense (ads_campanhas_lancamentos) do mês, somados por canal. */
function adsDoMes(db: BancoDash, mesIso: string): Map<string, AdsCanal> {
  const m = new Map<string, AdsCanal>();
  for (const l of db.ads_campanhas_lancamentos || []) {
    if (isoDoMesRef(l.mes_referencia) !== mesIso) continue;
    const k = chaveCanal(l.canal);
    const a = m.get(k) || { investimento: 0, retorno: 0, unidades: 0, margem: 0, temMargem: false };
    a.investimento += parseCurrency(l.investimento);
    a.retorno += parseCurrency(l.retorno_bruto ?? l.faturamento_total);
    a.unidades += parseCurrency(l.unidades_vendidas);
    if (l.margem_liquida_rs !== null && l.margem_liquida_rs !== undefined && l.margem_liquida_rs !== "") { a.margem += parseCurrency(l.margem_liquida_rs); a.temMargem = true; }
    m.set(k, a);
  }
  return m;
}

/** Budget (soma das metas mensais cadastradas em tb_metas) do ano, por canal. */
function budgetPorCanal(db: BancoDash, ano: number, oficiais: Set<string>): Map<string, { canal: string; budget: number }> {
  const m = new Map<string, { canal: string; budget: number }>();
  for (const g of db.tb_metas || []) {
    if (!isoDoMesRef(g.mes_referencia).startsWith(String(ano))) continue;
    const k = chaveCanal(g.canal);
    if (!oficiais.has(k)) continue;
    const e = m.get(k) || { canal: String(g.canal).trim(), budget: 0 };
    e.budget += parseCurrency(g.meta_valor);
    m.set(k, e);
  }
  return m;
}

export interface ResumoGeracao { slides: Slide[]; mesRotulo: string; canais: number; avisos: string[] }

export function montarReuniaoMensal(db: BancoDash, mesIso: string, agora: Date = new Date()): ResumoGeracao {
  const ano = Number(mesIso.slice(0, 4)), mes = Number(mesIso.slice(5, 7));
  const mesRotulo = rotuloDoMes(mesIso), M = mesRotulo.toUpperCase();
  const nomeMes = (MESES[mes - 1] || "").toUpperCase();
  const avisos: string[] = [];
  // O mês escolhido é tratado como o "mês corrente" dos cálculos: se já passou, vale o último dia dele (acumulado do ano vai até ele).
  const fimDoMes = new Date(Date.UTC(ano, mes, 0, 15));
  const ag = fimDoMes.getTime() < agora.getTime() ? fimDoMes : agora;

  const resumo = calcularResumoCanais(db, mesIso, ag);
  const anual = calcularAnaliseAnual(db, ano, { canal: "TODOS", modalidade: "TODAS" }, ag);
  const ads = adsDoMes(db, mesIso);
  const ativos = resumo.filter((r) => r.faturadoBruto > 0 || r.metaMes > 0 || r.adsGasto > 0).sort((a, b) => b.faturadoComRedutor - a.faturadoComRedutor);
  if (!resumo.length || !ativos.length) avisos.push("Não há vendas nem metas lançadas neste mês: os números saíram zerados.");

  // ---- totais do mês
  const soma = (f: (r: ResumoCanal) => number) => resumo.reduce((t, r) => t + f(r), 0);
  const receita = soma((r) => r.faturadoComRedutor), bruto = soma((r) => r.faturadoBruto), lucro = soma((r) => r.lucroLiquidoReal);
  const metaMes = soma((r) => r.metaMes), adsMes = soma((r) => r.adsGasto), devMes = soma((r) => r.devolucoesValor), cancMes = soma((r) => r.canceladosValor);
  const pedidos = soma((r) => r.pedidos);
  const margemMes = bruto > 0 ? (lucro / bruto) * 100 : null;

  // ---- acumulado do ano (margem e Ads: soma dos meses de janeiro até o escolhido, cada um pelo mesmo cálculo mensal)
  let lucroAno = 0, brutoAno = 0, adsAno = 0;
  for (let m = 1; m <= mes; m++) {
    const linhas = m === mes ? resumo : calcularResumoCanais(db, mesIsoDe(ano, m), ag, undefined, { produtosLimite: 0 });
    for (const r of linhas) { lucroAno += r.lucroLiquidoReal; brutoAno += r.faturadoBruto; adsAno += r.adsGasto; }
  }
  const margemAno = brutoAno > 0 ? (lucroAno / brutoAno) * 100 : null;

  // ---- budget anual
  const restantes = 12 - mes;
  const faltam = Math.max(0, anual.metaAno - anual.acumulado);
  if (!(anual.metaAno > 0)) avisos.push(`Não há metas (budget) lançadas para ${ano} em Regras/Metas: o budget anual saiu zerado.`);
  const textoProgresso = anual.metaAno > 0
    ? (faltam > 0
      ? `Faltam ${brl(faltam)} para o budget do ano${restantes > 0 ? `; em ${restantes} ${restantes === 1 ? "mês restante" : "meses restantes"} são ${brl(faltam / restantes)} por mês.` : "."}`
      : `Budget do ano superado em ${brl(anual.acumulado - anual.metaAno)}.`)
    : "";

  const slides: Slide[] = [];
  slides.push({ ...novoSlide("capa"), titulo: "REUNIÃO MENSAL – E-COMMERCE", subtitulo: mesRotulo });

  slides.push(conteudo(`BUDGET ANUAL ${ano}`, `POSIÇÃO ATÉ ${nomeMes}/${ano}`, [
    { id: novoId(), tipo: "progresso", rotulo: `FATURAMENTO ATINGIDO ATÉ ${nomeMes}`, atual: anual.acumulado, meta: anual.metaAno, formato: "moeda", texto: textoProgresso },
    metricas([["BUDGET ANUAL", brl(anual.metaAno)], ["ATINGIDO ATÉ AGORA", brl(anual.acumulado)], ["% DO BUDGET", pct(anual.progressoMetaAnoPct)], ["FALTA ATINGIR", brl(faltam)]]),
    metricas([[`META ACUMULADA ATÉ ${nomeMes}`, brl(anual.metaAcumulada)], ["% DA META ACUMULADA", pct(anual.progressoMetaPct)], [restantes > 0 ? `NECESSÁRIO POR MÊS (${restantes} ${restantes === 1 ? "RESTANTE" : "RESTANTES"})` : "NECESSÁRIO POR MÊS", restantes > 0 ? brl(faltam / restantes) : "—"], ["PROJEÇÃO DO ANO (RITMO ATUAL)", anual.projecaoAnual === null ? "—" : brl(anual.projecaoAnual)]]),
  ]));

  slides.push(conteudo("BUDGET ANUAL – META × REALIZADO POR MÊS", String(ano), [{
    id: novoId(), tipo: "grafico", titulo: "", estilo: "barras", formato: "moeda", rotulos: MES_CURTO,
    series: [
      { nome: "Meta do mês", valores: anual.meses.map((x) => Math.round(x.meta)), cor: "#b9b9b9" },
      { nome: "Realizado", valores: anual.meses.map((x) => (x.contado ? Math.round(x.faturado) : 0)), cor: "#111111" },
    ],
  }]));

  // budget por canal
  const oficiais = new Set(resumo.map((r) => chaveCanal(r.canal)));
  const budgets = budgetPorCanal(db, ano, oficiais);
  const feito = new Map(anual.canais.map((c) => [chaveCanal(c.canal), c.faturado]));
  const chaves = new Set<string>([...Array.from(budgets.keys()), ...Array.from(feito.keys())]);
  const linhasCanal = Array.from(chaves).map((k) => {
    const b = budgets.get(k)?.budget || 0, f = feito.get(k) || 0;
    const nome = budgets.get(k)?.canal || resumo.find((r) => chaveCanal(r.canal) === k)?.canal || k;
    return { nome, b, f };
  }).filter((x) => x.b > 0 || x.f > 0).sort((a, b) => b.f - a.f);
  const totB = linhasCanal.reduce((t, x) => t + x.b, 0), totF = linhasCanal.reduce((t, x) => t + x.f, 0);
  slides.push(conteudo("BUDGET ANUAL – POR CANAL", `ATÉ ${nomeMes}/${ano}`, [
    tabela(["CANAL", "BUDGET ANUAL", "ATINGIDO", "% ATINGIDO", "FALTA ATINGIR"], [
      ...linhasCanal.map((x) => [x.nome, brl(x.b), brl(x.f), x.b > 0 ? pct((x.f / x.b) * 100) : "—", x.b > 0 ? brl(Math.max(0, x.b - x.f)) : "—"]),
      ["TOTAL", brl(totB), brl(totF), totB > 0 ? pct((totF / totB) * 100) : "—", totB > 0 ? brl(Math.max(0, totB - totF)) : "—"],
    ], true),
  ]));

  // ---- resultado do mês / acumulado / quadro por canal
  slides.push(conteudo("RESULTADO DO MÊS", M, [
    metricas([["RECEITA TOTAL", brl(receita)], ["META DO MÊS", brl(metaMes)], ["% DA META", metaMes > 0 ? pct((receita / metaMes) * 100) : "—"], ["MARGEM LÍQUIDA", pct(margemMes)]]),
    metricas([["INVESTIMENTO EM ADS", brl(adsMes)], ["DEVOLUÇÕES", brl(devMes)], ["PEDIDOS", inteiro(pedidos)], ["TICKET MÉDIO", brl(pedidos > 0 ? bruto / pedidos : 0)]]),
  ]));
  slides.push(conteudo("RESULTADO ACUMULADO", `JANEIRO A ${nomeMes}/${ano}`, [
    metricas([["RECEITA TOTAL", brl(anual.acumulado)], ["META ACUMULADA", brl(anual.metaAcumulada)], ["% DA META", pct(anual.progressoMetaPct)], ["MARGEM LÍQUIDA", pct(margemAno)]]),
    metricas([["INVESTIMENTO EM ADS", brl(adsAno)], ["MESMO PERÍODO DO ANO ANTERIOR", anual.acumuladoAnoAnterior === null ? "—" : brl(anual.acumuladoAnoAnterior)], ["VARIAÇÃO", pctSinal(anual.variacaoPct)], ["TICKET MÉDIO", brl(anual.ticketMedio)]]),
  ]));
  slides.push(conteudo("RESULTADO POR CANAL", M, [tabela(
    ["CANAL", "FATURAMENTO", "META", "% META", "MARGEM LÍQ.", "ADS", "ROI ADS"],
    [
      ...ativos.map((r) => { const a = ads.get(chaveCanal(r.canal)); return [r.canal, brl(r.faturadoComRedutor), r.metaMes > 0 ? brl(r.metaMes) : "—", r.metaMes > 0 ? pct((r.faturadoComRedutor / r.metaMes) * 100) : "—", pct(r.margemLiquidaPct), brl(r.adsGasto), a?.temMargem ? formatarRoi(calcularRoi(a.margem, a.investimento)) : "—"]; }),
      ["TOTAL", brl(receita), metaMes > 0 ? brl(metaMes) : "—", metaMes > 0 ? pct((receita / metaMes) * 100) : "—", pct(margemMes), brl(adsMes), "—"],
    ], true)]));

  // ---- itens do modelo que não vêm do banco (prints, próximos passos)
  const modelo = modeloReuniaoMensal(mesRotulo);
  const doModelo = (titulo: string) => modelo.find((s) => s.titulo === titulo);
  for (const t of ["CADASTROS", "PRÓXIMOS PASSOS – PRINCIPAIS AÇÕES DO MÊS", "RESULTADOS E AÇÕES POR CANAL"]) { const s = doModelo(t); if (s) slides.push(s); }

  // ---- 3 slides por canal (só e-commerce com movimento no mês)
  const digitais = ativos.filter((r) => !r.isFisico && (r.faturadoBruto > 0 || r.adsGasto > 0));
  for (const r of digitais) {
    const NOME = r.canal.toUpperCase();
    const a = ads.get(chaveCanal(r.canal));
    const roas = a && a.investimento > 0 ? calcularRoas(a.retorno, a.investimento) : null;
    const top = r.topProdutos.slice(0, 4);
    slides.push(conteudo(`RESULTADO DO MÊS – ${NOME}`, M, [
      metricas([["RECEITA TOTAL", brl(r.faturadoComRedutor)], ["META DO MÊS", r.metaMes > 0 ? brl(r.metaMes) : "—"], ["% DA META", r.metaMes > 0 ? pct((r.faturadoComRedutor / r.metaMes) * 100) : "—"], ["MARGEM BRUTA", pct(r.margemBrutaPct)]]),
      metricas([["INVESTIMENTO", brl(r.adsGasto)], ["FAT. VIA ADS", a && a.retorno > 0 ? brl(a.retorno) : "—"], ["MARGEM LÍQ.", pct(r.margemLiquidaPct)], ["ROI", a?.temMargem ? formatarRoi(calcularRoi(a.margem, a.investimento)) : "—"]]),
      ...(top.length ? [tabela(["PRODUTOS QUE MAIS VENDERAM", "QTD", "FATURAMENTO"], top.map((p) => [cortar(p.produto || p.sku, 52), inteiro(p.qtd), brl(p.faturamento)]))] : []),
    ]));
    slides.push(conteudo(`ESTRATÉGIAS DO MÊS – ${NOME}`, M, [
      aEscrever("[descreva as principais ações feitas no mês]", "PRINCIPAIS ESTRATÉGIAS DO MÊS"),
      aEscrever("[qual ação teve o maior efeito no resultado]", "ESTRATÉGIA DE MAIOR EFEITO"),
      aEscrever("[por que funcionou / o que aprendemos]", "MOTIVO"),
    ]));
    const leitura = a && a.investimento > 0 && a.retorno > 0
      ? `O ADS de ${r.canal} representou ${inteiro(a.unidades)} de ${inteiro(r.unidades)} vendas (${pct(r.unidades > 0 ? (a.unidades / r.unidades) * 100 : null)}), somando ${brl(a.retorno)} em faturamento.`
      : r.adsGasto > 0 ? `Houve ${brl(r.adsGasto)} investidos em Ads, mas o faturamento gerado pelos anúncios não está lançado no Adsense.` : "Sem investimento em Ads lançado neste mês.";
    slides.push(conteudo(`ADS E OPORTUNIDADES – ${NOME}`, M, [
      metricas([["INVESTIMENTO", brl(r.adsGasto)], ["FAT. VIA ADS", a && a.retorno > 0 ? brl(a.retorno) : "—"], ["ROAS", formatarRoas(roas)], ["ACOS", a && a.retorno > 0 ? pct((a.investimento / a.retorno) * 100) : "—"]]),
      texto(leitura, { titulo: "LEITURA" }),
      aEscrever("[oportunidades identificadas para o próximo mês]", "OPORTUNIDADES"),
    ]));
  }

  // ---- devoluções / marketing / tendência
  const comDev = ativos.filter((r) => r.devolucoesValor > 0 || r.canceladosValor > 0);
  slides.push(conteudo("TROCAS E DEVOLUÇÕES", M, [
    metricas([["VALORES DO MÊS", brl(devMes)], ["% DO FATURAMENTO", pct(bruto > 0 ? (devMes / bruto) * 100 : null)], ["CANCELAMENTOS", brl(cancMes)]]),
    tabela(["CANAL", "DEVOLUÇÕES", "% DO FAT.", "CANCELAMENTOS"], [
      ...comDev.map((r) => [r.canal, brl(r.devolucoesValor), pct(r.faturadoBruto > 0 ? (r.devolucoesValor / r.faturadoBruto) * 100 : null), brl(r.canceladosValor)]),
      ["TOTAL", brl(devMes), pct(bruto > 0 ? (devMes / bruto) * 100 : null), brl(cancMes)],
    ], true),
    aEscrever("[ações para reduzir as devoluções]", "PLANO DE AÇÃO PARA REDUÇÃO DAS DEVOLUÇÕES"),
  ]));
  for (const t of ["MARKETING", "TENDÊNCIA PARA O VERÃO"]) { const s = doModelo(t); if (s) slides.push(s); }

  return { slides, mesRotulo, canais: digitais.length, avisos };
}
