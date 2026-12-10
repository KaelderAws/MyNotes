// Модуль экспорта заметок в файл (Markdown, TXT, HTML, JSON, CSV, ZIP)

(function () {
  const EXPORT_PREFS_KEY = 'notes_export_prefs';

  const DEFAULT_PREFS = {
    scope: 'current', // 'current' | 'selected' | 'all'
    format: 'md',     // 'md' | 'txt' | 'html' | 'json' | 'csv'
    statuses: ['done', 'pending', 'cancelled', 'clear'],
    includeTitle: true,
    includeDates: true,
    includeStats: true,
    includeEmptyLines: false,
    markerStyle: 'checkbox', // 'checkbox' | 'emoji' | 'tag' | 'none'
    htmlTheme: 'light',      // 'light' | 'dark'
    multiMode: 'single',     // 'single' | 'zip'
    htmlPreviewMode: 'render' // 'render' | 'code'
  };

  let prefs = loadPrefs();
  let selectedNoteIds = new Set();
  let exportDocCache = new Map(); // noteId -> parsed noteData
  let isExporting = false;

  // DOM-элементы
  const modal = document.getElementById('export-modal');
  if (!modal) return;

  const closeBtn = document.getElementById('export-modal-close');
  const editorExportBtn = document.getElementById('export-note-btn');
  const sidebarExportBtn = document.getElementById('sidebar-export-btn');

  const scopeGroup = document.getElementById('export-scope-group');
  const notesPicker = document.getElementById('export-notes-picker');
  const notesSearchInput = document.getElementById('export-notes-search');
  const selectAllBtn = document.getElementById('export-select-all-btn');
  const deselectAllBtn = document.getElementById('export-deselect-all-btn');
  const notesChecklist = document.getElementById('export-notes-checklist');

  const formatGroup = document.getElementById('export-format-group');
  const syncFilterBtn = document.getElementById('export-sync-filter-btn');
  const statusFiltersWrap = document.getElementById('export-status-filters');

  const optTitle = document.getElementById('export-opt-title');
  const optDates = document.getElementById('export-opt-dates');
  const optStats = document.getElementById('export-opt-stats');
  const optEmpty = document.getElementById('export-opt-empty');
  const markerRow = document.getElementById('export-marker-row');
  const optMarker = document.getElementById('export-opt-marker');
  const htmlThemeRow = document.getElementById('export-html-theme-row');
  const optHtmlTheme = document.getElementById('export-opt-html-theme');
  const multiModeRow = document.getElementById('export-multi-mode-row');
  const optMultiMode = document.getElementById('export-opt-multi-mode');

  const previewMeta = document.getElementById('export-preview-meta');
  const htmlViewSwitch = document.getElementById('export-html-view-switch');
  const previewPre = document.getElementById('export-preview-pre');
  const previewIframe = document.getElementById('export-preview-iframe');

  const progressWrap = document.getElementById('export-progress-wrap');
  const progressText = document.getElementById('export-progress-text');
  const progressBar = document.getElementById('export-progress-bar');

  const footerInfo = document.getElementById('export-footer-info');
  const copyBtn = document.getElementById('export-copy-btn');
  const downloadBtn = document.getElementById('export-download-btn');
  const downloadLabel = document.getElementById('export-download-label');

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(EXPORT_PREFS_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_PREFS,
        ...parsed,
        statuses: Array.isArray(parsed.statuses) && parsed.statuses.length > 0
          ? parsed.statuses
          : [...DEFAULT_PREFS.statuses]
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(EXPORT_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Игнорируем переполнение localStorage
    }
  }

  // --- Открытие / закрытие модального окна ---
  window.openExportModal = function openExportModal(options = {}) {
    if (!Array.isArray(notesList) || notesList.length === 0) {
      showToast('Нет заметок для экспорта', 'info');
      return;
    }

    exportDocCache.clear();

    if (options.scope) {
      prefs.scope = options.scope;
    } else if (!activeNote && prefs.scope === 'current') {
      prefs.scope = 'all';
    }

    if (prefs.scope === 'current' && !activeNote) {
      prefs.scope = 'all';
    }

    if (selectedNoteIds.size === 0) {
      if (activeNote) {
        selectedNoteIds.add(activeNote.id);
      } else {
        notesList.forEach(n => selectedNoteIds.add(n.id));
      }
    }

    if (options.noteId) {
      selectedNoteIds.add(options.noteId);
    }

    syncUiFromPrefs();
    renderNotesChecklist();
    updatePreview();

    modal.classList.remove('hidden');
  };

  function closeExportModal() {
    if (isExporting) return;
    modal.classList.add('hidden');
  }

  // --- Синхронизация UI с настройками ---
  function syncUiFromPrefs() {
    const hasActive = Boolean(activeNote);

    scopeGroup.querySelectorAll('.export-seg-btn').forEach(btn => {
      const scope = btn.dataset.scope;
      if (scope === 'current') {
        btn.disabled = !hasActive;
      }
      btn.classList.toggle('active', scope === prefs.scope);
    });

    notesPicker.classList.toggle('hidden', prefs.scope !== 'selected');

    formatGroup.querySelectorAll('.export-format-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.format === prefs.format);
    });

    statusFiltersWrap.querySelectorAll('.export-chip').forEach(chip => {
      const cb = chip.querySelector('input[type="checkbox"]');
      const checked = prefs.statuses.includes(cb.value);
      cb.checked = checked;
      chip.classList.toggle('active', checked);
    });

    optTitle.checked = prefs.includeTitle;
    optDates.checked = prefs.includeDates;
    optStats.checked = prefs.includeStats;
    optEmpty.checked = prefs.includeEmptyLines;
    optMarker.value = prefs.markerStyle;
    optHtmlTheme.value = prefs.htmlTheme;
    optMultiMode.value = prefs.multiMode;

    const showMarkers = prefs.format === 'md' || prefs.format === 'txt';
    markerRow.classList.toggle('hidden', !showMarkers);

    const isHtml = prefs.format === 'html';
    htmlThemeRow.classList.toggle('hidden', !isHtml);
    htmlViewSwitch.classList.toggle('hidden', !isHtml);

    htmlViewSwitch.querySelectorAll('.export-seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === prefs.htmlPreviewMode);
    });

    const targetNotes = getTargetNotes();
    const isMulti = targetNotes.length > 1;
    multiModeRow.classList.toggle('hidden', !isMulti);

    if (isMulti && prefs.multiMode === 'zip') {
      downloadLabel.textContent = 'Скачать ZIP';
      copyBtn.classList.add('hidden');
    } else {
      downloadLabel.textContent = 'Скачать';
      copyBtn.classList.remove('hidden');
    }

    footerInfo.textContent = `Выбрано: ${targetNotes.length}`;
    downloadBtn.disabled = targetNotes.length === 0 || isExporting;
    copyBtn.disabled = targetNotes.length === 0 || isExporting;
  }

  function renderNotesChecklist() {
    const query = (notesSearchInput.value || '').trim().toLowerCase();
    const filtered = notesList.filter(n => (n.name || 'Без названия').toLowerCase().includes(query));

    if (filtered.length === 0) {
      notesChecklist.innerHTML = '<div style="padding: 8px; font-size: 12px; color: var(--text-light);">Ничего не найдено</div>';
      return;
    }

    notesChecklist.innerHTML = '';
    filtered.forEach(note => {
      const label = document.createElement('label');
      label.className = 'export-note-check-item';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selectedNoteIds.has(note.id);
      cb.addEventListener('change', () => {
        if (cb.checked) {
          selectedNoteIds.add(note.id);
        } else {
          selectedNoteIds.delete(note.id);
        }
        syncUiFromPrefs();
        updatePreview();
      });

      const titleSpan = document.createElement('span');
      titleSpan.className = 'export-note-check-title';
      titleSpan.textContent = note.name || 'Без названия';

      label.appendChild(cb);
      label.appendChild(titleSpan);
      notesChecklist.appendChild(label);
    });
  }

  function getTargetNotes() {
    if (prefs.scope === 'current') {
      return activeNote ? [activeNote] : [];
    }
    if (prefs.scope === 'selected') {
      return notesList.filter(n => selectedNoteIds.has(n.id));
    }
    return [...notesList];
  }

  // --- Извлечение структурированных строк из активного редактора ---
  function extractActiveNoteData() {
    if (!activeNote) return null;

    const rawLines = getLinesFromEditor(noteBodyInput);
    const lines = rawLines.map(line => {
      let date = null;
      if (line.isBlock && line.element) {
        if (line.element.dataset && line.element.dataset.date) {
          date = line.element.dataset.date.trim();
        } else {
          const dateEl = line.element.querySelector('.line-date');
          if (dateEl) date = (dateEl.textContent || '').trim();
        }
      }

      const segments = (line.segments || []).map(s => ({
        type: s.type || 'clear',
        text: s.text || ''
      }));

      // Если дата в конце текста (например, в inline-строке)
      if (!date && segments.length > 0) {
        const joined = segments.map(s => s.text).join('');
        const match = joined.match(LINE_DATE_REGEX);
        if (match) {
          date = `[${match[1]}]`;
          trimDateFromSegments(segments, match[0].length);
        }
      }

      return { segments, date };
    });

    return {
      id: activeNote.id,
      title: (noteTitleInput.value || activeNote.name || 'Без названия').trim() || 'Без названия',
      modifiedTime: activeNote.modifiedTime || new Date().toISOString(),
      webViewLink: activeNote.webViewLink || `https://docs.google.com/document/d/${activeNote.id}/edit`,
      lines
    };
  }

  function trimDateFromSegments(segments, trimLen) {
    let remaining = trimLen;
    for (let i = segments.length - 1; i >= 0 && remaining > 0; i--) {
      const len = segments[i].text.length;
      if (len <= remaining) {
        remaining -= len;
        segments[i].text = '';
      } else {
        segments[i].text = segments[i].text.slice(0, len - remaining);
        remaining = 0;
      }
    }
  }

  // --- Парсинг Google Docs JSON напрямую в структуру строк ---
  function parseGoogleDocToData(noteMeta, doc) {
    const lines = [];
    const content = doc?.body?.content || [];

    for (const item of content) {
      if (!item.paragraph || !item.paragraph.elements) continue;

      const runs = [];
      for (const el of item.paragraph.elements) {
        if (!el.textRun || !el.textRun.content) continue;
        runs.push({
          text: el.textRun.content,
          bgRgb: el.textRun.textStyle?.backgroundColor?.color?.rgbColor
        });
      }

      if (runs.length > 0) {
        runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\n$/, '');
      }

      const rawParagraphText = runs.map(r => r.text).join('');
      const dateMatch = rawParagraphText.match(LINE_DATE_REGEX);
      const date = dateMatch ? `[${dateMatch[1]}]` : null;

      if (dateMatch) {
        let trimLeft = dateMatch[0].length;
        for (let i = runs.length - 1; i >= 0 && trimLeft > 0; i--) {
          if (runs[i].text.length <= trimLeft) {
            trimLeft -= runs[i].text.length;
            runs[i].text = '';
          } else {
            runs[i].text = runs[i].text.slice(0, runs[i].text.length - trimLeft);
            trimLeft = 0;
          }
        }
      }

      const segments = [];
      for (const run of runs) {
        if (!run.text) continue;
        const type = detectHighlightType(run.bgRgb) || 'clear';
        const normalizedType = type === 'custom' ? 'clear' : type;
        if (segments.length > 0 && segments[segments.length - 1].type === normalizedType) {
          segments[segments.length - 1].text += run.text;
        } else {
          segments.push({ type: normalizedType, text: run.text });
        }
      }

      lines.push({ segments, date });
    }

    return {
      id: noteMeta.id,
      title: (doc?.title || noteMeta.name || 'Без названия').trim() || 'Без названия',
      modifiedTime: noteMeta.modifiedTime || '',
      webViewLink: noteMeta.webViewLink || `https://docs.google.com/document/d/${noteMeta.id}/edit`,
      lines
    };
  }

  // --- Парсинг локального черновика (если новее облака) ---
  function parseDraftHtmlToData(noteMeta, draft) {
    const temp = document.createElement('div');
    temp.innerHTML = draft.html || '';
    const rawLines = getLinesFromEditor(temp);

    const lines = rawLines.map(line => {
      let date = null;
      if (line.isBlock && line.element) {
        if (line.element.dataset && line.element.dataset.date) {
          date = line.element.dataset.date.trim();
        } else {
          const dateEl = line.element.querySelector('.line-date');
          if (dateEl) date = (dateEl.textContent || '').trim();
        }
      }
      const segments = (line.segments || []).map(s => ({
        type: s.type === 'custom' ? 'clear' : (s.type || 'clear'),
        text: s.text || ''
      }));
      return { segments, date };
    });

    return {
      id: noteMeta.id,
      title: (draft.title || noteMeta.name || 'Без названия').trim() || 'Без названия',
      modifiedTime: new Date(draft.timestamp || Date.now()).toISOString(),
      webViewLink: noteMeta.webViewLink || `https://docs.google.com/document/d/${noteMeta.id}/edit`,
      lines
    };
  }

  async function fetchNoteData(noteMeta) {
    if (activeNote && activeNote.id === noteMeta.id && !isLoadingNote) {
      return extractActiveNoteData();
    }

    if (exportDocCache.has(noteMeta.id)) {
      return exportDocCache.get(noteMeta.id);
    }

    if (typeof getLocalDraft === 'function') {
      const draft = getLocalDraft(noteMeta.id);
      const serverModified = new Date(noteMeta.modifiedTime || 0).getTime();
      if (draft && typeof draft.html === 'string' && draft.timestamp > serverModified) {
        const parsedDraft = parseDraftHtmlToData(noteMeta, draft);
        exportDocCache.set(noteMeta.id, parsedDraft);
        return parsedDraft;
      }
    }

    const res = await apiFetch(`https://docs.googleapis.com/v1/documents/${noteMeta.id}`);
    const doc = await res.json();
    const parsed = parseGoogleDocToData(noteMeta, doc);
    exportDocCache.set(noteMeta.id, parsed);
    return parsed;
  }

  // --- Фильтрация и статистика заметки ---
  function getFilteredLines(noteData) {
    const allowed = new Set(prefs.statuses);
    const result = [];

    for (const line of noteData.lines) {
      const nonEmptySegs = line.segments.filter(s => s.text.trim().length > 0);

      if (nonEmptySegs.length === 0) {
        if (prefs.includeEmptyLines) {
          result.push({ text: '', status: 'clear', date: null, segments: [], isEmpty: true });
        }
        continue;
      }

      const matchingSegs = line.segments.filter(s => {
        if (s.text.trim().length === 0) return true;
        return allowed.has(s.type);
      });

      const hasMatchingText = matchingSegs.some(s => s.text.trim().length > 0);
      if (!hasMatchingText) continue;

      const text = matchingSegs.map(s => s.text).join('').trim();
      if (!text) continue;

      // Определяем доминирующий статус строки (первый непустой подходящий сегмент)
      const primarySeg = nonEmptySegs.find(s => allowed.has(s.type)) || nonEmptySegs[0];
      const status = primarySeg ? primarySeg.type : 'clear';

      result.push({
        text,
        status,
        date: prefs.includeDates ? line.date : null,
        segments: matchingSegs.filter(s => s.text.length > 0),
        isEmpty: false
      });
    }

    return result;
  }

  function computeStats(filteredLines) {
    const stats = { total: 0, done: 0, pending: 0, cancelled: 0, clear: 0, percent: 0 };
    for (const line of filteredLines) {
      if (line.isEmpty) continue;
      stats.total++;
      if (line.status === 'done') stats.done++;
      else if (line.status === 'pending') stats.pending++;
      else if (line.status === 'cancelled') stats.cancelled++;
      else stats.clear++;
    }
    stats.percent = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
    return stats;
  }

  // --- Маркеры статусов ---
  function getStatusMarker(status, style) {
    if (style === 'none') return '';
    if (style === 'checkbox') {
      if (status === 'done') return '- [x] ';
      if (status === 'pending') return '- [~] ';
      if (status === 'cancelled') return '- [-] ';
      return '- [ ] ';
    }
    if (style === 'emoji') {
      if (status === 'done') return '✅ ';
      if (status === 'pending') return '⏳ ';
      if (status === 'cancelled') return '❌ ';
      return '🔄 ';
    }
    if (style === 'tag') {
      if (status === 'done') return '[Выполнено] ';
      if (status === 'pending') return '[Отложено] ';
      if (status === 'cancelled') return '[Отменено] ';
      return '[Выполняется] ';
    }
    return '';
  }

  function getStatusLabel(status) {
    switch (status) {
      case 'done': return 'Выполнено';
      case 'pending': return 'Отложено';
      case 'cancelled': return 'Отменено';
      default: return 'Выполняется';
    }
  }

  // --- Форматтеры ---
  function formatNoteToMarkdown(noteData) {
    const lines = getFilteredLines(noteData);
    const stats = computeStats(lines);
    const out = [];

    if (prefs.includeTitle) {
      out.push(`# ${noteData.title}`);
      out.push('');
    }

    if (prefs.includeStats) {
      out.push(`> Всего: ${stats.total} | Выполнено: ${stats.done} (${stats.percent}%) | Выполняется: ${stats.clear} | Отложено: ${stats.pending} | Отменено: ${stats.cancelled}`);
      out.push('');
    }

    for (const line of lines) {
      if (line.isEmpty) {
        out.push('');
        continue;
      }
      const prefix = getStatusMarker(line.status, prefs.markerStyle);
      const dateSuffix = line.date ? ` \`${line.date}\`` : '';
      out.push(`${prefix}${line.text}${dateSuffix}`);
    }

    return out.join('\n').trim() + '\n';
  }

  function formatNoteToText(noteData) {
    const lines = getFilteredLines(noteData);
    const stats = computeStats(lines);
    const out = [];

    if (prefs.includeTitle) {
      out.push(noteData.title);
      out.push('');
    }

    if (prefs.includeStats) {
      out.push(`Всего: ${stats.total} · Выполнено: ${stats.done} (${stats.percent}%) · Выполняется: ${stats.clear} · Отложено: ${stats.pending} · Отменено: ${stats.cancelled}`);
      out.push('');
    }

    for (const line of lines) {
      if (line.isEmpty) {
        out.push('');
        continue;
      }
      const prefix = getStatusMarker(line.status, prefs.markerStyle);
      const dateSuffix = line.date ? ` ${line.date}` : '';
      out.push(`${prefix}${line.text}${dateSuffix}`);
    }

    return out.join('\n').trim() + '\n';
  }

  function formatNotesToHtml(notesDataList) {
    const isDark = prefs.htmlTheme === 'dark';
    const bgPage = isDark ? '#0f172a' : '#f8fafc';
    const bgCard = isDark ? '#1e293b' : '#ffffff';
    const textMain = isDark ? '#f1f5f9' : '#0f172a';
    const textMuted = isDark ? '#94a3b8' : '#64748b';
    const border = isDark ? '#334155' : '#e2e8f0';

    const hlStyles = isDark
      ? {
          done: 'background: rgba(16, 185, 129, 0.22); color: #a7f3d0;',
          pending: 'background: rgba(245, 158, 11, 0.22); color: #fde68a;',
          cancelled: 'background: rgba(239, 68, 68, 0.22); color: #fecaca;',
          clear: ''
        }
      : {
          done: 'background: #b7e1cd; color: #064e3b;',
          pending: 'background: #fce8b2; color: #78350f;',
          cancelled: 'background: #f4c7c3; color: #7f1d1d;',
          clear: ''
        };

    const docTitle = notesDataList.length === 1
      ? notesDataList[0].title
      : `Экспорт заметок (${notesDataList.length})`;

    const cardsHtml = notesDataList.map(noteData => {
      const lines = getFilteredLines(noteData);
      const stats = computeStats(lines);

      const headerHtml = prefs.includeTitle
        ? `<h1 class="note-title">${escapeHtml(noteData.title)}</h1>`
        : '';

      const statsHtml = prefs.includeStats
        ? `<div class="note-stats">
            <span>Всего: <strong>${stats.total}</strong></span>
            <span class="dot done">Выполнено: <strong>${stats.done}</strong> (${stats.percent}%)</span>
            <span class="dot clear">Выполняется: <strong>${stats.clear}</strong></span>
            <span class="dot pending">Отложено: <strong>${stats.pending}</strong></span>
            <span class="dot cancelled">Отменено: <strong>${stats.cancelled}</strong></span>
          </div>`
        : '';

      const bodyHtml = lines.map(line => {
        if (line.isEmpty) {
          return '<div class="note-line empty">&nbsp;</div>';
        }
        const segsHtml = line.segments.map(seg => {
          const st = hlStyles[seg.type] || '';
          const escaped = escapeHtml(seg.text);
          return st ? `<span class="hl" style="${st}">${escaped}</span>` : `<span>${escaped}</span>`;
        }).join('');

        const dateHtml = line.date
          ? `<span class="line-date">${escapeHtml(line.date)}</span>`
          : '';

        return `<div class="note-line">${segsHtml}${dateHtml}</div>`;
      }).join('\n');

      return `<article class="note-card">${headerHtml}${statsHtml}<div class="note-body">${bodyHtml || '<div class="empty-msg">Нет строк для отображения</div>'}</div></article>`;
    }).join('\n');

    return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: ${bgPage};
      color: ${textMain};
      padding: 32px 20px;
      line-height: 1.65;
    }
    .container { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
    .note-card {
      background: ${bgCard};
      border: 1px solid ${border};
      border-radius: 12px;
      padding: 28px 32px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.05);
    }
    .note-title { font-size: 24px; font-weight: 700; margin-bottom: 10px; }
    .note-stats {
      display: flex; flex-wrap: wrap; gap: 14px;
      font-size: 13px; color: ${textMuted};
      padding-bottom: 14px; margin-bottom: 18px;
      border-bottom: 1px solid ${border};
    }
    .note-line { margin-bottom: 6px; word-break: break-word; }
    .note-line.empty { height: 14px; }
    .hl { padding: 2px 6px; border-radius: 4px; }
    .line-date {
      font-size: 11px;
      color: ${textMuted};
      margin-left: 8px;
      font-family: monospace;
    }
    .empty-msg { color: ${textMuted}; font-style: italic; }
    @media print {
      body { background: #ffffff; color: #000000; padding: 0; }
      .note-card { box-shadow: none; border: none; page-break-after: always; }
    }
  </style>
</head>
<body>
  <div class="container">
    ${cardsHtml}
  </div>
</body>
</html>`;
  }

  function formatNotesToJson(notesDataList) {
    const payload = {
      exportedAt: new Date().toISOString(),
      totalNotes: notesDataList.length,
      notes: notesDataList.map(noteData => {
        const lines = getFilteredLines(noteData);
        const item = {
          id: noteData.id,
          modifiedTime: noteData.modifiedTime,
          webViewLink: noteData.webViewLink
        };
        if (prefs.includeTitle) {
          item.title = noteData.title;
        }
        if (prefs.includeStats) {
          item.stats = computeStats(lines);
        }
        item.lines = lines
          .filter(l => !l.isEmpty || prefs.includeEmptyLines)
          .map((l, idx) => ({
            lineNumber: idx + 1,
            status: l.status,
            text: l.text,
            ...(prefs.includeDates && l.date ? { date: l.date } : {})
          }));
        return item;
      })
    };
    return JSON.stringify(payload, null, 2);
  }

  function csvEscape(val) {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    if (/[;"\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function formatNotesToCsv(notesDataList) {
    const headers = [];
    if (prefs.includeTitle) headers.push('Заметка');
    headers.push('Строка', 'Статус', 'Текст');
    if (prefs.includeDates) headers.push('Дата');

    const rows = [headers.map(csvEscape).join(';')];

    notesDataList.forEach(noteData => {
      const lines = getFilteredLines(noteData);
      let lineNum = 0;
      lines.forEach(line => {
        if (line.isEmpty) return;
        lineNum++;
        const cols = [];
        if (prefs.includeTitle) cols.push(noteData.title);
        cols.push(lineNum, getStatusLabel(line.status), line.text);
        if (prefs.includeDates) cols.push(line.date || '');
        rows.push(cols.map(csvEscape).join(';'));
      });
    });

    // UTF-8 BOM для корректного открытия кириллицы в Excel
    return '\uFEFF' + rows.join('\r\n');
  }

  function formatSingleOrCombined(notesDataList) {
    switch (prefs.format) {
      case 'md':
        return notesDataList.map(formatNoteToMarkdown).join('\n---\n\n');
      case 'txt':
        return notesDataList.map(formatNoteToText).join('\n' + '-'.repeat(40) + '\n\n');
      case 'html':
        return formatNotesToHtml(notesDataList);
      case 'json':
        return formatNotesToJson(notesDataList);
      case 'csv':
        return formatNotesToCsv(notesDataList);
      default:
        return '';
    }
  }

  // --- Встроенный генератор ZIP (STORE, без сторонних зависимостей) ---
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(now.getFullYear(), 1980) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = encoder.encode(file.content);
      const crc = crc32(dataBytes);

      // Local file header (30 bytes + name)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      // Central directory header (46 bytes + name)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
  }

  // --- Утилиты имён файлов и скачивания ---
  function sanitizeFilename(name) {
    const cleaned = (name || 'Заметка')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.slice(0, 80) || 'Заметка';
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
  }

  function getOutputFilename(targetNotes) {
    const ext = prefs.format;
    if (targetNotes.length > 1 && prefs.multiMode === 'zip') {
      return `notes-export-${new Date().toISOString().slice(0, 10)}.zip`;
    }
    if (targetNotes.length === 1) {
      return `${sanitizeFilename(targetNotes[0].name || noteTitleInput?.value)}.${ext}`;
    }
    return `notes-export-${new Date().toISOString().slice(0, 10)}.${ext}`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- Предпросмотр ---
  function updatePreview() {
    const targetNotes = getTargetNotes();
    if (targetNotes.length === 0) {
      previewPre.classList.remove('hidden');
      previewIframe.classList.add('hidden');
      previewPre.textContent = 'Выберите хотя бы одну заметку для предпросмотра.';
      previewMeta.textContent = '';
      return;
    }

    // Для предпросмотра берём активную заметку (если она среди выбранных), либо первую из кеша, либо заглушку
    let sampleNote = null;
    if (activeNote && targetNotes.some(n => n.id === activeNote.id) && !isLoadingNote) {
      sampleNote = extractActiveNoteData();
    } else {
      const cached = targetNotes.find(n => exportDocCache.has(n.id));
      if (cached) sampleNote = exportDocCache.get(cached.id);
    }

    const filename = getOutputFilename(targetNotes);

    if (!sampleNote) {
      // Подгрузим первую заметку асинхронно для живого предпросмотра
      previewPre.classList.remove('hidden');
      previewIframe.classList.add('hidden');
      previewPre.textContent = 'Загрузка предпросмотра...';
      previewMeta.textContent = filename;

      const firstMeta = targetNotes[0];
      fetchNoteData(firstMeta)
        .then(() => {
          if (!modal.classList.contains('hidden')) {
            updatePreview();
          }
        })
        .catch(() => {
          if (!modal.classList.contains('hidden')) {
            previewPre.textContent = 'Не удалось загрузить предпросмотр заметки.';
          }
        });
      return;
    }

    const previewOutput = formatSingleOrCombined([sampleNote]);
    const byteSize = new TextEncoder().encode(previewOutput).length;

    if (targetNotes.length > 1) {
      const modeText = prefs.multiMode === 'zip'
        ? `ZIP (${targetNotes.length} ф.) · пример 1-й заметки`
        : `объединённый (${targetNotes.length} зам.) · пример 1-й`;
      previewMeta.textContent = `${filename} · ${modeText}`;
    } else {
      previewMeta.textContent = `${filename} · ${formatBytes(byteSize)}`;
    }

    if (prefs.format === 'html' && prefs.htmlPreviewMode === 'render') {
      previewPre.classList.add('hidden');
      previewIframe.classList.remove('hidden');
      previewIframe.srcdoc = previewOutput;
    } else {
      previewIframe.classList.add('hidden');
      previewPre.classList.remove('hidden');
      previewPre.textContent = previewOutput;
    }
  }

  // --- Загрузка всех выбранных заметок с прогрессом ---
  async function loadAllTargetNotes(targetNotes) {
    const results = [];
    const total = targetNotes.length;

    if (total > 1) {
      progressWrap.classList.remove('hidden');
    }

    for (let i = 0; i < total; i++) {
      const meta = targetNotes[i];
      if (total > 1) {
        const pct = Math.round(((i + 1) / total) * 100);
        progressText.textContent = `Загрузка заметок: ${i + 1} из ${total} (${meta.name || 'Без названия'})`;
        progressBar.style.width = `${pct}%`;
      }
      const data = await fetchNoteData(meta);
      if (data) results.push(data);
    }

    progressWrap.classList.add('hidden');
    progressBar.style.width = '0%';
    return results;
  }

  async function executeDownload() {
    const targetNotes = getTargetNotes();
    if (targetNotes.length === 0 || isExporting) return;

    isExporting = true;
    syncUiFromPrefs();

    try {
      const notesData = await loadAllTargetNotes(targetNotes);
      if (notesData.length === 0) {
        showToast('Нет данных для экспорта', 'error');
        return;
      }

      const filename = getOutputFilename(targetNotes);

      if (notesData.length > 1 && prefs.multiMode === 'zip') {
        const usedNames = new Map();
        const zipFiles = notesData.map(nd => {
          const base = sanitizeFilename(nd.title);
          const count = (usedNames.get(base) || 0) + 1;
          usedNames.set(base, count);
          const uniqueName = count === 1 ? `${base}.${prefs.format}` : `${base} (${count}).${prefs.format}`;
          return {
            name: uniqueName,
            content: formatSingleOrCombined([nd])
          };
        });

        const zipBlob = buildZipBlob(zipFiles);
        triggerDownload(zipBlob, filename);
        showToast(`ZIP-архив (${zipFiles.length} файлов) скачан`, 'success');
      } else {
        const content = formatSingleOrCombined(notesData);
        const mimeMap = {
          md: 'text/markdown;charset=utf-8',
          txt: 'text/plain;charset=utf-8',
          html: 'text/html;charset=utf-8',
          json: 'application/json;charset=utf-8',
          csv: 'text/csv;charset=utf-8'
        };
        const blob = new Blob([content], { type: mimeMap[prefs.format] || 'text/plain;charset=utf-8' });
        triggerDownload(blob, filename);
        showToast(`Файл «${filename}» скачан`, 'success');
      }
    } catch (err) {
      console.error('Ошибка экспорта:', err);
      showToast('Ошибка при выгрузке заметок', 'error');
      progressWrap.classList.add('hidden');
    } finally {
      isExporting = false;
      syncUiFromPrefs();
    }
  }

  async function executeCopy() {
    const targetNotes = getTargetNotes();
    if (targetNotes.length === 0 || isExporting) return;

    isExporting = true;
    syncUiFromPrefs();

    try {
      const notesData = await loadAllTargetNotes(targetNotes);
      const content = formatSingleOrCombined(notesData);
      await navigator.clipboard.writeText(content);
      showToast('Содержимое скопировано в буфер обмена', 'success');
    } catch (err) {
      console.error('Ошибка копирования:', err);
      showToast('Не удалось скопировать в буфер обмена', 'error');
      progressWrap.classList.add('hidden');
    } finally {
      isExporting = false;
      syncUiFromPrefs();
    }
  }

  // --- События UI ---
  if (editorExportBtn) {
    editorExportBtn.addEventListener('click', () => openExportModal({ scope: 'current' }));
  }

  if (sidebarExportBtn) {
    sidebarExportBtn.addEventListener('click', () => {
      openExportModal({ scope: activeNote ? 'selected' : 'all' });
    });
  }

  closeBtn.addEventListener('click', closeExportModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeExportModal();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeExportModal();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
      if (mainScreen && !mainScreen.classList.contains('hidden')) {
        e.preventDefault();
        openExportModal({ scope: activeNote ? 'current' : 'all' });
      }
    }
  });

  scopeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.export-seg-btn');
    if (!btn || btn.disabled) return;
    prefs.scope = btn.dataset.scope;
    savePrefs();
    syncUiFromPrefs();
    updatePreview();
  });

  notesSearchInput.addEventListener('input', renderNotesChecklist);

  selectAllBtn.addEventListener('click', () => {
    notesList.forEach(n => selectedNoteIds.add(n.id));
    renderNotesChecklist();
    syncUiFromPrefs();
    updatePreview();
  });

  deselectAllBtn.addEventListener('click', () => {
    selectedNoteIds.clear();
    renderNotesChecklist();
    syncUiFromPrefs();
    updatePreview();
  });

  formatGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.export-format-btn');
    if (!btn) return;
    prefs.format = btn.dataset.format;
    savePrefs();
    syncUiFromPrefs();
    updatePreview();
  });

  statusFiltersWrap.addEventListener('change', (e) => {
    const cb = e.target;
    if (!cb || cb.type !== 'checkbox') return;
    const checked = Array.from(statusFiltersWrap.querySelectorAll('input[type="checkbox"]:checked')).map(el => el.value);
    prefs.statuses = checked;
    savePrefs();
    syncUiFromPrefs();
    updatePreview();
  });

  syncFilterBtn.addEventListener('click', () => {
    if (typeof currentFilter === 'string' && currentFilter !== 'all') {
      prefs.statuses = [currentFilter];
    } else {
      prefs.statuses = ['done', 'pending', 'cancelled', 'clear'];
    }
    savePrefs();
    syncUiFromPrefs();
    updatePreview();
  });

  const bindOptionChange = (el, key, isCheckbox = true) => {
    el.addEventListener('change', () => {
      prefs[key] = isCheckbox ? el.checked : el.value;
      savePrefs();
      syncUiFromPrefs();
      updatePreview();
    });
  };

  bindOptionChange(optTitle, 'includeTitle', true);
  bindOptionChange(optDates, 'includeDates', true);
  bindOptionChange(optStats, 'includeStats', true);
  bindOptionChange(optEmpty, 'includeEmptyLines', true);
  bindOptionChange(optMarker, 'markerStyle', false);
  bindOptionChange(optHtmlTheme, 'htmlTheme', false);
  bindOptionChange(optMultiMode, 'multiMode', false);

  htmlViewSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.export-seg-btn');
    if (!btn) return;
    prefs.htmlPreviewMode = btn.dataset.view;
    savePrefs();
    syncUiFromPrefs();
    updatePreview();
  });

  downloadBtn.addEventListener('click', executeDownload);
  copyBtn.addEventListener('click', executeCopy);
})();
