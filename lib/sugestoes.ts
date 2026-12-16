// Sugestões para o aplicativo: regras puras (validação, permissões e filtros), usadas pela tela /sugestoes.
import { acessoTotal } from "./perfis";

export const CATEGORIAS_SUGESTAO = ["Melhoria", "Novo recurso", "Problema ou erro", "Outro"] as const;
export const MAX_TITULO = 120;
export const MAX_DESCRICAO = 1500;

export interface Sugestao {
  id: number | string; titulo: string; descricao?: string | null; categoria: string; autor_email: string;
  created_at: string; feito: boolean; feito_por?: string | null; feito_em?: string | null;
}
export interface UsuarioSugestao { email: string; perfil: string }
export type FiltroStatus = "todas" | "pendentes" | "feitas";

/** Só os administradores (Admin Geral e Admin de Área) marcam a caixinha de "feito". */
export const podeMarcarFeito = (u: UsuarioSugestao | null) => !!u && acessoTotal(u.perfil);
/** Quem escreveu apaga a própria sugestão enquanto ela não foi feita; o administrador apaga qualquer uma. */
export function podeExcluirSugestao(u: UsuarioSugestao | null, s: Sugestao): boolean {
  if (!u) return false;
  return acessoTotal(u.perfil) || (!s.feito && s.autor_email.toLowerCase() === u.email.toLowerCase());
}

/** Lista de problemas (vazia = pode salvar). */
export function validarSugestao(f: { titulo: string; descricao: string; categoria: string }): string[] {
  const ps: string[] = [];
  if (!f.titulo.trim()) ps.push("Escreva o título da sugestão.");
  else if (f.titulo.trim().length > MAX_TITULO) ps.push(`O título pode ter no máximo ${MAX_TITULO} caracteres.`);
  if (f.descricao.trim().length > MAX_DESCRICAO) ps.push(`A descrição pode ter no máximo ${MAX_DESCRICAO} caracteres.`);
  if (!(CATEGORIAS_SUGESTAO as readonly string[]).includes(f.categoria)) ps.push("Escolha a categoria.");
  return ps;
}

const sem = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Filtra por situação, categoria, autor e texto (título, descrição e autor, sem acento nem maiúsculas). Pendentes primeiro, mais novas no topo. */
export function filtrarSugestoes(lista: Sugestao[], o: { status: FiltroStatus; categoria: string; autor: string; busca: string; nomeDe?: (email: string) => string }): Sugestao[] {
  const q = sem(o.busca.trim());
  return lista
    .filter((s) => (o.status === "todas" || (o.status === "feitas") === !!s.feito)
      && (!o.categoria || s.categoria === o.categoria)
      && (!o.autor || s.autor_email.toLowerCase() === o.autor)
      && (!q || sem(`${s.titulo} ${s.descricao || ""} ${s.autor_email} ${o.nomeDe ? o.nomeDe(s.autor_email) : ""}`).includes(q)))
    .sort((a, b) => Number(!!a.feito) - Number(!!b.feito) || String(b.created_at).localeCompare(String(a.created_at)));
}

export function contarSugestoes(lista: Sugestao[]) {
  const feitas = lista.filter((s) => s.feito).length;
  return { total: lista.length, feitas, pendentes: lista.length - feitas };
}
