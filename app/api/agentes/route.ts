import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { acessoTotal } from "../../../lib/perfis";
import { autorizarCron } from "../../../lib/concorrentes/servidor";
import { limparEntradaAgente, novoIdAgente, validarLinkAgente, MAX_COLADO, type Agente } from "../../../lib/agentes";
import { apagarRelatorios, executarAgente, lerAgentesDe, lerLimite, lerRelatorios, salvarAgentesDe, salvarLimite, todosAgentes } from "../../../lib/agentesServidor";
import { emailDaSessao } from "../../../lib/authServidor";

// Agentes do robozinho: GET ?email= lista; GET ?email=&id= traz o histórico de relatórios.
// POST { email, acao: criar | editar | excluir | ligar | colar | executar | limite }.
// Cada pessoa só mexe nos próprios agentes; administradores veem e gerenciam todos. O cron roda os agentes com CRON_SECRET.
// Atenção: o app ainda não tem login de verdade; o e-mail é conferido na tabela de usuários (como em /api/robo e /api/quadro).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const emailValido = (e: string) => /^[^\s@]{1,100}@[^\s@]{1,100}$/.test(e);

async function usuarioDe(emailBruto: any) {
  const email = String(emailBruto || "").trim().toLowerCase();
  if (!emailValido(email)) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email, perfil, paginas_permitidas").ilike("email", email).maybeSingle();
  if (!data) return null;
  const admin = acessoTotal(String((data as any).perfil || ""));
  const paginas: string[] = Array.isArray((data as any).paginas_permitidas) ? (data as any).paginas_permitidas : [];
  return { email, admin, marketing: admin || paginas.includes("/marketing") };
}

const ultimas = new Map<string, number>();   // um "executar agora" por agente a cada 60 s (memória da instância)
const usos = new Map<string, number[]>();
function passouDoLimite(email: string): boolean {
  const agora = Date.now(), lista = (usos.get(email) || []).filter((t) => agora - t < 10 * 60000);
  if (lista.length >= 12) { usos.set(email, lista); return true; }
  lista.push(agora); usos.set(email, lista); return false;
}

const publico = (a: Agente) => a;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const u = await usuarioDe(emailDaSessao(req));
  if (!u) return resp({ erro: "Entre no app para ver os agentes." }, 401);
  try {
    const id = url.searchParams.get("id");
    if (id) {
      const lista = u.admin ? await todosAgentes() : await lerAgentesDe(u.email);
      const agente = lista.find((a) => a.id === id);
      if (!agente) return resp({ erro: "Agente não encontrado." }, 404);
      const relatorios = await lerRelatorios(id);
      // miniaturas dos posts citados nas sugestões mais recentes
      const ids = Array.from(new Set(relatorios.slice(0, 7).flatMap((r) => r.sugestoesPosts.map((s) => s.postId)))).slice(0, 60);
      let midias: Record<string, { url: string; tipo: string; dia: string; legenda: string }> = {};
      if (ids.length) {
        const { data } = await supabase.from("marketing_postagens").select("id, dia_semana, tipo_midia, url_arquivo, legenda").in("id", ids);
        for (const p of (data as any[]) || []) midias[String(p.id)] = { url: /^https:\/\//.test(String(p.url_arquivo || "")) ? String(p.url_arquivo) : "", tipo: String(p.tipo_midia || ""), dia: String(p.dia_semana || ""), legenda: String(p.legenda || "").slice(0, 300) };
      }
      return resp({ agente: publico(agente), relatorios, midias });
    }
    const todos = u.admin && url.searchParams.get("todos") === "1";
    const lista = todos ? await todosAgentes() : await lerAgentesDe(u.email);
    return resp({ agentes: lista.map(publico), limite: await lerLimite(), admin: u.admin, marketing: u.marketing });
  } catch (e: any) {
    console.error("Erro em GET /api/agentes:", String(e?.message || e).slice(0, 200));
    return resp({ erro: "Não consegui carregar os agentes agora." }, 502);
  }
}

export async function POST(req: Request) {
  let c: any;
  try { c = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const cron = autorizarCron(req) === "ok";
  const u = cron && c?.acao === "executar" && c?.dono ? { email: String(c.dono).trim().toLowerCase(), admin: true, marketing: true } : await usuarioDe(emailDaSessao(req));
  if (!u || !emailValido(u.email)) return resp({ erro: "Entre no app para mexer nos agentes." }, 401);
  const acao = String(c?.acao || "");
  try {
    // dono do agente alvo (administrador alcança qualquer um)
    const achar = async (id: any): Promise<{ agente: Agente; lista: Agente[] } | null> => {
      const sid = String(id || "");
      const dono = u.admin ? (await todosAgentes()).find((a) => a.id === sid)?.dono : u.email;
      if (!dono) return null;
      const lista = await lerAgentesDe(dono);
      const agente = lista.find((a) => a.id === sid);
      return agente ? { agente, lista } : null;
    };

    if (acao === "limite") {
      if (!u.admin) return resp({ erro: "Só administradores mudam o limite de agentes." }, 403);
      const n = Math.floor(Number(c?.limite));
      if (!(n >= 1 && n <= 50)) return resp({ erro: "Informe um limite entre 1 e 50." }, 400);
      const erro = await salvarLimite(n);
      return erro ? resp({ erro: "Não consegui salvar o limite." }, 500) : resp({ ok: true, limite: n });
    }

    if (acao === "criar") {
      const v = limparEntradaAgente(c);
      if (!v.ok) return resp({ erro: v.erro }, 400);
      if (v.area === "marketing" && !u.marketing) return resp({ erro: "Agentes de Marketing são para quem tem acesso à aba Marketing." }, 403);
      const lista = await lerAgentesDe(u.email);
      const limite = await lerLimite();
      if (!u.admin && lista.length >= limite) return resp({ erro: `Você já tem ${lista.length} agentes (o limite é ${limite}). Exclua um ou peça ao gestor para aumentar.` }, 409);
      const agente: Agente = { id: novoIdAgente(), dono: u.email, area: v.area, nome: v.nome, prompt: v.prompt, links: v.links, ativo: v.ativo, criadoEm: new Date().toISOString().slice(0, 10), ultimoDia: "" };
      const erro = await salvarAgentesDe(u.email, [...lista, agente]);
      return erro ? resp({ erro: "Não consegui salvar o agente." }, 500) : resp({ ok: true, agente });
    }

    const alvo = await achar(c?.id);
    if (!alvo) return resp({ erro: "Agente não encontrado." }, 404);
    const { agente, lista } = alvo;
    const grava = async (nova: Agente[]) => salvarAgentesDe(agente.dono, nova);

    if (acao === "editar") {
      const v = limparEntradaAgente({ ...c, ativo: c?.ativo ?? agente.ativo, area: c?.area ?? agente.area });
      if (!v.ok) return resp({ erro: v.erro }, 400);
      if (v.area === "marketing" && v.area !== agente.area && !u.marketing) return resp({ erro: "Agentes de Marketing são para quem tem acesso à aba Marketing." }, 403);
      // links que já existiam mantêm o texto colado (a tela não precisa reenviar)
      const antigos = new Map(agente.links.map((l) => [l.url, l]));
      const links = v.links.map((l) => (l.colado || !antigos.has(l.url) ? l : { ...l, colado: antigos.get(l.url)!.colado, coladoEm: antigos.get(l.url)!.coladoEm }));
      const novo = { ...agente, area: v.area, nome: v.nome, prompt: v.prompt, links, ativo: v.ativo };
      const erro = await grava(lista.map((a) => (a.id === agente.id ? novo : a)));
      return erro ? resp({ erro: "Não consegui salvar." }, 500) : resp({ ok: true, agente: novo });
    }
    if (acao === "ligar") {
      const novo = { ...agente, ativo: c?.ativo === true };
      const erro = await grava(lista.map((a) => (a.id === agente.id ? novo : a)));
      return erro ? resp({ erro: "Não consegui salvar." }, 500) : resp({ ok: true, agente: novo });
    }
    if (acao === "excluir") {
      const erro = await grava(lista.filter((a) => a.id !== agente.id));
      if (erro) return resp({ erro: "Não consegui excluir." }, 500);
      await apagarRelatorios(agente.id);
      return resp({ ok: true });
    }
    if (acao === "colar") {
      const v = validarLinkAgente(c?.url);
      if (!v.ok || !agente.links.some((l) => l.url === v.url)) return resp({ erro: "Esse link não faz parte do agente." }, 400);
      const texto = String(c?.colado ?? "").replace(/\r/g, "").trim().slice(0, MAX_COLADO);
      const hoje = new Date().toISOString().slice(0, 10);
      const novo = { ...agente, links: agente.links.map((l) => (l.url === v.url ? { ...l, colado: texto, coladoEm: texto ? hoje : "" } : l)) };
      const erro = await grava(lista.map((a) => (a.id === agente.id ? novo : a)));
      return erro ? resp({ erro: "Não consegui salvar." }, 500) : resp({ ok: true, agente: novo });
    }
    if (acao === "executar") {
      const chave = (process.env.ANTHROPIC_API_KEY || "").trim();
      if (!chave) return resp({ erro: "Os agentes ainda não foram ativados: falta configurar a chave da IA. Avise o gestor." }, 503);
      if (!cron) {
        if (passouDoLimite(u.email)) return resp({ erro: "Muitas execuções seguidas. Espere alguns minutos." }, 429);
        if (Date.now() - (ultimas.get(agente.id) || 0) < 60000) return resp({ erro: "Esse agente acabou de rodar. Espere um minuto." }, 429);
        ultimas.set(agente.id, Date.now());
      }
      const relatorio = await executarAgente(agente, chave);
      return resp({ ok: true, relatorio });
    }
    return resp({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    console.error("Erro em POST /api/agentes:", acao, String(e?.message || e).slice(0, 200));
    const msg = String(e?.message || "");
    // mensagens já escritas para a pessoa (começam com letra maiúscula e não trazem detalhes técnicos de rede)
    return resp({ erro: msg && msg.length < 240 ? msg : "Não consegui concluir agora. Tente de novo em instantes." }, 502);
  }
}
