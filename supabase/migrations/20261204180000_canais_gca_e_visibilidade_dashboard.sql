-- Visibilidade nos dashboards (Simplificado e Executivo): canal oculto continua guardando dados, mas não aparece nem entra nas somas.
alter table public.config_regras_canais add column if not exists ativo_dashboard boolean not null default true;

-- "Mercado Livre GCA" substitui o "Mercado Livre 3" (sem vendas, metas nem anúncios gravados nele; só uma linha em plp_config_canais).
update public.config_regras_canais set canal = 'Mercado Livre GCA', ativo_dashboard = false, ativo_ads = false where canal = 'Mercado Livre 3';
update public.plp_config_canais set canal = 'Mercado Livre GCA' where canal = 'Mercado Livre 3';

-- Novos canais da GCA, ocultos nos dashboards e no ADS até serem liberados em Regras Gerais.
-- Copiam do canal equivalente apenas o mapeamento de colunas da planilha (a fórmula de repasse e as regras ficam em branco).
insert into public.config_regras_canais (canal, coluna_sku, col_id_pedido, col_sku, col_estado, col_pdv, col_quantidade, col_repasse, col_cupom, ativo_ads, ativo_dashboard)
select n.novo, b.coluna_sku, b.col_id_pedido, b.col_sku, b.col_estado, b.col_pdv, b.col_quantidade, b.col_repasse, b.col_cupom, false, false
from (values ('TikTok GCA','TikTok'), ('Shein GCA','Shein'), ('Shopee GCA','Shopee'), ('Amazon GCA','Amazon')) as n(novo, base)
join public.config_regras_canais b on b.canal = n.base
where not exists (select 1 from public.config_regras_canais x where x.canal = n.novo);

-- O Mercado Livre GCA (antigo ML3) herda o mapeamento de colunas do Mercado Livre 1 onde estava em branco.
update public.config_regras_canais g set
  col_id_pedido = coalesce(g.col_id_pedido, b.col_id_pedido), col_sku = coalesce(g.col_sku, b.col_sku), col_estado = coalesce(g.col_estado, b.col_estado),
  col_pdv = coalesce(g.col_pdv, b.col_pdv), col_quantidade = coalesce(g.col_quantidade, b.col_quantidade), col_repasse = coalesce(g.col_repasse, b.col_repasse), col_cupom = coalesce(g.col_cupom, b.col_cupom)
from public.config_regras_canais b where g.canal = 'Mercado Livre GCA' and b.canal = 'Mercado Livre 1';
