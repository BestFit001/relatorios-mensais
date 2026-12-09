"use client";
// Sub-aba "Subir ao Tiny (API)": pega um produto do catálogo (Padronização IA), junta as fotos do gerador e cria o produto no Tiny pela API.
// As fotos vêm do banco de imagens (guardadas pelo gerador, por produto, no armazenamento público do app); o Tiny baixa de lá pelo link.
// Depois do envio o produto vai para a sub-aba Finalizados, onde as fotos podem ser excluídas.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import { adotarFotos, listarFotosDoProduto, type FotoBanco } from "../../lib/bancoImagens";
import { FORM_TINY_VAZIO, MAX_FOTOS_TINY, formDoProduto, montarProdutoTiny, validarFormTiny, type FormTiny, type VariacaoTiny } from "../../lib/tinyProduto";

type CampoTexto = Exclude<keyof FormTiny, "variacoes">;

type Props = {
  supabase: any; produtos: { id: string; titulo: string; marca: string; sku: string | null; enviado_tiny_em?: string | null }[];
  versaoFotos: number;      // sobe quando o gerador guarda ou apaga uma foto
  salvandoFotos: number;    // fotos ainda sendo guardadas pelo gerador
  onEnviado?: () => void;   // avisa a tela única que o produto foi para Finalizados
};

const campo = "bg-[#0d0f18] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white w-full";
const botao = "px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const rotulo = "block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1";

const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };

export default function SubirProduto({ supabase, produtos, versaoFotos, salvandoFotos, onEnviado }: Props) {
  const [busca, setBusca] = useState("");
  const [produtoId, setProdutoId] = useState("");
  const [form, setForm] = useState<FormTiny>(FORM_TINY_VAZIO);
  const [escolhidas, setEscolhidas] = useState<Set<string>>(new Set());
  const [configurado, setConfigurado] = useState<boolean | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [ocupado, setOcupado] = useState("");
  useTarefaDoEstado(ocupado, "Subir ao Tiny");   // aparece no painel de andamento do canto da tela
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [previa, setPrevia] = useState("");

  // fotos guardadas no banco de imagens: as do produto escolhido e as avulsas (subidas antes de escolher o produto)
  const [itens, setItens] = useState<FotoBanco[]>([]);
  const conhecidas = useRef(new Set<string>());
  useEffect(() => {
    if (!produtoId || salvandoFotos > 0) return;
    let vivo = true;
    listarFotosDoProduto(supabase, produtoId, true).then((todas) => {
      const l = todas.filter((x) => !x.variacao_sku);   // as fotos de cada variação só entram pelo envio de imagens do gerador
      if (!vivo) return;
      setItens(l);
      // as imagens geradas novas entram marcadas; as originais, não (a pessoa marca o que quiser)
      const novas = l.filter((x) => !conhecidas.current.has(x.id) && x.origem === "gerada").map((x) => x.id);   // fora do setState: ele roda duas vezes em modo estrito
      l.forEach((x) => conhecidas.current.add(x.id));
      setEscolhidas((atual) => new Set([...[...atual].filter((id) => l.some((x) => x.id === id)), ...novas]));
    }).catch((e) => setMsg({ ok: false, texto: "Não consegui ler as fotos do banco de imagens: " + (e?.message || e) }));
    return () => { vivo = false; };
  }, [produtoId, versaoFotos, salvandoFotos, supabase]);

  useEffect(() => {
    fetch("/api/tiny/produto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "status", email: emailLogado() }) })
      .then((r) => r.json()).then((j) => setConfigurado(j?.configurado ?? null)).catch(() => setConfigurado(null));
  }, []);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => !p.enviado_tiny_em).filter((p) => !q || `${p.titulo} ${p.marca} ${p.sku || ""}`.toLowerCase().includes(q)).slice(0, 200);
  }, [produtos, busca]);

  async function escolherProduto(id: string) {
    setProdutoId(id); setMsg(null); setPrevia(""); setConfirmo(false); setItens([]); setEscolhidas(new Set()); conhecidas.current = new Set();
    if (!id) { setForm(FORM_TINY_VAZIO); return; }
    const { data, error } = await supabase.from("padroes_anuncios").select("*").eq("id", id).limit(1);
    if (error || !data?.[0]) { setMsg({ ok: false, texto: "Não consegui ler o produto: " + (error?.message || "não encontrado") }); return; }
    setForm(formDoProduto(data[0]));
  }
  const mudar = (k: CampoTexto, v: string) => { setForm((f) => ({ ...f, [k]: v })); setPrevia(""); setConfirmo(false); };
  const mudarVariacao = (i: number, k: "preco" | "gtin", v: string) => { setForm((f) => ({ ...f, variacoes: f.variacoes.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })); setPrevia(""); setConfirmo(false); };
  const temVariacoes = form.variacoes.length > 0;
  const rotuloGrade = (v: VariacaoTiny) => Object.entries(v.grade).map(([k, x]) => `${k}: ${x}`).join(" · ");
  const marcadas = itens.filter((i) => escolhidas.has(i.id));
  const problemas = validarFormTiny(form, marcadas.map((i) => i.url));

  async function chamar(corpo: any) {
    const r = await fetch("/api/tiny/produto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...corpo, email: emailLogado() }) });
    return { status: r.status, j: await r.json().catch(() => ({})) };
  }
  const mostrarPrevia = () => setPrevia(JSON.stringify({ produtos: [{ produto: montarProdutoTiny(form, marcadas.map((_, i) => `(foto ${i + 1}: o link público é gerado ao enviar)`)) }] }, null, 2));

  async function conferir() {
    setOcupado("Conferindo no Tiny…"); setMsg(null);
    try {
      const { status, j } = await chamar({ acao: "verificar", form, imagens: [] });
      if (status === 422 && !j.existe) { setMsg({ ok: false, texto: j.erro }); }
      else if (!j.configurado && j.configurado !== undefined) setMsg({ ok: false, texto: j.erro || "Token do Tiny não configurado." });
      else if (j.erro && status !== 200) setMsg({ ok: false, texto: j.erro });
      else if (j.existe) { const l: any[] = j.existentes || [j.existente]; setMsg({ ok: false, texto: `${l.length === 1 ? "O SKU" : "Os SKUs"} ${l.map((x) => x?.sku || form.sku).join(", ")} já ${l.length === 1 ? "existe" : "existem"} no Tiny (${l[0]?.nome}). Nada será criado.` }); }
      else setMsg({ ok: true, texto: temVariacoes ? `O SKU pai ${form.sku} e as ${form.variacoes.length} variações estão livres no Tiny.` : `O SKU ${form.sku} está livre no Tiny.` });
    } catch (e: any) { setMsg({ ok: false, texto: String(e?.message || e) }); }
    setOcupado("");
  }

  async function enviar() {
    setOcupado("Criando o produto no Tiny…"); setMsg(null);
    try {
      const urls = marcadas.map((m) => m.url);   // já estão no armazenamento público do app: o Tiny baixa de lá
      const { j } = await chamar({ acao: "enviar", confirmar: true, form, imagens: urls });
      if (j.ok) {
        // o produto vai para Finalizados; as fotos avulsas usadas passam a ser dele
        try {
          await adotarFotos(supabase, marcadas.filter((m) => !m.produto_id).map((m) => m.id), produtoId);
          const { error } = await supabase.from("padroes_anuncios").update({ enviado_tiny_em: new Date().toISOString(), tiny_id: j.id ? String(j.id) : null, fotos_excluidas_em: null }).eq("id", produtoId);
          if (error) throw new Error(error.message);
          setMsg({ ok: true, texto: `Produto ${j.sku} criado no Tiny${j.id ? " (id " + j.id + ")" : ""}${j.variacoes ? `, com ${j.variacoes} variação(ões)` : ""} e ${urls.length} foto(s). Ele foi para a sub-aba Finalizados.` });
          setProdutoId(""); setForm(FORM_TINY_VAZIO); setItens([]); setConfirmo(false); onEnviado?.();
        } catch (e: any) {
          setMsg({ ok: true, texto: `Produto ${j.sku} criado no Tiny, mas não consegui marcá-lo como finalizado (${e?.message || e}). Ele continua nesta lista: não envie de novo, o SKU já existe no Tiny.` });
        }
      } else setMsg({ ok: false, texto: j.erro || "Não consegui criar o produto." });
    } catch (e: any) { setMsg({ ok: false, texto: String(e?.message || e) }); }
    setOcupado("");
  }

  const campoInput = ({ k, titulo, placeholder }: { k: CampoTexto; titulo: string; placeholder?: string }) => (   // função (não componente): um componente criado aqui perderia o foco a cada letra
    <div key={k}>
      <label className={rotulo}>{titulo}</label>
      <input data-st-campo={k} value={form[k]} onChange={(e) => mudar(k, e.target.value)} placeholder={placeholder} className={campo} />
    </div>
  );

  return (
    <div className="bg-[#131625] p-6 rounded-xl border border-gray-800 space-y-5" data-gi-subir>
      <div>
        <h2 className="text-lg font-semibold text-purple-400">Subir produto ao Tiny</h2>
        <p className="text-xs text-gray-400 mt-1 max-w-3xl">
          Escolha um produto do catálogo: o SKU do pai e as variações (SKU completo, cor, tamanho) entram sozinhos, como na planilha do Tiny. Confira os dados e marque as fotos.
          As fotos geradas na sub-aba Imagens aparecem aqui já marcadas. O produto é criado ativo; se algum SKU já existir no Tiny, nada é criado.
        </p>
        <p data-st-status className={`text-xs mt-2 ${configurado === false ? "text-red-300" : "text-gray-500"}`}>
          {configurado === null ? "Verificando a conexão com o Tiny…" : configurado ? "Conexão com o Tiny configurada." : "O token do Tiny ainda não está configurado no servidor (variável TINY_API_TOKEN na Vercel). Dá para preencher e ver a prévia, mas não enviar."}
        </p>
      </div>

      {msg && <p data-st-msg className={`text-sm rounded-lg p-3 border ${msg.ok ? "text-emerald-300 border-emerald-800 bg-emerald-950/30" : "text-red-300 border-red-900 bg-red-950/30"}`}>{msg.texto}</p>}

      <div className="grid md:grid-cols-2 gap-3">
        <div><label className={rotulo}>Buscar produto</label><input data-st-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Título, marca ou SKU" className={campo} /></div>
        <div><label className={rotulo}>Produtos a enviar ({filtrados.length})</label>
          <select data-st-produto value={produtoId} onChange={(e) => escolherProduto(e.target.value)} className={campo}>
            <option value="">Escolha…</option>
            {filtrados.map((p) => <option key={p.id} value={p.id}>{p.titulo} · {p.marca}{p.sku ? ` · ${p.sku}` : ""}</option>)}
          </select>
        </div>
      </div>

      {produtoId && (
        <>
          <div className="grid md:grid-cols-2 gap-3">
            {temVariacoes
              ? <div data-st-sku-pai><label className={rotulo}>SKU do pai (automático)</label><div className={`${campo} font-mono`}>{form.sku}</div></div>
              : campoInput({ k: "sku", titulo: "Código (SKU) *", placeholder: "Ex.: 22700" })}
            {campoInput({ k: "nome", titulo: "Nome *" })}
            {campoInput({ k: "preco", titulo: "Preço de venda (R$) *", placeholder: "49,90" })}
            {campoInput({ k: "precoPromocional", titulo: "Preço promocional (R$)" })}
            {campoInput({ k: "precoCusto", titulo: "Preço de custo (R$)" })}
            {campoInput({ k: "ncm", titulo: "NCM *", placeholder: "8 dígitos" })}
            {campoInput({ k: "origem", titulo: "Origem (0 a 8)" })}
            {campoInput({ k: "gtin", titulo: "GTIN/EAN" })}
            {campoInput({ k: "cest", titulo: "CEST" })}
            {campoInput({ k: "unidade", titulo: "Unidade" })}
            {campoInput({ k: "marca", titulo: "Marca" })}
            {campoInput({ k: "categoria", titulo: "Categoria" })}
            {campoInput({ k: "peso", titulo: "Peso (kg)" })}
            {campoInput({ k: "garantia", titulo: "Garantia" })}
            {campoInput({ k: "altura", titulo: "Altura embalagem (cm)" })}
            {campoInput({ k: "largura", titulo: "Largura embalagem (cm)" })}
            {campoInput({ k: "comprimento", titulo: "Comprimento embalagem (cm)" })}
            <div className="md:col-span-2"><label className={rotulo}>Descrição complementar</label>
              <textarea data-st-campo="descricaoComplementar" value={form.descricaoComplementar} onChange={(e) => mudar("descricaoComplementar", e.target.value)} rows={4} className={campo} /></div>
          </div>

          {temVariacoes ? (
            <div data-st-variacoes>
              <p className={rotulo}>Variações ({form.variacoes.length}): o SKU completo de cada filho vem do cadastro</p>
              <div className="overflow-x-auto rounded-lg border border-gray-800">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#1b1f38] text-gray-400"><tr><th className="p-2">SKU</th><th className="p-2">Variação</th><th className="p-2">Preço (R$)</th><th className="p-2">GTIN/EAN</th></tr></thead>
                  <tbody className="divide-y divide-gray-800">
                    {form.variacoes.map((v, i) => (
                      <tr key={v.sku + i} data-st-variacao={v.sku}>
                        <td className="p-2 font-mono text-white whitespace-nowrap">{v.sku}</td>
                        <td className="p-2 text-gray-300">{rotuloGrade(v)}</td>
                        <td className="p-2"><input data-st-var-preco={v.sku} value={v.preco} onChange={(e) => mudarVariacao(i, "preco", e.target.value)} placeholder={form.preco} className={`${campo} !py-1 !px-2 w-28`} /></td>
                        <td className="p-2"><input data-st-var-gtin={v.sku} value={v.gtin} onChange={(e) => mudarVariacao(i, "gtin", e.target.value)} className={`${campo} !py-1 !px-2 w-40`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p data-st-sem-variacoes className="text-xs text-amber-300">Este produto não tem as variações guardadas (veio sem o cadastro completo do Tiny). Ele sobe como produto simples com o SKU acima. Para subir pai e variações, gere a planilha do Tiny em Novos Cadastros e escolha o produto de novo.</p>
          )}

          <div>
            <p className={rotulo}>Fotos do banco de imagens ({marcadas.length} de até {MAX_FOTOS_TINY}){salvandoFotos > 0 ? ` · guardando ${salvandoFotos}…` : ""}</p>
            {itens.length === 0 ? <p className="text-xs text-gray-500" data-st-sem-fotos>Nenhuma foto guardada para este produto: gere as imagens (ou envie fotos) na sub-aba Imagens, escolhendo este produto. Dá para subir o produto sem fotos.</p> : (
              <div className="flex flex-wrap gap-3">
                {itens.map((i) => {
                  const on = escolhidas.has(i.id);
                  return (
                    <label key={i.id} data-st-foto={i.id} className={`w-28 cursor-pointer rounded-lg border p-1.5 text-[10px] ${on ? "border-purple-500 bg-purple-950/30" : "border-gray-700"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={i.url} alt={i.nome} className="w-full h-24 object-cover rounded" />
                      <span className="flex items-center gap-1 mt-1 text-gray-300"><input type="checkbox" checked={on} onChange={() => { const n = new Set(escolhidas); on ? n.delete(i.id) : n.add(i.id); setEscolhidas(n); setPrevia(""); }} />{i.origem === "gerada" ? "Gerada" : "Original"}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {problemas.length > 0 && <ul data-st-problemas className="text-xs text-amber-300 list-disc pl-5">{problemas.map((p) => <li key={p}>{p}</li>)}</ul>}
          {ocupado && <p data-st-ocupado className="text-sm text-purple-200">{ocupado}</p>}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-800">
            <button type="button" data-st-previa disabled={!!ocupado || problemas.length > 0} onClick={mostrarPrevia} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>Ver prévia do envio</button>
            <button type="button" data-st-conferir disabled={!!ocupado || !form.sku.trim() || !configurado} onClick={conferir} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>Conferir SKU no Tiny</button>
            <label className="flex items-center gap-2 text-xs text-gray-300 ml-auto cursor-pointer"><input type="checkbox" data-st-confirmo checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />Confirmo: criar este produto no Tiny de verdade</label>
            <button type="button" data-st-enviar disabled={!!ocupado || problemas.length > 0 || !confirmo || !configurado} onClick={enviar} className={`${botao} bg-purple-600 hover:bg-purple-500 text-white`}>Subir ao Tiny</button>
          </div>
          {previa && <pre data-st-previa-json className="text-[11px] text-gray-300 bg-[#0d0f18] border border-gray-800 rounded-lg p-3 overflow-x-auto max-h-80">{previa}</pre>}
        </>
      )}
    </div>
  );
}
