// Extensão do robô no Chrome + caixa de entrada do app.
//  GET  ?acao=perfil                          -> { email, nome, funcao }                 (a extensão confere o login)
//  GET  ?acao=caixa                           -> { itens }                               (o app mostra o que a extensão enviou)
//  POST { acao: "perguntar", mensagens, paginas }   -> { resposta, posts, acoes, funcao }  (a IA lê as abas escolhidas)
//  POST { acao: "executar", tipo, dados }           -> cria a tarefa ou põe o post/link na caixa do app (só depois de a pessoa confirmar)
//  POST { acao: "dispensar", id }                   -> tira um item da caixa
// A sessão vem do proxy.ts (cookie do app ou "Authorization: Bearer" da extensão); a extensão NUNCA recebe a chave da IA nem mexe nas abas.
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { carregarBanco } from "../../../lib/roboBanco";
import { acessoTotal, funcaoDe, robVeTudo } from "../../../lib/perfis";
import { nomeDeExibicao } from "../../../lib/nomesBase";
import { conversar, limparMensagens, promptDoSistema } from "../../../lib/roboIA";
import { criaPosts, sanearPostProposto } from "../../../lib/roboFuncao";
import { textoDoTreino } from "../../../lib/mktTreinoServidor";
import type { EscopoRobo } from "../../../lib/roboDados";
import { emailDaSessao } from "../../../lib/authServidor";
import { agoraSP } from "../../../lib/tarefas";
import { linhaDaTarefaPropria, type FormTarefaPropria } from "../../../lib/tarefasPessoais";
import { blocoPaginas, chaveDaCaixa, limparCaixa, limparPaginas, sanearConcorrente, sanearTarefa, sanearVarredura, MAX_ITENS_CAIXA, type ItemCaixa } from "../../../lib/extensao";
import { gravarChave, lerChave, paraJson } from "../../../lib/adsImportDb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

const usos = new Map<string, number[]>();
function passouDoLimite(email: string): boolean {
  const agora = Date.now(), lista = (usos.get(email) || []).filter((t) => agora - t < 10 * 60000);
  if (lista.length >= 20) { usos.set(email, lista); return true; }
  lista.push(agora); usos.set(email, lista);
  return false;
}

async function quem(req: Request) {
  const email = emailDaSessao(req);
  if (!email) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email, perfil").ilike("email", email).maybeSingle();
  if (!data) return null;
  const perfil = String((data as any).perfil || "");
  return { email, perfil, funcao: funcaoDe(perfil), nome: (nomeDeExibicao(email) || "").split(" ")[0] || "" };
}

const lerCaixa = async (email: string): Promise<ItemCaixa[]> => limparCaixa(paraJson(await lerChave(supabase, chaveDaCaixa(email))));
const gravarCaixa = (email: string, itens: ItemCaixa[]) => gravarChave(supabase, chaveDaCaixa(email), JSON.stringify(limparCaixa(itens)));

export async function GET(req: Request) {
  const u = await quem(req);
  if (!u) return resp({ erro: "Entre no app." }, 401);
  const acao = new URL(req.url).searchParams.get("acao");
  if (acao === "perfil") return resp({ email: u.email, nome: u.nome, funcao: u.funcao, criaPosts: criaPosts(u.funcao) });
  if (acao === "caixa") return resp({ itens: await lerCaixa(u.email) });
  return resp({ erro: "Ação desconhecida." }, 400);
}

export async function POST(req: Request) {
  const u = await quem(req);
  if (!u) return resp({ erro: "Entre no app." }, 401);
  let c: any; try { c = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  const agora = new Date();

  try {
    if (c?.acao === "executar") {
      const hoje = agoraSP(agora).data;
      if (c.tipo === "criar_tarefa") {
        const v = sanearTarefa(c.dados, hoje); if (!v.ok) return resp({ erro: v.erro }, 400);
        const a = v.acao;
        const form: FormTarefaPropria = { titulo: a.titulo, descricao: a.origem ? `${a.descricao}${a.descricao ? "\n\n" : ""}Origem: ${a.origem}` : a.descricao, prioridade: a.prioridade, tipo: "prazo", data_entrega: a.data_entrega, hora_entrega: "", ciclo: "diaria", ciclo_dia_semana: 1, avisoValor: "", avisoUnidade: "1" };
        const { data, error } = await supabase.from("home_tarefas").insert({ ...linhaDaTarefaPropria(form, u.email), criado_por: u.email, concluida: false }).select("id").single();
        if (error) return resp({ erro: "Não consegui criar a tarefa: " + error.message }, 500);
        return resp({ ok: true, mensagem: `Tarefa criada para ${a.data_entrega.split("-").reverse().join("/")}. Ela já aparece no Início do app.`, id: (data as any)?.id ?? null });
      }
      if (c.tipo === "enviar_post") {
        if (!criaPosts(u.funcao)) return resp({ erro: "Posts são só para Marketing e Administradores." }, 403);
        const v = sanearPostProposto(c.dados); if (!v.ok) return resp({ erro: v.erro }, 400);
        const item: ItemCaixa = { id: crypto.randomUUID().slice(0, 12), tipo: "post", titulo: v.post.titulo, dados: v.post, em: Date.now() };
        const erro = await gravarCaixa(u.email, [item, ...(await lerCaixa(u.email))]);
        if (erro) return resp({ erro: "Não consegui enviar ao app agora." }, 500);
        return resp({ ok: true, mensagem: "Enviado ao app. Abra o robô no Hub: o post está na caixa da extensão, com os botões do IA Posts." });
      }
      if (c.tipo === "salvar_concorrente") {
        const v = sanearConcorrente(c.dados); if (!v.ok) return resp({ erro: v.erro }, 400);
        const item: ItemCaixa = { id: crypto.randomUUID().slice(0, 12), tipo: "concorrente", titulo: v.acao.titulo || v.acao.url, dados: { url: v.acao.url, titulo: v.acao.titulo, nota: v.acao.nota }, em: Date.now() };
        const erro = await gravarCaixa(u.email, [item, ...(await lerCaixa(u.email))]);
        if (erro) return resp({ erro: "Não consegui enviar ao app agora." }, 500);
        return resp({ ok: true, mensagem: "Enviado ao app. No robô do Hub, o link espera na caixa da extensão para abrir o Monitor de concorrentes." });
      }
      if (c.tipo === "salvar_varredura") {
        const v = sanearVarredura(c.dados); if (!v.ok) return resp({ erro: v.erro }, 400);
        const d = v.dados;
        const item: ItemCaixa = { id: crypto.randomUUID().slice(0, 12), tipo: "varredura", titulo: `${d.rotulo}: ${d.itens.length}`, dados: d, em: Date.now() };
        // só a varredura mais recente de cada tipo fica na caixa (a lista é grande e a anterior fica velha)
        const resto = (await lerCaixa(u.email)).filter((x) => !(x.tipo === "varredura" && x.dados?.fonte === d.fonte));
        const erro = await gravarCaixa(u.email, [item, ...resto]);
        if (erro) return resp({ erro: "Não consegui enviar ao app agora." }, 500);
        return resp({ ok: true, mensagem: `Lista enviada ao app (${d.itens.length} anúncios). Abra o robô no Hub: ela está na caixa da extensão.` });
      }
      return resp({ erro: "Ação desconhecida." }, 400);
    }

    if (c?.acao === "dispensar") {
      const itens = await lerCaixa(u.email);
      const erro = await gravarCaixa(u.email, itens.filter((x) => x.id !== String(c.id)));
      return erro ? resp({ erro: "Não consegui atualizar a caixa." }, 500) : resp({ ok: true });
    }

    if (c?.acao !== "perguntar") return resp({ erro: "Ação desconhecida." }, 400);

    const { data: cfg } = await supabase.from("config_regras_tiny").select("campo, coluna").eq("campo", "robo_ia_ativo").maybeSingle();
    if (cfg && String((cfg as any).coluna) === "0") return resp({ erro: "O assistente está desligado no momento." }, 403);
    const chave = (process.env.ANTHROPIC_API_KEY || "").trim();
    if (!chave) return resp({ erro: "O assistente ainda não foi ativado: falta configurar a chave da IA. Avise o gestor." }, 503);
    const mensagens = limparMensagens(c?.mensagens);
    if (!mensagens.length || mensagens[mensagens.length - 1].role !== "user") return resp({ erro: "Escreva uma pergunta." }, 400);
    if (passouDoLimite(u.email)) return resp({ erro: "Você fez muitas perguntas seguidas. Espere alguns minutos e tente de novo." }, 429);

    let canais: string[] | null = null;
    if (!robVeTudo(u.perfil)) {
      const { data: map } = await supabase.from("home_responsaveis_canais").select("email, canal").ilike("email", u.email);
      canais = ((map as any[]) || []).map((m) => String(m.canal || "").trim()).filter(Boolean);
    }
    const escopo: EscopoRobo = { email: u.email, canais };
    const paginas = limparPaginas(c?.paginas);
    const sistemaBase = promptDoSistema({ nome: u.nome, escopo, agora, funcao: u.funcao, treino: criaPosts(u.funcao) ? await textoDoTreino({ exemplos: 6, evitar: 5, limite: 6000 }) : "" });
    const db = await carregarBanco();
    const r = await conversar({ apiKey: chave, sistema: sistemaBase + blocoPaginas(paginas) + "\nNeste modo você responde dentro do painel lateral estreito do Chrome: respostas curtas. Não crie arquivos de apresentação aqui.", mensagens, contexto: { db, escopo, agora, funcao: u.funcao, extensao: true } });
    return resp({ resposta: r.texto, funcao: u.funcao, paginasLidas: paginas.length, ...(r.posts.length ? { posts: r.posts } : {}), ...(r.acoes.length ? { acoes: r.acoes } : {}), ...(r.semWeb ? { semWeb: true } : {}) });
  } catch (e: any) {
    console.error("Erro em /api/extensao:", String(e?.message || e).slice(0, 200));
    const detalhe = acessoTotal(u.perfil) ? String(e?.message || "erro desconhecido").slice(0, 240) : "";
    return resp({ erro: `Não consegui responder agora. Tente de novo em instantes.${detalhe ? ` (${detalhe})` : ""}` }, 502);
  }
}
