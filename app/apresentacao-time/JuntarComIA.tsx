"use client";
// Apresentação Time > "Juntar apresentações com IA": sobe 2 ou mais PDF/PPTX, a pessoa escreve o que quer de cada um (e uma instrução geral),
// a IA analisa o conteúdo de todos os slides e devolve um plano (o que fica, o que sai e por quê, ordem, textos reescritos, observações).
// A pessoa revisa o plano; só ao aprovar é que as imagens das páginas que ficaram são enviadas e a apresentação nova é criada.
import React, { useRef, useState } from "react";
import { novoId, type Slide } from "../../lib/apresentacao";
import { lerPdfParaJuntar, lerPptx, mimeDaExtensao, montarSlidesDoPptx, type PaginaPdfLida, type SlideLido } from "../../lib/apresentacaoImport";
import {
  MAX_FONTES, MAX_IMAGENS_IA, MAX_INSTRUCAO, MAX_INSTRUCAO_GERAL, MAX_SLIDES_TOTAL, aplicarPlano, contarPlano, letraDaFonte, refDoSlide, resumirSlide,
  type FonteParaIA, type PlanoJuntar,
} from "../../lib/juntarApresentacoes";

interface Fonte {
  id: string;
  nome: string;
  formato: "pdf" | "pptx";
  instrucao: string;
  /** PPTX: slides montados com marcadores no lugar das imagens; PDF: uma página-imagem por slide */
  slides: Slide[];
  lidos?: SlideLido[];
  paginas?: PaginaPdfLida[];
}
interface RotuloRef { fonte: number; k: number; arquivo: string; n: number; titulo: string; editavel: boolean }

interface Props {
  fechar: () => void;
  /** cria a apresentação vazia e devolve o id (null se não conseguiu) */
  criarVazia: (nome: string) => Promise<number | null>;
  enviar: (idApresentacao: number, arquivo: Blob, nome: string, tipo?: string) => Promise<string>;
  descartar: (idApresentacao: number) => Promise<void>;
  /** grava os slides, abre a apresentação e mostra o aviso */
  concluir: (idApresentacao: number, slides: Slide[], linhas: string[]) => Promise<void>;
  confirmarDescarte: () => boolean;
  ocupadoGlobal: boolean;
}

const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const rotuloCls = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
const botaoPrimario = "bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow";
const botaoSecundario = "bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer";

const SUGESTOES = [
  "Remover slides duplicados (mesmo assunto e mesmos números), mantendo a versão mais completa.",
  "Manter a ordem original: uma apresentação depois da outra.",
  "Agrupar os slides por canal, com um slide separador para cada canal.",
  "Se os números forem diferentes entre as apresentações, me avisar nas observações.",
  "Reescrever os textos de forma mais objetiva, sem mudar nenhum número.",
];

const pendente = (...partes: (string | number)[]) => `pendente:${partes.join(":")}`;
const ehPendente = (u: string) => u.startsWith("pendente:");

export default function JuntarComIA({ fechar, criarVazia, enviar, descartar, concluir, confirmarDescarte, ocupadoGlobal }: Props) {
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [instrucaoGeral, setInstrucaoGeral] = useState("");
  const [nomeFinal, setNomeFinal] = useState("");
  const [etapa, setEtapa] = useState<"montar" | "analisando" | "plano" | "criando">("montar");
  const [trabalho, setTrabalho] = useState("");
  const [erros, setErros] = useState<string[]>([]);
  const [plano, setPlano] = useState<PlanoJuntar | null>(null);
  const [rotulos, setRotulos] = useState<Map<string, RotuloRef>>(new Map());
  const [imagensVistas, setImagensVistas] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);

  const totalSlides = fontes.reduce((t, f) => t + f.slides.length, 0);
  const ocupado = etapa === "analisando" || etapa === "criando" || !!trabalho;

  // ------------------------------------------------------------ ler os arquivos
  const adicionar = async (arquivos: File[]) => {
    const novosErros: string[] = [];
    let atuais = fontes.length;
    for (const arq of arquivos) {
      const ext = arq.name.split(".").pop()?.toLowerCase();
      if (ext !== "pdf" && ext !== "pptx") { novosErros.push(`“${arq.name}” não é .pdf nem .pptx. (Arquivo .ppt antigo: salve como .pptx ou exporte para PDF.)`); continue; }
      if (atuais >= MAX_FONTES) { novosErros.push(`O máximo é ${MAX_FONTES} apresentações por vez; “${arq.name}” ficou de fora.`); continue; }
      try {
        let f: Fonte;
        if (ext === "pdf") {
          setTrabalho(`Lendo “${arq.name}”…`);
          const paginas = await lerPdfParaJuntar(arq, (feitas, total) => setTrabalho(`Lendo “${arq.name}”: página ${feitas}/${total}…`));
          if (!paginas.length) throw new Error("Nenhuma página encontrada.");
          const slides: Slide[] = paginas.map((p) => ({ id: novoId(), layout: "imagem", titulo: "", subtitulo: "", blocos: [], imagem: pendente("pagina", p.n) }));
          f = { id: novoId(), nome: arq.name, formato: "pdf", instrucao: "", slides, paginas };
        } else {
          setTrabalho(`Lendo “${arq.name}”…`);
          const lidos = await lerPptx(arq);
          if (!lidos.length) throw new Error("Nenhum slide encontrado.");
          const slides = montarSlidesDoPptx(lidos, lidos.map((s, i) => s.imagens.map((_, m) => pendente("slide", i, m))));
          f = { id: novoId(), nome: arq.name, formato: "pptx", instrucao: "", slides, lidos };
        }
        atuais++;
        setFontes((x) => [...x, f]);
      } catch (e: any) { novosErros.push(`Não consegui ler “${arq.name}”: ${e?.message || e}`); }
    }
    setTrabalho("");
    setErros(novosErros);
  };

  const mudarFonte = (id: string, patch: Partial<Fonte>) => setFontes((x) => x.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removerFonte = (id: string) => setFontes((x) => x.filter((f) => f.id !== id));
  const mover = (id: string, delta: number) => setFontes((x) => {
    const i = x.findIndex((f) => f.id === id), j = i + delta;
    if (i < 0 || j < 0 || j >= x.length) return x;
    const c = x.slice(); [c[i], c[j]] = [c[j], c[i]]; return c;
  });

  // ------------------------------------------------------------ pedir o plano à IA
  const analisar = async () => {
    setErros([]);
    if (!fontes.length) return setErros(["Suba pelo menos uma apresentação."]);
    if (totalSlides > MAX_SLIDES_TOTAL) return setErros([`São ${totalSlides} slides no total; o máximo por vez é ${MAX_SLIDES_TOTAL}. Tire uma apresentação ou divida em duas etapas.`]);
    if (!instrucaoGeral.trim() && fontes.every((f) => !f.instrucao.trim())) return setErros(["Explique o que a IA deve fazer: escreva uma instrução para cada apresentação ou a instrução geral."]);
    setEtapa("analisando");
    try {
      const mapa = new Map<string, RotuloRef>();
      const imagens: { ref: string; base64: string }[] = [];
      const fontesIA: FonteParaIA[] = fontes.map((f, i) => ({
        letra: letraDaFonte(i), nome: f.nome, formato: f.formato, instrucao: f.instrucao,
        slides: f.slides.map((s, k) => {
          const ref = refDoSlide(i, k + 1), pg = f.paginas?.[k];
          const r = resumirSlide(s, ref, k + 1, { textoPdf: pg?.texto });
          if (pg?.mini && imagens.length < MAX_IMAGENS_IA) imagens.push({ ref, base64: pg.mini });
          mapa.set(ref, { fonte: i, k, arquivo: f.nome, n: k + 1, titulo: r.titulo || r.textos[0]?.texto.split("\n")[0].slice(0, 70) || (pg?.texto || "").slice(0, 70) || (f.formato === "pdf" ? `Página ${k + 1} (imagem)` : `Slide ${k + 1}`), editavel: f.formato === "pptx" });
          return r;
        }),
      }));
      const resp = await fetch("/api/apresentacao-juntar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fontes: fontesIA, instrucaoGeral, imagens }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j?.erro || `erro ${resp.status}`);
      const p = j.plano as PlanoJuntar;
      setPlano(p); setRotulos(mapa); setImagensVistas(Number(j.imagensVistas) || 0);
      setNomeFinal((n) => n.trim() || p.titulo || "Apresentação unificada");
      setEtapa("plano");
    } catch (e: any) {
      setErros(["A IA não conseguiu montar o plano: " + (e?.message || String(e))]);
      setEtapa("montar");
    }
  };

  // ------------------------------------------------------------ criar a apresentação aprovada
  const criar = async () => {
    if (!plano || !confirmarDescarte()) return;
    setEtapa("criando"); setErros([]);
    let id: number | null = null;
    try {
      setTrabalho("Criando a apresentação…");
      id = await criarVazia(nomeFinal.trim() || "Apresentação unificada");
      if (id === null) throw new Error("não consegui criar a apresentação");
      const mantidos = Array.from(new Set(plano.slides.filter((s) => s.origem).map((s) => s.origem as string)));
      const origens = new Map<string, Slide>();
      let n = 0;
      for (const ref of mantidos) {
        const r = rotulos.get(ref); if (!r) continue;
        const f = fontes[r.fonte], base = f.slides[r.k];
        setTrabalho(`Enviando imagens dos slides que ficaram… ${++n}/${mantidos.length}`);
        if (f.formato === "pdf") {
          const pg = f.paginas![r.k];
          origens.set(ref, { ...base, imagem: await enviar(id, pg.blob, `pagina-${pg.n}.jpg`, "image/jpeg") });
        } else {
          const urls: string[] = [];
          for (const im of f.lidos![r.k].imagens) urls.push(await enviar(id, new Blob([im.dados as BlobPart], { type: mimeDaExtensao(im.ext) }), `imagem.${im.ext}`, mimeDaExtensao(im.ext)));
          origens.set(ref, { ...base, blocos: base.blocos.map((b) => (b.tipo === "imagens" ? { ...b, urls: b.urls.map((u) => (ehPendente(u) ? urls[Number(u.split(":")[3])] || "" : u)).filter(Boolean) } : b)) });
        }
      }
      const { slides, avisos } = aplicarPlano(plano, origens);
      if (!slides.length) throw new Error("o plano não ficou com nenhum slide");
      const c = contarPlano(plano);
      await concluir(id, slides, [
        `Apresentação criada com ${slides.length} slide(s) a partir de ${fontes.length} arquivo(s): ${c.removidos} removido(s), ${c.reescritos} com texto reescrito pela IA, ${c.novos} novo(s).`,
        ...plano.observacoes.map((o) => "Observação da IA: " + o),
        ...plano.avisos, ...avisos,
        "Tudo continua editável: confira os slides e salve.",
      ]);
      fechar();
    } catch (e: any) {
      if (id !== null) await descartar(id).catch(() => {});
      setErros(["Não consegui criar a apresentação: " + (e?.message || String(e))]);
      setEtapa("plano");
    }
    setTrabalho("");
  };

  const rot = (ref: string | null) => (ref ? rotulos.get(ref) : undefined);
  const c = plano ? contarPlano(plano) : null;

  return (
    <div className="bg-slate-900 border border-violet-900/60 rounded-2xl p-4 space-y-4" data-painel-juntar>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-black text-white">🤖 Juntar apresentações com IA</h2>
          <p className="text-[11px] text-slate-400 max-w-3xl">Suba duas ou mais apresentações e explique o que quer de cada uma. A IA lê todos os slides, decide o que fica, o que sai (duplicados, por exemplo), a ordem e os textos, e mostra o plano antes de criar. A apresentação nova não mexe nas que você já tem.
            No <strong className="text-slate-200">PowerPoint (.pptx)</strong> a IA pode reescrever os textos; no <strong className="text-slate-200">PDF</strong> cada página é uma imagem: a IA lê o conteúdo e só mantém, remove ou muda a ordem das páginas.</p>
        </div>
        <button type="button" onClick={fechar} disabled={etapa === "criando"} className="text-xs text-slate-400 hover:text-white cursor-pointer" data-juntar-fechar>✕</button>
      </div>

      {erros.length > 0 && <div className="p-3 rounded-xl border border-rose-900/60 bg-rose-950/40 text-rose-300 text-xs font-semibold space-y-1" data-juntar-erros>{erros.map((e, i) => <p key={i}>{e}</p>)}</div>}
      {trabalho && <div className="p-3 rounded-xl border border-indigo-900/60 bg-indigo-950/40 text-indigo-300 text-xs font-semibold" data-juntar-trabalho>{trabalho}</div>}

      {(etapa === "montar" || etapa === "analisando") && (
        <>
          <div className="space-y-3" data-juntar-fontes>
            {fontes.map((f, i) => (
              <div key={f.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2" data-juntar-fonte={f.nome}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-[11px] font-black flex items-center justify-center">{letraDaFonte(i)}</span>
                  <span className="text-xs font-bold text-white truncate flex-1 min-w-[160px]" title={f.nome}>{f.nome}</span>
                  <span className="text-[10px] text-slate-400">{f.formato === "pdf" ? "PDF" : "PowerPoint"} · {f.slides.length} slide(s)</span>
                  <button type="button" disabled={ocupado || i === 0} onClick={() => mover(f.id, -1)} title="Subir" className="text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer text-xs">↑</button>
                  <button type="button" disabled={ocupado || i === fontes.length - 1} onClick={() => mover(f.id, 1)} title="Descer" className="text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer text-xs">↓</button>
                  <button type="button" disabled={ocupado} onClick={() => removerFonte(f.id)} data-juntar-remover className="text-rose-400 hover:text-rose-300 disabled:opacity-30 cursor-pointer text-xs">Remover</button>
                </div>
                <div>
                  <label className={rotuloCls}>O que a IA deve fazer com esta apresentação ({letraDaFonte(i)})</label>
                  <textarea value={f.instrucao} disabled={ocupado} onChange={(e) => mudarFonte(f.id, { instrucao: e.target.value.slice(0, MAX_INSTRUCAO) })} rows={2} data-juntar-instrucao
                    placeholder={`Ex.: “Usar só os slides de TikTok e Shopee” · “Esta é a versão mais nova: manter ela e tirar da outra o que repetir” · “Não mexer em nada”`}
                    className={campo + " resize-y leading-relaxed"} />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={ocupado || fontes.length >= MAX_FONTES} onClick={() => entrada.current?.click()} data-juntar-adicionar className={botaoSecundario}>⬆ {fontes.length ? "Adicionar outra apresentação" : "Escolher apresentações (PDF / PPTX)"}</button>
              <input ref={entrada} type="file" accept=".pdf,.pptx" multiple className="hidden" data-juntar-arquivos
                onChange={(e) => { const arq = Array.from(e.target.files || []); e.target.value = ""; adicionar(arq); }} />
              <span className="text-[10px] text-slate-500">{fontes.length ? `${fontes.length} apresentação(ões), ${totalSlides} slide(s) no total.` : `Até ${MAX_FONTES} arquivos, ${MAX_SLIDES_TOTAL} slides no total.`} A ordem aqui (A, B, C…) é a ordem em que os slides entram quando você não disser outra.</span>
            </div>
          </div>

          <div>
            <label className={rotuloCls}>Instrução geral (para o conjunto)</label>
            <textarea value={instrucaoGeral} disabled={ocupado} onChange={(e) => setInstrucaoGeral(e.target.value.slice(0, MAX_INSTRUCAO_GERAL))} rows={4} data-juntar-geral
              placeholder={"Explique o que quer no resultado. Exemplos:\nJuntar tudo numa só apresentação para a reunião de dezembro, removendo os slides duplicados e ficando com a versão mais atualizada.\nPrimeiro o resumo geral da B, depois os canais da A; se algum número divergir, valem os da B e me avise."}
              className={campo + " resize-y leading-relaxed"} />
            <div className="flex flex-wrap gap-1.5 mt-2" data-juntar-sugestoes>
              {SUGESTOES.map((s) => (
                <button key={s} type="button" disabled={ocupado} onClick={() => setInstrucaoGeral((t) => (t.includes(s) ? t : (t.trim() ? t.trim() + "\n" : "") + s).slice(0, MAX_INSTRUCAO_GERAL))}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-slate-300 hover:text-white hover:border-violet-500 cursor-pointer disabled:opacity-40">＋ {s.replace(/\.$/, "")}</button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={analisar} disabled={ocupado || ocupadoGlobal || fontes.length === 0} data-juntar-analisar className={botaoPrimario}>{etapa === "analisando" ? "A IA está analisando…" : "🤖 Analisar com IA"}</button>
            {etapa === "analisando" && <span className="text-[11px] text-slate-400" data-juntar-analisando>A IA está lendo todos os slides e decidindo o que fica. Pode levar até um minuto.</span>}
          </div>
        </>
      )}

      {(etapa === "plano" || etapa === "criando") && plano && c && (
        <div className="space-y-4" data-juntar-plano>
          <div className="flex flex-wrap gap-2 text-[11px] font-bold" data-juntar-resumo>
            <span className="px-3 py-1.5 rounded-lg bg-violet-950/60 border border-violet-800/60 text-violet-200">{c.finais} slide(s) na apresentação final</span>
            <span className="px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-900/50 text-rose-300">{c.removidos} removido(s)</span>
            <span className="px-3 py-1.5 rounded-lg bg-amber-950/50 border border-amber-900/50 text-amber-300">{c.reescritos} com texto reescrito</span>
            <span className="px-3 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-900/50 text-emerald-300">{c.novos} novo(s)</span>
            {imagensVistas > 0 && <span className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400">a IA viu {imagensVistas} página(s) de PDF sem texto</span>}
          </div>

          {plano.observacoes.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-900/60 bg-amber-950/30 text-amber-200 text-xs space-y-1" data-juntar-observacoes>
              <p className="font-black uppercase text-[10px] tracking-wider">Observações da IA</p>
              {plano.observacoes.map((o, i) => <p key={i}>• {o}</p>)}
            </div>
          )}
          {plano.avisos.length > 0 && <div className="text-[11px] text-slate-400 space-y-0.5" data-juntar-avisos>{plano.avisos.map((a, i) => <p key={i}>• {a}</p>)}</div>}

          <div>
            <p className={rotuloCls}>Apresentação final, na ordem</p>
            <ol className="space-y-1.5" data-juntar-lista-final>
              {plano.slides.map((s, i) => {
                const r = rot(s.origem);
                const mudou = s.origem !== null && (s.titulo || s.subtitulo || (s.textos && s.textos.length));
                return (
                  <li key={i} data-juntar-slide={s.origem || "novo"} className="flex items-start gap-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                    <span className="text-slate-500 text-[11px] w-6 text-right pt-0.5">{i + 1}</span>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded mt-0.5 ${s.origem ? "bg-violet-900/60 text-violet-200" : "bg-emerald-900/60 text-emerald-200"}`}>{s.origem || "NOVO"}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-100 truncate" title={s.origem ? r?.titulo : s.novo?.titulo}>{s.origem ? (s.titulo ? `${s.titulo}` : r?.titulo) : s.novo?.titulo || "(sem título)"}
                        {mudou ? <span className="ml-2 text-[10px] font-bold text-amber-300">texto reescrito</span> : null}</p>
                      <p className="text-[10px] text-slate-500 truncate">{r ? `${r.arquivo} · slide ${r.n}` : "slide criado pela IA"}{s.motivo ? ` · ${s.motivo}` : ""}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {plano.removidos.length > 0 && (
            <div>
              <p className={rotuloCls}>Removidos pela IA</p>
              <ul className="space-y-1.5" data-juntar-removidos>
                {plano.removidos.map((r, i) => {
                  const x = rot(r.origem);
                  return (
                    <li key={i} data-juntar-removido={r.origem} className="flex items-start gap-3 bg-slate-950 border border-rose-900/40 rounded-lg px-3 py-2">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded bg-rose-900/60 text-rose-200 mt-0.5">{r.origem}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-slate-300 truncate">{x?.titulo}{r.duplicadoDe ? <span className="text-slate-500"> · duplicado de {r.duplicadoDe}</span> : null}</p>
                        <p className="text-[10px] text-slate-500">{x ? `${x.arquivo} · slide ${x.n} · ` : ""}{r.motivo}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px] max-w-md">
              <label className={rotuloCls}>Nome da apresentação final</label>
              <input type="text" value={nomeFinal} disabled={etapa === "criando"} onChange={(e) => setNomeFinal(e.target.value)} data-juntar-nome className={campo + " font-bold"} />
            </div>
            <button type="button" onClick={criar} disabled={etapa === "criando" || ocupadoGlobal} data-juntar-criar className={botaoPrimario}>✔ Criar apresentação</button>
            <button type="button" onClick={() => { setEtapa("montar"); setPlano(null); }} disabled={etapa === "criando"} data-juntar-voltar className={botaoSecundario}>Voltar e ajustar as instruções</button>
          </div>
        </div>
      )}
    </div>
  );
}
