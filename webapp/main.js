import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js';
import { auth } from './services/firebase.js';
import { renderTopbar } from './components/topbar.js';
import { createRouter } from './router/router.js';
import { dashboardPage, wireDashboard } from './pages/dashboard.js';

const CORPORATE_DOMAIN = '@triviatrens.com.br';
const authScreen = document.getElementById('auth-screen');
const appShell = document.getElementById('app-shell');
const topbarHost = document.getElementById('topbar-host');
const viewHost = document.getElementById('view-host');

let router;
let syncTimer;

function isGithubPagesHost() {
  return window.location.hostname.endsWith('github.io');
}

function detectBasePath() {
  if (!isGithubPagesHost()) return '';
  const parts = window.location.pathname.split('/').filter(Boolean);
  return parts.length ? `/${parts[0]}` : '';
}

function showAuth() { authScreen.classList.remove('hidden'); appShell.classList.add('hidden'); }
function showApp() { authScreen.classList.add('hidden'); appShell.classList.remove('hidden'); }

function startSyncClock() {
  let sec = 0;
  clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    sec += 1;
    const el = document.getElementById('sync-status');
    if (el) el.textContent = `Última sincronização há ${sec} segundos`;
  }, 1000);
}

function isTriviaEmail(email = '') {
  return String(email || '').toLowerCase().endsWith(CORPORATE_DOMAIN);
}

function resolveAccessProfile(user, claims = {}) {
  const role = claims.role === 'admin' ? 'admin' : 'user';
  return { role, isAdmin: role === 'admin' };
}

setPersistence(auth, browserLocalPersistence);

onAuthStateChanged(auth, async (user) => {
  if (!user) return showAuth();
  const email = (user.email || '').toLowerCase();
  if (!isTriviaEmail(email)) {
    alert('Use seu e-mail corporativo da Trivia Trens (@triviatrens.com.br).');
    await signOut(auth);
    return showAuth();
  }

  const tokenResult = await user.getIdTokenResult(true);
  const { role, isAdmin } = resolveAccessProfile(user, tokenResult.claims || {});

  showApp();
  topbarHost.innerHTML = renderTopbar({ userName: user.displayName || user.email, role, isAdmin });
  const profileModal = document.getElementById('profile-modal');
  document.getElementById('settings-btn').onclick = () => profileModal.classList.remove('hidden');
  document.getElementById('close-settings-btn').onclick = () => profileModal.classList.add('hidden');
  profileModal.addEventListener('click', (event) => {
    if (event.target === profileModal) profileModal.classList.add('hidden');
  });
  document.getElementById('logout-btn').onclick = () => signOut(auth);
  startSyncClock();

  const basePath = detectBasePath();
  const mode = isGithubPagesHost() ? 'hash' : 'history';
  router = createRouter({
    mount: viewHost,
    basename: basePath,
    mode,
    context: { user, role, isAdmin },
    routes: [
      { path: '/dashboard', component: async (_params, context) => dashboardPage(context), onMounted: (_params, context) => wireDashboard(context) },
    ],
  });

  router.navigate('/dashboard');
});

document.getElementById('email-login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = form.email.value.trim().toLowerCase();
  const password = form.password.value;
  if (!isTriviaEmail(email)) {
    alert('Entre apenas com e-mail @triviatrens.com.br.');
    return;
  }
  const submitBtn = document.getElementById('email-login-btn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Entrando...';
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    alert(`Erro no login: ${error.message}`);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Entrar com e-mail Trivia';
  }
});
