// Monitor de erros do Hub.
//  POST { mensagem, caminho }          -> o navegador de quem está logado avisa que algo quebrou (texto limpo, sem dados pessoais, no máximo 8 por minuto por pessoa)
//  GET                                 -> (só gestor) { erros }
//  POST { acao: "limpar" }             -> (só gestor) esvazia a lista
// Não guarda quem foi afetado: só a mensagem, a tela (sem ?consulta) e quantas vezes aconteceu.
import { NextResponse } from "next/server";
import { emailDaSessao } from "../../../lib/authServidor";
import { normalizarEmail } from "../../../lib/acesso";
import { ehGestor } from "../../../lib/gestorServidor";
import { ehRuido, sanearCaminho, sanearTexto } from "../../../lib/saudeHub";
import { limparErros, listarErros, registrarErro } from "../../../lib/saudeRegistro";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

const usos = new Map<string, number[]>();
function passouDoLimite(email: string): boolean {
  const agora = Date.now(), lista = (usos.get(email) || []).filter((t) => agora - t < 60_000);
  if (lista.length >= 8) { usos.set(email, lista); return true; }
  lista.push(agora); usos.set(email, lista);
  return false;
}

export async function GET(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  if (!(await ehGestor(email))) return resp({ erro: "Só a Área do gestor vê os erros." }, 403);
  return resp({ erros: await listarErros() });
}

export async function POST(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  let corpo: any;
  try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  if (corpo?.acao === "limpar") {
    if (!(await ehGestor(email))) return resp({ erro: "Só a Área do gestor limpa a lista." }, 403);
    await limparErros();
    return resp({ ok: true });
  }
  const mensagem = sanearTexto(corpo?.mensagem);
  if (ehRuido(mensagem, String(corpo?.arquivo || ""))) return resp({ ok: true, ignorado: true });
  if (passouDoLimite(email)) return resp({ ok: true, ignorado: true });
  await registrarErro({ origem: "navegador", mensagem, caminho: sanearCaminho(corpo?.caminho) });
  return resp({ ok: true });
}
