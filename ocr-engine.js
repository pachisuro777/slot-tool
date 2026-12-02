/**
 * SLOT TOOLS 共通OCRエンジン (v2.0.0)
 * Tesseract.js v5 (CDNオンデマンド読込・クライアント完結)
 */
(function (global) {
  'use strict';

  const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const MAX_CANVAS_DIM = 2200;
  let scriptLoadPromise = null;

  function loadTesseractScript() {
    if (global.Tesseract) return Promise.resolve();
    if (scriptLoadPromise) return scriptLoadPromise;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.reject(new Error('オフライン状態のためOCRエンジンを読み込めません。オンライン環境で実行してください。'));
    }

    scriptLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_CDN;
      s.async = true;
      s.onload = () => {
        if (global.Tesseract) {
          resolve();
        } else {
          scriptLoadPromise = null;
          reject(new Error('OCRエンジンの初期化に失敗しました。'));
        }
      };
      s.onerror = () => {
        scriptLoadPromise = null;
        reject(new Error('OCRエンジンの読み込みに失敗しました（通信環境を確認してください）。'));
      };
      document.head.appendChild(s);
    });
    return scriptLoadPromise;
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('画像ファイルを選択してください。'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('画像の読み込みに失敗しました。'));
      };
      img.src = url;
    });
  }

  function getPresetOptions(presetName) {
    if (presetName === 'dark') {
      return {
        cropT: 0, cropB: 0, cropL: 0, cropR: 0,
        scale: 1.5,
        binMode: 'manual',
        thresh: 140,
        invert: true,
        gray: true
      };
    }
    return {
      cropT: 0, cropB: 0, cropL: 0, cropR: 0,
      scale: 1.5,
      binMode: 'manual',
      thresh: 140,
      invert: false,
      gray: true
    };
  }

  function renderPreprocessed(img, canvas, opts) {
    if (!img || !canvas) return;
    const o = Object.assign(getPresetOptions('light'), opts || {});
    const cT = Math.max(0, Math.min(45, Number(o.cropT) || 0));
    const cB = Math.max(0, Math.min(45, Number(o.cropB) || 0));
    const cL = Math.max(0, Math.min(45, Number(o.cropL) || 0));
    const cR = Math.max(0, Math.min(45, Number(o.cropR) || 0));
    const scale = Math.max(0.5, Math.min(3, Number(o.scale) || 1.5));
    const thresh = Math.max(20, Math.min(240, Number(o.thresh) || 140));

    const sx = Math.floor(img.width * (cL / 100));
    const sy = Math.floor(img.height * (cT / 100));
    const sw = Math.max(10, Math.floor(img.width * (1 - (cL + cR) / 100)));
    const sh = Math.max(10, Math.floor(img.height * (1 - (cT + cB) / 100)));

    let dw = Math.round(sw * scale);
    let dh = Math.round(sh * scale);
    if (Math.max(dw, dh) > MAX_CANVAS_DIM) {
      const ratio = MAX_CANVAS_DIM / Math.max(dw, dh);
      dw = Math.round(dw * ratio);
      dh = Math.round(dh * ratio);
    }

    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

    const doGray = !!o.gray;
    const doInvert = !!o.invert;
    const doBin = o.binMode === 'manual';

    if (doGray || doInvert || doBin) {
      const imgData = ctx.getImageData(0, 0, dw, dh);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i + 1], b = d[i + 2];
        if (doInvert) {
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        }
        const v = (doGray || doBin) ? (0.299 * r + 0.587 * g + 0.114 * b) : r;
        if (doBin) {
          const bv = v >= thresh ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = bv;
        } else if (doGray) {
          d[i] = d[i + 1] = d[i + 2] = v;
        } else {
          d[i] = r; d[i + 1] = g; d[i + 2] = b;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }
  }

  async function recognizeCanvas(canvas, opts) {
    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      throw new Error('解析対象の画像がありません。');
    }
    const o = opts || {};
    const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
    const whitelistMode = o.whitelistMode || 'num';

    const t0 = performance.now();
    if (onProgress) onProgress({ status: 'エンジン読込中...', progress: 0 });
    await loadTesseractScript();

    let worker = null;
    try {
      worker = await global.Tesseract.createWorker('eng', 1, {
        logger: (m) => {
          if (onProgress) {
            onProgress({
              status: m.status || '処理中...',
              progress: typeof m.progress === 'number' ? Math.round(m.progress * 100) : 0
            });
          }
        }
      });

      if (whitelistMode === 'num') {
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789+-.,/: '
        });
      }

      const { data } = await worker.recognize(canvas);
      const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
      const confidence = typeof data.confidence === 'number' ? Number(data.confidence.toFixed(1)) : null;

      return {
        text: data.text || '',
        confidence,
        elapsedSec
      };
    } finally {
      if (worker) {
        try { await worker.terminate(); } catch (e) {}
      }
    }
  }

  function normalizeHalfWidth(str) {
    return String(str || '').replace(/[０-９＋－\u2212ー]/g, (s) => {
      if (s === '＋') return '+';
      if (s === '－' || s === '\u2212' || s === 'ー') return '-';
      return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
    });
  }

  function extractNumbers(rawText) {
    let cleaned = normalizeHalfWidth(rawText);
    // 確率表記 (1/123.4 等) を除外
    cleaned = cleaned.replace(/1\s*\/\s*\d+(?:\.\d+)?/g, ' ');
    // 桁区切りカンマを除去
    cleaned = cleaned.replace(/(\d),(\d{3})/g, '$1$2');
    const matches = cleaned.match(/[+-]?\d+/g) || [];
    return matches.map(Number).filter((n) => isFinite(n));
  }

  function cleanTextForBulk(rawText) {
    const lines = normalizeHalfWidth(rawText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    return lines.join('\n');
  }

  global.SlotOCR = {
    loadImageFile,
    getPresetOptions,
    renderPreprocessed,
    recognizeCanvas,
    extractNumbers,
    cleanTextForBulk
  };
})(window);