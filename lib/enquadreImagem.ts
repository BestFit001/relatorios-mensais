// Tamanho e posição do produto nas imagens do gerador (foto inteira, detalhe, colagem e benefícios).
// Geometria pura, sem navegador. O "tamanho" vai de 0 a 100, como o controle da imagem de medidas:
//  - fotos que ficam inteiras (foto inteira, benefícios): 100 = o produto encosta nas bordas da imagem; o automático é o que já cabia com a margem;
//  - fotos que preenchem o quadro (detalhe, colagem): 50 = preenche o quadro (o automático); 100 = dobro (aproximado); abaixo de 50 sobra fundo.
// Mover (dx, dy) é fração da largura/altura da imagem (ou do quadro, na colagem).

import type { Retangulo } from "./imagensAnuncio";

export interface AjusteEnquadre { tamanho?: number; dx?: number; dy?: number }

export const TAMANHO_MIN = 1;
export const TAMANHO_MAX = 100;
/** Quanto o produto pode ser deslocado (fração da imagem); mais que isso ele sairia quase todo da tela. */
export const DESLOC_MAX = 0.5;
/** Nas fotos que preenchem o quadro, tamanho 50 é o automático e 100 é este múltiplo. */
export const ZOOM_MAX_QUADRO = 2;
export const TAMANHO_AUTO_QUADRO = 50;

export const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
export const temAjuste = (a?: AjusteEnquadre | null): a is AjusteEnquadre => !!a && (a.tamanho !== undefined || !!a.dx || !!a.dy);

/** Tamanho (0–100) que corresponde à caixa automática de uma foto inteira. */
export function tamanhoAutomaticoInteira(auto: Retangulo, fotoW: number, fotoH: number, W: number, H: number): number {
  if (fotoW <= 0 || fotoH <= 0) return TAMANHO_MAX;
  const kMax = Math.min(W / fotoW, H / fotoH);
  return limitar(Math.round(((auto.w / fotoW) / kMax) * 100), TAMANHO_MIN, TAMANHO_MAX);
}

/** Caixa final de uma foto inteira: o tamanho escolhido (ou o automático) a partir do centro da caixa automática, mais o deslocamento. */
export function ajustarCaixaInteira(auto: Retangulo, fotoW: number, fotoH: number, W: number, H: number, aj?: AjusteEnquadre | null): Retangulo {
  if (!temAjuste(aj) || fotoW <= 0 || fotoH <= 0) return auto;
  const kMax = Math.min(W / fotoW, H / fotoH);
  const k = aj.tamanho !== undefined ? kMax * (limitar(aj.tamanho, TAMANHO_MIN, TAMANHO_MAX) / 100) : auto.w / fotoW;
  const w = fotoW * k, h = fotoH * k;
  const cx = auto.x + auto.w / 2 + limitar(aj.dx || 0, -DESLOC_MAX, DESLOC_MAX) * W;
  const cy = auto.y + auto.h / 2 + limitar(aj.dy || 0, -DESLOC_MAX, DESLOC_MAX) * H;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Onde a foto inteira é desenhada dentro de um quadro (que a recorta): sai do quadro quando o tamanho passa de 50. */
export function ajustarFotoNoQuadro(quadro: Retangulo, fotoW: number, fotoH: number, aj?: AjusteEnquadre | null): Retangulo {
  const kCobrir = fotoW > 0 && fotoH > 0 ? Math.max(quadro.w / fotoW, quadro.h / fotoH) : 1;
  const t = limitar(aj?.tamanho ?? TAMANHO_AUTO_QUADRO, TAMANHO_MIN, TAMANHO_MAX);
  const k = kCobrir * ZOOM_MAX_QUADRO * (t / 100);
  const w = fotoW * k, h = fotoH * k;
  const cx = quadro.x + quadro.w / 2 + limitar(aj?.dx || 0, -DESLOC_MAX, DESLOC_MAX) * quadro.w;
  const cy = quadro.y + quadro.h / 2 + limitar(aj?.dy || 0, -DESLOC_MAX, DESLOC_MAX) * quadro.h;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Junta uma mudança ao ajuste atual; valores fora do limite são aparados. `undefined` em tamanho volta ao automático. */
export function mesclarEnquadre(atual: AjusteEnquadre | undefined, mudanca: AjusteEnquadre): AjusteEnquadre {
  const r: AjusteEnquadre = { ...(atual || {}), ...mudanca };
  if (r.tamanho !== undefined) r.tamanho = limitar(Math.round(r.tamanho), TAMANHO_MIN, TAMANHO_MAX);
  if (r.dx !== undefined) r.dx = limitar(r.dx, -DESLOC_MAX, DESLOC_MAX);
  if (r.dy !== undefined) r.dy = limitar(r.dy, -DESLOC_MAX, DESLOC_MAX);
  return r;
}
