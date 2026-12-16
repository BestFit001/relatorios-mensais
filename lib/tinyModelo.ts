// Ponte entre o produto do Tiny (API v3) e o resto do app. Só funções puras (sem rede), para poder testar.
//  1) produto completo do Tiny (GET /produtos/{id})  ->  linhas no formato da planilha do Tiny, que a Padronização IA já sabe ler (modelo para as descrições);
//  2) formulário do cadastro (FormTiny)             ->  corpo do POST /produtos da v3 (produto simples ou pai com variações);
//  3) fotos de uma variação                          ->  corpo do POST /produtos/{id}/anexos.
// Os campos seguem o schema de resposta documentado do GET /produtos/{id}; o corpo do POST usa os mesmos nomes. O Tiny aponta o campo com problema
// na resposta, e a tela mostra esse texto.
import { FORM_TINY_VAZIO, numeroTiny, type FormTiny, type VariacaoTiny } from "./tinyProduto";

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: any): number | undefined => { const n = typeof v === "number" ? v : Number(numeroTiny(v, 4)); return Number.isFinite(n) && n !== 0 ? n : undefined; };
const NOME_EMBALAGEM: Record<number, string> = { 1: "Envelope", 2: "Pacote / Caixa", 3: "Rolo / Cilindro" };

export type LinhaPlanilha = Record<string, any>;
export interface ModeloDoTiny {
  /** Linhas no formato da planilha do Tiny: a do pai (ou do produto simples) e uma por variação. SKU e EAN do modelo ficam FORA do que vai para o produto novo (o app usa os do cadastro). */
  linhas: LinhaPlanilha[];
  id: number | null; sku: string; titulo: string; marca: string; categoria: string; variacoes: number;
  /** Ids do Tiny, para criar o produto novo na mesma categoria e marca. */
  categoriaId: number | null; marcaId: number | null;
}

const gradeTexto = (g: any): string => (Array.isArray(g) ? g : []).map((x: any) => (x?.chave && x?.valor !== undefined ? `${txt(x.chave)}:${txt(x.valor)}||` : "")).join("");

/** Produto completo do Tiny -> linhas da planilha + resumo. `p` é o JSON do GET /produtos/{id}. */
export function modeloDoProdutoV3(p: any): ModeloDoTiny | null {
  if (!p || typeof p !== "object") return null;
  const sku = txt(p.sku ?? p.codigo), titulo = txt(p.descricao ?? p.nome);
  if (!sku && !titulo) return null;
  const d = p.dimensoes || {}, pr = p.precos || {}, seo = p.seo || {};
  const comVariacoes = txt(p.tipo).toUpperCase() === "V" || (Array.isArray(p.variacoes) && p.variacoes.length > 0);
  const vazio = (v: any) => v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v));
  const limpa = (o: LinhaPlanilha): LinhaPlanilha => { const r: LinhaPlanilha = {}; Object.keys(o).forEach((k) => { if (!vazio(o[k])) r[k] = o[k]; }); return r; };
  const comuns = { Unidade: txt(p.unidade) || "UN", "Classificação fiscal": txt(p.ncm), Origem: p.origem ?? "" };
  const pai = limpa({
    "Código (SKU)": sku, "Descrição": titulo, "Tipo do produto": comVariacoes ? "V" : "S", ...comuns,
    "Preço": pr.preco, "Preço promocional": pr.precoPromocional, "Preço de custo": pr.precoCusto,
    Marca: txt(p.marca?.nome), Categoria: txt(p.categoria?.caminhoCompleto || p.categoria?.nome),
    "Descrição complementar": txt(p.descricaoComplementar), Garantia: txt(p.garantia),
    Slug: txt(seo.slug), "Título SEO": txt(seo.titulo), "Descrição SEO": txt(seo.descricao),
    "Palavras chave SEO": Array.isArray(seo.keywords) ? seo.keywords.map(txt).filter(Boolean).join(", ") : txt(seo.keywords), "Link do vídeo": txt(seo.linkVideo),
    "Peso líquido (Kg)": d.pesoLiquido, "Peso bruto (Kg)": d.pesoBruto, "Largura embalagem": d.largura, "Altura embalagem": d.altura, "Comprimento embalagem": d.comprimento,
    "Diâmetro embalagem": d.diametro, "Formato embalagem": NOME_EMBALAGEM[Number(d.embalagem?.tipo)] || "",
  });
  const filhas = (Array.isArray(p.variacoes) ? p.variacoes : []).map((v: any) => limpa({
    "Código (SKU)": txt(v.sku), "Descrição": txt(v.descricao) || titulo, "Tipo do produto": "S", "Código do pai": sku, Variações: gradeTexto(v.grade), ...comuns,
    "Preço": v.precos?.preco ?? pr.preco,
  })).filter((l: LinhaPlanilha) => l["Código (SKU)"]);
  return {
    linhas: [pai, ...filhas], id: Number.isFinite(Number(p.id)) ? Number(p.id) : null, sku, titulo, marca: txt(p.marca?.nome), categoria: txt(p.categoria?.caminhoCompleto || p.categoria?.nome),
    variacoes: filhas.length, categoriaId: Number.isFinite(Number(p.categoria?.id)) ? Number(p.categoria.id) : null, marcaId: Number.isFinite(Number(p.marca?.id)) ? Number(p.marca.id) : null,
  };
}

/** Palavras-chave do formulário ("a, b, c") em lista. */
const palavras = (t: string) => t.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 20);

/**
 * Corpo do POST /produtos (situação ativa): produto simples, ou pai com variações quando o formulário tem variações.
 * `ids` = categoria e marca já resolvidas no Tiny (sem elas o produto é criado sem categoria/marca e a tela avisa).
 */
export function corpoCriarProdutoV3(f: FormTiny, ids: { categoriaId?: number | null; marcaId?: number | null } = {}): Record<string, any> {
  const comVar = f.variacoes.length > 0;
  const o: Record<string, any> = {
    sku: txt(f.sku), descricao: txt(f.nome), tipo: comVar ? "V" : "S", situacao: "A", unidade: txt(f.unidade) || "UN",
    ncm: txt(f.ncm).replace(/\D/g, ""), origem: Number(txt(f.origem) || "0"),
  };
  const opc = (k: string, v: any) => { if (v !== undefined && v !== null && v !== "") o[k] = v; };
  // "Controlar estoque" = Sim (sem isso o Tiny cria o produto com "Não"). Vale para o pai; as variações seguem o pai.
  o.estoque = { controlar: true };
  opc("descricaoComplementar", txt(f.descricaoComplementar)); opc("garantia", txt(f.garantia));
  const gtin = txt(f.gtin).replace(/\D/g, ""); opc("gtin", gtin);
  if (ids.categoriaId) o.categoria = { id: ids.categoriaId };
  if (ids.marcaId) o.marca = { id: ids.marcaId };
  const precos: Record<string, number> = {};
  const preco = num(f.preco), promo = num(f.precoPromocional), custo = num(f.precoCusto);
  if (preco !== undefined) precos.preco = preco; if (promo !== undefined) precos.precoPromocional = promo; if (custo !== undefined) precos.precoCusto = custo;
  if (Object.keys(precos).length) o.precos = precos;
  const dim: Record<string, any> = {};
  const peso = num(f.peso), alt = num(f.altura), larg = num(f.largura), comp = num(f.comprimento);
  if (peso !== undefined) { dim.pesoLiquido = peso; dim.pesoBruto = peso; }
  if (alt !== undefined || larg !== undefined || comp !== undefined) { dim.embalagem = { tipo: 2 }; if (alt !== undefined) dim.altura = alt; if (larg !== undefined) dim.largura = larg; if (comp !== undefined) dim.comprimento = comp; }
  if (Object.keys(dim).length) { dim.quantidadeVolumes = 1; o.dimensoes = dim; }
  const seo: Record<string, any> = {};
  if (txt(f.tituloSeo)) seo.titulo = txt(f.tituloSeo); if (txt(f.descricaoSeo)) seo.descricao = txt(f.descricaoSeo);
  if (palavras(f.palavrasChaveSeo).length) seo.keywords = palavras(f.palavrasChaveSeo); if (txt(f.slug)) seo.slug = txt(f.slug);
  if (Object.keys(seo).length) o.seo = seo;
  if (comVar) {
    o.variacoes = f.variacoes.map((v) => {
      const x: Record<string, any> = { sku: txt(v.sku), grade: Object.entries(v.grade).map(([chave, valor]) => ({ chave, valor })) };
      const g = txt(v.gtin).replace(/\D/g, ""); if (g) x.gtin = g;
      const p = num(v.preco) ?? preco, pp = num(v.precoPromocional);
      const pv: Record<string, number> = {}; if (p !== undefined) pv.preco = p; if (pp !== undefined) pv.precoPromocional = pp;
      if (Object.keys(pv).length) x.precos = pv;
      return x;
    });
  }
  return o;
}

/**
 * O Tiny recusa o pai com variações dizendo "grade: A grade é obrigatória para produtos com variações" quando o corpo só leva a grade dentro de cada variação.
 * Formatos da grade do PAI para tentar, em ordem (a recusa de validação não cria nada, então tentar o próximo é seguro):
 * 1) lista chave/valor igual à de uma variação; 2) só os nomes dos campos (["Cor","Tamanho"]); 3) lista de { chave } sem valor.
 */
export function formatosGradeDoPai(f: FormTiny): { nome: string; grade: any }[] {
  const nomes: string[] = []; const vistos = new Set<string>();
  f.variacoes.forEach((v) => Object.keys(v.grade).forEach((k) => { if (!vistos.has(k)) { vistos.add(k); nomes.push(k); } }));
  if (!nomes.length) return [];
  const primeira = f.variacoes.find((v) => Object.keys(v.grade).length) || f.variacoes[0];
  return [
    { nome: "chave/valor", grade: nomes.map((chave) => ({ chave, valor: txt(primeira.grade[chave]) })) },
    { nome: "nomes", grade: nomes },
    { nome: "chave", grade: nomes.map((chave) => ({ chave })) },
  ];
}
/** A recusa do Tiny é sobre a grade do pai? (para decidir se vale tentar outro formato) */
export const recusaDeGrade = (msg: string): boolean => /grade/i.test(msg || "");

/** Corpo do POST /produtos/{idPai}/variacoes: uma variação nova num pai que já existe no Tiny (mesmos campos da variação dentro do POST /produtos). */
export function corpoVariacaoV3(v: VariacaoTiny, precoPadrao: string = ""): Record<string, any> {
  const x: Record<string, any> = { sku: txt(v.sku), grade: Object.entries(v.grade).map(([chave, valor]) => ({ chave, valor })) };
  const g = txt(v.gtin).replace(/\D/g, ""); if (g) x.gtin = g;
  const p = num(v.preco) ?? num(precoPadrao), pp = num(v.precoPromocional);
  const pv: Record<string, number> = {}; if (p !== undefined) pv.preco = p; if (pp !== undefined) pv.precoPromocional = pp;
  if (Object.keys(pv).length) x.precos = pv;
  return x;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export interface PlanoVariacoes {
  /** SKUs que o pai já tem no Tiny */
  existentes: string[];
  /** variações do cadastro que o pai ainda não tem, já com os nomes da grade iguais aos do pai (Tamanho, Cor…) */
  faltam: VariacaoTiny[];
  /** o que impede de incluir (grade diferente da do pai, grade repetida) */
  problemas: string[];
}
/**
 * Compara as variações do cadastro com as que o pai já tem no Tiny (`pai` = JSON do GET /produtos/{id}).
 * Só entram as que faltam. A grade segue os nomes que o pai já usa (sem diferenciar acento e maiúscula); grade com outro campo, ou igual à de uma variação existente, vira problema.
 */
export function planejarVariacoes(pai: any, variacoes: VariacaoTiny[]): PlanoVariacoes {
  const filhas: any[] = Array.isArray(pai?.variacoes) ? pai.variacoes : [];
  const existentes = filhas.map((f) => txt(f?.sku ?? f?.codigo)).filter(Boolean);
  const tem = new Set(existentes.map((s) => s.toLowerCase()));
  const nomesDoPai = new Map<string, string>();   // nome sem acento -> nome como o pai usa
  const gradesDoPai = new Map<string, string>();   // combinação de valores -> SKU
  filhas.forEach((f) => {
    const g: any[] = Array.isArray(f?.grade) ? f.grade : [];
    g.forEach((x) => { if (txt(x?.chave)) nomesDoPai.set(semAcento(txt(x.chave)), txt(x.chave)); });
    if (g.length) gradesDoPai.set(g.map((x) => `${semAcento(txt(x?.chave))}=${semAcento(txt(x?.valor))}`).sort().join("|"), txt(f?.sku ?? f?.codigo));
  });
  const problemas: string[] = [];
  const faltam: VariacaoTiny[] = [];
  variacoes.filter((v) => !tem.has(txt(v.sku).toLowerCase())).forEach((v) => {
    const grade: Record<string, string> = {};
    for (const [k, val] of Object.entries(v.grade)) {
      const nome = nomesDoPai.size ? nomesDoPai.get(semAcento(k)) : k;
      if (!nome) { problemas.push(`A variação ${v.sku} usa “${k}” na grade, mas o pai usa ${[...nomesDoPai.values()].join(" e ")}.`); continue; }
      grade[nome] = val;
    }
    if (nomesDoPai.size && Object.keys(grade).length !== nomesDoPai.size && !problemas.some((p) => p.includes(v.sku))) problemas.push(`A variação ${v.sku} não tem todos os campos da grade do pai (${[...nomesDoPai.values()].join(" e ")}).`);
    const chave = Object.entries(grade).map(([k, val]) => `${semAcento(k)}=${semAcento(val)}`).sort().join("|");
    const igual = gradesDoPai.get(chave);
    if (igual && chave) problemas.push(`A variação ${v.sku} tem a mesma grade da variação ${igual}, que já existe no pai.`);
    faltam.push({ ...v, grade });
  });
  return { existentes, faltam, problemas };
}

/**
 * Corpo do POST /produtos/{id}/anexos: fotos pelo link público. `externo: false` = o Tiny BAIXA a imagem e a guarda como anexo do produto (aparece na galeria);
 * `externo: true` só guardaria o link, como "imagem externa", e a foto não ficaria no cadastro.
 */
export function corpoAnexosV3(urls: string[]): { anexos: { url: string; externo: boolean }[] } {
  return { anexos: urls.filter(Boolean).map((url) => ({ url, externo: false })) };
}

/**
 * Formatos de corpo para anexos, em ordem. O Tiny responde "Corpo da requisição não informado ou mal formatado" quando o formato não é o esperado
 * (nada é alterado nesse caso), então o envio tenta o próximo. O primeiro é o formato do POST /produtos/{id}/anexos.
 */
export function formatosAnexosV3(urls: string[]): { nome: string; corpo: any }[] {
  const lista = urls.filter(Boolean);
  return [
    { nome: "anexos", corpo: { anexos: lista.map((url) => ({ url, externo: false })) } },
    { nome: "lista", corpo: lista.map((url) => ({ url, externo: false })) },
    { nome: "anexos-sem-externo", corpo: { anexos: lista.map((url) => ({ url })) } },
  ];
}
/** A recusa do Tiny é por formato do corpo? */
export const recusaDeFormato = (msg: string): boolean => /mal formatado|n[aã]o informado/i.test(msg || "");

/** Formulário do cadastro a partir das linhas da planilha (a do pai e as variações), já com a descrição completa em HTML como saiu na planilha. */
export function formDasLinhasTiny(pai: LinhaPlanilha, variacoes: LinhaPlanilha[]): FormTiny {
  const col = (l: LinhaPlanilha, nome: string) => { const n = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); const k = Object.keys(l || {}).find((x) => n(x) === n(nome)); return k === undefined ? "" : txt(l[k]); };
  const gradeDe = (v: string) => { const o: Record<string, string> = {}; v.split("||").forEach((x) => { const i = x.indexOf(":"); if (i > 0) { const k = x.slice(0, i).trim(), val = x.slice(i + 1).trim(); if (k && val) o[k] = val; } }); return o; };
  const peso = col(pai, "Peso bruto (Kg)") || col(pai, "Peso líquido (Kg)");
  return {
    ...FORM_TINY_VAZIO,
    sku: col(pai, "Código (SKU)"), nome: col(pai, "Descrição"), unidade: col(pai, "Unidade") || "UN", preco: col(pai, "Preço"), precoPromocional: col(pai, "Preço promocional"), precoCusto: col(pai, "Preço de custo"),
    ncm: col(pai, "Classificação fiscal"), origem: col(pai, "Origem").slice(0, 1) || "0", gtin: col(pai, "GTIN/EAN"), cest: col(pai, "CEST"), marca: col(pai, "Marca"), categoria: col(pai, "Categoria"),
    descricaoComplementar: col(pai, "Descrição complementar"), peso, altura: col(pai, "Altura embalagem"), largura: col(pai, "Largura embalagem"), comprimento: col(pai, "Comprimento embalagem"),
    garantia: col(pai, "Garantia") || "30 dias", slug: col(pai, "Slug"), tituloSeo: col(pai, "Título SEO"), descricaoSeo: col(pai, "Descrição SEO"), palavrasChaveSeo: col(pai, "Palavras chave SEO"),
    variacoes: variacoes.map((v) => ({
      sku: col(v, "Código (SKU)"), grade: gradeDe(col(v, "Variações")), preco: col(v, "Preço"), precoPromocional: col(v, "Preço promocional"), gtin: col(v, "GTIN/EAN").replace(/\D/g, ""),
      marca: col(v, "Marca") || col(pai, "Marca"), peso: col(v, "Peso bruto (Kg)") || col(v, "Peso líquido (Kg)") || peso,
      altura: col(v, "Altura embalagem") || col(pai, "Altura embalagem"), largura: col(v, "Largura embalagem") || col(pai, "Largura embalagem"), comprimento: col(v, "Comprimento embalagem") || col(pai, "Comprimento embalagem"),
    })).filter((v) => v.sku),
  };
}


/** Marca, peso e medidas que a variação deve ter no Tiny: os dela, ou os do pai quando ela não tem. */
export function dadosDaVariacao(v: VariacaoTiny, f: FormTiny) {
  const pick = (a: string | undefined, b: string) => (txt(a) !== "" ? a! : b);
  return {
    marca: txt(pick(v.marca, f.marca)), peso: num(pick(v.peso, f.peso)), altura: num(pick(v.altura, f.altura)),
    largura: num(pick(v.largura, f.largura)), comprimento: num(pick(v.comprimento, f.comprimento)),
  };
}

/**
 * Compara a variação lida do Tiny (GET /produtos/{id}) com o que ela deve ter e devolve o corpo do PUT só com o que falta/difere
 * (marca, categoria e/ou dimensões), ou null quando já está certa.
 */
export function ajusteDaVariacao(noTiny: any, v: VariacaoTiny, f: FormTiny, marcaId: number | null, categoriaId: number | null = null): Record<string, any> | null {
  const d = dadosDaVariacao(v, f);
  const igual = (a: any, b: number | undefined) => b === undefined || (Number.isFinite(Number(a)) && Math.abs(Number(a) - b) < 0.0005);
  const o: Record<string, any> = {};
  if (marcaId && Number(noTiny?.marca?.id) !== marcaId) o.marca = { id: marcaId };
  if (categoriaId && Number(noTiny?.categoria?.id) !== categoriaId) o.categoria = { id: categoriaId };
  const t = noTiny?.dimensoes || {};
  const pesoOk = igual(t.pesoBruto, d.peso) && igual(t.pesoLiquido, d.peso);
  const medidasOk = igual(t.altura, d.altura) && igual(t.largura, d.largura) && igual(t.comprimento, d.comprimento);
  if (!pesoOk || !medidasOk) {
    const dim: Record<string, any> = { quantidadeVolumes: 1 };
    // mantém o que o Tiny já tem quando o cadastro não informa o campo
    const put = (k: string, novo: number | undefined) => { const v2 = novo !== undefined ? novo : (Number.isFinite(Number(t[k])) && t[k] !== null && t[k] !== "" ? Number(t[k]) : undefined); if (v2 !== undefined) dim[k] = v2; };
    if (d.peso !== undefined) { dim.pesoLiquido = d.peso; dim.pesoBruto = d.peso; } else { put("pesoLiquido", undefined); put("pesoBruto", undefined); }
    put("altura", d.altura); put("largura", d.largura); put("comprimento", d.comprimento);
    dim.embalagem = { tipo: Number(t.embalagem?.tipo) || 2 };
    o.dimensoes = dim;
  }
  return Object.keys(o).length ? o : null;
}


/** "ACESSÓRIOS -> CASUAIS -> BOLSA", "A >> B", "A > B", "A › B" → ["ACESSÓRIOS","CASUAIS","BOLSA"] */
export const partesDoCaminho = (caminho: string): string[] => String(caminho ?? "").split(/\s*(?:-+>+|=+>+|>{1,}|›|»|\u2192|\/)\s*/).map((x) => x.trim()).filter(Boolean);

/**
 * Id da categoria na árvore do Tiny (GET /categorias/todas) para um caminho escrito de qualquer jeito (setas "->", ">>", ">"; com ou sem acento e maiúsculas).
 * Ordem: caminho inteiro; depois o fim do caminho (quando o Tiny não traz a raiz); depois só a última parte, desde que seja única na árvore.
 */
export function categoriaNaArvore(arvore: any, caminho: string): { id: number | null; motivo?: string } {
  const partes = partesDoCaminho(caminho).map(semAcento);
  if (!partes.length) return { id: null, motivo: "sem categoria informada" };
  const todas: { id: number; caminho: string[] }[] = [];
  const nivelDe = (n: any): any[] => (Array.isArray(n?.filhas) ? n.filhas : Array.isArray(n?.filhos) ? n.filhos : Array.isArray(n?.children) ? n.children : Array.isArray(n?.subcategorias) ? n.subcategorias : []);
  const andar = (nivel: any[], acima: string[]) => {
    for (const n of nivel) {
      const nome = semAcento(txt(n?.descricao ?? n?.nome));
      const cam = [...acima, nome];
      if (nome && Number.isFinite(Number(n?.id))) todas.push({ id: Number(n.id), caminho: cam });
      andar(nivelDe(n), cam);
    }
  };
  andar(Array.isArray(arvore) ? arvore : Array.isArray(arvore?.itens) ? arvore.itens : [], []);
  if (!todas.length) return { id: null, motivo: "o Tiny não devolveu a árvore de categorias" };
  const igual = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const inteiro = todas.filter((c) => igual(c.caminho, partes));
  if (inteiro.length === 1) return { id: inteiro[0].id };
  const fim = todas.filter((c) => c.caminho.length >= partes.length && igual(c.caminho.slice(-partes.length), partes));
  if (fim.length === 1) return { id: fim[0].id };
  const folha = todas.filter((c) => c.caminho[c.caminho.length - 1] === partes[partes.length - 1]);
  if (folha.length === 1) return { id: folha[0].id };
  if (inteiro.length + fim.length + folha.length > 1) return { id: null, motivo: "há mais de uma categoria com esse nome no Tiny" };
  return { id: null, motivo: "não existe categoria com esse nome no Tiny" };
}


/**
 * Produto base (o do Tiny que serve de exemplo): o que o cadastro NÃO preencheu (NCM, origem, unidade, garantia, CEST, marca, peso e medidas) vem dele.
 * O que foi preenchido em Novos Cadastros sempre vale. A categoria não passa por aqui: vai pelo id do produto base (`categoria.id`).
 */
export function completarFormComBase(f: FormTiny, base: any): FormTiny {
  if (!base || typeof base !== "object") return f;
  const vazio = (v: any) => { const t = txt(v); return t === "" || Number(t.replace(",", ".")) === 0 && /^[\d.,\s]+$/.test(t); };
  const d = base.dimensoes || {};
  const peso = d.pesoBruto || d.pesoLiquido;
  const o: FormTiny = { ...f };
  const poe = (k: keyof FormTiny, v: any) => { if (typeof o[k] === "string" && txt(v) !== "" && !(typeof v === "number" && v === 0) && (o[k] as string).trim() === "") (o as any)[k] = txt(v); };
  poe("ncm", base.ncm); poe("origem", base.origem); poe("unidade", base.unidade); poe("garantia", base.garantia); poe("cest", base.cest); poe("marca", base.marca?.nome);
  if (vazio(o.peso)) o.peso = ""; if (vazio(o.altura)) o.altura = ""; if (vazio(o.largura)) o.largura = ""; if (vazio(o.comprimento)) o.comprimento = "";
  poe("peso", peso); poe("altura", d.altura); poe("largura", d.largura); poe("comprimento", d.comprimento);
  return o;
}
