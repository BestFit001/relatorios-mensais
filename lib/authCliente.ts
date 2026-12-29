// Sessão real no navegador (Supabase Auth). O supabase-js guarda e renova o token; aqui ele também vai para um cookie (bf_token), que o
// proxy.ts usa para liberar as rotas /api. Cookie SameSite=Strict: outros sites não conseguem usar a sessão.
import { supabase } from "./supabase";
import { gravarSessao } from "./sessaoUsuario";

export const COOKIE_TOKEN = "bf_token";
export const ROTAS_PUBLICAS = ["/login", "/definir-senha"];
export const ehRotaPublica = (caminho: string) => ROTAS_PUBLICAS.some((r) => caminho === r || caminho.startsWith(r + "/"));

let tokenExpiraEm = 0;   // ms

export function gravarCookie(session: { access_token: string; expires_at?: number | null } | null) {
  if (typeof document === "undefined") return;
  if (!session?.access_token) { document.cookie = `${COOKIE_TOKEN}=; path=/; max-age=0; SameSite=Strict`; tokenExpiraEm = 0; return; }
  const exp = (session.expires_at || Math.floor(Date.now() / 1000) + 3000) * 1000;
  tokenExpiraEm = exp;
  const seg = Math.max(60, Math.floor((exp - Date.now()) / 1000));
  const seguro = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_TOKEN}=${encodeURIComponent(session.access_token)}; path=/; max-age=${seg}; SameSite=Strict${seguro}`;
}

/** Garante um token novo no cookie antes de chamar /api (o supabase-js renova sozinho quando está perto de vencer). */
export async function garantirCookie(): Promise<boolean> {
  if (tokenExpiraEm - Date.now() > 90_000) return true;
  const { data } = await supabase.auth.getSession();
  gravarCookie(data.session);
  return !!data.session;
}

// Antes de qualquer fetch para /api do próprio site, confere se o cookie está em dia (evita 401 depois de a aba ficar parada).
if (typeof window !== "undefined" && !(window as any).__bfFetchAuth) {
  (window as any).__bfFetchAuth = true;
  const original = window.fetch.bind(window);
  window.fetch = async (entrada: any, init?: any) => {
    try {
      const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada?.url || "";
      const caminho = url.startsWith("/") ? url : url.startsWith(location.origin) ? url.slice(location.origin.length) : "";
      if (caminho.startsWith("/api/") && !caminho.startsWith("/api/acesso/")) await garantirCookie();
    } catch { /* segue sem renovar */ }
    return original(entrada, init);
  };
}

export type ResultadoEntrada = { ok: true } | { ok: false; erro: string };

/** Login com e-mail e senha + leitura das permissões do usuário. */
export async function entrar(email: string, senha: string): Promise<ResultadoEntrada> {
  const e = email.trim().toLowerCase();
  const { data, error } = await supabase.auth.signInWithPassword({ email: e, password: senha });
  if (error || !data.session) {
    const msg = String(error?.message || "").toLowerCase();
    if (msg.includes("banned") || msg.includes("disabled")) return { ok: false, erro: "Seu acesso está desativado. Fale com o administrador." };
    if (msg.includes("rate") || msg.includes("too many")) return { ok: false, erro: "Muitas tentativas. Espere alguns minutos e tente de novo." };
    return { ok: false, erro: "E-mail ou senha incorretos. Se é o seu primeiro acesso ou esqueceu a senha, peça um link ao administrador." };
  }
  return finalizarEntrada(e, data.session);
}

/** Depois de ter uma sessão do Auth (senha ou link de recuperação): guarda o cookie e lê as permissões do usuário. */
export async function finalizarEntrada(email: string, session: { access_token: string; expires_at?: number | null }): Promise<ResultadoEntrada> {
  const e = email.trim().toLowerCase();
  gravarCookie(session);
  const { data: linhas } = await supabase.from("usuarios_permissoes").select("id, email, perfil, paginas_permitidas, agendas").ilike("email", e).limit(1);
  const usuario = linhas?.[0];
  if (!usuario) {
    await sair(false);
    return { ok: false, erro: "Seu acesso não está liberado. Fale com o administrador." };
  }
  gravarSessao(usuario);
  return { ok: true };
}

/** "Esqueci a senha": o Supabase manda um link para o e-mail (serve também para o primeiro acesso do master). */
export async function pedirLinkPorEmail(email: string): Promise<string> {
  const e = email.trim().toLowerCase();
  if (!e || !e.includes("@")) return "Digite seu e-mail primeiro.";
  const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo: location.origin + "/definir-senha" });
  if (error) {
    const m = String(error.message || "").toLowerCase();
    return m.includes("rate") || m.includes("seconds") ? "Muitos pedidos seguidos. Espere alguns minutos e tente de novo." : "Não consegui enviar agora. Peça um link ao administrador.";
  }
  return "Se este e-mail tem acesso, o link chega em alguns minutos (olhe também o spam). Se não chegar, peça um link ao administrador.";
}

export async function sair(redirecionar = true) {
  try { await supabase.auth.signOut(); } catch { /* segue */ }
  gravarCookie(null);
  try { localStorage.removeItem("usuario_logado"); } catch { /* ignora */ }
  if (redirecionar && typeof location !== "undefined") location.href = "/login";
}
