// Treinamento da IA do Marketing: padrões da marca (escritos pela gestão) + biblioteca de exemplos aprovados (ou a evitar).
// Aqui só há regras puras (sem rede nem tela). A IA "aprende" lendo estes padrões e exemplos em cada pedido (não é treino do modelo).

export const CAMPO_PADROES = "mkt_treino_padroes";
export const CAMPO_ITENS = "mkt_treino_itens";
export const PREFIXO_ARQUIVOS = "treino/";   // pasta das imagens no Storage (bucket "anexos")

export const TIPOS_ITEM = ["imagem", "post", "legenda", "hashtags", "outro"] as const;
export type TipoItem = (typeof TIPOS_ITEM)[number];
export const NOME_TIPO: Record<TipoItem, string> = { imagem: "Imagem", post: "Post completo", legenda: "Legenda", hashtags: "Hashtags", outro: "Outro" };
export type Parecer = "aprovado" | "evitar";

export const MAX_ITENS = 300;
export const MAX_TEXTO = 2200;
export const MAX_NOTA = 400;
export const MAX_TITULO = 90;
export const MAX_PADRAO = 2500;

export interface Padroes { imagens: string; legendas: string; hashtags: string; tom: string; evitar: string; atualizadoPor?: string; atualizadoEm?: string }
export const PADROES_VAZIOS: Padroes = { imagens: "", legendas: "", hashtags: "", tom: "", evitar: "" };
export const CAMPOS_PADRAO: { id: keyof Omit<Padroes, "atualizadoPor" | "atualizadoEm">; nome: string; dica: string }[] = [
  { id: "imagens", nome: "Padrão das imagens", dica: "Como as imagens dos posts devem ser: cores, fundo, iluminação, enquadramento, onde fica o produto, uso de pessoas, texto na arte, logo, margens, proporções." },
  { id: "legendas", nome: "Padrão das legendas", dica: "Estrutura (gancho, corpo, chamada para ação), tamanho, uso de emojis, o que sempre ou nunca dizer." },
  { id: "hashtags", nome: "Padrão das hashtags", dica: "Quantidade, hashtags fixas da marca, mistura de amplas e de nicho, as que não devem ser usadas." },
  { id: "tom", nome: "Tom de voz da marca", dica: "Como a Best Fit fala com o público: próximo, esportivo, divertido, direto… com exemplos de expressões." },
  { id: "evitar", nome: "O que nunca fazer", dica: "Proibições: assuntos, palavras, estilos de imagem, promessas, marcas de terceiros." },
];

export interface ItemTreino {
  id: string;
  tipo: TipoItem;
  parecer: Parecer;
  titulo: string;
  texto: string;          // legenda, hashtags ou descrição do post
  hashtags: string[];
  formato: string;        // feed | quadrado | vertical | "" (livre)
  nota: string;           // por que foi aprovado ou o que evitar
  caminho: string;        // imagem no Storage (treino/…), vazio se não houver
  estilo: string;         // resumo visual da imagem, escrito pela IA ao enviar (vazio se não deu)
  por: string;            // e-mail de quem enviou
  em: string;             // ISO
}

const txt = (v: any, max: number) => String(v ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
const uma = (v: any, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function limparPadroes(o: any): Padroes {
  const p: Padroes = { ...PADROES_VAZIOS };
  for (const c of CAMPOS_PADRAO) p[c.id] = txt(o?.[c.id], MAX_PADRAO);
  if (o?.atualizadoPor) p.atualizadoPor = uma(o.atualizadoPor, 120);
  if (o?.atualizadoEm) p.atualizadoEm = uma(o.atualizadoEm, 40);
  return p;
}

export const limparHashtags = (v: any): string[] =>
  Array.from(new Set((Array.isArray(v) ? v : String(v ?? "").split(/[\s,]+/)).map((h: any) => uma(h, 40).replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean))).slice(0, 30) as string[];

/** Caminho de imagem válido: só dentro da pasta de treino, sem "..". */
export const caminhoValido = (c: any): boolean => typeof c === "string" && c.startsWith(PREFIXO_ARQUIVOS) && c.length < 200 && !c.includes("..") && /^[\w\-./]+$/.test(c);

export function limparItem(o: any): ItemTreino | null {
  if (!o || typeof o !== "object") return null;
  const tipo = (TIPOS_ITEM as readonly string[]).includes(String(o.tipo)) ? (o.tipo as TipoItem) : null;
  if (!tipo) return null;
  const caminho = caminhoValido(o.caminho) ? String(o.caminho) : "";
  const texto = txt(o.texto, MAX_TEXTO), hashtags = limparHashtags(o.hashtags);
  if (!texto && !caminho && !hashtags.length) return null;   // item vazio
  const id = /^[a-z0-9]{6,40}$/i.test(String(o.id || "")) ? String(o.id) : "";
  if (!id) return null;
  return {
    id, tipo, parecer: o.parecer === "evitar" ? "evitar" : "aprovado",
    titulo: uma(o.titulo, MAX_TITULO), texto, hashtags,
    formato: ["feed", "quadrado", "vertical"].includes(String(o.formato)) ? String(o.formato) : "",
    nota: txt(o.nota, MAX_NOTA), caminho, estilo: uma(o.estilo, 700),
    por: uma(o.por, 120), em: uma(o.em, 40) || new Date(0).toISOString(),
  };
}

export const limparItens = (lista: any): ItemTreino[] => (Array.isArray(lista) ? lista : []).map(limparItem).filter(Boolean).slice(0, MAX_ITENS) as ItemTreino[];

export const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export interface ResumoTreino { aprovados: number; evitar: number; comImagem: number; porTipo: Record<TipoItem, number>; padroesPreenchidos: number }
export function resumoTreino(p: Padroes, itens: ItemTreino[]): ResumoTreino {
  const porTipo = { imagem: 0, post: 0, legenda: 0, hashtags: 0, outro: 0 } as Record<TipoItem, number>;
  for (const i of itens) porTipo[i.tipo]++;
  return {
    aprovados: itens.filter((i) => i.parecer === "aprovado").length, evitar: itens.filter((i) => i.parecer === "evitar").length,
    comImagem: itens.filter((i) => i.caminho).length, porTipo, padroesPreenchidos: CAMPOS_PADRAO.filter((c) => p[c.id]).length,
  };
}

const maisRecentes = (l: ItemTreino[]) => [...l].sort((a, b) => (a.em < b.em ? 1 : a.em > b.em ? -1 : 0));
const cortar = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export interface OpcoesBloco { exemplos?: number; evitar?: number; so?: "texto" | "imagem" | "tudo"; limite?: number }

/**
 * Texto que entra nos pedidos da IA: padrões da marca + exemplos aprovados mais recentes + o que evitar.
 * `so: "imagem"` traz só o que serve para criar a arte; `so: "texto"`, o que serve para legenda e hashtags; `tudo`, para o robô.
 * Devolve "" quando não há nada cadastrado.
 */
export function blocoTreino(p: Padroes, itens: ItemTreino[], o: OpcoesBloco = {}): string {
  const so = o.so ?? "tudo", limite = o.limite ?? 6000;
  const quer = (campo: string) => so === "tudo" || (so === "imagem" ? campo === "imagens" || campo === "evitar" : campo !== "imagens");
  const partes: string[] = [];
  for (const c of CAMPOS_PADRAO) if (p[c.id] && quer(c.id)) partes.push(`${c.nome}:\n${p[c.id]}`);

  const aprov = maisRecentes(itens.filter((i) => i.parecer === "aprovado"));
  const exemplos: string[] = [];
  const nEx = Math.max(0, o.exemplos ?? 6);
  if (so !== "imagem") {
    for (const i of aprov.filter((x) => x.tipo === "legenda" || x.tipo === "post" || x.tipo === "hashtags").slice(0, nEx)) {
      const tags = i.hashtags.length && (i.tipo !== "hashtags" || !i.texto) ? ` Hashtags: ${i.hashtags.map((h) => "#" + h).join(" ")}` : "";
      exemplos.push(`- (${NOME_TIPO[i.tipo]}${i.titulo ? `: ${i.titulo}` : ""}${i.formato ? `, ${i.formato}` : ""}) ${cortar(i.texto, 500)}${tags}${i.nota ? ` [por que deu certo: ${cortar(i.nota, 160)}]` : ""}`);
    }
  }
  if (so !== "texto") {
    for (const i of aprov.filter((x) => (x.tipo === "imagem" || x.tipo === "post") && x.estilo).slice(0, nEx)) exemplos.push(`- (Imagem aprovada${i.titulo ? `: ${i.titulo}` : ""}) ${cortar(i.estilo, 400)}${i.nota ? ` [${cortar(i.nota, 160)}]` : ""}`);
  }
  if (exemplos.length) partes.push(`EXEMPLOS APROVADOS (imite o jeito, a estrutura e o nível de cuidado; nunca copie o texto):\n${exemplos.join("\n")}`);

  const ev = maisRecentes(itens.filter((i) => i.parecer === "evitar")).slice(0, Math.max(0, o.evitar ?? 5));
  const linhasEv = ev
    .filter((i) => (so === "imagem" ? i.tipo === "imagem" || i.tipo === "post" || !!i.estilo : so === "texto" ? i.tipo !== "imagem" : true))
    .map((i) => `- ${i.titulo ? i.titulo + ": " : ""}${cortar((so === "imagem" ? i.estilo || i.texto : i.texto || i.estilo) || "", 260)}${i.nota ? ` [motivo: ${cortar(i.nota, 200)}]` : ""}`)
    .filter((l) => l.length > 6);
  if (linhasEv.length) partes.push(`REPROVADOS (evite repetir):\n${linhasEv.join("\n")}`);

  const total = partes.join("\n\n");
  return total.length > limite ? total.slice(0, limite - 1).trimEnd() + "…" : total;
}
