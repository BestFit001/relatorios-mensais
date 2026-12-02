// Prompt da "Cena (IA)": uma pessoa usando o produto. O texto tem campos {{...}} que o app preenche com os dados do modelo escolhido
// (Padronização IA): título, categoria, descrição, benefícios e medidas. Quem decide COMO o produto é usado é o gerador de imagem, a partir da
// foto de referência e desses dados. O texto fixo não cita a marca (o gerador tende a inventar logo ou texto); o título do produto pode citar, e por isso o prompt manda evitar qualquer texto ou logo na imagem.

export const PROMPT_CENA_PESSOA = `Create a photorealistic lifestyle photograph of one person using the product shown in the reference images. The reference images show the same real product. The product is the hero of the photo.

Product: {{titulo}}. Category: {{categoria}}. Details: {{descricao_resumida}}. Key benefits: {{beneficios}}. Real size: {{altura}} x {{largura}} x {{comprimento}} cm.

Work out how this product is naturally used (carried, worn, held or opened) from the reference images and the product information above, and show exactly that natural use. Choose the pose, the moment and the setting that best demonstrate the product's main benefits.

Product fidelity is the top priority. The product must be an exact copy of the real product in the reference images: same shape, proportions, colors and materials. Reproduce the print exactly, with the same motifs, the same placement and the same colors, with nothing repainted, blurred, merged, simplified or missing. Reproduce every functional detail exactly: straps and handles (width, padding, shoulder pad, mesh, stitching, adjusters, buckles, sliders and attachment points), zippers and zipper pulls, pockets, piping, labels and hardware. Do not redesign, recolor, simplify or invent anything.

Framing: the product must be large, sharp and fully visible, with its straps, handles and hardware clearly readable and not hidden by hands, hair or clothing. Keep a realistic scale for the stated dimensions.

Person: a natural, relaxed adult, aged 25 to 40, in a simple outfit in neutral or soft tones so the print stands out. Candid, unposed moment, not a staged ad. Natural anatomy, correct hands with five fingers.

Scene: a real everyday-leisure location that fits how the product is used, with a sunny, fresh, Brazilian summer feel. Uncluttered background that does not compete with the print.

Realism: it must look like an unretouched photograph taken with a real camera and a prime lens. Natural skin with visible pores, small imperfections and flyaway hairs, true-to-life colors, soft natural daylight, slight natural film grain, realistic depth of field, natural fabric wrinkles and shadows. No HDR look, no airbrushed or glossy skin, no over-sharpening, no glow, no cinematic color grading, no illustration or 3D render look. Square 1:1 composition.`;

export interface DadosPrompt {
  titulo?: string | null; categoria?: string | null; descricao?: string | null;
  beneficios?: { titulo?: string; descricao?: string }[] | null;
  altura?: number | string | null; largura?: number | string | null; comprimento?: number | string | null;
}

const limpo = (s: any) => String(s ?? "").replace(/\s+/g, " ").trim();
const semPonto = (s: string) => s.replace(/[\s.;:,]+$/, "");
const cortar = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");

/** Primeiro trecho da descrição (antes de "Especificações:" ou "Benefícios:"), em uma linha só e sem passar de 500 caracteres. */
export function resumirDescricao(desc: string | null | undefined): string {
  const t = String(desc ?? "").replace(/\r/g, "");
  const corte = t.search(/\n\s*(Especifica[çc][õo]es|Benef[íi]cios|Composi[çc][ãa]o|Cuidados)\s*:/i);
  return semPonto(cortar(limpo(corte >= 0 ? t.slice(0, corte) : t), 500));
}

/** Benefícios escritos na própria descrição ("Benefícios:" com linhas "- Nome: texto"), para quando o modelo ainda não tem benefícios salvos. */
export function beneficiosDaDescricao(desc: string | null | undefined): string[] {
  const t = String(desc ?? "").replace(/\r/g, "");
  const m = t.match(/Benef[íi]cios\s*:\s*\n([\s\S]*?)(?:\n\s*\n|\n\s*(?:Composi[çc][ãa]o|Cuidados|Especifica[çc][õo]es)\s*:|$)/i);
  if (!m) return [];
  return m[1].split("\n").map((l) => semPonto(limpo(l.replace(/^\s*[-•*]\s*/, "")))).filter(Boolean);
}

export function textoBeneficios(d: DadosPrompt): string {
  const salvos = (d.beneficios || []).map((b) => semPonto(limpo([b.titulo, b.descricao].filter(Boolean).join(": ")))).filter(Boolean);
  const lista = salvos.length ? salvos : beneficiosDaDescricao(d.descricao);
  return semPonto(cortar(lista.join("; "), 700));
}

const SEM_DADO = "(not provided)";
const num = (v: any) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? String(Math.round(n * 10) / 10) : ""; };

/** Troca os campos {{...}} pelos dados do produto. Campo sem dado vira "(not provided)"; campo desconhecido é removido. */
export function preencherPrompt(texto: string, d: DadosPrompt): string {
  const v: Record<string, string> = {
    titulo: limpo(d.titulo), categoria: limpo(d.categoria).replace(/\s*>\s*/g, " / "), descricao_resumida: resumirDescricao(d.descricao), beneficios: textoBeneficios(d),
    altura: num(d.altura), largura: num(d.largura), comprimento: num(d.comprimento),
  };
  return String(texto || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_m, k: string) => (k.toLowerCase() in v ? v[k.toLowerCase()] || SEM_DADO : "")).replace(/[ \t]{2,}/g, " ").trim();
}

/** Prompt negativo padrão da Cena (IA): uma regra por linha. A API de imagem do Canva não tem campo de prompt negativo, então o app junta isto ao pedido como regras obrigatórias. */
export const PROMPT_NEGATIVO_CENA = `Missing, blank, blurred, moved or altered brand label, patch, logo or text that exists on the product (it must appear exactly as in the reference images)
Missing or simplified straps, shoulder pad, mesh, buckles, sliders, zippers or zipper pulls
Changed, repainted, blurred, merged or missing parts of the print
Changed product colors, proportions or shape
Any text, letters, logos, watermarks or price tags added to the scene or to the clothes
Extra products or accessories, duplicated or distorted product
Extra fingers, deformed hands, plastic-looking skin
Collage, borders, heavy filters, illustration or 3D render look`;

/**
 * Quantas imagens de referência seguem no pedido, nesta ordem: as fotos principais, os detalhes (close da etiqueta/logo/ferragem) e os quadros do vídeo.
 * `textoLogo`: o que está escrito na etiqueta/logo do produto, para o gerador reproduzir as letras.
 */
export interface RefsDoPedido { fotos: number; quadros: number; detalhes?: number; textoLogo?: string }

/**
 * Avisa o gerador de qual é cada referência. As fotos principais são a fonte da verdade; os detalhes são close-ups da etiqueta/logo que devem sair
 * idênticos; os quadros do vídeo entram só como complemento, para conferir o que as fotos não mostram (verso, laterais, alças, ferragens),
 * sem copiar a luz, o fundo nem a qualidade do vídeo.
 */
export function textoDasReferencias(r: RefsDoPedido): string {
  const n = Math.max(0, Math.floor(r.fotos)), m = Math.max(0, Math.floor(r.quadros)), d = Math.max(0, Math.floor(r.detalhes || 0));
  const logo = String(r.textoLogo || "").replace(/["\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const faixa = (de: number, qtd: number) => (qtd === 1 ? `Image ${de}` : `Images ${de} to ${de + qtd - 1}`);
  const partes: string[] = [];
  if (n > 0 && (m > 0 || d > 0)) partes.push(`Reference images: ${n === 1 ? "Image 1 is the main product photo" : `Images 1 to ${n} are the main product photos`} and the source of truth for the product's shape, print, colors and details.`);
  if (n > 0 && d > 0) partes.push(`${faixa(n + 1, d)} ${d === 1 ? "is a close-up" : "are close-ups"} of the product's brand label, logo or hardware: reproduce ${d === 1 ? "it" : "them"} exactly in the scene, with the same shape, colors, lettering, size and position on the product, sharp and legible, never blank, blurred or replaced by invented letters.`);
  if (logo) partes.push(`The label/logo on the product reads exactly: "${logo}". Render these exact letters, correctly spelled, clearly readable and facing the camera.`);
  if (n > 0 && m > 0) partes.push(`${m === 1 ? `Image ${n + d + 1} is a frame` : `Images ${n + d + 1} to ${n + d + m} are frames`} from a product video, supplied only as a complement to check details that are not visible in the main photos (for example the back, the sides, the straps, the hardware or small details). Never copy the video frames' lighting, background, framing, motion blur or lower image quality, and if a video frame conflicts with the main photos, follow the main photos.`);
  return partes.join(" ");
}

/**
 * Como ESTE tipo de produto é usado de verdade, para a cena não sair com pose sem sentido (garrafa segurada pela tampa, apontando para cima, mochila no braço etc.).
 * Reconhece o tipo pelo título e pela categoria do modelo escolhido; tipo desconhecido não recebe nada (vale o resto do prompt).
 */
const USOS: { chaves: RegExp; tipo: string; uso: string }[] = [
  { chaves: /garrafa|squeeze|caneca|copo termico|copo/, tipo: "bottle",
    uso: "This product is a drinking bottle. Show it the way people really use a bottle: held upright in one relaxed hand by its body at waist or chest height, or the person drinking from it, or the bottle standing on a bench, table, towel or sand next to the person, or in a bag side pocket. Never hold it up by the cap or the neck, never balance it on an open palm pointing upward, never lift it like a trophy or a torch, and never show it upside down or lying in the air. Keep the lid closed (unless drinking), and keep the whole bottle and its print clearly visible." },
  { chaves: /pochete|pouch/, tipo: "waist bag",
    uso: "This product is a waist bag (fanny pack). Show it worn the way it is really worn: fastened around the waist or crossed over the chest, sitting flat against the body with the strap fastened, zipper side facing outward. Do not hold it in the hand or hang it from a finger." },
  { chaves: /cooler|termic[ao] (de )?(bolsa|lancheira)|bolsa termica|lancheira|lunch/, tipo: "cooler bag",
    uso: "This product is an insulated cooler bag. Show it carried by its handle or shoulder strap in a picnic, beach or park moment, or standing closed on a surface (a picnic blanket, a bench, the sand) next to the person. Do not wear it like a backpack unless it clearly has backpack straps. Keep it upright, closed and fully visible." },
  { chaves: /mochila|backpack/, tipo: "backpack",
    uso: "This product is a backpack. Show it worn the way a backpack is worn: on the back with both straps over the shoulders, in a three-quarter back or side view that shows the print on the front panel and the straps, or carried by the top handle at the side. Do not carry it like a handbag, and do not drag it." },
  { chaves: /\bmala\b|valise|trolley/, tipo: "suitcase",
    uso: "This product is a travel bag or suitcase. Show it standing upright next to the person, held by its handle at the side (pulled if it has wheels), or being carried by its handles, in a travel moment. Keep the whole bag visible with its print and straps." },
  { chaves: /necessaire|nécessaire|estojo|porta objetos|case /, tipo: "pouch",
    uso: "This product is a small pouch or case. Show it held in one hand at waist or chest height, or placed on a table, bench or towel with a few matching everyday items (never covering the print), zipper closed or slightly open. It is not worn on the body." },
  { chaves: /bolsa|bag\b|tote|sacola|ecobag/, tipo: "handbag",
    uso: "This product is a handbag. Show it the way a handbag is carried: on the shoulder, crossed over the body, or held by the handle(s) at the side of the body, with the print facing the camera and the handle or strap lying naturally. Do not hold it up in the air." },
  { chaves: /touca|natacao/, tipo: "swim cap",
    uso: "This product is a swim cap. Show it worn on the head, snug, in a pool or beach moment." },
  { chaves: /toalha/, tipo: "towel",
    uso: "This product is a towel. Show it draped over the shoulders, laid out on sand or a lounger, or held folded, with the print visible." },
];
const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function usoNaturalDoProduto(d: Pick<DadosPrompt, "titulo" | "categoria">): string {
  const titulo = semAcento(limpo(d.titulo)), categoria = semAcento(limpo(d.categoria));
  // o tipo do produto é a primeira palavra-chave do título ("Mochila Porta Garrafa" é mochila); depois vem a categoria e, por último, o título todo
  const escopos = [titulo.split(" ").slice(0, 3).join(" "), categoria.split(">").pop() || "", titulo, categoria].filter((t) => t.trim());
  for (const t of escopos) {
    let melhor: { i: number; uso: string } | null = null;
    for (const u of USOS) { const m = t.match(u.chaves); if (m && m.index !== undefined && (!melhor || m.index < melhor.i)) melhor = { i: m.index, uso: u.uso }; }
    if (melhor) return `Product-specific use (follow this, it overrides any other pose idea): ${melhor.uso}`;
  }
  return "";
}

/** Texto final enviado ao gerador: o prompt com os dados do produto + as proibições (uma por linha vira um item). */
export function montarPromptCena(positivo: string, negativo: string | null | undefined, d: DadosPrompt, refs?: RefsDoPedido): string {
  let base = preencherPrompt(positivo, d);
  const complemento = [usoNaturalDoProduto(d), refs ? textoDasReferencias(refs) : ""].filter(Boolean).join("\n\n"); // o uso do produto e as referências entram logo depois do primeiro parágrafo
  if (complemento) {
    const corte = base.indexOf("\n\n");
    base = corte < 0 ? `${base}\n\n${complemento}` : `${base.slice(0, corte)}\n\n${complemento}${base.slice(corte)}`;
  }
  const itens = preencherPrompt(String(negativo || ""), d).split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
  if (!itens.length) return base;
  return `${base}\n\nMust NOT happen (hard requirements, never break these):\n${itens.map((x) => "- " + x).join("\n")}`;
}

/**
 * Pedido para melhorar só a logo/etiqueta de uma imagem de anúncio já montada (a foto real do produto).
 * A imagem 1 é a montagem e deve sair praticamente igual (cerca de 90%); as demais são close-ups da logo, que servem de conceito para redesenhá-la com mais qualidade.
 */
export function promptMelhorarLogo(nClose: number, textoLogo?: string): string {
  const d = Math.max(1, Math.floor(nClose));
  const logo = String(textoLogo || "").replace(/["\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const closes = d === 1 ? "Image 2 is a close-up of the product's logo/label" : `Images 2 to ${d + 1} are close-ups of the product's logo/label`;
  return [
    "Edit the first image, which is a finished e-commerce product image. Keep it about 90% identical to the original: same composition, same product, same shape, colors, print, background, text, framing and size. Do not add, remove, move or restyle anything.",
    `Change only the brand logo/label on the product. ${closes}; use ${d === 1 ? "it" : "them"} as the concept and redraw the logo on the product with the same design, colors, lettering, size and position, but sharper, cleaner and higher quality.`,
    logo ? `The logo/label reads exactly: "${logo}". Keep these exact letters, correctly spelled and legible.` : "",
    "Never blur, replace, invent or misspell the logo, and never alter any other part of the image.",
  ].filter(Boolean).join(" ");
}
