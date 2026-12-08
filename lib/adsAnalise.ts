// Análise dos anúncios dos canais que não são o Mercado Livre: parte das campanhas importadas (um produto por linha) e dá a cada produto
// ROAS, ROI, liquidez e uma recomendação (Escalar, Manter, Revisar, Retirar ou Aguardar), com as mesmas regras e o mesmo visual do Mercado Livre.
import type { CampanhaSalva } from "./adsImportDb";
import type { ProdutoCalculado } from "./adsImport";
import { recomendar, type Acao, type CfgRecomendacao } from "./adsMl";
import { calcularRoas, calcularRoi } from "./roi";

export type ItemAnalise = {
  chave: string; idProduto: string; produto: string; sku: string; campanhaId: string; campanhaNome: string;
  investimento: number; receita: number; pedidos: number; liquidez: number;
  roas: number; roi: number | null; margemPct: number | null;
  custoProduto: number; imposto: number; tarifa: number; embalagem: number; frete: number;
  semCusto: boolean; acao: Acao; motivo: string;
};
export type TotaisAnalise = { investimento: number; receita: number; pedidos: number; liquidez: number; roas: number; roi: number | null; acos: number | null; margemPct: number | null; semCusto: number; anuncios: number };

/** Uma linha por produto de cada campanha. Só entra quem investiu (como no Mercado Livre: sem investimento não há o que julgar). */
export function analisarCampanhas(campanhas: CampanhaSalva[], cfg: CfgRecomendacao): ItemAnalise[] {
  const itens: ItemAnalise[] = [];
  for (const c of campanhas) for (const p of c.produtos as ProdutoCalculado[]) {
    if (!(p.investimento > 0)) continue;
    const liquidez = p.margemRs;
    const roi = calcularRoi(liquidez, p.investimento);
    const roas = calcularRoas(p.receita, p.investimento) ?? 0;
    const rec = recomendar({ status: "ativo", investimento: p.investimento, receitaTotal: p.receita, liquidez, roi, roas, unidades: p.pedidos }, cfg);
    itens.push({
      chave: `${c.id}|${p.idProduto}`, idProduto: p.idProduto, produto: p.produto, sku: p.sku, campanhaId: c.id, campanhaNome: c.nome,
      investimento: p.investimento, receita: p.receita, pedidos: p.pedidos, liquidez, roas, roi, margemPct: p.receita > 0 ? (liquidez / p.receita) * 100 : null,
      custoProduto: p.custoProduto, imposto: p.imposto, tarifa: p.tarifa, embalagem: p.embalagem, frete: p.frete,
      semCusto: p.status === "sem_custo" || p.status === "custo_parcial", acao: rec.acao, motivo: rec.motivo,
    });
  }
  return itens;
}

export function totaisAnalise(itens: ItemAnalise[]): TotaisAnalise {
  const soma = (f: (i: ItemAnalise) => number) => itens.reduce((t, i) => t + f(i), 0);
  const investimento = soma((i) => i.investimento), receita = soma((i) => i.receita), liquidez = soma((i) => i.liquidez);
  return {
    investimento, receita, pedidos: soma((i) => i.pedidos), liquidez, roas: calcularRoas(receita, investimento) ?? 0, roi: calcularRoi(liquidez, investimento),
    acos: receita > 0 ? (investimento / receita) * 100 : null, margemPct: receita > 0 ? (liquidez / receita) * 100 : null,
    semCusto: itens.filter((i) => i.semCusto).length, anuncios: itens.length,
  };
}

export const porAcaoDe = (itens: ItemAnalise[]): Record<Acao, { n: number; liquidez: number }> => {
  const m = { escalar: { n: 0, liquidez: 0 }, manter: { n: 0, liquidez: 0 }, revisar: { n: 0, liquidez: 0 }, retirar: { n: 0, liquidez: 0 }, reativar: { n: 0, liquidez: 0 }, aguardar: { n: 0, liquidez: 0 } } as Record<Acao, { n: number; liquidez: number }>;
  itens.forEach((i) => { m[i.acao].n++; m[i.acao].liquidez += i.liquidez; });
  return m;
};

export const ID_CAMPANHA_MANUAL = "manual";

/** Lançamentos feitos à mão (tabela ads_campanhas_lancamentos, fora os que vieram de planilha) viram uma "campanha" à parte para entrar na análise. */
export function campanhaManual(linhas: any[], mes: string): CampanhaSalva | null {
  if (!linhas.length) return null;
  const n = (v: any) => Number(v) || 0;
  const produtos = linhas.map((l): ProdutoCalculado => ({
    idProduto: String(l.identificador_anuncio || ""), produto: String(l.nome_anuncio || ""), skus: l.sku ? [String(l.sku)] : [], sku: String(l.sku || ""),
    pedidos: n(l.unidades_vendidas), receita: n(l.retorno_bruto), pdv: 0, investimento: n(l.investimento), custoAfiliado: 0, custoUnit: n(l.unidades_vendidas) > 0 ? n(l.custo_produto) / n(l.unidades_vendidas) : 0,
    custoProduto: n(l.custo_produto), imposto: n(l.imposto), tarifa: n(l.tarifa), embalagem: n(l.embalagem), frete: n(l.frete), margemRs: n(l.margem_liquida_rs), margemPct: n(l.margem_liquida_pct),
    status: n(l.custo_produto) > 0 || n(l.retorno_bruto) <= 0 ? "ok" : "sem_custo",
  } as unknown as ProdutoCalculado));
  return { id: ID_CAMPANHA_MANUAL, nome: "Lançamentos manuais", arquivo: "", importadoEm: "", mes, ids: linhas.map((l) => l.id), ignoradas: 0, produtos };
}
