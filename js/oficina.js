// ── ENVIOS AO RECAUCHUTADOR E FATURAS DE SERVIÇO (Stock) ─────────────
// Fluxo dos pneus que vão a um fornecedor (Remix à Michelin; Rechapar
// ou Abrir Piso a um recauchutador):
//   1. Em "Aguardam oficina", selecionam-se os pneus e cria-se um ENVIO
//      (fornecedor, data, nº da guia) — os pneus passam a "No fornecedor".
//   2. Quando voltam, cada um é marcado "Recebido" (pronto a montar) ou
//      "Recusado" (carcaça rejeitada → abate).
//   3. Quando a fatura chega (semanas depois, muitas vezes por email),
//      associa-se ao envio: o custo é distribuído pelos pneus (preço por
//      serviço ou valor por pneu) e propagado às montagens que já usaram
//      esses pneus (ligadas por origem_tabela/origem_id — js/inicio.js).
// Serviços feitos na própria oficina continuam a usar o "Pronto" direto
// de sempre (js/stock.js), sem envio.
// Tabela envios_oficina + colunas envio_id/recusado/origem_* — migração 037.

let enviosOficina = [];          // envios da empresa (mais recentes primeiro)
let pneusPorEnvio = {};          // envio_id → [pneus (com _tabela)]
let oficinaSel = new Map();      // 'tabela:id' → pneu, selecionados para enviar
let faturaEnvioAberta = null;    // { envio, pneus } no painel de fatura

const FORNECEDOR_REMIX = 'MICHELIN';

// ── LÓGICA PURA (testada em tests/oficina.test.js) ──────────────────

function chaveOficina(tabela, id) {
  return tabela + ':' + id;
}

// Estado de um pneu dentro de um envio.
function estadoPneuEnvio(p) {
  if (p.recusado) return 'recusado';
  if (p.remontado) return 'montado';
  if (p.pronto) return 'pronto';
  return 'fornecedor';
}

// Contagens de um envio por estado, e se ainda falta a fatura.
function resumoEnvio(envio, pneus) {
  const c = { total: pneus.length, fornecedor: 0, pronto: 0, montado: 0, recusado: 0 };
  pneus.forEach(p => { c[estadoPneuEnvio(p)]++; });
  c.porFaturar = !envio.fatura_num && c.total > c.recusado;
  return c;
}

// Valida a seleção para um envio: o Remix vai sempre para a Michelin,
// por isso não pode ir no mesmo envio que outros serviços.
function validarSelecaoEnvio(pneus) {
  if (pneus.length === 0) return 'Seleciona pelo menos um pneu.';
  const temRemix = pneus.some(p => p.destino === 'Remix');
  if (temRemix && pneus.some(p => p.destino !== 'Remix')) {
    return 'O Remix vai para a Michelin: envia-o separado do Rechapar/Abrir Piso.';
  }
  const naoMichelin = pneus.filter(p => p.destino === 'Remix' && !ehMichelin(p.marca));
  if (naoMichelin.length) return 'Há pneus marcados para Remix que não são Michelin — corrige o destino na desmontagem.';
  return null;
}

// Valor a atribuir a cada pneu a partir dos preços por serviço (destino).
// Recusados ficam a 0 (o utilizador pode alterar se o fornecedor cobrar
// a inspecção).
function distribuirPrecosServico(pneus, precoPorDestino) {
  return pneus.map(p => {
    if (p.recusado) return 0;
    const v = precoPorDestino[p.destino];
    return Number.isFinite(v) ? v : null;
  });
}

// Uma montagem feita com este pneu deve receber o novo custo do serviço?
// Só se ainda não tiver custo, ou se tiver exactamente o valor provisório
// que veio do "Pronto" (ou seja, ninguém o corrigiu à mão entretanto).
function deveAtualizarCustoMontagem(custoMontagem, custoProvisorio) {
  const c = Number(custoMontagem) || 0;
  if (c === 0) return true;
  return custoProvisorio != null && Math.abs(c - Number(custoProvisorio)) < 0.005;
}

function diasDesde(dataISO, hojeISO) {
  return Math.max(0, Math.round((Date.parse(hojeISO) - Date.parse(dataISO)) / 86400000));
}

function hojeISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function fmtDataCurta(iso) {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return d + '/' + m + '/' + a;
}

// ── CARREGAR ────────────────────────────────────────────────────────

// Chamado por loadStock(). Tolerante a a migração 037 ainda não estar
// aplicada: sem a tabela, a secção de envios simplesmente fica vazia.
async function loadEnviosOficina() {
  const { data: envios, error } = await sb.from('envios_oficina').select('*')
    .eq('empresa_id', currentEmpresaId).order('data_envio', { ascending: false }).order('id', { ascending: false }).limit(60);
  if (error) { enviosOficina = []; pneusPorEnvio = {}; return; }
  enviosOficina = envios || [];
  pneusPorEnvio = {};
  const ids = enviosOficina.map(e => e.id);
  if (ids.length === 0) return;
  const colunas = 'id, envio_id, matricula, posicao, marca, medida, tipo, destino, mat_pneu, pronto, recusado, remontado, custo_pronto';
  const [rv, rr] = await Promise.all([
    sb.from('pneus').select(colunas).in('envio_id', ids).eq('empresa_id', currentEmpresaId),
    sb.from('reboques').select(colunas).in('envio_id', ids).eq('empresa_id', currentEmpresaId),
  ]);
  [...(rv.data || []).map(p => ({ ...p, _tabela: 'pneus' })), ...(rr.data || []).map(p => ({ ...p, _tabela: 'reboques' }))]
    .forEach(p => { (pneusPorEnvio[p.envio_id] = pneusPorEnvio[p.envio_id] || []).push(p); });
}

function envioPorId(id) {
  return enviosOficina.find(e => e.id === id) || null;
}

// ── SELEÇÃO E ENVIO ─────────────────────────────────────────────────

function toggleSelOficina(tabela, id, el) {
  const k = chaveOficina(tabela, id);
  if (el.checked) {
    const p = [...stockDesmontadosVeic.map(r => ({ ...r, _tabela: 'pneus' })), ...stockDesmontadosReb.map(r => ({ ...r, _tabela: 'reboques' }))]
      .find(r => r._tabela === tabela && r.id === id);
    if (p) oficinaSel.set(k, p);
  } else {
    oficinaSel.delete(k);
  }
  atualizarBarraOficina();
}

function atualizarBarraOficina() {
  const barra = document.getElementById('oficina-barra');
  if (!barra) return;
  const n = oficinaSel.size;
  barra.classList.toggle('hidden', n === 0);
  const txt = document.getElementById('oficina-barra-n');
  if (txt) txt.textContent = n + (n === 1 ? ' pneu selecionado' : ' pneus selecionados');
}

function limparSelOficina() {
  oficinaSel = new Map();
  document.querySelectorAll('.oficina-chk').forEach(c => { c.checked = false; });
  atualizarBarraOficina();
}

// Sugestões de fornecedor: lista de fornecedores + os já usados em envios.
function sugestoesFornecedorOficina() {
  const nomes = new Set([FORNECEDOR_REMIX]);
  (listaFornecedores || []).forEach(f => f.nome && nomes.add(f.nome));
  enviosOficina.forEach(e => e.fornecedor && nomes.add(e.fornecedor));
  return [...nomes].sort();
}

function abrirEnvioOficina() {
  const pneus = [...oficinaSel.values()];
  const erro = validarSelecaoEnvio(pneus);
  if (erro) { showFeedback('oficina-feedback', erro, true, 8000); return; }

  const remix = pneus[0].destino === 'Remix';
  const forn = document.getElementById('env-forn');
  forn.value = remix ? FORNECEDOR_REMIX : '';
  forn.readOnly = remix;
  document.getElementById('env-forn-lista').innerHTML = sugestoesFornecedorOficina().map(n => '<option value="' + escapeHtml(n) + '">').join('');
  document.getElementById('env-data').value = hojeISO();
  document.getElementById('env-guia').value = '';
  document.getElementById('env-notas').value = '';
  document.getElementById('env-info').innerHTML =
    '<strong>' + pneus.length + (pneus.length === 1 ? ' pneu' : ' pneus') + '</strong>' + (remix ? ' · Remix (Michelin)' : '') + '<br>'
    + pneus.map(p => '<span style="color:var(--text2)">' + escapeHtml(p.matricula) + ' · ' + (escapeHtml(p.posicao) || '—') + ' · ' + (escapeHtml(p.marca) || '—') + ' ' + escapeHtml(p.medida) + ' · ' + escapeHtml(p.destino) + (p.mat_pneu ? ' · ' + escapeHtml(p.mat_pneu) : '') + '</span>').join('<br>');
  document.getElementById('env-feedback').classList.add('hidden');
  document.getElementById('painel-envio').classList.add('open');
}

function fecharEnvioOficina() {
  document.getElementById('painel-envio').classList.remove('open');
}

async function guardarEnvioOficina() {
  const pneus = [...oficinaSel.values()];
  const fornecedor = document.getElementById('env-forn').value.trim().toUpperCase();
  const dataEnvio = document.getElementById('env-data').value;
  if (!fornecedor) { showFeedback('env-feedback', 'Indica o fornecedor.', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataEnvio)) { showFeedback('env-feedback', 'Data de envio inválida.', true); return; }
  const erro = validarSelecaoEnvio(pneus);
  if (erro) { showFeedback('env-feedback', erro, true); return; }

  loading(true);
  const { data: envio, error } = await sb.from('envios_oficina').insert({
    empresa_id: currentEmpresaId,
    fornecedor,
    data_envio: dataEnvio,
    guia: document.getElementById('env-guia').value.trim() || null,
    notas: document.getElementById('env-notas').value.trim() || null,
  }).select('id').single();
  if (error || !envio) {
    loading(false);
    showFeedback('env-feedback', 'Erro ao criar o envio: ' + (error ? error.message : 'sem resposta'), true);
    return;
  }
  let erros = 0;
  for (const tabela of ['pneus', 'reboques']) {
    const ids = pneus.filter(p => p._tabela === tabela).map(p => p.id);
    if (ids.length === 0) continue;
    const { error: e2 } = await sb.from(tabela).update({ envio_id: envio.id }).in('id', ids).eq('empresa_id', currentEmpresaId);
    if (e2) erros++;
  }
  loading(false);
  if (erros) { showFeedback('env-feedback', 'O envio foi criado, mas houve erro a associar alguns pneus.', true); return; }
  fecharEnvioOficina();
  limparSelOficina();
  showFeedback('oficina-feedback', 'Envio registado: ' + pneus.length + ' pneus para ' + fornecedor + '.', false, 8000);
  loadStock();
}

// ── RECEÇÃO ─────────────────────────────────────────────────────────

async function receberPneuOficina(tabela, id) {
  const p = [...stockDesmontadosVeic, ...stockDesmontadosReb].find(r => r.id === id);
  const envio = p ? envioPorId(p.envio_id) : null;
  const updates = { pronto: true };
  if (envio) updates.fornecedor_pronto = envio.fornecedor;
  loading(true);
  const { error } = await sb.from(tabela).update(updates).eq('id', id).eq('empresa_id', currentEmpresaId);
  loading(false);
  if (error) { alert('Erro: ' + error.message); return; }
  loadStock();
}

async function recusarPneuOficina(tabela, id) {
  if (!confirm('Marcar este pneu como recusado pelo fornecedor? A carcaça sai do armazém (abate).')) return;
  loading(true);
  const { error } = await sb.from(tabela).update({ recusado: true }).eq('id', id).eq('empresa_id', currentEmpresaId);
  loading(false);
  if (error) { alert('Erro: ' + error.message); return; }
  loadStock();
}

// Engano no envio: o pneu volta a "a aguardar envio".
async function retirarDoEnvioOficina(tabela, id) {
  if (!confirm('Retirar este pneu do envio? Volta a ficar a aguardar envio.')) return;
  loading(true);
  const { error } = await sb.from(tabela).update({ envio_id: null }).eq('id', id).eq('empresa_id', currentEmpresaId);
  loading(false);
  if (error) { alert('Erro: ' + error.message); return; }
  loadStock();
}

// Linha de um pneu que está no fornecedor (dentro do cartão do destino).
function linhaNoFornecedorHtml(r) {
  const envio = envioPorId(r.envio_id);
  const dias = envio ? diasDesde(envio.data_envio, hojeISO()) : null;
  return '<div style="border:0.5px solid var(--border);border-radius:var(--radius);padding:8px 10px;margin-bottom:6px;background:var(--bg)">'
    + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px">'
    + '<div style="font-size:12px;white-space:nowrap"><strong>' + escapeHtml(r.matricula) + '</strong> <span style="color:var(--text3)">· ' + (escapeHtml(r.posicao) || '—') + '</span></div>'
    + '<div style="font-size:11px;color:var(--text2);text-align:right">' + (escapeHtml(r.marca) || '—') + ' ' + escapeHtml(r.medida) + (r.mat_pneu ? ' · ' + escapeHtml(r.mat_pneu) : '') + '</div>'
    + '</div>'
    + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11px">'
    + '<span class="badge b-warn">No fornecedor</span>'
    + '<span style="color:var(--text2);flex:1;min-width:120px">' + (envio ? escapeHtml(envio.fornecedor) + ' · ' + fmtDataCurta(envio.data_envio) + ' (há ' + dias + ' dia' + (dias === 1 ? '' : 's') + ')' + (envio.guia ? ' · guia ' + escapeHtml(envio.guia) : '') : '') + '</span>'
    + '<button class="btn btn-p" data-onclick="receberPneuOficina" ' + argsAttr(r._tabela, r.id) + ' style="height:24px;padding:0 8px;font-size:10px">Recebido</button>'
    + '<button class="btn" data-onclick="recusarPneuOficina" ' + argsAttr(r._tabela, r.id) + ' style="height:24px;padding:0 8px;font-size:10px">Recusado</button>'
    + '<button class="btn btn-sm btn-icon" data-onclick="retirarDoEnvioOficina" ' + argsAttr(r._tabela, r.id) + ' title="Retirar do envio" style="width:24px;height:24px"><svg viewBox="0 0 24 24"><use href="#icon-x"/></svg></button>'
    + '</div></div>';
}

// ── LISTA DE ENVIOS ─────────────────────────────────────────────────

function renderEnviosOficina() {
  const el = document.getElementById('envios-oficina-container');
  if (!el) return;
  const kpi = document.getElementById('sk-por-faturar');
  const resumos = enviosOficina.map(e => ({ envio: e, r: resumoEnvio(e, pneusPorEnvio[e.id] || []) }));
  if (kpi) kpi.textContent = resumos.filter(x => x.r.porFaturar).length;

  if (resumos.length === 0) {
    el.innerHTML = '<p class="empty-msg">Ainda não há envios.</p>';
    return;
  }
  el.innerHTML = '<div class="table-wrap"><table>'
    + '<thead><tr><th>Envio</th><th>Fornecedor</th><th>Guia</th><th style="text-align:center">Pneus</th><th>Estado</th><th>Fatura</th><th></th></tr></thead><tbody>'
    + resumos.map(({ envio: e, r }) => {
        const pl = (n, s) => n + ' ' + s + (n === 1 ? '' : 's');
        const estados = [
          r.fornecedor ? '<span class="badge b-warn">' + r.fornecedor + ' no fornecedor</span>' : '',
          r.pronto ? '<span class="badge b-ok">' + pl(r.pronto, 'pronto') + '</span>' : '',
          r.montado ? '<span class="badge" style="background:var(--bg);color:var(--text2)">' + pl(r.montado, 'montado') + '</span>' : '',
          r.recusado ? '<span class="badge b-alert">' + pl(r.recusado, 'recusado') + '</span>' : '',
        ].filter(Boolean).join('');
        const fatura = e.fatura_num
          ? '<span style="font-size:11px">' + escapeHtml(e.fatura_num) + (e.fatura_total != null ? ' · <strong>' + fmtEur(e.fatura_total) + '</strong>' : '') + '</span>'
            + (e.fatura_pdf_path ? ' <button class="btn btn-sm" data-onclick="verPdf" ' + argsAttr(e.fatura_pdf_path) + ' style="height:22px;padding:0 6px;font-size:10px">PDF</button>' : '')
          : (r.porFaturar ? '<span class="badge b-alert">Por faturar</span>' : '<span style="color:var(--text3)">—</span>');
        return '<tr>'
          + '<td>' + fmtDataCurta(e.data_envio) + '</td>'
          + '<td><strong>' + escapeHtml(e.fornecedor) + '</strong></td>'
          + '<td>' + (escapeHtml(e.guia) || '—') + '</td>'
          + '<td style="text-align:center"><strong>' + r.total + '</strong></td>'
          + '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' + estados + '</div></td>'
          + '<td>' + fatura + '</td>'
          + '<td style="text-align:right"><button class="btn btn-sm" data-onclick="abrirFaturaEnvio" ' + argsAttr(e.id) + '>' + (e.fatura_num ? 'Editar fatura' : 'Associar fatura') + '</button></td>'
          + '</tr>';
      }).join('')
    + '</tbody></table></div>';
}

// ── FATURA DO ENVIO ─────────────────────────────────────────────────

async function abrirFaturaEnvio(envioId) {
  const envio = envioPorId(envioId);
  if (!envio) return;
  const pneus = (pneusPorEnvio[envioId] || []).slice().sort((a, b) => String(a.destino).localeCompare(String(b.destino)) || String(a.matricula).localeCompare(String(b.matricula)));
  faturaEnvioAberta = { envio, pneus };

  document.getElementById('fe-info').innerHTML = '<strong>' + escapeHtml(envio.fornecedor) + '</strong> · enviado a ' + fmtDataCurta(envio.data_envio)
    + (envio.guia ? ' · guia ' + escapeHtml(envio.guia) : '') + ' · ' + pneus.length + ' pneus';
  document.getElementById('fe-num').value = envio.fatura_num || '';
  document.getElementById('fe-data').value = envio.fatura_data || hojeISO();

  // PDF: mostra o que já está anexado; um ficheiro novo só é enviado ao guardar.
  faturaEnvioAberta.ficheiro = null;
  document.getElementById('fe-pdf-input').value = '';
  document.getElementById('fe-pdf-nome').innerHTML = envio.fatura_pdf_path
    ? 'PDF anexado · <a href="#" data-onclick="verPdf" ' + argsAttr(envio.fatura_pdf_path) + ' data-prevent>ver</a>'
    : 'Nenhum ficheiro';

  // Preço por serviço (um campo por destino presente no envio).
  const destinos = [...new Set(pneus.filter(p => !p.recusado).map(p => p.destino))];
  document.getElementById('fe-precos').innerHTML = destinos.map(d => {
    const n = pneus.filter(p => p.destino === d && !p.recusado).length;
    return '<div class="frow" style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'
      + '<label style="flex:1;margin:0">' + escapeHtml(d) + ' <span style="color:var(--text3)">(' + n + (n === 1 ? ' pneu' : ' pneus') + ')</span></label>'
      + '<input type="number" class="fe-preco-servico" data-destino="' + escapeHtml(d) + '" placeholder="€/pneu" min="0" step="0.01" style="width:84px;height:30px">'
      + '</div>';
  }).join('');

  pneus.forEach(p => { p._recusar = !!p.recusado; });
  document.getElementById('fe-tbody').innerHTML = ''; // não reaproveitar valores de outro envio
  renderLinhasFaturaEnvio();
  recalcularTotalFaturaEnvio();
  document.getElementById('fe-feedback').classList.add('hidden');
  document.getElementById('painel-fatura-envio').classList.add('open');
}

// Uma linha por pneu: valor (campo pequeno) e o lixo para carcaças que o
// fornecedor não aproveitou (recusadas → abate). Um pneu já montado
// noutro veículo não pode ser recusado.
function renderLinhasFaturaEnvio() {
  const { pneus } = faturaEnvioAberta;
  const valoresAtuais = document.querySelectorAll('.fe-valor').length ? valoresFaturaEnvio() : null;
  document.getElementById('fe-tbody').innerHTML = pneus.map((p, i) => {
    const valor = valoresAtuais ? valoresAtuais[i] : (p.custo_pronto != null ? p.custo_pronto : (p.recusado ? 0 : null));
    return '<tr style="' + (p._recusar ? 'opacity:.5' : '') + '">'
      + '<td><strong>' + escapeHtml(p.matricula) + '</strong><br><span style="color:var(--text3);font-size:10px">' + (escapeHtml(p.posicao) || '—') + (p.mat_pneu ? ' · ' + escapeHtml(p.mat_pneu) : '') + '</span></td>'
      + '<td style="font-size:11px">' + (escapeHtml(p.marca) || '—') + ' ' + escapeHtml(p.medida) + '<br><span style="color:var(--text3)">' + escapeHtml(p.destino) + (p._recusar ? ' · carcaça recusada' : '') + '</span></td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<input type="number" class="fe-valor" data-i="' + i + '" data-oninput="recalcularTotalFaturaEnvio" min="0" step="0.01" placeholder="€" style="width:72px;height:30px" value="' + (valor != null ? valor : '') + '">'
      + (p.remontado ? '' : ' <button type="button" class="btn btn-sm btn-icon' + (p._recusar ? ' btn-danger' : '') + '" data-onclick="toggleRecusadoFaturaEnvio" ' + argsAttr(i) + ' title="' + (p._recusar ? 'Anular recusa' : 'Carcaça não aproveitada (abate)') + '" style="width:30px;height:30px;vertical-align:middle"><svg viewBox="0 0 24 24"><use href="#icon-trash"/></svg></button>')
      + '</td></tr>';
  }).join('');
  recalcularTotalFaturaEnvio();
}

function toggleRecusadoFaturaEnvio(i) {
  if (!faturaEnvioAberta) return;
  const p = faturaEnvioAberta.pneus[i];
  p._recusar = !p._recusar;
  // Carcaça recusada: por omissão não se paga o serviço (editável, se o
  // fornecedor cobrar a inspecção).
  if (p._recusar) {
    const inp = document.querySelector('.fe-valor[data-i="' + i + '"]');
    if (inp) inp.value = 0;
  }
  renderLinhasFaturaEnvio();
}

function escolherPdfFaturaEnvio() {
  document.getElementById('fe-pdf-input').click();
}

function onPdfFaturaEnvioSelecionado(event) {
  const file = event.target.files[0];
  if (!file || !faturaEnvioAberta) return;
  if (file.type !== 'application/pdf') { showFeedback('fe-feedback', 'Só são aceites ficheiros PDF.', true); return; }
  if (file.size > 10 * 1024 * 1024) { showFeedback('fe-feedback', 'Ficheiro demasiado grande (máx. 10MB).', true); return; }
  faturaEnvioAberta.ficheiro = file;
  document.getElementById('fe-pdf-nome').textContent = file.name;
}

function fecharFaturaEnvio() {
  document.getElementById('painel-fatura-envio').classList.remove('open');
  faturaEnvioAberta = null;
}

function aplicarPrecosServicoFatura() {
  if (!faturaEnvioAberta) return;
  const precos = {};
  document.querySelectorAll('.fe-preco-servico').forEach(inp => {
    const v = parseFloat(inp.value);
    if (Number.isFinite(v)) precos[inp.dataset.destino] = v;
  });
  const valores = distribuirPrecosServico(faturaEnvioAberta.pneus.map(p => ({ ...p, recusado: p._recusar })), precos);
  document.querySelectorAll('.fe-valor').forEach(inp => {
    const v = valores[Number(inp.dataset.i)];
    if (v != null) inp.value = v;
  });
  recalcularTotalFaturaEnvio();
}

function valoresFaturaEnvio() {
  const valores = [];
  document.querySelectorAll('.fe-valor').forEach(inp => {
    const v = parseFloat(inp.value);
    valores[Number(inp.dataset.i)] = Number.isFinite(v) ? v : null;
  });
  return valores;
}

function recalcularTotalFaturaEnvio() {
  const total = valoresFaturaEnvio().reduce((s, v) => s + (v || 0), 0);
  const el = document.getElementById('fe-total');
  if (el) el.textContent = fmtEur(total);
}

async function guardarFaturaEnvio() {
  if (!faturaEnvioAberta) return;
  const { envio, pneus } = faturaEnvioAberta;
  const num = document.getElementById('fe-num').value.trim();
  const dataF = document.getElementById('fe-data').value;
  if (!num) { showFeedback('fe-feedback', 'Indica o nº da fatura.', true); return; }
  const valores = valoresFaturaEnvio();

  loading(true);
  let erros = 0, propagados = 0;

  // PDF novo: envia para o Storage (mesmo bucket dos outros PDFs da app).
  let novoPdf = null;
  if (faturaEnvioAberta.ficheiro) {
    const f = faturaEnvioAberta.ficheiro;
    const caminho = currentEmpresaId + '/envio-' + envio.id + '-' + Date.now() + '-' + f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const { error: errUp } = await sb.storage.from('faturas-pdf').upload(caminho, new Uint8Array(await f.arrayBuffer()), { contentType: 'application/pdf' });
    if (errUp) { loading(false); showFeedback('fe-feedback', 'Erro ao enviar o PDF: ' + errUp.message, true); return; }
    novoPdf = caminho;
  }

  // Carcaças marcadas/desmarcadas como recusadas.
  for (const p of pneus) {
    if (!!p._recusar === !!p.recusado) continue;
    const { error } = await sb.from(p._tabela).update({ recusado: !!p._recusar }).eq('id', p.id).eq('empresa_id', currentEmpresaId);
    if (error) erros++;
  }
  for (let i = 0; i < pneus.length; i++) {
    const p = pneus[i];
    const novo = valores[i];
    if (novo == null) continue;
    const { error } = await sb.from(p._tabela).update({ custo_pronto: novo, fornecedor_pronto: envio.fornecedor })
      .eq('id', p.id).eq('empresa_id', currentEmpresaId);
    if (error) { erros++; continue; }

    // Montagens que já usaram este pneu (vida seguinte) recebem o custo
    // real, a não ser que alguém já o tenha corrigido à mão.
    if (p.remontado) {
      for (const t of ['pneus', 'reboques']) {
        const { data: filhos } = await sb.from(t).select('id, custo_pneu, custo_mo')
          .eq('origem_tabela', p._tabela).eq('origem_id', p.id).eq('empresa_id', currentEmpresaId);
        for (const f of filhos || []) {
          if (!deveAtualizarCustoMontagem(f.custo_pneu, p.custo_pronto)) continue;
          const { error: e3 } = await sb.from(t).update({ custo_pneu: novo, custo_total: novo + (Number(f.custo_mo) || 0) })
            .eq('id', f.id).eq('empresa_id', currentEmpresaId);
          if (e3) erros++; else propagados++;
        }
      }
    }
  }

  const total = valores.reduce((s, v) => s + (v || 0), 0);
  const upd = { fatura_num: num, fatura_data: /^\d{4}-\d{2}-\d{2}$/.test(dataF) ? dataF : null, fatura_total: Math.round(total * 100) / 100 };
  if (novoPdf) upd.fatura_pdf_path = novoPdf;
  const { error: eEnv } = await sb.from('envios_oficina').update(upd).eq('id', envio.id).eq('empresa_id', currentEmpresaId);
  if (eEnv) erros++;
  else if (novoPdf && envio.fatura_pdf_path) sb.storage.from('faturas-pdf').remove([envio.fatura_pdf_path]).catch(() => {});
  loading(false);

  if (erros) { showFeedback('fe-feedback', 'Guardado com ' + erros + ' erro(s). Tenta novamente.', true); return; }
  fecharFaturaEnvio();
  showFeedback('oficina-feedback', 'Fatura ' + num + ' associada (' + fmtEur(total) + ')' + (propagados ? ' · custo atualizado em ' + propagados + ' montagem(ns) que já usavam estes pneus' : '') + '.', false, 10000);
  loadStock();
}
