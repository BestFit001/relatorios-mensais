import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  productionBrowserSourceMaps: false,

  // Impede que os pacotes pesados sejam incluídos no bundle analisado pelo worker de build
  serverExternalPackages: [
    "xlsx",
    "html-to-image",
    "@supabase/supabase-js",
  ],

  typescript: {
    ignoreBuildErrors: true,
  },

  // Desativa a coleta pesada de arquivos em memória.
  // ATENÇÃO: não excluir @supabase aqui. As rotas de API (/api/exportar-tiny, /api/descricao-ia,
  // /api/tarefas/alertas) usam esse pacote em tempo de execução: sem eles dentro da função publicada na Vercel a rota
  // falha ao carregar e responde 500 com corpo vazio. O xlsx só roda no navegador, então pode continuar excluído.
  outputFileTracingIncludes: {},
  outputFileTracingExcludes: {
    "*": [
      "node_modules/xlsx/**/*",
    ],
  },

  // Padronização IA e Gerador de imagens viraram sub-abas de Novos Cadastros (tela única /produtos); os endereços antigos continuam funcionando.
  // O que vem na URL (por exemplo ?canva=ok, do retorno do Canva) é repassado.
  async redirects() {
    return [
      { source: "/padronizacao", destination: "/produtos?aba=padronizacao", permanent: false },
      { source: "/gerador-imagens", destination: "/produtos?aba=imagens", permanent: false },
    ];
  },

  // O pptxgenjs (botão "Baixar PPTX" da Apresentação Time) importa node:fs e node:https, que só usa no servidor.
  // No navegador esses módulos ficam vazios.
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:/, (res: { request: string }) => {
        res.request = res.request.replace(/^node:/, "");
      }));
      config.resolve = config.resolve || {};
      config.resolve.fallback = { ...(config.resolve.fallback || {}), fs: false, https: false, http: false };
    }
    return config;
  },

  experimental: {
    cpus: 1,
    // Desativa paralelismo excessivo na compilação do servidor
    parallelServerCompiles: false,
  },
};

export default nextConfig;