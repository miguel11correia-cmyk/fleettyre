// Página de definir nova password (reset-password.html). Em ficheiro
// próprio (não <script> inline) para a CSP não precisar de 'unsafe-inline'.

const SUPABASE_URL = window.__SUPABASE_URL__;
const SUPABASE_KEY = window.__SUPABASE_KEY__;
// Chave de storage própria + sem persistir em localStorage: esta página é
// descartável (uma acção e pronto), por isso a sessão do link de
// recuperação/convite fica só na memória desta aba. Sem isto, ela partilha
// o storage com a app principal — e o signOut() no fim desta página (ver
// guardarNovaPassword) propagava-se via localStorage/BroadcastChannel e
// desligava também um separador da app que já estivesse aberto e autenticado.
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storageKey: 'ft-reset-password',
    persistSession: false,
    autoRefreshToken: false,
  },
});

const erroEl = document.getElementById('rp-erro');
let sessaoPronta = false;

// O link de recuperação dispara este evento assim que o Supabase valida o
// token do URL e cria uma sessão temporária — só a partir daqui é seguro
// chamar updateUser(). Um link já expirado/usado nunca dispara isto.
sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') sessaoPronta = true;
});

// Links expirados ou já usados voltam com "#error=...&error_description=..."
// em vez de um token válido — avisa logo, sem esperar pelo submit.
(function verificarErroNoLink() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (params.get('error')) {
    erroEl.textContent = 'Este link expirou ou já foi utilizado. Pede um novo link de recuperação na app.';
    document.getElementById('rp-btn').disabled = true;
  }
})();

async function guardarNovaPassword() {
  erroEl.textContent = '';

  if (!sessaoPronta) {
    erroEl.textContent = 'Link inválido ou expirado. Pede um novo link de recuperação na app.';
    return;
  }

  const nova      = document.getElementById('rp-nova').value;
  const confirmar = document.getElementById('rp-confirmar').value;

  if (!nova || nova.length < 6) { erroEl.textContent = 'A password tem de ter pelo menos 6 caracteres.'; return; }
  if (nova !== confirmar) { erroEl.textContent = 'As passwords não coincidem.'; return; }

  document.getElementById('rp-btn').disabled = true;
  const { error } = await sb.auth.updateUser({ password: nova });

  if (error) {
    erroEl.textContent = 'Erro: ' + error.message;
    document.getElementById('rp-btn').disabled = false;
    return;
  }

  // Esta sessão só serviu para confirmar o link — não faz sentido deixá-la
  // activa numa aba que a pessoa vai fechar a seguir.
  await sb.auth.signOut();
  document.getElementById('rp-form').classList.add('hidden');
  document.getElementById('rp-sucesso').classList.remove('hidden');
}

document.getElementById('rp-btn').addEventListener('click', guardarNovaPassword);
