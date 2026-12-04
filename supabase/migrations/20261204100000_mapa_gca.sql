-- Mapa GCA: espelho dos produtos da conta GCA no Tiny (lidos pela API) e dos canais em que cada um está mapeado/anunciado.
-- "mapeamentos" guarda o que o Tiny devolveu, como veio; "canais" é a lista de chaves de canal extraída dele (para filtrar rápido).
create table if not exists public.gca_produtos (
  id text primary key,                 -- id do produto no Tiny (conta GCA)
  sku text not null default '',
  nome text not null default '',
  situacao text,                       -- A = ativo, I = inativo
  tipo_variacao text,                  -- N = normal, P = pai, V = variação
  id_pai text,
  preco numeric,
  preco_custo numeric,
  unidade text,
  mapeamentos jsonb,
  canais text[] not null default '{}',
  detalhado_em timestamptz,            -- quando os detalhes (mapeamentos) foram lidos
  atualizado_em timestamptz not null default now()
);
create index if not exists gca_produtos_sku_idx on public.gca_produtos (sku);
create index if not exists gca_produtos_detalhado_idx on public.gca_produtos (detalhado_em);

-- nomes dos canais (o Tiny devolve o id da integração; a pessoa dá o nome que usa no dia a dia)
create table if not exists public.gca_canais (
  id text primary key,
  nome text not null default '',
  atualizado_em timestamptz not null default now()
);
