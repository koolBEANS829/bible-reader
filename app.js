/* ============================================================
   Scripture Study — app.js
   Professional Bible study application
   ============================================================ */

'use strict';

// ── Constants ────────────────────────────────────────────────
const BIBLE_API     = 'https://bible-api.com';
const STUDYLIGHT    = 'https://studylight.org/commentaries/eng/bnb';
const CORS_PROXY    = 'https://corsproxy.io/?url=';
const TRANSLATION   = 'kjv';
const CACHE_VERSION = 'v2'; // Bumped for the new structure

// ── Bible book data ──────────────────────────────────────────
const BOOKS = [
  ['genesis','Genesis',50],['exodus','Exodus',40],['leviticus','Leviticus',27],
  ['numbers','Numbers',36],['deuteronomy','Deuteronomy',34],['joshua','Joshua',24],
  ['judges','Judges',21],['ruth','Ruth',4],['1-samuel','1 Samuel',31],
  ['2-samuel','2 Samuel',24],['1-kings','1 Kings',22],['2-kings','2 Kings',25],
  ['1-chronicles','1 Chronicles',29],['2-chronicles','2 Chronicles',36],
  ['ezra','Ezra',10],['nehemiah','Nehemiah',13],['esther','Esther',10],
  ['job','Job',42],['psalms','Psalms',150],['proverbs','Proverbs',31],
  ['ecclesiastes','Ecclesiastes',12],['song-of-solomon','Song of Solomon',8],
  ['isaiah','Isaiah',66],['jeremiah','Jeremiah',52],['lamentations','Lamentations',5],
  ['ezekiel','Ezekiel',48],['daniel','Daniel',12],['hosea','Hosea',14],
  ['joel','Joel',3],['amos','Amos',9],['obadiah','Obadiah',1],
  ['jonah','Jonah',4],['micah','Micah',7],['nahum','Nahum',3],
  ['habakkuk','Habakkuk',3],['zephaniah','Zephaniah',3],['haggai','Haggai',2],
  ['zechariah','Zechariah',14],['malachi','Malachi',4],
  // New Testament
  ['matthew','Matthew',28],['mark','Mark',16],['luke','Luke',24],
  ['john','John',21],['acts','Acts',28],['romans','Romans',16],
  ['1-corinthians','1 Corinthians',16],['2-corinthians','2 Corinthians',13],
  ['galatians','Galatians',6],['ephesians','Ephesians',6],
  ['philippians','Philippians',4],['colossians','Colossians',4],
  ['1-thessalonians','1 Thessalonians',5],['2-thessalonians','2 Thessalonians',3],
  ['1-timothy','1 Timothy',6],['2-timothy','2 Timothy',4],['titus','Titus',3],
  ['philemon','Philemon',1],['hebrews','Hebrews',13],['james','James',5],
  ['1-peter','1 Peter',5],['2-peter','2 Peter',3],['1-john','1 John',5],
  ['2-john','2 John',1],['3-john','3 John',1],['jude','Jude',1],
  ['revelation','Revelation',22],
];

const BOOK_MAP = new Map(BOOKS.map(([slug, name, chapters]) => [slug, { name, chapters }]));

// ── State ────────────────────────────────────────────────────
let currentBook    = null;
let currentChapter = null;

// ── Cache helpers ────────────────────────────────────────────
function cacheKey(type, ...parts) {
  return `${CACHE_VERSION}:${type}:${parts.join(':')}`;
}

function cacheGet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function cacheSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Cache write failed (quota?):', e.message);
  }
}

function getCacheStats() {
  let bible = 0, commentary = 0;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`${CACHE_VERSION}:bible:`))       bible++;
      if (key.startsWith(`${CACHE_VERSION}:commentary:`)) commentary++;
    }
  } catch {}
  return { bible, commentary };
}

function clearCache() {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith(`${CACHE_VERSION}:`))
      .forEach(k => localStorage.removeItem(k));
  } catch {}
  updateCacheBadge();
}

function updateCacheBadge() {
  const badge = document.getElementById('cache-badge');
  if (!badge) return;
  const { bible, commentary } = getCacheStats();
  const total = Math.max(bible, commentary);
  if (total === 0) {
    badge.textContent = '';
    badge.classList.remove('has-cache');
  } else {
    badge.textContent = `${total} cached`;
    badge.classList.add('has-cache');
  }
}

// ── DOM refs ─────────────────────────────────────────────────
const bookSelect       = document.getElementById('book-select');
const chapterSelect    = document.getElementById('chapter-select');
const loadBtn          = document.getElementById('load-btn');
const prevBtn          = document.getElementById('prev-chapter');
const nextBtn          = document.getElementById('next-chapter');
const chapterDisplay   = document.getElementById('chapter-display');
const loadingOverlay   = document.getElementById('loading-overlay');
const errorBanner      = document.getElementById('error-banner');
const errorMsg         = document.getElementById('error-msg');
const welcomeScreen    = document.getElementById('welcome-screen');
const splitReader      = document.getElementById('split-reader');
const bibleContent     = document.getElementById('bible-content');
const commentaryContent= document.getElementById('commentary-content');
const bibleTabLabel    = document.getElementById('bible-tab-label');
const commentaryTabLabel = document.getElementById('commentary-tab-label');
const bibleScroll      = document.getElementById('bible-scroll');
const commentaryScroll = document.getElementById('commentary-scroll');
const statusLeft       = document.getElementById('status-left');

// ── Boot ─────────────────────────────────────────────────────
(function init() {
  populateBookSelect();
  updateCacheBadge();
  initDividerDrag();

  bookSelect.addEventListener('change', onBookChange);
  loadBtn.addEventListener('click', onLoad);
  prevBtn.addEventListener('click', () => stepChapter(-1));
  nextBtn.addEventListener('click', () => stepChapter(+1));

  document.getElementById('cache-clear-btn').addEventListener('click', () => {
    if (confirm('Clear all cached Bible chapters and commentary?')) {
      clearCache();
      setStatus('Cache cleared');
    }
  });

  // Suggestion chips (now .qlink)
  document.querySelectorAll('.qlink').forEach(chip => {
    chip.addEventListener('click', () => {
      const b = chip.dataset.book;
      const c = parseInt(chip.dataset.chapter, 10);
      setBook(b);
      setChapter(c);
      loadChapter(b, c);
    });
  });

  // Browser back / forward
  window.addEventListener('popstate', e => {
    if (e.state) loadChapter(e.state.book, e.state.chapter, false);
  });

  // Restore from URL hash
  restoreFromHash();
})();

function setStatus(msg) {
  statusLeft.textContent = msg;
}

// ── Book / Chapter selectors ─────────────────────────────────
function populateBookSelect() {
  bookSelect.innerHTML = BOOKS.map(([slug, name]) =>
    `<option value="${slug}">${name}</option>`
  ).join('');
  updateChapterOptions(BOOKS[0][0]);
}

function onBookChange() {
  updateChapterOptions(bookSelect.value);
}

function updateChapterOptions(slug) {
  const info = BOOK_MAP.get(slug);
  if (!info) return;
  chapterSelect.innerHTML = Array.from({ length: info.chapters }, (_, i) =>
    `<option value="${i + 1}">${i + 1}</option>`
  ).join('');
}

function setBook(slug) {
  bookSelect.value = slug;
  updateChapterOptions(slug);
}

function setChapter(n) {
  chapterSelect.value = n;
}

// ── Load a chapter ───────────────────────────────────────────
function onLoad() {
  loadChapter(bookSelect.value, parseInt(chapterSelect.value, 10));
}

async function loadChapter(book, chapter, pushState = true) {
  currentBook    = book;
  currentChapter = chapter;

  const bookInfo = BOOK_MAP.get(book);
  if (!bookInfo) return;

  // Update header
  chapterDisplay.textContent = `${bookInfo.name} ${chapter}`;
  prevBtn.disabled = chapter <= 1;
  nextBtn.disabled = chapter >= bookInfo.chapters;

  if (pushState) {
    history.pushState({ book, chapter }, '', `#${book}-${chapter}`);
  }

  // Show loading
  showLoading(true);
  hideError();
  welcomeScreen.classList.add('hidden');
  splitReader.classList.add('hidden');
  setStatus(`Loading ${bookInfo.name} ${chapter}...`);

  try {
    const [bibleData, commentaryMap] = await Promise.all([
      fetchBibleChapter(book, chapter),
      fetchCommentary(book, chapter),
    ]);

    renderBiblePane(bookInfo.name, chapter, bibleData.verses);
    renderCommentaryPane(bookInfo.name, chapter, bibleData.verses, commentaryMap);

    splitReader.classList.remove('hidden');

    // Scroll both panes to top
    bibleScroll.scrollTop = 0;
    commentaryScroll.scrollTop = 0;

    setStatus(`Loaded ${bookInfo.name} ${chapter}`);

  } catch (err) {
    showError(`Failed to load: ${err.message}. Check your connection and try again.`);
    setStatus(`Error loading ${bookInfo.name} ${chapter}`);
    console.error(err);
  } finally {
    showLoading(false);
  }
}

function stepChapter(delta) {
  if (!currentBook || !currentChapter) return;
  const newChapter = currentChapter + delta;
  const bookInfo   = BOOK_MAP.get(currentBook);
  if (!bookInfo || newChapter < 1 || newChapter > bookInfo.chapters) return;
  setBook(currentBook);
  setChapter(newChapter);
  loadChapter(currentBook, newChapter);
}

// ── Bible API ────────────────────────────────────────────────
async function fetchBibleChapter(book, chapter) {
  const key = cacheKey('bible', TRANSLATION, book, chapter);
  const cached = cacheGet(key);
  if (cached) return cached;

  const bookParam = book.replace(/-/g, '+');
  const url = `${BIBLE_API}/${bookParam}+${chapter}?translation=${TRANSLATION}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Bible API ${res.status}`);
  const data = await res.json();
  if (!data.verses || !data.verses.length) throw new Error('No verses returned');

  const compact = { verses: data.verses.map(v => ({ verse: v.verse, text: v.text })) };
  cacheSet(key, compact);
  updateCacheBadge();
  return compact;
}

// ── Commentary scraper ───────────────────────────────────────
async function fetchCommentary(book, chapter) {
  const key = cacheKey('commentary', 'bnb', book, chapter);
  const cached = cacheGet(key);
  if (cached) {
    return new Map(Object.entries(cached).map(([k, v]) => [parseInt(k, 10), v]));
  }

  const targetUrl = `${STUDYLIGHT}/${book}-${chapter}.html`;
  const proxyUrl  = `${CORS_PROXY}${encodeURIComponent(targetUrl)}`;
  const res = await fetch(proxyUrl);
  if (!res.ok) throw new Error(`Commentary fetch ${res.status}`);
  const html = await res.text();

  const map = parseCommentary(html);

  const obj = {};
  map.forEach((v, k) => { obj[k] = v; });
  cacheSet(key, obj);
  updateCacheBadge();
  return map;
}

function parseCommentary(html) {
  const parser = new DOMParser();
  const doc    = parser.parseFromString(html, 'text/html');
  const map    = new Map();

  doc.querySelectorAll('.commentaries-entry-div').forEach(entry => {
    const anchor = entry.querySelector('a.com-number[data-entry]');
    if (!anchor) return;
    const dataEntry = anchor.getAttribute('data-entry');
    const match = dataEntry && dataEntry.match(/^verse-(\d+)/);
    if (!match) return;
    const verseNum = parseInt(match[1], 10);

    const contentNodes = Array.from(entry.childNodes).filter(node => {
      if (node.nodeType === Node.TEXT_NODE) return false;
      if (node.tagName === 'H3') return false;
      if (node.classList && node.classList.contains('return-to-top-div')) return false;
      return true;
    });

    contentNodes.forEach(node => {
      node.querySelectorAll('.scriptRef').forEach(ref => {
        ref.style.color = 'var(--accent)';
        ref.style.fontStyle = 'italic';
        ref.removeAttribute('onclick');
      });
      node.querySelectorAll('span._0000ff').forEach(s => {
        s.style.color = 'var(--accent)';
        s.style.fontStyle = 'italic';
      });
    });

    const innerHtml = contentNodes.map(n => n.outerHTML || '').join('');
    if (innerHtml.trim()) {
      map.set(verseNum, innerHtml);
    }
  });

  return map;
}

// ── Render: Bible pane (top) ─────────────────────────────────
function renderBiblePane(bookName, chapter, verses) {
  bibleTabLabel.textContent = `Scripture — ${bookName} ${chapter} (KJV)`;

  let html = '';
  verses.forEach(({ verse, text }) => {
    html += `
      <div class="b-verse" id="bv-${verse}" data-verse="${verse}">
        <span class="b-num">${verse}</span>
        <span class="b-txt">${escapeHtml(text.trim())}</span>
      </div>`;
  });

  bibleContent.innerHTML = html;

  // Click a verse → scroll commentary to that verse
  bibleContent.querySelectorAll('.b-verse').forEach(el => {
    el.addEventListener('click', () => {
      // remove hl from all
      bibleContent.querySelectorAll('.b-verse.hl').forEach(n => n.classList.remove('hl'));
      commentaryContent.querySelectorAll('.c-entry.hl').forEach(n => n.classList.remove('hl'));

      el.classList.add('hl');

      const v = el.dataset.verse;
      const target = document.getElementById(`cv-${v}`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('hl');
      }
    });
  });
}

// ── Render: Commentary pane (bottom) ─────────────────────────
function renderCommentaryPane(bookName, chapter, verses, commentaryMap) {
  commentaryTabLabel.textContent = `Barnes' Notes — ${bookName} ${chapter}`;

  let html = '';
  verses.forEach(({ verse }) => {
    const commentary = commentaryMap.get(verse);
    html += `
      <div class="c-entry" id="cv-${verse}" data-verse="${verse}">
        <div class="c-head">
          <span class="c-badge">v. ${verse}</span>
          <div class="c-head-line"></div>
        </div>
        <div class="c-body">
          ${commentary || '<p class="c-empty">No commentary for this verse.</p>'}
        </div>
      </div>`;
  });

  commentaryContent.innerHTML = html;

  // Click a commentary entry → scroll bible pane to that verse
  commentaryContent.querySelectorAll('.c-entry').forEach(el => {
    el.addEventListener('click', () => {
      // remove hl from all
      bibleContent.querySelectorAll('.b-verse.hl').forEach(n => n.classList.remove('hl'));
      commentaryContent.querySelectorAll('.c-entry.hl').forEach(n => n.classList.remove('hl'));

      el.classList.add('hl');

      const v = el.dataset.verse;
      const target = document.getElementById(`bv-${v}`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('hl');
      }
    });
  });
}

// ── Draggable divider ────────────────────────────────────────
function initDividerDrag() {
  const divider = document.getElementById('split-divider');
  const biblePane = document.getElementById('bible-pane');
  const commentaryPane = document.getElementById('commentary-pane');

  let dragging = false;
  let startY   = 0;
  let startBibleH = 0;
  let containerH  = 0;

  divider.addEventListener('mousedown', onStart);
  divider.addEventListener('touchstart', onStart, { passive: false });

  function onStart(e) {
    e.preventDefault();
    dragging = true;
    startY = e.type === 'touchstart' ? e.touches[0].clientY : e.clientY;
    startBibleH = biblePane.getBoundingClientRect().height;
    containerH  = splitReader.getBoundingClientRect().height - divider.offsetHeight;

    document.addEventListener('mousemove', onMove);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('mouseup', onEnd);
    document.addEventListener('touchend', onEnd);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }

  function onMove(e) {
    if (!dragging) return;
    e.preventDefault();
    const y = e.type === 'touchmove' ? e.touches[0].clientY : e.clientY;
    const delta = y - startY;
    const newBibleH = Math.max(80, Math.min(containerH - 80, startBibleH + delta));
    const pct = (newBibleH / containerH) * 100;
    biblePane.style.flex = `0 0 ${pct}%`;
    commentaryPane.style.flex = `0 0 ${100 - pct}%`;
  }

  function onEnd() {
    dragging = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('mouseup', onEnd);
    document.removeEventListener('touchend', onEnd);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }
}

// ── Helpers ──────────────────────────────────────────────────
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showLoading(on) {
  loadingOverlay.classList.toggle('hidden', !on);
  loadBtn.disabled = on;
}

function hideError() { errorBanner.classList.add('hidden'); }

function showError(msg) {
  errorMsg.textContent = msg;
  errorBanner.classList.remove('hidden');
}

function restoreFromHash() {
  const hash = location.hash.replace('#', '');
  if (!hash) return;
  const parts = hash.split('-');
  const chapter = parseInt(parts[parts.length - 1], 10);
  if (!chapter) return;
  const bookSlug = parts.slice(0, -1).join('-');
  if (!BOOK_MAP.has(bookSlug)) return;
  setBook(bookSlug);
  setChapter(chapter);
  loadChapter(bookSlug, chapter, false);
}
