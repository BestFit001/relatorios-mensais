// Saúde do Hub (somente servidor): lê quando cada fonte foi atualizada, guarda o resultado das rotinas automáticas (crons)
// e o monitor de erros. Tudo em tabelas que já existem (config_regras_tiny, chave/valor). Nunca devolve token de ninguém.
import { supabase } from "./supabase";
import { LISTA_CONTAS, CONTAS } from "./contasTiny";
import { configurado, lerConexao, repositorioDa } from "./tinyV3";
import { listarErros } from "./saudeRegistro";
import {
  CHAVE_CRON, CRONS_CONHECIDOS, HORA, classificar, contar, lerRegistroCron, situacaoDoCron, situacaoDoToken, textoIdade,
  type CronSaude, type ErroRegistrado, type ItemSaude, type TokenSaude,
} from "./saudeHub";

// ---------------------------------------------------------------- leitura (tela Saúde do Hub)
async function ultimo(tabela: string, coluna: string, canal?: string): Promise<string | null> {
  try {
    let q = supabase.from(tabela).select(coluna).not(coluna, "is", null).order(coluna, { ascending: false }).limit(1);
    if (canal) q = q.eq("canal", canal);
    const { data, error } = await q;
    if (error) return null;
    const v = (data as any[])?.[0]?.[coluna];
    return v ? String(v) : null;
  } catch { return null; }
}

function item(grupo: string, nome: string, ultima: string | null, esperadoHoras: number, agora: number, detalhe?: string): ItemSaude {
  const situacao = classificar(ultima, esperadoHoras, agora);
  return { id: `${grupo}|${nome}`, grupo, nome, ultima, esperadoHoras, situacao, detalhe: detalhe ?? (situacao === "sem_dado" ? "Ainda sem dados." : textoIdade(ultima, agora)) };
}

export interface SaudeHub { geradoEm: string; fontes: ItemSaude[]; crons: CronSaude[]; tokens: TokenSaude[]; erros: ErroRegistrado[]; contagem: ReturnType<typeof contar> }

let memo: { em: number; dados: SaudeHub } | null = null;

export async function montarSaude(forcar = false): Promise<SaudeHub> {
  if (!forcar && memo && Date.now() - memo.em < 45_000) return memo.dados;
  const agora = Date.now();

  // canais cadastrados nas Regras Gerais
  let canais: string[] = [];
  try {
    const { data } = await supabase.from("config_regras_canais").select("canal");
    canais = Array.from(new Set(((data as any[]) || []).map((r) => String(r.canal || "").trim()).filter(Boolean))).sort();
  } catch { /* sem lista */ }
  let canaisPlp: string[] = [];
  try {
    const { data } = await supabase.from("plp_config_canais").select("canal");
    canaisPlp = Array.from(new Set(((data as any[]) || []).map((r) => String(r.canal || "").trim()).filter(Boolean))).sort();
  } catch { /* sem lista */ }

  const [bestEst, gcaEst, bestNotas, gcaNotas, faturados, anuncios, hist, devol, rep, promo, compras] = await Promise.all([
    ultimo("best_produtos", "estoque_em"), ultimo("gca_produtos", "estoque_em"), ultimo("best_notas", "atualizado_em"), ultimo("gca_notas", "atualizado_em"),
    ultimo("faturados", "created_at"), ultimo("anuncios", "ultima_captura"), ultimo("historico_diario", "capturado_em"),
    ultimo("devolucoes", "created_at"), ultimo("reputacao_registros", "created_at"), ultimo("promocoes_ativas_ml", "created_at"), ultimo("compras_uploads", "created_at"),
  ]);
  const vendas = await Promise.all(canais.map((c) => ultimo("vendas_canais", "created_at", c)));
  const plp = await Promise.all(canaisPlp.map((c) => ultimo("plp_pedidos", "created_at", c)));
  const ads = await Promise.all(canais.map((c) => ultimo("ads_campanhas_lancamentos", "criado_em", c)));

  const fontes: ItemSaude[] = [
    item("Tiny (automático)", "Estoque Best Fit", bestEst, 26, agora),
    item("Tiny (automático)", "Estoque GCA", gcaEst, 26, agora),
    item("Tiny (automático)", "Notas fiscais Best Fit", bestNotas, 26, agora),
    item("Tiny (automático)", "Notas fiscais GCA", gcaNotas, 26, agora),
    item("Tiny (automático)", "Pedidos faturados", faturados, 36, agora),
    item("Concorrentes", "Captura de preços dos anúncios", anuncios, 26, agora),
    item("Concorrentes", "Histórico diário", hist, 26, agora),
    ...canais.map((c, i) => item("Vendas por canal", c, vendas[i], 36, agora)),
    ...canaisPlp.map((c, i) => item("PLPs por canal", c, plp[i], 36, agora)),
    // Adsense é enviado por planilha: só entram os canais que enviaram algo nos últimos 90 dias
    ...canais.map((c, i) => ({ c, u: ads[i] })).filter((x) => { const h = x.u ? (agora - new Date(x.u).getTime()) / HORA : null; return h !== null && h <= 90 * 24; }).map((x) => item("Adsense (planilhas)", x.c, x.u, 35 * 24, agora)),
    item("Envios manuais", "Devoluções", devol, 7 * 24, agora),
    item("Envios manuais", "Reputação", rep, 72, agora),
    item("Envios manuais", "Promoções do Mercado Livre", promo, 35 * 24, agora),
    item("Envios manuais", "Compras", compras, 35 * 24, agora),
  ];

  // rotinas automáticas
  const campos = CRONS_CONHECIDOS.map((c) => CHAVE_CRON(c.id));
  const regs = new Map<string, string>();
  try {
    const { data } = await supabase.from("config_regras_tiny").select("campo,coluna").in("campo", campos);
    for (const r of (data as any[]) || []) regs.set(String(r.campo), String(r.coluna));
  } catch { /* sem registros ainda */ }
  const crons: CronSaude[] = CRONS_CONHECIDOS.map((c) => {
    const r = lerRegistroCron(regs.get(CHAVE_CRON(c.id)) ?? null);
    const s = situacaoDoCron(r, c.esperadoHoras, agora);
    return { id: `cron|${c.id}`, grupo: "Rotinas automáticas", nome: c.nome, ultima: r?.em ?? null, esperadoHoras: c.esperadoHoras, situacao: s.situacao, detalhe: s.detalhe, ok: r ? r.ok : null, falhasSeguidas: r?.falhasSeguidas ?? 0 };
  });

  // conexão com o Tiny (só as datas de validade; o token em si nunca sai daqui)
  const tokens: TokenSaude[] = [];
  for (const conta of LISTA_CONTAS) {
    const nome = CONTAS[conta].nome;
    try {
      if (!configurado(conta)) { tokens.push({ conta, nome, situacao: "sem_dado", conectado: false, acessoExp: null, renovacaoExp: null, detalhe: "As chaves do aplicativo do Tiny não estão configuradas." }); continue; }
      const c = await lerConexao(repositorioDa(conta));
      const base = { conectado: !!c, acessoExp: c ? Number(c.acessoExp) || null : null, renovacaoExp: c ? Number(c.renovacaoExp) || null : null };
      tokens.push({ conta, nome, ...base, ...situacaoDoToken(base, agora) });
    } catch { tokens.push({ conta, nome, situacao: "atencao", conectado: false, acessoExp: null, renovacaoExp: null, detalhe: "Não consegui ler a conexão." }); }
  }

  const erros = await listarErros();
  const tudo = [...fontes, ...crons, ...tokens];
  const dados: SaudeHub = { geradoEm: new Date(agora).toISOString(), fontes, crons, tokens, erros, contagem: contar(tudo) };
  memo = { em: Date.now(), dados };
  return dados;
}
