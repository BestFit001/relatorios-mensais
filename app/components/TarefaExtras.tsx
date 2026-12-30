"use client";
// Dentro do cartão de cada tarefa (tela Início): progresso do checklist, os passos, e a conversa (comentários) da tarefa.
// Os dados vêm do Início (carregados uma vez para todas as tarefas); aqui só se grava e depois se pede a recarga (aoMudar).
import React, { useState } from "react";
import { supabase } from "../../lib/supabase";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import {
  MAX_COMENTARIO, MAX_SUBTAREFAS, MAX_TITULO_SUBTAREFA, ordenarSubtarefas, podeApagarComentario, podeComentar, podeMarcarPasso, progresso, sanearComentario,
  type Comentario, type Subtarefa,
} from "../../lib/tarefasRicas";
import LinksClicaveis from "./LinksClicaveis";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";

const quando = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "");

export default function TarefaExtras({ tarefa, subs, comentarios, meuEmail, admin, podeEditar, nomeDe, aoMudar }: {
  tarefa: any; subs: Subtarefa[]; comentarios: Comentario[]; meuEmail: string; admin: boolean;
  /** pode adicionar e apagar passos (quem pode editar a tarefa) */
  podeEditar: boolean; nomeDe: (email: string) => string; aoMudar: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [novoPasso, setNovoPasso] = useState("");
  const [novoComentario, setNovoComentario] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const pag = usePaginacao("tarefa_comentarios", 10);

  const lista = ordenarSubtarefas(subs);
  const prog = progresso(lista);
  const podeMarcar = podeMarcarPasso(tarefa, meuEmail, admin);
  const podeFalar = podeComentar(tarefa, meuEmail, admin);
  const ordenados = comentarios.slice().sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")) || Number(a.id) - Number(b.id));
  const pc = paginar(ordenados.length, pag.pagina, pag.tamanho);
  // sem nada e sem permissão para começar, o bloco nem aparece
  if (!lista.length && !comentarios.length && !podeEditar && !podeFalar) return null;

  const rodar = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setOcupado(true); setErro("");
    const { error } = await fn();
    setOcupado(false);
    if (error) { setErro("Não consegui salvar: " + error.message); return false; }
    aoMudar(); return true;
  };
  const alternarPasso = (s: Subtarefa) => rodar(() => supabase.from("home_tarefas_subtarefas").update(s.feita ? { feita: false, feita_por: null, feita_em: null } : { feita: true, feita_por: meuEmail, feita_em: new Date().toISOString() }).eq("id", s.id));
  const apagarPasso = (s: Subtarefa) => { if (confirm(`Remover o passo “${s.titulo}”?`)) rodar(() => supabase.from("home_tarefas_subtarefas").delete().eq("id", s.id)); };
  const adicionarPasso = async () => {
    const titulo = novoPasso.replace(/\s+/g, " ").trim().slice(0, MAX_TITULO_SUBTAREFA);
    if (!titulo) return;
    if (lista.length >= MAX_SUBTAREFAS) return setErro(`O checklist vai até ${MAX_SUBTAREFAS} passos.`);
    const ordem = lista.reduce((m, s) => Math.max(m, s.ordem), 0) + 1;
    if (await rodar(() => supabase.from("home_tarefas_subtarefas").insert({ tarefa_id: tarefa.id, titulo, ordem, criado_por: meuEmail }))) setNovoPasso("");
  };
  const comentar = async () => {
    const texto = sanearComentario(novoComentario);
    if (!texto) return;
    if (await rodar(() => supabase.from("home_tarefas_comentarios").insert({ tarefa_id: tarefa.id, autor_email: meuEmail, texto }))) { setNovoComentario(""); pag.setPagina(9999); }
  };
  const apagarComentario = (c: Comentario) => { if (confirm("Apagar este comentário?")) rodar(() => supabase.from("home_tarefas_comentarios").delete().eq("id", c.id)); };

  return (
    <div className="mt-2" data-extras={tarefa.id}>
      <div className="flex flex-wrap items-center gap-2">
        {prog.total > 0 && (
          <span data-progresso={`${prog.feitas}/${prog.total}`} title="Passos do checklist concluídos" className="flex items-center gap-1.5 text-[10px] font-bold text-slate-300">
            ☑ {prog.feitas}/{prog.total}
            <span className="inline-block w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden"><span className="block h-full bg-emerald-500" style={{ width: `${prog.pct}%` }} /></span>
          </span>
        )}
        <button type="button" data-extras-abrir aria-expanded={aberto} onClick={() => setAberto((a) => !a)}
          className="px-2.5 py-1 rounded-lg text-[10px] font-bold border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer">
          {aberto ? "▾" : "▸"} Checklist e comentários{comentarios.length > 0 && <span className="ml-1 text-slate-500 font-normal">· 💬 {comentarios.length}</span>}
        </button>
      </div>

      {aberto && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3" data-extras-corpo>
          {/* ---------- checklist ---------- */}
          <div className="space-y-1.5" data-checklist>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Checklist</div>
            {!lista.length && <p className="text-[11px] text-slate-500">{podeEditar ? "Nenhum passo ainda. Quebre a tarefa em passos pequenos:" : "Esta tarefa não tem checklist."}</p>}
            {lista.map((s) => (
              <div key={s.id} data-passo={s.id} className="flex items-start gap-2 text-xs">
                <input type="checkbox" data-passo-check checked={s.feita} disabled={!podeMarcar || ocupado} onChange={() => alternarPasso(s)} className="mt-0.5 w-3.5 h-3.5 accent-emerald-500 cursor-pointer flex-shrink-0" aria-label={s.titulo} />
                <span className={`flex-1 min-w-0 break-words ${s.feita ? "text-slate-500 line-through" : "text-slate-200"}`}>{s.titulo}
                  {s.feita && s.feita_por && <span className="ml-1.5 text-[10px] text-slate-600 no-underline">✔ {nomeDe(s.feita_por).split(" ")[0]}{s.feita_em ? ` · ${quando(s.feita_em)}` : ""}</span>}
                </span>
                {podeEditar && <button type="button" data-passo-excluir onClick={() => apagarPasso(s)} disabled={ocupado} title="Remover o passo" className="text-slate-600 hover:text-rose-400 cursor-pointer text-[11px]">✕</button>}
              </div>
            ))}
            {podeEditar && lista.length < MAX_SUBTAREFAS && (
              <div className="flex gap-2 pt-1">
                <input data-passo-novo value={novoPasso} maxLength={MAX_TITULO_SUBTAREFA} onChange={(e) => setNovoPasso(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarPasso(); } }}
                  placeholder="Novo passo…" className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-500" />
                <button type="button" data-passo-adicionar disabled={ocupado || !novoPasso.trim()} onClick={adicionarPasso} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40">Adicionar</button>
              </div>
            )}
          </div>

          {/* ---------- comentários ---------- */}
          <div className="space-y-1.5" data-comentarios>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Comentários</div>
            {!ordenados.length && <p className="text-[11px] text-slate-500">Ainda não há comentários.</p>}
            {ordenados.slice(pc.inicio, pc.fim).map((c) => (
              <div key={c.id} data-comentario={c.id} className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                  <span><b className="text-slate-300">{nomeDe(c.autor_email).split(" ")[0]}</b> · {quando(c.created_at)}</span>
                  {podeApagarComentario(c, meuEmail, admin) && <button type="button" data-comentario-excluir onClick={() => apagarComentario(c)} disabled={ocupado} title="Apagar o comentário" className="hover:text-rose-400 cursor-pointer">🗑️</button>}
                </div>
                <div className="text-xs text-slate-200 whitespace-pre-line break-words mt-0.5"><LinksClicaveis texto={c.texto} /></div>
              </div>
            ))}
            <Paginacao total={ordenados.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="comentários" />
            {podeFalar && (
              <div className="space-y-1.5 pt-1">
                <textarea data-comentario-texto value={novoComentario} maxLength={MAX_COMENTARIO} rows={2} onChange={(e) => setNovoComentario(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); comentar(); } }}
                  placeholder="Escreva um comentário (Ctrl+Enter envia)…" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-500 resize-y" />
                <button type="button" data-comentario-enviar disabled={ocupado || !novoComentario.trim()} onClick={comentar} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40">Comentar</button>
              </div>
            )}
          </div>
          {erro && <p data-extras-erro className="text-[11px] text-rose-300">{erro}</p>}
        </div>
      )}
    </div>
  );
}
