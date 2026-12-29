"use client";
// Informações gerenciais > Calendários: todos os calendários do app (datas comerciais, eventos, férias, prazos de tarefas, Marketing,
// escala das lives e feriados) num só lugar, com filtro por analista e a opção "Ver tudo". Só leitura: para editar, o link leva ao calendário de origem.
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Navbar from "../../components/Navbar";
import Paginacao from "../../components/Paginacao";
import { usePaginacao } from "../../components/usePaginacao";
import { supabase } from "../../../lib/supabase";
import { nomeDeExibicao, useNomes } from "../../../lib/nomes";
import { acessoTotal } from "../../../lib/perfis";
import { OPCOES_PAGINA, paginar } from "../../../lib/cadastroCanais";
import { DIAS_SEMANA_CAB, MESES, gradeDoMes, somarMeses } from "../../../lib/datasComerciais";
import { carregarFeriadosExtras } from "../../../lib/diasUteisDb";
import { addDias, agoraSP } from "../../../lib/tarefas";
import { ESCALA_VAZIA, type EscalaLives } from "../../../lib/escalaLives";
import { FONTES, FONTE_POR_ID, entradaVisivel, entradasCalculadas, entradasDasTabelas, entradasDoDia, entradasDoMes, type EntradaCal, type FonteCal, type FontesCal } from "../../../lib/calendarioGeral";

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const quandoTexto = (e: EntradaCal) => (e.inicio === e.fim ? dataBR(e.inicio) : `${dataBR(e.inicio)} a ${dataBR(e.fim)}`) + (e.hora ? ` às ${e.hora}` : "");
const MAX_POR_DIA = 3;
const sel = "bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500 cursor-pointer";

async function tabela(nome: string, ordem?: string): Promise<any[]> {
  try { let q: any = supabase.from(nome).select("*"); if (ordem) q = q.order(ordem); const { data } = await q.limit(5000); return data || []; } catch { return []; }
}

export default function CalendariosPage() {
  useNomes();
  const router = useRouter();
  const [eu, setEu] = useState<{ email: string; perfil: string } | null>(null);
  const [fontes, setFontes] = useState<FontesCal | null>(null);
  const [escala, setEscala] = useState<EscalaLives>(ESCALA_VAZIA);
  const [usuarios, setUsuarios] = useState<{ email: string; perfil: string }[]>([]);
  const [canaisPorPessoa, setCanaisPorPessoa] = useState<Record<string, string[]>>({});
  const [carregando, setCarregando] = useState(true);
  const hoje = agoraSP().data;
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [pessoa, setPessoa] = useState("");                                    // "" = ver tudo
  const [ativas, setAtivas] = useState<Set<FonteCal>>(() => new Set(FONTES.map((f) => f.id)));
  const [diaSel, setDiaSel] = useState<string | null>(null);
  const pag = usePaginacao("calendarios_mes", 10);
  const admin = !!eu && acessoTotal(eu.perfil);

  useEffect(() => {
    let u: any = null; try { u = JSON.parse(localStorage.getItem("usuario_logado") || "null"); } catch { /* ignora */ }
    if (!u?.email) { router.push("/login"); return; }
    setEu({ email: String(u.email).trim().toLowerCase(), perfil: String(u.perfil || "") });
    (async () => {
      await carregarFeriadosExtras(supabase);
      const [datas, eventos, tarefas, adiam, mkt, vend, tit, dias, turnosDb, resp, users] = await Promise.all([
        tabela("datas_comerciais", "data"), tabela("home_eventos", "data_inicio"), tabela("home_tarefas"), tabela("home_tarefas_adiamentos"), tabela("marketing_tarefas", "data_conclusao"),
        tabela("lives_vendedores", "nome"), tabela("lives_escala_titular"), tabela("lives_escala_dias"), tabela("lives_escala_turnos", "inicio_min"), tabela("home_responsaveis_canais"), tabela("usuarios_permissoes", "email"),
      ]);
      const turnos: EscalaLives["turnos"] = {};
      turnosDb.forEach((r: any) => { const k = String(r.data).slice(0, 10); (turnos[k] = turnos[k] || []).push({ vendedor: String(r.vendedor), inicio: Number(r.inicio_min), fim: Number(r.fim_min) }); });
      setEscala({
        vendedores: vend.map((r: any) => String(r.nome)), titulares: Object.fromEntries(tit.map((r: any) => [String(r.mes), String(r.vendedor)])),
        dias: Object.fromEntries(dias.map((r: any) => [String(r.data).slice(0, 10), String(r.vendedor)])), turnos,
      });
      const mapa: Record<string, string[]> = {};
      resp.forEach((r: any) => { const e = String(r.email || "").trim().toLowerCase(); if (e && r.canal) (mapa[e] = mapa[e] || []).push(String(r.canal)); });
      setCanaisPorPessoa(mapa);
      setUsuarios(users.map((x: any) => ({ email: String(x.email || "").trim().toLowerCase(), perfil: String(x.perfil || "") })).filter((x: any) => x.email));
      setFontes({ datas_comerciais: datas, home_eventos: eventos, home_tarefas: tarefas, home_tarefas_adiamentos: adiam, marketing_tarefas: mkt });
      setCarregando(false);
    })();
  }, [router]);

  const todas = useMemo<EntradaCal[]>(() => {
    if (!fontes) return [];
    let l = entradasDasTabelas(fontes);
    // quem não é administrador só vê o que é seu (mais férias, que a equipe toda enxerga, e o que é da empresa), como no Início
    if (eu && !admin) l = l.filter((e) => e.pessoa === null || e.pessoa === eu.email || e.fonte === "ferias");
    return l;
  }, [fontes, eu, admin]);
  const calculadas = useMemo(() => entradasCalculadas(addDias(`${mes}-01`, -7), addDias(`${mes}-01`, 38), escala), [mes, escala]);   // feriados e lives de todo o quadro do mês (inclui as pontas)
  const visiveis = useMemo(() => {
    const f = { pessoa: admin ? pessoa : eu?.email || "", fontes: ativas, canaisDaPessoa: canaisPorPessoa[(admin ? pessoa : eu?.email || "")] || [] };
    return [...todas, ...calculadas].filter((e) => entradaVisivel(e, f));
  }, [todas, calculadas, ativas, pessoa, admin, eu, canaisPorPessoa]);

  const [ano, m] = [+mes.slice(0, 4), +mes.slice(5, 7)];
  const grade = useMemo(() => gradeDoMes(ano, m), [ano, m]);
  const doMes = useMemo(() => entradasDoMes(visiveis, mes), [visiveis, mes]);
  const lista = useMemo(() => (diaSel ? entradasDoDia(visiveis, diaSel) : doMes), [diaSel, visiveis, doMes]);
  useEffect(() => { setDiaSel(null); }, [mes]);
  useEffect(() => { pag.voltarAoInicio(); }, [mes, diaSel, pessoa, ativas]);   // eslint-disable-line react-hooks/exhaustive-deps
  const p = paginar(lista.length, pag.pagina, pag.tamanho);
  const anos = Array.from(new Set([+hoje.slice(0, 4) - 1, +hoje.slice(0, 4), +hoje.slice(0, 4) + 1, +hoje.slice(0, 4) + 2, ano])).sort();
  const alternar = (id: FonteCal) => setAtivas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const nomes = usuarios.map((u) => ({ ...u, nome: nomeDeExibicao(u.email) || u.email })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Informações gerenciais · Calendários</h1>
            <p className="text-sm font-medium text-slate-400">Todos os calendários do aplicativo juntos. Filtre por analista ou veja tudo; para editar, abra o calendário de origem.</p>
          </div>
          <Navbar />
        </div>

        <div className="flex flex-wrap items-end gap-3 mb-4" data-cal-filtros>
          {admin ? (
            <label className="text-[10px] uppercase tracking-wider text-slate-500 font-bold space-y-1 block">Analista
              <select data-cal-pessoa value={pessoa} onChange={(e) => setPessoa(e.target.value)} className={`${sel} block normal-case tracking-normal text-xs`}>
                <option value="">👁️ Ver tudo</option>
                {nomes.map((u) => <option key={u.email} value={u.email}>{u.nome}{(canaisPorPessoa[u.email] || []).length ? ` · ${(canaisPorPessoa[u.email] || []).length} canal(is)` : ""}</option>)}
              </select>
            </label>
          ) : <p className="text-xs text-slate-400 pb-2">Você vê o seu calendário, as férias da equipe e as datas da empresa.</p>}
          <div className="flex items-center gap-1.5">
            <button type="button" data-cal-anterior onClick={() => setMes(somarMeses(mes, -1))} className="px-3 py-2 rounded-xl border border-slate-700 text-xs hover:border-indigo-500 cursor-pointer">◀</button>
            <select data-cal-mes value={m} onChange={(e) => setMes(`${ano}-${String(e.target.value).padStart(2, "0")}`)} className={sel}>{MESES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
            <select data-cal-ano value={ano} onChange={(e) => setMes(`${e.target.value}-${mes.slice(5, 7)}`)} className={sel}>{anos.map((a) => <option key={a}>{a}</option>)}</select>
            <button type="button" data-cal-proximo onClick={() => setMes(somarMeses(mes, 1))} className="px-3 py-2 rounded-xl border border-slate-700 text-xs hover:border-indigo-500 cursor-pointer">▶</button>
            <button type="button" onClick={() => setMes(hoje.slice(0, 7))} className="px-3 py-2 rounded-xl border border-slate-700 text-xs hover:border-indigo-500 cursor-pointer">Hoje</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mb-5" data-cal-camadas>
          {FONTES.map((f) => (
            <button key={f.id} type="button" data-cal-camada={f.id} aria-pressed={ativas.has(f.id)} onClick={() => alternar(f.id)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition ${ativas.has(f.id) ? "text-white border-transparent" : "text-slate-500 border-slate-700 bg-slate-900"}`} style={ativas.has(f.id) ? { background: f.cor } : undefined}>{f.rotulo}</button>
          ))}
        </div>

        {carregando ? <p className="text-sm text-slate-400 py-16 text-center">Reunindo os calendários…</p> : (
          <div className="grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 items-start">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3" data-cal-grade>
              <div className="grid grid-cols-7 text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                {DIAS_SEMANA_CAB.map((d) => <div key={d} className="px-2 py-1">{d.slice(0, 3)}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-px bg-slate-800 rounded-xl overflow-hidden">
                {grade.map((c) => {
                  const ev = entradasDoDia(visiveis, c.iso);
                  return (
                    <button key={c.iso} type="button" data-cal-dia={c.iso} onClick={() => setDiaSel(diaSel === c.iso ? null : c.iso)}
                      className={`min-h-[92px] text-left p-1.5 cursor-pointer align-top ${c.doMes ? "bg-slate-950" : "bg-slate-950/50"} ${diaSel === c.iso ? "ring-2 ring-indigo-500 ring-inset" : "hover:bg-slate-900"}`}>
                      <div className={`text-sm font-black ${c.iso === hoje ? "text-white bg-indigo-600 rounded-full w-6 h-6 flex items-center justify-center" : c.domingo ? "text-rose-400" : c.doMes ? "text-slate-200" : "text-slate-600"}`}>{c.dia}</div>
                      <div className="mt-1 space-y-0.5">
                        {ev.slice(0, MAX_POR_DIA).map((e) => <div key={e.id} data-cal-chip={e.fonte} className="truncate rounded px-1 py-px text-[9.5px] font-bold text-white" style={{ background: FONTE_POR_ID[e.fonte].cor }} title={e.titulo}>{e.titulo}</div>)}
                        {ev.length > MAX_POR_DIA && <div className="text-[9.5px] text-slate-400 font-bold">+{ev.length - MAX_POR_DIA} mais</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3" data-cal-lista>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-white">{diaSel ? `Dia ${dataBR(diaSel)}` : `${MESES[m - 1]} de ${ano}`} <span className="text-slate-500 font-medium">({lista.length})</span></h3>
                {diaSel && <button type="button" onClick={() => setDiaSel(null)} className="text-[11px] text-indigo-300 hover:text-white cursor-pointer">ver o mês todo</button>}
              </div>
              {lista.length === 0 && <p className="text-xs text-slate-500 py-6 text-center">Nada neste período com os filtros escolhidos.</p>}
              <ul className="space-y-2">
                {lista.slice(p.inicio, p.fim).map((e) => {
                  const f = FONTE_POR_ID[e.fonte];
                  return (
                    <li key={e.id} data-cal-item className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
                      <div className="flex items-start gap-2">
                        <span className="mt-1 w-2.5 h-2.5 rounded-full shrink-0" style={{ background: f.cor }} />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-white leading-snug">{e.titulo}</p>
                          <p className="text-slate-400">{quandoTexto(e)}{e.pessoa ? ` · ${nomeDeExibicao(e.pessoa) || e.pessoa}` : ""}</p>
                          {e.detalhe && <p className="text-slate-500 mt-0.5 line-clamp-2">{e.detalhe}</p>}
                          <Link href={f.origem} className="text-[10.5px] text-indigo-300 hover:text-white">{f.rotuloOrigem} ↗</Link>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Paginacao total={lista.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="itens" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
