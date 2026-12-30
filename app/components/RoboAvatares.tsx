"use client";
// Personagens do robô (todos no mesmo estilo do robozinho: rosto de tela escura, olhos que piscam, flutuam e acenam).
// Feliz: sorri e acena. Pensativo: olha para cima, boca de lado e balõezinhos de pensamento. Nunca zangado.
import React from "react";
import { CORES, nomeDoAvatar, type AvatarId, type HumorRobo } from "../../lib/roboAvatar";

type Pele = { cabeca: string; borda: string; corpo: string; membro: string; mao: string; pe: string };
type Partes = {
  pele: Pele;
  atras?: React.ReactNode;                                // cauda, asas (fica atrás do corpo)
  atrasCabeca?: React.ReactNode;                          // orelhas, chifres (fica atrás da cabeça)
  topo?: React.ReactNode;                                 // laço, antenas, listras (por cima da cabeça)
  rosto?: (c: (typeof CORES)[HumorRobo], pensa: boolean) => React.ReactNode;   // focinho, nariz, bigodes (por cima da tela)
  olhos?: (c: (typeof CORES)[HumorRobo], pensa: boolean) => React.ReactNode;   // troca os olhos
  boca?: (c: (typeof CORES)[HumorRobo], pensa: boolean) => React.ReactNode;    // troca a boca
  largura?: { x: number; w: number };                     // cabeça mais larga (etezinho)
};

function Olhos({ c, pensa, cilios }: { c: (typeof CORES)[HumorRobo]; pensa: boolean; cilios?: boolean }) {
  return (
    <g className="robo-olhos">
      <ellipse cx="48" cy="48" rx="6.5" ry="8" fill={c.olho} />
      <ellipse cx="72" cy="48" rx="6.5" ry="8" fill={c.olho} />
      <circle cx={pensa ? 51 : 49.5} cy={pensa ? 43.5 : 46} r="2.4" fill={c.corpo} />
      <circle cx={pensa ? 75 : 73.5} cy={pensa ? 43.5 : 46} r="2.4" fill={c.corpo} />
      {cilios && (<g stroke={c.olho} strokeWidth="1.8" strokeLinecap="round">
        <line x1="41.5" y1="44" x2="38" y2="41.5" /><line x1="41" y1="49" x2="37" y2="49" />
        <line x1="78.5" y1="44" x2="82" y2="41.5" /><line x1="79" y1="49" x2="83" y2="49" />
      </g>)}
    </g>
  );
}
const Sorriso = ({ c, pensa }: { c: (typeof CORES)[HumorRobo]; pensa: boolean }) => pensa
  ? <path d="M53 61 Q58 59 62 61 T69 60" fill="none" stroke={c.olho} strokeWidth="2.4" strokeLinecap="round" />
  : <path d="M52 58 Q60 66 68 58" fill="none" stroke={c.olho} strokeWidth="2.4" strokeLinecap="round" />;

function Cara({ p, c, pensa, cilios }: { p: Partes; c: (typeof CORES)[HumorRobo]; pensa: boolean; cilios?: boolean }) {
  return (<>
    <rect x="32" y="32" width="56" height="34" rx="15" fill="#0f172a" />
    {p.olhos ? p.olhos(c, pensa) : <Olhos c={c} pensa={pensa} cilios={cilios} />}
    {p.boca ? p.boca(c, pensa) : <Sorriso c={c} pensa={pensa} />}
    {p.rosto?.(c, pensa)}
  </>);
}

function Balões({ c }: { c: (typeof CORES)[HumorRobo] }) {
  return (<g fill={c.brilho}>
    <circle cx="100" cy="24" r="2" className="robo-pensa" />
    <circle cx="107" cy="16" r="3" className="robo-pensa robo-pensa2" />
    <circle cx="114" cy="6" r="4" className="robo-pensa robo-pensa3" />
  </g>);
}

function Personagem({ p, humor, acenando, largura, avatar, cilios }: { p: Partes; humor: HumorRobo; acenando: boolean; largura: number; avatar: AvatarId; cilios?: boolean }) {
  const c = CORES[humor], pensa = humor === "pensativo", s = p.pele;
  return (
    <svg data-robo-svg data-robo-avatar={avatar} data-robo-humor={humor} viewBox="0 0 120 150" width={largura} height={(largura * 150) / 120} role="img" aria-label={nomeDoAvatar(avatar)} className="robo-flutua">
      <ellipse cx="60" cy="144" rx="26" ry="4" fill="#000" opacity="0.25" className="robo-sombra" />
      {p.atras}
      {/* braço parado */}
      <rect x="95" y="78" width="9" height="28" rx="4.5" fill={s.membro} transform="rotate(-8 99 80)" />
      <circle cx="102" cy="108" r="6" fill={s.mao} />
      {/* corpo */}
      <rect x="34" y="72" width="52" height="46" rx="14" fill={s.corpo} />
      <rect x="34" y="72" width="52" height="46" rx="14" fill="none" stroke={s.borda} strokeWidth="2" />
      <rect x="46" y="84" width="28" height="18" rx="6" fill="#0f172a" />
      <circle cx="54" cy="93" r="3" fill={c.corpo} className="robo-luz" />
      <circle cx="62" cy="93" r="3" fill={c.brilho} className="robo-luz robo-luz2" />
      <circle cx="70" cy="93" r="3" fill={c.corpo} className="robo-luz robo-luz3" />
      <rect x="48" y="108" width="24" height="3" rx="1.5" fill={s.borda} />
      {/* pernas */}
      <rect x="44" y="116" width="10" height="16" rx="5" fill={s.membro} />
      <rect x="66" y="116" width="10" height="16" rx="5" fill={s.membro} />
      <ellipse cx="49" cy="133" rx="9" ry="5" fill={s.pe} />
      <ellipse cx="71" cy="133" rx="9" ry="5" fill={s.pe} />
      {/* cabeça */}
      {p.atrasCabeca}
      <rect x="24" y="22" width="72" height="54" rx="22" fill={s.cabeca} stroke={s.borda} strokeWidth="2" />
      {p.topo}
      <Cara p={p} c={c} pensa={pensa} cilios={cilios} />
      <circle cx="37" cy="58" r="3" fill={c.corpo} opacity="0.55" />
      <circle cx="83" cy="58" r="3" fill={c.corpo} opacity="0.55" />
      {pensa && <Balões c={c} />}
      {/* braço que acena (ombro em 30,82) */}
      <g className={acenando && !pensa ? "robo-braco-acena" : ""} style={{ transformOrigin: "30px 82px", transformBox: "view-box" as any }}>
        <rect x="18" y={pensa ? 76 : 52} width="9" height={pensa ? 30 : 32} rx="4.5" fill={s.membro} transform={pensa ? "rotate(8 22 80)" : undefined} />
        {!pensa && (<>
          <circle cx="22.5" cy="50" r="7" fill={s.mao} stroke={s.borda} strokeWidth="1.5" />
          <rect x="19" y="43" width="2.6" height="6" rx="1.3" fill={s.borda} />
          <rect x="22.2" y="42" width="2.6" height="7" rx="1.3" fill={s.borda} />
          <rect x="25.4" y="43" width="2.6" height="6" rx="1.3" fill={s.borda} />
        </>)}
        {pensa && <circle cx="21" cy="108" r="6" fill={s.mao} />}
      </g>
    </svg>
  );
}

const rabo = (d: string, cor: string, ponta?: React.ReactNode) => (
  <g className="robo-rabo" style={{ transformOrigin: "84px 112px", transformBox: "view-box" as any }}>
    <path d={d} fill="none" stroke={cor} strokeWidth="9" strokeLinecap="round" />{ponta}
  </g>
);

// ---------- Robozinha: laço rosa, cílios e coraçãozinho na antena ----------
const ROBOZINHA: Partes = {
  pele: { cabeca: "#fdf2f8", borda: "#f9a8d4", corpo: "#fbcfe8", membro: "#f9a8d4", mao: "#fce7f3", pe: "#ec4899" },
  atrasCabeca: (<g>
    <rect x="17" y="40" width="7" height="16" rx="3.5" fill="#f9a8d4" /><rect x="96" y="40" width="7" height="16" rx="3.5" fill="#f9a8d4" />
    <line x1="60" y1="22" x2="60" y2="11" stroke="#f9a8d4" strokeWidth="3" strokeLinecap="round" />
  </g>),
  topo: (<g>
    <path d="M60 11 C54 3 47 8 52 13 C54 15 58 15 60 14 C62 15 66 15 68 13 C73 8 66 3 60 11 Z" fill="#ec4899" className="robo-antena" />
    <g transform="translate(78 26)"><path d="M0 0 L-13 -8 L-13 8 Z" fill="#ec4899" /><path d="M0 0 L13 -8 L13 8 Z" fill="#ec4899" /><circle r="4.5" fill="#f472b6" stroke="#be185d" strokeWidth="1" /></g>
  </g>),
};

// ---------- Dragãozinho: chifres, asinhas, cauda e narinas ----------
const DRAGAO: Partes = {
  pele: { cabeca: "#dcfce7", borda: "#16a34a", corpo: "#86efac", membro: "#4ade80", mao: "#bbf7d0", pe: "#16a34a" },
  atras: (<g>
    <path d="M36 80 C20 66 8 70 6 84 C14 80 18 84 20 92 C26 86 30 88 34 96 Z" fill="#22c55e" stroke="#16a34a" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M84 80 C100 66 112 70 114 84 C106 80 102 84 100 92 C94 86 90 88 86 96 Z" fill="#22c55e" stroke="#16a34a" strokeWidth="1.6" strokeLinejoin="round" />
    {rabo("M84 112 C102 116 108 126 114 118", "#4ade80", <path d="M110 112 L120 118 L110 124 Z" fill="#facc15" />)}
  </g>),
  atrasCabeca: (<g>
    <path d="M36 28 L32 8 L48 24 Z" fill="#fde68a" stroke="#d97706" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M84 28 L88 8 L72 24 Z" fill="#fde68a" stroke="#d97706" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M24 42 L14 48 L24 56 Z" fill="#4ade80" stroke="#16a34a" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M96 42 L106 48 L96 56 Z" fill="#4ade80" stroke="#16a34a" strokeWidth="1.4" strokeLinejoin="round" />
  </g>),
  topo: (<g fill="#facc15"><path d="M54 24 L57 17 L60 24 Z" /><path d="M60 24 L63 15 L66 24 Z" /><path d="M66 24 L69 17 L72 24 Z" opacity="0" /></g>),
  rosto: () => (<g fill="#4ade80" opacity="0.9"><circle cx="57" cy="54.5" r="1.2" /><circle cx="63" cy="54.5" r="1.2" /></g>),
};

// ---------- Etezinho: pele verde, duas antenas e olhos grandes ----------
const ETE: Partes = {
  pele: { cabeca: "#ecfccb", borda: "#65a30d", corpo: "#bef264", membro: "#a3e635", mao: "#d9f99d", pe: "#4d7c0f" },
  atrasCabeca: (<g>
    <line x1="44" y1="24" x2="38" y2="9" stroke="#65a30d" strokeWidth="3" strokeLinecap="round" />
    <line x1="76" y1="24" x2="82" y2="9" stroke="#65a30d" strokeWidth="3" strokeLinecap="round" />
  </g>),
  topo: (<g>
    <circle cx="37" cy="8" r="5" fill="#a3e635" stroke="#65a30d" strokeWidth="1.5" className="robo-antena" /><circle cx="83" cy="8" r="5" fill="#a3e635" stroke="#65a30d" strokeWidth="1.5" className="robo-antena" />
    <circle cx="37" cy="8" r="1.8" fill="#ecfccb" /><circle cx="83" cy="8" r="1.8" fill="#ecfccb" />
  </g>),
  olhos: (c, pensa) => (
    <g className="robo-olhos">
      <ellipse cx="46" cy="47" rx="8.5" ry="10" fill={c.olho} transform="rotate(-14 46 47)" />
      <ellipse cx="74" cy="47" rx="8.5" ry="10" fill={c.olho} transform="rotate(14 74 47)" />
      <circle cx={pensa ? 49 : 47.5} cy={pensa ? 42.5 : 45} r="3.4" fill={c.corpo} />
      <circle cx={pensa ? 77 : 75.5} cy={pensa ? 42.5 : 45} r="3.4" fill={c.corpo} />
    </g>),
  boca: (c, pensa) => pensa
    ? <path d="M55 61 Q59 59.5 62 61 T67 60.5" fill="none" stroke={c.olho} strokeWidth="2.2" strokeLinecap="round" />
    : <path d="M54 59 Q60 64 66 59" fill="none" stroke={c.olho} strokeWidth="2.2" strokeLinecap="round" />,
};

// ---------- Cachorrinho: orelhas caídas, focinho, língua e rabinho que abana ----------
const CACHORRO: Partes = {
  pele: { cabeca: "#fef3c7", borda: "#b45309", corpo: "#fcd9a8", membro: "#d6a066", mao: "#fde7c3", pe: "#92400e" },
  atras: rabo("M84 112 C98 110 104 100 102 90", "#d6a066"),
  atrasCabeca: (<g>
    <path d="M26 30 C10 28 8 52 14 66 C22 70 28 60 28 48 Z" fill="#a16207" stroke="#78350f" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M94 30 C110 28 112 52 106 66 C98 70 92 60 92 48 Z" fill="#a16207" stroke="#78350f" strokeWidth="1.6" strokeLinejoin="round" />
  </g>),
  topo: <ellipse cx="78" cy="30" rx="11" ry="5.5" fill="#d6a066" opacity="0.75" />,
  rosto: (c, pensa) => (<g>
    <ellipse cx="60" cy="58.5" rx="15" ry="8.5" fill="#fde7c3" />
    <path d="M55.5 53 Q60 50.5 64.5 53 Q64 57 60 58 Q56 57 55.5 53 Z" fill="#292524" /><ellipse cx="58.6" cy="52.6" rx="1.5" ry="0.8" fill="#a8a29e" />
    {!pensa && <path d="M58 64 Q60 70 63 64 Z" fill="#fb7185" />}
  </g>),
  boca: (_c, pensa) => pensa
    ? <path d="M53 62 Q58 60.5 61 62 T68 61" fill="none" stroke="#292524" strokeWidth="2" strokeLinecap="round" />
    : <path d="M60 58 L60 61 M52 61 Q56 66 60 61 Q64 66 68 61" fill="none" stroke="#292524" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
};

// ---------- Gatinho: orelhas de ponta, bigodes, listras e rabo ----------
const GATO: Partes = {
  pele: { cabeca: "#ffedd5", borda: "#ea580c", corpo: "#fdba74", membro: "#fb923c", mao: "#fed7aa", pe: "#c2410c" },
  atras: rabo("M84 112 C102 112 108 98 104 84", "#fb923c", <circle cx="104" cy="84" r="4.6" fill="#ffedd5" />),
  atrasCabeca: (<g>
    <path d="M27 36 L30 6 L54 24 Z" fill="#fdba74" stroke="#ea580c" strokeWidth="2" strokeLinejoin="round" /><path d="M32 28 L33.5 14 L45 24 Z" fill="#fda4af" />
    <path d="M93 36 L90 6 L66 24 Z" fill="#fdba74" stroke="#ea580c" strokeWidth="2" strokeLinejoin="round" /><path d="M88 28 L86.5 14 L75 24 Z" fill="#fda4af" />
  </g>),
  topo: (<g stroke="#fb923c" strokeWidth="2.6" strokeLinecap="round"><line x1="52" y1="26" x2="53" y2="31" /><line x1="60" y1="25" x2="60" y2="31" /><line x1="68" y1="26" x2="67" y2="31" /></g>),
  rosto: () => (<g>
    <path d="M57 53.5 L63 53.5 L60 57 Z" fill="#fda4af" />
    <g stroke="#ea580c" strokeWidth="1.6" strokeLinecap="round" opacity="0.9">
      <line x1="30" y1="60" x2="14" y2="56" /><line x1="30" y1="64" x2="14" y2="66" />
      <line x1="90" y1="60" x2="106" y2="56" /><line x1="90" y1="64" x2="106" y2="66" />
    </g>
  </g>),
  boca: (c, pensa) => pensa
    ? <path d="M54 62 Q58 60.5 61 62 T67 61" fill="none" stroke={c.olho} strokeWidth="2.2" strokeLinecap="round" />
    : <path d="M60 57 L60 59.5 M53 59.5 Q56.5 64.5 60 59.5 Q63.5 64.5 67 59.5" fill="none" stroke={c.olho} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
};

// ---------- Robozinha bruxa: chapéu pontudo com estrela, vassoura e cílios ----------
const BRUXA: Partes = {
  pele: { cabeca: "#f3e8ff", borda: "#7e22ce", corpo: "#d8b4fe", membro: "#c084fc", mao: "#f3e8ff", pe: "#581c87" },
  atras: (<g>
    <line x1="106" y1="64" x2="100" y2="134" stroke="#92400e" strokeWidth="3.4" strokeLinecap="round" />
    <path d="M92 130 L110 128 L116 146 L88 147 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="1.4" strokeLinejoin="round" />
    <line x1="97" y1="133" x2="95" y2="145" stroke="#b45309" strokeWidth="1.2" /><line x1="103" y1="132" x2="102" y2="146" stroke="#b45309" strokeWidth="1.2" /><line x1="109" y1="131" x2="109" y2="146" stroke="#b45309" strokeWidth="1.2" />
    <rect x="91" y="127" width="20" height="5" rx="2.5" fill="#7e22ce" />
  </g>),
  atrasCabeca: (<g>
    <rect x="17" y="40" width="7" height="16" rx="3.5" fill="#c084fc" /><rect x="96" y="40" width="7" height="16" rx="3.5" fill="#c084fc" />
  </g>),
  topo: (<g>
    <path d="M42 26 C45 15 52 8 64 4 C69 2.5 74 4 77 8 C72 7 69 10 70 14 C72 18 77 22 80 26 Z" fill="#4c1d95" stroke="#2e1065" strokeWidth="1.4" strokeLinejoin="round" />
    <ellipse cx="60" cy="26" rx="36" ry="5.5" fill="#5b21b6" stroke="#2e1065" strokeWidth="1.4" />
    <path d="M44 23.5 Q60 28 78 23.5 L77.5 20 Q60 24.5 44.5 20 Z" fill="#facc15" />
    <path d="M60 11.5 L61.6 15 L65.4 15.4 L62.5 17.9 L63.4 21.6 L60 19.7 L56.6 21.6 L57.5 17.9 L54.6 15.4 L58.4 15 Z" fill="#fde68a" className="robo-antena" />
  </g>),
};

// ---------- Robô cavaleiro: capacete de aço com penacho, protetores laterais e escudo ----------
const CAVALEIRO: Partes = {
  pele: { cabeca: "#f1f5f9", borda: "#475569", corpo: "#cbd5e1", membro: "#94a3b8", mao: "#e2e8f0", pe: "#334155" },
  atras: (<g>
    <path d="M90 84 L116 84 L116 106 C116 116 108 122 103 126 C98 122 90 116 90 106 Z" fill="#2563eb" stroke="#1e3a8a" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M103 90 L105.6 96 L112 96.6 L107.2 100.8 L108.7 107 L103 103.7 L97.3 107 L98.8 100.8 L94 96.6 L100.4 96 Z" fill="#fde68a" />
  </g>),
  atrasCabeca: (<g>
    <path d="M24 38 L12 44 L12 62 L24 66 Z" fill="#94a3b8" stroke="#475569" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M96 38 L108 44 L108 62 L96 66 Z" fill="#94a3b8" stroke="#475569" strokeWidth="1.6" strokeLinejoin="round" />
  </g>),
  topo: (<g>
    <path d="M30 34 Q60 14 90 34 L90 38 Q60 20 30 38 Z" fill="#94a3b8" stroke="#475569" strokeWidth="1.6" strokeLinejoin="round" />
    <rect x="56" y="14" width="8" height="12" rx="3" fill="#64748b" stroke="#475569" strokeWidth="1.4" />
    <path d="M60 14 C58 4 66 -1 78 2 C74 4 72 7 74 11 C70 9 66 11 64 14 Z" fill="#f59e0b" stroke="#b45309" strokeWidth="1.3" strokeLinejoin="round" className="robo-antena" />
    <circle cx="36" cy="36" r="1.7" fill="#475569" /><circle cx="84" cy="36" r="1.7" fill="#475569" />
  </g>),
};

const PARTES: Record<Exclude<AvatarId, "robo">, { partes: Partes; cilios?: boolean }> = {
  robozinha: { partes: ROBOZINHA, cilios: true }, dragao: { partes: DRAGAO }, ete: { partes: ETE }, cachorro: { partes: CACHORRO }, gato: { partes: GATO },
  bruxa: { partes: BRUXA, cilios: true }, cavaleiro: { partes: CAVALEIRO },
};

/** Corpo inteiro de um personagem novo (o robozinho clássico continua em RoboTarefas.tsx). */
export function PersonagemSvg({ avatar, humor = "feliz", acenando = true, largura = 96 }: { avatar: Exclude<AvatarId, "robo">; humor?: HumorRobo; acenando?: boolean; largura?: number }) {
  const d = PARTES[avatar];
  return <Personagem p={d.partes} humor={humor} acenando={acenando} largura={largura} avatar={avatar} cilios={d.cilios} />;
}

/** Só a cabeça (ícone do botão do assistente). */
export function PersonagemCabeca({ avatar, humor = "feliz", tamanho = 32 }: { avatar: Exclude<AvatarId, "robo">; humor?: HumorRobo; tamanho?: number }) {
  const d = PARTES[avatar], p = d.partes, c = CORES[humor], pensa = humor === "pensativo";
  return (
    <svg data-robo-cabeca={avatar} viewBox="4 0 112 80" width={tamanho} height={(tamanho * 80) / 112} aria-hidden>
      {p.atrasCabeca}
      <rect x="24" y="22" width="72" height="54" rx="22" fill={p.pele.cabeca} stroke={p.pele.borda} strokeWidth="2" />
      {p.topo}
      <Cara p={p} c={c} pensa={pensa} cilios={d.cilios} />
    </svg>
  );
}
