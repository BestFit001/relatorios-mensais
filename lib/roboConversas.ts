// Histórico de conversas do robô: cada conversa é guardada à parte, para a pessoa voltar nela ou começar outra sem misturar assuntos.
// Só lógica (sem rede nem tela): confere o que vem do navegador antes de guardar.
import { sanearPostProposto, type PostProposto } from "./roboFuncao";

export const MAX_CONVERSAS = 40;
export const MAX_MSGS_CONVERSA = 60;
export const MAX_TEXTO_MSG = 6000;
export const MAX_TITULO = 70;
export const TITULO_PADRAO = "Nova conversa";

export interface ArquivoSalvo { nome: string; slides: number; roteiro: string }
/** O arquivo em si (base64) não é guardado: ao voltar numa conversa antiga, o botão pede para gerar de novo. */
export interface MsgSalva { role: "user" | "assistant"; content: string; erro?: boolean; arquivos?: ArquivoSalvo[]; posts?: PostProposto[] }
export interface MetaConversa { id: string; titulo: string; criadaEm: string; atualizadaEm: string; qtd: number }
export interface Conversa extends MetaConversa { msgs: MsgSalva[] }

export const idValido = (id: any): id is string => typeof id === "string" && /^[a-z0-9]{6,24}$/.test(id);
export const novoId = (): string => Array.from({ length: 12 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

const txt = (v: any, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").trim().slice(0, max);
const iso = (v: any, padrao: string) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 30) : padrao);

export function limparMsgs(bruto: any): MsgSalva[] {
  const lista = Array.isArray(bruto) ? bruto : [];
  const out: MsgSalva[] = [];
  for (const m of lista) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const content = txt(m.content, MAX_TEXTO_MSG);
    if (!content) continue;
    const msg: MsgSalva = { role: m.role, content };
    if (m.erro === true) msg.erro = true;
    if (m.role === "assistant" && Array.isArray(m.arquivos)) {
      const arq = m.arquivos.slice(0, 3).map((a: any) => ({ nome: txt(a?.nome, 120), slides: Math.max(0, Math.min(60, Math.round(Number(a?.slides) || 0))), roteiro: txt(a?.roteiro, 3000) })).filter((a: ArquivoSalvo) => a.nome);
      if (arq.length) msg.arquivos = arq;
    }
    if (m.role === "assistant" && Array.isArray(m.posts)) {
      const posts = m.posts.slice(0, 6).map((p: any) => sanearPostProposto(p)).flatMap((r: any) => (r.ok ? [r.post] : []));
      if (posts.length) msg.posts = posts;
    }
    out.push(msg);
  }
  return out.slice(-MAX_MSGS_CONVERSA);
}

/** Título pela primeira pergunta da pessoa (primeira linha, até 70 caracteres). */
export function tituloDaConversa(msgs: MsgSalva[]): string {
  const p = msgs.find((m) => m.role === "user")?.content || "";
  const t = p.split("\n")[0].replace(/\s+/g, " ").trim();
  return t ? (t.length > MAX_TITULO ? t.slice(0, MAX_TITULO - 1).trimEnd() + "…" : t) : TITULO_PADRAO;
}

export function limparConversa(bruto: any, agora = new Date().toISOString()): Conversa | null {
  if (!bruto || typeof bruto !== "object" || !idValido(bruto.id)) return null;
  const msgs = limparMsgs(bruto.msgs);
  const titulo = txt(bruto.titulo, MAX_TITULO) || tituloDaConversa(msgs);
  return { id: bruto.id, titulo, criadaEm: iso(bruto.criadaEm, agora), atualizadaEm: iso(bruto.atualizadaEm, agora), qtd: msgs.length, msgs };
}
export const metaDe = ({ msgs: _m, ...meta }: Conversa): MetaConversa => meta;

export function limparIndice(bruto: any): MetaConversa[] {
  const lista = Array.isArray(bruto) ? bruto : [];
  const vistos = new Set<string>();
  const out: MetaConversa[] = [];
  for (const x of lista) {
    if (!x || !idValido(x.id) || vistos.has(x.id)) continue;
    vistos.add(x.id);
    out.push({ id: x.id, titulo: txt(x.titulo, MAX_TITULO) || TITULO_PADRAO, criadaEm: iso(x.criadaEm, ""), atualizadaEm: iso(x.atualizadaEm, ""), qtd: Math.max(0, Math.round(Number(x.qtd) || 0)) });
  }
  return out.sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm));
}
