"use client";
// Sub-aba Finalizados: produtos já enviados ao Tiny pela API. Aqui a pessoa escolhe de quais produtos vai excluir as fotos do banco de imagens.
import { Fragment, useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { TABELA_FOTOS, emLotes, excluirFotosDoBanco, mb, type FotoBanco } from "../../lib/bancoImagens";
import { atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa } from "../../lib/tarefasEmAndamento";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");

interface Produto { id: string; titulo: string; marca: string | null; sku: string | null; enviado_tiny_em: string; tiny_id: string | null; fotos_excluidas_em: string | null }
const botao = "px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const dataBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const soma = (l: FotoBanco[]) => l.reduce((t, f) => t + (Number(f.tamanho) || 0), 0);

export default function Finalizados({ recarregar = 0, onCatalogoAtualizado }: { recarregar?: number; onCatalogoAtualizado?: () => void }) {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [fotos, setFotos] = useState<FotoBanco[]>([]);        // todas as fotos dos finalizados + as avulsas
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  const [soComFotos, setSoComFotos] = useState(false);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [aberto, setAberto] = useState("");
  const [pedirConfirmacao, setPedirConfirmacao] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregar() {
    setCarregando(true);
    try {
      const { data: prods, error } = await supabase.from("padroes_anuncios").select("id,titulo,marca,sku,enviado_tiny_em,tiny_id,fotos_excluidas_em").not("enviado_tiny_em", "is", null).order("enviado_tiny_em", { ascending: false });
      if (error) throw new Error(error.message);
      const lista = (prods || []) as Produto[];
      const todas: FotoBanco[] = [];
      for (const lote of emLotes(lista.map((p) => p.id), 40)) {
        const { data, error: e2 } = await supabase.from(TABELA_FOTOS).select("*").in("produto_id", lote);
        if (e2) throw new Error(e2.message);
        todas.push(...((data || []) as FotoBanco[]));
      }
      const { data: avulsas, error: e3 } = await supabase.from(TABELA_FOTOS).select("*").is("produto_id", null);
      if (e3) throw new Error(e3.message);
      todas.push(...((avulsas || []) as FotoBanco[]));
      setProdutos(lista); setFotos(todas);
      setMarcados((m) => new Set([...m].filter((id) => lista.some((p) => p.id === id))));
    } catch (e: any) { setMsg({ ok: false, texto: "Não consegui ler os finalizados: " + (e?.message || e) }); }
    setCarregando(false);
  }
  useEffect(() => { carregar(); }, [recarregar]);   // eslint-disable-line react-hooks/exhaustive-deps

  const porProduto = useMemo(() => { const m = new Map<string, FotoBanco[]>(); fotos.forEach((f) => { if (f.produto_id) m.set(f.produto_id, [...(m.get(f.produto_id) || []), f]); }); return m; }, [fotos]);
  const avulsas = useMemo(() => fotos.filter((f) => !f.produto_id), [fotos]);
  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => (!q || `${p.titulo} ${p.marca || ""} ${p.sku || ""}`.toLowerCase().includes(q)) && (!soComFotos || (porProduto.get(p.id) || []).length > 0));
  }, [produtos, busca, soComFotos, porProduto]);

  const fotosDosMarcados = useMemo(() => [...marcados].flatMap((id) => porProduto.get(id) || []), [marcados, porProduto]);
  const alternar = (id: string) => { setPedirConfirmacao(false); setMarcados((m) => { const n = new Set(m); n.has(id) ? n.delete(id) : n.add(id); return n; }); };
  const todosMarcados = visiveis.length > 0 && visiveis.every((p) => marcados.has(p.id));
  const alternarTodos = () => { setPedirConfirmacao(false); setMarcados(todosMarcados ? new Set() : new Set(visiveis.map((p) => p.id))); };

  async function excluir(lista: FotoBanco[], produtoIds: string[], rotulo: string) {
    if (!lista.length) return;
    setOcupado(true); setMsg(null); setPedirConfirmacao(false);
    const tarefa = iniciarTarefa("Excluindo fotos do banco de imagens", rotulo, lista.length);
    const r = await excluirFotosDoBanco(supabase, lista, (feitas, total) => atualizarTarefa(tarefa, { feito: feitas, total, detalhe: `${feitas} de ${total} foto(s)` }));
    if (produtoIds.length && r.excluidas > 0) {
      const { error } = await supabase.from("padroes_anuncios").update({ fotos_excluidas_em: new Date().toISOString() }).in("id", produtoIds);
      if (error) r.erro = r.erro || "fotos excluídas, mas não consegui registrar a data: " + error.message;
    }
    if (r.erro) { falharTarefa(tarefa, r.erro); setMsg({ ok: false, texto: `Excluí ${r.excluidas} de ${lista.length} foto(s). Parou por um erro: ${r.erro}` }); }
    else { concluirTarefa(tarefa, `${r.excluidas} foto(s) excluídas`); setMsg({ ok: true, texto: `${r.excluidas} foto(s) excluída(s) do banco de imagens (${mb(soma(lista))} liberados).` }); }
    setMarcados(new Set()); setOcupado(false); await carregar();
  }
  async function reabrir(p: Produto) {
    const { error } = await supabase.from("padroes_anuncios").update({ enviado_tiny_em: null }).eq("id", p.id);   // mantém o tiny_id: o produto volta para a lista da sub-aba Imagens
    if (error) { setMsg({ ok: false, texto: "Não consegui reabrir: " + error.message }); return; }
    setMsg({ ok: true, texto: `“${p.titulo}” voltou para a lista da sub-aba Imagens, aguardando as fotos.` }); onCatalogoAtualizado?.(); await carregar();
  }

  const totalFotos = fotos.length, totalBytes = soma(fotos);
  return (
    <div className="space-y-4" data-finalizados>
      <div className="bg-[#131625] p-6 rounded-xl border border-gray-800">
        <h2 className="text-lg font-semibold text-purple-400">Finalizados</h2>
        <p className="text-xs text-gray-400 mt-1 max-w-3xl">Produtos já enviados ao Tiny pela API. As fotos e imagens deles continuam guardadas no banco de imagens até você escolher aqui quais excluir. Excluir as fotos não mexe no produto no Tiny.</p>
        <p className="text-xs text-gray-300 mt-3" data-fin-resumo>{produtos.length} produto(s) finalizado(s) · {totalFotos} foto(s) guardadas ({mb(totalBytes)}) entre finalizados e avulsas</p>
      </div>

      {msg && <p data-fin-msg className={`text-sm rounded-lg p-3 border ${msg.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{msg.texto}</p>}

      <div className="bg-[#131625] p-4 rounded-xl border border-gray-800 flex flex-wrap items-center gap-3">
        <input data-fin-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por título, marca ou SKU" className="bg-[#0d0f18] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white w-72 max-w-full" />
        <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer"><input type="checkbox" checked={soComFotos} onChange={(e) => setSoComFotos(e.target.checked)} />Só com fotos guardadas</label>
        <span className="flex-1" />
        {pedirConfirmacao ? (
          <>
            <span className="text-xs text-amber-300" data-fin-aviso>Excluir {fotosDosMarcados.length} foto(s) ({mb(soma(fotosDosMarcados))}) de {marcados.size} produto(s)? Não dá para desfazer.</span>
            <button type="button" data-fin-confirmar disabled={ocupado} onClick={() => excluir(fotosDosMarcados, [...marcados], `${marcados.size} produto(s)`)} className={`${botao} bg-red-700 hover:bg-red-600 text-white`}>Sim, excluir</button>
            <button type="button" onClick={() => setPedirConfirmacao(false)} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>Cancelar</button>
          </>
        ) : (
          <button type="button" data-fin-excluir disabled={ocupado || fotosDosMarcados.length === 0} onClick={() => setPedirConfirmacao(true)} className={`${botao} bg-red-900/70 hover:bg-red-800 text-red-100`}>
            Excluir fotos dos selecionados{marcados.size ? ` (${marcados.size} produto(s) · ${fotosDosMarcados.length} foto(s) · ${mb(soma(fotosDosMarcados))})` : ""}
          </button>
        )}
      </div>

      <div className="bg-[#131625] rounded-xl border border-gray-800 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#1b1f38] text-gray-400 text-xs uppercase">
            <tr>
              <th className="p-3 w-8"><input type="checkbox" aria-label="Selecionar todos" data-fin-todos checked={todosMarcados} onChange={alternarTodos} /></th>
              <th className="p-3">Produto</th><th className="p-3">Enviado em</th><th className="p-3">Fotos no banco</th><th className="p-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {carregando ? <tr><td colSpan={5} className="p-6 text-center text-gray-400">Carregando…</td></tr>
              : visiveis.length === 0 ? <tr><td colSpan={5} className="p-6 text-center text-gray-400" data-fin-vazio>{produtos.length === 0 ? "Nenhum produto finalizado ainda. Os produtos cujas fotos foram enviadas ao Tiny (sub-aba Imagens) aparecem aqui." : "Nenhum produto com esse filtro."}</td></tr>
              : visiveis.map((p) => {
                const fs = porProduto.get(p.id) || [];
                return (
                  <Fragment key={p.id}>
                    <tr data-fin-produto={p.id} className={marcados.has(p.id) ? "bg-red-950/10" : ""}>
                      <td className="p-3"><input type="checkbox" data-fin-marcar={p.id} checked={marcados.has(p.id)} onChange={() => alternar(p.id)} /></td>
                      <td className="p-3 text-white font-medium">{p.titulo}<span className="block text-[11px] font-mono text-gray-500">{p.sku ? `SKU ${p.sku}` : ""}{p.marca ? ` · ${p.marca}` : ""}{p.tiny_id ? ` · Tiny id ${p.tiny_id}` : ""}</span></td>
                      <td className="p-3 text-gray-300 text-xs whitespace-nowrap">{dataBr(p.enviado_tiny_em)}</td>
                      <td className="p-3 text-xs text-gray-300">
                        {fs.length === 0 ? <span className="text-gray-500">{p.fotos_excluidas_em ? `excluídas em ${dataBr(p.fotos_excluidas_em)}` : "nenhuma"}</span> : (
                          <button type="button" data-fin-ver={p.id} onClick={() => setAberto(aberto === p.id ? "" : p.id)} className="flex items-center gap-2 cursor-pointer text-left">
                            <span className="flex -space-x-2">{fs.slice(0, 4).map((f) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={f.id} src={f.url} alt="" className="w-8 h-8 rounded object-cover border border-gray-700" />)}</span>
                            <span>{fs.length} foto(s) · {mb(soma(fs))}</span>
                          </button>
                        )}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => reabrir(p)} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white mr-2`}>Reabrir</button>
                        <button type="button" data-fin-excluir-um={p.id} disabled={ocupado || fs.length === 0} onClick={() => { if (confirm(`Excluir as ${fs.length} foto(s) de “${p.titulo}” (${mb(soma(fs))})? Não dá para desfazer.`)) excluir(fs, [p.id], p.titulo); }} className={`${botao} bg-red-900/70 hover:bg-red-800 text-red-100`}>Excluir fotos</button>
                      </td>
                    </tr>
                    {aberto === p.id && fs.length > 0 && (
                      <tr data-fin-fotos={p.id}><td colSpan={5} className="p-4 bg-[#0d0f18]">
                        <div className="flex flex-wrap gap-3">{fs.map((f) => (
                          <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="w-28 text-[10px] text-gray-400">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={f.url} alt={f.nome} className="w-28 h-28 object-cover rounded-lg border border-gray-700" />
                            <span className="block mt-1 truncate">{f.origem === "gerada" ? "Gerada" : "Original"} · {mb(Number(f.tamanho) || 0)}</span>
                          </a>))}
                        </div></td></tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      {avulsas.length > 0 && (
        <div className="bg-[#131625] p-4 rounded-xl border border-gray-800 flex flex-wrap items-center gap-3" data-fin-avulsas>
          <div className="text-xs text-gray-300 flex-1 min-w-64"><b className="text-white">Fotos sem produto: {avulsas.length}</b> ({mb(soma(avulsas))}). São fotos subidas no gerador sem escolher o produto, ou de produtos que foram apagados do catálogo.</div>
          <button type="button" data-fin-excluir-avulsas disabled={ocupado} onClick={() => { if (confirm(`Excluir as ${avulsas.length} foto(s) sem produto (${mb(soma(avulsas))})? Não dá para desfazer.`)) excluir(avulsas, [], "Fotos sem produto"); }} className={`${botao} bg-red-900/70 hover:bg-red-800 text-red-100`}>Excluir fotos sem produto</button>
        </div>
      )}
    </div>
  );
}
