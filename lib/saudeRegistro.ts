// Gravação do monitor da Saúde do Hub (somente servidor): resultado das rotinas automáticas (crons) e erros recentes.
// Arquivo enxuto de propósito (sem Tiny/crypto): o instrumentation.ts do Next também o carrega.
import { supabase } from "./supabase";
import { gravarChave, lerChave } from "./adsImportDb";
import { CHAVE_CRON, CHAVE_ERROS, adicionarErro, lerErros, lerRegistroCron, proximoRegistroCron, type ErroRegistrado } from "./saudeHub";

/** Guarda como foi a última execução de uma rotina automática. Nunca derruba a rotina: se não conseguir gravar, segue em silêncio. */
export async function registrarExecucao(nome: string, ok: boolean, detalhe?: string): Promise<void> {
  try {
    const anterior = lerRegistroCron(await lerChave(supabase, CHAVE_CRON(nome)));
    await gravarChave(supabase, CHAVE_CRON(nome), JSON.stringify(proximoRegistroCron(anterior, ok, detalhe, new Date().toISOString())));
  } catch { /* o registro é só um aviso; a rotina é mais importante */ }
}

/** Resumo curto (sem dados sensíveis) do que a rotina respondeu. */
function detalheDaResposta(corpo: any, ok: boolean): string | undefined {
  if (!corpo || typeof corpo !== "object") return undefined;
  if (!ok) return String(corpo.erro || corpo.motivo || "").slice(0, 120) || undefined;
  const partes: string[] = [];
  for (const k of ["feitos", "lidos", "agentes", "concluidos", "produtos", "dia"]) if (corpo[k] !== undefined && typeof corpo[k] !== "object") partes.push(`${k}: ${String(corpo[k]).slice(0, 20)}`);
  return partes.join(", ").slice(0, 120) || undefined;
}

/**
 * Embrulha a rota de um cron: depois que ela responde, anota se deu certo. Pedidos recusados (401/503) não entram no registro,
 * para quem não tem o segredo nunca conseguir escrever nele. `nome` pode depender do pedido (ex.: ?conta=best).
 */
export function comRegistro(nome: string | ((req: Request) => string), rota: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const id = typeof nome === "function" ? nome(req) : nome;
    let res: Response;
    try { res = await rota(req); } catch (e: any) { await registrarExecucao(id, false, String(e?.message || "falha").slice(0, 120)); throw e; }
    if (res.status === 401 || res.status === 503) return res;
    let corpo: any = null;
    try { corpo = await res.clone().json(); } catch { /* sem corpo JSON */ }
    // 429 = o Tiny pediu para esperar (limite de leituras por minuto): acontece nas rodadas repetidas e não é falha
    const limite = res.status === 429;
    const ok = limite || (res.status < 400 && corpo?.ok !== false);
    await registrarExecucao(id, ok, limite ? "limite de leituras do Tiny (normal)" : detalheDaResposta(corpo, ok));
    return res;
  };
}

/** Guarda um erro (já limpo) no monitor. Nunca lança. */
export async function registrarErro(novo: { origem: ErroRegistrado["origem"]; mensagem: string; caminho: string; digest?: string }): Promise<void> {
  try {
    const lista = lerErros(await lerChave(supabase, CHAVE_ERROS));
    await gravarChave(supabase, CHAVE_ERROS, JSON.stringify(adicionarErro(lista, novo, new Date().toISOString())));
  } catch { /* o monitor não pode virar um erro a mais */ }
}
export const limparErros = () => gravarChave(supabase, CHAVE_ERROS, "[]");
export async function listarErros(): Promise<ErroRegistrado[]> { return lerErros(await lerChave(supabase, CHAVE_ERROS)); }

