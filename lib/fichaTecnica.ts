// Ficha técnica do anúncio (Mapa GCA > Editar): lógica pura, sem rede.
// A IA só pode copiar o que está ESCRITO na descrição do produto; o que não achar fica em branco.

/** Campos padrão da ficha (valem para copos, garrafas, bolsas, mochilas, fones…; o que não se aplica fica em branco). O usuário pode acrescentar outros. */
export const CAMPOS_FICHA = [
  "Marca", "Modelo", "Cor", "Material", "Capacidade", "Dimensões", "Peso", "Formato / Tipo", "Fechamento / Tampa",
  "Isolamento térmico", "Estampa / Tema", "Público / Gênero", "Itens inclusos", "Garantia", "País de origem", "Cuidados e limpeza", "Certificações / Segurança",
] as const;

const SEM_VALOR = new Set(["", "-", "—", "n/a", "na", "nao informado", "não informado", "nao encontrado", "não encontrado", "null", "undefined", "desconhecido", "sem informacao", "sem informação"]);
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** HTML da descrição -> texto simples (quebras de linha em <br>, <p>, <li>). */
export function htmlParaTexto(html: any): string {
  let t = String(html ?? "");
  t = t.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, "\n").replace(/<\s*li[^>]*>/gi, "• ").replace(/<[^>]+>/g, " ");
  t = t.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
  return t.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

const comoTexto = (v: any): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string" || typeof v === "number") return String(v).trim();
  if (Array.isArray(v)) return v.map(comoTexto).filter(Boolean).join(", ");
  if (typeof v === "object") return String(v.nome ?? v.descricao ?? v.caminhoCompleto ?? "").trim() || Object.entries(v).map(([k, x]) => (typeof x === "object" ? "" : `${k}: ${x}`)).filter((x) => x.includes(": ") && !x.endsWith(": ")).join("; ");
  return "";
};

/** Texto do produto (GET /produtos/{id} da v3) que a IA lê. Só campos de conteúdo; nada de preço, custo ou fornecedor. */
export function contextoDoProduto(p: any): string {
  const linhas: string[] = [];
  const add = (rotulo: string, v: any, html = false) => { const t = html ? htmlParaTexto(v) : comoTexto(v); if (t) linhas.push(`${rotulo}: ${t}`); };
  add("Título", p?.descricao); add("Marca", p?.marca); add("Categoria", p?.categoria); add("GTIN", p?.gtin); add("Garantia", p?.garantia);
  add("Tags", p?.tags);
  add("Dimensões (cadastro)", p?.dimensoes);
  add("Descrição complementar", p?.descricaoComplementar, true);
  add("Descrição para SEO", p?.seo?.descricao ?? p?.seo?.descricaoSeo);
  add("Observações", p?.observacoes, true);
  return linhas.join("\n").slice(0, 12000);
}

/** Pedido enviado à IA: extração literal, sem inventar. */
export function pedidoFicha(contexto: string, campos: string[]): string {
  return [
    "Você preenche a ficha técnica de um anúncio de marketplace a partir da descrição de um produto.",
    "REGRAS:",
    "- Use SOMENTE informações escritas no texto do produto abaixo. Não deduza pelo tipo de produto, não use conhecimento próprio e não invente.",
    "- Se uma informação não estiver no texto, devolva \"\" (vazio) para aquele campo. Prefira vazio a chutar.",
    "- Mantenha números e unidades como estão no texto (ex.: \"500 ml\", \"26 x 7,5 cm\"). Valores curtos, sem frases.",
    "- Se o texto trouxer mais de um valor (ex.: várias cores), junte separados por vírgula.",
    "- Responda SOMENTE com um objeto JSON cujas chaves são exatamente os nomes dos campos abaixo, na mesma grafia.",
    "",
    "CAMPOS:", ...campos.map((c) => `- ${c}`),
    "",
    "TEXTO DO PRODUTO:", contexto,
  ].join("\n");
}

/** Lê a resposta da IA: só devolve os campos pedidos, com texto; valores vazios ou "não informado" saem. null = não era JSON de objeto. */
export function lerFicha(resposta: string, campos: string[]): Record<string, string> | null {
  const t = String(resposta || "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let obj: any;
  try { obj = JSON.parse(t.slice(a, b + 1)); } catch { return null; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const chaves = new Map(Object.keys(obj).map((k) => [semAcento(k).replace(/\s+/g, " ").trim(), k]));
  const out: Record<string, string> = {};
  for (const campo of campos) {
    const k = chaves.get(semAcento(campo).replace(/\s+/g, " ").trim());
    if (k === undefined) continue;
    const bruto = obj[k];
    const v = Array.isArray(bruto) ? bruto.map(comoTexto).filter(Boolean).join(", ") : comoTexto(bruto);
    if (!SEM_VALOR.has(semAcento(v).trim())) out[campo] = v.slice(0, 300);
  }
  return out;
}

/** Nomes de campos aceitos do navegador: texto curto, sem repetir, no máximo 40. */
export function camposValidos(lista: any): string[] {
  const vistos = new Set<string>(); const out: string[] = [];
  for (const x of Array.isArray(lista) ? lista : []) {
    const n = String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 60); const k = semAcento(n);
    if (!n || vistos.has(k)) continue;
    vistos.add(k); out.push(n); if (out.length >= 40) break;
  }
  return out;
}
