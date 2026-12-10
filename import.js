// Модуль импорта заметок из файлов (Markdown, TXT, HTML, JSON, CSV, ZIP)

(function () {
  const modal = document.getElementById('import-modal');
  if (!modal) return;

  const openBtn = document.getElementById('sidebar-import-btn');
  const closeBtn = document.getElementById('import-modal-close');
  const cancelBtn = document.getElementById('import-cancel-btn');
  const dropzone = document.getElementById('import-dropzone');
  const fileInput = document.getElementById('import-file-input');
  const pickBtn = document.getElementById('import-pick-btn');

  const parsedSection = document.getElementById('import-parsed-section');
  const selectAllBtn = document.getElementById('import-select-all-btn');
  const deselectAllBtn = document.getElementById('import-deselect-all-btn');
  const notesListEl = document.getElementById('import-notes-list');
  const optDates = document.getElementById('import-opt-dates');
  const optMode = document.getElementById('import-opt-mode');

  const progressWrap = document.getElementById('import-progress-wrap');
  const progressText = document.getElementById('import-progress-text');
  const progressBar = document.getElementById('import-progress-bar');

  const footerInfo = document.getElementById('import-footer-info');
  const runBtn = document.getElementById('import-run-btn');

  let parsedNotes = []; // { uid, checked, title, lines: [{ segments, date }] }
  let isImporting = false;

  const TEXT_DATE_REGEX = /\s*`?\[(\d{2}\.\d{2}(?:\.\d{2,4})?\s+\d{2}:\d{2})\]`?\s*$/;

  function openImportModal() {
    parsedNotes = [];
    fileInput.value = '';
    parsedSection.classList.add('hidden');
    progressWrap.classList.add('hidden');
    renderParsedList();
    updateFooterState();
    modal.classList.remove('hidden');
  }

  function closeImportModal() {
    if (isImporting) return;
    modal.classList.add('hidden');
  }

  function updateFooterState() {
    const selected = parsedNotes.filter(n => n.checked);
    const replaceOption = optMode.querySelector('option[value="replace"]');
    if (replaceOption) {
      const canReplace = Boolean(activeNote) && selected.length === 1;
      replaceOption.disabled = !canReplace;
      if (!canReplace && optMode.value === 'replace') {
        optMode.value = 'create';
      }
    }

    if (parsedNotes.length === 0) {
      footerInfo.textContent = 'Файлы не выбраны';
      runBtn.disabled = true;
    } else {
      footerInfo.textContent = `К импорту: ${selected.length} из ${parsedNotes.length}`;
      runBtn.disabled = selected.length === 0 || isImporting;
    }
  }

  function renderParsedList() {
    notesListEl.innerHTML = '';
    if (parsedNotes.length === 0) {
      parsedSection.classList.add('hidden');
      return;
    }

    parsedSection.classList.remove('hidden');

    parsedNotes.forEach(note => {
      const row = document.createElement('div');
      row.className = 'import-note-row';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = note.checked;
      cb.addEventListener('change', () => {
        note.checked = cb.checked;
        updateFooterState();
      });

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'import-note-title-input';
      titleInput.value = note.title;
      titleInput.title = 'Нажмите, чтобы изменить название перед импортом';
      titleInput.addEventListener('input', () => {
        note.title = titleInput.value.trim() || 'Без названия';
      });

      const nonEmptyCount = note.lines.filter(l => l.segments.some(s => s.text.trim().length > 0)).length;
      const meta = document.createElement('span');
      meta.className = 'import-note-meta';
      meta.textContent = `${nonEmptyCount} стр.`;

      row.appendChild(cb);
      row.appendChild(titleInput);
      row.appendChild(meta);
      notesListEl.appendChild(row);
    });
  }

  // --- Парсинг одной текстовой строки (для .md и .txt) ---
  function parseTextLine(rawLine) {
    let text = rawLine.replace(/\r$/, '');
    let date = null;

    const dateMatch = text.match(TEXT_DATE_REGEX);
    if (dateMatch) {
      date = `[${dateMatch[1]}]`;
      text = text.slice(0, dateMatch.index);
    }

    let status = 'clear';
    const prefixRules = [
      { re: /^(?:-\s*)?\[x\]\s+/i, status: 'done' },
      { re: /^(?:-\s*)?\[~\]\s+/, status: 'pending' },
      { re: /^(?:-\s*)?\[-\]\s+/, status: 'cancelled' },
      { re: /^(?:-\s*)?\[\s\]\s+/, status: 'clear' },
      { re: /^✅\s*/, status: 'done' },
      { re: /^⏳\s*/, status: 'pending' },
      { re: /^❌\s*/, status: 'cancelled' },
      { re: /^🔄\s*/, status: 'clear' },
      { re: /^\[Выполнено\]\s*/i, status: 'done' },
      { re: /^\[Отложено\]\s*/i, status: 'pending' },
      { re: /^\[Отменено\]\s*/i, status: 'cancelled' },
      { re: /^\[(?:Выполняется|В процессе|Обычный)\]\s*/i, status: 'clear' }
    ];

    for (const rule of prefixRules) {
      if (rule.re.test(text)) {
        status = rule.status;
        text = text.replace(rule.re, '');
        break;
      }
    }

    const segments = text.length > 0 ? [{ type: status, text }] : [];
    return { segments, date };
  }

  function stripExtension(filename) {
    return (filename || 'Импорт').replace(/\.[^.]+$/, '').trim() || 'Импорт';
  }

  // --- Парсер Markdown (.md) ---
  function parseMarkdownNotes(content, fallbackTitle) {
    const blocks = content.split(/\r?\n---\r?\n/);
    const results = [];

    blocks.forEach((block, idx) => {
      const rawLines = block.split(/\r?\n/);
      let title = blocks.length === 1 ? fallbackTitle : `${fallbackTitle} (${idx + 1})`;
      let startIdx = 0;

      while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
        startIdx++;
      }

      if (startIdx < rawLines.length && /^#\s+/.test(rawLines[startIdx])) {
        title = rawLines[startIdx].replace(/^#\s+/, '').trim() || title;
        startIdx++;
        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      if (startIdx < rawLines.length && /^>\s*(?:Всего|Всего строк):/i.test(rawLines[startIdx].trim())) {
        startIdx++;
        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      const lines = rawLines.slice(startIdx).map(parseTextLine);
      while (lines.length > 0 && lines[lines.length - 1].segments.length === 0) {
        lines.pop();
      }

      if (lines.length > 0 || rawLines.some(l => l.trim().length > 0)) {
        results.push({ title, lines });
      }
    });

    return results;
  }

  // --- Парсер Текст (.txt) ---
  function parseTextNotes(content, fallbackTitle) {
    const blocks = content.split(/\r?\n-{20,}\r?\n/);
    const results = [];

    blocks.forEach((block, idx) => {
      const rawLines = block.split(/\r?\n/);
      let title = blocks.length === 1 ? fallbackTitle : `${fallbackTitle} (${idx + 1})`;
      let startIdx = 0;

      while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
        startIdx++;
      }

      if (startIdx < rawLines.length) {
        const firstLine = rawLines[startIdx].trim();
        const secondLine = (rawLines[startIdx + 1] || '').trim();
        const isUnderline = /^={5,}$/.test(secondLine);
        const looksLikeTask = /^(?:(?:-\s*)?\[[ xX~-]\]|✅|⏳|❌|🔄|\[(?:Выполнено|Отложено|Отменено|Выполняется|В процессе)\])/.test(firstLine);

        if (isUnderline) {
          title = firstLine || title;
          startIdx += 2;
        } else if (!looksLikeTask && (secondLine === '' || /^(?:Всего:|Статистика:)/i.test(secondLine))) {
          title = firstLine || title;
          startIdx += 1;
        }

        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      if (startIdx < rawLines.length && /^(?:Всего:|Статистика:)/i.test(rawLines[startIdx].trim())) {
        startIdx++;
        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      const lines = rawLines.slice(startIdx).map(parseTextLine);
      while (lines.length > 0 && lines[lines.length - 1].segments.length === 0) {
        lines.pop();
      }

      if (lines.length > 0 || rawLines.some(l => l.trim().length > 0)) {
        results.push({ title, lines });
      }
    });

    return results;
  }

  // --- Парсер HTML (.html) ---
  function detectHtmlHighlightType(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    const bg = el.style?.backgroundColor;
    if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return null;

    const rgb = parseRgbString(bg);
    if (!rgb) return null;

    const type = detectHighlightType(rgb);
    if (type && type !== 'custom') return type;

    // Цвета тёмной темы из нашего HTML-экспорта
    const r = Math.round(rgb.red * 255);
    const g = Math.round(rgb.green * 255);
    const b = Math.round(rgb.blue * 255);
    if (g > r + 40 && g >= b) return 'done';
    if (r > 180 && g > 120 && b < 100) return 'pending';
    if (r > 180 && g < 120 && b < 120) return 'cancelled';
    return 'clear';
  }

  function parseHtmlNotes(content, fallbackTitle) {
    const doc = new DOMParser().parseFromString(content, 'text/html');
    const cards = Array.from(doc.querySelectorAll('.note-card'));
    const containers = cards.length > 0 ? cards : [doc.body];
    const results = [];

    containers.forEach((container, idx) => {
      const titleEl = container.querySelector('.note-title, h1');
      const title = titleEl ? titleEl.textContent.trim() : (containers.length === 1 ? fallbackTitle : `${fallbackTitle} (${idx + 1})`);

      const bodyEl = container.querySelector('.note-body') || container;
      const lineEls = Array.from(bodyEl.querySelectorAll('.note-line'));
      const lines = [];

      if (lineEls.length > 0) {
        lineEls.forEach(lineEl => {
          if (lineEl.classList.contains('empty')) {
            lines.push({ segments: [], date: null });
            return;
          }
          const dateEl = lineEl.querySelector('.line-date');
          const date = dateEl ? dateEl.textContent.trim() : null;
          const segments = [];

          for (const child of Array.from(lineEl.childNodes)) {
            if (child.nodeType === Node.ELEMENT_NODE && child.classList.contains('line-date')) {
              continue;
            }
            const text = child.textContent || '';
            if (!text) continue;
            const type = child.nodeType === Node.ELEMENT_NODE ? (detectHtmlHighlightType(child) || 'clear') : 'clear';
            if (segments.length > 0 && segments[segments.length - 1].type === type) {
              segments[segments.length - 1].text += text;
            } else {
              segments.push({ type, text });
            }
          }

          lines.push({ segments, date });
        });
      } else {
        const textLines = (container.textContent || '').split(/\r?\n/);
        textLines.forEach(l => lines.push(parseTextLine(l)));
      }

      results.push({ title: title || fallbackTitle, lines });
    });

    return results;
  }

  // --- Парсер JSON (.json) ---
  function normalizeStatus(raw) {
    const val = String(raw || '').toLowerCase().trim();
    if (val === 'done' || val === 'выполнено') return 'done';
    if (val === 'pending' || val === 'отложено') return 'pending';
    if (val === 'cancelled' || val === 'отменено') return 'cancelled';
    return 'clear';
  }

  function parseJsonNotes(content, fallbackTitle) {
    const parsed = JSON.parse(content);
    let rawNotes = [];
    if (Array.isArray(parsed?.notes)) {
      rawNotes = parsed.notes;
    } else if (Array.isArray(parsed)) {
      rawNotes = parsed;
    } else if (parsed && Array.isArray(parsed.lines)) {
      rawNotes = [parsed];
    } else {
      throw new Error('Неподдерживаемая структура JSON');
    }

    return rawNotes.map((item, idx) => {
      const title = (item.title || (rawNotes.length === 1 ? fallbackTitle : `${fallbackTitle} (${idx + 1})`)).trim();
      const lines = (item.lines || []).map(l => {
        const text = String(l.text ?? '');
        const status = normalizeStatus(l.status);
        const date = l.date ? String(l.date).trim() : null;
        return {
          segments: text.length > 0 ? [{ type: status, text }] : [],
          date
        };
      });
      return { title, lines };
    });
  }

  // --- Парсер CSV (.csv) ---
  function parseCsvRows(text, sep) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === sep) {
          row.push(field);
          field = '';
        } else if (ch === '\r') {
          if (text[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows;
  }

  function unescapeCsvFormula(val) {
    const str = String(val ?? '');
    if (/^'[=+\-@\t\r]/.test(str)) {
      return str.slice(1);
    }
    return str;
  }

  function parseCsvNotes(content, fallbackTitle) {
    const clean = content.replace(/^\uFEFF/, '');
    const firstLine = clean.split(/\r?\n/, 1)[0] || '';
    const sep = firstLine.includes(';') ? ';' : ',';

    const rows = parseCsvRows(clean, sep).filter(r => r.some(cell => cell.trim() !== ''));
    if (rows.length === 0) return [];

    const headers = rows[0].map(h => h.trim().toLowerCase());
    const idxTitle = headers.indexOf('заметка');
    const idxStatus = headers.indexOf('статус');
    const idxText = headers.indexOf('текст');
    const idxDate = headers.indexOf('дата');

    const hasHeader = idxText !== -1 || idxStatus !== -1 || idxTitle !== -1;
    const dataRows = hasHeader ? rows.slice(1) : rows;
    const grouped = new Map();

    dataRows.forEach(r => {
      const title = (idxTitle !== -1 ? unescapeCsvFormula(r[idxTitle]) : fallbackTitle).trim() || fallbackTitle;
      const text = unescapeCsvFormula(idxText !== -1 ? r[idxText] : (r[0] ?? ''));
      const status = normalizeStatus(idxStatus !== -1 ? r[idxStatus] : 'clear');
      const dateRaw = idxDate !== -1 ? unescapeCsvFormula(r[idxDate]).trim() : '';
      const date = dateRaw || null;

      if (!grouped.has(title)) {
        grouped.set(title, []);
      }
      grouped.get(title).push({
        segments: text.length > 0 ? [{ type: status, text }] : [],
        date
      });
    });

    return Array.from(grouped.entries()).map(([title, lines]) => ({ title, lines }));
  }

  // --- Встроенный распаковщик ZIP (STORE + DEFLATE) ---
  async function extractFilesFromZip(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('utf-8');

    // Ищем EOCD (0x06054b50) с конца файла
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('Повреждённый ZIP-архив');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const files = [];
    let ptr = cdOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;

      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);

      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/')) continue;

      if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);

      let contentBytes;
      if (method === 0) {
        contentBytes = compressed;
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const decompressedStream = new Blob([compressed]).stream().pipeThrough(ds);
        contentBytes = new Uint8Array(await new Response(decompressedStream).arrayBuffer());
      } else {
        continue;
      }

      files.push({
        name: fileName.split('/').pop(),
        content: decoder.decode(contentBytes)
      });
    }

    return files;
  }

  // --- Обработка загруженных файлов ---
  function parseByExtension(filename, content) {
    const ext = (filename.split('.').pop() || '').toLowerCase();
    const fallbackTitle = stripExtension(filename);

    switch (ext) {
      case 'md':
        return parseMarkdownNotes(content, fallbackTitle);
      case 'txt':
        return parseTextNotes(content, fallbackTitle);
      case 'html':
      case 'htm':
        return parseHtmlNotes(content, fallbackTitle);
      case 'json':
        return parseJsonNotes(content, fallbackTitle);
      case 'csv':
        return parseCsvNotes(content, fallbackTitle);
      default:
        return [];
    }
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const added = [];
    for (const file of files) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      try {
        if (ext === 'zip') {
          const buf = await file.arrayBuffer();
          const innerFiles = await extractFilesFromZip(buf);
          for (const inner of innerFiles) {
            added.push(...parseByExtension(inner.name, inner.content));
          }
        } else {
          const text = await file.text();
          added.push(...parseByExtension(file.name, text));
        }
      } catch (err) {
        console.error(`Ошибка разбора файла ${file.name}:`, err);
        showToast(`Не удалось прочитать «${file.name}»`, 'error');
      }
    }

    if (added.length === 0) {
      showToast('Не найдено заметок для импорта', 'info');
      return;
    }

    added.forEach((n, i) => {
      parsedNotes.push({
        uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        checked: true,
        title: n.title || 'Без названия',
        lines: n.lines || []
      });
    });

    renderParsedList();
    updateFooterState();
  }

  // --- Конвертация распарсенной заметки в текст + highlights для Google Docs ---
  function buildDocPayload(note, includeDates) {
    let fullText = '';
    const highlights = [];

    note.lines.forEach((line, idx) => {
      if (idx > 0) fullText += '\n';

      for (const seg of line.segments) {
        if (!seg.text) continue;
        const start = fullText.length;
        fullText += seg.text;
        const end = fullText.length;
        if (seg.type && seg.type !== 'clear' && DOC_COLORS[seg.type]) {
          highlights.push({ start, end, type: seg.type, rgb: DOC_COLORS[seg.type] });
        }
      }

      if (includeDates && line.date) {
        const hasLineText = line.segments.some(s => s.text.trim().length > 0);
        if (hasLineText) {
          fullText += ` ${line.date}`;
        }
      }
    });

    return { fullText, highlights };
  }

  async function createImportedNoteInDocs(note, includeDates) {
    if (!notesFolderId) {
      await ensureAppFolder();
    }

    const createRes = await apiFetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: note.title,
        mimeType: 'application/vnd.google-apps.document',
        parents: [notesFolderId]
      })
    });
    const newFile = await createRes.json();

    const { fullText, highlights } = buildDocPayload(note, includeDates);

    if (fullText.length > 0) {
      const requests = [
        {
          insertText: {
            location: { index: 1 },
            text: fullText
          }
        }
      ];

      for (const h of highlights) {
        if (h.end > h.start && h.rgb) {
          requests.push({
            updateTextStyle: {
              range: {
                startIndex: 1 + h.start,
                endIndex: Math.min(1 + h.end, 1 + fullText.length)
              },
              textStyle: {
                backgroundColor: {
                  color: {
                    rgbColor: {
                      red: h.rgb.red,
                      green: h.rgb.green,
                      blue: h.rgb.blue
                    }
                  }
                }
              },
              fields: 'backgroundColor'
            }
          });
        }
      }

      await apiFetch(`https://docs.googleapis.com/v1/documents/${newFile.id}:batchUpdate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests })
      });
    }

    newFile.modifiedTime = new Date().toISOString();
    return newFile;
  }

  async function executeImport() {
    const selected = parsedNotes.filter(n => n.checked);
    if (selected.length === 0 || isImporting) return;

    isImporting = true;
    runBtn.disabled = true;
    const includeDates = optDates.checked;
    const mode = optMode.value;

    try {
      if (mode === 'replace' && activeNote && selected.length === 1) {
        const target = selected[0];
        const { fullText, highlights } = buildDocPayload(target, includeDates);
        progressWrap.classList.remove('hidden');
        progressText.textContent = `Обновление «${target.title}»...`;
        progressBar.style.width = '60%';

        await performSave(activeNote, target.title, fullText, highlights);
        progressBar.style.width = '100%';

        // Перерисовываем открытый редактор из обновлённого документа
        const res = await apiFetch(`https://docs.googleapis.com/v1/documents/${activeNote.id}`);
        const doc = await res.json();
        noteTitleInput.value = target.title;
        noteBodyInput.innerHTML = renderDocToEditor(doc);
        isDirty = false;
        setFilter('all');
        updateNoteStats();

        closeImportModal();
        showToast('Текущая заметка обновлена из файла', 'success');
        return;
      }

      progressWrap.classList.remove('hidden');
      const createdFiles = [];

      for (let i = 0; i < selected.length; i++) {
        const note = selected[i];
        const pct = Math.round(((i + 1) / selected.length) * 100);
        progressText.textContent = `Создание заметок: ${i + 1} из ${selected.length} (${note.title})`;
        progressBar.style.width = `${pct}%`;

        const file = await createImportedNoteInDocs(note, includeDates);
        createdFiles.push(file);
        notesList.unshift(file);
      }

      saveCachedNotes();
      renderNotesList(searchInput.value);

      isImporting = false;
      closeImportModal();

      if (createdFiles.length > 0) {
        await selectNote(createdFiles[0]);
      }

      showToast(`Импортировано заметок: ${createdFiles.length}`, 'success');
    } catch (err) {
      console.error('Ошибка импорта:', err);
      showToast('Ошибка при импорте заметок', 'error');
    } finally {
      isImporting = false;
      progressWrap.classList.add('hidden');
      progressBar.style.width = '0%';
      updateFooterState();
    }
  }

  // --- События UI ---
  if (openBtn) {
    openBtn.addEventListener('click', openImportModal);
  }

  closeBtn.addEventListener('click', closeImportModal);
  cancelBtn.addEventListener('click', closeImportModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeImportModal();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeImportModal();
    }
  });

  pickBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  dropzone.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', () => {
    handleFiles(fileInput.files);
    fileInput.value = '';
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('drag-over');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer?.files) {
      handleFiles(e.dataTransfer.files);
    }
  });

  selectAllBtn.addEventListener('click', () => {
    parsedNotes.forEach(n => { n.checked = true; });
    renderParsedList();
    updateFooterState();
  });

  deselectAllBtn.addEventListener('click', () => {
    parsedNotes.forEach(n => { n.checked = false; });
    renderParsedList();
    updateFooterState();
  });

  runBtn.addEventListener('click', executeImport);
})();
