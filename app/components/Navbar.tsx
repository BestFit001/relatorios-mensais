"use client";
import { acessoTotal, nomeDoNivel } from "../../lib/perfis";
import React, { Suspense, useEffect, useState } from "react";
import { nomePersonalizado, useNomes } from "../../lib/nomes";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ROTAS_DISPONIVEIS, SECOES_MENU, secaoDoCaminho } from "@/lib/rotasMenu";
import { slugCanal } from "@/lib/adsImportDb";
import { AGENDAS, agendasDoUsuario, type ChaveAgenda } from "@/lib/agendaAcesso";
import { carregarCanaisAfiliados, EVENTO_CANAIS_AFILIADOS } from "@/lib/afiliadosDb";
import { EVENTO_PEDIR_ATUALIZACAO, EVENTO_SESSAO_ATUALIZADA } from "@/lib/sessaoUsuario";
import Avatar from "./Avatar";
import { abrirEscolhaDeAvatar } from "./EscolherAvatar";
import {
  BarChart3, CalendarDays, ChevronDown, Circle, Compass, Home, LayoutDashboard, LogOut, Megaphone, Moon, PanelLeftClose, PanelLeftOpen,
  Lightbulb, RefreshCw, Settings, ShoppingCart, Sun, Tag, Truck, Wallet, Wrench, type LucideIcon,
} from "lucide-react";

/** Ícone de cada seção do menu (o texto vem de lib/rotasMenu.ts). */
const ICONES_SECAO: Record<string, LucideIcon> = {
  Dashboard: LayoutDashboard, Relatórios: BarChart3, Promoções: Tag, Ferramentas: Wrench, Expedição: Truck,
  Marketing: Megaphone, Financeiro: Wallet, Compras: ShoppingCart, Gestão: CalendarDays, Configurações: Settings,
};

/** Sub-abas da Agenda no menu: "Painel geral" (só o Admin Geral) + uma por agenda que a pessoa pode abrir. */
function SubAbasAgenda({ ehGeral, agendas }: { ehGeral: boolean; agendas: ChaveAgenda[] }) {
  const sp = useSearchParams();
  const pathname = usePathname();
  const atual = pathname === "/agenda" ? sp.get("agenda") || (ehGeral ? "geral" : agendas.length > 1 ? "todas" : agendas[0] || "") : "";
  return (
    <div className="hub-subsub" data-menu-agenda>
      {ehGeral && <Link href="/agenda?agenda=geral" className="hub-subitem" data-ativo={atual === "geral"} data-sub-agenda="geral">Painel geral</Link>}
      {!ehGeral && agendas.length > 1 && <Link href="/agenda?agenda=todas" className="hub-subitem" data-ativo={atual === "todas"} data-sub-agenda="todas">Todas as minhas</Link>}
      {AGENDAS.filter((a) => agendas.includes(a.chave)).map((a) => (
        <Link key={a.chave} href={`/agenda?agenda=${a.chave}`} className="hub-subitem" data-ativo={atual === a.chave} data-sub-agenda={a.chave}>{a.nome}</Link>
      ))}
    </div>
  );
}

export default function Navbar() {
  useNomes();
  const router = useRouter();
  const pathname = usePathname();
  const [paginasPermitidas, setPaginasPermitidas] = useState<string[]>([]);
  const [perfilUsuario, setPerfilUsuario] = useState("");
  const [emailUsuario, setEmailUsuario] = useState("");
  const [menuExpandido, setMenuExpandido] = useState<string | null>(null);
  const [canaisAds, setCanaisAds] = useState<string[]>([]);      // canais visíveis no Adsense (Regras Gerais)
  const [versaoSessao, setVersaoSessao] = useState(0);   // muda quando a sessão é relida (refaz as sub-abas da Agenda)
  const [agendasMenu, setAgendasMenu] = useState<{ geral: boolean; agendas: ChaveAgenda[] } | null>(null);   // sub-abas da Agenda (do banco, sempre atuais)
  const [canaisAfil, setCanaisAfil] = useState<string[]>([]);      // canais escolhidos em Afiliados > Configurações
  const [gruposAbertos, setGruposAbertos] = useState<Record<string, boolean>>({});
  const [sidebarAberta, setSidebarAberta] = useState(false);
  const [modoEscuro, setModoEscuro] = useState(true);
  
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Mantém aberta, na barra lateral, a seção da página atual
  /** Lê a sessão guardada no navegador e monta o menu conforme o perfil e as páginas liberadas. */
  const carregarUsuarioDoNavegador = () => {
    const usuarioLogado = localStorage.getItem("usuario_logado");
    if (!usuarioLogado) return;
    try {
      const user = JSON.parse(usuarioLogado);
      setEmailUsuario(user.email || "");
      setPerfilUsuario(user.perfil || "compras");
      if (acessoTotal(user.perfil)) {
        // Admin Geral vê tudo; Admin de Área vê tudo menos a tela Admin
        setPaginasPermitidas(ROTAS_DISPONIVEIS.map((r) => r.id).filter((id) => user.perfil === "admin" || id !== "/admin"));
      } else {
        setPaginasPermitidas(user.paginas_permitidas || ["/"]);
      }
      setVersaoSessao((v) => v + 1);
    } catch (e) {
      setPaginasPermitidas(["/"]);
    }
  };

  useEffect(() => {
    if (!pathname) return;
    const secao = secaoDoCaminho(pathname);
    if (secao) setMenuExpandido(secao);
  }, [pathname]);

  useEffect(() => {
    const prefSidebar = localStorage.getItem("hub_bestfit_sidebar_aberta");
    if (prefSidebar !== null) {
      setSidebarAberta(prefSidebar === "true");
    } else if (window.innerWidth >= 1280) {
      setSidebarAberta(true);   // primeira visita em tela larga: menu aberto, com os nomes
    }

    const temaSalvo = localStorage.getItem("hub_bestfit_tema");
    if (temaSalvo === "light") {
      setModoEscuro(false);
      document.documentElement.classList.add("light");
    } else {
      setModoEscuro(true);
      document.documentElement.classList.add("dark");
    }

    carregarUsuarioDoNavegador();
    // o SessaoSync avisa quando o banco trouxe permissões novas: o menu se refaz sem precisar sair e entrar
    window.addEventListener(EVENTO_SESSAO_ATUALIZADA, carregarUsuarioDoNavegador);
    carregarLogoGlobal();
    return () => window.removeEventListener(EVENTO_SESSAO_ATUALIZADA, carregarUsuarioDoNavegador);
  }, []);

  // Sub-abas da Agenda: o que o Admin Geral liberou para esta pessoa (lido do banco, não do login guardado)
  useEffect(() => {
    const email = emailUsuario.trim().toLowerCase();
    if (!email) return;
    let ativo = true;
    (async () => {
      const { data } = await supabase.from("usuarios_permissoes").select("perfil, agendas").ilike("email", email).limit(1);
      const u: any = (data || [])[0];
      if (ativo && u) setAgendasMenu({ geral: u.perfil === "admin", agendas: agendasDoUsuario(u.perfil, u.agendas) });
    })();
    return () => { ativo = false; };
  }, [emailUsuario, versaoSessao]);

  const toggleSidebar = () => {
    const novoEstado = !sidebarAberta;
    setSidebarAberta(novoEstado);
    localStorage.setItem("hub_bestfit_sidebar_aberta", String(novoEstado));
  };

  const alternarTema = () => {
    const novoEstado = !modoEscuro;
    setModoEscuro(novoEstado);
    if (novoEstado) {
      document.documentElement.classList.remove("light");
      document.documentElement.classList.add("dark");
      localStorage.setItem("hub_bestfit_tema", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.classList.add("light");
      localStorage.setItem("hub_bestfit_tema", "light");
    }
  };

  const carregarLogoGlobal = async () => {
    try {
      const { data } = await supabase
        .from("config_regras_tiny")
        .select("coluna")
        .eq("campo", "hub_logo_url")
        .maybeSingle();

      if (data?.coluna) {
        setLogoUrl(data.coluna);
      }
    } catch (err) {
      console.error("Erro ao carregar logótipo:", err);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingLogo(true);
    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `logo_hub_${Date.now()}.${fileExt}`;
      const filePath = `evidencias/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from("anexos")
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from("anexos").getPublicUrl(filePath);
      const urlPublica = publicUrlData.publicUrl;

      await supabase.from("config_regras_tiny").upsert(
        { campo: "hub_logo_url", coluna: urlPublica },
        { onConflict: "campo" }
      );

      setLogoUrl(urlPublica);
      alert("✅ Logótipo atualizado e guardado com sucesso!");
    } catch (err: any) {
      alert("Erro ao enviar logótipo: " + err.message);
    }
    setUploadingLogo(false);
  };

  // Adsense: um item de menu por canal marcado como visível em Regras Gerais
  useEffect(() => {
    let vivo = true;
    supabase.from("config_regras_canais").select("canal, ativo_ads").order("id").then(({ data }) => {
      if (vivo && data) setCanaisAds(data.filter((c: any) => c.ativo_ads !== false).map((c: any) => String(c.canal)));
    });
    return () => { vivo = false; };
  }, []);
  // Afiliados: um item de menu por canal escolhido na configuração (e a página de Configurações no topo do grupo)
  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      const { data } = await supabase.from("config_regras_canais").select("canal").order("id");
      const todos = (data || []).map((c: any) => String(c.canal));
      const visiveis = await carregarCanaisAfiliados(supabase, todos);
      if (vivo) setCanaisAfil(visiveis);
    };
    carregar();
    window.addEventListener(EVENTO_CANAIS_AFILIADOS, carregar);
    return () => { vivo = false; window.removeEventListener(EVENTO_CANAIS_AFILIADOS, carregar); };
  }, []);
  useEffect(() => {
    for (const s of SECOES_MENU) for (const r of s.rotas) if (r.porCanal && (pathname === r.id || pathname?.startsWith(r.id + "/"))) setGruposAbertos((g) => ({ ...g, [r.id]: true }));
  }, [pathname]);

  const temPermissao = (rota: string) => {
    // Novos Cadastros é a tela única de produtos: quem só tinha Padronização IA ou Gerador de imagens também enxerga o menu
    if (rota === "/produtos") return ["/produtos", "/padronizacao", "/gerador-imagens"].some((r) => paginasPermitidas.includes(r));
    return paginasPermitidas.includes(rota);
  };

  const handleSair = () => {
    localStorage.removeItem("usuario_logado");
    router.push("/login");
  };

  const toggleSecao = (secao: string) => {
    if (!sidebarAberta) {
      setSidebarAberta(true);
      localStorage.setItem("hub_bestfit_sidebar_aberta", "true");
    }
    setMenuExpandido(menuExpandido === secao ? null : secao);
  };

  return (
    <>
      <aside className="hub-aside print:hidden" data-aberta={sidebarAberta ? "true" : "false"} aria-label="Menu principal">
        <div className="hub-topo">
          <div className="hub-marca">
            <label className="hub-logo" title="Alterar logo">
              {logoUrl ? <img src={logoUrl} alt="Logo" /> : <span>BF</span>}
              <span className="hub-logo-troca">{uploadingLogo ? "…" : "Trocar"}</span>
              <input type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
            </label>
            {sidebarAberta && (
              <div style={{ minWidth: 0 }}>
                <div className="hub-nome">Hub Best Fit</div>
                <div className="hub-sub-nome">Performance</div>
              </div>
            )}
          </div>
          {sidebarAberta && (
            <button onClick={toggleSidebar} className="hub-recolher" title="Recolher menu" aria-label="Recolher menu"><PanelLeftClose size={16} /></button>
          )}
        </div>

        <nav className="hub-nav">
          {!sidebarAberta && (
            <button onClick={toggleSidebar} className="hub-item" title="Expandir menu" aria-label="Expandir menu" style={{ marginBottom: 4 }}><PanelLeftOpen size={18} /></button>
          )}

          {/* ÁREA DO GESTOR: 1ª aba do menu, só para administradores (acesso total) */}
          {acessoTotal(perfilUsuario) && (
            <Link href="/area-gestor" title="Área do gestor" className="hub-item" data-ativo={pathname === "/area-gestor"} data-menu-area-gestor>
              <Compass size={18} />
              {sidebarAberta && <span className="hub-rotulo">Área do gestor</span>}
            </Link>
          )}

          {/* INÍCIO (tela principal: canais, notificações e tarefas) — liberado para todos os usuários logados */}
          <Link href="/inicio" title="Início" className="hub-item" data-ativo={pathname === "/inicio"}>
            <Home size={18} />
            {sidebarAberta && <span className="hub-rotulo">Início</span>}
          </Link>

          {/* SEÇÕES (geradas a partir de lib/rotasMenu.ts: mesma lista do Painel Admin) */}
          {SECOES_MENU.map((secao) => {
            const visiveis = secao.rotas.filter((r) => !r.oculta && temPermissao(r.id));
            if (visiveis.length === 0) return null;
            const ativa = secao.rotas.some((r) => !r.oculta && (r.id === "/" ? pathname === "/" : pathname === r.id || (!!r.porCanal && !!pathname?.startsWith(r.id + "/"))));
            const Icone = ICONES_SECAO[secao.titulo] || Circle;
            if (!secao.submenu) {
              const r = visiveis[0];
              return (
                <Link key={secao.titulo} href={r.id} title={r.nome} className="hub-item" data-ativo={pathname === r.id}>
                  <Icone size={18} />
                  {sidebarAberta && <span className="hub-rotulo">{r.nome}</span>}
                </Link>
              );
            }
            const aberta = menuExpandido === secao.titulo;
            return (
              <div key={secao.titulo} data-secao-menu={secao.titulo}>
                <button onClick={() => toggleSecao(secao.titulo)} title={secao.titulo} className="hub-item" data-secao-ativa={ativa} aria-expanded={aberta && sidebarAberta}>
                  <Icone size={18} />
                  {sidebarAberta && <span className="hub-rotulo">{secao.titulo}</span>}
                  {sidebarAberta && <ChevronDown size={14} className="hub-seta" data-aberta={aberta} />}
                </button>
                {sidebarAberta && aberta && (
                  <div className="hub-sub">
                    {visiveis.map((r) => r.porAgenda && agendasMenu ? (
                      <div key={r.id} data-menu-grupo={r.id}>
                        <button type="button" onClick={() => setGruposAbertos((g) => ({ ...g, [r.id]: !g[r.id] }))} className="hub-subitem hub-subgrupo" data-ativo={pathname === r.id} aria-expanded={!!gruposAbertos[r.id]}>
                          <span>{r.rotulo || r.nome}</span>
                          <ChevronDown size={12} className="hub-seta" data-aberta={!!gruposAbertos[r.id]} />
                        </button>
                        {gruposAbertos[r.id] && <Suspense fallback={null}><SubAbasAgenda ehGeral={agendasMenu.geral} agendas={agendasMenu.agendas} /></Suspense>}
                      </div>
                    ) : r.porCanal ? (
                      <div key={r.id} data-menu-adsense={r.id === "/ads" ? "" : undefined} data-menu-grupo={r.id}>
                        <button type="button" onClick={() => setGruposAbertos((g) => ({ ...g, [r.id]: !g[r.id] }))} className="hub-subitem hub-subgrupo" data-ativo={pathname === r.id || !!pathname?.startsWith(r.id + "/")} aria-expanded={!!gruposAbertos[r.id]}>
                          <span>{r.rotulo || r.nome}</span>
                          <ChevronDown size={12} className="hub-seta" data-aberta={!!gruposAbertos[r.id]} />
                        </button>
                        {gruposAbertos[r.id] && (
                          <div className="hub-subsub">
                            <Link href={r.id} className="hub-subitem" data-ativo={pathname === r.id}>{r.primeiroItem || "Análise global"}</Link>
                            {(r.fonteCanais === "afiliados" ? canaisAfil : canaisAds).map((c) => (
                              <Link key={c} href={`${r.id}/${slugCanal(c)}`} className="hub-subitem" data-ativo={pathname === `${r.id}/${slugCanal(c)}`}>{c}</Link>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <Link key={r.id} href={r.id} className="hub-subitem" data-ativo={pathname === r.id}>
                        {r.prefixo ? `${r.prefixo} ` : ""}{r.rotulo || r.nome}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* SUGESTÕES PARA O APLICATIVO — sempre a última aba do menu, liberada para todos os usuários logados */}
          <Link href="/sugestoes" title="Sugestões para o aplicativo" className="hub-item" data-ativo={pathname === "/sugestoes"} data-menu-sugestoes>
            <Lightbulb size={18} />
            {sidebarAberta && <span className="hub-rotulo">Sugestões para o aplicativo</span>}
          </Link>
        </nav>

        <div className="hub-pe">
          {sidebarAberta ? (
            <div className="hub-usuario">
              {emailUsuario && <button type="button" onClick={abrirEscolhaDeAvatar} data-meu-avatar title="Escolher meu avatar (personagem ou foto)" className="cursor-pointer rounded-full shrink-0" style={{ background: "none", border: 0, padding: 0 }}><Avatar email={emailUsuario} tamanho={34} /></button>}
              <div className="hub-usuario-info">
                {nomePersonalizado(emailUsuario) && <div className="hub-usuario-nome">{nomePersonalizado(emailUsuario)}</div>}
                <div className="hub-usuario-email" data-usuario-email>{emailUsuario || "Utilizador"}</div>
                <span className="hub-perfil">{nomeDoNivel(perfilUsuario)}</span>
              </div>
            </div>
          ) : (
            emailUsuario && <button type="button" onClick={abrirEscolhaDeAvatar} data-meu-avatar title="Escolher meu avatar" className="cursor-pointer mx-auto block" style={{ background: "none", border: 0, padding: 0 }}><Avatar email={emailUsuario} tamanho={30} /></button>
          )}
          <div className="hub-acoes">
            <button onClick={alternarTema} title="Alternar tema claro / escuro" aria-label="Alternar tema claro / escuro" className="hub-acao">
              {modoEscuro ? <Sun size={15} /> : <Moon size={15} />}
              {sidebarAberta && <span>{modoEscuro ? "Claro" : "Escuro"}</span>}
            </button>
            <button type="button" onClick={() => window.dispatchEvent(new Event(EVENTO_PEDIR_ATUALIZACAO))} data-atualizar-permissoes title="Atualizar minhas permissões (sem sair e entrar de novo)" aria-label="Atualizar minhas permissões" className="hub-acao">
              <RefreshCw size={15} />
              {sidebarAberta && <span>Atualizar</span>}
            </button>
            <button onClick={handleSair} title="Sair da conta" aria-label="Sair da conta" className="hub-acao" data-perigo="true">
              <LogOut size={15} />
              {sidebarAberta && <span>Sair</span>}
            </button>
          </div>
        </div>
      </aside>

      <style jsx global>{`
        .min-h-screen {
          padding-left: ${sidebarAberta ? '15rem' : '4rem'} !important;
          transition: padding-left 0.25s ease !important;
        }
        @media print {
          .min-h-screen { padding-left: 0 !important; }
        }
        @media (max-width: 768px) {
          aside.hub-aside {
            display: none !important;
          }
          .min-h-screen {
            padding-left: 1rem !important;
          }
        }
      `}</style>
    </>
  );
}
