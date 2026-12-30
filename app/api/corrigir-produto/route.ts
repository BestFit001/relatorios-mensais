// Correção de um produto da Best Fit que já está no Tiny: lê o produto, a IA propõe os textos corrigidos (instrução do analista e/ou anúncio do Mercado Livre) e,
// só com "confirmar", grava no Tiny (PUT /produtos/{id}) e relê para conferir o que foi gravado. Usa a conexão da Best Fit (a mesma do Mapa Best).
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { chamarV3, permissoesDoToken, repositorioDa } from "../../../lib/tinyV3";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { MOTIVO_SEM_CHAVE } from "../../../lib/adaptarModelo";
import { ErroValidacao } from "../../../lib/concorrentes/tipos";
import { lerAnuncioML } from "../../../lib/anuncioML";
import { anuncioDeTextoColado } from "../../../lib/anuncioTextoColado";
import { idDoAnuncio } from "../../../lib/concorrentes/mercadolivre/url";
import {
  CAMPOS_TEXTO, TEXTO_VAZIO, conferirGravacao, corpoAtualizarProdutoV3, lerCorrecao, mudancas, pedidoCorrecaoProduto, textoDoProdutoV3,
  type CampoTexto, type TextoProduto,
} from "../../../lib/correcaoProduto";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const repo = repositorioDa("best");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const PAGINAS = ["/correcao-anuncios", "/produtos"];
const CAMPOS_VALIDOS = new Set<string>(CAMPOS_TEXTO.map((c) => c.campo));

async function pode(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && PAGINAS.some((p) => u.paginas_permitidas.includes(p)));
}

/** Traduz a falha da API do Tiny em texto para a tela. */
async function falha(r: any, o: string, escrita = false) {
  if (r.motivo === "limite") return json({ erro: `O Tiny pediu uma pausa (limite de chamadas). Tente de novo em ${r.esperarS ?? 60}s.`, limite: r.esperarS ?? 60 }, 429);
  if (r.motivo === "nao_conectado") return json({ erro: "O app ainda não está conectado ao Tiny da Best Fit. Conecte em Mapa Best.", reconectar: true }, 422);
  if (r.motivo === "venceu") return json({ erro: "A conexão com o Tiny da Best Fit venceu. Clique em “Reconectar” no Mapa Best.", reconectar: true }, 422);
  if (r.motivo === "sem_acesso") {
    const token = escrita ? await permissoesDoToken(repo) : "";
    return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Se o aplicativo do Tiny não tem permissão para ${o}, ela precisa ser liberada lá e a conexão refeita no Mapa Best.${token ? " " + token : ""}`, reconectar: true }, 422);
  }
  return json({ erro: `${o}: ${r.mensagem || "sem detalhe"}` }, 422);
}

const campoDe = (v: any): CampoTexto[] => (Array.isArray(v) ? v : []).map(String).filter((c) => CAMPOS_VALIDOS.has(c)) as CampoTexto[];
/** Texto vindo do navegador: só os campos conhecidos, como string e com limite. */
function textoRecebido(v: any, limite = 9000): TextoProduto {
  const t = { ...TEXTO_VAZIO };
  if (v && typeof v === "object") (Object.keys(t) as CampoTexto[]).forEach((c) => { t[c] = String(v[c] ?? "").slice(0, limite); });
  return t;
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await pode(emailDaSessao(req)))) return json({ erro: "Você não tem acesso à correção de anúncios. Peça a liberação ao administrador." }, 403);
  const acao = String(c?.acao || "");

  try {
    // ── lê o produto no Tiny (variação escolhida: usa o pai, que é onde ficam título e descrição) ──
    if (acao === "ler") {
      const id = String(c?.id || "");
      if (!/^\d{1,15}$/.test(id)) return json({ erro: "Produto inválido." }, 400);
      let r = await chamarV3(`/produtos/${id}`, {}, repo);
      if (!r.ok) return await falha(r, "ler o produto");
      let viaPai = false;
      const pai = r.json?.produtoPai?.id;
      if (String(r.json?.tipoVariacao || "").toUpperCase() === "V" && pai) { r = await chamarV3(`/produtos/${pai}`, {}, repo); if (!r.ok) return await falha(r, "ler o produto pai"); viaPai = true; }
      const p = r.json || {};
      return json({
        id: Number(p.id) || Number(id), sku: String(p.sku ?? p.codigo ?? ""), marca: String(p.marca?.nome || ""), texto: textoDoProdutoV3(p),
        variacoes: Array.isArray(p.variacoes) ? p.variacoes.length : 0, viaPai,
      });
    }

    // ── a IA propõe os textos (não grava nada) ──
    if (acao === "gerar") {
      const campos = campoDe(c?.campos);
      if (!campos.length) return json({ erro: "Marque pelo menos um campo de texto para corrigir." }, 400);
      const instrucao = String(c?.instrucao || "").slice(0, 3000);
      const link = String(c?.linkAnuncio || "").trim().slice(0, 500);
      const provedores = provedoresConfigurados();
      if (!provedores.length) return json({ erro: MOTIVO_SEM_CHAVE }, 503);
      const atual = textoRecebido(c?.atual);
      // texto colado pelo usuário (o Mercado Livre bloqueia a leitura pelo servidor) vale no lugar da leitura do link
      const textoColado = String(c?.textoAnuncio || "").slice(0, 20000);
      let anuncio = null;
      if (textoColado) {
        const t = anuncioDeTextoColado(textoColado, link, idDoAnuncio(link) || "");
        if (!t.anuncio) return json({ erro: t.erro, anuncio: true }, 400);
        anuncio = t.anuncio;
      } else if (link) {
        try { anuncio = await lerAnuncioML(link); }
        catch (e: any) { return json({ erro: e?.message || "Não consegui ler o anúncio do Mercado Livre.", anuncio: true }, e instanceof ErroValidacao ? 400 : 502); }
      }
      const pedido = pedidoCorrecaoProduto({ atual, marca: String(c?.marca || "").slice(0, 80), campos, instrucao, anuncio, proposta: c?.proposta ? textoRecebido(c.proposta) : null });
      const res = await gerarTexto(provedores, pedido, { json: true, maxTokens: 3500, prazoFinal: Date.now() + 52_000, aceitar: (t) => lerCorrecao(t, campos) !== null });
      const proposta = res.texto ? lerCorrecao(res.texto, campos) : null;
      if (!proposta) return json({ erro: `A IA não conseguiu montar a correção. ${resumirFalhas(res.falhas)}`.trim() }, 502);
      return json({ proposta, ia: res.provedor, anuncio: anuncio ? { titulo: anuncio.titulo, mlb_id: anuncio.mlb_id, fonte: anuncio.fonte } : null });
    }

    // ── grava no Tiny e confere ──
    if (acao === "enviar") {
      const id = String(c?.id || "");
      if (!/^\d{1,15}$/.test(id)) return json({ erro: "Produto inválido." }, 400);
      if (c?.confirmar !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
      const atual = textoRecebido(c?.atual);
      const novo: Partial<TextoProduto> = {};
      const recebido = textoRecebido(c?.mudou);
      campoDe(Object.keys(c?.mudou || {})).forEach((k) => { if (recebido[k].trim()) novo[k] = recebido[k]; });
      const mudou = mudancas(atual, novo);
      if (!Object.keys(mudou).length) return json({ erro: "Não há nenhuma diferença para enviar ao Tiny." }, 400);
      const corpo = corpoAtualizarProdutoV3(atual, mudou);
      if (c?.simular === true) return json({ simulacao: true, corpo });
      const r = await chamarV3(`/produtos/${id}`, {}, repo, { metodo: "PUT", corpo });
      if (!r.ok) return await falha(r, "alterar o produto", true);
      // o Tiny pode responder sucesso sem gravar: relê e confere campo a campo
      const lido = await chamarV3(`/produtos/${id}`, {}, repo);
      if (!lido.ok) return json({ ok: true, conferido: false, aviso: "O Tiny aceitou a alteração, mas não consegui reler o produto para conferir. Abra o produto no Tiny para ver." });
      const conferencia = conferirGravacao(mudou, textoDoProdutoV3(lido.json));
      const naoGravou = (Object.keys(conferencia) as CampoTexto[]).filter((k) => !conferencia[k]);
      return json({ ok: true, conferido: true, conferencia, naoGravou, texto: textoDoProdutoV3(lido.json) });
    }

    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    return json({ erro: "Erro inesperado: " + (e?.message || e) }, 500);
  }
}
