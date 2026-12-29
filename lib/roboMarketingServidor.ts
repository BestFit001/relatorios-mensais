// Dados que só o servidor busca para o robô de Marketing e para quem enxerga o negócio todo: painel de produtos (Quadro do dia),
// datas comerciais, sazonalidade das marcas e postagens já cadastradas. Cada função nunca lança: erro vira um texto para a IA explicar.
import { supabase } from "./supabase";
import { lerChave, paraJson } from "./adsImportDb";
import { obterQuadro } from "./quadroServidor";
import { CAMPO_SAZONALIDADE, SAZONALIDADE_PADRAO, limparSazonalidade } from "./sazonalidade";
import { datasProximas, painelProdutos, type FiltroPainel } from "./roboFuncao";

export async function painelDeProdutos(f: FiltroPainel) {
  const { quadro } = await obterQuadro();
  return painelProdutos(quadro, f);
}

export async function datasESazonalidade(hoje: string, dias: number) {
  const [d, bruto] = await Promise.all([
    supabase.from("datas_comerciais").select("data, data_fim, nome, tipo, canais, status, observacao, responsavel").gte("data", "1900-01-01").order("data").limit(3000),
    lerChave(supabase, CAMPO_SAZONALIDADE),
  ]);
  const saz = paraJson(bruto);
  const sazonal = Array.isArray(saz) && saz.length ? limparSazonalidade(saz) : SAZONALIDADE_PADRAO;
  return datasProximas(((d.data as any[]) || []).map((x) => ({ ...x, canais: Array.isArray(x.canais) ? x.canais : [] })), sazonal, hoje, dias);
}

/** Postagens e ideias recentes do Marketing (só dia, formato e legenda curta). */
export async function postsCadastrados() {
  const [p, i] = await Promise.all([
    supabase.from("marketing_postagens").select("dia_semana, semana_tipo, formato, tipo_midia, legenda, created_at").order("created_at", { ascending: false }).limit(30),
    supabase.from("marketing_ideias").select("dia_semana, semana_tipo, formato, tipo_midia, legenda, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  const conv = (x: any) => ({ dia: String(x.dia_semana || ""), semana: String(x.semana_tipo || ""), formato: String(x.formato || ""), midia: x.tipo_midia === "video" ? "vídeo" : "imagem", legenda: String(x.legenda || "").replace(/\s+/g, " ").slice(0, 160) });
  return { postagens: ((p.data as any[]) || []).map(conv), ideias: ((i.data as any[]) || []).map(conv) };
}
