// Leitura das notas fiscais da GCA (API v3) e gravação na tabela gca_notas. SÓ SERVIDOR.
import { supabaseServidor } from "./concorrentes/servidor";
import { linhaDaNota, SITUACOES_NOTA, type NotaGca } from "./tinyGca";
import { chamarV3 } from "./tinyV3";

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

/** Lê UMA página de GET /notas (a partir de `desde`, se informado) e grava/atualiza no banco. */
export async function sincronizarPaginaNotas(offset: number, desde?: string): Promise<ResultadoPagina> {
  const consulta: Record<string, string | number> = { limit: POR_PAGINA_NOTAS, offset };
  if (desde) consulta.dataInicial = desde;
  const r = await chamarV3("/notas", consulta);
  if (!r.ok) return { ok: false, motivo: r.motivo, mensagem: r.mensagem, esperarS: r.esperarS };
  const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
  const linhas = itens.map(linhaDaNota).filter(Boolean).map((n) => paraLinha(n!));
  if (linhas.length) {
    const { error } = await supabaseServidor().from("gca_notas").upsert(linhas, { onConflict: "id" });
    if (error) return { ok: false, motivo: "gravar", mensagem: error.message };
  }
  const total = Number(r.json?.paginacao?.total) || itens.length;
  return { ok: true, lidos: linhas.length, total, proximo: itens.length === POR_PAGINA_NOTAS && offset + itens.length < total ? offset + itens.length : null };
}

export async function notasSalvas(): Promise<{ notas: NotaGca[]; ultima: string | null }> {
  const sb = supabaseServidor(); const todas: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from("gca_notas").select("*").order("id").range(de, de + 999);
    if (error) throw new Error("Não consegui ler as notas salvas: " + error.message);
    todas.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  const notas = todas.map(daLinha).sort((a, b) => (b.dataEmissao || "").localeCompare(a.dataEmissao) || Number(b.numero) - Number(a.numero));
  return { notas, ultima: todas.reduce((m: string | null, r) => (!m || r.atualizado_em > m ? r.atualizado_em : m), null) };
}
