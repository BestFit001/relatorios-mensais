// Envia um produto ao Tiny pela API 2 (produto.incluir). O token fica SÓ na variável de ambiente TINY_API_TOKEN do servidor (nunca no código,
// no banco nem na resposta). Quem tem acesso à aba (e os administradores) envia; antes de criar, confere se o SKU já existe; as fotos têm de estar no armazenamento público do app.
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../../lib/perfis";
import { FORM_TINY_VAZIO, MAX_FOTOS_TINY, lerRetornoIncluir, montarProdutoTiny, validarFormTiny, type FormTiny } from "../../../../lib/tinyProduto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BASE_TINY = "https://api.tiny.com.br/api2";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabase = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");

const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });

/** Pode subir produto quem tem acesso à sub-aba (permissão "/gerador-imagens", a mesma das Imagens) e os administradores, que veem todas as abas. */
async function podeSubir(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/gerador-imagens"));
}

async function chamarTiny(metodo: string, params: Record<string, string>, token: string) {
  const corpo = new URLSearchParams({ token, formato: "json", ...params });
  const r = await fetch(`${BASE_TINY}/${metodo}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: corpo, signal: AbortSignal.timeout(45000) });
  const texto = await r.text();
  try { return JSON.parse(texto); } catch { throw new Error(`O Tiny respondeu algo que não é JSON (HTTP ${r.status}).`); }
}

/** Procura o SKU no Tiny (a pesquisa casa por texto; só vale o código idêntico). */
async function acharPorSku(sku: string, token: string): Promise<{ id: string; nome: string } | null> {
  const j = await chamarTiny("produtos.pesquisa.php", { pesquisa: sku }, token);
  const r = j?.retorno;
  if (String(r?.status).toUpperCase() !== "OK") {
    const msg = (r?.erros || []).map((e: any) => e?.erro).filter(Boolean).join("; ");
    if (/n[aã]o retornou registros|nenhum/i.test(msg) || String(r?.codigo_erro) === "20") return null;
    throw new Error("Não consegui consultar o Tiny: " + (msg || "sem detalhe"));
  }
  const lista: any[] = Array.isArray(r.produtos) ? r.produtos : [];
  const p = lista.map((x) => x?.produto).find((x) => String(x?.codigo || "").trim().toLowerCase() === sku.trim().toLowerCase());
  return p ? { id: String(p.id), nome: String(p.nome || "") } : null;
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await podeSubir(c?.email))) return json({ erro: "Você não tem acesso a subir produto ao Tiny. Peça a liberação da aba Imagens / Subir ao Tiny ao administrador." }, 403);
  const token = process.env.TINY_API_TOKEN || "";
  const acao = String(c?.acao || "");

  if (acao === "status") return json({ configurado: !!token });

  const f: FormTiny = { ...FORM_TINY_VAZIO, ...(c?.form || {}) };
  if (!Array.isArray(f.variacoes)) f.variacoes = [];
  if (f.variacoes.length > 100) return json({ erro: "Variações demais para um envio só (máximo 100)." }, 400);
  const imagens: string[] = (Array.isArray(c?.imagens) ? c.imagens : []).map(String);
  const prefixo = `${supabaseUrl}/storage/v1/object/public/`;
  if (imagens.some((u) => !u.startsWith(prefixo))) return json({ erro: "As fotos precisam estar no armazenamento do app." }, 400);
  if (imagens.length > MAX_FOTOS_TINY) return json({ erro: `Máximo de ${MAX_FOTOS_TINY} fotos.` }, 400);
  const problemas = validarFormTiny(f, imagens);
  if (problemas.length) return json({ erro: problemas.join(" "), problemas }, 422);
  if (!token) return json({ erro: "O token do Tiny não está configurado no servidor (variável TINY_API_TOKEN).", configurado: false }, 503);

  try {
    // confere o pai e cada variação: se qualquer SKU já existir no Tiny, nada é criado
    const existentes: { sku: string; id: string; nome: string }[] = [];
    for (const sku of [f.sku, ...f.variacoes.map((v) => v.sku)]) {
      const achado = await acharPorSku(sku, token);
      if (achado) existentes.push({ sku, ...achado });
    }
    const existente = existentes[0] || null;
    if (acao === "verificar") return json({ configurado: true, existe: existentes.length > 0, existente, existentes });
    if (acao !== "enviar") return json({ erro: "Ação desconhecida." }, 400);
    if (c?.confirmar !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
    if (existentes.length) return json({ erro: `${existentes.length === 1 ? "O SKU" : "Os SKUs"} ${existentes.map((x) => x.sku).join(", ")} já ${existentes.length === 1 ? "existe" : "existem"} no Tiny (${existentes[0].nome}). Nada foi criado.`, existe: true, existente, existentes }, 409);
    const resp = await chamarTiny("produto.incluir.php", { produto: JSON.stringify({ produtos: [{ produto: montarProdutoTiny(f, imagens) }] }) }, token);
    const r = lerRetornoIncluir(resp);
    if (!r.ok) return json({ erro: "O Tiny não criou o produto: " + r.erros.join(" | "), erros: r.erros }, 422);
    return json({ ok: true, id: r.id, sku: f.sku, variacoes: f.variacoes.length });
  } catch (e: any) {
    return json({ erro: String(e?.message || e).replace(token, "***") }, 502);
  }
}
