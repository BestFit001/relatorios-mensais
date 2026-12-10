// Conta as fotos dos produtos da Best Fit no Tiny (API v3, GET /produtos/{id} → anexos) e guarda o resultado em fotos_tiny.
// Só LÊ o Tiny. O limite do plano é de 30 leituras por minuto: cada chamada trabalha ~40 s e devolve quantos faltam; a tela repete até acabar.
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { chamarV3, repositorioDa } from "../../../lib/tinyV3";
import { aVerificar, montarLinhas, type FotoLida, type ProdutoTiny } from "../../../lib/areaGestor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const repo = repositorioDa("best");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ESPACO_MS = 2100, ORCAMENTO_MS = 40000;

/** Quem tem a Área do gestor (e os administradores) pode ler as fotos. */
async function pode(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  return !!u && (acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/area-gestor")));
}

async function lerTudo(tabela: string, colunas: string, filtro?: (q: any) => any): Promise<any[]> {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    let q: any = supabase.from(tabela).select(colunas); if (filtro) q = filtro(q);
    const { data, error } = await q.order("id").range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data?.length ?? 0) < 1000) break;
  }
  return out;
}

export async function POST(req: Request) {
  let c: any = {};
  try { c = await req.json(); } catch { /* corpo vazio */ }
  if (!(await pode(c?.email))) return json({ erro: "Sem permissão para a Área do gestor." }, 403);
  const modo = c?.modo === "abaixo" ? "abaixo" : "pendentes";
  const min = Number.isFinite(Number(c?.min)) && Number(c.min) > 0 ? Math.floor(Number(c.min)) : 5;
  try {
    const produtos = (await lerTudo("best_produtos", "id,sku,nome,situacao,tipo_variacao,estoque_saldo", (q) => q.eq("situacao", "A").gt("estoque_saldo", 0))) as ProdutoTiny[];
    const fotos = (await lerTudo("fotos_tiny", "id,qtd_fotos,verificado_em")) as FotoLida[];
    const ignorar = new Set<string>(Array.isArray(c?.ignorar) ? c.ignorar.map(String) : []);   // ids que já deram erro nesta rodada: não tenta de novo
    const fila = aVerificar(montarLinhas(produtos, fotos), modo, min).filter((l) => !ignorar.has(l.id));
    const inicio = Date.now(); let feitos = 0; const erros: { id: string; sku: string; msg: string }[] = [];
    for (let i = 0; i < fila.length; i++) {
      if (Date.now() - inicio > ORCAMENTO_MS) break;
      const l = fila[i];
      const r = await chamarV3(`/produtos/${l.id}`, {}, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ feitos, restantes: fila.length - i, erros, limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu" || r.motivo === "sem_acesso") {
          const t = r.motivo === "sem_acesso" ? (r.mensagem || "O Tiny recusou o acesso.") : r.motivo === "venceu" ? "A conexão com o Tiny da Best Fit venceu. Clique em “Reconectar” no Mapa Best." : "O app ainda não está conectado ao Tiny da Best Fit. Conecte em Mapa Best.";
          return json({ feitos, restantes: fila.length - i, erros, erro: t }, 422);
        }
        erros.push({ id: l.id, sku: l.sku, msg: r.mensagem || "o Tiny não respondeu" });
      } else {
        const qtd = Array.isArray(r.json?.anexos) ? r.json.anexos.length : 0;
        const { error } = await supabase.from("fotos_tiny").upsert({ id: l.id, sku: l.sku, qtd_fotos: qtd, verificado_em: new Date().toISOString() }, { onConflict: "id" });
        if (error) return json({ feitos, restantes: fila.length - i, erros, erro: "Não consegui guardar o resultado: " + error.message }, 500);
        feitos++;
      }
      await pausa(ESPACO_MS);
    }
    return json({ feitos, restantes: Math.max(0, fila.length - feitos - erros.length), erros });
  } catch (e: any) { return json({ erro: String(e?.message || e) }, 500); }
}
