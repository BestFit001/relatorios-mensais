-- Estoque (API v3 GET /estoque/{id}) dos produtos da GCA: saldo físico, reservado e quando foi lido.
alter table public.gca_produtos
  add column if not exists estoque_saldo numeric,
  add column if not exists estoque_reservado numeric,
  add column if not exists estoque_em timestamptz;
create index if not exists gca_produtos_estoque_em_idx on public.gca_produtos (estoque_em);
