"use client";
// Modo apresentação (tela cheia) das postagens de Redes Sociais: mostra o post com a legenda no estilo do Instagram
// (Feed = mídia + painel lateral; Reels e Story = tela vertical com a legenda sobre a mídia).
// Teclado: ← → mídias do carrossel (e passa para o post vizinho nas pontas) · ↑ ↓ post anterior/próximo · F tela cheia · Espaço play/pause · Esc fecha.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dataDaPostagem } from "../../lib/marketingCalendario";
import { dataPorExtenso, partirLegenda } from "../../lib/legendaInstagram";

/** Nome do perfil mostrado no cabeçalho do post (só visual). */
const PERFIL = "bestfit";
const LOGO = "/bestfit-logo.png";

export interface DiaApresentacao { dia: string; posts: any[][] }
interface Props { dias: DiaApresentacao[]; diaInicial: string; postInicial?: number; midiaInicial?: number; ehIdeia?: boolean; onFechar: () => void }

// Cores fixas (inline) para o palco ficar escuro mesmo com o tema claro do app.
const C = { fundo: "#000", linha: "#262626", texto: "#f5f5f5", suave: "#a8a8a8", tag: "#e0f1ff", barra: "rgba(18,18,18,0.92)" };
const TAMANHOS = [14, 17, 21, 26];   // tamanho da legenda (px) — A− / A+ para projetor

function Legenda({ texto, tamanho }: { texto: string; tamanho: number }) {
  const pedacos = partirLegenda(texto);
  if (pedacos.length === 0) return <span data-legenda style={{ color: C.suave, fontStyle: "italic" }}>Sem legenda</span>;
  return (
    <span data-legenda style={{ fontSize: tamanho, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {pedacos.map((p, i) => p.tipo === "texto"
        ? <React.Fragment key={i}>{p.texto}</React.Fragment>
        : <span key={i} style={{ color: C.tag }}>{p.texto}</span>)}
    </span>
  );
}

function Avatar({ tamanho = 34 }: { tamanho?: number }) {
  return (
    <span style={{ width: tamanho, height: tamanho, borderRadius: "50%", padding: 2, background: "linear-gradient(45deg,#f9ce34,#ee2a7b,#6228d7)", display: "inline-flex", flexShrink: 0 }}>
      <img src={LOGO} alt="" style={{ width: "100%", height: "100%", borderRadius: "50%", background: "#fff", objectFit: "contain", padding: 2, border: `2px solid ${C.fundo}` }} />
    </span>
  );
}

const Icone = ({ d, tam = 26 }: { d: string; tam?: number }) => (
  <svg aria-hidden width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke={C.texto} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const D_CORACAO = "M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.8 6.8 4.8c2 0 3.4 1.1 5.2 3 1.8-1.9 3.2-3 5.2-3 3.2 0 5.1 3.2 4 6.4-1.7 4.7-9.2 9.3-9.2 9.3z";
const D_COMENTARIO = "M20.5 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.6A8.5 8.5 0 1 1 20.5 11.5z";
const D_ENVIAR = "M21.5 3.5 10.5 14M21.5 3.5l-7 17-4-6.5-6.5-4z";
const D_SALVAR = "M6 3.5h12v17l-6-4.5-6 4.5z";

function Midia({ m, contida = true, fill = false, controles = false }: { m: any; contida?: boolean; fill?: boolean; controles?: boolean }) {
  const estilo: React.CSSProperties = fill
    ? { width: "100%", height: "100%", objectFit: contida ? "contain" : "cover", background: "#000" }
    : { maxWidth: "100%", maxHeight: "100%", objectFit: "contain", background: "#000" };
  return m.tipo_midia === "video"
    ? <video key={m.url_arquivo} src={m.url_arquivo} controls={controles} autoPlay muted loop playsInline style={estilo} />
    : <img key={m.url_arquivo} src={m.url_arquivo} alt="Postagem" style={estilo} />;
}

function Seta({ lado, onClick, titulo, grande }: { lado: "esq" | "dir"; onClick: () => void; titulo: string; grande?: boolean }) {
  const t = grande ? 48 : 34;
  return (
    <button type="button" onClick={onClick} title={titulo} aria-label={titulo}
      style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", [lado === "esq" ? "left" : "right"]: grande ? -64 : 10, width: t, height: t, borderRadius: "50%", background: "rgba(40,40,40,0.85)", color: C.texto, border: "none", cursor: "pointer", fontSize: grande ? 22 : 16, zIndex: 5 }}>
      {lado === "esq" ? "‹" : "›"}
    </button>
  );
}

export default function ApresentacaoPostagens({ dias, diaInicial, postInicial = 0, midiaInicial = 0, ehIdeia = false, onFechar }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const manterAberto = useRef(false);
  const [pos, setPos] = useState({ dia: diaInicial, post: postInicial, midia: midiaInicial });
  const [escala, setEscala] = useState(1);
  const [emTela, setEmTela] = useState(false);
  const [legendaAberta, setLegendaAberta] = useState(false);

  const postsDoDia = dias.find((d) => d.dia === pos.dia)?.posts ?? [];
  const post = postsDoDia[Math.min(pos.post, Math.max(postsDoDia.length - 1, 0))] ?? [];
  const midia = post[Math.min(pos.midia, Math.max(post.length - 1, 0))] ?? post[0];
  const tamanho = TAMANHOS[escala];

  const irPost = useCallback((delta: number) => setPos((p) => {
    const lista = dias.find((d) => d.dia === p.dia)?.posts ?? [];
    const novo = Math.min(Math.max(p.post + delta, 0), Math.max(lista.length - 1, 0));
    return novo === p.post ? p : { ...p, post: novo, midia: 0 };
  }), [dias]);

  const irMidia = useCallback((delta: number) => setPos((p) => {
    const lista = dias.find((d) => d.dia === p.dia)?.posts ?? [];
    const atual = lista[p.post] ?? [];
    const alvo = p.midia + delta;
    if (alvo >= 0 && alvo < atual.length) return { ...p, midia: alvo };
    // nas pontas do carrossel passa para o post vizinho (começa na 1ª mídia; ao voltar, termina na última)
    const outroIdx = p.post + (delta > 0 ? 1 : -1);
    if (outroIdx < 0 || outroIdx >= lista.length) return p;
    return { ...p, post: outroIdx, midia: delta > 0 ? 0 : Math.max(lista[outroIdx].length - 1, 0) };
  }), [dias]);

  const trocarDia = (dia: string) => { setPos({ dia, post: 0, midia: 0 }); };
  useEffect(() => { setLegendaAberta(false); }, [pos.dia, pos.post]);

  // ---- tela cheia
  const entrarTela = useCallback(async () => {
    try { await raiz.current?.requestFullscreen?.(); } catch { /* o navegador negou: o painel já ocupa a janela toda */ }
  }, []);
  const sairTela = useCallback(async () => {
    if (document.fullscreenElement) { manterAberto.current = true; try { await document.exitFullscreen(); } catch { manterAberto.current = false; } }
  }, []);
  useEffect(() => {
    entrarTela();
    const aoMudar = () => {
      const ativa = document.fullscreenElement === raiz.current;
      setEmTela(ativa);
      if (!ativa) { if (manterAberto.current) manterAberto.current = false; else onFechar(); }   // Esc do navegador = fechar a apresentação
    };
    document.addEventListener("fullscreenchange", aoMudar);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      document.body.style.overflow = overflow;
      if (document.fullscreenElement === raiz.current) { manterAberto.current = true; document.exitFullscreen().catch(() => {}); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- teclado
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case "ArrowRight": irMidia(1); break;
        case "ArrowLeft": irMidia(-1); break;
        case "ArrowDown": case "PageDown": irPost(1); break;
        case "ArrowUp": case "PageUp": irPost(-1); break;
        case "f": case "F": if (document.fullscreenElement) sairTela(); else entrarTela(); break;
        case " ": { const v = raiz.current?.querySelector("video"); if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); break; }
        case "Escape": onFechar(); return;   // o efeito de limpeza sai da tela cheia
        default: return;
      }
      (document.activeElement as HTMLElement | null)?.blur?.();
      e.preventDefault();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [irMidia, irPost, entrarTela, sairTela, onFechar]);

  const formato: string = midia?.formato || "Feed";
  const vertical = formato === "Reels" || formato === "Story";
  const legenda: string = midia?.legenda || "";
  const dataTxt = midia ? dataPorExtenso(dataDaPostagem(midia)) : "";
  const temCarrossel = post.length > 1;
  const longa = legenda.length > 110 || legenda.split("\n").length > 2;

  const conteudo = (
    <div ref={raiz} data-apresentacao role="dialog" aria-modal="true" aria-label="Apresentação das postagens"
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: C.fundo, color: C.texto, display: "flex", flexDirection: "column", fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      {/* barra superior */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", background: C.barra, borderBottom: `1px solid ${C.linha}`, flexShrink: 0, flexWrap: "wrap" }}>
        <button type="button" data-fechar onClick={onFechar} style={{ background: "#262626", color: C.texto, border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>✕ Fechar</button>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {dias.map((d) => {
            const ativo = d.dia === pos.dia; const vazio = d.posts.length === 0;
            return (
              <button key={d.dia} type="button" data-dia={d.dia} disabled={vazio} onClick={() => trocarDia(d.dia)}
                title={vazio ? `${d.dia}: sem postagens` : `${d.dia}: ${d.posts.length} post(s)`}
                style={{ background: ativo ? "#fff" : "transparent", color: ativo ? "#000" : vazio ? "#555" : C.texto, border: `1px solid ${ativo ? "#fff" : C.linha}`, borderRadius: 999, padding: "4px 11px", fontSize: 12, fontWeight: 700, cursor: vazio ? "default" : "pointer" }}>
                {d.dia.slice(0, 3)}{!vazio && <span style={{ marginLeft: 5, opacity: 0.6 }}>{d.posts.length}</span>}
              </button>
            );
          })}
        </div>
        <div style={{ flex: 1 }} />
        {ehIdeia && <span style={{ fontSize: 11, fontWeight: 700, color: "#fbbf24" }}>💡 Ideia</span>}
        <span data-posicao style={{ fontSize: 12, color: C.suave }}>Post {postsDoDia.length ? Math.min(pos.post, postsDoDia.length - 1) + 1 : 0} de {postsDoDia.length}</span>
        <button type="button" onClick={() => irPost(-1)} disabled={pos.post <= 0} title="Post anterior (↑)" style={btnBarra(pos.post <= 0)}>▲</button>
        <button type="button" onClick={() => irPost(1)} disabled={pos.post >= postsDoDia.length - 1} title="Próximo post (↓)" style={btnBarra(pos.post >= postsDoDia.length - 1)}>▼</button>
        <span style={{ width: 1, height: 18, background: C.linha }} />
        <button type="button" data-fonte-menos onClick={() => setEscala((e) => Math.max(e - 1, 0))} disabled={escala === 0} title="Diminuir letra da legenda" style={btnBarra(escala === 0)}>A−</button>
        <button type="button" data-fonte-mais onClick={() => setEscala((e) => Math.min(e + 1, TAMANHOS.length - 1))} disabled={escala === TAMANHOS.length - 1} title="Aumentar letra da legenda" style={btnBarra(escala === TAMANHOS.length - 1)}>A+</button>
        <button type="button" data-tela-cheia onClick={() => (emTela ? sairTela() : entrarTela())} title="Tela cheia (F)" style={btnBarra(false)}>{emTela ? "⤢ Sair da tela cheia" : "⛶ Tela cheia"}</button>
      </div>

      {/* palco */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: vertical ? "14px 70px" : 0, position: "relative" }}>
        {!midia ? (
          <p style={{ color: C.suave, fontSize: 16 }}>Nenhuma postagem neste dia.</p>
        ) : vertical ? (
          // ------- Reels / Story: tela vertical com a legenda sobre a mídia
          <div data-formato={formato} style={{ position: "relative", height: "100%", aspectRatio: "9 / 16", maxWidth: "100%", background: "#000", borderRadius: 14, overflow: "hidden", border: `1px solid ${C.linha}` }}>
            <Midia m={midia} fill />
            {formato === "Story" && (
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "10px 10px 28px", background: "linear-gradient(rgba(0,0,0,.6), transparent)", pointerEvents: "none" }}>
                <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
                  {post.map((_, i) => <span key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: i <= pos.midia ? "#fff" : "rgba(255,255,255,.35)" }} />)}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar tamanho={32} /><b style={{ fontSize: 14 }}>{PERFIL}</b><span style={{ fontSize: 12, color: "#ddd" }}>{dataTxt}</span></div>
              </div>
            )}
            {formato === "Reels" && !legendaAberta && (
              <div style={{ position: "absolute", right: 10, bottom: 90, display: "flex", flexDirection: "column", gap: 18, alignItems: "center", pointerEvents: "none" }}>
                <Icone d={D_CORACAO} /><Icone d={D_COMENTARIO} /><Icone d={D_ENVIAR} />
              </div>
            )}
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 3, padding: "40px 14px 16px", background: "linear-gradient(transparent, rgba(0,0,0,.82))", maxHeight: legendaAberta ? "70%" : undefined, overflowY: legendaAberta ? "auto" : undefined }}>
              {formato === "Reels" && <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}><Avatar tamanho={32} /><b style={{ fontSize: 14 }}>{PERFIL}</b></div>}
              <div data-legenda-box style={!legendaAberta ? { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", paddingRight: formato === "Reels" ? 44 : 0 } : undefined}>
                <Legenda texto={legenda} tamanho={tamanho} />
              </div>
              {longa && <button type="button" data-mais onClick={() => setLegendaAberta((a) => !a)} style={{ background: "none", border: "none", color: C.suave, cursor: "pointer", padding: "4px 0 0", fontSize: tamanho - 2 }}>{legendaAberta ? "menos" : "mais"}</button>}
            </div>
            {temCarrossel && <>
              <div style={{ position: "absolute", top: 70, bottom: 0, left: 0, right: 0, zIndex: 1, display: "flex" }}>
                <button type="button" aria-label="Mídia anterior" onClick={() => irMidia(-1)} style={{ flex: 1, background: "transparent", border: "none", cursor: "w-resize" }} />
                <button type="button" aria-label="Próxima mídia" onClick={() => irMidia(1)} style={{ flex: 1, background: "transparent", border: "none", cursor: "e-resize" }} />
              </div>
            </>}
          </div>
        ) : (
          // ------- Feed: mídia à esquerda, painel do post à direita
          <div data-formato="Feed" style={{ display: "flex", width: "100%", height: "100%", minHeight: 0 }} className="flex-col md:flex-row">
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", background: "#000" }}>
              <Midia m={midia} controles />
              {temCarrossel && pos.midia > 0 && <Seta lado="esq" titulo="Mídia anterior (←)" onClick={() => irMidia(-1)} />}
              {temCarrossel && pos.midia < post.length - 1 && <Seta lado="dir" titulo="Próxima mídia (→)" onClick={() => irMidia(1)} />}
              {temCarrossel && (
                <div style={{ position: "absolute", bottom: 12, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 5, pointerEvents: "none" }}>
                  {post.map((_, i) => <span key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: i === pos.midia ? "#0095f6" : "rgba(255,255,255,.5)" }} />)}
                </div>
              )}
            </div>
            <aside style={{ flexShrink: 0, borderLeft: `1px solid ${C.linha}`, display: "flex", flexDirection: "column", minHeight: 0, background: C.fundo }} className="w-full md:w-[clamp(300px,30vw,460px)] max-h-[45vh] md:max-h-none">
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: `1px solid ${C.linha}` }}>
                <Avatar /><b style={{ fontSize: 14 }}>{PERFIL}</b>
              </div>
              <div data-legenda-box style={{ flex: 1, overflowY: "auto", padding: "14px 16px", minHeight: 0 }}>
                <b style={{ fontSize: tamanho, marginRight: 8 }}>{PERFIL}</b>
                <Legenda texto={legenda} tamanho={tamanho} />
              </div>
              <div style={{ borderTop: `1px solid ${C.linha}`, padding: "10px 16px 14px" }}>
                <div style={{ display: "flex", gap: 14, marginBottom: 8 }}>
                  <Icone d={D_CORACAO} /><Icone d={D_COMENTARIO} /><Icone d={D_ENVIAR} />
                  <span style={{ marginLeft: "auto" }}><Icone d={D_SALVAR} /></span>
                </div>
                {dataTxt && <div data-data style={{ fontSize: 11, color: C.suave, textTransform: "uppercase", letterSpacing: 0.3 }}>{dataTxt}</div>}
              </div>
            </aside>
          </div>
        )}

        {/* setas para trocar de post (laterais), no Reels/Story ficam fora do "celular" */}
        {vertical && (
          <>
            <button type="button" onClick={() => irPost(-1)} disabled={pos.post <= 0} title="Post anterior (↑)" style={{ ...btnLado, left: 14, opacity: pos.post <= 0 ? 0.25 : 1 }}>▲</button>
            <button type="button" onClick={() => irPost(1)} disabled={pos.post >= postsDoDia.length - 1} title="Próximo post (↓)" style={{ ...btnLado, right: 14, opacity: pos.post >= postsDoDia.length - 1 ? 0.25 : 1 }}>▼</button>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(conteudo, document.body);
}

const btnBarra = (desativado: boolean): React.CSSProperties => ({ background: "#262626", color: desativado ? "#666" : C.texto, border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 12, fontWeight: 700, cursor: desativado ? "default" : "pointer" });
const btnLado: React.CSSProperties = { position: "absolute", top: "50%", transform: "translateY(-50%)", width: 44, height: 44, borderRadius: "50%", background: "#262626", color: C.texto, border: "none", cursor: "pointer", fontSize: 16 };
