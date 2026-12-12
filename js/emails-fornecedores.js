// ── FATURAS POR EMAIL ────────────────────────────────────────────
// Liga a caixa de email da empresa (Outlook) e mostra os emails que
// parecem facturas de fornecedores de pneus, com o PDF já apanhado —
// o valor continua a ser introduzido manualmente no registo, aqui só
// se evita andar à procura do email no meio de centenas de outros.

const FUNCOES_URL = SUPABASE_URL + '/functions/v1';

async function chamarFuncaoEmail(nomeComQuery, opcoes = {}) {
  const { data: sessao } = await sb.auth.getSession();
  const token = sessao?.session?.access_token;
  try {
    const resp = await fetch(`${FUNCOES_URL}/${nomeComQuery}`, {
      ...opcoes,
      headers: { ...(opcoes.headers || {}), Authorization: `Bearer ${token}` },
    });
    return await resp.json();
  } catch (e) {
    return { ok: false, erro: 'Erro de ligação: ' + e.message };
  }
}

// Parte operacional (lista de emails por processar) — tarefa do dia a
// dia, acessível a partir de Início (ver botão "Faturas"), não uma
// configuração, por isso deixou de estar dentro de "Registos". Só abre
// a pedido (nunca tem entrada própria na barra lateral) e o botão
// "Voltar" fecha-a sempre para Início, de onde é sempre aberta.
async function initEmailsFornecedores() {
  await carregarEmailsPendentes();
}

function abrirPainelEmailsFornecedores() {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.getElementById('page-emails-fornecedores').classList.remove('hidden');
  initEmailsFornecedores();
}

// Parte de configuração (ligar/gerir a caixa de email) — tarefa
// pontual, por isso vive em Configuração > Integrações, junto da
// Telemetria, não aqui dentro de "Faturas".
async function initEmailIntegracao() {
  await carregarStatusEmail();
}

function fecharPainelEmailsFornecedores() {
  navInicio();
}

const NOME_FORNECEDOR = { outlook: 'Outlook', google: 'Google', imap: 'IMAP' };

// Uma empresa pode ter várias integrações ligadas ao mesmo tempo,
// incluindo mais do que uma do MESMO fornecedor (ex.: duas caixas IMAP
// distintas) — por isso cada fornecedor mostra uma lista (0 a N linhas
// já ligadas) e continua sempre a oferecer "ligar mais uma", nunca um
// estado binário ligado/desligado. Cada linha identifica-se sempre
// pelo `id` da integração (fornecedor deixou de ser único por empresa).

async function carregarStatusEmail() {
  const el = document.getElementById('email-forn-status');
  el.innerHTML = '<p class="empty-msg">A carregar...</p>';

  const resposta = await chamarFuncaoEmail('email-status');

  if (resposta.erro) {
    el.innerHTML = `<p style="color:var(--red)">${escapeHtml(resposta.erro)}</p><button class="btn btn-sm" data-onclick="carregarStatusEmail">Tentar novamente</button>`;
    return;
  }

  el.innerHTML = htmlPaginaEmail(resposta.integracoes || []);
}

// Página em listas agrupadas (como o resto das Definições): primeiro as
// caixas já ligadas, depois as formas de ligar uma nova. O IMAP precisa
// de servidor e credenciais, por isso abre um pequeno formulário.
const SVG_EMAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>';
const SVG_SERVIDOR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>';
const ESTILO_FORNECEDOR_EMAIL = {
  google:  { cor: '#ea4335', nome: 'Gmail / Google Workspace', svg: SVG_EMAIL },
  outlook: { cor: '#0a64c2', nome: 'Outlook / Microsoft 365', svg: SVG_EMAIL },
  imap:    { cor: '#8e8e93', nome: 'Outro email (IMAP)', svg: SVG_SERVIDOR },
};

function icoFornecedorEmail(fornecedor) {
  const e = ESTILO_FORNECEDOR_EMAIL[fornecedor] || ESTILO_FORNECEDOR_EMAIL.imap;
  return `<span class="def-ico" style="background:${e.cor}">${e.svg}</span>`;
}

function linhaIntegracaoEmail(integ) {
  const e = ESTILO_FORNECEDOR_EMAIL[integ.fornecedor] || ESTILO_FORNECEDOR_EMAIL.imap;
  const quando = integ.ultima_sincronizacao
    ? 'sincronizado ' + relativo(integ.ultima_sincronizacao)
    : 'ainda não sincronizado';
  return `<div class="eml-linha eml-ligada">
    ${icoFornecedorEmail(integ.fornecedor)}
    <div class="eml-txt">
      <div class="eml-conta">${escapeHtml(integ.conta_email) || '—'}</div>
      <div class="eml-sub">${escapeHtml(e.nome.split(' / ')[0])} · ${quando}</div>
    </div>
    <div class="eml-acoes">
      <button class="btn btn-sm" data-onclick="sincronizarEmailAgora" ${argsAttr(integ.id, '$this')} title="Sincronizar agora"><svg viewBox="0 0 24 24"><use href="#icon-refresh"/></svg> Sincronizar</button>
      <button class="btn btn-sm btn-link-perigo" data-onclick="desligarEmail" ${argsAttr(integ.id, integ.conta_email)}>Desligar</button>
    </div>
  </div>`;
}

function htmlPaginaEmail(integracoes) {
  const ligadas = integracoes.length
    ? integracoes.map(linhaIntegracaoEmail).join('')
    : '<div class="eml-vazio">Ainda não há nenhuma caixa ligada. As faturas dos fornecedores que chegam por email aparecem em Início › Faturas.</div>';

  const opcao = (forn, fn, sub) => `<div class="eml-linha">
    ${icoFornecedorEmail(forn)}
    <div class="eml-txt">
      <div class="eml-conta">${ESTILO_FORNECEDOR_EMAIL[forn].nome}</div>
      <div class="eml-sub">${sub}</div>
    </div>
    <div class="eml-acoes"><button class="btn btn-sm" data-onclick="${fn}">Ligar</button></div>
  </div>`;

  return `<div class="def-grupo-t">Caixas ligadas</div>
    <div class="def-grupo eml-grupo">${ligadas}</div>
    <div class="def-grupo-t">Ligar uma caixa</div>
    <div class="def-grupo eml-grupo">
      ${opcao('google', 'ligarGoogle', 'Entra com a conta Google')}
      ${opcao('outlook', 'ligarOutlook', 'Entra com a conta Microsoft')}
      <details class="eml-imap">
        <summary class="eml-linha">
          ${icoFornecedorEmail('imap')}
          <div class="eml-txt">
            <div class="eml-conta">${ESTILO_FORNECEDOR_EMAIL.imap.nome}</div>
            <div class="eml-sub">Email do alojamento do domínio (ex.: geral@aempresa.pt)</div>
          </div>
          <span class="def-chev eml-chev">›</span>
        </summary>
        <div class="eml-form">
          <div class="g2">
            <div class="frow"><label>Servidor IMAP</label><input type="text" id="imap-host" placeholder="ex: mail.aempresa.pt" autocomplete="off"></div>
            <div class="frow"><label>Porta</label><input type="number" id="imap-port" value="993"></div>
          </div>
          <div class="g2">
            <div class="frow"><label>Email</label><input type="email" id="imap-usuario" placeholder="geral@aempresa.pt" autocomplete="off"></div>
            <div class="frow"><label>Password</label><input type="password" id="imap-password" autocomplete="new-password"></div>
          </div>
          <button class="btn btn-brand" data-onclick="ligarImap">Ligar caixa</button>
        </div>
      </details>
    </div>
    <p class="eml-nota">A app só lê os emails com PDF de fornecedores de pneus; nunca envia nem apaga nada. A sincronização é automática a cada 15 minutos.</p>`;
}

async function ligarOutlook() {
  const resposta = await chamarFuncaoEmail('email-oauth-iniciar?fornecedor=outlook');
  if (resposta.url) {
    window.location.href = resposta.url;
  } else {
    showFeedback('email-forn-feedback', resposta.erro || 'Erro ao iniciar ligação.', true);
  }
}

async function ligarGoogle() {
  const resposta = await chamarFuncaoEmail('email-oauth-iniciar?fornecedor=google');
  if (resposta.url) {
    window.location.href = resposta.url;
  } else {
    showFeedback('email-forn-feedback', resposta.erro || 'Erro ao iniciar ligação.', true);
  }
}

async function ligarImap() {
  const dados = {
    host: document.getElementById('imap-host').value.trim(),
    port: document.getElementById('imap-port').value.trim(),
    usuario: document.getElementById('imap-usuario').value.trim(),
    password: document.getElementById('imap-password').value,
  };
  if (!dados.host || !dados.usuario || !dados.password) {
    showFeedback('email-forn-feedback', 'Preenche o servidor, o email e a password.', true);
    return;
  }

  showFeedback('email-forn-feedback', 'A testar a ligação...', false);
  const resultado = await chamarFuncaoEmail('email-imap-ligar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
  });

  if (resultado.ok) {
    showFeedback('email-forn-feedback', 'Ligado com sucesso.', false);
  } else {
    showFeedback('email-forn-feedback', resultado.erro || 'Erro ao ligar.', true);
  }
  await carregarStatusEmail();
}

async function desligarEmail(id, contaEmail) {
  const rotulo = contaEmail ? ` (${contaEmail})` : '';
  if (!confirm(`Desligar esta ligação${rotulo}? A sincronização automática desta caixa pára (os emails já apanhados continuam na lista).`)) return;
  await chamarFuncaoEmail('email-oauth-desligar?id=' + encodeURIComponent(id), { method: 'POST' });
  await carregarStatusEmail();
}

// Spinner a rodar no próprio botão durante todo o pedido; devolve uma
// função que repõe o botão como estava.
function botaoEmCurso(btn, texto) {
  if (!btn) return () => {};
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add('is-loading');
  btn.innerHTML = `<span class="spinner-sm"></span>${texto}`;
  return () => {
    btn.disabled = false;
    btn.classList.remove('is-loading');
    btn.innerHTML = original;
  };
}

// Mensagens de resultado ficam 12 s (a de "a carregar" de 3,5 s mal
// dava para ler o nº de emails apanhados).
const DURACAO_RESULTADO_SYNC_MS = 12000;

// Botão "Sincronizar agora" de uma integração (Configuração > Integrações).
async function sincronizarEmailAgora(id, btn) {
  const repor = botaoEmCurso(btn, 'A sincronizar...');
  showFeedback('email-forn-feedback', '');
  const resultado = await chamarFuncaoEmail('email-sync-manual?id=' + encodeURIComponent(id), { method: 'POST' });
  repor();

  if (resultado.ok) {
    const exame = resultado.totalNaJanela != null
      ? ` (examinados ${resultado.examinadas ?? 0} de ${resultado.totalNaJanela} nesta caixa)`
      : '';
    const aviso = resultado.completo === false
      ? '; ainda há mensagens por analisar; carrega em "Sincronizar agora" outra vez para continuar (nada fica por trás, só demora mais do que uma vez).'
      : '';
    showFeedback('email-forn-feedback', `Sincronizado: ${resultado.novos ?? 0} novo(s) email(s)${exame}${aviso}`, false, DURACAO_RESULTADO_SYNC_MS);
  } else {
    showFeedback('email-forn-feedback', resultado.erro || 'Erro ao sincronizar.', true, DURACAO_RESULTADO_SYNC_MS);
  }
  await carregarStatusEmail();
  await carregarEmailsPendentes();
}

// Botão "Sincronizar" da página Faturas por email: sincroniza todas as
// caixas activas da empresa, uma de cada vez, e mostra o total.
async function sincronizarTodasCaixasEmail(btn) {
  const repor = botaoEmCurso(btn, 'A sincronizar...');
  showFeedback('email-pend-feedback', '');

  const status = await chamarFuncaoEmail('email-status');
  const integracoes = status.integracoes || [];
  if (status.erro || integracoes.length === 0) {
    repor();
    showFeedback('email-pend-feedback', status.erro || 'Nenhuma caixa de email ligada (liga uma em Configuração > Integrações).', true, DURACAO_RESULTADO_SYNC_MS);
    return;
  }

  let novos = 0, incompletas = 0;
  const erros = [];
  for (const integ of integracoes) {
    const r = await chamarFuncaoEmail('email-sync-manual?id=' + encodeURIComponent(integ.id), { method: 'POST' });
    if (r.ok) {
      novos += r.novos ?? 0;
      if (r.completo === false) incompletas++;
    } else {
      erros.push(`${integ.conta_email || NOME_FORNECEDOR[integ.fornecedor] || 'caixa'}: ${r.erro || 'erro ao sincronizar'}`);
    }
  }

  await carregarEmailsPendentes();
  repor();

  const caixas = integracoes.length === 1 ? '1 caixa' : `${integracoes.length} caixas`;
  let msg = `Sincronizado (${caixas}): ${novos} novo(s) email(s).`;
  if (incompletas) msg += ' Ainda há mensagens por analisar — carrega em "Sincronizar" outra vez para continuar.';
  if (erros.length) msg += ' Erros: ' + erros.join('; ');
  showFeedback('email-pend-feedback', msg, erros.length === integracoes.length, DURACAO_RESULTADO_SYNC_MS);
}

async function carregarEmailsPendentes() {
  const tbody = document.getElementById('email-forn-tbody');

  const { data, error } = await sb
    .from('emails_fornecedores_pendentes')
    .select('*')
    .eq('estado', 'pendente')
    .eq('empresa_id', currentEmpresaId)
    .order('data_recebido', { ascending: false });

  if (error || !data || data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-msg" style="text-align:center;padding:12px">Sem emails por processar.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map(e => `
    <tr>
      <td>${e.data_recebido ? new Date(e.data_recebido).toLocaleDateString('pt-PT') : '—'}</td>
      <td>${escapeHtml(e.remetente) || '—'}</td>
      <td>${escapeHtml(e.assunto) || '—'}</td>
      <td><button class="btn btn-sm" data-onclick="verMensagemEmailFornecedor" ${argsAttr(e.id)}>Ver mensagem</button></td>
      <td>${e.pdf_path ? `<button class="btn btn-sm" data-onclick="abrirPdfEmailFornecedor" ${argsAttr(e.id)}>Ver PDF</button>` : '—'}</td>
      <td><button class="btn btn-sm" data-onclick="arquivarEmailFornecedor" ${argsAttr(e.id)}>Arquivar</button></td>
    </tr>`).join('');
}

async function verMensagemEmailFornecedor(id) {
  const { data, error } = await sb
    .from('emails_fornecedores_pendentes')
    .select('remetente, assunto, resumo_corpo')
    .eq('id', id)
    .eq('empresa_id', currentEmpresaId)
    .single();
  if (error || !data) return;

  const meta = document.getElementById('msg-email-meta');
  meta.innerHTML = '<strong>De:</strong> <span></span><br><strong>Assunto:</strong> <span></span>';
  const spans = meta.querySelectorAll('span');
  spans[0].textContent = data.remetente || '—';
  spans[1].textContent = data.assunto || '—';
  document.getElementById('msg-email-corpo').textContent = data.resumo_corpo || '(sem excerto do corpo disponível)';
  document.getElementById('painel-msg-email').classList.add('open');
}

function fecharPainelMsgEmail() {
  document.getElementById('painel-msg-email').classList.remove('open');
}

async function abrirPdfEmailFornecedor(id) {
  const { data, error } = await sb.from('emails_fornecedores_pendentes').select('pdf_path').eq('id', id).eq('empresa_id', currentEmpresaId).single();
  if (error || !data?.pdf_path) return;

  const { data: urlData } = await sb.storage.from('faturas-pdf').createSignedUrl(data.pdf_path, 60);
  if (urlData?.signedUrl) window.open(urlData.signedUrl, '_blank');
}

async function arquivarEmailFornecedor(id) {
  await sb.from('emails_fornecedores_pendentes').update({ estado: 'arquivado' }).eq('id', id);
  await carregarEmailsPendentes();
}
