-- Estoque reservado (pedidos já separados para sair) de cada SKU, vindo do Tiny junto com o saldo.
-- A Cobertura de estoque usa saldo - reservado (o que realmente está disponível para vender).
alter table public.cadastros_base_tiny add column if not exists estoque_reservado numeric not null default 0;
