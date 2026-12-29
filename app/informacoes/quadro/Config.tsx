"use client";
// Avisos do robô sobre o Quadro: quem recebe e os limites de "estoque acabando" e "parado". Só administradores veem este painel.
import React, { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { nomeDeExibicao } from "../../../lib/nomes";
import { acessoTotal } from "../../../lib/perfis";
import { CONFIG_QUADRO_PADRAO, OPCOES_DIAS_PARADO, type ConfigQuadro } from "../../../lib/quadro";
import Paginacao from "../../components/Paginacao";
import { usePaginacao } from "../../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../../lib/cadastroCanais";

const campo = "bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-500 w-24";

export default function ConfigQuadro({ config, onSalvar, salvando, erro }: { config: ConfigQuadro; onSalvar: (c: ConfigQuadro) => void; salvando: boolean; erro: string }) {
  const [c, setC] = useState<ConfigQuadro>(config);
  const [usuarios, setUsuarios] = useState<{ email: string; perfil: string; semAcesso: boolean }[]>([]);
  const pag = usePaginacao("quadro_config_usuarios", 10);
  useEffect(() => { setC(config); }, [config]);
  useEffect(() => {
    supabase.from("usuarios_permissoes").select("email, perfil, paginas_permitidas").order("email").then(({ data }) => {
      setUsuarios(((data as any[]) || []).map((u) => ({ email: String(u.email || "").trim().toLowerCase(), perfil: String(u.perfil || ""), semAcesso: !acessoTotal(String(u.perfil || "")) && !(Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/informacoes/quadro")) })).filter((u) => u.email));
    });
  }, []);
  const p = paginar(usuarios.length, pag.pagina, pag.tamanho);
  const alternar = (email: string) => setC((x) => ({ ...x, destinatarios: x.destinatarios.includes(email) ? x.destinatarios.filter((e) => e !== email) : [...x.destinatarios, email] }));
  const numero = (k: "diasAcabando" | "estoqueMinParado" | "minSaidas") => (
    <input type="number" min={1} value={c[k]} onChange={(e) => setC({ ...c, [k]: Number(e.target.value) })} className={campo} data-quadro-cfg={k} />
  );
  return (
    <section data-quadro-config className="rounded-2xl border border-slate-800 bg-slate-900 p-5 mb-5 space-y-4">
      <div>
        <h3 className="text-sm font-black text-white">Avisos do robozinho</h3>
        <p className="text-xs text-slate-400">O robô avisa quem você escolher quando houver produto vendendo com estoque acabando ou produto parado. No balão, o botão “Ver mais” abre este Quadro.</p>
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
        <input type="checkbox" data-quadro-cfg="avisosAtivos" checked={c.avisosAtivos} onChange={(e) => setC({ ...c, avisosAtivos: e.target.checked })} /> Avisos ligados
      </label>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-300">
        <label className="space-y-1 block">Estoque acabando: aguenta até (dias){numero("diasAcabando")}</label>
        <label className="space-y-1 block">Parado: sem saída há
          <select data-quadro-cfg="diasParado" value={c.diasParado} onChange={(e) => setC({ ...c, diasParado: Number(e.target.value) as any })} className={campo}>{OPCOES_DIAS_PARADO.map((d) => <option key={d} value={d}>{d} dias</option>)}</select>
        </label>
        <label className="space-y-1 block">Parado só se tiver (un. em estoque){numero("estoqueMinParado")}</label>
        <label className="space-y-1 block">Vendendo: mínimo de saídas em 30 dias{numero("minSaidas")}</label>
      </div>
      <div>
        <p className="text-xs font-bold text-slate-200 mb-1">Quem recebe o aviso ({c.destinatarios.length})</p>
        <p className="text-[11px] text-slate-500 mb-2">Para receber o aviso, a pessoa precisa ter a aba “Quadro” liberada no Painel Admin (administradores já têm).</p>
        <div className="divide-y divide-slate-800 rounded-xl border border-slate-800">
          {usuarios.slice(p.inicio, p.fim).map((u) => (
            <label key={u.email} className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-200 cursor-pointer hover:bg-slate-800/50">
              <input type="checkbox" data-quadro-destinatario={u.email} checked={c.destinatarios.includes(u.email)} onChange={() => alternar(u.email)} />
              <span className="font-bold">{nomeDeExibicao(u.email) || u.email}</span><span className="text-slate-500">{u.email}</span>
              {u.semAcesso && <span data-quadro-sem-acesso className="ml-auto rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold px-2 py-0.5">sem acesso à aba Quadro</span>}
            </label>
          ))}
          {usuarios.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">Nenhum usuário encontrado.</p>}
        </div>
        <div className="mt-2"><Paginacao total={usuarios.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="usuários" /></div>
      </div>
      {erro && <p className="text-xs text-rose-300">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" data-quadro-salvar disabled={salvando} onClick={() => onSalvar(c)} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer">{salvando ? "Salvando e recalculando…" : "Salvar e recalcular"}</button>
        <button type="button" onClick={() => setC({ ...CONFIG_QUADRO_PADRAO, destinatarios: c.destinatarios })} className="px-3 py-2 rounded-xl border border-slate-700 text-slate-300 hover:text-white text-xs cursor-pointer">Voltar aos limites padrão</button>
      </div>
    </section>
  );
}
