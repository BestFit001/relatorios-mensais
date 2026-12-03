// Padrões de anúncio (aba Padronização): leitura da planilha de produtos do Tiny/Olist e escolha do modelo
// que serve a um produto novo (usado para trazer medidas, categoria e peso na exportação).
import { analisarTitulo, parecidoDeTipo } from "./estampa";

export const norm = (v: any) =>
  String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", acirc: "â", ecirc: "ê", ocirc: "ô", Acirc: "Â", Ecirc: "Ê", Ocirc: "Ô",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ", agrave: "à", Agrave: "À", ccedil: "ç", Ccedil: "Ç", uuml: "ü", ordm: "º", ordf: "ª",
  ndash: "–", mdash: "—", hellip: "…", deg: "°",
};

/** HTML do Tiny (<p>, <br>, <li>) -> texto simples com linhas, no mesmo formato do campo "Descrição complementar" da tela. */
export function htmlParaTexto(html: any): string {
  let s = String(html ?? "");
  if (!/<[a-z!/]/i.test(s)) return s.replace(/\r\n?/g, "\n").trim();
  s = s
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|ul|ol)\s*>\s*(<\s*(p|div|h[1-6]|ul|ol)[^>]*>)?/gi, "\n\n")
    .replace(/<\s*li[^>]*>/gi, "- ")
    .replace(/<\/\s*li\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => (n in ENTIDADES ? ENTIDADES[n] : m));
  return s.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const numero = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export interface ModeloPadrao {
  titulo: string;
  marca: string;
  slug: string;
  palavras_chave_seo: string;
  categoria: string;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
  peso: number | null;
  descricao_seo: string;
  descricao_complementar: string;
  /** SKU de onde o modelo saiu (só informativo) */
  sku: string;
  /** Dados de cadastro da planilha do Tiny (usados pelo "Subir produto" do gerador de imagens) */
  preco?: number | null; preco_custo?: number | null; ncm?: string; origem?: string; gtin?: string; cest?: string; unidade?: string;
  /** Cadastro completo como veio na planilha do Tiny: a linha do pai (todas as colunas preenchidas) e as linhas das variações */
  cadastro?: CadastroTiny | null;
}

export type LinhaTiny = Record<string, any>;
export interface CadastroTiny { pai: LinhaTiny; variacoes: LinhaTiny[] }
const soPreenchidas = (l: Linha): LinhaTiny => { const o: LinhaTiny = {}; Object.keys(l).forEach((k) => { const v = l[k]; if (v !== undefined && v !== null && String(v).trim() !== "") o[k] = v; }); return o; };

type Linha = Record<string, any>;

/** Converte as linhas da planilha de produtos do Tiny/Olist em modelos da Padronização (um por produto pai ou simples). */
export function modelosDaPlanilha(linhas: Linha[]): { modelos: ModeloPadrao[]; ignoradas: number } {
  const lidas = linhas.map((l) => {
    const m: Record<string, any> = {};
    Object.keys(l).forEach((k) => { m[norm(k)] = l[k]; });
    const c = (...nomes: string[]) => { for (const n of nomes) { const v = m[norm(n)]; if (v !== undefined && String(v).trim() !== "") return v; } return ""; };
    return {
      raw: l,
      sku: String(c("codigo (sku)", "sku", "codigo")).trim(),
      desc: String(c("descricao", "titulo", "nome", "produto")).replace(/\s+/g, " ").trim(),
      tipo: norm(c("tipo do produto")),
      pai: String(c("codigo do pai")).trim(),
      variacoes: String(c("variacoes")),
      marca: String(c("marca")).trim(),
      slug: String(c("slug")).trim(),
      kw: String(c("palavras chave seo")).trim(),
      categoria: String(c("categoria")).trim(),
      alt: numero(c("altura embalagem", "altura")),
      larg: numero(c("largura embalagem", "largura")),
      comp: numero(c("comprimento embalagem", "comprimento")),
      peso: numero(c("peso bruto (kg)", "peso liquido (kg)", "peso")),
      seo: String(c("descricao seo")).trim(),
      compl: htmlParaTexto(c("descricao complementar")),
      preco: numero(c("preco")), custo: numero(c("preco de custo")),
      ncm: String(c("classificacao fiscal", "ncm")).replace(/\D/g, ""), origem: String(c("origem")).trim().slice(0, 1),
      gtin: String(c("gtin/ean", "gtin", "ean")).trim(), cest: String(c("cest")).trim(), unidade: String(c("unidade")).trim(),
    };
  }).filter((l) => l.sku || l.desc);

  const codigosPai = new Set(lidas.filter((l) => l.tipo === "v").map((l) => l.sku));
  const modelos: ModeloPadrao[] = [];
  const paisOrfaosVistos = new Set<string>();
  let ignoradas = 0;

  // linha do pai + variações, com todas as colunas que a planilha trouxe (slug, SEO, NCM, preço, descrição completa...)
  const cadastroDe = (l: typeof lidas[number]): CadastroTiny => {
    const codigo = l.tipo === "v" ? l.sku : l.pai || l.sku;
    const filhas = lidas.filter((x) => x.pai && x.pai === codigo && x.sku !== codigo);
    const linhaPai = lidas.find((x) => x.sku === codigo && x.tipo === "v") || (l.pai ? null : l);
    return { pai: soPreenchidas((linhaPai || filhas[0] || l).raw), variacoes: filhas.map((x) => soPreenchidas(x.raw)) };
  };
  const montar = (l: typeof lidas[number], titulo: string): ModeloPadrao => ({
    titulo, marca: l.marca, slug: l.slug, palavras_chave_seo: l.kw, categoria: l.categoria,
    altura: l.alt, largura: l.larg, comprimento: l.comp, peso: l.peso,
    descricao_seo: l.seo, descricao_complementar: l.compl, sku: l.sku,
    preco: l.preco, preco_custo: l.custo, ncm: l.ncm, origem: l.origem, gtin: l.gtin, cest: l.cest, unidade: l.unidade,
    cadastro: cadastroDe(l),
  });

  for (const l of lidas) {
    if (!l.desc) { ignoradas++; continue; }
    if (l.tipo === "v") { modelos.push(montar(l, l.desc)); continue; }
    if (l.pai) {
      if (codigosPai.has(l.pai)) { ignoradas++; continue; }          // variação de um pai que já está na planilha
      if (paisOrfaosVistos.has(l.pai)) { ignoradas++; continue; }    // pai ausente: usa só a primeira variação
      paisOrfaosVistos.add(l.pai);
      // tira o sufixo " - Cor - Tamanho" do nome da variação
      const partes = l.desc.split(/\s+-\s+/);
      const nVar = (l.variacoes.match(/\|\|/g) || []).length || 0;
      const titulo = nVar > 0 && partes.length > nVar ? partes.slice(0, partes.length - nVar).join(" - ") : l.desc;
      modelos.push(montar(l, titulo.trim()));
      continue;
    }
    modelos.push(montar(l, l.desc));                                 // produto simples
  }
  return { modelos, ignoradas };
}

// ---------- escolha do modelo para um produto ----------
const IGNORAR = new Set(["de", "do", "da", "dos", "das", "e", "em", "com", "para", "a", "o", "original", "estampa", "estampado", "estampada", "best", "fit"]);

export function tokens(texto: string, marca = ""): string[] {
  const base = norm(texto).replace(/(\d)\s*litros?\b/g, "$1l").replace(/(\d)\s+(ml|l|g|kg|cm|mm)\b/g, "$1$2").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const marcas = new Set(norm(marca).replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean));
  return Array.from(new Set(base.filter((t) => t.length >= 2 && !IGNORAR.has(t) && !marcas.has(t))));
}
export const capacidade = (toks: string[]) => toks.filter((t) => /^\d+(ml|l)$/.test(t));

export interface PadraoBase {
  titulo?: string | null; marca?: string | null; categoria?: string | null;
  altura?: any; largura?: any; comprimento?: any; peso?: any; created_at?: string | null;
  [k: string]: any;
}

/**
 * Procura o modelo da Padronização que "é do mesmo produto" (mesmo tipo/modelo/capacidade) e mesma marca.
 * Devolve null se não houver nenhum parecido o suficiente — aí a exportação mantém as medidas genéricas.
 */
export function acharPadrao<T extends PadraoBase>(nome: string, marca: string, padroes: T[]): { padrao: T; score: number } | null {
  const tp = tokens(nome, marca);
  if (tp.length === 0) return null;
  let melhor: { padrao: T; score: number; mesmaMarca: boolean } | null = null;
  for (const p of padroes) {
    if (!p.titulo) continue;
    const mp = norm(p.marca), mm = norm(marca);
    if (mp && mm && !mp.includes(mm) && !mm.includes(mp)) continue;      // marcas diferentes
    const tm = tokens(String(p.titulo), String(p.marca || marca));
    if (tm.length === 0) continue;
    const capA = capacidade(tm), capB = capacidade(tp);
    if (capA.length && capB.length && !capA.some((c) => capB.includes(c))) continue;   // capacidade diferente (350ml x 500ml)
    const comuns = tm.filter((t) => tp.includes(t)).length;
    const score = comuns / tm.length;
    if (comuns < Math.min(2, tm.length) || score < 0.6) continue;
    const mesmaMarca = !!mp && !!mm;
    if (!melhor || score > melhor.score || (score === melhor.score && mesmaMarca && !melhor.mesmaMarca)
      || (score === melhor.score && String(p.created_at || "") > String(melhor.padrao.created_at || ""))) {
      melhor = { padrao: p, score, mesmaMarca };
    }
  }
  return melhor ? { padrao: melhor.padrao, score: melhor.score } : null;
}

export interface ModeloParecido<T> {
  padrao: T; comuns: number; proporcao: number;
  /** "mesma-linha": mesmo tipo de produto e mesma linha (Fervo, Me Leva…); "mesmo-tipo": mesmo tipo, linha diferente (confira) */
  nivel: "mesma-linha" | "mesmo-tipo";
  score: number;
}

/**
 * Modelos da Padronização que servem de exemplo para o produto novo: mesma marca e MESMO TIPO de produto (Bolsa, Mochila, Mini Cooler…),
 * mesmo que a linha e a estampa sejam outras. Quem tem a mesma linha vem primeiro; depois o tipo mais próximo; depois o cadastro mais recente.
 * (Antes exigia 2 palavras em comum no nome, e produtos de linha nova ficavam sem exemplo e saíam com medidas genéricas e sem categoria.)
 */
export function rankearModelos<T extends PadraoBase>(nome: string, marca: string, padroes: T[], linhasExtras: string[] = []): ModeloParecido<T>[] {
  const tp = tokens(nome, marca);
  if (tp.length === 0) return [];
  const an = analisarTitulo(nome, marca, linhasExtras);
  const out: ModeloParecido<T>[] = [];
  for (const p of padroes) {
    if (!p.titulo) continue;
    const mp = norm(p.marca), mm = norm(marca);
    if (mp && mm && !mp.includes(mm) && !mm.includes(mp)) continue;
    const tm = tokens(String(p.titulo), String(p.marca || marca));
    if (tm.length === 0) continue;
    const capA = capacidade(tm), capB = capacidade(tp);
    if (capA.length && capB.length && !capA.some((c) => capB.includes(c))) continue;   // 350ml x 500ml: outro produto
    const am = analisarTitulo(String(p.titulo), String(p.marca || marca), linhasExtras);
    const tipo = parecidoDeTipo(an, am);
    if (tipo < 0.5) continue;                                                           // Bolsa x Mochila: outro tipo de produto
    const comuns = tm.filter((t) => tp.includes(t)).length;
    const proporcao = comuns / Math.min(tm.length, tp.length);
    const mesmaLinha = !!an.linha && !!am.linha && norm(an.linha) === norm(am.linha);
    out.push({ padrao: p, comuns, proporcao, nivel: mesmaLinha ? "mesma-linha" : "mesmo-tipo", score: tipo * 10 + (mesmaLinha ? 5 : 0) + proporcao });
  }
  return out.sort((a, b) => b.score - a.score || String(b.padrao.created_at || "").localeCompare(String(a.padrao.created_at || "")));
}

/** Melhor exemplo do mesmo tipo de produto (medidas, peso e categoria vêm dele). null só quando não há nenhum do mesmo tipo e marca. */
export function modeloParecido<T extends PadraoBase>(nome: string, marca: string, padroes: T[], linhasExtras: string[] = []): T | null {
  return rankearModelos(nome, marca, padroes, linhasExtras)[0]?.padrao ?? null;
}

/** true se os dois nomes têm exatamente as mesmas palavras (mesmo produto, mesma estampa). */
export function nomesEquivalentes(a: string, b: string, marca = ""): boolean {
  const ta = tokens(a, marca).sort().join("|"), tb = tokens(b, marca).sort().join("|");
  return ta !== "" && ta === tb;
}

export const MEDIDAS_GENERICAS = { altura: 20, largura: 20, comprimento: 20, peso: 0.5 };

/**
 * Medidas finais de um produto. O EXEMPLO da Padronização manda (altura, largura, comprimento e peso vêm todos dele);
 * o que o exemplo não tiver, o cadastro do próprio produto completa; as genéricas (20x20x20 cm, 0,5 kg) só entram quando NÃO há informação nenhuma.
 * Sem exemplo, valem as medidas do cadastro do produto.
 */
export function medidasDoProduto(
  item: { altura?: any; largura?: any; comprimento?: any; peso?: any },
  padrao?: PadraoBase | null
): { altura: number; largura: number; comprimento: number; peso: number; origem: "produto" | "padrao" | "generica" } {
  const g = MEDIDAS_GENERICAS;
  const campos = ["altura", "largura", "comprimento", "peso"] as const;
  const tem = (o: any) => !!o && campos.some((c) => numero(o[c]) !== null);
  const temPadrao = tem(padrao), temProprio = tem(item);
  const [primeiro, segundo] = temPadrao ? [padrao, item] : [item, padrao];
  const pick = (c: typeof campos[number]) => numero((primeiro as any)?.[c]) ?? numero((segundo as any)?.[c]) ?? g[c];
  return {
    altura: pick("altura"), largura: pick("largura"), comprimento: pick("comprimento"), peso: pick("peso"),
    origem: temPadrao ? "padrao" : temProprio ? "produto" : "generica",
  };
}
