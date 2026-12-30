// Saúde do Hub (só quem tem acesso total, como a Área do gestor):
//  GET            -> { geradoEm, fontes, crons, tokens, erros, contagem }  (quando cada fonte foi atualizada, rotinas automáticas, validade da conexão com o Tiny e erros recentes)
//  GET ?atualizar=1 ignora o cache de 45 s.
// Os tokens do Tiny NUNCA saem daqui: só as datas de validade.
import { NextResponse } from "next/server";
import { emailDaSessao } from "../../../lib/authServidor";
import { ehGestor } from "../../../lib/gestorServidor";
import { normalizarEmail } from "../../../lib/acesso";
import { montarSaude } from "../../../lib/saudeServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  if (!(await ehGestor(email))) return resp({ erro: "A Saúde do Hub é da Área do gestor." }, 403);
  try {
    return resp(await montarSaude(new URL(req.url).searchParams.get("atualizar") === "1"));
  } catch (e: any) {
    console.error("Erro em /api/saude:", String(e?.message || e).slice(0, 200));
    return resp({ erro: "Não consegui montar a Saúde do Hub agora." }, 500);
  }
}
