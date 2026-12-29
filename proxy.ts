// Barreira única das rotas /api: quem não está logado não passa. O e-mail que as rotas usam vem DAQUI (conferido no Supabase Auth),
// nunca do que o navegador escreve no corpo do pedido. Execuções automáticas (cron) entram pelo segredo CRON_SECRET.
import { NextResponse, type NextRequest } from "next/server";
import { emailDoToken, estaCadastrado, iguaisSeguro, tokenDoPedido } from "./lib/authServidor";

// Rotas abertas de propósito (têm a própria proteção):
//  - definir-senha: o convite (token de uso único) é a prova
//  - callbacks do Tiny e do Canva: o serviço externo redireciona o navegador para cá, sem o cookie da sessão
const ABERTAS = ["/api/acesso/definir-senha", "/api/tiny-v3/callback", "/api/canva/callback"];

const nao = (erro: string, status: number) => NextResponse.json({ erro }, { status, headers: { "Cache-Control": "no-store" } });

function veioDoCron(req: NextRequest): boolean {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return false;
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const cab = req.headers.get("x-cron-secret") || "";
  return (!!bearer && iguaisSeguro(bearer, segredo)) || (!!cab && iguaisSeguro(cab, segredo));
}

export async function proxy(req: NextRequest) {
  const caminho = req.nextUrl.pathname.replace(/\/+$/, "");
  const cabecalhos = new Headers(req.headers);
  cabecalhos.delete("x-usuario-email");   // nunca confia no que veio de fora

  if (ABERTAS.includes(caminho)) return NextResponse.next({ request: { headers: cabecalhos } });
  if (veioDoCron(req)) return NextResponse.next({ request: { headers: cabecalhos } });

  const email = await emailDoToken(tokenDoPedido(req));
  if (!email) return nao("Sessão expirada. Entre no sistema de novo.", 401);
  if (!(await estaCadastrado(email))) return nao("Seu acesso foi desativado. Fale com o administrador.", 403);

  cabecalhos.set("x-usuario-email", email);
  return NextResponse.next({ request: { headers: cabecalhos } });
}

export const config = { matcher: ["/api/:path*"] };
