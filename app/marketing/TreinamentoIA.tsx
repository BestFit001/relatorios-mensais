"use client";
// Redes Sociais > Treinamento IA: a gestão escreve os padrões da marca (imagens, legendas, hashtags, tom, proibições) e o time envia
// posts, imagens, legendas e hashtags aprovados (ou a evitar). O robô de Marketing, a legenda e a imagem do IA Posts leem tudo isso em cada pedido.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { reduzir } from "../../lib/imagemNavegador";
import ListaPaginada from "../components/ListaPaginada";
import { CAMPOS_PADRAO, MAX_ITENS, MAX_PADRAO, NOME_TIPO, TIPOS_ITEM, limparHashtags, type ItemTreino, type Padroes, type Parecer, type ResumoTreino, type TipoItem } from "../../lib/mktTreino";

type ItemVisto = ItemTreino & { url: string };
const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none";
const rotulo = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
const quando = (iso: string) => { try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }); } catch { return ""; } };

async function chamar(url: string, corpo?: any): Promise<any> {
  const r = await fetch(url, corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.erro || `erro ${r.status}`));
  return j;
}

const DICA_TEXTO: Record<TipoItem, string> = {
  imagem: "Descreva o que tornou esta imagem boa (opcional; a IA também lê a imagem).",
  post: "Cole a legenda do post (com as hashtags, se quiser).",
  legenda: "Cole a legenda aprovada.",
  hashtags: "Cole o grupo de hashtags aprovado.",
  outro: "Escreva o exemplo ou a regra que quer ensinar.",
};

export default function TreinamentoIA({ emailUsuario }: { emailUsuario: string }) {
  const [carregando, setCarregando] = useState(true);
  const [erroGeral, setErroGeral] = useState("");
  const [padroes, setPadroes] = useState<Padroes | null>(null);
  const [rascunho, setRascunho] = useState<Padroes | null>(null);
  const [itens, setItens] = useState<ItemVisto[]>([]);
  const [resumo, setResumo] = useState<ResumoTreino | null>(null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro" | "info"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState("");
  // formulário de novo exemplo
  const [tipo, setTipo] = useState<TipoItem>("imagem");
  const [parecer, setParecer] = useState<Parecer>("aprovado");
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [formato, setFormato] = useState("");
  const [nota, setNota] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [chaveArquivos, setChaveArquivos] = useState(0);
  // biblioteca
  const [filtroTipo, setFiltroTipo] = useState<"todos" | TipoItem>("todos");
  const [filtroParecer, setFiltroParecer] = useState<"todos" | Parecer>("todos");
  const [excluindo, setExcluindo] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true); setErroGeral("");
    try {
      const j = await chamar(`/api/mkt-treino?email=${encodeURIComponent(emailUsuario)}`);
      setPadroes(j.padroes); setRascunho(j.padroes); setItens(j.itens || []); setResumo(j.resumo || null);
    } catch (e: any) { setErroGeral(String(e?.message || e)); }
    setCarregando(false);
  }
  useEffect(() => { if (emailUsuario) carregar(); else setCarregando(false); }, [emailUsuario]);

  const alterado = useMemo(() => !!padroes && !!rascunho && CAMPOS_PADRAO.some((c) => padroes[c.id] !== rascunho[c.id]), [padroes, rascunho]);

  async function salvarPadroes() {
    if (!rascunho) return;
    setMsg(null); setOcupado("Salvando os padrões…");
    try {
      const j = await chamar("/api/mkt-treino", { email: emailUsuario, acao: "padroes", padroes: rascunho });
      setPadroes(j.padroes); setRascunho(j.padroes);
      setMsg({ tipo: "ok", texto: "Padrões salvos. A IA já usa nos próximos pedidos." });
    } catch (e: any) { setMsg({ tipo: "erro", texto: String(e?.message || e) }); }
    setOcupado("");
  }

  async function enviarExemplo() {
    setMsg(null);
    const textoLimpo = texto.trim();
    // no tipo Hashtags o próprio texto é a lista: as tags saem dele; nos outros tipos vale o campo de hashtags separadas
    const tags = tipo === "hashtags" ? limparHashtags(textoLimpo.match(/#?[\p{L}\p{N}_]+/gu) || []) : limparHashtags(hashtags);
    if (!arquivos.length && !textoLimpo && !tags.length) { setMsg({ tipo: "erro", texto: tipo === "imagem" ? "Escolha pelo menos uma imagem." : "Escreva o texto do exemplo." }); return; }
    if (arquivos.length && tipo !== "imagem" && tipo !== "post" && tipo !== "outro") { setMsg({ tipo: "erro", texto: "Imagens só valem para os tipos Imagem, Post completo ou Outro." }); return; }
    if (parecer === "evitar" && !nota.trim()) { setMsg({ tipo: "erro", texto: "Explique em “Por quê?” o que a IA deve evitar." }); return; }
    const lote: (File | null)[] = arquivos.length ? arquivos : [null];
    let feitos = 0, semEstilo = 0; const falhas: string[] = [];
    for (let i = 0; i < lote.length; i++) {
      const arq = lote[i];
      setOcupado(arq ? `Enviando ${i + 1} de ${lote.length}… (a IA lê o estilo de cada imagem)` : "Guardando o exemplo…");
      try {
        let caminho = "";
        if (arq) {
          if (!/^image\/(jpeg|png|webp)$/.test(arq.type)) throw new Error(`${arq.name}: use JPG, PNG ou WebP`);
          const img = await reduzir(arq, 1600, 2_000_000, arq.name);
          const blob = await (await fetch(`data:image/jpeg;base64,${img.base64}`)).blob();
          caminho = `treino/ex_${Date.now()}_${Math.random().toString(36).substring(2)}.jpg`;
          const { error } = await supabase.storage.from("anexos").upload(caminho, blob, { upsert: true, contentType: "image/jpeg" });
          if (error) throw error;
        }
        const j = await chamar("/api/mkt-treino", { email: emailUsuario, acao: "adicionar", item: { tipo, parecer, titulo, texto: textoLimpo, hashtags: tags, formato, nota, caminho } });
        setItens((l) => [j.item, ...l]); feitos++; if (caminho && !j.estiloLido) semEstilo++;
      } catch (e: any) { falhas.push(String(e?.message || e)); }
    }
    setOcupado("");
    if (feitos) {
      setTitulo(""); setTexto(""); setHashtags(""); setNota(""); setFormato(""); setArquivos([]); setChaveArquivos((k) => k + 1);
      try { const j = await chamar(`/api/mkt-treino?email=${encodeURIComponent(emailUsuario)}`); setResumo(j.resumo || null); setItens(j.itens || []); } catch { /* mantém a lista local */ }
    }
    setMsg(falhas.length
      ? { tipo: feitos ? "info" : "erro", texto: (feitos ? `${feitos} enviado(s). ` : "") + "Não deu certo: " + falhas.slice(0, 2).join("; ") }
      : { tipo: "ok", texto: `${feitos} exemplo(s) guardado(s).` + (semEstilo ? ` Em ${semEstilo} a IA não conseguiu ler o estilo agora; vale o texto e o comentário.` : "") });
  }

  async function trocarParecer(i: ItemVisto) {
    const novo: Parecer = i.parecer === "aprovado" ? "evitar" : "aprovado";
    setMsg(null);
    try { await chamar("/api/mkt-treino", { email: emailUsuario, acao: "editar", id: i.id, campos: { parecer: novo } }); setItens((l) => l.map((x) => (x.id === i.id ? { ...x, parecer: novo } : x))); await recontar(); }
    catch (e: any) { setMsg({ tipo: "erro", texto: String(e?.message || e) }); }
  }
  async function excluir(i: ItemVisto) {
    setMsg(null);
    try { await chamar("/api/mkt-treino", { email: emailUsuario, acao: "excluir", id: i.id }); setItens((l) => l.filter((x) => x.id !== i.id)); setExcluindo(null); await recontar(); }
    catch (e: any) { setMsg({ tipo: "erro", texto: String(e?.message || e) }); }
  }
  async function recontar() { try { const j = await chamar(`/api/mkt-treino?email=${encodeURIComponent(emailUsuario)}`); setResumo(j.resumo || null); } catch { /* ignora */ } }

  const filtrados = useMemo(() => itens.filter((i) => (filtroTipo === "todos" || i.tipo === filtroTipo) && (filtroParecer === "todos" || i.parecer === filtroParecer)), [itens, filtroTipo, filtroParecer]);

  if (carregando) return <p className="text-sm text-slate-400 p-6">Carregando o treinamento…</p>;
  if (erroGeral) return <div data-treino-erro className="bg-rose-950/40 border border-rose-900 text-rose-200 rounded-2xl p-5 text-sm">{erroGeral}</div>;
  if (!padroes || !rascunho) return null;

  return (
    <div className="space-y-6" data-treino>
      <section className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 space-y-2">
        <h2 className="text-lg font-black text-white">🎓 Treinamento da IA de Marketing</h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Aqui você ensina a IA a criar do jeito da Best Fit. Os <strong>padrões</strong> abaixo e os <strong>exemplos aprovados</strong> são lidos pelo robô de Marketing, pela legenda e pela imagem do IA Posts em cada pedido,
          então a próxima sugestão já sai mais parecida com o que vocês aprovam. Os <strong>reprovados</strong> ensinam o que evitar. Não é um treino do modelo: é a IA relendo este material, e você muda quando quiser.
        </p>
        {resumo && (
          <p data-treino-resumo className="text-[11px] text-slate-400">
            {resumo.padroesPreenchidos} de {CAMPOS_PADRAO.length} padrões preenchidos · {resumo.aprovados} exemplo(s) aprovado(s) · {resumo.evitar} a evitar · {resumo.comImagem} com imagem · limite de {MAX_ITENS} exemplos
          </p>
        )}
      </section>

      {msg && <div data-treino-msg className={`text-xs rounded-xl px-4 py-3 border ${msg.tipo === "erro" ? "bg-rose-950/40 border-rose-900 text-rose-200" : msg.tipo === "ok" ? "bg-emerald-950/40 border-emerald-900 text-emerald-200" : "bg-slate-900 border-slate-700 text-slate-200"}`}>{msg.texto}</div>}
      {ocupado && <div className="text-xs rounded-xl px-4 py-3 border border-purple-900 bg-purple-950/30 text-purple-200">{ocupado}</div>}

      <section className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 space-y-4" data-treino-padroes>
        <div>
          <h3 className="text-sm font-black text-white">1 · Padrões da marca</h3>
          <p className="text-[11px] text-slate-400">Escreva do seu jeito, em português. Quanto mais específico (cores, enquadramento, o que sempre fazer), melhor.</p>
        </div>
        {CAMPOS_PADRAO.map((c) => (
          <div key={c.id}>
            <label className={rotulo}>{c.nome}</label>
            <textarea data-treino-padrao={c.id} rows={c.id === "imagens" ? 6 : 4} maxLength={MAX_PADRAO} value={rascunho[c.id]} onChange={(e) => setRascunho({ ...rascunho, [c.id]: e.target.value })} className={campo + " resize-y"} placeholder={c.dica} />
          </div>
        ))}
        <div className="flex items-center gap-3 flex-wrap">
          <button data-treino-salvar-padroes type="button" onClick={salvarPadroes} disabled={!!ocupado || !alterado}
            className="px-5 py-2.5 rounded-xl text-xs font-black bg-purple-600 hover:bg-purple-500 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">Salvar padrões</button>
          {alterado && <span className="text-[11px] text-amber-300">Há alterações não salvas.</span>}
          {padroes.atualizadoEm && <span className="text-[11px] text-slate-500">Última atualização: {quando(padroes.atualizadoEm)}{padroes.atualizadoPor ? ` · ${padroes.atualizadoPor}` : ""}</span>}
        </div>
      </section>

      <section className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 space-y-3" data-treino-novo>
        <div>
          <h3 className="text-sm font-black text-white">2 · Enviar exemplos</h3>
          <p className="text-[11px] text-slate-400">Posts, imagens, legendas e hashtags aprovados (ou que devem ser evitados). Pode escolher várias imagens de uma vez: cada uma vira um exemplo, com o mesmo texto e comentário.</p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
          <div>
            <label className={rotulo}>Tipo</label>
            <select data-treino-tipo value={tipo} onChange={(e) => setTipo(e.target.value as TipoItem)} className={campo + " cursor-pointer font-bold"}>
              {TIPOS_ITEM.map((t) => <option key={t} value={t}>{NOME_TIPO[t]}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo}>A IA deve…</label>
            <select data-treino-parecer value={parecer} onChange={(e) => setParecer(e.target.value as Parecer)} className={campo + " cursor-pointer font-bold"}>
              <option value="aprovado">Seguir (aprovado)</option>
              <option value="evitar">Evitar (reprovado)</option>
            </select>
          </div>
          <div>
            <label className={rotulo}>Formato (opcional)</label>
            <select data-treino-formato value={formato} onChange={(e) => setFormato(e.target.value)} className={campo + " cursor-pointer font-bold"}>
              <option value="">Qualquer</option><option value="feed">Feed 4:5</option><option value="quadrado">Feed 1:1</option><option value="vertical">Reels / Story 9:16</option>
            </select>
          </div>
        </div>
        <div>
          <label className={rotulo}>Título (opcional)</label>
          <input data-treino-titulo value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={90} className={campo} placeholder="Ex.: Lançamento garrafa térmica — verão" />
        </div>
        {(tipo === "imagem" || tipo === "post" || tipo === "outro") && (
          <div>
            <label className={rotulo}>Imagem(ns) — JPG, PNG ou WebP</label>
            <input key={chaveArquivos} data-treino-arquivos type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setArquivos(Array.from(e.target.files || []).slice(0, 10))}
              className="w-full bg-slate-950 border border-slate-700 file:border-0 file:bg-purple-600 file:text-white file:text-xs file:font-bold file:py-2 file:px-4 file:rounded-lg file:mr-3 file:cursor-pointer rounded-xl p-1.5 text-xs text-slate-300 cursor-pointer" />
            {arquivos.length > 0 && <p className="text-[11px] text-slate-400 mt-1">{arquivos.length} imagem(ns) escolhida(s) (até 10 por vez).</p>}
          </div>
        )}
        <div>
          <label className={rotulo}>{tipo === "hashtags" ? "Hashtags" : tipo === "legenda" || tipo === "post" ? "Legenda" : "Texto"}</label>
          <textarea data-treino-texto rows={5} maxLength={2200} value={texto} onChange={(e) => setTexto(e.target.value)} className={campo + " resize-y"} placeholder={DICA_TEXTO[tipo]} />
        </div>
        {tipo === "post" && (
          <div>
            <label className={rotulo}>Hashtags separadas (opcional)</label>
            <input data-treino-hashtags value={hashtags} onChange={(e) => setHashtags(e.target.value)} className={campo} placeholder="#bestfit #natacao #verao" />
          </div>
        )}
        <div>
          <label className={rotulo}>{parecer === "aprovado" ? "Por quê? (opcional): o que deu certo" : "Por quê? O que a IA deve evitar"}</label>
          <input data-treino-nota value={nota} onChange={(e) => setNota(e.target.value)} maxLength={400} className={campo} placeholder={parecer === "aprovado" ? "Ex.: fundo clean e produto centralizado vendem mais" : "Ex.: texto na arte muito pequeno e fundo poluído"} />
        </div>
        <button data-treino-enviar type="button" onClick={enviarExemplo} disabled={!!ocupado} className="px-5 py-2.5 rounded-xl text-xs font-black bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer disabled:opacity-50">Guardar no treinamento</button>
      </section>

      <section className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 space-y-3" data-treino-biblioteca>
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="text-sm font-black text-white mr-auto">3 · Biblioteca de exemplos ({filtrados.length}{filtrados.length !== itens.length ? ` de ${itens.length}` : ""})</h3>
          <select data-treino-filtro-tipo value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value as any)} className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white cursor-pointer font-bold">
            <option value="todos">Todos os tipos</option>{TIPOS_ITEM.map((t) => <option key={t} value={t}>{NOME_TIPO[t]}</option>)}
          </select>
          <select data-treino-filtro-parecer value={filtroParecer} onChange={(e) => setFiltroParecer(e.target.value as any)} className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white cursor-pointer font-bold">
            <option value="todos">Aprovados e reprovados</option><option value="aprovado">Só aprovados</option><option value="evitar">Só reprovados</option>
          </select>
        </div>
        <ListaPaginada itens={filtrados} id="treino_biblioteca" padrao={10} rotulo="exemplos"
          vazio={<p data-treino-vazio className="text-xs text-slate-500 italic py-4">{itens.length ? "Nenhum exemplo com esse filtro." : "Ainda não há exemplos. Envie acima, ou use os botões “Aprovar” e “Não gostei” no robô e no IA Posts."}</p>}>
          {(i) => (
            <div key={i.id} data-treino-item={i.id} className={`flex gap-3 rounded-xl border p-3 ${i.parecer === "aprovado" ? "border-slate-800 bg-slate-950" : "border-rose-900/60 bg-rose-950/10"}`}>
              {i.url ? <img src={i.url} alt={i.titulo || "exemplo"} className="w-20 h-20 object-cover rounded-lg border border-slate-700 shrink-0" /> : null}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="rounded-md bg-slate-700 px-1.5 py-0.5 text-[9px] font-black text-white">{NOME_TIPO[i.tipo]}</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-black text-white ${i.parecer === "aprovado" ? "bg-emerald-700" : "bg-rose-800"}`}>{i.parecer === "aprovado" ? "Aprovado" : "Evitar"}</span>
                  {i.formato && <span className="text-[10px] text-slate-400">{i.formato}</span>}
                  <p className="text-xs font-bold text-white truncate min-w-0">{i.titulo}</p>
                </div>
                {i.texto && <p className="text-[11px] text-slate-300 whitespace-pre-line line-clamp-4">{i.texto}</p>}
                {i.hashtags.length > 0 && (i.tipo !== "hashtags" || !i.texto) && <p className="text-[10px] text-cyan-300 break-words">{i.hashtags.map((h) => "#" + h).join(" ")}</p>}
                {i.nota && <p className="text-[10px] text-amber-200/90"><strong>Por quê:</strong> {i.nota}</p>}
                {i.estilo && <p className="text-[10px] text-slate-500"><strong>A IA leu:</strong> {i.estilo}</p>}
                <p className="text-[10px] text-slate-500">{quando(i.em)}{i.por ? ` · ${i.por}` : ""}</p>
                <div className="flex gap-2 flex-wrap pt-1">
                  <button type="button" data-treino-trocar onClick={() => trocarParecer(i)} className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">{i.parecer === "aprovado" ? "Marcar como evitar" : "Marcar como aprovado"}</button>
                  {excluindo === i.id ? (
                    <>
                      <button type="button" data-treino-excluir-ok onClick={() => excluir(i)} className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-rose-700 hover:bg-rose-600 text-white cursor-pointer">Confirmar exclusão</button>
                      <button type="button" onClick={() => setExcluindo(null)} className="px-2 py-1 text-[10px] text-slate-400 cursor-pointer">Cancelar</button>
                    </>
                  ) : <button type="button" data-treino-excluir onClick={() => setExcluindo(i.id)} className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-rose-900 text-slate-300 cursor-pointer">Excluir</button>}
                </div>
              </div>
            </div>
          )}
        </ListaPaginada>
      </section>
    </div>
  );
}
