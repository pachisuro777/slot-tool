/**
 * SLOT TOOLS 共通オフラインQRコード生成エンジン (v2.18.3)
 * QR Code Model 2 / Byte Mode / Error Correction Level L / Version 1-10 (最大271バイト)
 * 外部ライブラリ・通信不要（完全オフライン動作）
 */
(function (global) {
  'use strict';

  // GF(256) 指数・対数テーブル（原始多項式 0x11d）
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version 1〜10（誤り訂正レベルL）仕様テーブル
  // [dataBytes, ecPerBlock, blocksGroup1, dataPerBlock1, blocksGroup2, dataPerBlock2, alignCoords, versionInfoBits]
  const VERSION_SPECS = [
    null,
    [19,  7,  1, 19, 0, 0,  [],            0],
    [34,  10, 1, 34, 0, 0,  [6, 18],       0],
    [55,  15, 1, 55, 0, 0,  [6, 22],       0],
    [80,  20, 1, 80, 0, 0,  [6, 26],       0],
    [108, 26, 1, 108, 0, 0, [6, 30],       0],
    [136, 18, 2, 68, 0, 0,  [6, 34],       0],
    [156, 20, 2, 78, 0, 0,  [6, 22, 38],   0x07c94],
    [194, 24, 2, 97, 0, 0,  [6, 24, 42],   0x085bc],
    [232, 30, 2, 116, 0, 0, [6, 26, 46],   0x09a99],
    [274, 18, 2, 68, 2, 69, [6, 28, 50],   0x0a4d3]
  ];

  // Format Info（Level L / Mask 0〜7、0x5412 XOR済）
  const FORMAT_BITS_L = [
    0x77c4, 0x72f3, 0x7daa, 0x789d,
    0x662f, 0x6318, 0x6c41, 0x6976
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const utf8 = unescape(encodeURIComponent(str));
    const arr = [];
    for (let i = 0; i < utf8.length; i++) arr.push(utf8.charCodeAt(i));
    return arr;
  }

  function selectVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const cap = VERSION_SPECS[v][0];
      const headerBits = 4 + (v <= 9 ? 8 : 16);
      const maxDataBytes = Math.floor((cap * 8 - headerBits) / 8);
      if (byteLen <= maxDataBytes) return v;
    }
    throw new Error('QRコードのデータ容量上限（約270バイト）を超えています。');
  }

  function buildCodewords(bytes, version) {
    const spec = VERSION_SPECS[version];
    const totalDataBytes = spec[0];
    const ecPerBlock = spec[1];
    const g1Blocks = spec[2];
    const g1Data = spec[3];
    const g2Blocks = spec[4];
    const g2Data = spec[5];

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Byte mode indicator (0100) + character count
    pushBits(0x4, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const totalBits = totalDataBytes * 8;
    const termLen = Math.min(4, totalBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataBytes.push(b);
    }

    const pad = [0xec, 0x11];
    let pIdx = 0;
    while (dataBytes.length < totalDataBytes) {
      dataBytes.push(pad[pIdx++ % 2]);
    }

    // RSブロック分割＆インターリーブ
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Blocks; i++) {
      const blk = dataBytes.slice(offset, offset + g1Data);
      offset += g1Data;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsEncode(blk, ecPerBlock)));
    }
    for (let i = 0; i < g2Blocks; i++) {
      const blk = dataBytes.slice(offset, offset + g2Data);
      offset += g2Data;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsEncode(blk, ecPerBlock)));
    }

    const out = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        out.push(ecBlocks[b][i]);
      }
    }
    return out;
  }

  function createMatrix(size) {
    return {
      size,
      mod: Array.from({ length: size }, () => new Int8Array(size)), // 0=light, 1=dark
      func: Array.from({ length: size }, () => new Uint8Array(size))
    };
  }

  function setFunc(m, r, c, dark) {
    if (r < 0 || r >= m.size || c < 0 || c >= m.size) return;
    m.mod[r][c] = dark ? 1 : 0;
    m.func[r][c] = 1;
  }

  function placeFinder(m, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr, c = left + dc;
        if (r < 0 || r >= m.size || c < 0 || c >= m.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(m, r, c, inOuter && (onBorder || inCore));
      }
    }
  }

  function placeAlignment(m, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setFunc(m, cr + dr, cc + dc, dark);
      }
    }
  }

  function placeFormatInfo(m, mask) {
    const bits = FORMAT_BITS_L[mask];
    const sz = m.size;
    for (let i = 0; i <= 5; i++) setFunc(m, 8, i, (bits >> (14 - i)) & 1);
    setFunc(m, 8, 7, (bits >> 8) & 1);
    setFunc(m, 8, 8, (bits >> 7) & 1);
    setFunc(m, 7, 8, (bits >> 6) & 1);
    for (let i = 0; i <= 5; i++) setFunc(m, 5 - i, 8, (bits >> (5 - i)) & 1);

    for (let i = 0; i <= 6; i++) setFunc(m, sz - 1 - i, 8, (bits >> (14 - i)) & 1);
    for (let i = 0; i <= 7; i++) setFunc(m, 8, sz - 8 + i, (bits >> (7 - i)) & 1);
  }

  function placeVersionInfo(m, version) {
    const vBits = VERSION_SPECS[version][7];
    if (!vBits) return;
    const sz = m.size;
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = sz - 11 + (i % 3);
      setFunc(m, r, c, bit);
      setFunc(m, c, r, bit);
    }
  }

  function placeDataBits(m, codewords) {
    const sz = m.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = sz - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < sz; step++) {
        const r = upward ? (sz - 1 - step) : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (m.func[r][c]) continue;
          let dark = 0;
          if (bitIdx < totalBits) {
            dark = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          m.mod[r][c] = dark;
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return ((r + c) % 2) === 0;
      case 1: return (r % 2) === 0;
      case 2: return (c % 3) === 0;
      case 3: return ((r + c) % 3) === 0;
      case 4: return ((Math.floor(r / 2) + Math.floor(c / 3)) % 2) === 0;
      case 5: return (((r * c) % 2) + ((r * c) % 3)) === 0;
      case 6: return ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0;
      case 7: return ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0;
      default: return false;
    }
  }

  function applyMask(m, mask) {
    const sz = m.size;
    for (let r = 0; r < sz; r++) {
      for (let c = 0; c < sz; c++) {
        if (!m.func[r][c] && maskBit(mask, r, c)) {
          m.mod[r][c] ^= 1;
        }
      }
    }
  }

  function calcPenalty(m) {
    const sz = m.size;
    let pen = 0;
    // Rule 1: 同一色連続
    for (let r = 0; r < sz; r++) {
      let run = 1;
      for (let c = 1; c < sz; c++) {
        if (m.mod[r][c] === m.mod[r][c - 1]) {
          run++;
          if (run === 5) pen += 3;
          else if (run > 5) pen += 1;
        } else {
          run = 1;
        }
      }
    }
    for (let c = 0; c < sz; c++) {
      let run = 1;
      for (let r = 1; r < sz; r++) {
        if (m.mod[r][c] === m.mod[r - 1][c]) {
          run++;
          if (run === 5) pen += 3;
          else if (run > 5) pen += 1;
        } else {
          run = 1;
        }
      }
    }
    // Rule 2: 2x2同色ブロック
    for (let r = 0; r < sz - 1; r++) {
      for (let c = 0; c < sz - 1; c++) {
        const v = m.mod[r][c];
        if (v === m.mod[r][c + 1] && v === m.mod[r + 1][c] && v === m.mod[r + 1][c + 1]) {
          pen += 3;
        }
      }
    }
    // Rule 3: ファインダー様パターン (1:1:3:1:1 + 4白モジュール)
    const matchP = (arr, idx) => (
      (arr[idx]===1 && arr[idx+1]===0 && arr[idx+2]===1 && arr[idx+3]===1 && arr[idx+4]===1 && arr[idx+5]===0 && arr[idx+6]===1 &&
       arr[idx+7]===0 && arr[idx+8]===0 && arr[idx+9]===0 && arr[idx+10]===0) ||
      (arr[idx]===0 && arr[idx+1]===0 && arr[idx+2]===0 && arr[idx+3]===0 &&
       arr[idx+4]===1 && arr[idx+5]===0 && arr[idx+6]===1 && arr[idx+7]===1 && arr[idx+8]===1 && arr[idx+9]===0 && arr[idx+10]===1)
    );
    for (let r = 0; r < sz; r++) {
      const row = m.mod[r];
      for (let c = 0; c <= sz - 11; c++) {
        if (matchP(row, c)) pen += 40;
      }
    }
    const colBuf = new Int8Array(sz);
    for (let c = 0; c < sz; c++) {
      for (let r = 0; r < sz; r++) colBuf[r] = m.mod[r][c];
      for (let r = 0; r <= sz - 11; r++) {
        if (matchP(colBuf, r)) pen += 40;
      }
    }
    // Rule 4: 黒比率の偏り
    let dark = 0;
    for (let r = 0; r < sz; r++) {
      for (let c = 0; c < sz; c++) dark += m.mod[r][c];
    }
    const pct = (dark * 100) / (sz * sz);
    pen += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return pen;
  }

  function generateMatrix(text) {
    const bytes = toUtf8Bytes(String(text || ''));
    const version = selectVersion(bytes.length);
    const size = version * 4 + 17;
    const codewords = buildCodewords(bytes, version);

    const base = createMatrix(size);
    placeFinder(base, 0, 0);
    placeFinder(base, 0, size - 7);
    placeFinder(base, size - 7, 0);

    // タイミングパターン
    for (let i = 8; i < size - 8; i++) {
      setFunc(base, 6, i, i % 2 === 0);
      setFunc(base, i, 6, i % 2 === 0);
    }
    // Dark module
    setFunc(base, size - 8, 8, true);

    // アライメントパターン（3隅のファインダー重複のみ除外。行6・列6のタイミング上は規格通り配置）
    const coords = VERSION_SPECS[version][6];
    const lastIdx = coords.length - 1;
    for (let i = 0; i < coords.length; i++) {
      for (let j = 0; j < coords.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === lastIdx) || (i === lastIdx && j === 0)) continue;
        placeAlignment(base, coords[i], coords[j]);
      }
    }

    // Format / Version 領域予約
    placeFormatInfo(base, 0);
    placeVersionInfo(base, version);
    placeDataBits(base, codewords);

    // 最適マスク探索
    let bestMask = 0;
    let bestPen = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const cand = {
        size,
        mod: base.mod.map(row => new Int8Array(row)),
        func: base.func
      };
      applyMask(cand, mask);
      placeFormatInfo(cand, mask);
      const p = calcPenalty(cand);
      if (p < bestPen) {
        bestPen = p;
        bestMask = mask;
      }
    }

    applyMask(base, bestMask);
    placeFormatInfo(base, bestMask);
    return { size, mod: base.mod, version };
  }

  function drawToCanvas(canvas, text, opts) {
    if (!canvas) throw new Error('描画先のCanvasが見つかりません。');
    const o = opts || {};
    const quiet = o.quiet !== undefined ? o.quiet : 4;
    const targetPx = o.size || 240;
    const fg = o.fg || '#0f172a';
    const bg = o.bg || '#ffffff';

    const qr = generateMatrix(text);
    const totalModules = qr.size + quiet * 2;
    const scale = Math.max(2, Math.floor(targetPx / totalModules));
    const dim = totalModules * scale;

    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, dim, dim);

    ctx.fillStyle = fg;
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.mod[r][c]) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
    return { width: dim, height: dim, version: qr.version };
  }

  global.SlotQR = {
    generateMatrix,
    drawToCanvas
  };
})(window);