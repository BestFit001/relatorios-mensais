"use client";
// Fim do gerador: junta as imagens guardadas de cada variação (e do produto todo) e as envia ao Tiny pela API (produto e variações que já existem lá)
// e/ou baixa tudo num ZIP com uma pasta por variação. Para cada SKU (produto e variações) dá para escolher QUAIS fotos vão, entre todas as geradas do produto. Lê tudo do banco de imagens, então vale mesmo depois de trocar de variação ou de recarregar a página.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { listarFotosDoProduto, type FotoBanco } from "../../lib/bancoImagens";
import { MAX_FOTOS_TINY } from "../../lib/tinyProduto";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";

const botao = "px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pasta = (s: string) => (s || "produto").replace(/[^\w.-]+/g, "_");

export interface VariacaoEnvio { sku: string; rotulo: string }
type Grupo = { chave: string; sku: string; rotulo: string; imagens: FotoBanco[]; originais: FotoBanco[] };

/** Resultado de um envio de fotos ao Tiny: quantos SKUs (produto e variações) receberam e quantos não. `finalizou` = nenhum falhou e o produto foi para Finalizados. */
export interface ResumoEnvio { ok: number; semSucesso: number; total: number; fotos: number; erros: string[]; finalizou: boolean }

export default function EnviarImagensTiny({ supabase, produtoId, produtoSku, titulo, variacoes, versaoFotos, onEnviado }: {
  supabase: any; produtoId: string | null; produtoSku: string | null; titulo: string; variacoes: VariacaoEnvio[]; versaoFotos: number; onEnviado?: (r: ResumoEnvio) => void;
}) {
  const [jaEnviados, setJaEnviados] = useState<Set<string>>(new Set());   // SKUs que já receberam as fotos neste produto (não vão de novo se o envio foi parcial)
  useEffect(() => { setJaEnviados(new Set()); }, [produtoId]);
  const [fotos, setFotos] = useState<FotoBanco[]>([]);
  const [noTiny, setNoTiny] = useState<Set<string> | null>(null);       // SKUs que já existem no Tiny (null = ainda não conferi)
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());   // destinos que a pessoa tirou do envio (por padrão vai todo destino com foto escolhida que existe no Tiny)
  const [comOriginais, setComOriginais] = useState(false);
  const [substituir, setSubstituir] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [escolha, setEscolha] = useState<Record<string, string[]>>({});   // por destino (chave do grupo): ids das fotos que vão, na ordem em que serão enviadas
  const vistas = useRef(new Set<string>());
  const [ocupado, setOcupado] = useState("");
  useTarefaDoEstado(ocupado, "Enviar imagens ao Tiny");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    if (!produtoId) { setFotos([]); return; }
    try { setFotos(await listarFotosDoProduto(supabase, produtoId)); } catch (e: any) { setMsg({ ok: false, texto: "Não consegui ler as imagens guardadas: " + (e?.message || e) }); }
  }, [produtoId, supabase]);
  useEffect(() => { carregar(); }, [carregar, versaoFotos]);

  const grupos: Grupo[] = useMemo(() => {
    const base: { chave: string; sku: string; rotulo: string }[] = [{ chave: "", sku: produtoSku || "", rotulo: variacoes.length ? "Produto (geral)" : "Produto" }, ...variacoes.map((v) => ({ chave: v.sku, sku: v.sku, rotulo: v.rotulo }))];
    return base.map((g) => {
      const doGrupo = fotos.filter((f) => (f.variacao_sku || "") === g.chave);
      return { ...g, imagens: doGrupo.filter((f) => f.origem === "gerada").sort((a, b) => (a.posicao ?? 0) - (b.posicao ?? 0)), originais: doGrupo.filter((f) => f.origem === "original") };
    });
  }, [fotos, variacoes, produtoSku]);
  const lista = (g: Grupo) => (comOriginais ? [...g.imagens, ...g.originais] : g.imagens);
  const comFotos = grupos.filter((g) => lista(g).length > 0);
  const porId = useMemo(() => new Map(fotos.map((f) => [f.id, f])), [fotos]);
  /** Todas as fotos que podem ser escolhidas (geradas, e as originais se marcado), agrupadas na ordem dos destinos. */
  const pool = useMemo(() => grupos.flatMap((g) => lista(g)), [grupos, comOriginais]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rotuloDoGrupo = (f: FotoBanco) => grupos.find((g) => g.chave === (f.variacao_sku || ""))?.rotulo || "Produto";
  // o que vai por padrão: as fotos do próprio SKU. Foto nova entra no destino dela; o que a pessoa já escolheu não é refeito.
  useEffect(() => {
    const ids = new Set(pool.map((f) => f.id));
    vistas.current.forEach((id) => { if (!ids.has(id)) vistas.current.delete(id); });
    // as fotos novas de cada destino são calculadas fora do setState (o React pode rodar o updater duas vezes)
    const novasPorGrupo: Record<string, string[]> = {};
    for (const g of grupos) novasPorGrupo[g.chave] = lista(g).map((f) => f.id).filter((id) => !vistas.current.has(id));
    pool.forEach((f) => vistas.current.add(f.id));
    setEscolha((prev) => {
      const novo: Record<string, string[]> = {};
      for (const g of grupos) novo[g.chave] = [...(prev[g.chave] || []).filter((id) => ids.has(id)), ...(novasPorGrupo[g.chave] || [])].slice(0, MAX_FOTOS_TINY);
      return novo;
    });
  }, [pool, grupos]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sel = (g: Grupo): FotoBanco[] => (escolha[g.chave] || []).map((id) => porId.get(id)).filter(Boolean) as FotoBanco[];
  const alternarFoto = (chave: string, id: string) => {
    setConfirmar(false);
    setEscolha((e) => { const atual = e[chave] || []; if (atual.includes(id)) return { ...e, [chave]: atual.filter((x) => x !== id) }; if (atual.length >= MAX_FOTOS_TINY) return e; return { ...e, [chave]: [...atual, id] }; });
  };
  const todasNoDestino = (chave: string) => { setConfirmar(false); setEscolha((e) => ({ ...e, [chave]: pool.map((f) => f.id).slice(0, MAX_FOTOS_TINY) })); };
  const soDoProprio = (g: Grupo) => { setConfirmar(false); setEscolha((e) => ({ ...e, [g.chave]: lista(g).map((f) => f.id).slice(0, MAX_FOTOS_TINY) })); };
  const limparDestino = (chave: string) => { setConfirmar(false); setEscolha((e) => ({ ...e, [chave]: [] })); };

  // quais SKUs já existem no Tiny: só esses recebem fotos pela API
  const skusChave = grupos.map((g) => g.sku).filter(Boolean).join("|");
  useEffect(() => {
    const skus = skusChave ? skusChave.split("|") : [];
    if (!skus.length) { setNoTiny(new Set()); return; }
    let vivo = true;
    // "naoConferidos" (limite de chamadas do Tiny) entram como existentes: o envio confirma e avisa se o SKU não existir
    fetch("/api/tiny-produtos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "existem", skus, email: emailLogado() }) })
      .then((r) => r.json()).then((j) => { if (vivo) setNoTiny(new Set([...(j?.existentes || []), ...(j?.naoConferidos || [])].map((x: string) => x.toLowerCase()))); }).catch(() => { if (vivo) setNoTiny(null); });
    return () => { vivo = false; };
  }, [skusChave, versaoFotos]);
  const existe = (g: Grupo) => !!g.sku && !!noTiny && noTiny.has(g.sku.toLowerCase());

  const marcado = (g: Grupo) => !desmarcados.has(g.chave);
  const alternar = (c: string) => { setConfirmar(false); setDesmarcados((m) => { const n = new Set(m); n.has(c) ? n.delete(c) : n.add(c); return n; }); };
  const aEnviar = grupos.filter((g) => marcado(g) && sel(g).length > 0 && existe(g) && !jaEnviados.has(g.chave));
  const totalFotos = aEnviar.reduce((t, g) => t + sel(g).length, 0);
  const passaDoLimite: Grupo[] = [];

  async function enviar() {
    setOcupado("Enviando as imagens ao Tiny…"); setMsg(null); setConfirmar(false);
    const itens = aEnviar.map((g) => ({ sku: g.sku, urls: sel(g).slice(0, MAX_FOTOS_TINY).map((f) => f.url) }));
    const resultados: { sku: string; ok: boolean; fotos?: number; erro?: string; aviso?: string }[] = [];
    try {
      for (let i = 0; i < itens.length; i += 6) {
        const lote = itens.slice(i, i + 6);
        setOcupado(`Enviando as imagens ao Tiny… (${Math.min(i + 6, itens.length)} de ${itens.length} SKUs)`);
        const r = await fetch("/api/tiny-produtos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "imagens", itens: lote, confirmar: true, substituir, email: emailLogado() }) });
        const j: any = await r.json().catch(() => ({}));
        if (r.status === 429) { await dormir(Math.min(65, Number(j?.limite) || 60) * 1000); i -= 6; continue; }
        if (!r.ok && !j?.resultados) { lote.forEach((x) => resultados.push({ sku: x.sku, ok: false, erro: j?.erro || `Erro ${r.status}` })); break; }
        resultados.push(...(j.resultados || []));
      }
      const ok = resultados.filter((x) => x.ok), falhas = resultados.filter((x) => !x.ok);
      const semSucesso = itens.length - ok.length;   // inclui o que nem chegou a ser enviado (envio interrompido)
      const erros = falhas.map((x) => `${x.sku}: ${x.erro || "não consegui enviar"}`);
      const fotosEnviadas = ok.reduce((t, x) => t + (x.fotos || 0), 0);
      setMsg({ ok: semSucesso === 0 && ok.length > 0, texto: [`${ok.length} de ${itens.length} SKU(s) receberam fotos (${fotosEnviadas} imagens).`, ...erros.slice(0, 6).map((x) => `• ${x}`), ...Array.from(new Set(ok.map((x) => x.aviso).filter(Boolean))).map((x) => `⚠ ${x}`)].join("\n") });
      const okSkus = new Set(ok.map((x) => String(x.sku).toLowerCase()));
      setJaEnviados((s) => { const n = new Set(s); aEnviar.forEach((g) => { if (okSkus.has(g.sku.toLowerCase())) n.add(g.chave); }); return n; });
      const finalizou = ok.length > 0 && semSucesso === 0 && !!produtoId;
      if (finalizou) {
        // todas enviadas: o produto vai para Finalizados (e some da lista de Imagens); de lá as fotos podem ser excluídas do banco
        await supabase.from("padroes_anuncios").update({ enviado_tiny_em: new Date().toISOString(), fotos_excluidas_em: null }).eq("id", produtoId);
      }
      onEnviado?.({ ok: ok.length + jaEnviados.size, semSucesso, total: itens.length + jaEnviados.size, fotos: fotosEnviadas, erros, finalizou });   // soma o que já tinha ido num envio anterior deste produto
    } catch (e: any) { setMsg({ ok: false, texto: String(e?.message || e) }); }
    setOcupado("");
  }

  async function baixarZip() {
    setOcupado("Montando o ZIP…"); setMsg(null);
    try {
      const zip = new JSZip(); let n = 0;
      for (const g of grupos) {
        const itens = lista(g); if (!itens.length) continue;
        const dir = zip.folder(pasta(g.chave ? `${g.sku}_${g.rotulo}` : `${g.sku || "produto"}_geral`))!;
        for (const f of itens) { const r = await fetch(f.url); if (!r.ok) throw new Error(`não consegui baixar ${f.nome}`); dir.file(f.nome || `${f.id}.jpg`, await r.blob()); n++; setOcupado(`Montando o ZIP… (${n} imagens)`); }
      }
      if (!n) { setMsg({ ok: false, texto: "Ainda não há imagens guardadas para baixar." }); setOcupado(""); return; }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `${pasta(produtoSku || titulo)}_imagens.zip`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMsg({ ok: true, texto: `ZIP com ${n} imagem(ns), uma pasta por variação.` });
    } catch (e: any) { setMsg({ ok: false, texto: "Erro ao montar o ZIP: " + (e?.message || e) }); }
    setOcupado("");
  }

  if (!produtoId) return null;
  return (
    <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-4" data-gi-enviar-tiny>
      <div>
        <h2 className="text-lg font-semibold text-purple-400">Enviar ao Tiny e baixar</h2>
        <p className="text-xs text-gray-400 mt-1 max-w-3xl">Junta as imagens geradas do produto e de cada variação. Para cada SKU, abra “Escolher as fotos deste SKU” e marque quais fotos vão nele (a ordem de clique é a ordem no Tiny). Os SKUs que já existem no Tiny recebem as fotos pela API (o produto e cada variação); você também pode baixar tudo num ZIP, com uma pasta por variação. Para criar o produto no Tiny, use “Enviar ao Tiny (API)” em Novos Cadastros.</p>
      </div>
      {msg && <p data-gi-tiny-msg className={`text-sm rounded-lg p-3 border whitespace-pre-line ${msg.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{msg.texto}</p>}
      <div className="space-y-2">
        {grupos.map((g) => {
          const itens = sel(g); const tem = existe(g); const chaveDest = g.sku || "geral";
          return (
            <div key={g.chave || "geral"} data-gi-tiny-grupo={chaveDest} className={`border rounded-lg p-3 ${itens.length || pool.length ? "border-gray-700" : "border-gray-800 opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-3">
                <input type="checkbox" className="accent-purple-600" checked={marcado(g) && itens.length > 0 && tem} disabled={!itens.length || !tem} onChange={() => alternar(g.chave)} />
                <span className="text-sm text-white font-semibold">{g.rotulo}</span>
                <span className="text-xs text-gray-400 font-mono">{g.sku || "sem SKU"}</span>
                <span data-gi-tiny-qtd className="text-xs text-gray-300">{itens.length} foto(s) vão para este SKU{pool.length ? ` (de ${pool.length} disponíveis)` : ""}</span>
                <span data-gi-tiny-status className={`text-xs ${!g.sku ? "text-amber-300" : noTiny === null ? "text-gray-500" : tem ? "text-emerald-300" : "text-amber-300"}`}>
                  {!g.sku ? "sem SKU" : jaEnviados.has(g.chave) ? "✓ fotos enviadas" : noTiny === null ? "conferindo no Tiny…" : tem ? "existe no Tiny" : "ainda não existe no Tiny"}
                </span>
                {itens.length >= MAX_FOTOS_TINY && <span className="text-xs text-amber-300">O Tiny aceita {MAX_FOTOS_TINY} por SKU: chegou no limite.</span>}
              </div>
              {itens.length > 0 && <div className="flex flex-wrap gap-2 mt-2" data-gi-tiny-escolhidas>{itens.map((f, i) => (
                <span key={f.id} className="relative"><img src={f.url} alt={f.nome} loading="lazy" className="w-14 h-14 object-cover rounded border border-gray-700" /><span className="absolute -top-1 -left-1 bg-purple-700 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">{i + 1}</span></span>))}</div>}
              {pool.length > 0 && (
                <details className="mt-2" open={variacoes.length > 0} data-gi-tiny-escolher={chaveDest}>
                  <summary className="cursor-pointer text-xs font-semibold text-purple-300">Escolher as fotos deste SKU</summary>
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" data-gi-tiny-todas={chaveDest} disabled={!!ocupado} onClick={() => todasNoDestino(g.chave)} className="px-2 py-1 rounded border border-gray-700 bg-[#0d0f18] text-xs text-gray-200 cursor-pointer disabled:opacity-40">Marcar todas</button>
                      <button type="button" data-gi-tiny-proprias={chaveDest} disabled={!!ocupado} onClick={() => soDoProprio(g)} className="px-2 py-1 rounded border border-gray-700 bg-[#0d0f18] text-xs text-gray-200 cursor-pointer disabled:opacity-40">Só as geradas para este SKU</button>
                      <button type="button" data-gi-tiny-limpar={chaveDest} disabled={!!ocupado} onClick={() => limparDestino(g.chave)} className="px-2 py-1 rounded border border-gray-700 bg-[#0d0f18] text-xs text-gray-200 cursor-pointer disabled:opacity-40">Desmarcar todas</button>
                    </div>
                    {grupos.filter((gg) => lista(gg).length > 0).map((gg) => (
                      <div key={gg.chave || "geral"}>
                        <p className="text-[11px] text-gray-400 mb-1">Geradas para: {gg.rotulo}{gg.sku ? <span className="font-mono ml-1 opacity-70">{gg.sku}</span> : null}</p>
                        <div className="flex flex-wrap gap-2">
                          {lista(gg).map((f) => {
                            const pos = (escolha[g.chave] || []).indexOf(f.id);
                            return (
                              <button key={f.id} type="button" data-gi-tiny-foto={`${chaveDest}:${f.id}`} aria-pressed={pos >= 0} disabled={!!ocupado || (pos < 0 && itens.length >= MAX_FOTOS_TINY)} onClick={() => alternarFoto(g.chave, f.id)}
                                title={`${rotuloDoGrupo(f)} · ${f.nome}`} className={`relative rounded border-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${pos >= 0 ? "border-purple-400" : "border-gray-700 hover:border-gray-500"}`}>
                                <img src={f.url} alt={f.nome} loading="lazy" className="w-16 h-16 object-cover rounded" />
                                {pos >= 0 && <span className="absolute top-0 left-0 bg-purple-600 text-white text-[10px] rounded-br px-1">{pos + 1}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-5 text-xs text-gray-300">
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" className="accent-purple-600" checked={comOriginais} onChange={(e) => setComOriginais(e.target.checked)} />Incluir também as fotos originais (as geradas já vão sempre)</label>
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" className="accent-purple-600" checked={substituir} onChange={(e) => { setSubstituir(e.target.checked); setConfirmar(false); }} />Substituir as fotos que já estão no Tiny (senão, só acrescenta)</label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {!confirmar ? (
          <button type="button" data-gi-tiny-enviar disabled={!!ocupado || !aEnviar.length} onClick={() => setConfirmar(true)} className={`${botao} bg-sky-700 hover:bg-sky-600 text-white`}>☁️ Enviar para o Tiny ({aEnviar.length} SKU)</button>
        ) : (
          <>
            <span data-gi-tiny-resumo className="text-sm text-amber-200">Enviar {totalFotos} imagem(ns) para {aEnviar.length} SKU(s) do Tiny{substituir ? ", SUBSTITUINDO as fotos que já estão lá" : ""}?{passaDoLimite.length ? ` (${passaDoLimite.length} acima do limite de ${MAX_FOTOS_TINY}, as extras ficam de fora)` : ""}</span>
            <button type="button" data-gi-tiny-confirmar disabled={!!ocupado} onClick={enviar} className={`${botao} bg-emerald-600 hover:bg-emerald-500 text-white`}>Confirmar envio</button>
            <button type="button" onClick={() => setConfirmar(false)} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>Cancelar</button>
          </>
        )}
        <button type="button" data-gi-tiny-zip disabled={!!ocupado || !comFotos.length} onClick={baixarZip} className={`${botao} bg-purple-700 hover:bg-purple-600 text-white`}>📦 Baixar tudo (ZIP)</button>
        {ocupado && <span className="text-xs text-gray-400">{ocupado}</span>}
      </div>
    </div>
  );
}
