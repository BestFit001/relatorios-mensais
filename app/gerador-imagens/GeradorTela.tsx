"use client";
// Gerador de imagens do anúncio: sobe as fotos do produto (até 10), escolhe a marca e o modelo (catálogo da Padronização IA) e o app monta as imagens do padrão
// cadastrado para a marca (tabela padroes_imagens: 5 no início, até 12). Medidas e benefícios vêm do modelo escolhido. As posições "cena de IA" ficam travadas até existir um serviço de geração de imagem configurado no servidor.

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import JSZip from "jszip";
import Navbar from "../components/Navbar";
import {
  MAX_FOTOS, MAX_POSICOES, ROTULO_LAYOUT, canvasParaBlob, carregarFoto, extrasValidos, registrarRecorte, temRecorte, carregarImagem, fotosDaPosicao, montarImagem, nomeDoArquivoImagem, normalizarPadrao, novaPosicao, padraoInicial, renumerarPosicoes, marcaDoPadrao, separarMarcaDoPadrao, ROTULO_CATEGORIA, type CategoriaProduto,
  type CaixaFrac, type Foto, type FundoModo, type LayoutImagem, type LogoPosicao, type MedidasProduto, type PadraoImagem,
} from "../../lib/imagensAnuncio";
import { extrairQuadros, quadrosIniciais, type Quadro } from "../../lib/videoQuadros";
import { MAX_COLUNAS, MAX_LINHAS, TABELA_EXEMPLO, TABELA_VAZIA, normalizarTabela, tabelaPronta, type TabelaTamanhos } from "../../lib/tabelaTamanhos";
import { MAX_EXTRAS, textoMedida, type EdicaoMedidas, type TipografiaMedidas } from "../../lib/guiaMedidas";
import { mesclarEnquadre, limitar, type AjusteEnquadre } from "../../lib/enquadreImagem";
import { MARCA_PADRAO, TABELA_CATALOGO, chaveProduto, gravarNoCatalogo, linhasUnicas, modelosDaPlanilha } from "../../lib/produtosImagens";
import { PROMPT_CENA_PESSOA, PROMPT_NEGATIVO_CENA, montarPromptCena, promptMelhorarLogo, type RefsDoPedido } from "../../lib/promptCena";
import { chavePaiDe } from "../../lib/dimensoesPeso";
import EnviarImagensTiny, { type ResumoEnvio } from "./EnviarImagensTiny";
import { variacoesDoCadastro } from "../../lib/tinyProduto";
import { adotarFotos, baixarFoto, excluirFotosDoBanco, listarFotosDoProduto, salvarFotoNoBanco, type FotoBanco } from "../../lib/bancoImagens";
import { atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa, useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import { MAX_BENEFICIOS, dividirTitulo, normalizarBeneficios, type BeneficioModelo } from "../../lib/beneficiosModelo";

const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");

/** dbId/produtoId: a foto já está guardada no banco de imagens (e de qual produto). */
interface FotoEnviada extends Foto { url: string; nome: string; dbId?: string; dbCaminho?: string; produtoId?: string | null }
/** Variação do produto escolhido (SKU completo + rótulo da grade, ex.: "Preta"). Cada variação tem as próprias fotos e imagens geradas. */
interface VariacaoGerador { sku: string; rotulo: string }
interface ContextoVariacao { fotos: FotoEnviada[]; resultados: Resultado[]; geradasDb: Map<number, FotoBanco> }
interface GuiaUsado { foto: number; corpo: CaixaFrac; limpo: boolean; fator: number }
interface Resultado { posicao: number; nome: string; arquivo: string; url?: string; blob?: Blob; largura: number; altura: number; travada?: string; erro?: string; guia?: GuiaUsado; aviso?: string; logoMelhorada?: boolean; montagem?: boolean; layout?: LayoutImagem; fotoUsada?: number; tamanhoAuto?: number }
interface ModeloLinha { enviado_tiny_em?: string | null; texto_logo?: string | null; medidas_extras?: any; tabela_tamanhos?: any; id: string; titulo: string; marca: string; sku: string | null; categoria: string | null; altura: number | null; largura: number | null; comprimento: number | null; descricao_complementar: string | null; descricao_seo: string | null; linha1?: string | null; linha2?: string | null; capacidade?: string | null; beneficios?: any }
interface ProdutoLista { id: string; chave: string; titulo: string; marca: string; sku: string | null; categoria: string | null; altura: number | null; largura: number | null; comprimento: number | null; beneficios: any; preco?: number | null; ncm?: string | null; qtd_variacoes?: number | null; enviado_tiny_em?: string | null }
interface DadosModelo { linha1: string; linha2: string; beneficios: BeneficioModelo[] }
const DADOS_VAZIOS: DadosModelo = { linha1: "", linha2: "", beneficios: [] };
interface AjusteMedidas { foto?: number; corpo?: CaixaFrac; edicao?: EdicaoMedidas; enquadre?: AjusteEnquadre }
type Detalhe = FotoEnviada & { base64: string; mime: string; posicoes: number[] | null }   // posicoes: em quais imagens (Cena IA) entra; null = em todas
interface StatusIA { configurado: boolean; mensagem: string }

const ROTULO_LOGO: Record<LogoPosicao, string> = {
  superior_esquerdo: "Canto superior esquerdo", superior_direito: "Canto superior direito", inferior_esquerdo: "Canto inferior esquerdo",
  inferior_direito: "Canto inferior direito", centro_inferior: "Centro, embaixo",
};

/** Recorta (cover) a imagem gerada para o tamanho exato da posição e devolve em JPEG. */
async function ajustarAoTamanho(blob: Blob, largura: number, altura: number): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas"); c.width = largura; c.height = altura;
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, largura, altura);
  const k = Math.max(largura / bmp.width, altura / bmp.height), w = bmp.width * k, h = bmp.height * k;
  ctx.drawImage(bmp, (largura - w) / 2, (altura - h) / 2, w, h);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("não consegui converter a imagem"))), "image/jpeg", 0.92));
}

/** Quadros do vídeo que entram como referência extra na Cena (IA); as fotos da posição vão primeiro. */
const MAX_QUADROS_REF = 4;
const MAX_DETALHES = 2; // fotos de close da etiqueta/logo enviadas como referência extra
const QUADROS_INICIAIS = 2;

const campo = "bg-[#0d0f18] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white w-full";
const botao = "px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

/** Foto reduzida (máx. 1024 px) em base64, para mandar de referência ao serviço de imagem. */
/** Imagem montada (blob) reduzida e em base64, para mandar como referência à IA. */
async function blobReduzido(blob: Blob, maxLado = 1280, qualidade = 0.9): Promise<{ base64: string; mime: string }> {
  const bmp = await createImageBitmap(blob); const k = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return { base64: c.toDataURL("image/jpeg", qualidade).split(",")[1], mime: "image/jpeg" };
}
function fotoReduzida(f: Foto, maxLado = 1024, qualidade = 0.85): { base64: string; mime: string } {
  const k = Math.min(1, maxLado / Math.max(f.largura, f.altura));
  const c = document.createElement("canvas"); c.width = Math.round(f.largura * k); c.height = Math.round(f.altura * k);
  c.getContext("2d")!.drawImage(f.img, 0, 0, c.width, c.height);
  return { base64: c.toDataURL("image/jpeg", qualidade).split(",")[1], mime: "image/jpeg" };
}

/** Controle deslizante com nome e valor; o número ao lado também pode ser digitado. Usado na edição das imagens. */
function Desliza({ rot, id, min, max, valor, unidade = "%", onMudar }: { rot: string; id: string; min: number; max: number; valor: number; unidade?: string; onMudar: (v: number) => void }) {
  const atual = Math.min(max, Math.max(min, Math.round(valor)));
  const [txt, setTxt] = useState(String(atual));
  useEffect(() => { if (Number(txt) !== atual) setTxt(String(atual)); }, [atual]); // mudou por fora (arrastar a imagem, voltar ao automático)
  return (
    <label className="flex items-center gap-2">
      <span className="w-28 shrink-0">{rot}</span>
      <input data-gi-ed={id} type="range" min={min} max={max} value={atual} onChange={(e) => onMudar(Number(e.target.value))} className="flex-1" />
      <span className="flex items-center gap-0.5 text-gray-400">
        <input data-gi-num={id} type="number" min={min} max={max} value={txt} aria-label={`${rot} (número)`}
          onChange={(e) => { setTxt(e.target.value); if (e.target.value !== "" && Number.isFinite(Number(e.target.value))) onMudar(limitar(Number(e.target.value), min, max)); }}
          onBlur={() => setTxt(String(atual))}
          className="w-14 bg-[#0d0f18] border border-gray-700 rounded px-1 py-0.5 text-right tabular-nums text-gray-200" />{unidade}
      </span>
    </label>
  );
}

/** Texto digitado → número em cm. Aceita "3,5", "3.5" e "3,5 cm". Vazio = sem medida; texto que não é número = null (mantém o anterior). */
function lerMedida(t: string): number | null | undefined {
  const limpo = t.replace(/cm\s*$/i, "").trim().replace(",", ".");
  if (limpo === "") return null;
  const n = Number(limpo);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
/** Campo de medida que guarda o que a pessoa digita (para dar para escrever "3," antes do "5") e só entrega o número. */
function CampoMedida({ valor, onMudar, ...resto }: { valor: number | null | undefined; onMudar: (n: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const mostrar = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
  const [txt, setTxt] = useState(mostrar(valor));
  useEffect(() => { const atual = lerMedida(txt); if ((valor ?? null) !== (atual === undefined ? null : atual)) setTxt(mostrar(valor)); }, [valor]); // mudou por fora (outro modelo, medidas do SKU)
  return <input {...resto} inputMode="decimal" value={txt}
    onChange={(e) => { const t = e.target.value.replace(/[^0-9.,]/g, ""); setTxt(t); const n = lerMedida(t); if (n !== undefined) onMudar(n); }} />;
}

/** Foto para o recorte do Canva: até 2400 px no lado maior, em JPEG, reduzindo a qualidade até caber no limite do envio (~4 MB em base64). */
function fotoParaRecorte(f: Foto): { base64: string; mime: string } {
  const k = Math.min(1, 2400 / Math.max(f.largura, f.altura));
  const c = document.createElement("canvas"); c.width = Math.round(f.largura * k); c.height = Math.round(f.altura * k);
  c.getContext("2d")!.drawImage(f.img, 0, 0, c.width, c.height);
  let b64 = "";
  for (const q of [0.92, 0.85, 0.75, 0.6]) { b64 = c.toDataURL("image/jpeg", q).split(",")[1]; if (b64.length <= 3_800_000) break; }
  return { base64: b64, mime: "image/jpeg" };
}

/** Gerador de imagens. `embutido`: sub-aba de Novos Cadastros (sem menu nem moldura). O envio ao Tiny fica no fim desta tela ("Enviar para o Tiny") e em Novos cadastros ("Enviar ao Tiny (API)"). */
export default function GeradorImagensPage({ embutido = false, modo = "imagens", recarregar = 0, onCatalogoAtualizado }: { embutido?: boolean; modo?: "imagens"; recarregar?: number; onCatalogoAtualizado?: () => void }) {
  const [abaInterna, setAba] = useState<"gerar" | "padrao">("gerar");
  const aba = abaInterna;
  const [produtos, setProdutos] = useState<ProdutoLista[]>([]);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [marcas, setMarcas] = useState<string[]>([]);
  const [marca, setMarca] = useState("");
  const [categoria, setCategoria] = useState<CategoriaProduto>("acessorio");   // acessório ou roupa: cada marca tem um padrão de imagens para cada
  const chavePadrao = marca ? marcaDoPadrao(marca, categoria) : "";
  const [novaMarca, setNovaMarca] = useState("");
  const [padroes, setPadroes] = useState<PadraoImagem[]>([]);
  const [statusIA, setStatusIA] = useState<StatusIA>({ configurado: false, mensagem: "Verificando o serviço de imagem…" });
  const [quadros, setQuadros] = useState<Quadro[]>([]);
  const [quadrosSel, setQuadrosSel] = useState<number[]>([]);
  const [detalhes, setDetalhes] = useState<Detalhe[]>([]);
  const [textoLogo, setTextoLogo] = useState("");
  const [tabela, setTabela] = useState<TabelaTamanhos>(TABELA_VAZIA);   // imagem de medidas de roupa: tabela de tamanhos do produto
  const tabelaRef = useRef(tabela); tabelaRef.current = tabela;
  const mudarTabela = (f: (t: TabelaTamanhos) => TabelaTamanhos) => setTabela((t) => f(t));
  /** A imagem desta posição sai como tabela de tamanhos? (posição "Tabela de tamanhos", ou "Foto com guia de medidas" quando o produto tem a tabela ligada) */
  const ehTabela = (posicao: number) => { const q = padroes.find((x) => x.posicao === posicao); return !!q && (q.layout === "tabela_tamanhos" || (q.layout === "medidas" && tabelaPronta(tabela))); };
  const [lendoVideo, setLendoVideo] = useState(false);
  const [canva, setCanva] = useState<{ chaves: boolean; conectado: boolean; mensagem: string }>({ chaves: false, conectado: false, mensagem: "Verificando o Canva…" });
  const [fotos, setFotos] = useState<FotoEnviada[]>([]);
  const [sku, setSku] = useState("");
  const [medidas, setMedidas] = useState<MedidasProduto>({});
  const [resultados, setResultados] = useState<Resultado[]>([]);
  // banco de imagens: fotos e imagens geradas ficam guardadas por produto até serem excluídas em Finalizados
  const [versaoFotos, setVersaoFotos] = useState(0);        // sobe quando o banco muda (a aba Subir relê a lista)
  const [salvandoFotos, setSalvandoFotos] = useState(0);    // quantas estão sendo guardadas agora
  const salvoBlobs = useRef(new WeakSet<Blob>());           // imagens geradas já guardadas (ou em guarda)
  const geradasDb = useRef(new Map<number, FotoBanco>());  // posição -> imagem guardada
  const modeloIdRef = useRef<string | null>(null);
  // variações: cada uma tem as próprias fotos e imagens; trocar de variação guarda o que está na tela e traz o da escolhida
  const [variacoesProduto, setVariacoesProduto] = useState<VariacaoGerador[]>([]);
  const [variacaoAtiva, setVariacaoAtiva] = useState("");            // "" = produto como um todo
  const variacaoRef = useRef("");
  const contextos = useRef(new Map<string, ContextoVariacao>());
  const resultadosRef = useRef<Resultado[]>([]);
  const [contagemVar, setContagemVar] = useState<Record<string, { fotos: number; imagens: number }>>({});
  const [emLote, setEmLote] = useState("");                           // andamento da geração de todas as variações
  const fotosRef = useRef<FotoEnviada[]>([]);
  const [ajustes, setAjustes] = useState<Record<number, AjusteMedidas>>({});
  const ajustesRef = useRef<Record<number, AjusteMedidas>>({}); // espelho síncrono de `ajustes` (vários movimentos do controle seguidos)
  const seqAjuste = useRef<Record<number, number>>({}); // só o último pedido de cada imagem vale
  const [regerando, setRegerando] = useState<number | null>(null);
  const logosCache = useRef(new Map<string, Foto>());
  const recortesEmCurso = useRef(new Map<object, Promise<void>>()); // fotos que estão sendo recortadas no Canva
  const avisosRecorte = useRef(new Set<string>());
  const [modelos, setModelos] = useState<ModeloLinha[]>([]);
  const [modeloId, setModeloId] = useState("");
  const [dadosModelo, setDadosModelo] = useState<DadosModelo>(DADOS_VAZIOS);
  const [qtdBeneficios, setQtdBeneficios] = useState(4);
  const [fotoBeneficios, setFotoBeneficios] = useState(0);   // 0 = automática; senão, o número da foto usada na imagem de benefícios
  const fotoBeneficiosRef = useRef(0);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [fotosCena, setFotosCena] = useState<Record<number, number[]>>({});   // Cena (IA): quais fotos (1..N) vão como referência, por imagem; vazio = automático

  // Lista de Imagens: só os produtos já criados no Tiny (têm tiny_id) e que ainda não tiveram as fotos enviadas (não estão em Finalizados).
  // "Mostrar todo o catálogo" traz também os cadastros antigos, que não passaram pela criação via API.
  const [todoCatalogo, setTodoCatalogo] = useState(false);
  // produtos que já existem no Tiny ficam sempre na lista, inclusive os que já tiveram as fotos enviadas (dá para refazer; o app pergunta antes de substituir)
  const aguardando = (q: any) => (todoCatalogo ? q : q.not("tiny_id", "is", null));
  const [avisoEnvio, setAvisoEnvio] = useState<(ResumoEnvio & { titulo: string }) | null>(null);
  async function carregarMarcas(manter?: string) {
    const [a, b] = await Promise.all([aguardando(supabase.from(TABELA_CATALOGO).select("marca")), supabase.from("padroes_imagens").select("marca")]);
    const todas = new Map<string, string>();
    for (const l of [...(a.data || []), ...(b.data || [])]) { const m = separarMarcaDoPadrao(String((l as any).marca || "")).marca; if (m && !todas.has(m.toLowerCase())) todas.set(m.toLowerCase(), m); }
    const lista = [...todas.values()].sort((x, y) => x.localeCompare(y, "pt-BR"));
    setMarcas(lista);
    if (manter && !lista.some((m) => m.toLowerCase() === manter.toLowerCase())) setMarcas([...lista, manter]);
  }
  async function carregarPadroes(m: string, cat: CategoriaProduto = categoria) {
    if (!m) { setPadroes([]); return; }
    const { data, error } = await supabase.from("padroes_imagens").select("*").ilike("marca", marcaDoPadrao(m, cat)).order("posicao");
    if (error) { setMsg("Não consegui ler o padrão da marca: " + error.message); return; }
    setPadroes((data || []).map(normalizarPadrao));
  }
  useEffect(() => {
    carregarMarcas();
    fetch("/api/gerar-cena-ia").then((r) => r.json()).then((s) => setStatusIA({ configurado: !!s.configurado, mensagem: String(s.mensagem || "") })).catch(() => setStatusIA({ configurado: false, mensagem: "Travado: não consegui consultar o serviço de imagem." }));
  }, []);
  useEffect(() => {
    fetch("/api/canva/status").then((r) => r.json()).then((s) => setCanva({ chaves: !!s.chaves, conectado: !!s.conectado, mensagem: String(s.mensagem || "") })).catch(() => setCanva({ chaves: false, conectado: false, mensagem: "Não consegui consultar o Canva." }));
    const q = new URLSearchParams(window.location.search);
    if (q.get("canva")) {
      setMsg(q.get("canva") === "ok" ? "Canva conectado. Agora a posição “Cena (IA)” pode gerar imagens." : "Não consegui conectar o Canva: " + (q.get("motivo") || "tente de novo."));
      q.delete("canva"); q.delete("motivo");
      window.history.replaceState(null, "", window.location.pathname + (q.toString() ? "?" + q.toString() : ""));
    }
  }, []);
  // Atalho vindo de outra tela (ex.: Correção de anúncios): /produtos?aba=imagens&produto=<id no catálogo> abre o produto já selecionado
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get("produto");
    if (!id) return;
    (async () => {
      const { data } = await supabase.from(TABELA_CATALOGO).select("id,marca").eq("id", id).maybeSingle();
      q.delete("produto"); window.history.replaceState(null, "", window.location.pathname + (q.toString() ? "?" + q.toString() : ""));
      if (!data) { setMsg("Não achei esse produto no catálogo para abrir."); return; }
      const m = String((data as any).marca || MARCA_PADRAO);
      await carregarMarcas(m);
      escolherDepois.current = String((data as any).id);
      if (marca.toLowerCase() !== m.toLowerCase()) setMarca(m); else await carregarModelos(m, true);
    })();
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  async function escolherVideo(e: React.ChangeEvent<HTMLInputElement>) {
    const arq = e.target.files?.[0]; e.target.value = "";
    if (!arq) return;
    setLendoVideo(true); setMsg(""); setQuadros([]); setQuadrosSel([]);
    try { const q = await extrairQuadros(arq, 12); setQuadros(q); setQuadrosSel(quadrosIniciais(q.length, QUADROS_INICIAIS)); }
    catch (err: any) { setMsg("Não consegui tirar os quadros do vídeo: " + (err?.message || err)); }
    setLendoVideo(false);
  }
  async function escolherDetalhes(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(e.target.files || []).filter((a) => /^image\/(jpeg|png|webp)$/.test(a.type)); e.target.value = "";
    const livres = MAX_DETALHES - detalhes.length;
    if (!arquivos.length || livres <= 0) return;
    try {
      const novas: Detalhe[] = [];
      for (const a of arquivos.slice(0, livres)) { const f = await carregarFoto(a); novas.push({ ...f, nome: a.name, ...fotoReduzida(f, 1280, 0.9), posicoes: null }); }
      setDetalhes((l) => [...l, ...novas]);
    } catch (err: any) { setMsg("Não consegui abrir a foto de detalhe: " + (err?.message || err)); }
  }
  function alternarQuadro(i: number) {
    setQuadrosSel((l) => (l.includes(i) ? l.filter((x) => x !== i) : l.length >= MAX_QUADROS_REF ? l : [...l, i].sort((a, b) => a - b)));
  }
  async function conectarCanva() {
    try {
      const r = await fetch("/api/canva/conectar", { method: "POST" });
      const j = await r.json();
      if (!r.ok || !j.url) { setMsg("Não consegui iniciar a conexão com o Canva: " + (j.erro || r.status)); return; }
      window.location.href = j.url;
    } catch (e: any) { setMsg("Não consegui iniciar a conexão com o Canva: " + (e?.message || e)); }
  }
  /** Gera a cena pelo Canva: abre o job, consulta até ficar pronto e baixa a imagem (ajustada ao tamanho da posição). */
  async function cenaPeloCanva(prompt: string, refs: { base64: string; mime: string }[], largura: number, altura: number): Promise<Blob> {
    const r = await fetch("/api/canva/cena", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, fotos: refs, largura, altura }) });
    const j = await r.json();
    if (!r.ok) { if (j.desconectado) setCanva((c) => ({ ...c, conectado: false, mensagem: j.erro })); throw new Error(String(j.erro || "o Canva não aceitou o pedido")); }
    const fim = Date.now() + 180_000;
    for (;;) {
      if (Date.now() > fim) throw new Error("o Canva demorou demais para gerar a imagem");
      await new Promise((ok) => setTimeout(ok, 3000));
      const s = await (await fetch(`/api/canva/cena?job=${encodeURIComponent(j.jobId)}`)).json();
      if (s.status === "falhou") throw new Error(String(s.mensagem || "o Canva não conseguiu gerar a imagem"));
      if (s.status === "pronto") break;
      if (s.erro) throw new Error(String(s.erro));
    }
    const img = await fetch(`/api/canva/cena?job=${encodeURIComponent(j.jobId)}&baixar=1`);
    if (!img.ok) throw new Error("não consegui baixar a imagem pronta");
    return await ajustarAoTamanho(await img.blob(), largura, altura);
  }
  useEffect(() => { setResultados([]); carregarPadroes(marca); carregarModelos(marca); }, [marca]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setResultados([]); carregarPadroes(marca, categoria); }, [categoria]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── produto (catálogo da Padronização IA): medidas e benefícios ─────────
  async function carregarProdutos() {
    const { data, error } = await supabase.from(TABELA_CATALOGO).select("id,chave,titulo,marca,sku,categoria,altura,largura,comprimento,beneficios,preco,ncm,qtd_variacoes,enviado_tiny_em").order("marca").order("titulo");
    if (error) { setMsg("Não consegui ler a lista de produtos: " + error.message); return; }
    setProdutos((data || []) as ProdutoLista[]);
  }
  useEffect(() => { carregarProdutos(); }, []);
  useEffect(() => { modeloIdRef.current = modeloId || null; }, [modeloId]);
  fotosRef.current = fotos;
  resultadosRef.current = resultados;
  // a tela única avisa quando o catálogo mudou em outra sub-aba (cadastro novo, importação na Padronização)
  useEffect(() => { carregarMarcas(marca); if (marca) carregarModelos(marca, true); }, [todoCatalogo]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (recarregar) { carregarProdutos(); carregarMarcas(marca); if (marca) carregarModelos(marca, true); } }, [recarregar]);
  const pedidoModelos = useRef(0);   // a última chamada vence: uma resposta atrasada (marca antiga) não pode apagar a lista da marca nova
  async function carregarModelos(m: string, manter = false) {
    const meu = ++pedidoModelos.current;
    if (!manter) { setModeloId(""); setDadosModelo(DADOS_VAZIOS); }
    if (!m) { setModelos([]); return; }
    const { data, error } = await aguardando(supabase.from(TABELA_CATALOGO).select("id,enviado_tiny_em,titulo,marca,sku,categoria,altura,largura,comprimento,descricao_complementar,descricao_seo,linha1,linha2,capacidade,beneficios,medidas_extras,tabela_tamanhos,texto_logo").ilike("marca", m)).order("titulo");
    if (meu !== pedidoModelos.current) return;
    if (error) { setMsg("Não consegui ler os produtos do catálogo: " + error.message); setModelos([]); return; }
    setModelos((data || []) as ModeloLinha[]);
  }
  const modeloAtual = useMemo(() => modelos.find((x) => x.id === modeloId) || null, [modelos, modeloId]);

  // ───────── produto do Tiny pelo SKU: traz dados e variações para o catálogo e já escolhe o produto ─────────
  const [skuTiny, setSkuTiny] = useState("");
  const [buscandoTiny, setBuscandoTiny] = useState(false);
  const [candidatosTiny, setCandidatosTiny] = useState<{ id: number; sku: string; nome: string }[]>([]);
  const [avisoTiny, setAvisoTiny] = useState<{ ok: boolean; texto: string } | null>(null);
  const escolherDepois = useRef<string | null>(null);     // produto a escolher assim que a lista de modelos da marca chegar
  useTarefaDoEstado(buscandoTiny ? "Buscando o produto no Tiny…" : "", "Gerador de imagens: produto do Tiny");
  useEffect(() => {
    const id = escolherDepois.current;
    if (id && modelos.some((x) => x.id === id)) { escolherDepois.current = null; escolherModelo(id); }
  }, [modelos]);   // eslint-disable-line react-hooks/exhaustive-deps
  async function buscarNoTiny(idTiny?: number) {
    const termo = skuTiny.trim();
    if (!idTiny && termo.length < 2) { setAvisoTiny({ ok: false, texto: "Digite o SKU do produto (ou parte do nome)." }); return; }
    setBuscandoTiny(true); setAvisoTiny(null); setCandidatosTiny([]);
    try {
      const r = await fetch("/api/tiny-produtos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "modelo", termo, id: idTiny, email: emailLogado() }) });
      const j: any = await r.json().catch(() => ({}));
      if (j?.candidatos) { setCandidatosTiny(j.candidatos); setAvisoTiny({ ok: true, texto: "Achei mais de um produto: clique no que você quer." }); return; }
      if (!r.ok || !j?.modelo) { setAvisoTiny({ ok: false, texto: String(j?.erro || `O Tiny não respondeu (erro ${r.status}).`) }); return; }
      const m = j.modelo;
      const linhas = linhasUnicas(modelosDaPlanilha(m.linhas || []).modelos);
      if (!linhas.length) { setAvisoTiny({ ok: false, texto: "O Tiny devolveu o produto sem título: não consegui usá-lo." }); return; }
      // o Tiny às vezes vem sem marca (vira BEST FIT): se o produto já está no catálogo com outra marca, essa marca fica
      if (!String(m.marca || "").trim()) {
        const { data: ja } = await supabase.from(TABELA_CATALOGO).select("marca").or(`sku.eq.${linhas[0].sku || "__sem_sku__"},chave.eq.${linhas[0].chave}`).limit(1);
        const marcaJa = String(ja?.[0]?.marca || "").trim();
        if (marcaJa && marcaJa.toLowerCase() !== MARCA_PADRAO.toLowerCase()) { linhas[0].marca = marcaJa; linhas[0].chave = chaveProduto(linhas[0].titulo, marcaJa); }
      }
      const g = await gravarNoCatalogo(supabase, linhas);
      if (g.erro) { setAvisoTiny({ ok: false, texto: "Não consegui guardar o produto no catálogo: " + g.erro }); return; }
      let id = ""; let marcaDoProduto = String(linhas[0].marca || MARCA_PADRAO);
      const achou = async (coluna: "sku" | "chave", valor: string | null) => { if (!valor) return; const { data } = await supabase.from(TABELA_CATALOGO).select("id,marca").eq(coluna, valor).limit(1); if (data?.[0]) { id = String(data[0].id); marcaDoProduto = String(data[0].marca || marcaDoProduto); } };
      await achou("sku", linhas[0].sku); if (!id) await achou("chave", linhas[0].chave);
      if (id && m.id) await supabase.from(TABELA_CATALOGO).update({ tiny_id: String(m.id), enviado_tiny_em: null }).eq("id", id);   // já existe no Tiny: entra (ou volta) na lista de Imagens
      if (!id) { setAvisoTiny({ ok: false, texto: "Guardei o produto, mas não consegui abri-lo. Escolha-o na lista de produtos." }); return; }
      await carregarProdutos(); onCatalogoAtualizado?.(); await carregarMarcas(marcaDoProduto);
      escolherDepois.current = id;
      if (marca.toLowerCase() !== marcaDoProduto.toLowerCase()) setMarca(marcaDoProduto); else await carregarModelos(marcaDoProduto, true);
      setAvisoTiny({ ok: true, texto: `${m.titulo} (SKU ${m.sku}) trazido do Tiny: ${m.variacoes ? `${m.variacoes} variação(ões)` : "produto simples"}${m.categoria ? ` · categoria ${m.categoria}` : ""}. Já está selecionado abaixo.` });
    } catch (e: any) { setAvisoTiny({ ok: false, texto: "Erro ao buscar no Tiny: " + (e?.message || e) }); }
    finally { setBuscandoTiny(false); }
  }
  /** Liga ao produto as fotos que a pessoa subiu antes de escolhê-lo, tira da tela as de outro produto (continuam guardadas) e traz de volta o que já estava guardado. */
  async function vincularERestaurar(id: string, variacao = "") {
    try {
      const atuais = fotosRef.current;
      const avulsas = atuais.filter((f) => f.dbId && !f.produtoId);
      if (avulsas.length) await adotarFotos(supabase, avulsas.map((f) => f.dbId!), id);
      setFotos((l) => l.flatMap((f) => { if (f.produtoId && f.produtoId !== id) { URL.revokeObjectURL(f.url); return []; } return [f.dbId && !f.produtoId ? { ...f, produtoId: id } : f]; }));
      const guardadas = (await listarFotosDoProduto(supabase, id)).filter((x) => (x.variacao_sku || "") === variacao);
      if (modeloIdRef.current !== id || variacaoRef.current !== variacao) return;
      const jaTem = new Set(atuais.map((f) => f.dbId).filter(Boolean));
      const novas: FotoEnviada[] = [];
      for (const g of guardadas.filter((x) => x.origem === "original" && !jaTem.has(x.id)).slice(0, Math.max(0, MAX_FOTOS - (atuais.length - atuais.filter((f) => f.produtoId && f.produtoId !== id).length)))) {
        const f = await carregarFoto(await baixarFoto(g)); novas.push({ ...f, nome: g.nome, dbId: g.id, dbCaminho: g.caminho, produtoId: id });
      }
      const geradas: Resultado[] = [];
      for (const g of guardadas.filter((x) => x.origem === "gerada" && x.posicao !== null)) {
        const arq = await baixarFoto(g); const f = await carregarFoto(arq);
        salvoBlobs.current.add(arq); geradasDb.current.set(g.posicao as number, g);
        geradas.push({ posicao: g.posicao as number, nome: padroes.find((p) => p.posicao === g.posicao)?.nome || `Imagem ${g.posicao}`, arquivo: g.nome, url: f.url, blob: arq, largura: f.largura, altura: f.altura } as Resultado);
      }
      if (modeloIdRef.current !== id || variacaoRef.current !== variacao) return;
      if (novas.length) { fotosRef.current = [...fotosRef.current, ...novas]; setFotos((l) => [...l, ...novas]); }
      if (geradas.length) { const ord = geradas.sort((a, b) => a.posicao - b.posicao); resultadosRef.current = ord; setResultados(ord); }
      if (novas.length || geradas.length) setMsg(`Recuperei do banco de imagens ${novas.length} foto(s) e ${geradas.length} imagem(ns) gerada(s) deste produto.`);
    } catch (e: any) { setMsg("Não consegui ler as fotos guardadas deste produto: " + (e?.message || e)); }
  }
  /** Variações do produto escolhido (do cadastro que veio da planilha ou da API do Tiny). */
  async function carregarVariacoes(id: string) {
    setVariacoesProduto([]);
    if (!id) return;
    const { data } = await supabase.from(TABELA_CATALOGO).select("cadastro_tiny").eq("id", id).limit(1);
    if (modeloIdRef.current !== id) return;
    const lista = variacoesDoCadastro((data as any[])?.[0]?.cadastro_tiny).map((v) => ({ sku: v.sku, rotulo: Object.values(v.grade).join(" · ") || v.sku }));
    setVariacoesProduto(lista);
  }
  /** Troca a variação em edição: guarda fotos e imagens da atual e traz as da escolhida (da memória ou do banco de imagens). */
  async function trocarVariacao(nova: string) {
    if (nova === variacaoRef.current) return;
    contextos.current.set(variacaoRef.current, { fotos: fotosRef.current, resultados: resultadosRef.current, geradasDb: geradasDb.current });
    variacaoRef.current = nova; setVariacaoAtiva(nova);
    setMsg(""); setAjustes({}); ajustesRef.current = {}; seqAjuste.current = {}; setFotosCena({}); setFotoBeneficios(0); fotoBeneficiosRef.current = 0;
    const guardado = contextos.current.get(nova);
    if (guardado) { fotosRef.current = guardado.fotos; setFotos(guardado.fotos); resultadosRef.current = guardado.resultados; setResultados(guardado.resultados); geradasDb.current = guardado.geradasDb; return; }
    fotosRef.current = []; setFotos([]); resultadosRef.current = []; setResultados([]); geradasDb.current = new Map();
    if (modeloIdRef.current) await vincularERestaurar(modeloIdRef.current, nova);
  }
  /** Quantas fotos e imagens geradas cada variação já tem guardadas (para os rótulos do seletor). */
  async function atualizarContagem() {
    const id = modeloIdRef.current; if (!id) { setContagemVar({}); return; }
    try {
      const todas = await listarFotosDoProduto(supabase, id);
      if (modeloIdRef.current !== id) return;
      const c: Record<string, { fotos: number; imagens: number }> = {};
      todas.forEach((f) => { const k = f.variacao_sku || ""; c[k] = c[k] || { fotos: 0, imagens: 0 }; if (f.origem === "gerada") c[k].imagens++; else c[k].fotos++; });
      setContagemVar(c);
    } catch { /* o rótulo só fica sem número */ }
  }
  useEffect(() => { atualizarContagem(); }, [modeloId, versaoFotos]);   // eslint-disable-line react-hooks/exhaustive-deps
  async function escolherModelo(id: string) {
    setModeloId(id); setMsg(""); setResultados([]);
    modeloIdRef.current = id || null; geradasDb.current = new Map();
    contextos.current = new Map(); variacaoRef.current = ""; setVariacaoAtiva(""); setFotosCena({});
    carregarVariacoes(id);
    if (id) vincularERestaurar(id);
    const m = modelos.find((x) => x.id === id);
    if (!m) { setDadosModelo(DADOS_VAZIOS); return; }
    const num = (v: any) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    setSku(m.sku || "");
    setTextoLogo(String(m.texto_logo || ""));
    setTabela(normalizarTabela(m.tabela_tamanhos) || TABELA_VAZIA);
    setCategoria(normalizarTabela(m.tabela_tamanhos)?.ativa ? "roupa" : "acessorio");
    setMedidas((a) => ({ ...a, altura: num(m.altura), largura: num(m.largura), comprimento: num(m.comprimento), capacidade: "", extras: Array.isArray(m.medidas_extras) ? m.medidas_extras.map((x: any) => ({ nome: String(x?.nome ?? ""), valor: String(x?.valor ?? "") })) : [] }));
    const t = dividirTitulo(m.titulo, m.marca);
    const benef = normalizarBeneficios(m.beneficios);
    if (m.linha1 || m.linha2 || benef.length || m.capacidade) {
      setDadosModelo({ linha1: String(m.linha1 || t.linha1), linha2: String(m.linha2 || t.linha2), beneficios: benef });
      setMedidas((a) => ({ ...a, capacidade: String(m.capacidade || "") }));
    } else setDadosModelo({ linha1: t.linha1, linha2: t.linha2, beneficios: [] });
  }
  /** Acessório ou roupa: muda o padrão de imagens usado e, com um produto aberto, o tipo do produto (roupa liga a tabela de tamanhos). */
  function mudarCategoria(c: CategoriaProduto) {
    setCategoria(c);
    const atual = modeloAtual; if (!atual) return;
    const ativa = c === "roupa";
    const nova: TabelaTamanhos = { ...tabela, ativa, linhas: ativa && !tabela.linhas.length ? TABELA_EXEMPLO.linhas.map((l) => [...l]) : tabela.linhas };
    setTabela(nova);
    const guardada = normalizarTabela(nova);
    setModelos((l) => l.map((x) => (x.id === atual.id ? { ...x, tabela_tamanhos: guardada } : x)));
    supabase.from(TABELA_CATALOGO).update({ tabela_tamanhos: guardada }).eq("id", atual.id).then(({ error }) => { if (error) setMsg("Não consegui guardar o tipo do produto: " + error.message); });
  }
  /** Marca do produto que está aberto: trocar no seletor muda a marca DO PRODUTO (e com ela o padrão de imagens), sem perdê-lo da tela. */
  async function mudarMarca(nova: string) {
    const atual = modeloAtual;
    if (!nova || !atual || atual.marca.trim().toLowerCase() === nova.trim().toLowerCase()) { setMarca(nova); return; }
    if (!window.confirm(`Mudar a marca de “${atual.titulo}” de ${atual.marca} para ${nova}?\n\nO produto passa a usar o padrão de imagens da marca ${nova}. As fotos, as medidas e os benefícios continuam.`)) return;
    setOcupado("Mudando a marca do produto…"); setMsg("");
    try {
      const chaveNova = chaveProduto(atual.titulo, nova);
      const { data: igual } = await supabase.from(TABELA_CATALOGO).select("id").eq("chave", chaveNova).neq("id", atual.id).limit(1);
      let idFinal = atual.id;
      if (igual?.[0]) { idFinal = String(igual[0].id); setMsg(`Já existia um cadastro deste produto na marca ${nova}: abri esse.`); }
      else { const { error } = await supabase.from(TABELA_CATALOGO).update({ marca: nova, chave: chaveNova }).eq("id", atual.id); if (error) throw new Error(error.message); }
      await carregarProdutos(); onCatalogoAtualizado?.(); await carregarMarcas(nova);
      escolherDepois.current = idFinal;
      setMarca(nova);
    } catch (e: any) { setMsg("Não consegui mudar a marca do produto: " + (e?.message || e)); }
    finally { setOcupado(""); }
  }
  /** Depois do envio de fotos: mostra quantos deram certo/errado. Se tudo deu certo o produto foi para Finalizados e sai da lista (e da tela). */
  async function concluirEnvio(r: ResumoEnvio) {
    const titulo = modeloAtual?.titulo || "Produto";
    const idFinalizado = modeloId;
    setAvisoEnvio({ ...r, titulo });
    if (r.finalizou) {
      await escolherModelo("");
      setFotos((l) => l.filter((f) => { if (f.produtoId === idFinalizado) { URL.revokeObjectURL(f.url); return false; } return true; }));
      await carregarModelos(marca);
    }
    await carregarProdutos(); await carregarMarcas(marca); onCatalogoAtualizado?.();
  }
  async function sugerirBeneficios() {
    if (!modeloAtual) return;
    setOcupado("Lendo o modelo e sugerindo os benefícios…"); setMsg("");
    try {
      const r = await fetch("/api/beneficios-modelo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titulo: modeloAtual.titulo, marca: modeloAtual.marca, categoria: modeloAtual.categoria, descricao: modeloAtual.descricao_complementar, descricao_seo: modeloAtual.descricao_seo, quantidade: qtdBeneficios }) });
      const j = await r.json();
      if (!r.ok) { setMsg(String(j.erro || "A IA não respondeu.")); if (j.sugestaoTitulo) setDadosModelo((d) => ({ ...d, linha1: d.linha1 || j.sugestaoTitulo.linha1, linha2: d.linha2 || j.sugestaoTitulo.linha2 })); }
      else { setDadosModelo({ linha1: String(j.linha1 || ""), linha2: String(j.linha2 || ""), beneficios: normalizarBeneficios(j.beneficios) }); if (j.capacidade) setMedidas((a) => ({ ...a, capacidade: String(j.capacidade) })); }
    } catch (e: any) { setMsg("Não consegui falar com a IA: " + (e?.message || e)); }
    setOcupado("");
  }
  async function salvarDadosModelo() {
    if (!modeloAtual) return;
    setOcupado("Salvando no modelo…"); setMsg("");
    const dados = { linha1: dadosModelo.linha1.trim(), linha2: dadosModelo.linha2.trim(), capacidade: String(medidas.capacidade || "").trim(), medidas_extras: extrasValidos(medidas.extras), tabela_tamanhos: normalizarTabela(tabela), texto_logo: textoLogo.trim().slice(0, 120), beneficios: dadosModelo.beneficios.filter((b) => b.titulo.trim()), updated_at: new Date().toISOString() };
    const { error } = await supabase.from(TABELA_CATALOGO).update(dados).eq("id", modeloAtual.id);
    if (!error) setModelos((l) => l.map((x) => (x.id === modeloAtual.id ? { ...x, ...dados } : x)));
    setOcupado("");
    setMsg(error ? "Não consegui salvar no modelo: " + error.message : "Título, capacidade, medidas extras, tabela de tamanhos, texto da logo e benefícios salvos no modelo. Da próxima vez é só escolher o modelo.");
  }
  function mudarBeneficio(i: number, campo2: keyof BeneficioModelo, v: string) { setDadosModelo((d) => ({ ...d, beneficios: d.beneficios.map((b, k) => (k === i ? { ...b, [campo2]: v } : b)) })); }

  // ───────── fotos ─────────
  // o que a tela está fazendo aparece no painel de andamento (canto da tela): montar imagens, Canva, salvar, enviar logo, ler vídeo
  useTarefaDoEstado(ocupado, "Gerador de imagens");
  useTarefaDoEstado(lendoVideo && "Lendo o vídeo e separando os quadros…", "Vídeo do produto");
  async function escolherFotos(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(e.target.files || []); e.target.value = "";
    if (!arquivos.length) return;
    setMsg("");
    const livres = MAX_FOTOS - fotos.length;
    if (livres <= 0) { setMsg(`Já são ${MAX_FOTOS} fotos. Remova alguma para trocar.`); return; }
    const aceitas = arquivos.filter((a) => /^image\/(jpeg|png|webp)$/.test(a.type)).slice(0, livres);
    if (aceitas.length < arquivos.length) setMsg(`Usei ${aceitas.length} de ${arquivos.length} arquivo(s): só entram fotos JPG, PNG ou WebP, até ${MAX_FOTOS} no total.`);
    const tarefa = iniciarTarefa("Abrindo as fotos", `Foto 1 de ${aceitas.length}`, aceitas.length);
    try {
      const novas: FotoEnviada[] = [];
      for (const a of aceitas) {
        atualizarTarefa(tarefa, { detalhe: `${a.name} (${novas.length + 1} de ${aceitas.length})`, feito: novas.length });
        const f = await carregarFoto(a); novas.push({ ...f, nome: a.name });
      }
      setFotos((atual) => [...atual, ...novas]); setResultados([]);
      concluirTarefa(tarefa, `${novas.length} foto(s) prontas`);
      novas.forEach((f, i) => guardarOriginal(aceitas[i], f.url));
    } catch (err: any) { setMsg("Não consegui abrir uma das fotos: " + (err?.message || err)); falharTarefa(tarefa, "Não consegui abrir uma das fotos: " + (err?.message || err)); }
  }
  /** Guarda a foto original no banco de imagens (em segundo plano: a foto já pode ser usada na tela). */
  function guardarOriginal(arquivo: File, url: string) {
    setSalvandoFotos((n) => n + 1);
    // copia os bytes para a memória antes de enviar: um arquivo do disco que muda ou some no meio do envio derrubaria o upload
    const variacao = variacaoRef.current || null;
    arquivo.arrayBuffer().then((bytes) => salvarFotoNoBanco(supabase, { produtoId: modeloIdRef.current, origem: "original", nome: arquivo.name, blob: new Blob([bytes], { type: arquivo.type }), variacaoSku: variacao }))
      .then(async (row) => {
        if (!fotosRef.current.some((x) => x.url === url)) { await excluirFotosDoBanco(supabase, [row]); return; }   // foi removida enquanto guardava
        setFotos((l) => l.map((x) => (x.url === url ? { ...x, dbId: row.id, dbCaminho: row.caminho, produtoId: row.produto_id } : x))); setVersaoFotos((v) => v + 1);
      })
      .catch((err) => setMsg(`Não consegui guardar a foto ${arquivo.name} no banco de imagens (ela segue disponível nesta tela): ${err?.message || err}`))
      .finally(() => setSalvandoFotos((n) => n - 1));
  }
  function removerFoto(i: number) {
    const f = fotos[i];
    if (f?.dbId) excluirFotosDoBanco(supabase, [{ id: f.dbId, caminho: f.dbCaminho || "" }]).then(() => setVersaoFotos((v) => v + 1));
    setFotos((l) => { URL.revokeObjectURL(l[i].url); return l.filter((_, k) => k !== i); }); setResultados([]);
  }
  // as imagens geradas (e as editadas depois) são guardadas sozinhas, uma por posição (e por variação): a nova substitui a anterior
  async function guardarGeradas(lista: Resultado[], produtoId: string | null, variacao: string, mapa: Map<number, FotoBanco>) {
    const pend = lista.filter((r) => r.blob && r.url && !r.erro && !r.travada && !salvoBlobs.current.has(r.blob));
    if (!pend.length) return;
    pend.forEach((r) => salvoBlobs.current.add(r.blob!));
    setSalvandoFotos((n) => n + pend.length);
    for (const r of pend) {
      try {
        const velho = mapa.get(r.posicao);
        const row = await salvarFotoNoBanco(supabase, { produtoId, origem: "gerada", nome: r.arquivo || r.nome, posicao: r.posicao, blob: r.blob!, variacaoSku: variacao || null });
        mapa.set(r.posicao, row);
        if (velho) await excluirFotosDoBanco(supabase, [velho]);
      } catch (e: any) { salvoBlobs.current.delete(r.blob!); setMsg(`Não consegui guardar a imagem “${r.nome}” no banco de imagens: ${e?.message || e}`); }
      finally { setSalvandoFotos((n) => n - 1); }
    }
    setVersaoFotos((v) => v + 1);
  }
  useEffect(() => {
    const produtoId = modeloIdRef.current, variacao = variacaoRef.current, mapa = geradasDb.current;   // a variação vale a do momento em que as imagens foram geradas
    const t = setTimeout(() => { guardarGeradas(resultados, produtoId, variacao, mapa); }, 700);
    return () => clearTimeout(t);
  }, [resultados]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function buscarMedidas() {
    if (modeloAtual) return; // com modelo escolhido, as medidas vêm dele
    const pai = chavePaiDe({ sku }); if (!pai) return;
    const { data } = await supabase.from("dimensoes_peso").select("*").ilike("sku_pai", pai).limit(1);
    const d: any = data?.[0];
    if (!d) { setMsg(`Não achei medidas do SKU pai ${pai} na aba Dimensões e Peso. Preencha à mão se quiser a imagem de medidas.`); return; }
    setMsg(""); setMedidas((m) => ({ ...m, altura: d.altura, largura: d.largura, comprimento: d.comprimento }));
  }

  // ───────── gerar ─────────
  async function carregarLogo(p: PadraoImagem): Promise<Foto | null> {
    if (!p.logo_url) return null;
    if (!logosCache.current.has(p.logo_url)) { try { const img = await carregarImagem(p.logo_url, true); logosCache.current.set(p.logo_url, { img, largura: img.naturalWidth, altura: img.naturalHeight }); } catch { return null; } }
    return logosCache.current.get(p.logo_url) || null;
  }
  /** Tira o fundo da foto no Canva (ferramenta "remover fundo") e guarda o recorte para a montagem. */
  async function recortarPeloCanva(f: FotoEnviada): Promise<void> {
    const ref = fotoParaRecorte(f);
    const r = await fetch("/api/canva/recorte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ref) });
    if (!r.ok || !/^image\//.test(r.headers.get("content-type") || "")) {
      const j = await r.json().catch(() => ({} as any));
      if (j?.desconectado) setCanva((c) => ({ ...c, conectado: false, mensagem: j.erro }));
      throw new Error(String(j?.erro || `o Canva não devolveu o recorte (${r.status})`));
    }
    const url = URL.createObjectURL(await r.blob());
    try { registrarRecorte(f, await carregarImagem(url)); } finally { URL.revokeObjectURL(url); }
  }
  /** Antes de montar: as fotos sem fundo branco usadas em posições de fundo liso são recortadas pelo Canva (o recorte do app só entra se o Canva não puder). */
  async function prepararRecortes(p: PadraoImagem): Promise<void> {
    const fotos = fotosRef.current;   // sempre as da variação em edição (a geração em lote troca de variação entre uma e outra)
    if (p.tipo !== "montagem" || !(p.fundo_modo === "liso" || p.layout === "beneficios")) return;
    const pendentes = fotosDaPosicao(p, fotos.length).map((i) => fotos[i]).filter((f): f is FotoEnviada => !!f && !f.jaBranco && !temRecorte(f));
    if (!pendentes.length) return;
    if (!canva.conectado) { avisosRecorte.current.add("O Canva não está conectado: o fundo das fotos foi tirado pelo app, que pode deixar falhas nas bordas. Conecte o Canva para um recorte melhor."); return; }
    setOcupado("Tirando o fundo das fotos no Canva…");
    await Promise.all(pendentes.map(async (f) => {
      if (!recortesEmCurso.current.has(f.img)) recortesEmCurso.current.set(f.img, recortarPeloCanva(f));
      try { await recortesEmCurso.current.get(f.img); }
      catch (e: any) { recortesEmCurso.current.delete(f.img); avisosRecorte.current.add(`O Canva não tirou o fundo da foto “${f.nome}” (${String(e?.message || e)}): usei o recorte do app, que pode deixar falhas. Confira a imagem.`); }
    }));
    setOcupado("Montando as imagens…");
  }
  /** Monta uma imagem do tipo "montagem"; na de medidas aceita foto e caixa do produto escolhidas à mão. */
  async function montarUma(p: PadraoImagem, ajuste?: AjusteMedidas): Promise<{ blob: Blob; guia?: GuiaUsado; semLogo: boolean; aviso?: string; fotoUsada: number; tamanhoAuto?: number }> {
    const fotos = fotosRef.current;
    const logo = await carregarLogo(p);
    // foto escolhida à mão (qualquer imagem de uma foto só); na de benefícios vale também a escolha feita na seção de benefícios
    const fotoEscolhida = ajuste?.foto ?? (p.layout === "beneficios" && fotoBeneficiosRef.current > 0 ? fotoBeneficiosRef.current : undefined);
    const usado: PadraoImagem = p.layout !== "colagem" && fotoEscolhida && fotoEscolhida <= fotos.length ? { ...p, fotos: [fotoEscolhida] } : p;
    await prepararRecortes(usado);
    const ctxM = { fotos, logo, medidas, tabelaTamanhos: normalizarTabela(tabelaRef.current), caixaProduto: ajuste?.corpo || null, edicaoMedidas: ajuste?.edicao || null, enquadre: ajuste?.enquadre || null, modelo: { ...dadosModelo, marca: modeloAtual?.marca || marca } } as Parameters<typeof montarImagem>[1];
    const canvas = montarImagem(usado, ctxM);
    const blob = await canvasParaBlob(canvas, p.formato);
    const g = ctxM.layoutGuia;
    return { blob, guia: g ? { foto: (fotosDaPosicao(usado, fotos.length)[0] ?? 0) + 1, corpo: ajuste?.corpo || { x0: (g.corpo.x - g.foto.x) / g.foto.w, y0: (g.corpo.y - g.foto.y) / g.foto.h, x1: (g.corpo.x + g.corpo.w - g.foto.x) / g.foto.w, y1: (g.corpo.y + g.corpo.h - g.foto.y) / g.foto.h }, limpo: g.limpo, fator: g.fator } : undefined, semLogo: !!p.logo_url && !logo, aviso: ctxM.avisoFundo, fotoUsada: (fotosDaPosicao(usado, fotos.length)[0] ?? 0) + 1, tamanhoAuto: ctxM.tamanhoAuto };
  }
  async function ajustarMedidas(posicao: number, mudanca: AjusteMedidas) {
    const p = padroes.find((x) => x.posicao === posicao); if (!p) return;
    const novo = { ...(ajustesRef.current[posicao] || {}), ...mudanca }; if (mudanca.foto) delete novo.corpo; // foto nova: volta à detecção automática
    ajustesRef.current = { ...ajustesRef.current, [posicao]: novo }; setAjustes(ajustesRef.current);
    const minha = (seqAjuste.current[posicao] = (seqAjuste.current[posicao] || 0) + 1);
    try {
      const r = await montarUma(p, novo);
      if (minha !== seqAjuste.current[posicao]) return; // chegou um ajuste mais novo
      setResultados((lista) => lista.map((x) => { if (x.posicao !== posicao) return x; if (x.url) URL.revokeObjectURL(x.url); return { ...x, blob: r.blob, url: URL.createObjectURL(r.blob), guia: r.guia, aviso: x.logoMelhorada ? "Ao mexer na imagem, a melhoria da logo saiu. Clique em “Melhorar logo com IA” para aplicar de novo." : r.aviso, logoMelhorada: false, fotoUsada: r.fotoUsada, tamanhoAuto: r.tamanhoAuto }; }));
    } catch (e: any) { setMsg("Não consegui refazer a imagem: " + (e?.message || e)); }
  }
  /** Muda só a edição manual da imagem de medidas (tamanho/posição do produto, guia, rótulos, textos). */
  const editarMedidas = (posicao: number, f: (e: EdicaoMedidas) => EdicaoMedidas) => ajustarMedidas(posicao, { edicao: f(ajustesRef.current[posicao]?.edicao || {}) });
  /** Tamanho e posição do produto nas imagens que não são a de medidas (foto inteira, detalhe, colagem, benefícios). */
  const ajustarEnquadre = (posicao: number, mudanca: AjusteEnquadre) => ajustarMedidas(posicao, { enquadre: mesclarEnquadre(ajustesRef.current[posicao]?.enquadre, mudanca) });
  /** Posição do produto (fração da imagem); na imagem de medidas desloca o produto junto com as setas e os rótulos. */
  const moverProduto = (posicao: number, medidasImg: boolean, dx: number, dy: number) => medidasImg
    ? editarMedidas(posicao, (e) => ({ ...e, produto: { ...e.produto, dx: limitar(dx, -0.3, 0.3), dy: limitar(dy, -0.3, 0.3) } }))
    : ajustarEnquadre(posicao, { dx, dy });
  // Arrastar com o mouse (ou o dedo): a imagem é refeita enquanto se move; só o último movimento vale
  const arraste = useRef<{ posicao: number; medidas: boolean; x0: number; y0: number; dx0: number; dy0: number; w: number; h: number; rodando: boolean; ultimo: { dx: number; dy: number } | null } | null>(null);
  function iniciarArraste(e: React.PointerEvent<HTMLDivElement>, r: Resultado) {
    if (!r.url || !r.montagem || e.button > 0) return;
    const caixa = e.currentTarget.getBoundingClientRect(); if (caixa.width <= 0 || caixa.height <= 0) return;
    const aj = ajustesRef.current[r.posicao]; const medidasImg = !!r.guia;
    const base = medidasImg ? { dx: aj?.edicao?.produto?.dx || 0, dy: aj?.edicao?.produto?.dy || 0 } : { dx: aj?.enquadre?.dx || 0, dy: aj?.enquadre?.dy || 0 };
    arraste.current = { posicao: r.posicao, medidas: medidasImg, x0: e.clientX, y0: e.clientY, dx0: base.dx, dy0: base.dy, w: caixa.width, h: caixa.height, rodando: false, ultimo: null };
    e.currentTarget.setPointerCapture(e.pointerId); setArrastando(r.posicao);
  }
  async function moverArraste(e: React.PointerEvent<HTMLDivElement>) {
    const a = arraste.current; if (!a) return;
    a.ultimo = { dx: a.dx0 + (e.clientX - a.x0) / a.w, dy: a.dy0 + (e.clientY - a.y0) / a.h };
    if (a.rodando) return; a.rodando = true;
    while (a.ultimo) { const v = a.ultimo; a.ultimo = null; await moverProduto(a.posicao, a.medidas, v.dx, v.dy); }
    a.rodando = false;
  }
  function soltarArraste() { arraste.current = null; setArrastando(null); }
  /** Foto escolhida na seção de benefícios: vale ao gerar e já refaz a imagem de benefícios que estiver na tela. */
  function mudarFotoBeneficios(n: number) {
    fotoBeneficiosRef.current = n; setFotoBeneficios(n);
    padroes.filter((p) => p.layout === "beneficios" && resultados.some((r) => r.posicao === p.posicao && r.url)).forEach((p) => ajustarMedidas(p.posicao, { foto: n || undefined }));
  }
  /** Fotos de close da logo marcadas para esta imagem. Sem marcação explícita, valem só para as imagens de Cena (IA); nas montagens só entram se você marcar. */
  const closesDaPosicao = (p: PadraoImagem) => detalhes.filter((d) => (d.posicoes === null ? p.tipo === "cena_ia" : d.posicoes.includes(p.posicao)));
  /** Montagem (foto real): a IA mexe só na logo/etiqueta, usando o close como conceito, e o resto fica como está. */
  async function melhorarLogo(blob: Blob, p: PadraoImagem): Promise<Blob> {
    const closes = closesDaPosicao(p); if (!closes.length) return blob;
    if (!canva.conectado) throw new Error(canva.chaves ? "conecte o Canva (botão no topo da página) para melhorar a logo por IA" : "a melhoria da logo por IA precisa do Canva conectado");
    const refs = [await blobReduzido(blob), ...closes.map((d) => ({ base64: d.base64, mime: d.mime }))];
    return await cenaPeloCanva(promptMelhorarLogo(closes.length, textoLogo), refs, p.largura, p.altura);
  }
  /** Botão do cartão: aplica (ou reaplica, depois de mexer no tamanho/posição) a melhoria da logo na imagem que está na tela. */
  async function melhorarLogoDoCartao(posicao: number) {
    const p = padroes.find((x) => x.posicao === posicao); const atual = resultados.find((x) => x.posicao === posicao); if (!p || !atual?.blob) return;
    setMsg(""); setRegerando(posicao); setOcupado(`Melhorando a logo de “${p.nome || `Imagem ${posicao}`}” no Canva… (pode levar até 1 minuto)`);
    try {
      const novo = await melhorarLogo(atual.blob, p);
      setResultados((lista) => lista.map((x) => { if (x.posicao !== posicao) return x; if (x.url) URL.revokeObjectURL(x.url); return { ...x, blob: novo, url: URL.createObjectURL(novo), logoMelhorada: true, aviso: undefined }; }));
    } catch (e: any) { setMsg("Não consegui melhorar a logo: " + (e?.message || e)); }
    setRegerando(null); setOcupado("");
  }
  /** Marca/desmarca em quais imagens a foto de close da etiqueta/logo é usada (qualquer imagem do padrão). null = padrão: todas as de Cena (IA). */
  function alternarPosicaoDetalhe(i: number, posicao: number) {
    const cenas = padroes.filter((p) => p.tipo === "cena_ia" && p.ativo).map((p) => p.posicao);
    setDetalhes((l) => l.map((d, k) => {
      if (k !== i) return d;
      const atual = d.posicoes ?? cenas; const novo = atual.includes(posicao) ? atual.filter((x) => x !== posicao) : [...atual, posicao].sort((a, b) => a - b);
      return { ...d, posicoes: novo.length === cenas.length && cenas.every((x) => novo.includes(x)) ? null : novo };
    }));
  }
  /** Fotos (índices 0-based) que a Cena (IA) usa como referência: as marcadas na tela ou, sem marcação, o automático do padrão. */
  const fotosDaCena = (p: PadraoImagem) => {
    const fotos = fotosRef.current;
    const marcadas = (fotosCena[p.posicao] || []).filter((n) => n >= 1 && n <= fotos.length).sort((a, b) => a - b).map((n) => n - 1);
    return marcadas.length ? marcadas.slice(0, 4) : fotosDaPosicao(p, fotos.length);
  };
  const alternarFotoCena = (posicao: number, n: number) => setFotosCena((m) => {
    const atual = m[posicao] || []; const novo = atual.includes(n) ? atual.filter((x) => x !== n) : atual.length >= 4 ? atual : [...atual, n];
    return { ...m, [posicao]: novo };
  });
  /** Escolha das fotos de referência da Cena (IA): miniaturas clicáveis; nenhuma marcada = automático. */
  const escolhaFotosCena = (p: PadraoImagem, depois?: boolean) => (
    <div data-gi-cena-fotos={p.posicao} className="space-y-1 text-xs text-gray-300">
      <p className="text-gray-400">{depois ? "Fotos usadas como referência (depois de mudar, clique em ↻ Regerar):" : `Imagem ${p.posicao} (${p.nome || "Cena (IA)"}): escolha a(s) foto(s) que a IA vai usar como referência.`}</p>
      <div className="flex flex-wrap items-center gap-2">
        {fotos.map((f, i) => {
          const marcada = (fotosCena[p.posicao] || []).includes(i + 1);
          return (
            <button type="button" key={f.url} data-gi-cena-foto={`${p.posicao}-${i + 1}`} aria-pressed={marcada} onClick={() => alternarFotoCena(p.posicao, i + 1)} title={`Foto ${i + 1}`}
              className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 cursor-pointer ${marcada ? "border-purple-400" : "border-gray-700 opacity-70"}`}>
              <img src={f.url} alt={`Foto ${i + 1}`} className="w-full h-full object-cover" />
              <span className="absolute bottom-0 left-0 bg-black/70 text-[10px] px-1">{i + 1}</span>
              {marcada && <span className="absolute top-0.5 right-0.5 bg-purple-600 text-[10px] px-1 rounded">✓</span>}
            </button>);
        })}
        <span data-gi-cena-auto className="text-gray-500">{(fotosCena[p.posicao] || []).length ? "" : `Automático: Foto ${(fotosDaCena(p)[0] ?? 0) + 1}`}</span>
      </div>
      {(fotosCena[p.posicao] || []).length > 1 && <p className="text-gray-500">No Canva, cada foto de referência além da primeira consome créditos de IA a mais.</p>}
    </div>
  );
  /** Prompt final da cena: preenche {{titulo}}, {{beneficios}}, {{altura}}… com o modelo escolhido e junta o prompt negativo ("não pode acontecer"). */
  function promptDaCena(p: PadraoImagem, refs?: RefsDoPedido): string {
    return montarPromptCena(p.prompt_ia, p.prompt_negativo, {
      titulo: modeloAtual?.titulo, categoria: modeloAtual?.categoria, descricao: modeloAtual?.descricao_complementar || modeloAtual?.descricao_seo,
      beneficios: dadosModelo.beneficios, altura: medidas.altura, largura: medidas.largura, comprimento: medidas.comprimento,
    }, refs);
  }
  /** Gera UMA posição do padrão (montagem ou cena de IA) e devolve o resultado; usada por "Gerar" (todas) e por "Regerar" (só a escolhida). */
  async function gerarPosicao(p: PadraoImagem, ajuste?: AjusteMedidas): Promise<Resultado> {
    const fotos = fotosRef.current;
    const base = { posicao: p.posicao, nome: p.nome || `Imagem ${p.posicao}`, arquivo: nomeDoArquivoImagem(sku, p), largura: p.largura, altura: p.altura };
    if (p.tipo === "cena_ia") {
      if (canva.conectado) {
        setOcupado(`Gerando “${base.nome}” no Canva… (pode levar até 1 minuto)`);
        try {
          const idx = fotosDaCena(p);
          const refsFotos = (idx.length ? idx : [0]).slice(0, 4).map((i) => fotoReduzida(fotos[i] ?? fotos[0]));
          const refsQuadros = quadrosSel.map((i) => quadros[i]).filter(Boolean).map((q) => ({ base64: q.base64, mime: q.mime }));
          const refsDetalhes = closesDaPosicao(p).map((d) => ({ base64: d.base64, mime: d.mime }));   // só os closes marcados para esta imagem
          const refs = [...refsFotos, ...refsDetalhes, ...refsQuadros]; // fotos principais, depois close da etiqueta/logo e, por último, os quadros do vídeo (só complemento)
          const blob = await cenaPeloCanva(promptDaCena(p, { fotos: refsFotos.length, quadros: refsQuadros.length, detalhes: refsDetalhes.length, textoLogo }), refs, p.largura, p.altura);
          return { ...base, blob, url: URL.createObjectURL(blob), aviso: !modeloAtual && /\{\{/.test(p.prompt_ia) ? "Sem modelo escolhido: a cena foi pedida sem título, benefícios e medidas do produto." : undefined };
        } catch (e: any) { return { ...base, erro: String(e?.message || e) }; }
      }
      if (!statusIA.configurado) return { ...base, travada: canva.chaves ? "Conecte o Canva (botão no topo da página) para gerar a cena por IA." : statusIA.mensagem };
      try {
        const ref = fotoReduzida(fotos[fotosDaCena(p)[0] ?? 0]);
        const r = await fetch("/api/gerar-cena-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: promptDaCena(p), fotoBase64: ref.base64, fotoMime: ref.mime, largura: p.largura, altura: p.altura }) });
        const j = await r.json();
        if (!r.ok) return { ...base, travada: r.status === 423 ? String(j.mensagem || statusIA.mensagem) : undefined, erro: r.status === 423 ? undefined : String(j.erro || "falhou") };
        const blob = await (await fetch(`data:${j.mime};base64,${j.base64}`)).blob();
        return { ...base, blob, url: URL.createObjectURL(blob) };
      } catch (e: any) { return { ...base, erro: String(e?.message || e) }; }
    }
    const r = await montarUma(p, ajuste);
    let blob = r.blob, aviso = r.aviso, logoMelhorada = false;
    if (closesDaPosicao(p).length) {
      setOcupado(`Melhorando a logo de “${base.nome}” no Canva… (pode levar até 1 minuto)`);
      try { blob = await melhorarLogo(r.blob, p); logoMelhorada = true; } catch (e: any) { aviso = [aviso, "A logo não foi melhorada: " + (e?.message || e) + ". A imagem ficou como a montagem original."].filter(Boolean).join(" "); }
    }
    return { ...base, nome: r.semLogo ? base.nome + " (logo não carregou)" : base.nome, blob, url: URL.createObjectURL(blob), guia: r.guia, aviso, logoMelhorada, montagem: true, layout: p.layout, fotoUsada: r.fotoUsada, tamanhoAuto: r.tamanhoAuto };
  }
  /** Gera as imagens do padrão da marca para a variação em edição (ou para o produto todo). Devolve quantas ficaram prontas; -1 se faltou algo para começar. */
  async function gerarAtual(perguntar = true): Promise<number> {
    // já existem imagens geradas (guardadas ou na tela)? pergunta antes de substituir; "não" deixa tudo como está
    const jaGeradas = Math.max(geradasDb.current.size, resultadosRef.current.filter((r) => r.blob || r.url).length);
    if (perguntar && jaGeradas > 0 && !window.confirm(`Este produto${variacaoAtiva ? " (nesta variação)" : ""} já tem ${jaGeradas} imagem(ns) gerada(s).\n\nSubstituir as imagens geradas anteriormente por novas?`)) return -1;
    setMsg(""); setResultados([]); resultadosRef.current = []; setAjustes({}); ajustesRef.current = {}; seqAjuste.current = {}; avisosRecorte.current.clear();
    const ativos = padroes.filter((p) => p.ativo).sort((a, b) => a.posicao - b.posicao).slice(0, MAX_POSICOES);
    if (!marca) { setMsg("Escolha a marca."); return -1; }
    if (!ativos.length) { setMsg(`A marca ${marca} ainda não tem padrão de imagens de ${ROTULO_CATEGORIA[categoria].toLowerCase()}. Cadastre na aba “Padrão da marca” (com a categoria ${ROTULO_CATEGORIA[categoria]} escolhida).`); return -1; }
    if (!fotosRef.current.length) { setMsg("Suba pelo menos uma foto do produto."); return -1; }
    setOcupado(`Montando as imagens… (0 de ${ativos.length} prontas)`);
    const saida: Resultado[] = [];
    try {
      for (const p of ativos) { saida.push(await gerarPosicao(p)); setOcupado(`Montando as imagens… (${saida.length} de ${ativos.length} prontas)`); }
      resultadosRef.current = saida; setResultados(saida);
      if (avisosRecorte.current.size) setMsg([...avisosRecorte.current].join(" "));
    } catch (e: any) { setMsg("Erro ao montar as imagens: " + (e?.message || e)); setOcupado(""); return saida.length; }
    setOcupado("");
    return saida.length;
  }
  async function gerar() { await gerarAtual(); }
  /** Gera, uma variação depois da outra, as imagens de todas as que já têm foto. As imagens ficam guardadas por variação. */
  async function gerarTodasVariacoes() {
    const lista = variacoesProduto;
    if (!lista.length) return;
    const comImagens = lista.filter((v) => (contagemVar[v.sku]?.imagens || 0) > 0).length;
    if (comImagens > 0 && !window.confirm(`${comImagens} de ${lista.length} variação(ões) já têm imagens geradas.\n\nSubstituir as imagens geradas anteriormente por novas?`)) return;
    const original = variacaoRef.current;
    const prontas: string[] = [], semFotos: string[] = [];
    try {
      for (let i = 0; i < lista.length; i++) {
        const v = lista[i];
        setEmLote(`Variação ${v.rotulo} (${i + 1} de ${lista.length})`);
        await trocarVariacao(v.sku); await new Promise((r) => setTimeout(r, 80));
        if (!fotosRef.current.length) { semFotos.push(v.rotulo); continue; }
        const n = await gerarAtual(false);
        if (n > 0) { await guardarGeradas(resultadosRef.current, modeloIdRef.current, variacaoRef.current, geradasDb.current); prontas.push(`${v.rotulo} (${n})`); }
        else if (n < 0) break;
      }
      await trocarVariacao(original);
      setMsg(`${prontas.length ? `Imagens geradas para ${prontas.length} variação(ões): ${prontas.join(", ")}. ` : ""}${semFotos.length ? `Sem foto (puladas): ${semFotos.join(", ")}. Suba as fotos de cada uma e gere de novo.` : ""}`.trim());
    } finally { setEmLote(""); }
  }
  /** Gera de novo só a imagem escolhida (as outras ficam como estão). Na cena de IA gera outra imagem e gasta créditos do Canva; nas montagens refaz com os dados atuais da tela e mantém a edição das medidas. */
  async function regerar(posicao: number) {
    const p = padroes.find((x) => x.posicao === posicao); if (!p) return;
    if (!fotos.length) { setMsg("Suba pelo menos uma foto do produto para regerar."); return; }
    setMsg(""); avisosRecorte.current.clear(); setRegerando(posicao); setOcupado(`Regerando “${p.nome || `Imagem ${posicao}`}”…`);
    try {
      const novo = await gerarPosicao(p, ajustesRef.current[posicao]);
      setResultados((lista) => lista.map((x) => { if (x.posicao !== posicao) return x; if (x.url) URL.revokeObjectURL(x.url); return novo; }));
      if (avisosRecorte.current.size) setMsg([...avisosRecorte.current].join(" "));
    } catch (e: any) { setMsg("Não consegui regerar: " + (e?.message || e)); }
    setRegerando(null); setOcupado("");
  }

  function baixar(r: Resultado) {
    if (!r.url) return;
    const a = document.createElement("a"); a.href = r.url; a.download = r.arquivo; document.body.appendChild(a); a.click(); a.remove();
  }
  async function baixarZip() {
    const prontas = resultados.filter((r) => r.blob); if (!prontas.length) return;
    const zip = new JSZip(); prontas.forEach((r) => zip.file(r.arquivo, r.blob!));
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `${(sku || "produto").trim().replace(/[^\w.-]+/g, "_")}_imagens.zip`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ───────── padrão da marca ─────────
  function ajustar(posicao: number, mudanca: Partial<PadraoImagem>) { setPadroes((l) => l.map((p) => (p.posicao === posicao ? { ...p, ...mudanca } : p))); }
  function criarPadraoInicial() { if (marca) setPadroes(padraoInicial(chavePadrao, categoria)); }
  function adicionarPosicao() { const n = novaPosicao(chavePadrao, padroes); if (!n) { setMsg(`O máximo é ${MAX_POSICOES} imagens por marca.`); return; } setMsg(""); setPadroes((l) => [...l, n]); }
  function removerPosicao(posicao: number) {
    const p = padroes.find((x) => x.posicao === posicao); if (!p) return;
    if (padroes.length <= 1) { setMsg("A marca precisa de pelo menos uma imagem."); return; }
    if (!confirm(`Tirar a imagem ${posicao}${p.nome ? ` (${p.nome})` : ""} do padrão? As seguintes sobem uma posição. Vale quando você salvar.`)) return;
    setPadroes((l) => renumerarPosicoes(l.filter((x) => x.posicao !== posicao)));
  }
  async function salvarPadrao() {
    if (!marca) return;
    setOcupado("Salvando o padrão…"); setMsg("");
    const ordenadas = renumerarPosicoes(padroes);
    // sem a chave "id": com `id: undefined` o supabase-js manda a coluna id como null e o banco recusa (not-null). O conflito é por marca+posição.
    const linhas = ordenadas.map((p) => { const { id: _id, ...resto } = p; return { ...resto, marca: chavePadrao, updated_at: new Date().toISOString() }; });
    let { error } = await supabase.from("padroes_imagens").upsert(linhas, { onConflict: "marca,posicao" });
    if (!error) ({ error } = await supabase.from("padroes_imagens").delete().eq("marca", chavePadrao).gt("posicao", ordenadas.length)); // imagens removidas da lista
    setOcupado("");
    if (error) { setMsg("Não consegui salvar o padrão: " + error.message); return; }
    setMsg(`Padrão de ${ROTULO_CATEGORIA[categoria].toLowerCase()} da marca ${marca} salvo.`); carregarMarcas(marca); carregarPadroes(marca, categoria);
  }
  async function enviarLogo(posicao: number, arquivo: File | undefined, paraTodas: boolean) {
    if (!arquivo) return;
    if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) { setMsg("O logo precisa ser PNG, JPG ou WebP (PNG com fundo transparente é o melhor)."); return; }
    setOcupado("Enviando o logo…"); setMsg("");
    const caminho = `padroes-imagens/${marca.toLowerCase().replace(/[^a-z0-9]+/g, "-")}/${Date.now()}-${arquivo.name.replace(/[^\w.-]+/g, "_")}`;
    const { error } = await supabase.storage.from("anexos").upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
    setOcupado("");
    if (error) { setMsg("Não consegui enviar o logo: " + error.message); return; }
    const url = supabase.storage.from("anexos").getPublicUrl(caminho).data.publicUrl;
    if (paraTodas) setPadroes((l) => l.map((p) => ({ ...p, logo_url: url }))); else ajustar(posicao, { logo_url: url });
  }

  const marcaAtual = marca;
  const ativosQtd = useMemo(() => padroes.filter((p) => p.ativo).length, [padroes]);

  return (
    <div className={embutido ? "text-white" : "min-h-screen bg-[#0d0f18] text-white p-6"}>
      {!embutido && <Navbar />}
      <div className={embutido ? "max-w-7xl mx-auto space-y-6" : "max-w-7xl mx-auto space-y-6 mt-6"}>
        {modo === "imagens" && <div className="bg-[#131625] p-6 rounded-xl border border-gray-800">
          {embutido ? <h2 className="text-xl font-bold">Gerador de imagens do anúncio</h2> : <h1 className="text-2xl font-bold">Gerador de imagens do anúncio</h1>}
          <p className="text-gray-400 text-sm mt-1">
            Suba até {MAX_FOTOS} fotos do produto e o app monta as imagens do anúncio no padrão cadastrado para a marca. As fotos não são salvas: ficam só no seu navegador.
          </p>
          <div className="flex gap-2 mt-4">
            {(["gerar", "padrao"] as const).map((a) => (
              <button key={a} type="button" data-gi-aba={a} onClick={() => setAba(a)}
                className={`${botao} ${aba === a ? "bg-purple-700 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}>{a === "gerar" ? "Gerar imagens" : "Padrão da marca"}</button>
            ))}
          </div>
        </div>}

        {avisoEnvio && (
          <div data-gi-aviso-envio className={`rounded-xl border p-4 text-sm ${avisoEnvio.semSucesso === 0 ? "bg-emerald-950/30 border-emerald-800 text-emerald-200" : "bg-amber-950/40 border-amber-800/60 text-amber-200"}`}>
            <div className="flex items-start justify-between gap-3">
              <p><b>{avisoEnvio.titulo}</b>: ✅ <b data-gi-envio-ok>{avisoEnvio.ok}</b> {avisoEnvio.ok === 1 ? "produto cadastrado com sucesso" : "produtos cadastrados com sucesso"}
                {avisoEnvio.semSucesso > 0 && <> · ❌ <b data-gi-envio-falhas>{avisoEnvio.semSucesso}</b> {avisoEnvio.semSucesso === 1 ? "produto sem sucesso" : "produtos sem sucesso"}</>}
                <span className="opacity-70"> (cada variação conta como um produto; {avisoEnvio.fotos} foto(s) enviadas)</span></p>
              <button type="button" data-gi-envio-fechar onClick={() => setAvisoEnvio(null)} aria-label="Fechar aviso" className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>
            </div>
            {avisoEnvio.erros.length > 0 && <ul className="mt-2 text-xs space-y-0.5">{avisoEnvio.erros.slice(0, 8).map((e, i) => <li key={i}>• {e}</li>)}</ul>}
            <p className="mt-2 text-xs opacity-80">{avisoEnvio.finalizou ? "O produto saiu desta lista e foi para Finalizados." : "O produto continua nesta lista: corrija o que o aviso pede e envie de novo (quem já recebeu as fotos não vai outra vez)."}</p>
          </div>
        )}
        {msg && <div data-gi-msg className="bg-amber-950/40 border border-amber-800/60 text-amber-200 text-sm rounded-xl p-4">{msg}</div>}
        {ocupado && <div data-gi-ocupado className="bg-purple-950/40 border border-purple-800/60 text-purple-200 text-sm rounded-xl p-4">{ocupado}</div>}

        <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-3">
          <label className="text-xs text-gray-400 block">Marca</label>
          <div className="flex flex-wrap gap-3 items-center">
            <select data-gi-marca value={marca} onChange={(e) => mudarMarca(e.target.value)} className={campo + " max-w-xs"}>
              <option value="">Escolha a marca…</option>
              {marcas.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <label className="text-xs text-gray-400 flex items-center gap-2">Categoria
              <select data-gi-categoria value={categoria} onChange={(e) => mudarCategoria(e.target.value as CategoriaProduto)} className={campo + " max-w-[10rem]"} title="Cada marca tem um padrão de imagens para acessórios e outro para roupas">
                <option value="acessorio">Acessório</option>
                <option value="roupa">Roupa</option>
              </select>
            </label>
            <input data-gi-nova-marca value={novaMarca} onChange={(e) => setNovaMarca(e.target.value)} placeholder="ou digite uma marca nova" className={campo + " max-w-xs"} />
            <button type="button" data-gi-usar-nova disabled={!novaMarca.trim()} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}
              onClick={() => { const m = novaMarca.trim(); setMarcas((l) => (l.some((x) => x.toLowerCase() === m.toLowerCase()) ? l : [...l, m])); mudarMarca(m); setNovaMarca(""); }}>Usar essa marca</button>
          </div>
          <div data-gi-status-ia className={`text-xs flex flex-wrap items-center gap-3 ${canva.conectado || statusIA.configurado ? "text-emerald-300" : "text-gray-400"}`}>
            <span>{canva.conectado || statusIA.configurado ? "✅ " : "🔒 "}Cena de IA: {canva.conectado ? "Canva conectado (gera pelo Canva, usando os créditos de IA da sua conta)." : canva.chaves ? (canva.mensagem && !/^Canva conectado/.test(canva.mensagem) ? canva.mensagem : "falta conectar o Canva.") : statusIA.mensagem}</span>
            {canva.chaves && !canva.conectado && (
              <button type="button" data-gi-conectar-canva onClick={conectarCanva} className={`${botao} bg-sky-700 hover:bg-sky-600 text-white py-1 text-xs`}>Conectar ao Canva</button>
            )}
            {canva.chaves && canva.conectado && (
              <button type="button" data-gi-reconectar-canva onClick={conectarCanva} className="text-gray-400 underline cursor-pointer">reconectar</button>
            )}
          </div>
        </div>

        {aba === "gerar" && (
          <>
            <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-3" data-gi-tiny-busca>
              <div>
                <h2 className="text-lg font-semibold text-purple-400">Produto do Tiny pelo SKU</h2>
                <p className="text-xs text-gray-400 mt-1 max-w-3xl">Digite o SKU do produto (ou de uma variação). O app lê no Tiny o título, a marca, a categoria, as medidas e as variações, e já seleciona o produto aqui. Depois é só gerar as fotos e, no fim da página, enviar para o Tiny.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input data-gi-tiny-sku value={skuTiny} onChange={(e) => setSkuTiny(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") buscarNoTiny(); }} placeholder="ex.: 22819" className={campo + " max-w-xs font-mono"} />
                <button type="button" data-gi-tiny-buscar disabled={buscandoTiny || !!ocupado} onClick={() => buscarNoTiny()} className={`${botao} bg-sky-700 hover:bg-sky-600 text-white`}>{buscandoTiny ? "Buscando no Tiny…" : "🔎 Buscar no Tiny"}</button>
              </div>
              {avisoTiny && <p data-gi-tiny-aviso className={`text-sm rounded-lg p-3 border whitespace-pre-line ${avisoTiny.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{avisoTiny.texto}</p>}
              {candidatosTiny.length > 0 && (
                <div className="flex flex-wrap gap-2" data-gi-tiny-candidatos>
                  {candidatosTiny.map((c) => <button key={c.id} type="button" data-gi-tiny-candidato={c.sku} onClick={() => buscarNoTiny(c.id)} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-700 bg-[#0d0f18] text-gray-200 hover:border-purple-500 cursor-pointer"><span className="font-mono mr-2">{c.sku}</span>{c.nome}</button>)}
                </div>
              )}
            </div>
            <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-4" data-gi-fotos>
              {variacoesProduto.length > 0 && (
                <div className="space-y-2 border border-purple-900/50 rounded-lg p-3 bg-purple-950/10" data-gi-variacoes>
                  <p className="text-sm font-semibold text-purple-300">Variações deste produto ({variacoesProduto.length})</p>
                  <p className="text-xs text-gray-400">Cada variação tem as próprias fotos e as próprias imagens ({ativosQtd || "as do padrão"} por variação, conforme o padrão da marca). Escolha a variação, suba as fotos dela e gere; depois passe para a próxima. “Gerar todas” faz as que já têm foto, uma depois da outra.</p>
                  <div className="flex flex-wrap gap-2">
                    {[{ sku: "", rotulo: "Produto (geral)" }, ...variacoesProduto].map((v) => {
                      const c = contagemVar[v.sku] || { fotos: 0, imagens: 0 }; const ativa = variacaoAtiva === v.sku;
                      return (
                        <button key={v.sku || "geral"} type="button" data-gi-variacao={v.sku || "geral"} aria-pressed={ativa} disabled={!!ocupado || !!emLote} onClick={() => trocarVariacao(v.sku)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-50 ${ativa ? "bg-purple-700 border-purple-400 text-white" : "bg-[#0d0f18] border-gray-700 text-gray-200 hover:border-purple-500"}`}>
                          {v.rotulo}{v.sku ? <span className="ml-1 font-mono text-[10px] opacity-70">{v.sku}</span> : null}
                          <span className="ml-2 text-[10px] opacity-80">{c.fotos} foto(s) · {c.imagens} img</span>
                        </button>
                      );
                    })}
                  </div>
                  {ativosQtd > 0 && ativosQtd < 5 && <p className="text-xs text-amber-300">O padrão da marca tem só {ativosQtd} imagem(ns) ativa(s). Para gerar 5 ou mais por variação, ative ou adicione imagens na aba “Padrão da marca” (até {MAX_POSICOES}).</p>}
                  {emLote && <p data-gi-lote className="text-xs text-emerald-300">Gerando: {emLote}…</p>}
                </div>
              )}
              <h2 className="text-lg font-semibold text-purple-400">1. Fotos {variacoesProduto.length > 0 ? (variacaoAtiva ? `da variação ${variacoesProduto.find((v) => v.sku === variacaoAtiva)?.rotulo || variacaoAtiva}` : "do produto (geral)") : "do produto"} ({fotos.length}/{MAX_FOTOS})</h2>
              <p className="text-xs text-gray-400 -mt-2" data-gi-aviso-banco>As fotos e as imagens geradas ficam guardadas no banco de imagens, presas ao produto escolhido, até você excluí-las na sub-aba Finalizados.{salvandoFotos > 0 ? ` Guardando ${salvandoFotos}…` : ""}</p>
              <input data-gi-arquivo type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={escolherFotos} disabled={fotos.length >= MAX_FOTOS}
                className="block text-sm text-gray-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-purple-700 file:text-white file:font-semibold file:cursor-pointer" />
              {fotos.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {fotos.map((f, i) => (
                    <div key={f.url} className="relative w-28" data-gi-foto>
                      <img src={f.url} alt={f.nome} className="w-28 h-28 object-cover rounded-lg border border-gray-700" />
                      <span className="absolute top-1 left-1 bg-black/70 text-xs px-1.5 rounded">{i + 1}</span>
                      <button type="button" onClick={() => removerFoto(i)} className="absolute top-1 right-1 bg-black/70 hover:bg-red-700 text-xs w-5 h-5 rounded cursor-pointer" aria-label="Remover foto">×</button>
                      <p className="text-[10px] text-gray-400 truncate mt-1" title={f.nome}>{f.nome}</p>
                      <select data-gi-fundo-foto value={f.jaBranco ? "sim" : "nao"} title="Se a foto já tem fundo branco, ela não é recortada. Se não (cinza, colorido), o fundo é tirado nas posições em “Fundo branco”."
                        onChange={(e) => { const v = e.target.value === "sim"; setFotos((l) => l.map((x, k) => (k === i ? { ...x, jaBranco: v } : x))); setResultados([]); }}
                        className="w-full mt-1 bg-[#0d0f18] border border-gray-700 rounded px-1 py-1 text-[11px]">
                        <option value="sim">Tem fundo branco</option>
                        <option value="nao">Sem fundo branco</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
              <div className="border-t border-gray-800 pt-4 space-y-2" data-gi-logo-bloco>
                <h3 className="text-sm font-semibold text-purple-300">Etiqueta / logo do produto (recomendado para a Cena de IA)</h3>
                <p className="text-xs text-gray-500">O gerador erra letras pequenas. Para a logo sair certa: escreva o texto exato da etiqueta e, se puder, suba até {MAX_DETALHES} fotos de perto (close) da etiqueta ou da logo. Elas vão para a Cena (IA) como referência para copiar igual. Em cada foto de close, marque em quais imagens ela vale: nas imagens de montagem (foto real) a IA melhora só a logo, mantendo o resto da imagem, e isso usa o Canva. No Canva, cada foto de referência além da primeira consome créditos de IA a mais.</p>
                <input data-gi-texto-logo maxLength={120} value={textoLogo} onChange={(e) => setTextoLogo(e.target.value)} placeholder="Texto exato da etiqueta/logo (ex.: FARM RIO etc)" className={campo} />
                <input data-gi-detalhe-arquivo type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={escolherDetalhes} disabled={detalhes.length >= MAX_DETALHES}
                  className="block text-sm text-gray-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-gray-700 file:text-white file:font-semibold file:cursor-pointer" />
                {detalhes.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {detalhes.map((d, i) => (
                      <div key={d.url} data-gi-detalhe className="relative w-24">
                        <img src={d.url} alt={d.nome} className="w-24 h-24 object-cover rounded-lg border border-gray-700" />
                        <button type="button" onClick={() => setDetalhes((l) => { URL.revokeObjectURL(l[i].url); return l.filter((_, k) => k !== i); })} className="absolute top-1 right-1 bg-black/70 hover:bg-red-700 text-xs w-5 h-5 rounded cursor-pointer" aria-label="Remover foto de detalhe">×</button>
                        <div data-gi-detalhe-posicoes={i} className="mt-1 space-y-0.5 text-[11px] text-gray-300">
                          <p className="text-gray-400">Usar nas imagens:</p>
                          {padroes.filter((x) => x.ativo).length === 0 ? <p className="text-amber-300">Essa marca não tem imagens ativas no padrão.</p>
                            : padroes.filter((x) => x.ativo).sort((a, b) => a.posicao - b.posicao).map((x) => (
                              <label key={x.posicao} className="flex items-center gap-1 cursor-pointer" title={x.tipo === "cena_ia" ? "Cena (IA): a foto de close vai como referência" : "Montagem: a IA melhora só a logo na foto real (gasta créditos do Canva)"}>
                                <input type="checkbox" data-gi-detalhe-pos={`${i}-${x.posicao}`} checked={d.posicoes === null ? x.tipo === "cena_ia" : d.posicoes.includes(x.posicao)} onChange={() => alternarPosicaoDetalhe(i, x.posicao)} /> Imagem {x.posicao}{x.tipo === "cena_ia" ? " (IA)" : ""}
                              </label>))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="border-t border-gray-800 pt-4 space-y-2" data-gi-video-bloco>
                <h3 className="text-sm font-semibold text-purple-300">Vídeo do produto (opcional, só como complemento da Cena de IA)</h3>
                <p className="text-xs text-gray-500">Complemento, não fonte principal: as fotos continuam sendo a referência do produto. Os quadros marcados vão para a Cena (IA) só para o gerador conferir o que as fotos não mostram (verso, laterais, alça, ferragens, detalhes), e o pedido diz isso a ele. Se o vídeo e as fotos divergirem, valem as fotos. As outras imagens não mudam. Atenção: no Canva cada foto de referência além da primeira consome créditos de IA a mais, então marque só os quadros que ajudam.</p>
                <input data-gi-video type="file" accept="video/*" onChange={escolherVideo} disabled={lendoVideo}
                  className="block text-sm text-gray-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-gray-700 file:text-white file:font-semibold file:cursor-pointer" />
                {lendoVideo && <p className="text-xs text-purple-200" data-gi-video-lendo>Tirando os quadros do vídeo…</p>}
                {quadros.length > 0 && (
                  <>
                    <p className="text-xs text-gray-400" data-gi-video-qtd>{quadrosSel.length}/{MAX_QUADROS_REF} quadros marcados. Marque os que mostram melhor os detalhes do produto.</p>
                    <div className="flex flex-wrap gap-2">
                      {quadros.map((q, i) => (
                        <button type="button" key={i} data-gi-quadro={i} aria-pressed={quadrosSel.includes(i)} onClick={() => alternarQuadro(i)}
                          className={`relative w-20 h-20 rounded-lg overflow-hidden border-2 cursor-pointer ${quadrosSel.includes(i) ? "border-purple-400" : "border-gray-700 opacity-60"}`}>
                          <img src={q.url} alt={`quadro ${i + 1}`} className="w-full h-full object-cover" />
                          {quadrosSel.includes(i) && <span className="absolute top-0.5 right-0.5 bg-purple-600 text-[10px] px-1 rounded">✓</span>}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="text-xs text-gray-400 block mb-1">Produto (já criado no Tiny): traz as medidas e os benefícios</label>
                  <select data-gi-modelo value={modeloId} onChange={(e) => escolherModelo(e.target.value)} disabled={!marca} className={campo}>
                    <option value="">{!marca ? "Escolha a marca primeiro" : modelos.length ? "Escolha o produto…" : todoCatalogo ? "Essa marca não tem produtos no catálogo" : "Essa marca não tem produtos criados no Tiny: crie o produto em Novos cadastros (Enviar ao Tiny) ou traga um do Tiny pelo SKU"}</option>
                    {modelos.map((m) => <option key={m.id} value={m.id}>{m.titulo}{m.sku ? ` (SKU ${m.sku})` : ""}{m.enviado_tiny_em ? " ✓ fotos já enviadas ao Tiny" : ""}</option>)}
                  </select>
                  <label className="flex items-center gap-2 mt-1.5 text-[11px] text-gray-400 cursor-pointer w-fit">
                    <input type="checkbox" data-gi-todo-catalogo className="accent-purple-600" checked={todoCatalogo} onChange={(e) => setTodoCatalogo(e.target.checked)} />
                    Mostrar todo o catálogo (inclui cadastros que ainda não existem no Tiny)
                  </label>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">SKU (nome dos arquivos)</label>
                  <input data-gi-sku value={sku} onChange={(e) => setSku(e.target.value)} onBlur={buscarMedidas} placeholder="ex.: 22819" className={campo} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" data-gi-tipo-medidas-barra>
                <span className="text-xs text-gray-400">Tipo de medidas deste produto:</span>
                {([["produto", "Produto (altura, largura, comprimento)", false], ["roupa", "Roupa (tabela de tamanhos)", true]] as const).map(([k, rot, ativa]) => (
                  <button key={k} type="button" data-gi-tipo-medidas={k} aria-pressed={tabela.ativa === ativa} onClick={() => mudarCategoria(ativa ? "roupa" : "acessorio")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tabela.ativa === ativa ? "bg-purple-700 border-purple-500 text-white" : "bg-[#0d0f18] border-gray-700 text-gray-300 hover:border-gray-500"}`}>{rot}</button>
                ))}
              </div>
              {tabela.ativa && (
                <div data-gi-tabela className="border border-gray-800 rounded-xl p-4 space-y-3">
                  <p className="text-sm font-semibold text-purple-300">Tabela de tamanhos (imagem de medidas de roupa)</p>
                  <p className="text-[11px] text-gray-400">A foto 1 (ou a escolhida) entra à esquerda e a tabela à direita, como nas lojas de moda. Vale para a posição “Tabela de tamanhos” e para a “Foto com guia de medidas” deste produto. Escreva as faixas como quiser (ex.: 76 – 79).</p>
                  <div><label className="text-xs text-gray-400 block mb-1">Título</label><textarea data-gi-tab-titulo rows={2} maxLength={160} value={tabela.titulo} onChange={(e) => mudarTabela((t) => ({ ...t, titulo: e.target.value }))} className={campo} /></div>
                  <div className="overflow-x-auto">
                    <table className="text-xs" data-gi-tab-grade>
                      <thead><tr>
                        {tabela.colunas.map((c, ci) => (
                          <th key={ci} className="p-1 align-bottom">
                            <input data-gi-tab-coluna={ci} value={c} maxLength={28} onChange={(e) => mudarTabela((t) => ({ ...t, colunas: t.colunas.map((x, k) => (k === ci ? e.target.value : x)) }))} className={`${campo} font-semibold min-w-[8rem]`} />
                            {ci > 1 && <button type="button" data-gi-tab-tirar-coluna={ci} onClick={() => mudarTabela((t) => ({ ...t, colunas: t.colunas.filter((_, k) => k !== ci), linhas: t.linhas.map((l) => l.filter((_, k) => k !== ci)) }))} className="text-[10px] text-red-300 hover:text-red-200 cursor-pointer">Tirar coluna</button>}
                          </th>
                        ))}
                        <th />
                      </tr></thead>
                      <tbody>
                        {tabela.linhas.map((l, ri) => (
                          <tr key={ri} data-gi-tab-linha={ri}>
                            {tabela.colunas.map((_, ci) => (
                              <td key={ci} className="p-1"><input data-gi-tab-celula={`${ri}-${ci}`} value={l[ci] ?? ""} maxLength={22} placeholder={ci === 0 ? "ex.: P / XS" : "ex.: 81 – 84"} onChange={(e) => mudarTabela((t) => ({ ...t, linhas: t.linhas.map((x, k) => (k === ri ? t.colunas.map((__, j) => (j === ci ? e.target.value : x[j] ?? "")) : x)) }))} className={`${campo} ${ci === 0 ? "font-semibold" : ""}`} /></td>
                            ))}
                            <td className="p-1"><button type="button" data-gi-tab-tirar-linha={ri} onClick={() => mudarTabela((t) => ({ ...t, linhas: t.linhas.filter((_, k) => k !== ri) }))} className="text-[11px] text-red-300 hover:text-red-200 cursor-pointer">Tirar</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {tabela.linhas.length < MAX_LINHAS && <button type="button" data-gi-tab-add-linha onClick={() => mudarTabela((t) => ({ ...t, linhas: [...t.linhas, t.colunas.map(() => "")] }))} className="text-xs text-purple-300 hover:text-purple-200 cursor-pointer">+ Adicionar tamanho</button>}
                    {tabela.colunas.length < MAX_COLUNAS && <button type="button" data-gi-tab-add-coluna onClick={() => mudarTabela((t) => ({ ...t, colunas: [...t.colunas, "Medida (cm)"], linhas: t.linhas.map((l) => [...l, ""]) }))} className="text-xs text-purple-300 hover:text-purple-200 cursor-pointer">+ Adicionar medida (coluna)</button>}
                    <button type="button" data-gi-tab-exemplo onClick={() => mudarTabela((t) => ({ ...TABELA_EXEMPLO, ativa: true, titulo: t.titulo || TABELA_EXEMPLO.titulo, rodape: t.rodape }))} className="text-xs text-gray-300 hover:text-white cursor-pointer">Preencher com o exemplo (PP a GG)</button>
                  </div>
                  <div><label className="text-xs text-gray-400 block mb-1">Frase do rodapé (opcional, ex.: “Por ter 3% de elastano, a peça costuma acompanhar as curvas.”)</label><input data-gi-tab-rodape maxLength={160} value={tabela.rodape} onChange={(e) => mudarTabela((t) => ({ ...t, rodape: e.target.value }))} className={campo} /></div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" data-gi-tab-salvar disabled={!modeloAtual || !!ocupado} onClick={salvarDadosModelo} className={`${botao} bg-purple-700 hover:bg-purple-600 text-white`}>Salvar tabela no modelo</button>
                    <span className="text-[11px] text-gray-500">{modeloAtual ? "Fica guardada no produto: da próxima vez é só escolher o modelo. Depois de mudar, gere as imagens de novo." : "Escolha o modelo para poder salvar; sem salvar, vale só nesta tela."}</span>
                  </div>
                </div>
              )}
              {!tabela.ativa && (
              <div>
                <p className="text-xs text-gray-400 mb-1">Medidas da imagem de medidas (vêm do modelo escolhido; sem modelo, da aba Dimensões e Peso pelo SKU; você pode editar). Pode usar vírgula ou ponto: 3,5.</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {([["altura", "Altura (cm)"], ["largura", "Largura (cm)"], ["comprimento", "Comprimento (cm)"]] as const).map(([k, rot]) => (
                    <label key={k} className="block text-[11px] text-gray-400">{rot}
                      <CampoMedida data-gi-medida={k} placeholder="ex.: 3,5" valor={medidas[k]} onMudar={(n) => setMedidas((m) => ({ ...m, [k]: n }))} className={`${campo} mt-1`} />
                    </label>
                  ))}
                  <label className="block text-[11px] text-gray-400">Capacidade (opcional)
                    <input data-gi-medida="capacidade" placeholder="ex.: 8 Litros" value={medidas.capacidade ?? ""} onChange={(e) => setMedidas((m) => ({ ...m, capacidade: e.target.value }))} className={`${campo} mt-1`} />
                  </label>
                </div>
                <div className="mt-3 space-y-2" data-gi-extras>
                  <p className="text-[11px] text-gray-400">Outras medidas (aparecem como mais linhas no “Guia de tamanho”; escreva o nome e o valor com a unidade que quiser, ex.: Alça = 55 cm, Boca = 9,5 cm).</p>
                  <datalist id="gi-nomes-medida">{["Alça", "Profundidade", "Boca", "Diâmetro", "Tamanho da alça", "Espessura"].map((n) => <option key={n} value={n} />)}</datalist>
                  {(medidas.extras || []).map((x, i) => (
                    <div key={i} data-gi-extra={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 md:max-w-xl">
                      <input data-gi-extra-nome list="gi-nomes-medida" maxLength={18} value={x.nome} placeholder="Nome (ex.: Alça)" onChange={(e) => setMedidas((m) => ({ ...m, extras: (m.extras || []).map((y, k) => (k === i ? { ...y, nome: e.target.value } : y)) }))} className={campo} />
                      <input data-gi-extra-valor maxLength={14} value={x.valor} placeholder="Valor (ex.: 55 cm)" onChange={(e) => setMedidas((m) => ({ ...m, extras: (m.extras || []).map((y, k) => (k === i ? { ...y, valor: e.target.value } : y)) }))} className={campo} />
                      <button type="button" data-gi-extra-tirar onClick={() => setMedidas((m) => ({ ...m, extras: (m.extras || []).filter((_, k) => k !== i) }))} className="text-xs text-red-300 hover:text-red-200 cursor-pointer px-2">Tirar</button>
                    </div>
                  ))}
                  {(medidas.extras || []).length < MAX_EXTRAS && (
                    <button type="button" data-gi-add-extra onClick={() => setMedidas((m) => ({ ...m, extras: [...(m.extras || []), { nome: "", valor: "" }] }))} className="text-xs text-purple-300 hover:text-purple-200 cursor-pointer">+ Adicionar medida</button>
                  )}
                </div>
              </div>
              )}
              {modeloAtual && (
                <div data-gi-beneficios className="border border-gray-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-3 justify-between">
                    <p className="text-sm font-semibold text-purple-300">Imagem de benefícios (usa o layout “Benefícios do modelo” do padrão da marca)</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
                      <label className="flex items-center gap-1">Quantos benefícios
                        <select data-gi-qtd-beneficios value={qtdBeneficios} onChange={(e) => setQtdBeneficios(Number(e.target.value))} className="bg-[#0d0f18] border border-gray-700 rounded px-2 py-1">
                          {Array.from({ length: MAX_BENEFICIOS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                        </select></label>
                      <button type="button" data-gi-sugerir onClick={sugerirBeneficios} disabled={!!ocupado} className={`${botao} bg-purple-700 hover:bg-purple-600 text-white py-1.5`}>Sugerir benefícios com IA</button>
                      <button type="button" data-gi-salvar-modelo onClick={salvarDadosModelo} disabled={!!ocupado} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white py-1.5`}>Salvar no modelo</button>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-gray-300">Foto usada na imagem de benefícios
                    <select data-gi-ben-foto value={fotoBeneficios} onChange={(e) => mudarFotoBeneficios(Number(e.target.value))} className="bg-[#0d0f18] border border-gray-700 rounded px-2 py-1">
                      <option value={0}>Automática</option>
                      {fotos.map((_, i) => <option key={i} value={i + 1}>Foto {i + 1}</option>)}
                    </select></label>
                  <div className="grid md:grid-cols-2 gap-3">
                    <input data-gi-linha1 value={dadosModelo.linha1} onChange={(e) => setDadosModelo((d) => ({ ...d, linha1: e.target.value }))} placeholder="Título, linha 1 (fina) — ex.: Touca" className={campo} />
                    <input data-gi-linha2 value={dadosModelo.linha2} onChange={(e) => setDadosModelo((d) => ({ ...d, linha2: e.target.value }))} placeholder="Título, linha 2 (grossa) — ex.: Flat Swim Cap" className={campo} />
                  </div>
                  {dadosModelo.beneficios.map((b, i) => (
                    <div key={i} data-gi-beneficio={i} className="grid md:grid-cols-[1fr_2fr_auto] gap-2">
                      <input data-gi-ben-titulo value={b.titulo} onChange={(e) => mudarBeneficio(i, "titulo", e.target.value)} placeholder="Título do benefício" className={campo} />
                      <input data-gi-ben-descricao value={b.descricao} onChange={(e) => mudarBeneficio(i, "descricao", e.target.value)} placeholder="Descrição curta" className={campo} />
                      <button type="button" onClick={() => setDadosModelo((d) => ({ ...d, beneficios: d.beneficios.filter((_, k) => k !== i) }))} className="text-xs text-red-300 hover:text-red-200 cursor-pointer px-2" aria-label="Tirar benefício">Tirar</button>
                    </div>
                  ))}
                  {dadosModelo.beneficios.length < MAX_BENEFICIOS && (
                    <button type="button" data-gi-add-beneficio onClick={() => setDadosModelo((d) => ({ ...d, beneficios: [...d.beneficios, { titulo: "", descricao: "" }] }))} className="text-xs text-purple-300 hover:text-purple-200 cursor-pointer">+ Adicionar benefício à mão</button>
                  )}
                  {dadosModelo.beneficios.length === 0 && <p className="text-xs text-gray-500">Ainda sem benefícios neste modelo: clique em “Sugerir benefícios com IA” (a IA só reorganiza o que está na descrição do modelo) ou escreva à mão. Depois salve no modelo.</p>}
                </div>
              )}
              {fotos.length > 0 && padroes.some((x) => x.tipo === "cena_ia" && x.ativo) && (
                <div data-gi-cena-bloco className="border border-gray-800 rounded-xl p-4 space-y-3">
                  <p className="text-sm font-semibold text-purple-300">Foto usada na Cena (IA) (imagem ambientada)</p>
                  {padroes.filter((x) => x.tipo === "cena_ia" && x.ativo).sort((a, b) => a.posicao - b.posicao).map((x) => <div key={x.posicao}>{escolhaFotosCena(x)}</div>)}
                  <p className="text-xs text-gray-500">A IA também lê o produto escolhido (título, categoria e medidas) para mostrar o uso certo: garrafa na mão ou sobre a mesa, mochila nas costas, bolsa no ombro etc.</p>
                </div>
              )}
              <button type="button" data-gi-gerar onClick={gerar} disabled={!!ocupado || !marca || !fotos.length}
                className={`${botao} bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2.5`}>Gerar {ativosQtd || ""} imagem(ns){variacoesProduto.length > 0 && variacaoAtiva ? " desta variação" : ""}</button>
              {variacoesProduto.length > 0 && (
                <button type="button" data-gi-gerar-todas onClick={gerarTodasVariacoes} disabled={!!ocupado || !!emLote || !marca}
                  className={`${botao} ml-3 bg-purple-700 hover:bg-purple-600 text-white px-6 py-2.5`}>Gerar todas as variações com foto</button>
              )}
            </div>

            {resultados.length > 0 && (
              <div className="bg-[#131625] p-6 rounded-xl border border-emerald-900/60 space-y-4" data-gi-resultado>
                <div className="flex flex-wrap items-center gap-3 justify-between">
                  <h2 className="text-lg font-semibold text-emerald-300">2. Imagens geradas</h2>
                  <button type="button" data-gi-zip onClick={baixarZip} disabled={!resultados.some((r) => r.blob)} className={`${botao} bg-emerald-600 hover:bg-emerald-500 text-white`}>Baixar tudo (.zip)</button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {resultados.map((r) => (
                    <div key={r.posicao} data-gi-imagem={r.posicao} className="bg-[#0d0f18] border border-gray-800 rounded-xl p-3 space-y-2">
                      <p className="text-sm font-semibold">{r.posicao}. {r.nome}</p>
                      {r.url ? (
                        <div data-gi-arraste={r.posicao} onPointerDown={(e) => iniciarArraste(e, r)} onPointerMove={moverArraste} onPointerUp={soltarArraste} onPointerCancel={soltarArraste}
                          title={r.montagem ? "Arraste para mover o produto" : undefined} style={{ touchAction: r.montagem ? "none" : undefined }}
                          className={`relative ${r.montagem ? (arrastando === r.posicao ? "cursor-grabbing" : "cursor-grab") : ""}`}>
                          <img src={r.url} alt={r.nome} draggable={false} className="w-full rounded-lg border border-gray-800 bg-white select-none" />
                        </div>)
                        : <div data-gi-travada className="aspect-square flex items-center justify-center text-center text-sm text-gray-400 border border-dashed border-gray-700 rounded-lg p-4">
                            {r.travada ? `🔒 ${r.travada}` : `⚠️ ${r.erro || "não gerou"}`}
                          </div>}
                      <div className="flex items-center justify-between gap-2 text-xs text-gray-400">
                        <span>{r.largura}×{r.altura}px{r.url ? ` · ${r.arquivo}` : ""}</span>
                        <span className="flex items-center gap-3">
                          <button type="button" data-gi-regerar={r.posicao} onClick={() => regerar(r.posicao)} disabled={!!ocupado}
                            title={padroes.find((x) => x.posicao === r.posicao)?.tipo === "cena_ia" ? "Gera outra imagem só desta posição (consome créditos de IA do Canva)" : "Refaz só esta imagem com os dados atuais da tela"}
                            className="text-amber-300 hover:text-amber-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">{regerando === r.posicao ? "Regerando…" : "↻ Regerar"}</button>
                          {r.montagem && r.url && !r.logoMelhorada && (() => { const pp = padroes.find((x) => x.posicao === r.posicao); return pp && closesDaPosicao(pp).length > 0 ? (
                            <button type="button" data-gi-melhorar-logo={r.posicao} onClick={() => melhorarLogoDoCartao(r.posicao)} disabled={!!ocupado} title="A IA melhora só a logo, usando o close enviado (gasta créditos de IA do Canva)"
                              className="text-sky-300 hover:text-sky-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">✨ Melhorar logo com IA</button>) : null; })()}
                          {r.url && <button type="button" onClick={() => baixar(r)} className="text-purple-300 hover:text-purple-200 cursor-pointer">Baixar</button>}
                        </span>
                      </div>
                      {r.aviso && <p data-gi-aviso className="text-xs text-amber-300">{r.aviso}</p>}
                      {(() => { const pc = padroes.find((x) => x.posicao === r.posicao && x.tipo === "cena_ia"); return pc && fotos.length > 0 ? <div className="border-t border-gray-800 pt-2">{escolhaFotosCena(pc, true)}</div> : null; })()}
                      {r.montagem && !r.guia && !ehTabela(r.posicao) && r.url && (() => {
                        const enq = ajustes[r.posicao]?.enquadre; const tam = enq?.tamanho ?? r.tamanhoAuto ?? 50;
                        return (
                          <div data-gi-enquadre={r.posicao} className="border-t border-gray-800 pt-2 space-y-1 text-xs text-gray-300">
                            <p className="text-gray-400">Arraste a imagem com o mouse para mover o produto, ou use os controles. O que você muda vale só para esta imagem.</p>
                            {r.layout !== "colagem" && fotos.length > 1 && (
                              <label className="flex items-center gap-2">Foto usada
                                <select data-gi-ajuste-foto value={r.fotoUsada || 1} onChange={(e) => ajustarMedidas(r.posicao, { foto: Number(e.target.value) })} className="bg-[#0d0f18] border border-gray-700 rounded px-2 py-1">
                                  {fotos.map((_, i) => <option key={i} value={i + 1}>Foto {i + 1}</option>)}
                                </select></label>)}
                            <Desliza rot="Tamanho (0–100)" id="enq-tamanho" min={1} max={100} unidade="" valor={tam} onMudar={(v) => ajustarEnquadre(r.posicao, { tamanho: v })} />
                            <Desliza rot="Mover ← →" id="enq-dx" min={-50} max={50} valor={(enq?.dx || 0) * 100} onMudar={(v) => ajustarEnquadre(r.posicao, { dx: v / 100 })} />
                            <Desliza rot="Mover ↑ ↓" id="enq-dy" min={-50} max={50} valor={(enq?.dy || 0) * 100} onMudar={(v) => ajustarEnquadre(r.posicao, { dy: v / 100 })} />
                            {enq && <button type="button" data-gi-enq-reset onClick={() => ajustarMedidas(r.posicao, { enquadre: undefined })} className="text-amber-300 hover:text-amber-200 cursor-pointer">Voltar ao automático</button>}
                          </div>
                        );
                      })()}
                      {r.guia && (
                        <div data-gi-ajuste className="border-t border-gray-800 pt-2 space-y-2 text-xs text-gray-300">
                          {!r.guia.limpo && !ajustes[r.posicao]?.edicao && <p className="text-amber-300">As medidas não couberam sem encostar no produto. Use outra foto ou ajuste a caixa abaixo.</p>}
                          <label className="flex items-center gap-2">Foto usada
                            <select data-gi-ajuste-foto value={r.guia.foto} onChange={(e) => ajustarMedidas(r.posicao, { foto: Number(e.target.value) })} className="bg-[#0d0f18] border border-gray-700 rounded px-2 py-1">
                              {fotos.map((_, i) => <option key={i} value={i + 1}>Foto {i + 1}</option>)}
                            </select></label>
                          <p className="text-gray-400">Arraste a imagem com o mouse para mover o produto. A caixa abaixo é o corpo do produto (onde as setas encostam); ajuste se alguma seta ficou fora do lugar:</p>
                          
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                            {([["x0", "Esquerda"], ["x1", "Direita"], ["y0", "Topo"], ["y1", "Base"]] as const).map(([k, rot]) => (
                              <label key={k} className="flex items-center gap-2">{rot}
                                <input data-gi-caixa={k} type="range" min={0} max={100} value={Math.round(r.guia!.corpo[k] * 100)} className="flex-1"
                                  onChange={(e) => ajustarMedidas(r.posicao, { corpo: { ...r.guia!.corpo, [k]: Number(e.target.value) / 100 } })} /></label>
                            ))}
                          </div>
                          {(() => {
                            const ed: EdicaoMedidas = ajustes[r.posicao]?.edicao || {}; const ped = (f: (e: EdicaoMedidas) => EdicaoMedidas) => editarMedidas(r.posicao, f);
                            const pr = ed.produto || {};
                            const elementos = [["altura", "Altura", medidas.altura], ["largura", "Largura", medidas.largura], ["comprimento", "Comprimento", medidas.comprimento]] as const;
                            return (
                              <details data-gi-edicao className="border border-gray-800 rounded-lg p-2">
                                <summary className="cursor-pointer text-purple-300 font-semibold">Editar a imagem de medidas (avançado)</summary>
                                <div className="mt-2 space-y-3">
                                  <p className="text-gray-400">Tudo é opcional: o que você não mexer continua automático. O que você muda vale só para esta imagem.</p>
                                  <div className="space-y-1">
                                    <p className="font-semibold text-gray-200">Produto</p>
                                    <Desliza rot="Tamanho (0–100)" id="produto-fator" min={5} max={100} unidade="" valor={(pr.fator ?? r.guia!.fator) * 100} onMudar={(v) => ped((e) => ({ ...e, produto: { ...e.produto, fator: v / 100 } }))} />
                                    <Desliza rot="Mover ← →" id="produto-dx" min={-30} max={30} valor={(pr.dx || 0) * 100} onMudar={(v) => ped((e) => ({ ...e, produto: { ...e.produto, dx: v / 100 } }))} />
                                    <Desliza rot="Mover ↑ ↓" id="produto-dy" min={-30} max={30} valor={(pr.dy || 0) * 100} onMudar={(v) => ped((e) => ({ ...e, produto: { ...e.produto, dy: v / 100 } }))} />
                                    <label className="flex items-center gap-2"><span className="w-28 shrink-0">Tipografia</span>
                                      <select data-gi-ed="tipografia" value={ed.tipografia || "condensada"} onChange={(e) => ped((x) => ({ ...x, tipografia: e.target.value as TipografiaMedidas }))} className="bg-[#0d0f18] border border-gray-700 rounded px-2 py-1">
                                        <option value="condensada">Condensada (padrão)</option>
                                        <option value="helvetica">Helvetica Neue (a dos benefícios)</option>
                                        <option value="arial">Arial</option>
                                      </select></label>
                                    <Desliza rot="Tamanho do texto" id="fonte" min={60} max={160} valor={(ed.fonte || 1) * 100} onMudar={(v) => ped((e) => ({ ...e, fonte: v / 100 }))} />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="flex items-center gap-2 font-semibold text-gray-200"><input data-gi-ed="guia-mostrar" type="checkbox" checked={!ed.guia?.ocultar} onChange={(e) => ped((x) => ({ ...x, guia: { ...x.guia, ocultar: !e.target.checked } }))} /> Guia de tamanho (caixa)</label>
                                    {!ed.guia?.ocultar && (<>
                                      <Desliza rot="Tamanho" id="guia-escala" min={50} max={150} valor={(ed.guia?.escala || 1) * 100} onMudar={(v) => ped((x) => ({ ...x, guia: { ...x.guia, escala: v / 100 } }))} />
                                      <Desliza rot="Mover ← →" id="guia-dx" min={-10} max={60} valor={(ed.guia?.dx || 0) * 100} onMudar={(v) => ped((x) => ({ ...x, guia: { ...x.guia, dx: v / 100 } }))} />
                                      <Desliza rot="Mover ↑ ↓" id="guia-dy" min={-5} max={70} valor={(ed.guia?.dy || 0) * 100} onMudar={(v) => ped((x) => ({ ...x, guia: { ...x.guia, dy: v / 100 } }))} />
                                    </>)}
                                  </div>
                                  {elementos.map(([k, rot, v]) => (
                                    <div key={k} data-gi-ed-bloco={k} className="space-y-1">
                                      <label className="flex items-center gap-2 font-semibold text-gray-200"><input data-gi-ed={`${k}-mostrar`} type="checkbox" checked={!ed[k]?.ocultar} onChange={(e) => ped((x) => ({ ...x, [k]: { ...x[k], ocultar: !e.target.checked } }))} /> {rot} (seta e texto)</label>
                                      {!ed[k]?.ocultar && (<>
                                        <input data-gi-ed={`${k}-texto`} maxLength={24} value={ed.textos?.[k] ?? textoMedida(v)} onChange={(e) => ped((x) => ({ ...x, textos: { ...x.textos, [k]: e.target.value } }))} placeholder="Texto da medida (ex.: 23,5 cm)" className="w-full bg-[#0d0f18] border border-gray-700 rounded px-2 py-1" />
                                        <Desliza rot="Texto ← →" id={`${k}-dx`} min={-30} max={30} valor={(ed[k]?.dx || 0) * 100} onMudar={(n) => ped((x) => ({ ...x, [k]: { ...x[k], dx: n / 100 } }))} />
                                        <Desliza rot="Texto ↑ ↓" id={`${k}-dy`} min={-30} max={30} valor={(ed[k]?.dy || 0) * 100} onMudar={(n) => ped((x) => ({ ...x, [k]: { ...x[k], dy: n / 100 } }))} />
                                      </>)}
                                    </div>
                                  ))}
                                  <div className="space-y-1">
                                    <label className="flex items-center gap-2 font-semibold text-gray-200"><input data-gi-ed="capacidade-mostrar" type="checkbox" checked={!ed.capacidade?.ocultar} onChange={(e) => ped((x) => ({ ...x, capacidade: { ...x.capacidade, ocultar: !e.target.checked } }))} /> Capacidade (gota)</label>
                                    {!ed.capacidade?.ocultar && (<>
                                      <input data-gi-ed="capacidade-texto" maxLength={24} value={ed.textos?.capacidade ?? String(medidas.capacidade || "")} onChange={(e) => ped((x) => ({ ...x, textos: { ...x.textos, capacidade: e.target.value } }))} placeholder="Ex.: 8 Litros" className="w-full bg-[#0d0f18] border border-gray-700 rounded px-2 py-1" />
                                      <Desliza rot="Mover ← →" id="capacidade-dx" min={-60} max={10} valor={(ed.capacidade?.dx || 0) * 100} onMudar={(n) => ped((x) => ({ ...x, capacidade: { ...x.capacidade, dx: n / 100 } }))} />
                                      <Desliza rot="Mover ↑ ↓" id="capacidade-dy" min={-5} max={80} valor={(ed.capacidade?.dy || 0) * 100} onMudar={(n) => ped((x) => ({ ...x, capacidade: { ...x.capacidade, dy: n / 100 } }))} />
                                    </>)}
                                  </div>
                                  <button type="button" data-gi-ed-reset onClick={() => ajustarMedidas(r.posicao, { edicao: undefined, corpo: undefined })} className="text-amber-300 hover:text-amber-200 cursor-pointer">Voltar tudo ao automático</button>
                                </div>
                              </details>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {modeloId && (
              <EnviarImagensTiny supabase={supabase} produtoId={modeloId} produtoSku={modeloAtual?.sku || sku || null} titulo={modeloAtual?.titulo || "produto"} variacoes={variacoesProduto}
                versaoFotos={versaoFotos} onEnviado={concluirEnvio} />
            )}
          </>
        )}


        {aba === "padrao" && (
          <div className="space-y-4" data-gi-padrao>
            {!marcaAtual && <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 text-sm text-gray-400">Escolha ou digite a marca acima para ver e editar o padrão dela.</div>}
            {marcaAtual && padroes.length === 0 && (
              <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-3">
                <p className="text-sm text-gray-300">A marca <strong>{marcaAtual}</strong> ainda não tem padrão de imagens.</p>
                <button type="button" data-gi-criar-padrao onClick={criarPadraoInicial} className={`${botao} bg-purple-700 hover:bg-purple-600 text-white`}>Criar padrão inicial (5 posições)</button>
              </div>
            )}
            {marcaAtual && padroes.length > 0 && (
              <>
                {padroes.map((p) => (
                  <div key={p.posicao} data-gi-posicao={p.posicao} className="bg-[#131625] p-5 rounded-xl border border-gray-800 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="bg-purple-900/60 text-purple-200 text-sm font-bold px-3 py-1 rounded-lg">{p.posicao}</span>
                      <input data-gi-nome value={p.nome} onChange={(e) => ajustar(p.posicao, { nome: e.target.value })} placeholder="Nome da imagem" className={campo + " max-w-xs"} />
                      <select data-gi-tipo value={p.tipo} onChange={(e) => ajustar(p.posicao, { tipo: e.target.value as any })} className={campo + " max-w-[16rem]"}>
                        <option value="montagem">Montagem com as minhas fotos</option>
                        <option value="cena_ia">Cena criada por IA (travada)</option>
                      </select>
                      <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer"><input type="checkbox" checked={p.ativo} onChange={(e) => ajustar(p.posicao, { ativo: e.target.checked })} /> Gerar esta imagem</label>
                      <button type="button" data-gi-remover-posicao onClick={() => removerPosicao(p.posicao)} className="ml-auto text-xs text-red-300 hover:text-red-200 cursor-pointer">Tirar esta imagem</button>
                    </div>
                    <div className="grid md:grid-cols-4 gap-3">
                      {p.tipo === "montagem" && (
                        <div className="md:col-span-2"><label className="text-xs text-gray-400 block mb-1">Layout</label>
                          <select data-gi-layout value={p.layout} onChange={(e) => ajustar(p.posicao, { layout: e.target.value as LayoutImagem })} className={campo}>
                            {(Object.keys(ROTULO_LAYOUT) as LayoutImagem[]).map((l) => <option key={l} value={l}>{ROTULO_LAYOUT[l]}</option>)}
                          </select></div>
                      )}
                      <div><label className="text-xs text-gray-400 block mb-1">Largura (px)</label><input type="number" min={200} max={4000} value={p.largura} onChange={(e) => ajustar(p.posicao, { largura: Number(e.target.value) })} className={campo} /></div>
                      <div><label className="text-xs text-gray-400 block mb-1">Altura (px)</label><input type="number" min={200} max={4000} value={p.altura} onChange={(e) => ajustar(p.posicao, { altura: Number(e.target.value) })} className={campo} /></div>
                      {p.tipo === "montagem" && (
                        <div className="md:col-span-2"><label className="text-xs text-gray-400 block mb-1">Fundo da foto</label>
                          <select data-gi-fundo-modo value={p.fundo_modo} onChange={(e) => ajustar(p.posicao, { fundo_modo: e.target.value as FundoModo })} className={campo}>
                            <option value="liso">Fundo branco/liso: tira o fundo da foto</option>
                            <option value="ambientado">Ambientado: mantém o fundo da foto</option>
                          </select></div>
                      )}
                      {(p.tipo !== "montagem" || p.fundo_modo === "liso") && <div><label className="text-xs text-gray-400 block mb-1">Cor do fundo</label><input data-gi-fundo-cor type="color" value={p.fundo} onChange={(e) => ajustar(p.posicao, { fundo: e.target.value })} className="h-10 w-full bg-transparent" /></div>}
                      <div><label className="text-xs text-gray-400 block mb-1">Margem (% do menor lado)</label><input type="number" min={0} max={40} value={p.margem_pct} onChange={(e) => ajustar(p.posicao, { margem_pct: Number(e.target.value) })} className={campo} /></div>
                      <div><label className="text-xs text-gray-400 block mb-1">Formato</label>
                        <select value={p.formato} onChange={(e) => ajustar(p.posicao, { formato: e.target.value as any })} className={campo}><option value="jpg">JPG</option><option value="png">PNG</option></select></div>
                      <div className="md:col-span-2"><label className="text-xs text-gray-400 block mb-1">Fotos usadas (vazio = automático)</label>
                        <div className="flex flex-wrap gap-3 text-sm">{Array.from({ length: MAX_FOTOS }, (_, i) => i + 1).map((n) => (
                          <label key={n} className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={p.fotos.includes(n)}
                            onChange={(e) => ajustar(p.posicao, { fotos: e.target.checked ? [...p.fotos, n].sort() : p.fotos.filter((x) => x !== n) })} />{n}</label>
                        ))}</div></div>
                    </div>
                    {p.tipo === "montagem" && (
                      <div className="grid md:grid-cols-4 gap-3">
                        <div className="md:col-span-2"><label className="text-xs text-gray-400 block mb-1">Logo da marca (PNG transparente é o melhor)</label>
                          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { enviarLogo(p.posicao, e.target.files?.[0], false); e.target.value = ""; }}
                            className="block text-xs text-gray-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-gray-700 file:text-white file:cursor-pointer" />
                          {p.logo_url && <div className="flex items-center gap-3 mt-2"><img src={p.logo_url} alt="logo" className="h-10 bg-white/90 rounded p-1" />
                            <button type="button" onClick={() => ajustar(p.posicao, { logo_url: null })} className="text-xs text-red-300 hover:text-red-200 cursor-pointer">Tirar logo</button>
                            <button type="button" onClick={() => setPadroes((l) => l.map((x) => ({ ...x, logo_url: p.logo_url })))} className="text-xs text-purple-300 hover:text-purple-200 cursor-pointer">Usar em todas as posições</button></div>}
                        </div>
                        <div><label className="text-xs text-gray-400 block mb-1">Posição do logo</label>
                          <select value={p.logo_posicao} onChange={(e) => ajustar(p.posicao, { logo_posicao: e.target.value as LogoPosicao })} className={campo}>
                            {(Object.keys(ROTULO_LOGO) as LogoPosicao[]).map((l) => <option key={l} value={l}>{ROTULO_LOGO[l]}</option>)}</select></div>
                        <div><label className="text-xs text-gray-400 block mb-1">Tamanho do logo (% da largura)</label><input type="number" min={3} max={50} value={p.logo_tamanho_pct} onChange={(e) => ajustar(p.posicao, { logo_tamanho_pct: Number(e.target.value) })} className={campo} /></div>
                      </div>
                    )}
                    {p.tipo === "montagem" && p.layout === "beneficios" && (
                      <div><label className="text-xs text-gray-400 block mb-1">Textos de benefícios (um por linha)</label>
                        <textarea data-gi-textos rows={4} value={p.textos.join("\n")} onChange={(e) => ajustar(p.posicao, { textos: e.target.value.split("\n") })} className={campo} /></div>
                    )}
                    {p.tipo === "montagem" && (p.layout === "medidas" || p.layout === "beneficios" || p.layout === "tabela_tamanhos") && (
                      <div className="grid grid-cols-2 gap-3 max-w-xs">
                        <div><label className="text-xs text-gray-400 block mb-1">Cor do texto</label><input type="color" value={p.cor_texto} onChange={(e) => ajustar(p.posicao, { cor_texto: e.target.value })} className="h-10 w-full bg-transparent" /></div>
                        <div><label className="text-xs text-gray-400 block mb-1">Cor de destaque</label><input type="color" value={p.cor_destaque} onChange={(e) => ajustar(p.posicao, { cor_destaque: e.target.value })} className="h-10 w-full bg-transparent" /></div>
                      </div>
                    )}
                    {p.tipo === "cena_ia" && (
                      <div><label className="text-xs text-gray-400 block mb-1">Instrução para a IA (como deve ser a cena)</label>
                        <textarea data-gi-prompt rows={3} value={p.prompt_ia} onChange={(e) => ajustar(p.posicao, { prompt_ia: e.target.value })} className={campo} />
                        <label className="text-xs text-gray-400 block mt-3 mb-1">O que NÃO pode acontecer (prompt negativo, uma regra por linha)</label>
                        <textarea data-gi-prompt-negativo rows={5} value={p.prompt_negativo} onChange={(e) => ajustar(p.posicao, { prompt_negativo: e.target.value })} className={campo}
                          placeholder="Ex.: faltar a etiqueta/logo do produto; a alça sem a ombreira; a estampa alterada…" />
                        <p className="text-xs text-gray-500 mt-1">O Canva não tem um campo de prompt negativo próprio: o app junta estas linhas ao pedido como “Must NOT happen”. Escreva em inglês, se puder, e diga também o que deve ficar (ex.: “the rubber brand label on the front must be visible”). Texto muito pequeno, como letras de uma etiqueta, o gerador nem sempre consegue reproduzir.</p>
                        <div className="flex flex-wrap items-center gap-3 mt-1">
                          <button type="button" data-gi-prompt-pessoa onClick={() => ajustar(p.posicao, { prompt_ia: PROMPT_CENA_PESSOA, prompt_negativo: PROMPT_NEGATIVO_CENA })} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white py-1 text-xs`}>Usar o prompt padrão “pessoa usando o produto” (com o negativo)</button>
                          <span className="text-xs text-gray-500">Os campos {"{{titulo}}"}, {"{{beneficios}}"}, {"{{altura}}"}… são preenchidos com o modelo escolhido na hora de gerar (escolha o modelo na aba Gerar).</span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{canva.conectado || statusIA.configurado ? "Serviço de imagem configurado." : canva.chaves ? "🔒 Falta conectar o Canva (botão no topo da página): o padrão já fica salvo." : "🔒 Travada por enquanto: o padrão já fica salvo e passa a valer quando o serviço de imagem for configurado."}</p></div>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" data-gi-add-posicao onClick={adicionarPosicao} disabled={padroes.length >= MAX_POSICOES} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>+ Adicionar imagem ({padroes.length}/{MAX_POSICOES})</button>
                  <span className="text-xs text-gray-500">Cada imagem tem o seu layout, fotos e fundo. Salve o padrão para valer.</span>
                </div>
                <button type="button" data-gi-salvar onClick={salvarPadrao} disabled={!!ocupado} className={`${botao} bg-purple-700 hover:bg-purple-600 text-white px-6 py-2.5`}>Salvar padrão de {marcaAtual}</button>
                {msg && <p data-gi-msg-salvar className="text-sm text-amber-200">{msg}</p>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
