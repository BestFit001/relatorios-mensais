// Quadro de Informações gerenciais (somente servidor): carrega os dados, calcula (lib/quadro.ts) e guarda o resultado do DIA, para que
// a tela, o robô e o agendador leiam o mesmo número sem recalcular. Sem migração: tudo em config_regras_tiny (campo/coluna), como os Afiliados.
//  - quadro_config: quem o robô avisa e os limites (estoque acabando, parado...)
//  - quadro_snapshot: o Quadro calculado (1 por dia; "Atualizar agora" e o agendador refazem)
import { supabase } from "./supabase";
import { buscarTudo } from "./buscarTudo";
import { gravarChave, lerChave, paraJson } from "./adsImportDb";
import { carregarCanaisAfiliados, carregarVendasAfiliados } from "./afiliadosDb";
import { TABELAS_RESUMO } from "./resumoCanais";
import { agoraSP } from "./tarefas";
import { calcularQuadro, limparConfigQuadro, type ConfigQuadro, type Quadro, type VendaAfiliadoSku } from "./quadro";

export const CAMPO_QUADRO_CONFIG = "quadro_config";
export const CAMPO_QUADRO_SNAPSHOT = "quadro_snapshot";

export async function lerConfigQuadro(): Promise<ConfigQuadro> {
  return limparConfigQuadro(paraJson(await lerChave(supabase, CAMPO_QUADRO_CONFIG)));
}
export async function salvarConfigQuadro(bruta: any): Promise<{ config: ConfigQuadro; erro: string | null }> {
  const config = limparConfigQuadro(bruta);
  const erro = await gravarChave(supabase, CAMPO_QUADRO_CONFIG, JSON.stringify(config));
  return { config, erro: erro ? "Não consegui salvar a configuração do Quadro." : null };
}

/** Vendas de afiliados do mês, por SKU, somando os canais de afiliados (só o que tem afiliado de fato; "sem afiliado" fica de fora). */
async function afiliadosDoMes(mesAAAAMM: string): Promise<VendaAfiliadoSku[]> {
  try {
    const { data } = await supabase.from("config_regras_canais").select("canal").order("id");
    const todos = (data || []).map((c: any) => String(c.canal));
    const canais = await carregarCanaisAfiliados(supabase, todos);
    const mm = `${mesAAAAMM.slice(5, 7)}/${mesAAAAMM.slice(0, 4)}`;
    const lista: VendaAfiliadoSku[] = [];
    for (const canal of canais) {
      const d = await carregarVendasAfiliados(supabase, canal, mm).catch(() => null);
      for (const g of d?.grupos || []) {
        if (!String(g.a || "").trim()) continue;
        for (const p of g.pr || []) lista.push({ sku: p.s, unidades: p.u, receita: p.r });
      }
    }
    return lista;
  } catch { return []; }
}

export async function calcularQuadroAgora(agora = new Date()): Promise<Quadro> {
  const config = await lerConfigQuadro();
  const nomes = [...TABELAS_RESUMO];
  const [pares, estoque, afil] = await Promise.all([
    Promise.all(nomes.map(async (t) => [t, await buscarTudo(t, "*").catch(() => [] as any[])] as const)),
    buscarTudo("best_produtos", "sku,nome,estoque_saldo,estoque_em,situacao,tipo_variacao").catch(() => [] as any[]),
    afiliadosDoMes(agoraSP(agora).data.slice(0, 7)),
  ]);
  const db: Record<string, any[]> = {}; pares.forEach(([t, l]) => { db[t] = l; });
  return calcularQuadro(db, estoque, afil, config, agora);
}

let calculando: Promise<Quadro> | null = null;
export interface ResultadoQuadro { quadro: Quadro; /** false = o cálculo funcionou, mas não consegui guardar (o próximo acesso recalcula) */ guardado: boolean; novo: boolean }

/** O Quadro de hoje: o guardado, se for do dia; senão calcula e guarda. `forcar` recalcula sempre. */
export async function obterQuadro(opcoes: { forcar?: boolean; agora?: Date } = {}): Promise<ResultadoQuadro> {
  const agora = opcoes.agora ?? new Date();
  const hoje = agoraSP(agora).data;
  if (!opcoes.forcar) {
    const salvo = paraJson(await lerChave(supabase, CAMPO_QUADRO_SNAPSHOT));
    if (salvo && salvo.dia === hoje && Array.isArray(salvo.itens) && salvo.resumo) return { quadro: salvo as Quadro, guardado: true, novo: false };
  }
  if (!calculando) calculando = calcularQuadroAgora(agora).finally(() => { calculando = null; });
  const quadro = await calculando;
  const erro = await gravarChave(supabase, CAMPO_QUADRO_SNAPSHOT, JSON.stringify(quadro));
  return { quadro, guardado: !erro, novo: true };
}
