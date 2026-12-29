import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { excluirConversa, lerConversa, listarConversas, renomearConversa, salvarConversa } from "../../../lib/roboConversasServidor";
import { idValido } from "../../../lib/roboConversas";
import { emailDaSessao } from "../../../lib/authServidor";

// Histórico de conversas do robô, uma lista por pessoa.
//  GET  ?email=            -> { conversas: [{ id, titulo, criadaEm, atualizadaEm, qtd }] }
//  GET  ?email=&id=        -> { conversa } (com as mensagens)
//  POST { email, acao: "salvar", id?, titulo?, msgs }  -> { id, conversa } (cria quando não tem id)
//  POST { email, acao: "renomear", id, titulo } | { email, acao: "excluir", id }
// Atenção: o app ainda não tem login de verdade: o e-mail é conferido na tabela de usuários, e cada pessoa só mexe nas conversas do próprio e-mail.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
async function emailDe(bruto: any): Promise<string | null> {
  const email = String(bruto || "").trim().toLowerCase();
  if (!/^[^\s@]{1,100}@[^\s@]{1,100}$/.test(email)) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email").ilike("email", email).maybeSingle();
  return data ? email : null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const email = await emailDe(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre no app." }, 401);
  const id = url.searchParams.get("id");
  if (id) {
    if (!idValido(id)) return resp({ erro: "Conversa inválida." }, 400);
    const conversa = await lerConversa(email, id);
    return conversa ? resp({ conversa }) : resp({ erro: "Conversa não encontrada." }, 404);
  }
  return resp({ conversas: await listarConversas(email) });
}

export async function POST(req: Request) {
  let corpo: any; try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const email = await emailDe(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre no app." }, 401);
  if (corpo?.acao === "salvar") {
    const r = await salvarConversa(email, { id: corpo?.id, titulo: typeof corpo?.titulo === "string" ? corpo.titulo : undefined, msgs: corpo?.msgs });
    if (!r.conversa) return resp({ erro: r.erro || "Não consegui guardar a conversa." }, r.erro === "A conversa está vazia." ? 400 : 500);
    return resp({ id: r.conversa.id, titulo: r.conversa.titulo, ...(r.erro ? { aviso: "A conversa foi guardada, mas a lista não atualizou." } : {}) });
  }
  if (corpo?.acao === "renomear") {
    const erro = await renomearConversa(email, String(corpo?.id || ""), String(corpo?.titulo || ""));
    return erro ? resp({ erro }, 400) : resp({ ok: true });
  }
  if (corpo?.acao === "excluir") {
    const erro = await excluirConversa(email, String(corpo?.id || ""));
    return erro ? resp({ erro }, 400) : resp({ ok: true });
  }
  return resp({ erro: "Ação desconhecida." }, 400);
}
