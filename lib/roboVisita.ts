// "Visitar colaboradores": o gestor manda o robô passear pela tela de quem ele escolher e falar uma frase curta
// (uma para o gênero masculino e outra para o feminino, definidos por ele para cada pessoa).
// Regras puras, usadas pela rota /api/robo-visita e pelas telas. Nada aqui lê o banco.
import { normalizarEmail } from "./acesso";

export type Genero = "m" | "f";
export const ehGenero = (g: any): g is Genero => g === "m" || g === "f";

export const FALA_PADRAO_M = "Eai meu campeão, já terminou tudo?";
export const FALA_PADRAO_F = "Eai minha campeã, já terminou tudo?";
export const MAX_FALA = 120;
export const VALIDADE_VISITA_MS = 10 * 60 * 1000;       // quem abrir o app depois disso não vê mais a visita
export const INTERVALO_MIN_DISPARO_MS = 15 * 1000;      // evita duplo clique e disparos em sequência
export const MAX_DESTINOS = 200;

export const CHAVE_VISITA_ATUAL = "robo_visita_atual";   // config_regras_tiny: JSON da visita em andamento (só a última fica)
export const CHAVE_VISITA_CONFIG = "robo_visita_config"; // config_regras_tiny: JSON { falas, generos } escolhidos pelo gestor
export const chaveVista = (email: string) => `robo_visita_vista_${normalizarEmail(email)}`;   // id da última visita que a pessoa já viu
export const EVENTO_ROBO_VISITA_PREVIA = "bestfit-robo-visita-previa";                        // detail: { fala } — o gestor vê na própria tela

export type Falas = { m: string; f: string };
export type Visita = { id: string; em: number; por: string; destinos: Record<string, Genero>; falas: Falas };
export type ConfigVisita = { falas: Falas; generos: Record<string, Genero> };

/** Texto simples: sem quebras, no máximo MAX_FALA caracteres; vazio volta para a frase padrão. */
export const limparFala = (v: any, padrao: string): string => {
  const t = String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_FALA);
  return t || padrao;
};
export const sanearFalas = (f: any): Falas => ({ m: limparFala(f?.m, FALA_PADRAO_M), f: limparFala(f?.f, FALA_PADRAO_F) });

const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;
/** { email: "m" | "f" } só com e-mails válidos e gênero conhecido (aceita também uma lista de { email, genero }). */
export function sanearDestinos(entrada: any): Record<string, Genero> {
  const out: Record<string, Genero> = {};
  const pares: [any, any][] = Array.isArray(entrada) ? entrada.map((x: any) => [x?.email, x?.genero]) : entrada && typeof entrada === "object" ? Object.entries(entrada) : [];
  for (const [e, g] of pares) {
    const email = normalizarEmail(e);
    if (!EMAIL.test(email) || email.length > 120 || !ehGenero(g)) continue;
    out[email] = g;
    if (Object.keys(out).length >= MAX_DESTINOS) break;
  }
  return out;
}

export function lerConfig(texto: string | null): ConfigVisita {
  let j: any = null; try { j = texto ? JSON.parse(texto) : null; } catch { /* config inválida: volta ao padrão */ }
  return { falas: sanearFalas(j?.falas), generos: sanearDestinos(j?.generos) };
}

export function lerVisita(texto: string | null): Visita | null {
  let j: any = null; try { j = texto ? JSON.parse(texto) : null; } catch { return null; }
  if (!j || typeof j.id !== "string" || !j.id || !Number.isFinite(Number(j.em))) return null;
  return { id: j.id.slice(0, 80), em: Number(j.em), por: normalizarEmail(j.por), destinos: sanearDestinos(j.destinos), falas: sanearFalas(j.falas) };
}

/** A frase que ESTA pessoa deve ouvir agora, ou null (não foi escolhida, a visita venceu ou ela já viu). */
export function falaParaMim(v: Visita | null, email: string, agora: number, vistaId: string | null): string | null {
  const e = normalizarEmail(email);
  if (!v || !e) return null;
  const g = v.destinos[e];
  if (!g) return null;
  if (agora - v.em > VALIDADE_VISITA_MS || agora < v.em - 60_000) return null;
  if (vistaId && vistaId === v.id) return null;
  return g === "f" ? v.falas.f : v.falas.m;
}
