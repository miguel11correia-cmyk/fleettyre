-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Credenciais de integrações passam a ir encriptadas
-- (AES-GCM, chave só nos segredos das Edge Functions) em vez de texto
-- simples. Ver supabase/functions/_shared/credenciais-cripto.ts.
--
-- IMPORTANTE — faz isto por esta ordem:
--   1. Define o segredo CREDENCIAIS_ENC_KEY nas Edge Functions
--      (Supabase Dashboard → Edge Functions → Secrets), com o valor
--      que o Claude gerou para ti.
--   2. Faz deploy das funções já actualizadas (telemetria-ligar,
--      telemetria-sync, telemetria-sync-manual, email-imap-ligar,
--      email-oauth-callback, email-sync, email-sync-manual).
--   3. SÓ DEPOIS corre esta migração.
--
-- O que isto faz: muda a coluna de jsonb para text (onde passa a ir o
-- blob encriptado) e LIMPA as credenciais actuais — não há forma de as
-- encriptar a partir de SQL puro (a encriptação corre no código das
-- Edge Functions, não no Postgres). Nada é apagado de outra forma: os
-- registos de km/emails já sincronizados ficam todos intactos, só a
-- ligação em si fica desactivada e precisa de ser refeita uma vez.
--
-- Depois de correr isto, RELIGA manualmente (mesmo ecrã de sempre):
--   - Configuração → Telemetria (KMs) → voltar a inserir as
--     credenciais da Cartrack/Frotcom/Geotab.
--   - Configuração → Integrações → Email: Outlook/Google precisam só
--     de voltar a autorizar (OAuth); uma ligação IMAP precisa das
--     credenciais outra vez.
-- ══════════════════════════════════════════════════════════════════

update public.integracoes_telemetria set ativo = false;
alter table public.integracoes_telemetria alter column credenciais drop not null;
alter table public.integracoes_telemetria alter column credenciais type text using null;

update public.integracoes_email set ativo = false;
alter table public.integracoes_email alter column tokens drop not null;
alter table public.integracoes_email alter column tokens type text using null;
