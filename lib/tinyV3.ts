// Conexão do app com a API v3 do Tiny (OAuth 2). SÓ SERVIDOR.
// - Client ID e Client Secret ficam nas variáveis da Vercel (Client_ID_V3 e Client_Secret_V3); nunca no código nem no banco.
// - Os tokens (acesso: 4 h; renovação: 1 dia) ficam na tabela tiny_v3_conexao, criptografados com uma chave derivada do Client Secret,
//   numa tabela com RLS sem políticas (só a chave de serviço, no servidor, acessa). Nada disso é escrito em log nem devolvido à tela.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { supabaseServidor } from "./concorrentes/servidor";
import { CONTAS, type ContaTiny } from "./contasTiny";

const URL_AUTORIZAR = "https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth";
const URL_TOKEN = "https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token";
export const API_V3 = "https://api.tiny.com.br/public-api/v3";
const MARGEM_MS = 2 * 60 * 1000;   // renova o token de acesso quando faltar menos que isso

export interface DadosConexao { acesso: string; acessoExp: number; renovacao: string; renovacaoExp: number; conta?: string | null; conectadoEm: number }
/** `conta` define de qual aplicativo (Client Secret) vem a chave que cifra os tokens; sem ela vale a GCA. */
export interface Repositorio { conta?: ContaTiny; ler(): Promise<string | null>; gravar(texto: string): Promise<void> }

/** Variável da Vercel da conta. A GCA usa os nomes de sempre; a Best Fit aceita Client_ID_V3_BEST / Client_Secret_V3_BEST ou qualquer nome parecido que tenha "best" (maiúsculas e "Cliente" no lugar de "Client" também valem). */
function variavel(conta: ContaTiny, tipo: "id" | "segredo"): string {
  const exata = process.env[CONTAS[conta].variaveis[tipo]];
  if (exata) return exata;
  if (conta === "gca") return "";
  const padrao = tipo === "id" ? /client[e]?[_-]?id/i : /client[e]?[_-]?secret/i;
  for (const [k, v] of Object.entries(process.env)) if (v && padrao.test(k) && /best/i.test(k)) return v;
  return "";
}
export const clientId = (conta: ContaTiny = "gca") => variavel(conta, "id");
const clientSecret = (conta: ContaTiny = "gca") => variavel(conta, "segredo");
export const configurado = (conta: ContaTiny = "gca") => !!(clientId(conta) && clientSecret(conta));
export const temChaveDeServico = () => !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Endereço do site (para montar o redirect_uri e os redirecionamentos). */
export function origemDoSite(req: Request): string {
  if (process.env.TINY_V3_SITE) return process.env.TINY_V3_SITE.replace(/\/$/, "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host;
  const proto = req.headers.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
export const redirectUri = (req: Request) => `${origemDoSite(req)}/api/tiny-v3/callback`;

export function urlDeAutorizacao(req: Request, estado: string, conta: ContaTiny = "gca"): string {
  const q = new URLSearchParams({ client_id: clientId(conta), redirect_uri: redirectUri(req), scope: "openid", response_type: "code", state: estado });
  return `${URL_AUTORIZAR}?${q.toString()}`;
}

// ---------------------------------------------------------------- criptografia dos tokens
const chave = (conta: ContaTiny) => createHash("sha256").update(clientSecret(conta) + "|tiny-v3-tokens").digest();
export function cifrar(texto: string, conta: ContaTiny = "gca"): string {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", chave(conta), iv);
  const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), dados].map((b) => b.toString("base64url")).join(".");
}
export function decifrar(texto: string, conta: ContaTiny = "gca"): string | null {
  try {
    const [iv, tag, dados] = texto.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", chave(conta), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
  } catch { return null; }
}

/** Onde a conexão de cada conta fica guardada (tiny_v3_conexao, uma linha por conta). */
export const repositorioDa = (conta: ContaTiny): Repositorio => ({
  conta,
  async ler() {
    const { data, error } = await supabaseServidor().from("tiny_v3_conexao").select("dados").eq("id", CONTAS[conta].idConexao).maybeSingle();
    if (error) throw new Error("Não consegui ler a conexão salva: " + error.message);
    return (data as any)?.dados ?? null;
  },
  async gravar(texto) {
    const { error } = await supabaseServidor().from("tiny_v3_conexao").upsert({ id: CONTAS[conta].idConexao, dados: texto, atualizado_em: new Date().toISOString() }, { onConflict: "id" });
    if (error) throw new Error("Não consegui salvar a conexão: " + error.message);
  },
});
export const repositorioPadrao: Repositorio = repositorioDa("gca");

export async function lerConexao(repo: Repositorio = repositorioPadrao): Promise<DadosConexao | null> {
  const t = await repo.ler(); if (!t) return null;
  const j = decifrar(t, repo.conta ?? "gca"); if (!j) return null;
  try { return JSON.parse(j) as DadosConexao; } catch { return null; }
}
export const guardarConexao = (d: DadosConexao, repo: Repositorio = repositorioPadrao) => repo.gravar(cifrar(JSON.stringify(d), repo.conta ?? "gca"));

// ---------------------------------------------------------------- troca de código e renovação
interface RespostaToken { access_token?: string; refresh_token?: string; expires_in?: number; refresh_expires_in?: number; error?: string; error_description?: string }
async function pedirToken(campos: Record<string, string>, conta: ContaTiny = "gca"): Promise<RespostaToken> {
  const r = await fetch(URL_TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId(conta), client_secret: clientSecret(conta), ...campos }), signal: AbortSignal.timeout(20000) });
  const j = (await r.json().catch(() => ({}))) as RespostaToken;
  if (!r.ok || !j.access_token) throw new Error(`O Tiny recusou a autorização${j.error ? ` (${j.error}${j.error_description ? ": " + j.error_description : ""})` : ` (HTTP ${r.status})`}.`);
  return j;
}
const paraDados = (j: RespostaToken, anterior?: DadosConexao | null): DadosConexao => ({
  acesso: j.access_token!, acessoExp: Date.now() + (Number(j.expires_in) || 14400) * 1000,
  renovacao: j.refresh_token || anterior?.renovacao || "", renovacaoExp: Date.now() + (Number(j.refresh_expires_in) || 86400) * 1000,
  conta: anterior?.conta ?? null, conectadoEm: anterior?.conectadoEm ?? Date.now(),
});

export async function trocarCodigo(codigo: string, redirect: string, conta: ContaTiny = "gca"): Promise<DadosConexao> {
  return paraDados(await pedirToken({ grant_type: "authorization_code", redirect_uri: redirect, code: codigo }, conta));
}

export type ResultadoToken = { token: string; dados: DadosConexao } | { erro: "nao_conectado" | "venceu" };
const renovacoesEmCurso = new Map<string, Promise<ResultadoToken>>();
/**
 * Token de acesso válido: renova sozinho quando está para vencer. "venceu" = a renovação também expirou; é preciso conectar de novo.
 * Cada renovação emite um refresh token novo e invalida o anterior, então duas renovações ao mesmo tempo se atropelam: aqui uma só renova por vez
 * (pedidos simultâneos esperam a mesma renovação) e, se outro pedido já renovou depois do token que o Tiny recusou (`recusado`), usa o token novo.
 */
export async function tokenDeAcesso(repo: Repositorio = repositorioPadrao, forcarRenovar = false, recusado?: string): Promise<ResultadoToken> {
  const d = await lerConexao(repo);
  if (!d) return { erro: "nao_conectado" };
  if (!forcarRenovar && d.acessoExp - Date.now() > MARGEM_MS) return { token: d.acesso, dados: d };
  if (forcarRenovar && recusado && d.acesso !== recusado && d.acessoExp - Date.now() > MARGEM_MS) return { token: d.acesso, dados: d };
  if (!d.renovacao || d.renovacaoExp <= Date.now()) return { erro: "venceu" };
  const conta = repo.conta ?? "gca";
  const emCurso = renovacoesEmCurso.get(conta);
  if (emCurso) return emCurso;
  const renovacao = (async (): Promise<ResultadoToken> => {
    try {
      const novo = paraDados(await pedirToken({ grant_type: "refresh_token", refresh_token: d.renovacao }, conta), d);
      await guardarConexao(novo, repo);
      return { token: novo.acesso, dados: novo };
    } catch { return { erro: "venceu" }; }
    finally { renovacoesEmCurso.delete(conta); }
  })();
  renovacoesEmCurso.set(conta, renovacao);
  return renovacao;
}

// ---------------------------------------------------------------- chamadas à API
export type RespostaV3 = { ok: true; json: any } | { ok: false; motivo: "nao_conectado" | "venceu" | "sem_acesso" | "limite" | "erro"; status?: number; mensagem?: string; esperarS?: number };
/** Detalhes de validação que o Tiny devolve (lista de campo/mensagem), em texto curto. */
function detalhesDoErro(corpo: any): string {
  const lista: any[] = Array.isArray(corpo?.detalhes) ? corpo.detalhes : Array.isArray(corpo?.errors) ? corpo.errors : Array.isArray(corpo?.erros) ? corpo.erros : [];
  return lista.map((d) => (typeof d === "string" ? d : [d?.campo ?? d?.field ?? d?.path, d?.mensagem ?? d?.message].filter(Boolean).join(": "))).filter(Boolean).slice(0, 6).join(" | ");
}
export interface InitV3 { metodo?: "GET" | "POST" | "PUT" | "DELETE"; corpo?: unknown; /** tempo máximo de espera por esta chamada (padrão 25 s) */ timeoutMs?: number }
export async function chamarV3(caminho: string, consulta: Record<string, string | number> = {}, repo: Repositorio = repositorioPadrao, init: InitV3 = {}): Promise<RespostaV3> {
  let t = await tokenDeAcesso(repo);
  const metodo = init.metodo || "GET";
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    if ("erro" in t) return { ok: false, motivo: t.erro };
    const q = new URLSearchParams(Object.entries(consulta).map(([k, v]) => [k, String(v)]));
    const headers: Record<string, string> = { Authorization: `Bearer ${t.token}`, Accept: "application/json" };
    if (init.corpo !== undefined) headers["Content-Type"] = "application/json";
    const r = await fetch(`${API_V3}${caminho}${q.toString() ? "?" + q.toString() : ""}`, { method: metodo, headers, body: init.corpo !== undefined ? JSON.stringify(init.corpo) : undefined, signal: AbortSignal.timeout(init.timeoutMs ?? 25000) });
    if (r.status === 401 && tentativa === 0) { t = await tokenDeAcesso(repo, true, t.token); continue; }
    // 401 depois de renovar o token = o aplicativo não tem permissão para esse módulo (não é conexão vencida)
    if (r.status === 401) {
      const corpo: any = await r.json().catch(() => null);
      const detalhe = String(corpo?.mensagem || corpo?.message || corpo?.detail || corpo?.error_description || corpo?.error || "").slice(0, 200);
      return { ok: false, motivo: "sem_acesso", status: 401, mensagem: `O Tiny recusou o acesso (401)${detalhe ? ": " + detalhe : ""}.` };
    }
    if (r.status === 403) {
      const texto = await r.text().catch(() => "");
      let corpo: any = null; try { corpo = JSON.parse(texto); } catch { /* corpo não é JSON */ }
      const dito = String(corpo?.mensagem || corpo?.message || corpo?.detail || corpo?.error_description || corpo?.error || (texto && !corpo ? texto : "")).replace(/\s+/g, " ").trim().slice(0, 200);
      return { ok: false, motivo: "sem_acesso", status: 403, mensagem: `O Tiny não deixou fazer isso (403)${dito ? ": " + dito : " e não explicou o motivo"}.` };
    }
    if (r.status === 429) return { ok: false, motivo: "limite", status: 429, esperarS: Number(r.headers.get("retry-after")) || 60 };
    const json = await r.json().catch(() => null);
    if (!r.ok) {
      const base = String(json?.mensagem || json?.message || json?.detail || `HTTP ${r.status}`);
      const det = detalhesDoErro(json);
      return { ok: false, motivo: "erro", status: r.status, mensagem: (det ? `${base} (${det})` : base).slice(0, 500) };
    }
    return { ok: true, json };
  }
  return { ok: false, motivo: "erro" };
}

/**
 * O que o token de acesso guardado diz ter de permissão (escopos e papéis do próprio token; o token em si nunca sai daqui).
 * Serve para explicar um 403: se a permissão de escrita foi liberada no Tiny depois da conexão, o token antigo não a traz e é preciso reconectar.
 */
export async function permissoesDoToken(repo: Repositorio): Promise<string | null> {
  try {
    const d = await lerConexao(repo); if (!d?.acesso) return null;
    const p = JSON.parse(Buffer.from(d.acesso.split(".")[1] || "", "base64url").toString("utf8"));
    const nomes = new Set<string>();
    String(p?.scope || "").split(/\s+/).filter(Boolean).forEach((s) => nomes.add(s));
    (p?.realm_access?.roles || []).forEach((s: any) => nomes.add(String(s)));
    Object.values(p?.resource_access || {}).forEach((v: any) => (v?.roles || []).forEach((s: any) => nomes.add(String(s))));
    const lista = [...nomes].filter((s) => !/^(offline_access|uma_authorization|default-roles-)/.test(s));
    const quando = d.conectadoEm ? new Date(d.conectadoEm - 3 * 3600e3).toISOString().slice(0, 16).replace("T", " ") : "";
    return `Conexão feita em ${quando || "data desconhecida"}; o token atual traz: ${lista.length ? lista.slice(0, 12).join(", ") : "nenhuma permissão listada"}.`;
  } catch { return null; }
}

/** Nome da conta ligada (para a tela confirmar que é a GCA). Aceita os nomes de campo mais prováveis. */
export const nomeDaConta = (info: any): string | null => {
  const c = info?.dados ?? info; const v = c?.fantasia ?? c?.nomeFantasia ?? c?.razaoSocial ?? c?.razao_social ?? c?.nome;
  return v ? String(v).trim() || null : null;
};
