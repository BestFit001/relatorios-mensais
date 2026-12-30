"use client";
// Modelos de tarefa (Área do gestor): guarda o que está preenchido no formulário como modelo e cria tarefas iguais com um clique.
// O modelo guarda título, descrição, prioridade, tipo, repetição, horário, aviso, responsáveis, checklist e o prazo em "dias a partir de hoje".
import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { MAX_MODELOS, diasAte, linhasDeChecklist, nomeDeModeloValido, type ModeloTarefa } from "../../lib/tarefasRicas";
import { nomeDeExibicao } from "../../lib/nomes";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";

/** O que o formulário da tarefa tem hoje (só os campos que entram no modelo). */
export interface FormParaModelo {
  titulo: string; descricao: string; prioridade: string; tipo: "prazo" | "ciclica"; data_entrega: string; hora_entrega: string;
  ciclo: string; ciclo_dia_semana: number; responsaveis: string[]; avisoValor: string; avisoUnidade: string; checklist: string;
}

export default function ModelosTarefaAdmin({ email, form, hoje, desativado, aoUsar }: {
  email: string; form: FormParaModelo; hoje: string;
  /** true enquanto uma tarefa existente está sendo editada (o modelo é para tarefas novas) */
  desativado: boolean; aoUsar: (m: ModeloTarefa) => void;
}) {
  const [modelos, setModelos] = useState<ModeloTarefa[]>([]);
  const [nome, setNome] = useState("");
  const [falta, setFalta] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const pag = usePaginacao("tarefa_modelos", 10);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from("home_tarefas_modelos").select("*").order("nome");
    if (error) { setFalta(true); return; }
    setFalta(false); setModelos((data as ModeloTarefa[]) || []);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const salvar = async () => {
    const n = nomeDeModeloValido(nome);
    if (!n) return setMsg({ ok: false, texto: "Dê um nome ao modelo." });
    if (!form.titulo.trim()) return setMsg({ ok: false, texto: "Preencha o título da tarefa antes de salvar como modelo." });
    if (modelos.length >= MAX_MODELOS) return setMsg({ ok: false, texto: `O limite é de ${MAX_MODELOS} modelos.` });
    if (modelos.some((m) => m.nome.trim().toLowerCase() === n.toLowerCase())) return setMsg({ ok: false, texto: "Já existe um modelo com esse nome." });
    const avisoNum = Number(String(form.avisoValor).replace(",", "."));
    const aviso = form.hora_entrega && form.avisoValor !== "" && avisoNum > 0 ? Math.round(avisoNum * Number(form.avisoUnidade)) : null;
    setOcupado(true); setMsg(null);
    const { error } = await supabase.from("home_tarefas_modelos").insert({
      nome: n, titulo: form.titulo.trim(), descricao: form.descricao.trim() || null, prioridade: form.prioridade, tipo: form.tipo,
      ciclo: form.tipo === "ciclica" ? form.ciclo : null, ciclo_dia_semana: form.tipo === "ciclica" && form.ciclo === "semanal" ? form.ciclo_dia_semana : null,
      hora_entrega: form.hora_entrega || null, aviso_minutos: aviso, dias_prazo: form.tipo === "prazo" ? diasAte(form.data_entrega, hoje) : null,
      responsaveis: form.responsaveis, subtarefas: linhasDeChecklist(form.checklist), criado_por: email,
    });
    setOcupado(false);
    if (error) return setMsg({ ok: false, texto: "Não consegui salvar o modelo: " + error.message });
    setNome(""); setMsg({ ok: true, texto: `Modelo “${n}” salvo.` });
    await carregar();
  };
  const excluir = async (m: ModeloTarefa) => {
    if (!confirm(`Excluir o modelo “${m.nome}”? As tarefas já criadas com ele não mudam.`)) return;
    const { error } = await supabase.from("home_tarefas_modelos").delete().eq("id", m.id);
    if (error) return setMsg({ ok: false, texto: "Não consegui excluir: " + error.message });
    await carregar();
  };

  const p = paginar(modelos.length, pag.pagina, pag.tamanho);
  return (
    <div className="bg-slate-900/90 p-5 rounded-2xl border border-indigo-900/40 shadow-xl space-y-3" data-modelos-tarefa>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-indigo-300 uppercase tracking-wider">📑 Modelos de tarefa</h3>
        <span className="text-[10px] text-slate-500">Use “Usar” para preencher o formulário abaixo; salve o que estiver preenchido como novo modelo.</span>
      </div>
      {falta && <p className="text-xs text-amber-300" data-modelos-falta>Os modelos ainda não foram ativados no banco (falta a migração 20261230130000_tarefas_ricas).</p>}
      {!falta && (<>
        <div className="flex flex-wrap items-center gap-2">
          <input data-modelo-nome value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} placeholder="Nome do modelo (ex.: Conferência semanal de preços)" disabled={desativado}
            className="flex-1 min-w-[16rem] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-indigo-500 disabled:opacity-40" />
          <button type="button" data-modelo-salvar disabled={ocupado || desativado} onClick={salvar} title={desativado ? "Termine ou cancele a edição para salvar um modelo" : "Salvar o formulário como modelo"}
            className="px-3 py-2 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40">Salvar como modelo</button>
        </div>
        {msg && <p data-modelo-msg className={`text-[11px] ${msg.ok ? "text-emerald-300" : "text-rose-300"}`}>{msg.texto}</p>}
        <div className="space-y-1.5">
          {!modelos.length && <p className="text-xs text-slate-500" data-modelos-vazio>Nenhum modelo ainda.</p>}
          {modelos.slice(p.inicio, p.fim).map((m) => (
            <div key={m.id} data-modelo={m.id} className="flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate">{m.nome}</div>
                <div className="text-[10px] text-slate-500 truncate">
                  {m.titulo} · {m.tipo === "ciclica" ? "cíclica" : m.dias_prazo !== null && m.dias_prazo !== undefined ? `vence em ${m.dias_prazo} dia(s)` : "data a escolher"} · {m.prioridade}
                  {(m.subtarefas || []).length > 0 && ` · ☑ ${(m.subtarefas || []).length} passos`}
                  {(m.responsaveis || []).length > 0 && ` · ${(m.responsaveis || []).slice(0, 2).map((e) => nomeDeExibicao(e).split(" ")[0]).join(", ")}${(m.responsaveis || []).length > 2 ? ` +${(m.responsaveis || []).length - 2}` : ""}`}
                </div>
              </div>
              <button type="button" data-modelo-usar disabled={desativado} onClick={() => aoUsar(m)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-cyan-700 bg-cyan-950/40 text-cyan-300 hover:text-white cursor-pointer disabled:opacity-40">Usar</button>
              <button type="button" data-modelo-excluir onClick={() => excluir(m)} title="Excluir o modelo" className="text-slate-500 hover:text-rose-400 cursor-pointer text-sm">🗑️</button>
            </div>
          ))}
        </div>
        <Paginacao total={modelos.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="modelos" />
      </>)}
    </div>
  );
}
