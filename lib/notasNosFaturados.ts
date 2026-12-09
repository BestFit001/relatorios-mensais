// As notas fiscais da GCA (lidas do Tiny pela API v3) valem como "faturados" dos pedidos da GCA: o dashboard e o upload de vendas só enxergam pedido faturado,
// e a planilha de NF-e que a Best Fit sobe não traz as notas da GCA. Só lógica (sem rede), para poder testar.
export const ORIGEM_NOTA_GCA = "gca_nota";
/** Notas da Best Fit (API do Tiny) valem como faturados dos pedidos da Best Fit: o upload da planilha de NF-e vira só contingência. */
export const ORIGEM_NOTA_BEST = "best_nota";
/** Origem gravada em faturados.origem para cada conta do Tiny. */
export const ORIGEM_POR_CONTA: Record<"gca" | "best", string> = { gca: ORIGEM_NOTA_GCA, best: ORIGEM_NOTA_BEST };
/** Situações da nota que contam como faturada: emitida, autorizada, emitida com Danfe e registrada (as mesmas "Autorizadas / emitidas" do Mapa GCA). */
export const SITUACOES_FATURADAS = [2, 6, 7, 8];

const MESES: Record<string, string> = { "01": "janeiro", "02": "fevereiro", "03": "março", "04": "abril", "05": "maio", "06": "junho", "07": "julho", "08": "agosto", "09": "setembro", "10": "outubro", "11": "novembro", "12": "dezembro" };

/** Mesmo formato de id_pedido que o upload grava em faturados. */
export const idPedidoFaturado = (v: any): string =>
  String(v ?? "").trim().replace(/\.0$/, "").replace(/^['"]/, "").replace(/['"]$/, "").replace(/\s+/g, "").toUpperCase();

export interface RegFaturado { id_pedido: string; data_faturamento: string; mes_referencia: string }
export interface NotaParaFaturado { tipo?: string | null; situacao?: number | null; data_emissao?: string | null; pedido_ecommerce?: string | null }
export interface FaturadoExistente { id: number; id_pedido: string; data_faturamento: string | null; mes_referencia: string | null; origem?: string | null }

/** Um registro por pedido (a nota mais antiga vale, como no upload). Fora: nota que não é de saída, não autorizada, sem pedido do e-commerce ou sem data. */
export function faturadosDasNotas(notas: NotaParaFaturado[]): Map<string, RegFaturado> {
  const out = new Map<string, RegFaturado>();
  for (const n of notas || []) {
    const tipo = String(n.tipo ?? "").trim().toUpperCase();
    if (tipo && tipo !== "S") continue;
    if (n.situacao === null || n.situacao === undefined || !SITUACOES_FATURADAS.includes(Number(n.situacao))) continue;
    const id = idPedidoFaturado(n.pedido_ecommerce);
    const data = String(n.data_emissao ?? "").slice(0, 10);
    const mes = /^\d{4}-\d{2}-\d{2}$/.test(data) ? MESES[data.slice(5, 7)] : undefined;
    if (!id || !mes) continue;
    const ant = out.get(id);
    if (ant && ant.data_faturamento <= data) continue;
    out.set(id, { id_pedido: id, data_faturamento: data, mes_referencia: `${mes} de ${data.slice(0, 4)}` });
  }
  return out;
}

/**
 * O que mudar em `faturados` para refletir as notas de UMA conta (`origem`): apaga as linhas dessa origem que não valem mais (nota cancelada ou sumida) e as
 * linhas de outra origem (planilha) com o mesmo pedido, e insere o que falta. Linha que já está certa não é tocada.
 * `soberanas`: origens que mandam mais (a nota da GCA vale mais que a da Best Fit para o mesmo pedido): pedido que já tem linha delas fica como está.
 */
export function planejarFaturados(desejados: Map<string, RegFaturado>, existentes: FaturadoExistente[], origem: string = ORIGEM_NOTA_GCA, soberanas: string[] = []): { apagar: number[]; inserir: RegFaturado[] } {
  const porPedido = new Map<string, FaturadoExistente[]>();
  for (const e of existentes) { const k = idPedidoFaturado(e.id_pedido); porPedido.set(k, [...(porPedido.get(k) || []), e]); }
  const apagar: number[] = [], inserir: RegFaturado[] = [];
  const cedidos = new Set<string>();
  for (const [id, d] of desejados) {
    const linhas = porPedido.get(id) || [];
    if (linhas.some((l) => l.origem && soberanas.includes(l.origem))) {      // outra conta já faturou este pedido: a nota dela vale, a desta não entra
      cedidos.add(id);
      for (const l of linhas) if (l.origem === origem) apagar.push(l.id);
      continue;
    }
    const certa = linhas.find((l) => l.origem === origem && String(l.data_faturamento ?? "").slice(0, 10) === d.data_faturamento && l.mes_referencia === d.mes_referencia);
    for (const l of linhas) if (l !== certa) apagar.push(l.id);
    if (!certa) inserir.push(d);
  }
  for (const e of existentes) if (e.origem === origem && !desejados.has(idPedidoFaturado(e.id_pedido))) apagar.push(e.id);
  return { apagar: Array.from(new Set(apagar)), inserir };
}
