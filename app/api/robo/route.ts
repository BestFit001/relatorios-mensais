import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { carregarBanco } from "../../../lib/roboBanco";
import { acessoTotal, funcaoDe, robVeTudo } from "../../../lib/perfis";
import { nomeDeExibicao } from "../../../lib/nomesBase";
import { conversar, limparMensagens, promptDoSistema } from "../../../lib/roboIA";
import { criaPosts } from "../../../lib/roboFuncao";
import { textoDoTreino } from "../../../lib/mktTreinoServidor";
import { mensagemSemanal, type EscopoRobo } from "../../../lib/roboDados";
import { emailDaSessao } from "../../../lib/authServidor";

// Assistente do robô: POST { email, acao: "resumo" | "perguntar", mensagens }.
// A chave da IA fica só aqui (ANTHROPIC_API_KEY). Cada pessoa só recebe dados dos canais dela; quem tem acesso total vê todos.
// Atenção: o app ainda não tem login de verdade (a pessoa vem do navegador); por isso o e-mail é conferido na tabela de usuários
// e os dados devolvidos são sempre limitados aos canais vinculados a esse e-mail.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// limite simples por pessoa (memória da instância): 20 pedidos a cada 10 minutos
const usos = new Map<string, number[]>();
function passouDoLimite(email: string): boolean {
  const agora = Date.now(), janela = 10 * 60000;
  const lista = (usos.get(email) || []).filter((t) => agora - t < janela);
  if (lista.length >= 20) { usos.set(email, lista); return true; }
  lista.push(agora); usos.set(email, lista);
  return false;
}

async function carregarLogo(req: Request): Promise<string | undefined> {
  try {
    const r = await fetch(new URL("/bestfit-logo.png", req.url), { cache: "force-cache" });
    if (r.ok && (r.headers.get("content-type") || "").startsWith("image/")) return "data:image/png;base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
  } catch { /* segue sem o logo */ }
  return undefined;
}

const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  let corpo: any;
  try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const email = emailDaSessao(req);
  if (!/^[^\s@]{1,100}@[^\s@]{1,100}$/.test(email)) return resp({ erro: "Entre no app para falar com o assistente." }, 401);

  const { data: usuario } = await supabase.from("usuarios_permissoes").select("email, perfil").ilike("email", email).maybeSingle();
  if (!usuario) return resp({ erro: "Entre no app para falar com o assistente." }, 401);

  const { data: cfg } = await supabase.from("config_regras_tiny").select("campo, coluna").eq("campo", "robo_ia_ativo").maybeSingle();
  if (cfg && String(cfg.coluna) === "0") return resp({ erro: "O assistente está desligado no momento." }, 403);

  const perfil = String((usuario as any).perfil || "");
  const total = acessoTotal(perfil);
  const funcao = funcaoDe(perfil);
  // Admin, Marketing e Consultivo enxergam o negócio todo; Analista (e os perfis antigos "geral" e "compras") só os canais vinculados ao e-mail
  let canais: string[] | null = null;
  if (!robVeTudo(perfil)) {
    const { data: map } = await supabase.from("home_responsaveis_canais").select("email, canal").ilike("email", email);
    canais = ((map as any[]) || []).map((m) => String(m.canal || "").trim()).filter(Boolean);
  }
  const escopo: EscopoRobo = { email, canais };
  const nome = (nomeDeExibicao(email) || "").split(" ")[0] || "";

  try {
    if (corpo?.acao === "resumo") {
      // a mensagem de parabéns da semana fala dos canais da própria pessoa: Marketing e Consultivo não têm canais próprios
      if (funcao === "marketing" || funcao === "consultivo") return resp({ mensagem: null });
      const db = await carregarBanco();
      return resp({ mensagem: mensagemSemanal(db, escopo, nome) });
    }

    const chave = (process.env.ANTHROPIC_API_KEY || "").trim();
    if (!chave) return resp({ erro: "O assistente ainda não foi ativado: falta configurar a chave da IA. Avise o gestor." }, 503);
    const mensagens = limparMensagens(corpo?.mensagens);
    if (!mensagens.length || mensagens[mensagens.length - 1].role !== "user") return resp({ erro: "Escreva uma pergunta." }, 400);
    if (passouDoLimite(email)) return resp({ erro: "Você fez muitas perguntas seguidas. Espere alguns minutos e tente de novo." }, 429);

    const agora = new Date();
    const [db, logo] = await Promise.all([carregarBanco(), carregarLogo(req)]);
    const r = await conversar({ apiKey: chave, sistema: promptDoSistema({ nome, escopo, agora, funcao, treino: criaPosts(funcao) ? await textoDoTreino({ exemplos: 6, evitar: 5, limite: 6000 }) : "" }), mensagens, contexto: { db, escopo, agora, logo, funcao } });
    return resp({ resposta: r.texto, funcao, ...(r.arquivos.length ? { arquivos: r.arquivos } : {}), ...(r.posts.length ? { posts: r.posts } : {}), ...(r.semWeb ? { semWeb: true } : {}) });
  } catch (e: any) {
    // quem não é administrador recebe uma frase simples; o detalhe técnico (chave, saldo, modelo) fica para o administrador
    console.error("Erro em /api/robo:", String(e?.message || e).slice(0, 200));
    const detalhe = total ? String(e?.message || "erro desconhecido").slice(0, 240) : "";
    return resp({ erro: `Não consegui responder agora. Tente de novo em instantes.${detalhe ? ` (${detalhe})` : ""}` }, 502);
  }
}
