import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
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


document.getElementById('google-login-btn').addEventListener('click', async () => {
  const googleBtn = document.getElementById('google-login-btn');
  googleBtn.disabled = true;
  googleBtn.textContent = 'Entrando com Google...';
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
    googleBtn.disabled = false;
    googleBtn.innerHTML = '<svg class="google-icon" viewBox="-3 0 262 262" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid" aria-hidden="true"><path d="M255.878 133.451c0-10.734-.871-18.567-2.756-26.69H130.55v48.448h71.947c-1.45 12.04-9.283 30.172-26.69 42.356l-.244 1.622 38.755 30.023 2.685.268c24.659-22.774 38.875-56.282 38.875-96.027" fill="#4285F4"></path><path d="M130.55 261.1c35.248 0 64.839-11.605 86.453-31.622l-41.196-31.913c-11.024 7.688-25.82 13.055-45.257 13.055-34.523 0-63.824-22.773-74.269-54.25l-1.531.13-40.298 31.187-.527 1.465C35.393 231.798 79.49 261.1 130.55 261.1" fill="#34A853"></path><path d="M56.281 156.37c-2.756-8.123-4.351-16.827-4.351-25.82 0-8.994 1.595-17.697 4.206-25.82l-.073-1.73L15.26 71.312l-1.335.635C5.077 89.644 0 109.517 0 130.55s5.077 40.905 13.925 58.602l42.356-32.782" fill="#FBBC05"></path><path d="M130.55 50.479c24.514 0 41.05 10.589 50.479 19.438l36.844-35.974C195.245 12.91 165.798 0 130.55 0 79.49 0 35.393 29.301 13.925 71.947l42.211 32.783c10.59-31.477 39.891-54.251 74.414-54.251" fill="#EB4335"></path></svg>Continuar com Google';
  }
});
