-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Migração: envios ao recauchutador e faturas de serviço.
--
--   - envios_oficina: um lote de pneus enviado a um fornecedor (Remix
--     à Michelin, Rechapar/Abrir Piso a um recauchutador) — data, guia
--     e, quando chega, a fatura do serviço (nº, data, total, PDF).
--   - pneus/reboques ganham:
--       envio_id      — o envio em que o pneu foi (null = ainda não foi
--                       enviado, ou serviço feito na própria oficina)
--       recusado      — carcaça recusada pelo recauchutador (vai para abate)
--       origem_tabela/origem_id — de que desmontagem veio este pneu,
--                       quando é montado a partir do armazém (liga as
--                       várias vidas do mesmo pneu, sem precisar da
--                       matrícula do pneu — mat_pneu, que já existe)
--
-- ORDEM: corre esta migração ANTES de publicar a nova versão da app
-- (o merge para main) — a app nova lê estas colunas.
-- ══════════════════════════════════════════════════════════════════

create table if not exists public.envios_oficina (
  id                bigint generated always as identity primary key,
  empresa_id        uuid not null references public.empresas(id) on delete cascade,
  fornecedor        text not null,
  data_envio        date not null default current_date,
  guia              text,
  notas             text,
  fatura_num        text,
  fatura_data       date,
  fatura_total      numeric(12,2),
  fatura_pdf_path   text,
  created_at        timestamptz not null default now()
);

create index if not exists idx_envios_oficina_empresa on public.envios_oficina (empresa_id, data_envio desc);

alter table public.envios_oficina enable row level security;

drop policy if exists "Acesso por empresa ou admin" on public.envios_oficina;
create policy "Acesso por empresa ou admin"
  on public.envios_oficina
  for all
  using (
    empresa_id in (select empresa_id from public.membros where user_id = auth.uid())
    or exists (select 1 from public.admins where user_id = auth.uid())
  )
  with check (
    empresa_id in (select empresa_id from public.membros where user_id = auth.uid())
    or exists (select 1 from public.admins where user_id = auth.uid())
  );

alter table public.pneus
  add column if not exists envio_id      bigint references public.envios_oficina(id) on delete set null,
  add column if not exists recusado      boolean not null default false,
  add column if not exists origem_tabela text,
  add column if not exists origem_id     bigint;

alter table public.reboques
  add column if not exists envio_id      bigint references public.envios_oficina(id) on delete set null,
  add column if not exists recusado      boolean not null default false,
  add column if not exists origem_tabela text,
  add column if not exists origem_id     bigint;

create index if not exists idx_pneus_envio    on public.pneus (envio_id) where envio_id is not null;
create index if not exists idx_reboques_envio on public.reboques (envio_id) where envio_id is not null;
create index if not exists idx_pneus_origem    on public.pneus (origem_tabela, origem_id) where origem_id is not null;
create index if not exists idx_reboques_origem on public.reboques (origem_tabela, origem_id) where origem_id is not null;
