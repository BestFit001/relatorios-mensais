// Site > Gerar imagens: a pessoa escreve UM pedido livre (quantas imagens e como cada uma deve ser) e anexa fotos de referência
// (roupa, produto, inspiração). O Claude divide o pedido em imagens e escreve o prompt de cada uma; o Canva gera. Aqui só as regras.
import { extrairJson } from "./iaPosts";

export const MAX_IMAGENS = 8;
export const MAX_REFERENCIAS_SITE = 5;
export const MAX_PEDIDO = 3000;

export interface FormatoImagem { id: string; nome: string; largura: number; altura: number; descricao: string }
export const FORMATOS_IMAGEM: FormatoImagem[] = [
  { id: "quadrado", nome: "Quadrado 1:1 (1200×1200)", largura: 1200, altura: 1200, descricao: "square 1:1" },
  { id: "retrato", nome: "Vertical 4:5 (1080×1350)", largura: 1080, altura: 1350, descricao: "vertical 4:5 portrait" },
  { id: "alto", nome: "Vertical 9:16 (1080×1920)", largura: 1080, altura: 1920, descricao: "tall vertical 9:16" },
  { id: "paisagem", nome: "Horizontal 16:9 (1920×1080)", largura: 1920, altura: 1080, descricao: "wide landscape 16:9" },
  { id: "paisagem32", nome: "Horizontal 3:2 (1800×1200)", largura: 1800, altura: 1200, descricao: "landscape 3:2" },
];
export const formatoImagemPorId = (id: string): FormatoImagem => FORMATOS_IMAGEM.find((f) => f.id === id) || FORMATOS_IMAGEM[0];

export interface ItemPlano { titulo: string; prompt: string }
const limpo = (s: any) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Pedido ao Claude: separar o texto da pessoa em imagens (quantas e como) e escrever o prompt de cada uma. */
export function pedidoPlanejamento(pedido: string, qtdReferencias: number): string {
  return `Você é diretor de arte de e-commerce (marca brasileira Best Fit: bolsas, mochilas, copos, garrafas, roupas e acessórios). A pessoa escreveu um PEDIDO para gerar imagens com IA. Ela mesma define QUANTAS imagens quer e COMO cada uma deve ser.

PEDIDO DA PESSOA:
"""
${String(pedido).slice(0, MAX_PEDIDO)}
"""

${qtdReferencias > 0 ? `Anexo há ${qtdReferencias} imagem(ns) de referência (peças de roupa, produtos ou inspiração). O gerador receberá essas MESMAS imagens junto com cada prompt, então pode se referir a elas como "the garment/product in the reference images".` : "Não há imagens de referência anexas."}

Tarefa:
1. Descubra quantas imagens a pessoa pediu. Se ela não disser, é 1. Máximo ${MAX_IMAGENS}: se pedir mais, faça ${MAX_IMAGENS} e avise no campo "aviso".
2. Para CADA imagem escreva um prompt em inglês, completo e independente (o gerador vê um prompt por vez): quem/o que aparece, roupa ou produto, pose, enquadramento, cenário, luz, clima. Siga à risca o que a pessoa descreveu para aquela imagem; onde ela não especificou, complete com bom senso.
3. Mantenha CONSISTENTE entre as imagens o que a pessoa tratou como o mesmo (a mesma modelo/pessoa, a mesma roupa ou produto, o mesmo cenário) repetindo essa descrição em cada prompt.
4. Não invente texto, logo, preço nem marca nas imagens, a menos que a pessoa peça. Se pedir um texto, escreva-o exatamente como ela pediu, entre aspas.
5. Cada prompt com no máximo 120 palavras, em um único parágrafo.

Responda SOMENTE com JSON: {"imagens":[{"titulo":"<nome curto em português, ex.: Frente>","prompt":"<prompt em inglês>"}],"aviso":"<opcional, em português>"}`;
}

export interface Plano { itens: ItemPlano[]; aviso: string }

export function lerPlano(texto: string): Plano | null {
  const j = extrairJson(texto);
  const lista: any[] = Array.isArray(j?.imagens) ? j.imagens : [];
  const itens = lista
    .map((x, i) => ({ titulo: limpo(x?.titulo) || `Imagem ${i + 1}`, prompt: limpo(x?.prompt) }))
    .filter((x) => x.prompt)
    .slice(0, MAX_IMAGENS);
  if (!itens.length) return null;
  return { itens, aviso: limpo(j?.aviso) };
}

/** Plano de emergência (sem a IA de texto): o pedido inteiro vira UMA imagem. */
export const planoSimples = (pedido: string): Plano => ({ itens: [{ titulo: "Imagem 1", prompt: limpo(pedido).slice(0, MAX_PEDIDO) }], aviso: "" });

/** Prompt final enviado ao gerador para uma imagem do plano. */
export function montarPromptImagem(item: ItemPlano, o: { qtdReferencias: number; formato: FormatoImagem }): string {
  const partes = [
    "Create a finished, professional, ready-to-publish image for the website and online store of a Brazilian e-commerce brand. Natural, true-to-life look, sharp, correct anatomy and hands if people appear, no distorted or garbled text.",
    item.prompt,
    o.qtdReferencias > 0
      ? `Reference images: the ${o.qtdReferencias > 1 ? `${o.qtdReferencias} attached images show` : "attached image shows"} the REAL items to use (clothing, products, accessories or a visual reference). When an item is a real garment or product, reproduce it exactly: same shape, proportions, colors, materials, print and placement, and every functional detail (straps, zippers, pockets, seams, labels, hardware). Do not redesign, recolor, simplify or invent anything. If a person wears or holds it, it must be clearly visible and fit naturally.`
      : "",
    "Do not add any text, letters, numbers, logos or watermarks unless the description above asks for specific text.",
    `Format: ${o.formato.descricao} composition. Keep the important elements away from the edges.`,
  ];
  return partes.filter(Boolean).join("\n\n");
}
