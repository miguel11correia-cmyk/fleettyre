// ── AUTENTICAÇÃO ──────────────────────────────────────────────────

const EMPRESA_STORAGE_KEY = 'ft_empresa_id';
let empresasDisponiveis = [];

async function login() {
  const email = document.getElementById('l-email').value.trim();
  const pass  = document.getElementById('l-pass').value;
  if (!email || !pass) {
    document.getElementById('l-err').textContent = 'Preencha o email e a password.';
    return;
  }
  loading(true);
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  loading(false);
  if (error) {
    document.getElementById('l-err').textContent = 'Credenciais inválidas.';
    return;
  }
  currentUser = data.user;
  await prosseguirAposAutenticacao();
}

function confirmarSair() {
  document.getElementById('modal-sair').classList.remove('hidden');
}

function fecharConfirmarSair() {
  document.getElementById('modal-sair').classList.add('hidden');
}

async function logout() {
  document.getElementById('modal-sair').classList.add('hidden');
  await sb.auth.signOut();
  currentUser = null;
  currentEmpresaId = null;
  isAdmin = false;
  empresasDisponiveis = [];
  localStorage.removeItem(EMPRESA_STORAGE_KEY);
  document.getElementById('app').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('login-step-empresa').classList.add('hidden');
  document.getElementById('login-step-cred').classList.remove('hidden');
  document.getElementById('l-pass').value = '';
  document.getElementById('l-err').textContent = '';
}

// Depois de autenticar: descobre se é admin e a que empresas tem acesso,
// e mostra sempre o passo de escolha de empresa (confirmação manual) —
// excepto ao voltar de uma integração (ver voltaDeIntegracao() abaixo),
// onde a empresa já tinha sido confirmada antes de sair da app.
async function prosseguirAposAutenticacao() {
  const { data: resAdmin } = await sb.from('admins').select('user_id').eq('user_id', currentUser.id).maybeSingle();
  isAdmin = !!resAdmin;

  empresasDisponiveis = await carregarEmpresasDisponiveis();

  if (empresasDisponiveis.length === 0) {
    document.getElementById('l-err').textContent = 'A conta não está associada a nenhuma empresa. Contacte o administrador.';
    return;
  }

  const guardada = localStorage.getItem(EMPRESA_STORAGE_KEY);
  const valida   = empresasDisponiveis.some(e => e.id === guardada);

  if (valida && voltaDeIntegracao()) {
    currentEmpresaId = guardada;
    await mostrarApp();
    return;
  }

  mostrarSeletorEmpresa(empresasDisponiveis, valida ? guardada : empresasDisponiveis[0].id);
}

// Reload completo a voltar de uma integração (ex: callback OAuth do
// Gmail/Outlook) — a sessão e a empresa já estavam confirmadas antes de
// sair da app, não faz sentido voltar a pedir confirmação manual. A
// telemetria (Cartrack) não passa por aqui porque liga via fetch directo,
// sem reload de página — mas os parâmetros ficam previstos já agora.
function voltaDeIntegracao() {
  const params = new URLSearchParams(location.search);
  return params.has('email_ligado') || params.has('email_erro')
      || params.has('telemetria_ligado') || params.has('telemetria_erro');
}

// Empresas a que o utilizador tem acesso: todas se for admin, ou só a própria.
async function carregarEmpresasDisponiveis() {
  if (isAdmin) {
    const { data } = await sb.from('empresas').select('id, nome').order('nome');
    return data || [];
  }
  const { data } = await sb.from('membros').select('empresa_id, empresas(nome)').eq('user_id', currentUser.id).maybeSingle();
  if (!data) return [];
  return [{ id: data.empresa_id, nome: data.empresas?.nome || '—' }];
}

function mostrarSeletorEmpresa(lista, seleccionada) {
  const sel = document.getElementById('l-empresa');
  sel.innerHTML = lista.map(e => `<option value="${e.id}"${e.id === seleccionada ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('');
  document.getElementById('l-err').textContent = '';
  document.getElementById('login-step-cred').classList.add('hidden');
  document.getElementById('login-step-empresa').classList.remove('hidden');
}

function confirmarEmpresaLogin() {
  currentEmpresaId = document.getElementById('l-empresa').value;
  localStorage.setItem(EMPRESA_STORAGE_KEY, currentEmpresaId);
  mostrarApp();
}

async function mostrarApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  document.getElementById('user-email').textContent = currentUser.email;
  document.getElementById('def-admin-t').classList.toggle('hidden', !isAdmin);
  document.getElementById('def-admin').classList.toggle('hidden', !isAdmin);
  carregarListasFornMarca();
  carregarListaSubtipos();
  // "Início" precisa de listaVeiculos/listaReboquesFrota já carregadas
  // para popular a matrícula do formulário de registo. Usa navInicio(),
  // não loadInicio() directamente — também limpa o estado "Camiões"
  // activo por omissão no HTML estático, senão os dois ficam marcados
  // como activos ao mesmo tempo logo a seguir ao login.
  await Promise.all([carregarListaVeiculos(), carregarListaReboquesFrota()]);
  navInicio();

  // Voltar de "Ligar Outlook/Google" (email-oauth-callback) — abre logo
  // a página de Email em Configuração > Integrações (onde a ligação se
  // gere) com o resultado, e limpa o URL.
  const params = new URLSearchParams(location.search);
  if (params.has('email_ligado') || params.has('email_erro')) {
    navDefinicoes('email');
    setTimeout(() => {
      showFeedback('email-forn-feedback', params.has('email_ligado') ? 'Conta ligada com sucesso.' : 'Erro ao ligar a conta. Tenta novamente.', params.has('email_erro'));
    }, 300);
    history.replaceState(null, '', location.pathname);
  }
}

// ── MUDAR PASSWORD ────────────────────────────────────────────────

// "A minha conta" vive agora em Definições (ver navDefinicoes, nav.js).
function abrirPainelPassword() {
  navDefinicoes('conta');
}

function abrirContaDefinicoes() {
  document.getElementById('pw-email-alvo').textContent = currentUser.email;
  document.getElementById('conta-email').textContent = currentUser.email;
  document.getElementById('pw-feedback').classList.add('hidden');
  esconderConfirmacaoPassword();
  carregarPreferenciaResumo();
}

// Preferência do resumo semanal por email (membros.resumo_semanal —
// migração 035). Se a coluna ainda não existir, ou o utilizador não
// tiver ficha de membro (ex.: admin global), a opção fica escondida.
async function carregarPreferenciaResumo() {
  const bloco = document.getElementById('conta-resumo-bloco');
  const { data, error } = await sb.from('membros').select('resumo_semanal').eq('user_id', currentUser.id).maybeSingle();
  if (error || !data || typeof data.resumo_semanal !== 'boolean') {
    bloco.classList.add('hidden');
    return;
  }
  document.getElementById('conta-resumo-semanal').checked = data.resumo_semanal;
  bloco.classList.remove('hidden');
}

async function alterarResumoSemanal(el) {
  const ativo = el.checked;
  const { error } = await sb.rpc('definir_resumo_semanal', { ativo });
  if (error) {
    el.checked = !ativo;
    showFeedback('conta-feedback', 'Não foi possível guardar: ' + error.message, true);
    return;
  }
  showFeedback('conta-feedback', ativo ? 'Vais receber o resumo todas as segundas-feiras.' : 'Resumo semanal desligado.', false);
}

function fecharPainelPassword() {
  document.getElementById('painel-password')?.classList.remove('open');
}

// Mesma via do "Esqueci-me da password": envia um link de recuperação por
// email em vez de mudar a password logo ali — a pessoa prossegue pelo link.
// "Alterar password" primeiro; só depois se mostra o envio do email.
function mostrarConfirmacaoPassword() {
  document.getElementById('pw-confirmar').classList.remove('hidden');
  document.getElementById('pw-btn-alterar').classList.add('hidden');
}
function esconderConfirmacaoPassword() {
  document.getElementById('pw-confirmar').classList.add('hidden');
  document.getElementById('pw-btn-alterar').classList.remove('hidden');
}

async function enviarEmailMudarPassword() {
  loading(true);
  const { error } = await sb.auth.resetPasswordForEmail(currentUser.email, {
    redirectTo: 'https://fleet-tyre.com/reset-password.html'
  });
  loading(false);

  if (error) {
    showFeedback('pw-feedback', 'Erro: ' + error.message, true);
    return;
  }
  esconderConfirmacaoPassword();
  showFeedback('pw-feedback', 'Email enviado. Verifica a tua caixa de correio para definires a nova password.');
}

// ── ESQUECI-ME DA PASSWORD ───────────────────────────────────────

function mostrarRecuperarPassword() {
  document.getElementById('login-step-cred').classList.add('hidden');
  document.getElementById('login-step-recuperar').classList.remove('hidden');
  document.getElementById('lr-email').value = document.getElementById('l-email').value;
  const err = document.getElementById('l-err');
  err.style.color = '';
  err.textContent = '';
}

function voltarLogin() {
  document.getElementById('login-step-recuperar').classList.add('hidden');
  document.getElementById('login-step-cred').classList.remove('hidden');
  const err = document.getElementById('l-err');
  err.style.color = '';
  err.textContent = '';
}

async function enviarLinkRecuperacao() {
  const email = document.getElementById('lr-email').value.trim();
  const err   = document.getElementById('l-err');
  err.style.color = '';

  if (!email) { err.textContent = 'Preencha o email.'; return; }

  loading(true);
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: 'https://fleet-tyre.com/reset-password.html'
  });
  loading(false);

  if (error) { err.textContent = 'Erro: ' + error.message; return; }
  err.style.color = 'var(--green)';
  err.textContent = 'Se esse email existir, foi enviado um link de recuperação.';
}

// Verificar sessão ao carregar
window.addEventListener('load', async () => {
  const { data } = await sb.auth.getSession();
  if (data.session) {
    currentUser = data.session.user;
    await prosseguirAposAutenticacao();
  }
});
