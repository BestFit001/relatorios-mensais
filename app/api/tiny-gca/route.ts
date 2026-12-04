// Mapa GCA: lê da conta GCA do Tiny, pela API v3, os produtos cadastrados e guarda no Supabase (tabela gca_produtos).
// A conexão (OAuth) fica em lib/tinyV3.ts: tokens criptografados, renovados sozinhos; nada de token passa por aqui nem volta para a tela.
// A v3 não tem rota de anúncios, então os canais de cada produto não vêm daqui (a tela mostra "não informado").
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { linhaDoProdutoV3 } from "../../../lib/tinyGca";
import { chamarV3, configurado, lerConexao, temChaveDeServico } from "../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const POR_PAGINA = 100;

async function podeVer(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/mapa-gca"));
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await podeVer(c?.email))) return json({ erro: "Você não tem acesso ao Mapa GCA." }, 403);
  const acao = String(c?.acao || "");

  try {
    if (acao === "status") {
      const base = { configurado: configurado(), servico: temChaveDeServico() };
      if (!base.configurado || !base.servico) return json({ ...base, conectado: false });
      const d = await lerConexao();
      return json({ ...base, conectado: !!d, conta: d?.conta ?? null, renovacaoAte: d?.renovacaoExp ?? null });
    }

    if (acao === "listar") {
      const situacao = String(c?.situacao || "A"); const offset = Math.max(0, Number(c?.offset) || 0);
      if (!["A", "I"].includes(situacao)) return json({ erro: "Situação inválida." }, 400);
      const r = await chamarV3("/produtos", { situacao, limit: POR_PAGINA, offset });
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? "A conexão com a GCA venceu. Clique em “Conectar à GCA” para renovar." : "O app ainda não está conectado à GCA.", reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a listagem (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
      const linhas = itens.map(linhaDoProdutoV3).filter(Boolean) as any[];
      if (linhas.length) {
        const { error } = await supabase.from("gca_produtos").upsert(linhas, { onConflict: "id" });
        if (error) return json({ erro: "Não consegui gravar os produtos: " + error.message }, 500);
      }
      const total = Number(r.json?.paginacao?.total) || 0;
      return json({ situacao, offset, lidos: linhas.length, total, proximo: itens.length === POR_PAGINA && offset + itens.length < total ? offset + itens.length : null });
    }

    // Sonda só de leitura: testa se alguma rota da v3 (documentada ou não) devolve os anúncios. Devolve apenas status e NOMES de campos, nunca dados.
    if (acao === "sondar") {
      const { data: um } = await supabase.from("gca_produtos").select("id").eq("situacao", "A").eq("tipo_variacao", "N").limit(1);
      const id = (um as any[])?.[0]?.id || (await supabase.from("gca_produtos").select("id").limit(1)).data?.[0]?.id;
      const rotas = ["/anuncios", "/anuncios-produtos", "/produtos/anuncios", "/mapeamentos", "/integracoes", "/ecommerces", "/canais-venda", "/marketplaces", "/lojas-virtuais",
        ...(id ? [`/produtos/${id}`, `/produtos/${id}/anuncios`, `/produtos/${id}/mapeamentos`, `/produtos/${id}/canais`] : [])];
      const resultados: any[] = [];
      for (const caminho of rotas) {
        const r = await chamarV3(caminho, caminho.split("/").length === 2 ? { limit: 1 } : {});
        if (!r.ok && (r.motivo === "nao_conectado" || r.motivo === "venceu")) return json({ erro: "A conexão com a GCA venceu. Clique em “Reconectar”.", reconectar: true }, 401);
        if (r.ok) {
          const j = r.json; const alvo = Array.isArray(j?.itens) ? j.itens[0] : j;
          resultados.push({ caminho, status: 200, campos: alvo && typeof alvo === "object" ? Object.keys(alvo).slice(0, 40) : [], itens: Array.isArray(j?.itens) ? (j?.paginacao?.total ?? j.itens.length) : null });
        } else resultados.push({ caminho, status: r.status ?? 0, motivo: r.motivo, mensagem: r.mensagem?.slice(0, 120) });
        await new Promise((ok) => setTimeout(ok, 400));
      }
      return json({ resultados });
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    return json({ erro: String(e?.message || e).slice(0, 300) }, 502);
  }
}
