// ── STOCK.JS ─────────────────────────────────────────────────────
// stockLinhaSelId, stockDesmontadoSelId declarados em config.js

let linhasFatura  = [];
let stockVista    = 'unificada'; // 'veiculos' | 'reboques' | 'unificada' — ver padrão em compras.js/inicio.js
let stockFaturasVeic     = [];
let stockFaturasReb      = [];
let stockDesmontadosVeic = [];
let stockDesmontadosReb  = [];

// Destinos que implicam trabalho de oficina antes de estarem prontos a montar.
// 'Stock' está sempre pronto por definição (não precisa de confirmação).
const DESTINOS_OFICINA = ['Abrir Piso', 'Remix', 'Rechapar'];
// Destinos sempre feitos por um fornecedor externo: só saem por um envio
// (js/oficina.js) — sem "Pronto" direto, para a fatura do serviço nunca
// ficar por associar. O Abrir Piso pode ser feito na própria oficina
// (Pronto direto) ou fora (envio), conforme a empresa.
const DESTINOS_SO_POR_ENVIO = ['Remix', 'Rechapar'];

// ── CARREGAR STOCK ────────────────────────────────────────────────
// Página partilhada entre veículos e reboques (um fornecedor ou uma
// fatura de stock é o mesmo conceito independentemente do destino) —
// mesmo padrão de "Visão geral" usado em compras.js/inicio.js: busca
// sempre os dois contextos de uma vez, e a vista escolhida só decide
// como combinar o que já está em memória, sem nova busca ao Supabase.

async function loadStock(vistaInicial) {
  if (vistaInicial) stockVista = vistaInicial;
  const sel = document.getElementById('stock-vista');
  if (sel) sel.value = stockVista;

  loading(true);
  if (typeof limparSelOficina === 'function') oficinaSel = new Map();
  const [resFaturasV, resFaturasR, resDV, resDR] = await Promise.all([
    sb.from('stock_faturas').select('*, stock_linhas(*)').eq('contexto', 'veiculos').eq('empresa_id', currentEmpresaId).order('created_at', { ascending: false }),
    sb.from('stock_faturas').select('*, stock_linhas(*)').eq('contexto', 'reboques').eq('empresa_id', currentEmpresaId).order('created_at', { ascending: false }),
    fetchAllRows(() => sb.from('pneus').select('*')
      .in('destino', [...DESTINOS_OFICINA, 'Stock']).not('mes_desmont', 'is', null).eq('remontado', false).eq('empresa_id', currentEmpresaId)
      .order('mes_desmont', { ascending: false })),
    fetchAllRows(() => sb.from('reboques').select('*')
      .in('destino', [...DESTINOS_OFICINA, 'Stock']).not('mes_desmont', 'is', null).eq('remontado', false).eq('empresa_id', currentEmpresaId)
      .order('mes_desmont', { ascending: false })),
    loadEnviosOficina(),
  ]);
  loading(false);

  stockFaturasVeic     = resFaturasV.data || [];
  stockFaturasReb      = resFaturasR.data || [];
  // Carcaças recusadas pelo recauchutador já não estão em armazém.
  stockDesmontadosVeic = (resDV.data || []).filter(r => r.recusado !== true);
  stockDesmontadosReb  = (resDR.data || []).filter(r => r.recusado !== true);

  renderStockVista();
}

function escolherVistaStock(v) {
  stockVista = v;
  renderStockVista();
}

function renderStockVista() {
  const faturas = stockVista === 'veiculos' ? stockFaturasVeic
                : stockVista === 'reboques' ? stockFaturasReb
                : [...stockFaturasVeic, ...stockFaturasReb];

  // Cada pneu/reboque desmontado fica marcado com a tabela a que
  // pertence — necessário na vista unificada, onde a mesma lista
  // junta registos das duas tabelas (ações como "Desfazer" ou anexar
  // PDF têm de saber a qual delas atualizar).
  const desmontados = stockVista === 'veiculos' ? stockDesmontadosVeic.map(r => ({ ...r, _tabela: 'pneus' }))
                     : stockVista === 'reboques' ? stockDesmontadosReb.map(r => ({ ...r, _tabela: 'reboques' }))
                     : [
                         ...stockDesmontadosVeic.map(r => ({ ...r, _tabela: 'pneus' })),
                         ...stockDesmontadosReb.map(r => ({ ...r, _tabela: 'reboques' })),
                       ];

  // KPIs
  const faturasAtivas = faturas.filter(f =>
    f.stock_linhas && f.stock_linhas.some(l => l.quantidade_disp > 0)
  );
  let totalPneus = 0, totalValor = 0;
  faturasAtivas.forEach(f => {
    f.stock_linhas.filter(l => l.quantidade_disp > 0).forEach(l => {
      totalPneus += l.quantidade_disp;
      totalValor += l.quantidade_disp * (l.preco_unitario || 0);
    });
  });

  document.getElementById('sk-faturas').textContent = faturasAtivas.length;
  document.getElementById('sk-pneus').textContent   = totalPneus + desmontados.length;
  document.getElementById('sk-valor').textContent   = totalValor > 0 ? fmtEur(totalValor) : '—';
  const skD = document.getElementById('sk-desmont');
  if (skD) skD.textContent = desmontados.filter(r => !r.pronto).length;

  // Pneus desmontados
  renderStockDesmontados(desmontados);
  if (typeof renderEnviosOficina === 'function') { renderEnviosOficina(); atualizarBarraOficina(); }

  // Faturas — um só bloco "Faturas com stock"; cada fatura é uma linha
  // (fornecedor em destaque, resumo dos pneus em etiquetas, valor em
  // stock) que abre o detalhe por linha da fatura ao clicar.
  const container = document.getElementById('stock-faturas-container');
  if (faturasAtivas.length === 0) {
    container.innerHTML = '<div class="card"><div class="ct">Faturas com stock</div><p class="empty-msg">Sem faturas com stock disponível. Clique em "+ Nova fatura" para registar.</p></div>';
    return;
  }

  let html = '<div class="card fat-bloco"><div class="ct">Faturas com stock <span class="fat-conta">' + faturasAtivas.length + '</span></div><div class="fat-lista">';
  faturasAtivas.forEach(f => {
    const linhasDisp = f.stock_linhas.filter(l => l.quantidade_disp > 0);
    const totalFat   = linhasDisp.reduce((s, l) => s + l.quantidade_disp * (l.preco_unitario || 0), 0);
    const nPneus     = linhasDisp.reduce((s, l) => s + l.quantidade_disp, 0);
    const fId        = f.id;
    // Só mostra a etiqueta de tipo quando os dois podem aparecer juntos.
    // Ícones reais (os mesmos de "Por veículo"/"Por reboque", ver
    // ICON_VEICULO/ICON_REBOQUE), não emojis.
    const ctxBadge = stockVista === 'unificada'
      ? '<span class="fat-ctx">' + (f.contexto === 'reboques' ? ICON_REBOQUE + 'Reboque' : ICON_VEICULO + 'Camião') + '</span>'
      : '';

    const MAX_ETIQUETAS = 3;
    const etiquetas = linhasDisp.slice(0, MAX_ETIQUETAS).map(l =>
      '<span class="fat-chip">' + (escapeHtml(l.marca) || '—') + (l.subtipo ? ' ' + escapeHtml(l.subtipo) : '') + ' <span class="fat-chip-med">' + (escapeHtml(l.medida) || '') + '</span> <b>×' + l.quantidade_disp + '</b></span>'
    ).join('') + (linhasDisp.length > MAX_ETIQUETAS ? '<span class="fat-chip fat-chip-mais">+' + (linhasDisp.length - MAX_ETIQUETAS) + '</span>' : '');

    let linhasHTML = '';
    linhasDisp.forEach(l => {
      const pct = Math.round((l.quantidade_disp / l.quantidade_ini) * 100);
      const cor = pct <= 25 ? '#c93030' : pct <= 50 ? '#c47b0a' : '#15803d';
      linhasHTML += '<tr>'
        + '<td>' + (escapeHtml(l.marca) || '—') + '</td>'
        + '<td>' + (escapeHtml(l.subtipo) || '—') + '</td>'
        + '<td>' + (escapeHtml(l.medida) || '—') + '</td>'
        + '<td>' + tipoBadge(l.tipo) + '</td>'
        + '<td style="text-align:center"><span style="color:' + cor + ';font-weight:500">' + l.quantidade_disp + '</span><span style="color:var(--text3)"> / ' + l.quantidade_ini + '</span></td>'
        + '<td style="text-align:right">' + (l.preco_unitario ? fmtEur(l.preco_unitario) : '—') + '</td>'
        + '<td style="text-align:right">' + (l.preco_unitario ? fmtEur(l.quantidade_disp * l.preco_unitario) : '—') + '</td>'
        + '</tr>';
    });

    html += '<div class="fat-item">'
      + '<details>'
      + '<summary class="fat-resumo">'
      +   '<span class="fat-ico"><svg viewBox="0 0 24 24"><use href="#icon-file"/></svg></span>'
      +   '<span class="fat-id"><span class="fat-forn">' + (escapeHtml(f.fornecedor) || '—') + '</span>'
      +     '<span class="fat-meta">' + escapeHtml(f.num_fatura) + (f.data_fatura ? ' · ' + escapeHtml(f.data_fatura) : '') + ctxBadge + '</span></span>'
      +   '<span class="fat-chips">' + etiquetas + '</span>'
      +   '<span class="fat-valor"><b>' + fmtEur(totalFat) + '</b><span>' + nPneus + (nPneus === 1 ? ' pneu' : ' pneus') + ' em stock</span></span>'
      +   '<span class="fat-chev" aria-hidden="true">›</span>'
      + '</summary>'
      + '<div class="fat-detalhe">'
      +   (f.notas ? '<p class="fat-notas">' + escapeHtml(f.notas) + '</p>' : '')
      +   '<div class="table-wrap"><table>'
      +   '<thead><tr><th>Marca</th><th>Modelo</th><th>Medida</th><th>Tipo</th><th style="text-align:center">Disponível / Total</th><th style="text-align:right">Preço unit.</th><th style="text-align:right">Valor disp.</th></tr></thead>'
      +   '<tbody>' + linhasHTML + '</tbody></table></div>'
      + '</div>'
      + '</details>'
      + '<span class="fat-acoes">'
      +   pdfAnexoBtnHtml('stock_faturas', fId, f.pdf_path, 'loadStock')
      +   '<button class="btn btn-sm btn-icon btn-danger" data-onclick="apagarFatura" ' + argsAttr(fId) + ' title="Apagar fatura"><svg viewBox="0 0 24 24"><use href="#icon-trash"/></svg></button>'
      + '</span>'
      + '</div>';
  });
  html += '</div></div>';

  container.innerHTML = html;
}

// Um cartão por destino (Remix/Rechapar/Abrir Piso/Stock), cada um só
// com os pneus ainda pendentes desse destino — ao marcar "Pronto"
// (fornecedor/custo opcionais, mesmo para Stock, que não implica
// trabalho de oficina mas passa pela mesma confirmação explícita),
// o pneu sai daqui e aparece na secção "Prontos a montar" em baixo.
const DESTINOS_CARTAO = [
  { destino: 'Remix',      icone: '<svg viewBox="0 0 1792 1728" style="width:14px;height:14px;vertical-align:-2px"><use href="#icon-recycle"/></svg>', cls: 'b-remix' },
  { destino: 'Rechapar',   icone: '<svg viewBox="0 0 1792 1728" style="width:14px;height:14px;vertical-align:-2px"><use href="#icon-recycle"/></svg>', cls: 'b-rechapado' },
  { destino: 'Abrir Piso', icone: '<svg viewBox="0 0 256 256" style="width:14px;height:14px;vertical-align:-2px"><use href="#icon-tire"/></svg>', cls: 'b-piso' },
  { destino: 'Stock',      icone: '<svg viewBox="0 0 640 640" style="width:14px;height:14px;vertical-align:-2px"><use href="#icon-warehouse"/></svg>', cls: 'b-novo' },
];

function renderStockDesmontados(pneus) {
  const destinos  = document.getElementById('stock-destinos-container');
  const prontosEl = document.getElementById('stock-prontos-container');
  if (!destinos || !prontosEl) return;

  const pendentes = pneus.filter(r => !r.pronto);
  const prontos   = pneus.filter(r => r.pronto);
  const optsForn = '<option value="">Fornecedor</option>' + (listaFornecedores || []).map(f => '<option value="' + escapeHtml(f.nome) + '">' + escapeHtml(f.nome) + '</option>').join('');

  destinos.innerHTML = DESTINOS_CARTAO.map(d => {
    const doDestino = pendentes.filter(r => r.destino === d.destino);
    const linhas = doDestino.length === 0
      ? '<p class="empty-msg" style="padding:8px 0">Nada pendente.</p>'
      : doDestino.map(r => r.envio_id && typeof linhaNoFornecedorHtml === 'function'
          ? linhaNoFornecedorHtml(r)
          : linhaPendenteStock(r, optsForn, DESTINOS_OFICINA.includes(d.destino))).join('');
    return '<div class="card" style="margin-bottom:0">'
      + '<div class="ct">' + d.icone + ' ' + d.destino + ' <span class="badge ' + d.cls + '" style="margin-left:4px">' + doDestino.length + '</span></div>'
      + linhas
      + '</div>';
  }).join('');

  if (prontos.length === 0) {
    prontosEl.innerHTML = '<p class="empty-msg">Nenhum pneu pronto a montar.</p>';
    return;
  }

  let html = '<div class="table-wrap"><table style="min-width:1200px">';
  html += '<thead><tr><th>Matrícula</th><th>Mês desmont.</th><th>Posição</th><th>Marca</th><th>Medida</th><th>Tipo</th><th>Destino</th><th>Fornecedor / Custo</th><th>Duração</th><th>Ação</th></tr></thead><tbody>';
  prontos.forEach(r => {
    const duracao = r._tabela === 'pneus'
      ? (r.kms_desmont && r.kms_mont ? fmt(r.kms_desmont - r.kms_mont) + ' km' : '—')
      : (r.mes_desmont && r.mes_mont ? mesesEntre(r.mes_mont, r.mes_desmont) + ' meses' : '—');
    const destCls = (DESTINOS_CARTAO.find(d => d.destino === r.destino) || {}).cls || 'b-remix';
    const fornCusto = escapeHtml(r.fornecedor_pronto || '—') + (r.custo_pronto > 0 ? ' · ' + fmtEur(r.custo_pronto) : '');

    html += '<tr>'
      + '<td><strong>' + escapeHtml(r.matricula) + '</strong></td>'
      + '<td>' + (r.mes_desmont || '—') + '</td>'
      + '<td>' + (escapeHtml(r.posicao) || '—') + '</td>'
      + '<td>' + (escapeHtml(r.marca) || '—') + '</td>'
      + '<td>' + (escapeHtml(r.medida) || '—') + '</td>'
      + '<td>' + tipoBadge(r.tipo) + '</td>'
      + '<td><span class="badge ' + destCls + '">' + escapeHtml(r.destino) + '</span></td>'
      + '<td style="font-size:11px;color:var(--text2)">' + fornCusto + '</td>'
      + '<td>' + duracao + '</td>'
      + '<td style="white-space:nowrap">'
      + '<button class="btn btn-sm" data-onclick="marcarProntoDesmontado" ' + argsAttr(r.id, r._tabela, false) + ' style="height:22px;padding:0 6px;font-size:10px">Desfazer</button> '
      + pdfAnexoBtnHtml(r._tabela, r.id, r.pdf_path, 'loadStock', 'width:22px;height:22px;vertical-align:middle')
      + '</td>'
      + '</tr>';
  });
  html += '</tbody></table></div>';
  prontosEl.innerHTML = html;
}

// `selecionavel`: destinos de oficina (Remix/Rechapar/Abrir Piso) têm
// uma caixa para entrar num envio ao fornecedor (js/oficina.js); o
// "Pronto" direto continua para serviços feitos na própria oficina.
function linhaPendenteStock(r, optsForn, selecionavel) {
  const escStr = r.rasto_final != null ? r.rasto_final + ' mm' : '—';
  const chk = selecionavel
    ? '<input type="checkbox" class="oficina-chk" title="Selecionar para enviar ao fornecedor" data-onchange="toggleSelOficina" ' + argsAttr(r._tabela, r.id, '$this') + (typeof oficinaSel !== 'undefined' && oficinaSel.has(r._tabela + ':' + r.id) ? ' checked' : '') + ' style="margin-right:6px;vertical-align:-2px">'
    : '';
  return '<div style="border:0.5px solid var(--border);border-radius:var(--radius);padding:8px 10px;margin-bottom:6px">'
    + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px">'
    + '<div style="font-size:12px;white-space:nowrap">' + chk + '<strong>' + escapeHtml(r.matricula) + '</strong> <span style="color:var(--text3)">· ' + (escapeHtml(r.posicao) || '—') + '</span></div>'
    + '<div style="font-size:11px;color:var(--text2);text-align:right">' + (escapeHtml(r.marca) || '—') + ' ' + escapeHtml(r.medida) + (r.mat_pneu ? ' · ' + escapeHtml(r.mat_pneu) : '') + (r.rasto_final != null ? ' · ' + escStr : '') + (r.mes_desmont ? ' · ' + r.mes_desmont : '') + '</div>'
    + '</div>'
    + (DESTINOS_SO_POR_ENVIO.includes(r.destino)
      ? '<div style="display:flex;gap:6px;align-items:center;justify-content:space-between;font-size:11px;color:var(--text3)">'
        + '<span>A aguardar envio — seleciona e carrega em "Enviar ao fornecedor".</span>'
        + pdfAnexoBtnHtml(r._tabela, r.id, r.pdf_path, 'loadStock', 'width:24px;height:24px')
        + '</div></div>'
      : '')
    + (DESTINOS_SO_POR_ENVIO.includes(r.destino) ? '' : '<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">'
    + '<select id="forn-pronto-' + r.id + '" style="height:24px;font-size:10px;padding:0 2px;border:0.5px solid var(--border2);border-radius:4px;flex:1;min-width:90px">' + optsForn + '</select>'
    + '<input type="number" id="custo-pronto-' + r.id + '" placeholder="€ serviço" min="0" step="0.01" style="width:76px;height:24px;font-size:10px;padding:0 4px;border:0.5px solid var(--border2);border-radius:4px">'
    + '<button class="btn btn-p" data-onclick="marcarProntoDesmontado" ' + argsAttr(r.id, r._tabela, true) + ' style="height:24px;padding:0 8px;font-size:10px;flex-shrink:0"><svg viewBox="0 0 24 24" style="width:11px;height:11px"><use href="#icon-check"/></svg> Pronto</button>'
    + pdfAnexoBtnHtml(r._tabela, r.id, r.pdf_path, 'loadStock', 'width:24px;height:24px')
    + '</div>'
    + '</div>');
}

// O "destino" (processo de oficina) e o "tipo" (estado do pneu) usam
// palavras diferentes para a mesma coisa — ex: destino "Rechapar" (o
// processo) vira tipo "Rechapado" (o que o pneu passou a ser). Usado
// só no momento de montar de stock (abrirSelStock/
// selecionarDesmontadoDeStock) — o registo original em si NUNCA é
// alterado, para "Desfazer" continuar a ser um desfazer completo e
// fiel (sem campos a ficarem num estado inconsistente ao reverter).
const DESTINO_PARA_TIPO = { 'Remix': 'Remix', 'Rechapar': 'Rechapado', 'Abrir Piso': 'Piso Aberto' };

async function marcarProntoDesmontado(id, tabela, pronto) {
  const updates = { pronto };
  if (pronto) {
    const inp = document.getElementById('custo-pronto-' + id);
    const val = inp ? parseFloat(inp.value) : NaN;
    if (Number.isFinite(val) && val >= 0) updates.custo_pronto = val;
    const selForn = document.getElementById('forn-pronto-' + id);
    if (selForn && selForn.value) updates.fornecedor_pronto = selForn.value;
  }
  loading(true);
  const { error } = await sb.from(tabela).update(updates).eq('id', id);
  loading(false);
  if (error) { alert('Erro: ' + error.message); return; }
  loadStock();
}

// ── NOVA FATURA ───────────────────────────────────────────────────

function abrirNovaFatura() {
  linhasFatura = [];
  ['f-num','f-forn','f-data','f-notas'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  // Pré-preenche com a vista actual quando é uma das específicas — em
  // "unificada" não há ambiguidade a resolver por omissão, fica em
  // "Camiões" (1ª opção do select) e o utilizador escolhe explicitamente.
  const contextoEl = document.getElementById('f-contexto');
  if (contextoEl) contextoEl.value = stockVista === 'reboques' ? 'reboques' : 'veiculos';
  const fb = document.getElementById('f-feedback');
  if (fb) fb.classList.add('hidden');
  renderLinhasFatura();
  document.getElementById('painel-fatura').classList.add('open');
}

function fecharPainelFatura() {
  document.getElementById('painel-fatura').classList.remove('open');
}

function adicionarLinhaFatura() {
  linhasFatura.push({ marca: '', subtipo: '', medida: '', tipo: 'Novo', quantidade: '', preco: '' });
  renderLinhasFatura();
}

// Campos de uma linha da fatura (medida, quantidade, preço, tipo,
// modelo) — gravados à medida que se escreve/escolhe.
function atualizarLinhaFatura(i, campo, valor) {
  if (linhasFatura[i]) linhasFatura[i][campo] = valor;
}

function removerLinhaFatura(idx) {
  linhasFatura.splice(idx, 1);
  renderLinhasFatura();
}

function mudarMarcaLinhaFatura(i, valor) {
  linhasFatura[i].marca   = valor;
  linhasFatura[i].subtipo = '';
  popularSelectorSubtipo('f-linha-marca-' + i, 'f-linha-subtipo-' + i);
}

function renderLinhasFatura() {
  const container = document.getElementById('f-linhas');
  if (!container) return;
  if (linhasFatura.length === 0) {
    container.innerHTML = '<p style="font-size:12px;color:var(--text3);text-align:center;padding:8px">Clique em "+ Linha" para adicionar pneus.</p>';
    return;
  }
  const optsMarca = val => '<option value="">— selecionar —</option>' +
    (listaMarcas || []).map(m => '<option value="' + escapeHtml(m.nome) + '"' + (m.nome === val ? ' selected' : '') + '>' + escapeHtml(m.codigo) + ' · ' + escapeHtml(m.nome) + '</option>').join('');

  let html = '';
  linhasFatura.forEach((l, i) => {
    html += '<div style="border:0.5px solid var(--border);border-radius:var(--radius);padding:10px;margin-bottom:8px;background:var(--bg)">'
      + '<div style="display:flex;justify-content:space-between;margin-bottom:8px">'
      + '<span style="font-size:11px;font-weight:500;color:var(--text2)">Linha ' + (i+1) + '</span>'
      + '<button class="btn-close" data-onclick="removerLinhaFatura" ' + argsAttr(i) + '><svg viewBox="0 0 24 24"><use href="#icon-x"/></svg></button>'
      + '</div>'
      + '<div class="g3" style="gap:8px;margin-bottom:8px">'
      + '<div class="frow" style="margin:0"><label>Marca</label><select id="f-linha-marca-' + i + '" data-fancy data-onchange="mudarMarcaLinhaFatura" ' + argsAttr(i, '$value') + '>' + optsMarca(l.marca) + '</select></div>'
      + '<div class="frow" style="margin:0"><label>Modelo</label><select id="f-linha-subtipo-' + i + '" data-fancy data-onchange="atualizarLinhaFatura" ' + argsAttr(i, 'subtipo', '$value') + '><option value="">— nenhum —</option></select></div>'
      + '<div class="frow" style="margin:0"><label>Medida</label><input type="text" value="' + escapeHtml(l.medida) + '" data-oninput="atualizarLinhaFatura" ' + argsAttr(i, 'medida', '$value') + ' placeholder="315/80"></div>'
      + '</div>'
      + '<div class="g3" style="gap:8px">'
      + '<div class="frow" style="margin:0"><label>Tipo</label><select data-fancy data-onchange="atualizarLinhaFatura" ' + argsAttr(i, 'tipo', '$value') + '><option ' + (l.tipo==='Novo'?'selected':'') + '>Novo</option><option ' + (l.tipo==='Remix'?'selected':'') + '>Remix</option><option ' + (l.tipo==='Rechapado'?'selected':'') + '>Rechapado</option><option ' + (l.tipo==='Piso Aberto'?'selected':'') + '>Piso Aberto</option></select></div>'
      + '<div class="frow" style="margin:0"><label>Quantidade *</label><input type="number" value="' + l.quantidade + '" data-oninput="atualizarLinhaFatura" ' + argsAttr(i, 'quantidade', '$value') + ' placeholder="ex: 4" min="1"></div>'
      + '<div class="frow" style="margin:0"><label>Preço unit. (€)</label><input type="number" value="' + l.preco + '" data-oninput="atualizarLinhaFatura" ' + argsAttr(i, 'preco', '$value') + ' placeholder="ex: 320" min="0" step="0.01"></div>'
      + '</div></div>';
  });
  container.innerHTML = html;
  if (window.enhanceFancySelects) window.enhanceFancySelects(container);
  linhasFatura.forEach((l, i) => {
    popularSelectorSubtipo('f-linha-marca-' + i, 'f-linha-subtipo-' + i);
    const selSub = document.getElementById('f-linha-subtipo-' + i);
    if (selSub && l.subtipo) selSub.value = l.subtipo;
  });
}

async function guardarFatura() {
  const contexto = document.getElementById('f-contexto').value;
  const numFat = document.getElementById('f-num').value.trim().toUpperCase();
  const forn   = document.getElementById('f-forn').value;
  const data   = document.getElementById('f-data').value.trim() || null;
  const notas  = document.getElementById('f-notas').value.trim() || null;

  if (!numFat) { showFeedback('f-feedback', 'Nº de fatura é obrigatório.', true); return; }
  if (!forn)   { showFeedback('f-feedback', 'Fornecedor é obrigatório.', true); return; }
  if (linhasFatura.length === 0) { showFeedback('f-feedback', 'Adicione pelo menos um pneu.', true); return; }
  for (let i = 0; i < linhasFatura.length; i++) {
    if (!parseInt(linhasFatura[i].quantidade) || parseInt(linhasFatura[i].quantidade) <= 0) {
      showFeedback('f-feedback', 'Linha ' + (i+1) + ': quantidade inválida.', true); return;
    }
  }

  loading(true);
  const { data: faturaData, error: errF } = await sb
    .from('stock_faturas')
    .insert([{ empresa_id: currentEmpresaId, num_fatura: numFat, fornecedor: forn, data_fatura: data, notas, contexto }])
    .select().single();

  if (errF) { loading(false); showFeedback('f-feedback', 'Erro: ' + errF.message, true); return; }

  const linhasInsert = linhasFatura.map(l => ({
    fatura_id:       faturaData.id,
    marca:           l.marca   || null,
    subtipo:         l.subtipo || null,
    medida:          l.medida  || null,
    tipo:            l.tipo    || 'Novo',
    quantidade_ini:  parseInt(l.quantidade),
    quantidade_disp: parseInt(l.quantidade),
    preco_unitario:  l.preco ? parseFloat(l.preco) : null,
  }));

  const { error: errL } = await sb.from('stock_linhas').insert(linhasInsert);
  loading(false);
  if (errL) { showFeedback('f-feedback', 'Erro nas linhas: ' + errL.message, true); return; }

  showFeedback('f-feedback', 'Fatura guardada com sucesso.');
  linhasFatura = [];
  setTimeout(() => { fecharPainelFatura(); loadStock(); }, 800);
}

async function apagarFatura(id) {
  if (!confirm('Tem a certeza que quer apagar esta fatura e todos os pneus associados?')) return;
  loading(true);
  const { error } = await sb.from('stock_faturas').delete().eq('id', id);
  loading(false);
  if (error) { alert('Erro ao apagar: ' + error.message); return; }
  loadStock();
}

// ── SELECIONAR DE STOCK ──────────────────────────────────────────

async function abrirSelStock() {
  loading(true);

  // Buscar de AMBOS os contextos — pneus circulam entre veículos e reboques
  const [resV, resR, resDV, resDR] = await Promise.all([
    sb.from('stock_faturas').select('*, stock_linhas(*)').eq('contexto','veiculos').eq('empresa_id', currentEmpresaId).order('created_at',{ascending:false}),
    sb.from('stock_faturas').select('*, stock_linhas(*)').eq('contexto','reboques').eq('empresa_id', currentEmpresaId).order('created_at',{ascending:false}),
    sb.from('pneus').select('*').in('destino',[...DESTINOS_OFICINA,'Stock']).not('mes_desmont','is',null).eq('remontado',false).eq('empresa_id', currentEmpresaId),
    sb.from('reboques').select('*').in('destino',[...DESTINOS_OFICINA,'Stock']).not('mes_desmont','is',null).eq('remontado',false).eq('empresa_id', currentEmpresaId),
  ]);

  loading(false);

  // Só entram no seletor os já marcados como prontos (inclui "Stock",
  // que agora também passa pela confirmação explícita no cartão próprio).
  const pronto = r => r.pronto;

  const faturasV    = resV.data  || [];
  const faturasR    = resR.data  || [];
  const desmontadosV = (resDV.data || []).filter(pronto);
  const desmontadosR = (resDR.data || []).filter(pronto);

  const todasFaturas = [...faturasV, ...faturasR];
  const linhasDisp = [];
  todasFaturas.forEach(f => {
    (f.stock_linhas || []).filter(l => l.quantidade_disp > 0).forEach(l => {
      linhasDisp.push({ ...l, num_fatura: f.num_fatura, fornecedor: f.fornecedor, contexto: f.contexto });
    });
  });

  const todosDesmont = [
    ...desmontadosV.map(r => ({ ...r, _tabela: 'pneus' })),
    ...desmontadosR.map(r => ({ ...r, _tabela: 'reboques' }))
  ];

  const lista = document.getElementById('stock-sel-lista');
  let html = '';

  if (linhasDisp.length === 0 && todosDesmont.length === 0) {
    html = '<p class="empty-msg">Sem stock disponível.</p>';
  } else {
    if (linhasDisp.length > 0) {
      html += '<div style="font-size:10px;font-weight:500;color:var(--text3);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px">📄 De faturas</div>';
      linhasDisp.forEach(l => {
        const ctx = l.contexto === 'reboques' ? ' · Reboque' : ' · Veículo';
        const lId = l.id;
        const lPreco = l.preco_unitario || 0;
        html += '<div style="border:0.5px solid var(--border);border-radius:var(--radius);padding:10px;margin-bottom:8px;cursor:pointer" data-onclick="selecionarDeStock" ' + argsAttr(lId, l.marca, l.medida, l.tipo, l.fornecedor, lPreco, l.subtipo) + '>';
        html += '<div style="display:flex;justify-content:space-between;align-items:center">';
        html += '<div><span style="font-weight:500;font-size:13px">' + (escapeHtml(l.marca)||'—') + ' ' + escapeHtml(l.medida) + '</span><span style="margin-left:8px">' + tipoBadge(l.tipo) + '</span></div>';
        html += '<span style="color:var(--amber);font-weight:500">' + (l.preco_unitario ? fmtEur(l.preco_unitario) : '—') + '</span>';
        html += '</div>';
        html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">📄 ' + escapeHtml(l.num_fatura) + ' · ' + escapeHtml(l.fornecedor) + ctx + ' · <span style="color:var(--green);font-weight:500">' + l.quantidade_disp + ' disponíveis</span></div>';
        html += '</div>';
      });
    }

    if (todosDesmont.length > 0) {
      html += '<div style="font-size:10px;font-weight:500;color:var(--text3);text-transform:uppercase;letter-spacing:0.5px;margin:12px 0 8px">🔧 Desmontados em armazém</div>';
      todosDesmont.forEach(r => {
        const origem = r._tabela === 'reboques' ? '🔗 Reboque' : '🚛 Veículo';
        const rId = r.id;
        // O tipo original fica intacto no registo (ver nota em
        // DESTINO_PARA_TIPO) — aqui, só para esta escolha, mostra-se e
        // usa-se o tipo "depois" do processo de oficina, já que é isso
        // que o pneu passa a ser ao ser montado de novo.
        const rTipoNovo = DESTINO_PARA_TIPO[r.destino] || r.tipo || '';
        const rTab = r._tabela;
        const rCustoPronto = r.custo_pronto || 0;
        const rFornPronto = r.fornecedor_pronto || 'PARQUE';
        // Foi para stock sem passar pela oficina: volta a ser montado com o
        // rasto com que saiu (depois de Remix/Rechapar/Abrir Piso, o rasto
        // volta ao valor do tipo).
        const rRastoSaida = (!DESTINO_PARA_TIPO[r.destino] && r.rasto_final != null) ? r.rasto_final : null;
        html += '<div style="border:0.5px solid var(--border);border-radius:var(--radius);padding:10px;margin-bottom:8px;cursor:pointer" data-onclick="selecionarDesmontadoDeStock" ' + argsAttr(rId, r.marca, r.medida, rTipoNovo, r.matricula, rTab, rCustoPronto, rFornPronto, r.mat_pneu || null, rRastoSaida) + '>';
        html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">';
        const rTipoHtml = rTipoNovo !== r.tipo
          ? '<span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap">' + tipoBadge(r.tipo) + '<span style="color:var(--text3)">»</span>' + tipoBadge(rTipoNovo) + '</span>'
          : tipoBadge(r.tipo);
        html += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">'
          + '<span style="font-weight:500;font-size:13px;white-space:nowrap">' + (escapeHtml(r.marca)||'—') + ' ' + escapeHtml(r.medida) + '</span>'
          + rTipoHtml
          + '</div>';
        const rDestCls = (DESTINOS_CARTAO.find(d => d.destino === r.destino) || {}).cls || 'b-remix';
        html += '<span class="badge ' + rDestCls + '" style="flex-shrink:0">' + escapeHtml(r.destino) + '</span>';
        html += '</div>';
        html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">' + origem + ' ' + escapeHtml(r.matricula) + ' · ' + (escapeHtml(r.posicao)||'—') + ' · Desmont.: ' + (r.mes_desmont||'—') + (r.rasto_final!=null?' · '+r.rasto_final+'mm':'') + (r.fornecedor_pronto ? ' · ' + escapeHtml(r.fornecedor_pronto) : '') + (rCustoPronto>0?' · <span style="color:var(--amber);font-weight:500">'+fmtEur(rCustoPronto)+'</span>':'') + '</div>';
        html += '</div>';
      });
    }
  }

  lista.innerHTML = html;
  document.getElementById('painel-stock-sel').style.display = 'flex';
  document.getElementById('stock-overlay').style.display = 'block';
}

// Nota: "Atribuir preço de fatura antiga a pneus já montados" (pesquisa
// alo-*) mudou-se para js/compras.js — não é stock (não mexe em
// armazém), é atribuição de custo a pneus já activos.

function fecharSelStock() {
  document.getElementById('painel-stock-sel').style.display = 'none';
  document.getElementById('stock-overlay').style.display = 'none';
}

function selecionarDeStock(linhaId, marca, medida, tipo, fornecedor, preco, subtipo) {
  const inpRasto = document.getElementById('g-rasto');
  if (inpRasto) inpRasto.value = '';
  document.getElementById('g-marca').value = marca;
  document.getElementById('g-medida').value = medida;
  document.getElementById('g-tipo').value = tipo;
  document.getElementById('g-forn').value = fornecedor;
  document.getElementById('g-custo').value = preco > 0 ? preco : '';
  popularSelectorSubtipo('g-marca', 'g-subtipo');
  if (subtipo) document.getElementById('g-subtipo').value = subtipo;
  stockLinhaSelId      = linhaId;
  stockDesmontadoSelId = null;
  const msg = '✓ Pneu de fatura: ' + marca + ' ' + medida + ' ' + tipo + (preco > 0 ? ' · ' + fmtEur(preco) : '') + ' · ' + fornecedor;
  document.getElementById('g-stock-info').textContent = msg;
  document.getElementById('g-stock-info').classList.remove('hidden');
  fecharSelStock();
}

function selecionarDesmontadoDeStock(id, marca, medida, tipo, matriculaOrigem, tabela, custoPronto, fornecedorPronto, matPneu, rastoSaida) {
  const inpRasto = document.getElementById('g-rasto');
  if (inpRasto) inpRasto.value = rastoSaida != null ? String(rastoSaida).replace('.', ',') : '';
  document.getElementById('g-marca').value = marca;
  document.getElementById('g-medida').value = medida;
  document.getElementById('g-tipo').value = tipo;
  document.getElementById('g-forn').value = fornecedorPronto || 'PARQUE';
  document.getElementById('g-custo').value = custoPronto > 0 ? custoPronto : '';
  popularSelectorSubtipo('g-marca', 'g-subtipo');
  stockLinhaSelId      = null;
  stockDesmontadoSelId = { id, tabela, matPneu: matPneu || null };
  const msg = '✓ Pneu de armazém: ' + marca + ' ' + medida + ' ' + tipo + (custoPronto > 0 ? ' · ' + fmtEur(custoPronto) : '') + (rastoSaida != null ? ' · saiu com ' + rastoSaida + ' mm' : '') + ' · ' + (tabela === 'reboques' ? 'reboque' : 'veículo') + ' ' + matriculaOrigem;
  document.getElementById('g-stock-info').textContent = msg;
  document.getElementById('g-stock-info').classList.remove('hidden');
  fecharSelStock();
}

async function descontarStock(linhaId, qtd) {
  if (!linhaId) return;
  qtd = qtd || 1;
  const { data: linha } = await sb.from('stock_linhas').select('quantidade_disp').eq('id', linhaId).single();
  if (!linha) return;
  await sb.from('stock_linhas').update({ quantidade_disp: Math.max(0, linha.quantidade_disp - qtd) }).eq('id', linhaId);
}
