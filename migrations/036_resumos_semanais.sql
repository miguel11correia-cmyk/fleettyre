-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Migração: guarda uma "fotografia" de cada resumo semanal
-- enviado (pneus críticos e totais), para o resumo seguinte mostrar só
-- o que mudou (novos críticos, os que continuam e há quanto tempo, os
-- que saíram da lista) em vez de repetir a mesma lista todas as semanas.
--
-- ORDEM:
--   1. Corre esta migração.
--   2. Faz deploy da função resumo-semanal actualizada (sem esta tabela,
--      a função continua a enviar, mas trata sempre o envio como o
--      primeiro).
-- ══════════════════════════════════════════════════════════════════

create table if not exists public.resumos_semanais (
  id          bigint generated always as identity primary key,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  enviado_em  timestamptz not null default now(),
  -- { "camiao:123": "AAAA-MM-DD" (primeira vez visto como crítico), ... }
  criticos    jsonb not null default '{}'::jsonb,
  -- { criticos, em_atencao, trocas_3m, trocas_12m }
  totais      jsonb not null default '{}'::jsonb
);

create index if not exists idx_resumos_semanais_empresa_data
  on public.resumos_semanais (empresa_id, enviado_em desc);

-- Só a Edge Function (service role) lê/escreve; sem políticas = nenhum
-- utilizador da app tem acesso directo.
alter table public.resumos_semanais enable row level security;
