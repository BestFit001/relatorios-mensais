// Agentes do robozinho (somente servidor): guarda agentes e relatórios em config_regras_tiny (sem migração), lê os links,
// junta postagens do Marketing + dados dos canais e pede à IA o relatório do dia (ferramenta entregar_relatorio).
import { supabase } from "./supabase";
import { acessoTotal } from "./perfis";
import { nomeDeExibicao } from "./nomesBase";
import { gravarChave, lerChave, paraJson } from "./adsImportDb";
import { agoraSP } from "./tarefas";
import { carregarBanco } from "./roboBanco";
import { chamarClaude, executarFerramenta, FERRAMENTAS, periodosNomeados } from "./roboIA";
import type { EscopoRobo } from "./roboDados";
import {
  FERRAMENTA_RELATORIO, MAX_AGENTES_PADRAO, MAX_IMAGENS, canalDoHost, extrairDaPagina, hojeIso, juntarHistorico, limparListaAgentes, montarPedidoAgente,
  promptDoSistemaAgente, sanearRelatorio, validarLinkAgente, type Agente, type FonteLida, type LinkRelatorio, type PostParaAgente, type RelatorioAgente,
} from "./agentes";

const PREFIXO_DONO = "agentes_u_";
const kDono = (email: string) => PREFIXO_DONO + email.trim().toLowerCase();
const kRel = (id: string) => "agente_rel_" + id;
const K_LIMITE = "agentes_limite";

export async function lerAgentesDe(email: string): Promise<Agente[]> {
  return limparListaAgentes(paraJson(await lerChave(supabase, kDono(email))), email.trim().toLowerCase());
}
export async function salvarAgentesDe(email: string, lista: Agente[]): Promise<string | null> {
  const enxuto = lista.map(({ dono: _d, ...a }) => a);
  return gravarChave(supabase, kDono(email), JSON.stringify(enxuto));
}
/** Todos os agentes de todos os donos (cron e administrador). */
export async function todosAgentes(): Promise<Agente[]> {
  const { data } = await supabase.from("config_regras_tiny").select("campo, coluna").like("campo", PREFIXO_DONO + "%");
  const out: Agente[] = [];
  for (const l of (data as any[]) || []) {
    const dono = String(l.campo || "").slice(PREFIXO_DONO.length);
    out.push(...limparListaAgentes(paraJson(l.coluna), dono));
  }
  return out;
}
export async function lerLimite(): Promise<number> {
  const n = Number(await lerChave(supabase, K_LIMITE));
  return Number.isFinite(n) && n >= 1 && n <= 50 ? Math.floor(n) : MAX_AGENTES_PADRAO;
}
export const salvarLimite = (n: number) => gravarChave(supabase, K_LIMITE, String(n));

export async function lerRelatorios(id: string): Promise<RelatorioAgente[]> {
  const j = paraJson(await lerChave(supabase, kRel(id)));
  return Array.isArray(j) ? j.slice(0, 30) : [];
}
export const apagarRelatorios = async (id: string) => { try { await supabase.from("config_regras_tiny").delete().eq("campo", kRel(id)); } catch { /* sem histórico: ok */ } };

// ---------------- leitura dos links ----------------
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MAX_BYTES_PAGINA = 600000;

/** Abre a página pública. Cada redirecionamento é conferido de novo contra a lista de sites (nada de pular para outro endereço). */
export async function lerPagina(urlInicial: string): Promise<{ situacao: "lido" | "bloqueado" | "erro"; titulo: string; descricao: string; texto: string; nota: string }> {
  let url = urlInicial;
  try {
    for (let salto = 0; salto < 4; salto++) {
      const v = validarLinkAgente(url);
      if (!v.ok) return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: "Redirecionou para um site não permitido." };
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
      let res: Response;
      try { res = await fetch(v.url, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9", Accept: "text/html,application/xhtml+xml" } }); }
      finally { clearTimeout(t); }
      if (res.status >= 300 && res.status < 400) {
        const prox = res.headers.get("location"); if (!prox) return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: "Redirecionamento sem destino." };
        url = new URL(prox, v.url).toString(); continue;
      }
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 451) return { situacao: "bloqueado", titulo: "", descricao: "", texto: "", nota: `O site bloqueou o servidor (HTTP ${res.status}).` };
      if (!res.ok) return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: `O site respondeu HTTP ${res.status}.` };
      const tipo = res.headers.get("content-type") || "";
      if (!/html|text/i.test(tipo)) return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: "O link não é uma página de texto." };
      const reader = res.body?.getReader(); let bytes = 0; const partes: Uint8Array[] = [];
      if (reader) { for (;;) { const { done, value } = await reader.read(); if (done) break; bytes += value.length; partes.push(value); if (bytes > MAX_BYTES_PAGINA) { await reader.cancel().catch(() => {}); break; } } }
      const html = Buffer.concat(partes.map((p) => Buffer.from(p))).toString("utf8");
      const pg = extrairDaPagina(html);
      if (pg.bloqueada) return { situacao: "bloqueado", titulo: pg.titulo, descricao: "", texto: "", nota: "A página exige login ou verificação, então o conteúdo não veio." };
      return { situacao: "lido", titulo: pg.titulo, descricao: pg.descricao, texto: pg.texto, nota: "" };
    }
    return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: "Redirecionamentos demais." };
  } catch (e: any) {
    return { situacao: "erro", titulo: "", descricao: "", texto: "", nota: e?.name === "AbortError" ? "O site demorou demais para responder." : "Não consegui abrir o link." };
  }
}

async function lerFontes(a: Agente): Promise<{ fontes: FonteLida[]; links: LinkRelatorio[] }> {
  const lidos = await Promise.all(a.links.map(async (l) => {
    const canal = canalDoHost(new URL(l.url).hostname) || "loja";
    const p = await lerPagina(l.url);
    if (p.situacao === "lido") return { f: { url: l.url, rotulo: l.rotulo, canal, situacao: "lido", titulo: p.titulo, descricao: p.descricao, texto: p.texto } as FonteLida, r: { url: l.url, rotulo: l.rotulo, situacao: "lido", nota: "" } as LinkRelatorio };
    if (l.colado) return { f: { url: l.url, rotulo: l.rotulo, canal, situacao: "colado", titulo: "", descricao: "", texto: l.colado } as FonteLida, r: { url: l.url, rotulo: l.rotulo, situacao: "colado", nota: `Usei o texto colado${l.coladoEm ? " em " + l.coladoEm.split("-").reverse().join("/") : ""}. ${p.nota}`.trim() } as LinkRelatorio };
    return { f: { url: l.url, rotulo: l.rotulo, canal, situacao: p.situacao, titulo: "", descricao: "", texto: "" } as FonteLida, r: { url: l.url, rotulo: l.rotulo, situacao: p.situacao, nota: p.nota } as LinkRelatorio };
  }));
  return { fontes: lidos.map((x) => x.f), links: lidos.map((x) => x.r) };
}

// ---------------- postagens do Marketing ----------------
async function lerPostagens(): Promise<{ posts: (PostParaAgente & { url: string; imagem: boolean })[]; ideias: PostParaAgente[] }> {
  const [p, i] = await Promise.all([
    supabase.from("marketing_postagens").select("id, dia_semana, semana_tipo, formato, tipo_midia, url_arquivo, legenda, created_at").order("created_at", { ascending: false }).limit(40),
    supabase.from("marketing_ideias").select("id, dia_semana, semana_tipo, formato, tipo_midia, legenda, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  const conv = (x: any): PostParaAgente => ({ id: String(x.id), dia: String(x.dia_semana || ""), formato: String(x.formato || ""), midia: x.tipo_midia === "video" ? "vídeo" : "imagem", legenda: String(x.legenda || ""), semana: x.semana_tipo === "proxima" ? "próxima semana" : x.semana_tipo === "atual" ? "semana atual" : String(x.semana_tipo || "") });
  const posts = ((p.data as any[]) || []).map((x) => ({ ...conv(x), url: String(x.url_arquivo || ""), imagem: x.tipo_midia !== "video" && /^https:\/\//.test(String(x.url_arquivo || "")) }));
  return { posts, ideias: ((i.data as any[]) || []).map(conv) };
}

// ---------------- execução ----------------
const LIMITE_MS = 55000;
const MAX_RODADAS = 6;

async function usuarioEEscopo(email: string): Promise<{ escopo: EscopoRobo; nome: string } | null> {
  const { data: u } = await supabase.from("usuarios_permissoes").select("email, perfil").ilike("email", email).maybeSingle();
  if (!u) return null;
  let canais: string[] | null = null;
  if (!acessoTotal((u as any).perfil)) {
    const { data: map } = await supabase.from("home_responsaveis_canais").select("email, canal").ilike("email", email);
    canais = ((map as any[]) || []).map((m) => String(m.canal || "").trim()).filter(Boolean);
  }
  return { escopo: { email, canais }, nome: (nomeDeExibicao(email) || "").split(" ")[0] || "" };
}

/** Roda um agente agora, guarda o relatório (um por dia) e devolve. Lança erro com mensagem já amigável. */
export async function executarAgente(a: Agente, apiKey: string, agora = new Date()): Promise<RelatorioAgente> {
  const u = await usuarioEEscopo(a.dono);
  if (!u) throw new Error("O dono deste agente não está mais cadastrado.");
  const hoje = agoraSP(agora).data;
  const prazo = Date.now() + LIMITE_MS;
  const [{ fontes, links }, { posts, ideias }, historico, db] = await Promise.all([lerFontes(a), a.area === "marketing" ? lerPostagens() : Promise.resolve({ posts: [], ideias: [] }), lerRelatorios(a.id), carregarBanco()]);
  const anterior = historico.find((r) => r.dia !== hoje) || null;

  const textoPedido = montarPedidoAgente({ agente: a, fontes, posts, ideias, anterior });
  const imagens = posts.filter((p) => p.imagem).slice(0, MAX_IMAGENS);
  const conteudo: any[] = [{ type: "text", text: textoPedido }];
  for (const im of imagens) { conteudo.push({ type: "text", text: `Imagem do post id ${im.id}:` }, { type: "image", source: { type: "url", url: im.url } }); }

  const canais = u.escopo.canais === null ? "todos os canais de e-commerce" : u.escopo.canais.length ? u.escopo.canais.join(", ") : "nenhum canal vinculado";
  const sistema = promptDoSistemaAgente({ agente: a, nomeDono: u.nome, hoje, canais, periodos: periodosNomeados(agora) });
  const ferramentas = [...FERRAMENTAS.filter((f) => f.name !== "criar_apresentacao" && f.name !== "minha_produtividade" && f.name !== "minhas_tarefas"), FERRAMENTA_RELATORIO];
  const msgs: any[] = [{ role: "user", content: conteudo }];
  const idsValidos = new Set(posts.map((p) => p.id));

  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    const restante = prazo - Date.now();
    if (restante < 4000) throw new Error("O agente demorou demais. Tente rodar de novo.");
    const j = await chamarClaude({ apiKey, sistema, mensagens: msgs, ferramentas, restanteMs: restante, maxTokens: 5000 });
    const blocos: any[] = Array.isArray(j?.content) ? j.content : [];
    const pedidos = blocos.filter((b) => b?.type === "tool_use");
    const entrega = pedidos.find((b) => b.name === "entregar_relatorio");
    if (entrega) {
      const rel = sanearRelatorio(entrega.input, { dia: hoje, geradoEm: agora.toISOString(), links, postIdsValidos: idsValidos });
      if (!rel.resumo) throw new Error("O agente não conseguiu montar o relatório. Tente de novo.");
      await gravarRelatorio(a, rel, historico);
      return rel;
    }
    if (j?.stop_reason === "tool_use" && pedidos.length) {
      msgs.push({ role: "assistant", content: blocos });
      const resultados: any[] = [];
      for (const b of pedidos) {
        const out = await executarFerramenta(String(b.name), b.input, { db, escopo: u.escopo, agora });
        let txt = JSON.stringify(out); if (txt.length > 20000) txt = txt.slice(0, 20000) + "…(cortado)";
        resultados.push({ type: "tool_result", tool_use_id: b.id, content: txt });
      }
      msgs.push({ role: "user", content: resultados });
      continue;
    }
    // a IA respondeu só com texto: aproveita como resumo
    const texto = blocos.filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("").trim();
    if (texto) {
      const rel = sanearRelatorio({ resumo: texto.slice(0, 1200), analise: texto.slice(1200) }, { dia: hoje, geradoEm: agora.toISOString(), links, postIdsValidos: idsValidos });
      await gravarRelatorio(a, rel, historico);
      return rel;
    }
    throw new Error("O agente não trouxe resposta. Tente de novo.");
  }
  throw new Error("O agente não conseguiu fechar o relatório. Tente de novo.");
}

async function gravarRelatorio(a: Agente, rel: RelatorioAgente, historico: RelatorioAgente[]) {
  const erro = await gravarChave(supabase, kRel(a.id), JSON.stringify(juntarHistorico(historico, rel)));
  if (erro) throw new Error("Montei o relatório, mas não consegui guardar: " + erro.slice(0, 120));
  const lista = await lerAgentesDe(a.dono);
  const alvo = lista.find((x) => x.id === a.id);
  if (alvo) { alvo.ultimoDia = rel.dia; await salvarAgentesDe(a.dono, lista); }
}

export { hojeIso };
