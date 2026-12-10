// Consulta, no Tiny (API v3), as notas fiscais de um pedido do e-commerce pelo número do pedido do canal. SÓ SERVIDOR. Só leitura.
// Serve à Checagem de Cancelados > NF-e em cancelados: não grava nada no banco (nem em notas, nem em faturados).
import { chamarV3, type Repositorio, type RespostaV3 } from "./tinyV3";
import { linhaDaNota } from "./tinyGca";
import { linhasDaNota } from "./tinyEntradas";
import { idPedidoFaturado, SITUACOES_FATURADAS } from "./notasNosFaturados";
import { variantesDoPedido, type NotaTiny } from "./canceladosNfeLogica";

export type ResultadoPedido = { ok: true; notas: NotaTiny[] } | { ok: false; motivo: "nao_conectado" | "venceu" | "sem_acesso" | "limite" | "erro"; mensagem?: string; esperarS?: number };
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const falha = (r: Extract<RespostaV3, { ok: false }>): ResultadoPedido => ({ ok: false, motivo: r.motivo, mensagem: r.mensagem, esperarS: r.esperarS });

/** Itens (SKU = código do produto no Tiny, descrição, quantidade) da nota, da lista ou do detalhe. */
const itensDaNota = (n: any) => linhasDaNota(n).map((l) => ({ codigo: l.codigo, descricao: l.descricao, quantidade: l.quantidade ?? 0 }));

/**
 * Notas do pedido: lista GET /notas?numeroPedidoEcommerce=… (o Magalu é tentado com e sem o "LU-") e, para a nota de saída válida que veio sem itens,
 * lê a nota (GET /notas/{id}) para trazer SKU e quantidade. Só entram notas cujo pedido do e-commerce é mesmo o pedido procurado.
 */
export async function notasDoPedido(numero: string, repo: Repositorio, pausaMs = 250, chamar: typeof chamarV3 = chamarV3): Promise<ResultadoPedido> {
  const alvo = idPedidoFaturado(numero);
  const achadas = new Map<string, { nota: NotaTiny; cru: any }>();
  for (const v of variantesDoPedido(numero)) {
    const r = await chamar("/notas", { numeroPedidoEcommerce: v, limit: 20 }, repo);
    if (!r.ok) return falha(r);
    const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
    for (const n of itens) {
      const l = linhaDaNota(n);
      if (!l) continue;
      const doPedido = [l.pedidoEcommerce, l.pedidoCanal].some((x) => x && variantesDoPedido(x).some((y) => idPedidoFaturado(y) === alvo || idPedidoFaturado(y) === idPedidoFaturado(v)));
      if (!doPedido) continue;
      achadas.set(l.id, { nota: { id: l.id, numero: l.numero, serie: l.serie, tipo: l.tipo, situacao: l.situacao, situacaoNome: l.situacaoNome, dataEmissao: l.dataEmissao.slice(0, 10), valor: l.valor, chaveAcesso: l.chaveAcesso, canal: l.canal, pedidoEcommerce: l.pedidoEcommerce, itens: itensDaNota(n), cliente: String(n?.cliente?.nome ?? "").trim() || undefined }, cru: n });
    }
    if (achadas.size) break;               // achou com este formato do número: não precisa do outro
    await pausa(pausaMs);
  }
  // nota de saída válida sem itens na lista: abre a nota para ler SKU e quantidade
  for (const { nota } of achadas.values()) {
    const saida = !nota.tipo || nota.tipo.toUpperCase() === "S";
    if (!saida || nota.itens.length || nota.situacao === null || !SITUACOES_FATURADAS.includes(nota.situacao)) continue;
    await pausa(pausaMs);
    const d = await chamar(`/notas/${encodeURIComponent(nota.id)}`, {}, repo);
    if (!d.ok) { if (d.motivo === "limite" || d.motivo === "nao_conectado" || d.motivo === "venceu" || d.motivo === "sem_acesso") return falha(d); continue; }
    nota.itens = itensDaNota(d.json);
  }
  return { ok: true, notas: Array.from(achadas.values()).map((x) => x.nota) };
}
