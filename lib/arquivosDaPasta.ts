// Seleção de arquivos dos uploads: aceita vários arquivos e também uma pasta inteira (input com webkitdirectory).
// Numa pasta vêm junto arquivos que não são planilhas (temporários do Excel "~$...", .DS_Store, Thumbs.db, PDFs, fotos...):
// aqui eles são separados para não derrubar o envio, e a tela avisa quantos foram ignorados.

export const EXTENSOES_PLANILHA = ["xlsx", "xls", "xlsm", "xlsb", "ods", "csv", "tsv", "txt"];

/** Caminho do arquivo dentro da pasta escolhida ("Hebraica/Janeiro/vendas.xlsx"); sem pasta, só o nome. */
export const caminhoDoArquivo = (f: { name: string; webkitRelativePath?: string }): string => (f.webkitRelativePath && f.webkitRelativePath.length > 0 ? f.webkitRelativePath : f.name);

const ehLixo = (f: { name: string; webkitRelativePath?: string }): boolean => {
  const partes = caminhoDoArquivo(f).split("/");
  const nome = partes[partes.length - 1];
  if (nome.startsWith("~$") || nome.startsWith(".") || /^thumbs\.db$/i.test(nome) || /^desktop\.ini$/i.test(nome)) return true;
  return partes.slice(0, -1).some((p) => p.startsWith(".") || p === "__MACOSX");   // pastas ocultas ou o espelho que o macOS cria dentro de zips
};

export interface SelecaoArquivos<T> { planilhas: T[]; ignorados: string[]; deUmaPasta: boolean }

/**
 * Separa as planilhas do resto e as põe em ordem (pelo caminho, com 2 antes de 10).
 * Um arquivo escolhido sozinho (fora de pasta) passa direto, como sempre foi: se não for planilha, o leitor explica o erro.
 */
export function selecionarPlanilhas<T extends { name: string; webkitRelativePath?: string }>(arquivos: T[]): SelecaoArquivos<T> {
  const deUmaPasta = arquivos.some((f) => !!f.webkitRelativePath);
  if (!deUmaPasta && arquivos.length <= 1) return { planilhas: arquivos, ignorados: [], deUmaPasta };
  const planilhas: T[] = [], ignorados: string[] = [];
  for (const f of arquivos) {
    const ext = (f.name.match(/\.([A-Za-z0-9]+)$/) || [])[1]?.toLowerCase() || "";
    if (ehLixo(f) || !EXTENSOES_PLANILHA.includes(ext)) ignorados.push(caminhoDoArquivo(f));
    else planilhas.push(f);
  }
  planilhas.sort((a, b) => caminhoDoArquivo(a).localeCompare(caminhoDoArquivo(b), "pt-BR", { numeric: true, sensitivity: "base" }));
  return { planilhas, ignorados, deUmaPasta };
}

/** Linha para o aviso final: quantos arquivos foram ignorados e alguns exemplos. */
export function textoIgnorados(ignorados: string[]): string {
  if (ignorados.length === 0) return "";
  const ex = ignorados.slice(0, 3).join(", ");
  return `• Ignorados por não serem planilhas: ${ignorados.length} (ex.: ${ex}${ignorados.length > 3 ? ", ..." : ""})`;
}
