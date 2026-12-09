// Banco de imagens temporário: as fotos do gerador (originais e geradas) ficam guardadas no bucket "anexos" e listadas na tabela produtos_fotos,
// presas ao produto do catálogo. Ficam até alguém excluir na sub-aba Finalizados (depois que o produto foi enviado ao Tiny).
export const TABELA_FOTOS = "produtos_fotos";
export const BUCKET_FOTOS = "anexos";
const PASTA = "gerador-fotos";

export interface FotoBanco {
  id: string; produto_id: string | null; origem: "gerada" | "original"; nome: string; posicao: number | null; caminho: string; url: string; tamanho: number; created_at: string;
  /** SKU completo da variação a que a foto pertence; nulo = foto do produto como um todo. */
  variacao_sku?: string | null;
}

const extensao = (tipo: string) => (/png/.test(tipo) ? "png" : /webp/.test(tipo) ? "webp" : "jpg");
const limpar = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(0, 60);
export const emLotes = <T,>(lista: T[], n: number): T[][] => { const r: T[][] = []; for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n)); return r; };
export const mb = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1)} MB`);

/** Guarda uma foto no banco de imagens (arquivo no storage + linha na tabela). `produtoId` nulo = foto avulsa, ainda sem produto. */
export async function salvarFotoNoBanco(
  supabase: any, d: { produtoId: string | null; origem: "gerada" | "original"; nome: string; posicao?: number | null; blob: Blob; variacaoSku?: string | null },
): Promise<FotoBanco> {
  const tipo = d.blob.type || "image/jpeg";
  const caminho = `${PASTA}/${d.produtoId || "avulsas"}/${d.variacaoSku ? limpar(d.variacaoSku) + "-" : ""}${d.origem}-${d.posicao ?? "x"}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${limpar(d.nome) || "foto"}.${extensao(tipo)}`.replace(/\.(jpg|png|webp)\.(jpg|png|webp)$/i, ".$2");
  const { error: e1 } = await supabase.storage.from(BUCKET_FOTOS).upload(caminho, d.blob, { contentType: tipo, upsert: false });
  if (e1) throw new Error(e1.message);
  const url = supabase.storage.from(BUCKET_FOTOS).getPublicUrl(caminho).data.publicUrl;
  const { data, error } = await supabase.from(TABELA_FOTOS).insert([{ produto_id: d.produtoId, origem: d.origem, nome: d.nome, posicao: d.posicao ?? null, caminho, url, tamanho: d.blob.size, variacao_sku: d.variacaoSku || null }]).select("*");
  if (error || !data?.[0]) {
    await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);   // não deixa arquivo sem registro
    throw new Error(error?.message || "não consegui registrar a foto");
  }
  return data[0] as FotoBanco;
}

/** Fotos do produto (e, se pedido, as avulsas, ainda sem produto), da mais antiga para a mais nova. */
export async function listarFotosDoProduto(supabase: any, produtoId: string, comAvulsas = false): Promise<FotoBanco[]> {
  const q = supabase.from(TABELA_FOTOS).select("*");
  const { data, error } = await (comAvulsas ? q.or(`produto_id.eq.${produtoId},produto_id.is.null`) : q.eq("produto_id", produtoId)).order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as FotoBanco[];
}

/** Passa fotos avulsas para um produto. */
export async function adotarFotos(supabase: any, ids: string[], produtoId: string): Promise<void> {
  for (const lote of emLotes(ids.filter(Boolean), 50)) {
    const { error } = await supabase.from(TABELA_FOTOS).update({ produto_id: produtoId }).in("id", lote);
    if (error) throw new Error(error.message);
  }
}

/** Exclui as fotos do storage e da tabela. Se o storage falhar, a linha fica (a foto continua listada e dá para tentar de novo). */
export async function excluirFotosDoBanco(supabase: any, fotos: { id: string; caminho: string }[], aoAvancar?: (feitas: number, total: number) => void): Promise<{ excluidas: number; erro?: string }> {
  let excluidas = 0;
  try {
    for (const lote of emLotes(fotos, 40)) {
      const { error: e1 } = await supabase.storage.from(BUCKET_FOTOS).remove(lote.map((f) => f.caminho));
      if (e1) throw new Error(e1.message);
      const { error: e2 } = await supabase.from(TABELA_FOTOS).delete().in("id", lote.map((f) => f.id));
      if (e2) throw new Error(e2.message);
      excluidas += lote.length; aoAvancar?.(excluidas, fotos.length);
    }
    return { excluidas };
  } catch (e: any) { return { excluidas, erro: String(e?.message || e) }; }
}

/** Baixa a foto guardada como arquivo, para o gerador abri-la de novo. */
export async function baixarFoto(f: FotoBanco): Promise<File> {
  const r = await fetch(f.url);
  if (!r.ok) throw new Error(`não consegui baixar ${f.nome || "a foto"} (HTTP ${r.status})`);
  const blob = await r.blob();
  return new File([blob], f.nome || "foto", { type: blob.type || "image/jpeg" });
}
