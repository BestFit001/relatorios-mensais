// Mapa GCA: lógica pura (sem rede) para ler o que o Tiny devolve da conta GCA (API v3).
// Os "mapeamentos" (canais) só existem se o Tiny passar a expô-los; a leitura aceita os nomes de campo mais prováveis.

export interface CanalMapeado { chave: string; idEcommerce: string; nome: string; skuAnuncio: string; idAnuncio: string }
export interface ProdutoGca {
  id: string; sku: string; nome: string; situacao: string | null; tipo_variacao: string | null; id_pai: string | null;
  preco: number | null; preco_custo: number | null; unidade: string | null;
  mapeamentos: any; canais: string[]; detalhado_em: string | null; atualizado_em: string;
  estoque_saldo: number | null; estoque_reservado: number | null; estoque_em: string | null;
  /** EAN/GTIN do cadastro no Tiny (só dígitos); vem na leitura dos produtos */
  gtin?: string | null;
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
    gtin: txt(p.gtin).replace(/\D/g, "") || null,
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

// ---------------------------------------------------------------- notas fiscais (GET /notas da v3)
export const SITUACOES_NOTA: Record<number, string> = { 1: "Pendente", 2: "Emitida", 3: "Cancelada", 4: "Enviada aguardando recibo", 5: "Rejeitada", 6: "Autorizada", 7: "Emitida Danfe", 8: "Registrada", 9: "Enviada aguardando protocolo", 10: "Denegada" };
export interface NotaGca {
  id: string; numero: string; serie: string; tipo: string; situacao: number | null; situacaoNome: string; dataEmissao: string; valor: number | null; chaveAcesso: string;
  canal: string; pedidoEcommerce: string; pedidoCanal: string; origemTipo: string; origemId: string;
}
/** Item de GET /notas -> linha da tela. Não leva dados do cliente. */
export function linhaDaNota(n: any): NotaGca | null {
  const id = txt(n?.id);
  if (!id) return null;
  const s = n.situacao === null || n.situacao === undefined || n.situacao === "" ? NaN : Number(n.situacao); const sit = Number.isFinite(s) ? s : null;
  return {
    id, numero: txt(n.numero), serie: txt(n.serie), tipo: txt(n.tipo), situacao: sit, situacaoNome: sit !== null ? SITUACOES_NOTA[sit] || `Situação ${sit}` : "—",
    dataEmissao: txt(n.dataEmissao), valor: num(n.valor), chaveAcesso: txt(n.chaveAcesso),
    canal: txt(n.ecommerce?.canalVenda) || txt(n.ecommerce?.nome), pedidoEcommerce: txt(n.ecommerce?.numeroPedidoEcommerce), pedidoCanal: txt(n.ecommerce?.numeroPedidoCanalVenda),
    origemTipo: txt(n.origem?.tipo), origemId: txt(n.origem?.id),
  };
}

/** Resposta de GET /estoque/{id} -> colunas de estoque. Aceita número ou texto; o que não vier fica nulo. */
export function linhaDoEstoque(e: any) {
  return { estoque_saldo: num(e?.saldo), estoque_reservado: num(e?.reservado), estoque_em: new Date().toISOString() };
}
