// Busca no Tiny (Best Fit) as fotos dos produtos, por SKU ou por nome, para o IA Posts usar como referência da imagem.
// Só LÊ o Tiny (GET /produtos/{id} → anexos) e baixa as imagens pelo servidor. Só Marketing e Admin.
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { quemTreina } from "../../../lib/mktTreinoServidor";
import { chamarV3, repositorioDa } from "../../../lib/tinyV3";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const repo = repositorioDa("best");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ESPACO_MS = 2100, ORCAMENTO_MS = 42000, MAX_LEITURAS = 8;
const MAX_IMG_BYTES = 1_600_000, MAX_TOTAL_BYTES = 2_900_000;

const escapar = (v: string) => v.replace(/[\\%_]/g, (c) => "\\" + c);
const termoSimples = (v: any) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Só baixa de endereços https públicos (nunca de IP, localhost ou rede interna). */
function urlSegura(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return false;
    const h = x.hostname.toLowerCase();
    if (h === "localhost" || /^[\d.]+$/.test(h) || h.includes(":") || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return false;
    return true;
  } catch { return false; }
}

const urlsDosAnexos = (anexos: any): string[] => (Array.isArray(anexos) ? anexos : [])
  .map((a: any) => String(typeof a === "string" ? a : a?.url || a?.link || "").trim()).filter((u) => u && urlSegura(u));

async function baixar(url: string): Promise<{ mime: string; base64: string; bytes: number } | null> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { Accept: "image/*" } }); clearTimeout(t);
    if (!r.ok) return null;
    const mime = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMG_BYTES) return null;
    return { mime, base64: buf.toString("base64"), bytes: buf.length };
  } catch { return null; }
}

async function candidatos(termo: string, porNome: boolean): Promise<{ id: string; sku: string; nome: string }[]> {
  const cols = "id,sku,nome,tipo_variacao,estoque_saldo,situacao";
  const ordenar = (l: any[]) => l.sort((a, b) => (a.situacao === "A" ? 0 : 1) - (b.situacao === "A" ? 0 : 1) || (b.estoque_saldo > 0 ? 1 : 0) - (a.estoque_saldo > 0 ? 1 : 0));
  let lista: any[] = [];
  if (!porNome) {
    const ex = await supabase.from("best_produtos").select(cols).ilike("sku", escapar(termo)).limit(5);
    lista = (ex.data as any[]) || [];
    if (!lista.length) lista = ((await supabase.from("best_produtos").select(cols).ilike("sku", escapar(termo) + "%").order("sku").limit(8)).data as any[]) || [];
  } else {
    lista = ((await supabase.from("best_produtos").select(cols).ilike("nome", "%" + escapar(termo) + "%").limit(12)).data as any[]) || [];
  }
  return ordenar(lista).slice(0, 3).map((p) => ({ id: String(p.id), sku: String(p.sku || ""), nome: String(p.nome || "") }));
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return json({ erro: "origem não permitida" }, 403);
  let c: any = {}; try { c = await req.json(); } catch { /* corpo vazio */ }
  if (!(await quemTreina(emailDaSessao(req)))) return json({ erro: "Sem permissão: as fotos do Tiny são só para Marketing e Administradores." }, 403);
  const skus = (Array.isArray(c?.skus) ? c.skus : []).map(termoSimples).filter(Boolean).slice(0, 4) as string[];
  const nome = termoSimples(c?.busca);
  const termos: { termo: string; porNome: boolean }[] = [...skus.map((t) => ({ termo: t, porNome: false })), ...(nome ? [{ termo: nome, porNome: true }] : [])];
  if (!termos.length) return json({ erro: "Informe o SKU ou parte do nome do produto." }, 400);
  const porTermo = Math.max(1, Math.min(4, Math.round(Number(c?.porSku) || 2)));

  const inicio = Date.now(); let leituras = 0, bytesTotal = 0, ultimaLeitura = 0;
  const fotos: { termo: string; sku: string; nome: string; mime: string; base64: string }[] = [];
  const semFoto: string[] = []; const avisos: string[] = [];
  const lerProduto = async (id: string): Promise<{ ok: true; json: any } | { ok: false; fatal?: string }> => {
    if (leituras >= MAX_LEITURAS || Date.now() - inicio > ORCAMENTO_MS) return { ok: false };
    const espera = ultimaLeitura ? ESPACO_MS - (Date.now() - ultimaLeitura) : 0; if (espera > 0) await pausa(espera);
    leituras++; ultimaLeitura = Date.now();
    const r = await chamarV3(`/produtos/${id}`, {}, repo);
    if (r.ok) return { ok: true, json: r.json };
    if (r.motivo === "limite") return { ok: false, fatal: "O Tiny pediu uma pausa (limite de leituras por minuto). Tente de novo em 1 minuto." };
    if (r.motivo === "nao_conectado" || r.motivo === "venceu") return { ok: false, fatal: "A conexão com o Tiny da Best Fit não está ativa. Reconecte no Mapa Best." };
    if (r.motivo === "sem_acesso") return { ok: false, fatal: r.mensagem || "O Tiny recusou o acesso." };
    return { ok: false };
  };

  try {
    for (const { termo, porNome } of termos) {
      const lista = await candidatos(termo, porNome);
      if (!lista.length) { semFoto.push(termo); continue; }
      let achou = 0;
      for (const p of lista) {
        if (achou >= porTermo) break;
        const r = await lerProduto(p.id);
        if (!r.ok) { if (r.fatal) return json({ erro: r.fatal, fotos, semFoto }, 422); continue; }
        let urls = urlsDosAnexos(r.json?.anexos);
        const pai = r.json?.produtoPai?.id;
        if (!urls.length && pai && String(r.json?.tipoVariacao || "").toUpperCase() === "V") {
          const rp = await lerProduto(String(pai));
          if (!rp.ok && rp.fatal) return json({ erro: rp.fatal, fotos, semFoto }, 422);
          if (rp.ok) urls = urlsDosAnexos(rp.json?.anexos);
        }
        for (const u of urls.slice(0, porTermo * 2)) {
          if (achou >= porTermo || bytesTotal >= MAX_TOTAL_BYTES) break;
          const img = await baixar(u);
          if (!img) continue;
          if (bytesTotal + img.bytes > MAX_TOTAL_BYTES) { avisos.push("Algumas fotos ficaram de fora para a resposta não ficar pesada demais."); break; }
          bytesTotal += img.bytes; achou++;
          fotos.push({ termo, sku: p.sku, nome: p.nome, mime: img.mime, base64: img.base64 });
        }
        if (achou) break;   // já tem fotos deste produto: não precisa gastar leituras com os parecidos
      }
      if (!achou) semFoto.push(termo);
    }
    return json({ fotos, semFoto, avisos, leituras });
  } catch (e: any) { return json({ erro: String(e?.message || e), fotos, semFoto }, 500); }
}
