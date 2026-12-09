// Apresentação Time > "Gerar apresentação do mês": monta os slides da Reunião Mensal de E-commerce no estilo do modelo (Resultado por Canal),
// já preenchidos com os números do banco, em visual moderno (slide.tema = "moderno"). Os textos de estratégia vêm do descritivo via IA (TextosIA).
// Usa os MESMOS cálculos das telas (calcularResumoCanais = Início/Dashboard; calcularAnaliseAnual = análise anual), então o que está no slide
// é o que o gestor vê no aplicativo. O que é texto de análise (estratégias, motivos, oportunidades) não existe no banco: vai como espaço
// em vermelho para escrever. Os slides resultantes são comuns: dá para editar texto, números, fonte, cor e posição de tudo.
import { calcularAnaliseAnual } from "./analiseAnual";
import { MESES, novoId, novoSlide, type Bloco, type BlocoCartao, type BlocoGrafico, type BlocoLista, type BlocoTabela, type Pos, type Slide } from "./apresentacao";
import type { FatosCanal, FatosMes, FatosProdutoAds, TextoCanalIA, TextosIA } from "./iaApresentacao";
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

const cortar = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
/** "R$ 482,3 mil", "R$ 1,53 mi", "R$ 850" (como no modelo) */
export const brlCurto = (v: number) => {
  const a = Math.abs(v), n = (x: number, c: number) => x.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
  return `${v < 0 ? "-" : ""}R$ ${a >= 1e6 ? `${n(a / 1e6, 2)} mi` : a >= 1e3 ? `${n(a / 1e3, 1)} mil` : n(a, 0)}`;
};
const X = 100, LARG = 1720, GAP = 30, TOPO = 270, FUNDO = 1020;
/** n colunas lado a lado ocupando a largura útil: devolve {x, w} de cada uma */
const colunas = (n: number, larguras?: number[]) => {
  const ws = larguras || Array.from({ length: n }, () => (LARG - GAP * (n - 1)) / n);
  let x = X; return ws.map((w) => { const c = { x: Math.round(x), w: Math.round(w) }; x += w + GAP; return c; });
};

const cartao = (c: Partial<BlocoCartao>): BlocoCartao => ({ id: novoId(), tipo: "cartao", rotulo: "", titulo: "", valor: "", chip: "", tom: "neutro", detalhe: "", tags: [], texto: "", escuro: false, ...c });
const lista = (titulo: string, itens: { titulo: string; detalhe?: string }[], numerada = true): BlocoLista => ({ id: novoId(), tipo: "lista", titulo, numerada, itens: itens.map((i) => ({ titulo: i.titulo, detalhe: i.detalhe || "" })) });
const tabela = (titulo: string, colunasT: string[], linhas: string[][], destacarUltima = false): BlocoTabela => ({ id: novoId(), tipo: "tabela", titulo, colunas: colunasT, linhas, destacarUltima });
const curva = (titulo: string, rotulos: string[], valores: number[]): BlocoGrafico => ({ id: novoId(), tipo: "grafico", titulo, estilo: "linha", formato: "moeda", rotulos, series: [{ nome: "Faturamento bruto", valores, cor: "#0b0b0b" }] });

/** Slide moderno de posição livre: cada bloco com sua posição no palco 1920x1080 (dá para arrastar e redimensionar no editor). */
function slideModerno(titulo: string, subtitulo: string, itens: [Bloco, Pos][], estilos: Record<string, { tamanho?: number }> = {}): Slide {
  const posicoes: Record<string, Pos> = {};
  for (const [b, p] of itens) posicoes[b.id] = p;
  return { ...novoSlide("conteudo"), titulo, subtitulo, blocos: itens.map(([b]) => b), posicoes, tema: "moderno", estilos: estilos as Slide["estilos"] };
}
/** capa e seção modernas */
const capaModerna = (titulo: string, subtitulo: string): Slide => ({ ...novoSlide("capa"), titulo, subtitulo, tema: "moderno" });
const secaoModerna = (titulo: string): Slide => ({ ...novoSlide("secao"), titulo, tema: "moderno" });
/** slide moderno em layout automático (ex.: só imagens) */
const slideAuto = (titulo: string, subtitulo: string, blocos: Bloco[]): Slide => ({ ...novoSlide("conteudo"), titulo, subtitulo, blocos, tema: "moderno" });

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

/** Anúncios do mês de um canal, somados por produto (SKU; sem SKU, pelo nome do anúncio), do maior faturamento via Ads para o menor. */
function adsPorProduto(db: BancoDash, mesIso: string, chave: string, r: ResumoCanal): FatosProdutoAds[] {
  const porSku = new Map(r.topProdutos.map((p) => [norm(p.sku), p]));
  const m = new Map<string, { nome: string; sku: string; un: number; fat: number }>();
  for (const l of db.ads_campanhas_lancamentos || []) {
    if (isoDoMesRef(l.mes_referencia) !== mesIso || chaveCanal(l.canal) !== chave) continue;
    const sku = norm(l.sku), nome = String(l.nome_anuncio ?? "").trim();
    const k = sku || norm(nome);
    if (!k) continue;
    const e = m.get(k) || { nome, sku, un: 0, fat: 0 };
    if (!e.nome && nome) e.nome = nome;
    e.un += parseCurrency(l.unidades_vendidas);
    e.fat += parseCurrency(l.retorno_bruto ?? l.faturamento_total);
    m.set(k, e);
  }
  return Array.from(m.values()).filter((e) => e.un > 0 || e.fat > 0).sort((a, b) => b.fat - a.fat).slice(0, 3).map((e) => {
    const p = e.sku ? porSku.get(e.sku) : undefined;
    // se o Adsense lançou mais unidades que as vendas do banco (anúncio de outra conta, mês cruzado...), o total não é confiável: fica sem "% via Ads"
    return { produto: p?.produto || e.nome || e.sku, unidadesAds: e.un, unidadesTotal: p && p.qtd >= e.un ? p.qtd : null, faturamentoAds: e.fat };
  });
}

export interface ResumoGeracao { slides: Slide[]; mesRotulo: string; canais: number; avisos: string[]; fatos: FatosMes }

export function montarReuniaoMensal(db: BancoDash, mesIso: string, agora: Date = new Date(), textos?: TextosIA | null): ResumoGeracao {
  const ano = Number(mesIso.slice(0, 4)), mes = Number(mesIso.slice(5, 7));
  const mesRotulo = rotuloDoMes(mesIso), M = mesRotulo.toUpperCase();
  const nomeMes = (MESES[mes - 1] || "").toUpperCase();
  const avisos: string[] = [];
  // O mês escolhido é tratado como o "mês corrente" dos cálculos: se já passou, vale o último dia dele (acumulado do ano vai até ele).
  const fimDoMes = new Date(Date.UTC(ano, mes, 0, 15));
  const ag = fimDoMes.getTime() < agora.getTime() ? fimDoMes : agora;

  // resumo por mês (cache): o do mês escolhido com os produtos que mais venderam; os demais só para totais
  const cache = new Map<string, ResumoCanal[]>();
  const resumoDe = (iso: string) => {
    let r = cache.get(iso);
    if (!r) { r = calcularResumoCanais(db, iso, ag, undefined, { produtosLimite: iso === mesIso ? 60 : 0 }); cache.set(iso, r); }
    return r;
  };
  const isoRelativo = (delta: number) => { const t = ano * 12 + (mes - 1) + delta; return mesIsoDe(Math.floor(t / 12), (t % 12) + 1); };
  const mesAntIso = isoRelativo(-1), mesAntNome = MESES[Number(mesAntIso.slice(5, 7)) - 1] || "mês anterior";

  const resumo = resumoDe(mesIso);
  const resumoAnt = resumoDe(mesAntIso);
  const anual = calcularAnaliseAnual(db, ano, { canal: "TODOS", modalidade: "TODAS" }, ag);
  const ads = adsDoMes(db, mesIso);
  const ativos = resumo.filter((r) => r.faturadoBruto > 0 || r.metaMes > 0 || r.adsGasto > 0).sort((a, b) => b.faturadoBruto - a.faturadoBruto);
  if (!resumo.length || !ativos.length) avisos.push("Não há vendas nem metas lançadas neste mês: os números saíram zerados.");

  // ---- totais do mês e do mês anterior
  const soma = (rs: ResumoCanal[], f: (r: ResumoCanal) => number) => rs.reduce((t, r) => t + f(r), 0);
  const receita = soma(resumo, (r) => r.faturadoComRedutor), bruto = soma(resumo, (r) => r.faturadoBruto), lucro = soma(resumo, (r) => r.lucroLiquidoReal);
  const metaMes = soma(resumo, (r) => r.metaMes), adsMes = soma(resumo, (r) => r.adsGasto), devMes = soma(resumo, (r) => r.devolucoesValor), cancMes = soma(resumo, (r) => r.canceladosValor);
  const pedidos = soma(resumo, (r) => r.pedidos);
  const margemMes = bruto > 0 ? (lucro / bruto) * 100 : null;
  const brutoAnt = soma(resumoAnt, (r) => r.faturadoBruto), lucroAnt = soma(resumoAnt, (r) => r.lucroLiquidoReal);
  const margemAnt = brutoAnt > 0 ? (lucroAnt / brutoAnt) * 100 : null;
  const variacao = (atual: number, ant: number) => (ant > 0 ? ((atual - ant) / ant) * 100 : null);

  // ---- acumulado do ano (margem e Ads: soma dos meses de janeiro até o escolhido, cada um pelo mesmo cálculo mensal)
  let lucroAno = 0, brutoAno = 0, adsAno = 0;
  for (let m = 1; m <= mes; m++) for (const r of resumoDe(mesIsoDe(ano, m))) { lucroAno += r.lucroLiquidoReal; brutoAno += r.faturadoBruto; adsAno += r.adsGasto; }
  const margemAno = brutoAno > 0 ? (lucroAno / brutoAno) * 100 : null;

  // ---- curva dos últimos 6 meses (faturamento bruto total e por canal); começa no primeiro mês com venda
  const isos6 = [-5, -4, -3, -2, -1, 0].map(isoRelativo);
  const rotulosCurva = isos6.map((iso) => MES_CURTO[Number(iso.slice(5, 7)) - 1]);
  const recorteCurva = (valores: number[]) => { const i = valores.findIndex((v) => v > 0); const ini = i < 0 ? 4 : Math.min(i, 4); return { rotulos: rotulosCurva.slice(ini), valores: valores.slice(ini).map((v) => Math.round(v)) }; };
  const curvaTotal = recorteCurva(isos6.map((iso) => soma(resumoDe(iso), (r) => r.faturadoBruto)));

  const ehPos = (v: number | null) => (v === null ? "neutro" : v >= 0 ? "pos" : "neg");
  const cartaoCresc = (atual: number, ant: number, rotulo = "Crescimento vs mês anterior"): BlocoCartao => {
    const v = variacao(atual, ant);
    return cartao({
      rotulo, escuro: true, valor: v === null ? "—" : pctSinal(v), chip: v === null ? "" : v >= 0 ? "Alta" : "Queda", tom: ehPos(v),
      detalhe: v === null ? `Sem vendas em ${mesAntNome.toLowerCase()}` : `${v >= 0 ? "Alta" : "Queda"} de ${brlCurto(Math.abs(atual - ant))}`,
    });
  };

  // ---- budget anual
  const restantes = 12 - mes;
  const faltam = Math.max(0, anual.metaAno - anual.acumulado);
  if (!(anual.metaAno > 0)) avisos.push(`Não há metas (budget) lançadas para ${ano} em Regras/Metas: o budget anual saiu zerado.`);
  const textoProgresso = anual.metaAno > 0
    ? (faltam > 0
      ? `Faltam ${brl(faltam)}${restantes > 0 ? `; em ${restantes} ${restantes === 1 ? "mês restante" : "meses restantes"} são ${brl(faltam / restantes)} por mês.` : "."}`
      : `Budget do ano superado em ${brl(anual.acumulado - anual.metaAno)}.`)
    : "";

  const slides: Slide[] = [];
  slides.push(capaModerna("REUNIÃO MENSAL – E-COMMERCE", mesRotulo));

  // 1) BUDGET ANUAL
  {
    const c4 = colunas(4);
    const prog: Bloco = { id: novoId(), tipo: "progresso", rotulo: `Faturamento atingido até ${(MESES[mes - 1] || "").toLowerCase()} · budget ${ano}`, atual: anual.acumulado, meta: anual.metaAno, formato: "moeda", texto: textoProgresso };
    const a = [
      cartao({ rotulo: "Budget anual", valor: brlCurto(anual.metaAno) }),
      cartao({ rotulo: "Atingido até agora", valor: brlCurto(anual.acumulado) }),
      cartao({ rotulo: "Falta atingir", valor: brlCurto(faltam) }),
      cartao({ rotulo: "Projeção do ano", valor: anual.projecaoAnual === null ? "—" : brlCurto(anual.projecaoAnual) }),
    ];
    const b2 = [
      cartao({ rotulo: "Meta acumulada", valor: brlCurto(anual.metaAcumulada) }),
      cartao({ rotulo: "% da meta acumulada", valor: pct(anual.progressoMetaPct), escuro: true }),
      cartao({ rotulo: "Necessário por mês", valor: restantes > 0 ? brlCurto(faltam / restantes) : "—" }),
      cartao({ rotulo: "% do budget anual", valor: pct(anual.progressoMetaAnoPct), escuro: true }),
    ];
    slides.push(slideModerno(`BUDGET ANUAL ${ano}`, `Posição até ${(MESES[mes - 1] || "").toLowerCase()}/${ano}`, [
      [prog, { x: X, y: TOPO, w: LARG, h: 330 }],
      ...a.map((b, i) => [b, { x: c4[i].x, y: 620, w: c4[i].w, h: 190 }] as [Bloco, Pos]),
      ...b2.map((b, i) => [b, { x: c4[i].x, y: 830, w: c4[i].w, h: 190 }] as [Bloco, Pos]),
    ]));
  }

  slides.push(slideModerno("BUDGET ANUAL – META × REALIZADO", String(ano), [[{
    id: novoId(), tipo: "grafico", titulo: "Meta do mês e faturamento realizado, mês a mês", estilo: "barras", formato: "moeda", rotulos: MES_CURTO,
    series: [
      { nome: "Meta do mês", valores: anual.meses.map((x) => Math.round(x.meta)), cor: "#c9c9c4" },
      { nome: "Realizado", valores: anual.meses.map((x) => (x.contado ? Math.round(x.faturado) : 0)), cor: "#0b0b0b" },
    ],
  }, { x: X, y: TOPO, w: LARG, h: FUNDO - TOPO }]]));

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
  {
    const t = tabela("Budget anual e quanto já foi atingido por canal", ["Canal", "Budget anual", "Atingido", "% atingido", "Falta atingir"], [
      ...linhasCanal.map((x) => [x.nome, brl(x.b), brl(x.f), x.b > 0 ? pct((x.f / x.b) * 100) : "—", x.b > 0 ? brl(Math.max(0, x.b - x.f)) : "—"]),
      ["Total", brl(totB), brl(totF), totB > 0 ? pct((totF / totB) * 100) : "—", totB > 0 ? brl(Math.max(0, totB - totF)) : "—"],
    ], true);
    slides.push(slideModerno("BUDGET ANUAL – POR CANAL", `Até ${(MESES[mes - 1] || "").toLowerCase()}/${ano}`, [[t, { x: X, y: TOPO, w: LARG }]], linhasCanal.length > 9 ? { [t.id]: { tamanho: 0.82 } } : {}));
  }

  // 2) RESULTADO DO MÊS (total)
  {
    const c3 = colunas(3), curvaPos = colunas(2, [1100, 590]);
    const fat = cartao({ rotulo: "Faturamento bruto", valor: brlCurto(bruto), detalhe: brutoAnt > 0 ? `${mesAntNome}: ${brlCurto(brutoAnt)}` : "" });
    const mg = cartao({ rotulo: "Margem líquida", valor: pct(margemMes), detalhe: `${brlCurto(lucro)}${margemAnt !== null ? ` · ${mesAntNome}: ${pct(margemAnt)}` : ""}` });
    const meta = cartao({ rotulo: "Meta do mês", valor: metaMes > 0 ? pct((receita / metaMes) * 100) : "—", detalhe: metaMes > 0 ? `Meta ${brlCurto(metaMes)} · realizado ${brlCurto(receita)}` : "Sem meta lançada para o mês" });
    const adsC = cartao({ rotulo: "Investimento em Ads", valor: brlCurto(adsMes), detalhe: bruto > 0 ? `${pct((adsMes / bruto) * 100)} do faturamento (TACOS)` : "" });
    slides.push(slideModerno("RESULTADO DO MÊS", M, [
      [fat, { x: c3[0].x, y: TOPO, w: c3[0].w, h: 250 }], [mg, { x: c3[1].x, y: TOPO, w: c3[1].w, h: 250 }], [cartaoCresc(bruto, brutoAnt), { x: c3[2].x, y: TOPO, w: c3[2].w, h: 250 }],
      [curva("Curva de crescimento · faturamento bruto", curvaTotal.rotulos, curvaTotal.valores), { x: curvaPos[0].x, y: 550, w: curvaPos[0].w, h: 470 }],
      [meta, { x: curvaPos[1].x, y: 550, w: curvaPos[1].w, h: 220 }], [adsC, { x: curvaPos[1].x, y: 800, w: curvaPos[1].w, h: 220 }],
    ]));
  }

  // 3) RESULTADO ACUMULADO
  {
    const c3 = colunas(3);
    const l1 = [
      cartao({ rotulo: "Receita acumulada no ano", valor: brlCurto(anual.acumulado), detalhe: `Janeiro a ${(MESES[mes - 1] || "").toLowerCase()}/${ano}` }),
      cartao({ rotulo: "% da meta acumulada", valor: pct(anual.progressoMetaPct), detalhe: `Meta acumulada ${brlCurto(anual.metaAcumulada)}`, escuro: true }),
      cartao({ rotulo: "Margem líquida acumulada", valor: pct(margemAno), detalhe: brlCurto(lucroAno) }),
    ];
    const l2 = [
      cartao({ rotulo: "Mesmo período do ano anterior", valor: anual.acumuladoAnoAnterior === null ? "—" : brlCurto(anual.acumuladoAnoAnterior), chip: anual.variacaoPct === null ? "" : pctSinal(anual.variacaoPct), tom: ehPos(anual.variacaoPct) }),
      cartao({ rotulo: "Investimento em Ads", valor: brlCurto(adsAno), detalhe: brutoAno > 0 ? `${pct((adsAno / brutoAno) * 100)} do faturamento (TACOS)` : "" }),
      cartao({ rotulo: "Ticket médio", valor: brl(anual.ticketMedio) }),
    ];
    slides.push(slideModerno("RESULTADO ACUMULADO", `Janeiro a ${(MESES[mes - 1] || "").toLowerCase()}/${ano}`, [
      ...l1.map((b, i) => [b, { x: c3[i].x, y: TOPO, w: c3[i].w, h: 330 }] as [Bloco, Pos]),
      ...l2.map((b, i) => [b, { x: c3[i].x, y: 630, w: c3[i].w, h: 330 }] as [Bloco, Pos]),
    ]));
  }

  // ---- fatos por canal (para a IA e para os slides)
  const digitais = ativos.filter((r) => !r.isFisico && (r.faturadoBruto > 0 || r.adsGasto > 0));
  const fatosCanais: FatosCanal[] = digitais.map((r) => {
    const k = chaveCanal(r.canal), a = ads.get(k), ant = resumoAnt.find((x) => chaveCanal(x.canal) === k);
    const inv = a && a.investimento > 0 ? a.investimento : r.adsGasto, ret = a?.retorno || 0;
    const top = r.topProdutos[0];
    return {
      chave: k, canal: r.canal, faturamento: Math.round(r.faturadoBruto), faturamentoMesAnterior: ant && ant.faturadoBruto > 0 ? Math.round(ant.faturadoBruto) : null,
      variacaoPct: ant ? variacao(r.faturadoBruto, ant.faturadoBruto) : null,
      margemLiquidaPct: r.faturadoBruto > 0 ? r.margemLiquidaPct : null, margemLiquidaRs: Math.round(r.lucroLiquidoReal),
      margemMesAnteriorPct: ant && ant.faturadoBruto > 0 ? ant.margemLiquidaPct : null, pedidos: r.pedidos,
      produtoMaisVendido: top ? { nome: top.produto || top.sku, unidades: top.qtd, faturamento: Math.round(top.faturamento), pctDoCanal: r.faturadoBruto > 0 ? (top.faturamento / r.faturadoBruto) * 100 : null } : null,
      ads: inv > 0 || ret > 0 ? { investimento: Math.round(inv), faturamentoAds: Math.round(ret), roas: inv > 0 && ret > 0 ? calcularRoas(ret, inv) : null, acosPct: ret > 0 ? (inv / ret) * 100 : null, tacosPct: r.faturadoBruto > 0 ? (inv / r.faturadoBruto) * 100 : null, pctDoCanal: r.faturadoBruto > 0 && ret > 0 ? (ret / r.faturadoBruto) * 100 : null } : null,
      produtosAds: adsPorProduto(db, mesIso, k, r),
    };
  });
  const fatos: FatosMes = {
    mes: mesRotulo, canais: fatosCanais, devolucoesValor: Math.round(devMes), devolucoesPct: bruto > 0 ? (devMes / bruto) * 100 : null,
    totais: {
      faturamentoBruto: Math.round(bruto), faturamentoBrutoMesAnterior: brutoAnt > 0 ? Math.round(brutoAnt) : null, margemLiquidaPct: margemMes, margemLiquidaRs: Math.round(lucro), pedidos,
      metaDoMes: Math.round(metaMes), investimentoAds: Math.round(adsMes), budgetAnual: Math.round(anual.metaAno), acumuladoNoAno: Math.round(anual.acumulado), investimentoAdsNoAno: Math.round(adsAno),
    },
  };
  const textoDe = (k: string): TextoCanalIA | undefined => textos?.canais?.[k];

  // 4) CADASTROS e PRÓXIMOS PASSOS (como no modelo)
  slides.push(slideAuto("CADASTROS", `Posição em ${M}`, [{ id: novoId(), tipo: "imagens", urls: [] }]));
  const passos = textos?.proximosPassos?.length ? textos.proximosPassos.map((t) => ({ titulo: t })) : [{ titulo: "[informar/validar valor de budget de campanhas do próximo mês]" }, { titulo: "[trazer eventuais proposições além do que já foi alinhado com a diretoria]" }];
  slides.push(slideModerno("PRÓXIMOS PASSOS – PRINCIPAIS AÇÕES DO MÊS", "", [[lista("Para a próxima reunião", passos), { x: X, y: 240, w: LARG }]]));

  // 5) RESULTADO DO MÊS – TODOS OS CANAIS
  {
    const linhas = ativos.map((r) => {
      const k = chaveCanal(r.canal), a = ads.get(k), ant = resumoAnt.find((x) => chaveCanal(x.canal) === k);
      const inv = a && a.investimento > 0 ? a.investimento : r.adsGasto;
      const v = ant ? variacao(r.faturadoBruto, ant.faturadoBruto) : null;
      return [r.canal, brlCurto(r.faturadoBruto), pctSinal(v), r.faturadoBruto > 0 ? pct(r.margemLiquidaPct) : "—", a && a.retorno > 0 && r.faturadoBruto > 0 ? pct((a.retorno / r.faturadoBruto) * 100) : "—", a && a.retorno > 0 && inv > 0 ? formatarRoas(calcularRoas(a.retorno, inv)) : "—"];
    });
    const retTot = Array.from(ads.values()).reduce((t, a) => t + a.retorno, 0);
    const t = tabela("Resumo dos canais (cada um tem 3 slides adiante)", ["Canal", "Faturamento bruto", `Vs ${mesAntNome.toLowerCase()}`, "Margem líquida", "% via Ads", "ROAS"], [
      ...linhas,
      ["Total", brlCurto(bruto), pctSinal(variacao(bruto, brutoAnt)), pct(margemMes), bruto > 0 && retTot > 0 ? pct((retTot / bruto) * 100) : "—", adsMes > 0 && retTot > 0 ? formatarRoas(calcularRoas(retTot, adsMes)) : "—"],
    ], true);
    slides.push(slideModerno("RESULTADO DO MÊS – TODOS OS CANAIS", M, [[t, { x: X, y: TOPO, w: LARG }]], linhas.length > 9 ? { [t.id]: { tamanho: 0.8 } } : {}));
  }

  slides.push(secaoModerna("RESULTADOS E AÇÕES POR CANAL"));

  // 6) três slides por canal
  digitais.forEach((r, idx) => {
    const f = fatosCanais[idx], NOME = r.canal.toUpperCase(), tx = textoDe(f.chave);
    const c3 = colunas(3), c2 = colunas(2, [1100, 590]), cD = colunas(2, [1000, 690]);
    const ant = resumoAnt.find((x) => chaveCanal(x.canal) === f.chave);
    const brutoAntCanal = ant?.faturadoBruto || 0;
    const serie = recorteCurva(isos6.map((iso) => resumoDe(iso).find((x) => chaveCanal(x.canal) === f.chave)?.faturadoBruto || 0));

    // slide 1: resultado
    const flexPct = r.pedidos > 0 ? (r.pedidosFlex / r.pedidos) * 100 : 0;
    const envio: Bloco = r.pedidosFlex > 0
      ? { id: novoId(), tipo: "grafico", titulo: "Modalidade de envio · % dos pedidos do mês", estilo: "horizontal", formato: "pct", rotulos: ["Flex", "Demais (Full, coleta, agência)"], series: [{ nome: "% dos pedidos", valores: [Math.round(flexPct * 10) / 10, Math.round((100 - flexPct) * 10) / 10], cor: "#0b0b0b" }] }
      : cartao({ rotulo: "Modalidade de envio que mais vendeu", titulo: "[preencher a modalidade e o % dos pedidos]", detalhe: "O banco registra só o frete Flex; Full e coleta não são lançados." });
    slides.push(slideModerno(`RESULTADO DO MÊS – ${NOME}`, M, [
      [cartao({ rotulo: "Faturamento bruto", valor: brlCurto(r.faturadoBruto), detalhe: brutoAntCanal > 0 ? `${mesAntNome}: ${brlCurto(brutoAntCanal)}` : "" }), { x: c3[0].x, y: TOPO, w: c3[0].w, h: 250 }],
      [cartao({ rotulo: "Margem líquida", valor: r.faturadoBruto > 0 ? pct(r.margemLiquidaPct) : "—", detalhe: `${brlCurto(r.lucroLiquidoReal)}${f.margemMesAnteriorPct !== null ? ` · ${mesAntNome}: ${pct(f.margemMesAnteriorPct)}` : ""}` }), { x: c3[1].x, y: TOPO, w: c3[1].w, h: 250 }],
      [cartaoCresc(r.faturadoBruto, brutoAntCanal), { x: c3[2].x, y: TOPO, w: c3[2].w, h: 250 }],
      [curva("Curva de crescimento · faturamento bruto", serie.rotulos, serie.valores), { x: c2[0].x, y: 550, w: c2[0].w, h: 470 }],
      [envio, { x: c2[1].x, y: 550, w: c2[1].w, h: 470 }],
    ]));

    // slide 2: estratégias
    const estr = tx?.estrategias?.length ? tx.estrategias.map((e) => ({ titulo: e.titulo, detalhe: e.resultado })) : [1, 2, 3, 4].map((n) => ({ titulo: `[ação ${n} do mês]`, detalhe: "[resultado medido]" }));
    const me = tx?.maiorEfeito;
    const top = f.produtoMaisVendido, pr = tx?.produto;
    slides.push(slideModerno(`ESTRATÉGIAS DO MÊS – ${NOME}`, M, [
      [lista("Estratégias adotadas no mês", estr), { x: cD[0].x, y: TOPO, w: cD[0].w, h: FUNDO - TOPO }],
      [cartao({ rotulo: "Estratégia de maior efeito", escuro: true, titulo: me?.titulo || "[qual ação teve o maior efeito]", valor: me?.destaque || "", texto: me?.explicacao || (me ? "" : "[número que mostra o efeito e por que funcionou]") }), { x: cD[1].x, y: TOPO, w: cD[1].w, h: 350 }],
      [cartao({
        rotulo: "Produto que mais vendeu", titulo: top ? cortar(top.nome, 46) : "[produto que mais vendeu]",
        detalhe: top ? `${inteiro(top.unidades)} unidades · ${brlCurto(top.faturamento)}${top.pctDoCanal !== null ? ` (${pct(top.pctDoCanal, 0)} do canal)` : ""}` : "",
        tags: pr?.tags || [], texto: pr?.motivo || "[motivo: promoção, live, rebate, catálogo…]",
      }), { x: cD[1].x, y: 650, w: cD[1].w, h: 370 }],
    ]));

    // slide 3: Ads e oportunidades
    const ad = f.ads;
    const prods = f.produtosAds;
    const leitura = prods.length
      ? (() => { const p = prods[0]; return p.unidadesTotal ? `Leitura: o ADS de ${p.produto} representou ${inteiro(p.unidadesAds)} de ${inteiro(p.unidadesTotal)} vendas (${pct((p.unidadesAds / p.unidadesTotal) * 100, 0)}), somando ${brlCurto(p.faturamentoAds)}.` : `Leitura: o ADS de ${p.produto} somou ${inteiro(p.unidadesAds)} vendas, ${brlCurto(p.faturamentoAds)}.`; })()
      : ad && ad.investimento > 0 ? `Houve ${brlCurto(ad.investimento)} investidos em Ads, mas não há anúncios por produto lançados no Adsense neste mês.` : "Sem investimento em Ads lançado neste mês.";
    const oport = tx?.oportunidades?.length ? tx.oportunidades.map((t) => ({ titulo: "", detalhe: t })) : [{ titulo: "", detalhe: "[oportunidades identificadas para o próximo mês]" }];
    const tProd = tabela("Efetividade do ADS por produto", ["Produto", "Via Ads", "Total", "% via Ads", "Faturamento Ads"],
      prods.length ? prods.map((p) => [cortar(p.produto, 34), inteiro(p.unidadesAds), p.unidadesTotal ? inteiro(p.unidadesTotal) : "—", p.unidadesTotal ? pct((p.unidadesAds / p.unidadesTotal) * 100, 0) : "—", brlCurto(p.faturamentoAds)]) : [["Sem anúncios por produto lançados no mês", "—", "—", "—", "—"]]);
    slides.push(slideModerno(`ADS E OPORTUNIDADES – ${NOME}`, M, [
      [cartao({ rotulo: "Investimento em Ads", valor: ad ? brlCurto(ad.investimento) : "R$ 0", detalhe: ad?.tacosPct != null ? `${pct(ad.tacosPct)} do faturamento (TACOS)` : "" }), { x: c3[0].x, y: TOPO, w: c3[0].w, h: 250 }],
      [cartao({ rotulo: "Faturamento via Ads", valor: ad && ad.faturamentoAds > 0 ? brlCurto(ad.faturamentoAds) : "—", detalhe: ad?.pctDoCanal != null ? `${pct(ad.pctDoCanal)} do faturamento do canal` : "Faturamento via Ads não lançado" }), { x: c3[1].x, y: TOPO, w: c3[1].w, h: 250 }],
      [cartao({ rotulo: "Resultado do Ads (ROAS)", escuro: true, valor: ad?.roas != null ? formatarRoas(ad.roas) : "—", detalhe: ad?.roas != null && ad.acosPct != null ? `ACOS ${pct(ad.acosPct)} · ${brl(ad.roas)} por R$ 1` : "" }), { x: c3[2].x, y: TOPO, w: c3[2].w, h: 250 }],
      [tProd, { x: cD[0].x, y: 550, w: cD[0].w }],
      [cartao({ texto: leitura }), { x: cD[0].x, y: 890, w: cD[0].w, h: 130 }],
      [lista("Oportunidades observadas", oport, false), { x: cD[1].x, y: 550, w: cD[1].w, h: 470 }],
    ]));
  });

  // 7) devoluções, marketing e tendência
  {
    const c3 = colunas(3), cD = colunas(2, [1100, 590]);
    const comDev = ativos.filter((r) => r.devolucoesValor > 0 || r.canceladosValor > 0);
    const t = tabela("Devoluções e cancelamentos por canal", ["Canal", "Devoluções", "% do fat.", "Cancelamentos"], [
      ...comDev.map((r) => [r.canal, brlCurto(r.devolucoesValor), pct(r.faturadoBruto > 0 ? (r.devolucoesValor / r.faturadoBruto) * 100 : null), brlCurto(r.canceladosValor)]),
      ["Total", brlCurto(devMes), pct(bruto > 0 ? (devMes / bruto) * 100 : null), brlCurto(cancMes)],
    ], true);
    const acoes = textos?.devolucoes?.length ? textos.devolucoes.map((x) => ({ titulo: "", detalhe: x })) : [{ titulo: "", detalhe: "[ações para reduzir as devoluções]" }];
    slides.push(slideModerno("TROCAS E DEVOLUÇÕES", M, [
      [cartao({ rotulo: "Devoluções do mês", valor: brlCurto(devMes) }), { x: c3[0].x, y: TOPO, w: c3[0].w, h: 210 }],
      [cartao({ rotulo: "% do faturamento", valor: pct(bruto > 0 ? (devMes / bruto) * 100 : null) }), { x: c3[1].x, y: TOPO, w: c3[1].w, h: 210 }],
      [cartao({ rotulo: "Cancelamentos", valor: brlCurto(cancMes) }), { x: c3[2].x, y: TOPO, w: c3[2].w, h: 210 }],
      [t, { x: cD[0].x, y: 510, w: cD[0].w }],
      [lista("Plano de ação para redução das devoluções", acoes, false), { x: cD[1].x, y: 510, w: cD[1].w, h: 510 }],
    ], comDev.length > 5 ? { [t.id]: { tamanho: 0.78 } } : {}));
  }
  {
    const c3 = colunas(3);
    slides.push(slideModerno("MARKETING", M, [
      [cartao({ rotulo: "Métricas Instagram", valor: "[preencher]" }), { x: c3[0].x, y: TOPO, w: c3[0].w, h: 230 }],
      [cartao({ rotulo: "Métricas TikTok", valor: "[preencher]" }), { x: c3[1].x, y: TOPO, w: c3[1].w, h: 230 }],
      [cartao({ rotulo: "Clips feitos no mês", valor: "[preencher]" }), { x: c3[2].x, y: TOPO, w: c3[2].w, h: 230 }],
      [lista("Próximos passos e sugestões", [{ titulo: "", detalhe: "[escreva aqui]" }], false), { x: X, y: 530, w: LARG, h: 490 }],
    ]));
  }
  slides.push(slideAuto("TENDÊNCIA PARA O VERÃO", "", [{ id: novoId(), tipo: "imagens", urls: [] }]));

  return { slides, mesRotulo, canais: digitais.length, avisos, fatos };
}
