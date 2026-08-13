import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js';
import { auth, provider } from './services/firebase.js';
import { renderTopbar } from './components/topbar.js';
import { createRouter } from './router/router.js';
import { dashboardPage, wireDashboard } from './pages/dashboard.js';

const CORPORATE_DOMAIN = '@triviatrens.com.br';
const ADMIN_EMAIL = 'vinicius.matheus@triviatrens.com.br';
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
  const email = String(user.email || '').toLowerCase();
  const isAdmin = claims.role === 'admin' || email === ADMIN_EMAIL;
  return { role: isAdmin ? 'admin' : 'user', isAdmin };
}

await setPersistence(auth, browserLocalPersistence);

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

const googleLoginBtn = document.getElementById('google-login-btn');
const googleLoginButtonHtml = googleLoginBtn.innerHTML;

googleLoginBtn.addEventListener('click', async () => {
  googleLoginBtn.disabled = true;
  googleLoginBtn.textContent = 'Entrando com Google...';
  try {
    const credential = await signInWithPopup(auth, provider);
    const email = credential.user.email || '';
    if (!isTriviaEmail(email)) {
      alert('Use seu e-mail corporativo da Trivia Trens (@triviatrens.com.br).');
      await signOut(auth);
    }
  } catch (error) {
    alert(`Erro no login com Google: ${error.message}`);
  } finally {
    googleLoginBtn.disabled = false;
    googleLoginBtn.innerHTML = googleLoginButtonHtml;
  }
});
