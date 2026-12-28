/* APP Tô màu — ứng dụng tô màu tương tác cho bé */
(function () {
  'use strict';

  const DATA = window.APP_DATA || { pages: [], topics: [] };
  const STORAGE_DONE = 'app-to-mau-done-v1';
  const STORAGE_SOUND = 'app-to-mau-sound-v1';

  const PALETTE = [
    { name: 'Đỏ', hex: '#FF4D4D' },
    { name: 'Cam', hex: '#FF9F1C' },
    { name: 'Vàng', hex: '#FFD93D' },
    { name: 'Xanh lá', hex: '#5FBF6A' },
    { name: 'Xanh lá nhạt', hex: '#A8E6A3' },
    { name: 'Xanh dương', hex: '#4A90D9' },
    { name: 'Xanh da trời', hex: '#8FD3F4' },
    { name: 'Tím', hex: '#B388EB' },
    { name: 'Hồng', hex: '#FF8FAB' },
    { name: 'Nâu', hex: '#A9714B' },
    { name: 'Kem', hex: '#FFE8C2' },
    { name: 'Xám', hex: '#9AA5B1' },
    { name: 'Đen', hex: '#222222' },
    { name: 'Trắng', hex: '#FFFFFF' },
    { name: 'Xanh ngọc', hex: '#2EC4B6' },
    { name: 'Hồng đậm', hex: '#E85D8A' },
  ];

  const $ = (id) => document.getElementById(id);
  const galleryView = $('galleryView');
  const colorView = $('colorView');
  const galleryGrid = $('galleryGrid');
  const galleryEmpty = $('galleryEmpty');
  const topicChips = $('topicChips');
  const pageTitle = $('pageTitle');
  const canvas = $('colorCanvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const lineCanvas = $('lineCanvas');
  const lineCtx = lineCanvas.getContext('2d', { willReadFrequently: true });
  const brushCursor = $('brushCursor');
  const brushHand = $('brushHand');
  const brushCircle = $('brushCircle');
  const fillCursor = $('fillCursor');
  const fillBucket = $('fillBucket');
  const eraseCursor = $('eraseCursor');
  const eraseIcon = $('eraseIcon');
  const eraseCircle = $('eraseCircle');
  const canvasWrap = $('canvasWrap');
  const canvasArea = $('canvasArea');
  const playArea = $('playArea');
  const canvasLoading = $('canvasLoading');
  const refImg = $('refImg');
  const refModal = $('refModal');
  const refModalImg = $('refModalImg');
  const refModalTitle = $('refModalTitle');
  const printModal = $('printModal');
  const printTitle = $('printTitle');
  const printMain = $('printMain');
  const printSample = $('printSample');
  const printArea = $('printArea');
  const printPageStyle = $('printPageStyle');
  const btnOrientPortrait = $('btnOrientPortrait');
  const btnOrientLandscape = $('btnOrientLandscape');
  const paletteEl = $('palette');
  const currentColorDot = $('currentColorDot');
  const currentColorName = $('currentColorName');
  const doneCount = $('doneCount');
  const totalCount = $('totalCount');
  const btnSound = $('btnSound');
  const btnFill = $('btnFill');
  const btnBrush = $('btnBrush');
  const btnErase = $('btnErase');
  const toolBar = $('toolBar');
  const brushSizeWrap = $('brushSizeWrap');
  const brushSize = $('brushSize');
  const btnPrev = $('btnPrev');
  const btnNext = $('btnNext');
  const toastEl = $('toast');

  const state = {
    topic: 'all',
    filtered: DATA.pages.slice(),
    current: null,
    currentIndex: -1,
    bwImg: null,
    lineMask: null,
    pointer: null,
    tool: 'fill',
    color: PALETTE[0].hex,
    brushSize: 18,
    eraseSize: 28,
    undo: [],
    done: new Set(),
    sound: true,
    selftest: false,
    printOrientation: 'portrait',
  };

  let drawing = false;
  let lastX = 0;
  let lastY = 0;
  let audioCtx = null;
  let toastTimer = null;

  /* ---------- helpers ---------- */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function playTone(freq, dur, type, vol) {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.value = vol || 0.06;
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* ignore audio errors */ }
  }

  function loadDone() {
    try {
      const raw = localStorage.getItem(STORAGE_DONE);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function updateProgress() {
    doneCount.textContent = state.done.size;
    totalCount.textContent = DATA.pages.length;
  }

  /* ---------- gallery ---------- */
  function renderChips() {
    const counts = {};
    for (const p of DATA.pages) counts[p.topic] = (counts[p.topic] || 0) + 1;
    const items = [{ id: 'all', name: 'Tất cả', count: DATA.pages.length }]
      .concat(DATA.topics.map((t) => ({ id: t.id, name: t.name, count: counts[t.id] || 0 })));
    topicChips.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (state.topic === it.id ? ' active' : '');
      b.dataset.topic = it.id;
      b.textContent = it.name + ' (' + it.count + ')';
      b.addEventListener('click', () => {
        state.topic = it.id;
        renderChips();
        renderGallery();
      });
      topicChips.appendChild(b);
    }
  }

  function renderGallery() {
    const pages = state.topic === 'all' ? DATA.pages : DATA.pages.filter((p) => p.topic === state.topic);
    state.filtered = pages;
    galleryGrid.innerHTML = '';
    galleryEmpty.hidden = pages.length > 0;
    for (const p of pages) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'page-card' + (state.done.has(p.id) ? ' done' : '');
      card.dataset.id = p.id;
      card.innerHTML =
        '<span class="thumb-wrap">' +
        '<img src="' + p.thumb + '" alt="' + escapeHtml(p.title) + '" loading="lazy">' +
        '<span class="done-star" aria-hidden="true">⭐</span>' +
        '</span>' +
        '<span class="card-title">' + escapeHtml(p.title) + '</span>' +
        '<span class="card-topic">' + escapeHtml(p.topicName) + '</span>';
      card.addEventListener('click', () => openPage(p));
      galleryGrid.appendChild(card);
    }
  }

  /* ---------- coloring view ---------- */
  function fitCanvas() {
    if (!state.bwImg || !canvasArea || !canvasWrap) return;
    const ar = state.bwImg.naturalWidth / state.bwImg.naturalHeight;
    const wide = window.matchMedia('(min-width: 901px)').matches;
    if (wide && playArea) {
      const playRect = playArea.getBoundingClientRect();
      if (playRect.width <= 0 || playRect.height <= 0) return;
      const sampleMin = 240;
      const gap = 10;
      const availW = Math.max(120, playRect.width - sampleMin - gap);
      const availH = playRect.height;
      let w = availW;
      let h = w / ar;
      if (h > availH) {
        h = availH;
        w = h * ar;
      }
      w = Math.max(1, Math.floor(w));
      h = Math.max(1, Math.floor(h));
      canvasWrap.style.width = w + 'px';
      canvasWrap.style.height = h + 'px';
      canvasArea.style.flex = '0 0 ' + w + 'px';
      canvasArea.style.width = w + 'px';
    } else {
      canvasArea.style.flex = '1 1 auto';
      canvasArea.style.width = '';
      const area = canvasArea.getBoundingClientRect();
      if (area.width <= 0 || area.height <= 0) return;
      let w = area.width;
      let h = w / ar;
      if (h > area.height) {
        h = area.height;
        w = h * ar;
      }
      canvasWrap.style.width = Math.max(1, Math.floor(w)) + 'px';
      canvasWrap.style.height = Math.max(1, Math.floor(h)) + 'px';
    }
  }

  function openPage(page) {
    state.current = page;
    state.currentIndex = state.filtered.findIndex((p) => p.id === page.id);
    state.undo = [];
    drawing = false;
    hideBrushCursor();
    hideFillCursor();
    hideEraseCursor();
    galleryView.hidden = true;
    colorView.hidden = false;
    toolBar.hidden = false;
    pageTitle.textContent = page.title;
    refImg.src = page.color;
    refModalImg.src = page.color;
    refModalTitle.textContent = 'Mẫu màu: ' + page.title;
    updateNav();
    canvasLoading.hidden = false;
    canvasLoading.textContent = 'Đang mở tranh...';
    const img = new Image();
    img.onload = () => {
      if (!state.current || state.current.id !== page.id) return;
      state.bwImg = img;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      lineCanvas.width = img.naturalWidth;
      lineCanvas.height = img.naturalHeight;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      lineCtx.clearRect(0, 0, lineCanvas.width, lineCanvas.height);
      lineCtx.drawImage(img, 0, 0);
      const lineData = lineCtx.getImageData(0, 0, lineCanvas.width, lineCanvas.height);
      const ld = lineData.data;
      const mask = new Uint8Array(lineCanvas.width * lineCanvas.height);
      for (let i = 0, p = 0; i < ld.length; i += 4, p++) {
        const lum = 0.299 * ld[i] + 0.587 * ld[i + 1] + 0.114 * ld[i + 2];
        const alpha = 255 - lum;
        ld[i] = 0;
        ld[i + 1] = 0;
        ld[i + 2] = 0;
        ld[i + 3] = alpha;
        mask[p] = alpha > 128 ? 1 : 0;
      }
      lineCtx.putImageData(lineData, 0, 0);
      state.lineMask = mask;
      canvasLoading.hidden = true;
      fitCanvas();
      requestAnimationFrame(fitCanvas);
      maybeSelfTest();
    };
    img.onerror = () => {
      canvasLoading.textContent = 'Không mở được tranh. Bé thử lại nhé!';
    };
    img.src = page.bw;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateNav() {
    btnPrev.disabled = state.currentIndex <= 0;
    btnNext.disabled = state.currentIndex < 0 || state.currentIndex >= state.filtered.length - 1;
  }

  function goPrev() {
    if (state.currentIndex > 0) openPage(state.filtered[state.currentIndex - 1]);
  }

  function goNext() {
    if (state.currentIndex >= 0 && state.currentIndex < state.filtered.length - 1) {
      openPage(state.filtered[state.currentIndex + 1]);
    }
  }

  function showGallery() {
    colorView.hidden = true;
    galleryView.hidden = false;
    toolBar.hidden = true;
    state.current = null;
    state.bwImg = null;
    state.undo = [];
    hideBrushCursor();
    hideFillCursor();
    hideEraseCursor();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- canvas tools ---------- */
  function canvasPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    let x = Math.floor(((ev.clientX - rect.left) * canvas.width) / rect.width);
    let y = Math.floor(((ev.clientY - rect.top) * canvas.height) / rect.height);
    x = Math.max(0, Math.min(canvas.width - 1, x));
    y = Math.max(0, Math.min(canvas.height - 1, y));
    return { x, y };
  }

  function updateBrushCursorAt(x, y) {
    if (!state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const scale = rect.width / canvas.width;
    const d = Math.max(4, state.brushSize * scale);
    const handSize = Math.max(56, Math.min(96, rect.width * 0.12));
    const tipOffset = (13.6 / 64) * handSize;
    brushCircle.style.width = d + 'px';
    brushCircle.style.height = d + 'px';
    brushCircle.style.left = (x - d / 2) + 'px';
    brushCircle.style.top = (y - d / 2) + 'px';
    brushHand.style.width = handSize + 'px';
    brushHand.style.height = handSize + 'px';
    brushHand.style.left = (x - tipOffset) + 'px';
    brushHand.style.top = (y - tipOffset) + 'px';
    brushCursor.hidden = false;
  }

  function updateBrushCursor(ev) {
    if (state.tool !== 'brush' || !state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      hideBrushCursor();
      return;
    }
    state.pointer = { x, y };
    updateBrushCursorAt(x, y);
  }

  function hideBrushCursor() {
    brushCursor.hidden = true;
    if (state.tool === 'brush') state.pointer = null;
  }

  function updateFillCursorAt(x, y) {
    if (!state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const size = Math.max(56, Math.min(84, rect.width * 0.1));
    const tipX = size * 0.5;
    const tipY = size;
    fillBucket.style.width = size + 'px';
    fillBucket.style.height = size + 'px';
    fillBucket.style.left = (x - tipX) + 'px';
    fillBucket.style.top = (y - tipY) + 'px';
    fillCursor.hidden = false;
  }

  function updateFillCursor(ev) {
    if (state.tool !== 'fill' || !state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      hideFillCursor();
      return;
    }
    state.pointer = { x, y };
    updateFillCursorAt(x, y);
  }

  function hideFillCursor() {
    fillCursor.hidden = true;
    if (state.tool === 'fill') state.pointer = null;
  }

  function updateEraseCursorAt(x, y) {
    if (!state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const scale = rect.width / canvas.width;
    const d = Math.max(4, state.eraseSize * scale);
    const size = Math.max(48, Math.min(84, rect.width * 0.1));
    eraseCircle.style.width = d + 'px';
    eraseCircle.style.height = d + 'px';
    eraseCircle.style.left = (x - d / 2) + 'px';
    eraseCircle.style.top = (y - d / 2) + 'px';
    eraseIcon.style.width = size + 'px';
    eraseIcon.style.height = size + 'px';
    eraseIcon.style.left = (x - size / 2) + 'px';
    eraseIcon.style.top = (y - size / 2) + 'px';
    eraseCursor.hidden = false;
  }

  function updateEraseCursor(ev) {
    if (state.tool !== 'erase' || !state.bwImg) return;
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      hideEraseCursor();
      return;
    }
    state.pointer = { x, y };
    updateEraseCursorAt(x, y);
  }

  function hideEraseCursor() {
    eraseCursor.hidden = true;
    if (state.tool === 'erase') state.pointer = null;
  }

  function updateActiveCursor(ev) {
    if (state.tool === 'brush') updateBrushCursor(ev);
    else if (state.tool === 'fill') updateFillCursor(ev);
    else if (state.tool === 'erase') updateEraseCursor(ev);
  }

  function pushUndo() {
    try {
      if (state.undo.length >= 8) state.undo.shift();
      state.undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      return true;
    } catch (e) {
      showToast('Không đọc được tranh. Hãy mở app bằng start.bat nhé!');
      return false;
    }
  }

  function undo() {
    if (!state.undo.length) {
      showToast('Chưa có gì để hoàn tác');
      return;
    }
    const snap = state.undo.pop();
    ctx.putImageData(snap, 0, 0);
    playTone(380, 0.08);
  }

  function resetCanvas() {
    if (!state.bwImg) return;
    pushUndo();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    playTone(440, 0.1);
  }

  function floodFill(x, y, hex) {
    const w = canvas.width;
    const h = canvas.height;
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    let img;
    try {
      img = ctx.getImageData(0, 0, w, h);
    } catch (e) {
      showToast('Không đọc được tranh. Hãy mở app bằng start.bat nhé!');
      return false;
    }
    const data = img.data;
    const start = (y * w + x) * 4;
    const tr = data[start];
    const tg = data[start + 1];
    const tb = data[start + 2];
    if (state.lineMask && state.lineMask[y * w + x]) return false; // line art
    const rgb = hexToRgb(hex);
    const fr = rgb[0], fg = rgb[1], fb = rgb[2];
    if (Math.abs(tr - fr) < 8 && Math.abs(tg - fg) < 8 && Math.abs(tb - fb) < 8) return false;
    const tol = 40;
    const visited = new Uint8Array(w * h);
    const stack = [x, y];
    const match = (px, py) => {
      if (state.lineMask && state.lineMask[py * w + px]) return false;
      const p = (py * w + px) * 4;
      if (visited[py * w + px]) return false;
      return Math.abs(data[p] - tr) <= tol && Math.abs(data[p + 1] - tg) <= tol && Math.abs(data[p + 2] - tb) <= tol;
    };
    while (stack.length) {
      const cy = stack.pop();
      const cx = stack.pop();
      let lx = cx;
      while (lx >= 0 && match(lx, cy)) lx--;
      lx++;
      let rx = cx;
      while (rx < w && match(rx, cy)) rx++;
      rx--;
      if (lx > rx) continue;
      for (let i = lx; i <= rx; i++) {
        const p = (cy * w + i) * 4;
        data[p] = fr;
        data[p + 1] = fg;
        data[p + 2] = fb;
        data[p + 3] = 255;
        visited[cy * w + i] = 1;
      }
      for (const ny of [cy - 1, cy + 1]) {
        if (ny < 0 || ny >= h) continue;
        let inSpan = false;
        for (let i = lx; i <= rx; i++) {
          if (match(i, ny)) {
            if (!inSpan) {
              stack.push(i, ny);
              inSpan = true;
            }
          } else {
            inSpan = false;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return true;
  }

  function startStroke(ev) {
    const p = canvasPoint(ev);
    pushUndo();
    drawing = true;
    lastX = p.x;
    lastY = p.y;
    ctx.fillStyle = state.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, state.brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  }

  function moveStroke(ev) {
    if (!drawing) return;
    const p = canvasPoint(ev);
    ctx.strokeStyle = state.color;
    ctx.lineWidth = state.brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastX = p.x;
    lastY = p.y;
  }

  function endStroke(ev) {
    if (!drawing) return;
    drawing = false;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  }

  function eraseStroke(ev, start) {
    if (start) pushUndo();
    const p = canvasPoint(ev);
    const size = state.eraseSize;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    if (start) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      lastX = p.x;
      lastY = p.y;
      drawing = true;
    } else {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      lastX = p.x;
      lastY = p.y;
    }
    ctx.restore();
  }

  function setTool(tool) {
    state.tool = tool;
    btnFill.classList.toggle('active', tool === 'fill');
    btnBrush.classList.toggle('active', tool === 'brush');
    btnErase.classList.toggle('active', tool === 'erase');
    btnFill.setAttribute('aria-pressed', tool === 'fill' ? 'true' : 'false');
    btnBrush.setAttribute('aria-pressed', tool === 'brush' ? 'true' : 'false');
    btnErase.setAttribute('aria-pressed', tool === 'erase' ? 'true' : 'false');
    brushSizeWrap.hidden = tool !== 'brush' && tool !== 'erase';
    brushSize.value = tool === 'erase' ? String(state.eraseSize) : String(state.brushSize);
    canvas.classList.toggle('brush-mode', tool === 'brush' || tool === 'erase');
    hideBrushCursor();
    hideFillCursor();
    hideEraseCursor();
  }

  function renderPalette() {
    paletteEl.innerHTML = '';
    for (const c of PALETTE) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (state.color === c.hex ? ' selected' : '');
      b.style.background = c.hex;
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.addEventListener('click', () => {
        state.color = c.hex;
        currentColorDot.style.background = c.hex;
        currentColorName.textContent = c.name;
        brushCursor.style.setProperty('--pen-color', c.hex);
        fillCursor.style.setProperty('--fill-color', c.hex);
        renderPalette();
        playTone(700, 0.05);
      });
      paletteEl.appendChild(b);
    }
  }

  function markDone(page) {
    if (state.done.has(page.id)) return;
    state.done.add(page.id);
    try { localStorage.setItem(STORAGE_DONE, JSON.stringify(Array.from(state.done))); } catch (e) { /* ignore */ }
    updateProgress();
    const card = galleryGrid.querySelector('.page-card[data-id="' + page.id + '"]');
    if (card) card.classList.add('done');
  }

  function composeCanvas() {
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const octx = out.getContext('2d');
    octx.fillStyle = '#fff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(canvas, 0, 0);
    octx.drawImage(lineCanvas, 0, 0);
    return out;
  }

  function saveCanvas() {
    if (!state.current) return;
    try {
      composeCanvas().toBlob((blob) => {
        if (!blob) {
          showToast('Chưa lưu được, bé thử lại nhé!');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'to-mau-' + state.current.id + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        markDone(state.current);
        showToast('Đã lưu tranh! Bé giỏi quá! 🎉');
        playTone(660, 0.12);
        setTimeout(() => playTone(880, 0.16), 120);
      }, 'image/png');
    } catch (e) {
      showToast('Không lưu được tranh. Hãy mở app bằng start.bat nhé!');
    }
  }

  function openRefModal() {
    if (!state.current) return;
    refModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function openPrintModal() {
    if (!state.current) {
      showToast('Hãy chọn một tranh để in nhé!');
      return;
    }
    printModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    refModal.hidden = true;
    printModal.hidden = true;
    document.body.style.overflow = '';
  }

  function waitImage(img) {
    return new Promise((resolve) => {
      if (img.complete && img.naturalWidth > 0) {
        resolve();
        return;
      }
      const done = () => {
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
        resolve();
      };
      img.addEventListener('load', done);
      img.addEventListener('error', done);
    });
  }

  function applyPrintOrientation(orientation) {
    const landscape = orientation === 'landscape';
    printArea.classList.toggle('landscape', landscape);
    printPageStyle.textContent = '@page { size: A4 ' + (landscape ? 'landscape' : 'portrait') + '; margin: 12mm; }';
  }

  function setPrintOrientation(orientation) {
    state.printOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
    applyPrintOrientation(state.printOrientation);
    btnOrientPortrait.classList.toggle('active', state.printOrientation === 'portrait');
    btnOrientLandscape.classList.toggle('active', state.printOrientation === 'landscape');
    btnOrientPortrait.setAttribute('aria-pressed', state.printOrientation === 'portrait' ? 'true' : 'false');
    btnOrientLandscape.setAttribute('aria-pressed', state.printOrientation === 'landscape' ? 'true' : 'false');
  }

  async function printCurrent(mode, orientation) {
    if (!state.current) return;
    applyPrintOrientation(orientation || state.printOrientation);
    const page = state.current;
    printTitle.textContent = page.title;
    printSample.src = page.color;
    if (mode === 'bw') {
      printMain.src = page.bw;
    } else {
      printMain.src = composeCanvas().toDataURL('image/png');
    }
    await Promise.all([waitImage(printMain), waitImage(printSample)]);
    window.print();
  }

  function updateSoundBtn() {
    btnSound.textContent = state.sound ? '🔊' : '🔇';
  }

  /* ---------- self-test hook (?selftest=fill) ---------- */
  function maybeSelfTest() {
    if (!state.selftest) return;
    setTimeout(() => {
      try {
        const w = canvas.width;
        const h = canvas.height;
        const img = ctx.getImageData(0, 0, w, h);
        let found = null;
        for (let y = Math.floor(h * 0.15); y < h * 0.85 && !found; y += 5) {
          for (let x = Math.floor(w * 0.15); x < w * 0.85; x += 5) {
            const p = (y * w + x) * 4;
            if (img.data[p] > 240 && img.data[p + 1] > 240 && img.data[p + 2] > 240 && (!state.lineMask || !state.lineMask[y * w + x])) {
              found = [x, y];
              break;
            }
          }
        }
        if (!found) {
          document.title = 'SELFTEST FAIL no-white';
          return;
        }
        const ok = floodFill(found[0], found[1], '#FF4D4D');
        const after = ctx.getImageData(found[0], found[1], 1, 1).data;
        const pass = ok && after[0] > 200 && after[1] < 120 && after[2] < 120;
        document.title = 'SELFTEST ' + (pass ? 'PASS' : 'FAIL');
      } catch (e) {
        document.title = 'SELFTEST ERROR ' + e.message;
      }
    }, 300);
  }

  /* ---------- events ---------- */
  function bindEvents() {
    $('btnHome').addEventListener('click', showGallery);
    $('btnBack').addEventListener('click', showGallery);
    btnPrev.addEventListener('click', goPrev);
    btnNext.addEventListener('click', goNext);
    btnFill.addEventListener('click', () => setTool('fill'));
    btnBrush.addEventListener('click', () => setTool('brush'));
    btnErase.addEventListener('click', () => setTool('erase'));
    brushSize.addEventListener('input', (e) => {
      const value = Number(e.target.value);
      if (state.tool === 'erase') {
        state.eraseSize = value;
        if (state.pointer) updateEraseCursorAt(state.pointer.x, state.pointer.y);
      } else {
        state.brushSize = value;
        if (state.tool === 'brush' && state.pointer) updateBrushCursorAt(state.pointer.x, state.pointer.y);
      }
    });
    $('btnUndo').addEventListener('click', undo);
    $('btnReset').addEventListener('click', resetCanvas);
    $('btnSave').addEventListener('click', saveCanvas);
    $('btnPrint').addEventListener('click', openPrintModal);
    $('btnPrintColor').addEventListener('click', () => { closeModal(); printCurrent('color', state.printOrientation); });
    $('btnPrintBw').addEventListener('click', () => { closeModal(); printCurrent('bw', state.printOrientation); });
    btnOrientPortrait.addEventListener('click', () => setPrintOrientation('portrait'));
    btnOrientLandscape.addEventListener('click', () => setPrintOrientation('landscape'));
    $('refOverlay').addEventListener('click', openRefModal);
    window.addEventListener('resize', () => { hideBrushCursor(); hideFillCursor(); hideEraseCursor(); fitCanvas(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { hideBrushCursor(); hideFillCursor(); hideEraseCursor(); fitCanvas(); }, 200));
    btnSound.addEventListener('click', () => {
      state.sound = !state.sound;
      try { localStorage.setItem(STORAGE_SOUND, state.sound ? '1' : '0'); } catch (e) { /* ignore */ }
      updateSoundBtn();
      if (state.sound) playTone(660, 0.08);
    });

    document.querySelectorAll('[data-close]').forEach((el) => {
      el.addEventListener('click', closeModal);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (state.current) {
          printCurrent('color', state.printOrientation);
        } else {
          showToast('Hãy mở một tranh rồi bấm Ctrl+P để in nhé!');
        }
      }
    });
    window.addEventListener('beforeprint', () => {
      if (!state.current) return;
      applyPrintOrientation(state.printOrientation);
      printTitle.textContent = state.current.title;
      printSample.src = state.current.color;
      printMain.src = composeCanvas().toDataURL('image/png');
    });

    canvas.addEventListener('pointerdown', (ev) => {
      if (!state.current) return;
      ev.preventDefault();
      updateActiveCursor(ev);
      if (state.tool === 'fill') {
        const p = canvasPoint(ev);
        const pushed = pushUndo();
        const ok = floodFill(p.x, p.y, state.color);
        if (ok) {
          playTone(520, 0.1);
        } else if (pushed) {
          state.undo.pop();
        }
      } else if (state.tool === 'erase') {
        eraseStroke(ev, true);
        try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        playTone(300, 0.05);
      } else {
        startStroke(ev);
      }
    });
    canvas.addEventListener('pointermove', (ev) => {
      updateActiveCursor(ev);
      if (state.tool === 'brush') moveStroke(ev);
      else if (state.tool === 'erase' && drawing) eraseStroke(ev, false);
    });
    canvas.addEventListener('pointerup', (ev) => {
      endStroke(ev);
      if (ev.pointerType === 'touch') {
        hideBrushCursor();
        hideFillCursor();
        hideEraseCursor();
      }
    });
    canvas.addEventListener('pointercancel', (ev) => {
      endStroke(ev);
      hideBrushCursor();
      hideFillCursor();
      hideEraseCursor();
    });
    canvas.addEventListener('pointerenter', (ev) => {
      updateActiveCursor(ev);
    });
    canvas.addEventListener('pointerleave', () => {
      hideBrushCursor();
      hideFillCursor();
      hideEraseCursor();
    });
  }

  /* ---------- init ---------- */
  function init() {
    state.done = new Set(loadDone());
    try {
      const s = localStorage.getItem(STORAGE_SOUND);
      if (s === '0') state.sound = false;
    } catch (e) { /* ignore */ }
    updateProgress();
    renderChips();
    renderGallery();
    renderPalette();
    updateSoundBtn();
    setTool('fill');
    currentColorDot.style.background = state.color;
    currentColorName.textContent = PALETTE[0].name;
    brushCursor.style.setProperty('--pen-color', state.color);
    fillCursor.style.setProperty('--fill-color', state.color);
    bindEvents();

    const params = new URLSearchParams(location.search);
    state.selftest = params.get('selftest') === 'fill';
    const printParam = params.get('print');
    setPrintOrientation(printParam === 'landscape' ? 'landscape' : 'portrait');
    if (params.get('debug') === '1') {
      setTimeout(() => {
        document.title = 'W=' + window.innerWidth + ' SW=' + document.documentElement.scrollWidth + ' BW=' + document.body.scrollWidth;
      }, 1200);
    }
    const topic = params.get('topic');
    if (topic && (topic === 'all' || DATA.topics.some((t) => t.id === topic))) {
      state.topic = topic;
      renderChips();
      renderGallery();
    }
    const pageId = params.get('page');
    if (pageId) {
      const page = DATA.pages.find((p) => p.id === pageId);
      if (page) {
        if (state.topic !== 'all' && page.topic !== state.topic) {
          state.topic = 'all';
          renderChips();
          renderGallery();
        }
        openPage(page);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
