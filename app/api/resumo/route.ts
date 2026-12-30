// Resumos automáticos do robô, mostrados no painel do assistente.
//  GET               -> { itens: [{ tipo: "dia" | "semana", texto }] }  só o que a pessoa ainda não leu
//  POST { acao: "lido" } -> marca como lido o resumo de hoje e o da semana
// "dia": para o analista, o que merece atenção nos canais dele (tarefas, vídeos a corrigir, promoções acabando, estoque baixo) — dias úteis.
// "semana": para quem tem acesso total, o resultado de cada canal na semana (faturamento, margem líquida, ADS/ROAS) e o total de tarefas do time.
// Calculado uma vez por dia (ou semana) e guardado em config_regras_tiny; sem IA e sem e-mail (o envio é pelo robô, dentro do app).
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { emailDaSessao } from "../../../lib/authServidor";
import { normalizarEmail } from "../../../lib/acesso";
import { gravarChave, lerChave, paraJson } from "../../../lib/adsImportDb";
import { acessoTotal, funcaoDe, robVeTudo } from "../../../lib/perfis";
import { nomeDeExibicao } from "../../../lib/nomesBase";
import { carregarBanco } from "../../../lib/roboBanco";
import { agoraSP } from "../../../lib/tarefas";
import { ehDiaUtil } from "../../../lib/diasUteis";
import { segundaDe } from "../../../lib/resumoDia";
import { montarResumoDia, montarResumoSemana } from "../../../lib/resumoServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

interface Guardado { chave: string; texto: string | null; lido: boolean }
const kDia = (e: string) => `resumo_dia_${e}`, kSem = (e: string) => `resumo_sem_${e}`;
const lerGuardado = async (campo: string): Promise<Guardado | null> => {
  const j = paraJson(await lerChave(supabase, campo));
  return j && typeof j.chave === "string" ? { chave: j.chave, texto: typeof j.texto === "string" ? j.texto : null, lido: j.lido === true } : null;
};

export async function GET(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  const { data: u } = await supabase.from("usuarios_permissoes").select("email,perfil").ilike("email", email.replace(/[\\%_]/g, (x) => "\\" + x)).limit(1);
  const usuario = (u as any[])?.[0];
  if (!usuario) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  const perfil = String(usuario.perfil || "");
  const agora = new Date(), hoje = agoraSP(agora).data, semana = segundaDe(hoje);
  const nome = (nomeDeExibicao(email) || "").split(" ")[0] || "";
  const itens: { tipo: "dia" | "semana"; texto: string }[] = [];
  try {
    // ---- do dia: analistas (os canais vêm do vínculo da pessoa com cada canal), só em dias úteis
    if (funcaoDe(perfil) === "analista" && !robVeTudo(perfil) && ehDiaUtil(hoje)) {
      let g = await lerGuardado(kDia(email));
      if (!g || g.chave !== hoje) {
        const { data: map } = await supabase.from("home_responsaveis_canais").select("canal").ilike("email", email.replace(/[\\%_]/g, (x) => "\\" + x));
        const canais = ((map as any[]) || []).map((m) => String(m.canal || "").trim()).filter(Boolean);
        const texto = canais.length ? await montarResumoDia(await carregarBanco(), email, nome, canais, agora) : null;
        g = { chave: hoje, texto, lido: false };
        await gravarChave(supabase, kDia(email), JSON.stringify(g));
      }
      if (g.texto && !g.lido) itens.push({ tipo: "dia", texto: g.texto });
    }
    // ---- da semana: administradores
    if (acessoTotal(perfil)) {
      let g = await lerGuardado(kSem(email));
      if (!g || g.chave !== semana) {
        g = { chave: semana, texto: montarResumoSemana(await carregarBanco(), email, nome, agora), lido: false };
        await gravarChave(supabase, kSem(email), JSON.stringify(g));
      }
      if (g.texto && !g.lido) itens.push({ tipo: "semana", texto: g.texto });
    }
  } catch (e: any) {
    console.error("Erro em /api/resumo:", String(e?.message || e).slice(0, 200));
    return resp({ itens: [] });   // o resumo é um extra: se falhar, o robô só não avisa
  }
  return resp({ itens });
}

export async function POST(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  let corpo: any;
  try { corpo = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  if (corpo?.acao !== "lido") return resp({ erro: "Ação desconhecida." }, 400);
  for (const k of [kDia(email), kSem(email)]) {
    const g = await lerGuardado(k);
    if (g && !g.lido) await gravarChave(supabase, k, JSON.stringify({ ...g, lido: true }));
  }
  return resp({ ok: true });
}
