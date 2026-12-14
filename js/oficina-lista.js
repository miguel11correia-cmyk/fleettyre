// ── OFICINA (Stock): pneus desmontados por etapa ─────────────────────
// Uma só área com três separadores — Por tratar · No fornecedor · Prontos
// a montar — em vez de um cartão grande por pneu dividido por destino.
// Pensado para armazéns com muitos pneus: linhas compactas, filtros
// (pesquisa, destino, marca, medida), grupos "destino · marca · medida"
// que selecionam de uma vez os pneus a enviar, seleção em bloco e uma
// barra fixa com "Enviar ao fornecedor". As regras não mudam: Remix e
// Rechapar só saem por envio (js/oficina.js); Abrir Piso e Stock podem
// ser marcados "Pronto" diretamente (marcarProntoDesmontado, js/stock.js).

let ofiPneus = [];                       // desmontados da vista atual (com _tabela)
let ofiTab = 'tratar';                   // 'tratar' | 'fornecedor' | 'prontos'
let ofiFiltro = { q: '', destino: '', marca: '', medida: '' };
let ofiLimite = 50;                      // linhas visíveis antes de "Mostrar mais"
let ofiProntoAberto = null;              // 'tabela:id' com o formulário "Pronto" aberto
const OFI_PASSO = 50;

// ── LÓGICA PURA (tests/oficina-lista.test.js) ───────────────────────

// Etapa em que o pneu está.
function etapaOficina(p) {
  if (p.pronto) return 'prontos';
  if (p.envio_id) return 'fornecedor';
  return 'tratar';
}

function contarEtapasOficina(pneus) {
  const c = { tratar: 0, fornecedor: 0, prontos: 0 };
  pneus.forEach(p => { c[etapaOficina(p)]++; });
  return c;
}

function normTextoOficina(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Filtros: pesquisa livre (matrícula, nº do pneu, marca, medida, posição)
// e listas exatas de destino/marca/medida. Valores vazios não filtram.
function filtrarOficina(pneus, f) {
  const q = normTextoOficina(f.q).trim();
  return pneus.filter(p => {
    if (f.destino && p.destino !== f.destino) return false;
    if (f.marca && (p.marca || '') !== f.marca) return false;
    if (f.medida && (p.medida || '') !== f.medida) return false;
    if (q) {
      const alvo = normTextoOficina([p.matricula, p.mat_pneu, p.marca, p.medida, p.posicao].join(' '));
      if (!q.split(/\s+/).every(t => alvo.includes(t))) return false;
    }
    return true;
  });
}

// Grupos "destino · marca · medida" dos pneus que podem ir num envio,
// do maior para o menor — atalho para preparar um envio de uma vez
// (ex.: "Remix · MICHELIN 315/70 · 4").
function gruposEnvioOficina(pneus) {
  const mapa = new Map();
  pneus.filter(p => typeof DESTINOS_OFICINA === 'undefined' || DESTINOS_OFICINA.includes(p.destino)).forEach(p => {
    const chave = [p.destino, p.marca || '—', p.medida || '—'].join('|');
    if (!mapa.has(chave)) mapa.set(chave, { chave, destino: p.destino, marca: p.marca || '—', medida: p.medida || '—', pneus: [] });
    mapa.get(chave).pneus.push(p);
  });
  return [...mapa.values()].sort((a, b) => b.pneus.length - a.pneus.length || a.chave.localeCompare(b.chave));
}

// Valores distintos de um campo, ordenados — para as listas dos filtros.
function opcoesOficina(pneus, campo) {
  return [...new Set(pneus.map(p => p[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

// ── DESENHO ─────────────────────────────────────────────────────────

// Chamado por renderStockDesmontados (js/stock.js) sempre que os dados mudam.
function renderOficina(pneus) {
  ofiPneus = pneus;
  // Pneus que já não estão na lista não podem continuar selecionados.
  if (typeof oficinaSel !== 'undefined') {
    const existentes = new Set(pneus.filter(p => etapaOficina(p) === 'tratar').map(p => chaveOficina(p._tabela, p.id)));
    [...oficinaSel.keys()].forEach(k => { if (!existentes.has(k)) oficinaSel.delete(k); });
  }
  const c = contarEtapasOficina(pneus);
  ['tratar', 'fornecedor', 'prontos'].forEach(t => {
    const el = document.getElementById('ofi-n-' + t);
    if (el) el.textContent = c[t];
  });
  atualizarTabsOficina();
  preencherFiltrosOficina();
  renderListaOficina();
}

function escolherTabOficina(tab) {
  ofiTab = tab;
  ofiLimite = OFI_PASSO;
  ofiProntoAberto = null;
  atualizarTabsOficina();
  preencherFiltrosOficina();
  renderListaOficina();
}

function atualizarTabsOficina() {
  ['tratar', 'fornecedor', 'prontos'].forEach(t => {
    const b = document.getElementById('ofi-tab-' + t);
    if (b) { b.classList.toggle('active', t === ofiTab); b.setAttribute('aria-selected', t === ofiTab ? 'true' : 'false'); }
  });
}

function pneusDaTabOficina() {
  return ofiPneus.filter(p => etapaOficina(p) === ofiTab);
}

// As listas dos filtros mostram só os valores da etapa aberta; uma
// escolha que deixou de existir volta a "Todos".
function preencherFiltrosOficina() {
  const base = pneusDaTabOficina();
  [['destino', 'Todos os destinos'], ['marca', 'Todas as marcas'], ['medida', 'Todas as medidas']].forEach(([campo, rotulo]) => {
    const sel = document.getElementById('ofi-f-' + campo);
    if (!sel) return;
    const opcoes = opcoesOficina(base, campo);
    if (ofiFiltro[campo] && !opcoes.includes(ofiFiltro[campo])) ofiFiltro[campo] = '';
    sel.innerHTML = '<option value="">' + rotulo + '</option>'
      + opcoes.map(v => '<option value="' + escapeHtml(v) + '"' + (v === ofiFiltro[campo] ? ' selected' : '') + '>' + escapeHtml(v) + '</option>').join('');
  });
  const q = document.getElementById('ofi-f-q');
  if (q && q.value !== ofiFiltro.q) q.value = ofiFiltro.q;
}

function filtrarOficinaCampo(campo, valor) {
  ofiFiltro[campo] = valor || '';
  ofiLimite = OFI_PASSO;
  renderListaOficina();
}

function limparFiltrosOficina() {
  ofiFiltro = { q: '', destino: '', marca: '', medida: '' };
  ofiLimite = OFI_PASSO;
  preencherFiltrosOficina();
  renderListaOficina();
}

function mostrarMaisOficina() {
  ofiLimite += OFI_PASSO;
  renderListaOficina();
}

function renderListaOficina() {
  const lista = document.getElementById('ofi-lista');
  const gruposEl = document.getElementById('ofi-grupos');
  if (!lista) return;
  const base = pneusDaTabOficina();
  const filtrados = filtrarOficina(base, ofiFiltro);
  const temFiltro = !!(ofiFiltro.q || ofiFiltro.destino || ofiFiltro.marca || ofiFiltro.medida);
  const limpar = document.getElementById('ofi-f-limpar');
  if (limpar) limpar.classList.toggle('hidden', !temFiltro);

  // Grupos só fazem sentido para preparar envios.
  if (gruposEl) {
    const grupos = ofiTab === 'tratar' ? gruposEnvioOficina(filtrados).filter(g => g.pneus.length > 1).slice(0, 8) : [];
    gruposEl.innerHTML = grupos.length
      ? '<span class="ofi-grupos-t">Selecionar de uma vez:</span>' + grupos.map(g =>
          '<button type="button" class="ofi-grupo" data-onclick="selecionarGrupoOficina" ' + argsAttr(g.chave) + '>'
          + escapeHtml(g.destino) + ' · ' + escapeHtml(g.marca) + ' ' + escapeHtml(g.medida) + ' <b>' + g.pneus.length + '</b></button>').join('')
      : '';
    gruposEl.classList.toggle('hidden', grupos.length === 0);
  }

  if (base.length === 0) {
    const vazio = { tratar: 'Nenhum pneu à espera de oficina.', fornecedor: 'Nenhum pneu no fornecedor.', prontos: 'Nenhum pneu pronto a montar.' }[ofiTab];
    lista.innerHTML = '<p class="empty-msg">' + vazio + '</p>';
    atualizarBarraOficina();
    return;
  }
  if (filtrados.length === 0) {
    lista.innerHTML = '<p class="empty-msg">Nenhum pneu com estes filtros.</p>';
    atualizarBarraOficina();
    return;
  }

  let html;
  if (ofiTab === 'fornecedor') html = htmlNoFornecedorOficina(filtrados);
  else {
    const visiveis = filtrados.slice(0, ofiLimite);
    html = htmlCabecalhoOficina(filtrados) + visiveis.map(p => ofiTab === 'tratar' ? linhaTratarOficina(p) : linhaProntoOficina(p)).join('');
    if (filtrados.length > visiveis.length) {
      html += '<button type="button" class="btn ofi-mais" data-onclick="mostrarMaisOficina">Mostrar mais (' + (filtrados.length - visiveis.length) + ')</button>';
    }
  }
  lista.innerHTML = html;
  atualizarBarraOficina();
}

function htmlCabecalhoOficina(filtrados) {
  let chk = '<span></span>';
  if (ofiTab === 'tratar') {
    const sel = filtrados.filter(p => DESTINOS_OFICINA.includes(p.destino));
    const todos = sel.length > 0 && sel.every(p => oficinaSel.has(chaveOficina(p._tabela, p.id)));
    chk = sel.length
      ? '<input type="checkbox" class="ofi-chk" title="Selecionar todos os que estão à vista" data-onchange="selecionarTodosOficina" data-args=\'["$this"]\'' + (todos ? ' checked' : '') + '>'
      : '<span></span>';
  }
  const ultima = ofiTab === 'prontos' ? 'Fornecedor / custo' : 'Desmont.';
  return '<div class="ofi-linha ofi-cab-linha' + (ofiTab === 'prontos' ? ' ofi-prontos' : '') + '">' + chk
    + '<span>Veículo</span><span>Pneu</span><span>Rasto</span><span>' + ultima + '</span><span>Destino</span><span></span></div>';
}

function celulasPneuOficina(p) {
  return '<span class="ofi-veic"><b>' + escapeHtml(p.matricula) + '</b><small>' + (escapeHtml(p.posicao) || '—') + '</small></span>'
    + '<span class="ofi-pneu">' + (escapeHtml(p.marca) || '—') + ' ' + escapeHtml(p.medida || '') + (p.mat_pneu ? '<small>' + escapeHtml(p.mat_pneu) + '</small>' : '') + '</span>'
    + '<span class="ofi-rasto">' + (p.rasto_final != null ? p.rasto_final + ' mm' : '—') + '</span>';
}

function badgeDestinoOficina(p) {
  const cls = { Remix: 'b-remix', Rechapar: 'b-rechapado', 'Abrir Piso': 'b-piso', Stock: 'b-novo' }[p.destino] || 'b-remix';
  return '<span class="ofi-dest"><span class="badge ' + cls + '">' + escapeHtml(p.destino) + '</span></span>';
}

// Por tratar: caixa para envio (Remix/Rechapar/Abrir Piso) e "Pronto"
// direto onde é permitido (Abrir Piso feito na oficina, Stock).
function linhaTratarOficina(p) {
  const k = chaveOficina(p._tabela, p.id);
  const podeEnviar = DESTINOS_OFICINA.includes(p.destino);
  const podePronto = !DESTINOS_SO_POR_ENVIO.includes(p.destino);
  const chk = podeEnviar
    ? '<input type="checkbox" class="ofi-chk oficina-chk" title="Selecionar para enviar ao fornecedor" data-onchange="toggleSelOficina" ' + argsAttr(p._tabela, p.id, '$this') + (oficinaSel.has(k) ? ' checked' : '') + '>'
    : '<span></span>';
  const acoes = '<span class="ofi-acoes">'
    + (podePronto ? '<button class="btn btn-sm" data-onclick="abrirProntoOficina" ' + argsAttr(k) + '><svg viewBox="0 0 24 24"><use href="#icon-check"/></svg> Pronto</button>' : '')
    + pdfAnexoBtnHtml(p._tabela, p.id, p.pdf_path, 'loadStock', 'width:28px;height:28px')
    + '</span>';
  let html = '<div class="ofi-linha' + (oficinaSel.has(k) ? ' sel' : '') + '">' + chk + celulasPneuOficina(p)
    + '<span class="ofi-data">' + (p.mes_desmont || '—') + '</span>' + badgeDestinoOficina(p) + acoes + '</div>';
  if (ofiProntoAberto === k) html += formProntoOficina(p);
  return html;
}

// Formulário "Pronto" por baixo da linha (fornecedor + valor do serviço),
// reaproveitando os ids que marcarProntoDesmontado lê.
function formProntoOficina(p) {
  const opts = '<option value="">Fornecedor (opcional)</option>' + (listaFornecedores || []).map(f => '<option value="' + escapeHtml(f.nome) + '">' + escapeHtml(f.nome) + '</option>').join('');
  return '<div class="ofi-form-pronto">'
    + '<select id="forn-pronto-' + p.id + '">' + opts + '</select>'
    + '<input type="number" id="custo-pronto-' + p.id + '" placeholder="€ do serviço" min="0" step="0.01">'
    + '<button class="btn btn-p btn-sm" data-onclick="marcarProntoDesmontado" ' + argsAttr(p.id, p._tabela, true) + '>Confirmar pronto</button>'
    + '<button class="btn btn-sm" data-onclick="abrirProntoOficina" ' + argsAttr(chaveOficina(p._tabela, p.id)) + '>Cancelar</button>'
    + '</div>';
}

function abrirProntoOficina(k) {
  ofiProntoAberto = ofiProntoAberto === k ? null : k;
  renderListaOficina();
}

function linhaProntoOficina(p) {
  const forn = escapeHtml(p.fornecedor_pronto || '—') + (p.custo_pronto > 0 ? ' · ' + fmtEur(p.custo_pronto) : '');
  return '<div class="ofi-linha ofi-prontos"><span></span>' + celulasPneuOficina(p)
    + '<span class="ofi-data">' + forn + '</span>' + badgeDestinoOficina(p)
    + '<span class="ofi-acoes"><button class="btn btn-sm" data-onclick="marcarProntoDesmontado" ' + argsAttr(p.id, p._tabela, false) + ' title="Voltar a pôr por tratar">Desfazer</button>'
    + pdfAnexoBtnHtml(p._tabela, p.id, p.pdf_path, 'loadStock', 'width:28px;height:28px') + '</span></div>';
}

// No fornecedor: agrupado por envio, com "Recebidos todos" por envio.
function htmlNoFornecedorOficina(filtrados) {
  const porEnvio = new Map();
  filtrados.forEach(p => {
    if (!porEnvio.has(p.envio_id)) porEnvio.set(p.envio_id, []);
    porEnvio.get(p.envio_id).push(p);
  });
  const hoje = hojeISO();
  return [...porEnvio.entries()].map(([envioId, pneus]) => {
    const e = envioPorId(envioId);
    const dias = e ? diasDesde(e.data_envio, hoje) : null;
    const cab = '<div class="ofi-envio-cab">'
      + '<div><b>' + escapeHtml(e ? e.fornecedor : 'Envio') + '</b>'
      + '<small>' + (e ? 'enviado a ' + fmtDataCurta(e.data_envio) + ' · há ' + dias + ' dia' + (dias === 1 ? '' : 's') + (e.guia ? ' · guia ' + escapeHtml(e.guia) : '') : '') + ' · ' + pneus.length + (pneus.length === 1 ? ' pneu' : ' pneus') + '</small></div>'
      + '<button class="btn btn-p btn-sm" data-onclick="receberEnvioTodosOficina" ' + argsAttr(envioId) + '><svg viewBox="0 0 24 24"><use href="#icon-check"/></svg> Recebidos todos</button>'
      + '</div>';
    const linhas = pneus.map(p => '<div class="ofi-linha ofi-forn"><span></span>' + celulasPneuOficina(p) + badgeDestinoOficina(p)
      + '<span class="ofi-acoes">'
      + '<button class="btn btn-sm" data-onclick="receberPneuOficina" ' + argsAttr(p._tabela, p.id) + '>Recebido</button>'
      + '<button class="btn btn-sm" data-onclick="recusarPneuOficina" ' + argsAttr(p._tabela, p.id) + '>Recusado</button>'
      + '<button class="btn btn-sm btn-icon" data-onclick="retirarDoEnvioOficina" ' + argsAttr(p._tabela, p.id) + ' title="Retirar do envio"><svg viewBox="0 0 24 24"><use href="#icon-x"/></svg></button>'
      + '</span></div>').join('');
    return '<div class="ofi-envio">' + cab + linhas + '</div>';
  }).join('');
}

// ── SELEÇÃO ─────────────────────────────────────────────────────────

function selecionarTodosOficina(el) {
  const alvo = filtrarOficina(pneusDaTabOficina(), ofiFiltro).filter(p => DESTINOS_OFICINA.includes(p.destino));
  alvo.forEach(p => {
    const k = chaveOficina(p._tabela, p.id);
    if (el.checked) oficinaSel.set(k, p); else oficinaSel.delete(k);
  });
  renderListaOficina();
}

function selecionarGrupoOficina(chave) {
  const g = gruposEnvioOficina(filtrarOficina(pneusDaTabOficina(), ofiFiltro)).find(x => x.chave === chave);
  if (!g) return;
  g.pneus.forEach(p => oficinaSel.set(chaveOficina(p._tabela, p.id), p));
  renderListaOficina();
}

async function receberEnvioTodosOficina(envioId) {
  const pneus = ofiPneus.filter(p => p.envio_id === envioId && !p.pronto);
  if (pneus.length === 0) return;
  if (!confirm('Marcar os ' + pneus.length + ' pneus deste envio como recebidos (prontos a montar)? Os que vieram recusados marca-os um a um antes.')) return;
  const envio = envioPorId(envioId);
  const updates = { pronto: true };
  if (envio) updates.fornecedor_pronto = envio.fornecedor;
  loading(true);
  let erros = 0;
  for (const tabela of ['pneus', 'reboques']) {
    const ids = pneus.filter(p => p._tabela === tabela).map(p => p.id);
    if (!ids.length) continue;
    const { error } = await sb.from(tabela).update(updates).in('id', ids).eq('empresa_id', currentEmpresaId);
    if (error) erros++;
  }
  loading(false);
  if (erros) { alert('Houve um erro ao marcar alguns pneus. Tenta novamente.'); }
  loadStock();
}
