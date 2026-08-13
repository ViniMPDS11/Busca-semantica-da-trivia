import { createContent, extractDocumentText, getFolderTree, getPublishedContents, isSupportedContentFile, semanticSearch } from '../services/content.js';
import { escapeHtml, formatDate } from '../utils/helpers.js';

let contents = [];
let activeFolder = '';

function formatFileSize(bytes = 0) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function previewText(text = '') {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  return normalized ? `${normalized.slice(0, 220)}${normalized.length > 220 ? '…' : ''}` : 'Prévia textual indisponível. O arquivo pode conter imagens/tabelas sem texto extraível.';
}

function contentPreview(item) {
  if (item.previewImageUrl) {
    return `<img class="content-preview" src="${escapeHtml(item.previewImageUrl)}" alt="Prévia de ${escapeHtml(item.title)}" loading="lazy" />`;
  }
  return `<div class="content-icon" aria-hidden="true">${item.fileName.toLowerCase().endsWith('.pdf') ? 'PDF' : 'PPT'}</div>`;
}

function contentCard(item) {
  return `
    <article class="content-card">
      ${contentPreview(item)}
      <div class="content-body">
        <p class="content-path">${escapeHtml(item.folderPath)}</p>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(previewText(item.extractedText))}</p>
        <div class="content-meta">
          <span>${escapeHtml(item.fileName)}</span>
          <span>${formatFileSize(item.fileSize)}</span>
          <span>${formatDate(item.createdAt)}</span>
        </div>
      </div>
      <a class="content-open-btn" href="${escapeHtml(item.downloadUrl)}" target="_blank" rel="noopener noreferrer">Abrir</a>
    </article>`;
}

function folderButton(folder) {
  const selected = folder === activeFolder;
  return `<button class="folder-chip${selected ? ' active' : ''}" type="button" data-folder="${escapeHtml(folder)}">${escapeHtml(folder)}</button>`;
}

export function dashboardPage({ isAdmin = false } = {}) {
  return `
  <section class="dashboard-page library-page">
    <div class="library-hero">
      <div>
        <p class="dashboard-kicker">Biblioteca semântica</p>
        <h1 class="dashboard-title">Conteúdos técnicos Trivia</h1>
        <p class="library-subtitle">Carregue, organize e encontre PDFs/PPTX por caminho, palavras e contexto extraído dos documentos.</p>
      </div>
      ${isAdmin ? '<button id="new-content-btn" class="add-failure-btn noselect" type="button" aria-label="Carregar conteúdo" title="Carregar PDF/PPTX">+</button>' : ''}
    </div>

    <div class="search-row library-search-row">
      <div class="InputContainer" role="search">
        <input id="search-input" class="input" placeholder="Buscar semanticamente nos conteúdos" type="text" />
        <button id="search-btn" class="search-trigger" type="button" aria-label="Buscar">⌕</button>
      </div>
    </div>

    <div class="library-layout">
      <aside class="folder-panel">
        <div class="folder-panel-head">
          <strong>Caminhos</strong>
          <button id="all-folders-btn" class="btn-link" type="button">Todos</button>
        </div>
        <div id="folder-list" class="folder-list"></div>
      </aside>
      <div>
        <div id="library-status" class="muted">Carregando conteúdos...</div>
        <div id="content-list" class="content-list"></div>
      </div>
    </div>
  </section>`;
}

function uploadModal() {
  return `
    <div id="modal-backdrop" class="modal-backdrop">
      <section class="modal upload-modal">
        <h2>Carregar PDF/PPTX</h2>
        <p class="muted">O arquivo e uma prévia visual serão salvos no Firebase Storage; o Firestore guarda apenas metadados e texto para busca. Imagens e tabelas permanecem no arquivo original.</p>
        <form id="content-form" class="failure-form">
          <label>Título<input name="title" maxlength="90" placeholder="Ex: Procedimento de portas" /></label>
          <label>Caminho/Pasta<input name="folderPath" required placeholder="Ex: manutenção/portas/série-h" /></label>
          <label>Arquivo PDF/PPTX<input name="file" type="file" accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" required /></label>
          <p id="extract-status" class="muted">A extração de texto e da prévia visual acontecerá antes do upload.</p>
          <div class="actions">
            <button type="button" id="cancel-content-btn" class="btn-secondary">Cancelar</button>
            <button type="submit" id="save-content-btn">Salvar conteúdo</button>
          </div>
        </form>
      </section>
    </div>`;
}

export async function wireDashboard({ user, isAdmin = false }) {
  const listEl = document.getElementById('content-list');
  const folderListEl = document.getElementById('folder-list');
  const statusEl = document.getElementById('library-status');
  const searchInput = document.getElementById('search-input');

  function renderLibrary() {
    const term = searchInput.value.trim();
    const folderScoped = activeFolder ? contents.filter((item) => item.folderPath === activeFolder) : contents;
    const items = semanticSearch(folderScoped, term);
    const folders = getFolderTree(contents);
    folderListEl.innerHTML = folders.length ? folders.map(folderButton).join('') : '<p class="muted">Nenhum caminho publicado.</p>';
    statusEl.textContent = `${items.length} conteúdo(s) ${activeFolder ? `em ${activeFolder}` : 'publicado(s)'}`;
    listEl.innerHTML = items.length ? items.map(contentCard).join('') : '<p class="muted">Nenhum conteúdo encontrado para esta busca.</p>';
  }

  async function loadContents() {
    statusEl.textContent = 'Carregando conteúdos...';
    try {
      contents = await getPublishedContents();
      renderLibrary();
    } catch (error) {
      console.error(error);
      statusEl.textContent = 'Não foi possível carregar a biblioteca agora.';
    }
  }

  document.getElementById('search-btn').onclick = renderLibrary;
  searchInput.addEventListener('input', renderLibrary);
  document.getElementById('all-folders-btn').onclick = () => { activeFolder = ''; renderLibrary(); };
  folderListEl.addEventListener('click', (event) => {
    const folder = event.target.dataset.folder;
    if (!folder) return;
    activeFolder = folder;
    renderLibrary();
  });

  const newContentBtn = document.getElementById('new-content-btn');
  if (isAdmin && newContentBtn) {
    newContentBtn.onclick = () => {
      document.body.insertAdjacentHTML('beforeend', uploadModal());
      const form = document.getElementById('content-form');
      const status = document.getElementById('extract-status');
      document.getElementById('cancel-content-btn').onclick = () => document.getElementById('modal-backdrop').remove();
      form.onsubmit = async (event) => {
        event.preventDefault();
        const file = form.file.files[0];
        if (!isSupportedContentFile(file)) {
          alert('Selecione um arquivo PDF, PPT ou PPTX.');
          return;
        }
        const saveBtn = document.getElementById('save-content-btn');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Extraindo texto...';
        try {
          status.textContent = 'Extraindo texto e preparando a prévia visual para o Firebase Storage...';
          const extractedText = await extractDocumentText(file);
          saveBtn.textContent = 'Enviando...';
          await createContent({
            title: form.title.value || file.name,
            folderPath: form.folderPath.value,
            file,
            extractedText,
            user,
            isAdmin,
          });
          document.getElementById('modal-backdrop').remove();
          await loadContents();
        } catch (error) {
          console.error(error);
          alert(error.message || 'Não foi possível carregar o conteúdo.');
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar conteúdo';
        }
      };
    };
  }

  await loadContents();
}
