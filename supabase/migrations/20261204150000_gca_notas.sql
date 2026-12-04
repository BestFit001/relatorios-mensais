-- Notas fiscais da conta GCA lidas do Tiny (API v3), para a sub-aba "Notas e pedidos" do Mapa GCA.
-- Sem dados do cliente. RLS ligada e sem políticas: só o servidor (chave de serviço) lê e grava.
create table if not exists public.gca_notas (
  id text primary key,
  numero text not null default '',
  serie text not null default '',
  tipo text not null default '',
  situacao int,
  data_emissao text not null default '',
  valor numeric,
  chave_acesso text not null default '',
  canal text not null default '',
  pedido_ecommerce text not null default '',
  pedido_canal text not null default '',
  origem_tipo text not null default '',
  origem_id text not null default '',
  atualizado_em timestamptz not null default now()
);
alter table public.gca_notas enable row level security;
create index if not exists gca_notas_emissao_idx on public.gca_notas (data_emissao);
