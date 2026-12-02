// ── RESUMO SEMANAL POR EMAIL ──────────────────────────────────────
// Edge Function agendada (pg_cron, segunda-feira de manhã — ver
// migrations/035_resumo_semanal.sql). Para cada empresa com pneus
// activos, calcula os alertas e a previsão de trocas (mesma lógica da
// app — _shared/previsao-calculo.mjs) e envia um email a cada membro
// que não desligou o resumo (membros.resumo_semanal).
//
// Exige o cabeçalho x-cron-secret (como email-sync/telemetria-sync):
// usa a service role key, por isso a chave pública sozinha não chega.
//
// Parâmetros opcionais na URL, para testar:
//   ?empresa_id=<uuid>   só essa empresa
//   ?dry_run=1           não envia nada; devolve o resumo calculado

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  calcularEstimativasDesgaste,
  calcularAlertasReboques,
  calcularPrevisaoOrcamento,
} from "../_shared/previsao-calculo.mjs";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET          = Deno.env.get("CRON_SECRET") ?? "";
const RESEND_API_KEY       = Deno.env.get("RESEND_API_KEY") ?? "";
const REMETENTE            = "FleetTyre <contacto@fleet-tyre.com>";
const APP_URL              = "https://fleet-tyre.com/app.html";
const MAX_LINHAS_EMAIL     = 15;

function mesAtualLisboa(): string {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit" }).format(new Date());
  return partes.slice(0, 7); // 'AAAA-MM'
}

function escapeHtml(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function eur(n: number): string {
  return "€ " + n.toLocaleString("pt-PT", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

// Todas as linhas de uma tabela de uma empresa (o PostgREST devolve no
// máximo 1000 por pedido).
async function todasAsLinhas(sb: SupabaseClient, tabela: string, colunas: string, empresaId: string) {
  const linhas: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select(colunas).eq("empresa_id", empresaId).order("id").range(de, de + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) return linhas;
  }
}

type Resumo = {
  criticosCamiao: any[];
  mediosCamiao: number;
  criticosReboque: any[];
  mediosReboque: number;
  previsao: ReturnType<typeof calcularPrevisaoOrcamento>;
};

async function calcularResumo(sb: SupabaseClient, empresaId: string, hoje: string): Promise<Resumo | null> {
  const [pneus, reboques, veiculos] = await Promise.all([
    todasAsLinhas(sb, "pneus", "*", empresaId),
    todasAsLinhas(sb, "reboques", "*", empresaId),
    todasAsLinhas(sb, "veiculos", "id, matricula, km_atual", empresaId),
  ]);
  const kmAtualPorMat: Record<string, number> = {};
  veiculos.forEach(v => { if (v.km_atual != null) kmAtualPorMat[v.matricula] = v.km_atual; });

  const est = calcularEstimativasDesgaste(pneus, kmAtualPorMat, hoje);
  const alertasReb = calcularAlertasReboques(reboques, hoje);
  if (est.length === 0 && alertasReb.length === 0) return null;

  return {
    criticosCamiao: est.filter((r: any) => r.nivel === "critico"),
    mediosCamiao: est.filter((r: any) => r.nivel === "medio").length,
    criticosReboque: alertasReb.filter((r: any) => r.nivel === "critico"),
    mediosReboque: alertasReb.filter((r: any) => r.nivel === "medio").length,
    previsao: calcularPrevisaoOrcamento(pneus, reboques, kmAtualPorMat, hoje),
  };
}

function assunto(r: Resumo): string {
  const n = r.criticosCamiao.length + r.criticosReboque.length;
  return n > 0
    ? `FleetTyre · ${n} ${n === 1 ? "pneu crítico" : "pneus críticos"} esta semana`
    : "FleetTyre · Resumo semanal — sem pneus críticos";
}

function htmlEmail(nomeEmpresa: string, r: Resumo): string {
  const kpi = (rotulo: string, valor: string, sub: string, destaque = false) => `
    <td style="padding:10px 12px;border:1px solid #e5e4df;border-radius:8px;vertical-align:top;width:25%">
      <div style="font-size:11px;color:#6b6a66">${rotulo}</div>
      <div style="font-size:20px;font-weight:600;color:${destaque ? "#E7101A" : "#1a1a18"};margin-top:2px">${valor}</div>
      <div style="font-size:10px;color:#8a8884;margin-top:2px">${sub}</div>
    </td>`;

  const linhas = [
    ...r.criticosCamiao.map((p: any) => ({ mat: p.matricula, pos: p.posicao, marca: p.marca, estado: `${p.escEstimada} mm (estimado)`, o: "Camião" })),
    ...r.criticosReboque.map((p: any) => ({ mat: p.matricula, pos: p.posicao || (p.eixo ? "Eixo " + p.eixo : ""), marca: p.marca, estado: `${p.mesesActivo} meses (limite ${p.lim.critico})`, o: "Reboque" })),
  ];
  const tabela = linhas.length === 0 ? "" : `
    <h3 style="font-size:14px;margin:22px 0 8px">Pneus críticos</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <tr style="text-align:left;color:#6b6a66"><th style="padding:6px;border-bottom:1px solid #e5e4df">Matrícula</th><th style="padding:6px;border-bottom:1px solid #e5e4df">Posição</th><th style="padding:6px;border-bottom:1px solid #e5e4df">Marca</th><th style="padding:6px;border-bottom:1px solid #e5e4df">Estado</th></tr>
      ${linhas.slice(0, MAX_LINHAS_EMAIL).map(l => `<tr>
        <td style="padding:6px;border-bottom:1px solid #f0efeb"><strong>${escapeHtml(l.mat)}</strong> <span style="color:#8a8884;font-size:10px">${l.o}</span></td>
        <td style="padding:6px;border-bottom:1px solid #f0efeb">${escapeHtml(l.pos)}</td>
        <td style="padding:6px;border-bottom:1px solid #f0efeb">${escapeHtml(l.marca)}</td>
        <td style="padding:6px;border-bottom:1px solid #f0efeb">${escapeHtml(l.estado)}</td></tr>`).join("")}
    </table>
    ${linhas.length > MAX_LINHAS_EMAIL ? `<p style="font-size:11px;color:#8a8884">… e mais ${linhas.length - MAX_LINHAS_EMAIL}. Lista completa em Alertas, na app.</p>` : ""}`;

  const p = r.previsao;
  const nCrit = r.criticosCamiao.length + r.criticosReboque.length;
  return `<!doctype html><html><body style="margin:0;background:#f7f6f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1a1a18">
  <div style="max-width:620px;margin:0 auto;padding:24px 16px">
    <div style="background:#fff;border:1px solid #e5e4df;border-radius:12px;padding:22px">
      <div style="font-size:12px;color:#8a8884">${escapeHtml(nomeEmpresa)} · resumo semanal</div>
      <h2 style="font-size:18px;margin:4px 0 16px">${nCrit > 0 ? `${nCrit} ${nCrit === 1 ? "pneu precisa" : "pneus precisam"} de troca` : "Nenhum pneu em nível crítico"}</h2>
      <table style="width:100%;border-collapse:separate;border-spacing:6px 0"><tr>
        ${kpi("Críticos", String(nCrit), `${r.criticosCamiao.length} camião · ${r.criticosReboque.length} reboque`, nCrit > 0)}
        ${kpi("Em atenção", String(r.mediosCamiao + r.mediosReboque), "a vigiar nas próximas semanas")}
        ${kpi("Trocas (3 meses)", eur(p.ate3.valor), `${p.ate3.n} pneus previstos`)}
        ${kpi("Trocas (12 meses)", eur(p.ate12.valor), `${p.ate12.n} pneus previstos`)}
      </tr></table>
      ${tabela}
      <p style="margin:22px 0 0"><a href="${APP_URL}" style="display:inline-block;background:#E7101A;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:13px;font-weight:600">Abrir a FleetTyre</a></p>
      <p style="font-size:10px;color:#8a8884;margin-top:18px">Valores de trocas estimados a partir das compras registadas (só o pneu, sem mão de obra). Rasto dos camiões estimado pelo desgaste médio da frota. Podes desligar este resumo em "A minha conta", na app.</p>
    </div>
  </div></body></html>`;
}

async function enviarEmail(para: string, assuntoTxt: string, html: string) {
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: REMETENTE, to: [para], subject: assuntoTxt, html }),
  });
  if (!resp.ok) throw new Error(`Resend ${resp.status}: ${await resp.text()}`);
}

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ erro: "Não autorizado." }), { status: 401 });
  }
  const url = new URL(req.url);
  const soEmpresa = url.searchParams.get("empresa_id");
  const dryRun = url.searchParams.get("dry_run") === "1";
  if (!dryRun && !RESEND_API_KEY) {
    return new Response(JSON.stringify({ erro: "RESEND_API_KEY não configurada nos segredos das Edge Functions." }), { status: 500 });
  }

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const hoje = mesAtualLisboa();

  let qEmpresas = sb.from("empresas").select("id, nome");
  if (soEmpresa) qEmpresas = qEmpresas.eq("id", soEmpresa);
  const { data: empresas, error } = await qEmpresas;
  if (error) return new Response(JSON.stringify({ erro: error.message }), { status: 500 });

  const resultados = [];
  for (const empresa of empresas ?? []) {
    try {
      const resumo = await calcularResumo(sb, empresa.id, hoje);
      if (!resumo) { resultados.push({ empresa_id: empresa.id, enviado: 0, motivo: "sem pneus activos" }); continue; }

      const { data: membros } = await sb.from("membros").select("user_id").eq("empresa_id", empresa.id).eq("resumo_semanal", true);
      const emails: string[] = [];
      for (const m of membros ?? []) {
        const { data } = await sb.auth.admin.getUserById(m.user_id);
        if (data?.user?.email) emails.push(data.user.email);
      }

      const txtAssunto = assunto(resumo);
      if (dryRun) {
        resultados.push({
          empresa_id: empresa.id, destinatarios: emails.length, assunto: txtAssunto,
          criticos: resumo.criticosCamiao.length + resumo.criticosReboque.length,
          em_atencao: resumo.mediosCamiao + resumo.mediosReboque,
          trocas_3m: { n: resumo.previsao.ate3.n, valor: Math.round(resumo.previsao.ate3.valor) },
          trocas_12m: { n: resumo.previsao.ate12.n, valor: Math.round(resumo.previsao.ate12.valor) },
        });
        continue;
      }

      const html = htmlEmail(empresa.nome ?? "", resumo);
      let enviados = 0;
      const erros: string[] = [];
      for (const para of emails) {
        try { await enviarEmail(para, txtAssunto, html); enviados++; }
        catch (e) { erros.push(String(e)); }
      }
      resultados.push({ empresa_id: empresa.id, enviado: enviados, erros });
    } catch (e) {
      resultados.push({ empresa_id: empresa.id, erro: String(e) });
    }
  }

  return new Response(JSON.stringify({ ok: true, hoje, resultados }), { headers: { "Content-Type": "application/json" } });
});
