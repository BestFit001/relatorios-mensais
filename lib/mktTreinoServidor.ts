// Guarda e lê o treinamento da IA do Marketing (somente servidor). Tudo em config_regras_tiny (campo/coluna) e no Storage "anexos/treino/".
import { supabase } from "./supabase";
import { gravarChave, lerChave, paraJson } from "./adsImportDb";
import { funcaoDe } from "./perfis";
import { gerarTexto, provedoresConfigurados } from "./iaProvedores";
import { lerAnalise, pedidoAnaliseInspiracao } from "./iaPosts";
import {
  CAMPO_ITENS, CAMPO_PADROES, MAX_ITENS, PADROES_VAZIOS, blocoTreino, caminhoValido, limparItem, limparItens, limparPadroes, novoId,
  type ItemTreino, type OpcoesBloco, type Padroes,
} from "./mktTreino";

export async function lerPadroes(): Promise<Padroes> {
  const j = paraJson(await lerChave(supabase, CAMPO_PADROES));
  return j ? limparPadroes(j) : { ...PADROES_VAZIOS };
}
export async function lerItens(): Promise<ItemTreino[]> {
  const j = paraJson(await lerChave(supabase, CAMPO_ITENS));
  return limparItens(j);
}
export const gravarPadroes = (p: Padroes) => gravarChave(supabase, CAMPO_PADROES, JSON.stringify(limparPadroes(p)));
const gravarItens = (l: ItemTreino[]) => gravarChave(supabase, CAMPO_ITENS, JSON.stringify(limparItens(l)));

/** Só Admin e Marketing treinam a IA (e leem o treinamento). Devolve o e-mail normalizado ou null. */
export async function quemTreina(email: any): Promise<string | null> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return null;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return null;
  const f = funcaoDe(u.perfil);
  return f === "admin" || f === "marketing" ? String(u.email).toLowerCase() : null;
}

/** Texto de treinamento para os prompts (vazio se nada foi cadastrado ou se a leitura falhar: o treino nunca derruba a IA). */
export async function textoDoTreino(o: OpcoesBloco = {}): Promise<string> {
  try { const [p, it] = await Promise.all([lerPadroes(), lerItens()]); return blocoTreino(p, it, o); } catch { return ""; }
}

/** A IA descreve em poucas linhas o estilo visual da imagem aprovada (para orientar as próximas). Falha em silêncio. */
async function descreverEstilo(caminho: string): Promise<string> {
  try {
    const provedores = provedoresConfigurados();
    if (!provedores.length) return "";
    const { data, error } = await supabase.storage.from("anexos").download(caminho);
    if (error || !data) return "";
    const buf = Buffer.from(await data.arrayBuffer());
    if (buf.length > 2_200_000) return "";
    const mime = /^image\/(jpeg|png|webp)$/.test(data.type) ? data.type : "image/jpeg";
    const res = await gerarTexto(provedores, pedidoAnaliseInspiracao(), { json: true, maxTokens: 3000, prazoFinal: Date.now() + 40_000, imagem: { base64: buf.toString("base64"), mimeType: mime }, aceitar: (t) => lerAnalise(t) !== null });
    const a = res.texto ? lerAnalise(res.texto) : null;
    return a ? (a.resumo || a.estilo).slice(0, 700) : "";
  } catch { return ""; }
}

export async function adicionarItem(entrada: any, por: string): Promise<{ ok: true; item: ItemTreino; estiloLido: boolean } | { ok: false; erro: string }> {
  const itens = await lerItens();
  if (itens.length >= MAX_ITENS) return { ok: false, erro: `A biblioteca já tem ${MAX_ITENS} exemplos. Exclua alguns antes de enviar novos.` };
  if (entrada?.caminho && !caminhoValido(entrada.caminho)) return { ok: false, erro: "Caminho de imagem inválido." };
  const base = limparItem({ ...entrada, id: novoId(), por, em: new Date().toISOString(), estilo: "" });
  if (!base) return { ok: false, erro: "Envie pelo menos um texto (legenda, hashtags ou descrição) ou uma imagem, e escolha o tipo." };
  if (base.caminho) base.estilo = await descreverEstilo(base.caminho);
  const erro = await gravarItens([base, ...itens]);
  if (erro) return { ok: false, erro: "Não consegui salvar: " + erro };
  return { ok: true, item: base, estiloLido: !!base.estilo };
}

export async function excluirItem(id: string): Promise<{ ok: boolean; erro?: string }> {
  const itens = await lerItens();
  const alvo = itens.find((i) => i.id === id);
  if (!alvo) return { ok: false, erro: "Exemplo não encontrado." };
  const erro = await gravarItens(itens.filter((i) => i.id !== id));
  if (erro) return { ok: false, erro };
  if (alvo.caminho && !itens.some((i) => i.id !== id && i.caminho === alvo.caminho)) { try { await supabase.storage.from("anexos").remove([alvo.caminho]); } catch { /* arquivo órfão não atrapalha */ } }
  return { ok: true };
}

export async function editarItem(id: string, campos: any): Promise<{ ok: boolean; erro?: string }> {
  const itens = await lerItens();
  const i = itens.findIndex((x) => x.id === id);
  if (i < 0) return { ok: false, erro: "Exemplo não encontrado." };
  const novo = limparItem({ ...itens[i], ...(campos?.parecer ? { parecer: campos.parecer } : {}), ...(campos?.nota !== undefined ? { nota: campos.nota } : {}), ...(campos?.titulo !== undefined ? { titulo: campos.titulo } : {}) });
  if (!novo) return { ok: false, erro: "Dados inválidos." };
  itens[i] = novo;
  const erro = await gravarItens(itens);
  return erro ? { ok: false, erro } : { ok: true };
}
