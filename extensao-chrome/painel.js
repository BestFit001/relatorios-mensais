// Painel lateral do Robô do Hub. Só LÊ as abas que a pessoa marca; tudo que vira ação acontece no Hub, depois de ela confirmar.
(() => {
  const C = self.CONFIG_HUB;
  const $ = (id) => document.getElementById(id);
  const ORIGENS_TODAS = ["https://*/*", "http://*/*"];
  // páginas que a extensão nunca lê (login, banco, e-mail, pagamento): proteção para a pessoa não mandar dado sensível à IA sem querer
  const SENSIVEL = /^(accounts\.google\.com|mail\.google\.com|outlook\.(live|office|office365)\.com|login\.[^/]*|auth\.[^/]*|[^/]*(banco|bank|itau|bradesco|santander|nubank|paypal)[^/]*|caixa\.gov\.br)$/i;
  const CAMINHO_SENSIVEL = /\/(login|signin|sign-in|entrar|senha|password|checkout|pagamento|payment)(\/|$|\?)/i;

  let sessao = null;                 // { access_token, refresh_token, expires_at, email }
  let perfil = null;
  let historico = [];                // mensagens da conversa: { role, content }
  let abas = [];                     // abas http(s) da janela
  let marcadas = new Set();
  let pag = { pagina: 1, tamanho: 10 };
  let ocupado = false;

  // ---------------- sessão ----------------
  const guardarSessao = (s) => chrome.storage.local.set({ sessao: s });
  async function pedirToken(corpo, tipo) {
    const r = await fetch(`${C.SUPABASE_URL}/auth/v1/token?grant_type=${tipo}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: C.SUPABASE_ANON_KEY }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error_description || j.msg || "Falha no login"), { status: r.status });
    return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + 3000, email: (j.user && j.user.email) || (sessao && sessao.email) || "" };
  }
  async function tokenValido() {
    if (!sessao) throw new Error("sem-sessao");
    if (sessao.expires_at * 1000 - Date.now() > 60000) return sessao.access_token;
    try { sessao = await pedirToken({ refresh_token: sessao.refresh_token }, "refresh_token"); await guardarSessao(sessao); return sessao.access_token; }
    catch { await sairLocal(); throw new Error("sem-sessao"); }
  }
  async function api(caminho, opcoes = {}) {
    const chamar = async () => fetch(C.APP_URL + caminho, { ...opcoes, cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await tokenValido()) } });
    let r = await chamar();
    if (r.status === 401 && sessao) { sessao.expires_at = 0; r = await chamar(); }   // uma segunda chance com o token renovado
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { await sairLocal(); throw new Error("sem-sessao"); }
    return { ok: r.ok, status: r.status, dados: j };
  }
  async function sairLocal() { sessao = null; perfil = null; await chrome.storage.local.remove("sessao"); mostrar("login"); }
  function mostrar(tela) { $("tela-login").hidden = tela !== "login"; $("tela-robo").hidden = tela !== "robo"; }

  // ---------------- texto seguro ----------------
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const formatar = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  function addMsg(classe, texto, extra) {
    const d = document.createElement("div");
    d.className = "msg " + classe;
    if (classe === "robo") d.innerHTML = formatar(texto); else d.textContent = texto;
    if (extra) { const s = document.createElement("span"); s.className = "lidas"; s.textContent = extra; d.appendChild(s); }
    $("conversa").appendChild(d);
    d.scrollIntoView({ block: "end" });
    return d;
  }

  // ---------------- abas ----------------
  const TITULO_SENSIVEL = /\b(entrar|login|log in|sign ?in|senha|password|internet banking|pagamento|payment|checkout)\b/i;
  function ehSensivel(url, titulo) {
    try { const u = new URL(url); return SENSIVEL.test(u.hostname) || CAMINHO_SENSIVEL.test(u.pathname + u.search) || TITULO_SENSIVEL.test(titulo || ""); } catch { return true; }
  }
  async function carregarAbas() {
    const todas = await chrome.tabs.query({ currentWindow: true });
    abas = todas.filter((t) => t.id != null && /^https?:\/\//i.test(t.url || ""));
    const vivas = new Set(abas.map((t) => t.id));
    marcadas = new Set([...marcadas].filter((id) => vivas.has(id)));
    if (!marcadas.size) { const ativa = abas.find((t) => t.active && !ehSensivel(t.url, t.title)); if (ativa) marcadas.add(ativa.id); }
    await conferirPermissao();
    atualizarVarredura();
    desenharAbas();
  }
  async function conferirPermissao() {
    let tem = false;
    try { tem = await chrome.permissions.contains({ origins: ORIGENS_TODAS }); } catch { tem = false; }
    $("aviso-permissao").hidden = tem;
  }
  function desenharAbas() {
    const ul = $("lista-abas"); ul.textContent = "";
    const total = abas.length;
    const tam = pag.tamanho === 0 ? Math.max(total, 1) : pag.tamanho;
    const paginas = Math.max(1, Math.ceil(total / tam));
    if (pag.pagina > paginas) pag.pagina = paginas;
    const inicio = (pag.pagina - 1) * tam, fatia = abas.slice(inicio, inicio + tam);
    if (!total) { const li = document.createElement("li"); li.className = "nota"; li.textContent = "Nenhuma aba de site aberta nesta janela."; ul.appendChild(li); }
    for (const t of fatia) {
      const bloq = ehSensivel(t.url, t.title);
      const li = document.createElement("li"); if (bloq) li.className = "bloqueada";
      const lb = document.createElement("label");
      const cb = document.createElement("input"); cb.type = "checkbox"; cb.dataset.aba = String(t.id); cb.checked = marcadas.has(t.id) && !bloq; cb.disabled = bloq;
      cb.addEventListener("change", () => { if (cb.checked) marcadas.add(t.id); else marcadas.delete(t.id); atualizarContagem(); });
      const bloco = document.createElement("span");
      const a = document.createElement("span"); a.className = "t"; a.textContent = (t.title || t.url) + (t.active ? " (ativa)" : "");
      const b = document.createElement("span"); b.className = "u"; b.textContent = bloq ? "Página sensível (login, banco, e-mail ou pagamento): não é lida" : t.url;
      bloco.append(a, b); lb.append(cb, bloco); li.appendChild(lb); ul.appendChild(li);
    }
    // paginação com seletor de itens por página
    const p = $("pag-abas"); p.textContent = "";
    const info = document.createElement("span"); info.dataset.pagInfo = "1";
    info.textContent = total ? `${inicio + 1}–${Math.min(inicio + tam, total)} de ${total} abas` : "";
    const sel = document.createElement("select"); sel.dataset.tamanho = "1"; sel.setAttribute("aria-label", "Abas por página");
    for (const [v, r] of [[10, "10"], [20, "20"], [50, "50"], [0, "Todas"]]) { const o = document.createElement("option"); o.value = String(v); o.textContent = r; if (v === pag.tamanho) o.selected = true; sel.appendChild(o); }
    sel.addEventListener("change", () => { pag.tamanho = Number(sel.value); pag.pagina = 1; desenharAbas(); });
    const ant = document.createElement("button"); ant.type = "button"; ant.textContent = "‹"; ant.dataset.ant = "1"; ant.disabled = pag.pagina <= 1; ant.addEventListener("click", () => { pag.pagina--; desenharAbas(); });
    const prox = document.createElement("button"); prox.type = "button"; prox.textContent = "›"; prox.dataset.prox = "1"; prox.disabled = pag.pagina >= paginas; prox.addEventListener("click", () => { pag.pagina++; desenharAbas(); });
    p.append(info, sel, ant, prox);
    atualizarContagem();
  }
  function atualizarContagem() { const n = marcadas.size; $("contagem-abas").textContent = n ? `${n} aba${n > 1 ? "s" : ""} marcada${n > 1 ? "s" : ""}` : "Nenhuma aba marcada"; }

  // função injetada na aba (somente leitura)
  function extrairPagina() {
    const max = 12000;
    // defesa extra: página com campo de senha ou de cartão nunca é lida, mesmo que o endereço pareça comum
    if (document.querySelector('input[type="password"], input[autocomplete="cc-number"]')) return { sensivel: true, titulo: document.title || "", url: location.href, texto: "", selecao: "" };
    let t = (document.body && document.body.innerText) || "";
    t = t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
    const d = document.querySelector('meta[name="description"]');
    return { titulo: document.title || "", url: location.href, texto: (d && d.content ? "Descrição: " + d.content + "\n\n" : "") + t, selecao: String(getSelection() || "").slice(0, 3000) };
  }
  async function lerMarcadas() {
    const ids = [...marcadas].filter((id) => { const t = abas.find((x) => x.id === id); return t && !ehSensivel(t.url, t.title); }).slice(0, 6);
    const rs = await Promise.allSettled(ids.map((id) => chrome.scripting.executeScript({ target: { tabId: id }, func: extrairPagina })));
    const paginas = [], falhas = [];
    rs.forEach((r, i) => { const v = r.status === "fulfilled" && r.value && r.value[0] && r.value[0].result; if (v && v.url && !v.sensivel) paginas.push(v); else falhas.push(ids[i]); });
    return { paginas, falhas };
  }

  // ---------------- varredura: anúncios sem vídeo no Mercado Livre ----------------
  // Só aparece quando a aba ativa é a lista de anúncios do ML. O único clique é o "Seguinte" da paginação (ver leitor-ml.js);
  // antes de cada passo confere que a aba continua na lista, e a pessoa pode parar a qualquer momento.
  const ML_LISTA = /^https:\/\/vendedores\.mercadolivre\.com\.br\/anuncios(?:[\/?#]|$)/;
  const MAX_PAGINAS_VARREDURA = 80;
  let varrendo = false, pararVarredura = false;
  let resultado = null;                 // { itens, lidos, total, paginas, parcial, url }
  let pagRes = { pagina: 1, tamanho: 10 };
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const executar1 = async (tabId, func) => { const r = await chrome.scripting.executeScript({ target: { tabId }, func }); return r && r[0] ? r[0].result : null; };
  const abaDaLista = () => abas.find((t) => t.active && ML_LISTA.test(t.url || "")) || abas.find((t) => ML_LISTA.test(t.url || ""));
  async function atualizarVarredura() {
    let tem = false;
    try { tem = await chrome.permissions.contains({ origins: ORIGENS_TODAS }); } catch { tem = false; }
    $("secao-varredura").hidden = !(abaDaLista() && tem) && !varrendo && !resultado;
  }
  const statusVarredura = (t) => { $("varredura-status").textContent = t; };
  // lê a página até ela "assentar": as etiquetas (como "Sem vídeo") podem chegar um instante depois das linhas
  async function lerEstavel(tabId) {
    const L = self.LEITOR_ML;
    let a = await executar1(tabId, L.lerListaML);
    for (let n = 0; n < 4 && a; n++) {
      await dormir(1000);
      const b = await executar1(tabId, L.lerListaML);
      if (!b) return a;
      const marca = (x) => x.assinatura + "|" + x.itens.length + "|" + x.itens.filter((i) => i.semVideo).length;
      if (marca(a) === marca(b)) return b;
      a = b;
    }
    return a;
  }
  async function pausaCancelavel(ms) { const fim = Date.now() + ms; while (Date.now() < fim && !pararVarredura) await dormir(250); }

  async function iniciarVarredura() {
    const aba = abaDaLista();
    if (!aba || varrendo) return;
    varrendo = true; pararVarredura = false; resultado = null; $("varredura-resultado").hidden = true; $("varredura-retorno").textContent = "";
    $("iniciar-varredura").hidden = true; $("parar-varredura").hidden = false;
    const L = self.LEITOR_ML;
    const vistos = new Set(), semVideo = [];
    let lidos = 0, paginasLidas = 0, total = 1, totalAnuncios = null, aviso = "", parcial = false;
    try {
      let est = await lerEstavel(aba.id);
      if (!est || !est.itens.length) throw new Error("Não achei anúncios nesta tela. Espere a lista carregar e tente de novo.");
      if (est.atual !== 1) throw new Error("Vá para a página 1 da lista antes de começar, para eu contar tudo.");
      for (;;) {
        for (const i of est.itens) if (!vistos.has(i.id)) { vistos.add(i.id); lidos++; if (i.semVideo) semVideo.push({ id: i.id, titulo: i.titulo }); }
        paginasLidas++; total = est.total; if (est.totalAnuncios) totalAnuncios = est.totalAnuncios;
        statusVarredura(`Lendo a página ${est.atual} de ${est.total} · ${lidos} anúncios lidos · ${semVideo.length} sem vídeo`);
        if (pararVarredura) { parcial = true; aviso = "Você parou a varredura: a contagem é parcial."; break; }
        if (!est.temProxima) break;
        if (paginasLidas >= MAX_PAGINAS_VARREDURA) { parcial = true; aviso = `Parei em ${MAX_PAGINAS_VARREDURA} páginas (limite de segurança): a contagem é parcial.`; break; }
        await pausaCancelavel(2500 + Math.random() * 2000);
        if (pararVarredura) { parcial = true; aviso = "Você parou a varredura: a contagem é parcial."; break; }
        const agora = await chrome.tabs.get(aba.id);
        if (!ML_LISTA.test(agora.url || "")) { parcial = true; aviso = "A aba saiu da lista de anúncios, então parei: a contagem é parcial."; break; }
        const antes = est.assinatura;
        const clicou = await executar1(aba.id, L.irParaProxima);
        if (!clicou) { parcial = true; aviso = "Não achei o botão Seguinte, então parei: a contagem é parcial."; break; }
        let novo = null; const limite = Date.now() + 25000;
        while (Date.now() < limite && !pararVarredura) {
          await dormir(800);
          const lido = await executar1(aba.id, L.lerListaML);
          if (lido && lido.itens.length && lido.assinatura !== antes) { novo = lido; break; }
        }
        if (!novo) { parcial = true; aviso = pararVarredura ? "Você parou a varredura: a contagem é parcial." : "A próxima página não carregou, então parei: a contagem é parcial."; break; }
        est = (await lerEstavel(aba.id)) || novo;
      }
      resultado = { itens: semVideo, lidos, total: totalAnuncios || lidos, paginas: paginasLidas, parcial, url: aba.url };
      statusVarredura(aviso || `Pronto: ${paginasLidas} páginas lidas.`);
      pagRes = { pagina: 1, tamanho: 10 }; desenharResultado();
    } catch (e) {
      statusVarredura(e && e.message ? e.message : "Não consegui ler a lista. Confira a permissão de leitura das abas.");
      if (lidos) { resultado = { itens: semVideo, lidos, total: totalAnuncios || lidos, paginas: paginasLidas, parcial: true, url: aba.url }; pagRes = { pagina: 1, tamanho: 10 }; desenharResultado(); }
    }
    varrendo = false; $("iniciar-varredura").hidden = false; $("parar-varredura").hidden = true;
    atualizarVarredura();
  }

  function desenharResultado() {
    const r = resultado; if (!r) return;
    $("varredura-resultado").hidden = false;
    const pct = r.lidos ? Math.round((r.itens.length / r.lidos) * 100) : 0;
    $("varredura-resumo").textContent = `${r.itens.length} de ${r.lidos} anúncios lidos estão sem vídeo (${pct}%)${r.parcial ? " · contagem parcial" : ""}. Vale para os filtros que estavam na tela.`;
    const ul = $("varredura-lista"); ul.textContent = "";
    const total = r.itens.length, tam = pagRes.tamanho === 0 ? Math.max(total, 1) : pagRes.tamanho, paginas = Math.max(1, Math.ceil(total / tam));
    if (pagRes.pagina > paginas) pagRes.pagina = paginas;
    const inicio = (pagRes.pagina - 1) * tam;
    if (!total) { const li = document.createElement("li"); li.className = "nota"; li.textContent = "Nenhum anúncio sem vídeo nas páginas lidas."; ul.appendChild(li); }
    for (const i of r.itens.slice(inicio, inicio + tam)) {
      const li = document.createElement("li"); const bloco = document.createElement("span");
      const a = document.createElement("span"); a.className = "t"; a.textContent = i.titulo || "(sem título)";
      const b = document.createElement("span"); b.className = "u"; b.textContent = "#" + i.id;
      bloco.append(a, b); li.appendChild(bloco); ul.appendChild(li);
    }
    const p = $("varredura-pag"); p.textContent = "";
    const info = document.createElement("span"); info.textContent = total ? `${inicio + 1}–${Math.min(inicio + tam, total)} de ${total} anúncios` : "";
    const sel = document.createElement("select"); sel.setAttribute("aria-label", "Anúncios por página");
    for (const [v, rot] of [[10, "10"], [20, "20"], [50, "50"], [0, "Todos"]]) { const o = document.createElement("option"); o.value = String(v); o.textContent = rot; if (v === pagRes.tamanho) o.selected = true; sel.appendChild(o); }
    sel.addEventListener("change", () => { pagRes.tamanho = Number(sel.value); pagRes.pagina = 1; desenharResultado(); });
    const ant = document.createElement("button"); ant.type = "button"; ant.textContent = "‹"; ant.disabled = pagRes.pagina <= 1; ant.addEventListener("click", () => { pagRes.pagina--; desenharResultado(); });
    const prox = document.createElement("button"); prox.type = "button"; prox.textContent = "›"; prox.disabled = pagRes.pagina >= paginas; prox.addEventListener("click", () => { pagRes.pagina++; desenharResultado(); });
    p.append(info, sel, ant, prox);
    const dt = $("varredura-data"); if (!dt.value) { const d = new Date(Date.now() + 7 * 86400000 - 3 * 3600000); dt.value = d.toISOString().slice(0, 10); }
    $("varredura-enviar").disabled = !total; $("varredura-tarefa").disabled = !total;
  }

  async function enviarAoHub(tipo, dados, botao) {
    botao.disabled = true; const out = $("varredura-retorno"); out.textContent = "Enviando…";
    try {
      const x = await api("/api/extensao", { method: "POST", body: JSON.stringify({ acao: "executar", tipo, dados }) });
      out.textContent = x.ok ? "✔ " + (x.dados.mensagem || "Feito.") : (x.dados.erro || "Não consegui agora."); out.dataset.estado = x.ok ? "ok" : "erro";
      if (!x.ok) botao.disabled = false;
    } catch (e) { if (e.message !== "sem-sessao") { out.textContent = "Sem conexão. Tente de novo."; out.dataset.estado = "erro"; botao.disabled = false; } }
  }
  $("iniciar-varredura").addEventListener("click", iniciarVarredura);
  $("parar-varredura").addEventListener("click", () => { pararVarredura = true; statusVarredura("Parando…"); });
  $("varredura-enviar").addEventListener("click", () => resultado && enviarAoHub("salvar_varredura", { fonte: "ml_sem_video", lidos: resultado.lidos, total: resultado.total, paginas: resultado.paginas, itens: resultado.itens }, $("varredura-enviar")));
  $("varredura-tarefa").addEventListener("click", () => {
    if (!resultado) return;
    const data = $("varredura-data").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { $("varredura-retorno").textContent = "Escolha o prazo da tarefa."; return; }
    const n = resultado.itens.length;
    enviarAoHub("criar_tarefa", { titulo: `Adicionar vídeo em ${n} anúncios do Mercado Livre`, descricao: "Lista dos anúncios sem vídeo: use o botão Enviar a lista ao Hub na extensão e abra o robô do Hub (caixa da extensão).", data_entrega: data, prioridade: "Média", origem: resultado.url }, $("varredura-tarefa"));
  });

  // ---------------- conversa ----------------
  function cartaoAcao(a, tipoApi, dados, titulo, detalhe, rotulo) {
    const box = document.createElement("div"); box.className = "acao"; box.dataset.acaoCard = tipoApi;
    const k = document.createElement("span"); k.className = "tipo"; k.textContent = tipoApi === "criar_tarefa" ? "Ação no Hub: tarefa" : tipoApi === "enviar_post" ? "Ação no Hub: post" : "Ação no Hub: concorrente";
    const h = document.createElement("h4"); h.textContent = titulo;
    const p = document.createElement("p"); p.textContent = detalhe;
    const b = document.createElement("button"); b.type = "button"; b.className = "primario"; b.dataset.executar = tipoApi; b.textContent = rotulo;
    const r = document.createElement("span");
    b.addEventListener("click", async () => {
      b.disabled = true; r.textContent = "";
      try {
        const x = await api("/api/extensao", { method: "POST", body: JSON.stringify({ acao: "executar", tipo: tipoApi, dados }) });
        if (x.ok) { r.className = "feito"; r.dataset.resultado = "ok"; r.textContent = "✔ " + (x.dados.mensagem || "Feito."); b.hidden = true; }
        else { r.className = "falhou"; r.dataset.resultado = "erro"; r.textContent = x.dados.erro || "Não consegui agora."; b.disabled = false; }
      } catch (e) { if (e.message !== "sem-sessao") { r.className = "falhou"; r.textContent = "Sem conexão. Tente de novo."; b.disabled = false; } }
    });
    box.append(k, h, p, b, r);
    $("conversa").appendChild(box); box.scrollIntoView({ block: "end" });
  }
  function desenharAcoes(resp) {
    for (const a of resp.acoes || []) {
      if (a.tipo === "criar_tarefa") cartaoAcao(a, "criar_tarefa", a, a.titulo, `Entrega: ${a.data_entrega.split("-").reverse().join("/")} · Prioridade ${a.prioridade}${a.descricao ? "\n" + a.descricao : ""}`, "Criar tarefa no Hub");
      else if (a.tipo === "salvar_concorrente") cartaoAcao(a, "salvar_concorrente", a, a.titulo || "Anúncio de concorrente", `${a.url}${a.nota ? "\n" + a.nota : ""}`, "Enviar ao Monitor de concorrentes");
    }
    for (const p of resp.posts || []) cartaoAcao(p, "enviar_post", p, p.titulo, `${p.tipo} · ${p.formato}\nIdeia: ${p.ideia}${p.legenda ? "\nLegenda: " + p.legenda.slice(0, 200) : ""}`, "Enviar post ao Hub");
  }

  // pedido por chat ("confira quantos anúncios estão sem vídeo") com a lista de anúncios do ML aberta: faz a varredura em vez de perguntar à IA
  const PEDIDO_SEM_VIDEO = /(sem|falta|quantos|contar|conte|confer\w*|confira|levant\w*).*v[ií]deo|v[ií]deo.*(sem|falta)/i;
  async function pedidoDeVarredura(texto) {
    if (!PEDIDO_SEM_VIDEO.test(texto)) return false;
    if (!abaDaLista()) {
      // diagnóstico: o pedido é de contagem, mas a aba da lista do ML não foi reconhecida nesta janela
      const ativa = abas.find((x) => x.active);
      let onde = "nenhuma aba de site"; try { if (ativa) { const u = new URL(ativa.url); onde = u.hostname + u.pathname; } } catch { /* ignora */ }
      if (/mercadolivre/i.test(onde) || abas.some((x) => /mercadolivre/i.test(x.url || ""))) {
        addMsg("eu", texto); $("pergunta").value = "";
        addMsg("robo falha", `Quero contar, mas não reconheci a lista de anúncios nesta janela (aba ativa: ${onde}). Abra vendedores.mercadolivre.com.br/anuncios na página 1 e peça de novo.`);
        return true;
      }
      return false;
    }
    addMsg("eu", texto); $("pergunta").value = "";
    if (varrendo) { addMsg("robo", "A contagem já está rodando: acompanhe no bloco \"Contar anúncios sem vídeo\"."); return true; }
    let tem = false;
    try { tem = await chrome.permissions.contains({ origins: ORIGENS_TODAS }); } catch { tem = false; }
    if (!tem) { addMsg("robo falha", "Para ler a lista de anúncios, clique em \"Permitir leitura das abas\" no topo do painel e peça de novo."); return true; }
    addMsg("robo", "Vou passar as páginas da lista do Mercado Livre e contar os anúncios sem vídeo. Só leio e clico em \"Seguinte\", com pausas, e não altero nada. Dá para parar no botão Parar.");
    await atualizarVarredura(); $("secao-varredura").scrollIntoView({ block: "start" });
    iniciarVarredura();
    return true;
  }

  async function enviar(texto) {
    texto = String(texto || "").trim();
    if (!texto || ocupado) return;
    if (await pedidoDeVarredura(texto)) return;
    ocupado = true; $("enviar").disabled = true;
    addMsg("eu", texto);
    $("pergunta").value = "";
    const espera = addMsg("robo pensando", "Lendo as abas e pensando…");
    try {
      const { paginas, falhas } = await lerMarcadas();
      historico.push({ role: "user", content: texto });
      const x = await api("/api/extensao", { method: "POST", body: JSON.stringify({ acao: "perguntar", mensagens: historico.slice(-10), paginas }) });
      espera.remove();
      if (!x.ok) { historico.pop(); addMsg("robo falha", x.dados.erro || "Não consegui responder agora."); }
      else {
        historico.push({ role: "assistant", content: x.dados.resposta });
        const lidas = paginas.length ? `Li ${paginas.length} aba${paginas.length > 1 ? "s" : ""}${falhas.length ? ` (${falhas.length} não consegui ler: confira a permissão)` : ""}.` : (marcadas.size ? "Não consegui ler as abas marcadas: confira a permissão." : "");
        addMsg("robo", x.dados.resposta, lidas);
        desenharAcoes(x.dados);
      }
    } catch (e) { espera.remove(); if (e.message !== "sem-sessao") { historico.pop(); addMsg("robo falha", "Sem conexão com o Hub. Confira a internet e tente de novo."); } }
    ocupado = false; $("enviar").disabled = false; $("pergunta").focus();
  }

  // ---------------- início ----------------
  async function entrarNoRobo() {
    const x = await api("/api/extensao?acao=perfil");
    if (!x.ok) { await sairLocal(); $("login-erro").hidden = false; $("login-erro").textContent = x.dados.erro || "Seu acesso não está liberado."; return; }
    perfil = x.dados;
    $("quem").textContent = (perfil.nome ? `${perfil.nome} · ${perfil.email}` : perfil.email) + ` · v${chrome.runtime.getManifest().version}`;
    mostrar("robo");
    await carregarAbas();
  }

  $("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = $("login-enviar"), er = $("login-erro");
    er.hidden = true; b.disabled = true;
    try {
      sessao = await pedirToken({ email: $("login-email").value.trim().toLowerCase(), password: $("login-senha").value }, "password");
      await guardarSessao(sessao); $("login-senha").value = "";
      await entrarNoRobo();
    } catch (err) {
      if (err.message === "sem-sessao") { /* já voltou ao login */ }
      else { er.hidden = false; er.textContent = /ban|disabled/i.test(err.message) ? "Seu acesso está desativado. Fale com o administrador." : err.status === 400 ? "E-mail ou senha incorretos. Se é o primeiro acesso, peça um link ao administrador do Hub." : "Não consegui entrar agora. Confira a internet."; }
    }
    b.disabled = false;
  });
  $("sair").addEventListener("click", async () => { historico = []; $("conversa").textContent = ""; await sairLocal(); });
  $("form-pergunta").addEventListener("submit", (e) => { e.preventDefault(); enviar($("pergunta").value); });
  $("pergunta").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar($("pergunta").value); } });
  $("nova-conversa").addEventListener("click", () => { historico = []; $("conversa").textContent = ""; });
  $("atualizar-abas").addEventListener("click", carregarAbas);
  $("dar-permissao").addEventListener("click", async () => { try { await chrome.permissions.request({ origins: ORIGENS_TODAS }); } catch { /* a pessoa recusou */ } await conferirPermissao(); atualizarVarredura(); });
  document.querySelectorAll("[data-sugestao]").forEach((b) => b.addEventListener("click", () => enviar(b.dataset.sugestao)));

  let t0;
  const reagir = () => { clearTimeout(t0); t0 = setTimeout(() => { if (!$("tela-robo").hidden) carregarAbas(); }, 400); };
  chrome.tabs.onActivated.addListener(reagir); chrome.tabs.onRemoved.addListener(reagir); chrome.tabs.onCreated.addListener(reagir);
  chrome.tabs.onUpdated.addListener((_id, info) => { if (info.status === "complete" || info.title) reagir(); });

  (async () => {
    const guardado = await chrome.storage.local.get("sessao");
    if (guardado.sessao && guardado.sessao.refresh_token) { sessao = guardado.sessao; try { await entrarNoRobo(); return; } catch { /* cai no login */ } }
    mostrar("login");
  })();
})();
