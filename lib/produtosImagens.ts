// Catálogo único de produtos (tabela padroes_anuncios): alimenta a Padronização IA, o Gerador de imagens e o envio ao Tiny por API.
// Os cadastros feitos em Novos Cadastros (planilha do Tiny) e as planilhas importadas na Padronização caem todos aqui, sem repetir dado.
import { modelosDaPlanilha, norm, type ModeloPadrao, type CadastroTiny } from "./padroesAnuncios";
import { limparDescricao } from "./textoDescricao";

export { modelosDaPlanilha };
export type { ModeloPadrao, CadastroTiny };

export const MARCA_PADRAO = "BEST FIT";
/** Tabela do catálogo único. */
export const TABELA_CATALOGO = "padroes_anuncios";
/** Colunas leves do catálogo (sem o cadastro completo do Tiny, que é grande e só é lido ao abrir um produto). */
export const COLUNAS_CATALOGO = "id,titulo,marca,slug,palavras_chave_seo,descricao_seo,descricao_complementar,created_at,categoria,altura,largura,comprimento,peso,sku,preco,ncm,qtd_variacoes,enviado_tiny_em";

/** Identifica o produto na reimportação (título + marca, sem acento nem caixa): o mesmo produto é atualizado, não duplicado. */
export const chaveProduto = (titulo: any, marca: any): string => `${norm(titulo)}|${norm(marca || MARCA_PADRAO)}`;

export interface LinhaProduto {
  chave: string; titulo: string; marca: string; sku: string | null; categoria: string; slug: string; palavras_chave_seo: string;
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
    chave: chaveProduto(m.titulo, marca), titulo: m.titulo.trim(), marca, sku: m.sku?.trim() || null, categoria: m.categoria || "", slug: m.slug || "", palavras_chave_seo: m.palavras_chave_seo || "",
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
 * Grava no catálogo as linhas já montadas: o mesmo produto (mesmo título e marca, ou mesmo SKU do pai com o título mudado) é atualizado, não duplicado.
 * As linhas não levam linha1, linha2, capacidade nem beneficios: o que a pessoa já escreveu ou aprovou no gerador de imagens continua.
 */
export async function gravarNoCatalogo(supabase: any, linhas: LinhaProduto[]): Promise<{ novos: number; atualizados: number; erro?: string }> {
  if (!linhas.length) return { novos: 0, atualizados: 0 };
  const existentes: { id: string; chave: string | null; sku: string | null }[] = [];
  const busca = async (coluna: "chave" | "sku", valores: string[]) => {
    for (const lote of emLotes(Array.from(new Set(valores.filter(Boolean))), 20)) {
      const { data, error } = await supabase.from(TABELA_CATALOGO).select("id,chave,sku").in(coluna, lote);
      if (error) throw new Error(error.message);
      (data || []).forEach((r: any) => { if (!existentes.some((x) => x.id === r.id)) existentes.push(r); });
    }
  };
  try {
    await busca("chave", linhas.map((l) => l.chave));
    await busca("sku", linhas.map((l) => l.sku || ""));
    const novas: LinhaProduto[] = []; const trocas: { id: string; linha: LinhaProduto }[] = [];
    for (const l of linhas) {
      const igual = existentes.find((x) => x.chave === l.chave) || (l.sku ? existentes.find((x) => x.sku && x.sku === l.sku) : undefined);
      if (igual) trocas.push({ id: igual.id, linha: l }); else novas.push(l);
    }
    for (const lote of emLotes(novas, 200)) {
      const { error } = await supabase.from(TABELA_CATALOGO).insert(lote);
      if (error) throw new Error(error.message);
    }
    for (const t of trocas) {
      const { error } = await supabase.from(TABELA_CATALOGO).update(t.linha).eq("id", t.id);
      if (error) throw new Error(error.message);
    }
    return { novos: novas.length, atualizados: trocas.length };
  } catch (e: any) { return { novos: 0, atualizados: 0, erro: String(e?.message || e) }; }
}

/** Leva os produtos recém-cadastrados (as linhas da planilha do Tiny gerada em Novos Cadastros) para o catálogo, onde a Padronização IA os enxerga. */
export async function salvarCadastrosNoGerador(supabase: any, linhasTiny: any[]): Promise<{ novos: number; atualizados: number; erro?: string }> {
  return gravarNoCatalogo(supabase, linhasUnicas(modelosDaPlanilha(linhasTiny).modelos));
}
