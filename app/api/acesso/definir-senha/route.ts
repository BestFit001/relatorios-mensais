// Rota aberta (sem login): a pessoa convidada abre o link, vê o e-mail dela e cria a senha. O token do convite é de uso único.
import { NextResponse } from "next/server";
import { validarSenhaNova } from "../../../../lib/acesso";
import { conferirConvite, definirSenhaComConvite } from "../../../../lib/convitesServidor";
import { mesmaOrigem } from "../../../../lib/concorrentes/servidor";

export const dynamic = "force-dynamic";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

const tentativas = new Map<string, number[]>();
function muitasTentativas(chave: string): boolean {
  const agora = Date.now(), lista = (tentativas.get(chave) || []).filter((t) => agora - t < 10 * 60000);
  if (lista.length >= 20) { tentativas.set(chave, lista); return true; }
  lista.push(agora); tentativas.set(chave, lista);
  if (tentativas.size > 2000) tentativas.clear();
  return false;
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return resp({ erro: "Origem não permitida." }, 403);
  let c: any; try { c = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
  if (muitasTentativas(ip)) return resp({ erro: "Muitas tentativas. Espere alguns minutos e tente de novo." }, 429);

  const u = String(c?.u || ""), t = String(c?.t || "");
  let conv;
  try { conv = await conferirConvite(u, t); } catch (e: any) { return resp({ erro: "Não consegui conferir o link agora. Tente de novo." }, 500); }
  if (!conv.ok) return resp({ erro: conv.motivo }, 400);

  if (c?.senha === undefined) return resp({ email: conv.email });   // só conferir o link
  const ruim = validarSenhaNova(c.senha, conv.email);
  if (ruim) return resp({ erro: ruim }, 400);
  const falha = await definirSenhaComConvite(u, String(c.senha), conv.meta);
  if (falha) return resp({ erro: "Não consegui salvar a senha. Tente de novo." }, 500);
  return resp({ ok: true, email: conv.email });
}
