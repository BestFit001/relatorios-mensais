"use client";
// Redes Sociais > IA Posts: a pessoa envia um post de INSPIRAÇÃO (a IA transforma em direção de arte), as fotos dos produtos, a ideia,
// uma frase (opcional) e a legenda (ou deixa em branco para a IA escrever / marca "post sem legenda"). A imagem é gerada pelo Canva,
// o mesmo serviço do gerador de imagens, e o resultado pode ir direto para Postagens da Semana ou Ideias.
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { agoraSP } from "../../lib/tarefas";
import { dataDoDiaNaSemana, DIAS_SEMANA_MKT, type SemanaTipo } from "../../lib/marketingCalendario";
import { FORMATOS_POST, MAX_FRASE, MAX_PRODUTOS_POST, formatoPorId, modoLegenda, montarPromptPost, type FormatoPost } from "../../lib/iaPosts";

interface Imagem { base64: string; mime: string; url: string; nome: string }
interface Resultado { id: number; url: string; blob: Blob; legenda: string; semLegenda: boolean; prompt: string; formato: FormatoPost; aviso?: string; enviado?: string; ideia?: string; treino?: "aprovado" | "evitar" }

const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none";
const rotulo = "block text-[10px] font-bold text-slate-400 uppercase mb-1";

/** Reduz a foto (lado maior e qualidade) até caber no limite do envio. */
async function reduzir(arq: File | Blob, maxLado: number, limiteB64: number, nome: string): Promise<Imagem> {
  const bmp = await createImageBitmap(arq);
  const k = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  let b64 = "";
  for (const q of [0.88, 0.8, 0.7, 0.6, 0.5]) { b64 = c.toDataURL("image/jpeg", q).split(",")[1]; if (b64.length <= limiteB64) break; }
  return { base64: b64, mime: "image/jpeg", url: URL.createObjectURL(arq), nome };
}

/** Recorta (cover) a imagem gerada para o tamanho exato do formato e devolve em JPEG. */
async function ajustarAoTamanho(blob: Blob, largura: number, altura: number): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas"); c.width = largura; c.height = altura;
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, largura, altura);
  const k = Math.max(largura / bmp.width, altura / bmp.height), w = bmp.width * k, h = bmp.height * k;
  ctx.drawImage(bmp, (largura - w) / 2, (altura - h) / 2, w, h);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("não consegui converter a imagem"))), "image/jpeg", 0.92));
}

async function postarJson(url: string, corpo: any): Promise<any> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(String(j?.erro || `erro ${r.status}`)), { desconectado: !!j?.desconectado, status: r.status });
  return j;
}

export default function IAPosts({ emailUsuario }: { emailUsuario: string }) {
  const [canva, setCanva] = useState<{ chaves: boolean; conectado: boolean; mensagem: string } | null>(null);
  const [adaptadorOk, setAdaptadorOk] = useState(false);
  const [inspiracao, setInspiracao] = useState<Imagem | null>(null);
  const [estilo, setEstilo] = useState("");
  const [resumo, setResumo] = useState("");
  const [produtos, setProdutos] = useState<Imagem[]>([]);
  const [ideia, setIdeia] = useState("");
  const [frase, setFrase] = useState("");
  const [legenda, setLegenda] = useState("");
  const [semLegenda, setSemLegenda] = useState(false);
  const [formatoId, setFormatoId] = useState<FormatoPost["id"]>("feed");
  const [ocupado, setOcupado] = useState("");
  const [msg, setMsg] = useState<{ tipo: "erro" | "ok" | "info"; texto: string } | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [destino, setDestino] = useState<{ tabela: "marketing_postagens" | "marketing_ideias"; dia: string; semana: SemanaTipo }>({ tabela: "marketing_postagens", dia: "Segunda", semana: "atual" });
  const proximoId = useRef(1);
  const [padroesImagem, setPadroesImagem] = useState("");   // padrões de imagem da marca (aba Treinamento): entram no pedido de imagem
  const [buscaTiny, setBuscaTiny] = useState("");
  const [adaptadorCarregado, setAdaptadorCarregado] = useState(false);
  const [pendenteTiny, setPendenteTiny] = useState<{ skus: string[]; auto: boolean } | null>(null);   // vindo do robô: buscar as fotos no Tiny (e gerar)
  const [autoGerar, setAutoGerar] = useState(false);
  const [parecerAberto, setParecerAberto] = useState<{ id: number; tipo: "aprovado" | "evitar"; nota: string } | null>(null);

  useEffect(() => {
    fetch("/api/canva/status").then((r) => r.json()).then((s) => setCanva({ chaves: !!s.chaves, conectado: !!s.conectado, mensagem: String(s.mensagem || "") })).catch(() => setCanva({ chaves: false, conectado: false, mensagem: "Não consegui consultar o Canva." }));
    fetch("/api/gerar-cena-ia").then((r) => r.json()).then((s) => setAdaptadorOk(!!s.configurado)).catch(() => setAdaptadorOk(false)).finally(() => setAdaptadorCarregado(true));
  }, []);

  // padrões de imagem do treinamento da marca (só Marketing e Admin leem; para os demais a resposta é recusada e fica sem padrão)
  useEffect(() => {
    if (!emailUsuario) return;
    fetch(`/api/mkt-treino?email=${encodeURIComponent(emailUsuario)}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setPadroesImagem(String(j.blocoImagem || "")); }).catch(() => { /* sem treinamento */ });
  }, [emailUsuario]);

  // ideia vinda do robô de Marketing (cartão de post): preenche ideia, frase, legenda e formato uma única vez
  useEffect(() => {
    try {
      const bruto = localStorage.getItem("ia_posts_preenchido");
      if (!bruto) return;
      localStorage.removeItem("ia_posts_preenchido");
      const d = JSON.parse(bruto);
      if (!d || typeof d !== "object" || !(Date.now() - Number(d.em) < 10 * 60000)) return;
      setIdeia(String(d.ideia || "").slice(0, 1200)); setFrase(String(d.frase || "").slice(0, MAX_FRASE)); setLegenda(String(d.legenda || "").slice(0, 2200));
      if (["feed", "quadrado", "vertical"].includes(d.formato)) setFormatoId(d.formato);
      const skus = Array.isArray(d.produtos) ? d.produtos.map((x: any) => String(x).slice(0, 40)).filter(Boolean).slice(0, 4) : [];
      if (skus.length) {
        setPendenteTiny({ skus, auto: d.autogerar === true });
        setMsg({ tipo: "info", texto: `Ideia trazida pelo robô. Buscando as fotos no Tiny (${skus.join(", ")})…` });
      } else {
        setMsg({ tipo: "info", texto: "Ideia trazida pelo robô, já preenchida abaixo. O post não trouxe SKUs: busque as fotos no Tiny (campo abaixo) ou anexe as suas e clique em gerar." });
      }
    } catch { /* sem ideia guardada */ }
  }, []);

  const formato = formatoPorId(formatoId);
  const podeGerar = canva?.conectado || adaptadorOk;

  async function escolherInspiracao(e: React.ChangeEvent<HTMLInputElement>) {
    const arq = e.target.files?.[0]; e.target.value = "";
    if (!arq) return;
    if (!/^image\/(jpeg|png|webp)$/.test(arq.type)) { setMsg({ tipo: "erro", texto: "A inspiração precisa ser uma imagem (JPG, PNG ou WebP)." }); return; }
    try { setInspiracao(await reduzir(arq, 1280, 2_800_000, arq.name)); setEstilo(""); setResumo(""); setMsg(null); }
    catch (err: any) { setMsg({ tipo: "erro", texto: "Não consegui abrir a imagem: " + (err?.message || err) }); }
  }

  /** Busca no Tiny as fotos dos produtos (por SKU ou nome) e coloca na lista de fotos de referência. Devolve quantas entraram. */
  async function buscarFotosTiny(skus: string[], busca: string, porSku: number): Promise<number> {
    const j = await postarJson("/api/tiny-fotos-produto", { email: emailUsuario, skus, busca, porSku });
    const livres = MAX_PRODUTOS_POST - produtos.length;
    const novas: Imagem[] = [];
    for (const f of (j.fotos || []).slice(0, Math.max(0, livres))) {
      const bin = atob(f.base64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      novas.push(await reduzir(new Blob([bytes], { type: f.mime }), 1280, 1_000_000, `${f.sku || f.termo} (Tiny)`));
    }
    if (novas.length) setProdutos((l) => [...l, ...novas].slice(0, MAX_PRODUTOS_POST));
    const sem: string[] = j.semFoto || [];
    if (sem.length) setMsg({ tipo: "info", texto: `Sem foto no Tiny para: ${sem.join(", ")}. Anexe a foto desse produto manualmente.` });
    else if (j.avisos?.length) setMsg({ tipo: "info", texto: String(j.avisos[0]) });
    return novas.length;
  }

  async function botaoBuscarTiny() {
    const termo = buscaTiny.trim();
    if (!termo) { setMsg({ tipo: "erro", texto: "Digite o SKU ou parte do nome do produto." }); return; }
    if (produtos.length >= MAX_PRODUTOS_POST) { setMsg({ tipo: "info", texto: `Máximo de ${MAX_PRODUTOS_POST} fotos de produto. Remova alguma para buscar outra.` }); return; }
    setMsg(null); setOcupado("Buscando as fotos no Tiny…");
    try {
      const ehSku = /^[A-Za-z0-9._-]{3,30}$/.test(termo) && /\d/.test(termo);
      const n = await buscarFotosTiny(ehSku ? [termo] : [], ehSku ? "" : termo, 3);
      if (n) setMsg({ tipo: "ok", texto: `${n} foto(s) do Tiny adicionada(s). Remova as que não quiser (✕).` });
      else setMsg((m) => m ?? { tipo: "erro", texto: "Não achei fotos desse produto no Tiny." });
    } catch (err: any) { setMsg({ tipo: "erro", texto: String(err?.message || err) }); }
    setOcupado("");
  }

  // vindo do robô: busca as fotos dos SKUs no Tiny; se foi o botão "Gerar imagem agora", gera em seguida
  useEffect(() => {
    if (!pendenteTiny || !emailUsuario) return;
    const { skus, auto } = pendenteTiny; setPendenteTiny(null);
    (async () => {
      setOcupado("Buscando as fotos no Tiny…");
      try {
        const n = await buscarFotosTiny(skus, "", 2);
        if (n) { setMsg({ tipo: "ok", texto: auto ? "Fotos do Tiny prontas. Gerando a imagem…" : "Fotos do Tiny adicionadas. Revise a ideia e clique em gerar." }); if (auto) setAutoGerar(true); }
        else setMsg((m) => m ?? { tipo: "erro", texto: "Não achei fotos desses produtos no Tiny. Anexe as fotos manualmente e clique em gerar." });
      } catch (err: any) { setMsg({ tipo: "erro", texto: String(err?.message || err) + " Você pode anexar as fotos manualmente." }); }
      setOcupado("");
    })();
  }, [pendenteTiny, emailUsuario]);

  // gera sozinho quando o robô pediu e as fotos já chegaram
  useEffect(() => {
    if (!autoGerar || ocupado || produtos.length === 0 || canva === null || !adaptadorCarregado) return;
    setAutoGerar(false);
    gerar();
  }, [autoGerar, ocupado, produtos.length, canva, adaptadorCarregado]);

  async function escolherProdutos(e: React.ChangeEvent<HTMLInputElement>) {
    const arqs = Array.from(e.target.files || []).filter((a) => /^image\/(jpeg|png|webp)$/.test(a.type)); e.target.value = "";
    const livres = MAX_PRODUTOS_POST - produtos.length;
    if (!arqs.length || livres <= 0) { if (livres <= 0) setMsg({ tipo: "info", texto: `Máximo de ${MAX_PRODUTOS_POST} fotos de produto.` }); return; }
    try {
      const novas: Imagem[] = [];
      for (const a of arqs.slice(0, livres)) novas.push(await reduzir(a, 1280, 1_000_000, a.name));
      setProdutos((l) => [...l, ...novas]); setMsg(null);
    } catch (err: any) { setMsg({ tipo: "erro", texto: "Não consegui abrir a foto: " + (err?.message || err) }); }
  }

  /** Lê a inspiração com o Claude e preenche a direção de arte (editável). Devolve o texto para quem chamou usar já. */
  async function analisarInspiracao(): Promise<string> {
    if (!inspiracao) return "";
    setOcupado("Lendo o post de inspiração…");
    const j = await postarJson("/api/ia-posts", { acao: "analisar", imagem: { base64: inspiracao.base64, mime: inspiracao.mime } });
    setEstilo(j.estilo); setResumo(j.resumo || "");
    if (j.formato_sugerido) setFormatoId(j.formato_sugerido);
    if (j.tem_texto && j.texto_na_arte && !frase.trim()) setMsg({ tipo: "info", texto: `A inspiração tem texto na arte (“${String(j.texto_na_arte).slice(0, 80)}”). Se quiser uma frase na sua imagem, escreva no campo “Frase na arte”.` });
    return String(j.estilo);
  }

  async function botaoAnalisar() {
    setMsg(null);
    try { await analisarInspiracao(); } catch (err: any) { setMsg({ tipo: "erro", texto: String(err?.message || err) }); }
    setOcupado("");
  }

  /** Gera a imagem pelo Canva (abre o job, consulta até ficar pronto e baixa) ou, se houver, pelo serviço de imagem configurado. */
  async function imagemDaIA(prompt: string, f: FormatoPost): Promise<Blob> {
    const refs = produtos.map((p) => ({ base64: p.base64, mime: p.mime }));
    if (canva?.conectado) {
      setOcupado("Gerando a imagem no Canva… (pode levar até 1 minuto)");
      let job: any;
      try { job = await postarJson("/api/canva/cena", { prompt, fotos: refs, largura: f.largura, altura: f.altura }); }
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
    setOcupado("Gerando a imagem…");
    const j = await postarJson("/api/gerar-cena-ia", { prompt, fotoBase64: refs[0].base64, fotoMime: refs[0].mime, largura: f.largura, altura: f.altura });
    return await ajustarAoTamanho(await (await fetch(`data:${j.mime};base64,${j.base64}`)).blob(), f.largura, f.altura);
  }

  async function gerar() {
    setMsg(null);
    if (!podeGerar) { setMsg({ tipo: "erro", texto: "O Canva não está conectado. Conecte no Gerador de imagens (link abaixo) e volte aqui." }); return; }
    if (produtos.length === 0) { setMsg({ tipo: "erro", texto: "Envie pelo menos uma foto do produto." }); return; }
    if (!ideia.trim() && !estilo.trim() && !inspiracao) { setMsg({ tipo: "erro", texto: "Descreva a ideia do post ou envie um post de inspiração." }); return; }
    const f = formato;
    try {
      let direcao = estilo;
      if (!direcao.trim() && inspiracao) direcao = await analisarInspiracao();   // não gerou o prompt ainda: gera agora
      const modo = modoLegenda(semLegenda, legenda);
      let legendaFinal = modo === "manual" ? legenda.trim() : "";
      let aviso: string | undefined;
      if (modo === "ia") {
        setOcupado("A IA está escrevendo a legenda…");
        try { legendaFinal = (await postarJson("/api/ia-posts", { acao: "legenda", ideia, frase, resumoEstilo: resumo, imagens: produtos.slice(0, 2).map((p) => ({ base64: p.base64, mime: p.mime })) })).legenda; }
        catch (e: any) { aviso = "A legenda não foi escrita: " + (e?.message || e) + ". Escreva abaixo ou gere de novo."; }
      }
      const prompt = montarPromptPost({ estilo: direcao, ideia, frase, qtdProdutos: produtos.length, formato: f, padroes: padroesImagem });
      const blob = await imagemDaIA(prompt, f);
      setResultados((l) => [{ id: proximoId.current++, url: URL.createObjectURL(blob), blob, legenda: legendaFinal, semLegenda: modo === "sem", prompt, formato: f, aviso, ideia }, ...l]);
      setMsg({ tipo: "ok", texto: "Imagem gerada. Confira abaixo, ajuste a legenda e envie para as postagens." });
    } catch (err: any) { setMsg({ tipo: "erro", texto: String(err?.message || err) }); }
    setOcupado("");
  }

  /** Guarda a imagem (e a legenda) na biblioteca de treinamento como aprovada, ou como "evitar" com o motivo. */
  async function darParecer(r: Resultado, parecer: "aprovado" | "evitar", nota: string) {
    setOcupado(parecer === "aprovado" ? "Guardando no treinamento da IA…" : "Registrando para a IA evitar…");
    try {
      const caminho = `treino/ia_${Date.now()}_${Math.random().toString(36).substring(2)}.jpg`;
      const { error: up } = await supabase.storage.from("anexos").upload(caminho, r.blob, { upsert: true, contentType: "image/jpeg" });
      if (up) throw up;
      const hashtags = (r.legenda.match(/#[\p{L}\p{N}_]+/gu) || []).map((h) => h.slice(1));
      const j = await postarJson("/api/mkt-treino", { email: emailUsuario, acao: "adicionar", item: { tipo: "post", parecer, titulo: (r.ideia || "Post do IA Posts").slice(0, 80), texto: r.semLegenda ? "" : r.legenda, hashtags, formato: r.formato.id, nota, caminho } });
      setResultados((l) => l.map((x) => (x.id === r.id ? { ...x, treino: parecer } : x)));
      setParecerAberto(null);
      setMsg({ tipo: "ok", texto: parecer === "aprovado" ? "Guardado no treinamento: a IA vai usar este post como exemplo." + (j.estiloLido ? "" : " (O estilo da imagem não pôde ser lido agora; o texto e o seu comentário valem.)") : "Registrado: a IA vai evitar repetir este tipo de post." });
    } catch (err: any) { setMsg({ tipo: "erro", texto: "Não consegui guardar no treinamento: " + (err?.message || err) }); }
    setOcupado("");
  }

  function baixar(r: Resultado) {
    const a = document.createElement("a"); a.href = r.url; a.download = `ia_post_${r.id}.jpg`; document.body.appendChild(a); a.click(); a.remove();
  }

  async function enviar(r: Resultado) {
    setOcupado("Enviando para as postagens…");
    try {
      const caminho = `evidencias/mkt_${Date.now()}_ia${r.id}_${Math.random().toString(36).substring(2)}.jpg`;
      const { error: up } = await supabase.storage.from("anexos").upload(caminho, r.blob, { upsert: true, contentType: "image/jpeg" });
      if (up) throw up;
      const url = supabase.storage.from("anexos").getPublicUrl(caminho).data.publicUrl;
      const { error } = await supabase.from(destino.tabela).insert({
        dia_semana: destino.dia, semana_tipo: destino.semana, formato: r.formato.formatoPostagem, tipo_midia: "imagem", url_arquivo: url,
        legenda: r.semLegenda ? "" : r.legenda.trim(), created_at: new Date().toISOString(), data_referencia: dataDoDiaNaSemana(destino.dia, destino.semana, agoraSP().data), criado_por: emailUsuario || null,
      });
      if (error) { await supabase.storage.from("anexos").remove([caminho]); throw error; }
      const nome = destino.tabela === "marketing_ideias" ? "Ideias para postagens" : "Postagens da Semana";
      setResultados((l) => l.map((x) => (x.id === r.id ? { ...x, enviado: `${nome} · ${destino.dia} (${destino.semana})` } : x)));
    } catch (err: any) { setMsg({ tipo: "erro", texto: "Erro ao enviar: " + (err?.message || err) }); }
    setOcupado("");
  }

  const corMsg = { erro: "bg-rose-950/60 border-rose-800 text-rose-200", ok: "bg-emerald-950/50 border-emerald-800 text-emerald-200", info: "bg-sky-950/50 border-sky-800 text-sky-200" };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,520px)_1fr] gap-6" data-ia-posts>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-5 h-fit">
        <div>
          <h2 className="text-lg font-bold text-white">✨ IA Posts</h2>
          <p className="text-xs text-slate-400 mt-1">Envie um post de inspiração e as fotos dos seus produtos: a IA recria o estilo com o seu produto.</p>
        </div>

        {canva && !podeGerar && (
          <div data-ia-sem-canva className="text-[11px] rounded-xl border border-amber-800 bg-amber-950/40 text-amber-200 p-3">
            {canva.chaves ? "O Canva ainda não está conectado, e é ele que gera as imagens." : canva.mensagem}{" "}
            <a href="/gerador-imagens" className="underline font-bold">Abrir o Gerador de imagens e conectar</a>
          </div>
        )}

        {/* 1. inspiração */}
        <section className="space-y-2">
          <label className={rotulo}>1 · Post de inspiração (imagem)</label>
          <input data-ia-inspiracao type="file" accept="image/jpeg,image/png,image/webp" onChange={escolherInspiracao}
            className="w-full bg-slate-950 border border-slate-700 file:border-0 file:bg-purple-600 file:text-white file:text-xs file:font-bold file:py-2 file:px-4 file:rounded-lg file:mr-3 file:cursor-pointer rounded-xl p-1.5 text-xs text-slate-300 cursor-pointer" />
          {inspiracao && (
            <div className="flex gap-3 items-start">
              <img src={inspiracao.url} alt="Inspiração" className="w-24 h-24 object-cover rounded-lg border border-slate-700" />
              <div className="flex-1 space-y-2">
                <button data-ia-analisar type="button" onClick={botaoAnalisar} disabled={!!ocupado}
                  className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer disabled:opacity-50">🔍 Gerar o prompt a partir da inspiração</button>
                {resumo && <p data-ia-resumo className="text-[11px] text-slate-300">{resumo}</p>}
              </div>
            </div>
          )}
          <label className={rotulo}>Direção de arte (prompt) — {inspiracao ? "gerada pela IA; você pode editar" : "opcional: escreva você mesmo se não tiver inspiração"}</label>
          <textarea data-ia-estilo rows={4} value={estilo} onChange={(e) => setEstilo(e.target.value)} className={campo + " resize-y"}
            placeholder={inspiracao ? "Clique em “Gerar o prompt…” ou deixe em branco: a IA lê a inspiração ao gerar." : "Ex.: minimalist studio shot, soft pastel background, product centered, strong natural light…"} />
        </section>

        {/* 2. produtos */}
        <section className="space-y-2">
          <label className={rotulo}>2 · Fotos dos seus produtos (até {MAX_PRODUTOS_POST})</label>
          <input data-ia-produtos type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={escolherProdutos}
            className="w-full bg-slate-950 border border-slate-700 file:border-0 file:bg-purple-600 file:text-white file:text-xs file:font-bold file:py-2 file:px-4 file:rounded-lg file:mr-3 file:cursor-pointer rounded-xl p-1.5 text-xs text-slate-300 cursor-pointer" />
          <div className="flex gap-2 flex-wrap items-center" data-ia-tiny>
            <input data-ia-tiny-busca value={buscaTiny} onChange={(e) => setBuscaTiny(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") botaoBuscarTiny(); }}
              placeholder="Ou busque no Tiny: SKU ou nome do produto" className={campo + " flex-1 min-w-[200px] !p-2.5"} />
            <button data-ia-tiny-buscar type="button" onClick={botaoBuscarTiny} disabled={!!ocupado}
              className="px-3 py-2.5 rounded-lg text-xs font-bold bg-cyan-700 hover:bg-cyan-600 text-white cursor-pointer disabled:opacity-50">Buscar fotos no Tiny</button>
          </div>
          {produtos.length > 0 && (
            <div className="flex gap-2 flex-wrap" data-ia-produtos-lista>
              {produtos.map((p, i) => (
                <div key={p.url} className="relative">
                  <img src={p.url} alt={p.nome} className="w-16 h-16 object-cover rounded-lg border border-slate-700" />
                  <button type="button" onClick={() => setProdutos((l) => l.filter((_, k) => k !== i))} title="Remover"
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-700 text-white text-[10px] font-bold cursor-pointer">✕</button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. ideia e frase */}
        <section className="space-y-2">
          <label className={rotulo}>3 · Descrição da ideia</label>
          <textarea data-ia-ideia rows={3} value={ideia} onChange={(e) => setIdeia(e.target.value)} className={campo + " resize-y"}
            placeholder="Ex.: lançamento da lancheira térmica, clima de volta às aulas, produto em destaque numa mesa de café da manhã." />
          <label className={rotulo}>Frase na arte (opcional)</label>
          <input data-ia-frase type="text" maxLength={MAX_FRASE} value={frase} onChange={(e) => setFrase(e.target.value)} className={campo}
            placeholder="Ex.: Leve o sabor com você" />
          <p className="text-[10px] text-slate-500">Se preencher, a frase aparece escrita na imagem; confira a ortografia no resultado. Em branco = imagem sem texto.</p>
        </section>

        {/* 4. legenda */}
        <section className="space-y-2">
          <label className={rotulo}>4 · Legenda do post</label>
          <textarea data-ia-legenda rows={3} value={legenda} onChange={(e) => setLegenda(e.target.value)} disabled={semLegenda} className={campo + " resize-y disabled:opacity-40"}
            placeholder={semLegenda ? "Post sem legenda." : "Em branco = a IA escreve a legenda."} />
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input data-ia-sem-legenda type="checkbox" checked={semLegenda} onChange={(e) => setSemLegenda(e.target.checked)} /> Post sem legenda
          </label>
        </section>

        {/* 5. formato e gerar */}
        <section className="space-y-3">
          <div>
            <label className={rotulo}>Formato</label>
            <select data-ia-formato value={formatoId} onChange={(e) => setFormatoId(e.target.value as FormatoPost["id"])} className={campo + " cursor-pointer font-bold"}>
              {FORMATOS_POST.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </div>
          <button data-ia-gerar type="button" onClick={gerar} disabled={!!ocupado}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow-lg transition-all disabled:opacity-50">
            {ocupado ? "Trabalhando…" : "✨ Gerar imagem"}
          </button>
          <p className="text-[10px] text-slate-500">Cada imagem gerada usa créditos de IA do Canva.</p>
        </section>

        {ocupado && <p data-ia-ocupado className="text-xs font-bold text-amber-300">{ocupado}</p>}
        {msg && <p data-ia-msg className={`text-xs rounded-xl border p-3 ${corMsg[msg.tipo]}`}>{msg.texto}</p>}
      </div>

      {/* resultados */}
      <div className="space-y-5">
        {resultados.length === 0 ? (
          <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">As imagens geradas aparecem aqui.</div>
        ) : resultados.map((r) => (
          <div key={r.id} data-ia-resultado className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-xl grid grid-cols-1 md:grid-cols-[minmax(0,320px)_1fr] gap-5">
            <img src={r.url} alt="Imagem gerada" className="w-full rounded-xl border border-slate-700 bg-black" />
            <div className="space-y-3 min-w-0">
              <div>
                <label className={rotulo}>Legenda</label>
                {r.semLegenda ? <p className="text-xs italic text-slate-500">Post sem legenda.</p> : (
                  <textarea data-ia-legenda-resultado rows={6} value={r.legenda} onChange={(e) => setResultados((l) => l.map((x) => (x.id === r.id ? { ...x, legenda: e.target.value } : x)))} className={campo + " resize-y"} placeholder="Sem legenda ainda: escreva aqui." />
                )}
                {r.aviso && <p className="text-[11px] text-amber-300 mt-1">{r.aviso}</p>}
              </div>
              <div className="flex flex-wrap gap-2 items-end">
                <button type="button" onClick={() => baixar(r)} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer">⬇ Baixar</button>
                <button type="button" onClick={gerar} disabled={!!ocupado} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer disabled:opacity-50" title="Gera outra imagem com os mesmos dados (usa créditos)">🔁 Gerar outra</button>
                <button type="button" onClick={() => setResultados((l) => l.filter((x) => x.id !== r.id))} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-rose-900 text-slate-300 cursor-pointer">Descartar</button>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2" data-ia-treino>
                <p className={rotulo + " mb-0"}>Ensinar a IA</p>
                {r.treino ? <p data-ia-treino-ok className="text-[11px] text-emerald-300">{r.treino === "aprovado" ? "✔ Guardado como exemplo aprovado." : "✔ Registrado como algo a evitar."}</p> : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button data-ia-aprovar type="button" disabled={!!ocupado} onClick={() => setParecerAberto({ id: r.id, tipo: "aprovado", nota: "" })} className="px-3 py-2 rounded-lg text-xs font-bold bg-emerald-800 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50">👍 Aprovar para o treinamento</button>
                      <button data-ia-reprovar type="button" disabled={!!ocupado} onClick={() => setParecerAberto({ id: r.id, tipo: "evitar", nota: "" })} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-rose-900 text-slate-200 cursor-pointer disabled:opacity-50">👎 Não gostei</button>
                    </div>
                    {parecerAberto?.id === r.id && (
                      <div className="flex gap-2 flex-wrap items-center" data-ia-parecer>
                        <input data-ia-parecer-nota value={parecerAberto.nota} onChange={(e) => setParecerAberto({ ...parecerAberto, nota: e.target.value })} maxLength={400}
                          placeholder={parecerAberto.tipo === "aprovado" ? "Por que ficou bom? (opcional)" : "O que não ficou bom? (opcional)"} className={campo + " flex-1 min-w-[200px] !p-2.5"} />
                        <button data-ia-parecer-ok type="button" disabled={!!ocupado} onClick={() => darParecer(r, parecerAberto.tipo, parecerAberto.nota)} className="px-3 py-2 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer disabled:opacity-50">Guardar</button>
                        <button type="button" onClick={() => setParecerAberto(null)} className="px-2 py-2 text-xs text-slate-400 cursor-pointer">Cancelar</button>
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                <p className={rotulo + " mb-0"}>Enviar para o calendário</p>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
                  <select data-ia-destino value={destino.tabela} onChange={(e) => setDestino((d) => ({ ...d, tabela: e.target.value as any }))} className={campo + " cursor-pointer font-bold"}>
                    <option value="marketing_postagens">Postagens da Semana</option>
                    <option value="marketing_ideias">Ideias para postagens</option>
                  </select>
                  <select data-ia-dia value={destino.dia} onChange={(e) => setDestino((d) => ({ ...d, dia: e.target.value }))} className={campo + " cursor-pointer font-bold"}>
                    {DIAS_SEMANA_MKT.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <select data-ia-semana value={destino.semana} onChange={(e) => setDestino((d) => ({ ...d, semana: e.target.value as SemanaTipo }))} className={campo + " cursor-pointer font-bold"}>
                    <option value="anterior">Semana Anterior</option><option value="atual">Semana Atual</option><option value="proxima">Próxima Semana</option>
                  </select>
                </div>
                <button data-ia-enviar type="button" onClick={() => enviar(r)} disabled={!!ocupado || !!r.enviado}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer disabled:opacity-60">
                  {r.enviado ? "✔ Enviado" : "Enviar"}
                </button>
                {r.enviado && <p data-ia-enviado className="text-[11px] text-emerald-300">Salvo em {r.enviado}.</p>}
              </div>
              <details className="text-[11px] text-slate-400">
                <summary className="cursor-pointer">Ver o prompt usado</summary>
                <pre className="whitespace-pre-wrap mt-2 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-300">{r.prompt}</pre>
              </details>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
