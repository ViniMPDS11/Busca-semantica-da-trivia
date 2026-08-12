#!/usr/bin/env node
import process from 'node:process';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const DEFAULT_ADMIN_EMAIL = 'vinicius.matheus@triviatrens.com.br';
const REQUIRED_DOMAIN = '@triviatrens.com.br';

function parseArgs(argv) {
  return argv.reduce((acc, arg) => {
    const [key, value] = arg.split('=');
    if (key === '--email') acc.email = value;
    if (key === '--role') acc.role = value;
    return acc;
  }, { email: DEFAULT_ADMIN_EMAIL, role: 'admin' });
}

function readServiceAccount() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) {
    throw new Error('Defina FIREBASE_SERVICE_ACCOUNT_JSON com o JSON da service account antes de executar.');
  }
  return JSON.parse(rawJson);
}

const { email, role } = parseArgs(process.argv.slice(2));
const normalizedEmail = String(email || '').trim().toLowerCase();
const normalizedRole = String(role || '').trim().toLowerCase();

if (!normalizedEmail.endsWith(REQUIRED_DOMAIN)) {
  throw new Error(`O e-mail precisa pertencer ao domínio ${REQUIRED_DOMAIN}.`);
}

if (normalizedRole !== 'admin') {
  throw new Error('Este script administrativo só aplica role=admin.');
}

if (!getApps().length) {
  initializeApp({ credential: cert(readServiceAccount()) });
}

const auth = getAuth();
const user = await auth.getUserByEmail(normalizedEmail);
const currentClaims = user.customClaims || {};
await auth.setCustomUserClaims(user.uid, { ...currentClaims, role: normalizedRole });

console.log(`Claim role=${normalizedRole} aplicada ao UID ${user.uid} (${normalizedEmail}).`);
console.log('Peça para o usuário sair e entrar novamente, ou force refresh do ID token no cliente.');
