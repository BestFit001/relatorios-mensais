// Volta do Tiny com o código de autorização: confere o "state", troca o código pelos tokens e guarda (criptografados). Nada disso aparece na tela.
import { NextResponse } from "next/server";
import { chamarV3, guardarConexao, nomeDaConta, origemDoSite, redirectUri, trocarCodigo } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookie = (req: Request, nome: string) => (req.headers.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === nome)?.[1] || "";

export async function GET(req: Request) {
  const volta = (motivo: string) => {
    const res = NextResponse.redirect(new URL(`/mapa-gca?v3=${motivo}`, origemDoSite(req)));
    res.cookies.set("tiny_v3_state", "", { path: "/api/tiny-v3", maxAge: 0 });
    return res;
  };
  const u = new URL(req.url);
  const codigo = u.searchParams.get("code") || "", estado = u.searchParams.get("state") || "";
  if (u.searchParams.get("error")) return volta("negado");
  const esperado = cookie(req, "tiny_v3_state");
  if (!codigo || !estado || !esperado || estado !== esperado) return volta("estado");
  try {
    const dados = await trocarCodigo(codigo, redirectUri(req));
    await guardarConexao(dados);                                     // guarda já, para a conexão valer mesmo que o nome da conta falhe
    const info = await chamarV3("/info");                            // só para a tela mostrar o nome da conta ligada
    if (info.ok) { const conta = nomeDaConta(info.json); if (conta) await guardarConexao({ ...dados, conta }); }
    return volta("ok");
  } catch {
    return volta("erro");
  }
}
