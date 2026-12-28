// Kiểm thử nội bộ APP Tô màu bằng Edge headless + Chrome DevTools Protocol.
// Chạy: node tests/e2e.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 5190;
const CDP_PORT = 9222;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        const hs = this.handlers.get(msg.method) || [];
        for (const h of hs) h(msg.params);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
  close() {
    try { this.ws.close(); } catch (e) { /* ignore */ }
  }
}

async function waitHttp(url, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('Timeout waiting for ' + url);
}

async function main() {
  const server = spawn(process.execPath, ['serve.mjs'], { cwd: APP_DIR, stdio: 'ignore' });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'edgeprof-e2e-'));
  const edge = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, `--remote-debugging-port=${CDP_PORT}`, '--window-size=1280,900',
    'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  const results = [];
  const consoleErrors = [];

  try {
    await waitHttp(BASE + '/');
    await waitHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    if (!pageTarget) throw new Error('No page target');
    cdp = new CDP(pageTarget.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});

    cdp.on('Runtime.exceptionThrown', (p) => {
      consoleErrors.push('EXCEPTION: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') consoleErrors.push('CONSOLE: ' + p.args.map((a) => a.value || a.description || '').join(' '));
    });

    async function evalJS(expression) {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) {
        throw new Error('JS exception: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      }
      return r.result.value;
    }

    async function waitFor(fn, timeout = 8000, interval = 100) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (await fn()) return true;
        await sleep(interval);
      }
      throw new Error('Timeout in waitFor');
    }

    async function navigate(url) {
      const loaded = new Promise((resolve) => cdp.on('Page.loadEventFired', resolve));
      await cdp.send('Page.navigate', { url });
      await loaded;
      await waitFor(() => evalJS('document.readyState === "complete" && !!window.APP_DATA'));
      await sleep(300);
    }

    async function screenshot(name) {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
    }

    async function test(name, fn) {
      try {
        const detail = await fn();
        results.push({ name, ok: true, detail: detail || '' });
        console.log('PASS', name, detail || '');
      } catch (e) {
        results.push({ name, ok: false, detail: e.message });
        console.log('FAIL', name, '-', e.message);
      }
    }

    // ---------- tests ----------
    await navigate(BASE + '/');

    await test('data-integrity', async () => {
      const r = await evalJS(`(() => {
        const d = window.APP_DATA;
        const bad = d.pages.filter(p => !p.id || !p.title || !p.topic || !p.bw || !p.color || !p.thumb);
        return { pages: d.pages.length, topics: d.topics.length, bad: bad.length };
      })()`);
      if (r.pages !== 202) throw new Error('pages=' + r.pages);
      if (r.topics !== 20) throw new Error('topics=' + r.topics);
      if (r.bad !== 0) throw new Error('bad pages=' + r.bad);
      return `${r.pages} pages, ${r.topics} topics`;
    });

    await test('assets-all-load', async () => {
      const r = await evalJS(`(async () => {
        const d = window.APP_DATA;
        const urls = [];
        for (const p of d.pages) urls.push(p.bw, p.color, p.thumb);
        const res = await Promise.all(urls.map(async (u) => {
          try { const r = await fetch(u, { method: 'HEAD' }); return r.ok; } catch (e) { return false; }
        }));
        const bad = urls.filter((u, i) => !res[i]);
        return { total: urls.length, bad: bad.slice(0, 5), badCount: bad.length };
      })()`);
      if (r.badCount !== 0) throw new Error('bad assets: ' + r.bad.join(', '));
      return `${r.total} asset URLs OK`;
    });

    await test('assets-decode', async () => {
      const r = await evalJS(`(async () => {
        const d = window.APP_DATA;
        const urls = [];
        for (const p of d.pages) urls.push(p.bw, p.color);
        const results = await Promise.all(urls.map((u) => new Promise((res) => {
          const im = new Image();
          im.onload = () => res(im.naturalWidth > 0);
          im.onerror = () => res(false);
          im.src = u;
        })));
        return { total: urls.length, bad: urls.filter((u, i) => !results[i]).slice(0, 5), badCount: results.filter((x) => !x).length };
      })()`);
      if (r.badCount) throw new Error('decode failed: ' + r.bad.join(', '));
      return `${r.total} images decoded`;
    });

    await test('gallery-render', async () => {
      const r = await evalJS(`({
        cards: document.querySelectorAll('.page-card').length,
        chips: document.querySelectorAll('.chip').length,
        total: document.getElementById('totalCount').textContent,
      })`);
      if (r.cards !== 202) throw new Error('cards=' + r.cards);
      if (r.chips !== 21) throw new Error('chips=' + r.chips);
      if (r.total !== '202') throw new Error('total=' + r.total);
      return `${r.cards} cards, ${r.chips} chips`;
    });

    await test('topic-filter', async () => {
      const r = await evalJS(`(() => {
        const chip = document.querySelector('.chip[data-topic="trai-cay"]');
        chip.click();
        const filtered = document.querySelectorAll('.page-card').length;
        document.querySelector('.chip[data-topic="all"]').click();
        const all = document.querySelectorAll('.page-card').length;
        return { filtered, all };
      })()`);
      if (r.filtered !== 8) throw new Error('trai-cay cards=' + r.filtered);
      if (r.all !== 202) throw new Error('all cards=' + r.all);
      return `trai-cay=${r.filtered}, all=${r.all}`;
    });

    await test('topic-url-filter', async () => {
      await navigate(BASE + '/?topic=trai-cay');
      const r = await evalJS(`({
        cards: document.querySelectorAll('.page-card').length,
        active: document.querySelector('.chip.active') ? document.querySelector('.chip.active').dataset.topic : null,
      })`);
      if (r.cards !== 8) throw new Error('cards=' + r.cards);
      if (r.active !== 'trai-cay') throw new Error('active=' + r.active);
      return `cards=${r.cards}, active=${r.active}`;
    });

    await test('open-page', async () => {
      await evalJS(`document.querySelector('.page-card').click()`);
      await waitFor(() => evalJS(`!document.getElementById('colorView').hidden && document.getElementById('canvasLoading').hidden && document.getElementById('colorCanvas').width > 0`));
      const r = await evalJS(`({
        title: document.getElementById('pageTitle').textContent,
        canvasW: document.getElementById('colorCanvas').width,
        canvasH: document.getElementById('colorCanvas').height,
        refLoaded: document.getElementById('refImg').complete && document.getElementById('refImg').naturalWidth > 0,
        galleryHidden: document.getElementById('galleryView').hidden,
      })`);
      if (!r.title) throw new Error('empty title');
      if (!r.refLoaded) throw new Error('ref image not loaded');
      if (!r.galleryHidden) throw new Error('gallery still visible');
      return `${r.title} (${r.canvasW}x${r.canvasH})`;
    });

    await test('sample-panel-no-overlap', async () => {
      const r = await evalJS(`(() => {
        const c = document.getElementById('canvasWrap').getBoundingClientRect();
        const s = document.getElementById('samplePanel').getBoundingClientRect();
        const overlap = !(c.right <= s.left || s.right <= c.left || c.bottom <= s.top || s.bottom <= c.top);
        return { overlap, c: [Math.round(c.left), Math.round(c.top), Math.round(c.right), Math.round(c.bottom)], s: [Math.round(s.left), Math.round(s.top), Math.round(s.right), Math.round(s.bottom)] };
      })()`);
      if (r.overlap) throw new Error('sample panel overlaps canvas: ' + JSON.stringify(r));
      return 'no overlap';
    });

    await test('canvas-uses-space', async () => {
      const r = await evalJS(`(() => {
        const wrap = document.getElementById('canvasWrap').getBoundingClientRect();
        const area = document.getElementById('canvasArea').getBoundingClientRect();
        const ws = document.getElementById('playArea').getBoundingClientRect();
        return { wrapW: Math.round(wrap.width), wrapH: Math.round(wrap.height), areaW: Math.round(area.width), areaH: Math.round(area.height), wsW: Math.round(ws.width), wsH: Math.round(ws.height) };
      })()`);
      const fitsHeight = r.wrapH >= r.wsH * 0.9;
      const fitsWidth = r.wrapW >= r.areaW * 0.9;
      if (!fitsHeight && !fitsWidth) throw new Error('canvas too small: ' + JSON.stringify(r));
      return `canvas ${r.wrapW}x${r.wrapH}, area ${r.areaW}x${r.areaH}, play ${r.wsW}x${r.wsH}`;
    });

    await test('save-blob', async () => {
      const r = await evalJS(`(async () => {
        const c = document.getElementById('colorCanvas');
        return await new Promise((res) => c.toBlob((b) => res({ size: b ? b.size : 0, type: b ? b.type : '' }), 'image/png'));
      })()`);
      if (!r.size) throw new Error('empty blob');
      return `${r.type} ${r.size} bytes`;
    });

    await test('flood-fill-undo-reset', async () => {
      const r = await evalJS(`(async () => {
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        const lc = document.getElementById('lineCanvas');
        const lctx = lc.getContext('2d');
        const ld = lctx.getImageData(0, 0, w, h).data;
        const findWhite = () => {
          const d = ctx.getImageData(0, 0, w, h).data;
          for (let y = Math.floor(h * 0.2); y < h * 0.8; y += 5) {
            for (let x = Math.floor(w * 0.2); x < w * 0.8; x += 5) {
              const p = (y * w + x) * 4;
              if (d[p] > 240 && d[p + 1] > 240 && d[p + 2] > 240 && ld[p + 3] < 128) return { x, y };
            }
          }
          return null;
        };
        const pt = findWhite();
        if (!pt) return { error: 'no white pixel' };
        const rect = c.getBoundingClientRect();
        const cx = rect.left + (pt.x + 0.5) * rect.width / w;
        const cy = rect.top + (pt.y + 0.5) * rect.height / h;
        const ev = new PointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 1, bubbles: true, cancelable: true });
        c.dispatchEvent(ev);
        const afterFill = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        document.getElementById('btnUndo').click();
        const afterUndo = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 1, bubbles: true, cancelable: true }));
        document.getElementById('btnReset').click();
        const afterReset = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        return { pt, afterFill, afterUndo, afterReset };
      })()`);
      if (r.error) throw new Error(r.error);
      const filled = r.afterFill[0] > 200 && r.afterFill[1] < 120 && r.afterFill[2] < 120;
      const undone = r.afterUndo[0] > 240 && r.afterUndo[1] > 240 && r.afterUndo[2] > 240;
      const reset = r.afterReset[0] > 240 && r.afterReset[1] > 240 && r.afterReset[2] > 240;
      if (!filled) throw new Error('fill failed ' + JSON.stringify(r.afterFill));
      if (!undone) throw new Error('undo failed ' + JSON.stringify(r.afterUndo));
      if (!reset) throw new Error('reset failed ' + JSON.stringify(r.afterReset));
      return `fill/undo/reset OK at (${r.pt.x},${r.pt.y})`;
    });

    await test('palette-and-fill', async () => {
      const r = await evalJS(`(async () => {
        const sw = Array.from(document.querySelectorAll('.swatch')).find(b => b.title === 'Xanh dương');
        sw.click();
        const name = document.getElementById('currentColorName').textContent;
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        let pt = null;
        const lc = document.getElementById('lineCanvas');
        const lctx = lc.getContext('2d');
        const ld = lctx.getImageData(0, 0, w, h).data;
        const d = ctx.getImageData(0, 0, w, h).data;
        for (let y = Math.floor(h * 0.2); y < h * 0.8 && !pt; y += 5) {
          for (let x = Math.floor(w * 0.2); x < w * 0.8; x += 5) {
            const p = (y * w + x) * 4;
            if (d[p] > 240 && d[p + 1] > 240 && d[p + 2] > 240 && ld[p + 3] < 128) { pt = { x, y }; break; }
          }
        }
        if (!pt) return { error: 'no white pixel' };
        const rect = c.getBoundingClientRect();
        const cx = rect.left + (pt.x + 0.5) * rect.width / w;
        const cy = rect.top + (pt.y + 0.5) * rect.height / h;
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 1, bubbles: true, cancelable: true }));
        const px = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        return { name, px };
      })()`);
      if (r.error) throw new Error(r.error);
      if (r.name !== 'Xanh dương') throw new Error('color name=' + r.name);
      if (!(r.px[2] > 180 && r.px[0] < 120)) throw new Error('blue fill failed ' + JSON.stringify(r.px));
      return `color=${r.name}, pixel=${r.px.slice(0, 3).join(',')}`;
    });

    await test('brush-and-undo', async () => {
      const r = await evalJS(`(async () => {
        document.getElementById('btnBrush').click();
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        const rect = c.getBoundingClientRect();
        const toClient = (x, y) => ({ x: rect.left + (x + 0.5) * rect.width / w, y: rect.top + (y + 0.5) * rect.height / h });
        const a = toClient(Math.floor(w * 0.5), Math.floor(h * 0.5));
        const b = toClient(Math.floor(w * 0.5) + 40, Math.floor(h * 0.5) + 20);
        const before = Array.from(ctx.getImageData(Math.floor(w * 0.5), Math.floor(h * 0.5), 1, 1).data);
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.x, clientY: a.y, pointerId: 2, bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointermove', { clientX: b.x, clientY: b.y, pointerId: 2, bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x, clientY: b.y, pointerId: 2, bubbles: true, cancelable: true }));
        const after = Array.from(ctx.getImageData(Math.floor(w * 0.5), Math.floor(h * 0.5), 1, 1).data);
        document.getElementById('btnUndo').click();
        const undone = Array.from(ctx.getImageData(Math.floor(w * 0.5), Math.floor(h * 0.5), 1, 1).data);
        document.getElementById('btnFill').click();
        return { before, after, undone };
      })()`);
      const changed = JSON.stringify(r.before) !== JSON.stringify(r.after);
      const restored = JSON.stringify(r.before) === JSON.stringify(r.undone);
      if (!changed) throw new Error('brush did not change pixel');
      if (!restored) throw new Error('brush undo failed');
      return 'brush draw + undo OK';
    });

    await test('brush-keeps-lines', async () => {
      const r = await evalJS(`(async () => {
        document.getElementById('btnBrush').click();
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const lc = document.getElementById('lineCanvas');
        const lctx = lc.getContext('2d');
        const w = c.width, h = c.height;
        const ld = lctx.getImageData(0, 0, w, h).data;
        let pt = null;
        for (let y = Math.floor(h * 0.2); y < h * 0.8 && !pt; y += 3) {
          for (let x = Math.floor(w * 0.2); x < w * 0.8; x += 3) {
            const p = (y * w + x) * 4;
            if (ld[p + 3] > 128) { pt = { x, y }; break; }
          }
        }
        if (!pt) return { error: 'no line pixel' };
        const rect = c.getBoundingClientRect();
        const cx = rect.left + (pt.x + 0.5) * rect.width / w;
        const cy = rect.top + (pt.y + 0.5) * rect.height / h;
        const before = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 3, bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { clientX: cx, clientY: cy, pointerId: 3, bubbles: true, cancelable: true }));
        const after = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        const lineAlpha = lctx.getImageData(pt.x, pt.y, 1, 1).data[3];
        return { pt, before, after, lineAlpha };
      })()`);
      if (r.error) throw new Error(r.error);
      await screenshot('brush-keeps-lines.png');
      const u = await evalJS(`(() => {
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const pt = ${JSON.stringify(r.pt)};
        document.getElementById('btnUndo').click();
        const undone = Array.from(ctx.getImageData(pt.x, pt.y, 1, 1).data);
        document.getElementById('btnFill').click();
        return { undone };
      })()`);
      const changed = JSON.stringify(r.before) !== JSON.stringify(r.after);
      const restored = JSON.stringify(r.before) === JSON.stringify(u.undone);
      if (!changed) throw new Error('brush did not paint under line');
      if (!(r.lineAlpha > 128)) throw new Error('line layer lost line');
      if (!restored) throw new Error('brush undo failed');
      return `line alpha=${r.lineAlpha}, brush under line OK`;
    });

    await test('brush-cursor-size-and-hand', async () => {
      const r = await evalJS(`(async () => {
        document.getElementById('btnBrush').click();
        const c = document.getElementById('colorCanvas');
        const rect = c.getBoundingClientRect();
        const x = rect.left + rect.width * 0.5;
        const y = rect.top + rect.height * 0.5;
        c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 4, bubbles: true, cancelable: true }));
        const cursor = document.getElementById('brushCursor');
        const circle = document.getElementById('brushCircle');
        const hand = document.getElementById('brushHand');
        const cr = circle.getBoundingClientRect();
        const hr = hand.getBoundingClientRect();
        const scale = rect.width / c.width;
        const expected = Number(document.getElementById('brushSize').value) * scale;
        const penColor = getComputedStyle(cursor).getPropertyValue('--pen-color').trim();
        return {
          hidden: cursor.hidden,
          circleW: cr.width,
          circleH: cr.height,
          expected,
          handW: hr.width,
          handH: hr.height,
          penColor,
          brushMode: c.classList.contains('brush-mode'),
          cursorStyle: getComputedStyle(c).cursor,
        };
      })()`);
      await screenshot('brush-cursor.png');
      if (r.hidden) throw new Error('brush cursor hidden');
      if (Math.abs(r.circleW - r.expected) > 2 || Math.abs(r.circleH - r.expected) > 2) {
        throw new Error('circle size ' + r.circleW + 'x' + r.circleH + ' expected ' + r.expected);
      }
      if (!(r.handW > 0 && r.handH > 0)) throw new Error('hand not visible');
      if (!r.brushMode) throw new Error('brush-mode class missing');
      if (r.cursorStyle !== 'none') throw new Error('native cursor still visible: ' + r.cursorStyle);
      if (!r.penColor) throw new Error('pen color not set');
      return `circle ${r.circleW.toFixed(1)}px (expected ${r.expected.toFixed(1)}), hand ${r.handW.toFixed(0)}px, pen ${r.penColor}`;
    });

    await test('fill-cursor-bucket', async () => {
      const r = await evalJS(`(async () => {
        document.getElementById('btnFill').click();
        const c = document.getElementById('colorCanvas');
        const rect = c.getBoundingClientRect();
        const x = rect.left + rect.width * 0.5;
        const y = rect.top + rect.height * 0.5;
        c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 5, bubbles: true, cancelable: true }));
        const fillCursor = document.getElementById('fillCursor');
        const bucket = document.getElementById('fillBucket');
        const brushCursor = document.getElementById('brushCursor');
        const br = bucket.getBoundingClientRect();
        return {
          fillHidden: fillCursor.hidden,
          brushHidden: brushCursor.hidden,
          bucketW: br.width,
          bucketH: br.height,
          cursorStyle: getComputedStyle(c).cursor,
          fillColor: getComputedStyle(fillCursor).getPropertyValue('--fill-color').trim(),
        };
      })()`);
      await screenshot('fill-cursor.png');
      if (r.fillHidden) throw new Error('fill cursor hidden');
      if (!r.brushHidden) throw new Error('brush cursor still visible in fill mode');
      if (!(r.bucketW > 0 && r.bucketH > 0)) throw new Error('bucket not visible');
      if (r.cursorStyle !== 'none') throw new Error('native cursor still visible: ' + r.cursorStyle);
      if (!r.fillColor) throw new Error('fill color not set');
      return `bucket ${r.bucketW.toFixed(0)}px, native cursor=${r.cursorStyle}, fill=${r.fillColor}`;
    });

    await test('erase-tool-and-undo', async () => {
      const r = await evalJS(`(async () => {
        const c = document.getElementById('colorCanvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        document.getElementById('btnBrush').click();
        const cx = Math.floor(w * 0.5), cy = Math.floor(h * 0.5);
        const rect = c.getBoundingClientRect();
        const px = rect.left + (cx + 0.5) * rect.width / w;
        const py = rect.top + (cy + 0.5) * rect.height / h;
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: px, clientY: py, pointerId: 7, bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { clientX: px, clientY: py, pointerId: 7, bubbles: true, cancelable: true }));
        const painted = Array.from(ctx.getImageData(cx, cy, 1, 1).data);
        document.getElementById('btnErase').click();
        const active = document.getElementById('btnErase').classList.contains('active');
        c.dispatchEvent(new PointerEvent('pointerdown', { clientX: px, clientY: py, pointerId: 8, bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { clientX: px, clientY: py, pointerId: 8, bubbles: true, cancelable: true }));
        const erased = Array.from(ctx.getImageData(cx, cy, 1, 1).data);
        document.getElementById('btnUndo').click();
        const undone = Array.from(ctx.getImageData(cx, cy, 1, 1).data);
        return { active, painted, erased, undone };
      })()`);
      await screenshot('erase-tool.png');
      if (!r.active) throw new Error('erase button not active');
      const painted = JSON.stringify(r.painted) !== JSON.stringify(r.erased);
      const erased = r.erased[0] > 240 && r.erased[1] > 240 && r.erased[2] > 240;
      const restored = JSON.stringify(r.painted) === JSON.stringify(r.undone);
      if (!painted) throw new Error('brush marker not painted ' + JSON.stringify(r.painted));
      if (!erased) throw new Error('erase failed ' + JSON.stringify(r.erased));
      if (!restored) throw new Error('erase undo failed ' + JSON.stringify(r.undone));
      return 'erase paints white + undo OK';
    });

    await test('tools-in-topbar-no-scroll', async () => {
      const r = await evalJS(`(() => {
        const tb = document.getElementById('toolBar');
        const rail = document.querySelector('.left-rail');
        const fill = document.getElementById('btnFill');
        const save = document.getElementById('btnSave');
        const rect = fill.getBoundingClientRect();
        const tr = tb.getBoundingClientRect();
        return {
          visible: !tb.hidden,
          inTopbar: tb.closest('.topbar') !== null,
          fillY: Math.round(rect.top),
          toolbarY: Math.round(tr.top),
          railHasTools: rail.querySelector('#btnFill') !== null,
          railOverflow: rail.scrollHeight > rail.clientHeight + 1,
        };
      })()`);
      if (!r.visible) throw new Error('toolbar hidden');
      if (!r.inTopbar) throw new Error('toolbar not in topbar');
      if (r.railHasTools) throw new Error('tools still in left rail');
      if (r.railOverflow) throw new Error('left rail still overflows');
      if (r.fillY < r.toolbarY) throw new Error('tool button outside toolbar');
      return `toolbar in topbar, rail overflow=${r.railOverflow}`;
    });

    await test('reference-modal', async () => {
      const r = await evalJS(`(() => {
        document.getElementById('refOverlay').click();
        const open = !document.getElementById('refModal').hidden;
        document.querySelector('#refModal .modal-close').click();
        const closed = document.getElementById('refModal').hidden;
        return { open, closed };
      })()`);
      if (!r.open) throw new Error('modal did not open');
      if (!r.closed) throw new Error('modal did not close');
      return 'open/close OK';
    });

    await test('reference-modal-image', async () => {
      const r = await evalJS(`(async () => {
        document.getElementById('refOverlay').click();
        const open = !document.getElementById('refModal').hidden;
        const img = document.getElementById('refModalImg');
        await new Promise((res) => { if (img.complete) res(); else { img.onload = res; img.onerror = res; } });
        const loaded = img.complete && img.naturalWidth > 0;
        document.querySelector('#refModal .modal-close').click();
        return { open, loaded };
      })()`);
      if (!r.open) throw new Error('overlay did not open modal');
      if (!r.loaded) throw new Error('modal image not loaded');
      return 'overlay + modal image OK';
    });

    await test('print-modal-and-area', async () => {
      const r = await evalJS(`(async () => {
        window.__printed = 0;
        window.print = () => { window.__printed += 1; };
        document.getElementById('btnPrint').click();
        const modalOpen = !document.getElementById('printModal').hidden;
        document.getElementById('btnPrintColor').click();
        for (let i = 0; i < 50 && window.__printed === 0; i++) await new Promise((r) => setTimeout(r, 100));
        return {
          modalOpen,
          printed: window.__printed,
          title: document.getElementById('printTitle').textContent,
          mainSrc: document.getElementById('printMain').src,
          sampleSrc: document.getElementById('printSample').src,
        };
      })()`);
      if (!r.modalOpen) throw new Error('print modal did not open');
      if (r.printed < 1) throw new Error('window.print not called');
      if (!r.title) throw new Error('print title empty');
      if (!r.mainSrc.startsWith('data:image/png')) throw new Error('print main not data URL');
      if (!r.sampleSrc.includes('assets/color/')) throw new Error('print sample src=' + r.sampleSrc);
      return `printed=${r.printed}, title=${r.title}`;
    });

    await test('print-bw-mode', async () => {
      const r = await evalJS(`(async () => {
        window.__printed = 0;
        window.print = () => { window.__printed += 1; };
        document.getElementById('btnPrint').click();
        document.getElementById('btnPrintBw').click();
        for (let i = 0; i < 50 && window.__printed === 0; i++) await new Promise((r) => setTimeout(r, 100));
        return { printed: window.__printed, mainSrc: document.getElementById('printMain').src };
      })()`);
      if (r.printed < 1) throw new Error('window.print not called');
      if (!r.mainSrc.includes('assets/bw/')) throw new Error('bw print main src=' + r.mainSrc);
      return 'bw print OK';
    });

    await test('print-ctrl-p', async () => {
      const r = await evalJS(`(async () => {
        window.__printed = 0;
        window.print = () => { window.__printed += 1; };
        const ev = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
        document.dispatchEvent(ev);
        for (let i = 0; i < 50 && window.__printed === 0; i++) await new Promise((r) => setTimeout(r, 100));
        return { printed: window.__printed, prevented: ev.defaultPrevented };
      })()`);
      if (r.printed < 1) throw new Error('Ctrl+P did not print');
      if (!r.prevented) throw new Error('Ctrl+P default not prevented');
      return 'Ctrl+P OK';
    });

    await test('print-landscape', async () => {
      const r = await evalJS(`(async () => {
        window.__printed = 0;
        window.print = () => { window.__printed += 1; };
        document.getElementById('btnPrint').click();
        document.getElementById('btnOrientLandscape').click();
        const active = document.getElementById('btnOrientLandscape').classList.contains('active');
        document.getElementById('btnPrintColor').click();
        for (let i = 0; i < 50 && window.__printed === 0; i++) await new Promise((r) => setTimeout(r, 100));
        return {
          active,
          printed: window.__printed,
          landscape: document.getElementById('printArea').classList.contains('landscape'),
          pageStyle: document.getElementById('printPageStyle').textContent,
        };
      })()`);
      if (!r.active) throw new Error('landscape button not active');
      if (r.printed < 1) throw new Error('window.print not called');
      if (!r.landscape) throw new Error('print area not landscape');
      if (!r.pageStyle.includes('landscape')) throw new Error('page style not landscape: ' + r.pageStyle);
      return 'landscape print OK';
    });

    await test('prev-next-navigation', async () => {
      const r = await evalJS(`(async () => {
        const t1 = document.getElementById('pageTitle').textContent;
        document.getElementById('btnNext').click();
        await new Promise(r => setTimeout(r, 500));
        const t2 = document.getElementById('pageTitle').textContent;
        document.getElementById('btnPrev').click();
        await new Promise(r => setTimeout(r, 500));
        const t3 = document.getElementById('pageTitle').textContent;
        return { t1, t2, t3 };
      })()`);
      if (r.t1 === r.t2) throw new Error('next did not change page');
      if (r.t1 !== r.t3) throw new Error('prev did not return');
      return `${r.t1} -> ${r.t2} -> ${r.t3}`;
    });

    await test('save-progress', async () => {
      const before = await evalJS(`Number(document.getElementById('doneCount').textContent)`);
      await evalJS(`document.getElementById('btnSave').click()`);
      await sleep(800);
      const r = await evalJS(`({
        done: Number(document.getElementById('doneCount').textContent),
        stored: JSON.parse(localStorage.getItem('app-to-mau-done-v1') || '[]').length,
        cardDone: document.querySelectorAll('.page-card.done').length,
      })`);
      if (r.done !== before + 1) throw new Error('done count ' + before + ' -> ' + r.done);
      if (r.stored < 1) throw new Error('localStorage not updated');
      return `done ${before} -> ${r.done}, stored=${r.stored}`;
    });

    await test('progress-persist', async () => {
      await navigate(BASE + '/');
      const r = await evalJS(`({
        done: Number(document.getElementById('doneCount').textContent),
        cardsDone: document.querySelectorAll('.page-card.done').length,
      })`);
      if (r.done < 1) throw new Error('done count not persisted: ' + r.done);
      if (r.cardsDone < 1) throw new Error('done card not marked');
      return `done=${r.done}, cardsDone=${r.cardsDone}`;
    });

    await test('sound-toggle', async () => {
      const r = await evalJS(`(() => {
        const b = document.getElementById('btnSound');
        const before = b.textContent;
        b.click();
        const after = b.textContent;
        const stored = localStorage.getItem('app-to-mau-sound-v1');
        b.click();
        return { before, after, stored };
      })()`);
      if (r.before === r.after) throw new Error('icon did not change');
      if (r.stored === null) throw new Error('sound setting not stored');
      return `${r.before} -> ${r.after}`;
    });

    await test('non-square-page', async () => {
      await navigate(BASE + '/?page=opc-8319');
      await waitFor(() => evalJS(`!document.getElementById('colorView').hidden && document.getElementById('canvasLoading').hidden && document.getElementById('colorCanvas').width > 0`));
      const r = await evalJS(`(() => {
        const c = document.getElementById('colorCanvas');
        const wrap = document.getElementById('canvasWrap');
        const wr = wrap.getBoundingClientRect();
        return { w: c.width, h: c.height, wrapW: Math.round(wr.width), wrapH: Math.round(wr.height), overflow: document.documentElement.scrollWidth - window.innerWidth };
      })()`);
      if (Math.abs(r.w / r.h - 314 / 800) > 0.02) throw new Error('canvas aspect ' + r.w + 'x' + r.h);
      if (Math.abs(r.wrapW / r.wrapH - 314 / 800) > 0.05) throw new Error('wrap aspect ' + r.wrapW + 'x' + r.wrapH);
      if (r.overflow > 1) throw new Error('horizontal overflow ' + r.overflow);
      return `${r.w}x${r.h}, wrap=${r.wrapW}x${r.wrapH}`;
    });

    await test('mobile-layout', async () => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await navigate(BASE + '/');
      const gallery = await evalJS(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      if (gallery.sw > gallery.iw + 1) throw new Error('gallery overflow ' + gallery.sw + ' > ' + gallery.iw);
      await evalJS(`document.querySelector('.page-card').click()`);
      await waitFor(() => evalJS(`!document.getElementById('colorView').hidden && document.getElementById('canvasLoading').hidden && document.getElementById('colorCanvas').width > 0`));
      const color = await evalJS(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      if (color.sw > color.iw + 1) throw new Error('color overflow ' + color.sw + ' > ' + color.iw);
      const layout = await evalJS(`(() => {
        const c = document.getElementById('canvasWrap').getBoundingClientRect();
        const s = document.getElementById('samplePanel').getBoundingClientRect();
        const area = document.getElementById('canvasArea').getBoundingClientRect();
        const overlap = !(c.right <= s.left || s.right <= c.left || c.bottom <= s.top || s.bottom <= c.top);
        return { overlap, wrapW: Math.round(c.width), areaW: Math.round(area.width), wrapH: Math.round(c.height), areaH: Math.round(area.height) };
      })()`);
      if (layout.overlap) throw new Error('mobile sample overlaps canvas');
      if (layout.wrapW < layout.areaW * 0.9 && layout.wrapH < layout.areaH * 0.9) throw new Error('mobile canvas too small');
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      return `gallery ${gallery.sw}/${gallery.iw}, color ${color.sw}/${color.iw}, canvas ${layout.wrapW}x${layout.wrapH}`;
    });

    await test('no-console-errors', async () => {
      if (consoleErrors.length) throw new Error(consoleErrors.slice(0, 3).join(' | '));
      return '0 errors';
    });

    // screenshots for evidence
    await navigate(BASE + '/');
    await screenshot('gallery-desktop.png');
    await evalJS(`document.querySelector('.page-card').click()`);
    await waitFor(() => evalJS(`!document.getElementById('colorView').hidden && document.getElementById('canvasLoading').hidden && document.getElementById('colorCanvas').width > 0`));
    await screenshot('color-desktop.png');
  } finally {
    try { cdp && cdp.close(); } catch (e) { /* ignore */ }
    try { edge.kill(); } catch (e) { /* ignore */ }
    try { server.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== ${results.length - failed.length}/${results.length} passed ===`);
  if (failed.length) {
    console.log('FAILED:', failed.map((f) => f.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('E2E harness error:', e);
  process.exitCode = 1;
});
