// Volta do Tiny com o código de autorização: confere o "state", troca o código pelos tokens e guarda (criptografados). Nada disso aparece na tela.
// A conta (GCA ou Best Fit) vem no começo do "state"; só vale se for igual ao do cookie gravado ao iniciar.
import { NextResponse } from "next/server";
import { CONTAS, contaDe } from "../../../../lib/contasTiny";
import { chamarV3, guardarConexao, nomeDaConta, origemDoSite, redirectUri, repositorioDa, trocarCodigo } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookie = (req: Request, nome: string) => (req.headers.get("cookie") || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === nome)?.[1] || "";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const codigo = u.searchParams.get("code") || "", estado = u.searchParams.get("state") || "";
  const conta = contaDe(estado.split(".")[0]);
  const volta = (motivo: string) => {
    const res = NextResponse.redirect(new URL(`${CONTAS[conta].rota}?v3=${motivo}`, origemDoSite(req)));
    res.cookies.set("tiny_v3_state", "", { path: "/api/tiny-v3", maxAge: 0 });
    return res;
  };
  if (u.searchParams.get("error")) return volta("negado");
  const esperado = cookie(req, "tiny_v3_state");
  if (!codigo || !estado || !esperado || estado !== esperado) return volta("estado");
  const repo = repositorioDa(conta);
  try {
    const dados = await trocarCodigo(codigo, redirectUri(req), conta);
    await guardarConexao(dados, repo);                               // guarda já, para a conexão valer mesmo que o nome da conta falhe
    const info = await chamarV3("/info", undefined, repo);           // só para a tela mostrar o nome da conta ligada
    if (info.ok) { const nome = nomeDaConta(info.json); if (nome) await guardarConexao({ ...dados, conta: nome }, repo); }
    return volta("ok");
  } catch {
    return volta("erro");
  }
}
