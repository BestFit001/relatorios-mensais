// Confere no servidor se a pessoa da sessão é administrador (acesso total), como a Área do gestor exige. Somente servidor.
import { supabase } from "./supabase";
import { acessoTotal } from "./perfis";

export async function ehGestor(email: string): Promise<boolean> {
  if (!email) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil").ilike("email", email.replace(/[\\%_]/g, (x) => "\\" + x)).limit(1);
  const u = (data as any[])?.[0];
  return !!u && acessoTotal(u.perfil);
}
