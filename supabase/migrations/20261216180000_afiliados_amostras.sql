-- Afiliados > Envio de amostras: cada amostra enviada a um afiliado (canal, afiliado, SKU, quantidade, data do envio).
-- O custo vem da base de custos (tabela_custos_skus) na hora de mostrar; o retorno vem das vendas do afiliado depois do envio.
-- Mesmo padrão das demais tabelas do app (sem RLS).
create table if not exists public.afiliados_amostras (
  id bigint generated always as identity primary key,
  canal text not null,
  afiliado text not null,
  sku text not null,
  quantidade integer not null default 1 check (quantidade > 0),
  data_envio date not null default current_date,
  observacao text,
  criado_por text,
  created_at timestamptz not null default now()
);
create index if not exists ix_afiliados_amostras_canal on public.afiliados_amostras (canal, data_envio);
grant select, insert, update, delete on public.afiliados_amostras to anon, authenticated;
notify pgrst, 'reload schema';
