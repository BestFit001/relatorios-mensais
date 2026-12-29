// Convites de acesso (somente servidor). O convite fica guardado no próprio usuário do Supabase Auth (app_metadata), só com o hash do
// token: não precisa de tabela nova e o link vale 7 dias, independente da configuração de e-mail do Supabase.
import { clienteAdmin, hashConvite, iguaisSeguro, novoTokenConvite } from "./authServidor";
import { expiracaoConvite, normalizarEmail } from "./acesso";
import { randomBytes } from "node:crypto";

export type UsuarioAuth = { id: string; email: string; banned_until?: string | null; last_sign_in_at?: string | null; app_metadata?: Record<string, any> };

export async function listarUsuariosAuth(): Promise<UsuarioAuth[]> {
  const admin = clienteAdmin();
  const todos: UsuarioAuth[] = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: 200 });
    if (error) throw new Error(error.message);
    const lote = (data?.users || []) as any[];
    for (const u of lote) todos.push({ id: u.id, email: normalizarEmail(u.email), banned_until: u.banned_until, last_sign_in_at: u.last_sign_in_at, app_metadata: u.app_metadata || {} });
    if (lote.length < 200) break;
  }
  return todos;
}

/** Garante o usuário no Auth (cria com uma senha aleatória que ninguém conhece: só entra depois de definir a própria pela convite). */
export async function garantirUsuarioAuth(email: string): Promise<UsuarioAuth> {
  const e = normalizarEmail(email);
  const existente = (await listarUsuariosAuth()).find((u) => u.email === e);
  if (existente) return existente;
  const admin = clienteAdmin();
  const { data, error } = await admin.auth.admin.createUser({ email: e, email_confirm: true, password: randomBytes(24).toString("base64url") + "aA1", app_metadata: { senha_definida: false } });
  if (error || !data?.user) throw new Error(error?.message || "Não consegui criar o acesso.");
  return { id: data.user.id, email: e, app_metadata: data.user.app_metadata || {} };
}

/** Gera um token novo (o anterior deixa de valer) e devolve o caminho do link. */
export async function gerarConvite(userId: string): Promise<{ caminho: string; expira_em: string }> {
  const admin = clienteAdmin();
  const token = novoTokenConvite(), expira_em = expiracaoConvite();
  const { data: atual, error: e1 } = await admin.auth.admin.getUserById(userId);
  if (e1 || !atual?.user) throw new Error(e1?.message || "Usuário não encontrado.");
  const meta = { ...(atual.user.app_metadata || {}), convite_hash: hashConvite(token), convite_expira: expira_em };
  const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: meta });
  if (error) throw new Error(error.message);
  return { caminho: `/definir-senha?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}`, expira_em };
}

/** Confere o token do link. Devolve o e-mail se estiver valido. */
export async function conferirConvite(userId: string, token: string): Promise<{ ok: true; email: string; meta: Record<string, any> } | { ok: false; motivo: string }> {
  const generico = { ok: false as const, motivo: "Link inválido. Peça um novo link ao administrador." };
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !token || token.length > 200) return generico;
  const { data, error } = await clienteAdmin().auth.admin.getUserById(userId);
  const u: any = data?.user;
  if (error || !u) return generico;
  const meta = u.app_metadata || {};
  if (!meta.convite_hash) return { ok: false, motivo: "Este link já foi usado ou foi substituído. Peça um novo ao administrador." };
  if (!iguaisSeguro(String(meta.convite_hash), hashConvite(token))) return generico;
  if (!(Date.parse(meta.convite_expira) > Date.now())) return { ok: false, motivo: "Este link venceu. Peça um novo ao administrador." };
  if (u.banned_until && Date.parse(u.banned_until) > Date.now()) return { ok: false, motivo: "Este acesso está desativado. Fale com o administrador." };
  return { ok: true, email: normalizarEmail(u.email), meta };
}

/** Define a senha e queima o convite (uso único). */
export async function definirSenhaComConvite(userId: string, senha: string, meta: Record<string, any>): Promise<string | null> {
  const { convite_hash: _h, convite_expira: _e, ...resto } = meta;
  const { error } = await clienteAdmin().auth.admin.updateUserById(userId, { password: senha, app_metadata: { ...resto, convite_hash: null, convite_expira: null, senha_definida: true } });
  return error ? error.message : null;
}
