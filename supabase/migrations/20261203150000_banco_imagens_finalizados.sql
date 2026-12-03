-- Banco de imagens temporário do gerador: as fotos (originais e geradas) ficam guardadas no bucket "anexos" e listadas aqui até alguém excluir
-- na sub-aba Finalizados. Se o produto do catálogo for apagado, as fotos viram "avulsas" (produto_id nulo) em vez de se perderem do controle.
create table if not exists public.produtos_fotos (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid references public.padroes_anuncios(id) on delete set null,
  origem text not null check (origem in ('gerada', 'original')),
  nome text not null default '',
  posicao integer,
  caminho text not null,
  url text not null,
  tamanho bigint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists produtos_fotos_produto_idx on public.produtos_fotos (produto_id);

-- produto enviado ao Tiny pela API vai para a sub-aba Finalizados
alter table public.padroes_anuncios
  add column if not exists enviado_tiny_em timestamptz,
  add column if not exists tiny_id text,
  add column if not exists fotos_excluidas_em timestamptz;
create index if not exists padroes_anuncios_enviado_idx on public.padroes_anuncios (enviado_tiny_em);
