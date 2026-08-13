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
const MAX_FILE_SIZE = 200 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
const PREVIEW_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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

function getFileExtension(fileName = '') {
  return String(fileName || '').split('.').pop()?.toLowerCase() || '';
}

function getPreviewExtension(contentType = '') {
  if (contentType === 'image/jpeg') return 'jpg';
  if (contentType === 'image/webp') return 'webp';
  return 'png';
}

function getDocumentContentType(file) {
  const extension = getFileExtension(file.name);
  if (file.type) return file.type;
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'ppt') return 'application/vnd.ms-powerpoint';
  if (extension === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return 'application/octet-stream';
}

async function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Não foi possível gerar a prévia visual do arquivo.'));
    }, type, quality);
  });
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

async function extractPdfPreview(file) {
  const pdfjsLib = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/+esm');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const targetWidth = 900;
  const scale = Math.min(2, targetWidth / viewport.width);
  const scaledViewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(scaledViewport.width);
  canvas.height = Math.floor(scaledViewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: scaledViewport }).promise;
  return canvasToBlob(canvas, 'image/png');
}

async function extractPptxPreview(file) {
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const mediaName = Object.keys(zip.files).find((name) => /^ppt\/media\/.+\.(png|jpe?g|webp)$/i.test(name));
  if (!mediaName) return null;
  const blob = await zip.file(mediaName).async('blob');
  return PREVIEW_IMAGE_TYPES.has(blob.type) ? blob : new Blob([blob], { type: mediaName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg' });
}

async function extractPreviewImage(file) {
  const extension = getFileExtension(file.name);
  if (extension === 'pdf' || file.type === 'application/pdf') return extractPdfPreview(file);
  if (extension === 'pptx' || String(file.type || '').includes('presentationml')) return extractPptxPreview(file);
  return null;
}

export function isSupportedContentFile(file) {
  const extension = getFileExtension(file.name);
  return ALLOWED_TYPES.has(file.type) || ['pdf', 'ppt', 'pptx'].includes(extension);
}

export async function extractDocumentText(file) {
  const extension = getFileExtension(file.name);
  if (extension === 'pdf' || file.type === 'application/pdf') return extractPdfText(file);
  if (extension === 'pptx' || String(file.type || '').includes('presentationml')) return extractPptxText(file);
  return '';
}

export async function createContent({ title, folderPath, file, extractedText, user, isAdmin = false }) {
  assertAdmin({ isAdmin });
  if (!file) throw new Error('Selecione um arquivo PDF ou PPTX.');
  if (!isSupportedContentFile(file)) throw new Error('Formato não permitido. Use PDF, PPT ou PPTX.');
  if (file.size > MAX_FILE_SIZE) throw new Error('Arquivo acima do limite de 200 MB.');

  const safeFolderPath = normalizeFolderPath(folderPath || 'geral');
  const safeTitle = String(title || file.name).trim();
  const fileUuid = crypto.randomUUID();
  const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `published/${safeFolderPath}/${fileUuid}-${safeFileName}`;
  const storageRef = ref(storage, storagePath);
  const contentType = getDocumentContentType(file);
  await uploadBytes(storageRef, file, { contentType });
  const downloadUrl = await getDownloadURL(storageRef);
  const previewBlob = await extractPreviewImage(file).catch((error) => {
    console.warn('Não foi possível gerar a prévia visual; o arquivo original será mantido no Storage.', error);
    return null;
  });
  let previewImagePath = '';
  let previewImageUrl = '';
  if (previewBlob) {
    previewImagePath = `published/${safeFolderPath}/previews/${fileUuid}.${getPreviewExtension(previewBlob.type)}`;
    const previewRef = ref(storage, previewImagePath);
    await uploadBytes(previewRef, previewBlob, { contentType: previewBlob.type || 'image/png' });
    previewImageUrl = await getDownloadURL(previewRef);
  }
  const searchableText = String(extractedText || '').slice(0, 180000);

  const payload = {
    title: safeTitle,
    folderPath: safeFolderPath,
    fileName: file.name,
    fileType: contentType,
    fileSize: file.size,
    storagePath,
    downloadUrl,
    previewImagePath,
    previewImageUrl,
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
    previewImageUrl: data.previewImageUrl || '',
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
