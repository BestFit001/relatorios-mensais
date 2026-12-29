// Armazenamento do histórico de conversas do robô (somente servidor), em config_regras_tiny (sem migração):
//  robo_cidx_<email>      -> lista (título, datas, quantidade) das conversas da pessoa, mais recentes primeiro
//  robo_c_<email>_<id>    -> uma conversa inteira
import { supabase } from "./supabase";
import { gravarChave, lerChave, paraJson } from "./adsImportDb";
import { MAX_CONVERSAS, limparConversa, limparIndice, metaDe, novoId, tituloDaConversa, limparMsgs, idValido, type Conversa, type MetaConversa } from "./roboConversas";

const kIdx = (email: string) => `robo_cidx_${email.trim().toLowerCase()}`;
const kConv = (email: string, id: string) => `robo_c_${email.trim().toLowerCase()}_${id}`;
const apagar = async (campo: string) => { try { await supabase.from("config_regras_tiny").delete().eq("campo", campo); } catch { /* ok */ } };

export async function listarConversas(email: string): Promise<MetaConversa[]> {
  return limparIndice(paraJson(await lerChave(supabase, kIdx(email))));
}
export async function lerConversa(email: string, id: string): Promise<Conversa | null> {
  if (!idValido(id)) return null;
  return limparConversa(paraJson(await lerChave(supabase, kConv(email, id))));
}

/** Guarda a conversa (cria quando não tem id) e atualiza a lista; passando de 40 conversas, as mais antigas saem. */
export async function salvarConversa(email: string, entrada: { id?: string; titulo?: string; msgs: any }): Promise<{ conversa: Conversa | null; erro: string | null }> {
  const agora = new Date().toISOString();
  const indice = await listarConversas(email);
  const id = idValido(entrada.id) ? entrada.id : novoId();
  const existente = indice.find((m) => m.id === id);
  const msgs = limparMsgs(entrada.msgs);
  if (!msgs.length) return { conversa: null, erro: "A conversa está vazia." };
  const conversa = limparConversa({ id, titulo: entrada.titulo || existente?.titulo || tituloDaConversa(msgs), criadaEm: existente?.criadaEm || agora, atualizadaEm: agora, msgs }, agora)!;
  const erro = await gravarChave(supabase, kConv(email, id), JSON.stringify(conversa));
  if (erro) return { conversa: null, erro };
  const novo = [metaDe(conversa), ...indice.filter((m) => m.id !== id)].slice(0, MAX_CONVERSAS + 10);
  const manter = novo.slice(0, MAX_CONVERSAS);
  for (const velho of novo.slice(MAX_CONVERSAS)) await apagar(kConv(email, velho.id));
  const erroIdx = await gravarChave(supabase, kIdx(email), JSON.stringify(manter));
  return { conversa, erro: erroIdx };
}

export async function renomearConversa(email: string, id: string, titulo: string): Promise<string | null> {
  const c = await lerConversa(email, id);
  if (!c) return "Conversa não encontrada.";
  const t = String(titulo || "").replace(/\s+/g, " ").trim().slice(0, 70);
  if (!t) return "Escreva um nome para a conversa.";
  const erro = await gravarChave(supabase, kConv(email, id), JSON.stringify({ ...c, titulo: t }));
  if (erro) return erro;
  const indice = (await listarConversas(email)).map((m) => (m.id === id ? { ...m, titulo: t } : m));
  return gravarChave(supabase, kIdx(email), JSON.stringify(indice));
}

export async function excluirConversa(email: string, id: string): Promise<string | null> {
  if (!idValido(id)) return "Conversa inválida.";
  await apagar(kConv(email, id));
  const indice = (await listarConversas(email)).filter((m) => m.id !== id);
  return gravarChave(supabase, kIdx(email), JSON.stringify(indice));
}
