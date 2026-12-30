"use client";
// Correção de um produto que já está no Tiny (Best Fit): o analista escolhe o produto, marca o que quer ajustar (textos e/ou fotos), escreve o que corrigir e/ou
// cola o link de um anúncio do Mercado Livre; a IA propõe os textos no padrão Best Fit, o analista revisa/edita e só então envia ao Tiny (o app relê e confere).
// As fotos passam pelo Gerador de Imagens (fotos-base do concorrente ou enviadas por você).
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { CONTAS } from "../../lib/contasTiny";
import { CAMPOS_TEXTO, TEXTO_VAZIO, mudancas, type CampoTexto, type TextoProduto } from "../../lib/correcaoProduto";
import { trazerProdutoDoTinyParaCatalogo } from "../../lib/produtoDoTinyNoCatalogo";
import { salvarFotoNoBanco } from "../../lib/bancoImagens";
import { MAX_FOTOS } from "../../lib/imagensAnuncio";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import type { AnuncioML } from "../../lib/anuncioML";
import { anuncioDeTextoColado } from "../../lib/anuncioTextoColado";
import ColarTextoAnuncio from "./ColarTextoAnuncio";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";
import { fotoDoAnuncio } from "./AnuncioReferenciaPai";

const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const TIPOS: Record<string, string> = { N: "Normal", P: "Pai", V: "Variação" };
const campo = "bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const botao = "px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const EXEMPLOS = [
  "Cite as qualidades do produto (resistência, praticidade, conforto) de forma mais formal.",
  "Deixe o texto mais curto e objetivo, sem perder as especificações.",
  "Reescreva no nosso padrão: breve descritivo, Especificações, Benefícios, Composição e Cuidados.",
];

interface Achado { id: number; sku: string; nome: string; tipo_variacao: string | null }
interface Lido { id: number; sku: string; marca: string; texto: TextoProduto; variacoes: number; viaPai: boolean }
type Aviso = { ok: boolean; texto: string } | null;

export default function CorrigirProdutoTiny() {
  const [aviso, setAviso] = useState<Aviso>(null);
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<Achado[]>([]);
  const [buscando, setBuscando] = useState(false);
  const pagBusca = usePaginacao("correcao_produto_busca", 10);
  const [produto, setProduto] = useState<Lido | null>(null);
  const [lendo, setLendo] = useState(false);

  // o que ajustar
  const [comTexto, setComTexto] = useState(true);
  const [comFotos, setComFotos] = useState(false);
  const [campos, setCampos] = useState<Set<CampoTexto>>(new Set<CampoTexto>(["descricao"]));
  const [instrucao, setInstrucao] = useState("");

  // anúncio do concorrente
  const [link, setLink] = useState("");
  const [lendoLink, setLendoLink] = useState(false);
  const [anuncio, setAnuncio] = useState<AnuncioML | null>(null);
  const [erroLink, setErroLink] = useState("");
  const [textoColado, setTextoColado] = useState("");   // página do anúncio colada (plano B quando o servidor não consegue ler o link)
  const [fotosML, setFotosML] = useState<string[]>([]);
  const pagFotos = usePaginacao("correcao_produto_fotos", 10);

  // proposta da IA
  const [gerando, setGerando] = useState(false);
  const [proposta, setProposta] = useState<Partial<TextoProduto> | null>(null);
  const [ajuste, setAjuste] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ naoGravou: CampoTexto[]; aviso?: string } | null>(null);

  // fotos
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [noGerador, setNoGerador] = useState<{ catalogoId: string; guardadas: number; falhas: string[] } | null>(null);

  // busca por SKU ou nome no cache de produtos da Best Fit
  useEffect(() => {
    const q = busca.trim().replace(/[%,()]/g, " ").trim();
    if (q.length < 2) { setAchados([]); return; }
    let ativo = true; setBuscando(true);
    const t = setTimeout(async () => {
      const { data } = await supabase.from(CONTAS.best.tabelas.produtos).select("id,sku,nome,tipo_variacao").or(`sku.ilike.%${q}%,nome.ilike.%${q}%`).order("sku").limit(200);
      if (ativo) { setAchados((data || []) as Achado[]); setBuscando(false); pagBusca.voltarAoInicio(); }
    }, 250);
    return () => { ativo = false; clearTimeout(t); };
  }, [busca]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function chamar(corpo: any) {
    const r = await fetch("/api/corrigir-produto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.erro || `Erro ${r.status}`);
    return j;
  }

  function reiniciar() {
    setProposta(null); setResultado(null); setAjuste(""); setNoGerador(null); setArquivos([]); setFotosML([]);
  }

  async function escolher(p: Achado) {
    setBusca(""); setAchados([]); setProduto(null); setAviso(null); reiniciar(); setLendo(true);
    try {
      const j: Lido = await chamar({ acao: "ler", id: String(p.id) });
      setProduto(j);
      if (j.viaPai) setAviso({ ok: true, texto: `${p.sku} é uma variação: a correção é feita no produto pai (SKU ${j.sku}), onde ficam título e descrição.` });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    setLendo(false);
  }

  async function lerLink() {
    if (!link.trim() || lendoLink) return;
    setLendoLink(true); setErroLink(""); setAnuncio(null); setFotosML([]); setTextoColado("");
    try {
      const r = await fetch("/api/anuncio-ml", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "ler", url: link.trim() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.erro || `Erro ${r.status}`);
      setAnuncio(j.anuncio); pagFotos.voltarAoInicio();
    } catch (e: any) { setErroLink(String(e?.message || e)); }
    setLendoLink(false);
  }
  function usarTextoColado(colado: string): string | null {
    const r = anuncioDeTextoColado(colado, /^https?:\/\//i.test(link.trim()) ? link.trim() : "");
    if (!r.anuncio) return r.erro;
    setErroLink(""); setFotosML([]); setAnuncio(r.anuncio); setTextoColado(r.anuncio.descricao);
    return null;
  }

  const camposEscolhidos = useMemo(() => CAMPOS_TEXTO.map((c) => c.campo).filter((c) => campos.has(c)), [campos]);
  const podeGerar = !!produto && comTexto && camposEscolhidos.length > 0;

  async function gerar(comAjuste: boolean) {
    if (!produto || gerando) return;
    setGerando(true); setAviso(null); setResultado(null);
    try {
      const j = await chamar({
        acao: "gerar", atual: produto.texto, marca: produto.marca, campos: camposEscolhidos,
        instrucao: comAjuste ? ajuste : instrucao, linkAnuncio: anuncio?.url || "", ...(anuncio?.fonte === "texto" && textoColado ? { textoAnuncio: textoColado } : {}), proposta: comAjuste ? proposta : null,
      });
      setProposta(j.proposta); if (comAjuste) setAjuste("");
      setAviso({ ok: true, texto: `Proposta pronta (${j.ia || "IA"}). Revise, edite se quiser e envie ao Tiny. Nada foi alterado no Tiny ainda.` });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    setGerando(false);
  }

  const diferencas = produto && proposta ? mudancas(produto.texto, proposta) : {};

  // Sem IA: abre os campos marcados com o texto atual do Tiny para o analista corrigir à mão e enviar
  function editarAMao() {
    if (!produto || camposEscolhidos.length === 0) return;
    const p: Partial<TextoProduto> = {};
    camposEscolhidos.forEach((c) => { p[c] = produto.texto[c]; });
    setProposta(p); setResultado(null);
    setAviso({ ok: true, texto: "Edite os textos abaixo e clique em “Enviar ao Tiny”. Nada foi alterado no Tiny ainda." });
  }

  async function enviar() {
    if (!produto || !proposta || enviando) return;
    const lista = Object.keys(diferencas) as CampoTexto[];
    if (!lista.length) { setAviso({ ok: false, texto: "A proposta está igual ao que já está no Tiny." }); return; }
    const nomes = lista.map((c) => CAMPOS_TEXTO.find((x) => x.campo === c)!.nome).join(", ");
    if (!window.confirm(`Alterar no Tiny o produto ${produto.sku}?\n\nCampos que serão substituídos: ${nomes}.\n\nO texto atual deles será trocado pelo que está na tela.`)) return;
    setEnviando(true); setAviso(null);
    try {
      const j = await chamar({ acao: "enviar", id: String(produto.id), atual: produto.texto, mudou: diferencas, confirmar: true });
      if (j.texto) setProduto({ ...produto, texto: j.texto });
      setResultado({ naoGravou: j.naoGravou || [], aviso: j.aviso });
      if (j.conferido && !(j.naoGravou || []).length) { setAviso({ ok: true, texto: `Enviado e conferido: o Tiny gravou ${nomes}.` }); setProposta(null); }
      else if (j.conferido) setAviso({ ok: false, texto: `O Tiny aceitou o envio, mas NÃO gravou: ${(j.naoGravou as CampoTexto[]).map((c) => CAMPOS_TEXTO.find((x) => x.campo === c)!.nome).join(", ")}. Copie o texto e cole no produto, no Tiny.` });
      else setAviso({ ok: true, texto: j.aviso || "Enviado." });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    setEnviando(false);
  }

  async function copiar() {
    if (!proposta) return;
    const txt = (Object.keys(proposta) as CampoTexto[]).map((c) => `${CAMPOS_TEXTO.find((x) => x.campo === c)!.nome}:\n${proposta[c]}`).join("\n\n");
    try { await navigator.clipboard.writeText(txt); setAviso({ ok: true, texto: "Textos copiados." }); } catch { setAviso({ ok: false, texto: "Não consegui copiar; selecione o texto à mão." }); }
  }

  async function prepararGerador() {
    if (!produto || preparando) return;
    setPreparando(true); setAviso(null); setNoGerador(null);
    try {
      const alvo = await trazerProdutoDoTinyParaCatalogo(supabase, produto.id, emailLogado());
      if ("erro" in alvo) throw new Error(alvo.erro);
      let guardadas = 0; const falhas: string[] = [];
      for (let i = 0; i < fotosML.length; i++) {
        try {
          const r = await fetch(fotoDoAnuncio(fotosML[i]));
          if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.erro || `HTTP ${r.status}`);
          const blob = await r.blob();
          await salvarFotoNoBanco(supabase, { produtoId: alvo.catalogoId, origem: "original", nome: `anuncio-referencia-${i + 1}.${/png/.test(blob.type) ? "png" : /webp/.test(blob.type) ? "webp" : "jpg"}`, blob });
          guardadas++;
        } catch (e: any) { falhas.push(`foto do anúncio ${i + 1}: ${e?.message || e}`); }
      }
      for (const arq of arquivos) {
        try { await salvarFotoNoBanco(supabase, { produtoId: alvo.catalogoId, origem: "original", nome: arq.name, blob: arq }); guardadas++; }
        catch (e: any) { falhas.push(`${arq.name}: ${e?.message || e}`); }
      }
      setNoGerador({ catalogoId: alvo.catalogoId, guardadas, falhas });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    setPreparando(false);
  }

  const alternarCampo = (c: CampoTexto) => setCampos((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const alternarFoto = (u: string) => setFotosML((l) => (l.includes(u) ? l.filter((x) => x !== u) : l.length + arquivos.length >= MAX_FOTOS ? l : [...l, u]));
  const pb = paginar(achados.length, pagBusca.pagina, pagBusca.tamanho);
  const pf = anuncio ? paginar(anuncio.fotos.length, pagFotos.pagina, pagFotos.tamanho) : null;

  return (
    <div className="space-y-4" data-corrigir-produto>
      <p className="text-[11px] text-slate-500">Escolha um produto da Best Fit que já está no Tiny, marque o que quer ajustar e diga à IA o que corrigir, ou cole o link de um anúncio do Mercado Livre para ela montar o texto no nosso padrão. Você revisa antes de qualquer envio.</p>
      {aviso && (
        <div data-aviso className={`p-4 rounded-xl border text-sm font-semibold flex items-start justify-between gap-3 ${aviso.ok ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-rose-900/60 bg-rose-950/40 text-rose-300"}`}>
          <span>{aviso.texto}</span><button type="button" onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>
        </div>
      )}

      {/* 1. produto */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3">
        <label className="block text-[10px] font-bold text-slate-400 uppercase">1. Produto no Tiny (Best Fit)</label>
        <input data-cp-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Busque por SKU ou nome (ex.: 22948 ou cooler)" className={campo + " w-full"} />
        {busca.trim().length >= 2 && (
          <div className="space-y-2" data-cp-lista>
            {achados.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">{buscando ? "Buscando…" : "Nenhum produto encontrado."}</p>}
            {achados.length > 0 && <Paginacao total={achados.length} pagina={pagBusca.pagina} tamanho={pagBusca.tamanho} onPagina={pagBusca.setPagina} onTamanho={pagBusca.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="produtos" />}
            <div className="rounded-xl border border-slate-800 divide-y divide-slate-800/60">
              {achados.slice(pb.inicio, pb.fim).map((p) => (
                <button key={p.id} type="button" data-cp-item={p.sku} onClick={() => escolher(p)} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-800 cursor-pointer flex gap-3">
                  <span className="font-mono text-slate-200 shrink-0">{p.sku || "—"}</span><span className="text-slate-400 truncate">{p.nome}</span>
                  {p.tipo_variacao && <span className="ml-auto text-[10px] text-slate-500 shrink-0">{TIPOS[p.tipo_variacao] || p.tipo_variacao}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {lendo && <p className="text-xs text-slate-400">Lendo o produto no Tiny…</p>}
        {produto && (
          <div data-cp-produto className="text-xs text-slate-300 space-y-1">
            <p className="text-sm font-bold text-white">{produto.texto.titulo}</p>
            <p className="text-slate-500">SKU {produto.sku}{produto.marca ? ` · ${produto.marca}` : ""}{produto.variacoes ? ` · ${produto.variacoes} variação(ões)` : ""}</p>
            <details className="text-slate-400"><summary className="cursor-pointer hover:text-white">Ver textos atuais no Tiny</summary>
              <div className="mt-2 space-y-2">
                {CAMPOS_TEXTO.map((c) => <div key={c.campo}><p className="text-[10px] font-bold text-slate-500">{c.nome}</p><pre className="whitespace-pre-wrap font-sans text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-lg p-2 max-h-48 overflow-y-auto">{produto.texto[c.campo] || "(vazio)"}</pre></div>)}
              </div>
            </details>
          </div>
        )}
      </div>

      {produto && (<>
        {/* 2. o que ajustar */}
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3" data-cp-ajustes>
          <label className="block text-[10px] font-bold text-slate-400 uppercase">2. O que ajustar</label>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer"><input type="checkbox" data-cp-texto checked={comTexto} onChange={(e) => setComTexto(e.target.checked)} className="accent-indigo-500" /> <b>Textos do anúncio</b></label>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer"><input type="checkbox" data-cp-fotos checked={comFotos} onChange={(e) => setComFotos(e.target.checked)} className="accent-indigo-500" /> <b>Fotos</b></label>
          </div>
          {comTexto && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pl-1">
              {CAMPOS_TEXTO.map((c) => (
                <label key={c.campo} className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" data-cp-campo={c.campo} checked={campos.has(c.campo)} onChange={() => alternarCampo(c.campo)} className="accent-indigo-500 mt-0.5" />
                  <span><b>{c.nome}</b><span className="block text-[10px] text-slate-500">{c.dica}</span></span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* 3. instrução e/ou anúncio de referência */}
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3" data-cp-fonte>
          <label className="block text-[10px] font-bold text-slate-400 uppercase">3. Como corrigir (instrução e/ou anúncio de referência)</label>
          {comTexto && (<>
            <textarea data-cp-instrucao value={instrucao} onChange={(e) => setInstrucao(e.target.value)} rows={3} maxLength={3000} placeholder="Ex.: Cite as qualidades do produto de forma mais formal. (Opcional: sem instrução a IA só reescreve no padrão.)" className={campo + " w-full"} />
            <div className="flex flex-wrap gap-2">{EXEMPLOS.map((x) => <button key={x} type="button" onClick={() => setInstrucao(x)} className="text-[10px] px-2 py-1 rounded-full bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer text-left">{x}</button>)}</div>
          </>)}
          <div className="space-y-2">
            <p className="text-[10px] font-bold text-slate-500">Anúncio do Mercado Livre da concorrência (opcional){comTexto ? ": a IA usa os dados dele e monta no nosso padrão" : ""}{comFotos ? comTexto ? "; as fotos dele podem ser a base das suas" : ": as fotos dele podem ser a base das suas" : ""}</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input type="url" data-cp-link value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); lerLink(); } }} placeholder="https://produto.mercadolivre.com.br/MLB-5633095397-..." className={campo + " flex-1"} />
              <button type="button" data-cp-ler-link onClick={lerLink} disabled={lendoLink || !link.trim()} className={`${botao} bg-purple-600 text-white hover:bg-purple-500`}>{lendoLink ? "Lendo anúncio..." : "Ler anúncio"}</button>
              {anuncio && <button type="button" onClick={() => { setAnuncio(null); setLink(""); setFotosML([]); setTextoColado(""); }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Remover</button>}
            </div>
            {erroLink && (
              <div data-cp-erro-link className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-1">
                <p className="font-semibold">Não consegui ler esse anúncio pelo servidor.</p>
                <p className="text-rose-200/80">O Mercado Livre costuma bloquear a leitura automática. Sem problema: use o texto copiado do anúncio (passo a passo logo abaixo).</p>
                <details className="text-rose-200/60"><summary className="cursor-pointer">Detalhe técnico</summary><p className="mt-1">{erroLink}</p></details>
              </div>
            )}
            {!anuncio && <ColarTextoAnuncio prefixo="cpa" aberto={!!erroLink} onUsar={usarTextoColado} />}
            {anuncio && (
              <div data-cp-anuncio className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex gap-3">
                {anuncio.fotos[0] && /* eslint-disable-next-line @next/next/no-img-element */ <img src={fotoDoAnuncio(anuncio.fotos[0])} alt="" className="w-16 h-16 object-cover rounded-md bg-black/30 shrink-0" />}
                <div className="min-w-0 text-xs text-slate-300 space-y-0.5">
                  <p className="text-sm font-semibold text-white">{anuncio.titulo}</p>
                  <p className="text-slate-400">{anuncio.fonte === "texto" ? `Texto colado com ${anuncio.descricao.length.toLocaleString("pt-BR")} caracteres${anuncio.preco != null ? ` · R$ ${anuncio.preco.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}` : <>{[anuncio.marca && `Marca: ${anuncio.marca}`, anuncio.mlb_id].filter(Boolean).join(" · ")} · {anuncio.atributos.length} item(ns) na ficha · {anuncio.fotos.length} foto(s) · {anuncio.descricao ? `descrição com ${anuncio.descricao.length} caracteres` : "sem descrição"}</>}</p>
                  {anuncio.fonte === "pagina" && <p className="text-amber-300">Li pela página (a API do Mercado Livre não respondeu): pode haver menos detalhes.</p>}
                </div>
              </div>
            )}
          </div>
          {comTexto && (
            <div className="flex flex-wrap gap-2">
              <button type="button" data-cp-gerar onClick={() => gerar(false)} disabled={!podeGerar || gerando} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>
                {gerando && !ajuste ? "A IA está corrigindo…" : proposta ? "✨ Gerar de novo do zero" : "✨ Gerar correção com IA"}
              </button>
              <button type="button" data-cp-a-mao onClick={editarAMao} disabled={!podeGerar || gerando} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>✏️ Editar à mão (sem IA)</button>
            </div>
          )}
        </div>

        {/* 4. proposta */}
        {comTexto && proposta && (
          <div className="bg-slate-900/90 rounded-2xl border border-indigo-900/60 p-4 space-y-3" data-cp-proposta>
            <label className="block text-[10px] font-bold text-indigo-300 uppercase">4. Proposta (editável) · nada foi enviado ao Tiny</label>
            {(Object.keys(proposta) as CampoTexto[]).map((c) => {
              const info = CAMPOS_TEXTO.find((x) => x.campo === c)!;
              const igual = !diferencas[c];
              return (
                <div key={c} className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div><p className="text-[10px] font-bold text-slate-500 mb-1">{info.nome} · atual no Tiny</p><pre className="whitespace-pre-wrap font-sans text-[11px] text-slate-400 bg-slate-950 border border-slate-800 rounded-xl p-2.5 max-h-72 overflow-y-auto">{produto.texto[c] || "(vazio)"}</pre></div>
                  <div><p className="text-[10px] font-bold text-emerald-300 mb-1">{info.nome} · proposto{igual && <span className="text-slate-500 font-normal"> (igual ao atual)</span>}</p>
                    <textarea data-cp-prop={c} value={proposta[c] || ""} onChange={(e) => { const v = e.target.value; setProposta((p) => ({ ...(p || {}), [c]: v })); }} rows={c === "descricao" ? 14 : 2} className={campo + " w-full font-sans"} /></div>
                </div>
              );
            })}
            <div className="flex flex-col sm:flex-row gap-2 items-end">
              <div className="grow"><label className="block text-[10px] font-bold text-slate-500 mb-1">Pedir um ajuste sobre esta proposta</label>
                <input data-cp-ajuste value={ajuste} onChange={(e) => setAjuste(e.target.value)} placeholder="Ex.: cite também a resistência à água; deixe o título mais curto" className={campo + " w-full"} /></div>
              <button type="button" data-cp-refazer onClick={() => gerar(true)} disabled={gerando || !ajuste.trim()} className={`${botao} bg-slate-700 text-white hover:bg-slate-600`}>{gerando && ajuste ? "Ajustando…" : "Ajustar"}</button>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" data-cp-enviar onClick={enviar} disabled={enviando || Object.keys(diferencas).length === 0} className={`${botao} bg-emerald-700 text-white hover:bg-emerald-600`}>{enviando ? "Enviando ao Tiny…" : `Enviar ao Tiny (${Object.keys(diferencas).length} campo(s))`}</button>
              <button type="button" onClick={copiar} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Copiar textos</button>
              <button type="button" onClick={() => { setProposta(null); setResultado(null); }} className={`${botao} bg-slate-800 text-slate-400 hover:bg-slate-700`}>Descartar</button>
            </div>
          </div>
        )}
        {comTexto && !proposta && (
          <div className="bg-slate-900/90 rounded-2xl border border-dashed border-slate-700 p-4 space-y-2" data-cp-enviar-espera>
            <label className="block text-[10px] font-bold text-slate-400 uppercase">4. Revisar e enviar ao Tiny</label>
            <p className="text-xs text-slate-400">Gere a correção com IA (ou edite à mão) no passo 3: o texto proposto aparece aqui para você revisar e o botão de envio é liberado. Nada vai ao Tiny sem o seu clique e a sua confirmação.</p>
            <button type="button" data-cp-enviar-desabilitado disabled className={`${botao} bg-emerald-700 text-white`}>Enviar ao Tiny</button>
          </div>
        )}
        {resultado && resultado.naoGravou.length > 0 && <p data-cp-nao-gravou className="text-[11px] text-amber-300">O Tiny ainda não aceita alterar esses campos por API neste app: {resultado.naoGravou.join(", ")}. Use “Copiar textos” e cole no produto, no Tiny.</p>}

        {/* 5. fotos */}
        {comFotos && (
          <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3" data-cp-painel-fotos>
            <label className="block text-[10px] font-bold text-slate-400 uppercase">5. Fotos</label>
            <p className="text-[11px] text-slate-500">As fotos escolhidas aqui viram a base no Gerador de Imagens, onde você gera as imagens no padrão da marca e envia ao Tiny.</p>
            {anuncio && anuncio.fotos.length > 0 && pf && (
              <div className="space-y-2" data-cp-fotos-ml>
                <p className="text-xs text-slate-200 font-medium">Fotos do anúncio da concorrência</p>
                <p className="text-[11px] text-amber-300">São do vendedor concorrente e podem ter direitos autorais (o Mercado Livre remove anúncios por isso). Use só como base de edição e não publique a foto original.</p>
                <p data-cp-contagem className="text-[11px] text-slate-400">{fotosML.length} selecionada(s) de {anuncio.fotos.length} (até {MAX_FOTOS} no total, contando as enviadas do computador).</p>
                <Paginacao total={anuncio.fotos.length} pagina={pagFotos.pagina} tamanho={pagFotos.tamanho} onPagina={pagFotos.setPagina} onTamanho={pagFotos.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="fotos" />
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {anuncio.fotos.slice(pf.inicio, pf.fim).map((u) => (
                    <label key={u} data-cp-foto className={`relative cursor-pointer rounded-md overflow-hidden border-2 ${fotosML.includes(u) ? "border-indigo-500" : "border-slate-700 opacity-70"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fotoDoAnuncio(u)} alt="" className="w-full aspect-square object-cover bg-black/30" />
                      <input type="checkbox" className="absolute top-1 left-1 w-4 h-4 accent-indigo-500" checked={fotosML.includes(u)} onChange={() => alternarFoto(u)} />
                    </label>
                  ))}
                </div>
              </div>
            )}
            {!anuncio && <p className="text-[11px] text-slate-500">Para usar fotos de um anúncio da concorrência, cole o link do Mercado Livre no passo 3 e clique em “Ler anúncio”.</p>}
            <div className="space-y-1">
              <p className="text-xs text-slate-200 font-medium">Fotos do seu computador</p>
              <input data-cp-arquivos type="file" accept="image/*" multiple onChange={(e) => { const lista = Array.from(e.target.files || []).slice(0, Math.max(0, MAX_FOTOS - fotosML.length)); setArquivos(lista); e.target.value = ""; }}
                className="block text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-700 file:text-white file:font-semibold file:cursor-pointer" />
              {arquivos.length > 0 && <p className="text-[11px] text-slate-400">{arquivos.length} arquivo(s): {arquivos.map((a) => a.name).join(", ")}</p>}
            </div>
            <button type="button" data-cp-gerador onClick={prepararGerador} disabled={preparando} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>{preparando ? "Preparando no Gerador…" : "Preparar no Gerador de Imagens"}</button>
            {noGerador && (
              <div data-cp-no-gerador className="text-xs space-y-1">
                <p className="text-emerald-300">✓ Produto pronto no Gerador de Imagens com {noGerador.guardadas} foto(s)-base guardada(s).</p>
                {noGerador.falhas.length > 0 && <p className="text-amber-300">Não guardei: {noGerador.falhas.join(" | ")}</p>}
                <a data-cp-abrir-gerador href={`/produtos?aba=imagens&produto=${encodeURIComponent(noGerador.catalogoId)}`} className="inline-block px-4 py-2 rounded-lg text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-600">Abrir no Gerador de Imagens</a>
              </div>
            )}
          </div>
        )}
      </>)}
    </div>
  );
}
