"use client";
// Baixar a apresentação: cada slide é desenhado em 1920x1080 (o mesmo do modo Apresentar),
// vira imagem e entra numa página do PDF ou num slide do PowerPoint.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ALTURA, LARGURA, SlideCanvas } from "../components/SlideCanvas";
import type { Slide } from "../../lib/apresentacao";

type Progresso = (feitos: number, total: number) => void;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quadro = () => new Promise((r) => requestAnimationFrame(() => r(null)));

async function esperarImagens(el: HTMLElement) {
  const imgs = Array.from(el.querySelectorAll("img"));
  await Promise.all(imgs.map((img) => (img.complete && img.naturalWidth > 0)
    ? Promise.resolve()
    : new Promise<void>((r) => { img.onload = () => r(); img.onerror = () => r(); setTimeout(r, 8000); })));
}

/** Desenha cada slide fora da tela e devolve as imagens (JPEG em data URL), na ordem. */
async function capturarSlides(slides: Slide[], aoProgresso?: Progresso): Promise<string[]> {
  const { toJpeg, getFontEmbedCSS } = await import("html-to-image");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-${LARGURA + 200}px;top:0;width:${LARGURA}px;height:${ALTURA}px;overflow:hidden;pointer-events:none;background:#fff`;
  document.body.appendChild(host);
  const root = createRoot(host);
  const imagens: string[] = [];
  let fontes: string | undefined;
  try {
    for (let i = 0; i < slides.length; i++) {
      flushSync(() => root.render(<SlideCanvas slide={slides[i]} />));
      await esperarImagens(host);
      try { await document.fonts?.ready; } catch { /* ignora */ }
      await quadro(); await quadro(); await esperar(60);
      const alvo = (host.firstElementChild as HTMLElement) || host;
      if (fontes === undefined) {
        try { fontes = await getFontEmbedCSS(alvo); } catch { fontes = ""; }
      }
      const url = await toJpeg(alvo, {
        width: LARGURA, height: ALTURA, pixelRatio: 1, quality: 0.92,
        backgroundColor: "#ffffff", fontEmbedCSS: fontes || undefined,
      });
      imagens.push(url);
      aoProgresso?.(i + 1, slides.length);
    }
  } finally {
    root.unmount();
    host.remove();
  }
  return imagens;
}

export function nomeDoArquivo(titulo: string): string {
  const base = (titulo || "Apresentacao").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\w\s.-]/g, " ").replace(/\s+/g, " ").trim();
  return base || "Apresentacao";
}

export async function baixarPdf(slides: Slide[], titulo: string, aoProgresso?: Progresso) {
  const imagens = await capturarSlides(slides, aoProgresso);
  const { jsPDF } = await import("jspdf");
  // Página 16:9 em pontos (960 x 540 pt = 13,33 x 7,5 pol, igual ao PowerPoint widescreen).
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: [960, 540], compress: true });
  imagens.forEach((img, i) => {
    if (i > 0) pdf.addPage([960, 540], "landscape");
    pdf.addImage(img, "JPEG", 0, 0, 960, 540, undefined, "FAST");
  });
  pdf.save(nomeDoArquivo(titulo) + ".pdf");
}

export async function baixarPptx(slides: Slide[], titulo: string, aoProgresso?: Progresso) {
  const imagens = await capturarSlides(slides, aoProgresso);
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13,33 x 7,5 pol (16:9)
  pptx.title = titulo || "Apresentação";
  for (const img of imagens) {
    const s = pptx.addSlide();
    s.background = { color: "FFFFFF" };
    s.addImage({ data: img, x: 0, y: 0, w: 13.333, h: 7.5 });
  }
  await pptx.writeFile({ fileName: nomeDoArquivo(titulo) + ".pptx" });
}
