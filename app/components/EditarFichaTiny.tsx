"use client";
// Ficha técnica do anúncio: escolhe o produto de uma conta do Tiny (GCA ou Best Fit), a IA preenche a ficha a partir da descrição dele e você revisa.
// A ficha fica salva no app (tabelas gca_fichas / best_fichas). O Tiny ainda não tem rota para alterar anúncios por API.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { CAMPOS_FICHA } from "../../lib/fichaTecnica";
import type { ProdutoGca } from "../../lib/tinyGca";
import { CONTAS, LISTA_CONTAS, type ContaTiny } from "../../lib/contasTiny";

const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const dataBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const TIPOS: Record<string, string> = { N: "Normal", P: "Pai", V: "Variação" };
const campo = "bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const botao = "px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

export default function EditarFichaTiny() {
  const [conta, setConta] = useState<ContaTiny>("gca");
  const info = CONTAS[conta];
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [conectado, setConectado] = useState(true);
  const [edBusca, setEdBusca] = useState("");
  const [achados, setAchados] = useState<ProdutoGca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [edProd, setEdProd] = useState<ProdutoGca | null>(null);
  const [edContexto, setEdContexto] = useState("");
  const [edTitulo, setEdTitulo] = useState("");
  const [edCampos, setEdCampos] = useState<Record<string, string>>({});
  const [edExtras, setEdExtras] = useState<string[]>([]);
  const [edNovo, setEdNovo] = useState("");
  const [edPorIa, setEdPorIa] = useState<Set<string>>(new Set());
  const [edOcupado, setEdOcupado] = useState<"" | "lendo" | "ia" | "salvando">("");
  const [edSalvoEm, setEdSalvoEm] = useState<string | null>(null);

  const chamar = useCallback(async (corpo: any) => {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, conta, email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) { const e: any = new Error(j?.erro || `Erro ${r.status}`); e.reconectar = !!j?.reconectar; throw e; }
    return j;
  }, [conta]);

  // trocar de conta zera o que estava aberto e confere se a conta está conectada
  useEffect(() => {
    setEdProd(null); setEdBusca(""); setAchados([]); setEdContexto(""); setEdCampos({}); setEdExtras([]); setEdPorIa(new Set()); setEdSalvoEm(null); setAviso(null);
    let ativo = true;
    chamar({ acao: "status" }).then((s) => { if (ativo) setConectado(!!s?.conectado); }).catch((e) => { if (ativo) { setConectado(false); setAviso({ ok: false, texto: String(e?.message || e) }); } });
    return () => { ativo = false; };
  }, [chamar]);

  // busca por SKU ou nome direto no banco (não carrega o catálogo inteiro)
  useEffect(() => {
    const q = edBusca.trim().replace(/[%,()]/g, " ").trim();
    if (q.length < 2) { setAchados([]); return; }
    let ativo = true; setBuscando(true);
    const t = setTimeout(async () => {
      const { data } = await supabase.from(info.tabelas.produtos).select("id,sku,nome,tipo_variacao,situacao").or(`sku.ilike.%${q}%,nome.ilike.%${q}%`).order("sku").limit(25);
      if (ativo) { setAchados((data || []) as ProdutoGca[]); setBuscando(false); }
    }, 250);
    return () => { ativo = false; clearTimeout(t); };
  }, [edBusca, info]);

  const edTodosCampos = useMemo(() => [...CAMPOS_FICHA, ...edExtras.filter((e) => !(CAMPOS_FICHA as readonly string[]).includes(e))], [edExtras]);

  /** Escolhe o produto: carrega a ficha salva (se houver) e lê no Tiny o texto do produto. */
  async function escolherProduto(p: ProdutoGca) {
    setEdProd(p); setEdContexto(""); setEdTitulo(p.nome); setEdCampos({}); setEdExtras([]); setEdPorIa(new Set()); setEdSalvoEm(null); setAviso(null); setEdOcupado("lendo");
    try {
      const { data: salva } = await supabase.from(info.tabelas.fichas).select("campos,atualizado_em").eq("produto_id", p.id).maybeSingle();
      if (salva) {
        const c = (salva as any).campos || {}; setEdCampos(c); setEdSalvoEm((salva as any).atualizado_em);
        setEdExtras(Object.keys(c).filter((k) => !(CAMPOS_FICHA as readonly string[]).includes(k)));
      }
      const r = await chamar({ acao: "produto_detalhe", id: p.id });
      if (r.limite) throw new Error("O Tiny pediu uma pausa; tente de novo em instantes.");
      setEdContexto(r.contexto || ""); if (r.titulo) setEdTitulo(r.titulo);
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); if (e?.reconectar) setConectado(false); }
    finally { setEdOcupado(""); }
  }

  /** Preencher com IA: só preenche campos que ainda estão vazios (o que você digitou não é trocado). */
  async function preencherComIa() {
    setEdOcupado("ia"); setAviso(null);
    try {
      const r = await chamar({ acao: "ficha_ia", contexto: edContexto, campos: edTodosCampos });
      const novos: Record<string, string> = {}; const marcados = new Set(edPorIa);
      Object.entries(r.campos || {}).forEach(([k, v]) => { if (!String(edCampos[k] || "").trim() && String(v || "").trim()) { novos[k] = String(v); marcados.add(k); } });
      setEdCampos((a) => ({ ...a, ...novos })); setEdPorIa(marcados);
      const faltam = edTodosCampos.filter((k) => !String({ ...edCampos, ...novos }[k] || "").trim()).length;
      setAviso({ ok: true, texto: `A IA preencheu ${Object.keys(novos).length} campo(s); ${faltam} ficaram em branco por não estarem na descrição. Revise antes de usar.` });
    } catch (e: any) { setAviso({ ok: false, texto: String(e?.message || e) }); }
    finally { setEdOcupado(""); }
  }

  async function salvarFicha() {
    if (!edProd) return;
    setEdOcupado("salvando");
    const limpos = Object.fromEntries(Object.entries(edCampos).filter(([, v]) => String(v || "").trim()).map(([k, v]) => [k, String(v).trim()]));
    const { error } = await supabase.from(info.tabelas.fichas).upsert({ produto_id: edProd.id, sku: edProd.sku, campos: limpos, preenchido_ia: edPorIa.size > 0, atualizado_em: new Date().toISOString() }, { onConflict: "produto_id" });
    setEdOcupado("");
    if (error) return setAviso({ ok: false, texto: "Não consegui salvar a ficha: " + error.message });
    setEdSalvoEm(new Date().toISOString()); setAviso({ ok: true, texto: "Ficha salva no app." });
  }

  async function copiarFicha() {
    const txt = edTodosCampos.filter((k) => String(edCampos[k] || "").trim()).map((k) => `${k}: ${edCampos[k].trim()}`).join("\n");
    try { await navigator.clipboard.writeText(txt); setAviso({ ok: true, texto: "Ficha copiada." }); } catch { setAviso({ ok: false, texto: "Não consegui copiar; selecione o texto à mão." }); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold text-slate-400 uppercase">Conta do Tiny</span>
        {LISTA_CONTAS.map((c) => (
          <button key={c} type="button" data-ed-conta={c} onClick={() => setConta(c)} className={`${botao} border ${conta === c ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800"}`}>{CONTAS[c].nome}</button>
        ))}
      </div>
      {aviso && (
        <div data-aviso className={`p-4 rounded-xl border text-sm font-semibold flex items-start justify-between gap-3 ${aviso.ok ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-rose-900/60 bg-rose-950/40 text-rose-300"}`}>
          <span>{aviso.texto}</span><button type="button" onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>
        </div>
      )}

      <div data-painel-editar className="space-y-4">
        <p className="text-[11px] text-slate-500">Escolha o produto, deixe a IA preencher a ficha técnica a partir da descrição dele no Tiny e revise. A ficha fica salva no app. O Tiny ainda não tem rota para alterar anúncios por API; por isso a edição no TikTok em si é feita copiando a ficha para o anúncio.</p>
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3">
          <label className="block text-[10px] font-bold text-slate-400 uppercase">Produto</label>
          <input data-ed-busca value={edBusca} onChange={(e) => setEdBusca(e.target.value)} placeholder="Busque por SKU ou nome (ex.: 22813 ou mochila)" className={campo + " w-full"} />
          {edBusca.trim().length >= 2 && (
            <div data-ed-lista className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/60">
              {achados.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">{buscando ? "Buscando…" : "Nenhum produto encontrado."}</p>}
              {achados.map((p) => (
                <button key={p.id} type="button" data-ed-item={p.sku} onClick={() => { setEdBusca(""); escolherProduto(p); }} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-800 cursor-pointer flex gap-3">
                  <span className="font-mono text-slate-200 shrink-0">{p.sku || "—"}</span><span className="text-slate-400 truncate">{p.nome}</span>
                  {p.tipo_variacao && <span className="ml-auto text-[10px] text-slate-500 shrink-0">{TIPOS[p.tipo_variacao] || p.tipo_variacao}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        {!conectado && <p className="text-[11px] text-amber-300">Conecte a {info.nome} primeiro (página {info.titulo}) para ler a descrição no Tiny.</p>}
        {edProd && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-2">
              <p className="text-xs font-bold text-slate-200">{edTitulo || edProd.nome}</p>
              <p className="text-[10px] text-slate-500">SKU {edProd.sku} · texto lido no Tiny (a IA só usa o que está aqui)</p>
              <pre data-ed-contexto className="whitespace-pre-wrap text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-[28rem] overflow-y-auto font-sans">{edOcupado === "lendo" ? "Lendo o produto no Tiny…" : edContexto || "Sem descrição no Tiny."}</pre>
            </div>
            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button data-ed-ia onClick={preencherComIa} disabled={!!edOcupado || edContexto.length < 20} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>{edOcupado === "ia" ? "Lendo a descrição…" : "✨ Preencher com IA"}</button>
                <button data-ed-salvar onClick={salvarFicha} disabled={!!edOcupado} className={`${botao} bg-emerald-700 text-white hover:bg-emerald-600`}>{edOcupado === "salvando" ? "Salvando…" : "Salvar ficha"}</button>
                <button data-ed-copiar onClick={copiarFicha} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Copiar</button>
                <button onClick={() => { setEdCampos({}); setEdPorIa(new Set()); }} className={`${botao} bg-slate-800 text-slate-400 hover:bg-slate-700`}>Limpar</button>
                {edSalvoEm && <span className="text-[10px] text-slate-500">Salva em {dataBr(edSalvoEm)}</span>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-ed-ficha>
                {edTodosCampos.map((k) => (
                  <div key={k}>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">{k}{edPorIa.has(k) && <span className="ml-1 text-indigo-300 font-normal">· IA</span>}</label>
                    <input data-ed-campo={k} value={edCampos[k] || ""} onChange={(e) => { const v = e.target.value; setEdCampos((a) => ({ ...a, [k]: v })); setEdPorIa((s) => { if (!s.has(k)) return s; const n = new Set(s); n.delete(k); return n; }); }} className={campo + " w-full" + (edPorIa.has(k) ? " border-indigo-700" : "")} />
                  </div>
                ))}
              </div>
              <div className="flex gap-2 items-end pt-1">
                <div className="grow"><label className="block text-[10px] font-bold text-slate-500 mb-1">Acrescentar campo à ficha</label><input data-ed-novo value={edNovo} onChange={(e) => setEdNovo(e.target.value)} placeholder="Ex.: Voltagem" className={campo + " w-full"} /></div>
                <button type="button" data-ed-add onClick={() => { const n = edNovo.trim().slice(0, 60); if (n && !edTodosCampos.some((c) => c.toLowerCase() === n.toLowerCase())) setEdExtras((e) => [...e, n]); setEdNovo(""); }} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Adicionar</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
