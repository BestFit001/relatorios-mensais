// Banco do robô em memória (somente servidor): lê as tabelas de vendas/tarefas uma vez e reaproveita por 2 minutos.
// Compartilhado pelo assistente (/api/robo) e pelos agentes diários (/api/agentes).
import { buscarTudo } from "./buscarTudo";
import { TABELAS_RESUMO } from "./resumoCanais";
import type { BancoRobo } from "./roboDados";

const TTL_BANCO_MS = 120000;
let cache: { em: number; db: BancoRobo } | null = null;
let carregando: Promise<BancoRobo> | null = null;

export async function carregarBanco(): Promise<BancoRobo> {
  if (cache && Date.now() - cache.em < TTL_BANCO_MS) return cache.db;
  if (carregando) return carregando;
  carregando = (async () => {
    const extras = ["ads_campanhas_lancamentos", "home_tarefas", "home_tarefas_conclusoes", "home_tarefas_adiamentos", "cadastros_feitos"];
    const nomes = [...TABELAS_RESUMO, ...extras];
    const pares = await Promise.all(nomes.map(async (t) => [t, await buscarTudo(t, "*").catch(() => [] as any[])] as const));
    const db: any = {}; pares.forEach(([t, l]) => { db[t] = l; });
    cache = { em: Date.now(), db };
    return db as BancoRobo;
  })().finally(() => { carregando = null; });
  return carregando;
}
