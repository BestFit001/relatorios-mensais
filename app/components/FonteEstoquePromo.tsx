"use client";
// Escolha da fonte do estoque nas abas de Promoções: a API do Tiny (padrão) ou a planilha (contingência). O campo de arquivo de cada aba entra como `children`.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { carregarEstoqueApi, compararEstoques, escolherEstoque, horasDesde, textoIdade, type EstoqueApi, type EstoqueEscolhido, type ModoEstoque } from "../../lib/estoquePromo";
import type { ConfigPromoTiny } from "../../lib/promoTiny";

/** Estado compartilhado pela aba: estoque da API, fonte escolhida e o estoque final (`valido`) que o processamento deve usar. */
export function useEstoquePromo(normalizar: (v: any) => string, cfg: ConfigPromoTiny, planilha: { nome: string; linhas: any[][] } | null) {
  const [api, setApi] = useState<EstoqueApi | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [modo, setModoEscolhido] = useState<ModoEstoque | null>(null);   // null = automático (API; planilha se a API não tiver nada)
  const recarregar = useCallback(async () => {
    setCarregando(true); setErro("");
    try { setApi(await carregarEstoqueApi(normalizar)); } catch (e: any) { setApi(null); setErro(String(e?.message || e)); }
    setCarregando(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { recarregar(); }, [recarregar]);
  const modoEfetivo: ModoEstoque = modo ?? (api && api.mapa.size > 0 ? "api" : "planilha");
  const valido: EstoqueEscolhido | null = useMemo(() => escolherEstoque({ modo: modoEfetivo, api, planilha, cfg, normalizar }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [modoEfetivo, api, planilha, cfg]);
  return { api, erro, carregando, modo: modoEfetivo, setModo: setModoEscolhido, recarregar, valido };
}

export default function FonteEstoquePromo({ estoque, planilha, cfg, normalizar, children }: {
  estoque: ReturnType<typeof useEstoquePromo>;
  planilha: { nome: string; linhas: any[][] } | null; cfg: ConfigPromoTiny; normalizar: (v: any) => string; children: ReactNode;
}) {
  const { api, erro, carregando, modo, setModo, recarregar, valido } = estoque;
  const comparacao = useMemo(() => {
    if (!api || !planilha) return null;
    return compararEstoques(api.mapa, escolherEstoque({ modo: "planilha", api: null, planilha, cfg, normalizar })?.mapa || new Map());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, planilha, cfg]);
  const botao = (m: ModoEstoque, nome: string) => (
    <button type="button" data-fonte-estoque={m} onClick={() => setModo(m)}
      className={`px-3 py-2 rounded-lg text-[11px] font-bold cursor-pointer border ${modo === m ? "bg-purple-600 border-purple-400 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:border-purple-500"}`}>{nome}</button>
  );
  const h = api ? horasDesde(api.leituraMax) : null;
  return (
    <div data-estoque-fonte className="space-y-2">
      <label className="block text-[10px] font-bold text-slate-400 uppercase">Estoque (Tiny)</label>
      <div className="flex flex-wrap gap-2">{botao("api", "API do Tiny (automático)")}{botao("planilha", "Planilha (contingência)")}</div>
      {modo === "api" && (
        <div data-estoque-api className="text-[11px] rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1">
          {carregando ? <p className="text-slate-400">Lendo o estoque guardado…</p>
            : erro ? <p className="text-rose-300">Não consegui ler o estoque guardado: {erro}. Use a planilha de contingência.</p>
            : !api || api.mapa.size === 0 ? <p className="text-amber-300">Ainda não há estoque lido pela API. Use a planilha de contingência ou rode “Atualizar da Best Fit” no Mapa Best.</p>
            : (<>
              <p className="text-emerald-300">✔ {api.mapa.size.toLocaleString("pt-BR")} SKUs lidos pela API, {api.comEstoque.toLocaleString("pt-BR")} com saldo. Última leitura {textoIdade(h)}.</p>
              {valido?.aviso && <p data-estoque-aviso className="text-amber-300 font-bold">⚠️ {valido.aviso}</p>}
            </>)}
          <button type="button" onClick={recarregar} className="text-[10px] underline text-slate-400 hover:text-white cursor-pointer">Reler agora</button>
        </div>
      )}
      <details open={modo === "planilha"} className="text-[11px] text-slate-400">
        <summary className="cursor-pointer">{modo === "planilha" ? "Planilha de estoque do Tiny (SKU col. " + cfg.sku + ", saldo col. " + cfg.estoque + ")" : "Conferir com a planilha (opcional)"}</summary>
        <div className="mt-2 space-y-1">{children}</div>
      </details>
      {modo === "planilha" && !planilha && <p className="text-[10px] text-amber-400">Suba a planilha para usar a contingência.</p>}
      {modo === "planilha" && valido?.aviso && <p data-estoque-aviso className="text-[10px] font-bold text-amber-400">⚠️ {valido.aviso}</p>}
      {comparacao && (
        <p data-estoque-contraponto className="text-[10px] text-slate-400">
          Contraponto: dos {comparacao.comuns.toLocaleString("pt-BR")} SKUs da planilha, {comparacao.divergentes.toLocaleString("pt-BR")} têm saldo diferente da API
          {comparacao.exemplos.length > 0 && <> (ex.: {comparacao.exemplos.map((e) => `${e.sku}: API ${e.api} × planilha ${e.planilha}`).join("; ")})</>}.
        </p>
      )}
    </div>
  );
}
