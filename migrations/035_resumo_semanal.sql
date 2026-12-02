-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Migração: resumo semanal por email (segunda-feira, 07:00
-- UTC — 7h em Lisboa no inverno, 8h no verão) com os pneus críticos e
-- a previsão de trocas, enviado a cada membro da empresa (cada um pode
-- desligar em "A minha conta" na app).
--
-- ORDEM:
--   1. Define o segredo RESEND_API_KEY nas Edge Functions (Supabase
--      Dashboard → Edge Functions → Secrets) — a mesma chave da Resend
--      que está no Railway.
--   2. Faz deploy da função resumo-semanal (Verify JWT ligado; a
--      função exige também o cabeçalho x-cron-secret, como email-sync).
--   3. SÓ DEPOIS corre esta migração.
--
-- Não precisas de substituir nada: o agendamento reaproveita a chave
-- publishable e o CRON_SECRET do agendamento já existente
-- (email-sync-periodico), lidos directamente do pg_cron.
-- ══════════════════════════════════════════════════════════════════

alter table public.membros
  add column if not exists resumo_semanal boolean not null default true;

-- Cada utilizador liga/desliga o próprio resumo. membros só tem
-- política de leitura (ninguém se pode escrever noutra empresa), por
-- isso a escrita passa por esta função, limitada à própria linha.
create or replace function public.definir_resumo_semanal(ativo boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.membros set resumo_semanal = ativo where user_id = auth.uid();
$$;

revoke all on function public.definir_resumo_semanal(boolean) from public, anon;
grant execute on function public.definir_resumo_semanal(boolean) to authenticated;

do $$
declare
  cmd     text;
  chave   text;
  segredo text;
begin
  select command into cmd from cron.job where jobname = 'email-sync-periodico';
  chave   := substring(cmd from 'Bearer ([^'']+)''');
  segredo := substring(cmd from '''x-cron-secret'',\s*''([^'']+)''');
  if chave is null or segredo is null then
    raise exception 'Não encontrei a chave/CRON_SECRET no agendamento email-sync-periodico — agenda o resumo à mão (ver 026_cron_secret.sql).';
  end if;

  if exists (select 1 from cron.job where jobname = 'resumo-semanal') then
    perform cron.unschedule('resumo-semanal');
  end if;

  perform cron.schedule(
    'resumo-semanal',
    '0 7 * * 1',
    format(
      $f$select net.http_post(
        url     := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', %L, 'x-cron-secret', %L)
      ) as request_id;$f$,
      'https://yvnopdrsnhmfhikioots.supabase.co/functions/v1/resumo-semanal',
      'Bearer ' || chave,
      segredo
    )
  );
end $$;

-- Para verificar:   select jobname, schedule from cron.job;
-- Para cancelar:    select cron.unschedule('resumo-semanal');
