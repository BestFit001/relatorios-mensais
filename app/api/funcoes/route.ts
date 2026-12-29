import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { diferencaDoPadrao, limparConfigFuncoes, padraoDaFuncao, FUNCOES_EDITAVEIS, type FuncaoEditavel } from "../../../lib/funcoes";
import { lerConfigFuncoes, recalcularUsuariosDaFuncao, salvarConfigFuncoes } from "../../../lib/funcoesServidor";
import { funcaoDe } from "../../../lib/perfis";
import { emailDaSessao } from "../../../lib/authServidor";

// Funções (Analista, Marketing, Consultivo): padrões de abas e personalização por usuário. Só o Admin Geral altera.
//  GET  ?email=                                        -> { config } (qualquer usuário cadastrado pode ler)
//  POST { email, acao: "padrao", funcao, paginas }     -> grava o padrão da função e recalcula as abas dos usuários dela
//  POST { email, acao: "usuario", alvo, perfil, paginas } -> guarda o que o usuário tem a mais/menos do que a função dá
// Atenção: o app ainda não tem login de verdade: o e-mail é conferido na tabela de usuários (perfil "admin" = Admin Geral).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const emailValido = (e: string) => /^[^\s@]{1,100}@[^\s@]{1,100}$/.test(e);
async function perfilDe(emailBruto: any): Promise<{ email: string; perfil: string } | null> {
  const email = String(emailBruto || "").trim().toLowerCase();
  if (!emailValido(email)) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email, perfil").ilike("email", email).maybeSingle();
  return data ? { email, perfil: String((data as any).perfil || "") } : null;
}

export async function GET(req: Request) {
  const u = await perfilDe(emailDaSessao(req));
  if (!u) return resp({ erro: "Entre no app." }, 401);
  const config = await lerConfigFuncoes();
  const padroes = Object.fromEntries(FUNCOES_EDITAVEIS.map((f) => [f, padraoDaFuncao(config, f)]));
  return resp({ config, padroes });
}

export async function POST(req: Request) {
  let corpo: any; try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const u = await perfilDe(emailDaSessao(req));
  if (!u) return resp({ erro: "Entre no app." }, 401);
  if (u.perfil !== "admin") return resp({ erro: "Só o Admin Geral altera as funções." }, 403);
  const cfg = await lerConfigFuncoes();

  if (corpo?.acao === "padrao") {
    const funcao = String(corpo?.funcao || "") as FuncaoEditavel;
    if (!FUNCOES_EDITAVEIS.includes(funcao)) return resp({ erro: "Função inválida." }, 400);
    const paginas = limparConfigFuncoes({ padroes: { [funcao]: corpo?.paginas } }).padroes[funcao] || [];
    cfg.padroes[funcao] = paginas;
    const erro = await salvarConfigFuncoes(cfg);
    if (erro) return resp({ erro: "Não consegui guardar o padrão: " + erro }, 500);
    const r = await recalcularUsuariosDaFuncao(cfg, funcao);
    return resp({ ok: true, atualizados: r.atualizados, ...(r.erro ? { aviso: "Padrão guardado, mas nem todos os usuários foram atualizados: " + r.erro } : {}) });
  }

  if (corpo?.acao === "usuario") {
    const alvo = String(corpo?.alvo || "").trim().toLowerCase();
    if (!emailValido(alvo)) return resp({ erro: "Usuário inválido." }, 400);
    const funcao = funcaoDe(String(corpo?.perfil || ""));
    if (funcao === "admin") { delete cfg.personalizados[alvo]; }
    else {
      const dif = diferencaDoPadrao(padraoDaFuncao(cfg, funcao), Array.isArray(corpo?.paginas) ? corpo.paginas : []);
      if (dif.extras.length || dif.removidos.length) cfg.personalizados[alvo] = dif; else delete cfg.personalizados[alvo];
    }
    const erro = await salvarConfigFuncoes(cfg);
    if (erro) return resp({ erro: "Não consegui guardar a personalização: " + erro }, 500);
    return resp({ ok: true, personalizacao: cfg.personalizados[alvo] || null });
  }
  return resp({ erro: "Ação desconhecida." }, 400);
}
