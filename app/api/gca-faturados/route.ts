// Refaz em `faturados` as linhas vindas das notas do Tiny (GCA por padrão; {conta:"best"} para a Best Fit). A tela de Upload chama depois de subir a planilha de NF-e da Best Fit
// (que pode apagar ou trocar essas linhas). Idempotente e sem dados de cliente; qualquer usuário cadastrado pode chamar.
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { refletirNotasNosFaturados } from "../../../lib/tinyGcaNotas";
import { contaDe } from "../../../lib/contasTiny";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return NextResponse.json({ erro: "Pedido inválido." }, { status: 400 }); }
  const email = emailDaSessao(req).trim().toLowerCase();
  if (!email) return NextResponse.json({ erro: "Sem acesso." }, { status: 403 });
  const { data } = await supabase.from("usuarios_permissoes").select("email").ilike("email", email).limit(1);
  if (!(data as any[])?.length) return NextResponse.json({ erro: "Sem acesso." }, { status: 403 });
  try {
    return NextResponse.json({ ok: true, ...(await refletirNotasNosFaturados(contaDe(c?.conta))) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, erro: String(e?.message || e) }, { status: 500 });
  }
}
