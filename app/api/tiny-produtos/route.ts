// Produtos da Best Fit no Tiny pela API v3: puxar o produto completo (modelo para as descrições), criar produto com variações e enviar fotos.
// Usa a conexão da conta Best Fit (a mesma do Mapa Best). Quem tem Novos Cadastros ou Imagens (e os administradores) usa; o app só escreve no Tiny com "confirmar".
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { chamarV3, permissoesDoToken, repositorioDa } from "../../../lib/tinyV3";
import { ajusteDaVariacao, completarFormComBase, categoriaNaArvore, partesDoCaminho, modeloDoProdutoV3, corpoCriarProdutoV3, corpoVariacaoV3, planejarVariacoes, formatosGradeDoPai, recusaDeGrade, formatosAnexosV3, recusaDeFormato } from "../../../lib/tinyModelo";
import { FORM_TINY_VAZIO, MAX_FOTOS_TINY, validarFormTiny, type FormTiny } from "../../../lib/tinyProduto";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabase = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const repo = repositorioDa("best");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const PAGINAS = ["/produtos", "/gerador-imagens"];

async function pode(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && PAGINAS.some((p) => u.paginas_permitidas.includes(p)));
}

type Falha = { erro: string; status?: number; reconectar?: boolean; limite?: number };
/** Traduz a falha da API em texto para a tela. */
function falha(r: any, o: string): Falha {
  if (r.motivo === "limite") return { erro: `O Tiny pediu uma pausa (limite de chamadas). Tente de novo em ${r.esperarS ?? 60}s.`, limite: r.esperarS ?? 60 };
  if (r.motivo === "nao_conectado") return { erro: "O app ainda não está conectado ao Tiny da Best Fit. Conecte em Mapa Best.", reconectar: true };
  if (r.motivo === "venceu") return { erro: "A conexão com o Tiny da Best Fit venceu. Clique em “Reconectar” no Mapa Best.", reconectar: true };
  if (r.motivo === "sem_acesso") return { erro: `${r.mensagem || "O Tiny recusou o acesso."} Se o aplicativo do Tiny não tem permissão para ${o}, ela precisa ser liberada lá e a conexão refeita no Mapa Best.` };
  return { erro: `${o}: ${r.mensagem || "sem detalhe"}`, status: r.status };
}
/** Igual a `falha`, para chamadas que escrevem no Tiny: se o Tiny recusou por permissão, diz o que o token atual traz e pede para reconectar (a permissão liberada depois da conexão só vale num token novo). */
async function falhaEscrita(r: any, o: string): Promise<Falha> {
  const f = falha(r, o);
  if (r.motivo !== "sem_acesso") return f;
  const token = await permissoesDoToken(repo);
  return { ...f, erro: `${r.mensagem || "O Tiny recusou o acesso."} A permissão liberada no Tiny só vale num token novo: clique em “Reconectar” (Mapa Best) e tente de novo.${token ? " " + token : ""}`, reconectar: true };
}

/** Produtos do Tiny com esse SKU exato (a busca da API casa por texto; só vale o código idêntico). */
async function acharPorSku(sku: string): Promise<{ id: number; sku: string; nome: string; tipoVariacao?: string; idPai?: number | null } | null | Falha> {
  const r = await chamarV3("/produtos", { codigo: sku, limit: 20 }, repo);
  if (!r.ok) return falha(r, "consultar o produto");
  const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
  const p = itens.find((x) => String(x?.sku ?? x?.codigo ?? "").trim().toLowerCase() === sku.trim().toLowerCase());
  return p ? { id: Number(p.id), sku: String(p.sku ?? p.codigo), nome: String(p.descricao ?? p.nome ?? ""), tipoVariacao: p.tipoVariacao, idPai: p.produtoPai?.id ?? null } : null;
}
const ehFalha = (x: any): x is Falha => !!x && typeof x === "object" && "erro" in x;

/** SKUs que o app já conhece do Tiny (tabela do Mapa Best, atualizada sozinha): id do Tiny por SKU, sem gastar chamadas da API. */
async function idsConhecidos(skus: string[]): Promise<Map<string, number>> {
  const mapa = new Map<string, number>();
  for (let i = 0; i < skus.length; i += 100) {
    const { data } = await supabase.from("best_produtos").select("id,sku").in("sku", skus.slice(i, i + 100));
    (data || []).forEach((r: any) => mapa.set(String(r.sku).trim().toLowerCase(), Number(r.id)));
  }
  return mapa;
}

/** Id da categoria pelo caminho ("Pai >> Filha"), olhando a árvore de categorias do Tiny. Sem achar, devolve null (o produto é criado sem categoria e a tela avisa). */
async function categoriaPorCaminho(caminho: string): Promise<{ id: number | null; motivo?: string }> {
  if (!partesDoCaminho(caminho).length) return { id: null, motivo: "sem categoria informada" };
  const r = await chamarV3("/categorias/todas", {}, repo);
  if (!r.ok) return { id: null, motivo: `não consegui ler as categorias do Tiny (${r.mensagem || r.motivo})` };
  return categoriaNaArvore(r.json, caminho);
}
async function marcaPorNome(nome: string): Promise<number | null> {
  if (!nome.trim()) return null;
  const r = await chamarV3("/marcas", { nome, limit: 20 }, repo);
  if (!r.ok) return null;
  const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : Array.isArray(r.json) ? r.json : [];
  const m = itens.find((x) => String(x?.nome ?? x?.descricao ?? "").trim().toLowerCase() === nome.trim().toLowerCase());
  return m && Number.isFinite(Number(m.id)) ? Number(m.id) : null;
}

/** Produto base (o exemplo do Tiny) pelo SKU, lido ao vivo no Tiny; se o SKU for de uma variação, vale o pai dela. A categoria e o que o cadastro não preencheu vêm dele. */
async function produtoBaseDoTiny(sku: any): Promise<{ base: any | null; motivo?: string }> {
  const s = txtV(sku);
  if (!s) return { base: null, motivo: "nenhum produto base foi escolhido" };
  const a = await acharPorSku(s);
  if (ehFalha(a)) return { base: null, motivo: a.erro };
  if (!a) return { base: null, motivo: `o produto base ${s} não existe no Tiny` };
  let r = await chamarV3(`/produtos/${a.id}`, {}, repo);
  if (!r.ok) return { base: null, motivo: `não consegui ler o produto base ${s} (${r.mensagem || r.motivo})` };
  const pai = r.json?.produtoPai?.id;
  if (txtV(r.json?.tipoVariacao) === "V" && pai) { r = await chamarV3(`/produtos/${pai}`, {}, repo); if (!r.ok) return { base: null, motivo: `não consegui ler o pai do produto base ${s}` }; }
  return { base: r.json };
}

/**
 * O pai já existe no Tiny: lê o pai, compara as variações e inclui (POST /produtos/{id}/variacoes) só as que faltam.
 * Não mexe nos dados do próprio pai nem nas variações que já existem. Pode ser chamada de novo: cada chamada recalcula o que ainda falta.
 */
async function completarPai(idPai: number, f: FormTiny, conhecidos: Map<string, number>, c: any) {
  const rp = await chamarV3(`/produtos/${idPai}`, {}, repo);
  if (!rp.ok) return json(falha(rp, "ler o produto pai"), rp.motivo === "limite" ? 429 : 422);
  const pai = rp.json;
  const tv = txtV(pai?.tipoVariacao), tp = txtV(pai?.tipo);
  if (tv === "V") return json({ erro: `O SKU ${f.sku} é uma variação de outro produto no Tiny, não um pai. Nada foi alterado.` }, 409);
  const ehPai = tv === "P" || tp === "V" || (Array.isArray(pai?.variacoes) && pai.variacoes.length > 0);
  if (!ehPai) return json({ erro: `O SKU ${f.sku} já existe no Tiny como produto simples (sem variações). Não dá para incluir variações nele por aqui: transforme em produto com variações no Tiny ou use outro SKU. Nada foi alterado.` }, 409);
  const plano = planejarVariacoes(pai, f.variacoes);
  if (plano.problemas.length) return json({ erro: `${plano.problemas.join(" ")} Nada foi alterado.`, problemas: plano.problemas }, 422);
  // SKU que o app já conhece no Tiny mas que não é variação deste pai: não cria duplicado
  const fora = plano.faltam.filter((v) => conhecidos.has(v.sku.trim().toLowerCase()));
  if (fora.length) return json({ existe: true, existentes: fora.map((v) => v.sku), erro: `${fora.length === 1 ? "O SKU" : "Os SKUs"} ${fora.slice(0, 8).map((v) => v.sku).join(", ")} já ${fora.length === 1 ? "existe" : "existem"} no Tiny, mas ${fora.length === 1 ? "não é variação" : "não são variações"} do pai ${f.sku}. Nada foi alterado.` }, 409);
  const base = { id: idPai, sku: f.sku, atualizado: true, variacoes: f.variacoes.length, jaTinha: plano.existentes.length };
  if (!plano.faltam.length) return json({ ok: true, ...base, adicionadas: 0, jaCompleto: true, avisos: [] });
  const corpos = plano.faltam.map((v) => ({ sku: v.sku, corpo: corpoVariacaoV3(v, f.preco) }));
  if (c?.simular === true) return json({ simulacao: true, atualizacao: true, ...base, caminho: `/produtos/${idPai}/variacoes`, corpos });
  if (c?.confirmar !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
  const adicionadas: string[] = [], erros: string[] = [];
  const inicio = Date.now();
  let restantes = 0;
  for (let i = 0; i < corpos.length; i++) {
    if (Date.now() - inicio > 40000) { restantes = corpos.length - i; break; }
    const r = await chamarV3(`/produtos/${idPai}/variacoes`, {}, repo, { metodo: "POST", corpo: corpos[i].corpo });
    if (r.ok) adicionadas.push(corpos[i].sku);
    else {
      if (r.motivo === "sem_acesso" || r.motivo === "nao_conectado" || r.motivo === "venceu") return json(await falhaEscrita(r, "incluir a variação no produto pai"), 422);
      if (r.motivo === "limite") { restantes = corpos.length - i; break; }
      erros.push(`${corpos[i].sku}: ${r.mensagem || "o Tiny recusou"}`);
    }
    if (i < corpos.length - 1) await pausa(2100);
  }
  if (!adicionadas.length && erros.length) return json({ erro: `O Tiny não aceitou as variações novas do pai ${f.sku}: ${erros.slice(0, 4).join(" | ")}. Nada foi incluído.`, status: 422 }, 422);
  return json({ ok: true, ...base, adicionadas: adicionadas.length, listaAdicionadas: adicionadas, restantes, parcial: restantes > 0, avisos: erros.map((e) => `Variação não incluída, ${e}`) });
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await pode(emailDaSessao(req)))) return json({ erro: "Você não tem acesso a produtos do Tiny. Peça a liberação de Novos Cadastros ao administrador." }, 403);
  const acao = String(c?.acao || "");

  try {
    // ── puxa o produto completo (e as variações) para servir de modelo ──
    if (acao === "modelo") {
      let id = /^\d{1,15}$/.test(String(c?.id || "")) ? Number(c.id) : 0;
      const termo = String(c?.termo || "").trim();
      if (!id) {
        if (termo.length < 2) return json({ erro: "Digite o SKU (ou parte do nome) do produto do Tiny." }, 400);
        const sku = await idsConhecidos([termo]);
        let achouSku = sku.get(termo.toLowerCase()) || 0;
        if (!achouSku) {
          const a = await acharPorSku(termo);
          if (ehFalha(a)) return json(a, a.limite ? 429 : 422);
          achouSku = a?.id || 0;
        }
        if (achouSku) id = achouSku;
        else {
          // não é um SKU: procura pelo nome nos produtos conhecidos (só pais e simples)
          const { data } = await supabase.from("best_produtos").select("id,sku,nome,tipo_variacao").eq("situacao", "A").in("tipo_variacao", ["N", "P"]).ilike("nome", `%${termo.replace(/[%_]/g, " ")}%`).limit(8);
          const lista = ((data as any[]) || []).map((x) => ({ id: Number(x.id), sku: String(x.sku || ""), nome: String(x.nome || "") }));
          if (!lista.length) return json({ erro: `Não achei nenhum produto do Tiny com “${termo}” no SKU ou no nome.` }, 404);
          if (lista.length > 1) return json({ candidatos: lista });
          id = lista[0].id;
        }
      }
      let r = await chamarV3(`/produtos/${id}`, {}, repo);
      if (!r.ok) return json(falha(r, "ler o produto"), r.motivo === "limite" ? 429 : 422);
      // variação escolhida: o modelo é o pai dela
      const pai = r.json?.produtoPai?.id;
      if (txtV(r.json?.tipoVariacao) === "V" && pai) { r = await chamarV3(`/produtos/${pai}`, {}, repo); if (!r.ok) return json(falha(r, "ler o produto pai"), 422); }
      const modelo = modeloDoProdutoV3(r.json);
      if (!modelo) return json({ erro: "O Tiny devolveu o produto sem dados que eu consiga usar." }, 422);
      return json({ modelo });
    }

    // ── confere SKUs antes de criar ──
    const prepararForm = (): { f: FormTiny; erro?: string } => {
      const f: FormTiny = { ...FORM_TINY_VAZIO, ...(c?.form || {}) };
      if (!Array.isArray(f.variacoes)) f.variacoes = [];
      if (f.variacoes.length > 100) return { f, erro: "Variações demais para um envio só (máximo 100)." };
      return { f };
    };

    if (acao === "criar") {
      const { f, erro } = prepararForm(); if (erro) return json({ erro }, 400);
      const problemas = validarFormTiny(f, []);
      if (problemas.length) return json({ erro: problemas.join(" "), problemas }, 422);
      const todos = [f.sku, ...f.variacoes.map((v) => v.sku)];
      const conhecidos = await idsConhecidos(todos);
      const jaTem = todos.filter((s) => conhecidos.has(s.trim().toLowerCase()));
      const noPai = await acharPorSku(f.sku); if (ehFalha(noPai)) return json(noPai, noPai.limite ? 429 : 422);
      const idPai = conhecidos.get(f.sku.trim().toLowerCase()) || noPai?.id || 0;
      // o pai já existe no Tiny e o cadastro tem variações: edita o pai e inclui só as variações que ele ainda não tem
      if (idPai && f.variacoes.length) return await completarPai(idPai, f, conhecidos, c);
      if (noPai && !jaTem.includes(f.sku)) jaTem.push(f.sku);
      if (jaTem.length) return json({ existe: true, existentes: jaTem, erro: `${jaTem.length === 1 ? "O SKU" : "Os SKUs"} ${jaTem.slice(0, 8).join(", ")}${jaTem.length > 8 ? "…" : ""} já ${jaTem.length === 1 ? "existe" : "existem"} no Tiny. Nada foi criado.` }, 409);
      const avisos: string[] = [];
      let categoriaId: number | null = Number(c?.categoriaId) || null, marcaId: number | null = Number(c?.marcaId) || null;
      // produto base do Tiny (lido agora): a categoria é a dele e o que o cadastro deixou em branco vem dele
      let form = f;
      if (c?.baseSku) {
        const b = await produtoBaseDoTiny(c.baseSku);
        if (b.base) { form = completarFormComBase(f, b.base); if (!categoriaId && Number(b.base?.categoria?.id)) categoriaId = Number(b.base.categoria.id); if (!Number(b.base?.categoria?.id)) avisos.push(`O produto base ${txtV(c.baseSku)} está sem categoria no Tiny.`); }
        else avisos.push(`Não consegui usar o produto base: ${b.motivo}.`);
      }
      if (!categoriaId && f.categoria) { const cat = await categoriaPorCaminho(f.categoria); categoriaId = cat.id; if (!categoriaId) avisos.push(`Não achei a categoria “${f.categoria}” no Tiny (${cat.motivo}): o produto foi criado sem categoria.`); }
      if (!marcaId && form.marca) { marcaId = await marcaPorNome(form.marca); if (!marcaId) avisos.push(`Não achei a marca “${form.marca}” no Tiny: o produto foi criado sem marca.`); }
      const corpo = corpoCriarProdutoV3(form, { categoriaId, marcaId });
      if (c?.simular === true) return json({ simulacao: true, corpo, avisos });
      if (c?.confirmar !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
      let r = await chamarV3("/produtos", {}, repo, { metodo: "POST", corpo });
      // pai com variações: se o Tiny recusar por falta da grade do pai, tenta os outros formatos (a recusa de validação não cria nada)
      let gradePai = "";
      if (!r.ok && f.variacoes.length && recusaDeGrade(String(r.mensagem || ""))) {
        for (const fmt of formatosGradeDoPai(f)) {
          const tentativa = await chamarV3("/produtos", {}, repo, { metodo: "POST", corpo: { ...corpo, grade: fmt.grade } });
          if (tentativa.ok || !recusaDeGrade(String(tentativa.mensagem || ""))) { r = tentativa; gradePai = fmt.nome; break; }
          r = tentativa;
        }
      }
      if (!r.ok) return json(await falhaEscrita(r, "criar o produto"), r.motivo === "limite" ? 429 : 422);
      if (gradePai) avisos.push(`O Tiny exigiu a grade no pai; aceitou o formato “${gradePai}”.`);
      const id = Number(r.json?.id ?? r.json?.dados?.id) || null;
      // confere se o Tiny gravou "Controlar estoque = Sim"; se veio "Não", tenta corrigir e, se não der, avisa para ativar à mão
      if (id) {
        try {
          const lido = await chamarV3(`/produtos/${id}`, {}, repo);
          const controla = lido.ok ? lido.json?.estoque?.controlar : undefined;
          if (lido.ok && controla === false) {
            const ajuste = await chamarV3(`/produtos/${id}`, {}, repo, { metodo: "PUT", corpo: { estoque: { controlar: true } } });
            const depois = ajuste.ok ? await chamarV3(`/produtos/${id}`, {}, repo) : null;
            if (!(depois?.ok && depois.json?.estoque?.controlar === true)) avisos.push("O Tiny criou o produto com “Controlar estoque: Não” e não consegui mudar para “Sim”: ative em Produto > Estoque.");
          }
        } catch { /* a conferência é só um extra: o produto já foi criado */ }
      }
      return json({ ok: true, id, sku: f.sku, variacoes: f.variacoes.length, avisos, resposta: r.json && typeof r.json === "object" ? r.json : null });
    }

    // ── fotos: cada item é um SKU (produto simples, pai ou variação) com os links das fotos ──
    if (acao === "imagens") {
      const itens: { sku: string; urls: string[] }[] = (Array.isArray(c?.itens) ? c.itens : []).map((x: any) => ({ sku: String(x?.sku || "").trim(), urls: (Array.isArray(x?.urls) ? x.urls : []).map(String) })).filter((x: any) => x.sku && x.urls.length);
      if (!itens.length) return json({ erro: "Nenhuma foto para enviar." }, 400);
      if (itens.length > 60) return json({ erro: "Itens demais para um envio só (máximo 60)." }, 400);
      const prefixo = `${supabaseUrl}/storage/v1/object/public/`;
      for (const it of itens) {
        if (it.urls.some((u) => !u.startsWith(prefixo))) return json({ erro: "As fotos precisam estar no armazenamento do app." }, 400);
        if (it.urls.length > MAX_FOTOS_TINY) return json({ erro: `O SKU ${it.sku} tem ${it.urls.length} fotos; o máximo é ${MAX_FOTOS_TINY} por produto ou variação.` }, 400);
      }
      if (c?.confirmar !== true) return json({ erro: "Falta a confirmação do envio." }, 400);
      const conhecidos = await idsConhecidos(itens.map((i) => i.sku));
      const resultados: { sku: string; ok: boolean; fotos?: number; erro?: string; aviso?: string }[] = [];
      const inicio = Date.now();
      for (const it of itens) {
        if (Date.now() - inicio > 48000) { resultados.push({ sku: it.sku, ok: false, erro: "Ficou para a próxima rodada (tempo do servidor)." }); continue; }
        let id = conhecidos.get(it.sku.toLowerCase()) || 0;
        if (!id) { const a = await acharPorSku(it.sku); if (ehFalha(a)) { resultados.push({ sku: it.sku, ok: false, erro: a.erro }); if (a.limite) break; continue; } id = a?.id || 0; await pausa(1500); }
        if (!id) { resultados.push({ sku: it.sku, ok: false, erro: "O SKU não existe no Tiny." }); continue; }
        // tenta os formatos de corpo (recusa de formato não altera nada); "substituir" = PUT; se o PUT não aceitar nenhum formato, acrescenta com POST e avisa
        let metodo: "PUT" | "POST" = c?.substituir === true ? "PUT" : "POST"; let aviso = ""; let r: any = null;
        const formatos = formatosAnexosV3(it.urls);
        for (let tentativa = 0; tentativa < 2; tentativa++) {
          for (const fmt of formatos) {
            r = await chamarV3(`/produtos/${id}/anexos`, {}, repo, { metodo, corpo: fmt.corpo });
            if (r.ok || !recusaDeFormato(String(r.mensagem || ""))) break;
          }
          if (r.ok || !recusaDeFormato(String(r.mensagem || "")) || metodo === "POST") break;
          metodo = "POST"; aviso = "O Tiny não aceitou substituir as fotos: elas foram acrescentadas (as antigas continuam; apague-as no Tiny se precisar).";
        }
        if (r.ok) {
          // HTTP 2xx não prova que as fotos ficaram no produto: confere no Tiny (ele baixa as imagens pelo link, então dá uns segundos)
          let noTiny = -1; let formaResposta = "";
          for (let v = 0; v < 3 && noTiny < 1; v++) {
            await pausa(v === 0 ? 1500 : 2500);
            const g = await chamarV3(`/produtos/${id}/anexos`, {}, repo);
            if (!g.ok) { formaResposta = `a conferência falhou (${g.motivo}${g.mensagem ? ": " + g.mensagem : ""})`; if (g.motivo === "limite") break; continue; }
            const j: any = g.json;
            const lista = Array.isArray(j) ? j : Array.isArray(j?.itens) ? j.itens : Array.isArray(j?.anexos) ? j.anexos : Array.isArray(j?.dados) ? j.dados : null;
            formaResposta = lista ? "" : `resposta inesperada do Tiny (campos: ${Object.keys(j || {}).join(", ") || "vazia"})`;
            noTiny = lista ? lista.length : -1;
            if (!lista) break;
          }
          if (noTiny === 0) resultados.push({ sku: it.sku, ok: false, erro: `O Tiny respondeu que aceitou (${metodo}), mas o produto ${id} continua sem fotos. Confira no Tiny em alguns minutos; se não aparecerem, o link das imagens pode estar sendo recusado por ele. Resposta: ${JSON.stringify(r.json ?? null).slice(0, 160)}` });
          else resultados.push({ sku: it.sku, ok: true, fotos: it.urls.length, ...(aviso || formaResposta ? { aviso: [aviso, formaResposta ? `Não consegui confirmar no Tiny: ${formaResposta}.` : ""].filter(Boolean).join(" ") } : {}) });
        } else { const f = await falhaEscrita(r, "enviar as fotos"); resultados.push({ sku: it.sku, ok: false, erro: f.erro }); if (f.limite || f.reconectar) break; }
        await pausa(2100);
      }
      return json({ ok: resultados.every((x) => x.ok), resultados });
    }

    // ── marca, peso e medidas nas VARIAÇÕES (o Tiny não herda do pai): lê cada filho e corrige só o que falta; pode ser chamada de novo até restantes = 0 ──
    if (acao === "completarFilhos") {
      const f: FormTiny = { ...FORM_TINY_VAZIO, ...(c?.form || {}), variacoes: Array.isArray(c?.form?.variacoes) ? c.form.variacoes : [] };
      if (!txtV(f.sku) || !f.variacoes.length) return json({ erro: "Informe o pai e as variações." }, 400);
      const conhecidos = await idsConhecidos([f.sku, ...f.variacoes.map((v) => v.sku)]);
      let idPai = conhecidos.get(f.sku.trim().toLowerCase()) || 0;
      if (!idPai) { const a = await acharPorSku(f.sku); if (ehFalha(a)) return json(a, a.limite ? 429 : 422); idPai = a?.id || 0; }
      if (!idPai) return json({ erro: `O pai ${f.sku} não existe no Tiny.` }, 404);
      const rp = await chamarV3(`/produtos/${idPai}`, {}, repo);
      if (!rp.ok) return json(falha(rp, "ler o produto pai"), rp.motivo === "limite" ? 429 : 422);
      const filhasTiny: any[] = Array.isArray(rp.json?.variacoes) ? rp.json.variacoes : [];
      const idDe = (sku: string) => { const x = filhasTiny.find((y) => txtV(y?.sku ?? y?.codigo).toLowerCase() === sku.trim().toLowerCase()); return Number(x?.id) || 0; };
      let marcaId: number | null = Number(c?.marcaId) || null;
      const marcas = Array.from(new Set(f.variacoes.map((v) => txtV(v.marca) || txtV(f.marca)).filter(Boolean)));
      const idsMarca = new Map<string, number | null>();
      if (!marcaId) for (const m of marcas) idsMarca.set(m, await marcaPorNome(m));
      const avisos: string[] = [];
      // categoria: a do exemplo (texto do cadastro) → id no Tiny; vale para o pai (se estiver sem) e para as variações
      let categoriaId: number | null = Number(c?.categoriaId) || null;
      if (c?.baseSku) {
        const b = await produtoBaseDoTiny(c.baseSku);
        if (b.base) { Object.assign(f, completarFormComBase(f, b.base)); if (!categoriaId && Number(b.base?.categoria?.id)) categoriaId = Number(b.base.categoria.id); }
        else avisos.push(`Não consegui usar o produto base: ${b.motivo}.`);
      }
      if (!categoriaId && txtV(f.categoria)) { const cat = await categoriaPorCaminho(f.categoria); categoriaId = cat.id; if (!categoriaId) avisos.push(`Não achei a categoria “${f.categoria}” no Tiny (${cat.motivo}): as variações ficaram sem categoria.`); }
      const confirmar0 = c?.confirmar === true;
      let paiCategoria = "";
      if (categoriaId && !rp.json?.categoria?.id) {
        if (!confirmar0) paiCategoria = "o pai está sem categoria e receberia a do exemplo";
        else {
          const rc = await chamarV3(`/produtos/${idPai}`, {}, repo, { metodo: "PUT", corpo: { categoria: { id: categoriaId } } });
          if (rc.ok) paiCategoria = "o pai estava sem categoria e recebeu a do exemplo"; else avisos.push(`Não consegui colocar a categoria no pai ${f.sku}: ${rc.mensagem || rc.motivo}`);
          await pausa(2100);
        }
      }
      for (const [m, id] of idsMarca) if (!id) avisos.push(`Não achei a marca “${m}” no Tiny: as variações dela ficaram sem marca.`);
      const confirmar = c?.confirmar === true;
      const inicio = Date.now();
      const atualizadas: string[] = [], certas: string[] = [], erros: string[] = [];
      let restantes = 0, verificou = false;
      const pendentes = f.variacoes.filter((v) => !(c?.feitas || []).includes(v.sku));
      for (let i = 0; i < pendentes.length; i++) {
        const v = pendentes[i];
        if (Date.now() - inicio > 38000) { restantes = pendentes.length - i; break; }
        const id = idDe(v.sku) || (await (async () => { const a = await acharPorSku(v.sku); return ehFalha(a) ? 0 : a?.id || 0; })());
        if (!id) { erros.push(`${v.sku}: não achei a variação no Tiny`); continue; }
        const lido = await chamarV3(`/produtos/${id}`, {}, repo);
        if (!lido.ok) { if (lido.motivo === "limite") { restantes = pendentes.length - i; break; } erros.push(`${v.sku}: não consegui ler (${lido.mensagem || lido.motivo})`); continue; }
        const mid = marcaId || idsMarca.get(txtV(v.marca) || txtV(f.marca)) || null;
        const ajuste = ajusteDaVariacao(lido.json, v, f, mid, categoriaId);
        if (!ajuste) { certas.push(v.sku); continue; }
        if (!confirmar) { atualizadas.push(v.sku); continue; }   // simulação: só diz o que mudaria
        const r = await chamarV3(`/produtos/${id}`, {}, repo, { metodo: "PUT", corpo: ajuste });
        if (!r.ok) {
          if (r.motivo === "sem_acesso" || r.motivo === "nao_conectado" || r.motivo === "venceu") return json(await falhaEscrita(r, "atualizar a variação"), 422);
          if (r.motivo === "limite") { restantes = pendentes.length - i; break; }
          erros.push(`${v.sku}: o Tiny recusou (${r.mensagem || "sem detalhe"})`); await pausa(2100); continue;
        }
        atualizadas.push(v.sku);
        // na primeira variação alterada confere se o Tiny gravou; se não gravou, para (não adianta repetir nas outras)
        if (!verificou) {
          verificou = true; await pausa(800);
          const depois = await chamarV3(`/produtos/${id}`, {}, repo);
          if (depois.ok && ajusteDaVariacao(depois.json, v, f, mid, categoriaId)) { erros.push(`${v.sku}: o Tiny aceitou o envio, mas a marca/medidas da variação continuam diferentes. Confira no Tiny; as outras variações não foram alteradas.`); break; }
        }
        if (i < pendentes.length - 1) await pausa(2100);
      }
      return json({ ok: true, simulacao: !confirmar, id: idPai, variacoes: f.variacoes.length, atualizadas, jaCertas: certas, restantes, parcial: restantes > 0, paiCategoria, avisos: [...avisos, ...erros] });
    }

    // ── quais SKUs já existem no Tiny (para a tela mostrar se dá para enviar fotos) ──
    if (acao === "existem") {
      const skus: string[] = (Array.isArray(c?.skus) ? c.skus : []).map((s: any) => String(s).trim()).filter(Boolean).slice(0, 200);
      const conhecidos = await idsConhecidos(skus);
      const existentes = skus.filter((s) => conhecidos.has(s.toLowerCase()));
      // a cópia local (best_produtos) só tem o que já foi sincronizado: produto recém-criado no Tiny não está lá. Os que faltam são conferidos direto no Tiny.
      const faltam = skus.filter((s) => !conhecidos.has(s.toLowerCase()));
      const naoConferidos: string[] = [];
      const inicio = Date.now();
      for (let i = 0; i < faltam.length; i++) {
        if (i >= 12 || Date.now() - inicio > 20000) { naoConferidos.push(...faltam.slice(i)); break; }   // limite de chamadas do Tiny: o resto fica "a conferir" e o envio confirma
        const a = await acharPorSku(faltam[i]);
        if (ehFalha(a)) { naoConferidos.push(...faltam.slice(i)); break; }
        if (a) existentes.push(faltam[i]);
        if (i < faltam.length - 1) await pausa(600);
      }
      return json({ existentes, naoConferidos });
    }

    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    return json({ erro: String(e?.message || e) }, 502);
  }
}
const txtV = (v: any) => String(v ?? "").trim().toUpperCase();
