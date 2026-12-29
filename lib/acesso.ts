// Regras puras do acesso: senha, convite e e-mail (sem rede, usadas no servidor e nos testes).
export const SENHA_MIN = 8;
export const VALIDADE_CONVITE_DIAS = 7;

export const emailValido = (e: any): boolean => /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]+$/.test(String(e || "").trim());
export const normalizarEmail = (e: any): string => String(e || "").trim().toLowerCase();

/** Devolve a mensagem de erro da senha, ou null se estiver boa. */
export function validarSenhaNova(senha: any, email = ""): string | null {
  const s = String(senha ?? "");
  if (s.length < SENHA_MIN) return `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`;
  if (s.length > 72) return "A senha pode ter no máximo 72 caracteres.";
  if (/^\s|\s$/.test(s)) return "A senha não pode começar nem terminar com espaço.";
  if (email && s.toLowerCase() === normalizarEmail(email)) return "A senha não pode ser igual ao e-mail.";
  if (/^(.)\1+$/.test(s) || /^(12345678|123456789|1234567890|password|senha123|qwertyui)$/i.test(s)) return "Essa senha é fácil demais. Escolha outra.";
  if (!/[a-zA-Z]/.test(s) || !/\d/.test(s)) return "Use letras e números na senha.";
  return null;
}

export type TipoConvite = "convite" | "redefinicao";
export interface Convite { id?: string; email: string; tipo: TipoConvite; expira_em: string; usado_em?: string | null }

export const conviteValido = (c: Convite | null | undefined, agora = Date.now()): { ok: true } | { ok: false; motivo: string } => {
  if (!c) return { ok: false, motivo: "Link inválido. Peça um novo link ao administrador." };
  if (c.usado_em) return { ok: false, motivo: "Este link já foi usado. Se precisar, peça um novo ao administrador." };
  if (!(Date.parse(c.expira_em) > agora)) return { ok: false, motivo: "Este link venceu. Peça um novo ao administrador." };
  return { ok: true };
};

export const expiracaoConvite = (agora = Date.now()): string => new Date(agora + VALIDADE_CONVITE_DIAS * 86400000).toISOString();

export const textoConvite = (nome: string, link: string, dias = VALIDADE_CONVITE_DIAS) =>
  `Olá${nome ? ", " + nome : ""}! Seu acesso ao Hub Best Fit está pronto. Abra o link, crie sua senha e entre: ${link}\n(o link vale por ${dias} dias e só funciona uma vez)`;
