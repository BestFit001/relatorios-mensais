// Avatar do robô de cada pessoa (vale em qualquer computador).
//  GET            -> { avatar }
//  POST { avatar } -> grava a escolha (só a própria pessoa, pelo login)
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { emailDaSessao } from "../../../lib/authServidor";
import { AVATAR_PADRAO, chaveAvatar, ehAvatar } from "../../../lib/roboAvatar";
import { gravarChave, lerChave } from "../../../lib/adsImportDb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const email = emailDaSessao(req);
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  const v = await lerChave(supabase, chaveAvatar(email));
  return resp({ avatar: ehAvatar(v) ? v : AVATAR_PADRAO });
}

export async function POST(req: Request) {
  const email = emailDaSessao(req);
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  let c: any = null; try { c = await req.json(); } catch { /* corpo inválido */ }
  if (!ehAvatar(c?.avatar)) return resp({ erro: "Avatar desconhecido." }, 400);
  const erro = await gravarChave(supabase, chaveAvatar(email), c.avatar);
  if (erro) return resp({ erro: "Não consegui salvar o avatar. Tente de novo." }, 500);
  return resp({ ok: true, avatar: c.avatar });
}
