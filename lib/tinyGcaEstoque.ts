// Estoque dos produtos da GCA (API v3: GET /estoque/{idProduto}, um produto por chamada). SÓ SERVIDOR.
// Cada produto guarda o saldo físico, o reservado e a hora da leitura; os mais antigos (ou nunca lidos) são lidos primeiro.
// Produtos "pai" (tipoVariacao P) não têm estoque próprio: o saldo está nas variações, então não são consultados.
import { supabaseServidor } from "./concorrentes/servidor";
import { linhaDoEstoque } from "./tinyGca";
import { chamarV3, repositorioDa } from "./tinyV3";
import { CONTAS, type ContaTiny } from "./contasTiny";

const LOTE = 10;
const ESPACO_MS = 2100;   // limite do plano: 30 leituras por minuto
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export type ResultadoEstoque = { ok: true; feitos: number; restantes: number; antesDe: string } | { ok: false; motivo: string; mensagem?: string; esperarS?: number; feitos: number };

const pendentes = (antesDe: string, conta: ContaTiny) => supabaseServidor().from(CONTAS[conta].tabelas.produtos)
  .select("id", { count: "exact" }).or("tipo_variacao.is.null,tipo_variacao.neq.P").or(`estoque_em.is.null,estoque_em.lt.${antesDe}`);

/** Lê o estoque dos produtos ainda não lidos desde `antesDe`, até acabar o tempo (`orcamentoMs`). */
export async function atualizarEstoques(orcamentoMs: number, antesDeInformado?: string, conta: ContaTiny = "gca"): Promise<ResultadoEstoque> {
  const tabela = CONTAS[conta].tabelas.produtos; const repo = repositorioDa(conta);
  const inicio = Date.now(); const antesDe = antesDeInformado || new Date().toISOString(); const sb = supabaseServidor(); let feitos = 0;
  while (Date.now() - inicio < orcamentoMs) {
    const { data, error } = await sb.from(tabela).select("id").or("tipo_variacao.is.null,tipo_variacao.neq.P").or(`estoque_em.is.null,estoque_em.lt.${antesDe}`).order("estoque_em", { ascending: true, nullsFirst: true }).limit(LOTE);
    if (error) return { ok: false, motivo: "banco", mensagem: error.message, feitos };
    if (!data?.length) break;
    for (const { id } of data as any[]) {
      if (Date.now() - inicio >= orcamentoMs) break;
      const r = await chamarV3(`/estoque/${id}`, {}, repo);
      await pausa(ESPACO_MS);
      if (!r.ok && r.status === 404) { await sb.from(tabela).update({ estoque_saldo: null, estoque_reservado: null, estoque_em: new Date().toISOString() }).eq("id", id); feitos++; continue; }   // produto sem estoque cadastrado
      if (!r.ok) return { ok: false, motivo: r.motivo, mensagem: r.mensagem, esperarS: r.esperarS, feitos };
      const { error: e2 } = await sb.from(tabela).update(linhaDoEstoque(r.json)).eq("id", id);
      if (e2) return { ok: false, motivo: "banco", mensagem: e2.message, feitos };
      feitos++;
    }
  }
  const { count } = await pendentes(antesDe, conta).limit(1);
  return { ok: true, feitos, restantes: count ?? 0, antesDe };
}
