// Mensagem de quando o link do anúncio do Mercado Livre não pôde ser lido. Diz o motivo verdadeiro:
// bloqueio do ML (o servidor é barrado) x link que o app não reconhece; nos dois casos aponta o plano B (colar o texto).
export default function ErroLeituraAnuncio({ erro, bloqueio, atributo }: { erro: string; bloqueio: boolean; atributo: string }) {
  return (
    <div {...({ [atributo]: "" } as Record<string, string>)} className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-1">
      {bloqueio ? (<>
        <p className="font-semibold">O Mercado Livre não deixou o servidor ler esse anúncio.</p>
        <p className="text-rose-200/80">Ele bloqueia a leitura automática (isso não é erro do link). Sem problema: copie o texto do anúncio e cole abaixo (passo a passo logo abaixo).</p>
      </>) : (<>
        <p className="font-semibold">Não reconheci esse link.</p>
        <p className="text-rose-200/80">{erro} Confira o endereço, ou, se preferir, copie o texto do anúncio e cole abaixo: não precisa de link.</p>
      </>)}
      {bloqueio && <details className="text-rose-200/60"><summary className="cursor-pointer">Detalhe técnico</summary><p className="mt-1">{erro}</p></details>}
    </div>
  );
}
