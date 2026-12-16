// "Subir produto" do gerador de imagens: monta o cadastro de produto para a API do Tiny (versão 2, produto.incluir) a partir de um produto do
// catálogo (Padronização IA) + dados preenchidos na tela + URLs das fotos. Só funções puras: o envio ao Tiny fica em app/api/tiny-produtos.
// O mapeamento dos campos segue a API 2 do Tiny e deve ser conferido na primeira chamada real (o retorno do Tiny aponta o campo com problema).

/** Uma variação (filho) do produto: o SKU completo, a grade (Cor, Tamanho...) e o que muda de uma para outra. */
export interface VariacaoTiny {
  sku: string; grade: Record<string, string>; preco: string; precoPromocional: string; gtin: string;
  /** Marca, peso e medidas da variação (se faltarem, valem os do pai). O Tiny não herda do pai: cada variação precisa ter os seus. */
  marca?: string; peso?: string; altura?: string; largura?: string; comprimento?: string;
}

export interface FormTiny {
  /** SKU do produto (do pai, com 5 dígitos, quando tem variações). Vem do cadastro gerado em Novos Cadastros. */
  sku: string; nome: string; unidade: string; preco: string; precoPromocional: string; precoCusto: string;
  ncm: string; origem: string; gtin: string; cest: string; marca: string; categoria: string; descricaoComplementar: string;
  peso: string; altura: string; largura: string; comprimento: string; garantia: string;
  slug: string; tituloSeo: string; descricaoSeo: string; palavrasChaveSeo: string;
  /** Vazio = produto simples; com itens = produto pai com variações (como na planilha do Tiny). */
  variacoes: VariacaoTiny[];
}

export const FORM_TINY_VAZIO: FormTiny = {
  sku: "", nome: "", unidade: "UN", preco: "", precoPromocional: "", precoCusto: "", ncm: "", origem: "0", gtin: "", cest: "", marca: "", categoria: "",
  descricaoComplementar: "", peso: "", altura: "", largura: "", comprimento: "", garantia: "30 dias",
  slug: "", tituloSeo: "", descricaoSeo: "", palavrasChaveSeo: "", variacoes: [],
};

export const MAX_FOTOS_TINY = 10;

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
/** Número da tela ("49,90" ou "49.90") para o texto com ponto que o Tiny espera; "" se não for número. */
export function numeroTiny(v: any, casas = 2): string {
  const t = txt(v).replace(/\s/g, "");
  if (!t) return "";
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n.toFixed(casas) : "";
}

const normCol = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** Valor de uma coluna da planilha do Tiny (ignora acento e caixa no nome da coluna). */
export function valorColuna(linha: Record<string, any> | null | undefined, nome: string): string {
  if (!linha) return "";
  const k = Object.keys(linha).find((x) => normCol(x) === normCol(nome));
  return k === undefined ? "" : txt(linha[k]);
}
/** "Cor:Azul||Tamanho:U||" -> { Cor: "Azul", Tamanho: "U" } */
export function lerGradeTiny(v: any): Record<string, string> {
  const o: Record<string, string> = {};
  String(v ?? "").split("||").forEach((x) => { const i = x.indexOf(":"); if (i > 0) { const k = x.slice(0, i).trim(), val = x.slice(i + 1).trim(); if (k && val) o[k] = val; } });
  return o;
}
const numCad = (v: string) => { const t = v.replace(/\s/g, ""); if (!t) return ""; const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(n) ? String(n) : ""; };

/** Variações do cadastro gerado em Novos Cadastros (as linhas "filho" da planilha do Tiny). */
export function variacoesDoCadastro(cadastro: any): VariacaoTiny[] {
  const lista: any[] = Array.isArray(cadastro?.variacoes) ? cadastro.variacoes : [];
  return lista.map((l) => ({
    sku: valorColuna(l, "Código (SKU)"), grade: lerGradeTiny(valorColuna(l, "Variações")),
    preco: numCad(valorColuna(l, "Preço")), precoPromocional: numCad(valorColuna(l, "Preço promocional")), gtin: valorColuna(l, "GTIN/EAN").replace(/\D/g, ""),
  })).filter((v) => v.sku);
}

/**
 * Formulário preenchido com o que já existe no produto do catálogo. Se o produto veio da planilha do Tiny (tem `cadastro_tiny`), o SKU do pai
 * e as variações (SKU completo de cada filho, cor, tamanho, preço, GTIN) entram sozinhos, no mesmo formato da planilha: ninguém digita SKU.
 */
export function formDoProduto(p: any): FormTiny {
  const n = (v: any, casas = 2) => (v === null || v === undefined || v === "" ? "" : Number(v).toFixed(casas).replace(/\.?0+$/, ""));
  const pai = p?.cadastro_tiny?.pai || null;
  const variacoes = variacoesDoCadastro(p?.cadastro_tiny);
  return {
    ...FORM_TINY_VAZIO,
    sku: valorColuna(pai, "Código (SKU)") || txt(p?.sku), variacoes,
    slug: valorColuna(pai, "Slug") || txt(p?.slug), tituloSeo: valorColuna(pai, "Título SEO"), descricaoSeo: valorColuna(pai, "Descrição SEO") || txt(p?.descricao_seo),
    palavrasChaveSeo: valorColuna(pai, "Palavras chave SEO") || txt(p?.palavras_chave_seo),
    nome: txt(p?.titulo), marca: txt(p?.marca), categoria: txt(p?.categoria),
    unidade: txt(p?.unidade) || "UN", preco: n(p?.preco), precoCusto: n(p?.preco_custo), ncm: txt(p?.ncm), origem: txt(p?.origem) || "0", gtin: txt(p?.gtin), cest: txt(p?.cest),
    descricaoComplementar: txt(p?.descricao_complementar),
    peso: n(p?.peso, 3), altura: n(p?.altura), largura: n(p?.largura), comprimento: n(p?.comprimento),
  };
}

/** O que impede o envio. Lista vazia = pode enviar. */
export function validarFormTiny(f: FormTiny, imagens: string[]): string[] {
  const e: string[] = [];
  if (!txt(f.sku)) e.push(f.variacoes.length ? "O produto não tem o SKU do pai: gere a planilha do Tiny em Novos Cadastros de novo." : "Informe o código (SKU) do produto.");
  const vistos = new Set<string>([txt(f.sku).toLowerCase()]);
  f.variacoes.forEach((v, i) => {
    const sku = txt(v.sku), rot = sku || `variação ${i + 1}`;
    if (!sku) e.push(`A variação ${i + 1} está sem SKU.`);
    else if (vistos.has(sku.toLowerCase())) e.push(`O SKU ${sku} aparece mais de uma vez.`);
    else vistos.add(sku.toLowerCase());
    if (sku.length > 30) e.push(`O SKU ${sku} passou de 30 caracteres.`);
    if (!Object.keys(v.grade).length) e.push(`A variação ${rot} está sem cor/tamanho (grade).`);
    if (txt(v.preco) && (!numeroTiny(v.preco) || Number(numeroTiny(v.preco)) <= 0)) e.push(`Preço inválido na variação ${rot}.`);
    if (txt(v.gtin) && !/^\d{8}$|^\d{12,14}$/.test(txt(v.gtin).replace(/\D/g, ""))) e.push(`GTIN/EAN inválido na variação ${rot} (8, 12, 13 ou 14 dígitos, ou vazio).`);
  });
  if (txt(f.sku).length > 30) e.push("O SKU passou de 30 caracteres.");
  if (!txt(f.nome)) e.push("Informe o nome do produto.");
  if (txt(f.nome).length > 120) e.push("O nome passou de 120 caracteres.");
  if (!numeroTiny(f.preco) || Number(numeroTiny(f.preco)) <= 0) e.push("Informe o preço de venda.");
  if (!/^\d{8}$/.test(txt(f.ncm).replace(/\D/g, ""))) e.push("Informe o NCM com 8 dígitos.");
  if (!/^[0-8]$/.test(txt(f.origem))) e.push("A origem vai de 0 a 8.");
  if (txt(f.gtin) && !/^\d{8}$|^\d{12,14}$/.test(txt(f.gtin).replace(/\D/g, ""))) e.push("O GTIN/EAN precisa ter 8, 12, 13 ou 14 dígitos (ou ficar vazio).");
  if (imagens.length > MAX_FOTOS_TINY) e.push(`Máximo de ${MAX_FOTOS_TINY} fotos por produto.`);
  return e;
}

/** Corpo do cadastro (situação ativa) no formato da API 2 do Tiny: produto simples, ou pai com variações quando `f.variacoes` tem itens. */
export function montarProdutoTiny(f: FormTiny, imagens: string[]): Record<string, any> {
  const o: Record<string, any> = {
    sequencia: "1", codigo: txt(f.sku), nome: txt(f.nome), unidade: txt(f.unidade) || "UN", preco: numeroTiny(f.preco),
    ncm: txt(f.ncm).replace(/\D/g, ""), origem: txt(f.origem) || "0", situacao: "A", tipo: "P", classe_produto: f.variacoes.length ? "V" : "S",
  };
  const opc = (k: string, v: string) => { if (v) o[k] = v; };
  opc("preco_promocional", numeroTiny(f.precoPromocional)); opc("preco_custo", numeroTiny(f.precoCusto));
  opc("gtin", txt(f.gtin).replace(/\D/g, "")); opc("cest", txt(f.cest).replace(/\D/g, ""));
  opc("marca", txt(f.marca)); opc("categoria", txt(f.categoria)); opc("garantia", txt(f.garantia));
  opc("descricao_complementar", txt(f.descricaoComplementar));
  opc("slug", txt(f.slug)); opc("seo_title", txt(f.tituloSeo)); opc("seo_description", txt(f.descricaoSeo)); opc("seo_keywords", txt(f.palavrasChaveSeo));
  const peso = numeroTiny(f.peso, 3); opc("peso_liquido", peso); opc("peso_bruto", peso);
  const alt = numeroTiny(f.altura), larg = numeroTiny(f.largura), comp = numeroTiny(f.comprimento);
  if (alt || larg || comp) { o.tipo_embalagem = "2"; opc("altura_embalagem", alt); opc("largura_embalagem", larg); opc("comprimento_embalagem", comp); }   // 2 = pacote / caixa
  if (imagens.length) o.anexos = imagens.map((url) => ({ anexo: url }));
  if (f.variacoes.length) {
    // cada filho leva o SKU completo, a grade (Cor, Tamanho...) e, se tiver, preço e GTIN próprios; o resto vem do pai
    o.variacoes = f.variacoes.map((v) => {
      const x: Record<string, any> = { codigo: txt(v.sku), preco: numeroTiny(v.preco) || numeroTiny(f.preco), grade: v.grade };
      const promo = numeroTiny(v.precoPromocional); if (promo) x.preco_promocional = promo;
      const g = txt(v.gtin).replace(/\D/g, ""); if (g) x.gtin = g;
      return { variacao: x };
    });
  }
  return o;
}

/** Lê o retorno do produto.incluir (erro geral ou do registro). */
export function lerRetornoIncluir(json: any): { ok: boolean; id: string | null; erros: string[] } {
  const r = json?.retorno;
  if (!r) return { ok: false, id: null, erros: ["Resposta inesperada do Tiny."] };
  const erros: string[] = [];
  const pegaErros = (x: any) => { const l = x?.erros; (Array.isArray(l) ? l : l ? [l] : []).forEach((e: any) => { const m = typeof e === "string" ? e : e?.erro ?? e?.mensagem; if (m) erros.push(String(m)); }); };
  pegaErros(r);
  const reg = r.registros?.registro ?? (Array.isArray(r.registros) ? r.registros[0]?.registro : null);
  if (reg) pegaErros(reg);
  const okReg = !reg || String(reg.status).toUpperCase() === "OK";
  const ok = String(r.status).toUpperCase() === "OK" && okReg && !erros.length;
  return { ok, id: reg?.id != null ? String(reg.id) : null, erros: ok ? [] : erros.length ? erros : ["O Tiny não aceitou o cadastro (sem detalhe)."] };
}
