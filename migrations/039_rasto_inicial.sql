-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Migração: rasto à montagem (pneus de camião).
--
-- DEPLOY (por esta ordem):
--   1. Correr esta migração no SQL Editor do Supabase.
--   2. Fazer o merge do PR (a app passa a gravar e a usar a coluna).
--   3. Publicar de novo a Edge Function resumo-semanal (usa o mesmo
--      cálculo, em supabase/functions/_shared/previsao-calculo.mjs).
--   A coluna é opcional: a app antiga ignora-a, por isso correr a
--   migração antes do merge não parte nada.
--
-- Até aqui o desgaste partia sempre do rasto de fábrica do tipo (Novo
-- 16 mm, Remix/Rechapado 14 mm, Piso Aberto 8 mm). Um pneu desmontado
-- com 8 mm, guardado em stock e montado noutro camião voltava a contar
-- como se tivesse 16 mm: os alertas chegavam tarde e, ao ser desmontado
-- de novo, a taxa de desgaste calculada ficava inflacionada.
--
-- rasto_inicial guarda o rasto com que o pneu foi montado, quando não é
-- o do tipo (a app preenche-o sozinha ao montar um pneu que foi para
-- Stock sem passar pela oficina). Null = valor do tipo, como antes.
-- ══════════════════════════════════════════════════════════════════

alter table public.pneus add column if not exists rasto_inicial numeric;

alter table public.pneus drop constraint if exists pneus_rasto_inicial_valido;
alter table public.pneus add constraint pneus_rasto_inicial_valido
  check (rasto_inicial is null or (rasto_inicial > 0 and rasto_inicial <= 25));

comment on column public.pneus.rasto_inicial is
  'Rasto (mm) com que o pneu foi montado, quando não é o de fábrica do tipo (ex.: pneu que volta do stock). Null = valor do tipo.';

-- Para verificar:
-- select matricula, posicao, tipo, rasto_inicial from pneus where rasto_inicial is not null;
