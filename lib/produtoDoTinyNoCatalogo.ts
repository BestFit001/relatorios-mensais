// Traz um produto que já existe no Tiny da Best Fit para o catálogo do app (tabela padroes_anuncios), no mesmo caminho que o Gerador de Imagens usa
// ao buscar um produto no Tiny: assim ele entra na lista de Imagens com o tiny_id e pode receber fotos-base e ser aberto no Gerador.
import { MARCA_PADRAO, TABELA_CATALOGO, chaveProduto, gravarNoCatalogo, linhasUnicas, modelosDaPlanilha } from "./produtosImagens";

export interface ProdutoNoCatalogo { catalogoId: string; marca: string; titulo: string; sku: string }

export async function trazerProdutoDoTinyParaCatalogo(supabase: any, idTiny: number, email: string): Promise<ProdutoNoCatalogo | { erro: string }> {
  const r = await fetch("/api/tiny-produtos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "modelo", id: idTiny, email }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j?.modelo) return { erro: String(j?.erro || `O Tiny não respondeu (erro ${r.status}).`) };
  const m = j.modelo;
  const linhas = linhasUnicas(modelosDaPlanilha(m.linhas || []).modelos);
  if (!linhas.length) return { erro: "O Tiny devolveu o produto sem título: não consegui usá-lo." };
  // o Tiny às vezes vem sem marca (vira BEST FIT): se o produto já está no catálogo com outra marca, essa marca fica
  if (!String(m.marca || "").trim()) {
    const { data: ja } = await supabase.from(TABELA_CATALOGO).select("marca").or(`sku.eq.${linhas[0].sku || "__sem_sku__"},chave.eq.${linhas[0].chave}`).limit(1);
    const marcaJa = String(ja?.[0]?.marca || "").trim();
    if (marcaJa && marcaJa.toLowerCase() !== MARCA_PADRAO.toLowerCase()) { linhas[0].marca = marcaJa; linhas[0].chave = chaveProduto(linhas[0].titulo, marcaJa); }
  }
  const g = await gravarNoCatalogo(supabase, linhas);
  if (g.erro) return { erro: "Não consegui guardar o produto no catálogo: " + g.erro };
  let achado: any = null;
  for (const [coluna, valor] of [["sku", linhas[0].sku], ["chave", linhas[0].chave]] as const) {
    if (achado || !valor) continue;
    const { data } = await supabase.from(TABELA_CATALOGO).select("id,marca").eq(coluna, valor).limit(1);
    if (data?.[0]) achado = data[0];
  }
  if (!achado) return { erro: "Guardei o produto, mas não consegui achá-lo no catálogo." };
  if (m.id) await supabase.from(TABELA_CATALOGO).update({ tiny_id: String(m.id), enviado_tiny_em: null }).eq("id", achado.id);
  return { catalogoId: String(achado.id), marca: String(achado.marca || linhas[0].marca || MARCA_PADRAO), titulo: String(linhas[0].titulo), sku: String(linhas[0].sku || m.sku || "") };
}
