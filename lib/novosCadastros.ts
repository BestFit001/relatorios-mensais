// Aviso de novos cadastros pendentes (produtos_pendentes): decide QUANDO avisar. Peças puras, sem banco nem tela.
// Regra: só avisa quando entra SKU que a pessoa ainda não tinha visto. Cadastrar (a lista diminui) não avisa, só atualiza o número.

/** Lê a lista guardada com segurança (formato inválido = sem lista). */
export function lerVistos(bruto: string | null): string[] | null {
  if (bruto === null) return null;
  try { const v = JSON.parse(bruto); return Array.isArray(v) ? v.map((x) => String(x)) : null; } catch { return null; }
}

export interface Decisao {
  /** SKUs que acabaram de entrar (não estavam na lista vista) */
  novos: string[];
  /** deve tocar o som e abrir o aviso agora */
  avisar: boolean;
  /** lista a guardar como "já vista" (a posição atual: quem saiu da fila some, e se voltar avisa de novo) */
  guardar: string[];
}

/** `atuais`: SKUs pendentes agora. `vistos`: lista guardada (null = primeira vez neste navegador: só registra a posição atual, sem avisar). */
export function decidirAviso(atuais: string[], vistos: string[] | null): Decisao {
  const unicos = Array.from(new Set(atuais.map((s) => String(s).trim()).filter(Boolean)));
  if (vistos === null) return { novos: [], avisar: false, guardar: unicos };
  const ja = new Set(vistos);
  const novos = unicos.filter((s) => !ja.has(s));
  return { novos, avisar: novos.length > 0, guardar: unicos };
}
