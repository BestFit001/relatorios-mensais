// Avatar do robô: quem aparece nos lembretes, no botão e no painel do assistente. Cada pessoa escolhe o seu.
export const AVATARES = [
  { id: "robo", nome: "Robozinho" },
  { id: "robozinha", nome: "Robozinha" },
  { id: "dragao", nome: "Dragãozinho" },
  { id: "ete", nome: "Etezinho" },
  { id: "cachorro", nome: "Cachorrinho" },
  { id: "gato", nome: "Gatinho" },
  { id: "bruxa", nome: "Robozinha bruxa" },
  { id: "cavaleiro", nome: "Robô cavaleiro" },
] as const;
export type AvatarId = (typeof AVATARES)[number]["id"];
export const AVATAR_PADRAO: AvatarId = "robo";
export const ehAvatar = (v: unknown): v is AvatarId => typeof v === "string" && AVATARES.some((a) => a.id === v);
export const nomeDoAvatar = (id: AvatarId) => AVATARES.find((a) => a.id === id)?.nome ?? "Robozinho";
export const chaveAvatar = (email: string) => `robo_avatar_${email.trim().toLowerCase()}`;   // config_regras_tiny

// Cores do humor (valem para todos os personagens): feliz = ciano, pensativo = violeta. Nunca zangado.
export const CORES = {
  feliz: { corpo: "#06b6d4", brilho: "#a5f3fc", olho: "#ecfeff", rotulo: "Lembrete" },
  pensativo: { corpo: "#8b5cf6", brilho: "#ddd6fe", olho: "#f5f3ff", rotulo: "Lembrete" },
} as const;
export type HumorRobo = keyof typeof CORES;
