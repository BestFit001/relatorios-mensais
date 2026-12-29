// Sessão no servidor: confere o token do Supabase Auth (cookie "bf_token" ou cabeçalho Authorization) e se a pessoa está cadastrada.
// Usado pelo proxy.ts (barreira única das rotas /api) e pelas rotas de usuários e convites. Somente servidor.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { normalizarEmail } from "./acesso";

export const COOKIE_TOKEN = "bf_token";
const URL_SB = () => String(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = () => String(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const SERVICO = () => String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");

/** Cliente com poderes de administrador (cria usuários, define senhas). Nunca vai para o navegador. */
export function clienteAdmin() {
  const chave = SERVICO();
  if (!chave) throw new Error("Falta configurar SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente da Vercel.");
  return createClient(URL_SB(), chave, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export function tokenDoPedido(req: { headers: Headers; cookies?: { get(n: string): { value: string } | undefined } }): string {
  const auth = req.headers.get("authorization") || "";
  if (/^Bearer\s+\S+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  const viaCookie = req.cookies?.get(COOKIE_TOKEN)?.value;
  if (viaCookie) return viaCookie;
  const bruto = req.headers.get("cookie") || "";
  const m = bruto.match(new RegExp(`(?:^|;\\s*)${COOKIE_TOKEN}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : "";
}

const memoToken = new Map<string, { email: string; ate: number }>();
const memoLinha = new Map<string, { ok: boolean; ate: number }>();
const TTL_TOKEN_MS = 60_000, TTL_LINHA_MS = 30_000;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** E-mail dono do token (o Auth confere assinatura e validade), ou null. */
export async function emailDoToken(token: string): Promise<string | null> {
  if (!token || token.length < 20 || token.length > 4000) return null;
  const k = hash(token), agora = Date.now(), c = memoToken.get(k);
  if (c && c.ate > agora) return c.email;
  try {
    const r = await fetch(`${URL_SB()}/auth/v1/user`, { headers: { apikey: ANON(), Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) { memoToken.delete(k); return null; }
    const j: any = await r.json().catch(() => null);
    const email = normalizarEmail(j?.email);
    if (!email) return null;
    if (j?.banned_until && Date.parse(j.banned_until) > agora) return null;
    if (memoToken.size > 500) memoToken.clear();
    memoToken.set(k, { email, ate: agora + TTL_TOKEN_MS });
    return email;
  } catch { return null; }
}

/** A pessoa tem linha em usuarios_permissoes? (quem foi excluído perde o acesso em até 30 s). */
export async function estaCadastrado(email: string): Promise<boolean> {
  const agora = Date.now(), c = memoLinha.get(email);
  if (c && c.ate > agora) return c.ok;
  try {
    const r = await fetch(`${URL_SB()}/rest/v1/usuarios_permissoes?select=id&email=ilike.${encodeURIComponent(email.replace(/[\\%_]/g, (x) => "\\" + x))}&limit=1`, {
      headers: { apikey: SERVICO() || ANON(), Authorization: `Bearer ${SERVICO() || ANON()}` }, cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return false;
    const j: any = await r.json().catch(() => []);
    const ok = Array.isArray(j) && j.length > 0;
    if (memoLinha.size > 500) memoLinha.clear();
    memoLinha.set(email, { ok, ate: agora + TTL_LINHA_MS });
    return ok;
  } catch { return false; }
}
export const esquecerCadastro = (email: string) => { memoLinha.delete(normalizarEmail(email)); };

export const emailDaSessao = (req: Request): string => normalizarEmail(req.headers.get("x-usuario-email"));

// ---- convites (token aleatório; no banco só fica o hash) ----
export const novoTokenConvite = (): string => randomBytes(32).toString("base64url");
export const hashConvite = (token: string): string => hash("convite|" + token);
export const iguaisSeguro = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
