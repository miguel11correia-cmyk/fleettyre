// ── RESUMO SEMANAL POR EMAIL ──────────────────────────────────────
// Edge Function agendada (pg_cron, segunda-feira de manhã — ver
// migrations/035_resumo_semanal.sql). Para cada empresa com pneus
// activos, calcula os alertas e a previsão de trocas (mesma lógica da
// app — _shared/previsao-calculo.mjs) e envia um email a cada membro
// que não desligou o resumo (membros.resumo_semanal).
//
// Para não repetir a mesma lista todas as semanas, cada envio guarda uma
// fotografia (tabela resumos_semanais — migração 036) e o seguinte mostra
// o que mudou: pneus que passaram a crítico desde então, os que
// continuam por resolver (e há quanto tempo) e os que saíram da lista
// (_shared/resumo-comparacao.mjs).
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
import { chavePneu, compararComAnterior, delta } from "../_shared/resumo-comparacao.mjs";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET          = Deno.env.get("CRON_SECRET") ?? "";
const RESEND_API_KEY       = Deno.env.get("RESEND_API_KEY") ?? "";
const REMETENTE            = "FleetTyre <contacto@fleet-tyre.com>";
const APP_URL              = "https://fleet-tyre.com/app.html";
const MAX_LINHAS_EMAIL     = 15;

function hojeLisboa(): string {
  // en-CA formata como 'AAAA-MM-DD'
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function escapeHtml(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// Separador de milhares sempre a espaço (como fmt() na app) — o
// toLocaleString('pt-PT') não agrupa números de 4 dígitos.
function inteiro(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function eur(n: number): string {
  return "€ " + inteiro(n);
}

// "+6 vs semana passada", "−3 …", "= semana passada" — ou "" sem termo de comparação.
function txtDelta(d: number | null): string {
  if (d == null) return "";
  if (d === 0) return "= semana passada";
  return (d > 0 ? "+" : "−") + Math.abs(d) + " vs semana passada";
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

type Critico = { chave: string; mat: string; pos: string; marca: string; estado: string; o: string };

type Resumo = {
  criticos: Critico[];
  nCamiao: number;
  nReboque: number;
  emAtencao: number;
  previsao: ReturnType<typeof calcularPrevisaoOrcamento>;
};

type Totais = { criticos: number; em_atencao: number; trocas_3m: number; trocas_12m: number };

async function calcularResumo(sb: SupabaseClient, empresaId: string, mes: string): Promise<Resumo | null> {
  const [pneus, reboques, veiculos] = await Promise.all([
    todasAsLinhas(sb, "pneus", "*", empresaId),
    todasAsLinhas(sb, "reboques", "*", empresaId),
    todasAsLinhas(sb, "veiculos", "id, matricula, km_atual", empresaId),
  ]);
  const kmAtualPorMat: Record<string, number> = {};
  veiculos.forEach(v => { if (v.km_atual != null) kmAtualPorMat[v.matricula] = v.km_atual; });

  const est = calcularEstimativasDesgaste(pneus, kmAtualPorMat, mes);
  const alertasReb = calcularAlertasReboques(reboques, mes);
  if (est.length === 0 && alertasReb.length === 0) return null;

  const critCamiao = est.filter((r: any) => r.nivel === "critico");
  const critReboque = alertasReb.filter((r: any) => r.nivel === "critico");
  return {
    criticos: [
      ...critCamiao.map((p: any) => ({ chave: chavePneu("camiao", p.id), mat: p.matricula, pos: p.posicao, marca: p.marca, estado: `${p.escEstimada} mm (estimado)`, o: "Camião" })),
      ...critReboque.map((p: any) => ({ chave: chavePneu("reboque", p.id), mat: p.matricula, pos: p.posicao || (p.eixo ? "Eixo " + p.eixo : ""), marca: p.marca, estado: `${p.mesesActivo} meses (limite ${p.lim.critico})`, o: "Reboque" })),
    ],
    nCamiao: critCamiao.length,
    nReboque: critReboque.length,
    emAtencao: est.filter((r: any) => r.nivel === "medio").length + alertasReb.filter((r: any) => r.nivel === "medio").length,
    previsao: calcularPrevisaoOrcamento(pneus, reboques, kmAtualPorMat, mes),
  };
}

function totaisDe(r: Resumo): Totais {
  return {
    criticos: r.criticos.length,
    em_atencao: r.emAtencao,
    trocas_3m: Math.round(r.previsao.ate3.valor),
    trocas_12m: Math.round(r.previsao.ate12.valor),
  };
}

type Comparacao = ReturnType<typeof compararComAnterior>;

function assunto(r: Resumo, c: Comparacao): string {
  const n = r.criticos.length;
  if (n === 0) return "FleetTyre · Resumo semanal — sem pneus críticos";
  if (c.primeiroEnvio) return `FleetTyre · ${n} ${n === 1 ? "pneu crítico" : "pneus críticos"} esta semana`;
  if (c.novos.length > 0) return `FleetTyre · ${c.novos.length} ${c.novos.length === 1 ? "pneu passou" : "pneus passaram"} a crítico esta semana`;
  return `FleetTyre · Sem novos pneus críticos · ${n} por resolver`;
}

function tabelaPneus(linhas: Critico[]): string {
  const th = (t: string) => `<th style="padding:6px;border-bottom:1px solid #e5e4df">${t}</th>`;
  const td = (t: string) => `<td style="padding:6px;border-bottom:1px solid #f0efeb">${t}</td>`;
  return `<table style="width:100%;border-collapse:collapse;font-size:12px">
      <tr style="text-align:left;color:#6b6a66">${th("Matrícula")}${th("Posição")}${th("Marca")}${th("Estado")}</tr>
      ${linhas.slice(0, MAX_LINHAS_EMAIL).map(l => `<tr>
        ${td(`<strong>${escapeHtml(l.mat)}</strong> <span style="color:#8a8884;font-size:10px">${l.o}</span>`)}
        ${td(escapeHtml(l.pos))}
        ${td(escapeHtml(l.marca))}
        ${td(escapeHtml(l.estado))}</tr>`).join("")}
    </table>
    ${linhas.length > MAX_LINHAS_EMAIL ? `<p style="font-size:11px;color:#8a8884">… e mais ${linhas.length - MAX_LINHAS_EMAIL}. Lista completa em Alertas, na app.</p>` : ""}`;
}

function htmlEmail(nomeEmpresa: string, r: Resumo, c: Comparacao, ant: Totais | null): string {
  const kpi = (rotulo: string, valor: string, sub: string, destaque = false) => `
    <td style="padding:10px 12px;border:1px solid #e5e4df;border-radius:8px;vertical-align:top;width:25%">
      <div style="font-size:11px;color:#6b6a66">${rotulo}</div>
      <div style="font-size:20px;font-weight:600;color:${destaque ? "#E7101A" : "#1a1a18"};margin-top:2px">${valor}</div>
      <div style="font-size:10px;color:#8a8884;margin-top:2px">${sub}</div>
    </td>`;
  const h3 = (t: string) => `<h3 style="font-size:14px;margin:22px 0 8px">${t}</h3>`;
  const nota = (t: string) => `<p style="font-size:12px;color:#4a4946;margin:6px 0">${t}</p>`;

  const p = r.previsao;
  const t = totaisDe(r);
  const nCrit = r.criticos.length;

  let titulo: string;
  if (nCrit === 0) titulo = "Nenhum pneu em nível crítico";
  else if (c.primeiroEnvio) titulo = `${nCrit} ${nCrit === 1 ? "pneu precisa" : "pneus precisam"} de troca`;
  else if (c.novos.length > 0) titulo = `${c.novos.length} ${c.novos.length === 1 ? "pneu passou" : "pneus passaram"} a crítico esta semana`;
  else titulo = "Nenhum pneu novo em nível crítico esta semana";

  let corpo = "";
  if (c.primeiroEnvio) {
    if (nCrit) corpo += h3("Pneus críticos") + tabelaPneus(r.criticos);
    corpo += nota("A partir do próximo resumo, mostramos só o que mudou de uma semana para a outra.");
  } else {
    if (c.novos.length) corpo += h3("Passaram a crítico esta semana") + tabelaPneus(c.novos);
    if (c.continuam.length) {
      corpo += h3("Continuam por resolver");
      corpo += nota(`${c.continuam.length} ${c.continuam.length === 1 ? "pneu crítico" : "pneus críticos"} que já vinham do resumo anterior` +
        (c.continuamHaMaisDe4Semanas ? ` — <strong>${c.continuamHaMaisDe4Semanas} há 4 semanas ou mais</strong>` : "") + ".");
      const antigos = c.continuam.slice(0, 5);
      corpo += `<p style="font-size:11px;color:#8a8884;margin:4px 0 0">Há mais tempo: ${antigos.map((l: any) => `${escapeHtml(l.mat)} (${escapeHtml(l.pos)})`).join(", ")}${c.continuam.length > 5 ? " e outros" : ""}. Lista completa em Alertas, na app.</p>`;
    }
    if (c.resolvidos) corpo += nota(`✓ ${c.resolvidos} ${c.resolvidos === 1 ? "pneu saiu" : "pneus saíram"} da lista de críticos desde o último resumo.`);
  }

  return `<!doctype html><html><body style="margin:0;background:#f7f6f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1a1a18">
  <div style="max-width:620px;margin:0 auto;padding:24px 16px">
    <div style="background:#fff;border:1px solid #e5e4df;border-radius:12px;padding:22px">
      <div style="font-size:12px;color:#8a8884">${escapeHtml(nomeEmpresa)} · resumo semanal</div>
      <h2 style="font-size:18px;margin:4px 0 16px">${titulo}</h2>
      <table style="width:100%;border-collapse:separate;border-spacing:6px 0"><tr>
        ${kpi("Críticos", String(nCrit), txtDelta(delta(t.criticos, ant?.criticos ?? null)) || `${r.nCamiao} camião · ${r.nReboque} reboque`, nCrit > 0)}
        ${kpi("Novos esta semana", c.primeiroEnvio ? "—" : String(c.novos.length), c.primeiroEnvio ? "a partir do próximo resumo" : `${c.resolvidos} saíram da lista`, !c.primeiroEnvio && c.novos.length > 0)}
        ${kpi("Em atenção", String(r.emAtencao), txtDelta(delta(t.em_atencao, ant?.em_atencao ?? null)) || "a vigiar nas próximas semanas")}
        ${kpi("Trocas (3 meses)", eur(p.ate3.valor), `${p.ate3.n} pneus · 12 meses: ${eur(p.ate12.valor)}`)}
      </tr></table>
      ${corpo}
      <p style="margin:22px 0 0"><a href="${APP_URL}" style="display:inline-block;background:#E7101A;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:13px;font-weight:600">Abrir a FleetTyre</a></p>
      <p style="font-size:10px;color:#8a8884;margin-top:18px">Um pneu sai da lista quando a troca é registada na app. Valores de trocas estimados a partir das compras registadas (só o pneu, sem mão de obra); rasto dos camiões estimado pelo desgaste médio da frota. Podes desligar este resumo em "A minha conta", na app.</p>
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
  const hoje = hojeLisboa();      // 'AAAA-MM-DD'
  const mes = hoje.slice(0, 7);   // 'AAAA-MM' (cálculos de desgaste/previsão)

  let qEmpresas = sb.from("empresas").select("id, nome");
  if (soEmpresa) qEmpresas = qEmpresas.eq("id", soEmpresa);
  const { data: empresas, error } = await qEmpresas;
  if (error) return new Response(JSON.stringify({ erro: error.message }), { status: 500 });

  const resultados = [];
  for (const empresa of empresas ?? []) {
    try {
      const resumo = await calcularResumo(sb, empresa.id, mes);
      if (!resumo) { resultados.push({ empresa_id: empresa.id, enviado: 0, motivo: "sem pneus activos" }); continue; }

      const { data: membros } = await sb.from("membros").select("user_id").eq("empresa_id", empresa.id).eq("resumo_semanal", true);
      const emails: string[] = [];
      for (const m of membros ?? []) {
        const { data } = await sb.auth.admin.getUserById(m.user_id);
        if (data?.user?.email) emails.push(data.user.email);
      }

      // Fotografia do último envio real (os ensaios não guardam nada).
      const { data: anterior } = await sb.from("resumos_semanais")
        .select("criticos, totais")
        .eq("empresa_id", empresa.id)
        .order("enviado_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      const comp = compararComAnterior(resumo.criticos, anterior, hoje);
      const totaisAnt = (anterior?.totais ?? null) as Totais | null;

      const txtAssunto = assunto(resumo, comp);
      if (dryRun) {
        resultados.push({
          empresa_id: empresa.id, destinatarios: emails.length, assunto: txtAssunto,
          ...totaisDe(resumo),
          primeiro_envio: comp.primeiroEnvio, novos: comp.novos.length, continuam: comp.continuam.length,
          continuam_4_semanas: comp.continuamHaMaisDe4Semanas, resolvidos: comp.resolvidos,
        });
        continue;
      }

      const html = htmlEmail(empresa.nome ?? "", resumo, comp, totaisAnt);
      let enviados = 0;
      const erros: string[] = [];
      for (const para of emails) {
        try { await enviarEmail(para, txtAssunto, html); enviados++; }
        catch (e) { erros.push(String(e)); }
      }
      // Guarda a fotografia deste envio — é o termo de comparação do próximo.
      const { error: errFoto } = await sb.from("resumos_semanais").insert({
        empresa_id: empresa.id, criticos: comp.fotografia, totais: totaisDe(resumo),
      });
      if (errFoto) erros.push("fotografia: " + errFoto.message);
      resultados.push({ empresa_id: empresa.id, enviado: enviados, erros });
    } catch (e) {
      resultados.push({ empresa_id: empresa.id, erro: String(e) });
    }
  }

  return new Response(JSON.stringify({ ok: true, hoje, resultados }), { headers: { "Content-Type": "application/json" } });
});
