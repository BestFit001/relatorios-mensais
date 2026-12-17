// Mapa de Cadastros: os SKUs do catálogo vêm da API do Tiny (tabela best_produtos, preenchida pelo "Atualizar da Best Fit" do Mapa Best),
// não mais de planilha nem de Novos Cadastros.
//   • "SKUs por canal" (itens a cadastrar): produtos ATIVOS do Tiny que não são pai (variações e produtos simples), com o saldo de estoque.
//   • "SKUs para exclusão": o contrário. Tudo o que consta como CADASTRADO em algum canal e NÃO está na lista de produtos do Tiny.
import { normalizarSkuPai as norm } from "./skuPai";

export interface LinhaBestProduto { sku?: any; situacao?: any; tipo_variacao?: any; estoque_saldo?: any; atualizado_em?: any }
export interface SkuTiny { sku: string; skuNorm: string; estoque: number }

export interface BaseTiny {
  /** SKUs a cadastrar nos canais: ativos e que não são pai (o pai só agrupa as variações) */
  catalogo: SkuTiny[];
  /** TODOS os SKUs que existem no Tiny (qualquer situação e tipo, pai inclusive): quem está aqui NÃO é para excluir */
  existentes: Set<string>;
  /** leitura mais recente da conta no Tiny (ISO), para mostrar "base lida em…" */
  leituraEm: string | null;
}

export function montarBaseTiny(linhas: LinhaBestProduto[]): BaseTiny {
  const catalogo = new Map<string, SkuTiny>(); const existentes = new Set<string>(); let leituraEm: string | null = null;
  for (const l of linhas || []) {
    const k = norm(l.sku); if (!k) continue;
    existentes.add(k);
    const em = l.atualizado_em ? String(l.atualizado_em) : "";
    if (em && (!leituraEm || em > leituraEm)) leituraEm = em;
    if (String(l.situacao || "A") !== "A" || String(l.tipo_variacao || "") === "P") continue;
    const estoque = Number(l.estoque_saldo) || 0;
    const ja = catalogo.get(k);
    if (ja) ja.estoque += estoque; else catalogo.set(k, { sku: String(l.sku).trim(), skuNorm: k, estoque });
  }
  return { catalogo: Array.from(catalogo.values()), existentes, leituraEm };
}

export interface CadastradoNoCanal { sku: string; skuNorm: string }

/**
 * SKUs cadastrados em canal (presenca: sku normalizado -> SKU como veio da planilha do canal) que não existem no Tiny.
 * Trava: se a base do Tiny está vazia (a conta ainda não foi lida) ninguém é marcado, para não mandar o catálogo inteiro para exclusão.
 */
export function skusParaExcluir(presenca: Map<string, string>, existentes: Set<string>): { lista: CadastradoNoCanal[]; baseVazia: boolean } {
  if (existentes.size === 0) return { lista: [], baseVazia: true };
  const lista: CadastradoNoCanal[] = [];
  presenca.forEach((sku, k) => { if (k && !existentes.has(k)) lista.push({ sku, skuNorm: k }); });
  return { lista: lista.sort((a, b) => (a.skuNorm < b.skuNorm ? -1 : 1)), baseVazia: false };
}
