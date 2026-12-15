// Envio direto ao Tiny das correções feitas na aba "Planilha do Tiny": cada linha corrigida vira uma alteração (PUT /produtos/{id}) no produto do SKU.
// Aqui só a lógica (sem rede nem tela): juntar as alterações por SKU, montar o corpo do PUT e conferir o que o Tiny gravou.
// A categoria não vai pela API (o Tiny pede o id da categoria): fica de fora e a tela avisa.
import { corpoAtualizarProdutoV3, conferirGravacao, mudancas, textoDoProdutoV3, TEXTO_VAZIO, type CampoTexto, type TextoProduto } from "./correcaoProduto";

export type CampoMedida = "altura" | "largura" | "comprimento" | "pesoLiquido" | "pesoBruto";
export const CAMPOS_MEDIDA: CampoMedida[] = ["altura", "largura", "comprimento", "pesoLiquido", "pesoBruto"];
export type CamposEnvio = Partial<Record<CampoTexto | CampoMedida, string>>;
export interface ItemEnvio { sku: string; tipo: string; campos: CamposEnvio }

/** Rótulo da coluna da planilha -> campo do Tiny (null = não vai pela API). */
const POR_ROTULO: Record<string, CampoTexto | CampoMedida | null> = {
  "Descrição (título)": "titulo", "Descrição complementar": "descricao", "Título SEO": "tituloSeo", "Descrição SEO": "descricaoSeo",
  "Palavras chave SEO": "palavrasChave", "Slug": "slug", "Altura embalagem": "altura", "Largura embalagem": "largura", "Comprimento embalagem": "comprimento",
  "Peso líquido (Kg)": "pesoLiquido", "Peso bruto (Kg)": "pesoBruto", "Categoria": null,
};
export const ROTULO_CAMPO: Record<string, string> = {
  titulo: "Título", descricao: "Descrição complementar", tituloSeo: "Título SEO", descricaoSeo: "Descrição SEO", palavrasChave: "Palavras-chave SEO", slug: "Slug",
  altura: "Altura", largura: "Largura", comprimento: "Comprimento", pesoLiquido: "Peso líquido", pesoBruto: "Peso bruto",
};

/** Junta as alterações da correção por SKU. `semApi` lista o que não pode ser enviado (categoria etc.). */
export function itensParaEnvio(resultados: { alteracoes: { sku: string; tipo: string; campo: string; depois: string }[] }[]): { itens: ItemEnvio[]; semApi: { sku: string; campo: string }[] } {
  const porSku = new Map<string, ItemEnvio>(); const semApi: { sku: string; campo: string }[] = [];
  for (const r of resultados) for (const a of r.alteracoes) {
    const sku = String(a.sku ?? "").trim();
    const campo = POR_ROTULO[a.campo];
    if (!sku) continue;
    if (!campo) { semApi.push({ sku, campo: a.campo }); continue; }
    const it = porSku.get(sku) || { sku, tipo: a.tipo, campos: {} };
    it.campos[campo] = String(a.depois ?? ""); porSku.set(sku, it);
  }
  return { itens: Array.from(porSku.values()), semApi };
}

const numero = (v: any): number | null => { const n = Number(String(v ?? "").replace(",", ".")); return String(v ?? "").trim() !== "" && Number.isFinite(n) ? n : null; };

/** Só os campos de texto do item, no formato que o PUT conhece. */
export function textosDoItem(campos: CamposEnvio): Partial<TextoProduto> {
  const t: Partial<TextoProduto> = {};
  (Object.keys(TEXTO_VAZIO) as CampoTexto[]).forEach((c) => { const v = campos[c]; if (v !== undefined && String(v).trim() !== "") t[c] = String(v); });
  return t;
}

/** Medidas do item (números válidos e positivos). */
export function medidasDoItem(campos: CamposEnvio): Partial<Record<CampoMedida, number>> {
  const m: Partial<Record<CampoMedida, number>> = {};
  CAMPOS_MEDIDA.forEach((c) => { const n = numero(campos[c]); if (n !== null && n > 0) m[c] = n; });
  return m;
}

/** O que realmente mudaria no produto do Tiny (compara com o que ele tem agora): texto e medidas. */
export function diferencasNoTiny(produtoTiny: any, campos: CamposEnvio): { texto: Partial<TextoProduto>; medidas: Partial<Record<CampoMedida, number>> } {
  const texto = mudancas(textoDoProdutoV3(produtoTiny), textosDoItem(campos));
  const d = produtoTiny?.dimensoes || {}; const medidas: Partial<Record<CampoMedida, number>> = {};
  const novas = medidasDoItem(campos);
  (Object.keys(novas) as CampoMedida[]).forEach((c) => { const atual = numero(d[c]); if (atual === null || Math.abs(atual - (novas[c] as number)) > 0.0005) medidas[c] = novas[c]; });
  return { texto, medidas };
}

/** Corpo do PUT /produtos/{id}: textos (SEO completo) e dimensões (as atuais com as novas medidas por cima). */
export function corpoPutDoItem(produtoTiny: any, dif: { texto: Partial<TextoProduto>; medidas: Partial<Record<CampoMedida, number>> }): Record<string, any> {
  const corpo = corpoAtualizarProdutoV3(textoDoProdutoV3(produtoTiny), dif.texto);
  if (Object.keys(dif.medidas).length) {
    const base = produtoTiny?.dimensoes && typeof produtoTiny.dimensoes === "object" ? produtoTiny.dimensoes : {};
    corpo.dimensoes = { ...base, embalagem: base.embalagem || { tipo: 2 }, quantidadeVolumes: base.quantidadeVolumes || 1, ...dif.medidas };
  }
  return corpo;
}

/** Relê o produto e diz, campo a campo, se o Tiny gravou (true) ou não (false). */
export function conferirItem(dif: { texto: Partial<TextoProduto>; medidas: Partial<Record<CampoMedida, number>> }, lido: any): Record<string, boolean> {
  const r: Record<string, boolean> = { ...conferirGravacao(dif.texto, textoDoProdutoV3(lido)) };
  const d = lido?.dimensoes || {};
  (Object.keys(dif.medidas) as CampoMedida[]).forEach((c) => { const n = numero(d[c]); r[c] = n !== null && Math.abs(n - (dif.medidas[c] as number)) <= 0.0005; });
  return r;
}

export type StatusEnvio = "gravou" | "parcial" | "nao_gravou" | "ja_igual" | "nao_achou" | "erro";
export interface ResultadoEnvio { sku: string; status: StatusEnvio; detalhe: string; campos?: string[]; naoGravou?: string[] }
export const ROTULO_STATUS: Record<StatusEnvio, string> = {
  gravou: "Gravado e conferido", parcial: "Gravou só uma parte", nao_gravou: "Tiny aceitou mas não gravou", ja_igual: "Já estava igual no Tiny", nao_achou: "SKU não achado no Tiny", erro: "Erro no envio",
};
