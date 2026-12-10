// Área do gestor — peças puras (sem banco nem tela), usadas pela página e pela rota que lê as fotos no Tiny.
// Regra das fotos: só entram produtos ATIVOS, COM ESTOQUE e que não sejam "pai" (o estoque fica na variação ou no produto simples).

/** Mínimo de fotos que cada SKU com estoque deve ter. */
export const MIN_FOTOS = 5;

export interface ProdutoTiny { id: string; sku: string | null; nome: string | null; situacao: string | null; tipo_variacao: string | null; estoque_saldo: number | null }
export interface FotoLida { id: string; qtd_fotos: number; verificado_em: string }
export interface LinhaFoto { id: string; sku: string; nome: string; estoque: number; qtd: number | null; verificadoEm: string | null }

/** Produtos que entram na checagem: ativo, saldo > 0 e não pai (tipo "P"). */
export function produtosComEstoque(produtos: ProdutoTiny[]): ProdutoTiny[] {
  return produtos.filter((p) => String(p.situacao || "").toUpperCase() === "A" && String(p.tipo_variacao || "").toUpperCase() !== "P" && Number(p.estoque_saldo) > 0);
}

export function montarLinhas(produtos: ProdutoTiny[], fotos: FotoLida[]): LinhaFoto[] {
  const porId = new Map(fotos.map((f) => [String(f.id), f]));
  return produtosComEstoque(produtos).map((p) => {
    const f = porId.get(String(p.id));
    return { id: String(p.id), sku: String(p.sku || ""), nome: String(p.nome || ""), estoque: Number(p.estoque_saldo) || 0, qtd: f ? f.qtd_fotos : null, verificadoEm: f ? f.verificado_em : null };
  });
}

export interface ResumoFotos { comEstoque: number; verificados: number; naoVerificados: number; abaixo: number; semFoto: number; ok: number }
export function resumirFotos(linhas: LinhaFoto[], min = MIN_FOTOS): ResumoFotos {
  const lidas = linhas.filter((l) => l.qtd !== null);
  return {
    comEstoque: linhas.length, verificados: lidas.length, naoVerificados: linhas.length - lidas.length,
    abaixo: lidas.filter((l) => (l.qtd as number) < min).length, semFoto: lidas.filter((l) => l.qtd === 0).length, ok: lidas.filter((l) => (l.qtd as number) >= min).length,
  };
}

/** O que falta ler no Tiny: "pendentes" = nunca lidos; "abaixo" = nunca lidos + os que estavam com menos fotos que o mínimo (para conferir depois de subir fotos). */
export function aVerificar(linhas: LinhaFoto[], modo: "pendentes" | "abaixo", min = MIN_FOTOS): LinhaFoto[] {
  return linhas.filter((l) => l.qtd === null || (modo === "abaixo" && l.qtd < min));
}
