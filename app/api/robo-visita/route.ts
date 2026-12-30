// Visita do robô aos colaboradores (botão "Visitar colaboradores" da Área do gestor).
//  GET                 -> { visita: { id, fala } | null }  a visita pendente DESTA pessoa (pelo login)
//  GET ?acao=config    -> (só gestor) { falas, generos, ultima }
//  POST { acao: "vista", id }                       -> a pessoa já viu: { ok, primeira }
//  POST { acao: "salvar", falas, destinos }         -> (só gestor) guarda as frases e o gênero de cada pessoa
//  POST { acao: "disparar", falas, destinos }       -> (só gestor) começa a visita; destinos = [{ email, genero: "m" | "f" }]
// As frases são texto simples escolhido pelo gestor; nunca vêm de quem recebe a visita.
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { emailDaSessao } from "../../../lib/authServidor";
import { acessoTotal } from "../../../lib/perfis";
import { normalizarEmail } from "../../../lib/acesso";
import { gravarChave, lerChave } from "../../../lib/adsImportDb";
import {
  CHAVE_VISITA_ATUAL, CHAVE_VISITA_CONFIG, INTERVALO_MIN_DISPARO_MS, MAX_DESTINOS, chaveVista, falaParaMim, lerConfig, lerVisita, sanearDestinos, sanearFalas,
  type ConfigVisita, type Visita,
} from "../../../lib/roboVisita";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

/** Só quem tem acesso total (a Área do gestor é deles). */
async function ehGestor(email: string): Promise<boolean> {
  if (!email) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil").ilike("email", email.replace(/[\\%_]/g, (x) => "\\" + x)).limit(1);
  const u = (data as any[])?.[0];
  return !!u && acessoTotal(u.perfil);
}

export async function GET(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  const acao = new URL(req.url).searchParams.get("acao");
  if (acao === "config") {
    if (!(await ehGestor(email))) return resp({ erro: "Só a Área do gestor mexe nisso." }, 403);
    const [cfgTxt, visTxt] = await Promise.all([lerChave(supabase, CHAVE_VISITA_CONFIG), lerChave(supabase, CHAVE_VISITA_ATUAL)]);
    const cfg = lerConfig(cfgTxt), v = lerVisita(visTxt);
    let ultima: any = null;
    if (v) {
      const emails = Object.keys(v.destinos);
      const { data } = emails.length ? await supabase.from("config_regras_tiny").select("campo,coluna").in("campo", emails.map(chaveVista)) : { data: [] as any[] };
      const viram = (data || []).filter((r: any) => String(r.coluna) === v.id).length;
      ultima = { em: v.em, total: emails.length, viram };
    }
    return resp({ falas: cfg.falas, generos: cfg.generos, ultima });
  }
  const [visTxt, vista] = await Promise.all([lerChave(supabase, CHAVE_VISITA_ATUAL), lerChave(supabase, chaveVista(email))]);
  const v = lerVisita(visTxt);
  const fala = falaParaMim(v, email, Date.now(), vista);
  return resp({ visita: v && fala ? { id: v.id, fala } : null });
}

export async function POST(req: Request) {
  const email = normalizarEmail(emailDaSessao(req));
  if (!email) return resp({ erro: "Entre com o seu e-mail e senha." }, 401);
  let c: any = null; try { c = await req.json(); } catch { /* corpo inválido */ }
  const acao = String(c?.acao || "");

  if (acao === "vista") {
    const v = lerVisita(await lerChave(supabase, CHAVE_VISITA_ATUAL));
    if (!v || v.id !== String(c?.id || "") || !v.destinos[email]) return resp({ ok: true, primeira: false });
    if ((await lerChave(supabase, chaveVista(email))) === v.id) return resp({ ok: true, primeira: false });
    const erro = await gravarChave(supabase, chaveVista(email), v.id);
    return resp(erro ? { erro: "Não consegui registrar." } : { ok: true, primeira: true }, erro ? 500 : 200);
  }

  if (acao !== "salvar" && acao !== "disparar") return resp({ erro: "Ação desconhecida." }, 400);
  if (!(await ehGestor(email))) return resp({ erro: "Só a Área do gestor pode mandar o robô visitar." }, 403);

  const falas = sanearFalas(c?.falas);
  const pedidos = sanearDestinos(c?.destinos);
  // só pessoas cadastradas no Hub
  const { data: cadastrados } = await supabase.from("usuarios_permissoes").select("email");
  const validos = new Set((cadastrados || []).map((u: any) => normalizarEmail(u.email)));
  const destinos: Record<string, "m" | "f"> = {};
  for (const [e, g] of Object.entries(pedidos)) if (validos.has(e)) destinos[e] = g;

  // o gênero escolhido de cada pessoa fica guardado para a próxima visita (junto com as frases)
  const antiga: ConfigVisita = lerConfig(await lerChave(supabase, CHAVE_VISITA_CONFIG));
  const nova: ConfigVisita = { falas, generos: { ...antiga.generos, ...destinos } };
  const erroCfg = await gravarChave(supabase, CHAVE_VISITA_CONFIG, JSON.stringify(nova));
  if (erroCfg) return resp({ erro: "Não consegui salvar. Tente de novo." }, 500);
  if (acao === "salvar") return resp({ ok: true, falas, generos: nova.generos });

  const total = Object.keys(destinos).length;
  if (!total) return resp({ erro: "Escolha ao menos um colaborador e o gênero dele." }, 400);
  if (total > MAX_DESTINOS) return resp({ erro: "Pessoas demais de uma vez." }, 400);
  const atual = lerVisita(await lerChave(supabase, CHAVE_VISITA_ATUAL));
  if (atual && Date.now() - atual.em < INTERVALO_MIN_DISPARO_MS) return resp({ erro: "O robô acabou de sair. Espere uns segundos antes de mandar de novo." }, 429);
  const visita: Visita = { id: crypto.randomUUID(), em: Date.now(), por: email, destinos, falas };
  const erro = await gravarChave(supabase, CHAVE_VISITA_ATUAL, JSON.stringify(visita));
  if (erro) return resp({ erro: "Não consegui começar a visita. Tente de novo." }, 500);
  return resp({ ok: true, id: visita.id, total });
}
