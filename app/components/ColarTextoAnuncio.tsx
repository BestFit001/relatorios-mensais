"use client";
// Plano B para o anúncio de referência do Mercado Livre: o servidor não consegue ler o ML (API pede token e a página bloqueia o IP),
// mas o navegador do usuário abre o anúncio. Ele copia a página (Ctrl+A, Ctrl+C) e cola aqui. Usado nos Novos cadastros e na Correção de anúncios.
import { useState } from "react";

const botao = "px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export default function ColarTextoAnuncio({ prefixo, aberto: abertoFora = false, onUsar }: {
  /** prefixo dos data-attributes (ex.: "ml" -> data-ml-texto), para os testes */
  prefixo: string;
  /** abre sozinho (quando a leitura do link falhou) */
  aberto?: boolean;
  /** recebe o texto; devolve a mensagem de erro, ou null se aceitou */
  onUsar: (texto: string) => string | null;
}) {
  const [abriu, setAbriu] = useState(false);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const aberto = abriu || abertoFora;
  const attr = (nome: string) => ({ [`data-${prefixo}-${nome}`]: "" } as Record<string, string>);

  if (!aberto) {
    return <button type="button" {...attr("colar-abrir")} onClick={() => setAbriu(true)} className="text-xs text-purple-300 hover:text-purple-200 underline underline-offset-2 cursor-pointer">📋 Ou colar o texto copiado do anúncio</button>;
  }
  return (
    <div {...attr("colar")} className="border border-purple-800/60 rounded-lg p-3 space-y-2 bg-[#1b1f38]/60">
      <p className="text-xs font-semibold text-purple-200">Colar o texto do anúncio</p>
      <ol className="text-xs text-gray-300 list-decimal pl-4 space-y-0.5">
        <li>Abra o anúncio no Mercado Livre (nesta ou em outra aba).</li>
        <li>Aperte <b>Ctrl+A</b> (seleciona a página toda) e <b>Ctrl+C</b> (copia).</li>
        <li>Cole aqui embaixo (<b>Ctrl+V</b>) e clique em “Usar este texto”.</li>
      </ol>
      <textarea {...attr("texto")} value={texto} onChange={(e) => { setTexto(e.target.value); setErro(""); }} rows={6} placeholder="Cole aqui o texto da página do anúncio…"
        className="w-full bg-[#1b1f38] text-xs text-white px-3 py-2 rounded-lg border border-gray-700 focus:border-purple-500 outline-none resize-y" />
      {erro && <p {...attr("erro-colado")} className="text-xs text-rose-300">{erro}</p>}
      <div className="flex items-center gap-2">
        <button type="button" {...attr("usar-texto")} onClick={() => { const e = onUsar(texto); setErro(e || ""); }} disabled={!texto.trim()} className={`${botao} bg-purple-600 hover:bg-purple-500 text-white`}>Usar este texto</button>
        <span className="text-xs text-gray-500">{texto.length ? `${texto.length.toLocaleString("pt-BR")} caracteres` : ""}</span>
      </div>
      <p className="text-xs text-gray-500">Quando o texto vem da página colada, as fotos do anúncio não ficam disponíveis (só a descrição é gerada).</p>
    </div>
  );
}
