// Apresentação criada pelo robô: a IA descreve os slides (JSON), o código confere o pedido e monta um PowerPoint EDITÁVEL
// (texto, tabelas e gráficos nativos, no padrão visual da Best Fit). Somente servidor.
// A IA nunca escreve o arquivo: ela só preenche este formato, com números que vieram das ferramentas de dados ou do texto da pessoa.
import PptxGenJS from "pptxgenjs";

export const MAX_SLIDES = 25;
export const TIPOS_SLIDE = ["capa", "secao", "topicos", "metricas", "tabela", "grafico", "destaque"] as const;
export type TipoSlide = (typeof TIPOS_SLIDE)[number];
export type FormatoNumero = "moeda" | "numero" | "pct";

export interface ItemTopico { titulo: string; detalhe: string }
export interface ItemMetrica { rotulo: string; valor: string; detalhe: string; tom: "pos" | "neg" | "neutro" }
export interface SlideSpec {
  tipo: TipoSlide; titulo: string; subtitulo: string; notas: string;
  itens: ItemTopico[];                       // topicos
  metricas: ItemMetrica[];                   // metricas
  colunas: string[]; linhas: string[][]; destacarUltima: boolean;   // tabela
  estilo: "barras" | "linha" | "horizontal"; formato: FormatoNumero; rotulos: string[]; series: { nome: string; valores: number[] }[]; observacao: string;   // grafico
  texto: string;                             // destaque
}
export interface ApresentacaoSpec { titulo: string; subtitulo: string; slides: SlideSpec[] }

const txt = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** Confere e limpa o que a IA mandou. Devolve o texto do erro (a IA lê e corrige) ou a especificação pronta. */
export function sanearApresentacao(entrada: any): { ok: true; spec: ApresentacaoSpec } | { ok: false; erro: string } {
  if (!entrada || typeof entrada !== "object") return { ok: false, erro: "Faltou o conteúdo da apresentação (titulo e slides)." };
  const titulo = txt(entrada.titulo, 120);
  if (!titulo) return { ok: false, erro: "Faltou o 'titulo' da apresentação." };
  const brutos = arr(entrada.slides);
  if (!brutos.length) return { ok: false, erro: "Faltou a lista de 'slides'." };
  if (brutos.length > MAX_SLIDES) return { ok: false, erro: `São slides demais (${brutos.length}). O máximo é ${MAX_SLIDES}.` };

  const slides: SlideSpec[] = [];
  for (let i = 0; i < brutos.length; i++) {
    const b = brutos[i] || {};
    const n = i + 1;
    const tipo = String(b.tipo || "") as TipoSlide;
    if (!TIPOS_SLIDE.includes(tipo)) return { ok: false, erro: `Slide ${n}: 'tipo' inválido. Use um de: ${TIPOS_SLIDE.join(", ")}.` };
    const s: SlideSpec = {
      tipo, titulo: txt(b.titulo, 90), subtitulo: txt(b.subtitulo, 160), notas: txt(b.notas, 1200),
      itens: [], metricas: [], colunas: [], linhas: [], destacarUltima: false,
      estilo: "barras", formato: "numero", rotulos: [], series: [], observacao: "", texto: "",
    };
    if (tipo !== "destaque" && tipo !== "capa" && !s.titulo) return { ok: false, erro: `Slide ${n} (${tipo}): faltou o 'titulo'.` };

    if (tipo === "topicos") {
      s.itens = arr(b.itens).map((x: any) => typeof x === "string" ? { titulo: txt(x, 220), detalhe: "" } : { titulo: txt(x?.titulo, 120), detalhe: txt(x?.detalhe, 220) }).filter((x) => x.titulo).slice(0, 8);
      if (!s.itens.length) return { ok: false, erro: `Slide ${n} (topicos): faltou a lista 'itens' (até 8 frases curtas).` };
    } else if (tipo === "metricas") {
      s.metricas = arr(b.metricas).map((x: any) => ({
        rotulo: txt(x?.rotulo, 40), valor: txt(x?.valor, 24), detalhe: txt(x?.detalhe, 70),
        tom: (x?.tom === "pos" || x?.tom === "neg" ? x.tom : "neutro") as ItemMetrica["tom"],
      })).filter((x) => x.rotulo && x.valor).slice(0, 8);
      if (s.metricas.length < 1) return { ok: false, erro: `Slide ${n} (metricas): faltou 'metricas' (1 a 8 itens com 'rotulo' e 'valor').` };
    } else if (tipo === "tabela") {
      s.colunas = arr(b.colunas).map((c) => txt(c, 40)).filter(Boolean).slice(0, 7);
      if (s.colunas.length < 2) return { ok: false, erro: `Slide ${n} (tabela): faltou 'colunas' (2 a 7).` };
      s.linhas = arr(b.linhas).map((l) => arr(l).map((c) => txt(c, 60))).map((l) => Array.from({ length: s.colunas.length }, (_, k) => l[k] ?? "")).slice(0, 14);
      if (!s.linhas.length) return { ok: false, erro: `Slide ${n} (tabela): faltou 'linhas'.` };
      s.destacarUltima = !!b.destacarUltima;
    } else if (tipo === "grafico") {
      s.estilo = b.estilo === "linha" || b.estilo === "horizontal" ? b.estilo : "barras";
      s.formato = b.formato === "moeda" || b.formato === "pct" ? b.formato : "numero";
      s.rotulos = arr(b.rotulos).map((r) => txt(r, 30)).slice(0, 24);
      if (s.rotulos.length < 2) return { ok: false, erro: `Slide ${n} (grafico): faltam 'rotulos' (2 a 24 categorias, ex.: meses ou canais).` };
      s.series = arr(b.series).slice(0, 4).map((x: any, k: number) => ({ nome: txt(x?.nome, 40) || `Série ${k + 1}`, valores: arr(x?.valores).map((v) => Number(v)) }));
      if (!s.series.length) return { ok: false, erro: `Slide ${n} (grafico): faltou 'series' (1 a 4, cada uma com 'nome' e 'valores').` };
      for (const se of s.series) {
        if (se.valores.length !== s.rotulos.length) return { ok: false, erro: `Slide ${n} (grafico): a série "${se.nome}" tem ${se.valores.length} valores e há ${s.rotulos.length} rótulos. Precisa ser o mesmo número.` };
        if (se.valores.some((v) => !Number.isFinite(v))) return { ok: false, erro: `Slide ${n} (grafico): a série "${se.nome}" tem valor que não é número (use números puros, sem R$ nem %).` };
      }
      s.observacao = txt(b.observacao, 320);
    } else if (tipo === "destaque") {
      s.texto = txt(b.texto, 260);
      if (!s.texto) return { ok: false, erro: `Slide ${n} (destaque): faltou o 'texto' (a frase principal).` };
    }
    slides.push(s);
  }
  const subtitulo = txt(entrada.subtitulo, 160);
  if (slides[0].tipo !== "capa") slides.unshift({ tipo: "capa", titulo, subtitulo, notas: "", itens: [], metricas: [], colunas: [], linhas: [], destacarUltima: false, estilo: "barras", formato: "numero", rotulos: [], series: [], observacao: "", texto: "" });
  else { slides[0].titulo = slides[0].titulo || titulo; slides[0].subtitulo = slides[0].subtitulo || subtitulo; }
  return { ok: true, spec: { titulo, subtitulo, slides } };
}

/** Versão curta do conteúdo (sem campos vazios) para a IA lembrar o que já montou e conseguir ajustar na conversa seguinte. */
export function roteiroEnxuto(spec: ApresentacaoSpec, max = 4500): string {
  const limpo = (o: any): any => Array.isArray(o) ? o.map(limpo) : o && typeof o === "object"
    ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, limpo(v)]).filter(([, v]) => !(v === "" || v === false || (Array.isArray(v) && !v.length)))) : o;
  const j = JSON.stringify({ titulo: spec.titulo, subtitulo: spec.subtitulo, slides: spec.slides.map(limpo) });
  return j.length > max ? j.slice(0, max) + "…" : j;
}

export function nomeDoArquivoPptx(titulo: string): string {
  // mantém acentos (o navegador baixa em UTF-8); tira só o que o Windows/Mac não aceitam em nome de arquivo
  const base = String(titulo || "").replace(/[\u0000-\u001F\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 80).trim();
  return (base || "Apresentação") + ".pptx";
}

// ------------------------------------------------------------------ montagem do PowerPoint
const COR = { tinta: "0B0B0B", vermelho: "E60000", cartao: "F3F3F0", linha: "E2E2DD", mudo: "76766F", pos: "0E8A4B", neg: "D12B2B", branco: "FFFFFF" } as const;
const FONTE = "Arial";
const PALETA = ["0B0B0B", "E60000", "76766F", "0E8A4B"];
const L = 13.333, A = 7.5, MARGEM = 0.6;

const FORMATO_ROTULO: Record<FormatoNumero, string> = { moeda: '"R$" #,##0', numero: "#,##0", pct: '0.0"%"' };

export interface OpcoesPptx { /** logo em PNG, como data URL (image/png;base64,...); sem logo, o cabeçalho fica só com o texto */ logo?: string; dataTexto?: string }

export async function montarPptx(spec: ApresentacaoSpec, op: OpcoesPptx = {}): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = spec.titulo;
  pptx.company = "Best Fit";
  const total = spec.slides.length;

  spec.slides.forEach((s, idx) => {
    const sl = pptx.addSlide();
    if (s.notas) sl.addNotes(s.notas);

    if (s.tipo === "capa") {
      sl.background = { color: COR.branco };
      if (op.logo) sl.addImage({ data: op.logo, x: MARGEM + 0.1, y: 0.7, w: 3.3, h: 3.3 * (488 / 1208) });
      sl.addShape(pptx.ShapeType.rect, { x: MARGEM + 0.1, y: 3.05, w: 1.2, h: 0.09, fill: { color: COR.vermelho }, line: { color: COR.vermelho, width: 0 } });
      sl.addText(s.titulo.toUpperCase(), { x: MARGEM, y: 3.3, w: L - 2 * MARGEM, h: 1.7, fontFace: FONTE, fontSize: 38, bold: true, color: COR.tinta, valign: "top", fit: "shrink" });
      if (s.subtitulo) sl.addText(s.subtitulo, { x: MARGEM, y: 5.0, w: L - 2 * MARGEM, h: 0.9, fontFace: FONTE, fontSize: 18, color: COR.mudo, valign: "top", fit: "shrink" });
      if (op.dataTexto) sl.addText(op.dataTexto, { x: MARGEM, y: A - 0.9, w: 6, h: 0.4, fontFace: FONTE, fontSize: 12, color: COR.mudo });
      return;
    }
    if (s.tipo === "secao") {
      sl.background = { color: COR.tinta };
      sl.addShape(pptx.ShapeType.rect, { x: MARGEM + 0.1, y: 3.0, w: 1.2, h: 0.09, fill: { color: COR.vermelho }, line: { color: COR.vermelho, width: 0 } });
      sl.addText(s.titulo.toUpperCase(), { x: MARGEM, y: 3.25, w: L - 2 * MARGEM, h: 1.6, fontFace: FONTE, fontSize: 36, bold: true, color: COR.branco, valign: "top", fit: "shrink" });
      if (s.subtitulo) sl.addText(s.subtitulo, { x: MARGEM, y: 4.9, w: L - 2 * MARGEM, h: 0.9, fontFace: FONTE, fontSize: 16, color: "BDBDB6", valign: "top", fit: "shrink" });
      return;
    }

    // cabeçalho e rodapé dos slides de conteúdo
    sl.background = { color: COR.branco };
    if (s.tipo !== "destaque" || s.titulo) {
      sl.addText(s.titulo.toUpperCase(), { x: MARGEM, y: 0.4, w: op.logo ? L - 2 * MARGEM - 1.9 : L - 2 * MARGEM, h: 0.8, fontFace: FONTE, fontSize: 24, bold: true, color: COR.tinta, valign: "middle", fit: "shrink" });
    }
    if (op.logo) sl.addImage({ data: op.logo, x: L - MARGEM - 1.6, y: 0.5, w: 1.6, h: 1.6 * (488 / 1208) });
    sl.addShape(pptx.ShapeType.line, { x: MARGEM, y: 1.3, w: L - 2 * MARGEM, h: 0, line: { color: COR.linha, width: 1.25 } });
    sl.addText(`${idx + 1} / ${total}`, { x: L - MARGEM - 1.2, y: A - 0.5, w: 1.2, h: 0.3, fontFace: FONTE, fontSize: 10, color: COR.mudo, align: "right" });
    sl.addText("Best Fit", { x: MARGEM, y: A - 0.5, w: 3, h: 0.3, fontFace: FONTE, fontSize: 10, color: COR.mudo });
    const topo = 1.55, base = A - 0.75, altura = base - topo, largura = L - 2 * MARGEM;
    if (s.subtitulo && s.tipo !== "destaque") sl.addText(s.subtitulo, { x: MARGEM, y: 1.38, w: largura, h: 0.4, fontFace: FONTE, fontSize: 13, color: COR.mudo, fit: "shrink" });
    const temSub = !!s.subtitulo && s.tipo !== "destaque";
    const yConteudo = temSub ? topo + 0.35 : topo, hConteudo = temSub ? altura - 0.35 : altura;

    if (s.tipo === "topicos") {
      const flat: any[] = [];
      const para = { bullet: { code: "25A0", indent: 22 }, paraSpaceAfter: 10 };
      s.itens.forEach((it, k) => {
        const ultimo = k === s.itens.length - 1;
        if (!it.detalhe) flat.push({ text: it.titulo, options: { color: COR.tinta, ...para, breakLine: !ultimo } });
        else {
          // título em negrito e, logo abaixo, o detalhe como subitem (cada parágrafo com o seu próprio marcador)
          flat.push({ text: it.titulo, options: { bold: true, color: COR.tinta, bullet: para.bullet, paraSpaceAfter: 2, breakLine: true } });
          flat.push({ text: it.detalhe, options: { color: "4A4A45", fontSize: 15, bullet: { code: "2013", indent: 22 }, indentLevel: 1, paraSpaceAfter: 10, breakLine: !ultimo } });
        }
      });
      sl.addText(flat, { x: MARGEM + 0.1, y: yConteudo + 0.1, w: largura - 0.2, h: hConteudo - 0.1, fontFace: FONTE, fontSize: s.itens.length > 6 ? 16 : 19, valign: "top", fit: "shrink" });
    } else if (s.tipo === "metricas") {
      const n = s.metricas.length, porLinha = n <= 4 ? n : n <= 6 ? 3 : 4, linhas = Math.ceil(n / porLinha);
      const gap = 0.3, w = (largura - gap * (porLinha - 1)) / porLinha, h = Math.min(2.4, (hConteudo - gap * (linhas - 1)) / linhas);
      const y0 = yConteudo + (linhas === 1 ? 0.6 : 0.1);
      s.metricas.forEach((m, k) => {
        const col = k % porLinha, lin = Math.floor(k / porLinha), x = MARGEM + col * (w + gap), y = y0 + lin * (h + gap);
        sl.addShape(pptx.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: COR.cartao }, line: { color: COR.linha, width: 0.75 } });
        sl.addText(m.rotulo.toUpperCase(), { x: x + 0.25, y: y + 0.2, w: w - 0.5, h: 0.4, fontFace: FONTE, fontSize: 11, bold: true, color: COR.mudo, fit: "shrink" });
        sl.addText(m.valor, { x: x + 0.25, y: y + 0.65, w: w - 0.5, h: h - 1.35 > 0.6 ? h - 1.35 : 0.8, fontFace: FONTE, fontSize: m.valor.length > 12 ? 20 : m.valor.length > 9 ? 24 : n > 4 ? 26 : 32, bold: true, color: COR.tinta, valign: "middle", fit: "shrink" });
        if (m.detalhe) sl.addText(m.detalhe, { x: x + 0.25, y: y + h - 0.65, w: w - 0.5, h: 0.45, fontFace: FONTE, fontSize: 12, bold: m.tom !== "neutro", color: m.tom === "pos" ? COR.pos : m.tom === "neg" ? COR.neg : COR.mudo, valign: "middle", fit: "shrink" });
      });
    } else if (s.tipo === "tabela") {
      const cab = s.colunas.map((c, k) => ({ text: c, options: { bold: true, color: COR.branco, fill: { color: COR.tinta }, align: (k === 0 ? "left" : "right") as any, fontFace: FONTE, fontSize: 12 } }));
      const corpo = s.linhas.map((l, r) => {
        const ult = s.destacarUltima && r === s.linhas.length - 1;
        return l.map((c, k) => ({ text: c, options: { bold: ult, color: COR.tinta, fill: { color: ult ? "E9E9E4" : r % 2 ? "F7F7F4" : COR.branco }, align: (k === 0 ? "left" : "right") as any, fontFace: FONTE, fontSize: s.linhas.length > 9 ? 11 : 13 } }));
      });
      sl.addTable([cab, ...corpo] as any, { x: MARGEM, y: yConteudo + 0.1, w: largura, colW: s.colunas.map((_, k) => (k === 0 ? largura * 0.32 : (largura * 0.68) / (s.colunas.length - 1))), border: { type: "solid", color: COR.linha, pt: 0.75 }, rowH: 0.38, valign: "middle", margin: [0.04, 0.12, 0.04, 0.12] });
    } else if (s.tipo === "grafico") {
      const comObs = !!s.observacao, wGraf = comObs ? largura * 0.66 : largura;
      const dados = s.series.map((x) => ({ name: x.nome, labels: s.rotulos, values: x.valores }));
      const tipoGraf = (s.estilo === "linha" ? "line" : "bar") as any;
      const opcoes: any = {
        x: MARGEM, y: yConteudo + 0.05, w: wGraf, h: hConteudo - 0.05, chartColors: PALETA.slice(0, Math.max(s.series.length, 1)),
        showLegend: s.series.length > 1, legendPos: "b", legendFontSize: 11, legendFontFace: FONTE,
        showValue: true, dataLabelFontSize: 10, dataLabelFontFace: FONTE, dataLabelFormatCode: FORMATO_ROTULO[s.formato], dataLabelColor: COR.tinta,
        catAxisLabelFontSize: 10, catAxisLabelFontFace: FONTE, valAxisLabelFontSize: 10, valAxisLabelFontFace: FONTE, valAxisLabelFormatCode: FORMATO_ROTULO[s.formato],
        valGridLine: { color: "E6E6E1", size: 0.75 }, catGridLine: { style: "none" }, showTitle: false,
      };
      if (s.estilo === "linha") { opcoes.lineSize = 2.5; opcoes.lineDataSymbolSize = 8; opcoes.dataLabelPosition = "t"; }
      else { opcoes.barDir = s.estilo === "horizontal" ? "bar" : "col"; opcoes.barGrouping = "clustered"; opcoes.barGapWidthPct = 60; if (s.estilo !== "horizontal") opcoes.dataLabelPosition = "outEnd"; }
      sl.addChart(tipoGraf, dados as any, opcoes);
      if (comObs) {
        const hLeitura = Math.min(hConteudo - 0.6, Math.max(1.5, 0.9 + Math.ceil(s.observacao.length / 32) * 0.3));
        sl.addShape(pptx.ShapeType.roundRect, { x: MARGEM + wGraf + 0.3, y: yConteudo + 0.3, w: largura - wGraf - 0.3, h: hLeitura, rectRadius: 0.12, fill: { color: COR.cartao }, line: { color: COR.linha, width: 0.75 } });
        sl.addText([{ text: "LEITURA\n", options: { bold: true, fontSize: 11, color: COR.vermelho } }, { text: s.observacao, options: { fontSize: 14, color: COR.tinta } }] as any, { x: MARGEM + wGraf + 0.5, y: yConteudo + 0.45, w: largura - wGraf - 0.7, h: hLeitura - 0.3, fontFace: FONTE, valign: "top", fit: "shrink" });
      }
    } else if (s.tipo === "destaque") {
      sl.addShape(pptx.ShapeType.rect, { x: MARGEM, y: 2.2, w: 0.12, h: 2.6, fill: { color: COR.vermelho }, line: { color: COR.vermelho, width: 0 } });
      sl.addText(s.texto, { x: MARGEM + 0.45, y: 2.1, w: largura - 0.6, h: 2.8, fontFace: FONTE, fontSize: s.texto.length > 140 ? 26 : 32, bold: true, color: COR.tinta, valign: "middle", fit: "shrink" });
      if (s.subtitulo) sl.addText(s.subtitulo, { x: MARGEM + 0.45, y: 5.0, w: largura - 0.6, h: 0.8, fontFace: FONTE, fontSize: 16, color: COR.mudo, valign: "top", fit: "shrink" });
    }
  });
  const out = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as any);
}
