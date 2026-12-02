// Descobre o mês de uma planilha pelo nome do arquivo ("Hebraica Janeiro 2026.xlsx", "2026-03 paineiras.csv", "vendas_mai26.xls").
// Só responde quando o nome aponta para UM mês; se houver dúvida (nenhum mês, ou mais de um) devolve null e a tela pede para o usuário escolher.

const NOMES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export interface MesDoNome { mm: string; aa: string; anoNoNome: boolean }

export function mesNoNomeDoArquivo(nomeArquivo: string, anoPadrao: string): MesDoNome | null {
  const base = String(nomeArquivo || "").replace(/\.[A-Za-z0-9]{2,4}$/, "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const anoDoNome = (base.match(/(?:^|\D)(20\d{2})(?!\d)/) || [])[1];
  const resposta = (m: number, aaNumero?: string): MesDoNome => ({ mm: String(m).padStart(2, "0"), aa: aaNumero || anoDoNome || anoPadrao, anoNoNome: !!(aaNumero || anoDoNome) });

  // 2026-03, 2026_3, 2026.03
  const iso = base.match(/(?:^|\D)(20\d{2})[-_. /](0?[1-9]|1[0-2])(?!\d)/);
  if (iso) return resposta(Number(iso[2]), iso[1]);
  // 03-2026, 3.2026
  const br = base.match(/(?:^|\D)(0?[1-9]|1[0-2])[-_. /](20\d{2})(?!\d)/);
  if (br) return resposta(Number(br[1]), br[2]);

  // nomes e abreviações: "janeiro", "jan", "jan26", "jan2026"
  const achados = new Set<number>();
  for (const token of base.split(/[^a-z0-9]+/).filter(Boolean)) {
    const letras = (token.match(/^[a-z]+/) || [""])[0];
    const resto = token.slice(letras.length);
    if (resto && !/^(\d{2}|\d{4})$/.test(resto)) continue;
    const i = NOMES.indexOf(letras) >= 0 ? NOMES.indexOf(letras) : ABREV.indexOf(letras);
    if (i >= 0) achados.add(i + 1);
  }
  if (achados.size !== 1) return null;
  const m = Array.from(achados)[0];
  const sufixo = base.split(/[^a-z0-9]+/).map((t) => (t.match(/^[a-z]+(\d{2}|\d{4})$/) || [])[1]).find(Boolean);
  const aaSufixo = sufixo ? (sufixo.length === 2 ? `20${sufixo}` : sufixo) : undefined;
  return resposta(m, aaSufixo);
}
