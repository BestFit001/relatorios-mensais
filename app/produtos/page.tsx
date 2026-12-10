"use client";
// Tela única de produtos: Novos Cadastros é a base e traz, em sub-abas, a Padronização IA, o Gerador de imagens e o envio ao Tiny por API.
// Os três usam o mesmo catálogo (tabela padroes_anuncios): a planilha do Tiny gerada em Novos Cadastros alimenta a Padronização, e dali
// o gerador de imagens (com o envio das fotos ao Tiny) leem o produto, sem repetir dado.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "../components/Navbar";
import NovosCadastros from "./NovosCadastros";
import Padronizacao from "../padronizacao/PadronizacaoTela";
import GeradorImagens from "../gerador-imagens/GeradorTela";
import Finalizados from "./Finalizados";
import { lerSessao } from "../../lib/sessaoUsuario";
import { acessoTotal } from "../../lib/perfis";

type Secao = "novos" | "padronizacao" | "imagens" | "finalizados";
// a permissão de cada sub-aba é a das telas antigas, para não mexer no que cada pessoa já tinha liberado
// A Padronização IA fica OCULTA para todos (o código continua aqui): hoje o produto parecido é consultado direto no Tiny. Para reativar, troque para true.
const MOSTRAR_PADRONIZACAO = false;
const SECOES_TODAS: { id: Secao; rotulo: string; rota: string }[] = [
  { id: "novos", rotulo: "📝 Novos cadastros", rota: "/produtos" },
  { id: "padronizacao", rotulo: "🧬 Padronização IA", rota: "/padronizacao" },
  { id: "imagens", rotulo: "🖼️ Imagens", rota: "/gerador-imagens" },
  { id: "finalizados", rotulo: "✅ Finalizados", rota: "/gerador-imagens" },
];
const SECOES = SECOES_TODAS.filter((s) => s.id !== "padronizacao" || MOSTRAR_PADRONIZACAO);

export default function ProdutosUnificado() {
  const router = useRouter();
  const [pronto, setPronto] = useState(false);
  const [liberadas, setLiberadas] = useState<Secao[]>([]);
  const [secao, setSecao] = useState<Secao>("novos");
  const [visitadas, setVisitadas] = useState<Secao[]>(["novos"]);   // cada sub-aba só carrega na primeira visita e depois fica montada (guarda fotos e rascunhos)
  const [catalogo, setCatalogo] = useState(0);                       // sobe quando o catálogo muda em uma sub-aba: as outras recarregam

  useEffect(() => {
    const u = lerSessao();
    if (!u) { router.push("/login"); return; }
    const tem = (rota: string) => acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes(rota));
    const ok = SECOES.filter((s) => tem(s.rota)).map((s) => s.id);
    setLiberadas(ok);
    const pedida = new URLSearchParams(window.location.search).get("aba") as Secao | null;
    const inicial = pedida && ok.includes(pedida) ? pedida : ok[0] || "novos";
    setSecao(inicial); setVisitadas([inicial]); setPronto(true);
  }, []);

  function abrir(s: Secao) {
    setSecao(s);
    setVisitadas((v) => (v.includes(s) ? v : [...v, s]));
    if (s !== "novos") setCatalogo((c) => c + 1);   // ao entrar numa sub-aba que lê o catálogo, ela se atualiza
    const q = new URLSearchParams(window.location.search); q.set("aba", s);
    window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
  }
  const avisarCatalogo = () => setCatalogo((c) => c + 1);
  const foi = (s: Secao) => visitadas.includes(s);
  const noGerador = secao === "imagens";

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <Navbar />
      <div className="max-w-[98%] mx-auto space-y-4 mt-6">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Novos Cadastros</h1>
          <p className="text-sm font-medium text-slate-400">Do cadastro no Tiny à padronização, às imagens e ao envio por API, num só lugar e com um só catálogo de produtos</p>
        </div>

        {pronto && liberadas.length === 0 && (
          <div className="bg-amber-950/40 border border-amber-800/60 text-amber-200 text-sm rounded-xl p-4" data-sem-acesso>Você não tem acesso a esta tela. Peça a liberação ao administrador.</div>
        )}

        {liberadas.length > 0 && (
          <div className="flex bg-slate-900/80 p-1 rounded-xl border border-slate-800 flex-wrap gap-1" role="tablist" data-secoes>
            {SECOES.filter((s) => liberadas.includes(s.id)).map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={secao === s.id} data-secao={s.id} onClick={() => abrir(s.id)}
                className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition ${secao === s.id ? "bg-purple-700 text-white" : "text-slate-300 hover:bg-slate-800"}`}>
                {s.rotulo}
              </button>
            ))}
          </div>
        )}

        {pronto && liberadas.includes("novos") && foi("novos") && (
          <div hidden={secao !== "novos"} data-painel="novos"><NovosCadastros embutido onCatalogoAtualizado={avisarCatalogo} /></div>
        )}
        {pronto && liberadas.includes("padronizacao") && foi("padronizacao") && (
          <div hidden={secao !== "padronizacao"} data-painel="padronizacao"><Padronizacao embutido recarregar={catalogo} onCatalogoAtualizado={avisarCatalogo} /></div>
        )}
        {/* o gerador de imagens também faz o envio das fotos ao Tiny */}
        {pronto && foi("imagens") && liberadas.includes("imagens") && (
          <div hidden={!noGerador} data-painel="gerador"><GeradorImagens embutido modo="imagens" recarregar={catalogo} onCatalogoAtualizado={avisarCatalogo} /></div>
        )}
        {pronto && liberadas.includes("finalizados") && foi("finalizados") && (
          <div hidden={secao !== "finalizados"} data-painel="finalizados"><Finalizados recarregar={catalogo} onCatalogoAtualizado={avisarCatalogo} /></div>
        )}
      </div>
    </div>
  );
}
