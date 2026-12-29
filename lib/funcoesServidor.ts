// Guarda e aplica os padrões de acesso por função (somente servidor). Tudo em tabelas que já existem (config_regras_tiny, usuarios_permissoes).
import { supabase } from "./supabase";
import { gravarChave, lerChave, paraJson } from "./adsImportDb";
import { CAMPO_FUNCOES, CONFIG_FUNCOES_VAZIA, limparConfigFuncoes, paginasEfetivas, type ConfigFuncoes } from "./funcoes";
import { funcaoDe } from "./perfis";

export async function lerConfigFuncoes(): Promise<ConfigFuncoes> {
  const bruto = paraJson(await lerChave(supabase, CAMPO_FUNCOES));
  return bruto ? limparConfigFuncoes(bruto) : { ...CONFIG_FUNCOES_VAZIA, padroes: {}, personalizados: {} };
}
export async function salvarConfigFuncoes(cfg: ConfigFuncoes): Promise<string | null> {
  return gravarChave(supabase, CAMPO_FUNCOES, JSON.stringify(limparConfigFuncoes(cfg)));
}

/**
 * Recalcula as abas de todos os usuários de uma função depois que o padrão dela mudou (padrão + extras - removidos).
 * Admin não entra (tem todas) e quem tem perfil antigo ("geral"/"compras") só é tocado quando a função é Consultivo e ele já foi migrado: aqui, só quem
 * já está gravado com a função (perfil igual ao valor da função) é recalculado.
 */
export async function recalcularUsuariosDaFuncao(cfg: ConfigFuncoes, funcao: "analista" | "marketing" | "consultivo"): Promise<{ atualizados: number; erro: string | null }> {
  const { data, error } = await supabase.from("usuarios_permissoes").select("id, email, perfil, agendas").eq("perfil", funcao);
  if (error) return { atualizados: 0, erro: error.message };
  let atualizados = 0;
  for (const u of (data as any[]) || []) {
    if (funcaoDe(u.perfil) !== funcao) continue;
    const comAgenda = Array.isArray(u.agendas) && u.agendas.length > 0;
    const paginas = paginasEfetivas(cfg, funcao, String(u.email || ""), comAgenda);
    if (!paginas.length) continue;   // nunca deixa alguém sem nenhuma aba
    const { error: e2 } = await supabase.from("usuarios_permissoes").update({ paginas_permitidas: paginas }).eq("id", u.id);
    if (e2) return { atualizados, erro: e2.message };
    atualizados++;
  }
  return { atualizados, erro: null };
}
