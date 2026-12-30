// Saúde do Hub: regras puras (sem rede) para dizer se cada fonte de dados, rotina automática e conexão está em dia.
// Usado pela rota /api/saude (servidor) e pela tela da Área do gestor.

export type Situacao = "ok" | "atencao" | "atrasado" | "sem_dado";

export interface ItemSaude {
  id: string;
  grupo: string;
  nome: string;
  /** última atualização conhecida (ISO) ou null */
  ultima: string | null;
  /** de quanto em quanto tempo ela costuma se atualizar */
  esperadoHoras: number;
  situacao: Situacao;
  /** texto curto de apoio (ex.: "ok", "falhou: motivo") */
  detalhe?: string;
}

export interface CronSaude extends ItemSaude {
  /** a última execução terminou bem? */
  ok: boolean | null;
  falhasSeguidas: number;
}

export interface TokenSaude {
  conta: string;
  nome: string;
  situacao: Situacao;
  conectado: boolean;
  /** quando o acesso e a renovação vencem (ms); NUNCA os tokens */
  acessoExp: number | null;
  renovacaoExp: number | null;
  detalhe: string;
}

export interface ErroRegistrado {
  id: string;
  origem: "navegador" | "servidor";
  mensagem: string;
  caminho: string;
  /** quantas vezes o mesmo erro apareceu */
  n: number;
  primeira: string;
  ultima: string;
  digest?: string;
}

export const HORA = 3600e3;
/** Folga até virar "atrasado": passou do esperado = atenção; passou do dobro = atrasado. */
export const FATOR_ATRASO = 2;

/** Idade em horas de uma data ISO (null se não tiver). */
export function idadeHoras(iso: string | null | undefined, agora: number = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso.length === 10 ? iso + "T12:00:00-03:00" : iso).getTime();
  return Number.isFinite(t) ? Math.max(0, (agora - t) / HORA) : null;
}

/** ok: dentro do esperado · atenção: passou do esperado · atrasado: passou do dobro · sem_dado: nunca atualizou. */
export function classificar(ultima: string | null | undefined, esperadoHoras: number, agora: number = Date.now()): Situacao {
  const h = idadeHoras(ultima, agora);
  if (h === null) return "sem_dado";
  if (h <= esperadoHoras) return "ok";
  return h <= esperadoHoras * FATOR_ATRASO ? "atencao" : "atrasado";
}

/** "há 3 h", "há 2 dias", "agora há pouco". */
export function textoIdade(iso: string | null | undefined, agora: number = Date.now()): string {
  const h = idadeHoras(iso, agora);
  if (h === null) return "sem registro";
  if (h < 1) return "há menos de 1 h";
  if (h < 48) return `há ${Math.floor(h)} h`;
  return `há ${Math.floor(h / 24)} dias`;
}

/** Pior situação de um conjunto (sem_dado não conta como problema). */
export function piorSituacao(lista: Situacao[]): Situacao {
  if (lista.includes("atrasado")) return "atrasado";
  if (lista.includes("atencao")) return "atencao";
  return lista.includes("ok") ? "ok" : "sem_dado";
}

export interface ContagemSaude { ok: number; atencao: number; atrasado: number; semDado: number }
export function contar(lista: { situacao: Situacao }[]): ContagemSaude {
  const c: ContagemSaude = { ok: 0, atencao: 0, atrasado: 0, semDado: 0 };
  for (const x of lista) { if (x.situacao === "ok") c.ok++; else if (x.situacao === "atencao") c.atencao++; else if (x.situacao === "atrasado") c.atrasado++; else c.semDado++; }
  return c;
}

/** Texto do estado do token do Tiny. A renovação é o que importa: vencida = é preciso reconectar a conta. */
export function situacaoDoToken(c: { conectado: boolean; acessoExp: number | null; renovacaoExp: number | null }, agora: number = Date.now()): { situacao: Situacao; detalhe: string } {
  if (!c.conectado) return { situacao: "sem_dado", detalhe: "Conta ainda não conectada." };
  if (c.renovacaoExp === null) return { situacao: "atencao", detalhe: "Não consegui ler a validade da conexão." };
  const restante = c.renovacaoExp - agora;
  if (restante <= 0) return { situacao: "atrasado", detalhe: "A conexão venceu: é preciso reconectar a conta." };
  if (restante < 6 * HORA) return { situacao: "atencao", detalhe: `A renovação vence em ${Math.max(1, Math.round(restante / HORA))} h; o agendamento diário deve renovar.` };
  return { situacao: "ok", detalhe: `Conexão em dia (renovação válida por mais ${restante < 48 * HORA ? Math.floor(restante / HORA) + " h" : Math.floor(restante / 24 / HORA) + " dias"}).` };
}

// ---------------------------------------------------------------- rotinas automáticas (crons)
export const CHAVE_CRON = (nome: string) => `cron_status_${nome}`;

export interface RegistroCron { em: string; ok: boolean; detalhe?: string; okEm?: string | null; falhasSeguidas: number }

/** As rotinas que o Hub conhece, com o nome amigável e de quanto em quanto tempo rodam. */
export const CRONS_CONHECIDOS: { id: string; nome: string; esperadoHoras: number }[] = [
  { id: "tiny-v3-renovar", nome: "Renovar conexão do Tiny", esperadoHoras: 26 },
  { id: "gca-estoque", nome: "Estoque GCA (Tiny)", esperadoHoras: 26 },
  { id: "gca-estoque-best", nome: "Estoque Best Fit (Tiny)", esperadoHoras: 26 },
  { id: "gca-notas", nome: "Notas fiscais GCA (Tiny)", esperadoHoras: 26 },
  { id: "gca-notas-best", nome: "Notas fiscais Best Fit (Tiny)", esperadoHoras: 26 },
  { id: "daily-scraper", nome: "Captura diária dos concorrentes", esperadoHoras: 26 },
  { id: "quadro", nome: "Quadro de informações gerenciais", esperadoHoras: 26 },
  { id: "agentes", nome: "Agentes do robô", esperadoHoras: 26 },
];

export function lerRegistroCron(texto: string | null): RegistroCron | null {
  if (!texto) return null;
  try {
    const j = JSON.parse(texto);
    if (!j || typeof j.em !== "string") return null;
    return { em: j.em, ok: j.ok === true, detalhe: typeof j.detalhe === "string" ? j.detalhe.slice(0, 200) : undefined, okEm: typeof j.okEm === "string" ? j.okEm : null, falhasSeguidas: Number(j.falhasSeguidas) || 0 };
  } catch { return null; }
}

/** Próximo registro, a partir do anterior: guarda a última vez que deu certo e quantas falhas seguidas existem. */
export function proximoRegistroCron(anterior: RegistroCron | null, ok: boolean, detalhe: string | undefined, agoraIso: string): RegistroCron {
  return {
    em: agoraIso, ok, detalhe: detalhe ? detalhe.slice(0, 200) : undefined,
    okEm: ok ? agoraIso : anterior?.okEm ?? null,
    falhasSeguidas: ok ? 0 : (anterior?.falhasSeguidas ?? 0) + 1,
  };
}

/** Situação de uma rotina: nunca rodou = sem dado; última execução falhou = atenção (2 falhas seguidas = atrasado); sem rodar há muito tempo = pelo prazo. */
export function situacaoDoCron(r: RegistroCron | null, esperadoHoras: number, agora: number = Date.now()): { situacao: Situacao; detalhe: string } {
  if (!r) return { situacao: "sem_dado", detalhe: "Ainda não registrou nenhuma execução (aparece depois da próxima rodada)." };
  const porIdade = classificar(r.em, esperadoHoras, agora);
  if (!r.ok) return { situacao: r.falhasSeguidas >= 2 || porIdade === "atrasado" ? "atrasado" : "atencao", detalhe: `Falhou${r.falhasSeguidas > 1 ? ` ${r.falhasSeguidas} vezes seguidas` : ""}${r.detalhe ? `: ${r.detalhe}` : "."}` };
  return { situacao: porIdade === "sem_dado" ? "sem_dado" : porIdade, detalhe: r.detalhe || "Rodou bem." };
}

// ---------------------------------------------------------------- monitor de erros
export const CHAVE_ERROS = "monitor_erros";
export const MAX_ERROS = 50;
export const MAX_MENSAGEM = 300;

/** Limpa o texto de um erro antes de guardar: sem consulta de URL, sem tokens/e-mails e com tamanho limitado. */
export function sanearTexto(t: unknown, max = MAX_MENSAGEM): string {
  let s = String(t ?? "");
  s = s.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "***")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***")
    .replace(/\b(?:sk|pk|sbp|key|token|secret)[-_][A-Za-z0-9_-]{12,}/gi, "***")
    .replace(/([?&][^=\s&]{1,40}=)[^&\s"']{1,200}/g, "$1***")
    .replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** Só o caminho (sem http, sem ?consulta e sem #). */
export function sanearCaminho(c: unknown): string {
  let s = String(c ?? "");
  try { if (/^https?:\/\//i.test(s)) s = new URL(s).pathname; } catch { /* mantém */ }
  s = s.split("?")[0].split("#")[0];
  return (s.startsWith("/") ? s : "/" + s).slice(0, 120);
}

/** Erros que não dizem nada sobre o app (rede ruim do usuário, extensões, avisos do navegador). */
export function ehRuido(mensagem: string, arquivo = ""): boolean {
  const m = mensagem.toLowerCase();
  return !m || m === "script error." || m === "script error"
    || m.includes("resizeobserver loop") || m.includes("failed to fetch") || m.includes("load failed") || m.includes("networkerror")
    || m.includes("the user aborted") || m.includes("aborterror") || m.includes("the operation was aborted") || m.includes("chunkloaderror") || m.includes("loading chunk")
    || /^(chrome|moz|safari)-extension:/i.test(arquivo);
}

export const chaveDoErro = (origem: string, mensagem: string, caminho: string) => `${origem}|${caminho}|${mensagem.slice(0, 120)}`;

/** Junta um erro novo à lista: o mesmo erro só aumenta a contagem; a lista guarda no máximo MAX_ERROS (os mais recentes). */
export function adicionarErro(lista: ErroRegistrado[], novo: { origem: ErroRegistrado["origem"]; mensagem: string; caminho: string; digest?: string }, agoraIso: string): ErroRegistrado[] {
  const mensagem = sanearTexto(novo.mensagem), caminho = sanearCaminho(novo.caminho);
  const id = chaveDoErro(novo.origem, mensagem, caminho);
  const sem = lista.filter((e) => e.id !== id);
  const antigo = lista.find((e) => e.id === id);
  const atual: ErroRegistrado = { id, origem: novo.origem, mensagem, caminho, n: (antigo?.n ?? 0) + 1, primeira: antigo?.primeira ?? agoraIso, ultima: agoraIso, ...(novo.digest ? { digest: sanearTexto(novo.digest, 40) } : {}) };
  return [atual, ...sem].slice(0, MAX_ERROS);
}

export function lerErros(texto: string | null): ErroRegistrado[] {
  try {
    const j = texto ? JSON.parse(texto) : [];
    return Array.isArray(j) ? j.filter((e) => e && typeof e.id === "string").slice(0, MAX_ERROS) : [];
  } catch { return []; }
}
