"use client";
// Ferramentas > Apresentação Time: apresentações em slides (estilo PowerPoint) para a reunião do time.
//  - Apresentar: passa os slides em tela cheia com as setas do teclado
//  - Editar: cria/edita slides e importa PDF (fiel) ou PPTX (leitura aproximada)
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import Navbar from "../components/Navbar";
import { SlideFit, type EdicaoSlide } from "../components/SlideCanvas";
import {
  FONTES, LAYOUTS, duplicarSlide, modeloReuniaoMensal, normalizarSlides, novoBloco, novoId, novoSlide, posPadrao,
  type Bloco, type Estilo, type FormatoGrafico, type LayoutSlide, type Slide,
} from "../../lib/apresentacao";
import { montarReuniaoMensal, rotuloDoMes } from "../../lib/apresentacaoMes";
import { TABELAS_RESUMO } from "../../lib/resumoCanais";
import { lerPptx, mimeDaExtensao, montarSlidesDoPptx, pdfParaUrls, slidesDeImagens } from "../../lib/apresentacaoImport";
import { FINALIDADES_PADRAO, filtrarBiblioteca, finalidadeDe, mesValido, tituloUnico, type ItemBiblioteca } from "../../lib/apresentacaoBiblioteca";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import JuntarComIA from "./JuntarComIA";
import AcrescentarComIA from "./AcrescentarComIA";
import { baixarPdf, baixarPptx } from "./exportar";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import type { ResultadoAcrescimo } from "../../lib/acrescentarApresentacao";

const CHAVE_ATUAL = "bestfit_apresentacao_atual";
const BUCKET = "anexos";

type Resumo = ItemBiblioteca;
type Meta = { mes: string; finalidade: string };

async function buscarTudo(tabela: string, colunas = "*"): Promise<any[]> {
  const todas: any[] = [];
  const passo = 1000;
  for (let de = 0; ; de += passo) {
    const { data, error } = await supabase.from(tabela).select(colunas).range(de, de + passo - 1);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    if (!data) break;
    todas.push(...data);
    if (data.length < passo) break;
  }
  return todas;
}
const mesAnteriorIso = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
type Aviso = { tipo: "ok" | "erro" | "info"; linhas: string[] } | null;

export default function ApresentacaoTimePage() {
  const router = useRouter();
  const [subAba, setSubAba] = useState<"apresentar" | "editar">("apresentar");
  const [lista, setLista] = useState<Resumo[]>([]);
  const listaRef = useRef<Resumo[]>([]);
  const [mesAtual, setMesAtual] = useState("");
  const [finalidadeAtual, setFinalidadeAtual] = useState("");
  const [painelBiblioteca, setPainelBiblioteca] = useState(false);
  const [fMes, setFMes] = useState("");
  const [fFinalidade, setFFinalidade] = useState("");
  const [fBusca, setFBusca] = useState("");
  const pgBib = usePaginacao("apresentacoes_biblioteca", 10);
  const [finalidadeGerar, setFinalidadeGerar] = useState("Reunião mensal");
  const [mesNova, setMesNova] = useState("");
  const [finalidadeNova, setFinalidadeNova] = useState("Reunião mensal");
  const [carregando, setCarregando] = useState(true);
  const [atualId, setAtualId] = useState<number | null>(null);
  const [titulo, setTitulo] = useState("");
  const [slides, setSlides] = useState<Slide[]>([]);
  const [alterado, setAlterado] = useState(false);
  const [idxEdit, setIdxEdit] = useState(0);
  const [selId, setSelId] = useState<string | null>(null);
  const [idxPres, setIdxPres] = useState(0);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  // aviso de carregamento no canto da tela (barra, tempo e quanto falta) para tudo o que demora aqui: criar, importar, gerar, enviar imagens
  useTarefaDoEstado(ocupado, "Apresentação Time", aviso?.tipo === "erro" ? aviso.linhas[0] : null);
  const [painelNova, setPainelNova] = useState(false);
  const [nomeNova, setNomeNova] = useState("");
  const [painelMes, setPainelMes] = useState(false);
  const [painelJuntar, setPainelJuntar] = useState(false);
  const [painelAcrescentar, setPainelAcrescentar] = useState(false);
  const [desfazerAcr, setDesfazerAcr] = useState<{ antes: Slide[]; alteradoAntes: boolean; depois: Slide[]; salvou: boolean } | null>(null);
  const [mesGerar, setMesGerar] = useState(mesAnteriorIso);
  const [descritivo, setDescritivo] = useState("");
  const [emTela, setEmTela] = useState(false);
  const palcoRef = useRef<HTMLDivElement>(null);
  const pseudoTelaRef = useRef(false);

  // ------------------------------------------------------------ dados
  const carregarLista = useCallback(async (): Promise<Resumo[]> => {
    const { data, error } = await supabase.from("apresentacoes").select("id, titulo, mes, finalidade, updated_at").order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    const l: Resumo[] = (data || []).map((r: any) => ({ id: r.id, titulo: r.titulo, mes: r.mes ?? null, finalidade: r.finalidade ?? null, updated_at: r.updated_at ?? null }));
    listaRef.current = l;
    setLista(l);
    return l;
  }, []);

  const abrir = useCallback(async (id: number) => {
    const { data, error } = await supabase.from("apresentacoes").select("id, titulo, slides, mes, finalidade").eq("id", id).maybeSingle();
    if (error || !data) { setAviso({ tipo: "erro", linhas: ["Não consegui abrir a apresentação" + (error ? ": " + error.message : ".")] }); return; }
    setAtualId(data.id); setTitulo(data.titulo); setSlides(normalizarSlides(data.slides));
    setMesAtual(data.mes || ""); setFinalidadeAtual(data.finalidade || "");
    setIdxEdit(0); setIdxPres(0); setAlterado(false); setDesfazerAcr(null);
    try { localStorage.setItem(CHAVE_ATUAL, String(id)); } catch { /* sem localStorage: só não lembra */ }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("usuario_logado")) { router.push("/login"); return; }
    (async () => {
      try {
        const l = await carregarLista();
        let alvo: number | null = null;
        try { const salvo = Number(localStorage.getItem(CHAVE_ATUAL)); if (salvo && l.some((x) => x.id === salvo)) alvo = salvo; } catch { /* ignora */ }
        if (alvo === null && l.length) alvo = l[0].id;
        if (alvo !== null) await abrir(alvo);
      } catch (e: any) { setAviso({ tipo: "erro", linhas: ["Não consegui carregar as apresentações: " + (e?.message || e)] }); }
      setCarregando(false);
    })();
  }, [router, carregarLista, abrir]);

  useEffect(() => {
    if (!alterado) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [alterado]);

  const confirmarDescarte = () => !alterado || confirm("Há alterações não salvas nesta apresentação. Descartar e continuar?");

  const trocarApresentacao = async (id: number) => {
    if (id === atualId || !confirmarDescarte()) return;
    setAviso(null);
    await abrir(id);
  };

  const salvar = async () => {
    if (atualId === null) return;
    setOcupado("Salvando…");
    const { error } = await supabase.from("apresentacoes").update({ titulo: titulo.trim() || "Sem título", slides, mes: mesValido(mesAtual) ? mesAtual : null, finalidade: finalidadeAtual.trim() || null, updated_at: new Date().toISOString() }).eq("id", atualId);
    setOcupado(null);
    if (error) return setAviso({ tipo: "erro", linhas: ["Não consegui salvar: " + error.message] });
    setAlterado(false);
    setAviso({ tipo: "ok", linhas: ["Apresentação salva."] });
    carregarLista().catch(() => {});
  };

  /** "Acrescentar com IA": coloca os slides já somados no editor (e grava, se pedido). Guarda o estado anterior para desfazer. */
  const aplicarAcrescimo = async (r: ResultadoAcrescimo, linhas: string[], salvarJa: boolean) => {
    if (atualId === null) throw new Error("nenhuma apresentação aberta");
    if (salvarJa) {
      const { error } = await supabase.from("apresentacoes").update({ titulo: titulo.trim() || "Sem título", slides: r.slides, updated_at: new Date().toISOString() }).eq("id", atualId);
      if (error) throw new Error("não consegui salvar: " + error.message);
      carregarLista().catch(() => {});
    }
    setDesfazerAcr({ antes: slides, alteradoAntes: alterado, depois: r.slides, salvou: salvarJa });
    setSlides(r.slides); setAlterado(!salvarJa); setIdxEdit(r.primeiro); setSubAba("editar");
    setAviso({ tipo: "ok", linhas });
  };
  const desfazerAcrescimo = () => {
    if (!desfazerAcr || slides !== desfazerAcr.depois) return;
    setSlides(desfazerAcr.antes); setAlterado(desfazerAcr.salvou || desfazerAcr.alteradoAntes); setIdxEdit(0);
    setAviso({ tipo: "ok", linhas: [desfazerAcr.salvou ? "Acréscimo desfeito na tela. Como ele já tinha sido salvo, clique em Salvar para desfazer também no banco." : "Acréscimo desfeito."] });
    setDesfazerAcr(null);
  };

  /** Cria SEMPRE um registro novo (nunca substitui outro), marcado com mês e finalidade; nome repetido ganha "(2)", "(3)"… */
  const criar = async (nome: string, conteudo: Slide[], meta?: Partial<Meta>): Promise<number | null> => {
    const mes = mesValido(meta?.mes) ? meta!.mes! : (mesValido(mesGerar) ? mesGerar : null);
    const finalidade = (meta?.finalidade ?? "").trim() || "Outra";
    const titulo = tituloUnico(nome, listaRef.current.map((x) => x.titulo));
    const { data, error } = await supabase.from("apresentacoes").insert({ titulo, slides: conteudo, mes, finalidade }).select("id").single();
    if (error || !data) { setAviso({ tipo: "erro", linhas: ["Não consegui criar a apresentação" + (error ? ": " + error.message : ".")] }); return null; }
    await carregarLista();
    return data.id as number;
  };

  const criarNova = async (comModelo: boolean) => {
    if (!confirmarDescarte()) return;
    setOcupado("Criando…");
    const id = await criar(nomeNova, comModelo ? modeloReuniaoMensal() : [novoSlide("capa")], { mes: mesNova || mesGerar, finalidade: finalidadeNova });
    setOcupado(null);
    if (id === null) return;
    setPainelNova(false); setNomeNova("");
    await abrir(id);
    setSubAba("editar");
  };

  /** Lê do banco as tabelas usadas nos cálculos do mês (vendas, metas, Ads…), as mesmas das telas do aplicativo. */
  const carregarBanco = async (): Promise<Record<string, any[]>> => {
    const [tabelas, lanc] = await Promise.all([
      Promise.all(TABELAS_RESUMO.map(async (t) => [t, await buscarTudo(t)] as const)),
      buscarTudo("ads_campanhas_lancamentos", "canal, mes_referencia, investimento, retorno_bruto, faturamento_total, unidades_vendidas, margem_liquida_rs, nome_anuncio, sku")
        .catch(() => buscarTudo("ads_campanhas_lancamentos", "canal, mes_referencia, investimento, retorno_bruto, faturamento_total, unidades_vendidas, margem_liquida_rs")
          .catch(() => buscarTudo("ads_campanhas_lancamentos", "canal, mes_referencia, investimento").catch(() => [] as any[]))),
    ]);
    const db: Record<string, any[]> = {};
    tabelas.forEach(([t, linhas]) => { db[t] = linhas; });
    db.ads_campanhas_lancamentos = lanc;
    return db;
  };

  /** "Gerar apresentação do mês": lê o banco do aplicativo, monta os slides da reunião mensal já preenchidos e abre para editar. */
  const gerarDoMes = async () => {
    if (!/^\d{4}-\d{2}$/.test(mesGerar)) return setAviso({ tipo: "erro", linhas: ["Escolha o mês da apresentação."] });
    if (!confirmarDescarte()) return;
    setAviso(null);
    try {
      setOcupado("Lendo vendas, metas e Ads do banco…");
      const db = await carregarBanco();
      setOcupado("Montando os slides…");
      await new Promise((r) => setTimeout(r, 30));   // deixa a mensagem aparecer antes do cálculo pesado
      let r = montarReuniaoMensal(db, mesGerar);
      const avisosIA: string[] = [];
      if (descritivo.trim()) {
        setOcupado("A IA está lendo o descritivo e escrevendo as estratégias de cada canal…");
        try {
          const resp = await fetch("/api/apresentacao-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ descritivo, fatos: r.fatos }) });
          const j = await resp.json().catch(() => ({}));
          if (!resp.ok) throw new Error(j?.erro || `erro ${resp.status}`);
          r = montarReuniaoMensal(db, mesGerar, undefined, j.textos);
          if (!j.util) avisosIA.push("O descritivo não trouxe ações que a IA pudesse ligar aos canais: os textos ficaram em vermelho para escrever.");
        } catch (e: any) {
          avisosIA.push("A IA não conseguiu escrever os textos (" + (e?.message || String(e)) + "). A apresentação saiu só com os números; os textos estão em vermelho para escrever.");
        }
        try { localStorage.setItem("apresentacao-descritivo-" + mesGerar, descritivo); } catch { /* ignora */ }
      }
      const id = await criar(`${finalidadeGerar.trim() || "Reunião mensal"} – ${r.mesRotulo}`, r.slides, { mes: mesGerar, finalidade: finalidadeGerar });
      if (id === null) { setOcupado(null); return; }
      await abrir(id);
      setPainelMes(false);
      setSubAba("editar");
      setAviso({ tipo: r.avisos.length || avisosIA.length ? "info" : "ok", linhas: [`Apresentação de ${r.mesRotulo} criada com ${r.slides.length} slides (${r.canais} canais).`, "Tudo é editável: clique num item do slide para mover, redimensionar e formatar (fonte, tamanho, cor). Os textos em vermelho são para você escrever.", ...avisosIA, ...r.avisos] });
    } catch (e: any) {
      setAviso({ tipo: "erro", linhas: ["Não consegui gerar a apresentação: " + (e?.message || String(e))] });
    }
    setOcupado(null);
  };

  const excluirPorId = async (id: number, nome: string) => {
    if (!confirm(`Excluir a apresentação “${nome}” com todos os slides? Não dá para desfazer.`)) return;
    const { error } = await supabase.from("apresentacoes").delete().eq("id", id);
    if (error) return setAviso({ tipo: "erro", linhas: ["Não consegui excluir: " + error.message] });
    const l = await carregarLista();
    if (id === atualId) {
      setAtualId(null); setSlides([]); setTitulo(""); setMesAtual(""); setFinalidadeAtual(""); setAlterado(false);
      try { localStorage.removeItem(CHAVE_ATUAL); } catch { /* ignora */ }
      if (l.length) await abrir(l[0].id);
    }
    setAviso({ tipo: "ok", linhas: ["Apresentação excluída."] });
  };
  const excluirApresentacao = () => { if (atualId !== null) excluirPorId(atualId, titulo); };

  // biblioteca (por mês e finalidade)
  const mesesBib = Array.from(new Set(lista.map((i) => (mesValido(i.mes) ? i.mes : "sem")))).sort().reverse();
  const finalidadesBib = Array.from(new Set(lista.map((i) => finalidadeDe(i.finalidade)))).sort();
  const finalidadesSugeridas = Array.from(new Set([...FINALIDADES_PADRAO, ...lista.map((i) => i.finalidade || "").filter(Boolean)]));
  const filtradas = filtrarBiblioteca(lista, { mes: fMes, finalidade: fFinalidade, busca: fBusca });
  const pBib = paginar(filtradas.length, pgBib.pagina, pgBib.tamanho);
  const abrirDaBiblioteca = async (id: number) => { await trocarApresentacao(id); setPainelBiblioteca(false); };

  // ------------------------------------------------------------ imagens (Storage)
  const enviarArquivo = async (idApres: number, arquivo: Blob, nome: string, tipo?: string): Promise<string> => {
    const seguro = nome.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-60);
    const caminho = `apresentacoes/${idApres}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${seguro}`;
    const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: tipo || (arquivo as File).type || undefined, upsert: false });
    if (error) throw new Error(error.message);
    return supabase.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
  };

  const enviarImagens = async (arquivos: File[]): Promise<string[]> => {
    if (atualId === null) return [];
    const urls: string[] = [];
    setOcupado(`Enviando imagem (0 de ${arquivos.length} prontas)…`);
    try {
      for (const a of arquivos) {
        if (!a.type.startsWith("image/")) { setAviso({ tipo: "erro", linhas: [`“${a.name}” não é uma imagem.`] }); continue; }
        urls.push(await enviarArquivo(atualId, a, a.name));
        setOcupado(`Enviando imagem (${urls.length} de ${arquivos.length} prontas)…`);
      }
    } catch (e: any) { setAviso({ tipo: "erro", linhas: ["Erro ao enviar imagem: " + (e?.message || e)] }); }
    setOcupado(null);
    return urls;
  };

  // ------------------------------------------------------------ importar PDF / PPTX
  const importar = async (arquivos: File[]) => {
    const arquivo = arquivos[0];
    if (!arquivo) return;
    const ext = arquivo.name.split(".").pop()?.toLowerCase();
    if (ext !== "pdf" && ext !== "pptx") return setAviso({ tipo: "erro", linhas: ["Envie um arquivo .pdf ou .pptx. (Arquivos .ppt antigos: salve como .pptx ou exporte para PDF no PowerPoint.)"] });
    if (!confirmarDescarte()) return;
    setAviso(null);
    const nome = arquivo.name.replace(/\.(pdf|pptx)$/i, "");
    let id: number | null = null;
    try {
      setOcupado("Criando a apresentação…");
      id = await criar(nome, [], { mes: mesGerar, finalidade: "Importada" });
      if (id === null) { setOcupado(null); return; }
      let novos: Slide[] = [];
      const linhas: string[] = [];
      if (ext === "pdf") {
        const urls = await pdfParaUrls(arquivo, (blob, n) => enviarArquivo(id!, blob, `pagina-${n}.jpg`, "image/jpeg"), (f, t) => setOcupado(`Convertendo páginas do PDF (${f} de ${t} prontas)…`));
        novos = slidesDeImagens(urls);
        linhas.push(`${novos.length} página(s) do PDF viraram slides (imagem fiel ao original).`);
      } else {
        setOcupado("Lendo o PowerPoint…");
        const lidos = await lerPptx(arquivo);
        const urls: string[][] = [];
        let naoConv = 0, n = 0; const total = lidos.reduce((a, s) => a + s.imagens.length, 0);
        for (const s of lidos) {
          naoConv += s.naoConvertidos;
          const doSlide: string[] = [];
          for (const im of s.imagens) {
            setOcupado(`Enviando imagens do PowerPoint (${++n} de ${total})…`);
            doSlide.push(await enviarArquivo(id, new Blob([im.dados as BlobPart], { type: mimeDaExtensao(im.ext) }), `imagem.${im.ext}`, mimeDaExtensao(im.ext)));
          }
          urls.push(doSlide);
        }
        novos = montarSlidesDoPptx(lidos, urls);
        linhas.push(`${novos.length} slide(s) do PowerPoint importados com textos e imagens editáveis.`);
        linhas.push("A leitura do PowerPoint é aproximada: posições, fontes e cores podem mudar. Para ficar idêntico ao original, exporte o PPT como PDF e importe o PDF.");
        if (naoConv) linhas.push(`${naoConv} elemento(s) não convertidos (gráficos, imagens em formato não suportado). Confira esses slides ou use o PDF.`);
      }
      if (novos.length === 0) throw new Error("Nenhum slide encontrado no arquivo.");
      const { error } = await supabase.from("apresentacoes").update({ slides: novos, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(error.message);
      await carregarLista();
      await abrir(id);
      setSubAba("editar");
      setAviso({ tipo: "ok", linhas });
    } catch (e: any) {
      setAviso({ tipo: "erro", linhas: ["Erro ao importar: " + (e?.message || e)] });
      if (id !== null) { await carregarLista().catch(() => {}); }
    }
    setOcupado(null);
  };

  // ------------------------------------------------------------ edição dos slides
  const atual = slides[idxEdit];
  useEffect(() => { setSelId(null); }, [idxEdit, atualId]);
  const mudar = (fn: (s: Slide[]) => Slide[]) => { setSlides(fn); setAlterado(true); };
  const mudarSlide = (patch: Partial<Slide>) => mudar((s) => s.map((x, i) => (i === idxEdit ? { ...x, ...patch } : x)));
  const trocarSlide = useCallback((novo: Slide) => { setSlides((s) => s.map((x, i) => (i === idxEdit ? novo : x))); setAlterado(true); }, [idxEdit]);
  const edicao: EdicaoSlide = { selecionado: selId, onSelecionar: setSelId, onMudar: trocarSlide };
  const livre = !!atual?.posicoes;
  const adicionarBloco = (tipo: Bloco["tipo"]) => {
    const b = novoBloco(tipo);
    mudarSlide({ blocos: [...atual.blocos, b], ...(livre ? { posicoes: { ...atual.posicoes, [b.id]: posPadrao(tipo, atual.blocos.length) } } : {}) });
    setSelId(b.id);
  };
  const removerBloco = (bi: number) => {
    const id = atual.blocos[bi].id;
    let posicoes = atual.posicoes;
    if (posicoes) { posicoes = { ...posicoes }; delete posicoes[id]; }
    mudarSlide({ blocos: atual.blocos.filter((_, k) => k !== bi), posicoes });
  };
  /** Imagens novas num bloco: no layout livre cada imagem vira o seu próprio elemento (para arrastar separado). */
  const adicionarUrls = (bi: number, urls: string[]) => {
    const b = atual.blocos[bi] as Extract<Bloco, { tipo: "imagens" }>;
    if (!livre) return mudarBloco(bi, { urls: [...b.urls, ...urls] });
    const blocos = atual.blocos.slice(); const posicoes = { ...atual.posicoes };
    let resto = urls;
    if (b.urls.length === 0) { blocos[bi] = { ...b, urls: [urls[0]] }; resto = urls.slice(1); }
    resto.forEach((u, k) => { const nb: Bloco = { id: novoId(), tipo: "imagens", urls: [u] }; blocos.splice(bi + 1 + k, 0, nb); posicoes[nb.id] = posPadrao("imagens", atual.blocos.length + k); });
    mudarSlide({ blocos, posicoes });
  };
  const voltarAutomatico = () => { if (confirm("Voltar ao layout automático? Os elementos voltam para as posições padrão do slide.")) mudarSlide({ posicoes: undefined }); };
  const mudarBloco = (bi: number, patch: Partial<Bloco>) => mudarSlide({ blocos: atual.blocos.map((b, i) => (i === bi ? ({ ...b, ...patch } as Bloco) : b)) });

  /** Formatação do elemento selecionado (título, subtítulo ou bloco). */
  const estiloSel: Estilo = (selId && atual?.estilos?.[selId]) || {};
  const mudarEstilo = (patch: Partial<Estilo>) => {
    if (!selId || !atual) return;
    const novo: Estilo = { ...estiloSel, ...patch };
    (Object.keys(novo) as (keyof Estilo)[]).forEach((k) => { if (novo[k] === undefined) delete novo[k]; });
    const estilos = { ...(atual.estilos || {}) };
    if (Object.keys(novo).length) estilos[selId] = novo; else delete estilos[selId];
    mudarSlide({ estilos: Object.keys(estilos).length ? estilos : undefined });
  };
  /** "12.345,67" (com vírgula = formato brasileiro) ou "12345.67" -> número; vazio/ inválido = 0. */
  const numeroDe = (t: string) => { const x = String(t).trim().replace(/[R$\s%]/g, ""); const n = Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x); return Number.isFinite(n) ? n : 0; };

  const adicionarSlide = (layout: LayoutSlide) => {
    mudar((s) => { const c = s.slice(); c.splice(idxEdit + 1, 0, novoSlide(layout)); return c; });
    setIdxEdit(slides.length === 0 ? 0 : idxEdit + 1);
  };
  const moverSlide = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= slides.length) return;
    mudar((s) => { const c = s.slice(); [c[i], c[j]] = [c[j], c[i]]; return c; });
    setIdxEdit(j);
  };
  const duplicar = (i: number) => { mudar((s) => { const c = s.slice(); c.splice(i + 1, 0, duplicarSlide(s[i])); return c; }); setIdxEdit(i + 1); };
  const remover = (i: number) => {
    if (!confirm(`Excluir o slide ${i + 1}?`)) return;
    mudar((s) => s.filter((_, k) => k !== i));
    setIdxEdit(Math.max(0, Math.min(i, slides.length - 2)));
  };
  const moverBloco = (bi: number, d: -1 | 1) => {
    const j = bi + d; if (j < 0 || j >= atual.blocos.length) return;
    const c = atual.blocos.slice(); [c[bi], c[j]] = [c[j], c[bi]]; mudarSlide({ blocos: c });
  };

  // ------------------------------------------------------------ apresentar
  const total = slides.length;
  const idxPresSeguro = Math.min(idxPres, Math.max(total - 1, 0));
  const prox = useCallback(() => setIdxPres((i) => Math.min(i + 1, Math.max(total - 1, 0))), [total]);
  const ant = useCallback(() => setIdxPres((i) => Math.max(i - 1, 0)), []);

  const entrarTela = async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const el = palcoRef.current;
    if (!el) return;
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else throw new Error("sem fullscreen");
    } catch { pseudoTelaRef.current = true; setEmTela(true); }   // navegador sem API de tela cheia: ocupa a janela toda
  };
  const sairTela = async () => {
    if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* ignora */ } }
    pseudoTelaRef.current = false; setEmTela(false);
  };

  useEffect(() => {
    const aoMudar = () => { if (document.fullscreenElement) setEmTela(document.fullscreenElement === palcoRef.current); else if (!pseudoTelaRef.current) setEmTela(false); };
    document.addEventListener("fullscreenchange", aoMudar);
    return () => document.removeEventListener("fullscreenchange", aoMudar);
  }, []);

  useEffect(() => {
    if (subAba !== "apresentar") return;
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (alvo && /^(BUTTON|A)$/.test(alvo.tagName) && (e.key === " " || e.key === "Enter")) return;   // deixa o botão focado agir
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case "ArrowRight": case "ArrowDown": case "PageDown": case " ": prox(); break;
        case "ArrowLeft": case "ArrowUp": case "PageUp": case "Backspace": ant(); break;
        case "Home": setIdxPres(0); break;
        case "End": setIdxPres(Math.max(total - 1, 0)); break;
        case "f": case "F": if (emTela) sairTela(); else entrarTela(); break;
        case "Escape": if (pseudoTelaRef.current) sairTela(); return;
        default: return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [subAba, prox, ant, total, emTela]);

  useEffect(() => { if (subAba !== "apresentar" && emTela) sairTela(); }, [subAba]); // eslint-disable-line react-hooks/exhaustive-deps

  const aoClicarPalco = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!emTela) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) ant(); else prox();
  };

  // ------------------------------------------------------------ baixar (PDF / PPTX)
  const baixar = async (tipo: "pdf" | "pptx") => {
    if (!slides.length || ocupado) return;
    const rotulo = tipo === "pdf" ? "PDF" : "PowerPoint";
    setAviso(null);
    setOcupado(`Gerando o ${rotulo}… slide 0 de ${slides.length}`);
    try {
      const prog = (f: number, t: number) => setOcupado(`Gerando o ${rotulo}… slide ${f} de ${t}`);
      if (tipo === "pdf") await baixarPdf(slides, titulo, prog); else await baixarPptx(slides, titulo, prog);
      setAviso({ tipo: "ok", linhas: [`${rotulo} baixado (${slides.length} slides).`, alterado ? "Atenção: há alterações não salvas, e elas entraram no arquivo." : "O arquivo tem a versão que está na tela."] });
    } catch (e) {
      setAviso({ tipo: "erro", linhas: [`Não foi possível gerar o ${rotulo}.`, e instanceof Error ? e.message : String(e)] });
    } finally {
      setOcupado(null);
    }
  };

  // ------------------------------------------------------------ visual
  const abaCls = (ativa: boolean) => `px-4 py-2 rounded-lg font-bold text-xs uppercase cursor-pointer transition-all ${ativa ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`;
  const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
  const rotuloCls = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
  const btnPeq = "px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-30 disabled:cursor-default";

  const seletor = (
    <select value={atualId ?? ""} onChange={(e) => trocarApresentacao(Number(e.target.value))} data-select-apresentacao
      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold outline-none cursor-pointer max-w-xs">
      {lista.length === 0 && <option value="">Nenhuma apresentação</option>}
      {mesesBib.map((m) => (
        <optgroup key={m} label={m === "sem" ? "Sem mês" : rotuloDoMes(m)}>
          {lista.filter((a) => (mesValido(a.mes) ? a.mes : "sem") === m).map((a) => <option key={a.id} value={a.id}>{a.titulo} · {finalidadeDe(a.finalidade)}</option>)}
        </optgroup>
      ))}
    </select>
  );

  const palcoStyle: React.CSSProperties = emTela && pseudoTelaRef.current
    ? { position: "fixed", inset: 0, zIndex: 100, background: "#000" }
    : emTela ? { width: "100%", height: "100%", background: "#000" } : { width: "100%", aspectRatio: "16 / 9", background: "#000" };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;600;700&family=Montserrat:wght@300;400;700&family=Roboto:wght@300;400;700&family=Oswald:wght@300;400;700&family=Playfair+Display:wght@400;700&display=swap" />
      <datalist id="finalidades-apres">{finalidadesSugeridas.map((f) => <option key={f} value={f} />)}</datalist>
      <div className="max-w-[98%] mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Apresentação Time</h1>
            <p className="text-sm font-medium text-slate-400">Monte, importe e apresente os slides da reunião do time</p>
          </div>
          <Navbar />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 p-3 rounded-2xl border border-slate-800">
          <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 gap-1">
            <button data-subaba="apresentar" onClick={() => setSubAba("apresentar")} className={abaCls(subAba === "apresentar")}>▶ Apresentar</button>
            <button data-subaba="editar" onClick={() => setSubAba("editar")} className={abaCls(subAba === "editar")}>✏️ Editar conteúdo</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setPainelMes(!painelMes)} data-gerar-mes className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">📊 Gerar apresentação do mês</button>
            <button type="button" onClick={() => setPainelJuntar(!painelJuntar)} data-juntar-ia className="bg-violet-600 hover:bg-violet-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">🤖 Criar com IA a partir de várias</button>
            <button type="button" onClick={() => setPainelAcrescentar(!painelAcrescentar)} disabled={atualId === null} data-acrescentar-ia className="bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">✨ Acrescentar com IA</button>
            {seletor}
            <button type="button" onClick={() => setPainelBiblioteca(!painelBiblioteca)} data-biblioteca className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer">📚 Biblioteca ({lista.length})</button>
            <button type="button" onClick={() => baixar("pdf")} disabled={total === 0 || !!ocupado} data-baixar-pdf title="Baixar a apresentação em PDF" className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer">⬇ Baixar PDF</button>
            <button type="button" onClick={() => baixar("pptx")} disabled={total === 0 || !!ocupado} data-baixar-pptx title="Baixar a apresentação em PowerPoint (cada slide como imagem)" className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer">⬇ Baixar PPTX</button>
          </div>
        </div>

        {painelBiblioteca && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3" data-painel-biblioteca>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={rotuloCls}>Mês</label>
                <select value={fMes} onChange={(e) => { setFMes(e.target.value); pgBib.voltarAoInicio(); }} data-filtro-mes className={campo + " !w-auto font-bold"}>
                  <option value="">Todos os meses</option>
                  {mesesBib.map((m) => <option key={m} value={m}>{m === "sem" ? "Sem mês" : rotuloDoMes(m)}</option>)}
                </select>
              </div>
              <div>
                <label className={rotuloCls}>Finalidade</label>
                <select value={fFinalidade} onChange={(e) => { setFFinalidade(e.target.value); pgBib.voltarAoInicio(); }} data-filtro-finalidade className={campo + " !w-auto font-bold"}>
                  <option value="">Todas as finalidades</option>
                  {finalidadesBib.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <div className="flex-1 min-w-[200px] max-w-sm">
                <label className={rotuloCls}>Buscar pelo nome</label>
                <input type="text" value={fBusca} onChange={(e) => { setFBusca(e.target.value); pgBib.voltarAoInicio(); }} data-filtro-busca placeholder="ex.: lives" className={campo} />
              </div>
              {(fMes || fFinalidade || fBusca) && <button type="button" onClick={() => { setFMes(""); setFFinalidade(""); setFBusca(""); pgBib.voltarAoInicio(); }} className={btnPeq}>Limpar filtros</button>}
            </div>
            {filtradas.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center" data-biblioteca-vazia>{lista.length === 0 ? "Nenhuma apresentação salva ainda." : "Nenhuma apresentação com esses filtros."}</p>
            ) : (
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl" data-biblioteca-lista>
                {filtradas.slice(pBib.inicio, pBib.fim).map((a) => (
                  <div key={a.id} data-biblioteca-item={a.id} className={`flex flex-wrap items-center gap-3 px-3 py-2.5 ${a.id === atualId ? "bg-indigo-950/40" : ""}`}>
                    <div className="flex-1 min-w-[200px]">
                      <p className="text-sm font-bold text-white">{a.titulo}{a.id === atualId && <span className="ml-2 text-[10px] text-indigo-300 font-black uppercase">aberta</span>}</p>
                      <p className="text-[11px] text-slate-500">{a.updated_at ? "Atualizada em " + new Date(a.updated_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""}</p>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-1 rounded-lg bg-slate-800 text-slate-200">{mesValido(a.mes) ? rotuloDoMes(a.mes) : "Sem mês"}</span>
                    <span className="text-[11px] font-bold px-2 py-1 rounded-lg bg-indigo-950 text-indigo-300 border border-indigo-900/60">{finalidadeDe(a.finalidade)}</span>
                    <button type="button" onClick={() => abrirDaBiblioteca(a.id)} disabled={!!ocupado} data-biblioteca-abrir className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-lg text-xs cursor-pointer">Abrir</button>
                    <button type="button" onClick={() => excluirPorId(a.id, a.titulo)} disabled={!!ocupado} data-biblioteca-excluir title="Excluir" className="bg-rose-950/60 text-rose-400 border border-rose-900/50 font-bold px-2.5 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40">🗑</button>
                  </div>
                ))}
              </div>
            )}
            <Paginacao total={filtradas.length} pagina={pgBib.pagina} tamanho={pgBib.tamanho} onPagina={pgBib.setPagina} onTamanho={pgBib.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="apresentações" />
          </div>
        )}

        {painelAcrescentar && atualId !== null && (
          <AcrescentarComIA
            slides={slides} titulo={titulo}
            fechar={() => setPainelAcrescentar(false)}
            ocupadoGlobal={!!ocupado}
            aplicar={aplicarAcrescimo}
            podeDesfazer={!!desfazerAcr && slides === desfazerAcr.depois}
            desfazer={desfazerAcrescimo}
          />
        )}

        {painelJuntar && (
          <JuntarComIA
            fechar={() => setPainelJuntar(false)}
            ocupadoGlobal={!!ocupado}
            mesInicial={mesGerar}
            carregarBanco={carregarBanco}
            confirmarDescarte={confirmarDescarte}
            criarVazia={(nome, mes) => criar(nome, [], { mes, finalidade: "Reunião mensal" })}
            enviar={(id, blob, nome, tipo) => enviarArquivo(id, blob, nome, tipo)}
            descartar={async (id) => { await supabase.from("apresentacoes").delete().eq("id", id); await carregarLista().catch(() => []); }}
            concluir={async (id, novos, linhas) => {
              const { error } = await supabase.from("apresentacoes").update({ slides: novos, updated_at: new Date().toISOString() }).eq("id", id);
              if (error) throw new Error(error.message);
              await carregarLista();
              await abrir(id);
              setSubAba("editar");
              setAviso({ tipo: "ok", linhas });
            }}
          />
        )}

        {painelMes && (
          <div className="bg-slate-900 border border-emerald-900/60 rounded-2xl p-4 space-y-4" data-painel-mes>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={rotuloCls}>Mês da reunião</label>
                <input type="month" value={mesGerar} onChange={(e) => { setMesGerar(e.target.value); try { setDescritivo(localStorage.getItem("apresentacao-descritivo-" + e.target.value) || ""); } catch { /* ignora */ } }} data-mes-gerar className={campo + " !w-auto font-bold"} />
              </div>
              <div>
                <label className={rotuloCls}>Finalidade</label>
                <input type="text" list="finalidades-apres" value={finalidadeGerar} onChange={(e) => setFinalidadeGerar(e.target.value.slice(0, 60))} data-finalidade-gerar className={campo + " !w-56 font-bold"} />
              </div>
              <p className="text-[11px] text-slate-400 flex-1 min-w-[260px]">Cria uma apresentação nova no padrão da reunião mensal, em visual moderno: budget anual, resultado do mês e acumulado, quadro de todos os canais e 3 slides por canal (resultado, estratégias, Ads e oportunidades), com os números do próprio aplicativo. Depois é só editar: texto, números, fonte, cor e posição de tudo.</p>
            </div>
            <div>
              <label className={rotuloCls}>Descritivo do mês (opcional)</label>
              <textarea value={descritivo} onChange={(e) => setDescritivo(e.target.value.slice(0, 12000))} rows={7} data-descritivo
                placeholder={"Conte o que foi feito no mês, por canal ou tudo junto. Exemplos:\nMercado Livre 1.0: Black Friday com desconto escalonado (pico de R$ 96 mil na semana); migramos 40 SKUs para o Full, conversão subiu de 4,1% para 5,3%; garrafa térmica 1L foi o campeão por causa da promoção.\nShopee: campanha 11.11 com cupom de frete grátis, 4 lives no mês...\nDevoluções: vamos revisar a descrição de tamanho das mochilas.\nPróximos passos: validar o budget de campanhas de dezembro."}
                className={campo + " resize-y leading-relaxed"} />
              <p className="text-[11px] text-slate-500 mt-1">A IA lê este texto e preenche as estratégias, o maior efeito, o motivo do produto campeão e as oportunidades de cada canal. Os números vêm sempre do banco, nunca da IA: o que o texto não disser fica em vermelho para você escrever. Deixe vazio para gerar só com os números.</p>
            </div>
            <button type="button" onClick={gerarDoMes} disabled={!!ocupado} data-confirmar-gerar className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">Gerar {/^\d{4}-\d{2}$/.test(mesGerar) ? rotuloDoMes(mesGerar) : "apresentação"}{descritivo.trim() ? " com IA" : ""}</button>
          </div>
        )}

        {(aviso || ocupado) && (
          <div data-aviso className={`p-4 rounded-xl border text-sm font-semibold flex items-start justify-between gap-3 ${
            ocupado ? "border-indigo-900/60 bg-indigo-950/40 text-indigo-300" : aviso!.tipo === "erro" ? "border-rose-900/60 bg-rose-950/40 text-rose-300" : aviso!.tipo === "ok" ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-amber-900/60 bg-amber-950/40 text-amber-300"}`}>
            <div className="space-y-1">
              {ocupado ? <p data-ocupado>{ocupado}</p> : aviso!.linhas.map((l, i) => <p key={i} className={i === 0 ? "" : "text-xs font-medium opacity-90"}>{l}</p>)}
            </div>
            {!ocupado && <button type="button" onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>}
          </div>
        )}

        {/* ===================== APRESENTAR ===================== */}
        {subAba === "apresentar" && (
          total === 0 ? (
            <div className="bg-slate-900/90 p-10 rounded-2xl border border-slate-800 text-center space-y-3">
              <p className="text-sm text-slate-300 font-bold">{carregando ? "Carregando…" : "Ainda não há slides."}</p>
              {!carregando && <button type="button" onClick={() => setSubAba("editar")} className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer">Criar ou importar uma apresentação</button>}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-4">
              <div className="hidden lg:block space-y-2 max-h-[72vh] overflow-y-auto pr-1" data-miniaturas>
                {slides.map((s, i) => (
                  <button key={s.id} type="button" onClick={() => setIdxPres(i)} data-miniatura={i}
                    className={`block w-full rounded-lg overflow-hidden border-2 cursor-pointer text-left ${i === idxPresSeguro ? "border-indigo-500" : "border-slate-800 hover:border-slate-600"}`}>
                    <SlideFit slide={s} />
                    <div className="bg-slate-900 text-[10px] font-bold text-slate-400 px-2 py-0.5">{i + 1}</div>
                  </button>
                ))}
              </div>
              <div className="space-y-3">
                <div ref={palcoRef} style={palcoStyle} onClick={aoClicarPalco} data-palco data-em-tela={emTela ? "1" : "0"} className="relative rounded-xl overflow-hidden border border-slate-800 select-none">
                  <SlideFit slide={slides[idxPresSeguro]} preencher fundo="#000" />
                  {emTela && <div className="absolute bottom-3 right-4 text-[13px] font-bold text-black/40 pointer-events-none" data-contador-tela>{idxPresSeguro + 1} / {total}</div>}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={ant} disabled={idxPresSeguro === 0} data-anterior className="px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 cursor-pointer disabled:opacity-40">◀ Anterior</button>
                    <span className="text-xs font-bold text-slate-300 font-mono min-w-[64px] text-center" data-contador>{idxPresSeguro + 1} / {total}</span>
                    <button type="button" onClick={prox} disabled={idxPresSeguro >= total - 1} data-proximo className="px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 cursor-pointer disabled:opacity-40">Próximo ▶</button>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500 hidden md:inline">Setas ← → (ou espaço) passam os slides · F = tela cheia · Esc = sair</span>
                    <button type="button" onClick={entrarTela} data-tela-cheia className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">▶ Apresentar em tela cheia</button>
                  </div>
                </div>
              </div>
            </div>
          )
        )}

        {/* ===================== EDITAR ===================== */}
        {subAba === "editar" && (
          <>
            <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px] max-w-md">
                  <label className={rotuloCls}>Nome da apresentação</label>
                  <input type="text" value={titulo} disabled={atualId === null} onChange={(e) => { setTitulo(e.target.value); setAlterado(true); }} data-nome-apresentacao className={campo + " font-bold"} />
                </div>
                <div>
                  <label className={rotuloCls}>Mês</label>
                  <input type="month" value={mesAtual} disabled={atualId === null} onChange={(e) => { setMesAtual(e.target.value); setAlterado(true); }} data-mes-apresentacao className={campo + " !w-auto font-bold"} />
                </div>
                <div>
                  <label className={rotuloCls}>Finalidade</label>
                  <input type="text" list="finalidades-apres" value={finalidadeAtual} disabled={atualId === null} onChange={(e) => { setFinalidadeAtual(e.target.value.slice(0, 60)); setAlterado(true); }} data-finalidade-apresentacao className={campo + " !w-52 font-bold"} />
                </div>
                <button type="button" onClick={salvar} disabled={atualId === null || !alterado || !!ocupado} data-salvar
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow">💾 Salvar</button>
                {alterado && <span className="text-[11px] font-bold text-amber-400" data-nao-salvo>● alterações não salvas</span>}
                <div className="flex-1" />
                <button type="button" onClick={() => setPainelNova(!painelNova)} data-nova className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer">＋ Nova apresentação</button>
                <label className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs uppercase cursor-pointer">
                  ⬆ Importar PDF / PPTX
                  <input type="file" accept=".pdf,.pptx" className="hidden" disabled={!!ocupado} data-importar
                    onChange={(e) => { const arq = Array.from(e.target.files || []); e.target.value = ""; importar(arq); }} />
                </label>
                <button type="button" onClick={excluirApresentacao} disabled={atualId === null} data-excluir-apresentacao className="bg-rose-950/60 text-rose-400 border border-rose-900/50 font-bold px-3 py-2.5 rounded-xl text-xs cursor-pointer disabled:opacity-40">🗑 Excluir</button>
              </div>
              {painelNova && (
                <div className="flex flex-wrap items-end gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4" data-painel-nova>
                  <div className="flex-1 min-w-[220px] max-w-md">
                    <label className={rotuloCls}>Nome da nova apresentação</label>
                    <input type="text" value={nomeNova} onChange={(e) => setNomeNova(e.target.value)} placeholder="ex.: Reunião mensal – Novembro/2026" data-nome-nova className={campo} />
                  </div>
                  <div>
                    <label className={rotuloCls}>Mês</label>
                    <input type="month" value={mesNova || mesGerar} onChange={(e) => setMesNova(e.target.value)} data-mes-nova className={campo + " !w-auto font-bold"} />
                  </div>
                  <div>
                    <label className={rotuloCls}>Finalidade</label>
                    <input type="text" list="finalidades-apres" value={finalidadeNova} onChange={(e) => setFinalidadeNova(e.target.value.slice(0, 60))} data-finalidade-nova className={campo + " !w-52 font-bold"} />
                  </div>
                  <button type="button" onClick={() => criarNova(true)} disabled={!!ocupado} data-criar-modelo className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer">Com o modelo “Reunião mensal”</button>
                  <button type="button" onClick={() => criarNova(false)} disabled={!!ocupado} data-criar-branco className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer">Em branco</button>
                </div>
              )}
              <p className="text-[11px] text-slate-500">
                <strong className="text-slate-400">PDF</strong>: cada página vira um slide idêntico ao original (exporte seu PowerPoint como PDF). <strong className="text-slate-400">PPTX</strong>: textos e imagens viram slides editáveis, de forma aproximada.
              </p>
            </div>

            {atualId === null ? (
              <div className="bg-slate-900/90 p-10 rounded-2xl border border-slate-800 text-center text-sm text-slate-400">{carregando ? "Carregando…" : "Crie uma nova apresentação ou importe um PDF/PPTX para começar."}</div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-[230px_minmax(0,1fr)_380px] gap-4 items-start">
                {/* lista de slides */}
                <div className="bg-slate-900/90 p-3 rounded-2xl border border-slate-800 space-y-3 xl:max-h-[78vh] xl:overflow-y-auto" data-lista-slides>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LAYOUTS.map((l) => (
                      <button key={l.id} type="button" title={l.descricao} onClick={() => adicionarSlide(l.id)} data-add-layout={l.id} className={btnPeq + " !py-1.5"}>＋ {l.nome}</button>
                    ))}
                  </div>
                  {slides.map((s, i) => (
                    <div key={s.id} className={`rounded-lg border-2 ${i === idxEdit ? "border-indigo-500" : "border-slate-800"}`} data-slide-item={i}>
                      <button type="button" onClick={() => setIdxEdit(i)} data-slide-thumb={i} className="block w-full cursor-pointer text-left">
                        <SlideFit slide={s} />
                      </button>
                      <div className="flex items-center justify-between bg-slate-900 px-1.5 py-1 gap-1">
                        <span className="text-[10px] font-bold text-slate-400 w-6">{i + 1}</span>
                        <div className="flex gap-1">
                          <button type="button" className={btnPeq} disabled={i === 0} onClick={() => moverSlide(i, -1)} title="Mover para cima">▲</button>
                          <button type="button" className={btnPeq} disabled={i === slides.length - 1} onClick={() => moverSlide(i, 1)} title="Mover para baixo">▼</button>
                          <button type="button" className={btnPeq} onClick={() => duplicar(i)} title="Duplicar">⧉</button>
                          <button type="button" className={btnPeq + " !text-rose-300"} onClick={() => remover(i)} title="Excluir">🗑</button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {slides.length === 0 && <p className="text-[11px] text-slate-500 text-center py-4">Sem slides. Use os botões acima para adicionar.</p>}
                </div>

                {/* prévia */}
                <div className="space-y-2">
                  {atual ? <div className="rounded-xl overflow-hidden border border-slate-700 shadow-xl" data-previa><SlideFit slide={atual} edicao={atual.layout === "imagem" ? undefined : edicao} /></div>
                    : <div className="bg-slate-900/90 p-10 rounded-2xl border border-slate-800 text-center text-sm text-slate-400">Adicione um slide para começar.</div>}
                  <p className="text-[11px] text-slate-500 text-center">Slide {atual ? idxEdit + 1 : 0} de {slides.length} · {atual && atual.layout !== "imagem" ? "arraste os itens no slide e puxe o quadradinho do canto para mudar o tamanho · " : ""}lembre de clicar em Salvar</p>
                </div>

                {/* propriedades */}
                {atual && (
                  <div className="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-4 xl:max-h-[78vh] xl:overflow-y-auto" data-propriedades>
                    <div>
                      <label className={rotuloCls}>Layout do slide</label>
                      <select value={atual.layout} onChange={(e) => mudarSlide({ layout: e.target.value as LayoutSlide })} data-layout className={campo + " cursor-pointer font-bold"}>
                        {LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.nome} — {l.descricao}</option>)}
                      </select>
                    </div>

                    {atual.layout !== "imagem" && (
                      <div>
                        <label className={rotuloCls}>{atual.layout === "capa" ? "Título" : "Título do slide"}</label>
                        <input type="text" value={atual.titulo} onFocus={() => setSelId("titulo")} onChange={(e) => mudarSlide({ titulo: e.target.value })} data-titulo className={campo + " font-bold"} />
                      </div>
                    )}
                    {(atual.layout === "conteudo" || atual.layout === "capa") && (
                      <div>
                        <label className={rotuloCls}>{atual.layout === "capa" ? "Data / subtítulo" : "Subtítulo (ex.: mês de referência)"}</label>
                        <input type="text" value={atual.subtitulo} onFocus={() => setSelId("subtitulo")} onChange={(e) => mudarSlide({ subtitulo: e.target.value })} data-subtitulo className={campo} />
                      </div>
                    )}

                    {atual.layout === "imagem" && (
                      <div className="space-y-2">
                        <label className={rotuloCls}>Imagem do slide</label>
                        <input type="file" accept="image/*" data-imagem-inteira
                          onChange={async (e) => { const arq = Array.from(e.target.files || []); e.target.value = ""; const u = await enviarImagens(arq.slice(0, 1)); if (u[0]) mudarSlide({ imagem: u[0] }); }}
                          className="block w-full text-[11px] text-slate-400 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer" />
                        {!atual.imagem && <p className="text-[11px] text-slate-500">Ainda sem imagem.</p>}
                      </div>
                    )}

                    {atual.layout !== "imagem" && (
                      <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2" data-modo-posicao>
                        <span className="text-[11px] text-slate-400">{livre ? "Posição livre (você arrastou os itens)" : "Layout automático — arraste qualquer item no slide para posicionar livremente"}</span>
                        {livre && <button type="button" onClick={voltarAutomatico} data-voltar-automatico className={btnPeq}>↺ Automático</button>}
                      </div>
                    )}

                    {atual.layout !== "imagem" && (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5" data-formatar>
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black text-white uppercase tracking-wider">Formatar item</span>
                          {selId && atual.estilos?.[selId] && <button type="button" className={btnPeq} data-limpar-formato onClick={() => { const e = { ...(atual.estilos || {}) }; delete e[selId]; mudarSlide({ estilos: Object.keys(e).length ? e : undefined }); }}>↺ Limpar</button>}
                        </div>
                        {!selId ? (
                          <p className="text-[11px] text-slate-500">Clique num item do slide (título, subtítulo, métricas, tabela, gráfico, texto…) para mudar fonte, tamanho, cor e alinhamento. Arraste para mover e puxe o quadradinho do canto para redimensionar.</p>
                        ) : (
                          <>
                            <p className="text-[11px] text-indigo-300 font-bold">Selecionado: {selId === "titulo" ? "Título" : selId === "subtitulo" ? "Subtítulo" : (() => { const b = atual.blocos.find((x) => x.id === selId); return b ? ({ metricas: "Métricas", texto: "Texto", imagens: "Imagens", tabela: "Tabela", grafico: "Gráfico", progresso: "Barra de progresso", cartao: "Cartão", lista: "Lista" } as Record<string, string>)[b.tipo] : "item"; })()}</p>
                            <div>
                              <label className={rotuloCls}>Fonte</label>
                              <select value={estiloSel.fonte || ""} onChange={(e) => mudarEstilo({ fonte: e.target.value || undefined })} data-fonte className={campo + " cursor-pointer"} style={{ fontFamily: estiloSel.fonte || undefined }}>
                                {FONTES.map((f) => <option key={f.nome} value={f.css} style={{ fontFamily: f.css || undefined }}>{f.nome}</option>)}
                              </select>
                            </div>
                            <div className="grid grid-cols-[auto_1fr_auto] items-end gap-1.5">
                              <button type="button" className={btnPeq + " !py-2"} data-tam-menos onClick={() => mudarEstilo({ tamanho: Math.max(0.3, Math.round(((estiloSel.tamanho ?? 1) - 0.1) * 100) / 100) })}>A−</button>
                              <div>
                                <label className={rotuloCls}>Tamanho (%)</label>
                                <input type="number" min={30} max={400} step={5} value={Math.round((estiloSel.tamanho ?? 1) * 100)} data-tamanho
                                  onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) mudarEstilo({ tamanho: Math.min(4, Math.max(0.3, v / 100)) }); }} className={campo} />
                              </div>
                              <button type="button" className={btnPeq + " !py-2"} data-tam-mais onClick={() => mudarEstilo({ tamanho: Math.min(4, Math.round(((estiloSel.tamanho ?? 1) + 0.1) * 100) / 100) })}>A+</button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <select data-negrito value={estiloSel.negrito === undefined ? "" : estiloSel.negrito ? "1" : "0"} onChange={(e) => mudarEstilo({ negrito: e.target.value === "" ? undefined : e.target.value === "1" })} className="bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-1.5 text-[11px] font-bold text-slate-200 cursor-pointer" title="Peso da letra">
                                <option value="">Peso padrão</option><option value="1">Negrito</option><option value="0">Normal</option>
                              </select>
                              <button type="button" data-italico onClick={() => mudarEstilo({ italico: estiloSel.italico ? undefined : true })} className={btnPeq + " !px-3 !py-1.5 italic " + (estiloSel.italico ? "!bg-indigo-600 !text-white" : "")} title="Itálico">I</button>
                              <span className="w-px h-5 bg-slate-700 mx-1" />
                              {(["left", "center", "right"] as const).map((al) => (
                                <button key={al} type="button" data-alinhar={al} onClick={() => mudarEstilo({ alinhar: estiloSel.alinhar === al ? undefined : al })} className={btnPeq + " !px-2.5 !py-1.5 " + (estiloSel.alinhar === al ? "!bg-indigo-600 !text-white" : "")} title={al === "left" ? "Alinhar à esquerda" : al === "center" ? "Centralizar" : "Alinhar à direita"}>{al === "left" ? "⬅" : al === "center" ? "↔" : "➡"}</button>
                              ))}
                              <span className="w-px h-5 bg-slate-700 mx-1" />
                              <input type="color" value={estiloSel.cor || "#222222"} data-cor onChange={(e) => mudarEstilo({ cor: e.target.value })} className="w-9 h-8 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer p-0.5" title="Cor do texto" />
                              {estiloSel.cor && <button type="button" className={btnPeq} onClick={() => mudarEstilo({ cor: undefined })} title="Voltar à cor padrão">↺ cor</button>}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {atual.layout === "conteudo" && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black text-white uppercase tracking-wider">Conteúdo do slide</span>
                        </div>
                        {atual.blocos.map((b, bi) => (
                          <div key={b.id} onClick={() => setSelId(b.id)} className={`bg-slate-950 border rounded-xl p-3 space-y-2 ${selId === b.id ? "border-indigo-500" : "border-slate-800"}`} data-bloco={b.tipo}>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black text-indigo-300 uppercase">{({ metricas: "Métricas", texto: "Texto", imagens: "Imagens", tabela: "Tabela", grafico: "Gráfico", progresso: "Barra de progresso", cartao: "Cartão", lista: "Lista" } as Record<string, string>)[b.tipo]}</span>
                              <div className="flex gap-1">
                                <button type="button" className={btnPeq} disabled={bi === 0} onClick={() => moverBloco(bi, -1)}>▲</button>
                                <button type="button" className={btnPeq} disabled={bi === atual.blocos.length - 1} onClick={() => moverBloco(bi, 1)}>▼</button>
                                <button type="button" className={btnPeq + " !text-rose-300"} onClick={() => removerBloco(bi)}>✕</button>
                              </div>
                            </div>

                            {b.tipo === "metricas" && (
                              <div className="space-y-1.5">
                                {b.itens.map((it, ii) => (
                                  <div key={ii} className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                                    <input type="text" value={it.rotulo} placeholder="Rótulo" data-metrica-rotulo
                                      onChange={(e) => mudarBloco(bi, { itens: b.itens.map((x, k) => (k === ii ? { ...x, rotulo: e.target.value } : x)) })} className={campo} />
                                    <input type="text" value={it.valor} placeholder="Valor (ex.: R$ 57.586,95)" data-metrica-valor
                                      onChange={(e) => mudarBloco(bi, { itens: b.itens.map((x, k) => (k === ii ? { ...x, valor: e.target.value } : x)) })} className={campo + " font-bold"} />
                                    <button type="button" className={btnPeq + " !text-rose-300"} onClick={() => mudarBloco(bi, { itens: b.itens.filter((_, k) => k !== ii) })}>✕</button>
                                  </div>
                                ))}
                                <button type="button" className={btnPeq} data-add-metrica onClick={() => mudarBloco(bi, { itens: [...b.itens, { rotulo: "", valor: "" }] })}>＋ Métrica</button>
                              </div>
                            )}

                            {b.tipo === "texto" && (
                              <div className="space-y-1.5">
                                <input type="text" value={b.titulo} placeholder="Cabeçalho (opcional)" onChange={(e) => mudarBloco(bi, { titulo: e.target.value })} className={campo + " font-bold"} />
                                <textarea value={b.texto} rows={4} placeholder="Texto" data-texto onChange={(e) => mudarBloco(bi, { texto: e.target.value })} className={campo + " resize-y"} />
                                <div className="grid grid-cols-3 gap-1.5">
                                  <select value={b.cor} onChange={(e) => mudarBloco(bi, { cor: e.target.value as any })} className={campo + " cursor-pointer"}>
                                    <option value="normal">Cor normal</option><option value="vermelho">Vermelho</option><option value="cinza">Cinza</option>
                                  </select>
                                  <select value={b.tamanho} onChange={(e) => mudarBloco(bi, { tamanho: e.target.value as any })} className={campo + " cursor-pointer"}>
                                    <option value="p">Pequeno</option><option value="m">Médio</option><option value="g">Grande</option>
                                  </select>
                                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-bold cursor-pointer">
                                    <input type="checkbox" checked={b.centralizar} onChange={(e) => mudarBloco(bi, { centralizar: e.target.checked })} className="accent-indigo-500" /> Centralizar
                                  </label>
                                </div>
                              </div>
                            )}

                            {b.tipo === "tabela" && (
                              <div className="space-y-2">
                                <input type="text" value={b.titulo || ""} placeholder="Título da tabela (visual moderno, opcional)" onChange={(e) => mudarBloco(bi, { titulo: e.target.value })} className={campo + " font-bold"} />
                                <div className="overflow-x-auto">
                                  <table className="text-[11px] border-separate border-spacing-1">
                                    <thead>
                                      <tr>
                                        {b.colunas.map((c, ci) => (
                                          <th key={ci} className="min-w-[96px]">
                                            <div className="flex gap-1">
                                              <input type="text" value={c} data-tab-coluna onChange={(e) => mudarBloco(bi, { colunas: b.colunas.map((x, k) => (k === ci ? e.target.value : x)) })} className={campo + " !p-1.5 font-bold"} />
                                              {b.colunas.length > 1 && <button type="button" className={btnPeq + " !text-rose-300"} title="Remover coluna" onClick={() => mudarBloco(bi, { colunas: b.colunas.filter((_, k) => k !== ci), linhas: b.linhas.map((l) => l.filter((_, k) => k !== ci)) })}>✕</button>}
                                            </div>
                                          </th>
                                        ))}
                                        <th />
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {b.linhas.map((l, li) => (
                                        <tr key={li}>
                                          {b.colunas.map((_, ci) => (
                                            <td key={ci}><input type="text" value={l[ci] ?? ""} data-tab-celula onChange={(e) => mudarBloco(bi, { linhas: b.linhas.map((x, r) => (r === li ? b.colunas.map((__, k) => (k === ci ? e.target.value : x[k] ?? "")) : x)) })} className={campo + " !p-1.5"} /></td>
                                          ))}
                                          <td><button type="button" className={btnPeq + " !text-rose-300"} title="Remover linha" onClick={() => mudarBloco(bi, { linhas: b.linhas.filter((_, r) => r !== li) })}>✕</button></td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button type="button" className={btnPeq} data-tab-add-linha onClick={() => mudarBloco(bi, { linhas: [...b.linhas, b.colunas.map(() => "")] })}>＋ Linha</button>
                                  <button type="button" className={btnPeq} onClick={() => mudarBloco(bi, { colunas: [...b.colunas, ""], linhas: b.linhas.map((l) => [...l, ""]) })}>＋ Coluna</button>
                                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-bold cursor-pointer">
                                    <input type="checkbox" checked={b.destacarUltima} onChange={(e) => mudarBloco(bi, { destacarUltima: e.target.checked })} className="accent-indigo-500" /> Destacar a última linha (total)
                                  </label>
                                </div>
                              </div>
                            )}

                            {b.tipo === "grafico" && (
                              <div className="space-y-2">
                                <input type="text" value={b.titulo} placeholder="Título do gráfico (opcional)" onChange={(e) => mudarBloco(bi, { titulo: e.target.value })} className={campo + " font-bold"} />
                                <div className="grid grid-cols-2 gap-1.5">
                                  <select value={b.estilo} onChange={(e) => mudarBloco(bi, { estilo: e.target.value as "barras" | "linha" | "horizontal" })} className={campo + " cursor-pointer"}><option value="barras">Barras</option><option value="linha">Linhas</option><option value="horizontal">Barras horizontais</option></select>
                                  <select value={b.formato} onChange={(e) => mudarBloco(bi, { formato: e.target.value as FormatoGrafico })} className={campo + " cursor-pointer"}><option value="moeda">Valores em R$</option><option value="numero">Número</option><option value="pct">Percentual</option></select>
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="text-[11px] border-separate border-spacing-1">
                                    <thead>
                                      <tr>
                                        <th className="text-left text-slate-500 font-bold">Período</th>
                                        {b.series.map((sr, k) => (
                                          <th key={k} className="min-w-[110px]">
                                            <div className="flex gap-1 items-center">
                                              <input type="text" value={sr.nome} onChange={(e) => mudarBloco(bi, { series: b.series.map((x, j) => (j === k ? { ...x, nome: e.target.value } : x)) })} className={campo + " !p-1.5 font-bold"} />
                                              <input type="color" value={/^#[0-9a-f]{6}$/i.test(sr.cor) ? sr.cor : "#111111"} onChange={(e) => mudarBloco(bi, { series: b.series.map((x, j) => (j === k ? { ...x, cor: e.target.value } : x)) })} className="w-7 h-7 rounded bg-slate-900 border border-slate-700 cursor-pointer p-0.5 shrink-0" title="Cor da série" />
                                              {b.series.length > 1 && <button type="button" className={btnPeq + " !text-rose-300"} title="Remover série" onClick={() => mudarBloco(bi, { series: b.series.filter((_, j) => j !== k) })}>✕</button>}
                                            </div>
                                          </th>
                                        ))}
                                        <th />
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {b.rotulos.map((r, i) => (
                                        <tr key={i}>
                                          <td><input type="text" value={r} onChange={(e) => mudarBloco(bi, { rotulos: b.rotulos.map((x, j) => (j === i ? e.target.value : x)) })} className={campo + " !p-1.5 !w-20"} /></td>
                                          {b.series.map((sr, k) => (
                                            <td key={`${k}-${sr.valores[i]}`}><input type="text" inputMode="decimal" defaultValue={String(sr.valores[i] ?? 0).replace(".", ",")} data-graf-valor
                                              onBlur={(e) => mudarBloco(bi, { series: b.series.map((x, j) => (j === k ? { ...x, valores: b.rotulos.map((_, q) => (q === i ? numeroDe(e.target.value) : x.valores[q] ?? 0)) } : x)) })} className={campo + " !p-1.5"} /></td>
                                          ))}
                                          <td><button type="button" className={btnPeq + " !text-rose-300"} title="Remover período" onClick={() => mudarBloco(bi, { rotulos: b.rotulos.filter((_, j) => j !== i), series: b.series.map((x) => ({ ...x, valores: x.valores.filter((_, j) => j !== i) })) })}>✕</button></td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <div className="flex gap-1.5">
                                  <button type="button" className={btnPeq} onClick={() => mudarBloco(bi, { rotulos: [...b.rotulos, ""], series: b.series.map((x) => ({ ...x, valores: [...x.valores, 0] })) })}>＋ Período</button>
                                  <button type="button" className={btnPeq} onClick={() => mudarBloco(bi, { series: [...b.series, { nome: `Série ${b.series.length + 1}`, cor: "#6366f1", valores: b.rotulos.map(() => 0) }] })}>＋ Série</button>
                                </div>
                              </div>
                            )}

                            {b.tipo === "cartao" && (
                              <div className="space-y-1.5" data-ed-cartao>
                                <input type="text" value={b.rotulo} placeholder="Rótulo (ex.: Faturamento bruto)" onChange={(e) => mudarBloco(bi, { rotulo: e.target.value })} className={campo} />
                                <input type="text" value={b.titulo} placeholder="Título (opcional)" onChange={(e) => mudarBloco(bi, { titulo: e.target.value })} className={campo + " font-bold"} />
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input type="text" value={b.valor} placeholder="Número grande" onChange={(e) => mudarBloco(bi, { valor: e.target.value })} className={campo + " font-bold"} />
                                  <input type="text" value={b.chip} placeholder="Etiqueta ao lado (ex.: Alta)" onChange={(e) => mudarBloco(bi, { chip: e.target.value })} className={campo} />
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <select value={b.tom} onChange={(e) => mudarBloco(bi, { tom: e.target.value as "pos" | "neg" | "neutro" })} className={campo + " cursor-pointer"}><option value="neutro">Etiqueta neutra</option><option value="pos">Etiqueta verde (alta)</option><option value="neg">Etiqueta vermelha (queda)</option></select>
                                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"><input type="checkbox" checked={b.escuro} onChange={(e) => mudarBloco(bi, { escuro: e.target.checked })} /> Fundo preto (destaque)</label>
                                </div>
                                <input type="text" value={b.detalhe} placeholder="Linha de detalhe (opcional)" onChange={(e) => mudarBloco(bi, { detalhe: e.target.value })} className={campo} />
                                <input type="text" key={`t${b.tags.join("|")}`} defaultValue={b.tags.join(", ")} placeholder="Etiquetas com contorno, separadas por vírgula (opcional)" onBlur={(e) => mudarBloco(bi, { tags: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} className={campo} />
                                <textarea value={b.texto} rows={3} placeholder="Texto (opcional). Entre [colchetes] aparece em vermelho, para preencher" onChange={(e) => mudarBloco(bi, { texto: e.target.value })} className={campo + " resize-y"} />
                              </div>
                            )}
                            {b.tipo === "lista" && (
                              <div className="space-y-1.5" data-ed-lista>
                                <input type="text" value={b.titulo} placeholder="Título da lista" onChange={(e) => mudarBloco(bi, { titulo: e.target.value })} className={campo + " font-bold"} />
                                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"><input type="checkbox" checked={b.numerada} onChange={(e) => mudarBloco(bi, { numerada: e.target.checked })} /> Numerada</label>
                                {b.itens.map((it, ii) => (
                                  <div key={ii} className="flex items-start gap-1.5">
                                    <div className="flex-1 space-y-1">
                                      <input type="text" value={it.titulo} placeholder={`Item ${ii + 1}`} onChange={(e) => mudarBloco(bi, { itens: b.itens.map((x, k) => (k === ii ? { ...x, titulo: e.target.value } : x)) })} className={campo + " font-bold"} />
                                      <input type="text" value={it.detalhe} placeholder="Detalhe / resultado (opcional)" onChange={(e) => mudarBloco(bi, { itens: b.itens.map((x, k) => (k === ii ? { ...x, detalhe: e.target.value } : x)) })} className={campo} />
                                    </div>
                                    <button type="button" className={btnPeq} title="Remover item" onClick={() => mudarBloco(bi, { itens: b.itens.filter((_, k) => k !== ii) })}>✕</button>
                                  </div>
                                ))}
                                <button type="button" className={btnPeq} data-lista-add onClick={() => mudarBloco(bi, { itens: [...b.itens, { titulo: "", detalhe: "" }] })}>＋ Item</button>
                              </div>
                            )}
                            {b.tipo === "progresso" && (
                              <div className="space-y-1.5">
                                <input type="text" value={b.rotulo} placeholder="Rótulo" onChange={(e) => mudarBloco(bi, { rotulo: e.target.value })} className={campo + " font-bold"} />
                                <div className="grid grid-cols-3 gap-1.5">
                                  <div><label className={rotuloCls}>Atingido</label><input key={`a${b.atual}`} type="text" inputMode="decimal" defaultValue={String(b.atual).replace(".", ",")} onBlur={(e) => mudarBloco(bi, { atual: numeroDe(e.target.value) })} className={campo} /></div>
                                  <div><label className={rotuloCls}>Meta / budget</label><input key={`m${b.meta}`} type="text" inputMode="decimal" defaultValue={String(b.meta).replace(".", ",")} onBlur={(e) => mudarBloco(bi, { meta: numeroDe(e.target.value) })} className={campo} /></div>
                                  <div><label className={rotuloCls}>Formato</label><select value={b.formato} onChange={(e) => mudarBloco(bi, { formato: e.target.value as FormatoGrafico })} className={campo + " cursor-pointer"}><option value="moeda">R$</option><option value="numero">Número</option><option value="pct">%</option></select></div>
                                </div>
                                <textarea value={b.texto} rows={2} placeholder="Texto sob a barra (opcional)" onChange={(e) => mudarBloco(bi, { texto: e.target.value })} className={campo + " resize-y"} />
                              </div>
                            )}

                            {b.tipo === "imagens" && (
                              <div className="space-y-2">
                                <input type="file" accept="image/*" multiple data-imagens-bloco
                                  onChange={async (e) => { const arq = Array.from(e.target.files || []); e.target.value = ""; const u = await enviarImagens(arq); if (u.length) adicionarUrls(bi, u); }}
                                  className="block w-full text-[11px] text-slate-400 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer" />
                                <div className="flex flex-wrap gap-2">
                                  {b.urls.map((u, ui) => (
                                    <div key={ui} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-700 bg-white">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={u} alt="" className="w-full h-full object-contain" />
                                      <button type="button" onClick={() => mudarBloco(bi, { urls: b.urls.filter((_, k) => k !== ui) })} className="absolute top-0 right-0 bg-black/70 text-white text-[10px] px-1 cursor-pointer">✕</button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className={btnPeq} data-add-bloco="metricas" onClick={() => adicionarBloco("metricas")}>＋ Métricas</button>
                          <button type="button" className={btnPeq} data-add-bloco="texto" onClick={() => adicionarBloco("texto")}>＋ Texto</button>
                          <button type="button" className={btnPeq} data-add-bloco="imagens" onClick={() => adicionarBloco("imagens")}>＋ Imagens</button>
                          <button type="button" className={btnPeq} data-add-bloco="tabela" onClick={() => adicionarBloco("tabela")}>＋ Tabela</button>
                          <button type="button" className={btnPeq} data-add-bloco="grafico" onClick={() => adicionarBloco("grafico")}>＋ Gráfico</button>
                          <button type="button" className={btnPeq} data-add-bloco="progresso" onClick={() => adicionarBloco("progresso")}>＋ Barra de progresso</button>
                          <button type="button" className={btnPeq} data-add-bloco="cartao" onClick={() => adicionarBloco("cartao")}>＋ Cartão</button>
                          <button type="button" className={btnPeq} data-add-bloco="lista" onClick={() => adicionarBloco("lista")}>＋ Lista</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
