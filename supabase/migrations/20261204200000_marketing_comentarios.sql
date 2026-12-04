-- Feedback (comentários) sobre os posts de Redes Sociais.
-- `grupo` identifica o post (todas as mídias de um carrossel compartilham o created_at); `tabela` diz se é postagem ou ideia.
create table if not exists public.marketing_comentarios (
  id uuid primary key default gen_random_uuid(),
  tabela text not null check (tabela in ('marketing_postagens','marketing_ideias')),
  grupo text not null,
  autor text,
  texto text not null check (length(btrim(texto)) > 0),
  resolvido boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists marketing_comentarios_post_idx on public.marketing_comentarios (tabela, grupo, created_at);

-- mesmo padrão das tabelas de postagens: acesso livre pelo app (a página já exige login e permissão)
alter table public.marketing_comentarios enable row level security;
drop policy if exists "Acesso total livre" on public.marketing_comentarios;
create policy "Acesso total livre" on public.marketing_comentarios for all to public using (true) with check (true);
