"use client";
// Relatórios > Mapa GCA: os produtos cadastrados na conta GCA do Tiny (lidos pela API) e os canais em que cada um está mapeado/anunciado.
// A leitura é feita aos poucos pelo servidor (respeitando o limite de chamadas do Tiny) e fica guardada no Supabase; a tela só mostra o que já foi lido.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { lerMapeamentos, nomeDoCanal, type ProdutoGca } from "../../lib/tinyGca";
import { atualizarTarefa, concluirTarefa, falharTarefa, iniciarTarefa } from "../../lib/tarefasEmAndamento";
import Navbar from "../components/Navbar";

const LIMITE_TELA = 300;
const ESPERA_LIMITE_S = 65;
const SEM_CANAL = "__sem_canal__";
const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const brl = (n: number | null) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const dataBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Mesmo padrão do Mapa de Cadastros: só letras e números, minúsculo. */
const skuNorm = (v: any) => String(v ?? "").trim().replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
const temErro = (p: ProdutoGca) => !!p.mapeamentos && typeof p.mapeamentos === "object" && !Array.isArray(p.mapeamentos) && "erro" in (p.mapeamentos as any);
/** A GCA só tem conta no TikTok: da presença do Mapa de Cadastros (que é de toda a operação) só vale o canal TikTok. */
const CANAL_DA_GCA = /tiktok/i;
const TIPOS: Record<string, string> = { N: "Normal", P: "Pai", V: "Variação" };
const campo = "bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const botao = "px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

export default function MapaGcaPage() {
  const router = useRouter();
  const [produtos, setProdutos] = useState<ProdutoGca[]>([]);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  const [presencaMapa, setPresencaMapa] = useState<Map<string, Set<string>>>(new Map());   // SKU normalizado -> canais com cadastro no Mapa de Cadastros
  const [carregando, setCarregando] = useState(true);
  const [status, setStatus] = useState<{ configurado: boolean; developerId: boolean; conta?: string | null; variavel?: string } | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const cancelar = useRef(false);

  const [busca, setBusca] = useState("");
  const [canal, setCanal] = useState("");
  const [situacao, setSituacao] = useState("");
  const [tipo, setTipo] = useState("");

  const carregar = useCallback(async () => {
    const [prods, cans, mapa] = await Promise.all([
      buscarTudo("gca_produtos", "id,sku,nome,situacao,tipo_variacao,id_pai,preco,preco_custo,unidade,mapeamentos,canais,detalhado_em,atualizado_em"),
      supabase.from("gca_canais").select("id,nome"),
      buscarTudo("mapeamento_canais_skus", "canal, sku", (q) => q.eq("presente", true)).catch(() => [] as any[]),
    ]);
    const pres = new Map<string, Set<string>>();
    for (const l of mapa) { const k = skuNorm(l.sku); if (!k || !CANAL_DA_GCA.test(String(l.canal))) continue; (pres.get(k) || pres.set(k, new Set()).get(k)!).add(String(l.canal)); }
    setPresencaMapa(pres);
    setProdutos(prods as ProdutoGca[]);
    setNomes(new Map(((cans.data || []) as any[]).filter((c) => c.nome).map((c) => [String(c.id), String(c.nome)])));
  }, []);

  const chamar = useCallback(async (corpo: any) => {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, email: emailLogado() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) throw new Error(j?.erro || `Erro ${r.status}`);
    return j;
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("usuario_logado")) { router.push("/login"); return; }
    Promise.all([
      carregar(),
      chamar({ acao: "status" }).then(setStatus).catch(() => setStatus(null)),
    ]).catch((e) => setAviso({ ok: false, texto: "Não consegui carregar os dados: " + (e?.message || e) })).finally(() => setCarregando(false));
  }, [carregar, chamar, router]);

  /** Lê a GCA no Tiny: lista os produtos e depois lê os detalhes (mapeamentos) de quem ainda não foi lido (ou de todos, em "reler tudo"). */
  async function sincronizar(reler: boolean) {
    cancelar.current = false; setSincronizando(true); setAviso(null);
    const tarefa = iniciarTarefa("Lendo a GCA no Tiny", "Listando os produtos…");
    const inicio = new Date().toISOString();
    const esperarLimite = async (rotulo: string) => {
      for (let s = ESPERA_LIMITE_S; s > 0 && !cancelar.current; s--) { atualizarTarefa(tarefa, { detalhe: `${rotulo} — o Tiny pediu uma pausa; retomando em ${s}s` }); await dormir(1000); }
    };
    try {
      let pagina = 1, paginas = 1;
      while (pagina <= paginas && !cancelar.current) {
        const r = await chamar({ acao: "listar", pagina });
        if (r.limite) { await esperarLimite("Listando os produtos"); continue; }
        paginas = r.paginas || paginas;
        atualizarTarefa(tarefa, { detalhe: `Listando os produtos (página ${pagina} de ${paginas})`, feito: pagina - 1, total: paginas });
        pagina++; await dormir(900);
      }
      let lidos = 0, erros = 0, restantes = 1;
      while (restantes > 0 && !cancelar.current) {
        const r = await chamar({ acao: "detalhar", antesDe: reler ? inicio : undefined });
        lidos += r.feitos || 0; erros += r.comErro || 0;
        if (typeof r.restantes === "number") restantes = r.restantes;   // numa pausa pedida pelo Tiny a contagem pode não vir: segue com a anterior
        atualizarTarefa(tarefa, { detalhe: `Lendo os canais de cada produto (${lidos} de ${lidos + restantes} prontas)`, feito: lidos, total: lidos + restantes });
        if (r.limite) { await esperarLimite("Lendo os canais de cada produto"); continue; }
        if (!r.feitos) break;   // nada andou: evita laço infinito
      }
      await carregar();
      if (cancelar.current) { concluirTarefa(tarefa, "Interrompido"); setAviso({ ok: true, texto: `Leitura interrompida. ${lidos} produto(s) lidos; dá para continuar depois de onde parou.` }); }
      else { concluirTarefa(tarefa, "Concluído"); setAviso({ ok: erros === 0, texto: `Leitura concluída: ${lidos} produto(s) lidos${erros ? `; ${erros} o Tiny não conseguiu detalhar` : ""}.` }); }
    } catch (e: any) {
      falharTarefa(tarefa, String(e?.message || e)); setAviso({ ok: false, texto: String(e?.message || e) }); await carregar().catch(() => {});
    } finally { setSincronizando(false); }
  }

  async function salvarNome(chave: string, nome: string) {
    const limpo = nome.trim();
    if ((nomes.get(chave) || "") === limpo) return;
    const { error } = await supabase.from("gca_canais").upsert({ id: chave, nome: limpo, atualizado_em: new Date().toISOString() }, { onConflict: "id" });
    if (error) return setAviso({ ok: false, texto: "Não consegui salvar o nome: " + error.message });
    setNomes((m) => { const n = new Map(m); if (limpo) n.set(chave, limpo); else n.delete(chave); return n; });
  }

  const detalhados = useMemo(() => produtos.filter((p) => p.detalhado_em), [produtos]);
  const comErro = useMemo(() => detalhados.filter(temErro).length, [detalhados]);
  const amostra = useMemo(() => detalhados.find((p) => p.canais?.length)?.mapeamentos ?? detalhados.find((p) => p.mapeamentos && !temErro(p))?.mapeamentos ?? null, [detalhados]);
  const ultimaLeitura = useMemo(() => detalhados.reduce((m, p) => (p.detalhado_em! > m ? p.detalhado_em! : m), ""), [detalhados]);
  const pendentes = produtos.length - detalhados.length;

  /** Canais de cada produto: os que o Tiny devolveu (API); se não veio nenhum, a presença no Mapa de Cadastros (o pai herda os canais das variações cujo SKU começa pelo dele). */
  const efetivos = useMemo(() => {
    const m = new Map<string, { chaves: string[]; origem: "api" | "mapa" | "nenhum" }>();
    const variacoes = produtos.filter((p) => p.tipo_variacao === "V").map((p) => ({ k: skuNorm(p.sku) }));
    for (const p of produtos) {
      if ((p.canais || []).length) { m.set(p.id, { chaves: p.canais, origem: "api" }); continue; }
      const k = skuNorm(p.sku); const set = new Set<string>(presencaMapa.get(k) || []);
      if (p.tipo_variacao === "P" && k) for (const v of variacoes) if (v.k.startsWith(k)) presencaMapa.get(v.k)?.forEach((c) => set.add(c));
      m.set(p.id, set.size ? { chaves: Array.from(set).sort(), origem: "mapa" } : { chaves: [], origem: "nenhum" });
    }
    return m;
  }, [produtos, presencaMapa]);
  const chavesDe = useCallback((p: ProdutoGca) => efetivos.get(p.id)?.chaves ?? [], [efetivos]);
  const comCanal = useMemo(() => produtos.filter((p) => chavesDe(p).length).length, [produtos, chavesDe]);
  const comCanalApi = useMemo(() => detalhados.filter((p) => p.canais?.length).length, [detalhados]);
  const usandoMapa = useMemo(() => produtos.some((p) => efetivos.get(p.id)?.origem === "mapa"), [produtos, efetivos]);

  const contagemCanais = useMemo(() => {
    const m = new Map<string, number>();
    produtos.forEach((p) => chavesDe(p).forEach((c) => m.set(c, (m.get(c) || 0) + 1)));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [produtos, chavesDe]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => {
      if (q && !(p.sku.toLowerCase().includes(q) || p.nome.toLowerCase().includes(q))) return false;
      if (situacao && (p.situacao || "") !== situacao) return false;
      if (tipo && (p.tipo_variacao || "") !== tipo) return false;
      if (canal === SEM_CANAL) return !temErro(p) && !chavesDe(p).length;
      if (canal && !chavesDe(p).includes(canal)) return false;
      return true;
    });
  }, [produtos, busca, canal, situacao, tipo, chavesDe]);

  const cartao = "bg-slate-900/90 p-4 rounded-2xl border border-slate-800";

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Mapa GCA</h1>
            <p className="text-sm font-medium text-slate-400">Produtos cadastrados na conta GCA do Tiny e os canais em que cada um está mapeado</p>
          </div>
          <Navbar />
        </div>

        {status && !status.configurado && (
          <div data-aviso-token className="p-4 rounded-xl border border-amber-900/60 bg-amber-950/40 text-amber-300 text-sm font-semibold space-y-1">
            <p>A conta GCA ainda não está ligada ao app.</p>
            <p className="text-xs font-medium opacity-90">Cadastre o token de API da conta GCA, direto na Vercel, na variável <code className="text-white">TINY_API_TOKEN_GCA</code> (ou <code className="text-white">TINY_API_TOKEN</code>) em Settings → Environment Variables, e faça um novo deploy. O token não deve ser colado no chat nem guardado no app.</p>
          </div>
        )}
        {status?.configurado && (
          <p data-conta className="text-[11px] text-slate-500">
            Conta lida no Tiny: <strong className="text-slate-300">{status.conta || "não consegui confirmar o nome da conta"}</strong>
            {status.variavel === "TINY_API_TOKEN" && <> (token da variável <code className="text-slate-400">TINY_API_TOKEN</code>)</>}
          </p>
        )}
        {status?.configurado && !status.developerId && (
          <div data-aviso-developer className="p-3 rounded-xl border border-slate-800 bg-slate-900/60 text-slate-400 text-xs">
            Os canais de cada produto (“mapeamentos”) só são devolvidos pelo Tiny quando a chamada leva um Developer-Id válido (variável <code className="text-slate-200">TINY_DEVELOPER_ID</code>, opcional). Sem ele, a lista de produtos funciona, mas a coluna de canais pode ficar vazia.
          </div>
        )}

        {aviso && (
          <div data-aviso className={`p-4 rounded-xl border text-sm font-semibold flex items-start justify-between gap-3 ${aviso.ok ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-rose-900/60 bg-rose-950/40 text-rose-300"}`}>
            <span>{aviso.texto}</span>
            <button type="button" onClick={() => setAviso(null)} className="text-xs opacity-70 hover:opacity-100 cursor-pointer">✕</button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 bg-slate-900 p-3 rounded-2xl border border-slate-800">
          <button data-atualizar onClick={() => sincronizar(false)} disabled={sincronizando || !status?.configurado} className={`${botao} bg-indigo-600 text-white hover:bg-indigo-500`}>
            {sincronizando ? "Lendo a GCA…" : produtos.length ? "🔄 Buscar novos produtos" : "🔄 Ler a GCA no Tiny"}
          </button>
          <button data-reler onClick={() => sincronizar(true)} disabled={sincronizando || !status?.configurado || !produtos.length} className={`${botao} bg-slate-800 text-slate-200 hover:bg-slate-700`} title="Lê de novo os canais de todos os produtos (demora mais)">Reler os canais de todos</button>
          {sincronizando && <button onClick={() => { cancelar.current = true; }} className={`${botao} bg-rose-900/60 text-rose-200 hover:bg-rose-800`}>Parar</button>}
          <span className="text-[11px] text-slate-500">{ultimaLeitura ? `Última leitura de canais: ${dataBr(ultimaLeitura)}` : "Nada lido ainda"}{pendentes > 0 && produtos.length ? ` · ${pendentes} produto(s) sem os canais lidos` : ""}</span>
        </div>

        {carregando ? <p className="text-sm text-slate-400">Carregando…</p> : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-resumo>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Produtos na GCA</p><p className="text-2xl font-black text-white">{produtos.length.toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Com canal mapeado</p><p className="text-2xl font-black text-emerald-400">{comCanal.toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Sem nenhum canal</p><p className="text-2xl font-black text-amber-400">{(produtos.length - comCanal - comErro).toLocaleString("pt-BR")}</p></div>
              <div className={cartao}><p className="text-[10px] font-bold text-slate-400 uppercase">Canais encontrados</p><p className="text-2xl font-black text-white">{contagemCanais.length}</p></div>
            </div>

            {detalhados.length > 0 && comCanalApi === 0 && (
              <div data-aviso-sem-canais className="p-4 rounded-xl border border-amber-900/60 bg-amber-950/40 text-amber-300 text-xs space-y-1">
                <p className="font-bold text-sm">O Tiny não devolveu os canais de nenhum produto pela API.</p>
                <p>O Tiny só envia os “mapeamentos” quando a chamada leva um Developer-Id válido (<code className="text-white">TINY_DEVELOPER_ID</code>).{usandoMapa ? " Enquanto isso, a coluna Canais mostra os SKUs que estão cadastrados no TikTok no Mapa de Cadastros (etiquetas verdes), já que a GCA só vende lá." : ""}</p>
              </div>
            )}
            {comErro > 0 && <p className="text-xs text-rose-300">{comErro} produto(s) o Tiny não conseguiu detalhar (por exemplo, produto excluído); eles ficam sem canais.</p>}

            {contagemCanais.length > 0 && (
              <div className="flex flex-wrap gap-2" data-canais>
                {contagemCanais.map(([c, n]) => (
                  <button key={c} onClick={() => setCanal(canal === c ? "" : c)} className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${canal === c ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500"}`}>
                    {nomeDoCanal(c, nomes)} <span className="opacity-70">· {n}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-3 items-end bg-slate-900/90 p-4 rounded-2xl border border-slate-800">
              <div className="grow min-w-[220px]"><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Buscar por SKU ou nome</label>
                <input data-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: 12345 ou lancheira" className={campo + " w-full"} /></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Canal</label>
                <select data-filtro-canal value={canal} onChange={(e) => setCanal(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todos</option>
                  <option value={SEM_CANAL}>Sem nenhum canal</option>
                  {contagemCanais.map(([c]) => <option key={c} value={c}>{nomeDoCanal(c, nomes)}</option>)}
                </select></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Situação</label>
                <select value={situacao} onChange={(e) => setSituacao(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todas</option><option value="A">Ativo</option><option value="I">Inativo</option>
                </select></div>
              <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Tipo</label>
                <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo + " cursor-pointer"}>
                  <option value="">Todos</option><option value="N">Normal</option><option value="P">Pai</option><option value="V">Variação</option>
                </select></div>
              <p className="text-[11px] text-slate-500 pb-2">{filtrados.length.toLocaleString("pt-BR")} produto(s)</p>
            </div>

            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 overflow-x-auto">
              <table className="w-full text-xs" data-tabela>
                <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-800">
                  <th className="p-3">SKU</th><th className="p-3">Produto</th><th className="p-3">Tipo</th><th className="p-3">Situação</th><th className="p-3 text-right">Preço</th><th className="p-3">Canais</th>
                </tr></thead>
                <tbody>
                  {filtrados.slice(0, LIMITE_TELA).map((p) => {
                    const mapas = lerMapeamentos(p.mapeamentos);
                    return (
                      <tr key={p.id} data-linha={p.sku} className="border-b border-slate-800/60 align-top">
                        <td className="p-3 font-mono text-slate-200 whitespace-nowrap">{p.sku || "—"}</td>
                        <td className="p-3 text-slate-300 min-w-[260px]">{p.nome}</td>
                        <td className="p-3 text-slate-400">{p.tipo_variacao ? TIPOS[p.tipo_variacao] || p.tipo_variacao : "—"}</td>
                        <td className="p-3">{p.situacao === "A" ? <span className="text-emerald-400">Ativo</span> : p.situacao === "I" ? <span className="text-slate-500">Inativo</span> : <span className="text-slate-600">—</span>}</td>
                        <td className="p-3 text-right text-slate-300 whitespace-nowrap">{brl(p.preco)}</td>
                        <td className="p-3">
                          {(() => {
                            const ef = efetivos.get(p.id);
                            if (ef && ef.chaves.length) {
                              const daApi = ef.origem === "api";
                              return <div className="flex flex-wrap gap-1">{ef.chaves.map((c) => {
                                const sku = daApi ? mapas.find((m) => m.chave === c)?.skuAnuncio : undefined;
                                return <span key={c} title={daApi ? (sku ? `SKU no canal: ${sku}` : undefined) : "Cadastrado no TikTok, segundo o Mapa de Cadastros"} className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${daApi ? "bg-indigo-950/60 border-indigo-900/60 text-indigo-200" : "bg-emerald-950/50 border-emerald-900/60 text-emerald-200"}`}>{nomeDoCanal(c, nomes)}</span>;
                              })}</div>;
                            }
                            return temErro(p) ? <span className="text-rose-400/80" title={String((p.mapeamentos as any).erro)}>erro no Tiny</span> : <span className="text-amber-400/80">nenhum</span>;
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                  {filtrados.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-500">{produtos.length ? "Nenhum produto com esses filtros." : "Nenhum produto lido ainda. Use “Ler a GCA no Tiny”."}</td></tr>}
                </tbody>
              </table>
              {filtrados.length > LIMITE_TELA && <p className="p-3 text-[11px] text-slate-500">Mostrando os {LIMITE_TELA} primeiros; use a busca e os filtros para chegar nos demais.</p>}
            </div>

            {contagemCanais.some(([c]) => /^\d+$/.test(c)) && (
              <details className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4" data-nomes-canais>
                <summary className="text-xs font-bold text-slate-300 cursor-pointer">Nomes dos canais</summary>
                <p className="text-[11px] text-slate-500 mt-2 mb-3">O Tiny identifica cada canal por um código. Escreva aqui o nome que você usa (ex.: “Mercado Livre GCA”); ele vale para todos.</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {contagemCanais.filter(([c]) => /^\d+$/.test(c)).map(([c]) => (
                    <div key={c}><label className="block text-[10px] font-bold text-slate-500 mb-1">Código {c}</label>
                      <input defaultValue={nomes.get(c) || ""} placeholder={nomeDoCanal(c, new Map())} onBlur={(e) => salvarNome(c, e.target.value)} className={campo + " w-full"} /></div>
                  ))}
                </div>
              </details>
            )}

            {amostra !== null && (
              <details className="bg-slate-900/60 rounded-2xl border border-slate-800 p-4">
                <summary className="text-xs font-bold text-slate-400 cursor-pointer">Conferência: exemplo do que o Tiny devolveu em “mapeamentos”</summary>
                <pre className="mt-3 text-[10px] text-slate-400 whitespace-pre-wrap break-all max-h-64 overflow-auto">{JSON.stringify(amostra, null, 2).slice(0, 2500)}</pre>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
