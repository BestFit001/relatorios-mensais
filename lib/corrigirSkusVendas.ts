// "Procurar e corrigir" das Vendas Pendentes de SKU: decide qual SKU do Tiny vai para cada linha de venda pendente de um pedido. Só lógica (sem rede), para poder testar.
// Regra de segurança: o SKU só é gravado quando dá para ter certeza de qual item é qual; pedido com vários itens que não fecham a conta fica para o analista.

export interface LinhaPendente { id: number; sku?: any; semSku: boolean; foraBase: boolean }
export interface ItemDoTiny { codigo: string }
export interface Atribuicao { id: number; sku: string }
export interface PlanoDoPedido { atribuicoes: Atribuicao[]; motivo?: "sem_itens" | "ambiguo" | "fora_da_base" | "ja_certo"; foraDaBase: number }

/**
 * @param pendentes linhas do pedido que estão sem SKU ou com SKU fora da base
 * @param skusJaNoPedido SKUs (normalizados) das outras linhas do mesmo pedido, que já estão certas
 * @param itens itens do pedido no Tiny (nota ou pedido de venda)
 * @param normalizar o mesmo normalizador de SKU do upload (sem "-F"/"-FBA", só letras e números, minúsculas)
 * @param base SKUs (normalizados) da tabela de custos
 */
export function planejarPedido(pendentes: LinhaPendente[], skusJaNoPedido: string[], itens: ItemDoTiny[], normalizar: (v: any) => string, base: Set<string>): PlanoDoPedido {
  const ordenadas = pendentes.slice().sort((a, b) => Number(a.id) - Number(b.id));
  const todos: string[] = [];
  for (const i of itens) { const s = normalizar(i.codigo); if (s && s !== "semsku" && !todos.includes(s)) todos.push(s); }
  if (!todos.length) return { atribuicoes: [], motivo: "sem_itens", foraDaBase: 0 };
  const jaTem = new Set(skusJaNoPedido);
  const sobram = todos.filter((s) => !jaTem.has(s));
  const skus = sobram.length ? sobram : todos;
  let escolhidos: (string | undefined)[];
  if (skus.length === 1) escolhidos = ordenadas.map(() => skus[0]);
  else if (skus.length === ordenadas.length) escolhidos = skus;
  else return { atribuicoes: [], motivo: "ambiguo", foraDaBase: 0 };

  const atribuicoes: Atribuicao[] = []; let foraDaBase = 0; let barradasPorBase = 0, jaCertas = 0;
  ordenadas.forEach((l, i) => {
    const sku = escolhidos[i]; if (!sku) return;
    if (l.foraBase && normalizar(l.sku) === sku) { jaCertas++; return; }                 // já é o SKU do Tiny
    if (l.foraBase && !base.has(sku)) { barradasPorBase++; return; }                    // só troca um SKU de canal por um que a base conhece
    if (!base.has(sku)) foraDaBase++;
    atribuicoes.push({ id: l.id, sku });
  });
  if (!atribuicoes.length) return { atribuicoes, motivo: barradasPorBase ? "fora_da_base" : jaCertas ? "ja_certo" : undefined, foraDaBase: 0 };
  return { atribuicoes, foraDaBase };
}
