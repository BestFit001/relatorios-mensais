// "Subir produto" do gerador de imagens: monta o cadastro de produto para a API do Tiny (versão 2, produto.incluir) a partir de um produto da
// aba Produtos (planilha) + dados preenchidos na tela + URLs das fotos. Só funções puras: a chamada à API fica em app/api/tiny/produto.
// O mapeamento dos campos segue a API 2 do Tiny e deve ser conferido na primeira chamada real (o retorno do Tiny aponta o campo com problema).

export interface FormTiny {
  sku: string; nome: string; unidade: string; preco: string; precoPromocional: string; precoCusto: string;
  ncm: string; origem: string; gtin: string; cest: string; marca: string; categoria: string; descricaoComplementar: string;
  peso: string; altura: string; largura: string; comprimento: string; garantia: string;
}

export const FORM_TINY_VAZIO: FormTiny = {
  sku: "", nome: "", unidade: "UN", preco: "", precoPromocional: "", precoCusto: "", ncm: "", origem: "0", gtin: "", cest: "", marca: "", categoria: "",
  descricaoComplementar: "", peso: "", altura: "", largura: "", comprimento: "", garantia: "30 dias",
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

/** Formulário preenchido com o que já existe no produto da aba Produtos (o resto fica para a pessoa completar). */
export function formDoProduto(p: any): FormTiny {
  const n = (v: any, casas = 2) => (v === null || v === undefined || v === "" ? "" : Number(v).toFixed(casas).replace(/\.?0+$/, ""));
  return {
    ...FORM_TINY_VAZIO,
    sku: "", nome: txt(p?.titulo), marca: txt(p?.marca), categoria: txt(p?.categoria),
    unidade: txt(p?.unidade) || "UN", preco: n(p?.preco), precoCusto: n(p?.preco_custo), ncm: txt(p?.ncm), origem: txt(p?.origem) || "0", gtin: txt(p?.gtin), cest: txt(p?.cest),
    descricaoComplementar: txt(p?.descricao_complementar),
    peso: n(p?.peso, 3), altura: n(p?.altura), largura: n(p?.largura), comprimento: n(p?.comprimento),
  };
}

/** O que impede o envio. Lista vazia = pode enviar. */
export function validarFormTiny(f: FormTiny, imagens: string[]): string[] {
  const e: string[] = [];
  if (!txt(f.sku)) e.push("Informe o código (SKU) do produto novo.");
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

/** Corpo do cadastro (um produto simples, situação ativa) no formato da API 2 do Tiny. */
export function montarProdutoTiny(f: FormTiny, imagens: string[]): Record<string, any> {
  const o: Record<string, any> = {
    sequencia: "1", codigo: txt(f.sku), nome: txt(f.nome), unidade: txt(f.unidade) || "UN", preco: numeroTiny(f.preco),
    ncm: txt(f.ncm).replace(/\D/g, ""), origem: txt(f.origem) || "0", situacao: "A", tipo: "P", classe_produto: "S",
  };
  const opc = (k: string, v: string) => { if (v) o[k] = v; };
  opc("preco_promocional", numeroTiny(f.precoPromocional)); opc("preco_custo", numeroTiny(f.precoCusto));
  opc("gtin", txt(f.gtin).replace(/\D/g, "")); opc("cest", txt(f.cest).replace(/\D/g, ""));
  opc("marca", txt(f.marca)); opc("categoria", txt(f.categoria)); opc("garantia", txt(f.garantia));
  opc("descricao_complementar", txt(f.descricaoComplementar));
  const peso = numeroTiny(f.peso, 3); opc("peso_liquido", peso); opc("peso_bruto", peso);
  const alt = numeroTiny(f.altura), larg = numeroTiny(f.largura), comp = numeroTiny(f.comprimento);
  if (alt || larg || comp) { o.tipo_embalagem = "2"; opc("altura_embalagem", alt); opc("largura_embalagem", larg); opc("comprimento_embalagem", comp); }   // 2 = pacote / caixa
  if (imagens.length) o.anexos = imagens.map((url) => ({ anexo: url }));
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
