// Junta os dados dos resumos automáticos do robô (somente servidor): tarefas, vídeos a corrigir, promoções acabando e estoque baixo de cada analista;
// e o resultado da semana por canal para o gestor. As frases ficam em lib/resumoDia.ts.
import { supabase } from "./supabase";
import { addDias, agoraSP, type Conclusao } from "./tarefas";
import { tarefasPendentes } from "./roboTarefas";
import type { Adiamento } from "./tarefasVencidas";
import { faturamentoPeriodo, janelasSemana, produtividadePeriodo, topProdutosPeriodo, type BancoRobo, type EscopoRobo } from "./roboDados";
import {
  DIAS_PROMOCAO, ESTOQUE_MAX_IDADE_H, LIMITE_ESTOQUE_BAIXO, textoDaSemana, textoDoDia, type CanalSemana, type DadosDia, type DadosSemana,
} from "./resumoDia";

const norm = (s: any) => String(s ?? "").trim().toLowerCase();

async function videosPendentes(canais: string[]): Promise<DadosDia["videos"]> {
  try {
    const alvo = new Set(canais.map(norm));
    const { data } = await supabase.from("video_correcoes_canais").select("correcao_id,canal").eq("feito", false);
    const abertas = ((data as any[]) || []).filter((r) => alvo.has(norm(r.canal)));
    if (!abertas.length) return [];
    const ids = Array.from(new Set(abertas.map((r) => r.correcao_id)));
    const { data: cs } = await supabase.from("video_correcoes").select("id,status").in("id", ids);
    const encerradas = new Set(((cs as any[]) || []).filter((c) => norm(c.status) === "concluida").map((c) => String(c.id)));
    const por = new Map<string, number>();
    abertas.filter((r) => !encerradas.has(String(r.correcao_id))).forEach((r) => por.set(r.canal, (por.get(r.canal) || 0) + 1));
    return Array.from(por.entries()).map(([canal, n]) => ({ canal, n })).sort((a, b) => b.n - a.n);
  } catch { return []; }
}

async function promocoesAcabando(canais: string[], hoje: string): Promise<DadosDia["promocoes"]> {
  try {
    const alvo = new Set(canais.map(norm));
    const { data } = await supabase.from("promocoes_validade_ml").select("conta,data_fim,promocao").gte("data_fim", hoje).lte("data_fim", addDias(hoje, DIAS_PROMOCAO));
    const por = new Map<string, { n: number; ate: string }>();
    ((data as any[]) || []).filter((r) => alvo.has(norm(r.conta))).forEach((r) => {
      const x = por.get(r.conta) || { n: 0, ate: String(r.data_fim) };
      x.n++; if (String(r.data_fim) < x.ate) x.ate = String(r.data_fim);
      por.set(r.conta, x);
    });
    return Array.from(por.entries()).map(([canal, v]) => ({ canal, ...v })).sort((a, b) => a.ate.localeCompare(b.ate));
  } catch { return []; }
}

async function estoqueBaixo(db: BancoRobo, escopo: EscopoRobo, hoje: string, agora: Date): Promise<DadosDia["estoque"]> {
  try {
    const top = topProdutosPeriodo(db, escopo, { inicio: addDias(hoje, -29), fim: hoje }, undefined, 25, "unidades").itens.filter((i) => i.unidades >= 3);
    if (!top.length) return [];
    const { data } = await supabase.from("best_produtos").select("sku,estoque_saldo,estoque_reservado,estoque_em").in("sku", top.map((t) => t.sku));
    const porSku = new Map<string, any>(((data as any[]) || []).map((r) => [norm(r.sku), r]));
    const limiteMs = ESTOQUE_MAX_IDADE_H * 3600e3;
    const lista: DadosDia["estoque"] = [];
    for (const t of top) {
      const r = porSku.get(norm(t.sku));
      if (!r || r.estoque_saldo === null || r.estoque_saldo === undefined) continue;                           // sem leitura de estoque: não chuta
      if (!r.estoque_em || agora.getTime() - new Date(r.estoque_em).getTime() > limiteMs) continue;           // leitura velha demais
      const disponivel = Math.max(0, Number(r.estoque_saldo) - Number(r.estoque_reservado || 0));
      if (disponivel <= LIMITE_ESTOQUE_BAIXO) lista.push({ sku: t.sku, produto: t.produto, disponivel, vendidas: t.unidades });
    }
    return lista.sort((a, b) => a.disponivel - b.disponivel || b.vendidas - a.vendidas);
  } catch { return []; }
}

/** O resumo do dia desta pessoa (texto) ou null quando não há nada a avisar. `canais` = os canais dela. */
export async function montarResumoDia(db: BancoRobo, email: string, nome: string, canais: string[], agora: Date = new Date()): Promise<string | null> {
  if (!canais.length) return null;
  const { data: hoje, hora } = agoraSP(agora);
  const escopo: EscopoRobo = { email, canais };
  const pend = tarefasPendentes(db.home_tarefas as any[], email, (db.home_tarefas_conclusoes || []) as Conclusao[], (db.home_tarefas_adiamentos || []) as Adiamento[], agora);
  const [videos, promocoes, estoque] = await Promise.all([videosPendentes(canais), promocoesAcabando(canais, hoje), estoqueBaixo(db, escopo, hoje, agora)]);
  const dados: DadosDia = {
    nome, hora: Number(String(hora).slice(0, 2)) || 0,
    tarefas: {
      atrasadas: pend.filter((t) => t.urgencia === "atrasada").length, hoje: pend.filter((t) => t.urgencia === "hoje").length,
      amanha: pend.filter((t) => t.urgencia === "amanha").length, proximas: pend.filter((t) => t.urgencia === "chegando").length,
      titulos: pend.filter((t) => t.urgencia !== "chegando").map((t) => t.titulo).slice(0, 2),
    },
    videos, promocoes, estoque,
  };
  return textoDoDia(dados);
}

/** O resumo da semana por canal para o gestor (todos os canais). */
export function montarResumoSemana(db: BancoRobo, email: string, nome: string, agora: Date = new Date()): string | null {
  const escopo: EscopoRobo = { email, canais: null };
  const { semana, anterior } = janelasSemana(agora);
  const atual = faturamentoPeriodo(db, escopo, semana), antes = faturamentoPeriodo(db, escopo, anterior);
  const antPor = new Map(antes.canais.map((c) => [norm(c.canal), c.faturamentoBruto]));
  const canais: CanalSemana[] = atual.canais.map((c) => ({ canal: c.canal, faturamento: c.faturamentoBruto, faturamentoAnterior: antPor.get(norm(c.canal)) || 0, margemLiquidaPct: c.margemLiquidaPct, ads: c.investimentoAds }));
  // tarefas: só o total do time (nunca por pessoa)
  const emails = Array.from(new Set(((db.home_tarefas_conclusoes || []) as any[]).map((c) => norm(c.email)).filter(Boolean)));
  let concluidas = 0, noPrazo = 0, recorrentes = 0;
  emails.forEach((e) => { const p = produtividadePeriodo(db, e, semana); concluidas += p.tarefasConcluidas; noPrazo += p.tarefasConcluidasNoPrazo; recorrentes += p.tarefasRecorrentesConcluidas; });
  const dados: DadosSemana = { nome, periodo: semana, canais, time: { concluidas, noPrazo, comPrazo: Math.max(0, concluidas - recorrentes) } };
  return textoDaSemana(dados);
}
