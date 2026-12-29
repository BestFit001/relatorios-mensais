"use client";
// Informações gerenciais > Sazonalidades: em que meses cada marca está em temporada (padrão da apresentação de margens anual de 2026).
// Marcas com produtos de calor e de frio (como a Speedo) aparecem destacadas em mais de uma temporada. O gestor pode ajustar e salvar.
import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "../../components/Navbar";
import Paginacao from "../../components/Paginacao";
import { usePaginacao } from "../../components/usePaginacao";
import { supabase } from "../../../lib/supabase";
import { acessoTotal } from "../../../lib/perfis";
import { OPCOES_PAGINA, paginar } from "../../../lib/cadastroCanais";
import { agoraSP } from "../../../lib/tarefas";
import { MESES } from "../../../lib/datasComerciais";
import { gravarChave, lerChave, paraJson } from "../../../lib/adsImportDb";
import {
  CAMPO_SAZONALIDADE, MAX_MARCAS, MAX_TEMPORADAS, MESES_CURTOS, SAZONALIDADE_PADRAO, corDaTemporada, limparSazonalidade, marcasEmTemporada, mesesAteTemporada,
  temVariasTemporadas, temporadasNoMes, type MarcaSazonal,
} from "../../../lib/sazonalidade";

const btn = "px-3 py-2 rounded-xl border border-slate-700 text-xs font-bold text-slate-200 hover:border-indigo-500 cursor-pointer";

export default function SazonalidadesPage() {
  const router = useRouter();
  const [admin, setAdmin] = useState(false);
  const [lista, setLista] = useState<MarcaSazonal[]>(() => SAZONALIDADE_PADRAO);
  const [rascunho, setRascunho] = useState<MarcaSazonal[] | null>(null);   // não-nulo = editando
  const [datas, setDatas] = useState<{ data: string; data_fim: string | null; nome: string }[]>([]);
  const [msg, setMsg] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [nova, setNova] = useState("");
  const pag = usePaginacao("sazonalidade_marcas", 10);
  const hoje = agoraSP().data; const mesAtual = +hoje.slice(5, 7); const ano = +hoje.slice(0, 4);

  useEffect(() => {
    let u: any = null; try { u = JSON.parse(localStorage.getItem("usuario_logado") || "null"); } catch { /* ignora */ }
    if (!u?.email) { router.push("/login"); return; }
    setAdmin(acessoTotal(u.perfil));
    (async () => {
      const salvo = paraJson(await lerChave(supabase, CAMPO_SAZONALIDADE));
      if (Array.isArray(salvo)) setLista(limparSazonalidade(salvo));
      try { const { data } = await supabase.from("datas_comerciais").select("data, data_fim, nome").gte("data", `${ano}-01-01`).lte("data", `${ano}-12-31`).order("data"); setDatas((data as any[]) || []); } catch { /* sem datas: a linha some */ }
    })();
  }, [router, ano]);

  const mostrando = rascunho ?? lista;
  const p = paginar(mostrando.length, pag.pagina, pag.tamanho);
  const emTemporada = useMemo(() => marcasEmTemporada(lista, mesAtual), [lista, mesAtual]);
  const chegando = useMemo(() => lista.map((m) => ({ m, x: mesesAteTemporada(m, mesAtual) })).filter((r) => r.x && r.x.meses > 0 && r.x.meses <= 2).sort((a, b) => a.x!.meses - b.x!.meses), [lista, mesAtual]);
  const datasDoMes = (mes: number) => datas.filter((d) => +d.data.slice(5, 7) === mes || (d.data_fim && +d.data.slice(5, 7) < mes && +String(d.data_fim).slice(5, 7) >= mes));

  const editar = (fn: (r: MarcaSazonal[]) => MarcaSazonal[]) => setRascunho((r) => fn((r ?? lista).map((m) => ({ marca: m.marca, temporadas: m.temporadas.map((t) => ({ nome: t.nome, meses: [...t.meses] })) }))));
  const salvar = async () => {
    if (!rascunho) return;
    setSalvando(true); setMsg("");
    const limpa = limparSazonalidade(rascunho);
    const erro = await gravarChave(supabase, CAMPO_SAZONALIDADE, JSON.stringify(limpa));
    setSalvando(false);
    if (erro) { setMsg("Não consegui salvar: " + erro); return; }
    setLista(limpa); setRascunho(null); setMsg("Sazonalidades salvas.");
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Informações gerenciais · Sazonalidades</h1>
            <p className="text-sm font-medium text-slate-400">Em que meses cada marca está em temporada, conforme a apresentação de margens anual. Marcas de calor e de frio têm mais de uma temporada.</p>
          </div>
          <Navbar />
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4" data-saz-agora>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">Em temporada agora · {MESES[mesAtual - 1]}</h3>
            {emTemporada.length === 0 ? <p className="text-xs text-slate-500">Nenhuma marca em temporada neste mês.</p> : (
              <div className="flex flex-wrap gap-2">{emTemporada.map((x) => <span key={x.marca} data-saz-agora-marca className="rounded-full px-3 py-1 text-xs font-bold text-slate-950" style={{ background: corDaTemporada(x.temporadas[0]) }}>{x.marca} · {x.temporadas.join(" + ")}</span>)}</div>
            )}
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4" data-saz-chegando>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">Chegando nos próximos 2 meses</h3>
            {chegando.length === 0 ? <p className="text-xs text-slate-500">Nenhuma temporada nova começa nos próximos 2 meses.</p> : (
              <ul className="space-y-1 text-xs text-slate-200">{chegando.map(({ m, x }) => <li key={m.marca}><b>{m.marca}</b>: {x!.temporada} começa em {x!.meses === 1 ? "1 mês" : `${x!.meses} meses`} ({MESES[(mesAtual - 1 + x!.meses) % 12]})</li>)}</ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          {admin && !rascunho && <button type="button" data-saz-editar onClick={() => { setRascunho(lista.map((m) => ({ marca: m.marca, temporadas: m.temporadas.map((t) => ({ nome: t.nome, meses: [...t.meses] })) }))); setMsg(""); }} className={btn}>✏️ Ajustar sazonalidades</button>}
          {rascunho && <>
            <button type="button" data-saz-salvar disabled={salvando} onClick={salvar} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer">{salvando ? "Salvando…" : "Salvar"}</button>
            <button type="button" onClick={() => setRascunho(null)} className={btn}>Cancelar</button>
            <button type="button" onClick={() => setRascunho(SAZONALIDADE_PADRAO.map((m) => ({ marca: m.marca, temporadas: m.temporadas.map((t) => ({ nome: t.nome, meses: [...t.meses] })) })))} className={btn}>Voltar ao padrão da apresentação</button>
          </>}
          {msg && <span data-saz-msg className="text-xs text-amber-300">{msg}</span>}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-x-auto" data-saz-tabela>
          <table className="w-full text-xs border-collapse min-w-[900px]">
            <thead>
              <tr className="text-slate-400">
                <th className="text-left px-3 py-2.5 font-black uppercase tracking-wider text-[10px] w-[200px]">Marca</th>
                {MESES_CURTOS.map((mm, i) => <th key={mm} className={`px-1 py-2.5 font-black uppercase tracking-wider text-[10px] text-center ${i + 1 === mesAtual ? "text-white bg-indigo-600/30" : ""}`}>{mm}</th>)}
              </tr>
            </thead>
            <tbody>
              {mostrando.slice(p.inicio, p.fim).map((m, idx) => {
                const i = p.inicio + idx;
                return (
                  <React.Fragment key={`${m.marca}-${i}`}>
                  <tr data-saz-marca={m.marca} className="border-t border-slate-800 align-top">
                    <td className="px-3 py-2.5">
                      <div className="font-black text-white">{m.marca}</div>
                      {temVariasTemporadas(m) && <span data-saz-varias className="inline-block mt-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold px-2 py-0.5">{m.temporadas.length} temporadas</span>}
                      <div className="mt-1 space-y-0.5">{m.temporadas.map((t) => <div key={t.nome} className="flex items-center gap-1.5 text-[10.5px] text-slate-400"><span className="w-2 h-2 rounded-full" style={{ background: corDaTemporada(t.nome) }} />{t.nome}</div>)}</div>
                      {!m.temporadas.length && <p className="text-[10.5px] text-slate-500 mt-1">Sem temporada definida</p>}
                      {rascunho && <button type="button" onClick={() => editar((r) => r.filter((_, k) => k !== i))} className="mt-1 text-[10.5px] text-rose-300 hover:text-rose-200 cursor-pointer">remover marca</button>}
                    </td>
                    {MESES_CURTOS.map((_, k) => {
                      const mes = k + 1; const ts = temporadasNoMes(m, mes);
                      return (
                        <td key={mes} className={`px-1 py-1.5 text-center ${mes === mesAtual ? "bg-indigo-600/10" : ""}`} data-saz-celula={`${m.marca}-${mes}`}>
                          {rascunho ? (
                            <div className="space-y-1">{m.temporadas.map((t, ti) => (
                              <button key={ti} type="button" aria-pressed={t.meses.includes(mes)} title={t.nome} onClick={() => editar((r) => { const tt = r[i].temporadas[ti]; tt.meses = tt.meses.includes(mes) ? tt.meses.filter((x) => x !== mes) : [...tt.meses, mes].sort((a, b) => a - b); return r; })}
                                className="block w-full h-5 rounded text-[10px] font-black cursor-pointer border" style={t.meses.includes(mes) ? { background: corDaTemporada(t.nome), borderColor: corDaTemporada(t.nome), color: "#0f172a" } : { borderColor: "#334155", color: "#475569" }}>{t.meses.includes(mes) ? "★" : "·"}</button>
                            ))}</div>
                          ) : ts.length === 0 ? <div className="h-8 rounded bg-slate-950/60" /> : (
                            <div className="h-8 rounded overflow-hidden flex flex-col" title={ts.map((t) => t.nome).join(" + ")}>
                              {ts.map((t) => <div key={t.nome} className="flex-1 flex items-center justify-center text-[11px] text-slate-950 font-black" style={{ background: corDaTemporada(t.nome) }}>★</div>)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {rascunho && (
                <tr className="border-t border-slate-800/60 bg-slate-950/40">
                  <td colSpan={13} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                      <b className="text-white">{m.marca}</b>
                      {m.temporadas.map((t, ti) => (
                        <span key={ti} className="inline-flex items-center gap-1">
                          <input value={t.nome} maxLength={40} onChange={(e) => editar((r) => { r[i].temporadas[ti].nome = e.target.value; return r; })} className="bg-slate-950 border border-slate-700 rounded px-2 py-1 w-36 text-xs" />
                          <button type="button" title="Remover temporada" onClick={() => editar((r) => { r[i].temporadas.splice(ti, 1); return r; })} className="text-rose-300 cursor-pointer">✕</button>
                        </span>
                      ))}
                      {m.temporadas.length < MAX_TEMPORADAS && <button type="button" onClick={() => editar((r) => { r[i].temporadas.push({ nome: "Nova temporada", meses: [] }); return r; })} className="text-indigo-300 hover:text-white cursor-pointer">+ temporada</button>}
                    </div>
                  </td>
                </tr>
                  )}
                  </React.Fragment>
                );
              })}
              {datas.length > 0 && (
                <tr className="border-t-2 border-slate-700 bg-slate-950/50" data-saz-datas>
                  <td className="px-3 py-2.5 font-black text-slate-300">Datas do varejo {ano}</td>
                  {MESES_CURTOS.map((_, k) => { const ds = datasDoMes(k + 1); return (
                    <td key={k} className="px-1 py-1.5 align-top text-center" title={ds.map((d) => `${d.data.slice(8, 10)}/${d.data.slice(5, 7)} ${d.nome}`).join("\n")}>
                      {ds.length > 0 && <span className="inline-block rounded bg-rose-600/80 text-white text-[10px] font-black px-1.5 py-0.5">{ds.length}</span>}
                    </td>
                  ); })}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3"><Paginacao total={mostrando.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="marcas" /></div>
        {rascunho && mostrando.length < MAX_MARCAS && (
          <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const n = nova.trim(); if (!n) return; editar((r) => [...r, { marca: n, temporadas: [{ nome: "Temporada", meses: [] }] }]); setNova(""); }}>
            <input value={nova} onChange={(e) => setNova(e.target.value)} maxLength={40} placeholder="Nome da nova marca" className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs w-56" />
            <button type="submit" className={btn}>+ Adicionar marca</button>
          </form>
        )}
        <p className="text-[11px] text-slate-500 mt-4">★ = mês de temporada da marca. A Speedo aparece em duas temporadas: o verão da apresentação e o inverno dos agasalhos (maio a agosto). Passe o mouse nas datas do varejo para ver quais são.</p>
      </div>
    </div>
  );
}
