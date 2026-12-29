import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { acessoTotal } from "../../../lib/perfis";
import { avisoDoQuadro } from "../../../lib/quadro";
import { lerConfigQuadro, obterQuadro, salvarConfigQuadro } from "../../../lib/quadroServidor";
import { emailDaSessao } from "../../../lib/authServidor";

// Quadro de Informações gerenciais.
//  GET  ?email=&modo=resumo   -> { aviso } (o que o robô diz a essa pessoa hoje; null se não for destinatária ou não houver o que avisar)
//  GET  ?email=               -> { quadro, config?, podeConfigurar } (a tela; precisa da permissão da aba ou acesso total)
//  POST { email, acao: "atualizar" }                 -> recalcula agora
//  POST { email, acao: "salvar_config", config }     -> só administradores; salva e já recalcula com os limites novos
// Atenção: o app ainda não tem login de verdade (a pessoa vem do navegador): o e-mail é conferido na tabela de usuários e a permissão da aba vem de lá.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ABA = "/informacoes/quadro";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const emailValido = (e: string) => /^[^\s@]{1,100}@[^\s@]{1,100}$/.test(e);

async function usuarioDe(emailBruto: any) {
  const email = String(emailBruto || "").trim().toLowerCase();
  if (!emailValido(email)) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email, perfil, paginas_permitidas").ilike("email", email).maybeSingle();
  if (!data) return null;
  const perfil = String((data as any).perfil || "");
  const paginas: string[] = Array.isArray((data as any).paginas_permitidas) ? (data as any).paginas_permitidas : [];
  return { email, perfil, admin: acessoTotal(perfil), podeVer: acessoTotal(perfil) || paginas.includes(ABA) };
}

let ultimaAtualizacao = 0;   // limite simples (memória da instância): um recálculo a cada 90 s, de quem for
const LIMITE_ATUALIZAR_MS = 90000;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const u = await usuarioDe(emailDaSessao(req));
  if (!u) return resp({ erro: "Entre no app para ver o Quadro." }, 401);
  try {
    if (url.searchParams.get("modo") === "resumo") {
      const { quadro } = await obterQuadro();
      // sem acesso à aba, o balão nem aparece: o "Ver mais" levaria a uma página que a pessoa não pode abrir
      return resp({ aviso: u.podeVer ? avisoDoQuadro(quadro, u.email) : null });
    }
    if (!u.podeVer) return resp({ erro: "Você ainda não tem acesso a esta aba. Peça ao gestor." }, 403);
    const { quadro, guardado } = await obterQuadro();
    // a lista de destinatários e os limites só vão para administradores
    const { config, ...resto } = quadro;
    return resp({ quadro: u.admin ? quadro : { ...resto, config: { ...config, destinatarios: [] } }, guardado, podeConfigurar: u.admin });
  } catch (e: any) {
    console.error("Erro em /api/quadro:", String(e?.message || e).slice(0, 200));
    return resp({ erro: "Não consegui montar o Quadro agora. Tente de novo em instantes." }, 502);
  }
}

export async function POST(req: Request) {
  let corpo: any;
  try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const u = await usuarioDe(emailDaSessao(req));
  if (!u) return resp({ erro: "Entre no app para usar o Quadro." }, 401);
  if (!u.podeVer) return resp({ erro: "Você ainda não tem acesso a esta aba." }, 403);
  try {
    if (corpo?.acao === "salvar_config") {
      if (!u.admin) return resp({ erro: "Só administradores mudam os avisos do Quadro." }, 403);
      const { config, erro } = await salvarConfigQuadro(corpo?.config);
      if (erro) return resp({ erro }, 500);
      const { quadro } = await obterQuadro({ forcar: true });
      ultimaAtualizacao = Date.now();
      return resp({ quadro, config, guardado: true, podeConfigurar: true });
    }
    if (corpo?.acao === "atualizar") {
      if (Date.now() - ultimaAtualizacao < LIMITE_ATUALIZAR_MS) {
        const { quadro, guardado } = await obterQuadro();
        const { config, ...resto } = quadro;
        return resp({ quadro: u.admin ? quadro : { ...resto, config: { ...config, destinatarios: [] } }, guardado, podeConfigurar: u.admin, aviso: "O Quadro acabou de ser atualizado. Espere um instante para atualizar de novo." });
      }
      ultimaAtualizacao = Date.now();
      const { quadro, guardado } = await obterQuadro({ forcar: true });
      const { config, ...resto } = quadro;
      return resp({ quadro: u.admin ? quadro : { ...resto, config: { ...config, destinatarios: [] } }, guardado, podeConfigurar: u.admin });
    }
    return resp({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    console.error("Erro em /api/quadro (POST):", String(e?.message || e).slice(0, 200));
    return resp({ erro: "Não consegui atualizar o Quadro agora. Tente de novo em instantes." }, 502);
  }
}
