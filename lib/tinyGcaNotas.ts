// Leitura das notas fiscais de uma conta do Tiny (API v3: GCA ou Best Fit) e gravação na tabela de notas dela (gca_notas / best_notas). SÓ SERVIDOR.
// A leitura é sempre de UM mês (o atual, por padrão): notas de meses anteriores ficam como já foram guardadas.
import { supabaseServidor } from "./concorrentes/servidor";
import { linhaDaNota, SITUACOES_NOTA, type NotaGca } from "./tinyGca";
import { chamarV3, repositorioDa } from "./tinyV3";
import { CONTAS, mesAtual, periodoDoMes, type ContaTiny } from "./contasTiny";
import { faturadosDasNotas, ORIGEM_NOTA_GCA, ORIGEM_POR_CONTA, planejarFaturados, type FaturadoExistente } from "./notasNosFaturados";

export const POR_PAGINA_NOTAS = 100;
export type ResultadoPagina = { ok: true; lidos: number; total: number; proximo: number | null } | { ok: false; motivo: string; mensagem?: string; esperarS?: number };

const paraLinha = (n: NotaGca) => ({
  id: n.id, numero: n.numero, serie: n.serie, tipo: n.tipo, situacao: n.situacao, data_emissao: n.dataEmissao, valor: n.valor, chave_acesso: n.chaveAcesso,
  canal: n.canal, pedido_ecommerce: n.pedidoEcommerce, pedido_canal: n.pedidoCanal, origem_tipo: n.origemTipo, origem_id: n.origemId, atualizado_em: new Date().toISOString(),
});
export const daLinha = (r: any): NotaGca => ({
  id: r.id, numero: r.numero, serie: r.serie, tipo: r.tipo, situacao: r.situacao, situacaoNome: r.situacao !== null && r.situacao !== undefined ? SITUACOES_NOTA[r.situacao] || `Situação ${r.situacao}` : "—",
  dataEmissao: r.data_emissao, valor: r.valor === null ? null : Number(r.valor), chaveAcesso: r.chave_acesso, canal: r.canal, pedidoEcommerce: r.pedido_ecommerce, pedidoCanal: r.pedido_canal, origemTipo: r.origem_tipo, origemId: r.origem_id,
});

/** Data (AAAA-MM-DD) de N dias atrás, no horário de Brasília. */
export const diasAtras = (n: number) => new Date(Date.now() - n * 864e5 - 3 * 36e5).toISOString().slice(0, 10);

const proximoMes = (ano: number, mes: number) => (mes === 12 ? { ano: ano + 1, mes: 1 } : { ano, mes: mes + 1 });
const inicioDoMes = (ano: number, mes: number) => periodoDoMes(ano, mes).inicio;

/** Lê UMA página de GET /notas do mês atual (ou do mês informado) e grava/atualiza no banco. Só entram notas emitidas dentro do mês. */
export async function sincronizarPaginaNotas(offset: number, conta: ContaTiny = "gca", periodo: { ano: number; mes: number } = mesAtual()): Promise<ResultadoPagina> {
  const { inicio, fim } = periodoDoMes(periodo.ano, periodo.mes);
  const consulta: Record<string, string | number> = { limit: POR_PAGINA_NOTAS, offset, dataInicial: inicio, dataFinal: fim };
  const r = await chamarV3("/notas", consulta, repositorioDa(conta));
  if (!r.ok) return { ok: false, motivo: r.motivo, mensagem: r.mensagem, esperarS: r.esperarS };
  const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
  const linhas = itens.map(linhaDaNota).filter((n): n is NotaGca => !!n && n.dataEmissao.slice(0, 10) >= inicio && n.dataEmissao.slice(0, 10) <= fim).map(paraLinha);
  if (linhas.length) {
    const { error } = await supabaseServidor().from(CONTAS[conta].tabelas.notas).upsert(linhas, { onConflict: "id" });
    if (error) return { ok: false, motivo: "gravar", mensagem: error.message };
  }
  const total = Number(r.json?.paginacao?.total) || itens.length;
  return { ok: true, lidos: linhas.length, total, proximo: itens.length === POR_PAGINA_NOTAS && offset + itens.length < total ? offset + itens.length : null };
}

export interface NotasDoMes { notas: NotaGca[]; ultima: string | null; ano: number; mes: number; meses: string[] }

/** Notas guardadas de um mês (o atual, se não vier outro) + a lista de meses (AAAA-MM) que têm notas guardadas, do mais novo ao mais antigo. */
export async function notasSalvas(conta: ContaTiny = "gca", ano?: number, mes?: number): Promise<NotasDoMes> {
  const sb = supabaseServidor(); const tabela = CONTAS[conta].tabelas.notas;
  const hoje = mesAtual(); const a = ano ?? hoje.ano, m = mes ?? hoje.mes;
  const prox = proximoMes(a, m);
  const todas: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select("*").gte("data_emissao", inicioDoMes(a, m)).lt("data_emissao", inicioDoMes(prox.ano, prox.mes)).order("id").range(de, de + 999);
    if (error) throw new Error("Não consegui ler as notas salvas: " + error.message);
    todas.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  const meses = new Set<string>([`${hoje.ano}-${String(hoje.mes).padStart(2, "0")}`]);
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select("data_emissao").order("id").range(de, de + 999);
    if (error) throw new Error("Não consegui ler as notas salvas: " + error.message);
    (data || []).forEach((r: any) => { const k = String(r.data_emissao || "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) meses.add(k); });
    if (!data || data.length < 1000) break;
  }
  const notas = todas.map(daLinha).sort((x, y) => (y.dataEmissao || "").localeCompare(x.dataEmissao) || Number(y.numero) - Number(x.numero));
  return { notas, ultima: todas.reduce((mx: string | null, r) => (!mx || r.atualizado_em > mx ? r.atualizado_em : mx), null), ano: a, mes: m, meses: Array.from(meses).sort().reverse() };
}

/** Passa as notas guardadas de uma conta (gca_notas / best_notas) para a tabela faturados, para o dashboard e o upload de vendas enxergarem os pedidos faturados. Pode rodar quantas vezes quiser. */
export async function refletirNotasNosFaturados(conta: ContaTiny = "gca"): Promise<{ notas: number; inseridos: number; removidos: number }> {
  const sb = supabaseServidor();
  const origem = ORIGEM_POR_CONTA[conta];
  const notas: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(CONTAS[conta].tabelas.notas).select("tipo,situacao,data_emissao,pedido_ecommerce").order("id").range(de, de + 999);
    if (error) throw new Error("Não consegui ler as notas salvas: " + error.message);
    notas.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  const desejados = faturadosDasNotas(notas);
  const colunas = "id,id_pedido,data_faturamento,mes_referencia,origem";
  const existentes = new Map<number, FaturadoExistente>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from("faturados").select(colunas).eq("origem", origem).order("id").range(de, de + 999);
    if (error) throw new Error("Não consegui ler os faturados: " + error.message);
    (data || []).forEach((r: any) => existentes.set(r.id, r)); if (!data || data.length < 1000) break;
  }
  const ids = Array.from(desejados.keys());
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("faturados").select(colunas).in("id_pedido", ids.slice(i, i + 100));
    if (error) throw new Error("Não consegui ler os faturados: " + error.message);
    (data || []).forEach((r: any) => existentes.set(r.id, r));
  }
  const { apagar, inserir } = planejarFaturados(desejados, Array.from(existentes.values()), origem, conta === "best" ? [ORIGEM_NOTA_GCA] : []);
  for (let i = 0; i < apagar.length; i += 100) {
    const { error } = await sb.from("faturados").delete().in("id", apagar.slice(i, i + 100));
    if (error) throw new Error("Não consegui atualizar os faturados: " + error.message);
  }
  for (let i = 0; i < inserir.length; i += 500) {
    const { error } = await sb.from("faturados").insert(inserir.slice(i, i + 500).map((r) => ({ ...r, origem })));
    if (error) throw new Error("Não consegui gravar os faturados: " + error.message);
  }
  return { notas: desejados.size, inseridos: inserir.length, removidos: apagar.length };
}
