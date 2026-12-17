// Mapa Best / Mapa GCA: ao atualizar da conta do Tiny, os produtos que o Tiny não devolve mais (excluídos lá) saem também do app.
// Regra de segurança, para uma leitura que falhou pela metade nunca apagar o cadastro: só remove depois de ler TUDO o que o Tiny informou
// (ativos + inativos) e, se for sumir mais de 20% do cadastro de uma vez, pede confirmação antes.
export const LIMITE_REMOCAO = 0.2;

export type DecisaoRemocao =
  | { acao: "pular"; motivo: string }
  | { acao: "nada" }
  | { acao: "confirmar"; obsoletos: number; existentes: number }
  | { acao: "remover"; obsoletos: number };

/**
 * lidos = produtos que o Tiny devolveu nesta leitura; esperado = total que o próprio Tiny informou (ativos + inativos);
 * existentes = linhas do cadastro no app; obsoletos = linhas que NÃO foram regravadas nesta leitura (ou seja, não existem mais no Tiny).
 */
export function decidirRemocao(o: { lidos: number; esperado: number; existentes: number; obsoletos: number; confirmado?: boolean }): DecisaoRemocao {
  if (!(o.lidos > 0)) return { acao: "pular", motivo: "o Tiny não devolveu nenhum produto" };
  if (o.lidos < o.esperado) return { acao: "pular", motivo: `a leitura veio incompleta (${o.lidos} de ${o.esperado})` };
  if (o.obsoletos <= 0) return { acao: "nada" };
  if (!o.confirmado && o.existentes > 0 && o.obsoletos / o.existentes > LIMITE_REMOCAO) return { acao: "confirmar", obsoletos: o.obsoletos, existentes: o.existentes };
  return { acao: "remover", obsoletos: o.obsoletos };
}
