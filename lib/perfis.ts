// Níveis de usuário do Hub.
//   admin       = Admin Geral: todas as abas, todas as agendas e a tela Admin.
//   admin_area  = Admin de Área: todas as abas (menos a tela Admin) e só as agendas que o Admin Geral liberar.
//   analista    = só as áreas designadas.
//   geral       = só as áreas designadas.
//   compras     = nível antigo (anterior a esta mudança): continua valendo como "só as áreas designadas".
//   marketing   = só as áreas designadas; o robô trabalha com dados do negócio todo para criar posts e ideias.
//   consultivo  = só as áreas designadas; como o Analista, mas sem canais próprios (o robô enxerga o negócio todo).
// FUNÇÕES (o que a pessoa vê no Painel Admin): Admin, Analista, Marketing e Consultivo. "Admin" tem dois valores gravados:
// "admin" (Admin Geral: tela Admin, custo da colaboradora, painel geral das agendas) e "admin_area". "geral" e "compras" (antigos) contam como Consultivo.
export const NIVEIS = [
  { valor: "admin", nome: "Admin Geral", descricao: "Todas as abas, todas as agendas e a tela Admin" },
  { valor: "admin_area", nome: "Admin de Área", descricao: "Todas as abas (menos Admin) e só as agendas liberadas" },
  { valor: "analista", nome: "Analista", descricao: "Somente as áreas designadas" },
  { valor: "marketing", nome: "Marketing", descricao: "Somente as áreas designadas" },
  { valor: "consultivo", nome: "Consultivo", descricao: "Somente as áreas designadas" },
  { valor: "geral", nome: "Geral", descricao: "Somente as áreas designadas" },
] as const;

export const FUNCOES = [
  { valor: "admin", nome: "Admin", descricao: "Todas as abas. O robô enxerga o negócio inteiro." },
  { valor: "analista", nome: "Analista", descricao: "Abas de análise. O robô trabalha com os canais atribuídos à pessoa." },
  { valor: "marketing", nome: "Marketing", descricao: "Abas de conteúdo. O robô cruza vendas, estoque e tendências para criar ideias de posts." },
  { valor: "consultivo", nome: "Consultivo", descricao: "Como o Analista, mas sem canais próprios: o robô analisa o negócio todo." },
] as const;
export type Funcao = (typeof FUNCOES)[number]["valor"];

/** Função de quem tem este perfil gravado ("geral" e "compras" antigos contam como Consultivo). */
export const funcaoDe = (perfil?: string | null): Funcao =>
  perfil === "admin" || perfil === "admin_area" ? "admin" : perfil === "analista" ? "analista" : perfil === "marketing" ? "marketing" : "consultivo";
export const nomeDaFuncao = (perfil?: string | null) => FUNCOES.find((f) => f.valor === funcaoDe(perfil))?.nome || "Consultivo";
/** Valor gravado em usuarios_permissoes.perfil para uma função (Admin vira "admin" quando for Admin Geral e "admin_area" nos demais). */
export const perfilDaFuncao = (funcao: Funcao, adminGeral = false): string => (funcao === "admin" ? (adminGeral ? "admin" : "admin_area") : funcao);

/**
 * Perfis cujo robô enxerga TODOS os canais. Os antigos "geral" e "compras" seguem só com os canais vinculados até serem editados
 * no Painel Admin (aí viram Consultivo), para ninguém passar a ver mais do que via antes sem o Admin Geral decidir.
 */
export const robVeTudo = (perfil?: string | null) => perfil === "admin" || perfil === "admin_area" || perfil === "marketing" || perfil === "consultivo";
export type Nivel = (typeof NIVEIS)[number]["valor"];

export const ehAdminGeral = (perfil?: string | null) => perfil === "admin";
/** Admin Geral e Admin de Área enxergam todas as abas (exceto a tela Admin, que é só do Admin Geral). */
export const acessoTotal = (perfil?: string | null) => perfil === "admin" || perfil === "admin_area";
export const nomeDoNivel = (perfil?: string | null) =>
  NIVEIS.find((n) => n.valor === perfil)?.nome || (perfil === "compras" ? "Operacional (antigo)" : perfil || "—");

/**
 * Quem vê as abas de canais da tela inicial (Canais e devoluções, Vendas no prejuízo, Margem líquida, Dashboard de vendas, Estoque parado e Datas comerciais)
 * e os cartões de faturamento e meta: administradores e analistas. Outros níveis só enxergam se tiverem canal atribuído (aí há o que acompanhar).
 */
export const veCanais = (perfil?: string | null, qtdCanais = 0) => acessoTotal(perfil) || perfil === "analista" || perfil === "consultivo" || qtdCanais > 0;
