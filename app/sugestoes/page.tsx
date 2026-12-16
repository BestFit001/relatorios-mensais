"use client";
// Sugestões para o aplicativo: todo usuário logado registra ideias de melhoria e vê as dos colegas; os administradores marcam o que já foi feito.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import Navbar from "../components/Navbar";
import Avatar from "../components/Avatar";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { nomeDeExibicao, useNomes } from "../../lib/nomes";
import {
  CATEGORIAS_SUGESTAO, MAX_DESCRICAO, MAX_TITULO, contarSugestoes, filtrarSugestoes, podeExcluirSugestao, podeMarcarFeito, validarSugestao,
  type FiltroStatus, type Sugestao, type UsuarioSugestao,
} from "../../lib/sugestoes";

const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-purple-500";
const rotulo = "text-[10px] font-bold uppercase text-slate-500 space-y-1 block";
const COR_CATEGORIA: Record<string, string> = {
  "Melhoria": "bg-sky-950/60 text-sky-300 border-sky-800/60", "Novo recurso": "bg-purple-950/60 text-purple-300 border-purple-800/60",
  "Problema ou erro": "bg-rose-950/60 text-rose-300 border-rose-800/60", "Outro": "bg-slate-800 text-slate-300 border-slate-700",
};
const quando = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); if (isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
};

export default function SugestoesPage() {
  const router = useRouter();
  useNomes();
  const [usuario, setUsuario] = useState<UsuarioSugestao | null>(null);
  const [lista, setLista] = useState<Sugestao[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [faltaTabela, setFaltaTabela] = useState(false);
  const [aviso, setAviso] = useState("");
  // formulário
  const [titulo, setTitulo] = useState(""); const [descricao, setDescricao] = useState(""); const [categoria, setCategoria] = useState<string>(CATEGORIAS_SUGESTAO[0]);
  const [erros, setErros] = useState<string[]>([]); const [salvando, setSalvando] = useState(false);
  // filtros
  const [status, setStatus] = useState<FiltroStatus>("todas"); const [fCategoria, setFCategoria] = useState(""); const [fAutor, setFAutor] = useState(""); const [busca, setBusca] = useState("");
  const pg = usePaginacao("sugestoes_app", 10);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from("sugestoes_app").select("*").order("created_at", { ascending: false });
    if (error) { setFaltaTabela(true); setCarregado(true); return; }
    setFaltaTabela(false);
    setLista((data || []).map((r: any) => ({ ...r, feito: !!r.feito })));
    setCarregado(true);
  }, []);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem("usuario_logado") || "null");
      if (!u?.email) { router.push("/login"); return; }
      setUsuario({ email: String(u.email).trim().toLowerCase(), perfil: String(u.perfil || "") });
    } catch { router.push("/login"); return; }
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const admin = podeMarcarFeito(usuario);
  const contagem = useMemo(() => contarSugestoes(lista), [lista]);
  const autores = useMemo(() => Array.from(new Set(lista.map((s) => s.autor_email.toLowerCase()))).sort((a, b) => nomeDeExibicao(a).localeCompare(nomeDeExibicao(b))), [lista]);
  const visiveis = useMemo(() => filtrarSugestoes(lista, { status, categoria: fCategoria, autor: fAutor, busca, nomeDe: nomeDeExibicao }), [lista, status, fCategoria, fAutor, busca]);
  const p = paginar(visiveis.length, pg.pagina, pg.tamanho);
  const voltar = () => pg.voltarAoInicio();

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault(); if (!usuario) return;
    const ps = validarSugestao({ titulo, descricao, categoria }); setErros(ps); if (ps.length) return;
    setSalvando(true);
    const { error } = await supabase.from("sugestoes_app").insert({ titulo: titulo.trim(), descricao: descricao.trim() || null, categoria, autor_email: usuario.email });
    setSalvando(false);
    if (error) return setErros(["Não consegui enviar: " + error.message]);
    setTitulo(""); setDescricao(""); setCategoria(CATEGORIAS_SUGESTAO[0]); setAviso("Sugestão enviada. Obrigado!");
    setTimeout(() => setAviso(""), 4000);
    voltar(); await carregar();
  };

  const marcarFeito = async (s: Sugestao, feito: boolean) => {
    if (!usuario || !podeMarcarFeito(usuario)) return;
    const antes = lista;
    const agora = new Date().toISOString();
    setLista((l) => l.map((x) => (x.id === s.id ? { ...x, feito, feito_por: feito ? usuario.email : null, feito_em: feito ? agora : null } : x)));
    const { error } = await supabase.from("sugestoes_app").update({ feito, feito_por: feito ? usuario.email : null, feito_em: feito ? agora : null }).eq("id", s.id);
    if (error) { setLista(antes); alert("Não consegui atualizar: " + error.message); }
  };

  const excluir = async (s: Sugestao) => {
    if (!podeExcluirSugestao(usuario, s)) return;
    if (!confirm(`Excluir a sugestão "${s.titulo}"?`)) return;
    const { error } = await supabase.from("sugestoes_app").delete().eq("id", s.id);
    if (error) return alert("Não consegui excluir: " + error.message);
    setLista((l) => l.filter((x) => x.id !== s.id));
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">💡 Sugestões para o aplicativo</h1>
            <p className="text-sm font-medium text-slate-400">Conte o que pode melhorar no app. Todo mundo vê as ideias dos colegas; os administradores marcam o que já foi feito.</p>
          </div>
          <Navbar />
        </div>

        {faltaTabela && <div data-sug-falta-tabela className="bg-amber-950/30 border border-amber-800/50 text-amber-200 text-xs rounded-xl p-4">⚠️ A tabela de sugestões ainda não existe no banco. Execute o SQL <strong>20261216190000_sugestoes_app.sql</strong> no Supabase.</div>}

        <div className="grid grid-cols-3 gap-3" data-sug-contagem>
          {[["total", "Sugestões", contagem.total, "text-white"], ["pendentes", "Pendentes", contagem.pendentes, "text-amber-300"], ["feitas", "Feitas", contagem.feitas, "text-emerald-300"]].map(([id, t, v, cor]) => (
            <div key={id as string} data-sug-cartao={id as string} className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase text-slate-500">{t as string}</p><p className={`text-2xl font-black mt-1 ${cor}`}>{v as number}</p>
            </div>
          ))}
        </div>

        <form onSubmit={enviar} noValidate data-sug-form className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-black text-white">Nova sugestão</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className={rotulo + " md:col-span-3"}>Título
              <input data-sug-titulo value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={MAX_TITULO + 20} placeholder="Ex.: Poder filtrar o Ranking por marca" className={campo} />
            </label>
            <label className={rotulo}>Categoria
              <select data-sug-categoria value={categoria} onChange={(e) => setCategoria(e.target.value)} className={campo + " cursor-pointer"}>{CATEGORIAS_SUGESTAO.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
          </div>
          <label className={rotulo}>Detalhes (opcional)
            <textarea data-sug-descricao value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} placeholder="Onde fica, o que você faz hoje e como gostaria que funcionasse." className={campo + " resize-y"} />
            <span className="block text-right normal-case font-medium text-slate-600">{descricao.length}/{MAX_DESCRICAO}</span>
          </label>
          {erros.length > 0 && <ul data-sug-erros className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">{erros.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div className="flex items-center gap-3">
            <button type="submit" data-sug-enviar disabled={salvando || !usuario} className="px-5 py-2.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer disabled:opacity-40">{salvando ? "Enviando…" : "Enviar sugestão"}</button>
            {aviso && <span data-sug-aviso className="text-xs font-bold text-emerald-300">{aviso}</span>}
          </div>
        </form>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4" data-sug-lista>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex gap-1" data-sug-status>
              {([["todas", "Todas"], ["pendentes", "Pendentes"], ["feitas", "Feitas"]] as const).map(([id, t]) => (
                <button key={id} type="button" data-sug-status-btn={id} onClick={() => { setStatus(id); voltar(); }}
                  className={`px-3 py-2 rounded-lg text-xs font-bold cursor-pointer border ${status === id ? "bg-purple-600 border-purple-500 text-white" : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"}`}>{t}</button>
              ))}
            </div>
            <label className={rotulo}>Categoria
              <select data-sug-filtro-categoria value={fCategoria} onChange={(e) => { setFCategoria(e.target.value); voltar(); }} className={campo + " !w-auto cursor-pointer"}><option value="">Todas</option>{CATEGORIAS_SUGESTAO.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            <label className={rotulo}>Autor
              <select data-sug-filtro-autor value={fAutor} onChange={(e) => { setFAutor(e.target.value); voltar(); }} className={campo + " !w-auto cursor-pointer"}><option value="">Todos</option>{autores.map((a) => <option key={a} value={a}>{nomeDeExibicao(a)}</option>)}</select>
            </label>
            <label className={rotulo + " flex-1 min-w-[180px]"}>Buscar
              <input data-sug-busca value={busca} onChange={(e) => { setBusca(e.target.value); voltar(); }} placeholder="Título, detalhes ou autor" className={campo} />
            </label>
          </div>

          {visiveis.length === 0 ? (
            <p data-sug-vazio className="text-xs text-slate-500 py-8 text-center">{!carregado ? "Carregando…" : lista.length === 0 ? "Ninguém sugeriu nada ainda. Seja o primeiro!" : "Nenhuma sugestão neste filtro."}</p>
          ) : (
            <ul className="space-y-3">
              {visiveis.slice(p.inicio, p.fim).map((s) => (
                <li key={s.id} data-sug-item={s.id} data-sug-feito={s.feito ? "1" : "0"} className={`rounded-xl border p-4 flex gap-3 ${s.feito ? "bg-emerald-950/20 border-emerald-900/50" : "bg-slate-950 border-slate-800"}`}>
                  <div className="pt-0.5 w-6 flex-shrink-0">
                    {admin ? (
                      <input type="checkbox" data-sug-check checked={s.feito} onChange={(e) => marcarFeito(s, e.target.checked)} title={s.feito ? "Desmarcar como feito" : "Marcar como feito"} aria-label={`Marcar "${s.titulo}" como feito`} className="w-5 h-5 accent-emerald-500 cursor-pointer" />
                    ) : (
                      <span data-sug-selo title={s.feito ? "Já foi feito" : "Ainda não foi feito"} className="text-lg leading-none">{s.feito ? "✅" : "⏳"}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className={`text-sm font-black ${s.feito ? "text-slate-400 line-through" : "text-white"}`}>{s.titulo}</h3>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${COR_CATEGORIA[s.categoria] || COR_CATEGORIA.Outro}`}>{s.categoria}</span>
                      {s.feito && <span data-sug-feito-selo className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-900/60 text-emerald-300 border border-emerald-800/60">Feito</span>}
                    </div>
                    {s.descricao && <p className="text-xs text-slate-300 whitespace-pre-wrap break-words">{s.descricao}</p>}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1.5"><Avatar email={s.autor_email} tamanho={18} />{nomeDeExibicao(s.autor_email)}</span>
                      <span>{quando(s.created_at)}</span>
                      {s.feito && s.feito_por && <span className="text-emerald-400">Marcado como feito por {nomeDeExibicao(s.feito_por)}{s.feito_em ? ` em ${quando(s.feito_em)}` : ""}</span>}
                    </div>
                  </div>
                  {podeExcluirSugestao(usuario, s) && <button type="button" data-sug-excluir onClick={() => excluir(s)} title="Excluir sugestão" className="text-slate-500 hover:text-rose-400 cursor-pointer self-start">🗑️</button>}
                </li>
              ))}
            </ul>
          )}
          <Paginacao total={visiveis.length} pagina={pg.pagina} tamanho={pg.tamanho} onPagina={pg.setPagina} onTamanho={pg.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="sugestões" />
        </div>
      </div>
    </div>
  );
}
