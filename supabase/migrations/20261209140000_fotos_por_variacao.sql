-- Fotos do gerador por variação: cada foto (original ou gerada) pode ser de uma variação do produto (SKU completo da variação).
-- Nulo = foto do produto como um todo (comportamento antigo).
alter table public.produtos_fotos add column if not exists variacao_sku text;
create index if not exists produtos_fotos_variacao_idx on public.produtos_fotos (produto_id, variacao_sku);
