"use client";
// Apresentação Time > "Criar apresentação com IA": sobe 2 ou mais apresentações (PDF/PPTX), a pessoa escreve o que quer de cada uma (e uma instrução geral)
// e a IA analisa o conteúdo de todos os slides. Dois modos:
//   CRIAR NOVA (padrão): estrutura e números vêm do banco do app (como em "Gerar apresentação do mês"); os textos (ações, estratégias, motivos, oportunidades)
//     são copiados das apresentações, sem duplicar e sem reescrever; os números das apresentações são conferidos com o banco (divergências listadas);
//     slides que o app não gera (Marketing, Cadastros...) são mantidos como vieram.
//   SÓ JUNTAR: a IA decide o que fica, o que sai (duplicados), a ordem e os textos, e junta os slides originais.
// Nos dois, a pessoa revisa o resultado da análise antes de qualquer coisa ser criada; a apresentação nova não mexe nas que já existem.
import React, { useRef, useState } from "react";
import { novoId, type Slide } from "../../lib/apresentacao";
import { lerPdfParaJuntar, lerPptx, mimeDaExtensao, montarSlidesDoPptx, type PaginaPdfLida, type SlideLido } from "../../lib/apresentacaoImport";
import { montarReuniaoMensal, rotuloDoMes } from "../../lib/apresentacaoMes";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import {
  CANAIS_POR_LOTE, juntarLotes, montarFinal, textosDoResultado, type ResultadoLote,
} from "../../lib/criarDasFontes";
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
type Modo = "criar" | "juntar";

interface Props {
  fechar: () => void;
  /** cria a apresentação vazia e devolve o id (null se não conseguiu) */
  criarVazia: (nome: string, mes: string) => Promise<number | null>;
  enviar: (idApresentacao: number, arquivo: Blob, nome: string, tipo?: string) => Promise<string>;
  descartar: (idApresentacao: number) => Promise<void>;
  /** grava os slides, abre a apresentação e mostra o aviso */
  concluir: (idApresentacao: number, slides: Slide[], linhas: string[]) => Promise<void>;
  confirmarDescarte: () => boolean;
  ocupadoGlobal: boolean;
  /** mês (AAAA-MM) sugerido para a apresentação */
  mesInicial: string;
  /** lê do banco as tabelas usadas nos cálculos do mês */
  carregarBanco: () => Promise<Record<string, any[]>>;
}

const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const rotuloCls = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
const botaoPrimario = "bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow";
const botaoSecundario = "bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer";

const SUGESTOES_JUNTAR = [
  "Remover slides duplicados (mesmo assunto e mesmos números), mantendo a versão mais completa.",
  "Manter a ordem original: uma apresentação depois da outra.",
  "Agrupar os slides por canal, com um slide separador para cada canal.",
  "Se os números forem diferentes entre as apresentações, me avisar nas observações.",
  "Reescrever os textos de forma mais objetiva, sem mudar nenhum número.",
];
const SUGESTOES_CRIAR = [
  "Os textos de ações e estratégias ficam como estão; só corrigir ortografia.",
  "Se um número da apresentação divergir do banco, usar o do banco e me avisar.",
  "Se a mesma informação estiver nas duas apresentações, manter só uma, a mais completa e atual.",
  "Manter como estão os slides de Marketing, Cadastros e Tendência da apresentação A.",
];

type Pedido = { tipo: "canais"; chaves: string[] } | { tipo: "geral" };
interface ContextoCriar { base: ReturnType<typeof montarReuniaoMensal>; fontesIA: FonteParaIA[]; instrucaoGeral: string; imagens: { ref: string; base64: string }[]; titulos: string[] }
const nomePedido = (p: Pedido) => (p.tipo === "geral" ? "parte geral (devoluções, próximos passos, slides a manter)" : `canal ${p.chaves.join(", ")}`);
const resumoErro = (m: string) => { const t = String(m || "").replace(/\s+/g, " "); return t.length > 220 ? t.slice(0, 220) + "…" : t; };

const pendente = (...partes: (string | number)[]) => `pendente:${partes.join(":")}`;
const ehPendente = (u: string) => u.startsWith("pendente:");
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function JuntarComIA({ fechar, criarVazia, enviar, descartar, concluir, confirmarDescarte, ocupadoGlobal, mesInicial, carregarBanco }: Props) {
  const [modo, setModo] = useState<Modo>("criar");
  const [mes, setMes] = useState(mesInicial);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [instrucaoGeral, setInstrucaoGeral] = useState("");
  const [nomeFinal, setNomeFinal] = useState("");
  const [etapa, setEtapa] = useState<"montar" | "analisando" | "plano" | "criando">("montar");
  const [trabalho, setTrabalho] = useState("");
  const [erros, setErros] = useState<string[]>([]);
  const [plano, setPlano] = useState<PlanoJuntar | null>(null);              // modo juntar
  const [achados, setAchados] = useState<ResultadoLote | null>(null);        // modo criar
  const [resumoCriar, setResumoCriar] = useState<{ canais: number; slides: number; avisos: string[] } | null>(null);
  const banco = useRef<Record<string, any[]> | null>(null);
  const ctxCriar = useRef<ContextoCriar | null>(null);                      // dados da última análise (para refazer só o que faltou)
  const [faltando, setFaltando] = useState<Pedido[]>([]);                    // partes que a IA não conseguiu (modo criar)
  const [motivosFalta, setMotivosFalta] = useState<string[]>([]);
  const [completando, setCompletando] = useState(false);
  const [rotulos, setRotulos] = useState<Map<string, RotuloRef>>(new Map());
  const [imagensVistas, setImagensVistas] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);

  const totalSlides = fontes.reduce((t, f) => t + f.slides.length, 0);
  const ocupado = etapa === "analisando" || etapa === "criando" || completando || !!trabalho;
  const sugestoes = modo === "criar" ? SUGESTOES_CRIAR : SUGESTOES_JUNTAR;
  // aviso de carregamento no canto da tela (barra, tempo e quanto falta)
  useTarefaDoEstado(trabalho || (etapa === "analisando" ? "A IA está lendo todos os slides e decidindo o que fica…" : ""), modo === "criar" ? "Criar apresentação com IA" : "Juntar apresentações", erros[0] || null);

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
          const paginas = await lerPdfParaJuntar(arq, (feitas, total) => setTrabalho(`Lendo “${arq.name}”, páginas (${feitas} de ${total} prontas)…`), MAX_IMAGENS_IA);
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

  /** Resumo das fontes para a IA + mapa de referências (A3, B7…) + miniaturas das páginas de PDF sem texto. */
  const prepararFontes = (limite?: number) => {
    const mapa = new Map<string, RotuloRef>();
    const imagens: { ref: string; base64: string }[] = [];
    const fontesIA: FonteParaIA[] = fontes.map((f, i) => ({
      letra: letraDaFonte(i), nome: f.nome, formato: f.formato, instrucao: f.instrucao,
      slides: f.slides.map((s, k) => {
        const ref = refDoSlide(i, k + 1), pg = f.paginas?.[k];
        const r = resumirSlide(s, ref, k + 1, { textoPdf: pg?.texto, ...(limite ? { limite } : {}) });
        if (pg?.mini && imagens.length < MAX_IMAGENS_IA) imagens.push({ ref, base64: pg.mini });
        mapa.set(ref, { fonte: i, k, arquivo: f.nome, n: k + 1, titulo: r.titulo || r.textos[0]?.texto.split("\n")[0].slice(0, 70) || (pg?.texto || "").slice(0, 70) || (f.formato === "pdf" ? `Página ${k + 1} (imagem)` : `Slide ${k + 1}`), editavel: f.formato === "pptx" });
        return r;
      }),
    }));
    return { mapa, imagens, fontesIA };
  };

  const validarEntrada = (): boolean => {
    setErros([]);
    if (!fontes.length) { setErros(["Suba pelo menos uma apresentação."]); return false; }
    if (totalSlides > MAX_SLIDES_TOTAL) { setErros([`São ${totalSlides} slides no total; o máximo por vez é ${MAX_SLIDES_TOTAL}. Tire uma apresentação ou divida em duas etapas.`]); return false; }
    if (!instrucaoGeral.trim() && fontes.every((f) => !f.instrucao.trim())) { setErros(["Explique o que a IA deve fazer: escreva uma instrução para cada apresentação ou a instrução geral."]); return false; }
    if (modo === "criar" && !/^\d{4}-\d{2}$/.test(mes)) { setErros(["Escolha o mês da apresentação."]); return false; }
    return true;
  };

  /** Chama a rota (com novas tentativas se falhar) e devolve o JSON. Erro que repetir não resolve (pedido inválido, sem chave) vem com `definitivo`. */
  const chamar = async (url: string, corpo: unknown, tentativas = 2): Promise<any> => {
    let ultimo = "";
    for (let t = 0; t < tentativas; t++) {
      try {
        const resp = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
        const j = await resp.json().catch(() => ({}));
        if (resp.ok) return j;
        ultimo = j?.erro || `erro ${resp.status}`;
        if (resp.status === 400 || resp.status === 403 || resp.status === 503) throw Object.assign(new Error(ultimo), { definitivo: true });   // repetir não adianta
      } catch (e: any) { if (e?.definitivo) throw e; ultimo = e?.message || String(e); }
      if (t < tentativas - 1) await espera(800);
    }
    throw new Error(ultimo);
  };

  // ------------------------------------------------------------ pedir a análise à IA
  const analisarJuntar = async () => {
    const { mapa, imagens, fontesIA } = prepararFontes();
    const j = await chamar("/api/apresentacao-juntar", { fontes: fontesIA, instrucaoGeral, imagens });
    const p = j.plano as PlanoJuntar;
    setPlano(p); setAchados(null); setRotulos(mapa); setImagensVistas(Number(j.imagensVistas) || 0);
    setNomeFinal((n) => n.trim() || p.titulo || "Apresentação unificada");
  };

  /**
   * Roda as partes do modo criar sem deixar uma falha derrubar tudo: cada parte tenta; se um lote de canais falhar (tempo esgotado ou resposta fora do
   * formato) ele é dividido em um canal por chamada (resposta menor, mais rápida), cada uma com nova tentativa. O que mesmo assim não vier é devolvido
   * em `faltou`, com o motivo, e o resto do trabalho segue: a pessoa pode refazer só aquilo depois.
   */
  const rodarPartes = async (ctx: ContextoCriar, pedidos: Pedido[], rotuloEtapa: string) => {
    const lotes: ResultadoLote[] = [];
    const faltou: Pedido[] = [];
    const motivos: string[] = [];
    let unidades = 0; const totalUnidades = pedidos.reduce((t, p) => t + (p.tipo === "geral" ? 1 : p.chaves.length), 0);
    let abortou = false;
    const progresso = () => setTrabalho(`${rotuloEtapa} (${unidades} de ${totalUnidades} prontas)…`);
    const pedir = async (p: Pedido, tentativas: number): Promise<ResultadoLote> => {
      const corpo = p.tipo === "geral"
        ? { tipo: "geral", titulosGerados: ctx.titulos, imagens: ctx.imagens }
        : { tipo: "canais", chaves: p.chaves };
      const j = await chamar("/api/apresentacao-criar", { ...corpo, fatos: ctx.base.fatos, fontes: ctx.fontesIA, instrucaoGeral: ctx.instrucaoGeral }, tentativas);
      return j.resultado as ResultadoLote;
    };
    const rodar = async (p: Pedido) => {
      if (abortou) return;
      const unidade = p.tipo === "geral" ? 1 : p.chaves.length;
      try {
        // lote com mais de um canal: uma tentativa só; se falhar, divide. Canal sozinho e parte geral: duas tentativas.
        lotes.push(await pedir(p, p.tipo === "canais" && p.chaves.length > 1 ? 1 : 2));
        unidades += unidade; progresso();
      } catch (e: any) {
        if (e?.definitivo) { abortou = true; motivos.push(e.message); faltou.push(p); return; }
        if (p.tipo === "canais" && p.chaves.length > 1) {
          for (const k of p.chaves) await rodar({ tipo: "canais", chaves: [k] });
          return;
        }
        faltou.push(p); motivos.push(`${nomePedido(p)}: ${resumoErro(e?.message || String(e))}`);
        unidades += unidade; progresso();
      }
    };
    progresso();
    let proximo = 0;
    await Promise.all(Array.from({ length: Math.min(3, pedidos.length) }, async () => { while (proximo < pedidos.length) { const i = proximo++; await rodar(pedidos[i]); } }));
    return { lotes, faltou, motivos, definitivo: abortou };
  };

  const pedidosDoCriar = (ctx: ContextoCriar): Pedido[] => {
    const chaves = ctx.base.fatos.canais.map((c) => c.chave);
    const lotes: Pedido[] = [];
    for (let i = 0; i < chaves.length; i += CANAIS_POR_LOTE) lotes.push({ tipo: "canais", chaves: chaves.slice(i, i + CANAIS_POR_LOTE) });
    return [...lotes, { tipo: "geral" }];
  };

  const analisarCriar = async () => {
    setTrabalho("Lendo os números do banco do aplicativo…");
    const db = await carregarBanco();
    banco.current = db;
    await espera(30);
    const base = montarReuniaoMensal(db, mes);
    if (!base.fatos.canais.length) throw new Error(`Não há vendas de canais digitais em ${rotuloDoMes(mes)} no banco. Escolha outro mês ou confira os uploads de vendas.`);
    const { mapa, imagens, fontesIA } = prepararFontes(3500);
    const ctx: ContextoCriar = { base, fontesIA, instrucaoGeral, imagens, titulos: base.slides.map((s) => s.titulo) };
    ctxCriar.current = ctx;
    const { lotes, faltou, motivos, definitivo } = await rodarPartes(ctx, pedidosDoCriar(ctx), "A IA está lendo as apresentações e comparando com o banco");
    if (definitivo || !lotes.length) throw new Error("A IA não conseguiu terminar: " + Array.from(new Set(motivos)).join(" | ") + ". Tente de novo.");
    const r = juntarLotes(lotes);
    setAchados(r); setPlano(null); setRotulos(mapa);
    setFaltando(faltou); setMotivosFalta(motivos);
    setResumoCriar({ canais: Object.keys(r.canais).length, slides: base.slides.length, avisos: base.avisos });
    setNomeFinal((n) => n.trim() || `Reunião mensal – ${rotuloDoMes(mes)}`);
  };

  /** Refaz só as partes que a IA não conseguiu e junta com o que já veio. */
  const completarCriar = async () => {
    const ctx = ctxCriar.current;
    if (!ctx || !achados || !faltando.length) return;
    setCompletando(true); setErros([]);
    try {
      const { lotes, faltou, motivos, definitivo } = await rodarPartes(ctx, faltando, "A IA está refazendo só o que faltou");
      if (lotes.length) {
        const r = juntarLotes([achados, ...lotes]);
        setAchados(r);
        setResumoCriar((x) => (x ? { ...x, canais: Object.keys(r.canais).length } : x));
      }
      setFaltando(faltou); setMotivosFalta(motivos);
      if (definitivo) setErros(["A IA não conseguiu: " + Array.from(new Set(motivos)).join(" | ")]);
    } finally { setCompletando(false); setTrabalho(""); }
  };

  const analisar = async () => {
    if (!validarEntrada()) return;
    setEtapa("analisando");
    try {
      if (modo === "criar") await analisarCriar(); else await analisarJuntar();
      setEtapa("plano");
    } catch (e: any) {
      setErros(["A IA não conseguiu: " + (e?.message || String(e))]);
      setEtapa("montar");
    }
    setTrabalho("");
  };

  // ------------------------------------------------------------ criar a apresentação aprovada
  /** Envia as imagens de um slide de origem e devolve o slide com as URLs finais. */
  const subirOrigem = async (id: number, ref: string): Promise<Slide | null> => {
    const r = rotulos.get(ref); if (!r) return null;
    const f = fontes[r.fonte], base = f.slides[r.k];
    if (f.formato === "pdf") {
      const pg = f.paginas![r.k];
      return { ...base, imagem: await enviar(id, pg.blob, `pagina-${pg.n}.jpg`, "image/jpeg") };
    }
    const urls: string[] = [];
    for (const im of f.lidos![r.k].imagens) urls.push(await enviar(id, new Blob([im.dados as BlobPart], { type: mimeDaExtensao(im.ext) }), `imagem.${im.ext}`, mimeDaExtensao(im.ext)));
    return { ...base, blocos: base.blocos.map((b) => (b.tipo === "imagens" ? { ...b, urls: b.urls.map((u) => (ehPendente(u) ? urls[Number(u.split(":")[3])] || "" : u)).filter(Boolean) } : b)) };
  };

  const criar = async () => {
    if ((!plano && !achados) || !confirmarDescarte()) return;
    setEtapa("criando"); setErros([]);
    let id: number | null = null;
    try {
      setTrabalho("Criando a apresentação…");
      id = await criarVazia(nomeFinal.trim() || "Apresentação unificada", mes);
      if (id === null) throw new Error("não consegui criar a apresentação");
      const origens = new Map<string, Slide>();
      const mantidos = achados ? achados.manter.map((m) => m.origem) : Array.from(new Set((plano?.slides || []).filter((s) => s.origem).map((s) => s.origem as string)));
      let n = 0;
      for (const ref of mantidos) {
        setTrabalho(`Enviando imagens dos slides que ficaram (${++n} de ${mantidos.length})…`);
        const s = await subirOrigem(id, ref); if (s) origens.set(ref, s);
      }
      if (achados) {
        setTrabalho("Montando os slides com os números do banco…");
        await espera(30);
        const gerada = montarReuniaoMensal(banco.current || {}, mes, undefined, textosDoResultado(achados));
        const { slides, avisos } = montarFinal(gerada.slides, achados, origens);
        if (!slides.length) throw new Error("a apresentação ficou sem slides");
        await concluir(id, slides, [
          `Apresentação de ${gerada.mesRotulo} criada com ${slides.length} slide(s) (${gerada.canais} canais): números do banco, textos das ${fontes.length} apresentação(ões) enviada(s).`,
          `${achados.divergencias.length} número(s) das apresentações divergiam do banco (o slide usa o do banco) · ${achados.duplicados.length} duplicação(ões) removida(s) · ${achados.manter.length} slide(s) mantido(s) como vieram.`,
          ...achados.observacoes.map((o) => "Observação da IA: " + o), ...gerada.avisos, ...avisos,
          "Tudo continua editável: confira os slides e salve. Textos em vermelho são para você escrever.",
        ]);
      } else if (plano) {
        const { slides, avisos } = aplicarPlano(plano, origens);
        if (!slides.length) throw new Error("o plano não ficou com nenhum slide");
        const c = contarPlano(plano);
        await concluir(id, slides, [
          `Apresentação criada com ${slides.length} slide(s) a partir de ${fontes.length} arquivo(s): ${c.removidos} removido(s), ${c.reescritos} com texto reescrito pela IA, ${c.novos} novo(s).`,
          ...plano.observacoes.map((o) => "Observação da IA: " + o), ...plano.avisos, ...avisos,
          "Tudo continua editável: confira os slides e salve.",
        ]);
      }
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
  const titulo = (ref: string) => { const r = rotulos.get(ref); return r ? `${ref} · ${r.arquivo}, slide ${r.n}${r.titulo ? ` (${r.titulo.slice(0, 60)})` : ""}` : ref; };

  return (
    <div className="bg-slate-900 border border-violet-900/60 rounded-2xl p-4 space-y-4" data-painel-juntar>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-black text-white">🤖 Criar apresentação com IA a partir de várias</h2>
          <p className="text-[11px] text-slate-400 max-w-3xl">Suba duas ou mais apresentações e explique o que quer de cada uma. A IA lê todos os slides e mostra o resultado da análise antes de criar. A apresentação nova não mexe nas que você já tem.</p>
        </div>
        <button type="button" onClick={fechar} disabled={etapa === "criando"} className="text-xs text-slate-400 hover:text-white cursor-pointer" data-juntar-fechar>✕</button>
      </div>

      {(etapa === "montar" || etapa === "analisando") && (
        <div className="flex flex-wrap gap-2" data-juntar-modos>
          <button type="button" disabled={ocupado} onClick={() => setModo("criar")} data-modo-criar className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border ${modo === "criar" ? "bg-violet-600 border-violet-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>✨ Criar nova com os dados do banco (recomendado)</button>
          <button type="button" disabled={ocupado} onClick={() => setModo("juntar")} data-modo-juntar className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border ${modo === "juntar" ? "bg-violet-600 border-violet-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>🧩 Só juntar os slides como estão</button>
        </div>
      )}
      {(etapa === "montar" || etapa === "analisando") && (
        <p className="text-[11px] text-slate-400 max-w-4xl" data-juntar-explica>
          {modo === "criar"
            ? <>A apresentação nova segue a estrutura da reunião mensal (budget, resultado, todos os canais, 3 slides por canal, devoluções…). <strong className="text-slate-200">Os números vêm do banco do aplicativo</strong>, então saem corretos. Os <strong className="text-slate-200">textos de ações e estratégias vêm das suas apresentações</strong>, sem reescrever (só ortografia) e sem repetir o que estiver nas duas. A IA confere os números das apresentações com o banco e lista o que divergia. Slides que o app não gera (Marketing, Cadastros, Tendência…) são mantidos como vieram. O que não couber num campo vai para um slide “Para revisar”, nada se perde.</>
            : <>A IA decide o que fica, o que sai (duplicados, por exemplo), a ordem e os textos, e junta os slides originais. No <strong className="text-slate-200">PowerPoint (.pptx)</strong> ela pode reescrever os textos; no <strong className="text-slate-200">PDF</strong> cada página é uma imagem: ela lê o conteúdo e só mantém, remove ou muda a ordem das páginas. Não busca dados no banco.</>}
        </p>
      )}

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
                    placeholder={modo === "criar"
                      ? `Ex.: “Este é o modelo: siga a estrutura” · “Aqui estão as ações e estratégias já preenchidas: não mexer, só ortografia” · “Esta é a versão mais nova”`
                      : `Ex.: “Usar só os slides de TikTok e Shopee” · “Esta é a versão mais nova: manter ela e tirar da outra o que repetir” · “Não mexer em nada”`}
                    className={campo + " resize-y leading-relaxed"} />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={ocupado || fontes.length >= MAX_FONTES} onClick={() => entrada.current?.click()} data-juntar-adicionar className={botaoSecundario}>⬆ {fontes.length ? "Adicionar outra apresentação" : "Escolher apresentações (PDF / PPTX)"}</button>
              <input ref={entrada} type="file" accept=".pdf,.pptx" multiple className="hidden" data-juntar-arquivos
                onChange={(e) => { const arq = Array.from(e.target.files || []); e.target.value = ""; adicionar(arq); }} />
              <span className="text-[10px] text-slate-500">{fontes.length ? `${fontes.length} apresentação(ões), ${totalSlides} slide(s) no total.` : `Até ${MAX_FONTES} arquivos, ${MAX_SLIDES_TOTAL} slides no total.`} A ordem aqui (A, B, C…) vale quando você não disser outra.</span>
            </div>
          </div>

          {modo === "criar" && (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={rotuloCls}>Mês da apresentação (números do banco)</label>
                <input type="month" value={mes} disabled={ocupado} onChange={(e) => setMes(e.target.value)} data-juntar-mes className={campo + " !w-auto font-bold"} />
              </div>
              <p className="text-[10px] text-slate-500 flex-1 min-w-[240px]">Faturamento, margem, Ads, metas e budget desse mês vêm do banco e substituem os números das apresentações.</p>
            </div>
          )}

          <div>
            <label className={rotuloCls}>Instrução geral (para o conjunto)</label>
            <textarea value={instrucaoGeral} disabled={ocupado} onChange={(e) => setInstrucaoGeral(e.target.value.slice(0, MAX_INSTRUCAO_GERAL))} rows={4} data-juntar-geral
              placeholder={modo === "criar"
                ? "Explique o que quer no resultado. Exemplo:\nCriar a apresentação do mês seguindo o modelo (B), com as ações e estratégias já preenchidas (A). Conferir os números com o banco e corrigir o que estiver errado; se a mesma informação aparecer nas duas, manter só uma vez."
                : "Explique o que quer no resultado. Exemplos:\nJuntar tudo numa só apresentação para a reunião de dezembro, removendo os slides duplicados e ficando com a versão mais atualizada.\nPrimeiro o resumo geral da B, depois os canais da A; se algum número divergir, valem os da B e me avise."}
              className={campo + " resize-y leading-relaxed"} />
            <div className="flex flex-wrap gap-1.5 mt-2" data-juntar-sugestoes>
              {sugestoes.map((s) => (
                <button key={s} type="button" disabled={ocupado} onClick={() => setInstrucaoGeral((t) => (t.includes(s) ? t : (t.trim() ? t.trim() + "\n" : "") + s).slice(0, MAX_INSTRUCAO_GERAL))}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-slate-300 hover:text-white hover:border-violet-500 cursor-pointer disabled:opacity-40">＋ {s.replace(/\.$/, "")}</button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={analisar} disabled={ocupado || ocupadoGlobal || fontes.length === 0} data-juntar-analisar className={botaoPrimario}>{etapa === "analisando" ? "A IA está analisando…" : "🤖 Analisar com IA"}</button>
            {etapa === "analisando" && <span className="text-[11px] text-slate-400" data-juntar-analisando>{modo === "criar" ? "A IA trabalha por partes (canais em lotes), então pode levar alguns minutos." : "A IA está lendo todos os slides e decidindo o que fica. Pode levar até um minuto."}</span>}
          </div>
        </>
      )}

      {/* ---------------- resultado: modo CRIAR ---------------- */}
      {(etapa === "plano" || etapa === "criando") && achados && resumoCriar && (
        <div className="space-y-4" data-criar-plano>
          <div className="flex flex-wrap gap-2 text-[11px] font-bold" data-criar-resumo>
            <span className="px-3 py-1.5 rounded-lg bg-violet-950/60 border border-violet-800/60 text-violet-200">{rotuloDoMes(mes)} · {resumoCriar.canais} canal(is) com texto das apresentações</span>
            <span className="px-3 py-1.5 rounded-lg bg-amber-950/50 border border-amber-900/50 text-amber-300">{achados.divergencias.length} divergência(s) com o banco</span>
            <span className="px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-900/50 text-rose-300">{achados.duplicados.length} duplicação(ões) removida(s)</span>
            <span className="px-3 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-900/50 text-emerald-300">{achados.manter.length} slide(s) mantido(s) como vieram</span>
            <span className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">{achados.naoEncaixou.length} texto(s) para revisar</span>
          </div>

          {faltando.length > 0 && (
            <div className="p-3 rounded-xl border border-rose-900/60 bg-rose-950/30 text-rose-200 text-xs space-y-2" data-criar-faltou>
              <p className="font-black uppercase text-[10px] tracking-wider">A IA não conseguiu uma parte do trabalho</p>
              <p>Faltou o texto de: <strong>{faltando.map((p) => (p.tipo === "geral" ? "parte geral (devoluções, próximos passos, slides a manter)" : p.chaves.join(", "))).join("; ")}</strong>. Você pode criar a apresentação assim mesmo (esses campos ficam em vermelho para escrever) ou pedir de novo só essa parte, sem refazer o resto.</p>
              {motivosFalta.length > 0 && <details className="text-[11px] text-rose-300/80"><summary className="cursor-pointer">Motivo</summary>{motivosFalta.map((m, i) => <p key={i} className="mt-1">• {m}</p>)}</details>}
              <button type="button" onClick={completarCriar} disabled={ocupado || ocupadoGlobal} data-criar-refazer className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-700 hover:bg-rose-600 text-white disabled:opacity-40 cursor-pointer">{completando ? "Refazendo…" : "Tentar de novo só o que faltou"}</button>
            </div>
          )}

          {achados.observacoes.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-900/60 bg-amber-950/30 text-amber-200 text-xs space-y-1" data-criar-observacoes>
              <p className="font-black uppercase text-[10px] tracking-wider">Observações da IA</p>
              {achados.observacoes.map((o, i) => <p key={i}>• {o}</p>)}
            </div>
          )}
          {resumoCriar.avisos.length > 0 && <div className="text-[11px] text-slate-400 space-y-0.5">{resumoCriar.avisos.map((a, i) => <p key={i}>• {a}</p>)}</div>}

          <div data-criar-divergencias>
            <p className={rotuloCls}>Números das apresentações que não batem com o banco (o slide novo usa o do banco)</p>
            {achados.divergencias.length === 0 ? <p className="text-[11px] text-slate-400">Nenhuma divergência encontrada.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-[11px] text-slate-200 border-collapse">
                <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3">Onde</th><th className="py-1 pr-3">Item</th><th className="py-1 pr-3">Na apresentação</th><th className="py-1 pr-3">No banco (usado)</th><th className="py-1">Fonte</th></tr></thead>
                <tbody>{achados.divergencias.map((d, i) => (
                  <tr key={i} className="border-t border-slate-800 align-top"><td className="py-1.5 pr-3">{d.onde}</td><td className="py-1.5 pr-3">{d.item}</td><td className="py-1.5 pr-3 text-rose-300">{d.naFonte}</td><td className="py-1.5 pr-3 text-emerald-300">{d.noBanco}</td><td className="py-1.5 text-slate-400">{d.fonte ? titulo(d.fonte) : ""}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </div>

          {achados.duplicados.length > 0 && (
            <div data-criar-duplicados>
              <p className={rotuloCls}>Duplicações removidas</p>
              <ul className="space-y-1">{achados.duplicados.map((d, i) => <li key={i} className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">{d}</li>)}</ul>
            </div>
          )}

          {achados.manter.length > 0 && (
            <div data-criar-manter>
              <p className={rotuloCls}>Slides das apresentações mantidos como vieram</p>
              <ul className="space-y-1.5">{achados.manter.map((m, i) => (
                <li key={i} className="text-[11px] bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5" data-manter={m.origem}>
                  <span className="font-bold text-violet-200">{titulo(m.origem)}</span>
                  <span className="text-slate-400"> → {m.substitui ? `no lugar de “${m.substitui}”` : m.depoisDe ? `depois de “${m.depoisDe}”` : "no fim"}{m.motivo ? ` · ${m.motivo}` : ""}</span>
                </li>
              ))}</ul>
            </div>
          )}

          <div data-criar-canais>
            <p className={rotuloCls}>Textos que vão para os slides de cada canal</p>
            <div className="space-y-1.5">{Object.entries(achados.canais).map(([k, t]) => (
              <details key={k} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2" data-canal-texto={k}>
                <summary className="text-xs font-bold text-white cursor-pointer">{k} <span className="text-slate-500 font-normal">· {t.estrategias.length} estratégia(s), {t.oportunidades.length} oportunidade(s){t.maiorEfeito ? ", maior efeito" : ""}{t.produto ? ", produto campeão" : ""}</span></summary>
                <div className="mt-2 space-y-1 text-[11px] text-slate-300">
                  {t.estrategias.map((e, i) => <p key={i}>{i + 1}. {e.titulo}{e.resultado ? <span className="text-slate-500"> — {e.resultado}</span> : null}</p>)}
                  {t.maiorEfeito && <p><span className="text-slate-500">Maior efeito:</span> {t.maiorEfeito.titulo} {t.maiorEfeito.destaque} {t.maiorEfeito.explicacao}</p>}
                  {t.produto && <p><span className="text-slate-500">Produto campeão:</span> {t.produto.tags.join(" ")} {t.produto.motivo}</p>}
                  {t.oportunidades.map((o, i) => <p key={i}><span className="text-slate-500">Oportunidade:</span> {o}</p>)}
                  {!t.estrategias.length && !t.maiorEfeito && !t.produto && !t.oportunidades.length && <p className="text-slate-500">As apresentações não trazem texto para este canal: o slide fica com o espaço em vermelho para escrever.</p>}
                </div>
              </details>
            ))}</div>
          </div>

          {(achados.devolucoes.length > 0 || achados.proximosPassos.length > 0) && (
            <div className="text-[11px] text-slate-300 space-y-1" data-criar-gerais>
              {achados.devolucoes.length > 0 && <p><span className="text-slate-500">Devoluções:</span> {achados.devolucoes.join(" · ")}</p>}
              {achados.proximosPassos.length > 0 && <p><span className="text-slate-500">Próximos passos:</span> {achados.proximosPassos.join(" · ")}</p>}
            </div>
          )}

          {achados.naoEncaixou.length > 0 && (
            <div data-criar-nao-encaixou>
              <p className={rotuloCls}>Não couberam nos campos (vão para um slide “Para revisar” no fim)</p>
              <ul className="space-y-1">{achados.naoEncaixou.map((n, i) => <li key={i} className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">{n.texto}<span className="text-slate-500"> · {[n.canal, n.fonte && titulo(n.fonte)].filter(Boolean).join(" · ")}</span></li>)}</ul>
            </div>
          )}
        </div>
      )}

      {/* ---------------- resultado: modo JUNTAR ---------------- */}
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
        </div>
      )}

      {(etapa === "plano" || etapa === "criando") && (plano || achados) && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px] max-w-md">
            <label className={rotuloCls}>Nome da apresentação final</label>
            <input type="text" value={nomeFinal} disabled={etapa === "criando"} onChange={(e) => setNomeFinal(e.target.value)} data-juntar-nome className={campo + " font-bold"} />
          </div>
          <button type="button" onClick={criar} disabled={etapa === "criando" || completando || ocupadoGlobal} data-juntar-criar className={botaoPrimario}>✔ Criar apresentação</button>
          <button type="button" onClick={() => { setEtapa("montar"); setPlano(null); setAchados(null); setFaltando([]); setMotivosFalta([]); }} disabled={etapa === "criando"} data-juntar-voltar className={botaoSecundario}>Voltar e ajustar as instruções</button>
        </div>
      )}
    </div>
  );
}
