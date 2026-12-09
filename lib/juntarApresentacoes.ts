// Apresentação Time > "Juntar apresentações com IA": a pessoa sobe 2 ou mais apresentações (PDF/PPTX), escreve o que quer de cada uma
// (ex.: "usar só os slides do TikTok", "remover o que repetir a outra") e uma instrução geral. A IA lê o conteúdo de todos os slides e devolve um
// PLANO: o que fica, o que sai (com motivo), o que se junta, a ordem, textos reescritos, slides novos de apoio e observações (ex.: números divergentes).
// A pessoa revisa o plano e só então a apresentação nova é criada (nada existente é alterado).
// Regras de ouro: as instruções da pessoa mandam; números só os que já estão nos slides; slide vindo de PDF é imagem (a IA só mantém, remove ou move).
// Este arquivo não depende de servidor nem de navegador: o prompt, o leitor da resposta e a aplicação do plano são testáveis sozinhos.
import { extrairJson } from "./iaPosts";
import { duplicarSlide, novoBloco, novoId, type BlocoTexto, type LayoutSlide, type Slide } from "./apresentacao";

export const MAX_FONTES = 6;
export const MAX_SLIDES_TOTAL = 200;
export const MAX_INSTRUCAO = 3000;
export const MAX_INSTRUCAO_GERAL = 4000;
export const MAX_TEXTO_SLIDE = 700;
export const MAX_IMAGENS_IA = 8;   // cada imagem atrasa a resposta; a IA só precisa ver as páginas sem texto mais importantes

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const letraDaFonte = (i: number) => LETRAS[i] || `F${i + 1}`;
export const refDoSlide = (fonte: number, n: number) => `${letraDaFonte(fonte)}${n}`;

export interface SlideParaIA {
  ref: string;
  /** posição do slide na apresentação (1, 2, 3…) */
  n: number;
  tipo: "capa" | "conteudo" | "secao" | "imagem_pdf";
  titulo: string;
  subtitulo: string;
  /** blocos de texto do slide (b = posição do bloco no slide), os únicos que a IA pode reescrever */
  textos: { b: number; texto: string }[];
  imagens: number;
  /** só PDF: texto que o PDF tem na página (pode estar vazio quando a página é só imagem) */
  textoPdf?: string;
  /** só PDF: página sem texto; a IA só a "vê" se houver miniatura anexada */
  semTexto?: boolean;
}
export interface FonteParaIA { letra: string; nome: string; formato: "pdf" | "pptx"; instrucao: string; slides: SlideParaIA[] }

const limpo = (v: unknown, max = 220) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const limparTexto = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

/** Resumo de um slide do app para a IA. `textoPdf` só para páginas de PDF. */
export function resumirSlide(s: Slide, ref: string, n: number, extra: { textoPdf?: string; limite?: number } = {}): SlideParaIA {
  const lim = extra.limite ?? MAX_TEXTO_SLIDE;
  const textos = s.blocos.map((b, i) => (b.tipo === "texto" && b.texto.trim() ? { b: i, texto: limparTexto(b.texto, lim) } : null)).filter(Boolean) as { b: number; texto: string }[];
  const imagens = s.blocos.reduce((t, b) => t + (b.tipo === "imagens" ? b.urls.length : 0), 0) + (s.imagem ? 1 : 0);
  const ehPdf = s.layout === "imagem";
  const r: SlideParaIA = { ref, n, tipo: s.layout === "imagem" ? "imagem_pdf" : s.layout, titulo: limpo(s.titulo, 160), subtitulo: limpo(s.subtitulo, 160), textos, imagens };
  if (ehPdf) { const t = limparTexto(extra.textoPdf, lim); r.textoPdf = t; if (t.length < 25) r.semTexto = true; }
  return r;
}

export function pedidoJuntar(instrucaoGeral: string, fontes: FonteParaIA[], refsComImagem: string[] = []): string {
  const geral = limparTexto(instrucaoGeral, MAX_INSTRUCAO_GERAL) || "(o gestor não escreveu instrução geral: junte as apresentações na ordem em que vieram, sem remover nada)";
  const lista = fontes.map((f) => ({ apresentacao: f.letra, arquivo: f.nome, formato: f.formato, instrucaoDoGestorParaEstaApresentacao: limparTexto(f.instrucao, MAX_INSTRUCAO) || "(sem instrução específica)", slides: f.slides }));
  return `Você é o editor da apresentação do time de e-commerce da Best Fit (marca brasileira de garrafas, copos, squeezes, lancheiras, mochilas e acessórios). O gestor enviou ${fontes.length} apresentação(ões) e escreveu o que quer de cada uma. Seu trabalho: analisar o conteúdo de TODOS os slides e montar a apresentação final, decidindo o que fica, o que sai, o que se junta, a ordem e o texto, seguindo as instruções dele. Escreva em português do Brasil.

INSTRUÇÃO GERAL DO GESTOR:
"""
${geral}
"""

APRESENTAÇÕES ENVIADAS (cada slide tem uma referência: A3 = slide 3 da apresentação A). Cada apresentação traz a instrução que o gestor escreveu para ela:
${JSON.stringify(lista)}
${refsComImagem.length ? `\nAs imagens anexadas, na ordem, são as miniaturas destes slides de PDF que não têm texto: ${refsComImagem.join(", ")}. Use-as para entender o conteúdo.\n` : ""}
REGRAS (leia com atenção):
1. As instruções do gestor mandam: a específica de cada apresentação e a geral. Só remova um slide se alguma instrução pedir (duplicados, partes que ele manda tirar etc.). Sem pedido para remover, mantenha todos. Se duas instruções se contradizem, siga a específica da apresentação e avise em "observacoes".
2. Duplicado = slides que tratam do mesmo assunto (mesmo canal, período ou tema) com conteúdo igual ou quase igual, na mesma apresentação ou em apresentações diferentes. Ao tirar um duplicado, mantenha a versão mais completa e atual. Se o slide removido tiver informação que falta no mantido, leve essa informação para o texto do slide mantido (campo "textos") e diga isso no "motivo".
3. Números: copie só números que estão nos slides, exatamente como estão. Nunca calcule, estime nem invente. Se slides diferentes trazem números diferentes para a mesma coisa, não escolha em silêncio: siga a instrução do gestor (ex.: "valem os da apresentação B") e registre a divergência em "observacoes".
4. Reescrever texto só quando a instrução pedir (ou para juntar informação de duplicados). Quando reescrever, mantenha os fatos e os números. Slides do tipo "imagem_pdf" são imagens: não dá para mudar o texto deles, só manter, remover ou mudar de posição.
5. Você pode criar slides novos (separador de seção, capa, resumo) só quando ajudarem a cumprir a instrução (ex.: "agrupar por canal" pede um separador por canal). Neles use só fatos e números que estão nos slides enviados.
6. Todo slide enviado tem de aparecer exatamente uma vez: ou em "slides" (campo "origem") ou em "removidos" (com motivo claro). A ordem de "slides" é a ordem final.
7. Em "textos", "b" é o número do bloco de texto do slide (campo "b" dos textos do slide). Só use blocos que existem. "titulo" e "subtitulo" só quando for mudar o do slide.
8. RESPOSTA CURTA (a resposta demora quanto mais você escrever): em "slides", slide mantido do jeito que veio e na posição natural leva SÓ {"origem":"A3"}, sem "motivo" e sem outros campos. "motivo" (até 10 palavras) só quando o slide mudou de lugar, teve texto reescrito, ou é novo. Em "removidos", "motivo" curto (até 10 palavras). "observacoes": no máximo 6 avisos úteis ao gestor (números divergentes, slide que não deu para entender, instrução que não foi possível cumprir etc.).
9. Você só enxerga o conteúdo dos slides enviados: não tem acesso ao banco de dados, às planilhas nem à internet. Se o gestor pedir para buscar, conferir ou preencher dados que não estão nos slides, NÃO invente: deixe o slide como está (ou use [a preencher] no texto) e explique em "observacoes" o que faltou.
10. Sem emojis. Sem markdown.

Responda SOMENTE com JSON neste formato, sem texto antes ou depois:
{"titulo":"nome sugerido para a apresentação final","slides":[{"origem":"A1"},{"origem":"A3","titulo":"só se mudar","textos":[{"b":0,"texto":"só se reescrever"}],"motivo":"só se mudou"},{"origem":null,"novo":{"layout":"secao","titulo":"","subtitulo":"","textos":[""]},"motivo":""}],"removidos":[{"origem":"B7","duplicadoDe":"A5","motivo":""}],"observacoes":[""]}
("titulo", "subtitulo" e "textos" em um slide de origem são opcionais: omita o que não muda. "layout" de slide novo: "capa", "secao" ou "conteudo".)`;
}

export interface PlanoSlide {
  /** referência do slide de origem; null = slide novo criado pela IA */
  origem: string | null;
  titulo?: string;
  subtitulo?: string;
  textos?: { b: number; texto: string }[];
  novo?: { layout: LayoutSlide; titulo: string; subtitulo: string; textos: string[] };
  motivo: string;
}
export interface PlanoRemovido { origem: string; motivo: string; duplicadoDe?: string }
export interface PlanoJuntar { titulo: string; slides: PlanoSlide[]; removidos: PlanoRemovido[]; observacoes: string[]; avisos: string[] }
export interface InfoRef { editavel: boolean; blocosTexto: number[] }

/**
 * Lê a resposta da IA. Só aceita referências que existem, nunca repete um slide e coloca no fim (com aviso) os que a IA não decidiu.
 * `refs` = referência -> o que dá para editar naquele slide (em ordem de apresentação). Devolve null quando não dá para usar nada.
 */
export function lerPlano(texto: string, refs: Map<string, InfoRef>): PlanoJuntar | null {
  const j = extrairJson(texto);
  if (!j || typeof j !== "object" || !Array.isArray(j.slides)) return null;
  const avisos: string[] = [];
  const usados = new Set<string>();
  const slides: PlanoSlide[] = [];
  for (const s of j.slides as any[]) {
    if (!s || typeof s !== "object") continue;
    const motivo = limpo(s.motivo, 200);
    if (s.origem === null || s.origem === undefined || s.origem === "") {
      const n = s.novo && typeof s.novo === "object" ? s.novo : null;
      const titulo = limpo(n?.titulo, 120), subtitulo = limpo(n?.subtitulo, 160);
      const textos = (Array.isArray(n?.textos) ? n.textos : []).map((t: unknown) => limparTexto(t, 1200)).filter(Boolean).slice(0, 6);
      if (!n || (!titulo && !textos.length)) { avisos.push("A IA propôs um slide novo vazio; ele foi ignorado."); continue; }
      const layout: LayoutSlide = n.layout === "capa" || n.layout === "secao" ? n.layout : "conteudo";
      slides.push({ origem: null, novo: { layout, titulo, subtitulo, textos }, motivo });
      continue;
    }
    const ref = String(s.origem).trim().toUpperCase();
    const info = refs.get(ref);
    if (!info) { avisos.push(`A IA citou o slide ${ref}, que não existe; foi ignorado.`); continue; }
    if (usados.has(ref)) { avisos.push(`A IA usou o slide ${ref} mais de uma vez; só a primeira vez valeu.`); continue; }
    usados.add(ref);
    const item: PlanoSlide = { origem: ref, motivo };
    const titulo = limpo(s.titulo, 160), subtitulo = limpo(s.subtitulo, 160);
    const edicoes = (Array.isArray(s.textos) ? s.textos : [])
      .map((t: any) => ({ b: Number(t?.b), texto: limparTexto(t?.texto, 1500) }))
      .filter((t: { b: number; texto: string }) => Number.isInteger(t.b) && t.texto);
    if (!info.editavel) {
      if (titulo || subtitulo || edicoes.length) avisos.push(`O slide ${ref} vem de um PDF (é uma imagem): o texto dele não pode ser mudado, então foi mantido como está.`);
    } else {
      if (titulo) item.titulo = titulo;
      if (subtitulo) item.subtitulo = subtitulo;
      const boas = edicoes.filter((t: { b: number }) => info.blocosTexto.includes(t.b));
      if (boas.length < edicoes.length) avisos.push(`A IA tentou mudar um bloco que não existe no slide ${ref}; essa mudança foi ignorada.`);
      if (boas.length) item.textos = boas;
    }
    slides.push(item);
  }
  const removidos: PlanoRemovido[] = [];
  for (const r of Array.isArray(j.removidos) ? j.removidos : []) {
    const ref = String(r?.origem ?? "").trim().toUpperCase();
    if (!refs.has(ref)) { if (ref) avisos.push(`A IA citou o slide ${ref} como removido, mas ele não existe.`); continue; }
    if (usados.has(ref)) { avisos.push(`O slide ${ref} aparece como mantido e como removido; ele foi mantido.`); continue; }
    if (removidos.some((x) => x.origem === ref)) continue;
    const dup = String(r?.duplicadoDe ?? "").trim().toUpperCase();
    removidos.push({ origem: ref, motivo: limpo(r?.motivo, 200) || "sem motivo informado pela IA", ...(refs.has(dup) && dup !== ref ? { duplicadoDe: dup } : {}) });
  }
  if (slides.length === 0 && removidos.length === 0) return null;   // nenhuma decisão aproveitável: vale como resposta ruim (a chamada tenta de novo)
  const decididos = new Set([...usados, ...removidos.map((r) => r.origem)]);
  const sobrou = [...refs.keys()].filter((r) => !decididos.has(r));
  for (const ref of sobrou) slides.push({ origem: ref, motivo: "A IA não decidiu sobre este slide: ficou no final para você revisar." });
  if (sobrou.length) avisos.push(`A IA não decidiu sobre ${sobrou.length} slide(s) (${sobrou.slice(0, 8).join(", ")}${sobrou.length > 8 ? "…" : ""}); eles ficaram no final.`);
  return {
    titulo: limpo(j.titulo, 100),
    slides, removidos,
    observacoes: (Array.isArray(j.observacoes) ? j.observacoes : []).map((o: unknown) => limpo(o, 260)).filter(Boolean).slice(0, 8),
    avisos,
  };
}

/** Monta os slides finais a partir do plano. `origens` guarda os slides lidos (com as imagens já com a URL final). Cada slide de origem é copiado (ids novos). */
export function aplicarPlano(plano: PlanoJuntar, origens: Map<string, Slide>): { slides: Slide[]; avisos: string[] } {
  const avisos: string[] = [];
  const slides: Slide[] = [];
  for (const p of plano.slides) {
    if (p.origem === null) {
      const n = p.novo!;
      const s: Slide = { id: novoId(), layout: n.layout, titulo: n.titulo, subtitulo: n.subtitulo, blocos: [] };
      if (n.layout === "conteudo") s.blocos = n.textos.map((t) => ({ ...(novoBloco("texto") as BlocoTexto), texto: t }));
      else if (n.textos.length) s.subtitulo = s.subtitulo || n.textos.join(" ");
      slides.push(s);
      continue;
    }
    const base = origens.get(p.origem);
    if (!base) { avisos.push(`Não encontrei o slide ${p.origem} para montar.`); continue; }
    const copia = duplicarSlide(base);
    if (p.titulo) copia.titulo = p.titulo;
    if (p.subtitulo) copia.subtitulo = p.subtitulo;
    for (const t of p.textos || []) {
      const b = copia.blocos[t.b];
      if (b && b.tipo === "texto") b.texto = t.texto; else avisos.push(`Não consegui aplicar a mudança de texto no slide ${p.origem}.`);
    }
    slides.push(copia);
  }
  return { slides, avisos };
}

/** Quantos slides a IA vai mexer no texto, quantos saem e quantos são novos (para o resumo do plano). */
export function contarPlano(p: PlanoJuntar) {
  return {
    finais: p.slides.length,
    removidos: p.removidos.length,
    novos: p.slides.filter((s) => s.origem === null).length,
    reescritos: p.slides.filter((s) => s.origem !== null && (s.titulo || s.subtitulo || (s.textos && s.textos.length))).length,
  };
}
