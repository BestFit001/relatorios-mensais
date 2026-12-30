"use client";
// Configuração do administrador das tarefas (antes no Início): criar/editar tarefas, canais de cada analista e feriados das cíclicas.
// Fica na Área do gestor e grava nas mesmas tabelas que o Início lê (home_tarefas, home_tarefas_anexos, home_responsaveis_canais),
// então tudo o que for salvo aqui aparece para os analistas na aba Início.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { acessoTotal } from "../../lib/perfis";
import { carregarFeriadosExtras, salvarFeriadosExtras } from "../../lib/diasUteisDb";
import { feriadosExtras } from "../../lib/diasUteis";
import { DIAS_SEMANA, agoraSP, ehCiclica, hhmm, textoCiclo } from "../../lib/tarefas";
import { linhasDeChecklist, prazoDoModelo, type ModeloTarefa } from "../../lib/tarefasRicas";
import ModelosTarefaAdmin from "./ModelosTarefaAdmin";
import { nomeDeExibicao } from "../../lib/nomes";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { EVENTO_TAREFAS_ALTERADAS } from "./BloqueioTarefaVencida";
import RoboTarefasConfig from "./RoboTarefasConfig";

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const TIPOS_ANEXO = ".xlsx,.xls,.csv,.txt,.pdf,.doc,.docx,.png,.jpg,.jpeg";
const LIMITE_ANEXO_MB = 10;
const tamanhoLegivel = (b?: number | null) => (!b ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const avisarInicio = () => { try { window.dispatchEvent(new Event(EVENTO_TAREFAS_ALTERADAS)); } catch { /* ignora */ } };

const tarefaVazia = {
  titulo: "", descricao: "", prioridade: "Média",
  tipo: "prazo" as "prazo" | "ciclica",
  data_entrega: "", hora_entrega: "",
  ciclo: "diaria" as "diaria" | "semanal" | "mensal", ciclo_dia_semana: 1,
  responsaveis: [] as string[],
  avisoValor: "5", avisoUnidade: "1" as "1" | "60" | "1440",   // minutos / horas / dias
  checklist: "",                                                // um passo por linha (só ao criar; depois o checklist se edita no cartão da tarefa, no Início)
};

export default function ConfigTarefasAdmin({ email, editarId }: { email: string; editarId?: string | null }) {
  const [tarefas, setTarefas] = useState<any[]>([]);
  const [anexos, setAnexos] = useState<any[]>([]);
  const [mapeamentos, setMapeamentos] = useState<any[]>([]);
  const [usuariosLista, setUsuariosLista] = useState<any[]>([]);
  const [canais, setCanais] = useState<{ canal: string }[]>([]);
  const [faltaMigration, setFaltaMigration] = useState(false);
  const [feriadosTexto, setFeriadosTexto] = useState("");
  const [feriadosRascunho, setFeriadosRascunho] = useState<string | null>(null);
  const [feriadosMsg, setFeriadosMsg] = useState("");
  const [novaTarefa, setNovaTarefa] = useState(tarefaVazia);
  const [arquivosNovos, setArquivosNovos] = useState<File[]>([]);
  const [editandoId, setEditandoId] = useState<number | string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [editarAplicado, setEditarAplicado] = useState(false);
  const pagTarefas = usePaginacao("gestor_tarefas", 10);
  // começa minimizado (como as seções do Painel Admin); a escolha fica guardada neste navegador. Abre sozinho ao vir do lápis do Início.
  const [aberta, setAberta] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem("gestor_secao_config_tarefas"); if (v === "1") setAberta(true);
      if (editarId || new URLSearchParams(window.location.search).get("editar")) setAberta(true);
    } catch { /* sem storage: fica minimizado */ }
  }, [editarId]);
  const alternar = () => { const n = !aberta; setAberta(n); try { localStorage.setItem("gestor_secao_config_tarefas", n ? "1" : "0"); } catch { /* ok */ } };

  const carregar = async () => {
    const [m, t, a] = await Promise.all([
      supabase.from("home_responsaveis_canais").select("*"),
      supabase.from("home_tarefas").select("*").order("id", { ascending: false }),
      supabase.from("home_tarefas_anexos").select("*").order("id"),
    ]);
    if (m.error || t.error || a.error) { setFaltaMigration(true); return; }
    setFaltaMigration(false);
    setFeriadosTexto(await carregarFeriadosExtras(supabase));
    setMapeamentos(m.data || []);
    setTarefas((t.data || []).filter((x: any) => !x.legado).map((x: any) => ({ ...x, responsaveis: (x.responsaveis || []).map((e: string) => String(e).trim().toLowerCase()) })));
    setAnexos(a.data || []);
  };

  useEffect(() => {
    (async () => {
      const [usuarios, cfg] = await Promise.all([buscarTudo("usuarios_permissoes", "id, email, perfil, paginas_permitidas, agendas"), supabase.from("config_regras_canais").select("canal").order("id")]);
      setUsuariosLista(usuarios as any[]);
      const vistos = new Set<string>();
      setCanais(((cfg.data as any[]) || []).map((c) => String(c.canal || "").trim()).filter((c) => c && !vistos.has(norm(c)) && vistos.add(norm(c))).map((canal) => ({ canal })));
      await carregar();
      setCarregado(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const analistas = useMemo(() => {
    const mapa = new Map<string, { email: string; perfil: string }>();
    usuariosLista.forEach((u: any) => {
      const em = String(u.email || "").trim().toLowerCase();
      if (!em) return;
      const atual = mapa.get(em);
      if (!atual || (acessoTotal(u.perfil) && !acessoTotal(atual.perfil))) mapa.set(em, { email: em, perfil: String(u.perfil || "") });
    });
    return Array.from(mapa.values()).sort((a, b) => nomeDeExibicao(a.email).localeCompare(nomeDeExibicao(b.email)));
  }, [usuariosLista]);
  const analistasNaoAdmin = analistas.filter((a) => !acessoTotal(a.perfil));
  const canaisDoEmail = (em: string) => new Set(mapeamentos.filter((m: any) => String(m.email).trim().toLowerCase() === em).map((m: any) => norm(m.canal)));

  const alternarResponsavelNovo = (em: string) =>
    setNovaTarefa((n) => ({ ...n, responsaveis: n.responsaveis.includes(em) ? n.responsaveis.filter((e) => e !== em) : [...n.responsaveis, em] }));
  const selecionarTodosAnalistas = () => {
    const comCanais = new Set(mapeamentos.map((m: any) => String(m.email).trim().toLowerCase()));
    const alvo = analistasNaoAdmin.filter((a) => comCanais.has(a.email));
    setNovaTarefa((n) => ({ ...n, responsaveis: (alvo.length ? alvo : analistasNaoAdmin).map((a) => a.email) }));
  };
  const escolherArquivos = (lista: FileList | null) => {
    if (!lista) return;
    const novos: File[] = [];
    for (const f of Array.from(lista)) {
      if (f.size > LIMITE_ANEXO_MB * 1024 * 1024) { alert(`"${f.name}" passa de ${LIMITE_ANEXO_MB} MB e não foi adicionado.`); continue; }
      novos.push(f);
    }
    setArquivosNovos((prev) => [...prev, ...novos]);
  };

  const iniciarEdicao = (t: any) => {
    const m = Number(t.aviso_minutos) || 0;
    const unidade: "1" | "60" | "1440" = m > 0 && m % 1440 === 0 ? "1440" : m > 0 && m % 60 === 0 ? "60" : "1";
    setNovaTarefa({
      titulo: t.titulo || "", descricao: t.descricao || "", prioridade: t.prioridade || "Média",
      tipo: ehCiclica(t) ? "ciclica" : "prazo",
      data_entrega: t.data_entrega ? String(t.data_entrega).slice(0, 10) : "", hora_entrega: hhmm(t.hora_entrega),
      ciclo: (t.ciclo === "semanal" || t.ciclo === "mensal" ? t.ciclo : "diaria") as "diaria" | "semanal" | "mensal", ciclo_dia_semana: Number.isInteger(t.ciclo_dia_semana) ? Number(t.ciclo_dia_semana) : 1,
      responsaveis: [...(t.responsaveis || [])],
      avisoValor: m > 0 ? String(m / Number(unidade)) : "", avisoUnidade: unidade, checklist: "",
    });
    setArquivosNovos([]);
    setEditandoId(t.id);
    if (typeof window !== "undefined") setTimeout(() => document.querySelector("[data-form-tarefa]")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  // preenche o formulário (tarefa nova) com um modelo salvo
  const usarModelo = (m: ModeloTarefa) => {
    const min = Number(m.aviso_minutos) || 0;
    const unidade: "1" | "60" | "1440" = min > 0 && min % 1440 === 0 ? "1440" : min > 0 && min % 60 === 0 ? "60" : "1";
    const validos = new Set(analistas.map((a) => a.email));
    setEditandoId(null); setArquivosNovos([]);
    setNovaTarefa({
      titulo: m.titulo || "", descricao: m.descricao || "", prioridade: m.prioridade || "Média",
      tipo: m.tipo === "ciclica" ? "ciclica" : "prazo", data_entrega: prazoDoModelo(m, agoraSP().data), hora_entrega: hhmm(m.hora_entrega),
      ciclo: (m.ciclo === "semanal" || m.ciclo === "mensal" ? m.ciclo : "diaria") as "diaria" | "semanal" | "mensal", ciclo_dia_semana: Number.isInteger(m.ciclo_dia_semana) ? Number(m.ciclo_dia_semana) : 1,
      responsaveis: (m.responsaveis || []).map((e) => String(e).trim().toLowerCase()).filter((e) => validos.has(e)),
      avisoValor: min > 0 ? String(min / Number(unidade)) : "", avisoUnidade: unidade, checklist: (m.subtarefas || []).join("\n"),
    });
    if (typeof window !== "undefined") setTimeout(() => document.querySelector("[data-form-tarefa]")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const cancelarEdicao = () => { setEditandoId(null); setNovaTarefa(tarefaVazia); setArquivosNovos([]); };

  // vindo do lápis do Início (?editar=<id>): abre a tarefa no formulário assim que a lista carregar
  useEffect(() => {
    if (!carregado || editarAplicado || !editarId) return;
    const t = tarefas.find((x) => String(x.id) === String(editarId));
    setEditarAplicado(true);
    if (t) iniciarEdicao(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, editarId, tarefas, editarAplicado]);

  const removerAnexo = async (a: any) => {
    if (!confirm(`Remover o anexo "${a.nome}"?`)) return;
    await supabase.storage.from("anexos").remove([a.caminho]);
    const { error } = await supabase.from("home_tarefas_anexos").delete().eq("id", a.id);
    if (error) return alert("Erro ao remover o anexo: " + error.message);
    setAnexos((prev) => prev.filter((x: any) => x.id !== a.id));
    avisarInicio();
  };

  const excluirTarefa = async (t: any) => {
    if (!confirm(`Excluir a tarefa "${t.titulo}" para ${(t.responsaveis || []).map(nomeDeExibicao).join(", ")}?`)) return;
    const arquivos = anexos.filter((a: any) => String(a.tarefa_id) === String(t.id)).map((a: any) => a.caminho);
    if (arquivos.length) await supabase.storage.from("anexos").remove(arquivos);
    const { error } = await supabase.from("home_tarefas").delete().eq("id", t.id);
    if (error) return alert("Erro ao excluir: " + error.message);
    setTarefas((prev) => prev.filter((x) => x.id !== t.id));
    setAnexos((prev) => prev.filter((a: any) => String(a.tarefa_id) !== String(t.id)));
    if (String(editandoId) === String(t.id)) cancelarEdicao();
    avisarInicio();
  };

  const criarTarefa = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = novaTarefa;
    const titulo = n.titulo.trim();
    if (!titulo) return;
    if (n.responsaveis.length === 0) return alert("Escolha pelo menos um responsável.");
    if (n.tipo === "prazo" && !n.data_entrega) return alert("Informe a data de entrega ou escolha “Cíclica”.");
    const avisoNum = Number(String(n.avisoValor).replace(",", "."));
    const temAviso = n.hora_entrega && n.avisoValor !== "" && avisoNum > 0;
    const aviso = temAviso ? Math.round(avisoNum * Number(n.avisoUnidade)) : null;

    setSalvando(true);
    const linha: any = {
      titulo, descricao: n.descricao.trim(), prioridade: n.prioridade, tipo: n.tipo,
      ciclo: n.tipo === "ciclica" ? n.ciclo : null,
      ciclo_dia_semana: n.tipo === "ciclica" && n.ciclo === "semanal" ? n.ciclo_dia_semana : null,
      data_entrega: n.tipo === "prazo" ? n.data_entrega : null,
      hora_entrega: n.hora_entrega || null, aviso_minutos: aviso,
      responsaveis: n.responsaveis, responsavel_email: n.responsaveis[0],
    };
    let tarefaId: number | string;
    if (editandoId !== null) {
      const { error } = await supabase.from("home_tarefas").update(linha).eq("id", editandoId);
      if (error) { setSalvando(false); return alert("Erro ao salvar a tarefa: " + error.message); }
      tarefaId = editandoId;
    } else {
      const { data: criada, error } = await supabase.from("home_tarefas").insert({ ...linha, criado_por: email, concluida: false }).select().single();
      if (error || !criada) { setSalvando(false); return alert("Erro ao criar a tarefa (a migração 20261104170000 já foi executada?): " + (error?.message || "")); }
      tarefaId = criada.id;
      // checklist digitado no formulário (um passo por linha): vira os passos da tarefa nova
      const passos = linhasDeChecklist(n.checklist);
      if (passos.length) {
        const { error: eSub } = await supabase.from("home_tarefas_subtarefas").insert(passos.map((titulo, i) => ({ tarefa_id: tarefaId, titulo, ordem: i + 1, criado_por: email })));
        if (eSub) alert("A tarefa foi criada, mas não consegui salvar o checklist: " + eSub.message);
      }
    }

    // anexos: sobe cada arquivo para o bucket "anexos" (pasta tarefas/<id>/) e registra na tabela
    const falhas: string[] = [];
    for (const f of arquivosNovos) {
      const seguro = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
      const caminho = `tarefas/${tarefaId}/${Date.now()}_${seguro}`;
      const up = await supabase.storage.from("anexos").upload(caminho, f, { upsert: false, contentType: f.type || undefined });
      if (up.error) { falhas.push(`${f.name}: ${up.error.message}`); continue; }
      const { error: eAnexo } = await supabase.from("home_tarefas_anexos").insert({ tarefa_id: tarefaId, nome: f.name, caminho, tamanho: f.size, mime: f.type || null, enviado_por: email });
      if (eAnexo) falhas.push(`${f.name}: ${eAnexo.message}`);
    }
    setSalvando(false);
    if (falhas.length) alert("A tarefa foi salva, mas houve problema com o(s) anexo(s):\n" + falhas.join("\n"));
    if (editandoId !== null) { setEditandoId(null); setNovaTarefa(tarefaVazia); }
    else setNovaTarefa({ ...tarefaVazia, responsaveis: n.responsaveis, tipo: n.tipo });
    setArquivosNovos([]);
    await carregar();
    avisarInicio();   // o Início aberto em outra aba/tela recarrega as tarefas
  };

  const alternarCanalDoAnalista = async (em: string, canal: string, ativo: boolean) => {
    if (ativo) {
      const { error } = await supabase.from("home_responsaveis_canais").delete().eq("email", em).eq("canal", canal);
      if (error) return alert("Erro: " + error.message);
    } else {
      const { error } = await supabase.from("home_responsaveis_canais").insert({ email: em, canal });
      if (error) return alert("Erro: " + error.message);
    }
    await carregar();
    avisarInicio();
  };

  const pt = paginar(tarefas.length, pagTarefas.pagina, pagTarefas.tamanho);
  return (
    <section className="space-y-4" data-secao="config-tarefas" data-aberta={aberta ? "1" : "0"}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-indigo-300">Tarefas e configurações do administrador</h2>
          <p className="text-xs text-slate-400">Tudo o que for salvo aqui aparece para os analistas na aba Início.{!aberta && carregado ? ` ${tarefas.length} tarefa(s) cadastrada(s).` : ""}</p>
        </div>
        <button type="button" data-secao-alternar="config-tarefas" aria-expanded={aberta} onClick={alternar}
          className="shrink-0 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold py-1.5 px-3 rounded-lg cursor-pointer">
          {aberta ? "Ocultar" : "Mostrar"}
        </button>
      </div>
      <div hidden={!aberta} className="space-y-4" data-conteudo-config-tarefas>
      {faltaMigration && <div className="bg-amber-950/30 border border-amber-800/50 text-amber-200 text-xs rounded-xl p-4">⚠️ As tabelas da tela inicial ainda não existem no banco. Execute o SQL <strong>20261104150000_tela_inicial.sql</strong> no Supabase.</div>}
      <ModelosTarefaAdmin email={email} form={novaTarefa} hoje={agoraSP().data} desativado={editandoId !== null} aoUsar={usarModelo} />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6" data-painel-admin>
              <form onSubmit={criarTarefa} data-form-tarefa className="bg-slate-900/90 p-6 rounded-2xl border border-cyan-900/40 shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-cyan-300 uppercase tracking-wider">{editandoId !== null ? "✏️ Editando tarefa" : "➕ Nova tarefa"}</h2>
                  {editandoId !== null && <button type="button" data-cancelar-edicao onClick={cancelarEdicao} className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer">✕ Cancelar edição</button>}
                </div>
                <input value={novaTarefa.titulo} onChange={(e) => setNovaTarefa({ ...novaTarefa, titulo: e.target.value })} placeholder="Título da tarefa" required className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-cyan-500" />
                <textarea value={novaTarefa.descricao} onChange={(e) => setNovaTarefa({ ...novaTarefa, descricao: e.target.value })} placeholder="Descrição / instruções (opcional)" rows={3} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-cyan-500" />
                {editandoId === null ? (
                  <textarea data-checklist-novo value={novaTarefa.checklist} onChange={(e) => setNovaTarefa({ ...novaTarefa, checklist: e.target.value })} placeholder={"Checklist (opcional): um passo por linha\nEx.: Conferir preços\nAtualizar planilha"} rows={3} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-cyan-500 resize-y" />
                ) : (
                  <p className="text-[10px] text-slate-500">O checklist e os comentários desta tarefa se editam no cartão dela, na aba Início.</p>
                )}

                {/* Responsáveis: uma tarefa só, com o status de cada pessoa */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase">Responsáveis</label>
                    <div className="flex gap-3 text-[10px] font-bold">
                      <button type="button" data-todos-analistas onClick={selecionarTodosAnalistas} className="text-cyan-400 hover:text-cyan-300 cursor-pointer">Todos os analistas</button>
                      <button type="button" onClick={() => setNovaTarefa({ ...novaTarefa, responsaveis: [] })} className="text-slate-500 hover:text-slate-300 cursor-pointer">Limpar</button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analistas.map((a) => {
                      const on = novaTarefa.responsaveis.includes(a.email);
                      return (
                        <button key={a.email} type="button" data-resp={a.email} onClick={() => alternarResponsavelNovo(a.email)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${on ? "bg-cyan-600 border-cyan-400 text-white" : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"}`}>
                          {on ? "✓ " : ""}{nomeDeExibicao(a.email)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Prazo x cíclica */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Tipo da tarefa</label>
                  <div className="flex bg-slate-950 border border-slate-700 rounded-lg p-1 w-fit">
                    {([["prazo", "📅 Com data de finalização"], ["ciclica", "🔁 Cíclica (renova sozinha)"]] as const).map(([k, nome]) => (
                      <button key={k} type="button" data-tipo={k} onClick={() => setNovaTarefa({ ...novaTarefa, tipo: k })}
                        className={`px-4 py-2 rounded-md text-[11px] font-bold cursor-pointer transition-all ${novaTarefa.tipo === k ? "bg-cyan-600 text-white" : "text-slate-400 hover:text-white"}`}>{nome}</button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Prioridade</label>
                    <select value={novaTarefa.prioridade} onChange={(e) => setNovaTarefa({ ...novaTarefa, prioridade: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none cursor-pointer">
                      <option>Alta</option><option>Média</option><option>Baixa</option>
                    </select>
                  </div>
                  {novaTarefa.tipo === "prazo" ? (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data de entrega</label>
                      <input type="date" data-data-entrega value={novaTarefa.data_entrega} onChange={(e) => setNovaTarefa({ ...novaTarefa, data_entrega: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none" />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Repetir</label>
                        <select data-ciclo value={novaTarefa.ciclo} onChange={(e) => setNovaTarefa({ ...novaTarefa, ciclo: e.target.value as "diaria" | "semanal" | "mensal" })} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none cursor-pointer">
                          <option value="diaria">Todo dia útil</option>
                          <option value="semanal">Toda semana</option>
                          <option value="mensal">Todo mês (1º dia útil)</option>
                        </select>
                      </div>
                      {novaTarefa.ciclo === "semanal" && (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Renova toda</label>
                          <select data-dia-semana value={novaTarefa.ciclo_dia_semana} onChange={(e) => setNovaTarefa({ ...novaTarefa, ciclo_dia_semana: Number(e.target.value) })} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none cursor-pointer">
                            {[1, 2, 3, 4, 5, ...([0, 6].includes(novaTarefa.ciclo_dia_semana) ? [novaTarefa.ciclo_dia_semana] : [])].map((d) => <option key={d} value={d}>{DIAS_SEMANA[d]}{d === 0 || d === 6 ? " (passa para o próximo dia útil)" : ""}</option>)}
                          </select>
                        </div>
                      )}
                    </>
                  )}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Horário limite (opcional)</label>
                    <input type="time" data-hora value={novaTarefa.hora_entrega} onChange={(e) => setNovaTarefa({ ...novaTarefa, hora_entrega: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none" />
                  </div>
                </div>
                {novaTarefa.tipo === "ciclica" && (
                  <p className="text-[10px] text-slate-500">
                    {novaTarefa.ciclo === "diaria"
                      ? "Volta como pendente todo dia útil (segunda a sexta, sem feriados) e vence no próprio dia. Fim de semana e feriado ficam de folga."
                      : novaTarefa.ciclo === "mensal"
                        ? "Volta como pendente e é avisada no 1º dia útil de cada mês (e vence nele). Continua pendente até alguém concluir."
                        : `Volta como pendente toda ${DIAS_SEMANA[novaTarefa.ciclo_dia_semana]} (se for feriado, no próximo dia útil) e vence no último dia útil antes da renovação seguinte.`}
                  </p>
                )}

                {/* Alerta */}
                <div className={novaTarefa.hora_entrega ? "" : "opacity-40"}>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">🔔 Avisar na tela do Windows antes do vencimento</label>
                  <div className="flex items-center gap-2">
                    <input type="number" min="1" data-aviso-valor disabled={!novaTarefa.hora_entrega} value={novaTarefa.avisoValor} onChange={(e) => setNovaTarefa({ ...novaTarefa, avisoValor: e.target.value })} className="w-20 bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none" />
                    <select data-aviso-unidade disabled={!novaTarefa.hora_entrega} value={novaTarefa.avisoUnidade} onChange={(e) => setNovaTarefa({ ...novaTarefa, avisoUnidade: e.target.value as "1" | "60" | "1440" })} className="bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none cursor-pointer">
                      <option value="1">minutos</option><option value="60">horas</option><option value="1440">dias</option>
                    </select>
                    <span className="text-[10px] text-slate-500">{novaTarefa.hora_entrega ? "antes do horário limite (deixe vazio para não avisar)" : "defina o horário limite para ativar o aviso"}</span>
                  </div>
                </div>

                {/* Anexos */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">📎 Anexos (planilhas, txt, pdf… até {LIMITE_ANEXO_MB} MB cada)</label>
                  <input type="file" multiple data-anexo-input accept={TIPOS_ANEXO} onChange={(e) => { escolherArquivos(e.target.files); e.target.value = ""; }}
                    className="block w-full text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-cyan-700 file:text-white file:font-bold cursor-pointer" />
                  {editandoId !== null && anexos.filter((a: any) => String(a.tarefa_id) === String(editandoId)).length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {anexos.filter((a: any) => String(a.tarefa_id) === String(editandoId)).map((a: any) => (
                        <li key={a.id} className="flex items-center justify-between bg-slate-950 border border-cyan-900/40 rounded-lg px-3 py-1.5 text-[11px] text-cyan-200">
                          <span className="truncate">📎 {a.nome} <span className="text-slate-500">{tamanhoLegivel(a.tamanho)} · já anexado</span></span>
                          <button type="button" data-remover-anexo onClick={() => removerAnexo(a)} className="text-slate-500 hover:text-rose-400 cursor-pointer ml-3" title="Remover anexo">🗑️</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {arquivosNovos.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {arquivosNovos.map((f, i) => (
                        <li key={i} className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px] text-slate-300">
                          <span className="truncate">{f.name} <span className="text-slate-500">{tamanhoLegivel(f.size)}</span></span>
                          <button type="button" onClick={() => setArquivosNovos((prev) => prev.filter((_, j) => j !== i))} className="text-slate-500 hover:text-rose-400 cursor-pointer ml-3">✕</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <button type="submit" disabled={salvando || faltaMigration} className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold py-2.5 px-6 rounded-lg text-xs uppercase tracking-wider cursor-pointer shadow-lg">
                  {salvando ? "Salvando..." : editandoId !== null ? "Salvar alterações" : "Adicionar tarefa"}
                </button>
                <p className="text-[10px] text-slate-500">A tarefa é uma só: cada responsável conclui a sua parte e o status de todos aparece no cartão.</p>
              </form>

              <div className="bg-slate-900/90 p-6 rounded-2xl border border-cyan-900/40 shadow-xl">
                <h2 className="text-sm font-black text-cyan-300 uppercase tracking-wider mb-1">🧭 Canais de cada analista</h2>
                <p className="text-[10px] text-slate-500 mb-4">Marque os canais pelos quais cada pessoa é responsável. Cada analista vê só os próprios canais na tela inicial.</p>
                <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
                  {analistasNaoAdmin.length === 0 && <p className="text-xs text-slate-500">Nenhum analista cadastrado em Admin.</p>}
                  {analistasNaoAdmin.map((a) => {
                    const meus = canaisDoEmail(a.email);
                    return (
                      <div key={a.email}>
                        <div className="text-xs font-bold text-white mb-1.5">{nomeDeExibicao(a.email)} <span className="text-slate-500 font-normal">{a.email}</span></div>
                        <div className="flex flex-wrap gap-1.5">
                          {canais.map((c) => {
                            const ativo = meus.has(norm(c.canal));
                            return (
                              <button key={c.canal} type="button" onClick={() => alternarCanalDoAnalista(a.email, c.canal, ativo)} disabled={faltaMigration}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${ativo ? "bg-indigo-600 border-indigo-400 text-white" : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"}`}>
                                {ativo ? "✓ " : ""}{c.canal}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div data-feriados-extras className="mt-5 pt-4 border-t border-slate-800">
                  <h3 className="text-xs font-black text-cyan-300 uppercase tracking-wider mb-1">📅 Feriados das tarefas cíclicas</h3>
                  <p className="text-[10px] text-slate-500 mb-2">
                    As cíclicas só valem de segunda a sexta. Os feriados nacionais já estão no sistema. Inclua aqui o que mais a equipe não trabalha (Carnaval, Corpus Christi, feriado municipal), uma data por linha, como 16/02/2027.
                  </p>
                  <textarea data-feriados-texto rows={3} value={feriadosRascunho ?? feriadosTexto} onChange={(e) => { setFeriadosRascunho(e.target.value); setFeriadosMsg(""); }}
                    placeholder={"16/02/2027\n17/02/2027"} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-cyan-500" />
                  <div className="flex items-center gap-3 mt-2">
                    <button type="button" data-salvar-feriados disabled={feriadosRascunho === null}
                      onClick={async () => {
                        const texto = feriadosRascunho ?? "";
                        const erro = await salvarFeriadosExtras(supabase, texto);
                        if (erro) { setFeriadosMsg(erro); return; }
                        setFeriadosTexto(texto.trim()); setFeriadosRascunho(null);
                        setFeriadosMsg(`Salvo: ${feriadosExtras().length} data(s) extra(s) valendo.`);
                      }}
                      className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold py-1.5 px-4 rounded-lg text-[11px] cursor-pointer">Salvar feriados</button>
                    {feriadosMsg && <span data-feriados-msg className="text-[11px] text-slate-400">{feriadosMsg}</span>}
                  </div>
                </div>
                <RoboTarefasConfig />
              </div>
      </div>

      <div className="bg-slate-900/90 p-6 rounded-2xl border border-cyan-900/40 shadow-xl" data-tarefas-cadastradas>
        <h2 className="text-sm font-black text-cyan-300 uppercase tracking-wider mb-3">📋 Tarefas cadastradas ({tarefas.length})</h2>
        <div className="space-y-1.5">
          {!tarefas.length && <p className="text-xs text-slate-500">{carregado ? "Nenhuma tarefa cadastrada ainda." : "Carregando…"}</p>}
          {tarefas.slice(pt.inicio, pt.fim).map((t) => (
            <div key={t.id} data-tarefa-cadastrada={t.id} className="flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate">{ehCiclica(t) ? "🔁 " : "📅 "}{t.titulo}</div>
                <div className="text-[10px] text-slate-500 truncate">{ehCiclica(t) ? textoCiclo(t) : `entrega ${String(t.data_entrega || "").slice(0, 10).split("-").reverse().join("/")}${hhmm(t.hora_entrega) ? " às " + hhmm(t.hora_entrega) : ""}`} · {(t.responsaveis || []).map(nomeDeExibicao).join(", ")}</div>
              </div>
              <button type="button" data-editar-tarefa onClick={() => iniciarEdicao(t)} title="Editar tarefa" className="text-slate-500 hover:text-cyan-300 text-sm cursor-pointer">✏️</button>
              <button type="button" onClick={() => excluirTarefa(t)} title="Excluir tarefa" className="text-slate-500 hover:text-rose-400 text-sm cursor-pointer">🗑️</button>
            </div>
          ))}
        </div>
        <div className="mt-3"><Paginacao total={tarefas.length} pagina={pt.pagina} tamanho={pagTarefas.tamanho} onPagina={pagTarefas.setPagina} onTamanho={pagTarefas.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="tarefas" /></div>
      </div>
      </div>
    </section>
  );
}
