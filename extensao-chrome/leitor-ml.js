// Leitor da lista de anúncios do Mercado Livre (vendedores.mercadolivre.com.br/anuncios).
// As duas funções abaixo são injetadas na aba e precisam ser autossuficientes (nada de variáveis de fora).
//  lerListaML      -> SÓ LÊ: linhas da página atual (código, título, etiqueta "Sem vídeo") e a paginação.
//  irParaProxima   -> o ÚNICO clique da varredura: o botão "Seguinte" da paginação. Não toca em anúncio, preço, estoque ou qualquer outro botão.
self.LEITOR_ML = {
  lerListaML: function () {
    const linhas = [...document.querySelectorAll(".sll-list-grid-row")];
    const itens = [];
    for (const linha of linhas) {
      const codigos = [...linha.querySelectorAll(".sll-list-copyable-id")].map((e) => (e.textContent || "").trim());
      const id = (codigos.find((t) => /^#\d{6,20}$/.test(t)) || "").slice(1);
      if (!id) continue;
      const a = linha.querySelector(".sll-list-overflow-tooltip__content a");
      const semVideo = [...linha.querySelectorAll(".andes-badge__content")].some((e) => /^\s*Sem vídeo\s*$/i.test(e.textContent || ""));
      itens.push({ id, titulo: ((a && a.textContent) || "").trim().slice(0, 100), semVideo });
    }
    const nav = document.querySelector('nav[aria-label="Paginação"]');
    let atual = 1, total = 1, temProxima = false;
    if (nav) {
      const cur = nav.querySelector('li[class*="--current"]');
      atual = cur ? parseInt(cur.textContent, 10) || 1 : 1;
      const nums = [...nav.querySelectorAll("li")].map((li) => parseInt(li.textContent, 10)).filter((n) => n > 0);
      total = Math.max(atual, ...nums);
      const prox = nav.querySelector("li.andes-pagination__button--next");
      temProxima = !!prox && !/disabled/.test(prox.className) && !!prox.querySelector("a,button");
    }
    const m = (document.body.innerText || "").match(/([\d.]+)\s+anúncios/);
    const totalAnuncios = m ? parseInt(m[1].replace(/\./g, ""), 10) || null : null;
    return { itens, atual, total, temProxima, totalAnuncios, assinatura: atual + ":" + itens.slice(0, 4).map((i) => i.id).join(",") };
  },
  irParaProxima: function () {
    const nav = document.querySelector('nav[aria-label="Paginação"]');
    const prox = nav && nav.querySelector("li.andes-pagination__button--next");
    if (!prox || /disabled/.test(prox.className)) return false;
    const alvo = prox.querySelector("a,button");
    if (!alvo) return false;
    alvo.click();
    return true;
  },
};
