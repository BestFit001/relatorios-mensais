// Chamadas da tela para /api/agentes (a chave da IA nunca sai do servidor).
import type { Agente, RelatorioAgente } from "./agentes";
export interface Midia { url: string; tipo: string; dia: string; legenda: string }
export const emailLogado = (): string => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };

async function ler(r: Response): Promise<any> { const j = await r.json().catch(() => ({})); return r.ok ? j : { erro: String(j?.erro || "Não consegui agora. Tente de novo.") }; }
export const listarAgentes = (email: string, todos = false): Promise<{ agentes?: Agente[]; limite?: number; admin?: boolean; marketing?: boolean; erro?: string }> =>
  fetch(`/api/agentes?email=${encodeURIComponent(email)}${todos ? "&todos=1" : ""}`, { cache: "no-store" }).then(ler).catch(() => ({ erro: "Sem conexão." }));
export const relatoriosDoAgente = (email: string, id: string): Promise<{ agente?: Agente; relatorios?: RelatorioAgente[]; midias?: Record<string, Midia>; erro?: string }> =>
  fetch(`/api/agentes?email=${encodeURIComponent(email)}&id=${encodeURIComponent(id)}`, { cache: "no-store" }).then(ler).catch(() => ({ erro: "Sem conexão." }));
export const acaoAgente = (email: string, corpo: Record<string, any>, ms = 59000): Promise<any> => {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
  return fetch("/api/agentes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, ...corpo }), signal: ctrl.signal })
    .then(ler).catch((e) => ({ erro: e?.name === "AbortError" ? "Demorou demais. Tente de novo." : "Sem conexão." })).finally(() => clearTimeout(t));
};
