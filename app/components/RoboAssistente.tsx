"use client";
// Assistente do robô com IA: botão redondo acima do chat (coluna da direita) que abre uma conversa para buscar dados dos canais,
// tarefas e cadastros do próprio usuário. Quem responde é /api/robo (a IA usa ferramentas de dados; a chave fica só no servidor).
// O robô continua aparecendo sozinho com os lembretes (RoboTarefas); aqui é a conversa e a mensagem semanal de parabéns.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { nomeDeExibicao } from "../../lib/nomesBase";
import { agoraSP, addDias, diaDaSemana } from "../../lib/tarefas";
import AgentesRobo from "./AgentesRobo";
import { ESTILO_ROBO, EVENTO_ROBO_ABRIR, EVENTO_ROBO_PAINEL, RoboCabeca, RoboSvg } from "./RoboTarefas";

interface ArquivoMsg { nome: string; slides: number; roteiro: string; base64?: string }   // base64 só existe na memória: não vai para o sessionStorage
interface Msg { role: "user" | "assistant"; content: string; erro?: boolean; arquivos?: ArquivoMsg[] }
const SUGESTOES = [
  "Como foi o faturamento dos meus canais essa semana?",
  "Quanto cresci da semana passada para essa?",
  "Quais itens mais venderam neste mês?",
  "O que eu tenho para entregar?",
  "Como foi a minha semana?",
  "Monte uma apresentação com o resultado dos meus canais neste mês",
];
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

export default function RoboAssistente() {
  const pathname = usePathname();
  const [email, setEmail] = useState("");
  const [aberto, setAberto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [modo, setModo] = useState<"chat" | "agentes">("chat");
  const [resumo, setResumo] = useState<string | null>(null);   // parabéns da semana ainda não lido
  const fim = useRef<HTMLDivElement>(null);
  const abortar = useRef<AbortController | null>(null);
  const chaveConversa = (e: string) => `robo_chat_${e}`;
  const nome = email ? (nomeDeExibicao(email) || "").split(" ")[0] : "";

  useEffect(() => { setEmail(lerEmail()); }, [pathname]);

  // conversa guardada só nesta aba (some ao fechar o navegador)
  useEffect(() => {
    if (!email) { setMsgs([]); return; }
    try { const j = JSON.parse(sessionStorage.getItem(chaveConversa(email)) || "[]"); if (Array.isArray(j)) setMsgs(j.slice(-30)); } catch { /* ignora */ }
  }, [email]);
  useEffect(() => {
    if (!email) return;
    try { sessionStorage.setItem(chaveConversa(email), JSON.stringify(msgs.slice(-30).map((m) => m.arquivos ? { ...m, arquivos: m.arquivos.map(({ base64: _b, ...resto }) => resto) } : m))); } catch { /* ignora */ }
  }, [msgs, email]);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [msgs, enviando, aberto]);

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

  useEffect(() => { if (aberto) window.dispatchEvent(new Event(EVENTO_ROBO_PAINEL)); }, [aberto]);
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [aberto]);

  const enviar = async (pergunta?: string) => {
    const q = (pergunta ?? texto).trim().slice(0, MAX);
    if (!q || enviando || !email) return;
    const novas: Msg[] = [...msgs.filter((m) => !m.erro), { role: "user", content: q }];
    setMsgs(novas); setTexto(""); setEnviando(true);
    const ctrl = new AbortController(); abortar.current = ctrl;
    const limite = setTimeout(() => ctrl.abort(), 59000);
    try {
      const r = await fetch("/api/robo", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ email, acao: "perguntar", mensagens: novas.slice(-10).map(paraServidor) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.resposta) setMsgs([...novas, { role: "assistant", content: String(j?.erro || "Não consegui responder agora. Tente de novo."), erro: true }]);
      else {
        const arquivos: ArquivoMsg[] = Array.isArray(j.arquivos) ? j.arquivos.filter((a: any) => a && typeof a.nome === "string" && typeof a.base64 === "string").slice(0, 3).map((a: any) => ({ nome: String(a.nome), slides: Number(a.slides) || 0, roteiro: String(a.roteiro || "").slice(0, 4600), base64: a.base64 })) : [];
        setMsgs([...novas, { role: "assistant", content: String(j.resposta), ...(arquivos.length ? { arquivos } : {}) }]);
      }
    } catch (e: any) {
      setMsgs([...novas, { role: "assistant", content: e?.name === "AbortError" ? "Demorei demais para responder. Tente de novo." : "Sem conexão com o assistente. Tente de novo.", erro: true }]);
    } finally { clearTimeout(limite); setEnviando(false); }
  };

  if (!email || pathname === "/login") return null;
  return (
    <>
      <style>{ESTILO_ROBO}</style>
      <button type="button" data-robo-assistente-botao onClick={() => setAberto((a) => !a)} aria-label="Abrir o assistente" aria-expanded={aberto}
        className="group fixed bottom-[88px] right-6 z-[8950] w-12 h-12 rounded-full bg-gradient-to-br from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 shadow-xl shadow-cyan-900/40 cursor-pointer flex items-center justify-center print:hidden">
        <RoboCabeca tamanho={30} />
        {resumo && !aberto && <span data-robo-assistente-aviso className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 border-2 border-slate-950 text-[9px] font-black text-white flex items-center justify-center">1</span>}
        <span className="pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-100 opacity-0 group-hover:opacity-100 transition-opacity">Assistente</span>
      </button>

      {aberto && (
        <div data-robo-assistente-painel role="dialog" aria-label="Assistente Best Fit"
          className="fixed bottom-5 right-24 z-[9050] w-[min(94vw,390px)] h-[min(76vh,560px)] flex flex-col rounded-2xl border border-cyan-800/60 bg-slate-900 shadow-2xl overflow-hidden print:hidden">
          <div className="flex items-center gap-2.5 px-3 py-2.5 border-b border-slate-800 bg-slate-950 shrink-0">
            <RoboSvg humor="feliz" acenando={false} largura={34} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black text-white leading-tight">Assistente Best Fit</p>
              <p className="text-[10px] text-slate-500 leading-tight">Pergunte sobre vendas, tarefas e cadastros dos seus canais</p>
            </div>
            <button type="button" data-robo-agentes-aba onClick={() => setModo((m) => (m === "agentes" ? "chat" : "agentes"))} title="Agentes diários" className={`text-[10px] border rounded-md px-2 py-1 cursor-pointer ${modo === "agentes" ? "bg-cyan-700 border-cyan-600 text-white" : "text-slate-400 hover:text-white border-slate-700"}`}>🤖 Agentes</button>
            {modo === "chat" && msgs.length > 0 && <button type="button" data-robo-limpar onClick={() => setMsgs([])} title="Começar uma conversa nova" className="text-[10px] text-slate-400 hover:text-white border border-slate-700 rounded-md px-2 py-1 cursor-pointer">Limpar</button>}
            <button type="button" data-robo-assistente-fechar onClick={() => setAberto(false)} aria-label="Fechar" className="text-slate-400 hover:text-white text-base px-1.5 cursor-pointer">✕</button>
          </div>

          {modo === "agentes" ? <AgentesRobo email={email} /> : <>
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 text-xs text-slate-200" data-robo-mensagens>
            {!msgs.length && (
              <div className="space-y-3">
                <div className="rounded-2xl rounded-tl-sm bg-slate-800 px-3 py-2.5">
                  <p>Oi{nome ? `, ${nome}` : ""}! 👋 Eu busco os números dos seus canais para você: faturamento, crescimento, itens que mais venderam, tarefas e cadastros, e também monto apresentações em PowerPoint. É só pedir.</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  {SUGESTOES.map((s) => (
                    <button key={s} type="button" data-robo-sugestao onClick={() => enviar(s)} className="text-left rounded-xl border border-cyan-900/70 hover:border-cyan-500 bg-slate-950 px-3 py-2 text-[11px] text-cyan-200 hover:text-white cursor-pointer">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div data-robo-msg={m.role} className={`max-w-[88%] rounded-2xl px-3 py-2 leading-snug ${m.role === "user" ? "rounded-tr-sm bg-cyan-700 text-white" : m.erro ? "rounded-tl-sm bg-slate-800 text-amber-200 border border-amber-900/60" : "rounded-tl-sm bg-slate-800"}`}>
                  {m.role === "assistant" ? <Texto t={m.content} /> : m.content}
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
                {PEDE_APRESENTACAO.test([...msgs].reverse().find((m) => m.role === "user")?.content || "") ? "Montando a apresentação" : "Consultando os dados"}<span className="robo-pensa">.</span><span className="robo-pensa robo-pensa2">.</span><span className="robo-pensa robo-pensa3">.</span>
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
