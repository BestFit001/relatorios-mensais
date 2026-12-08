// Contas do Tiny ligadas ao app pela API v3. Cada conta tem a própria conexão (OAuth) e as próprias tabelas, mas o mesmo código.
// Só dados e funções puras (sem rede), para servir tanto ao servidor quanto às telas.
export type ContaTiny = "gca" | "best";

export interface InfoConta {
  id: ContaTiny;
  /** como aparece nas telas: "GCA", "Best Fit" */
  nome: string;
  titulo: string;
  /** rota da tela e identificador da página nas permissões dos usuários */
  rota: string;
  /** linha em tiny_v3_conexao */
  idConexao: string;
  tabelas: { produtos: string; canais: string; notas: string; fichas: string };
  /** variáveis da Vercel com o Client ID e o Client Secret do aplicativo desta conta */
  variaveis: { id: string; segredo: string };
}

export const CONTAS: Record<ContaTiny, InfoConta> = {
  gca: {
    id: "gca", nome: "GCA", titulo: "Mapa GCA", rota: "/mapa-gca", idConexao: "gca",
    tabelas: { produtos: "gca_produtos", canais: "gca_canais", notas: "gca_notas", fichas: "gca_fichas" },
    variaveis: { id: "Client_ID_V3", segredo: "Client_Secret_V3" },
  },
  best: {
    id: "best", nome: "Best Fit", titulo: "Mapa Best", rota: "/mapa-best", idConexao: "best",
    tabelas: { produtos: "best_produtos", canais: "best_canais", notas: "best_notas", fichas: "best_fichas" },
    variaveis: { id: "Client_ID_V3_BEST", segredo: "Client_Secret_V3_BEST" },
  },
};
export const LISTA_CONTAS: ContaTiny[] = ["gca", "best"];
export const contaDe = (v: any): ContaTiny => (v === "best" ? "best" : "gca");

// ---------------------------------------------------------------- período das notas (mês/ano, horário de Brasília)
const doisDigitos = (n: number) => String(n).padStart(2, "0");
const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeDoMes = (mes: number) => NOMES_MES[mes - 1] || "";

/** Ano e mês de hoje no horário de Brasília. */
export function mesAtual(agora: number = Date.now()): { ano: number; mes: number } {
  const d = new Date(agora - 3 * 3600e3);
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1 };
}
/** Primeiro e último dia (AAAA-MM-DD) de um mês. */
export function periodoDoMes(ano: number, mes: number): { inicio: string; fim: string } {
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return { inicio: `${ano}-${doisDigitos(mes)}-01`, fim: `${ano}-${doisDigitos(mes)}-${doisDigitos(ultimo)}` };
}
export const mesValido = (ano: any, mes: any): boolean => Number.isInteger(Number(ano)) && Number(ano) >= 2000 && Number(ano) <= 2100 && Number.isInteger(Number(mes)) && Number(mes) >= 1 && Number(mes) <= 12;
