(function (global) {
  'use strict';

  const TESSERACT_CDN_URLS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
  ];

  let scriptLoadPromise = null;
  let workerInstance = null;
  let workerInitPromise = null;
  let activeProgressCallback = null;
  let isRecognizing = false;
  const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;

  function loadScriptOnce(url) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${url}"]`);
      if (existing) {
        if (global.Tesseract) {
          resolve();
          return;
        }
        if (existing.dataset.loading === '1') {
          existing.addEventListener('load', () => resolve(), { once: true });
          existing.addEventListener('error', () => reject(new Error(`読込失敗: ${url}`)), { once: true });
          return;
        }
        existing.remove();
      }
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.dataset.loading = '1';
      s.onload = () => {
        s.dataset.loading = '0';
        resolve();
      };
      s.onerror = () => {
        s.remove();
        reject(new Error(`読込失敗: ${url}`));
      };
      document.head.appendChild(s);
    });
  }

  async function ensureTesseractScript() {
    if (global.Tesseract) return;
    if (!scriptLoadPromise) {
      scriptLoadPromise = (async () => {
        if (!navigator.onLine) {
          throw new Error('オフライン環境のためOCRエンジンを読み込めません。電波の良い場所で再度お試しください。');
        }
        let lastErr = null;
        for (const url of TESSERACT_CDN_URLS) {
          try {
            await loadScriptOnce(url);
            if (global.Tesseract) return;
          } catch (e) {
            lastErr = e;
          }
        }
        scriptLoadPromise = null;
        throw lastErr || new Error('Tesseract.js の読み込みに失敗しました');
      })();
    }
    return scriptLoadPromise;
  }

  async function ensureWorker() {
    await ensureTesseractScript();
    if (workerInstance) return workerInstance;
    if (!workerInitPromise) {
      workerInitPromise = (async () => {
        const worker = await global.Tesseract.createWorker('eng', 1, {
          logger: (m) => {
            if (typeof activeProgressCallback !== 'function' || !m) return;
            const pct = typeof m.progress === 'number' ? Math.max(0, Math.min(100, Math.round(m.progress * 100))) : 0;
            let status = '解析中...';
            if (m.status === 'loading tesseract core') status = 'コア読込中...';
            else if (m.status === 'initializing tesseract') status = '初期化中...';
            else if (m.status === 'loading language traineddata') status = '学習データ読込中(初回約7MB)...';
            else if (m.status === 'initializing api') status = 'API準備中...';
            else if (m.status === 'recognizing text') status = '文字認識中...';
            activeProgressCallback({ status, progress: pct });
          }
        });
        workerInstance = worker;
        return worker;
      })().catch((err) => {
        workerInitPromise = null;
        throw err;
      });
    }
    return workerInitPromise;
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('画像ファイルを選択してください'));
        return;
      }
      if (typeof file.size === 'number' && file.size > MAX_IMAGE_FILE_BYTES) {
        reject(new Error('画像サイズが大きすぎます（25MB以下の画像を選択してください）'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
      reader.readAsDataURL(file);
    });
  }

  function getPresetOptions(preset) {
    if (preset === 'dark') {
      return { invert: true, thresh: 135, contrast: 1.35 };
    }
    return { invert: false, thresh: 145, contrast: 1.25 };
  }

  function computeSourceRect(img, opts) {
    const o = opts || {};
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const topPct = Math.max(0, Math.min(45, Number(o.cropT) || 0)) / 100;
    const botPct = Math.max(0, Math.min(45, Number(o.cropB) || 0)) / 100;
    const leftPct = Math.max(0, Math.min(45, Number(o.cropL) || 0)) / 100;
    const rightPct = Math.max(0, Math.min(45, Number(o.cropR) || 0)) / 100;

    const sx = Math.max(0, Math.min(sw - 10, Math.floor(sw * leftPct)));
    const sy = Math.max(0, Math.min(sh - 10, Math.floor(sh * topPct)));
    const ex = Math.max(sx + 10, Math.min(sw, Math.floor(sw * (1 - rightPct))));
    const ey = Math.max(sy + 10, Math.min(sh, Math.floor(sh * (1 - botPct))));
    return { sx, sy, sWidth: ex - sx, sHeight: ey - sy };
  }

  function normalizeRoiRect(roi, imgW, imgH) {
    if (!roi || typeof roi !== 'object' || !imgW || !imgH) return null;
    let rx1, ry1, rx2, ry2;
    if (isFinite(roi.x) && isFinite(roi.y) && isFinite(roi.w) && isFinite(roi.h)) {
      rx1 = Number(roi.x);
      ry1 = Number(roi.y);
      rx2 = rx1 + Number(roi.w);
      ry2 = ry1 + Number(roi.h);
    } else if (isFinite(roi.x1) && isFinite(roi.y1) && isFinite(roi.x2) && isFinite(roi.y2)) {
      rx1 = Number(roi.x1);
      ry1 = Number(roi.y1);
      rx2 = Number(roi.x2);
      ry2 = Number(roi.y2);
    } else {
      return null;
    }
    const x1 = Math.max(0, Math.min(imgW, Math.min(rx1, rx2)));
    const y1 = Math.max(0, Math.min(imgH, Math.min(ry1, ry2)));
    const x2 = Math.max(0, Math.min(imgW, Math.max(rx1, rx2)));
    const y2 = Math.max(0, Math.min(imgH, Math.max(ry1, ry2)));
    const w = Math.round(x2 - x1);
    const h = Math.round(y2 - y1);
    if (!isFinite(w) || !isFinite(h) || w < 16 || h < 12) return null;
    return { x: Math.round(x1), y: Math.round(y1), w, h };
  }

  function applyBinaryFilterToCanvas(canvas, opts) {
    if (!canvas || !canvas.width || !canvas.height) return;
    const o = opts || {};
    const invert = !!o.invert;
    const thresh = Math.max(30, Math.min(230, Number(o.thresh) || 140));
    const contrast = Math.max(0.8, Math.min(2.2, Number(o.contrast) || 1.25));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (invert) lum = 255 - lum;
      lum = (lum - 128) * contrast + 128;
      if (lum < 0) lum = 0;
      if (lum > 255) lum = 255;
      const bin = lum >= thresh ? 255 : 0;
      data[i] = bin;
      data[i + 1] = bin;
      data[i + 2] = bin;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function renderPreprocessed(img, canvas, opts) {
    const o = opts || {};
    const maxDim = Number(o.maxDim) || 1600;
    const { sx, sy, sWidth, sHeight } = computeSourceRect(img, o);

    let dw = sWidth;
    let dh = sHeight;
    const longest = Math.max(dw, dh);
    if (longest > maxDim) {
      const scale = maxDim / longest;
      dw = Math.max(1, Math.round(dw * scale));
      dh = Math.max(1, Math.round(dh * scale));
    }

    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, dw, dh);

    applyBinaryFilterToCanvas(canvas, o);
    return canvas;
  }

  // 二値化プレビュー＋ROI選択枠を描画
  function renderRoiOverlay(img, canvas, roi, opts) {
    if (!img || !canvas) return;
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const maxDim = 1200;
    let dw = sw, dh = sh;
    if (Math.max(dw, dh) > maxDim) {
      const sc = maxDim / Math.max(dw, dh);
      dw = Math.max(1, Math.round(dw * sc));
      dh = Math.max(1, Math.round(dh * sc));
    }

    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(img, 0, 0, dw, dh);

    // 白背景・黒背景・しきい値をプレビューにも即時反映
    if (opts) {
      applyBinaryFilterToCanvas(canvas, opts);
    }

    const rect = normalizeRoiRect(roi, sw, sh);
    if (!rect) return;

    const sx = (rect.x / sw) * dw;
    const sy = (rect.y / sh) * dh;
    const rw = (rect.w / sw) * dw;
    const rh = (rect.h / sh) * dh;

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, dw, dh);
    ctx.rect(sx, sy, rw, rh);
    ctx.fill('evenodd');

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2, Math.round(dw / 220));
    ctx.strokeRect(sx, sy, rw, rh);

    ctx.fillStyle = 'rgba(2, 132, 199, 0.9)';
    const tagH = Math.max(18, Math.round(dh / 28));
    const tagW = Math.min(rw, Math.max(76, Math.round(dw * 0.16)));
    ctx.fillRect(sx, Math.max(0, sy - tagH), tagW, tagH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.max(11, Math.round(tagH * 0.65))}px sans-serif`;
    ctx.fillText('読取範囲', sx + 6, Math.max(0, sy - tagH) + Math.round(tagH * 0.72));
    ctx.restore();
  }

  // ROI範囲（未指定なら画像全体）を切り出して二値化OCR用Canvasを生成
  function renderRoiOcrCanvas(img, workCanvas, roi, opts) {
    const o = opts || {};
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const rect = normalizeRoiRect(roi, sw, sh);

    const sx = rect ? rect.x : 0;
    const sy = rect ? rect.y : 0;
    const sWidth = rect ? rect.w : sw;
    const sHeight = rect ? rect.h : sh;

    const maxDim = Number(o.maxDim) || 1600;
    let dw = sWidth;
    let dh = sHeight;
    if (Math.max(dw, dh) > maxDim) {
      const sc = maxDim / Math.max(dw, dh);
      dw = Math.max(1, Math.round(dw * sc));
      dh = Math.max(1, Math.round(dh * sc));
    }

    workCanvas.width = dw;
    workCanvas.height = dh;
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, dw, dh);

    applyBinaryFilterToCanvas(workCanvas, o);
    return workCanvas;
  }

  function drawRoiFrameOnContext(ctx, dw, dh, sw, sh, roi) {
    const rect = normalizeRoiRect(roi, sw, sh);
    if (!rect) return;
    const sx = (rect.x / sw) * dw;
    const sy = (rect.y / sh) * dh;
    const rw = (rect.w / sw) * dw;
    const rh = (rect.h / sh) * dh;

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, dw, dh);
    ctx.rect(sx, sy, rw, rh);
    ctx.fill('evenodd');

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2, Math.round(dw / 220));
    ctx.strokeRect(sx, sy, rw, rh);

    ctx.fillStyle = 'rgba(2, 132, 199, 0.9)';
    const tagH = Math.max(18, Math.round(dh / 28));
    const tagW = Math.min(rw, Math.max(76, Math.round(dw * 0.16)));
    ctx.fillRect(sx, Math.max(0, sy - tagH), tagW, tagH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.max(11, Math.round(tagH * 0.65))}px sans-serif`;
    ctx.fillText('読取範囲', sx + 6, Math.max(0, sy - tagH) + Math.round(tagH * 0.72));
    ctx.restore();
  }

  // 指・マウスドラッグによるROI選択コントローラー（二値化ベースキャッシュで軽量描画）
  function attachRoiController(canvas, getImg, onChange, getOpts) {
    if (!canvas) return { getRoi: () => null, resetRoi: () => {}, redraw: () => {} };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'crosshair';

    let roi = null;
    let dragging = false;
    let cachedBase = null;
    let cachedImg = null;
    let cachedOptKey = '';

    const currentOpts = () => (typeof getOpts === 'function' ? getOpts() : null);

    const optKeyOf = (o) => o ? `${!!o.invert}_${Number(o.thresh) || 140}_${Number(o.contrast) || 1.25}` : 'raw';

    const drawFast = (img, forceRebuild) => {
      if (!img) return;
      const opts = currentOpts();
      const key = optKeyOf(opts);
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;

      if (forceRebuild || !cachedBase || cachedImg !== img || cachedOptKey !== key) {
        const maxDim = 1200;
        let dw = sw, dh = sh;
        if (Math.max(dw, dh) > maxDim) {
          const sc = maxDim / Math.max(dw, dh);
          dw = Math.max(1, Math.round(dw * sc));
          dh = Math.max(1, Math.round(dh * sc));
        }
        if (!cachedBase) cachedBase = document.createElement('canvas');
        cachedBase.width = dw;
        cachedBase.height = dh;
        const bctx = cachedBase.getContext('2d', { willReadFrequently: true });
        bctx.clearRect(0, 0, dw, dh);
        bctx.drawImage(img, 0, 0, dw, dh);
        if (opts) applyBinaryFilterToCanvas(cachedBase, opts);
        cachedImg = img;
        cachedOptKey = key;
      }

      if (canvas.width !== cachedBase.width || canvas.height !== cachedBase.height) {
        canvas.width = cachedBase.width;
        canvas.height = cachedBase.height;
      }
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(cachedBase, 0, 0);
      drawRoiFrameOnContext(ctx, canvas.width, canvas.height, sw, sh, roi);
    };

    const clientToImg = (clientX, clientY) => {
      const img = getImg();
      if (!img) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;
      const px = Math.max(0, Math.min(sw, ((clientX - rect.left) / rect.width) * sw));
      const py = Math.max(0, Math.min(sh, ((clientY - rect.top) / rect.height) * sh));
      return { x: px, y: py };
    };

    canvas.addEventListener('pointerdown', (e) => {
      const img = getImg();
      if (!img) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      const pt = clientToImg(e.clientX, e.clientY);
      if (!pt) return;
      dragging = true;
      roi = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      drawFast(img, false);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const img = getImg();
      if (!img) return;
      e.preventDefault();
      const pt = clientToImg(e.clientX, e.clientY);
      if (!pt || !roi) return;
      roi.x2 = pt.x;
      roi.y2 = pt.y;
      drawFast(img, false);
    });

    const finishDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      const img = getImg();
      if (!img) return;
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;
      const norm = normalizeRoiRect(roi, sw, sh);
      roi = norm ? { x1: norm.x, y1: norm.y, x2: norm.x + norm.w, y2: norm.y + norm.h } : null;
      drawFast(img, false);
      if (onChange) onChange(norm);
    };

    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', finishDrag);

    return {
      getRoi: () => {
        const img = getImg();
        if (!img || !roi) return null;
        return normalizeRoiRect(roi, img.naturalWidth || img.width, img.naturalHeight || img.height);
      },
      resetRoi: () => {
        roi = null;
        dragging = false;
        const img = getImg();
        if (img) drawFast(img, false);
        else { cachedImg = null; cachedOptKey = ''; }
        if (onChange) onChange(null);
      },
      redraw: () => {
        const img = getImg();
        if (img) drawFast(img, true);
      }
    };
  }

  async function recognizeCanvas(canvas, opts) {
    if (!canvas || !canvas.width || !canvas.height) {
      throw new Error('解析対象の画像が空です');
    }
    if (isRecognizing) {
      throw new Error('別のOCR解析を実行中です。完了までお待ちください');
    }
    const o = opts || {};
    const whitelistMode = o.whitelistMode || 'num';
    const t0 = Date.now();
    isRecognizing = true;
    activeProgressCallback = typeof o.onProgress === 'function' ? o.onProgress : null;
    try {
      const worker = await ensureWorker();

      // engモデル用に英数字・記号のみに統一（bulk / table 両対応）
      const isBulkMode = (whitelistMode === 'bulk' || whitelistMode === 'table');
      const whitelist = isBulkMode
        ? '0123456789+-.,/:GBgRr %'
        : '0123456789+-.,/:G ';

      await worker.setParameters({
        tessedit_char_whitelist: whitelist,
        preserve_interword_spaces: '1'
      });

      const ret = await worker.recognize(canvas);
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      const data = (ret && ret.data) || {};
      return {
        text: String(data.text || '').trim(),
        confidence: typeof data.confidence === 'number' ? Math.round(data.confidence) : null,
        elapsedSec
      };
    } finally {
      activeProgressCallback = null;
      isRecognizing = false;
    }
  }

  function extractNumbers(rawText) {
    if (!rawText) return [];
    let normalized = String(rawText)
      .replace(/[０-９＋－\u2212ー]/g, (s) => {
        if (s === '＋') return '+';
        if (s === '－' || s === '\u2212' || s === 'ー') return '-';
        return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
      })
      .replace(/1\s*\/\s*\d+(?:\.\d+)?/g, ' ');

    while (/(\d),(\d{3})(?!\d)/.test(normalized)) {
      normalized = normalized.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
    }

    const matches = normalized.match(/[+-]?\d+(?:\.\d+)?/g);
    if (!matches) return [];
    return matches.map((m) => Math.round(Number(m))).filter((n) => isFinite(n));
  }

  function cleanTextForBulk(rawText) {
    if (!rawText) return '';
    return String(rawText)
      .replace(/[０-９＋－\u2212ー]/g, (s) => {
        if (s === '＋') return '+';
        if (s === '－' || s === '\u2212' || s === 'ー') return '-';
        return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
      })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /[+-]?\d/.test(line))
      .join('\n');
  }

  global.SlotOCR = {
    loadImageFile,
    getPresetOptions,
    renderPreprocessed,
    renderRoiOverlay,
    renderRoiOcrCanvas,
    attachRoiController,
    recognizeCanvas,
    extractNumbers,
    cleanTextForBulk
  };
})(window);