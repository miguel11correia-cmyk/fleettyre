// ── TELEMETRIA SYNC MANUAL ────────────────────────────────────────
// Autenticado — é isto que o botão "Sincronizar agora" da app chama,
// nunca telemetria-sync directamente (essa usa a service role key sem
// verificar quem pediu, só serve para ser chamada pelo pg_cron). A
// empresa é sempre derivada do JWT do utilizador, nunca de um
// parâmetro do pedido.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { obterEmpresaId } from "../_shared/auth.ts";
import { sincronizarIntegracaoTelemetria } from "../_shared/telemetria-sync-logica.ts";
import { desencriptarCredenciais } from "../_shared/credenciais-cripto.ts";
import { corsHeaders, tratarPreflight } from "../_shared/cors.ts";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  const preflight = tratarPreflight(req);
  if (preflight) return preflight;

  const empresaId = await obterEmpresaId(req);
  if (!empresaId) {
    return new Response(JSON.stringify({ ok: false, erro: "Não autenticado ou sem empresa associada." }), { status: 401, headers: corsHeaders(req) });
  }

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const { data: integ, error } = await sb
    .from("integracoes_telemetria")
    .select("*")
    .eq("empresa_id", empresaId)
    .eq("ativo", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return new Response(JSON.stringify({ ok: false, erro: error.message }), { status: 500, headers: corsHeaders(req) });
  }
  if (!integ) {
    return new Response(JSON.stringify({ ok: false, erro: "Sem integração de telemetria activa." }), { status: 400, headers: corsHeaders(req) });
  }

  try {
    integ.credenciais = await desencriptarCredenciais(integ.credenciais);
  } catch {
    return new Response(JSON.stringify({ ok: false, erro: "Credenciais ilegíveis — desliga e reconecta a integração." }), { status: 400, headers: corsHeaders(req) });
  }

  const resultado = await sincronizarIntegracaoTelemetria(sb, integ);
  return new Response(JSON.stringify(resultado), { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
});
