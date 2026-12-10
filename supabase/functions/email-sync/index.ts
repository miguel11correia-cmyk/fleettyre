// ── EMAIL SYNC ────────────────────────────────────────────────────
// Edge Function agendada (pg_cron) que percorre TODAS as integrações
// de email activas e sincroniza cada uma (ver _shared/email-sync-logica.ts).
//
// Parâmetros opcionais na URL (para testar sem mexer em todas as
// empresas de uma vez):
//   ?empresa_id=<uuid>   só sincroniza essa empresa
//
// Nota: isto usa a service role key. A chave anon/publishable sozinha
// NÃO chega para autorizar isto (é pública, vem embutida no HTML) —
// por isso exige-se também o cabeçalho x-cron-secret, um segredo
// conhecido só pelo agendamento do pg_cron. O botão "Sincronizar
// agora" da app chama email-sync-manual, que deriva a empresa do JWT
// do utilizador.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sincronizarIntegracao } from "../_shared/email-sync-logica.ts";
import { desencriptarCredenciais } from "../_shared/credenciais-cripto.ts";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET          = Deno.env.get("CRON_SECRET") ?? "";

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ erro: "Não autorizado." }), { status: 401 });
  }

  const url       = new URL(req.url);
  const empresaId = url.searchParams.get("empresa_id");

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  let query = sb.from("integracoes_email").select("*").eq("ativo", true);
  if (empresaId) query = query.eq("empresa_id", empresaId);

  const { data: integracoes, error } = await query;
  if (error) {
    return new Response(JSON.stringify({ erro: error.message }), { status: 500 });
  }

  const resultados = [];
  for (const integ of integracoes ?? []) {
    try {
      integ.tokens = await desencriptarCredenciais(integ.tokens);
    } catch {
      resultados.push({ empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: false, erro: "Credenciais ilegíveis — reconecta a integração." });
      continue;
    }
    // Um erro numa caixa não pode impedir a sincronização das outras.
    try {
      resultados.push(await sincronizarIntegracao(sb, integ));
    } catch (e) {
      console.error("Erro ao sincronizar integração", integ.id, e);
      resultados.push({ empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: false, erro: String(e).slice(0, 300) });
    }
  }

  return new Response(JSON.stringify({ integracoes: resultados }, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
});
