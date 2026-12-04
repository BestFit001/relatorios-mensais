// Começa a conexão com a conta GCA no Tiny: manda a pessoa para a tela de login/autorização do Tiny (OAuth 2).
// O "state" aleatório vai também num cookie, para o retorno só valer no navegador que começou o processo.
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { configurado, origemDoSite, temChaveDeServico, urlDeAutorizacao } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const volta = (motivo: string) => NextResponse.redirect(new URL(`/mapa-gca?v3=${motivo}`, origemDoSite(req)));
  if (!configurado()) return volta("sem_config");
  if (!temChaveDeServico()) return volta("sem_servico");
  const estado = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(urlDeAutorizacao(req, estado));
  res.cookies.set("tiny_v3_state", estado, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/tiny-v3", maxAge: 600 });
  return res;
}
