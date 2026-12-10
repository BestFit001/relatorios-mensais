-- Área do gestor: quantas fotos cada produto tem no Tiny (lido pela API, produto a produto, pelo botão "Verificar fotos").
-- id = id do produto no Tiny (o mesmo de best_produtos.id).
create table if not exists public.fotos_tiny (
  id text primary key,
  sku text,
  qtd_fotos integer not null default 0,
  verificado_em timestamptz not null default now()
);
create index if not exists fotos_tiny_sku_idx on public.fotos_tiny (sku);
alter table public.fotos_tiny enable row level security;
drop policy if exists "Acesso total livre" on public.fotos_tiny;
create policy "Acesso total livre" on public.fotos_tiny for all to public using (true) with check (true);
