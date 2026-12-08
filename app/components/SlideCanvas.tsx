"use client";
// Desenha um slide da Apresentação Time no estilo do modelo da Best Fit (fundo branco, logo no canto, título em caixa alta).
// O slide é desenhado num "palco" fixo de 1920x1080 e escalado para caber no espaço disponível.
// Dois modos de posição: automático (títulos e blocos empilhados) e livre (cada elemento tem x/y/largura; no editor dá para arrastar).
import React, { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { congelarSlide, type Bloco, type BlocoGrafico, type BlocoProgresso, type BlocoTabela, type Caixa, type Estilo, type FormatoGrafico, type Medidas, type Pos, type Slide } from "../../lib/apresentacao";

export const LARGURA = 1920;
export const ALTURA = 1080;
const FONTE = "Poppins, 'Segoe UI', Roboto, Arial, sans-serif";
const TAM_TEXTO = { p: 28, m: 34, g: 44 } as const;
const COR_TEXTO = { normal: "#222222", vermelho: "#e60000", cinza: "#666666" } as const;

/** Ligação com o editor: elemento selecionado e como avisar de seleção/mudança. */
export interface EdicaoSlide { selecionado: string | null; onSelecionar: (id: string | null) => void; onMudar: (s: Slide) => void }

// Formatação por elemento: o editor grava fonte/tamanho/cor/negrito/alinhamento em variáveis CSS do elemento; cada texto abaixo
// usa o valor padrão do modelo como reserva (var(--x, padrão)), então sem formatação nada muda.
const fs = (n: number) => `calc(${n}px * var(--k, 1))`;
const vcor = (c: string) => `var(--cor, ${c})`;
const vpeso = (w: number) => `var(--fw, ${w})`;
const valign = (padrao: string) => `var(--al, ${padrao})` as CSSProperties["textAlign"];
function varsDe(e?: Estilo): CSSProperties {
  if (!e) return {};
  const o: Record<string, string | number> = {};
  if (e.fonte) o.fontFamily = e.fonte;
  if (e.tamanho) o["--k"] = e.tamanho;
  if (e.negrito !== undefined) o["--fw"] = e.negrito ? 700 : 400;
  if (e.italico) o.fontStyle = "italic";
  if (e.cor) o["--cor"] = e.cor;
  if (e.alinhar) o["--al"] = e.alinhar;
  return o as CSSProperties;
}

const num = (v: number, max = 2) => v.toLocaleString("pt-BR", { maximumFractionDigits: max });
/** Valor completo: "R$ 57.586,95", "12,3%", "1.250". */
export function formatarCheio(v: number, f: FormatoGrafico): string {
  if (f === "pct") return `${num(v, 1)}%`;
  if (f === "moeda") return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return num(v, 2);
}
/** Valor curto para rótulos de gráfico: "R$ 1,2 mi", "R$ 850 mil". */
export function formatarCurto(v: number, f: FormatoGrafico): string {
  if (f === "pct") return `${num(v, 1)}%`;
  const a = Math.abs(v);
  const t = a >= 1e6 ? `${num(v / 1e6, 2)} mi` : a >= 1e4 ? `${num(v / 1e3, 0)} mil` : a >= 1e3 ? `${num(v / 1e3, 1)} mil` : num(v, 0);
  return f === "moeda" ? `R$ ${t}` : t;
}

function TabelaView({ b }: { b: BlocoTabela }) {
  const n = Math.max(b.colunas.length, ...b.linhas.map((l) => l.length), 1);
  const alinhar = (i: number) => (i === 0 ? "left" : "right") as CSSProperties["textAlign"];
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: fs(26), color: vcor("#222"), tableLayout: "auto" }}>
      <thead>
        <tr>{Array.from({ length: n }, (_, i) => (
          <th key={i} style={{ textAlign: alinhar(i), padding: "9px 18px", fontSize: fs(22), fontWeight: vpeso(700), textTransform: "uppercase", letterSpacing: 0.5, color: vcor("#666"), borderBottom: "3px solid #222", whiteSpace: "nowrap" }}>{b.colunas[i] ?? ""}</th>
        ))}</tr>
      </thead>
      <tbody>
        {b.linhas.map((l, r) => {
          const ult = b.destacarUltima && r === b.linhas.length - 1;
          return (
            <tr key={r} style={ult ? { background: "#f1f1f1" } : undefined}>
              {Array.from({ length: n }, (_, i) => (
                <td key={i} style={{ textAlign: alinhar(i), padding: "9px 18px", borderBottom: "1px solid #dcdcdc", borderTop: ult ? "2px solid #222" : undefined, fontWeight: ult ? 700 : i === 0 ? vpeso(600) : vpeso(400), whiteSpace: i === 0 ? "normal" : "nowrap" }}>{l[i] ?? ""}</td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ProgressoView({ b }: { b: BlocoProgresso }) {
  const pct = b.meta > 0 ? (b.atual / b.meta) * 100 : 0;
  return (
    <div>
      <div style={{ fontSize: fs(28), fontWeight: 300, color: vcor("#666"), textTransform: "uppercase", letterSpacing: 0.5 }}>{b.rotulo}</div>
      <div style={{ fontSize: fs(58), fontWeight: vpeso(700), color: vcor("#111"), margin: "6px 0 18px", lineHeight: 1.15 }}>
        {formatarCheio(b.atual, b.formato)} <span style={{ fontSize: fs(34), fontWeight: 300, color: "#666" }}>de {formatarCheio(b.meta, b.formato)}</span>
      </div>
      <div style={{ position: "relative", height: 56, background: "#e4e4e4", borderRadius: 28, overflow: "hidden" }}>
        <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: "100%", background: "#111", borderRadius: 28 }} />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", paddingLeft: 26, color: pct >= 8 ? "#fff" : "#111", fontSize: 28, fontWeight: 700 }}>{num(pct, 1)}%</div>
      </div>
      {b.texto && <div style={{ fontSize: fs(28), color: vcor("#444"), marginTop: 16, lineHeight: 1.4, whiteSpace: "pre-wrap" }}>{b.texto}</div>}
    </div>
  );
}

function GraficoView({ b }: { b: BlocoGrafico }) {
  const W = 1684, H = 540, ml = 24, mr = 24, topo = 70, base = H - 56;
  const n = Math.max(b.rotulos.length, 1), m = Math.max(b.series.length, 1);
  const maximo = Math.max(1, ...b.series.flatMap((x) => x.valores.map((v) => (Number.isFinite(v) ? v : 0))));
  const gw = (W - ml - mr) / n, alturaPlot = base - topo;
  const y = (v: number) => base - (Math.max(0, v) / maximo) * alturaPlot;
  const barW = Math.min(72, (gw * 0.72) / m);
  const rotulosValor = gw / m >= 64;
  const cx = (i: number) => ml + gw * i + gw / 2;
  let legX = ml;
  return (
    <div style={{ width: "100%" }}>
      {b.titulo && <div style={{ fontSize: fs(34), fontWeight: vpeso(700), color: vcor("#222"), marginBottom: 8 }}>{b.titulo}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block", fontFamily: "inherit" }}>
        {b.series.map((sr, k) => { const x = legX; legX += 60 + sr.nome.length * 15; return (
          <g key={k}><rect x={x} y={14} width={26} height={26} rx={4} fill={sr.cor} /><text x={x + 38} y={35} fontSize={24} fill="#333">{sr.nome}</text></g>
        ); })}
        {[0, 0.5, 1].map((t, i) => <line key={i} x1={ml} x2={W - mr} y1={base - t * alturaPlot} y2={base - t * alturaPlot} stroke={t === 0 ? "#555" : "#e2e2e2"} strokeWidth={t === 0 ? 2 : 1} />)}
        {b.estilo === "barras" && b.series.map((sr, k) => sr.valores.slice(0, n).map((v, i) => {
          const h = Math.max(0, base - y(v)); const x = cx(i) - (barW * m) / 2 + k * barW;
          return (
            <g key={`${k}-${i}`}>
              <rect x={x + 2} y={base - h} width={Math.max(1, barW - 4)} height={h} rx={5} fill={sr.cor} />
              {rotulosValor && v > 0 && <text x={x + barW / 2} y={base - h - 10} fontSize={20} textAnchor="middle" fill="#222" fontWeight={600}>{formatarCurto(v, b.formato)}</text>}
            </g>
          );
        }))}
        {b.estilo === "linha" && b.series.map((sr, k) => (
          <g key={k}>
            <polyline fill="none" stroke={sr.cor} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" points={sr.valores.slice(0, n).map((v, i) => `${cx(i)},${y(v)}`).join(" ")} />
            {sr.valores.slice(0, n).map((v, i) => (
              <g key={i}>
                <circle cx={cx(i)} cy={y(v)} r={8} fill="#fff" stroke={sr.cor} strokeWidth={4} />
                {rotulosValor && v > 0 && <text x={cx(i)} y={y(v) - 18} fontSize={20} textAnchor="middle" fill="#222" fontWeight={600}>{formatarCurto(v, b.formato)}</text>}
              </g>
            ))}
          </g>
        ))}
        {b.rotulos.map((r, i) => <text key={i} x={cx(i)} y={base + 38} fontSize={24} textAnchor="middle" fill="#555">{r}</text>)}
      </svg>
    </div>
  );
}

function BlocoView({ b }: { b: Bloco }) {
  if (b.tipo === "tabela") return <TabelaView b={b} />;
  if (b.tipo === "grafico") return <GraficoView b={b} />;
  if (b.tipo === "progresso") return <ProgressoView b={b} />;
  if (b.tipo === "metricas") {
    const colunas = Math.min(Math.max(b.itens.length, 1), 4);
    const maior = Math.max(0, ...b.itens.map((i) => i.valor.length));   // mesmo tamanho para todos os valores do bloco (o maior define)
    const tamanhoValor = colunas >= 3 ? (maior <= 9 ? 58 : maior <= 13 ? 46 : 38) : 58;
    return (
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`, columnGap: 48, rowGap: 28 }}>
        {b.itens.map((it, i) => (
          <div key={i} style={{ minWidth: 0, textAlign: valign("left") }}>
            <div style={{ fontSize: fs(28), fontWeight: vpeso(300), color: vcor("#666"), textTransform: "uppercase", letterSpacing: 0.5 }}>{it.rotulo}</div>
            <div style={{ fontSize: fs(tamanhoValor), fontWeight: vpeso(700), color: vcor("#111"), marginTop: 6, lineHeight: 1.15, overflowWrap: "anywhere" }}>{it.valor}</div>
          </div>
        ))}
      </div>
    );
  }
  if (b.tipo === "texto") {
    const alinhar = b.centralizar ? "center" : "left";
    return (
      <div style={{ textAlign: valign(alinhar), maxWidth: b.centralizar ? 1500 : undefined, margin: b.centralizar ? "0 auto" : undefined }}>
        {b.titulo && <div style={{ fontSize: fs(40), fontWeight: vpeso(700), color: vcor("#222"), marginBottom: 14 }}>{b.titulo}</div>}
        {b.texto && <div style={{ fontSize: fs(TAM_TEXTO[b.tamanho]), fontWeight: vpeso(b.cor === "vermelho" ? 700 : 400), color: vcor(COR_TEXTO[b.cor]), whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{b.texto}</div>}
      </div>
    );
  }
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", gap: 24, alignItems: "stretch", width: "100%", height: "100%" }}>
      {b.urls.map((u, i) => (
        <div key={i} data-img-i={i} style={{ flex: "1 1 0", minWidth: 0, minHeight: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt="" draggable={false} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }} />
        </div>
      ))}
      {b.urls.length === 0 && <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#bbb", fontSize: 30, border: "3px dashed #ddd", borderRadius: 16 }}>imagens aparecem aqui</div>}
    </div>
  );
}

function Cabecalho() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/bestfit-logo.png" alt="bestfit" draggable={false} style={{ position: "absolute", top: 26, right: 128, height: 56 }} />
      <div style={{ position: "absolute", top: 110, left: 0, right: 0, height: 2, background: "#9a9a9a" }} />
    </>
  );
}

/** O slide em tamanho "real" (1920x1080). Com `ed`, os elementos ficam selecionáveis (contorno + alça de tamanho). */
export function SlideCanvas({ slide, ed }: { slide: Slide; ed?: EdicaoSlide }) {
  const base: CSSProperties = { position: "relative", width: LARGURA, height: ALTURA, background: "#fff", color: "#222", fontFamily: FONTE, overflow: "hidden" };
  const pos = slide.posicoes || {};
  const estiloEdicao = ed ? <style>{".sl-ed [data-el]{cursor:move}.sl-ed [data-el]:hover{outline:3px dashed rgba(99,102,241,.6);outline-offset:2px}"}</style> : null;

  /** Elemento arrastável: com posição própria vai para o palco (absoluto); senão fica no fluxo do layout automático. */
  const el = (id: string, node: ReactNode, estiloAuto: CSSProperties = {}): { id: string; livre: boolean; node: ReactNode } => {
    const p: Pos | undefined = pos[id];
    const selecionado = !!ed && ed.selecionado === id;
    const estilo: CSSProperties = p ? { position: "absolute", left: p.x, top: p.y, width: p.w, height: p.h } : { position: "relative", ...estiloAuto };
    return {
      id, livre: !!p,
      node: (
        <div key={id} data-el={id} style={{ ...estilo, ...varsDe(slide.estilos?.[id]), boxSizing: "border-box", outline: selecionado ? "5px solid #6366f1" : undefined, outlineOffset: 2 }}>
          {node}
          {selecionado && <div data-handle style={{ position: "absolute", right: -18, bottom: -18, width: 34, height: 34, background: "#6366f1", border: "5px solid #fff", borderRadius: 10, cursor: "nwse-resize", zIndex: 5, boxShadow: "0 2px 6px rgba(0,0,0,.4)" }} />}
        </div>
      ),
    };
  };

  if (slide.layout === "imagem") {
    return (
      <div style={base}>
        {slide.imagem && /* eslint-disable-next-line @next/next/no-img-element */
          <img src={slide.imagem} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
      </div>
    );
  }

  if (slide.layout === "capa") {
    const t = el("titulo", <div style={{ textAlign: valign("center"), fontSize: fs(44), fontWeight: vpeso(700), color: vcor("#000") }}>{slide.titulo}</div>, { position: "absolute", top: 770, left: 100, right: 100 });
    const s = el("subtitulo", <div style={{ textAlign: valign("center"), fontSize: fs(44), fontWeight: vpeso(300), letterSpacing: "0.22em", color: vcor("#000") }}>{slide.subtitulo}</div>, { position: "absolute", top: 860, left: 100, right: 100 });
    return (
      <div style={base} className={ed ? "sl-ed" : undefined}>
        {estiloEdicao}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bestfit-logo.png" alt="bestfit" draggable={false} style={{ position: "absolute", top: 300, left: "50%", transform: "translateX(-50%)", width: 600 }} />
        {t.node}{s.node}
      </div>
    );
  }

  if (slide.layout === "secao") {
    const t = el("titulo", <div style={{ textAlign: valign("center"), fontSize: fs(64), fontWeight: vpeso(700), color: vcor("#222"), lineHeight: 1.15 }}>{slide.titulo}</div>, { position: "absolute", left: 118, right: 118, top: 600, transform: "translateY(-50%)" });
    return (
      <div style={base} className={ed ? "sl-ed" : undefined}>
        {estiloEdicao}
        <Cabecalho />
        {t.node}
      </div>
    );
  }

  // conteúdo
  const tituloGrande = slide.titulo.length <= 38;
  const t = el("titulo", <div style={{ textAlign: valign("left"), fontSize: fs(tituloGrande ? 58 : 44), fontWeight: vpeso(700), color: vcor("#222"), lineHeight: 1.1 }}>{slide.titulo}</div>);
  const s = slide.subtitulo ? el("subtitulo", <div style={{ textAlign: valign("left"), fontSize: fs(34), fontWeight: vpeso(700), color: vcor("#000") }}>{slide.subtitulo}</div>, { marginTop: 12 }) : null;
  const blocos = slide.blocos.map((b) => el(b.id, <BlocoView b={b} />, b.tipo === "imagens" ? { flex: 1, minHeight: 0, display: "flex" } : {}));
  const todos = [...blocos, t, ...(s ? [s] : [])];   // na posição livre, título e subtítulo ficam por cima dos blocos
  const cabecalhoFluxo = [t, s].filter((x): x is NonNullable<typeof x> => !!x && !x.livre);
  const blocosFluxo = blocos.filter((x) => !x.livre);
  return (
    <div style={base} className={ed ? "sl-ed" : undefined}>
      {estiloEdicao}
      <Cabecalho />
      {cabecalhoFluxo.length > 0 && <div style={{ position: "absolute", top: 136, left: 118, right: 118 }}>{cabecalhoFluxo.map((x) => x.node)}</div>}
      {blocosFluxo.length > 0 && (
        <div style={{ position: "absolute", top: slide.subtitulo ? 300 : 250, bottom: 60, left: 118, right: 118, display: "flex", flexDirection: "column", gap: 44, overflow: ed ? "visible" : "hidden" }}>
          {blocosFluxo.map((x) => x.node)}
        </div>
      )}
      {todos.filter((x) => x.livre).map((x) => x.node)}
    </div>
  );
}

const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

interface Arrasto { modo: "mover" | "redim"; id: string; imgI: number; x0: number; y0: number; base: Slide | null; orig: Pos | null }

/** Slide escalado para caber no espaço: `preencher` usa o contêiner inteiro (tela cheia); senão ocupa a largura em 16:9. Com `edicao`, dá para arrastar/redimensionar. */
function SlideFitBase({ slide, preencher = false, className = "", fundo = "#fff", edicao }: { slide: Slide; preencher?: boolean; className?: string; fundo?: string; edicao?: EdicaoSlide }) {
  const ref = useRef<HTMLDivElement>(null);
  const palcoRef = useRef<HTMLDivElement>(null);
  const [caixa, setCaixa] = useState({ w: 0, h: 0 });
  const arrasto = useRef<Arrasto | null>(null);

  useEffect(() => {
    const e = ref.current;
    if (!e) return;
    const medirContainer = () => setCaixa({ w: e.clientWidth, h: e.clientHeight });
    medirContainer();
    const ro = new ResizeObserver(medirContainer);
    ro.observe(e);
    return () => ro.disconnect();
  }, []);

  const escala = preencher ? Math.min(caixa.w / LARGURA, caixa.h / ALTURA) : caixa.w / LARGURA;
  const esquerda = (caixa.w - LARGURA * escala) / 2;
  const topo = preencher ? (caixa.h - ALTURA * escala) / 2 : 0;
  const estado = useRef({ escala, slide, edicao });
  estado.current = { escala, slide, edicao };

  /** Mede (em coordenadas do palco 1920x1080) onde cada elemento está agora. */
  const medir = (): Medidas => {
    const palco = palcoRef.current!;
    const r0 = palco.getBoundingClientRect();
    const k = estado.current.escala || 1;
    const para = (e: Element): Caixa => { const r = e.getBoundingClientRect(); return { x: (r.left - r0.left) / k, y: (r.top - r0.top) / k, w: r.width / k, h: r.height / k }; };
    const m: Medidas = { el: {}, img: {} };
    palco.querySelectorAll("[data-el]").forEach((e) => {
      const id = (e as HTMLElement).dataset.el!;
      m.el[id] = para(e);
      const imgs = Array.from(e.querySelectorAll("[data-img-i]"));
      if (imgs.length > 1) m.img[id] = imgs.map(para);
    });
    return m;
  };

  const aoPressionar = (e: React.PointerEvent<HTMLDivElement>) => {
    const { edicao: ed } = estado.current;
    if (!ed || e.button !== 0) return;
    const alvo = e.target as HTMLElement;
    const elemento = alvo.closest("[data-el]") as HTMLElement | null;
    if (!elemento) { ed.onSelecionar(null); return; }
    const imagem = alvo.closest("[data-img-i]") as HTMLElement | null;
    const id = elemento.dataset.el!;
    ed.onSelecionar(id);
    arrasto.current = { modo: alvo.closest("[data-handle]") ? "redim" : "mover", id, imgI: imagem ? Number(imagem.dataset.imgI) : 0, x0: e.clientX, y0: e.clientY, base: null, orig: null };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const aoMover = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrasto.current;
    const { edicao: ed, escala: k, slide: atual } = estado.current;
    if (!a || !ed || !k) return;
    if (!a.base) {   // só "congela" o layout quando de fato começa a arrastar (um clique simples só seleciona)
      if (Math.abs(e.clientX - a.x0) + Math.abs(e.clientY - a.y0) < 4) return;
      let base = atual;
      if (!base.posicoes) {
        const r = congelarSlide(base, medir());
        base = r.slide;
        a.id = r.ids[a.id]?.[a.imgI] ?? a.id;
        ed.onSelecionar(a.id);
      }
      a.base = base; a.orig = base.posicoes?.[a.id] ?? null;
      if (!a.orig) { arrasto.current = null; return; }
    }
    const dx = (e.clientX - a.x0) / k, dy = (e.clientY - a.y0) / k;
    const o = a.orig!;
    const nova: Pos = a.modo === "mover"
      ? { ...o, x: Math.round(limitar(o.x + dx, -200, LARGURA - 60)), y: Math.round(limitar(o.y + dy, -100, ALTURA - 40)) }
      : { ...o, w: Math.round(Math.max(80, o.w + dx)), ...(o.h !== undefined ? { h: Math.round(Math.max(60, o.h + dy)) } : {}) };
    ed.onMudar({ ...a.base, posicoes: { ...a.base.posicoes, [a.id]: nova } });
  };

  const aoSoltar = (e: React.PointerEvent<HTMLDivElement>) => {
    arrasto.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const editavel = !!edicao;
  return (
    <div ref={ref} className={className}
      onPointerDown={editavel ? aoPressionar : undefined} onPointerMove={editavel ? aoMover : undefined} onPointerUp={editavel ? aoSoltar : undefined} onPointerCancel={editavel ? aoSoltar : undefined}
      style={{ ...(preencher ? { width: "100%", height: "100%" } : { width: "100%", aspectRatio: "16 / 9" }), position: "relative", background: fundo, overflow: "hidden", ...(editavel ? { touchAction: "none", userSelect: "none" } : {}) }}>
      {escala > 0 && (
        <div ref={palcoRef} data-palco-slide style={{ position: "absolute", left: esquerda, top: topo, width: LARGURA, height: ALTURA, transform: `scale(${escala})`, transformOrigin: "top left" }}>
          <SlideCanvas slide={slide} ed={edicao} />
        </div>
      )}
    </div>
  );
}

export const SlideFit = memo(SlideFitBase);
