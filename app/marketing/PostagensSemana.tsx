"use client";
// Painel semanal de Redes Sociais: envio de arquivos (carrossel, formato, legenda) e os 7 dias da semana.
// Serve às duas sub-abas: "Postagens da Semana" (marketing_postagens) e "Ideias para postagens" (marketing_ideias).
import React, { useState, useEffect } from "react";
import { supabase } from "../../lib/supabase";
import { agoraSP } from "../../lib/tarefas";
import { dataDoDiaNaSemana, semanaDaData, DIAS_SEMANA_MKT, type SemanaTipo } from "../../lib/marketingCalendario";
import ApresentacaoPostagens from "./ApresentacaoPostagens";
import { nomeDeExibicao } from "../../lib/nomesBase";

const diasSemana = [...DIAS_SEMANA_MKT];

export default function PostagensSemana({ tabela, emailUsuario, onMudou }: { tabela: "marketing_postagens" | "marketing_ideias"; emailUsuario: string; onMudou?: () => void }) {
  const ehIdeia = tabela === "marketing_ideias";
  const [salvando, setSalvando] = useState(false);
  const [loading, setLoading] = useState(false);


  // Estados do Calendário
  const [diaSelecionado, setDiaSelecionado] = useState("Segunda");
  const [semanaSelecionadaEnvio, setSemanaSelecionadaEnvio] = useState("atual");
  const [formatoSelecionado, setFormatoSelecionado] = useState("Feed");
  const [legenda, setLegenda] = useState("");
  const [arquivos, setArquivos] = useState<FileList | null>(null);
  const [postagens, setPostagens] = useState<any[]>([]);

  // Filtro de Semana para visualização (padrão "atual")
  const [filtroSemanaVisualizacao, setFiltroSemanaVisualizacao] = useState<"anterior" | "atual" | "proxima">("atual");

  // Índices do carrossel de posts para cada dia da semana (setinhas inferiores)
  const [indicesCarrosselPost, setIndicesCarrosselPost] = useState<{ [dia: string]: number }>({
    Segunda: 0, Terça: 0, Quarta: 0, Quinta: 0, Sexta: 0, Sábado: 0, Domingo: 0
  });

  // Índices internos de mídias/carrossel para cada post agrupado (quadradinhos superiores 1, 2, 3...)
  const [indicesMidiaPost, setIndicesMidiaPost] = useState<{ [postId: string]: number }>({});

  // Modo apresentação em tela cheia (legenda no estilo Instagram): guarda onde abrir
  const [apresentando, setApresentando] = useState<{ dia: string; post: number; midia: number } | null>(null);
  const fecharApresentacao = React.useCallback(() => setApresentando(null), []);

  // Edição dos posts: trocar foto, editar legenda, selecionar para remover e feedback (comentários)
  const [modoSelecao, setModoSelecao] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [editandoLegenda, setEditandoLegenda] = useState<{ chave: string; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState("");
  const [comentarios, setComentarios] = useState<any[]>([]);
  const [painelFeedback, setPainelFeedback] = useState<string | null>(null);
  const [textoComentario, setTextoComentario] = useState("");
  const inputTroca = React.useRef<HTMLInputElement>(null);
  const alvoTroca = React.useRef<any>(null);

  useEffect(() => { carregarPostagens(); carregarComentarios(); setSelecionadas(new Set()); setModoSelecao(false); }, [tabela]);

  const carregarPostagens = async () => {
    setLoading(true);
    const { data, error } = await supabase.from(tabela).select("*").order("created_at", { ascending: false });
    if (error) alert("Erro ao carregar: " + error.message);
    else setPostagens(data || []);
    setLoading(false);
    onMudou?.();
  };

  const caminhoNoStorage = (url: string) => {
    const partes = String(url || "").split("/anexos/");
    return partes.length > 1 ? decodeURIComponent(partes[1].split("?")[0]) : null;
  };
  const chaveDoGrupo = (g: any[]) => (g[0]?.created_at || `single_${g[0]?.id}`) as string;

  const carregarComentarios = async () => {
    const { data } = await supabase.from("marketing_comentarios").select("*").eq("tabela", tabela).order("created_at", { ascending: true });
    setComentarios(data || []);
  };
  const adicionarComentario = async (chave: string) => {
    const texto = textoComentario.trim();
    if (!texto) return;
    const { error } = await supabase.from("marketing_comentarios").insert({ tabela, grupo: chave, texto, autor: emailUsuario || null });
    if (error) { alert("Erro ao enviar o comentário: " + error.message); return; }
    setTextoComentario("");
    carregarComentarios();
  };
  const alternarResolvido = async (c: any) => {
    const { error } = await supabase.from("marketing_comentarios").update({ resolvido: !c.resolvido }).eq("id", c.id);
    if (error) alert("Erro: " + error.message); else carregarComentarios();
  };
  const excluirComentario = async (c: any) => {
    if (!confirm("Apagar este comentário?")) return;
    const { error } = await supabase.from("marketing_comentarios").delete().eq("id", c.id);
    if (error) alert("Erro: " + error.message); else carregarComentarios();
  };

  /** Substitui o arquivo de UMA mídia do post (mantém dia, formato e legenda); o arquivo antigo sai do Storage. */
  const trocarMidia = async (item: any, file: File) => {
    setOcupado("Trocando a foto…");
    try {
      const ext = file.name.split(".").pop();
      const caminho = `evidencias/mkt_${Date.now()}_${Math.random().toString(36).substring(2)}.${ext}`;
      const { error: up } = await supabase.storage.from("anexos").upload(caminho, file, { upsert: true });
      if (up) throw up;
      const novaUrl = supabase.storage.from("anexos").getPublicUrl(caminho).data.publicUrl;
      const { error } = await supabase.from(tabela).update({ url_arquivo: novaUrl, tipo_midia: file.type.startsWith("video") ? "video" : "imagem" }).eq("id", item.id);
      if (error) { await supabase.storage.from("anexos").remove([caminho]); throw error; }
      const antigo = caminhoNoStorage(item.url_arquivo);
      if (antigo) await supabase.storage.from("anexos").remove([antigo]);
      await carregarPostagens();
    } catch (err: any) { alert("Erro ao trocar a foto: " + (err?.message || err)); }
    setOcupado("");
  };

  const salvarLegenda = async (grupo: any[], texto: string) => {
    setOcupado("Salvando a legenda…");
    const { error } = await supabase.from(tabela).update({ legenda: texto.trim() }).in("id", grupo.map((i) => i.id));
    if (error) alert("Erro ao salvar a legenda: " + error.message);
    else { setEditandoLegenda(null); await carregarPostagens(); }
    setOcupado("");
  };

  const alternarSelecao = (ids: string[], marcar: boolean) => setSelecionadas((prev) => {
    const novo = new Set(prev);
    ids.forEach((id) => (marcar ? novo.add(id) : novo.delete(id)));
    return novo;
  });

  /** Remove só as mídias marcadas (o post continua se sobrar alguma; se todas saírem, os comentários dele também). */
  const removerSelecionadas = async () => {
    const itens = postagens.filter((p) => selecionadas.has(p.id));
    if (itens.length === 0) return;
    if (!confirm(`Remover ${itens.length} arquivo(s) selecionado(s)? Não dá para desfazer.`)) return;
    setOcupado("Removendo…");
    try {
      const caminhos = itens.map((i) => caminhoNoStorage(i.url_arquivo)).filter(Boolean) as string[];
      if (caminhos.length) await supabase.storage.from("anexos").remove(caminhos);
      const { error } = await supabase.from(tabela).delete().in("id", itens.map((i) => i.id));
      if (error) throw error;
      // posts que ficaram sem nenhuma mídia: apaga os comentários deles
      const restantes = new Set(postagens.filter((p) => !selecionadas.has(p.id)).map((p) => chaveDoGrupo([p])));
      const orfaos = [...new Set(itens.map((i) => chaveDoGrupo([i])))].filter((k) => !restantes.has(k));
      if (orfaos.length) await supabase.from("marketing_comentarios").delete().eq("tabela", tabela).in("grupo", orfaos);
      setSelecionadas(new Set());
      await carregarPostagens(); carregarComentarios();
    } catch (err: any) { alert("Erro ao remover: " + (err?.message || err)); }
    setOcupado("");
  };

  const handleSalvarPostagem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arquivos || arquivos.length === 0) {
      alert("Selecione pelo menos um ficheiro de imagem ou vídeo.");
      return;
    }

    setSalvando(true);
    try {
      const timestampEnvio = new Date().toISOString();
      const novosRegistros: any[] = [];

      // Envia cada ficheiro individualmente para evitar estouro de tamanho de payload no Storage
      for (let i = 0; i < arquivos.length; i++) {
        const file = arquivos[i];
        const fileExt = file.name.split(".").pop();
        const fileName = `mkt_${Date.now()}_${i}_${Math.random().toString(36).substring(2)}.${fileExt}`;
        const filePath = `evidencias/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from("anexos")
          .upload(filePath, file, { upsert: true });

        if (uploadError) throw uploadError;

        const { data: publicUrlData } = supabase.storage.from("anexos").getPublicUrl(filePath);
        const urlPublica = publicUrlData.publicUrl;

        const tipoMidia = file.type.startsWith("video") ? "video" : "imagem";

        novosRegistros.push({
          dia_semana: diaSelecionado,
          semana_tipo: semanaSelecionadaEnvio,
          formato: formatoSelecionado,
          tipo_midia: tipoMidia,
          url_arquivo: urlPublica,
          legenda: legenda.trim(),
          created_at: timestampEnvio,
          data_referencia: dataDoDiaNaSemana(diaSelecionado, semanaSelecionadaEnvio as SemanaTipo, agoraSP().data),
          criado_por: emailUsuario || null,
        });
      }

      const { error } = await supabase.from(tabela).insert(novosRegistros);
      if (error) throw error;

      alert(`✅ ${ehIdeia ? "Ideia" : "Postagem"} com ${novosRegistros.length} ficheiro(s) adicionada para ${diaSelecionado} (${semanaSelecionadaEnvio}) com sucesso!`);
      setLegenda("");
      setArquivos(null);
      carregarPostagens();
    } catch (err: any) {
      alert(`Erro ao salvar ${ehIdeia ? "ideia" : "postagem"}: ` + err.message);
    }
    setSalvando(false);
  };

  const excluirPostagemGrupo = async (itensGrupo: any[]) => {
    if (!confirm(`Deseja apagar ${ehIdeia ? "esta ideia" : "esta postagem"} completa (incluindo todos os ficheiros do carrossel)?`)) return;
    
    try {
      for (const item of itensGrupo) {
        if (item.url_arquivo) {
          const partesUrl = item.url_arquivo.split("/anexos/");
          if (partesUrl.length > 1) {
            const caminhoRelativo = decodeURIComponent(partesUrl[1]);
            await supabase.storage.from("anexos").remove([caminhoRelativo]);
          }
        }
      }

      const ids = itensGrupo.map(i => i.id);
      const { error } = await supabase.from(tabela).delete().in("id", ids);
      if (error) throw error;
      await supabase.from("marketing_comentarios").delete().eq("tabela", tabela).eq("grupo", chaveDoGrupo(itensGrupo));
      setSelecionadas((prev) => { const n = new Set(prev); ids.forEach((i: string) => n.delete(i)); return n; });
      carregarPostagens(); carregarComentarios();
    } catch (err: any) {
      alert("Erro ao excluir: " + err.message);
    }
  };

  const baixarFicheiro = async (url: string, formato: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      const extensao = url.split(".").pop()?.split("?")[0] || "jpg";
      link.download = `post_${formato}_${Date.now()}.${extensao}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      window.open(url, "_blank");
    }
  };

  const proximoPost = (dia: string, total: number) => {
    setIndicesCarrosselPost(prev => ({
      ...prev,
      [dia]: (prev[dia] + 1) % total
    }));
  };

  const anteriorPost = (dia: string, total: number) => {
    setIndicesCarrosselPost(prev => ({
      ...prev,
      [dia]: (prev[dia] - 1 + total) % total
    }));
  };

  const mudarMidiaPost = (keyId: string, index: number) => {
    setIndicesMidiaPost(prev => ({
      ...prev,
      [keyId]: index
    }));
  };


  const obterSemanaRealPorData = (createdAtStr: string) => {
    if (!createdAtStr) return "atual";
    const dataPost = new Date(createdAtStr);
    if (isNaN(dataPost.getTime())) return "atual";

    const hoje = new Date();
    const diaSemanaHoje = hoje.getDay() === 0 ? 6 : hoje.getDay() - 1;
    const inicioSemanaAtual = new Date(hoje);
    inicioSemanaAtual.setDate(hoje.getDate() - diaSemanaHoje);
    inicioSemanaAtual.setHours(0, 0, 0, 0);

    const fimSemanaAtual = new Date(inicioSemanaAtual);
    fimSemanaAtual.setDate(inicioSemanaAtual.getDate() + 6);
    fimSemanaAtual.setHours(23, 59, 59, 999);

    const inicioSemanaAnterior = new Date(inicioSemanaAtual);
    inicioSemanaAnterior.setDate(inicioSemanaAtual.getDate() - 7);
    const fimSemanaAnterior = new Date(fimSemanaAtual);
    fimSemanaAnterior.setDate(fimSemanaAtual.getDate() - 7);

    const inicioProximaSemana = new Date(inicioSemanaAtual);
    inicioProximaSemana.setDate(inicioSemanaAtual.getDate() + 7);
    const fimProximaSemana = new Date(fimSemanaAtual);
    fimProximaSemana.setDate(fimSemanaAtual.getDate() + 7);

    if (dataPost >= inicioSemanaAnterior && dataPost <= fimSemanaAnterior) {
      return "anterior";
    } else if (dataPost >= inicioProximaSemana && dataPost <= fimProximaSemana) {
      return "proxima";
    } else if (dataPost >= inicioSemanaAtual && dataPost <= fimSemanaAtual) {
      return "atual";
    }

    return dataPost < inicioSemanaAtual ? "anterior" : "proxima";
  };

  const postagensFiltradasPorSemana = postagens.filter(p => {
    // Postagens novas guardam a data exata (semana + dia escolhidos); as antigas continuam pela semana do envio.
    const semanaReal = p.data_referencia ? semanaDaData(String(p.data_referencia).slice(0, 10), agoraSP().data) : obterSemanaRealPorData(p.created_at);
    return semanaReal === filtroSemanaVisualizacao;
  });

  const agruparPostsDoDia = (dia: string) => {
    const itensDoDia = postagensFiltradasPorSemana.filter((p) => p.dia_semana === dia);
    const gruposMap: { [key: string]: any[] } = {};

    itensDoDia.forEach(item => {
      const chave = item.created_at || `single_${item.id}`;
      if (!gruposMap[chave]) {
        gruposMap[chave] = [];
      }
      gruposMap[chave].push(item);
    });

    return Object.values(gruposMap);
  };

  const diasApresentacao = diasSemana.map((dia) => ({ dia, posts: agruparPostsDoDia(dia) }));
  // Botão do topo: abre no dia de hoje (se for a semana atual e tiver post); senão, no primeiro dia com postagem
  const diaParaApresentar = (() => {
    const hojeIdx = (new Date(agoraSP().data + "T12:00:00").getDay() + 6) % 7;
    const hoje = diasSemana[hojeIdx];
    if (filtroSemanaVisualizacao === "atual" && diasApresentacao.find((d) => d.dia === hoje)?.posts.length) return hoje;
    return diasApresentacao.find((d) => d.posts.length > 0)?.dia || null;
  })();


  return (
    <div className="space-y-6" data-painel-postagens={tabela}>
      <div className="flex items-center gap-2 bg-slate-900 p-3 rounded-2xl border border-slate-800 w-fit" data-filtro-semana>
        <span className="text-[10px] font-bold text-slate-400 uppercase px-2">Visualizar:</span>
        {([["anterior", "Semana Anterior"], ["atual", "Semana Atual"], ["proxima", "Próxima Semana"]] as const).map(([k, nome]) => (
          <button key={k} data-semana={k} onClick={() => setFiltroSemanaVisualizacao(k)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${filtroSemanaVisualizacao === k ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"}`}>
            {nome}
          </button>
        ))}
        <span className="w-px h-5 bg-slate-700 mx-1" />
        <button data-modo-selecao onClick={() => { setModoSelecao((m) => !m); setSelecionadas(new Set()); }}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${modoSelecao ? "bg-rose-700 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
          title="Marque as fotos que quer remover">
          {modoSelecao ? "✕ Sair da seleção" : "☑ Selecionar para remover"}
        </button>
        {modoSelecao && (
          <>
            <span data-qtd-selecionadas className="text-[11px] text-slate-300 font-mono">{selecionadas.size} selecionada(s)</span>
            <button data-remover-selecionadas disabled={selecionadas.size === 0 || !!ocupado} onClick={removerSelecionadas}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-40 disabled:cursor-default">
              🗑 Remover selecionadas
            </button>
          </>
        )}
        <span className="w-px h-5 bg-slate-700 mx-1" />
        <button data-apresentar-semana disabled={!diaParaApresentar} onClick={() => diaParaApresentar && setApresentando({ dia: diaParaApresentar, post: 0, midia: 0 })}
          title={diaParaApresentar ? `Abrir em tela cheia (${diaParaApresentar})` : "Nenhuma postagem nesta semana"}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-pink-600 hover:bg-pink-500 text-white cursor-pointer disabled:opacity-40 disabled:cursor-default transition-all">
          ⛶ Apresentar
        </button>
      </div>

      {loading && <p className="text-xs text-slate-500">Carregando…</p>}
      {ocupado && <p data-ocupado className="text-xs font-bold text-amber-300">{ocupado}</p>}
      <input ref={inputTroca} type="file" accept="image/*,video/*" className="hidden" data-input-troca
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && alvoTroca.current) trocarMidia(alvoTroca.current, f); }} />
          <div className="space-y-8">
            <div className="bg-slate-900/90 p-6 md:p-8 rounded-2xl border border-slate-800 shadow-xl">
              <h2 className="text-lg font-bold text-white mb-4">{ehIdeia ? "💡 Adicionar Ideia (Carrossel, Formato & Semana)" : "➕ Adicionar Postagem (Carrossel, Formato & Semana)"}</h2>
              
              <form onSubmit={handleSalvarPostagem} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Dia da Semana:</label>
                  <select
                    value={diaSelecionado}
                    onChange={(e) => setDiaSelecionado(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    {diasSemana.map((d, i) => (
                      <option key={i} value={d}>{d}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Período / Semana:</label>
                  <select
                    value={semanaSelecionadaEnvio}
                    onChange={(e) => setSemanaSelecionadaEnvio(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    <option value="anterior">Semana Anterior</option>
                    <option value="atual">Semana Atual</option>
                    <option value="proxima">Próxima Semana</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Formato:</label>
                  <select
                    value={formatoSelecionado}
                    onChange={(e) => setFormatoSelecionado(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    <option value="Feed">🖼️ Feed</option>
                    <option value="Reels">🎬 Reels</option>
                    <option value="Story">📱 Story</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Ficheiro(s) (Múltiplos para carrossel do post):</label>
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    onChange={(e) => setArquivos(e.target.files)}
                    className="w-full bg-slate-950 border border-slate-700 file:border-0 file:bg-purple-600 file:text-white file:text-xs file:font-bold file:py-2 file:px-4 file:rounded-lg file:mr-3 file:cursor-pointer rounded-xl p-1.5 text-xs text-slate-300 cursor-pointer"
                    required
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">{ehIdeia ? "Legenda / descrição da ideia:" : "Legenda da Publicação:"}</label>
                  <textarea
                    rows={2}
                    value={legenda}
                    onChange={(e) => setLegenda(e.target.value)}
                    placeholder="Digite a legenda da postagem..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none resize-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={salvando}
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow-lg transition-all"
                  >
                    {salvando ? "A enviar..." : ehIdeia ? "Salvar Ideia" : "Salvar Postagem"}
                  </button>
                </div>
              </form>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {diasSemana.map((dia, idx) => {
                const postsDoDia = agruparPostsDoDia(dia);
                const currentPostIndex = indicesCarrosselPost[dia] || 0;
                const postAtual = postsDoDia[currentPostIndex];

                const postIdKey = postAtual && postAtual.length > 0 ? (postAtual[0].created_at || `single_${postAtual[0].id}`) : "";
                const currentMidiaIndex = indicesMidiaPost[postIdKey] || 0;
                const midiaAtual = postAtual && postAtual.length > 0 ? postAtual[currentMidiaIndex] || postAtual[0] : null;
                const comentariosDoPost = postIdKey ? comentarios.filter((c) => c.grupo === postIdKey) : [];

                return (
                  <div key={idx} className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-xl p-5 flex flex-col justify-between space-y-4">
                    <div className="border-b border-slate-800 pb-3 flex justify-between items-center">
                      <h3 className="text-sm font-black text-purple-400 uppercase">{dia}</h3>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] bg-slate-950 px-2 py-0.5 rounded text-slate-400 font-mono">
                          {postsDoDia.length > 0 ? `Post ${currentPostIndex + 1} de ${postsDoDia.length}` : "0 post"}
                        </span>
                        {postsDoDia.length > 0 && (
                          <button data-apresentar-dia={dia} onClick={() => setApresentando({ dia, post: currentPostIndex, midia: currentMidiaIndex })}
                            className="bg-pink-600 hover:bg-pink-500 text-white w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center cursor-pointer transition-all"
                            title="Apresentar em tela cheia (com legenda)">
                            ⛶
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="relative flex items-center justify-center min-h-[200px]">
                      {postsDoDia.length > 0 && midiaAtual ? (
                        <div className="w-full bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2 relative group">
                          {/* ETIQUETA DE FORMATO */}
                          <div className="absolute top-2 left-2 z-10">
                            <span className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase shadow-md ${
                              midiaAtual.formato === 'Story' ? 'bg-amber-600 text-white' :
                              midiaAtual.formato === 'Reels' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'
                            }`}>
                              {midiaAtual.formato === 'Story' ? '📱 Story' : midiaAtual.formato === 'Reels' ? '🎬 Reels' : '🖼️ Feed'}
                            </span>
                          </div>

                          {/* QUADRADINHOS NO CANTO SUPERIOR PARA CARROSSEL DE MÍDIAS (1, 2, 3...) */}
                          {postAtual.length > 1 && (
                            <div className="absolute top-2 right-16 z-10 flex gap-1">
                              {postAtual.map((_, mIdx) => (
                                <button
                                  key={mIdx}
                                  onClick={() => mudarMidiaPost(postIdKey, mIdx)}
                                  className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center cursor-pointer transition-all ${
                                    currentMidiaIndex === mIdx
                                      ? "bg-purple-600 text-white shadow-md scale-105"
                                      : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                                  }`}
                                  title={`Ver mídia ${mIdx + 1}`}
                                >
                                  {mIdx + 1}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* BOTÃO DE DOWNLOAD RÁPIDO */}
                          <div className="absolute top-2 right-9 z-10">
                            <button
                              onClick={() => baixarFicheiro(midiaAtual.url_arquivo, midiaAtual.formato)}
                              className="bg-emerald-800 hover:bg-emerald-700 text-white w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center shadow-md cursor-pointer transition-all"
                              title="Descarregar ficheiro atual"
                            >
                              ⬇️
                            </button>
                          </div>

                          {/* BOTÃO DE EXCLUIR POST COMPLETO */}
                          <button
                            onClick={() => excluirPostagemGrupo(postAtual)}
                            className="absolute top-2 right-2 bg-rose-950/80 hover:bg-rose-900 text-rose-300 w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer z-10"
                            title={ehIdeia ? "Apagar ideia completa" : "Apagar post completo"}
                          >
                            ✕
                          </button>

                          {midiaAtual.tipo_midia === "video" ? (
                            <video src={midiaAtual.url_arquivo} controls className="w-full h-44 object-cover rounded-lg bg-black pt-5" />
                          ) : (
                            <img src={midiaAtual.url_arquivo} alt="Post" onClick={() => setApresentando({ dia, post: currentPostIndex, midia: currentMidiaIndex })}
                              className="w-full h-44 object-cover rounded-lg bg-black pt-5 cursor-zoom-in" title="Clique para apresentar em tela cheia" />
                          )}

                          {editandoLegenda && editandoLegenda.chave === postIdKey ? (
                            <div className="space-y-1.5" data-editor-legenda>
                              <textarea rows={4} value={editandoLegenda.texto} autoFocus
                                onChange={(e) => setEditandoLegenda({ chave: postIdKey, texto: e.target.value })}
                                className="w-full bg-slate-900 border border-purple-700 rounded-lg p-2 text-[11px] text-white outline-none resize-y font-mono" />
                              <div className="flex gap-2 justify-end">
                                <button data-cancelar-legenda onClick={() => setEditandoLegenda(null)} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 cursor-pointer">Cancelar</button>
                                <button data-salvar-legenda disabled={!!ocupado} onClick={() => salvarLegenda(postAtual, editandoLegenda.texto)} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer disabled:opacity-50">Salvar legenda</button>
                              </div>
                            </div>
                          ) : midiaAtual.legenda ? (
                            <p data-legenda-card className="text-[11px] text-slate-300 leading-relaxed font-mono bg-slate-900 p-2 rounded-lg max-h-20 overflow-y-auto whitespace-pre-wrap">
                              {midiaAtual.legenda}
                            </p>
                          ) : (
                            <p data-legenda-card className="text-[11px] text-slate-500 italic bg-slate-900 p-2 rounded-lg">Sem legenda</p>
                          )}

                          {/* AÇÕES DO POST: trocar foto, editar legenda e feedback */}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <button data-trocar-foto onClick={() => { alvoTroca.current = midiaAtual; inputTroca.current?.click(); }} disabled={!!ocupado}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50" title="Substituir este arquivo por outro (mantém dia, formato e legenda)">🔄 Trocar foto</button>
                            <button data-editar-legenda onClick={() => setEditandoLegenda({ chave: postIdKey, texto: midiaAtual.legenda || "" })}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">✏️ Legenda</button>
                            <button data-abrir-feedback onClick={() => { setPainelFeedback(painelFeedback === postIdKey ? null : postIdKey); setTextoComentario(""); }}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${painelFeedback === postIdKey ? "bg-amber-600 text-white" : "bg-slate-800 hover:bg-slate-700 text-slate-200"}`}>
                              💬 Feedback{comentariosDoPost.length > 0 ? (comentariosDoPost.some((c) => !c.resolvido) ? ` (${comentariosDoPost.filter((c) => !c.resolvido).length})` : " ✔") : ""}
                            </button>
                          </div>

                          {/* SELEÇÃO PARA REMOVER */}
                          {modoSelecao && (
                            <div data-selecao-post className="border-t border-slate-800 pt-2 space-y-1.5">
                              <label className="flex items-center gap-2 text-[10px] font-bold text-slate-300 cursor-pointer">
                                <input type="checkbox" data-selecionar-post checked={postAtual.every((i: any) => selecionadas.has(i.id))}
                                  onChange={(e) => alternarSelecao(postAtual.map((i: any) => i.id), e.target.checked)} />
                                Post inteiro ({postAtual.length} arquivo{postAtual.length > 1 ? "s" : ""})
                              </label>
                              <div className="flex flex-wrap gap-1.5">
                                {postAtual.map((it: any, mIdx: number) => (
                                  <label key={it.id} data-selecionar-midia={mIdx + 1} className={`relative w-12 h-12 rounded-md overflow-hidden border-2 cursor-pointer ${selecionadas.has(it.id) ? "border-rose-500" : "border-slate-700"}`} title={`Arquivo ${mIdx + 1}`}>
                                    {it.tipo_midia === "video"
                                      ? <span className="w-full h-full bg-black flex items-center justify-center text-base">🎬</span>
                                      : <img src={it.url_arquivo} alt="" className="w-full h-full object-cover" />}
                                    <input type="checkbox" className="absolute top-0.5 left-0.5" checked={selecionadas.has(it.id)} onChange={(e) => alternarSelecao([it.id], e.target.checked)} />
                                    <span className="absolute bottom-0 right-0 bg-black/70 text-[9px] px-1 text-white">{mIdx + 1}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* FEEDBACK */}
                          {painelFeedback === postIdKey && (
                            <div data-painel-feedback className="border-t border-slate-800 pt-2 space-y-2">
                              {comentariosDoPost.length === 0 && <p className="text-[10px] text-slate-500 italic">Nenhum comentário ainda.</p>}
                              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                {comentariosDoPost.map((c) => (
                                  <div key={c.id} data-comentario className={`rounded-lg p-2 text-[11px] border ${c.resolvido ? "bg-emerald-950/30 border-emerald-900 text-slate-400" : "bg-slate-900 border-slate-800 text-slate-200"}`}>
                                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                                      <span className="font-bold text-slate-300">{c.autor ? nomeDeExibicao(c.autor) : "Alguém"} · {new Date(c.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                                      <span className="flex gap-1">
                                        <button data-resolver-comentario onClick={() => alternarResolvido(c)} className="cursor-pointer hover:text-emerald-300" title={c.resolvido ? "Reabrir" : "Marcar como resolvido"}>{c.resolvido ? "↩" : "✔"}</button>
                                        <button data-excluir-comentario onClick={() => excluirComentario(c)} className="cursor-pointer hover:text-rose-300" title="Apagar comentário">🗑</button>
                                      </span>
                                    </div>
                                    <p className={`whitespace-pre-wrap mt-0.5 ${c.resolvido ? "line-through" : ""}`}>{c.texto}</p>
                                  </div>
                                ))}
                              </div>
                              <div className="flex gap-1.5">
                                <textarea rows={2} data-texto-comentario value={textoComentario} onChange={(e) => setTextoComentario(e.target.value)} placeholder="Escreva o feedback sobre este post…"
                                  className="flex-1 bg-slate-900 border border-slate-700 rounded-lg p-2 text-[11px] text-white outline-none resize-none" />
                                <button data-enviar-comentario disabled={!textoComentario.trim()} onClick={() => adicionarComentario(postIdKey)}
                                  className="px-3 rounded-lg text-[11px] font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer disabled:opacity-40">Enviar</button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-center text-slate-600 italic text-xs py-10">{ehIdeia ? "Nenhuma ideia para este dia nesta semana." : "Nenhuma postagem para este dia nesta semana."}</p>
                      )}
                    </div>

                    {/* SETINHAS INFERIORES PARA ALTERNAR ENTRE POSTS DIFERENTES DO DIA */}
                    {postsDoDia.length > 1 && (
                      <div className="flex justify-between items-center pt-2 border-t border-slate-800/80">
                        <button
                          onClick={() => anteriorPost(dia, postsDoDia.length)}
                          className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          ◀ Anterior
                        </button>
                        <span className="text-[10px] text-slate-500 font-mono">Post {currentPostIndex + 1}/{postsDoDia.length}</span>
                        <button
                          onClick={() => proximoPost(dia, postsDoDia.length)}
                          className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Próxima ▶
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

      {apresentando && (
        <ApresentacaoPostagens dias={diasApresentacao} diaInicial={apresentando.dia} postInicial={apresentando.post} midiaInicial={apresentando.midia}
          ehIdeia={ehIdeia} onFechar={fecharApresentacao} />
      )}
    </div>
  );
}
