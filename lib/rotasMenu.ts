// Lista ÚNICA das abas do app, na mesma ordem e com os mesmos nomes do menu lateral (app/components/Navbar.tsx).
// Usada pelo Painel Admin (marcar permissões) e pelo Navbar (o admin enxerga tudo).
// Ao criar uma aba nova: acrescente aqui e coloque o link no Navbar.

export interface RotaMenu {
  id: string; nome: string;
  /** emoji antes do nome no submenu (ex.: as promoções por canal) */
  prefixo?: string;
  /** texto no menu lateral, quando diferente do nome usado nas permissões */
  rotulo?: string;
  /** true = só existe como permissão; não aparece como link no menu (ex.: aba que vive dentro de outra) */
  oculta?: boolean;
  /** true = no menu vira um grupo: "Análise global" + uma página por canal visível (ex.: Adsense) */
  porCanal?: boolean;
  /** de onde vêm os canais do grupo: "ads" (visíveis em Regras Gerais, padrão) ou "afiliados" (escolhidos na Configuração de Afiliados) */
  fonteCanais?: "ads" | "afiliados";
  /** true = no menu vira um grupo com as sub-abas da Agenda: "Painel geral" (Admin Geral) + as agendas que a pessoa pode abrir */
  porAgenda?: boolean;
  /** nome do 1º item do grupo, que abre a própria rota (padrão: "Análise global") */
  primeiroItem?: string;
  /** true = só administradores (acesso total) veem e abrem; não é uma permissão marcada no Painel Admin (ex.: Área do gestor) */
  somenteAdmin?: boolean;
}
export interface SecaoMenu { titulo: string; icone: string; /** false = a aba fica solta no menu, sem submenu */ submenu: boolean; rotas: RotaMenu[] }

/** A Área do gestor (/area-gestor) é a 1ª sub-aba de Gestão e só abre para administradores (perfis de acesso total); não é uma permissão que se marca no Painel Admin. */
export const ROTA_AREA_GESTOR: RotaMenu = { id: "/area-gestor", nome: "Área do gestor" };

/** O Início (/inicio) aparece para qualquer usuário logado; não depende de permissão. */
export const ROTA_INICIO: RotaMenu = { id: "/inicio", nome: "Início" };

export const SECOES_MENU: SecaoMenu[] = [
  { titulo: "Dashboard", icone: "📊", submenu: true, rotas: [
    { id: "/dashboard", nome: "Simplificado" },
    { id: "/executivo", nome: "Executivo" },
  ] },
  { titulo: "Relatórios", icone: "📈", submenu: true, rotas: [
    { id: "/ads", nome: "Adsense", porCanal: true },
    { id: "/afiliados", nome: "Afiliados", porCanal: true, fonteCanais: "afiliados", primeiroItem: "Configurações" },
    { id: "/", nome: "Curva ABC" },
    { id: "/full", nome: "Fulfillment" },
    { id: "/mapeamento", nome: "Mapa de Cadastros" },
    { id: "/mapa-gca", nome: "Mapa GCA" },
    { id: "/mapa-best", nome: "Mapa Best" },
    { id: "/ranking", nome: "Ranking" },
    { id: "/reputacao", nome: "Reputação" },
    { id: "/lives", nome: "Lives" },
  ] },
  { titulo: "Promoções", icone: "🏷️", submenu: true, rotas: [
    { id: "/promocoes/ml", nome: "Mercado Livre", prefixo: "🟡" },
    { id: "/promocoes/magalu", nome: "Magazine Luiza", rotulo: "Magalu", prefixo: "🔵" },
    { id: "/promocoes/shopee", nome: "Shopee", prefixo: "🟠" },
    { id: "/promocoes/tiktok", nome: "TikTok Shop", prefixo: "⚫" },
    { id: "/promocoes/amazon", nome: "Amazon", prefixo: "🟤" },
  ] },
  { titulo: "Ferramentas", icone: "🛠️", submenu: true, rotas: [
    { id: "/calculadora", nome: "Calculadora" },
    { id: "/produtos", nome: "Novos Cadastros" },
    { id: "/padronizacao", nome: "Padronização IA (sub-aba de Novos Cadastros, oculta por enquanto)", oculta: true },
    { id: "/correcao-anuncios", nome: "Correção de anúncios" },
    { id: "/gerador-imagens", nome: "Imagens (sub-aba de Novos Cadastros)", oculta: true },
    { id: "/concorrentes", nome: "Análise da concorrência" },
    { id: "/analise-mercado", nome: "Análise de mercado (aba da Análise da concorrência)", oculta: true },
    { id: "/estoque-concorrencia", nome: "Acompanhamento de estoque" },
  ] },
  { titulo: "Expedição", icone: "🚚", submenu: true, rotas: [
    { id: "/devolucoes", nome: "Devoluções" },
    { id: "/plp", nome: "PLPs" },
    { id: "/dimensoes-peso", nome: "Dimensões e Peso" },
  ] },
  { titulo: "Marketing", icone: "📣", submenu: true, rotas: [
    { id: "/marketing", nome: "Redes Sociais" },
    { id: "/videos", nome: "Vídeos E-commerce" },
    { id: "/apresentacao-time", nome: "Apresentação Time" },
    { id: "/marketing/ajustes", nome: "Site" },
  ] },
  { titulo: "Financeiro", icone: "💰", submenu: true, rotas: [
    { id: "/checagem-cancelados", nome: "Checagem de Cancelados" },
  ] },
  { titulo: "Compras", icone: "🛒", submenu: false, rotas: [{ id: "/compras", nome: "Compras" }] },
  { titulo: "Informações gerenciais", icone: "📌", submenu: true, rotas: [
    { id: "/informacoes/quadro", nome: "Quadro" },
    { id: "/informacoes/calendarios", nome: "Calendários" },
    { id: "/informacoes/sazonalidades", nome: "Sazonalidades" },
  ] },
  { titulo: "Gestão", icone: "📅", submenu: true, rotas: [
    { id: ROTA_AREA_GESTOR.id, nome: ROTA_AREA_GESTOR.nome, somenteAdmin: true },
    { id: "/agenda", nome: "Agenda", porAgenda: true },
    { id: "/kpi", nome: "KPIs e variável" },
  ] },
  { titulo: "Configurações", icone: "⚙️", submenu: true, rotas: [
    { id: "/regras", nome: "Regras Gerais" },
    { id: "/upload", nome: "Uploads Base" },
    { id: "/admin", nome: "Painel Admin" },
  ] },
];

/** Seção do menu à qual a página atual pertence (a rota mais específica vence: /marketing/ajustes antes de /marketing). */
export function secaoDoCaminho(caminho: string): string | null {
  let melhor: { titulo: string; tam: number } | null = null;
  for (const s of SECOES_MENU) for (const r of s.rotas) {
    const bate = r.id === "/" ? caminho === "/" : caminho === r.id || caminho.startsWith(r.id + "/");
    if (bate && (!melhor || r.id.length > melhor.tam)) melhor = { titulo: s.titulo, tam: r.id.length };
  }
  return melhor ? melhor.titulo : null;
}

/** Todas as rotas que dependem de permissão, com o nome completo ("Relatórios › Curva ABC"). */
export const ROTAS_DISPONIVEIS: RotaMenu[] = SECOES_MENU.flatMap((s) =>
  s.rotas.filter((r) => !r.somenteAdmin).map((r) => ({ id: r.id, nome: s.submenu ? `${s.titulo} › ${r.nome}` : r.nome }))
);

/** Nome de uma rota gravada nas permissões; caminhos que não existem mais viram "<caminho> (acesso antigo)". */
export function nomeDaRota(id: string): string {
  if (id === ROTA_INICIO.id) return ROTA_INICIO.nome;
  return ROTAS_DISPONIVEIS.find((r) => r.id === id)?.nome ?? `${id} (acesso antigo, sem efeito)`;
}
