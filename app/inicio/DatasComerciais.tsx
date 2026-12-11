"use client";
// Início > Datas comerciais: calendário das datas duplas, datas sazonais e campanhas dos marketplaces, por canal.
// Alimentado por planilha (administradores): baixa o modelo (ou o calendário atual), edita e sobe de volta.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import Paginacao from "../components/Paginacao";
import CalendarioDatas from "./CalendarioDatas";
import FormularioData from "./FormularioData";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import {
  CANAIS_PADRAO, COMERCIAL, TIPOS, bytesDoLivro, chaveDe, dataVazia, mesmoEmail, norm, podeMexer, visiveisPara, dataBR, dataCurta, diaDaSemana, filtrar, lerPlanilha, montarExportacao, montarModelo,
  quandoTexto, rotuloCanais, vigenteOuFutura, type DataComercial, type Quando, type ResultadoLeitura,
} from "../../lib/datasComerciais";

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const campo = "bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-500";
const COR_TIPO: Record<string, string> = {
  "Data dupla": "bg-fuchsia-950/60 text-fuchsia-300 border-fuchsia-800/60",
  "Data sazonal": "bg-sky-950/60 text-sky-300 border-sky-800/60",
  "Campanha de marketplace": "bg-amber-950/60 text-amber-300 border-amber-800/60",
  "Feriado": "bg-slate-800 text-slate-300 border-slate-700",
  "Ação estratégica": "bg-emerald-950/60 text-emerald-300 border-emerald-800/60",
};

function baixar(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a"); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const linhaDoBanco = (r: any): DataComercial => ({ id: r.id, data: String(r.data).slice(0, 10), data_fim: r.data_fim ? String(r.data_fim).slice(0, 10) : null, nome: r.nome, tipo: r.tipo, canais: r.canais || [], status: r.status, observacao: r.observacao || "", responsavel: r.responsavel ? String(r.responsavel).trim().toLowerCase() : null });

/** Cada analista tem o seu calendário (as datas comerciais dos canais dele + as ações que ele cadastra); os administradores veem tudo e mexem em tudo. */
export default function DatasComerciais({ isAdmin, meuEmail, meusCanais, analistas, nomeDe }: {
  isAdmin: boolean; meuEmail: string; meusCanais: string[]; analistas: { email: string }[]; nomeDe: (email: string) => string;
}) {
  const [lista, setLista] = useState<DataComercial[]>([]);
  const [canaisValidos, setCanaisValidos] = useState<string[]>(CANAIS_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [visao, setVisao] = useState<"lista" | "calendario">("calendario");
  useEffect(() => { try { const v = localStorage.getItem("datas_comerciais_visao"); if (v === "lista" || v === "calendario") setVisao(v); } catch { /* sem storage */ } }, []);
  const trocarVisao = (v: "lista" | "calendario") => { setVisao(v); try { localStorage.setItem("datas_comerciais_visao", v); } catch { /* ok */ } };
  const [quando, setQuando] = useState<Quando>("proximas");
  const [canal, setCanal] = useState(""); const [tipo, setTipo] = useState(""); const [busca, setBusca] = useState(""); const [resp, setResp] = useState("");
  const eu = useMemo(() => meuEmail.trim().toLowerCase(), [meuEmail]);
  const visao_ = useMemo(() => ({ admin: isAdmin, email: eu, meusCanais }), [isAdmin, eu, meusCanais.join("|")]);   // eslint-disable-line react-hooks/exhaustive-deps
  const mexe = (d: DataComercial) => podeMexer(d, visao_);
  // o que esta pessoa enxerga: admin = tudo; analista = datas comerciais dos canais dele + só as ações dele
  const visiveis = useMemo(() => visiveisPara(lista, visao_), [lista, visao_]);
  const donos = useMemo(() => Array.from(new Set([...analistas.map((a) => a.email.trim().toLowerCase()), ...lista.map((d) => d.responsavel || "")].filter(Boolean))).sort((a, b) => nomeDe(a).localeCompare(nomeDe(b))), [analistas, lista]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pag = usePaginacao("inicio_datas_comerciais", 20);
  const hoje = hojeSP();
  // importação
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState<(ResultadoLeitura & { nomeArquivo: string }) | null>(null);
  const [modo, setModo] = useState<"atualizar" | "substituir">("atualizar");
  const [salvando, setSalvando] = useState(false);
  // edição manual: item existente (editar) ou vazio (nova); "foco" leva o calendário para o mês da data salva
  const [edicao, setEdicao] = useState<DataComercial | null>(null);
  const [foco, setFoco] = useState<{ ym: string; n: number } | null>(null);
  const novaData = (data = "") => {
    const nova = dataVazia(data, isAdmin ? null : eu);
    if (!isAdmin) { const meus = new Set(meusCanais.map(norm)); nova.canais = canaisValidos.filter((c) => meus.has(norm(c))); }   // o analista começa com os canais dele marcados
    setEdicao(nova);
  };
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  async function carregar() {
    setCarregando(true); setErro("");
    const [d, c] = await Promise.all([supabase.from("datas_comerciais").select("*").order("data").limit(5000), supabase.from("config_regras_canais").select("canal")]);
    if (d.error) setErro(d.error.message.includes("does not exist") ? "A tabela de datas comerciais ainda não existe no banco (rode a migration 20261211130000_datas_comerciais.sql)." : d.error.message);
    else setLista((d.data || []).map(linhaDoBanco));
    const nomes = Array.from(new Set(((c.data || []) as any[]).map((x) => String(x.canal || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    if (nomes.length) setCanaisValidos(nomes);
    setCarregando(false);
  }
  useEffect(() => { carregar(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const filtradas = useMemo(() => filtrar(visiveis, { quando, canal, tipo, busca, resp }, hoje), [visiveis, quando, canal, tipo, busca, resp, hoje]);
  useEffect(() => { pag.voltarAoInicio(); }, [quando, canal, tipo, busca]);   // eslint-disable-line react-hooks/exhaustive-deps
  const p = paginar(filtradas.length, pag.pagina, pag.tamanho);
  const pagina = filtradas.slice(p.inicio, p.fim);
  const doCalendario = useMemo(() => filtrar(visiveis, { quando: "todas", canal, tipo, busca, resp }, hoje), [visiveis, canal, tipo, busca, resp, hoje]);
  const proximas = useMemo(() => visiveis.filter((d) => vigenteOuFutura(d, hoje) && (!canal || d.canais.includes(canal)) && (!resp || (resp === COMERCIAL ? !d.responsavel : mesmoEmail(d.responsavel, resp)))).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 3), [visiveis, hoje, canal, resp]);

  const nomeArquivo = (sufixo: string) => `datas-comerciais-${sufixo}.xlsx`;
  const baixarModelo = () => baixar(bytesDoLivro(montarModelo(canaisValidos)), nomeArquivo("modelo"));
  const baixarAtual = () => baixar(bytesDoLivro(montarExportacao(lista.filter((d) => !d.responsavel).sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome)), canaisValidos)), nomeArquivo(`atual-${hoje}`));

  async function escolherArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    setAviso(null);
    try { setPrevia({ ...lerPlanilha(new Uint8Array(await f.arrayBuffer()), canaisValidos), nomeArquivo: f.name }); setModo("atualizar"); }
    catch (x: any) { setPrevia(null); setAviso({ ok: false, texto: `Não consegui ler “${f.name}”: ${x?.message || "arquivo inválido"}. Use um .xlsx (baixe o modelo acima).` }); }
  }
  async function importar() {
    if (!previa || !previa.itens.length) return;
    setSalvando(true); setAviso(null);
    try {
      const porChave = new Map(lista.map((d) => [chaveDe(d), d]));
      const agora = new Date().toISOString();
      const comId = (d: DataComercial) => ({ data: d.data, data_fim: d.data_fim, nome: d.nome, tipo: d.tipo, canais: d.canais, status: d.status, observacao: d.observacao, origem: "planilha", atualizado_em: agora });
      let atualizadas = 0, novas = 0, removidas = 0;
      if (modo === "substituir") {
        // some tudo o que não está na planilha; as que estão são atualizadas, as demais entram
        const manter = new Set(previa.itens.map((d) => chaveDe(d)));
        // nunca apaga as ações dos analistas (responsavel preenchido)
        const apagar = lista.filter((d) => !d.responsavel && !manter.has(chaveDe(d))).map((d) => d.id!).filter(Boolean);
        for (let i = 0; i < apagar.length; i += 100) { const r = await supabase.from("datas_comerciais").delete().in("id", apagar.slice(i, i + 100)); if (r.error) throw r.error; }
        removidas = apagar.length;
      }
      const upserts = previa.itens.filter((d) => porChave.has(chaveDe(d))).map((d) => ({ id: porChave.get(chaveDe(d))!.id, ...comId(d) }));
      const inserts = previa.itens.filter((d) => !porChave.has(chaveDe(d))).map(comId);
      if (upserts.length) { const r = await supabase.from("datas_comerciais").upsert(upserts, { onConflict: "id" }); if (r.error) throw r.error; atualizadas = upserts.length; }
      if (inserts.length) { const r = await supabase.from("datas_comerciais").insert(inserts); if (r.error) throw r.error; novas = inserts.length; }
      setPrevia(null);
      setAviso({ ok: true, texto: `Calendário atualizado: ${novas} data(s) nova(s), ${atualizadas} atualizada(s)${modo === "substituir" ? `, ${removidas} removida(s)` : ""}.` });
      await carregar();
    } catch (x: any) { setAviso({ ok: false, texto: `Não consegui salvar: ${x?.message || "erro desconhecido"}. Nada foi perdido: confira a planilha e tente de novo.` }); }
    setSalvando(false);
  }
  async function salvarManual(d: DataComercial) {
    setSalvando(true); setAviso(null);
    const linha = { data: d.data, data_fim: d.data_fim, nome: d.nome, tipo: d.tipo, canais: d.canais, status: d.status, observacao: d.observacao, origem: "manual", responsavel: isAdmin ? (d.responsavel || null) : eu, atualizado_em: new Date().toISOString() };
    const r = d.id ? await supabase.from("datas_comerciais").update(linha).eq("id", d.id) : await supabase.from("datas_comerciais").insert(linha);
    setSalvando(false);
    if (r.error) { setAviso({ ok: false, texto: `Não consegui salvar: ${r.error.message}` }); return; }
    setEdicao(null); setFoco({ ym: d.data.slice(0, 7), n: (foco?.n || 0) + 1 });
    setAviso({ ok: true, texto: d.id ? `“${d.nome}” atualizada.` : `“${d.nome}” adicionada ao calendário.` });
    await carregar();
  }
  async function excluir(d: DataComercial) {
    if (!d.id || !window.confirm(`Excluir “${d.nome}” (${dataBR(d.data)}) do calendário?\n\nNão dá para desfazer (para recuperar, suba a planilha de novo).`)) return;
    const r = await supabase.from("datas_comerciais").delete().eq("id", d.id);
    if (r.error) setAviso({ ok: false, texto: `Não consegui excluir: ${r.error.message}` }); else { setLista((l) => l.filter((x) => x.id !== d.id)); setAviso({ ok: true, texto: `“${d.nome}” excluída.` }); }
  }

  const rotuloQuando: Record<Quando, string> = { proximas: "Próximas", todas: "Todas", passadas: "Passadas" };
  const contagem = (q: Quando) => filtrar(visiveis, { quando: q, canal, tipo: "", busca: "", resp }, hoje).length;

  return (
    <div className="space-y-5" data-datas-comerciais>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">🗓️ Datas comerciais</h2>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">{isAdmin
            ? "Visão do administrador: o calendário comercial (datas duplas, sazonais e campanhas dos marketplaces) e tudo o que os analistas cadastraram. Para atualizar o calendário comercial: use “Nova data” e o lápis de cada data (à mão) ou, em volume, baixe o modelo (ou o calendário atual), edite no Excel e suba de volta."
            : "O seu calendário: as datas comerciais dos seus canais e as ações estratégicas que você cadastrar (ex.: “Coleta do FULL Amazon”). Só você e os administradores veem as suas ações; as datas comerciais são mantidas pelos administradores."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && <>
          <button type="button" data-baixar-modelo onClick={baixarModelo} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer">⬇ Baixar modelo (com exemplos)</button>
          <button type="button" data-baixar-atual onClick={baixarAtual} disabled={!lista.length} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">⬇ Baixar calendário atual</button>
          </>}
          <button type="button" data-nova-data onClick={() => novaData()} className="px-3 py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer">{isAdmin ? "➕ Nova data" : "➕ Nova ação"}</button>
          {isAdmin && <>
            <button type="button" data-subir onClick={() => arquivoRef.current?.click()} className="px-3 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer">⬆ Subir planilha</button>
            <input ref={arquivoRef} data-arquivo type="file" accept=".xlsx,.xls" className="hidden" onChange={escolherArquivo} />
          </>}
        </div>
      </div>

      {aviso && <p data-aviso className={`text-sm rounded-lg p-3 border ${aviso.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{aviso.texto}</p>}
      {erro && <p className="text-sm text-rose-300">Erro ao carregar: {erro}</p>}

      {previa && (
        <div data-previa className="rounded-xl border border-indigo-700/60 bg-indigo-950/20 p-4 space-y-3">
          <p className="text-sm text-white font-bold">Conferindo “{previa.nomeArquivo}”</p>
          <p className="text-xs text-slate-300"><b className="text-emerald-300" data-previa-ok>{previa.itens.length}</b> linha(s) válida(s) de {previa.total}{previa.erros.length > 0 && <> · <b className="text-red-300" data-previa-erros>{previa.erros.length}</b> com problema (não entram)</>}.</p>
          {previa.erros.length > 0 && <ul className="text-xs text-red-200 space-y-0.5 max-h-40 overflow-y-auto" data-previa-lista-erros>{previa.erros.slice(0, 15).map((e, i) => <li key={i}>• Linha {e.linha}: {e.mensagem}</li>)}{previa.erros.length > 15 && <li>• …e mais {previa.erros.length - 15}</li>}</ul>}
          {previa.avisos.length > 0 && <ul className="text-xs text-amber-200/90 space-y-0.5 max-h-28 overflow-y-auto">{previa.avisos.slice(0, 8).map((e, i) => <li key={i}>⚠ Linha {e.linha}: {e.mensagem}</li>)}{previa.avisos.length > 8 && <li>⚠ …e mais {previa.avisos.length - 8}</li>}</ul>}
          {previa.itens.length > 0 && (() => {
            const ex = new Set(lista.map((d) => chaveDe(d))); const nov = previa.itens.filter((d) => !ex.has(chaveDe(d))).length; const atu = previa.itens.length - nov;
            const somem = lista.filter((d) => !d.responsavel && !previa.itens.some((i) => chaveDe(i) === chaveDe(d))).length;
            return (
              <div className="space-y-2">
                <p className="text-xs text-slate-300" data-previa-resumo>Se importar: <b>{nov}</b> nova(s) e <b>{atu}</b> atualizada(s).</p>
                <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer"><input type="radio" name="modo" data-modo="atualizar" className="mt-0.5 accent-indigo-500" checked={modo === "atualizar"} onChange={() => setModo("atualizar")} />
                  <span><b>Acrescentar e atualizar</b> (recomendado): as datas que já estão no app e não aparecem na planilha continuam como estão.</span></label>
                <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer"><input type="radio" name="modo" data-modo="substituir" className="mt-0.5 accent-red-500" checked={modo === "substituir"} onChange={() => setModo("substituir")} />
                  <span><b>Substituir o calendário</b>: o app fica igual à planilha. {somem > 0 ? <span className="text-red-300">Isso remove {somem} data(s) que não estão nela.</span> : "Nenhuma data será removida."}</span></label>
              </div>
            );
          })()}
          <div className="flex gap-2">
            <button type="button" data-importar disabled={salvando || !previa.itens.length} onClick={importar} className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">{salvando ? "Salvando…" : `Importar ${previa.itens.length} data(s)`}</button>
            <button type="button" data-cancelar-previa disabled={salvando} onClick={() => setPrevia(null)} className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer">Cancelar</button>
          </div>
        </div>
      )}

      {proximas.length > 0 && (
        <div className="grid md:grid-cols-3 gap-3" data-proximas>
          {proximas.map((d) => (
            <div key={(d.id || "") + d.data + d.nome} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <p className="text-[10px] font-bold uppercase text-slate-500">{quandoTexto(d, hoje)}</p>
              <p className="text-base font-black text-white mt-1">{d.nome}</p>
              <p className="text-xs text-indigo-300 mt-0.5">{dataCurta(d.data)}{d.data_fim ? ` a ${dataCurta(d.data_fim)}` : ""} · {d.tipo}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex bg-slate-900 border border-slate-700 rounded-lg p-0.5" role="tablist" data-visao>
          {([["calendario", "🗓️ Calendário"], ["lista", "📋 Lista"]] as const).map(([k, nome]) => (
            <button key={k} type="button" role="tab" aria-selected={visao === k} data-visao-btn={k} onClick={() => trocarVisao(k)} className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${visao === k ? "bg-indigo-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>{nome}</button>
          ))}
        </div>
        {visao === "lista" && (["proximas", "todas", "passadas"] as Quando[]).map((q) => (
          <button key={q} type="button" data-quando={q} onClick={() => setQuando(q)} className={`px-3 py-2 rounded-lg text-xs font-bold border cursor-pointer ${quando === q ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800"}`}>{rotuloQuando[q]} ({contagem(q)})</button>
        ))}
        <select data-filtro-canal value={canal} onChange={(e) => setCanal(e.target.value)} className={campo}><option value="">Todos os canais</option>{canaisValidos.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        {isAdmin && <select data-filtro-resp value={resp} onChange={(e) => setResp(e.target.value)} className={campo}><option value="">Todos os calendários</option><option value={COMERCIAL}>Só o calendário comercial</option>{donos.map((e) => <option key={e} value={e}>Ações de {nomeDe(e)}</option>)}</select>}
        <select data-filtro-tipo value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}><option value="">Todos os tipos</option>{TIPOS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        <input data-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome…" className={campo + " w-48"} />
      </div>

      {carregando ? <p className="text-sm text-slate-400">Carregando o calendário…</p> : visao === "calendario" ? <CalendarioDatas lista={doCalendario} canaisValidos={canaisValidos} hoje={hoje} foco={foco} mexe={mexe} rotuloResp={isAdmin ? ((d) => (d.responsavel ? nomeDe(d.responsavel) : null)) : undefined} onEditar={setEdicao} onNova={novaData} /> : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left" data-tabela-datas>
            <thead className="bg-slate-900"><tr className="text-[10px] uppercase tracking-wider text-slate-500">
              <th className="px-3 py-2">Data</th><th className="px-3 py-2">Evento</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2">Canais</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Observação</th><th className="px-3 py-2" />
            </tr></thead>
            <tbody className="divide-y divide-slate-800">
              {pagina.map((d) => (
                <tr key={(d.id || "") + d.data + d.nome} data-data-linha={d.nome} className={vigenteOuFutura(d, hoje) ? "" : "opacity-60"}>
                  <td className="px-3 py-2 align-top whitespace-nowrap">
                    <div className="text-sm font-bold text-white">{dataCurta(d.data)}{d.data_fim ? <span className="text-slate-400 font-semibold"> a {dataCurta(d.data_fim)}</span> : null}<span className="text-slate-500 font-normal text-xs"> · {diaDaSemana(d.data)}</span></div>
                    <div className="text-[10px] text-slate-500">{d.data.slice(0, 4)} · {quandoTexto(d, hoje)}</div>
                  </td>
                  <td className="px-3 py-2 align-top text-sm font-semibold text-slate-100">{d.nome}{isAdmin && d.responsavel && <div data-dono className="text-[10px] font-bold text-emerald-300">👤 {nomeDe(d.responsavel)}</div>}</td>
                  <td className="px-3 py-2 align-top"><span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${COR_TIPO[d.tipo] || COR_TIPO["Feriado"]}`}>{d.tipo}</span></td>
                  <td className="px-3 py-2 align-top text-xs text-slate-300 max-w-xs" title={d.canais.join(", ")}>{rotuloCanais(d.canais, canaisValidos) || "—"}</td>
                  <td className="px-3 py-2 align-top"><span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${d.status === "Confirmada" ? "bg-emerald-950/50 text-emerald-300 border-emerald-800/60" : "bg-amber-950/50 text-amber-300 border-amber-800/60"}`}>{d.status}</span></td>
                  <td className="px-3 py-2 align-top text-xs text-slate-400 max-w-md">{d.observacao}</td>
                  <td className="px-3 py-2 align-top text-right whitespace-nowrap">{mexe(d) && <><button type="button" data-editar={d.nome} onClick={() => setEdicao(d)} title="Editar esta data" className="text-xs text-slate-500 hover:text-indigo-300 cursor-pointer mr-2">✏️</button><button type="button" data-excluir={d.nome} onClick={() => excluir(d)} title="Excluir esta data" className="text-xs text-slate-500 hover:text-red-400 cursor-pointer">🗑</button></>}</td>
                </tr>
              ))}
              {!pagina.length && <tr><td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-500">{visiveis.length ? "Nenhuma data neste filtro." : isAdmin ? "O calendário está vazio. Baixe o modelo, preencha e suba a planilha." : "Nada no seu calendário ainda. Use “Nova ação” para cadastrar a primeira."}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {!carregando && visao === "lista" && <Paginacao total={filtradas.length} pagina={p.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="datas" />}
      <p className="text-[11px] text-slate-500">“A confirmar” = a data do calendário é conhecida, mas a janela da campanha em cada marketplace só é anunciada perto do evento: confira no painel do canal. A base inicial foi montada a partir dos calendários públicos do e-commerce; ajuste pela planilha.</p>
      {edicao && <FormularioData key={edicao.id || "nova"} inicial={edicao} outras={lista.filter((x) => x.id !== edicao.id)} admin={isAdmin} donos={donos.map((e) => ({ email: e, nome: nomeDe(e) }))} canaisValidos={canaisValidos} salvando={salvando} onSalvar={salvarManual} onCancelar={() => setEdicao(null)} onExcluir={edicao.id ? async () => { await excluir(edicao); setEdicao(null); } : undefined} />}
    </div>
  );
}
