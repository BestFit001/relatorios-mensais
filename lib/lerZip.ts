// Abre arquivos .zip escolhidos nos uploads e devolve os arquivos de dentro como se tivessem sido escolhidos direto.
// Tudo acontece no navegador (nada vai para o servidor). Cada arquivo de dentro ganha o caminho "pasta.zip/arquivo.csv",
// que serve para distinguir arquivos de mesmo nome em zips diferentes (ex.: vários meses do mesmo relatório).

export interface ResultadoZips { arquivos: File[]; avisos: string[] }

const LIMITE_ARQUIVOS = 1000;                 // arquivos lidos de uma vez (somando todos os zips)
const LIMITE_BYTES = 300 * 1024 * 1024;       // total descompactado: protege o navegador de "zip bomba"
const PROFUNDIDADE_MAX = 2;                   // zip dentro de zip: até 2 níveis

const ehZip = (nome: string) => /\.zip$/i.test(nome);

function comCaminho(bytes: Uint8Array, nome: string, caminho: string): File {
  const f = new File([bytes as BlobPart], nome);
  Object.defineProperty(f, "webkitRelativePath", { value: caminho, configurable: true });   // o mesmo campo que uma pasta escolhida preenche
  return f;
}

export async function expandirZips(arquivos: File[]): Promise<ResultadoZips> {
  const saida: File[] = [];
  const avisos: string[] = [];
  if (!arquivos.some((f) => ehZip(f.name))) return { arquivos, avisos };

  const JSZip = (await import("jszip")).default;
  let lidos = 0, bytesTotal = 0, estourou = false;

  const abrir = async (nomeZip: string, caminhoZip: string, dados: ArrayBuffer | Uint8Array, nivel: number) => {
    let zip: any;
    try { zip = await JSZip.loadAsync(dados); }
    catch (err: any) {
      const msg = String(err?.message || err);
      avisos.push(/encrypt/i.test(msg) ? `${nomeZip}: o zip tem senha e não dá para abrir aqui. Extraia no computador e envie a pasta.` : `${nomeZip}: não consegui abrir o zip (${msg}).`);
      return;
    }
    const entradas = Object.values(zip.files).filter((e: any) => !e.dir) as any[];
    for (const e of entradas.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }))) {
      if (estourou) return;
      const nomeInterno: string = String(e.name).replace(/\\/g, "/");
      const base = nomeInterno.split("/").pop() || nomeInterno;
      if (lidos >= LIMITE_ARQUIVOS) { avisos.push(`${nomeZip}: passou de ${LIMITE_ARQUIVOS} arquivos; o resto foi ignorado.`); estourou = true; return; }
      let bytes: Uint8Array;
      try { bytes = await e.async("uint8array"); }
      catch (err: any) { avisos.push(`${nomeZip}: não consegui ler "${nomeInterno}" (${String(err?.message || err)}).`); continue; }
      bytesTotal += bytes.byteLength;
      if (bytesTotal > LIMITE_BYTES) { avisos.push(`${nomeZip}: o conteúdo passou de ${Math.round(LIMITE_BYTES / 1024 / 1024)} MB descompactado; o resto foi ignorado.`); estourou = true; return; }
      const caminho = `${caminhoZip}/${nomeInterno}`;
      if (ehZip(base)) {
        if (nivel >= PROFUNDIDADE_MAX) { avisos.push(`${nomeZip}: o zip "${nomeInterno}" está aninhado demais e foi ignorado.`); continue; }
        await abrir(`${nomeZip}/${nomeInterno}`, caminho, bytes, nivel + 1);
        continue;
      }
      lidos++;
      saida.push(comCaminho(bytes, base, caminho));
    }
  };

  for (const f of arquivos) {
    if (!ehZip(f.name)) { saida.push(f); continue; }
    await abrir(f.name, (f as any).webkitRelativePath || f.name, await f.arrayBuffer(), 1);
  }
  return { arquivos: saida, avisos };
}
