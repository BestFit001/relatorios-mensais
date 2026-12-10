// Área do gestor — peças puras (sem banco nem tela), usadas pela página e pela rota que lê as fotos no Tiny.
// Regra das fotos: só entram produtos ATIVOS, COM ESTOQUE e que não sejam "pai" (o estoque fica na variação ou no produto simples).

/** Mínimo de fotos que cada SKU com estoque deve ter. */
export const MIN_FOTOS = 5;

export interface ProdutoTiny { id: string; sku: string | null; nome: string | null; situacao: string | null; tipo_variacao: string | null; estoque_saldo: number | null; id_pai?: string | null }
export interface FotoLida { id: string; qtd_fotos: number; verificado_em: string }
export interface LinhaFoto { id: string; sku: string; nome: string; estoque: number; qtd: number | null; verificadoEm: string | null; idPai: string | null; marca: string }

/** Marca de quem não tem marca cadastrada na tabela de custos. */
export const SEM_MARCA = "(sem marca)";
export const chaveSku = (sku: string | null | undefined) => String(sku || "").trim().toLowerCase();

/** Produtos que entram na checagem: ativo, saldo > 0 e não pai (tipo "P"). */
export function produtosComEstoque(produtos: ProdutoTiny[]): ProdutoTiny[] {
  return produtos.filter((p) => String(p.situacao || "").toUpperCase() === "A" && String(p.tipo_variacao || "").toUpperCase() !== "P" && Number(p.estoque_saldo) > 0);
}

/** `marcas`: marca de cada SKU (chave = chaveSku), vinda da tabela de custos. */
export function montarLinhas(produtos: ProdutoTiny[], fotos: FotoLida[], marcas: Map<string, string> = new Map()): LinhaFoto[] {
  const porId = new Map(fotos.map((f) => [String(f.id), f]));
  return produtosComEstoque(produtos).map((p) => {
    const f = porId.get(String(p.id));
    return { id: String(p.id), sku: String(p.sku || ""), nome: String(p.nome || ""), estoque: Number(p.estoque_saldo) || 0, qtd: f ? f.qtd_fotos : null, verificadoEm: f ? f.verificado_em : null, idPai: p.id_pai ? String(p.id_pai) : null, marca: marcas.get(chaveSku(p.sku)) || SEM_MARCA };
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

/** Quantas fotos faltam para chegar ao mínimo (null = ainda não lido no Tiny). */
export const faltamFotos = (l: LinhaFoto, min = MIN_FOTOS): number | null => (l.qtd === null ? null : Math.max(0, min - l.qtd));

export interface PaiInfo { id: string; sku: string; nome: string }
export interface GrupoPai {
  /** id do pai no Tiny; null = grupo dos produtos simples (sem variações) */
  id: string | null; sku: string; nome: string; filhos: LinhaFoto[];
  /** soma das fotos que faltam nos filhos já lidos */
  faltam: number; abaixo: number; naoLidos: number; estoque: number;
}

/** Agrupa os SKUs com estoque pelo produto pai. Produtos simples ficam todos juntos no último grupo.
 *  Ordem: quem tem mais fotos faltando primeiro; empate pelo SKU do pai. */
export function agruparPorPai(linhas: LinhaFoto[], pais: Map<string, PaiInfo>, min = MIN_FOTOS): GrupoPai[] {
  const m = new Map<string, GrupoPai>();
  const SEM = "__simples__";
  for (const l of linhas) {
    const k = l.idPai || SEM;
    let g = m.get(k);
    if (!g) {
      const info = l.idPai ? pais.get(l.idPai) : undefined;
      g = { id: l.idPai, sku: l.idPai ? info?.sku || `pai #${l.idPai}` : "", nome: l.idPai ? info?.nome || "(pai não encontrado na base)" : "Produtos simples (sem variações)", filhos: [], faltam: 0, abaixo: 0, naoLidos: 0, estoque: 0 };
      m.set(k, g);
    }
    g.filhos.push(l); g.estoque += l.estoque;
    const f = faltamFotos(l, min);
    if (f === null) g.naoLidos++; else if (f > 0) { g.faltam += f; g.abaixo++; }
  }
  const lista = Array.from(m.values());
  lista.forEach((g) => g.filhos.sort((a, b) => (faltamFotos(b, min) ?? -1) - (faltamFotos(a, min) ?? -1) || a.sku.localeCompare(b.sku)));
  return lista.sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.faltam - a.faltam || a.sku.localeCompare(b.sku));
}

export interface FiltroFotos { situacao: "abaixo" | "nao" | "todos"; busca: string; marca: string; estoqueMin: string; estoqueMax: string }
const numOuNull = (v: string) => { const t = String(v ?? "").trim().replace(",", "."); if (t === "") return null; const n = Number(t); return Number.isFinite(n) ? n : null; };

/** Aplica os filtros da lista de fotos. `marca` vazia = todas. Estoque: de/até (qualquer um pode ficar vazio). A busca também acha pelo pai (`textoPai`). */
export function filtrarLinhas(linhas: LinhaFoto[], f: FiltroFotos, textoPai: (l: LinhaFoto) => string = () => "", min = MIN_FOTOS): LinhaFoto[] {
  const q = f.busca.trim().toLowerCase();
  const de = numOuNull(f.estoqueMin), ate = numOuNull(f.estoqueMax);
  return linhas.filter((l) => {
    if (f.situacao === "abaixo" ? !(l.qtd !== null && l.qtd < min) : f.situacao === "nao" ? l.qtd !== null : false) return false;
    if (f.marca && l.marca !== f.marca) return false;
    if (de !== null && l.estoque < de) return false;
    if (ate !== null && l.estoque > ate) return false;
    return !q || l.sku.toLowerCase().includes(q) || l.nome.toLowerCase().includes(q) || textoPai(l).toLowerCase().includes(q);
  });
}

/** Marcas presentes na lista, com a quantidade de SKUs de cada uma (ordem alfabética; "sem marca" por último). */
export function marcasDasLinhas(linhas: LinhaFoto[]): { marca: string; qtd: number }[] {
  const m = new Map<string, number>();
  linhas.forEach((l) => m.set(l.marca, (m.get(l.marca) || 0) + 1));
  return Array.from(m, ([marca, qtd]) => ({ marca, qtd })).sort((a, b) => (a.marca === SEM_MARCA ? 1 : 0) - (b.marca === SEM_MARCA ? 1 : 0) || a.marca.localeCompare(b.marca));
}
