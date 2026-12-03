// Produtos do Gerador de imagens: lista própria (tabela produtos_imagens), alimentada por planilha do Tiny/Olist — a mesma planilha da
// Padronização IA, mas salva à parte. É esta lista que o gerador consulta ao escolher o modelo.
import { modelosDaPlanilha, norm, type ModeloPadrao, type CadastroTiny } from "./padroesAnuncios";
import { limparDescricao } from "./textoDescricao";

export { modelosDaPlanilha };
export type { ModeloPadrao, CadastroTiny };

export const MARCA_PADRAO = "BEST FIT";

/** Identifica o produto na reimportação (título + marca, sem acento nem caixa): o mesmo produto é atualizado, não duplicado. */
export const chaveProduto = (titulo: any, marca: any): string => `${norm(titulo)}|${norm(marca || MARCA_PADRAO)}`;

export interface LinhaProduto {
  chave: string; titulo: string; marca: string; sku: string | null; categoria: string;
  altura: number | null; largura: number | null; comprimento: number | null; peso: number | null;
  descricao_seo: string; descricao_complementar: string; updated_at: string;
  preco: number | null; preco_custo: number | null; ncm: string | null; origem: string | null; gtin: string | null; cest: string | null; unidade: string | null;
  cadastro_tiny: CadastroTiny | null; qtd_variacoes: number | null;
}

/**
 * Linha do banco para um modelo lido da planilha. NÃO leva linha1, linha2, capacidade nem beneficios: assim, ao reimportar, o upsert só atualiza
 * os dados da planilha e preserva os benefícios que a pessoa já escreveu ou aprovou. Também não leva `id` (o banco gera).
 */
export function linhaDoProduto(m: ModeloPadrao, agora = new Date()): LinhaProduto {
  const marca = (m.marca || "").trim() || MARCA_PADRAO;
  return {
    chave: chaveProduto(m.titulo, marca), titulo: m.titulo.trim(), marca, sku: m.sku?.trim() || null, categoria: m.categoria || "",
    altura: m.altura, largura: m.largura, comprimento: m.comprimento, peso: m.peso,
    descricao_seo: m.descricao_seo || "", descricao_complementar: limparDescricao(m.descricao_complementar), updated_at: agora.toISOString(),
    preco: m.preco ?? null, preco_custo: m.preco_custo ?? null, ncm: m.ncm || null, origem: m.origem || null, gtin: m.gtin || null, cest: m.cest || null, unidade: m.unidade || null,
    cadastro_tiny: m.cadastro ?? null, qtd_variacoes: m.cadastro ? m.cadastro.variacoes.length : null,
  };
}

/** Uma só linha por produto: se a planilha repetir título+marca, vale a última. */
export function linhasUnicas(modelos: ModeloPadrao[], agora = new Date()): LinhaProduto[] {
  const mapa = new Map<string, LinhaProduto>();
  for (const m of modelos) { if (m.titulo && m.titulo.trim()) { const l = linhaDoProduto(m, agora); mapa.set(l.chave, l); } }
  return [...mapa.values()];
}

export const emLotes = <T,>(lista: T[], n: number): T[][] => { const r: T[][] = []; for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n)); return r; };

/**
 * Leva os produtos recém-cadastrados (as linhas da planilha do Tiny gerada em Novos Cadastros) para a lista do gerador de imagens, sem subir planilha.
 * Um produto por pai: se o mesmo produto já estava lá (mesmo título e marca, ou mesmo SKU do pai com o título mudado), os dados são substituídos;
 * os benefícios e as linhas de texto que a pessoa já salvou no gerador continuam.
 */
export async function salvarCadastrosNoGerador(supabase: any, linhasTiny: any[]): Promise<{ novos: number; atualizados: number; erro?: string }> {
  const linhas = linhasUnicas(modelosDaPlanilha(linhasTiny).modelos);
  if (!linhas.length) return { novos: 0, atualizados: 0 };
  const existentes: { id: string; chave: string; sku: string | null }[] = [];
  const busca = async (coluna: "chave" | "sku", valores: string[]) => {
    for (const lote of emLotes(Array.from(new Set(valores.filter(Boolean))), 20)) {
      const { data, error } = await supabase.from("produtos_imagens").select("id,chave,sku").in(coluna, lote);
      if (error) throw new Error(error.message);
      (data || []).forEach((r: any) => { if (!existentes.some((x) => x.id === r.id)) existentes.push(r); });
    }
  };
  try {
    await busca("chave", linhas.map((l) => l.chave));
    await busca("sku", linhas.map((l) => l.sku || ""));
    const paraGravar: LinhaProduto[] = []; const paraTrocar: { id: string; linha: LinhaProduto }[] = [];
    let atualizados = 0;
    for (const l of linhas) {
      if (existentes.some((x) => x.chave === l.chave)) { paraGravar.push(l); atualizados++; continue; }
      const mesmoSku = l.sku ? existentes.find((x) => x.sku && x.sku === l.sku) : undefined;
      if (mesmoSku) { paraTrocar.push({ id: mesmoSku.id, linha: l }); atualizados++; } else paraGravar.push(l);
    }
    for (const lote of emLotes(paraGravar, 200)) {
      const { error } = await supabase.from("produtos_imagens").upsert(lote, { onConflict: "chave" });
      if (error) throw new Error(error.message);
    }
    for (const t of paraTrocar) {
      const { error } = await supabase.from("produtos_imagens").update(t.linha).eq("id", t.id);
      if (error) throw new Error(error.message);
    }
    return { novos: linhas.length - atualizados, atualizados };
  } catch (e: any) { return { novos: 0, atualizados: 0, erro: String(e?.message || e) }; }
}
