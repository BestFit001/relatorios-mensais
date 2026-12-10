// Imagem de medidas para ROUPAS: tabela de tamanhos (como nas lojas de moda) com a foto da modelo à esquerda, título, tabela e uma frase no rodapé.
// A tabela fica guardada em cada produto do catálogo (coluna tabela_tamanhos). A geometria é pura (testável sem navegador); o desenho usa um canvas.

import type { Retangulo } from "./imagensAnuncio";

export interface TabelaTamanhos {
  /** true = a imagem de medidas deste produto sai como tabela de tamanhos (em vez do guia com setas) */
  ativa: boolean;
  titulo: string;
  /** cabeçalho; a 1ª coluna é o tamanho */
  colunas: string[];
  linhas: string[][];
  rodape: string;
}
export const MAX_COLUNAS = 6;
export const MAX_LINHAS = 10;
export const TITULO_PADRAO = "Use a fita métrica para descobrir suas medidas e saber qual o tamanho ideal para você.";
export const COLUNAS_PADRAO = ["Tamanho (BR / Int.)", "Busto (cm)", "Cintura (cm)", "Quadril (cm)"];

export const TABELA_VAZIA: TabelaTamanhos = { ativa: false, titulo: TITULO_PADRAO, colunas: COLUNAS_PADRAO, linhas: [], rodape: "" };
/** Ponto de partida para editar (medidas de exemplo, em cm). */
export const TABELA_EXEMPLO: TabelaTamanhos = {
  ativa: true, titulo: TITULO_PADRAO, colunas: COLUNAS_PADRAO, rodape: "",
  linhas: [["PP / XXS", "76 – 79", "61 – 64", "84 – 86"], ["P / XS", "81 – 84", "66 – 69", "89 – 92"], ["M / S", "86 – 89", "71 – 74", "94 – 97"], ["G / M", "91 – 94", "76 – 79", "99 – 102"], ["GG / L", "96 – 102", "81 – 86", "104 – 109"]],
};

const txt = (v: any, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Valor vindo do banco/tela -> tabela válida (limites de colunas e linhas, todas as linhas com o mesmo número de colunas). Sem nada útil, devolve null. */
export function normalizarTabela(x: any): TabelaTamanhos | null {
  if (!x || typeof x !== "object") return null;
  const colunas = (Array.isArray(x.colunas) ? x.colunas : []).slice(0, MAX_COLUNAS).map((c: any) => txt(c, 28));
  if (colunas.length < 2) return null;
  const linhas = (Array.isArray(x.linhas) ? x.linhas : []).slice(0, MAX_LINHAS).map((l: any) => colunas.map((_: string, i: number) => txt(Array.isArray(l) ? l[i] : "", 22)));
  return { ativa: x.ativa === true, titulo: txt(x.titulo, 160), colunas, linhas, rodape: txt(x.rodape, 160) };
}
/** Pode virar imagem: ligada, com pelo menos 2 colunas e 1 linha que tenha o tamanho preenchido. */
export const tabelaPronta = (t: TabelaTamanhos | null | undefined): t is TabelaTamanhos => !!t && t.ativa && t.colunas.length >= 2 && t.linhas.some((l) => !!l[0]);
/** Só as linhas que têm o tamanho preenchido (linha em branco não aparece). */
export const linhasValidas = (t: TabelaTamanhos): string[][] => t.linhas.filter((l) => !!(l[0] || "").trim());

/** Quebra o texto em linhas que cabem em `maxW` (palavra maior que a linha fica sozinha). `medir(texto)` = largura em px na fonte usada. */
export function quebrarTexto(texto: string, maxW: number, medir: (t: string) => number): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean); const out: string[] = []; let atual = "";
  for (const p of palavras) {
    const t = atual ? atual + " " + p : p;
    if (atual && medir(t) > maxW) { out.push(atual); atual = p; } else atual = t;
  }
  if (atual) out.push(atual);
  return out;
}

export interface LayoutTabela {
  /** caixa da foto (a foto entra inteira dentro dela); null = sem foto */
  foto: Retangulo | null;
  titulo: { linhas: string[]; cx: number; y: number; px: number; altLinha: number };
  tabela: { x: number; y: number; w: number; colW: number[]; rowH: number; linhas: number; px: number; pad: number; traco: number };
  rodape: { linhas: string[]; cx: number; y: number; px: number; altLinha: number } | null;
}
export interface EntradaTabela { W: number; H: number; tabela: TabelaTamanhos; temFoto: boolean; /** largura do texto em px; `negrito` = fonte em negrito */ medir: (texto: string, px: number, negrito: boolean) => number }

/** Posições de tudo: foto à esquerda, e à direita título, tabela e rodapé empilhados e centralizados na altura da imagem. */
export function layoutTabela(e: EntradaTabela): LayoutTabela {
  const { W, H } = e; const esc = Math.min(W, H) / 1200; const linhasT = linhasValidas(e.tabela); const nCol = e.tabela.colunas.length;
  const margem = 0.04 * W;
  const foto: Retangulo | null = e.temFoto ? { x: 0.03 * W, y: 0.05 * H, w: 0.25 * W, h: 0.9 * H } : null;
  const x0 = foto ? foto.x + foto.w + 0.025 * W : margem, x1 = W - margem, aw = x1 - x0, cx = x0 + aw / 2;

  const pxTitulo = 31 * esc, altT = pxTitulo * 1.36;
  const titulo = e.tabela.titulo ? quebrarTexto(e.tabela.titulo, aw, (t) => e.medir(t, pxTitulo, true)).slice(0, 3) : [];
  const pxRod = 31 * esc, altR = pxRod * 1.36;
  const rodape = e.tabela.rodape ? quebrarTexto(e.tabela.rodape, aw, (t) => e.medir(t, pxRod, true)).slice(0, 3) : [];

  // a tabela divide a largura: a 1ª coluna (tamanho) é mais larga
  const pesos = e.tabela.colunas.map((_, i) => (i === 0 ? 1.45 : 1)); const soma = pesos.reduce((a, b) => a + b, 0);
  const colW = pesos.map((p) => (aw * p) / soma);
  const linhasTotal = linhasT.length + 1;
  const hTitulo = titulo.length * altT, hRod = rodape.length * altR;
  const espaco = 0.045 * H;
  const disponivel = H - 2 * 0.06 * H - hTitulo - hRod - (titulo.length ? espaco : 0) - (rodape.length ? espaco : 0);
  const rowH = Math.max(28 * esc, Math.min(0.1 * H, disponivel / linhasTotal));
  // texto da tabela: cabe na célula? senão encolhe tudo igual (nunca abaixo de 60%)
  const pad = 0.2 * (aw / soma) * 0.35 + 8 * esc;
  let px = Math.min(25 * esc, rowH * 0.3), fator = 1;
  const celulas: { t: string; col: number; neg: boolean }[] = [];
  e.tabela.colunas.forEach((c, i) => celulas.push({ t: c, col: i, neg: true }));
  linhasT.forEach((l) => l.forEach((c, i) => celulas.push({ t: c, col: i, neg: i === 0 }))); 
  for (const c of celulas) { const w = e.medir(c.t, px, c.neg); const util = colW[c.col] - 2 * pad; if (w > util && util > 0) fator = Math.min(fator, util / w); }
  px = px * Math.max(0.6, fator);

  const hTab = rowH * linhasTotal;
  const total = hTitulo + (titulo.length ? espaco : 0) + hTab + (rodape.length ? espaco + hRod : 0);
  let y = Math.max(0.05 * H, (H - total) / 2);
  const tituloY = y; y += hTitulo + (titulo.length ? espaco : 0);
  const tabY = y; y += hTab + espaco;
  return {
    foto,
    titulo: { linhas: titulo, cx, y: tituloY, px: pxTitulo, altLinha: altT },
    tabela: { x: x0, y: tabY, w: aw, colW, rowH, linhas: linhasTotal, px, pad, traco: Math.max(1.5, 2.2 * esc) },
    rodape: rodape.length ? { linhas: rodape, cx, y, px: pxRod, altLinha: altR } : null,
  };
}

const FAMILIA = '"Helvetica Neue", Arial, sans-serif';
/** Largura de um texto no canvas, na fonte da tabela. */
export const medirNoCanvas = (ctx: CanvasRenderingContext2D) => (texto: string, px: number, negrito: boolean) => { ctx.font = `${negrito ? 700 : 400} ${px}px ${FAMILIA}`; return ctx.measureText(texto).width; };

/** Desenha título, tabela e rodapé (a foto é desenhada por quem chama, na caixa `l.foto`). */
export function desenharTabela(ctx: CanvasRenderingContext2D, l: LayoutTabela, t: TabelaTamanhos, cor: string) {
  ctx.save(); ctx.fillStyle = cor; ctx.strokeStyle = cor; ctx.textBaseline = "alphabetic";
  const texto = (s: string, x: number, y: number, px: number, neg: boolean, alinhar: CanvasTextAlign) => { ctx.font = `${neg ? 700 : 400} ${px}px ${FAMILIA}`; ctx.textAlign = alinhar; ctx.fillText(s, x, y); };
  l.titulo.linhas.forEach((s, i) => texto(s, l.titulo.cx, l.titulo.y + l.titulo.altLinha * i + l.titulo.px * 1.02, l.titulo.px, true, "center"));
  const tb = l.tabela; const linhas = linhasValidas(t); const nCol = t.colunas.length;
  ctx.lineWidth = tb.traco;
  ctx.strokeRect(tb.x, tb.y, tb.w, tb.rowH * tb.linhas);
  let xx = tb.x; for (let c = 0; c < nCol - 1; c++) { xx += tb.colW[c]; ctx.beginPath(); ctx.moveTo(xx, tb.y); ctx.lineTo(xx, tb.y + tb.rowH * tb.linhas); ctx.stroke(); }
  for (let r = 1; r < tb.linhas; r++) { const yy = tb.y + tb.rowH * r; ctx.beginPath(); ctx.moveTo(tb.x, yy); ctx.lineTo(tb.x + tb.w, yy); ctx.stroke(); }
  const linhaTexto = (cells: string[], r: number, neg: (i: number) => boolean) => {
    let cx0 = tb.x; cells.forEach((s, i) => { texto(s, cx0 + tb.pad, tb.y + tb.rowH * r + tb.rowH / 2 + tb.px * 0.35, tb.px, neg(i), "left"); cx0 += tb.colW[i]; });
  };
  linhaTexto(t.colunas, 0, () => true);
  linhas.forEach((l2, i) => linhaTexto(l2, i + 1, (c) => c === 0));
  if (l.rodape) l.rodape.linhas.forEach((s, i) => texto(s, l.rodape!.cx, l.rodape!.y + l.rodape!.altLinha * i + l.rodape!.px * 1.02, l.rodape!.px, true, "center"));
  ctx.restore();
}
