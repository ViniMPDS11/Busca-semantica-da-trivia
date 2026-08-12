import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js';
import {
  getDownloadURL,
  ref,
  uploadBytes,
} from 'https://www.gstatic.com/firebasejs/12.13.0/firebase-storage.js';
import { db, storage } from './firebase.js';
import { toKeywords } from '../utils/helpers.js';

const CONTENT_COLLECTION = 'contents';
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

function assertAdmin({ isAdmin } = {}) {
  if (!isAdmin) throw new Error('Ação restrita a administradores');
}

function normalizeFolderPath(path = '') {
  return String(path || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');
}

function normalizeText(value = '') {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function createSearchVector(text = '') {
  const tokens = normalizeText(text).match(/[a-z0-9]{3,}/g) || [];
  return [...new Set(tokens)].slice(0, 450);
}

async function extractPdfText(file) {
  const pdfjsLib = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/+esm');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    // eslint-disable-next-line no-await-in-loop
    const page = await pdf.getPage(pageNumber);
    // eslint-disable-next-line no-await-in-loop
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).join(' '));
  }
  return pages.join('\n');
}

async function extractPptxText(file) {
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1] || 0) - Number(b.match(/slide(\d+)/)?.[1] || 0));
  const parser = new DOMParser();
  const slides = [];
  for (const name of slideFiles) {
    // eslint-disable-next-line no-await-in-loop
    const xml = await zip.file(name).async('text');
    const docXml = parser.parseFromString(xml, 'application/xml');
    slides.push([...docXml.getElementsByTagName('a:t')].map((node) => node.textContent).join(' '));
  }
  return slides.join('\n');
}

export function isSupportedContentFile(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return ALLOWED_TYPES.has(file.type) || ['pdf', 'ppt', 'pptx'].includes(extension);
}

export async function extractDocumentText(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'pdf' || file.type === 'application/pdf') return extractPdfText(file);
  if (extension === 'pptx' || file.type.includes('presentationml')) return extractPptxText(file);
  return '';
}

export async function createContent({ title, folderPath, file, extractedText, user, isAdmin = false }) {
  assertAdmin({ isAdmin });
  if (!file) throw new Error('Selecione um arquivo PDF ou PPTX.');
  if (!isSupportedContentFile(file)) throw new Error('Formato não permitido. Use PDF, PPT ou PPTX.');
  if (file.size > MAX_FILE_SIZE) throw new Error('Arquivo acima do limite de 50 MB.');

  const safeFolderPath = normalizeFolderPath(folderPath || 'geral');
  const safeTitle = String(title || file.name).trim();
  const storagePath = `published/${safeFolderPath}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file, { contentType: file.type || 'application/octet-stream' });
  const downloadUrl = await getDownloadURL(storageRef);
  const searchableText = String(extractedText || '').slice(0, 180000);

  const payload = {
    title: safeTitle,
    folderPath: safeFolderPath,
    fileName: file.name,
    fileType: file.type || file.name.split('.').pop()?.toLowerCase() || 'arquivo',
    fileSize: file.size,
    storagePath,
    downloadUrl,
    extractedText: searchableText,
    searchKeywords: toKeywords({ title: safeTitle, trainId: safeFolderPath, type: file.name, description: searchableText, solution: '' }),
    semanticTokens: createSearchVector(`${safeTitle} ${safeFolderPath} ${file.name} ${searchableText}`),
    authorName: user.displayName || user.email || 'Admin',
    authorUid: user.uid,
    createdAt: serverTimestamp(),
    published: true,
  };

  const refDoc = await addDoc(collection(db, CONTENT_COLLECTION), payload);
  return refDoc.id;
}

function mapContentDoc(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    title: data.title || data.fileName || 'Sem título',
    folderPath: data.folderPath || 'geral',
    fileName: data.fileName || '',
    fileType: data.fileType || '',
    fileSize: data.fileSize || 0,
    downloadUrl: data.downloadUrl || '',
    extractedText: data.extractedText || '',
    semanticTokens: data.semanticTokens || [],
    createdAt: data.createdAt?.toDate?.() || null,
  };
}

export async function getPublishedContents() {
  const snap = await getDocs(query(collection(db, CONTENT_COLLECTION), where('published', '==', true), orderBy('createdAt', 'desc')));
  return snap.docs.map(mapContentDoc);
}

export function getFolderTree(contents = []) {
  return [...new Set(contents.map((item) => item.folderPath || 'geral'))].sort();
}

export function semanticSearch(contents = [], term = '') {
  const queryTokens = createSearchVector(term);
  if (!queryTokens.length) return contents;
  return contents
    .map((item) => {
      const haystack = normalizeText(`${item.title} ${item.folderPath} ${item.fileName} ${item.extractedText}`);
      const semanticTokens = new Set(item.semanticTokens || []);
      const score = queryTokens.reduce((total, token) => {
        if (semanticTokens.has(token)) return total + 3;
        if (haystack.includes(token)) return total + 1;
        return total;
      }, 0);
      return { item, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
