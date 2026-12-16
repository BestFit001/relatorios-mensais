-- Data real de cada venda das lojas físicas (Clube Hebraica, Clube Paineiras...).
-- A planilha dessas lojas tem uma linha por dia e NÃO tem linha nos dias sem venda/loja fechada;
-- antes o painel deduzia o dia pela posição da linha, e um dia faltando deslocava todos os seguintes
-- (o dia 15 aparecia como dia 14 e o "Vendas do dia anterior" saía zerado).
alter table public.vendas_canais add column if not exists data_venda date;
