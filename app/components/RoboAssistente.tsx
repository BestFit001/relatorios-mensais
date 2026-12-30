"use client";
// Assistente do robô com IA: botão redondo acima do chat (coluna da direita) que abre uma conversa para buscar dados dos canais,
// tarefas e cadastros do próprio usuário. Quem responde é /api/robo (a IA usa ferramentas de dados; a chave fica só no servidor).
// O robô continua aparecendo sozinho com os lembretes (RoboTarefas); aqui é a conversa e a mensagem semanal de parabéns.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { nomeDeExibicao } from "../../lib/nomesBase";
import { agoraSP, addDias, diaDaSemana } from "../../lib/tarefas";
import AgentesRobo from "./AgentesRobo";
import ListaPaginada from "./ListaPaginada";
import { funcaoDe, type Funcao } from "../../lib/perfis";
import type { PostProposto } from "../../lib/roboFuncao";
import type { MetaConversa } from "../../lib/roboConversas";
import { AVATARES, type AvatarId } from "../../lib/roboAvatar";
import { escolherAvatar, useAvatarRobo } from "./avatarRobo";
import { ESTILO_ROBO, EVENTO_ROBO_ABRIR, EVENTO_ROBO_PAINEL, RoboCabeca, RoboSvg } from "./RoboTarefas";

interface ArquivoMsg { nome: string; slides: number; roteiro: string; base64?: string }   // base64 só existe na memória: não vai para o sessionStorage
interface Msg { role: "user" | "assistant"; content: string; erro?: boolean; arquivos?: ArquivoMsg[]; posts?: PostProposto[] }
const SUGESTOES_ANALISTA = [
  "Como foi o faturamento dos meus canais essa semana?",
  "Quanto cresci da semana passada para essa?",
  "Quais itens mais venderam neste mês?",
  "O que eu tenho para entregar?",
  "Como foi a minha semana?",
  "Monte uma apresentação com o resultado dos meus canais neste mês",
];
const SUGESTOES_POR_FUNCAO: Record<Funcao, string[]> = {
  analista: SUGESTOES_ANALISTA,
  consultivo: [
    "Como foi o faturamento do negócio todo esta semana?",
    "Qual canal mais cresceu em relação à semana passada?",
    "Qual marca vendeu mais neste mês?",
    "Quais produtos estão com estoque acabando e vendendo bem?",
    "Quais produtos estão parados?",
    "Monte uma apresentação com o resultado do mês",
  ],
  marketing: [
    "Quais são os 10 itens mais vendidos do mês e quais têm estoque para divulgar?",
    "Qual marca está vendendo mais neste mês?",
    "Quais produtos têm maior giro?",
    "O que está em alta no Instagram para moda fitness e praia agora?",
    "Crie um carrossel com os produtos mais vendidos que têm estoque",
    "Quais datas comerciais vêm aí e que posts eu posso fazer?",
  ],
  admin: [
    "Como foi o faturamento do negócio todo esta semana?",
    "Qual marca vendeu mais neste mês?",
    "Quais produtos estão com estoque acabando e vendendo bem?",
    "Quanto cresci da semana passada para essa?",
    "Monte uma apresentação com o resultado do mês",
    "O que eu tenho para entregar?",
  ],
};
const APRESENTACAO_POR_FUNCAO: Record<Funcao, string> = {
  analista: "Eu busco os números dos seus canais para você: faturamento, crescimento, itens que mais venderam, tarefas e cadastros, e também monto apresentações em PowerPoint. É só pedir.",
  consultivo: "Eu busco os números do negócio todo para você: faturamento por canal, marcas, itens que mais venderam, estoque e giro, e também monto apresentações em PowerPoint. É só pedir.",
  marketing: "Eu cruzo vendas, estoque do Tiny, giro, marcas e datas comerciais com o que está em alta na internet para sugerir posts, carrosséis e vídeos com legenda pronta. A imagem sai no IA Posts, já preenchida. É só pedir.",
  admin: "Eu busco os números do negócio todo (canais, marcas, estoque e giro), monto apresentações em PowerPoint e também sugiro ideias de posts com tendências da internet. É só pedir.",
};
const SUBTITULO_POR_FUNCAO: Record<Funcao, string> = {
  analista: "Pergunte sobre vendas, tarefas e cadastros dos seus canais",
  consultivo: "Pergunte sobre o negócio todo: vendas, estoque e marcas",
  marketing: "Dados de vendas e estoque + tendências para criar posts",
  admin: "Pergunte sobre o negócio todo ou peça ideias de posts",
};
const lerFuncao = (): Funcao => { try { return funcaoDe(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.perfil); } catch { return "analista"; } };
const MAX = 6000;
const PEDE_APRESENTACAO = /apresenta|slide|powerpoint|power point|\bppt/i;

/** Baixa o .pptx montado pelo servidor (vem em base64). */
function baixarArquivo(a: ArquivoMsg) {
  if (!a.base64) return;
  const bin = atob(a.base64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
  const l = document.createElement("a"); l.href = url; l.download = a.nome; document.body.appendChild(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/** O que vai para o servidor: o texto e, nas respostas com arquivo, o roteiro dele (a IA precisa lembrar o que montou para ajustar). */
const paraServidor = (m: Msg) => ({ role: m.role, content: m.arquivos?.length ? `${m.content}\n\n[Arquivos gerados nesta resposta]\n${m.arquivos.map((a) => `${a.nome} (${a.slides} slides): ${a.roteiro}`).join("\n")}` : m.content });

const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};
/** Segunda-feira da semana de hoje (AAAA-MM-DD): a mensagem de parabéns vale uma vez por semana. */
const semanaDe = () => { const h = agoraSP().data; return addDias(h, -((diaDaSemana(h) + 6) % 7)); };

/** **negrito** e listas com "- " ou "* " (sem HTML cru: o texto da IA nunca vira marcação). */
function Texto({ t }: { t: string }) {
  const negrito = (s: string, k: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={k + i} className="font-bold text-white">{p.slice(2, -2)}</strong> : <React.Fragment key={k + i}>{p}</React.Fragment>));
  const linhas = t.split("\n");
  return (
    <div className="space-y-1">
      {linhas.map((l, i) => {
        const item = l.match(/^\s*[-*•]\s+(.*)$/);
        if (item) return <div key={i} className="flex gap-1.5 pl-1"><span aria-hidden>•</span><span>{negrito(item[1], "i" + i)}</span></div>;
        if (!l.trim()) return <div key={i} className="h-1" />;
        return <p key={i}>{negrito(l, "p" + i)}</p>;
      })}
    </div>
  );
}

const ROTULO_TIPO: Record<string, string> = { imagem: "Imagem", carrossel: "Carrossel", video: "Vídeo", reels: "Reels", story: "Story" };
const ROTULO_ROTEIRO: Record<string, string> = { carrossel: "Slide", video: "Cena", reels: "Cena", story: "Cena", imagem: "Item" };
const legendaCompleta = (p: PostProposto) => [p.legenda, p.hashtags.length ? p.hashtags.map((h) => "#" + h).join(" ") : ""].filter(Boolean).join("\n\n");

/** Leva a ideia para o IA Posts (Marketing), que gera a imagem pelo Canva já com ideia, frase, legenda e formato preenchidos. */
function abrirNoIaPosts(p: PostProposto, gerarAgora = false) {
  try { localStorage.setItem("ia_posts_preenchido", JSON.stringify({ ideia: p.ideia, frase: p.frase, legenda: legendaCompleta(p), formato: p.formato, produtos: p.produtos, autogerar: gerarAgora, em: Date.now() })); } catch { /* sem armazenamento: abre vazio */ }
  window.location.assign("/marketing?aba=ia");
}

function CartaoPost({ p, email, copiado, onCopiar }: { p: PostProposto; email: string; copiado: boolean; onCopiar: () => void }) {
  const [parecer, setParecer] = useState<{ tipo: "aprovado" | "evitar"; nota: string } | null>(null);
  const [guardado, setGuardado] = useState<"" | "aprovado" | "evitar">("");
  const [salvando, setSalvando] = useState(false);
  const [erroTreino, setErroTreino] = useState("");
  async function guardar() {
    if (!parecer) return;
    setSalvando(true); setErroTreino("");
    try {
      const r = await fetch("/api/mkt-treino", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, acao: "adicionar", item: {
        tipo: "post", parecer: parecer.tipo, titulo: p.titulo, texto: [p.legenda, p.ideia ? `(Ideia da imagem: ${p.ideia})` : ""].filter(Boolean).join("\n\n"), hashtags: p.hashtags, formato: p.formato, nota: parecer.nota } }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(String(j?.erro || `erro ${r.status}`));
      setGuardado(parecer.tipo); setParecer(null);
    } catch (e: any) { setErroTreino(String(e?.message || e)); }
    setSalvando(false);
  }
  return (
    <div data-robo-post className="mt-2 rounded-xl border border-fuchsia-800/60 bg-slate-950 p-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded-md bg-fuchsia-700 px-1.5 py-0.5 text-[9px] font-black text-white">{ROTULO_TIPO[p.tipo] || p.tipo}</span>
        <p className="min-w-0 flex-1 truncate text-[11px] font-bold text-white" title={p.titulo}>{p.titulo}</p>
      </div>
      {p.motivo && <p className="text-[10px] leading-snug text-cyan-200/90"><strong className="text-cyan-100">Por quê:</strong> {p.motivo}</p>}
      <p className="text-[10px] leading-snug text-slate-300"><strong className="text-slate-100">Imagem:</strong> {p.ideia}</p>
      {p.frase && <p className="text-[10px] text-slate-300"><strong className="text-slate-100">Texto na arte:</strong> “{p.frase}”</p>}
      {p.roteiro.length > 0 && (
        <ol className="space-y-0.5 text-[10px] text-slate-300">
          {p.roteiro.map((r, i) => <li key={i}><strong className="text-slate-100">{ROTULO_ROTEIRO[p.tipo] || "Item"} {i + 1}: {r.titulo}</strong>{r.descricao ? ` — ${r.descricao}` : ""}</li>)}
        </ol>
      )}
      {p.legenda && <p className="whitespace-pre-line rounded-lg bg-slate-900 px-2 py-1.5 text-[10px] leading-snug text-slate-200"><strong className="text-slate-100">Legenda:</strong> {legendaCompleta(p)}</p>}
      {p.referencias.length > 0 && (
        <p className="text-[10px] text-slate-400">Inspirações: {p.referencias.map((r, i) => r.url ? <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">{r.titulo}</a> : <span key={i}>{r.titulo}</span>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), [])}</p>
      )}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" data-robo-post-gerar onClick={() => abrirNoIaPosts(p, true)} title="Busca as fotos dos produtos no Tiny pelos SKUs e gera a imagem no IA Posts (Canva)" className="rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 px-2.5 py-1.5 text-[10px] font-bold text-white cursor-pointer">🎨 Gerar imagem agora</button>
        <button type="button" data-robo-post-ia onClick={() => abrirNoIaPosts(p)} className="rounded-lg border border-fuchsia-700 hover:border-fuchsia-500 px-2.5 py-1.5 text-[10px] font-bold text-fuchsia-100 cursor-pointer">Ajustar no IA Posts</button>
        <button type="button" data-robo-post-copiar onClick={onCopiar} className="rounded-lg border border-slate-600 hover:border-slate-400 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 cursor-pointer">{copiado ? "Copiado ✓" : "Copiar legenda"}</button>
      </div>
      <div data-robo-treino className="border-t border-slate-800 pt-1.5 space-y-1.5">
        {guardado ? <p data-robo-treino-ok className="text-[10px] text-emerald-300">{guardado === "aprovado" ? "✔ Guardado: a IA vai usar este post como exemplo." : "✔ Registrado: a IA vai evitar repetir."}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-slate-400">Ensinar a IA:</span>
              <button type="button" data-robo-aprovar onClick={() => setParecer({ tipo: "aprovado", nota: "" })} className="rounded-lg bg-emerald-800 hover:bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer">👍 Aprovar</button>
              <button type="button" data-robo-reprovar onClick={() => setParecer({ tipo: "evitar", nota: "" })} className="rounded-lg bg-slate-800 hover:bg-rose-900 px-2 py-1 text-[10px] font-bold text-slate-200 cursor-pointer">👎 Não gostei</button>
            </div>
            {parecer && (
              <div className="flex gap-1.5">
                <input data-robo-treino-nota value={parecer.nota} onChange={(e) => setParecer({ ...parecer, nota: e.target.value })} maxLength={400} placeholder={parecer.tipo === "aprovado" ? "Por que ficou bom? (opcional)" : "O que não ficou bom? (opcional)"}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-white outline-none" />
                <button type="button" data-robo-treino-ok-btn disabled={salvando} onClick={guardar} className="rounded-lg bg-purple-600 hover:bg-purple-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-50">Guardar</button>
              </div>
            )}
            {erroTreino && <p className="text-[10px] text-amber-300">{erroTreino}</p>}
          </>
        )}
      </div>
    </div>
  );
}

const quando = (iso: string) => { try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }); } catch { return ""; } };
const paraSalvar = (m: Msg) => ({ role: m.role, content: m.content, ...(m.erro ? { erro: true } : {}), ...(m.arquivos ? { arquivos: m.arquivos.map(({ base64: _b, ...r }) => r) } : {}), ...(m.posts ? { posts: m.posts } : {}) });

export default function RoboAssistente() {
  const pathname = usePathname();
  const [email, setEmail] = useState("");
  const [aberto, setAberto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [modo, setModo] = useState<"chat" | "agentes" | "historico">("chat");
  const [funcao, setFuncao] = useState<Funcao>("analista");
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [historico, setHistorico] = useState<MetaConversa[] | null>(null);
  const [erroHistorico, setErroHistorico] = useState("");
  const [renomeando, setRenomeando] = useState<{ id: string; titulo: string } | null>(null);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState("");
  const [caixa, setCaixa] = useState<{ id: string; tipo: "post" | "concorrente" | "varredura"; titulo: string; dados: any; em: number }[]>([]);   // enviado pela extensão do Chrome
  const [resumo, setResumo] = useState<string | null>(null);
  const [resumosAuto, setResumosAuto] = useState<{ tipo: "dia" | "semana"; texto: string }[]>([]);   // resumo do dia (analista) e da semana (gestor), de /api/resumo
  const avatarAtual = useAvatarRobo();
  const [trocandoAvatar, setTrocandoAvatar] = useState(false);   // parabéns da semana ainda não lido
  const fim = useRef<HTMLDivElement>(null);
  const abortar = useRef<AbortController | null>(null);
  const filaSalvar = useRef<Promise<void>>(Promise.resolve());   // os salvamentos saem um de cada vez, na ordem das perguntas
  const idsPorGeracao = useRef<Record<number, string | null>>({});   // id da conversa de cada "geração" (a 1ª pergunta ainda não tem id quando a 2ª sai)
  const descartadas = useRef<Set<number>>(new Set());   // conversas excluídas: salvamentos que ainda estavam na fila não podem recriá-las
  const geracao = useRef(0);   // sobe ao abrir outra conversa: respostas que chegarem atrasadas da conversa anterior são ignoradas
  const chaveConversa = (e: string) => `robo_chat_${e}`;
  const nome = email ? (nomeDeExibicao(email) || "").split(" ")[0] : "";

  useEffect(() => { setEmail(lerEmail()); setFuncao(lerFuncao()); }, [pathname]);

  // conversa guardada só nesta aba (some ao fechar o navegador)
  useEffect(() => {
    if (!email) { setMsgs([]); return; }
    try { const j = JSON.parse(sessionStorage.getItem(chaveConversa(email)) || "[]"); if (Array.isArray(j)) setMsgs(j.slice(-30)); } catch { /* ignora */ }
    try { const g = sessionStorage.getItem(chaveConversa(email) + "_id") || null; idsPorGeracao.current[geracao.current] = g; setConversaId(g); } catch { /* ignora */ }
  }, [email]);
  useEffect(() => {
    if (!email) return;
    try { if (conversaId) sessionStorage.setItem(chaveConversa(email) + "_id", conversaId); else sessionStorage.removeItem(chaveConversa(email) + "_id"); } catch { /* ignora */ }
  }, [conversaId, email]);
  useEffect(() => {
    if (!email) return;
    try { sessionStorage.setItem(chaveConversa(email), JSON.stringify(msgs.slice(-30).map((m) => m.arquivos ? { ...m, arquivos: m.arquivos.map(({ base64: _b, ...resto }) => resto) } : m))); } catch { /* ignora */ }
  }, [msgs, email]);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [msgs, enviando, aberto]);

  // caixa da extensão do Chrome: o que a pessoa enviou das abas para o app (post, link de concorrente)
  const carregarCaixa = useCallback(async () => {
    if (!email) { setCaixa([]); return; }
    try {
      const r = await fetch("/api/extensao?acao=caixa", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(j.itens)) setCaixa(j.itens);
    } catch { /* sem rede: tenta no próximo ciclo */ }
  }, [email]);
  useEffect(() => {
    if (!email) return;
    carregarCaixa();
    const id = setInterval(() => { if (document.visibilityState === "visible") carregarCaixa(); }, 60000);
    const voltou = () => { if (document.visibilityState === "visible") carregarCaixa(); };
    document.addEventListener("visibilitychange", voltou);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", voltou); };
  }, [email, carregarCaixa, pathname]);
  const dispensarCaixa = async (id: string) => {
    setCaixa((c) => c.filter((x) => x.id !== id));
    try { await fetch("/api/extensao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "dispensar", id }) }); } catch { carregarCaixa(); }
  };

  // mensagem de parabéns: busca uma vez por semana (o resultado fica guardado até a pessoa abrir a conversa)
  useEffect(() => {
    if (!email) return;
    const chaveSem = `robo_resumo_${email}`;
    let guardado: { semana?: string; texto?: string | null; lido?: boolean } = {};
    try { guardado = JSON.parse(localStorage.getItem(chaveSem) || "{}"); } catch { /* ignora */ }
    const semana = semanaDe();
    if (guardado.semana === semana) { if (guardado.texto && !guardado.lido) setResumo(guardado.texto); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/robo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, acao: "resumo" }) });
        if (!r.ok) return;
        const j = await r.json();
        const texto = typeof j?.mensagem === "string" && j.mensagem ? j.mensagem : null;
        try { localStorage.setItem(chaveSem, JSON.stringify({ semana, texto, lido: false })); } catch { /* ignora */ }
        if (texto) setResumo(texto);
      } catch { /* sem rede: tenta na próxima visita */ }
    }, 25000);
    return () => clearTimeout(t);
  }, [email]);

  // resumos automáticos: o do dia (analista) e o da semana (gestor); a rota calcula uma vez por dia/semana e só devolve o que ainda não foi lido
  useEffect(() => {
    if (!email) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/resumo", { cache: "no-store" });
        if (!r.ok) return;
        const j = await r.json();
        const itens = Array.isArray(j?.itens) ? j.itens.filter((x: any) => (x?.tipo === "dia" || x?.tipo === "semana") && typeof x.texto === "string" && x.texto) : [];
        if (itens.length) setResumosAuto(itens);
      } catch { /* sem rede: tenta na próxima visita */ }
    }, 18000);
    return () => clearTimeout(t);
  }, [email]);

  const abrir = useCallback(() => setAberto(true), []);
  useEffect(() => {
    window.addEventListener(EVENTO_ROBO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ROBO_ABRIR, abrir);
  }, [abrir]);

  // ao abrir, a mensagem de parabéns entra na conversa (uma vez)
  useEffect(() => {
    if (!aberto || !resumo || !email) return;
    setMsgs((m) => [...m, { role: "assistant", content: resumo }]);
    setResumo(null);
    try { localStorage.setItem(`robo_resumo_${email}`, JSON.stringify({ semana: semanaDe(), texto: resumo, lido: true })); } catch { /* ignora */ }
  }, [aberto, resumo, email]);

  // ao abrir, os resumos do dia/semana entram na conversa (uma vez) e ficam marcados como lidos
  useEffect(() => {
    if (!aberto || !resumosAuto.length) return;
    const itens = resumosAuto;
    setResumosAuto([]);
    setMsgs((m) => [...m, ...itens.map((x) => ({ role: "assistant" as const, content: x.texto }))]);
    fetch("/api/resumo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "lido" }) }).catch(() => {});
  }, [aberto, resumosAuto]);

  useEffect(() => { if (aberto) window.dispatchEvent(new Event(EVENTO_ROBO_PAINEL)); }, [aberto]);
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [aberto]);

  const guardar = (lista: Msg[], gen: number) => {
    const corpo = lista.filter((m) => !m.erro).map(paraSalvar);
    filaSalvar.current = filaSalvar.current.then(async () => {
      if (descartadas.current.has(gen)) return;
      try {
        const r = await fetch("/api/robo-conversas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, acao: "salvar", id: idsPorGeracao.current[gen] ?? null, msgs: corpo }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j?.id) { idsPorGeracao.current[gen] = String(j.id); if (gen === geracao.current) setConversaId(String(j.id)); }
      } catch { /* o histórico é um extra: a conversa continua na tela */ }
    });
  };
  const novaConversa = () => { geracao.current++; idsPorGeracao.current[geracao.current] = null; setMsgs([]); setConversaId(null); setModo("chat"); setEnviando(false); abortar.current?.abort(); };
  const abrirHistorico = async () => {
    setModo("historico"); setErroHistorico(""); setRenomeando(null); setExcluindo(null);
    try {
      const r = await fetch(`/api/robo-conversas?email=${encodeURIComponent(email)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErroHistorico(String(j?.erro || "Não consegui carregar o histórico.")); setHistorico([]); return; }
      setHistorico(Array.isArray(j.conversas) ? j.conversas : []);
    } catch { setErroHistorico("Sem conexão para carregar o histórico."); setHistorico([]); }
  };
  const abrirConversa = async (id: string) => {
    try {
      const r = await fetch(`/api/robo-conversas?email=${encodeURIComponent(email)}&id=${id}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.conversa) { setErroHistorico(String(j?.erro || "Não consegui abrir a conversa.")); return; }
      geracao.current++; idsPorGeracao.current[geracao.current] = id; abortar.current?.abort(); setEnviando(false);
      setMsgs(j.conversa.msgs as Msg[]); setConversaId(id); setModo("chat");
    } catch { setErroHistorico("Sem conexão para abrir a conversa."); }
  };
  const renomearConversa = async () => {
    if (!renomeando) return;
    const r = await fetch("/api/robo-conversas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, acao: "renomear", id: renomeando.id, titulo: renomeando.titulo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErroHistorico(String(j?.erro || "Não consegui renomear.")); return; }
    setHistorico((l) => (l || []).map((m) => (m.id === renomeando.id ? { ...m, titulo: renomeando.titulo.trim().slice(0, 70) } : m))); setRenomeando(null);
  };
  const excluirConversa = async (id: string) => {
    const r = await fetch("/api/robo-conversas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, acao: "excluir", id }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErroHistorico(String(j?.erro || "Não consegui excluir.")); return; }
    setHistorico((l) => (l || []).filter((m) => m.id !== id)); setExcluindo(null);
    Object.entries(idsPorGeracao.current).forEach(([g, v]) => { if (v === id) descartadas.current.add(Number(g)); });
    if (id === conversaId) { geracao.current++; idsPorGeracao.current[geracao.current] = null; setMsgs([]); setConversaId(null); }
  };
  const copiarLegenda = async (p: PostProposto, chave: string) => {
    try { await navigator.clipboard.writeText(legendaCompleta(p)); setCopiado(chave); setTimeout(() => setCopiado((c) => (c === chave ? "" : c)), 2000); } catch { /* sem permissão da área de transferência */ }
  };

  const enviar = async (pergunta?: string) => {
    const q = (pergunta ?? texto).trim().slice(0, MAX);
    if (!q || enviando || !email) return;
    const novas: Msg[] = [...msgs.filter((m) => !m.erro), { role: "user", content: q }];
    setMsgs(novas); setTexto(""); setEnviando(true);
    const ctrl = new AbortController(); abortar.current = ctrl;
    const gen = geracao.current;
    const limite = setTimeout(() => ctrl.abort(), 59000);
    try {
      const r = await fetch("/api/robo", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ email, acao: "perguntar", mensagens: novas.slice(-10).map(paraServidor) }),
      });
      const j = await r.json().catch(() => ({}));
      if (gen !== geracao.current) return;   // a pessoa abriu outra conversa enquanto esta respondia
      if (!r.ok || !j?.resposta) setMsgs([...novas, { role: "assistant", content: String(j?.erro || "Não consegui responder agora. Tente de novo."), erro: true }]);
      else {
        const arquivos: ArquivoMsg[] = Array.isArray(j.arquivos) ? j.arquivos.filter((a: any) => a && typeof a.nome === "string" && typeof a.base64 === "string").slice(0, 3).map((a: any) => ({ nome: String(a.nome), slides: Number(a.slides) || 0, roteiro: String(a.roteiro || "").slice(0, 4600), base64: a.base64 })) : [];
        const posts: PostProposto[] = Array.isArray(j.posts) ? j.posts.slice(0, 6) : [];
        const final: Msg[] = [...novas, { role: "assistant", content: String(j.resposta), ...(arquivos.length ? { arquivos } : {}), ...(posts.length ? { posts } : {}) }];
        setMsgs(final);
        guardar(final, gen);
      }
    } catch (e: any) {
      if (gen !== geracao.current) return;
      setMsgs([...novas, { role: "assistant", content: e?.name === "AbortError" ? "Demorei demais para responder. Tente de novo." : "Sem conexão com o assistente. Tente de novo.", erro: true }]);
    } finally { clearTimeout(limite); setEnviando(false); }
  };

  if (!email || (pathname === "/login" || pathname === "/definir-senha")) return null;
  return (
    <>
      <style>{ESTILO_ROBO}</style>
      <button type="button" data-robo-assistente-botao onClick={() => setAberto((a) => !a)} aria-label="Abrir o assistente" aria-expanded={aberto}
        className="group fixed bottom-[88px] right-6 z-[8950] w-12 h-12 rounded-full bg-gradient-to-br from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 shadow-xl shadow-cyan-900/40 cursor-pointer flex items-center justify-center print:hidden">
        <RoboCabeca tamanho={30} />
        {caixa.length > 0 && !aberto && <span data-robo-caixa-aviso title="Enviado pela extensão do Chrome" className="absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full bg-fuchsia-500 border-2 border-slate-950 text-[9px] font-black text-white flex items-center justify-center">{caixa.length}</span>}
        {(resumo ? 1 : 0) + resumosAuto.length > 0 && !aberto && <span data-robo-assistente-aviso className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 border-2 border-slate-950 text-[9px] font-black text-white flex items-center justify-center">{(resumo ? 1 : 0) + resumosAuto.length}</span>}
        <span className="pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-100 opacity-0 group-hover:opacity-100 transition-opacity">Assistente</span>
      </button>

      {aberto && (
        <div data-robo-assistente-painel role="dialog" aria-label="Assistente Best Fit"
          className="fixed bottom-5 right-24 z-[9050] w-[min(94vw,390px)] h-[min(76vh,560px)] flex flex-col rounded-2xl border border-cyan-800/60 bg-slate-900 shadow-2xl overflow-hidden print:hidden">
          <div className="flex items-center gap-2.5 px-3 py-2.5 border-b border-slate-800 bg-slate-950 shrink-0">
            <button type="button" data-robo-avatar-trocar onClick={() => setTrocandoAvatar((v) => !v)} title="Escolher o meu robozinho" aria-label="Escolher o avatar do robô" aria-expanded={trocandoAvatar} className="shrink-0 rounded-lg hover:bg-slate-800 p-0.5 cursor-pointer"><RoboSvg humor="feliz" acenando={false} largura={34} /></button>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black text-white leading-tight whitespace-nowrap">Assistente Best Fit</p>
              <p className="text-[10px] text-slate-500 leading-tight">{SUBTITULO_POR_FUNCAO[funcao]}</p>
            </div>
            <button type="button" data-robo-agentes-aba onClick={() => setModo((m) => (m === "agentes" ? "chat" : "agentes"))} title="Agentes diários" aria-label="Agentes diários" className={`text-[10px] border rounded-md px-2 py-1 cursor-pointer ${modo === "agentes" ? "bg-cyan-700 border-cyan-600 text-white" : "text-slate-400 hover:text-white border-slate-700"}`}>🤖</button>
            <button type="button" data-robo-historico onClick={() => (modo === "historico" ? setModo("chat") : abrirHistorico())} title="Conversas anteriores" aria-label="Histórico de conversas" className={`text-[10px] border rounded-md px-2 py-1 cursor-pointer ${modo === "historico" ? "bg-cyan-700 border-cyan-600 text-white" : "text-slate-400 hover:text-white border-slate-700"}`}>🕘</button>
            {(msgs.length > 0 || modo !== "chat") && <button type="button" data-robo-limpar onClick={novaConversa} title="Começar uma conversa nova (a atual fica no histórico)" className="text-[10px] text-slate-400 hover:text-white border border-slate-700 rounded-md px-2 py-1 cursor-pointer">Nova</button>}
            <button type="button" data-robo-assistente-fechar onClick={() => setAberto(false)} aria-label="Fechar" className="text-slate-400 hover:text-white text-base px-1.5 cursor-pointer">✕</button>
          </div>

          {trocandoAvatar && (
            <div data-robo-avatar-seletor role="radiogroup" aria-label="Avatar do robô" className="shrink-0 border-b border-slate-800 bg-slate-950/80 px-3 py-2.5">
              <p className="mb-2 text-[11px] font-bold text-slate-300">Escolha o seu robozinho <span className="font-normal text-slate-500">(só muda para você)</span></p>
              <div className="grid grid-cols-3 gap-2">
                {AVATARES.map((a) => {
                  const sel = a.id === avatarAtual;
                  return (
                    <button key={a.id} type="button" role="radio" aria-checked={sel} data-robo-avatar-opcao={a.id} onClick={() => { escolherAvatar(a.id as AvatarId); setTrocandoAvatar(false); }}
                      className={`flex flex-col items-center gap-0.5 rounded-xl border px-1 pt-1.5 pb-1 cursor-pointer transition-colors ${sel ? "border-cyan-400 bg-cyan-950/50" : "border-slate-700 bg-slate-900 hover:border-cyan-700"}`}>
                      <RoboSvg avatar={a.id as AvatarId} humor="feliz" acenando={false} largura={46} />
                      <span className={`text-[10px] font-bold ${sel ? "text-cyan-200" : "text-slate-300"}`}>{a.nome}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {modo === "agentes" ? <AgentesRobo email={email} /> : modo === "historico" ? (
          <div className="flex-1 overflow-y-auto px-3 py-3 text-xs text-slate-200" data-robo-historico-painel>
            <p className="mb-2 text-[10px] text-slate-500">Suas conversas ficam guardadas aqui. Abra uma para continuar de onde parou.</p>
            {erroHistorico && <p data-robo-historico-erro className="mb-2 rounded-lg border border-amber-900/60 bg-slate-800 px-2.5 py-1.5 text-amber-200">{erroHistorico}</p>}
            {historico === null ? <p className="text-slate-500">Carregando…</p> : (
              <ListaPaginada itens={historico} id="robo_historico" padrao={10} rotulo="conversas" vazio={<p data-robo-historico-vazio className="rounded-xl bg-slate-800 px-3 py-2.5 text-slate-300">Nenhuma conversa guardada ainda. Faça uma pergunta e ela aparece aqui.</p>}>
                {(c) => (
                  <div data-robo-conversa={c.id} className={`rounded-xl border px-2.5 py-2 ${c.id === conversaId ? "border-cyan-600 bg-cyan-950/30" : "border-slate-800 bg-slate-950"}`}>
                    {renomeando?.id === c.id ? (
                      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); renomearConversa(); }}>
                        <input data-robo-renomear-campo autoFocus value={renomeando.titulo} maxLength={70} onChange={(e) => setRenomeando({ id: c.id, titulo: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-900 px-2 py-1 text-[11px] text-white outline-none focus:border-cyan-500" />
                        <button type="submit" data-robo-renomear-salvar className="rounded-lg bg-emerald-600 px-2 text-[10px] font-bold text-white cursor-pointer">Salvar</button>
                        <button type="button" onClick={() => setRenomeando(null)} className="rounded-lg border border-slate-700 px-2 text-[10px] text-slate-300 cursor-pointer">Cancelar</button>
                      </form>
                    ) : (
                      <div className="flex items-start gap-2">
                        <button type="button" data-robo-abrir-conversa onClick={() => abrirConversa(c.id)} className="min-w-0 flex-1 text-left cursor-pointer">
                          <p className="truncate text-[11px] font-bold text-white" title={c.titulo}>{c.titulo}</p>
                          <p className="text-[10px] text-slate-500">{quando(c.atualizadaEm)} · {c.qtd} mensagens</p>
                        </button>
                        {excluindo === c.id ? (
                          <span className="flex shrink-0 items-center gap-1 text-[10px]">
                            <button type="button" data-robo-excluir-confirmar onClick={() => excluirConversa(c.id)} className="rounded-md bg-rose-700 px-1.5 py-1 font-bold text-white cursor-pointer">Excluir</button>
                            <button type="button" onClick={() => setExcluindo(null)} className="rounded-md border border-slate-700 px-1.5 py-1 text-slate-300 cursor-pointer">Não</button>
                          </span>
                        ) : (
                          <span className="flex shrink-0 gap-1">
                            <button type="button" data-robo-renomear title="Renomear" onClick={() => setRenomeando({ id: c.id, titulo: c.titulo })} className="rounded-md border border-slate-700 px-1.5 py-1 text-[10px] text-slate-300 hover:text-white cursor-pointer">✏️</button>
                            <button type="button" data-robo-excluir title="Excluir conversa" onClick={() => setExcluindo(c.id)} className="rounded-md border border-slate-700 px-1.5 py-1 text-[10px] text-slate-300 hover:text-rose-300 cursor-pointer">🗑️</button>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </ListaPaginada>
            )}
          </div>
        ) : <>
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 text-xs text-slate-200" data-robo-mensagens>
            {caixa.length > 0 && (
              <div data-robo-caixa className="rounded-xl border border-fuchsia-800/70 bg-slate-950 p-2 space-y-2">
                <p className="text-[11px] font-bold text-fuchsia-200">📥 Enviado pela extensão do Chrome</p>
                <ListaPaginada itens={caixa} id="robo_caixa_extensao" padrao={10} rotulo="itens">
                  {(it) => it.tipo === "post" ? (
                    <div data-robo-caixa-item="post" className="space-y-1">
                      <CartaoPost p={it.dados as PostProposto} email={email} copiado={copiado === `cx-${it.id}`} onCopiar={() => copiarLegenda(it.dados as PostProposto, `cx-${it.id}`)} />
                      <button type="button" data-robo-caixa-dispensar onClick={() => dispensarCaixa(it.id)} className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer">Dispensar</button>
                    </div>
                  ) : it.tipo === "varredura" ? (
                    <div data-robo-caixa-item="varredura" className="rounded-lg border border-slate-700 bg-slate-900 p-2 space-y-1.5">
                      <p className="text-[11px] font-bold text-white">{it.dados?.rotulo || "Varredura"}</p>
                      <p className="text-[10px] text-slate-300">{(it.dados?.itens || []).length} de {it.dados?.lidos} anúncios lidos · {new Date(it.em).toLocaleDateString("pt-BR")}</p>
                      <ListaPaginada itens={(it.dados?.itens || []) as { id: string; titulo: string }[]} id="robo_caixa_varredura" padrao={10} rotulo="anúncios">
                        {(x) => <p data-robo-varredura-linha className="text-[10px] text-slate-200 break-words"><span className="text-cyan-300 font-mono">#{x.id}</span> {x.titulo}</p>}
                      </ListaPaginada>
                      <div className="flex gap-2">
                        <button type="button" data-robo-varredura-copiar onClick={() => navigator.clipboard?.writeText(((it.dados?.itens || []) as { id: string; titulo: string }[]).map((x) => `${x.id}\t${x.titulo}`).join("\n")).then(() => setCopiado(`vr-${it.id}`)).catch(() => { /* sem permissão da área de transferência */ })} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-[10px] font-bold text-white cursor-pointer">{copiado === `vr-${it.id}` ? "Copiado!" : "Copiar lista (código e título)"}</button>
                        <button type="button" data-robo-caixa-dispensar onClick={() => dispensarCaixa(it.id)} className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer">Dispensar</button>
                      </div>
                    </div>
                  ) : (
                    <div data-robo-caixa-item="concorrente" className="rounded-lg border border-slate-700 bg-slate-900 p-2 space-y-1.5">
                      <p className="text-[11px] font-bold text-white break-words">{it.dados?.titulo || "Anúncio de concorrente"}</p>
                      <p className="text-[10px] text-slate-400 break-all">{it.dados?.url}</p>
                      {it.dados?.nota && <p className="text-[10px] text-slate-300">{it.dados.nota}</p>}
                      <div className="flex gap-2">
                        <button type="button" data-robo-caixa-abrir onClick={() => window.location.assign(`/concorrentes?link=${encodeURIComponent(String(it.dados?.url || ""))}`)} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-[10px] font-bold text-white cursor-pointer">Abrir no Monitor de concorrentes</button>
                        <button type="button" data-robo-caixa-dispensar onClick={() => dispensarCaixa(it.id)} className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer">Dispensar</button>
                      </div>
                    </div>
                  )}
                </ListaPaginada>
              </div>
            )}
            {!msgs.length && (
              <div className="space-y-3">
                <div className="rounded-2xl rounded-tl-sm bg-slate-800 px-3 py-2.5">
                  <p>Oi{nome ? `, ${nome}` : ""}! 👋 {APRESENTACAO_POR_FUNCAO[funcao]}</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  {SUGESTOES_POR_FUNCAO[funcao].map((s) => (
                    <button key={s} type="button" data-robo-sugestao onClick={() => enviar(s)} className="text-left rounded-xl border border-cyan-900/70 hover:border-cyan-500 bg-slate-950 px-3 py-2 text-[11px] text-cyan-200 hover:text-white cursor-pointer">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div data-robo-msg={m.role} className={`max-w-[88%] rounded-2xl px-3 py-2 leading-snug ${m.role === "user" ? "rounded-tr-sm bg-cyan-700 text-white" : m.erro ? "rounded-tl-sm bg-slate-800 text-amber-200 border border-amber-900/60" : "rounded-tl-sm bg-slate-800"}`}>
                  {m.role === "assistant" ? <Texto t={m.content} /> : m.content}
                  {m.posts?.map((p, k) => <CartaoPost key={k} p={p} email={email} copiado={copiado === `${i}-${k}`} onCopiar={() => copiarLegenda(p, `${i}-${k}`)} />)}
                  {m.arquivos?.map((a) => (
                    <div key={a.nome} data-robo-arquivo className="mt-2 flex items-center gap-2.5 rounded-xl border border-cyan-800/70 bg-slate-950 px-2.5 py-2">
                      <span aria-hidden className="w-8 h-8 shrink-0 rounded-lg bg-rose-600 text-white text-[9px] font-black flex items-center justify-center">PPT</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-bold text-white" title={a.nome}>{a.nome}</p>
                        <p className="text-[10px] text-slate-400">{a.slides} slides · PowerPoint editável</p>
                      </div>
                      {a.base64
                        ? <button type="button" data-robo-baixar onClick={() => baixarArquivo(a)} className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer">Baixar</button>
                        : <span data-robo-arquivo-expirou className="shrink-0 max-w-[110px] text-right text-[10px] leading-tight text-slate-500">Arquivo expirou: peça de novo</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {enviando && (
              <div className="flex justify-start"><div data-robo-pensando className="rounded-2xl rounded-tl-sm bg-slate-800 px-3 py-2 text-slate-400 flex items-center gap-1.5">
                {PEDE_APRESENTACAO.test([...msgs].reverse().find((m) => m.role === "user")?.content || "") ? "Montando a apresentação" : funcao === "marketing" ? "Cruzando dados e tendências" : "Consultando os dados"}<span className="robo-pensa">.</span><span className="robo-pensa robo-pensa2">.</span><span className="robo-pensa robo-pensa3">.</span>
              </div></div>
            )}
            <div ref={fim} />
          </div>

          <form className="border-t border-slate-800 bg-slate-950 p-2.5 flex items-end gap-2 shrink-0" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
            <textarea data-robo-entrada rows={1} value={texto} maxLength={MAX} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva sua pergunta…"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
              className="flex-1 resize-none max-h-32 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-cyan-500" />
            <button type="submit" data-robo-enviar disabled={enviando || !texto.trim()} className="h-9 px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer">Enviar</button>
          </form>
          </>}
        </div>
      )}
    </>
  );
}
