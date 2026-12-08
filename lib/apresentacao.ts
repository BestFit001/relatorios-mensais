// Apresentação Time: modelo de dados dos slides (sem dependências, para poder ser testado em Node).
// Um slide tem um layout (capa, conteúdo, seção, imagem inteira), título/subtítulo e uma lista de blocos
// (métricas, texto, imagens) que são empilhados abaixo do título.

export type LayoutSlide = "capa" | "conteudo" | "secao" | "imagem";
export type CorTexto = "normal" | "vermelho" | "cinza";
export type TamanhoTexto = "p" | "m" | "g";

export interface BlocoMetricas { id: string; tipo: "metricas"; itens: { rotulo: string; valor: string }[] }
export interface BlocoTexto { id: string; tipo: "texto"; titulo: string; texto: string; cor: CorTexto; tamanho: TamanhoTexto; centralizar: boolean }
export interface BlocoImagens { id: string; tipo: "imagens"; urls: string[] }
/** Tabela simples (cabeçalho + linhas); `total` marca a última linha em destaque. Primeira coluna à esquerda, as demais à direita. */
export interface BlocoTabela { id: string; tipo: "tabela"; colunas: string[]; linhas: string[][]; destacarUltima: boolean; titulo?: string }
export type FormatoGrafico = "moeda" | "numero" | "pct";
export interface SerieGrafico { nome: string; valores: number[]; cor: string }
/** Gráfico de barras agrupadas ou linhas: `rotulos` no eixo X (ex.: meses) e uma ou mais séries (ex.: Meta × Realizado). */
export interface BlocoGrafico { id: string; tipo: "grafico"; titulo: string; estilo: "barras" | "linha" | "horizontal"; formato: FormatoGrafico; rotulos: string[]; series: SerieGrafico[] }
/** Barra de progresso (ex.: budget anual atingido até agora). `atual` e `meta` em número; `texto` aparece sob a barra. */
export interface BlocoProgresso { id: string; tipo: "progresso"; rotulo: string; atual: number; meta: number; formato: FormatoGrafico; texto: string }
/**
 * Cartão (tema moderno): serve para um indicador (rótulo + número grande + variação), para o destaque escuro ("estratégia de maior efeito")
 * e para o produto que mais vendeu (título + detalhe + etiquetas + texto). Tudo opcional; texto entre [colchetes] aparece em vermelho (a preencher).
 */
export interface BlocoCartao { id: string; tipo: "cartao"; rotulo: string; titulo: string; valor: string; chip: string; tom: "pos" | "neg" | "neutro"; detalhe: string; tags: string[]; texto: string; escuro: boolean }
export interface ItemLista { titulo: string; detalhe: string }
/** Lista de itens com título e detalhe, numerada ou com marcadores (estratégias do mês, oportunidades observadas). */
export interface BlocoLista { id: string; tipo: "lista"; titulo: string; itens: ItemLista[]; numerada: boolean }
export type Bloco = BlocoMetricas | BlocoTexto | BlocoImagens | BlocoTabela | BlocoGrafico | BlocoProgresso | BlocoCartao | BlocoLista;

/**
 * Formatação livre de um elemento do slide (título, subtítulo ou bloco). Tudo opcional: o que não estiver preenchido segue o padrão do modelo.
 * `tamanho` é um multiplicador (1 = tamanho padrão do elemento, 1.2 = 20% maior).
 */
export interface Estilo { fonte?: string; tamanho?: number; negrito?: boolean; italico?: boolean; cor?: string; alinhar?: "left" | "center" | "right" }
export type Estilos = Record<string, Estilo>;
export const FONTES: { nome: string; css: string }[] = [
  { nome: "Poppins (padrão)", css: "" },
  { nome: "Arial", css: "Arial, Helvetica, sans-serif" },
  { nome: "Verdana", css: "Verdana, Geneva, sans-serif" },
  { nome: "Trebuchet", css: "'Trebuchet MS', sans-serif" },
  { nome: "Georgia", css: "Georgia, serif" },
  { nome: "Times New Roman", css: "'Times New Roman', Times, serif" },
  { nome: "Courier New", css: "'Courier New', monospace" },
  { nome: "Montserrat", css: "Montserrat, sans-serif" },
  { nome: "Roboto", css: "Roboto, sans-serif" },
  { nome: "Oswald", css: "Oswald, sans-serif" },
  { nome: "Playfair Display", css: "'Playfair Display', serif" },
];

/** Posição livre de um elemento no palco 1920x1080. `h` só para imagens (texto cresce sozinho). */
export interface Pos { x: number; y: number; w: number; h?: number }
export interface Caixa { x: number; y: number; w: number; h: number }
/** Ids dos elementos arrastáveis: "titulo", "subtitulo" e o id de cada bloco. */
export type Posicoes = Record<string, Pos>;

export interface Slide {
  id: string;
  layout: LayoutSlide;
  titulo: string;
  subtitulo: string;
  blocos: Bloco[];
  imagem?: string;   // só no layout "imagem" (página inteira, ex.: páginas de um PDF)
  posicoes?: Posicoes;   // quando existe, o slide é de posicionamento livre (elementos arrastados); senão, layout automático
  tema?: "moderno";      // visual moderno da apresentação gerada (cartões, cabeçalho novo); sem isso, o visual clássico
  estilos?: Estilos;     // formatação (fonte, tamanho, cor...) por elemento: "titulo", "subtitulo" ou id do bloco
}

export const LAYOUTS: { id: LayoutSlide; nome: string; descricao: string }[] = [
  { id: "capa", nome: "Capa", descricao: "Logo no centro, título e data" },
  { id: "conteudo", nome: "Conteúdo", descricao: "Título + blocos (métricas, texto, imagens)" },
  { id: "secao", nome: "Seção", descricao: "Título grande no centro, para separar assuntos" },
  { id: "imagem", nome: "Imagem inteira", descricao: "Uma imagem ocupando o slide todo" },
];

let contador = 0;
export const novoId = (): string => `${Date.now().toString(36)}${(contador++).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const novoBloco = (tipo: Bloco["tipo"]): Bloco => {
  if (tipo === "metricas") return { id: novoId(), tipo, itens: [{ rotulo: "RECEITA TOTAL", valor: "" }, { rotulo: "MARGEM", valor: "" }] };
  if (tipo === "texto") return { id: novoId(), tipo, titulo: "", texto: "", cor: "normal", tamanho: "m", centralizar: false };
  if (tipo === "tabela") return { id: novoId(), tipo, colunas: ["CANAL", "VALOR"], linhas: [["", ""], ["", ""]], destacarUltima: false };
  if (tipo === "grafico") return { id: novoId(), tipo, titulo: "", estilo: "barras", formato: "moeda", rotulos: ["Jan", "Fev", "Mar"], series: [{ nome: "Meta", valores: [0, 0, 0], cor: "#b8b8b8" }, { nome: "Realizado", valores: [0, 0, 0], cor: "#111111" }] };
  if (tipo === "cartao") return { id: novoId(), tipo, rotulo: "Indicador", titulo: "", valor: "0", chip: "", tom: "neutro", detalhe: "", tags: [], texto: "", escuro: false };
  if (tipo === "lista") return { id: novoId(), tipo, titulo: "Lista", itens: [{ titulo: "", detalhe: "" }], numerada: true };
  if (tipo === "progresso") return { id: novoId(), tipo, rotulo: "BUDGET ANUAL", atual: 0, meta: 0, formato: "moeda", texto: "" };
  return { id: novoId(), tipo: "imagens", urls: [] };
};

export const novoSlide = (layout: LayoutSlide = "conteudo"): Slide => ({
  id: novoId(), layout, titulo: layout === "capa" ? "TÍTULO DA APRESENTAÇÃO" : layout === "secao" ? "TÍTULO DA SEÇÃO" : layout === "imagem" ? "" : "TÍTULO DO SLIDE",
  subtitulo: "", blocos: [],
});

export const duplicarSlide = (s: Slide): Slide => {
  const mapa: Record<string, string> = {};
  const blocos = s.blocos.map((b) => { const id = novoId(); mapa[b.id] = id; return { ...JSON.parse(JSON.stringify(b)), id } as Bloco; });
  let posicoes: Posicoes | undefined;
  if (s.posicoes) {
    posicoes = {};
    for (const [k, v] of Object.entries(s.posicoes)) posicoes[mapa[k] || k] = { ...v };
  }
  let estilos: Estilos | undefined;
  if (s.estilos) {
    estilos = {};
    for (const [k, v] of Object.entries(s.estilos)) estilos[mapa[k] || k] = { ...v };
  }
  return { ...s, id: novoId(), blocos, posicoes, estilos };
};

/** Posição inicial de um bloco recém-adicionado num slide de posicionamento livre. */
export const posPadrao = (tipo: Bloco["tipo"], quantos: number): Pos =>
  tipo === "imagens" ? { x: 160 + quantos * 30, y: 320 + quantos * 30, w: 560, h: 400 }
    : tipo === "tabela" || tipo === "grafico" || tipo === "progresso" ? { x: 160 + quantos * 30, y: 320 + quantos * 30, w: 1500 }
    : tipo === "cartao" || tipo === "lista" ? { x: 160 + quantos * 30, y: 320 + quantos * 30, w: 560, h: 300 }
    : { x: 160 + quantos * 30, y: 320 + quantos * 30, w: 1100 };

export interface Medidas { el: Record<string, Caixa>; img: Record<string, Caixa[]> }

/**
 * Passa o slide de "layout automático" para "posicionamento livre" SEM mudar a aparência: cada elemento recebe a posição
 * em que está agora (medida na tela). Blocos de imagens com várias imagens são separados (uma imagem = um bloco), para cada
 * imagem poder ser arrastada. `ids[blocoId][i]` = id do bloco que passou a conter a imagem i.
 */
export function congelarSlide(slide: Slide, m: Medidas): { slide: Slide; ids: Record<string, string[]> } {
  const posicoes: Posicoes = {};
  const ids: Record<string, string[]> = {};
  const texto = (c: Caixa): Pos => ({ x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w) });
  if (m.el["titulo"]) posicoes["titulo"] = texto(m.el["titulo"]);
  if (m.el["subtitulo"]) posicoes["subtitulo"] = texto(m.el["subtitulo"]);
  const blocos: Bloco[] = [];
  for (const b of slide.blocos) {
    const c = m.el[b.id];
    if (b.tipo === "imagens" && b.urls.length > 1) {
      const caixas = m.img[b.id] || [];
      ids[b.id] = b.urls.map((u, i) => {
        const id = i === 0 ? b.id : novoId();
        const cx = caixas[i] || c || { x: 160, y: 320, w: 400, h: 300 };
        blocos.push({ id, tipo: "imagens", urls: [u] });
        posicoes[id] = { x: Math.round(cx.x), y: Math.round(cx.y), w: Math.round(cx.w), h: Math.round(cx.h) };
        return id;
      });
      continue;
    }
    blocos.push(b);
    ids[b.id] = [b.id];
    if (c) posicoes[b.id] = b.tipo === "imagens" ? { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h) } : texto(c);
  }
  return { slide: { ...slide, blocos, posicoes }, ids };
}

export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
/** "Outubro/2026" para o mês anterior à data (a reunião mensal fala do mês que fechou). */
export const mesAnteriorLabel = (hoje: Date = new Date()): string => {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  return `${MESES[d.getMonth()]}/${d.getFullYear()}`;
};

const metricas = (itens: [string, string][]): BlocoMetricas => ({ id: novoId(), tipo: "metricas", itens: itens.map(([rotulo, valor]) => ({ rotulo, valor })) });
const texto = (t: string, extra: Partial<BlocoTexto> = {}): BlocoTexto => ({ id: novoId(), tipo: "texto", titulo: "", texto: t, cor: "normal", tamanho: "m", centralizar: false, ...extra });

/** Modelo "Reunião mensal – E-commerce" (mesma estrutura do PowerPoint atual), para começar uma apresentação nova. */
export function modeloReuniaoMensal(mes: string = mesAnteriorLabel()): Slide[] {
  const M = mes.toUpperCase();
  const resultadoCanal = (canal: string): Slide => ({ ...novoSlide("conteudo"), titulo: `RESULTADO DO MÊS – ${canal}`, subtitulo: M, blocos: [
    metricas([["RECEITA TOTAL", ""], ["MARGEM", ""]]),
    metricas([["INVESTIMENTO", ""], ["FAT. ADS", ""], ["MARGEM LÍQ.", ""], ["ROI", ""]]),
  ] });
  const proximosCanal = (canal: string): Slide => ({ ...novoSlide("conteudo"), titulo: `PRÓXIMOS PASSOS – PRINCIPAIS AÇÕES DO MÊS – ${canal}`, blocos: [
    texto("[escreva aqui as ações do canal]", { cor: "vermelho" }),
  ] });
  return [
    { ...novoSlide("capa"), titulo: "REUNIÃO MENSAL – E-COMMERCE", subtitulo: mes },
    { ...novoSlide("conteudo"), titulo: "RESULTADO DO MÊS", subtitulo: M, blocos: [metricas([["RECEITA TOTAL", ""], ["MARGEM", ""]])] },
    { ...novoSlide("conteudo"), titulo: "RESULTADO ACUMULADO", subtitulo: M, blocos: [metricas([["RECEITA TOTAL", ""], ["MARGEM", ""]])] },
    { ...novoSlide("conteudo"), titulo: "CADASTROS", subtitulo: `POSIÇÃO EM ${M}`, blocos: [{ id: novoId(), tipo: "imagens", urls: [] }] },
    { ...novoSlide("conteudo"), titulo: "PRÓXIMOS PASSOS – PRINCIPAIS AÇÕES DO MÊS", blocos: [
      texto("[informar/validar valor de budget de campanhas do próximo mês]", { cor: "vermelho" }),
      texto("[trazer eventuais proposições além do que já foi alinhado com a diretoria]", { cor: "vermelho" }),
    ] },
    { ...novoSlide("secao"), titulo: "RESULTADOS E AÇÕES POR CANAL" },
    resultadoCanal("MERCADO LIVRE 1.0"), proximosCanal("MERCADO LIVRE 1.0"),
    resultadoCanal("MERCADO LIVRE 2.0"), proximosCanal("MERCADO LIVRE 2.0"),
    resultadoCanal("TIKTOK SHOP"), proximosCanal("TIKTOK SHOP"),
    resultadoCanal("SHOPEE"), proximosCanal("SHOPEE"),
    resultadoCanal("NETSHOES"), proximosCanal("NETSHOES"),
    { ...novoSlide("conteudo"), titulo: "TROCAS E DEVOLUÇÕES", subtitulo: M, blocos: [
      metricas([["VALORES DO MÊS", ""]]), texto("", { titulo: "PLANO DE AÇÃO PARA REDUÇÃO DAS DEVOLUÇÕES" }),
    ] },
    { ...novoSlide("conteudo"), titulo: "MARKETING", subtitulo: M, blocos: [
      metricas([["MÉTRICAS INSTAGRAM", ""], ["MÉTRICAS TIKTOK", ""], ["NÚMEROS DE CLIPS FEITOS NO MÊS", ""]]),
      texto("", { titulo: "PRÓXIMOS PASSOS / SUGESTÕES" }),
    ] },
    { ...novoSlide("conteudo"), titulo: "TENDÊNCIA PARA O VERÃO", blocos: [{ id: novoId(), tipo: "imagens", urls: [] }] },
  ];
}

/** Garante que o que veio do banco tem a forma esperada (slides antigos/incompletos não quebram a tela). */
export function normalizarSlides(bruto: unknown): Slide[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.filter((s) => s && typeof s === "object").map((s: any) => ({
    id: String(s.id || novoId()),
    layout: (["capa", "conteudo", "secao", "imagem"].includes(s.layout) ? s.layout : "conteudo") as LayoutSlide,
    titulo: String(s.titulo ?? ""), subtitulo: String(s.subtitulo ?? ""),
    imagem: s.imagem ? String(s.imagem) : undefined,
    posicoes: normalizarPosicoes(s.posicoes),
    estilos: normalizarEstilos(s.estilos),
    ...(s.tema === "moderno" ? { tema: "moderno" as const } : {}),
    blocos: (Array.isArray(s.blocos) ? s.blocos : []).filter((b: any) => b && ["metricas", "texto", "imagens", "tabela", "grafico", "progresso", "cartao", "lista"].includes(b.tipo)).map((b: any) => {
      const base = { id: String(b.id || novoId()) };
      if (b.tipo === "metricas") return { ...base, tipo: "metricas", itens: (Array.isArray(b.itens) ? b.itens : []).map((i: any) => ({ rotulo: String(i?.rotulo ?? ""), valor: String(i?.valor ?? "") })) } as Bloco;
      if (b.tipo === "texto") return { ...base, tipo: "texto", titulo: String(b.titulo ?? ""), texto: String(b.texto ?? ""), cor: ["normal", "vermelho", "cinza"].includes(b.cor) ? b.cor : "normal", tamanho: ["p", "m", "g"].includes(b.tamanho) ? b.tamanho : "m", centralizar: Boolean(b.centralizar) } as Bloco;
      if (b.tipo === "tabela") return { ...base, tipo: "tabela", colunas: (Array.isArray(b.colunas) ? b.colunas : []).map(String), linhas: (Array.isArray(b.linhas) ? b.linhas : []).map((l: any) => (Array.isArray(l) ? l : []).map((c: any) => String(c ?? ""))), destacarUltima: !!b.destacarUltima, ...(b.titulo ? { titulo: String(b.titulo) } : {}) } as Bloco;
      if (b.tipo === "cartao") return {
        ...base, tipo: "cartao", rotulo: String(b.rotulo ?? ""), titulo: String(b.titulo ?? ""), valor: String(b.valor ?? ""), chip: String(b.chip ?? ""),
        tom: ["pos", "neg", "neutro"].includes(b.tom) ? b.tom : "neutro", detalhe: String(b.detalhe ?? ""), tags: (Array.isArray(b.tags) ? b.tags : []).map(String), texto: String(b.texto ?? ""), escuro: !!b.escuro,
      } as Bloco;
      if (b.tipo === "lista") return { ...base, tipo: "lista", titulo: String(b.titulo ?? ""), numerada: b.numerada !== false, itens: (Array.isArray(b.itens) ? b.itens : []).map((i: any) => ({ titulo: String(i?.titulo ?? ""), detalhe: String(i?.detalhe ?? "") })) } as Bloco;
      if (b.tipo === "grafico") return {
        ...base, tipo: "grafico", titulo: String(b.titulo ?? ""), estilo: b.estilo === "linha" ? "linha" : b.estilo === "horizontal" ? "horizontal" : "barras",
        formato: ["moeda", "numero", "pct"].includes(b.formato) ? b.formato : "moeda", rotulos: (Array.isArray(b.rotulos) ? b.rotulos : []).map(String),
        series: (Array.isArray(b.series) ? b.series : []).map((x: any) => ({ nome: String(x?.nome ?? ""), cor: String(x?.cor || "#111111"), valores: (Array.isArray(x?.valores) ? x.valores : []).map((v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0)) })),
      } as Bloco;
      if (b.tipo === "progresso") return { ...base, tipo: "progresso", rotulo: String(b.rotulo ?? ""), atual: Number(b.atual) || 0, meta: Number(b.meta) || 0, formato: ["moeda", "numero", "pct"].includes(b.formato) ? b.formato : "moeda", texto: String(b.texto ?? "") } as Bloco;
      return { ...base, tipo: "imagens", urls: (Array.isArray(b.urls) ? b.urls : []).map(String) } as Bloco;
    }),
  }));
}

function normalizarEstilos(bruto: any): Estilos | undefined {
  if (!bruto || typeof bruto !== "object") return undefined;
  const out: Estilos = {};
  for (const [k, v] of Object.entries<any>(bruto)) {
    if (!v || typeof v !== "object") continue;
    const e: Estilo = {};
    if (typeof v.fonte === "string" && v.fonte) e.fonte = v.fonte;
    if (Number.isFinite(Number(v.tamanho)) && Number(v.tamanho) > 0) e.tamanho = Math.min(4, Math.max(0.3, Number(v.tamanho)));
    if (typeof v.negrito === "boolean") e.negrito = v.negrito;
    if (typeof v.italico === "boolean") e.italico = v.italico;
    if (typeof v.cor === "string" && /^#[0-9a-f]{3,8}$/i.test(v.cor)) e.cor = v.cor;
    if (["left", "center", "right"].includes(v.alinhar)) e.alinhar = v.alinhar;
    if (Object.keys(e).length) out[k] = e;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizarPosicoes(bruto: any): Posicoes | undefined {
  if (!bruto || typeof bruto !== "object") return undefined;
  const out: Posicoes = {};
  for (const [k, v] of Object.entries<any>(bruto)) {
    if (v && Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y)) && Number.isFinite(Number(v.w))) {
      out[k] = { x: Number(v.x), y: Number(v.y), w: Number(v.w), ...(Number.isFinite(Number(v.h)) ? { h: Number(v.h) } : {}) };
    }
  }
  return Object.keys(out).length ? out : undefined;
}
