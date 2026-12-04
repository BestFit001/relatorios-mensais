-- Ficha técnica (atributos do anúncio) por produto da GCA, preenchida na sub-aba Editar do Mapa GCA.
create table if not exists public.gca_fichas (
  produto_id text primary key,
  sku text not null default '',
  campos jsonb not null default '{}'::jsonb,
  preenchido_ia boolean not null default false,
  atualizado_em timestamptz not null default now()
);
