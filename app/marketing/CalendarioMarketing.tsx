"use client";
// Calendário de Redes Sociais: postagens programadas (de "Postagens da Semana"), notas em post-it e tarefas com data de conclusão.
// Qualquer usuário com acesso à página pode criar, concluir, editar e apagar notas e tarefas.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { acessoTotal } from "../../lib/perfis";
import { addDias, agoraSP, diaDaSemana, DIAS_SEMANA } from "../../lib/tarefas";
import { nomeDeExibicao, useNomes } from "../../lib/nomes";
import { CORES_NOTA, diasDaGrade, ordenarTarefas, postagensPorDia, situacaoTarefa, type CorNota } from "../../lib/marketingCalendario";

const NOMES_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const ESTILO_NOTA: Record<CorNota, { fundo: string; texto: string; chip: string }> = {
  amarelo: { fundo: "bg-yellow-200", texto: "text-yellow-950", chip: "bg-yellow-300" },
  rosa: { fundo: "bg-pink-200", texto: "text-pink-950", chip: "bg-pink-300" },
  azul: { fundo: "bg-sky-200", texto: "text-sky-950", chip: "bg-sky-300" },
  verde: { fundo: "bg-lime-200", texto: "text-lime-950", chip: "bg-lime-300" },
  laranja: { fundo: "bg-orange-200", texto: "text-orange-950", chip: "bg-orange-300" },
};
const EMOJI_FORMATO: Record<string, string> = { Feed: "🖼️", Reels: "🎬", Story: "📱" };

const tarefaVazia = (dia: string) => ({ titulo: "", descricao: "", data_conclusao: dia, prioridade: "Média", responsavel_email: "" });

export default function CalendarioMarketing({ emailUsuario }: { emailUsuario: string }) {
  useNomes();
  const hoje = agoraSP().data;
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [diaSel, setDiaSel] = useState<string | null>(hoje);
  const [postagens, setPostagens] = useState<any[]>([]);
  const [notas, setNotas] = useState<any[]>([]);
  const [tarefas, setTarefas] = useState<any[]>([]);
  const [equipe, setEquipe] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const [textoNota, setTextoNota] = useState("");
  const [corNota, setCorNota] = useState<CorNota>("amarelo");
  const [editandoNota, setEditandoNota] = useState<string | null>(null);
  const [novaTarefa, setNovaTarefa] = useState(tarefaVazia(hoje));
  const [editandoTarefa, setEditandoTarefa] = useState<string | null>(null);
  const [filtroTarefas, setFiltroTarefas] = useState<"abertas" | "concluidas">("abertas");

  const carregar = async () => {
    setCarregando(true);
    const [p, n, t, u] = await Promise.all([
      supabase.from("marketing_postagens").select("id, dia_semana, semana_tipo, data_referencia, created_at, formato, tipo_midia, url_arquivo, legenda").order("created_at", { ascending: true }),
      supabase.from("marketing_notas").select("*").order("created_at", { ascending: true }),
      supabase.from("marketing_tarefas").select("*").order("data_conclusao", { ascending: true }),
      supabase.from("usuarios_permissoes").select("email, perfil, paginas_permitidas"),
    ]);
    const falha = p.error || n.error || t.error;
    setErro(falha ? "Não foi possível carregar o calendário: " + falha.message : "");
    setPostagens(p.data || []);
    setNotas(n.data || []);
    setTarefas(t.data || []);
    // Quem pode ser responsável: quem enxerga Redes Sociais (nunca lemos a senha)
    const emails = (u.data || [])
      .filter((x: any) => acessoTotal(x.perfil) || (x.paginas_permitidas || []).includes("/marketing"))
      .map((x: any) => String(x.email || "").trim().toLowerCase())
      .filter(Boolean);
    setEquipe(Array.from(new Set(emails)).sort((a, b) => nomeDeExibicao(a).localeCompare(nomeDeExibicao(b))));
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, []);

  const postsPorDia = useMemo(() => postagensPorDia(postagens), [postagens]);
  const notasPorDia = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const n of notas) { const d = String(n.data).slice(0, 10); (m.get(d) || m.set(d, []).get(d)!).push(n); }
    return m;
  }, [notas]);
  const tarefasPorDia = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const t of tarefas) { const d = String(t.data_conclusao).slice(0, 10); (m.get(d) || m.set(d, []).get(d)!).push(t); }
    return m;
  }, [tarefas]);

  const mudarMes = (delta: number) => {
    const [a, m] = mes.split("-").map(Number);
    setMes(new Date(Date.UTC(a, m - 1 + delta, 1)).toISOString().slice(0, 7));
  };
  const escolherDia = (d: string | null) => {
    setDiaSel(d);
    if (d) { setNovaTarefa((t) => (editandoTarefa ? t : { ...t, data_conclusao: d })); }
  };

  // ---- Notas (post-its)
  const salvarNota = async () => {
    const texto = textoNota.trim();
    if (!texto || !diaSel) return;
    if (editandoNota) {
      const { error } = await supabase.from("marketing_notas").update({ texto, cor: corNota }).eq("id", editandoNota);
      if (error) return alert("Erro ao salvar a nota: " + error.message);
    } else {
      const { error } = await supabase.from("marketing_notas").insert({ data: diaSel, texto, cor: corNota, criado_por: emailUsuario || null });
      if (error) return alert("Erro ao salvar a nota: " + error.message);
    }
    setTextoNota(""); setEditandoNota(null);
    carregar();
  };
  const editarNota = (n: any) => { setEditandoNota(n.id); setTextoNota(n.texto); setCorNota((CORES_NOTA as readonly string[]).includes(n.cor) ? n.cor : "amarelo"); };
  const apagarNota = async (n: any) => {
    if (!confirm("Apagar esta nota?")) return;
    const { error } = await supabase.from("marketing_notas").delete().eq("id", n.id);
    if (error) return alert("Erro ao apagar a nota: " + error.message);
    if (editandoNota === n.id) { setEditandoNota(null); setTextoNota(""); }
    carregar();
  };

  // ---- Tarefas com data de conclusão
  const salvarTarefa = async () => {
    const titulo = novaTarefa.titulo.trim();
    if (!titulo || !novaTarefa.data_conclusao) return alert("Informe o título e a data de conclusão da tarefa.");
    const campos = {
      titulo, descricao: novaTarefa.descricao.trim(), data_conclusao: novaTarefa.data_conclusao, prioridade: novaTarefa.prioridade,
      responsavel_email: novaTarefa.responsavel_email || null,
    };
    const { error } = editandoTarefa
      ? await supabase.from("marketing_tarefas").update(campos).eq("id", editandoTarefa)
      : await supabase.from("marketing_tarefas").insert({ ...campos, criado_por: emailUsuario || null });
    if (error) return alert("Erro ao salvar a tarefa: " + error.message);
    setNovaTarefa(tarefaVazia(diaSel || hoje)); setEditandoTarefa(null);
    carregar();
  };
  const editarTarefa = (t: any) => {
    const dia = String(t.data_conclusao).slice(0, 10);
    setMes(dia.slice(0, 7)); setDiaSel(dia);   // abre o dia da tarefa, onde fica o formulário
    setEditandoTarefa(t.id);
    setNovaTarefa({ titulo: t.titulo, descricao: t.descricao || "", data_conclusao: String(t.data_conclusao).slice(0, 10), prioridade: t.prioridade || "Média", responsavel_email: t.responsavel_email || "" });
  };
  const alternarConclusao = async (t: any) => {
    const campos = t.concluida ? { concluida: false, concluida_em: null, concluida_por: null } : { concluida: true, concluida_em: new Date().toISOString(), concluida_por: emailUsuario || null };
    const { error } = await supabase.from("marketing_tarefas").update(campos).eq("id", t.id);
    if (error) return alert("Erro ao atualizar a tarefa: " + error.message);
    carregar();
  };
  const apagarTarefa = async (t: any) => {
    if (!confirm(`Apagar a tarefa "${t.titulo}"?`)) return;
    const { error } = await supabase.from("marketing_tarefas").delete().eq("id", t.id);
    if (error) return alert("Erro ao apagar a tarefa: " + error.message);
    if (editandoTarefa === t.id) { setEditandoTarefa(null); setNovaTarefa(tarefaVazia(diaSel || hoje)); }
    carregar();
  };

  const abertas = ordenarTarefas(tarefas.filter((t) => !t.concluida));
  const concluidas = ordenarTarefas(tarefas.filter((t) => t.concluida)).reverse();
  const atrasadas = abertas.filter((t) => situacaoTarefa(t, hoje) === "atrasada").length;
  const listaLateral = filtroTarefas === "abertas" ? abertas : concluidas;

  const corTarefa = (t: any) => {
    const s = situacaoTarefa(t, hoje);
    return s === "concluida" ? "text-emerald-400/80 line-through" : s === "atrasada" ? "text-rose-300" : s === "hoje" ? "text-amber-300" : "text-slate-300";
  };

  const renderTarefa = (t: any, mostrarData: boolean) => {
    const s = situacaoTarefa(t, hoje);
    return (
      <div key={t.id} data-tarefa-item={t.id} data-situacao={s} className={`rounded-lg border p-2.5 ${t.concluida ? "border-emerald-900/40 bg-emerald-950/10" : s === "atrasada" ? "border-rose-900/60 bg-rose-950/20" : "border-slate-800 bg-slate-900/60"}`}>
        <div className="flex items-start gap-2">
          <input type="checkbox" data-tarefa-check checked={!!t.concluida} onChange={() => alternarConclusao(t)} className="mt-0.5 cursor-pointer accent-purple-500" title={t.concluida ? "Reabrir tarefa" : "Concluir tarefa"} />
          <div className="flex-1 min-w-0">
            <div className={`text-xs font-bold ${t.concluida ? "text-slate-500 line-through" : "text-white"}`}>{t.titulo}</div>
            {t.descricao && <div className="text-[11px] text-slate-400 whitespace-pre-line">{t.descricao}</div>}
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[10px] text-slate-400">
              {mostrarData && <span className={corTarefa(t)}>{s === "atrasada" ? "Atrasada · " : s === "hoje" ? "Hoje · " : ""}prazo {dataBR(String(t.data_conclusao).slice(0, 10))}</span>}
              {t.prioridade && <span>prioridade {String(t.prioridade).toLowerCase()}</span>}
              {t.responsavel_email && <span>👤 {nomeDeExibicao(t.responsavel_email).split(" ")[0]}</span>}
              {t.concluida && t.concluida_por && <span>✔ {nomeDeExibicao(t.concluida_por).split(" ")[0]}</span>}
            </div>
          </div>
          <button type="button" data-tarefa-editar onClick={() => editarTarefa(t)} className="text-slate-500 hover:text-cyan-300 text-xs cursor-pointer" title="Editar tarefa">✏️</button>
          <button type="button" data-tarefa-apagar onClick={() => apagarTarefa(t)} className="text-slate-500 hover:text-rose-400 text-xs cursor-pointer" title="Apagar tarefa">🗑️</button>
        </div>
      </div>
    );
  };

  const [anoGrade, mesGrade] = mes.split("-").map(Number);
  const dias = diasDaGrade(mes);
  const postsSel = diaSel ? postsPorDia.get(diaSel) || [] : [];
  const notasSel = diaSel ? notasPorDia.get(diaSel) || [] : [];
  const tarefasSel = diaSel ? ordenarTarefas(tarefasPorDia.get(diaSel) || []) : [];

  return (
    <div className="space-y-6" data-calendario-marketing>
      {erro && <div className="rounded-xl border border-rose-800 bg-rose-950/40 p-3 text-xs text-rose-200" data-erro-calendario>{erro}</div>}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
        {/* ===== Calendário do mês ===== */}
        <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <button type="button" data-cal-anterior onClick={() => mudarMes(-1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer" aria-label="Mês anterior">‹</button>
            <div className="text-sm font-black text-white" data-cal-titulo>{NOMES_MESES[mesGrade - 1].charAt(0).toUpperCase() + NOMES_MESES[mesGrade - 1].slice(1)} de {anoGrade}</div>
            <div className="flex gap-2">
              <button type="button" data-cal-hoje onClick={() => { setMes(hoje.slice(0, 7)); escolherDia(hoje); }} className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer">Hoje</button>
              <button type="button" data-cal-proximo onClick={() => mudarMes(1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 cursor-pointer" aria-label="Próximo mês">›</button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => <div key={d} className="text-center text-[10px] font-bold uppercase text-slate-500">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {dias.map((dia) => {
              const posts = postsPorDia.get(dia) || [];
              const ns = notasPorDia.get(dia) || [];
              const ts = tarefasPorDia.get(dia) || [];
              const fora = dia.slice(0, 7) !== mes;
              const sel = dia === diaSel;
              const ehHoje = dia === hoje;
              const pendentes = ts.filter((t) => !t.concluida).length;
              return (
                <button key={dia} type="button" data-dia={dia} onClick={() => escolherDia(sel ? null : dia)}
                  className={`text-left min-h-[6rem] rounded-lg border p-1.5 cursor-pointer transition-all overflow-hidden ${sel ? "border-purple-400 bg-purple-950/40" : ehHoje ? "border-cyan-600 bg-cyan-950/20" : "border-slate-800 bg-slate-950/60 hover:border-slate-600"} ${fora ? "opacity-40" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-black ${ehHoje ? "text-cyan-300" : "text-slate-300"}`}>{Number(dia.slice(8))}</span>
                    {ts.length > 0 && <span data-dia-tarefas className={`text-[9px] font-bold px-1.5 rounded ${pendentes === 0 ? "bg-emerald-900/50 text-emerald-300" : dia < hoje ? "bg-rose-900/50 text-rose-300" : "bg-amber-900/40 text-amber-300"}`}>{pendentes === 0 ? "✔" : pendentes}</span>}
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {posts.slice(0, 2).map((grupo, i) => (
                      <div key={i} data-dia-post className="truncate text-[9px] leading-tight text-purple-200 bg-purple-900/40 rounded px-1">
                        {EMOJI_FORMATO[grupo[0].formato] || "🖼️"} {grupo[0].formato}{grupo.length > 1 ? ` ×${grupo.length}` : ""}
                      </div>
                    ))}
                    {posts.length > 2 && <div className="text-[9px] text-purple-300 font-bold">+{posts.length - 2} posts</div>}
                    {ns.slice(0, 2).map((n) => {
                      const e = ESTILO_NOTA[(n.cor as CorNota)] || ESTILO_NOTA.amarelo;
                      return <div key={n.id} data-dia-nota className={`truncate text-[9px] leading-tight rounded px-1 ${e.chip} ${e.texto}`}>{n.texto}</div>;
                    })}
                    {ns.length > 2 && <div className="text-[9px] text-yellow-300 font-bold">+{ns.length - 2} notas</div>}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 mt-3 text-[10px] text-slate-400">
            <span><span className="inline-block w-2.5 h-2.5 rounded bg-purple-700 align-middle mr-1" />postagem programada</span>
            <span><span className="inline-block w-2.5 h-2.5 rounded bg-yellow-300 align-middle mr-1" />nota (post-it)</span>
            <span><span className="inline-block w-2.5 h-2.5 rounded bg-amber-500 align-middle mr-1" />tarefas com prazo no dia</span>
            {carregando && <span>carregando…</span>}
          </div>
        </div>

        {/* ===== Tarefas (todas) ===== */}
        <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-xl space-y-3" data-lista-tarefas>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-white uppercase tracking-wider">✅ Tarefas</h2>
            {atrasadas > 0 && <span data-qtd-atrasadas className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-900/50 text-rose-300">{atrasadas} atrasada(s)</span>}
          </div>
          <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {([["abertas", `Em andamento (${abertas.length})`], ["concluidas", `Concluídas (${concluidas.length})`]] as const).map(([k, nome]) => (
              <button key={k} type="button" data-filtro-tarefas={k} onClick={() => setFiltroTarefas(k)} className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${filtroTarefas === k ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"}`}>{nome}</button>
            ))}
          </div>
          <div className="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
            {listaLateral.length === 0 && <p className="text-xs text-slate-500">{filtroTarefas === "abertas" ? "Nenhuma tarefa em andamento. Abra um dia no calendário para criar uma." : "Nenhuma tarefa concluída ainda."}</p>}
            {listaLateral.map((t) => renderTarefa(t, true))}
          </div>
        </div>
      </div>

      {/* ===== Detalhe do dia ===== */}
      {diaSel && (
        <div data-dia-detalhe className="bg-slate-900/90 p-5 rounded-2xl border border-purple-900/50 shadow-xl space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-purple-300 uppercase tracking-wider">{DIAS_SEMANA[diaDaSemana(diaSel)]}, {dataBR(diaSel)}</h2>
            <button type="button" onClick={() => escolherDia(null)} className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer">✕ Fechar</button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Postagens do dia */}
            <section data-secao-posts className="space-y-2">
              <h3 className="text-xs font-bold text-slate-300 uppercase">📅 Postagens programadas ({postsSel.length})</h3>
              {postsSel.length === 0 && <p className="text-xs text-slate-500">Nenhuma postagem neste dia. Programe em “Postagens da Semana”.</p>}
              {postsSel.map((grupo, i) => {
                const m = grupo[0];
                return (
                  <div key={i} data-post-dia className="flex gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
                    {m.tipo_midia === "video"
                      ? <video src={m.url_arquivo} className="w-16 h-16 object-cover rounded bg-black shrink-0" muted />
                      : <img src={m.url_arquivo} alt="Postagem" className="w-16 h-16 object-cover rounded bg-black shrink-0" />}
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-purple-300">{EMOJI_FORMATO[m.formato] || "🖼️"} {m.formato}{grupo.length > 1 ? ` · carrossel com ${grupo.length} mídias` : ""}</div>
                      {m.legenda && <div className="text-[11px] text-slate-400 line-clamp-3 whitespace-pre-line">{m.legenda}</div>}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Notas (post-its) */}
            <section data-secao-notas className="space-y-2">
              <h3 className="text-xs font-bold text-slate-300 uppercase">📝 Notas ({notasSel.length})</h3>
              <div className="flex flex-wrap gap-2">
                {notasSel.map((n) => {
                  const e = ESTILO_NOTA[(n.cor as CorNota)] || ESTILO_NOTA.amarelo;
                  return (
                    <div key={n.id} data-nota={n.id} className={`w-40 min-h-[6rem] p-2.5 rounded-sm shadow-md ${e.fundo} ${e.texto} flex flex-col justify-between`} style={{ transform: "rotate(-1deg)" }}>
                      <div className="text-xs font-semibold whitespace-pre-line break-words">{n.texto}</div>
                      <div className="flex items-center justify-between mt-2 text-[9px] opacity-80">
                        <span>{n.criado_por ? nomeDeExibicao(n.criado_por).split(" ")[0] : ""}</span>
                        <span className="flex gap-1.5">
                          <button type="button" data-nota-editar onClick={() => editarNota(n)} className="cursor-pointer" title="Editar nota">✏️</button>
                          <button type="button" data-nota-apagar onClick={() => apagarNota(n)} className="cursor-pointer" title="Apagar nota">🗑️</button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2">
                <textarea data-nota-texto rows={2} value={textoNota} onChange={(e) => setTextoNota(e.target.value)} placeholder="Ex.: entregar as fotos da coleção ao editor"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none resize-none" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    {CORES_NOTA.map((c) => (
                      <button key={c} type="button" data-nota-cor={c} onClick={() => setCorNota(c)} title={c}
                        className={`w-5 h-5 rounded-full cursor-pointer ${ESTILO_NOTA[c].chip} ${corNota === c ? "ring-2 ring-white" : "opacity-70"}`} />
                    ))}
                  </div>
                  <div className="flex gap-2">
                    {editandoNota && <button type="button" onClick={() => { setEditandoNota(null); setTextoNota(""); }} className="text-[11px] font-bold text-slate-400 cursor-pointer">Cancelar</button>}
                    <button type="button" data-nota-salvar onClick={salvarNota} className="bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer">{editandoNota ? "Salvar nota" : "Adicionar nota"}</button>
                  </div>
                </div>
              </div>
            </section>

            {/* Tarefas do dia */}
            <section data-secao-tarefas className="space-y-2">
              <h3 className="text-xs font-bold text-slate-300 uppercase">✅ Tarefas com prazo neste dia ({tarefasSel.length})</h3>
              <div className="space-y-2">{tarefasSel.map((t) => renderTarefa(t, false))}</div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2" data-form-tarefa>
                <input data-tarefa-titulo value={novaTarefa.titulo} onChange={(e) => setNovaTarefa({ ...novaTarefa, titulo: e.target.value })} placeholder="Título da tarefa"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none" />
                <textarea rows={2} value={novaTarefa.descricao} onChange={(e) => setNovaTarefa({ ...novaTarefa, descricao: e.target.value })} placeholder="Detalhes (opcional)"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none resize-none" />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Concluir até
                    <input data-tarefa-data type="date" value={novaTarefa.data_conclusao} onChange={(e) => setNovaTarefa({ ...novaTarefa, data_conclusao: e.target.value })}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none font-mono normal-case" />
                  </label>
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Prioridade
                    <select value={novaTarefa.prioridade} onChange={(e) => setNovaTarefa({ ...novaTarefa, prioridade: e.target.value })}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer normal-case">
                      <option>Alta</option><option>Média</option><option>Baixa</option>
                    </select>
                  </label>
                </div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Responsável
                  <select data-tarefa-resp value={novaTarefa.responsavel_email} onChange={(e) => setNovaTarefa({ ...novaTarefa, responsavel_email: e.target.value })}
                    className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer normal-case">
                    <option value="">Qualquer pessoa da equipe</option>
                    {equipe.map((e) => <option key={e} value={e}>{nomeDeExibicao(e)}</option>)}
                  </select>
                </label>
                <div className="flex justify-end gap-2">
                  {editandoTarefa && <button type="button" onClick={() => { setEditandoTarefa(null); setNovaTarefa(tarefaVazia(diaSel)); }} className="text-[11px] font-bold text-slate-400 cursor-pointer">Cancelar</button>}
                  <button type="button" data-tarefa-salvar onClick={salvarTarefa} className="bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer">{editandoTarefa ? "Salvar tarefa" : "Adicionar tarefa"}</button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
