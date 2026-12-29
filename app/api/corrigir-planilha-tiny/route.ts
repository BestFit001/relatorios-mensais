// Envia ao Tiny da Best Fit as correções feitas na aba "Planilha do Tiny": para cada SKU acha o produto, grava (PUT /produtos/{id}) só o que está diferente
// e relê para conferir o que o Tiny realmente gravou. Só com "confirmar". Poucos produtos por chamada; a tela repete até acabar (e espera se o Tiny pedir pausa).
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { chamarV3, permissoesDoToken, repositorioDa } from "../../../lib/tinyV3";
import { CAMPOS_MEDIDA, ROTULO_CAMPO, conferirItem, corpoPutDoItem, diferencasNoTiny, type CamposEnvio, type ResultadoEnvio } from "../../../lib/envioPlanilhaTiny";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const repo = repositorioDa("best");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const PAGINAS = ["/correcao-anuncios", "/produtos"];
const MAX_ITENS = 6;
const CAMPOS_OK = new Set<string>(["titulo", "descricao", "tituloSeo", "descricaoSeo", "palavrasChave", "slug", ...CAMPOS_MEDIDA]);

async function pode(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && PAGINAS.some((p) => u.paginas_permitidas.includes(p)));
}

/** Falhas que valem para o lote todo (a tela para e mostra); as demais ficam só no SKU. */
async function falhaGeral(r: any, o: string, escrita = false): Promise<{ status: number; corpo: any } | null> {
  if (r.motivo === "nao_conectado") return { status: 422, corpo: { erro: "O app ainda não está conectado ao Tiny da Best Fit. Conecte em Mapa Best.", reconectar: true } };
  if (r.motivo === "venceu") return { status: 422, corpo: { erro: "A conexão com o Tiny da Best Fit venceu. Clique em “Reconectar” no Mapa Best.", reconectar: true } };
  if (r.motivo === "sem_acesso") {
    const token = escrita ? await permissoesDoToken(repo) : "";
    return { status: 422, corpo: { erro: `${r.mensagem || "O Tiny recusou o acesso."} Se o aplicativo do Tiny não tem permissão para ${o}, libere lá e refaça a conexão no Mapa Best.${token ? " " + token : ""}` } };
  }
  return null;
}
const textoLimpo = (v: any) => String(v ?? "").slice(0, 9000);

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await pode(emailDaSessao(req)))) return json({ erro: "Você não tem acesso à correção de anúncios. Peça a liberação ao administrador." }, 403);
  if (c?.confirmar !== true && c?.simular !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
  const brutos: any[] = Array.isArray(c?.itens) ? c.itens : [];
  if (!brutos.length) return json({ erro: "Nenhum produto para enviar." }, 400);
  if (brutos.length > MAX_ITENS) return json({ erro: `Envie no máximo ${MAX_ITENS} produtos por vez.` }, 400);
  const itens = brutos.map((i) => {
    const campos: CamposEnvio = {};
    Object.keys(i?.campos || {}).forEach((k) => { if (CAMPOS_OK.has(k)) (campos as any)[k] = textoLimpo(i.campos[k]); });
    return { sku: String(i?.sku ?? "").trim().slice(0, 80), campos };
  }).filter((i) => i.sku && Object.keys(i.campos).length);
  if (!itens.length) return json({ erro: "Nenhum produto válido para enviar." }, 400);

  try {
    // ids que o app já conhece (sem gastar chamadas da API); o que faltar é procurado no Tiny pelo código exato
    const conhecidos = new Map<string, number>();
    const { data } = await supabase.from("best_produtos").select("id,sku").in("sku", itens.map((i) => i.sku));
    (data || []).forEach((r: any) => conhecidos.set(String(r.sku).trim().toLowerCase(), Number(r.id)));

    const resultados: ResultadoEnvio[] = []; const simulacao: any[] = [];
    for (let n = 0; n < itens.length; n++) {
      const { sku, campos } = itens[n];
      const pendentes = itens.slice(n).map((i) => i.sku);
      const parar = (r: any) => json({ resultados, pendentes, limite: r.esperarS ?? 60, erro: `O Tiny pediu uma pausa (limite de chamadas). A tela continua sozinha em ${r.esperarS ?? 60}s.` }, 200);
      try {
        let id = conhecidos.get(sku.toLowerCase()) || 0;
        if (!id) {
          const b = await chamarV3("/produtos", { codigo: sku, limit: 20 }, repo);
          if (!b.ok) { if (b.motivo === "limite") return parar(b); const g = await falhaGeral(b, "consultar o produto"); if (g) return json({ ...g.corpo, resultados, pendentes }, g.status); resultados.push({ sku, status: "erro", detalhe: `Não consegui procurar o SKU: ${b.mensagem || "sem detalhe"}` }); continue; }
          const achado = (Array.isArray(b.json?.itens) ? b.json.itens : []).find((x: any) => String(x?.sku ?? x?.codigo ?? "").trim().toLowerCase() === sku.toLowerCase());
          if (!achado) { resultados.push({ sku, status: "nao_achou", detalhe: "Nenhum produto do Tiny da Best Fit tem esse SKU." }); continue; }
          id = Number(achado.id);
        }
        const atual = await chamarV3(`/produtos/${id}`, {}, repo);
        if (!atual.ok) { if (atual.motivo === "limite") return parar(atual); const g = await falhaGeral(atual, "ler o produto"); if (g) return json({ ...g.corpo, resultados, pendentes }, g.status); resultados.push({ sku, status: "erro", detalhe: `Não consegui ler o produto: ${atual.mensagem || "sem detalhe"}` }); continue; }
        const dif = diferencasNoTiny(atual.json, campos);
        const nomes = [...Object.keys(dif.texto), ...Object.keys(dif.medidas)];
        if (!nomes.length) { resultados.push({ sku, status: "ja_igual", detalhe: "O Tiny já está com esses valores." }); continue; }
        const corpo = corpoPutDoItem(atual.json, dif);
        if (c?.simular === true) { simulacao.push({ sku, id, corpo }); resultados.push({ sku, status: "gravou", detalhe: "simulação", campos: nomes.map((k) => ROTULO_CAMPO[k] || k) }); continue; }
        const put = await chamarV3(`/produtos/${id}`, {}, repo, { metodo: "PUT", corpo });
        if (!put.ok) {
          if (put.motivo === "limite") return parar(put);
          const g = await falhaGeral(put, "alterar o produto", true); if (g) return json({ ...g.corpo, resultados, pendentes }, g.status);
          resultados.push({ sku, status: "erro", detalhe: `O Tiny recusou: ${put.mensagem || "sem detalhe"}` }); continue;
        }
        const lido = await chamarV3(`/produtos/${id}`, {}, repo);
        if (!lido.ok) { resultados.push({ sku, status: "parcial", detalhe: "O Tiny aceitou, mas não consegui reler o produto para conferir. Abra o produto no Tiny para ver.", campos: nomes.map((k) => ROTULO_CAMPO[k] || k) }); continue; }
        const conf = conferirItem(dif, lido.json);
        const falhou = Object.keys(conf).filter((k) => !conf[k]).map((k) => ROTULO_CAMPO[k] || k);
        const feitos = Object.keys(conf).filter((k) => conf[k]).map((k) => ROTULO_CAMPO[k] || k);
        resultados.push(!falhou.length ? { sku, status: "gravou", detalhe: "Gravado e conferido no Tiny.", campos: feitos }
          : !feitos.length ? { sku, status: "nao_gravou", detalhe: "O Tiny respondeu sucesso, mas ao reler o produto nada mudou. Copie o texto e cole no produto, no Tiny.", naoGravou: falhou }
          : { sku, status: "parcial", detalhe: "O Tiny gravou só uma parte.", campos: feitos, naoGravou: falhou });
      } catch (e: any) { resultados.push({ sku, status: "erro", detalhe: "Erro inesperado: " + (e?.message || e) }); }
    }
    return json({ resultados, pendentes: [], ...(c?.simular === true ? { simulacao } : {}) });
  } catch (e: any) {
    return json({ erro: "Erro inesperado: " + (e?.message || e) }, 500);
  }
}
