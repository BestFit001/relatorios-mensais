"use client";
// Fim do gerador: junta as imagens guardadas de cada variação (e do produto todo) e as envia ao Tiny pela API (produto e variações que já existem lá)
// e/ou baixa tudo num ZIP com uma pasta por variação. Lê tudo do banco de imagens, então vale mesmo depois de trocar de variação ou de recarregar a página.
import { useCallback, useEffect, useMemo, useState } from "react";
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

export default function EnviarImagensTiny({ supabase, produtoId, produtoSku, titulo, variacoes, versaoFotos, onEnviado }: {
  supabase: any; produtoId: string | null; produtoSku: string | null; titulo: string; variacoes: VariacaoEnvio[]; versaoFotos: number; onEnviado?: () => void;
}) {
  const [fotos, setFotos] = useState<FotoBanco[]>([]);
  const [noTiny, setNoTiny] = useState<Set<string> | null>(null);       // SKUs que já existem no Tiny (null = ainda não conferi)
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [comOriginais, setComOriginais] = useState(false);
  const [substituir, setSubstituir] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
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

  // quais SKUs já existem no Tiny: só esses recebem fotos pela API
  const skusChave = grupos.map((g) => g.sku).filter(Boolean).join("|");
  useEffect(() => {
    const skus = skusChave ? skusChave.split("|") : [];
    if (!skus.length) { setNoTiny(new Set()); return; }
    let vivo = true;
    fetch("/api/tiny-produtos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "existem", skus, email: emailLogado() }) })
      .then((r) => r.json()).then((j) => { if (vivo) setNoTiny(new Set((j?.existentes || []).map((x: string) => x.toLowerCase()))); }).catch(() => { if (vivo) setNoTiny(null); });
    return () => { vivo = false; };
  }, [skusChave, versaoFotos]);
  const existe = (g: Grupo) => !!g.sku && !!noTiny && noTiny.has(g.sku.toLowerCase());

  // por padrão vão marcados os que têm imagem e existem no Tiny
  useEffect(() => { setMarcados(new Set(grupos.filter((g) => lista(g).length > 0 && existe(g)).map((g) => g.chave))); setConfirmar(false); }, [fotos, noTiny, comOriginais]);   // eslint-disable-line react-hooks/exhaustive-deps
  const alternar = (c: string) => { setConfirmar(false); setMarcados((m) => { const n = new Set(m); n.has(c) ? n.delete(c) : n.add(c); return n; }); };
  const aEnviar = grupos.filter((g) => marcados.has(g.chave) && lista(g).length > 0 && existe(g));
  const totalFotos = aEnviar.reduce((t, g) => t + Math.min(lista(g).length, MAX_FOTOS_TINY), 0);
  const passaDoLimite = aEnviar.filter((g) => lista(g).length > MAX_FOTOS_TINY);

  async function enviar() {
    setOcupado("Enviando as imagens ao Tiny…"); setMsg(null); setConfirmar(false);
    const itens = aEnviar.map((g) => ({ sku: g.sku, urls: lista(g).slice(0, MAX_FOTOS_TINY).map((f) => f.url) }));
    const resultados: { sku: string; ok: boolean; fotos?: number; erro?: string }[] = [];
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
      setMsg({
        ok: falhas.length === 0 && ok.length > 0,
        texto: [`${ok.length} de ${itens.length} SKU(s) receberam fotos (${ok.reduce((t, x) => t + (x.fotos || 0), 0)} imagens).`, ...falhas.slice(0, 6).map((x) => `• ${x.sku}: ${x.erro}`)].join("\n"),
      });
      if (ok.length && !falhas.length && produtoId) {
        // todas enviadas: o produto vai para Finalizados, de onde as fotos podem ser excluídas do banco
        await supabase.from("padroes_anuncios").update({ enviado_tiny_em: new Date().toISOString(), fotos_excluidas_em: null }).eq("id", produtoId);
        onEnviado?.();
      }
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
        <p className="text-xs text-gray-400 mt-1 max-w-3xl">Junta as imagens geradas de cada variação. Os SKUs que já existem no Tiny recebem as fotos pela API (o produto e cada variação); você também pode baixar tudo num ZIP, com uma pasta por variação. Para criar o produto no Tiny, use “Enviar ao Tiny (API)” em Novos Cadastros.</p>
      </div>
      {msg && <p data-gi-tiny-msg className={`text-sm rounded-lg p-3 border whitespace-pre-line ${msg.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{msg.texto}</p>}
      <div className="space-y-2">
        {grupos.map((g) => {
          const itens = lista(g); const tem = existe(g);
          return (
            <div key={g.chave || "geral"} data-gi-tiny-grupo={g.sku || "geral"} className={`border rounded-lg p-3 ${itens.length ? "border-gray-700" : "border-gray-800 opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-3">
                <input type="checkbox" className="accent-purple-600" checked={marcados.has(g.chave) && itens.length > 0 && tem} disabled={!itens.length || !tem} onChange={() => alternar(g.chave)} />
                <span className="text-sm text-white font-semibold">{g.rotulo}</span>
                <span className="text-xs text-gray-400 font-mono">{g.sku || "sem SKU"}</span>
                <span className="text-xs text-gray-300">{itens.length} imagem(ns){comOriginais && g.originais.length ? ` (${g.originais.length} original(is))` : ""}</span>
                <span data-gi-tiny-status className={`text-xs ${!g.sku ? "text-amber-300" : noTiny === null ? "text-gray-500" : tem ? "text-emerald-300" : "text-amber-300"}`}>
                  {!g.sku ? "sem SKU" : noTiny === null ? "conferindo no Tiny…" : tem ? "existe no Tiny" : "ainda não existe no Tiny"}
                </span>
                {itens.length > MAX_FOTOS_TINY && <span className="text-xs text-amber-300">O Tiny aceita {MAX_FOTOS_TINY}: vão as {MAX_FOTOS_TINY} primeiras.</span>}
              </div>
              {itens.length > 0 && <div className="flex flex-wrap gap-2 mt-2">{itens.map((f) => <img key={f.id} src={f.url} alt={f.nome} loading="lazy" className="w-14 h-14 object-cover rounded border border-gray-700" />)}</div>}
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
          <button type="button" data-gi-tiny-enviar disabled={!!ocupado || !aEnviar.length} onClick={() => setConfirmar(true)} className={`${botao} bg-sky-700 hover:bg-sky-600 text-white`}>☁️ Enviar ao Tiny ({aEnviar.length} SKU)</button>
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
