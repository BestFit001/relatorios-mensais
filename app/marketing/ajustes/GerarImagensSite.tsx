"use client";
// Site > Gerar imagens: um pedido livre (a pessoa diz quantas imagens e como cada uma deve ser) + fotos de referência (roupa, produto, inspiração).
// A IA de texto divide o pedido em imagens e escreve o prompt de cada uma; o Canva gera (o mesmo serviço do Gerador de imagens e do IA Posts).
import React, { useEffect, useRef, useState } from "react";
import { ajustarAoTamanho, postarJson, reduzir, type Imagem } from "../../../lib/imagemNavegador";
import { FORMATOS_IMAGEM, MAX_IMAGENS, MAX_PEDIDO, MAX_REFERENCIAS_SITE, formatoImagemPorId, montarPromptImagem, planoSimples, type FormatoImagem, type ItemPlano } from "../../../lib/iaImagens";

interface Resultado { id: number; titulo: string; prompt: string; formato: FormatoImagem; url?: string; blob?: Blob; erro?: string }

const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none";
const rotulo = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
const corMsg = { erro: "bg-rose-950/60 border-rose-800 text-rose-200", ok: "bg-emerald-950/50 border-emerald-800 text-emerald-200", info: "bg-sky-950/50 border-sky-800 text-sky-200" };

export default function GerarImagensSite() {
  const [canva, setCanva] = useState<{ chaves: boolean; conectado: boolean; mensagem: string } | null>(null);
  const [pedido, setPedido] = useState("");
  const [refs, setRefs] = useState<Imagem[]>([]);
  const [formatoId, setFormatoId] = useState("quadrado");
  const [ocupado, setOcupado] = useState("");
  const [msg, setMsg] = useState<{ tipo: "erro" | "ok" | "info"; texto: string } | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const proximoId = useRef(1);

  useEffect(() => {
    fetch("/api/canva/status").then((r) => r.json()).then((s) => setCanva({ chaves: !!s.chaves, conectado: !!s.conectado, mensagem: String(s.mensagem || "") })).catch(() => setCanva({ chaves: false, conectado: false, mensagem: "Não consegui verificar a conexão com o Canva." }));
  }, []);

  const formato = formatoImagemPorId(formatoId);

  async function escolherRefs(e: React.ChangeEvent<HTMLInputElement>) {
    const arqs = Array.from(e.target.files || []).filter((a) => /^image\/(jpeg|png|webp)$/.test(a.type)); e.target.value = "";
    const livres = MAX_REFERENCIAS_SITE - refs.length;
    if (!arqs.length || livres <= 0) { if (livres <= 0) setMsg({ tipo: "info", texto: `Máximo de ${MAX_REFERENCIAS_SITE} imagens de referência.` }); return; }
    try {
      const novas: Imagem[] = [];
      for (const a of arqs.slice(0, livres)) novas.push(await reduzir(a, 1280, 700_000, a.name));
      setRefs((l) => [...l, ...novas]); setMsg(null);
    } catch (err: any) { setMsg({ tipo: "erro", texto: "Não consegui abrir a imagem: " + (err?.message || err) }); }
  }

  /** Gera UMA imagem pelo Canva (abre o job, consulta até ficar pronto, baixa e recorta no tamanho do formato). */
  async function imagemDoCanva(prompt: string, f: FormatoImagem, rotuloEtapa: string): Promise<Blob> {
    setOcupado(`${rotuloEtapa}: gerando no Canva… (pode levar até 1 minuto)`);
    let job: any;
    try { job = await postarJson("/api/canva/cena", { prompt, fotos: refs.map((p) => ({ base64: p.base64, mime: p.mime })), largura: f.largura, altura: f.altura }); }
    catch (e: any) { if (e.desconectado) setCanva((c) => (c ? { ...c, conectado: false, mensagem: e.message } : c)); throw e; }
    const fim = Date.now() + 180_000;
    for (;;) {
      if (Date.now() > fim) throw new Error("o Canva demorou demais para gerar a imagem");
      await new Promise((ok) => setTimeout(ok, 3000));
      const s = await (await fetch(`/api/canva/cena?job=${encodeURIComponent(job.jobId)}`)).json();
      if (s.status === "falhou") throw new Error(String(s.mensagem || "o Canva não conseguiu gerar a imagem"));
      if (s.status === "pronto") break;
      if (s.erro) throw new Error(String(s.erro));
    }
    const img = await fetch(`/api/canva/cena?job=${encodeURIComponent(job.jobId)}&baixar=1`);
    if (!img.ok) throw new Error("não consegui baixar a imagem pronta");
    return await ajustarAoTamanho(await img.blob(), f.largura, f.altura);
  }

  async function gerarItem(item: ItemPlano, f: FormatoImagem, etapa: string): Promise<Resultado> {
    const id = proximoId.current++;
    const prompt = montarPromptImagem(item, { qtdReferencias: refs.length, formato: f });
    try {
      const blob = await imagemDoCanva(prompt, f, etapa);
      return { id, titulo: item.titulo, prompt, formato: f, blob, url: URL.createObjectURL(blob) };
    } catch (e: any) {
      return { id, titulo: item.titulo, prompt, formato: f, erro: String(e?.message || e) };
    }
  }

  async function gerar() {
    setMsg(null);
    if (!canva?.conectado) { setMsg({ tipo: "erro", texto: "O Canva não está conectado. Conecte no Gerador de imagens (link acima) e volte aqui." }); return; }
    if (!pedido.trim()) { setMsg({ tipo: "erro", texto: "Escreva o pedido: quantas imagens você quer e como cada uma deve ser." }); return; }
    const f = formato;
    try {
      setOcupado("Lendo o seu pedido…");
      let itens: ItemPlano[]; let aviso = "";
      try {
        const plano = await postarJson("/api/ia-imagens", { pedido, imagens: refs.slice(0, 3).map((p) => ({ base64: p.base64, mime: p.mime })), qtdReferencias: refs.length });
        itens = plano.itens; aviso = String(plano.aviso || "");
      } catch (e: any) {
        itens = planoSimples(pedido).itens;
        aviso = `Não consegui dividir o pedido em imagens (${e?.message || e}). Gerei 1 imagem usando o seu texto inteiro.`;
      }
      setMsg({ tipo: "info", texto: `${itens.length === 1 ? "1 imagem" : `${itens.length} imagens`} a gerar (cada uma usa créditos de IA do Canva).${aviso ? " " + aviso : ""}` });
      const feitos: Resultado[] = [];
      for (let i = 0; i < itens.length; i++) {
        const r = await gerarItem(itens[i], f, `Imagem ${i + 1} de ${itens.length}`);
        feitos.push(r);
        setResultados((l) => [...feitos, ...l.filter((x) => !feitos.includes(x))]);   // o lote novo fica no topo, na ordem do pedido
      }
      const falhas = feitos.filter((r) => r.erro).length;
      setMsg(falhas === feitos.length ? { tipo: "erro", texto: "Nenhuma imagem saiu. Veja o motivo em cada cartão abaixo." }
        : { tipo: falhas ? "info" : "ok", texto: falhas ? `${feitos.length - falhas} de ${feitos.length} imagens prontas; ${falhas} falharam (use “Tentar de novo” no cartão).` : `${feitos.length === 1 ? "Imagem pronta" : `${feitos.length} imagens prontas`}. Baixe as que gostar.` });
    } catch (err: any) { setMsg({ tipo: "erro", texto: String(err?.message || err) }); }
    setOcupado("");
  }

  async function refazer(r: Resultado) {
    if (!canva?.conectado) { setMsg({ tipo: "erro", texto: "O Canva não está conectado." }); return; }
    setMsg(null);
    try {
      const blob = await imagemDoCanva(r.prompt, r.formato, `“${r.titulo}”`);
      setResultados((l) => l.map((x) => (x.id === r.id ? { ...x, blob, url: URL.createObjectURL(blob), erro: undefined } : x)));
    } catch (e: any) { setResultados((l) => l.map((x) => (x.id === r.id ? { ...x, erro: String(e?.message || e) } : x))); }
    setOcupado("");
  }

  function baixar(r: Resultado) {
    if (!r.url) return;
    const a = document.createElement("a"); a.href = r.url; a.download = `site_${r.titulo.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "imagem"}_${r.id}.jpg`; document.body.appendChild(a); a.click(); a.remove();
  }
  const prontas = resultados.filter((r) => r.url);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,520px)_1fr] gap-6" data-gerar-imagens-site>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-5 h-fit">
        <div>
          <h2 className="text-lg font-bold text-white">🖼️ Gerar imagens</h2>
          <p className="text-xs text-slate-400 mt-1">Descreva o que quer e anexe a roupa, o produto ou uma imagem de referência. Você define no texto quantas imagens são e como cada uma deve ser.</p>
        </div>

        {canva && !canva.conectado && (
          <div data-gi-sem-canva className="text-[11px] rounded-xl border border-amber-800 bg-amber-950/40 text-amber-200 p-3">
            {canva.chaves ? "O Canva ainda não está conectado, e é ele que gera as imagens." : canva.mensagem}{" "}
            <a href="/gerador-imagens" className="underline font-bold">Abrir o Gerador de imagens e conectar</a>
          </div>
        )}

        <section className="space-y-2">
          <label className={rotulo}>1 · Pedido (quantas imagens e como serão)</label>
          <textarea data-gi-pedido rows={7} maxLength={MAX_PEDIDO} value={pedido} onChange={(e) => setPedido(e.target.value)} className={campo + " resize-y"}
            placeholder={"Ex.: 3 imagens de uma modelo usando esta regata no estilo fitness, em uma academia clara:\n1) de frente, sorrindo;\n2) de costas, mostrando o recorte;\n3) detalhe do tecido, bem de perto."} />
          <p className="text-[10px] text-slate-500">Até {MAX_IMAGENS} imagens por pedido. Se não disser a quantidade, sai 1 imagem.</p>
        </section>

        <section className="space-y-2">
          <label className={rotulo}>2 · Roupas, produtos ou imagem de referência (até {MAX_REFERENCIAS_SITE}, opcional)</label>
          <input data-gi-refs type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={escolherRefs}
            className="w-full bg-slate-950 border border-slate-700 file:border-0 file:bg-purple-600 file:text-white file:text-xs file:font-bold file:py-2 file:px-4 file:rounded-lg file:mr-3 file:cursor-pointer rounded-xl p-1.5 text-xs text-slate-300 cursor-pointer" />
          {refs.length > 0 && (
            <div className="flex gap-2 flex-wrap" data-gi-refs-lista>
              {refs.map((p, i) => (
                <div key={p.url} className="relative">
                  <img src={p.url} alt={p.nome} className="w-16 h-16 object-cover rounded-lg border border-slate-700" />
                  <button type="button" onClick={() => setRefs((l) => l.filter((_, k) => k !== i))} title="Remover"
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-700 text-white text-[10px] font-bold cursor-pointer">✕</button>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-slate-500">As imagens anexas valem para todas as imagens do pedido. Peça no texto o que fazer com elas (ex.: “a modelo usa a regata da foto”).</p>
        </section>

        <section className="space-y-3">
          <div>
            <label className={rotulo}>3 · Formato</label>
            <select data-gi-formato value={formatoId} onChange={(e) => setFormatoId(e.target.value)} className={campo + " cursor-pointer font-bold"}>
              {FORMATOS_IMAGEM.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </div>
          <button data-gi-gerar type="button" onClick={gerar} disabled={!!ocupado}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow-lg transition-all disabled:opacity-50">
            {ocupado ? "Trabalhando…" : "✨ Gerar imagens"}
          </button>
          <p className="text-[10px] text-slate-500">Cada imagem gerada usa créditos de IA do Canva e leva cerca de 1 minuto; pedidos com várias imagens saem uma de cada vez.</p>
        </section>

        {ocupado && <p data-gi-ocupado className="text-xs font-bold text-amber-300">{ocupado}</p>}
        {msg && <p data-gi-msg className={`text-xs rounded-xl border p-3 ${corMsg[msg.tipo]}`}>{msg.texto}</p>}
      </div>

      <div className="space-y-4">
        {prontas.length > 1 && (
          <div className="flex justify-end">
            <button type="button" data-gi-baixar-todas onClick={() => prontas.forEach((r, i) => setTimeout(() => baixar(r), i * 400))}
              className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer">⬇ Baixar todas ({prontas.length})</button>
          </div>
        )}
        {resultados.length === 0 ? (
          <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">As imagens geradas aparecem aqui.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
            {resultados.map((r) => (
              <div key={r.id} data-gi-resultado className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 shadow-xl space-y-3">
                <div className="text-xs font-bold text-white">{r.titulo}</div>
                {r.url ? <img src={r.url} alt={r.titulo} className="w-full rounded-xl border border-slate-700 bg-black" />
                  : <p data-gi-erro className="text-[11px] rounded-xl border border-rose-800 bg-rose-950/50 text-rose-200 p-3">Não saiu: {r.erro}</p>}
                <div className="flex flex-wrap gap-2">
                  {r.url && <button type="button" onClick={() => baixar(r)} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer">⬇ Baixar</button>}
                  <button type="button" data-gi-refazer onClick={() => refazer(r)} disabled={!!ocupado} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer disabled:opacity-50" title="Gera outra versão com o mesmo prompt (usa créditos do Canva)">{r.url ? "↻ Gerar outra versão" : "↻ Tentar de novo"}</button>
                  <button type="button" onClick={() => setResultados((l) => l.filter((x) => x.id !== r.id))} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-rose-900 text-slate-300 cursor-pointer">Descartar</button>
                </div>
                <details className="text-[11px] text-slate-400">
                  <summary className="cursor-pointer">Ver o prompt usado</summary>
                  <pre className="whitespace-pre-wrap mt-2 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-300">{r.prompt}</pre>
                </details>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
