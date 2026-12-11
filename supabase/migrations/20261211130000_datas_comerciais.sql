-- Aba Início > Datas comerciais: calendário de datas comerciais dos marketplaces (datas duplas, datas sazonais e campanhas),
-- com os canais em que cada uma vale. Alimentado por planilha (pela tela) e já nasce com uma base para o fim de 2026 e 2027.
-- Data + nome identificam a linha: subir a planilha de novo com a mesma data e o mesmo nome atualiza em vez de duplicar.
create table if not exists public.datas_comerciais (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  data_fim date,
  nome text not null,
  tipo text not null default 'Data sazonal',
  canais text[] not null default '{}',
  status text not null default 'Confirmada',
  observacao text not null default '',
  origem text not null default 'planilha',          -- 'base' = veio de fábrica; 'planilha' = subida pela tela
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint datas_comerciais_fim_ok check (data_fim is null or data_fim >= data)
);
create index if not exists datas_comerciais_data_idx on public.datas_comerciais (data);
alter table public.datas_comerciais enable row level security;
drop policy if exists "Acesso total livre" on public.datas_comerciais;
create policy "Acesso total livre" on public.datas_comerciais for all to public using (true) with check (true);

-- Base de fábrica (só entra se a tabela estiver vazia). Grupos de canais: todos | mk (todos menos Site e clubes) | dupla (quem faz datas duplas) | amz.
with grupos(k, canais) as (values
  ('todos', array['Amazon','Amazon GCA','Centauro','Clube Hebraica','Clube Paineiras','Magalu','Mercado Livre 1','Mercado Livre 2','Mercado Livre GCA','Netshoes','Shein','Shein GCA','Shopee','Shopee GCA','Site','TikTok','TikTok GCA']),
  ('mk', array['Amazon','Amazon GCA','Centauro','Magalu','Mercado Livre 1','Mercado Livre 2','Mercado Livre GCA','Netshoes','Shein','Shein GCA','Shopee','Shopee GCA','TikTok','TikTok GCA']),
  ('dupla', array['Shopee','Shopee GCA','Mercado Livre 1','Mercado Livre 2','Mercado Livre GCA','TikTok','TikTok GCA','Amazon','Amazon GCA','Shein','Shein GCA']),
  ('amz', array['Amazon','Amazon GCA'])
), base(data, data_fim, nome, tipo, grupo, status, observacao) as (values
  ('2026-12-12', null, '12.12', 'Data dupla', 'dupla', 'Confirmada', 'Fecha o ano das datas duplas. Shopee, Mercado Livre, TikTok Shop, Amazon e Shein costumam participar; conferir a janela de cada campanha no painel do canal.'),
  ('2026-12-25', null, 'Natal', 'Data sazonal', 'todos', 'Confirmada', 'Prazo de postagem para chegar antes do Natal costuma fechar na semana anterior.'),
  ('2026-12-31', null, 'Réveillon', 'Data sazonal', 'todos', 'Confirmada', ''),
  ('2027-01-01', null, '1.1', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-01-25', '2027-02-12', 'Volta às aulas', 'Data sazonal', 'mk', 'A confirmar', 'Janela aproximada (início do ano letivo): mochilas, lancheiras, garrafas. Ajustar conforme o calendário escolar.'),
  ('2027-02-02', null, '2.2', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-02-06', '2027-02-09', 'Carnaval', 'Data sazonal', 'mk', 'Confirmada', 'Sábado a terça. Atenção aos prazos de entrega e postagem.'),
  ('2027-03-03', null, '3.3', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-03-08', null, 'Dia Internacional da Mulher', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-03-08', '2027-03-15', 'Semana do Consumidor', 'Campanha de marketplace', 'mk', 'A confirmar', 'Os marketplaces costumam ocupar a semana do Dia do Consumidor; conferir a janela de cada canal.'),
  ('2027-03-15', null, 'Dia do Consumidor', 'Data sazonal', 'mk', 'Confirmada', 'Funciona como a “Black Friday do primeiro semestre”.'),
  ('2027-03-28', null, 'Páscoa', 'Data sazonal', 'mk', 'Confirmada', 'Sexta-feira Santa em 26/03.'),
  ('2027-04-04', null, '4.4', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-04-28', null, 'Dia do Frete Grátis', 'Data sazonal', 'mk', 'Confirmada', 'Participação varia por canal.'),
  ('2027-05-05', null, '5.5', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-05-09', null, 'Dia das Mães', 'Data sazonal', 'mk', 'Confirmada', 'Uma das datas que mais faturam no e-commerce (2º domingo de maio).'),
  ('2027-06-01', '2027-06-30', 'Festa Junina', 'Data sazonal', 'mk', 'Confirmada', 'Mês todo.'),
  ('2027-06-06', null, '6.6', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-06-12', null, 'Dia dos Namorados', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-07-01', null, 'Prime Day (Amazon)', 'Campanha de marketplace', 'amz', 'A confirmar', 'Em 2026 foi de 01 a 07/07. A Amazon anuncia a data oficial perto do evento: ajustar quando sair.'),
  ('2027-07-07', null, '7.7', 'Data dupla', 'dupla', 'Confirmada', 'Aniversário da Shopee no Brasil.'),
  ('2027-07-20', null, 'Dia do Amigo', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-07-26', null, 'Dia dos Avós', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-08-08', null, '8.8', 'Data dupla', 'dupla', 'A confirmar', 'Liquidação 8.8 na Shopee.'),
  ('2027-08-08', null, 'Dia dos Pais', 'Data sazonal', 'mk', 'Confirmada', '2º domingo de agosto.'),
  ('2027-08-11', null, 'Dia do Estudante', 'Data sazonal', 'mk', 'Confirmada', 'Mochilas, lancheiras e garrafas.'),
  ('2027-09-01', null, 'Dia do Profissional de Educação Física', 'Data sazonal', 'mk', 'Confirmada', 'Nicho fitness.'),
  ('2027-09-03', '2027-09-12', 'Semana do Brasil', 'Campanha de marketplace', 'mk', 'A confirmar', 'Janela aproximada; conferir a janela oficial de cada canal.'),
  ('2027-09-09', null, '9.9', 'Data dupla', 'dupla', 'Confirmada', 'Uma das principais datas duplas do ano (Shopee, Mercado Livre, TikTok Shop, Amazon, Shein).'),
  ('2027-09-15', null, 'Dia do Cliente', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-10-01', null, 'Mega Oferta Amazon Prime', 'Campanha de marketplace', 'amz', 'A confirmar', 'Em 2026 foi de 05 a 11/10 (exclusiva para membros Prime). Ajustar quando a Amazon anunciar.'),
  ('2027-10-10', null, '10.10', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; a participação e a janela da campanha em cada canal são anunciadas perto da data.'),
  ('2027-10-12', null, 'Dia das Crianças', 'Data sazonal', 'mk', 'Confirmada', 'Também é feriado nacional (Nossa Senhora Aparecida).'),
  ('2027-11-01', '2027-11-25', 'Esquenta Black Friday', 'Campanha de marketplace', 'mk', 'A confirmar', 'Os marketplaces antecipam ofertas ao longo de novembro; conferir a janela de cada canal.'),
  ('2027-11-11', null, '11.11', 'Data dupla', 'dupla', 'Confirmada', 'Funciona como Black Friday antecipada nos marketplaces.'),
  ('2027-11-26', null, 'Black Friday', 'Data sazonal', 'todos', 'Confirmada', 'Principal data do e-commerce (sexta depois da Ação de Graças).'),
  ('2027-11-29', null, 'Cyber Monday', 'Data sazonal', 'mk', 'Confirmada', ''),
  ('2027-12-12', null, '12.12', 'Data dupla', 'dupla', 'A confirmar', 'A data cai sempre no dia; conferir a janela da campanha de cada canal.'),
  ('2027-12-25', null, 'Natal', 'Data sazonal', 'todos', 'Confirmada', 'Prazo de postagem para chegar antes do Natal costuma fechar na semana anterior.'),
  ('2027-12-31', null, 'Réveillon', 'Data sazonal', 'todos', 'Confirmada', '')
)
insert into public.datas_comerciais (data, data_fim, nome, tipo, canais, status, observacao, origem)
select b.data::date, b.data_fim::date, b.nome, b.tipo, g.canais, b.status, b.observacao, 'base'
from base b join grupos g on g.k = b.grupo
where not exists (select 1 from public.datas_comerciais);
