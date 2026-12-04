// Mapa GCA: lógica pura (sem rede) para ler o que o Tiny devolve da conta GCA.
// Os nomes dos campos de "mapeamentos" não estão detalhados na documentação do Tiny, então a leitura aceita as variações mais prováveis
// e o app guarda o JSON original para conferência.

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

/** Linha da pesquisa de produtos (produtos.pesquisa.php) -> linha da tabela. Só os campos que a pesquisa sempre traz: o resto (situação, mapeamentos...) vem do detalhe e não pode ser apagado aqui. */
export function linhaDaPesquisa(p: any) {
  const id = txt(p?.id);
  if (!id) return null;
  return { id, sku: txt(p.codigo), nome: txt(p.nome), preco: num(p.preco), atualizado_em: new Date().toISOString() };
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

/** Resposta de produto.obter.php -> campos que o app guarda. */
export function linhaDoDetalhe(produto: any) {
  const mapeamentos = produto?.mapeamentos ?? null;
  const canais = Array.from(new Set(lerMapeamentos(mapeamentos).map((c) => c.chave)));
  return {
    situacao: txt(produto?.situacao) || null,
    tipo_variacao: txt(produto?.tipoVariacao ?? produto?.tipo_variacao) || null,
    id_pai: txt(produto?.idProdutoPai) || null,
    preco: num(produto?.preco), preco_custo: num(produto?.preco_custo),
    mapeamentos, canais, detalhado_em: new Date().toISOString(),
  };
}

/** O Tiny avisa que passou do limite de chamadas com o código 6 ("API Bloqueada - Excedido o número de acessos"). */
export function estourouLimite(retorno: any): boolean {
  const msg = [retorno?.codigo_erro, ...(retorno?.erros || []).map((e: any) => e?.erro)].map(txt).join(" ");
  return String(retorno?.codigo_erro) === "6" || /excedido|bloqueada/i.test(msg);
}

export function mensagemDeErro(retorno: any): string {
  return (retorno?.erros || []).map((e: any) => txt(e?.erro)).filter(Boolean).join("; ") || "sem detalhe";
}

/** Nome para exibir de um canal: o que a pessoa cadastrou, senão o que o Tiny trouxe, senão "Canal <id>". */
export function nomeDoCanal(chave: string, nomes: Map<string, string>): string {
  const n = nomes.get(chave);
  if (n) return n;
  return /^\d+$/.test(chave) ? `Canal ${chave}` : chave;
}
