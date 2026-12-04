// Mapa GCA: lógica pura (sem rede) para ler o que o Tiny devolve da conta GCA (API v3).
// Os "mapeamentos" (canais) só existem se o Tiny passar a expô-los; a leitura aceita os nomes de campo mais prováveis.

export interface CanalMapeado { chave: string; idEcommerce: string; nome: string; skuAnuncio: string; idAnuncio: string }
export interface ProdutoGca {
  id: string; sku: string; nome: string; situacao: string | null; tipo_variacao: string | null; id_pai: string | null;
  preco: number | null; preco_custo: number | null; unidade: string | null;
  mapeamentos: any; canais: string[]; detalhado_em: string | null; atualizado_em: string;
}

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Item de GET /produtos da API v3 -> linha da tabela gca_produtos (as colunas de canais não são tocadas). */
export function linhaDoProdutoV3(p: any) {
  const id = txt(p?.id);
  if (!id) return null;
  const agora = new Date().toISOString();
  return {
    id, sku: txt(p.sku), nome: txt(p.descricao), situacao: txt(p.situacao) || null, tipo_variacao: txt(p.tipoVariacao) || null,
    preco: num(p.precos?.preco), preco_custo: num(p.precos?.precoCusto), unidade: txt(p.unidade) || null,
    detalhado_em: agora, atualizado_em: agora,
  };
}

/** Os mapeamentos do produto, em qualquer formato provável: lista de {mapeamento:{...}} ou de objetos soltos. */
export function lerMapeamentos(bruto: any): CanalMapeado[] {
  if (!bruto) return [];
  const lista: any[] = Array.isArray(bruto) ? bruto : typeof bruto === "object" ? Object.values(bruto) : [];
  const saida: CanalMapeado[] = [];
  for (const item of lista) {
    const m = item?.mapeamento ?? item;
    if (!m || typeof m !== "object") continue;
    const idEcommerce = txt(m.idEcommerce ?? m.id_ecommerce ?? m.ecommerce?.id ?? m.idLoja ?? m.id_loja);
    const nome = txt(m.nomeEcommerce ?? m.nome_ecommerce ?? m.ecommerce?.nome ?? m.nomeLoja ?? m.nome_loja ?? m.nome);
    const chave = idEcommerce || nome;
    if (!chave) continue;
    saida.push({ chave, idEcommerce, nome, skuAnuncio: txt(m.skuMapeamento ?? m.sku_mapeamento ?? m.sku), idAnuncio: txt(m.idMapeamento ?? m.id_mapeamento ?? m.idAnuncio ?? m.id) });
  }
  return saida;
}

/** Nome para exibir de um canal: o que a pessoa cadastrou, senão o que o Tiny trouxe, senão "Canal <id>". */
export function nomeDoCanal(chave: string, nomes: Map<string, string>): string {
  const n = nomes.get(chave);
  if (n) return n;
  return /^\d+$/.test(chave) ? `Canal ${chave}` : chave;
}
