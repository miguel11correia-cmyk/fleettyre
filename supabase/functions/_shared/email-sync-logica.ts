// ── LÓGICA PARTILHADA DE SINCRONIZAÇÃO DE EMAIL ─────────────────────
// Usada por email-sync (cron/admin, todas as integrações) e
// email-sync-manual (autenticado, só a integração do próprio
// utilizador) — a lógica de sincronizar UMA integração é exactamente a
// mesma nos dois casos, só muda quem decide QUAIS integrações correr.

import type { AdaptadorEmail, TokensEmail } from "./email-tipos.ts";
import { outlook } from "./outlook.ts";
import { google } from "./google.ts";
import { imap } from "./imap.ts";
import { pareceFatura } from "./filtro-email.ts";
import { encriptarCredenciais } from "./credenciais-cripto.ts";

export const ADAPTADORES_EMAIL: Record<string, AdaptadorEmail> = {
  outlook,
  google,
  imap,
};

const JANELA_PRIMEIRA_SINCRONIZACAO_DIAS = 180; // ~6 meses
const SOBREPOSICAO_HORAS = 1;

// O Message-ID de um email (ex: "<GV2PR02MB93...@...>") tem caracteres
// (`<`, `>`, `@`) que a Storage do Supabase rejeita num caminho de
// ficheiro ("Invalid key") — em vez de tentar sanitizar/escapar, usa-se
// antes um hash determinístico, que evita este problema por completo
// independentemente do formato do id de cada fornecedor.
async function chaveStorageSegura(id: string): Promise<string> {
  const bytes = new TextEncoder().encode(id);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}

export interface IntegracaoEmail {
  id: number;
  empresa_id: string;
  fornecedor: string;
  tokens: TokensEmail;
  ultima_sincronizacao: string | null;
}

// `sb` é o cliente Supabase (service role) já criado pelo chamador.
export async function sincronizarIntegracao(sb: any, integ: IntegracaoEmail) {
  const adaptador = ADAPTADORES_EMAIL[integ.fornecedor];
  if (!adaptador) {
    return { empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: false, erro: `fornecedor "${integ.fornecedor}" sem adaptador registado` };
  }

  // Renovar o token se estiver perto de expirar (só se aplica a
  // adaptadores OAuth — credenciais directas como IMAP não têm expires_at).
  let tokens = integ.tokens;
  if (tokens.expires_at) {
    const expiraEm = new Date(tokens.expires_at).getTime();
    if (expiraEm - Date.now() < 5 * 60 * 1000) {
      try {
        tokens = await adaptador.atualizarToken(tokens);
        await sb.from("integracoes_email").update({ tokens: await encriptarCredenciais(tokens) }).eq("id", integ.id);
      } catch (e) {
        // Token de refresh inválido/revogado — marcar a integração como
        // precisando de reconexão em vez de continuar a falhar em silêncio.
        await sb.from("integracoes_email").update({ ativo: false }).eq("id", integ.id);
        return { empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: false, erro: `token inválido, integração desligada: ${String(e)}` };
      }
    }
  }

  const desde = integ.ultima_sincronizacao
    ? new Date(new Date(integ.ultima_sincronizacao).getTime() - SOBREPOSICAO_HORAS * 60 * 60 * 1000)
    : new Date(Date.now() - JANELA_PRIMEIRA_SINCRONIZACAO_DIAS * 24 * 60 * 60 * 1000);

  const { data: fornecedoresComDominio } = await sb
    .from("fornecedores")
    .select("dominios_email")
    .eq("empresa_id", integ.empresa_id)
    .not("dominios_email", "is", null);
  const dominiosConhecidos: string[] = (fornecedoresComDominio ?? []).flatMap((f: any) => f.dominios_email ?? []);

  // Muitos fornecedores facturam através de plataformas terceiras (Moloni,
  // InvoiceXpress, Vendus, ...) cujo domínio nada tem a ver com o do
  // fornecedor — o nome de exibição do remetente continua a ser o nome
  // do fornecedor nesses casos, por isso serve de segundo critério,
  // independente do domínio/email (ver remetenteBateComFornecedorPorNome).
  const { data: todosFornecedores } = await sb
    .from("fornecedores")
    .select("nome")
    .eq("empresa_id", integ.empresa_id);
  const nomesFornecedores: string[] = (todosFornecedores ?? []).map((f: any) => f.nome).filter(Boolean);

  // O fornecedor pode recusar um token que ainda não "expirou" pela nossa
  // conta (revogado, ou trocado ao voltar a ligar a conta): com OAuth,
  // renova-se uma vez e tenta-se de novo, em vez de falhar logo.
  let listagem;
  try {
    listagem = await adaptador.listarMensagensRecentes(tokens, desde, dominiosConhecidos, nomesFornecedores);
  } catch (e) {
    if (!/\b401\b/.test(String(e)) || !tokens.refresh_token) throw e;
    try {
      tokens = await adaptador.atualizarToken(tokens);
      await sb.from("integracoes_email").update({ tokens: await encriptarCredenciais(tokens) }).eq("id", integ.id);
    } catch (e2) {
      await sb.from("integracoes_email").update({ ativo: false }).eq("id", integ.id);
      return { empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: false, erro: `A ligação à caixa de email expirou: desliga e volta a ligar a conta. (${String(e2)})` };
    }
    listagem = await adaptador.listarMensagensRecentes(tokens, desde, dominiosConhecidos, nomesFornecedores);
  }
  const { mensagens, completo, ateData, totalNaJanela, examinadas } = listagem;

  // Quando o adaptador não conseguiu cobrir a janela toda numa só chamada
  // (ex: limite de segurança de CPU no IMAP, ver imap.ts), NÃO avança
  // `ultima_sincronizacao` até "agora" — avança só até onde o adaptador
  // realmente chegou (`ateData`), para a sincronização seguinte continuar
  // exactamente dali, em vez de saltar por cima do resto da janela e
  // perder essas mensagens para sempre. Sem `ateData` disponível (não
  // devia acontecer, mas por segurança), não avança nada — repete a
  // mesma janela na próxima tentativa, em vez de arriscar perder algo.
  const proximaUltimaSincronizacao = completo
    ? new Date().toISOString()
    : (ateData ? ateData.toISOString() : integ.ultima_sincronizacao);

  // Verifica assunto, resumo do corpo e nomes dos anexos — não só o
  // assunto — para não deixar escapar facturas com assunto vago.
  const candidatas = mensagens.filter(m =>
    pareceFatura(m.remetente, m.remetenteNome, [m.assunto, m.resumoCorpo, ...m.anexosPdf.map(a => a.nome)], dominiosConhecidos, nomesFornecedores)
  );

  if (candidatas.length === 0) {
    if (proximaUltimaSincronizacao) {
      await sb.from("integracoes_email").update({ ultima_sincronizacao: proximaUltimaSincronizacao }).eq("id", integ.id);
    }
    return { empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: true, novos: 0, completo, totalNaJanela, examinadas };
  }

  const { data: jaVistos } = await sb
    .from("emails_fornecedores_pendentes")
    .select("mensagem_id")
    .eq("empresa_id", integ.empresa_id)
    .in("mensagem_id", candidatas.map(m => m.id));
  const idsVistos = new Set((jaVistos ?? []).map((r: any) => r.mensagem_id));

  let novos = 0;
  for (const m of candidatas) {
    if (idsVistos.has(m.id)) continue;

    let pdfPath: string | null = null;
    try {
      const anexo = m.anexosPdf[0]; // só o primeiro PDF — suficiente para o objectivo (ter a factura à mão)
      const bytes = await adaptador.obterAnexoPdf(tokens, m.idInterno, anexo.id);
      pdfPath = `${integ.empresa_id}/emails/${await chaveStorageSegura(m.id)}.pdf`;
      const { error: errUp } = await sb.storage.from("faturas-pdf").upload(pdfPath, bytes, { contentType: "application/pdf" });
      if (errUp) { console.error("Erro a subir PDF para storage:", errUp.message); pdfPath = null; }
    } catch (e) {
      console.error("Erro a descarregar anexo PDF:", String(e)); // fica sem PDF anexado, mas ainda vale a pena listar o email
      pdfPath = null;
    }

    const { error: errIns } = await sb.from("emails_fornecedores_pendentes").insert({
      empresa_id: integ.empresa_id,
      integracao_id: integ.id,
      mensagem_id: m.id,
      remetente: m.remetente,
      assunto: m.assunto,
      resumo_corpo: m.resumoCorpo,
      data_recebido: m.dataRecebido,
      pdf_path: pdfPath,
    });
    if (!errIns) novos++;
    else console.error(`Erro a inserir email pendente (mensagem_id ${m.id}):`, errIns.message);
  }

  if (proximaUltimaSincronizacao) {
    await sb.from("integracoes_email").update({ ultima_sincronizacao: proximaUltimaSincronizacao }).eq("id", integ.id);
  }

  return { empresa_id: integ.empresa_id, fornecedor: integ.fornecedor, ok: true, total_candidatas: candidatas.length, novos, completo, totalNaJanela, examinadas };
}
