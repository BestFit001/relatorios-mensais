// Mapa GCA: lê da conta GCA do Tiny (API 2) os produtos e os canais em que cada um está mapeado, e guarda no Supabase.
// O token fica SÓ em variável de ambiente do servidor (nunca no código, no banco nem na resposta): TINY_API_TOKEN_GCA, ou, se ela não existir,
// o TINY_API_TOKEN (que hoje é o da GCA). A tela mostra o nome da conta que o token lê (info.php) para não haver dúvida de qual conta é.
// TINY_DEVELOPER_ID é opcional: o Tiny só devolve os "mapeamentos" do produto quando a chamada leva um Developer-Id válido.
// Cada chamada faz um pedaço do trabalho (cabe em 60 s); a tela repete até acabar, respeitando o limite de chamadas do Tiny.
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { estourouLimite, linhaDaPesquisa, linhaDoDetalhe, lerMapeamentos, mensagemDeErro } from "../../../lib/tinyGca";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BASE_TINY = "https://api.tiny.com.br/api2";
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });

const ORCAMENTO_MS = 45000;     // tempo máximo de trabalho por chamada
const ESPACO_MS = 900;          // pausa entre chamadas ao Tiny, para não estourar o limite por minuto
const POR_CHAMADA = 60;         // detalhes lidos por chamada, no máximo
const tokenDaConta = () => process.env.TINY_API_TOKEN_GCA || process.env.TINY_API_TOKEN || "";
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function podeVer(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/mapa-gca"));
}

async function chamarTiny(metodo: string, params: Record<string, string>, token: string) {
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  if (process.env.TINY_DEVELOPER_ID) headers["Developer-Id"] = process.env.TINY_DEVELOPER_ID;
  const r = await fetch(`${BASE_TINY}/${metodo}`, { method: "POST", headers, body: new URLSearchParams({ token, formato: "json", ...params }), signal: AbortSignal.timeout(20000) });
  const texto = await r.text();
  try { return JSON.parse(texto)?.retorno; } catch { throw new Error(`O Tiny respondeu algo que não é JSON (HTTP ${r.status}).`); }
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await podeVer(c?.email))) return json({ erro: "Você não tem acesso ao Mapa GCA." }, 403);
  const token = tokenDaConta();
  const acao = String(c?.acao || "");
  if (acao === "status") {
    let conta: string | null = null;
    if (token) {
      try { const r = await chamarTiny("info.php", {}, token); const k = r?.conta; conta = String(k?.fantasia || k?.razao_social || "").trim() || null; } catch { /* sem o nome: a tela só não mostra a conta */ }
    }
    return json({ configurado: !!token, developerId: !!process.env.TINY_DEVELOPER_ID, conta, variavel: process.env.TINY_API_TOKEN_GCA ? "TINY_API_TOKEN_GCA" : "TINY_API_TOKEN" });
  }
  if (!token) return json({ erro: "O token do Tiny não está configurado no servidor (variável TINY_API_TOKEN_GCA ou TINY_API_TOKEN).", configurado: false }, 503);

  try {
    if (acao === "listar") {
      const pagina = Math.max(1, Number(c?.pagina) || 1);
      const r = await chamarTiny("produtos.pesquisa.php", { pesquisa: "", pagina: String(pagina) }, token);
      if (estourouLimite(r)) return json({ limite: true });
      if (String(r?.status).toUpperCase() !== "OK") {
        const msg = mensagemDeErro(r);
        if (/n[aã]o retornou registros|nenhum/i.test(msg) || String(r?.codigo_erro) === "20") return json({ pagina, paginas: pagina, lidos: 0 });
        return json({ erro: "O Tiny recusou a listagem: " + msg }, 422);
      }
      const linhas = (Array.isArray(r.produtos) ? r.produtos : []).map((x: any) => linhaDaPesquisa(x?.produto)).filter(Boolean);
      if (linhas.length) {
        const { error } = await supabase.from("gca_produtos").upsert(linhas as any[], { onConflict: "id" });
        if (error) return json({ erro: "Não consegui gravar os produtos: " + error.message }, 500);
      }
      return json({ pagina, paginas: Number(r.numero_paginas) || pagina, lidos: linhas.length });
    }

    if (acao === "detalhar") {
      const antesDe = typeof c?.antesDe === "string" && !Number.isNaN(Date.parse(c.antesDe)) ? new Date(c.antesDe).toISOString() : null;
      const pendentes = (cabeca: any) => (antesDe ? cabeca.or(`detalhado_em.is.null,detalhado_em.lt.${antesDe}`) : cabeca.is("detalhado_em", null));
      const { data: fila, error: eFila } = await pendentes(supabase.from("gca_produtos").select("id")).order("id").limit(POR_CHAMADA);
      if (eFila) return json({ erro: "Não consegui ler a fila: " + eFila.message }, 500);

      const inicio = Date.now(); let feitos = 0, limite = false, comErro = 0, ultimoErro = "";
      for (const { id } of (fila || []) as { id: string }[]) {
        if (Date.now() - inicio > ORCAMENTO_MS) break;
        const r = await chamarTiny("produto.obter.php", { id }, token);
        if (estourouLimite(r)) { limite = true; break; }
        let atualizacao: any;
        if (String(r?.status).toUpperCase() === "OK" && r.produto) {
          atualizacao = linhaDoDetalhe(r.produto);
          const nomes = lerMapeamentos(r.produto.mapeamentos).filter((m) => m.idEcommerce && m.nome).map((m) => ({ id: m.idEcommerce, nome: m.nome }));
          if (nomes.length) await supabase.from("gca_canais").upsert(nomes, { onConflict: "id", ignoreDuplicates: true });
        } else {
          comErro++; ultimoErro = mensagemDeErro(r);
          atualizacao = { mapeamentos: { erro: ultimoErro }, canais: [], detalhado_em: new Date().toISOString() };   // não repete na mesma rodada
        }
        const { error } = await supabase.from("gca_produtos").update(atualizacao).eq("id", id);
        if (error) return json({ erro: "Não consegui gravar o produto " + id + ": " + error.message }, 500);
        feitos++;
        await dormir(ESPACO_MS);
      }
      const { count } = await pendentes(supabase.from("gca_produtos").select("id", { count: "exact", head: true }));
      return json({ feitos, restantes: count ?? 0, limite, comErro, ultimoErro });
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    return json({ erro: String(e?.message || e).replace(token, "***") }, 502);
  }
}
