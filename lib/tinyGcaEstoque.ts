// Estoque dos produtos de uma conta do Tiny. SÓ SERVIDOR.
// Caminho rápido: GET /estoque (lista paginada, 100 produtos por chamada). Fica ~40 chamadas para o catálogo todo, em vez de uma por produto.
// Reserva: GET /estoque/{idProduto} (um produto por chamada) para o que a lista não trouxe, ou se a lista não responder como esperado.
// Cada produto guarda o saldo físico, o reservado e a hora da leitura; os mais antigos (ou nunca lidos) são lidos primeiro.
// Produtos "pai" (tipoVariacao P) não têm estoque próprio: o saldo está nas variações, então não são consultados.
import { supabaseServidor } from "./concorrentes/servidor";
import { linhaDoEstoque } from "./tinyGca";
import { chamarV3, repositorioDa } from "./tinyV3";
import { CONTAS, type ContaTiny } from "./contasTiny";
import { normalizarSkuEstoque } from "./cobertura";

const LOTE = 10;
const ESPACO_MS = 2100;   // limite do plano: 30 leituras por minuto
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** A função do servidor morre em 60 s (erro 504). Uma chamada lenta ao Tiny não pode passar de "orçamento + 10 s": o tempo de espera dela encolhe junto. */
const prazoDaChamada = (inicio: number, orcamentoMs: number) => Math.max(5000, Math.min(25000, inicio + orcamentoMs + 10000 - Date.now()));
export type ResultadoEstoque = { ok: true; feitos: number; restantes: number; antesDe: string; espelhados?: number } | { ok: false; motivo: string; mensagem?: string; esperarS?: number; feitos: number };

const POR_PAGINA_LOTE = 100;
const chaveLote = (conta: ContaTiny) => `estoque_lote_${conta}`;
type EstadoLote = { antesDe: string; offset: number; fim: boolean; indisponivel?: boolean };

const pendentes = (antesDe: string, conta: ContaTiny) => supabaseServidor().from(CONTAS[conta].tabelas.produtos)
  .select("id", { count: "exact" }).or("tipo_variacao.is.null,tipo_variacao.neq.P").or(`estoque_em.is.null,estoque_em.lt.${antesDe}`);

async function lerEstadoLote(conta: ContaTiny, antesDe: string): Promise<EstadoLote> {
  try {
    const { data } = await supabaseServidor().from("config_regras_tiny").select("coluna").eq("campo", chaveLote(conta)).maybeSingle();
    const e = data?.coluna ? JSON.parse(data.coluna) : null;
    if (e && e.antesDe === antesDe && Number.isFinite(e.offset)) return e;   // a mesma rodada: continua de onde parou
  } catch { /* começa do zero */ }
  return { antesDe, offset: 0, fim: false };
}
const guardarEstadoLote = async (conta: ContaTiny, e: EstadoLote) => { try { await supabaseServidor().from("config_regras_tiny").upsert({ campo: chaveLote(conta), coluna: JSON.stringify(e) }, { onConflict: "campo" }); } catch { /* sem estado, só recomeça a lista */ } };

type ResultadoLote = { ok: true; lidos: number; fim: boolean } | { ok: false; motivo: string; mensagem?: string; esperarS?: number; lidos: number };

/** Lê a lista de estoque (100 por chamada) a partir do ponto em que a rodada parou e grava só os produtos ainda pendentes. */
async function lerEmLote(conta: ContaTiny, antesDe: string, inicio: number, orcamentoMs: number): Promise<ResultadoLote> {
  const tabela = CONTAS[conta].tabelas.produtos; const repo = repositorioDa(conta); const sb = supabaseServidor();
  const estado = await lerEstadoLote(conta, antesDe);
  if (estado.fim) return { ok: true, lidos: 0, fim: true };
  let lidos = 0;
  while (Date.now() - inicio < orcamentoMs) {
    const r = await chamarV3("/estoque", { limit: POR_PAGINA_LOTE, offset: estado.offset }, repo, { timeoutMs: prazoDaChamada(inicio, orcamentoMs) });
    await pausa(ESPACO_MS);
    if (!r.ok) {
      if (r.motivo === "limite" || r.motivo === "nao_conectado" || r.motivo === "venceu" || r.motivo === "sem_acesso") return { ok: false, motivo: r.motivo, mensagem: r.mensagem, esperarS: r.esperarS, lidos };
      await guardarEstadoLote(conta, { ...estado, fim: true, indisponivel: true });   // a lista não existe/não aceita: usa um produto por chamada
      return { ok: true, lidos, fim: true };
    }
    const itens: any[] | null = Array.isArray(r.json?.itens) ? r.json.itens : Array.isArray(r.json) ? r.json : null;
    const idDe = (i: any) => Number(i?.id ?? i?.idProduto);
    if (!itens || (itens.length && !itens.some((i) => Number.isFinite(idDe(i))))) {   // formato diferente do esperado: não arrisca gravar errado
      await guardarEstadoLote(conta, { ...estado, fim: true, indisponivel: true });
      return { ok: true, lidos, fim: true };
    }
    const porId = new Map<number, any>(); itens.forEach((i) => { if (Number.isFinite(idDe(i))) porId.set(idDe(i), i); });
    if (porId.size) {
      const { data: alvo, error } = await sb.from(tabela).select("id").in("id", Array.from(porId.keys())).or("tipo_variacao.is.null,tipo_variacao.neq.P").or(`estoque_em.is.null,estoque_em.lt.${antesDe}`);
      if (error) return { ok: false, motivo: "banco", mensagem: error.message, lidos };
      const ids = (alvo as any[] || []).map((x) => Number(x.id));
      for (let k = 0; k < ids.length; k += 25) {
        const res = await Promise.all(ids.slice(k, k + 25).map((id) => sb.from(tabela).update(linhaDoEstoque(porId.get(id))).eq("id", id)));
        const falha = res.find((x) => x.error); if (falha?.error) return { ok: false, motivo: "banco", mensagem: falha.error.message, lidos };
      }
    }
    lidos += itens.length; estado.offset += itens.length;
    const total = Number(r.json?.paginacao?.total) || 0;
    estado.fim = itens.length < POR_PAGINA_LOTE || (total > 0 && estado.offset >= total);
    await guardarEstadoLote(conta, estado);
    if (estado.fim) return { ok: true, lidos, fim: true };
  }
  return { ok: true, lidos, fim: false };
}

/** Linhas (sku, saldo, reservado) -> uma por SKU normalizado, somando repetidos (como a planilha de estoque). */
export function agruparParaBase(linhas: { sku: any; estoque_saldo: any; estoque_reservado?: any }[]): { sku: string; estoque: number; estoque_reservado: number }[] {
  const m = new Map<string, { estoque: number; estoque_reservado: number }>();
  for (const l of linhas) {
    const sku = normalizarSkuEstoque(l.sku);
    if (!sku || sku === "semsku" || sku.length > 40) continue;
    const a = m.get(sku) || { estoque: 0, estoque_reservado: 0 };
    a.estoque += Number(l.estoque_saldo) || 0;   // produto sem estoque cadastrado no Tiny (saldo vazio) = 0
    a.estoque_reservado += Number(l.estoque_reservado) || 0;
    m.set(sku, a);
  }
  return Array.from(m, ([sku, v]) => ({ sku, ...v }));
}

/**
 * O estoque da Best Fit é o físico de verdade e alimenta tudo que usa a base de cadastrados (cadastros_base_tiny): Mapa de Cadastros, Curva ABC,
 * Fulfillment, Ranking, Acompanhamento, Site, Chat. Aqui só entram produtos ativos e não "pai"; o SKU que já está na base tem o estoque trocado,
 * o que não estava é incluído e nada é apagado. Roda no fim de cada leitura, só com os produtos lidos nela (`desde`).
 */
async function espelharNaBase(conta: ContaTiny, desde: string): Promise<number> {
  if (conta !== "best") return 0;
  try {
    const sb = supabaseServidor(); const lidos: any[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await sb.from(CONTAS[conta].tabelas.produtos).select("sku,estoque_saldo,estoque_reservado").eq("situacao", "A").or("tipo_variacao.is.null,tipo_variacao.neq.P").gte("estoque_em", desde).order("id").range(de, de + 999);
      if (error) return 0;
      lidos.push(...(data as any[] || []));
      if ((data?.length ?? 0) < 1000) break;
    }
    const agora = new Date().toISOString(); const linhas = agruparParaBase(lidos).map((l) => ({ ...l, atualizado_em: agora }));
    for (let i = 0; i < linhas.length; i += 500) {
      const { error } = await sb.from("cadastros_base_tiny").upsert(linhas.slice(i, i + 500), { onConflict: "sku" });
      if (error) return i;
    }
    return linhas.length;
  } catch { return 0; }
}

/** Lê o estoque dos produtos ainda não lidos desde `antesDe` e, na Best Fit, já espelha o resultado na base de cadastrados. */
export async function atualizarEstoques(orcamentoMs: number, antesDeInformado?: string, conta: ContaTiny = "gca"): Promise<ResultadoEstoque> {
  const desde = new Date().toISOString();
  const r = await lerEstoques(orcamentoMs, antesDeInformado, conta);
  const espelhados = await espelharNaBase(conta, desde);
  return r.ok ? { ...r, espelhados } : r;
}

/** Lê o estoque dos produtos ainda não lidos desde `antesDe`, até acabar o tempo (`orcamentoMs`). */
async function lerEstoques(orcamentoMs: number, antesDeInformado?: string, conta: ContaTiny = "gca"): Promise<ResultadoEstoque> {
  const tabela = CONTAS[conta].tabelas.produtos; const repo = repositorioDa(conta);
  const inicio = Date.now(); const antesDe = antesDeInformado || new Date().toISOString(); const sb = supabaseServidor(); let feitos = 0;
  // 1) lista paginada (rápido); 2) o que ela não trouxe, um por chamada
  const lote = await lerEmLote(conta, antesDe, inicio, orcamentoMs);
  if (!lote.ok) return { ok: false, motivo: lote.motivo, mensagem: lote.mensagem, esperarS: lote.esperarS, feitos: lote.lidos };
  feitos += lote.lidos;
  if (!lote.fim) { const { count } = await pendentes(antesDe, conta).limit(1); return { ok: true, feitos, restantes: count ?? 0, antesDe }; }
  while (Date.now() - inicio < orcamentoMs) {
    const { data, error } = await sb.from(tabela).select("id").or("tipo_variacao.is.null,tipo_variacao.neq.P").or(`estoque_em.is.null,estoque_em.lt.${antesDe}`).order("estoque_em", { ascending: true, nullsFirst: true }).limit(LOTE);
    if (error) return { ok: false, motivo: "banco", mensagem: error.message, feitos };
    if (!data?.length) break;
    for (const { id } of data as any[]) {
      if (Date.now() - inicio >= orcamentoMs) break;
      const r = await chamarV3(`/estoque/${id}`, {}, repo, { timeoutMs: prazoDaChamada(inicio, orcamentoMs) });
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
