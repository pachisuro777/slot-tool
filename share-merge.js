/* share-merge.js v3.4.0 - 狙い台予測「台データ LINE共有・取込（圧縮URL＆貼り付け取込）＋共通・安全マージ確認モーダル（差枚未入力対応）」 */
(function (global) {
  'use strict';

  const STYLE_ID = 'slotShareMergeStyle';
  const LINE_MODAL_ID = 'lineShareModal';
  const MERGE_MODAL_ID = 'safeMergeModal';

  const SHARE_DAY_TYPES = ['normal', 'special', 'weekend', 'new'];
  const SHARE_URL_WARN_LEN = 3500;
  const SHARE_URL_HARD_MAX = 6000;
  const SHARE_TOKEN_MAX_LEN = 50000;
  const SHARE_DECOMPRESSED_MAX_BYTES = 2 * 1024 * 1024;

  let ctx = null;
  let initialized = false;
  let lsBuildSeq = 0;
  let lsCurrentShareUrl = '';
  let lsCurrentShareText = '';
  let lsCurrentRecCount = 0;
  let pendingSafeMerge = null;

  function esc(str) {
    if (ctx && typeof ctx.escapeHtml === 'function') return ctx.escapeHtml(str);
    const a = '&';
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (s) {
      return { '&': a + 'amp;', '<': a + 'lt;', '>': a + 'gt;', '"': a + 'quot;', "'": a + '#39;' }[s];
    });
  }

  function norm(s) {
    if (ctx && typeof ctx.normStr === 'function') return ctx.normStr(s);
    return String(s || '')
      .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); })
      .replace(/Ⅵ/g, '6').replace(/Ⅴ/g, '5').replace(/Ⅳ/g, '4').replace(/Ⅲ/g, '3').replace(/Ⅱ/g, '2').replace(/Ⅰ/g, '1')
      .replace(/[\s （）()・\-_]/g, '')
      .toLowerCase();
  }

  function toast(msg) {
    if (ctx && typeof ctx.showToast === 'function') ctx.showToast(msg);
  }

  function copyTextWithFallback(text, okMsg) {
    if (!text) return;
    const doFallback = function () {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        toast(okMsg || 'コピーしました');
      } catch (e) {
        toast('コピーに失敗しました');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(okMsg || 'コピーしました');
      }).catch(doFallback);
    } else {
      doFallback();
    }
  }

  function uint8ToBase64Url(bytes) {
    let bin = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToUint8(b64url) {
    let b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function encodeSharePayloadToToken(payloadObj) {
    const jsonStr = JSON.stringify(payloadObj);
    const rawBytes = new TextEncoder().encode(jsonStr);
    if (typeof CompressionStream === 'function') {
      try {
        const cs = new CompressionStream('deflate-raw');
        const writer = cs.writable.getWriter();
        writer.write(rawBytes);
        writer.close();
        const buf = await new Response(cs.readable).arrayBuffer();
        const compBytes = new Uint8Array(buf);
        if (compBytes.length < rawBytes.length) {
          return 'z.' + uint8ToBase64Url(compBytes);
        }
      } catch (e) {}
    }
    return 'u.' + uint8ToBase64Url(rawBytes);
  }

  async function decodeShareTokenToPayload(token) {
    const clean = String(token || '').trim();
    if (!clean || clean.length > SHARE_TOKEN_MAX_LEN) {
      throw new Error('共有データが空か、サイズ上限を超えています。');
    }
    let mode = '';
    let b64 = '';
    if (clean.startsWith('z.')) {
      mode = 'z';
      b64 = clean.slice(2);
    } else if (clean.startsWith('u.')) {
      mode = 'u';
      b64 = clean.slice(2);
    } else {
      throw new Error('共有データの形式が認識できません（先頭識別子が不正です）。');
    }
    if (!/^[A-Za-z0-9_-]+$/.test(b64)) {
      throw new Error('共有URLの途中で文字が欠けているか、不正な文字が含まれています。');
    }
    const bytes = base64UrlToUint8(b64);
    let jsonStr = '';
    if (mode === 'z') {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('お使いのブラウザは圧縮共有URLの展開に対応していません（iOS 16.4以降／最新Chromeをご利用ください）。');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const reader = ds.readable.getReader();
      const chunks = [];
      let totalLen = 0;
      while (true) {
        const res = await reader.read();
        if (res.done) break;
        if (res.value) {
          totalLen += res.value.byteLength;
          if (totalLen > SHARE_DECOMPRESSED_MAX_BYTES) {
            try { reader.cancel(); } catch (e) {}
            throw new Error('展開後のデータサイズが上限を超えています。');
          }
          chunks.push(res.value);
        }
      }
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      chunks.forEach(function (c) { merged.set(c, offset); offset += c.byteLength; });
      jsonStr = new TextDecoder().decode(merged);
    } else {
      if (bytes.byteLength > SHARE_DECOMPRESSED_MAX_BYTES) {
        throw new Error('データサイズが上限を超えています。');
      }
      jsonStr = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !Array.isArray(parsed.m) || !Array.isArray(parsed.d) || !Array.isArray(parsed.g)) {
      throw new Error('共有データの構造が正しくありません。');
    }
    return parsed;
  }

  function extractShareTokenFromText(rawText) {
    const txt = String(rawText || '').trim();
    if (!txt) return { token: '', rawUrl: '' };
    const urlMatch = txt.match(/https?:\/\/[^\s"'<>]*#share=([zu]\.[A-Za-z0-9_-]+)/);
    if (urlMatch) return { token: urlMatch[1], rawUrl: urlMatch[0] };
    const hashMatch = txt.match(/#share=([zu]\.[A-Za-z0-9_-]+)/);
    if (hashMatch) {
      const baseUrl = global.location.origin + global.location.pathname;
      return { token: hashMatch[1], rawUrl: baseUrl + '#share=' + hashMatch[1] };
    }
    const bareMatch = txt.match(/\b([zu]\.[A-Za-z0-9_-]{20,})\b/);
    if (bareMatch) {
      const baseUrl = global.location.origin + global.location.pathname;
      return { token: bareMatch[1], rawUrl: baseUrl + '#share=' + bareMatch[1] };
    }
    return { token: '', rawUrl: '' };
  }

  function parseCompactSharePayloadToMergeData(payload, sourceType, sourceLabel, rawShareUrl) {
    const storeName = String(payload.s || '').trim().slice(0, 40) || '共有店舗';
    const srcStoreId = 'share_store_0';
    const srcStores = [{ srcId: srcStoreId, name: storeName }];
    const defList = (ctx && Array.isArray(ctx.defaultMachines)) ? ctx.defaultMachines : [];

    const srcMachines = [];
    const machMap = {};
    payload.m.forEach(function (entry, idx) {
      const mName = Array.isArray(entry) ? String(entry[0] || '').trim().slice(0, 40) : String(entry || '').trim().slice(0, 40);
      if (!mName) return;
      const rtCode = Array.isArray(entry) ? Number(entry[1]) : 0;
      const defHit = defList.find(function (d) { return norm(d.name) === norm(mName); });
      const mid = 'share_m_' + idx;
      const mItem = defHit
        ? Object.assign({}, defHit, { id: mid })
        : {
            id: mid,
            name: mName,
            ruleType: rtCode === 1 ? 'diff' : 'comb',
            minGames: 3000,
            combThreshold: 135,
            regThreshold: 300,
            diffThreshold: 1500,
            firstHitThreshold: 300
          };
      srcMachines.push(mItem);
      machMap[mid] = mItem;
    });

    const dates = Array.isArray(payload.d) ? payload.d : [];
    const dTypes = Array.isArray(payload.t) ? payload.t : [];
    const validRecs = [];
    let skippedInvalid = 0;

    payload.g.forEach(function (grp) {
      if (!Array.isArray(grp) || grp.length < 3) return;
      const mi = Number(grp[0]);
      const di = Number(grp[1]);
      const rows = grp[2];
      const mid = 'share_m_' + mi;
      const dateStr = dates[di];
      if (!machMap[mid] || typeof dateStr !== 'string' || !Array.isArray(rows)) {
        if (Array.isArray(rows)) skippedInvalid += rows.length;
        return;
      }
      const dtCode = SHARE_DAY_TYPES[Number(dTypes[di])] || 'normal';
      rows.forEach(function (row) {
        if (!Array.isArray(row) || row.length < 5) {
          skippedInvalid++;
          return;
        }
        const rawRec = {
          id: ctx.sanitizeSafeId('', 'rec'),
          storeId: srcStoreId,
          machineId: mid,
          date: dateStr,
          dayType: dtCode,
          unit: row[0],
          games: row[1],
          big: row[2],
          reg: row[3],
          diff: row[4],
          memo: row.length >= 6 ? String(row[5] || '') : ''
        };
        const clean = ctx.sanitizeRecord(rawRec, machMap);
        if (clean) validRecs.push(clean);
        else skippedInvalid++;
      });
    });

    const evTags = {};
    if (payload.e && typeof payload.e === 'object') {
      Object.keys(payload.e).forEach(function (diStr) {
        const di = Number(diStr);
        if (!Number.isInteger(di) || di < 0 || di >= dates.length) return;
        const dtStr = dates[di];
        const cleanTag = String(payload.e[diStr] || '').trim().slice(0, 30);
        if (cleanTag && typeof dtStr === 'string' && ctx.isValidRealDateStr(dtStr)) {
          evTags[srcStoreId + '_' + dtStr] = cleanTag;
        }
      });
    }
    return {
      sourceType: sourceType,
      sourceLabel: sourceLabel,
      rawShareUrl: rawShareUrl || '',
      srcStores: srcStores,
      srcMachines: srcMachines,
      records: validRecs,
      eventTagByStoreDate: evTags,
      skippedInvalid: skippedInvalid
    };
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + LINE_MODAL_ID + ' { z-index: 135; }',
      '#' + MERGE_MODAL_ID + ' { z-index: 145; }',
      '.ls-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 10px; }',
      '.ls-tab-btn { padding: 7px 6px; font-size: 12px; font-weight: 700; text-align: center; background: var(--bg); border: 1px solid var(--border); color: var(--muted); border-radius: 8px; }',
      '.ls-tab-btn.active { background: var(--accent-dark); border-color: var(--accent); color: #fff; }',
      '.ls-panel { display: none; }',
      '.ls-panel.active { display: block; }',
      '.ls-custom-dates { display: none; grid-template-columns: 1fr auto 1fr; gap: 6px; align-items: center; background: var(--bg); border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 8px; padding: 8px; margin-top: 8px; }',
      '.ls-custom-dates.open { display: grid; }',
      '.ls-custom-dates input[type="date"] { padding: 6px 7px; font-size: 13px; }',
      '.ls-status-box { border-radius: 8px; padding: 9px 10px; margin-top: 10px; font-size: 12px; line-height: 1.5; border: 1px solid var(--border); background: var(--bg); color: var(--text); }',
      '.ls-status-box.good { background: var(--green-bg); border-color: rgba(34, 197, 94, 0.5); color: #bbf7d0; }',
      '.ls-status-box.warn { background: var(--amber-bg); border-color: rgba(245, 158, 11, 0.5); color: #fde68a; }',
      '.ls-status-box.danger { background: var(--red-bg); border-color: rgba(239, 68, 68, 0.5); color: #fecaca; }',
      '.ls-preview-pre { background: #020617; border: 1px solid var(--border); border-radius: 6px; padding: 8px; font-size: 11px; color: #cbd5e1; white-space: pre-wrap; word-break: break-all; margin: 8px 0 0 0; line-height: 1.45; max-height: 110px; overflow-y: auto; font-family: inherit; }',
      '.sm-summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; text-align: center; margin: 8px 0; }',
      '.sm-sum-card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 7px 4px; }',
      '.sm-sum-lbl { font-size: 10px; color: var(--muted); }',
      '.sm-sum-val { font-size: 15px; font-weight: 800; color: var(--accent); margin-top: 2px; }',
      '.sm-sum-val.pos { color: #4ade80; }',
      '.sm-sum-val.warn { color: #fbbf24; }',
      '.sm-sum-val.neg { color: #f87171; }',
      '.sm-store-map-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; }',
      '.sm-store-row { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; border-bottom: 1px dashed var(--border); }',
      '.sm-store-row:last-child { border-bottom: none; padding-bottom: 0; }',
      '.sm-store-row:first-child { padding-top: 0; }',
      '.sm-store-row select { padding: 6px 8px; font-size: 13px; }',
      '.sm-rule-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }',
      '.sm-rule-sub { display: block; font-size: 10px; color: var(--muted); margin-left: 22px; margin-top: -2px; margin-bottom: 4px; line-height: 1.35; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModals() {
    ensureStyle();
    if (!document.getElementById(LINE_MODAL_ID)) {
      const lsDiv = document.createElement('div');
      lsDiv.id = LINE_MODAL_ID;
      lsDiv.className = 'modal-backdrop';
      lsDiv.innerHTML = [
        '<div class="modal">',
        '  <h2>',
        '    <span>台データ LINE共有・取込</span>',
        '    <button type="button" class="small" id="lsCloseBtn">閉じる</button>',
        '  </h2>',
        '  <div class="ls-tabs">',
        '    <button type="button" class="ls-tab-btn active" id="lsTabSend">送る（共有URL作成）</button>',
        '    <button type="button" class="ls-tab-btn" id="lsTabRecv">受け取る（貼り付け取込）</button>',
        '  </div>',
        '  <div id="lsPanelSend" class="ls-panel active">',
        '    <div style="font-size:12px;color:var(--muted);margin-bottom:8px;">',
        '      送信対象店舗: <strong id="lsStoreName" style="color:var(--accent);">-</strong>',
        '    </div>',
        '    <div class="form-grid">',
        '      <div class="field">',
        '        <label>対象期間</label>',
        '        <select id="lsPeriodSelect">',
        '          <option value="day">選択日のみ</option>',
        '          <option value="3">直近3日</option>',
        '          <option value="5" selected>直近5日（標準）</option>',
        '          <option value="7">直近7日</option>',
        '          <option value="15">直近15日</option>',
        '          <option value="custom">任意期間（開始〜終了）</option>',
        '        </select>',
        '      </div>',
        '      <div class="field">',
        '        <label>対象機種</label>',
        '        <select id="lsScopeSelect">',
        '          <option value="current">選択機種のみ</option>',
        '          <option value="all">データあり全機種</option>',
        '        </select>',
        '      </div>',
        '    </div>',
        '    <div id="lsCustomDateRow" class="ls-custom-dates">',
        '      <input type="date" id="lsDateFrom" min="2000-01-01" max="2099-12-31">',
        '      <span style="font-size:12px;color:var(--muted);font-weight:700;">〜</span>',
        '      <input type="date" id="lsDateTo" min="2000-01-01" max="2099-12-31">',
        '    </div>',
        '    <div id="lsStatusBox" class="ls-status-box">集計中...</div>',
        '    <pre id="lsPreviewPre" class="ls-preview-pre" style="display:none;"></pre>',
        '    <div class="btn-row" style="margin-top:10px;">',
        '      <button type="button" class="success" id="lsShareBtn" disabled>LINE等で送る</button>',
        '      <button type="button" class="primary" id="lsCopyAllBtn" disabled>共有文面をコピー</button>',
        '      <button type="button" id="lsCopyUrlBtn" disabled>URLのみコピー</button>',
        '    </div>',
        '    <div style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.45;">',
        '      ※店舗名を含めて圧縮URLを生成します（サーバーには送信されません）。データ量が多い場合は期間や機種を分けて送信してください。',
        '    </div>',
        '  </div>',
        '  <div id="lsPanelRecv" class="ls-panel">',
        '    <div class="alert info" style="margin-bottom:8px;">',
        '      LINEで届いた<strong>共有メッセージ全文（または共有URL）</strong>を貼り付けてください。実行前に必ず「安全マージ確認画面」が開くため、既存データが勝手に消えることはありません。',
        '    </div>',
        '    <div class="field">',
        '      <label>共有メッセージ / 共有URLを貼り付け</label>',
        '      <textarea id="lsPasteInput" rows="5" placeholder="例:&#10;【台データ共有】〇〇店...&#10;https://.../#share=z.eJw..."></textarea>',
        '    </div>',
        '    <div id="lsRecvError" class="form-error-box" role="alert"></div>',
        '    <div class="btn-row" style="margin-top:10px;">',
        '      <button type="button" class="primary" id="lsParseBtn">内容を確認して取込画面へ →</button>',
        '      <button type="button" id="lsClearPasteBtn">クリア</button>',
        '    </div>',
        '  </div>',
        '</div>'
      ].join('\n');
      document.body.appendChild(lsDiv);

      lsDiv.addEventListener('click', function (e) { if (e.target === lsDiv) closeLineShareModal(); });
      document.getElementById('lsCloseBtn').addEventListener('click', closeLineShareModal);
      document.getElementById('lsTabSend').addEventListener('click', function () { switchLineShareTab('send'); });
      document.getElementById('lsTabRecv').addEventListener('click', function () { switchLineShareTab('recv'); });
      document.getElementById('lsPeriodSelect').addEventListener('change', onLsPeriodChange);
      document.getElementById('lsScopeSelect').addEventListener('change', updateLineShareBuild);
      document.getElementById('lsDateFrom').addEventListener('change', updateLineShareBuild);
      document.getElementById('lsDateTo').addEventListener('change', updateLineShareBuild);
      document.getElementById('lsShareBtn').addEventListener('click', sendLineShareMessage);
      document.getElementById('lsCopyAllBtn').addEventListener('click', copyLineShareMessage);
      document.getElementById('lsCopyUrlBtn').addEventListener('click', copyLineShareUrlOnly);
      document.getElementById('lsParseBtn').addEventListener('click', parseAndPreviewPastedShare);
      document.getElementById('lsClearPasteBtn').addEventListener('click', clearLsPasteInput);
      document.getElementById('lsPasteInput').addEventListener('input', clearLsRecvError);
    }

    if (!document.getElementById(MERGE_MODAL_ID)) {
      const smDiv = document.createElement('div');
      smDiv.id = MERGE_MODAL_ID;
      smDiv.className = 'modal-backdrop';
      smDiv.innerHTML = [
        '<div class="modal">',
        '  <h2>',
        '    <span id="smTitle">共有データの安全マージ確認</span>',
        '    <button type="button" class="small" id="smCloseBtn">閉じる</button>',
        '  </h2>',
        '  <div id="smLineWarnBox" class="alert danger" style="display:none;margin-bottom:10px;">',
        '    <strong>LINEアプリ内ブラウザで開いています:</strong><br>',
        '    このまま取り込むと、普段使っているホーム画面アプリ（PWA）やSafari/Chromeのデータには反映されません。<br>',
        '    下のボタンで共有URLをコピーし、普段のアプリの<strong>「LINE共有 → 受け取る」</strong>から貼り付けて取り込んでください。',
        '    <div style="margin-top:8px;">',
        '      <button type="button" class="small primary" id="smCopyPendingBtn">共有URLをコピーする</button>',
        '    </div>',
        '  </div>',
        '  <div id="smMetaBox" style="font-size:12px;color:var(--muted);margin-bottom:8px;line-height:1.5;"></div>',
        '  <div id="smStoreMapWrap">',
        '    <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">1. 取込先店舗の確認（表記ゆれによる別店舗増殖を防止）</div>',
        '    <div id="smStoreMapBox" class="sm-store-map-box"></div>',
        '    <div id="smArchivedRestoreWrap" style="display:none;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.45);border-radius:8px;padding:7px 9px;margin:-2px 0 8px 0;font-size:11px;color:#fde68a;">',
        '      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin:0;">',
        '        <input type="checkbox" id="smAutoUnarchiveChk" checked style="width:15px;height:15px;margin:0;flex-shrink:0;">',
        '        <span>取り込み先の<strong>非表示（閉店等）店舗を自動で再表示</strong>する（推奨）</span>',
        '      </label>',
        '    </div>',
        '  </div>',
        '  <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">2. 事前差分サマリー（まだ保存されていません）</div>',
        '  <div id="smSummaryGrid" class="sm-summary-grid"></div>',
        '  <div id="smDetailNote" style="font-size:11px;color:var(--muted);margin-bottom:8px;line-height:1.45;"></div>',
        '  <div class="sm-rule-box">',
        '    <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">3. 既存台と重複したデータの扱い</div>',
        '    <label class="radio-row"><input type="radio" name="smConflictMode" value="skip" checked> <strong>既存データを優先（重複台はスキップ・推奨）</strong></label>',
        '    <span class="sm-rule-sub">自分の端末にある台は1件も変更せず、未登録の台・日付だけを安全に追加します。</span>',
        '    <label class="radio-row"><input type="radio" name="smConflictMode" value="maxGames"> <strong>回転数が多い方を採用（進捗優先）</strong></label>',
        '    <span class="sm-rule-sub">同一台で総G数が大きい方を採用します（同G数時は既存優先／相手メモ空欄時は既存メモを保持）。</span>',
        '    <label class="radio-row"><input type="radio" name="smConflictMode" value="overwrite"> 相手のデータで上書きする</label>',
        '    <span class="sm-rule-sub">修正版の再送など、重複台を相手データで明示的に差し替えたい場合のみ選択してください。</span>',
        '  </div>',
        '  <div style="font-size:11px;color:#fde68a;background:var(--amber-bg);border:1px solid rgba(245,158,11,0.4);border-radius:7px;padding:7px 9px;margin-bottom:10px;line-height:1.45;">',
        '    ※統合実行の直前に現在のデータを自動退避します。意図と異なる結果になっても「データ管理 → 直前の状態へ戻す (Undo)」から復旧できます。',
        '  </div>',
        '  <div class="btn-row" style="margin-top:0;">',
        '    <button type="button" id="smCancelBtn">キャンセル</button>',
        '    <button type="button" class="success" id="smExecBtn">この条件で統合を実行</button>',
        '  </div>',
        '</div>'
      ].join('\n');
      document.body.appendChild(smDiv);

      document.getElementById('smCloseBtn').addEventListener('click', closeSafeMergeModal);
      document.getElementById('smCancelBtn').addEventListener('click', closeSafeMergeModal);
      document.getElementById('smCopyPendingBtn').addEventListener('click', copyPendingShareUrl);
      document.getElementById('smExecBtn').addEventListener('click', executeSafeMerge);
      smDiv.querySelectorAll('input[name="smConflictMode"]').forEach(function (radio) {
        radio.addEventListener('change', updateSafeMergePreview);
      });
    }
  }

  function clearLsRecvError() {
    const box = document.getElementById('lsRecvError');
    if (box) { box.classList.remove('show'); box.innerHTML = ''; }
    const inp = document.getElementById('lsPasteInput');
    if (inp) inp.classList.remove('input-err');
  }

  function showLsRecvError(msg) {
    const box = document.getElementById('lsRecvError');
    if (box) {
      box.innerHTML = '<strong>入力エラー:</strong> ' + esc(msg);
      box.classList.add('show');
    }
    const inp = document.getElementById('lsPasteInput');
    if (inp) {
      inp.classList.add('input-err');
      try { inp.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function openLineShareModal(initialTab) {
    if (!ctx) return;
    ensureModals();
    clearLsRecvError();
    const stObj = ctx.getState();
    const sid = ctx.getCurrentStoreId();
    const st = stObj.stores.find(function (s) { return s.id === sid; });
    const stEl = document.getElementById('lsStoreName');
    if (stEl) stEl.textContent = st ? st.name : '未選択';

    const m = ctx.getCurrentMachine();
    const scopeSel = document.getElementById('lsScopeSelect');
    if (scopeSel && scopeSel.options.length >= 2) {
      scopeSel.options[0].textContent = m ? ('選択機種のみ（' + m.name + '）') : '選択機種のみ';
    }
    const perSel = document.getElementById('lsPeriodSelect');
    const selDate = ctx.getInputDate();
    if (perSel && perSel.options.length >= 1) {
      perSel.options[0].textContent = '選択日のみ（' + selDate + '）';
    }

    switchLineShareTab(initialTab === 'recv' ? 'recv' : 'send');
    document.getElementById(LINE_MODAL_ID).classList.add('open');
    if (initialTab !== 'recv') {
      updateLineShareBuild();
    }
  }

  function closeLineShareModal() {
    clearLsRecvError();
    const el = document.getElementById(LINE_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function switchLineShareTab(tab) {
    const isSend = tab !== 'recv';
    document.getElementById('lsTabSend').classList.toggle('active', isSend);
    document.getElementById('lsTabRecv').classList.toggle('active', !isSend);
    document.getElementById('lsPanelSend').classList.toggle('active', isSend);
    document.getElementById('lsPanelRecv').classList.toggle('active', !isSend);
    if (isSend) updateLineShareBuild();
  }

  function onLsPeriodChange() {
    const mode = document.getElementById('lsPeriodSelect').value;
    const row = document.getElementById('lsCustomDateRow');
    const isCustom = mode === 'custom';
    row.classList.toggle('open', isCustom);
    if (isCustom && ctx) {
      const fEl = document.getElementById('lsDateFrom');
      const tEl = document.getElementById('lsDateTo');
      if (!fEl.value || !tEl.value) {
        const stObj = ctx.getState();
        const sid = ctx.getCurrentStoreId();
        const scope = document.getElementById('lsScopeSelect').value;
        const mid = scope === 'all' ? null : ctx.getCurrentMachineId();
        const pool = stObj.records.filter(function (r) { return r.storeId === sid && (mid ? r.machineId === mid : true); });
        const baseEnd = pool.length > 0
          ? pool.reduce(function (mx, r) { return r.date > mx ? r.date : mx; }, pool[0].date)
          : ctx.getInputDate();
        if (!tEl.value) tEl.value = baseEnd;
        if (!fEl.value) fEl.value = ctx.addDays(baseEnd, -4);
      }
    }
    updateLineShareBuild();
  }

  function setLsActionButtonsDisabled(dis) {
    ['lsShareBtn', 'lsCopyAllBtn', 'lsCopyUrlBtn'].forEach(function (id) {
      const b = document.getElementById(id);
      if (b) b.disabled = !!dis;
    });
  }

  async function updateLineShareBuild() {
    if (!ctx) return;
    const seq = ++lsBuildSeq;
    const stObj = ctx.getState();
    const sid = ctx.getCurrentStoreId();
    const st = stObj.stores.find(function (s) { return s.id === sid; });
    const stBox = document.getElementById('lsStatusBox');
    const preEl = document.getElementById('lsPreviewPre');
    lsCurrentShareUrl = '';
    lsCurrentShareText = '';
    lsCurrentRecCount = 0;

    if (!st) {
      stBox.className = 'ls-status-box danger';
      stBox.textContent = '対象店舗が選択されていません。';
      preEl.style.display = 'none';
      setLsActionButtonsDisabled(true);
      return;
    }

    const periodMode = document.getElementById('lsPeriodSelect').value;
    const scopeMode = document.getElementById('lsScopeSelect').value;
    const mid = scopeMode === 'all' ? null : ctx.getCurrentMachineId();
    let recs = stObj.records.filter(function (r) { return r.storeId === sid && (mid ? r.machineId === mid : true); });

    let periodLabel = '';
    if (periodMode === 'day') {
      const selDate = ctx.getInputDate();
      recs = recs.filter(function (r) { return r.date === selDate; });
      periodLabel = selDate;
    } else if (periodMode === 'custom') {
      const dFrom = (document.getElementById('lsDateFrom').value || '').trim();
      const dTo = (document.getElementById('lsDateTo').value || '').trim();
      if (dFrom && !ctx.isValidRealDateStr(dFrom)) {
        stBox.className = 'ls-status-box danger';
        stBox.textContent = '開始日の形式が不正です。';
        preEl.style.display = 'none';
        setLsActionButtonsDisabled(true);
        return;
      }
      if (dTo && !ctx.isValidRealDateStr(dTo)) {
        stBox.className = 'ls-status-box danger';
        stBox.textContent = '終了日の形式が不正です。';
        preEl.style.display = 'none';
        setLsActionButtonsDisabled(true);
        return;
      }
      if (dFrom && dTo && dFrom > dTo) {
        stBox.className = 'ls-status-box danger';
        stBox.textContent = '開始日が終了日より後になっています。日付を見直してください。';
        preEl.style.display = 'none';
        setLsActionButtonsDisabled(true);
        return;
      }
      if (dFrom) recs = recs.filter(function (r) { return r.date >= dFrom; });
      if (dTo) recs = recs.filter(function (r) { return r.date <= dTo; });
      periodLabel = (dFrom || '最初') + '〜' + (dTo || '最新');
    } else {
      const days = Number(periodMode) || 5;
      if (recs.length > 0) {
        const latestDate = recs.reduce(function (mx, r) { return r.date > mx ? r.date : mx; }, recs[0].date);
        const cutoff = ctx.addDays(latestDate, -(days - 1));
        recs = recs.filter(function (r) { return r.date >= cutoff; });
      }
      periodLabel = '直近' + days + '日';
    }

    if (recs.length === 0) {
      stBox.className = 'ls-status-box';
      stBox.textContent = '選択された条件に該当する登録データがありません（0件）。期間または対象機種を変更してください。';
      preEl.style.display = 'none';
      setLsActionButtonsDisabled(true);
      return;
    }

    const machList = [];
    const machIdxMap = {};
    const dateSet = {};
    recs.forEach(function (r) { dateSet[r.date] = true; });
    const dateList = Object.keys(dateSet).sort();
    const dateIdxMap = {};
    dateList.forEach(function (d, i) { dateIdxMap[d] = i; });

    const dateDayTypeMap = {};
    recs.forEach(function (r) {
      const dt = ctx.normalizeDayTypeCode(r.dayType);
      if (!dateDayTypeMap[r.date] || dt === 'special') dateDayTypeMap[r.date] = dt;
    });
    const dtArr = dateList.map(function (d) {
      const idx = SHARE_DAY_TYPES.indexOf(dateDayTypeMap[d] || 'normal');
      return idx >= 0 ? idx : 0;
    });

    const groupMap = {};
    recs.forEach(function (r) {
      let mi = machIdxMap[r.machineId];
      if (mi === undefined) {
        const mObj = stObj.machines.find(function (x) { return x.id === r.machineId; });
        const mName = mObj ? mObj.name : r.machineId;
        const rtCode = (mObj && mObj.ruleType === 'diff') ? 1 : 0;
        mi = machList.length;
        machIdxMap[r.machineId] = mi;
        machList.push([mName, rtCode]);
      }
      const di = dateIdxMap[r.date];
      const gKey = mi + '_' + di;
      if (!groupMap[gKey]) groupMap[gKey] = { mi: mi, di: di, rows: [] };
      const memoStr = String(r.memo || '').trim();
      const row = memoStr
        ? [r.unit, r.games, r.big, r.reg, r.diff, memoStr]
        : [r.unit, r.games, r.big, r.reg, r.diff];
      groupMap[gKey].rows.push(row);
    });

    const groups = Object.values(groupMap)
      .sort(function (a, b) { return (a.mi - b.mi) || (a.di - b.di); })
      .map(function (g) {
        g.rows.sort(function (a, b) { return a[0] - b[0]; });
        return [g.mi, g.di, g.rows];
      });

    const evTagObj = {};
    if (stObj.eventTagByStoreDate && typeof stObj.eventTagByStoreDate === 'object') {
      dateList.forEach(function (dtStr, di) {
        const rawT = stObj.eventTagByStoreDate[sid + '_' + dtStr];
        const cleanT = String(rawT || '').trim().slice(0, 30);
        if (cleanT) evTagObj[String(di)] = cleanT;
      });
    }
    const payload = { v: 1, s: st.name, m: machList, d: dateList, t: dtArr, g: groups };
    if (Object.keys(evTagObj).length > 0) payload.e = evTagObj;
    let token = '';
    try {
      token = await encodeSharePayloadToToken(payload);
    } catch (err) {
      if (seq !== lsBuildSeq) return;
      stBox.className = 'ls-status-box danger';
      stBox.textContent = '共有データの生成に失敗しました: ' + err.message;
      preEl.style.display = 'none';
      setLsActionButtonsDisabled(true);
      return;
    }
    if (seq !== lsBuildSeq) return;

    const baseUrl = global.location.origin + global.location.pathname;
    const shareUrl = baseUrl + '#share=' + token;
    const urlLen = shareUrl.length;
    const dateRangeTxt = dateList.length === 1
      ? dateList[0]
      : (dateList[0].slice(5).replace('-', '/') + '〜' + dateList[dateList.length - 1].slice(5).replace('-', '/') + ' (' + dateList.length + '日)');
    const machTxt = machList.length === 1 ? machList[0][0] : (machList.length + '機種');
    const shareText = [
      '【台データ共有】' + st.name + '｜' + machTxt,
      '期間: ' + dateRangeTxt + ' ／ 計' + recs.length + '件（' + periodLabel + '）',
      '※ホーム画面アプリ利用時はこの文面をコピーし、アプリ内「LINE共有→受け取る」へ貼付',
      shareUrl
    ].join('\n');

    lsCurrentShareUrl = shareUrl;
    lsCurrentShareText = shareText;
    lsCurrentRecCount = recs.length;

    const previewUrlShort = shareUrl.length > 96 ? (shareUrl.slice(0, 72) + '...' + shareUrl.slice(-16)) : shareUrl;
    preEl.textContent = [
      '【台データ共有】' + st.name + '｜' + machTxt,
      '期間: ' + dateRangeTxt + ' ／ 計' + recs.length + '件',
      '※ホーム画面アプリ利用時はこの文面をコピーし、アプリ内「LINE共有→受け取る」へ貼付',
      previewUrlShort
    ].join('\n');

    if (urlLen > SHARE_URL_HARD_MAX) {
      stBox.className = 'ls-status-box danger';
      stBox.innerHTML = '<strong>URL長超過 (' + urlLen.toLocaleString() + '文字 / ' + recs.length + '件):</strong> このままではLINEでURLが途中切断される恐れが高いため送信を制限しています。期間を短くするか、対象機種を「選択機種のみ」に分けて送信してください（全件まとめ共有は「データ管理 → JSON書き出し」をご利用ください）。';
      preEl.style.display = 'none';
      setLsActionButtonsDisabled(true);
    } else if (urlLen > SHARE_URL_WARN_LEN) {
      stBox.className = 'ls-status-box warn';
      stBox.innerHTML = '<strong>やや長め (' + urlLen.toLocaleString() + '文字 / ' + recs.length + '件・' + esc(machTxt) + '・' + esc(dateRangeTxt) + '):</strong> 送信は可能ですが、端末環境によりURLが途切れる場合は期間や機種を2回に分けて送ってください。';
      preEl.style.display = 'block';
      setLsActionButtonsDisabled(false);
    } else {
      stBox.className = 'ls-status-box good';
      stBox.innerHTML = '<strong>送信準備OK (' + urlLen.toLocaleString() + '文字 / ' + recs.length + '件・' + esc(machTxt) + '・' + esc(dateRangeTxt) + '):</strong> LINE共有に適したサイズです。';
      preEl.style.display = 'block';
      setLsActionButtonsDisabled(false);
    }
  }

  async function sendLineShareMessage() {
    if (!lsCurrentShareText || !lsCurrentShareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: '台データ共有', text: lsCurrentShareText });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    copyLineShareMessage();
  }

  function copyLineShareMessage() {
    if (!lsCurrentShareText) return;
    copyTextWithFallback(lsCurrentShareText, '共有文面（' + lsCurrentRecCount + '件・URL付き）をコピーしました');
  }

  function copyLineShareUrlOnly() {
    if (!lsCurrentShareUrl) return;
    copyTextWithFallback(lsCurrentShareUrl, '共有URL（' + lsCurrentRecCount + '件）をコピーしました');
  }

  function clearLsPasteInput() {
    const el = document.getElementById('lsPasteInput');
    if (el) el.value = '';
    clearLsRecvError();
  }

  async function parseAndPreviewPastedShare() {
    clearLsRecvError();
    const rawText = document.getElementById('lsPasteInput').value;
    const ext = extractShareTokenFromText(rawText);
    if (!ext.token) {
      showLsRecvError('共有URL（#share=...）が見つかりませんでした。LINEのメッセージ全文または共有URLをそのまま貼り付けてください。');
      return;
    }
    try {
      const payload = await decodeShareTokenToPayload(ext.token);
      const mergeData = parseCompactSharePayloadToMergeData(payload, 'paste', 'LINE貼り付け共有', ext.rawUrl);
      if (mergeData.records.length === 0) {
        showLsRecvError('取り込める有効な台データが見つかりませんでした。');
        return;
      }
      closeLineShareModal();
      openSafeMergeModal(mergeData);
    } catch (err) {
      showLsRecvError('読み込み失敗: ' + err.message);
    }
  }

  async function checkIncomingShareHash() {
    if (!ctx) return;
    const hash = global.location.hash || '';
    const m = hash.match(/^#share=([zu]\.[A-Za-z0-9_-]+)$/);
    if (!m) return;
    const token = m[1];
    const fullUrl = global.location.href;
    if (global.history && global.history.replaceState) {
      global.history.replaceState(null, document.title, global.location.pathname + global.location.search);
    }
    try {
      const payload = await decodeShareTokenToPayload(token);
      const mergeData = parseCompactSharePayloadToMergeData(payload, 'url', 'LINE共有URL', fullUrl);
      if (mergeData.records.length === 0) {
        if (typeof ctx.showBanner === 'function') {
          ctx.showBanner('warn', '<strong>共有URL読込エラー:</strong> 有効な台データが見つかりませんでした。');
        }
        return;
      }
      openSafeMergeModal(mergeData);
    } catch (err) {
      if (typeof ctx.showBanner === 'function') {
        ctx.showBanner('danger', '<strong>共有URL読込エラー:</strong> ' + esc(err.message));
      }
    }
  }

  function openSafeMergeModal(mergeData) {
    if (!ctx || !mergeData) return;
    ensureModals();
    const stObj = ctx.getState();
    const defList = Array.isArray(ctx.defaultMachines) ? ctx.defaultMachines : [];

    // 同一ペイロード内の重複 (storeId, machineId, date, unit) は後勝ち正規化
    const dedupMap = new Map();
    (mergeData.records || []).forEach(function (r) {
      const k = r.storeId + '__' + r.machineId + '__' + r.date + '__' + r.unit;
      dedupMap.set(k, r);
    });
    const dedupRecs = Array.from(dedupMap.values());

    // 未収載 storeId / machineId の安全補完
    const srcStores = (mergeData.srcStores || []).slice();
    const seenStoreIds = new Set(srcStores.map(function (s) { return s.srcId; }));
    const srcMachines = (mergeData.srcMachines || []).slice();
    const seenMachIds = new Set(srcMachines.map(function (m) { return m.id; }));

    dedupRecs.forEach(function (r) {
      if (!seenStoreIds.has(r.storeId)) {
        seenStoreIds.add(r.storeId);
        srcStores.push({ srcId: r.storeId, name: r.storeId });
      }
      if (!seenMachIds.has(r.machineId)) {
        seenMachIds.add(r.machineId);
        const hitCur = stObj.machines.find(function (m) { return m.id === r.machineId; });
        const hitDef = defList.find(function (d) { return d.id === r.machineId; });
        if (hitCur) {
          srcMachines.push(Object.assign({}, hitCur));
        } else if (hitDef) {
          srcMachines.push(Object.assign({}, hitDef));
        } else {
          srcMachines.push({
            id: r.machineId,
            name: r.machineId,
            ruleType: 'comb',
            minGames: 3000,
            combThreshold: 135,
            regThreshold: 300,
            diffThreshold: 1500,
            firstHitThreshold: 300
          });
        }
      }
    });

    const storeMapping = {};
    srcStores.forEach(function (ss) {
      const hit = stObj.stores.find(function (s) { return norm(s.name) === norm(ss.name); });
      storeMapping[ss.srcId] = hit ? hit.id : '__new__';
    });

    pendingSafeMerge = {
      sourceType: mergeData.sourceType || 'url',
      sourceLabel: mergeData.sourceLabel || '共有データ',
      rawShareUrl: mergeData.rawShareUrl || '',
      srcStores: srcStores,
      srcMachines: srcMachines,
      records: dedupRecs,
      eventTagByStoreDate: (mergeData.eventTagByStoreDate && typeof mergeData.eventTagByStoreDate === 'object') ? mergeData.eventTagByStoreDate : {},
      skippedInvalid: mergeData.skippedInvalid || 0,
      storeMapping: storeMapping
    };

    const titleEl = document.getElementById('smTitle');
    if (titleEl) {
      titleEl.textContent = pendingSafeMerge.sourceType === 'json' ? 'JSONマージの安全確認' : '共有データの安全マージ確認';
    }

    const isLineInApp = pendingSafeMerge.sourceType === 'url' && /\bLine\//i.test(navigator.userAgent || '');
    const warnBox = document.getElementById('smLineWarnBox');
    if (warnBox) warnBox.style.display = isLineInApp ? 'block' : 'none';

    const skipRadio = document.querySelector('#' + MERGE_MODAL_ID + ' input[name="smConflictMode"][value="skip"]');
    if (skipRadio) skipRadio.checked = true;
    const unarchChk = document.getElementById('smAutoUnarchiveChk');
    if (unarchChk) unarchChk.checked = true;

    renderSafeMergeStoreMapping();
    updateSafeMergePreview();
    document.getElementById(MERGE_MODAL_ID).classList.add('open');
  }

  function closeSafeMergeModal() {
    pendingSafeMerge = null;
    const el = document.getElementById(MERGE_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function copyPendingShareUrl() {
    if (!pendingSafeMerge || !pendingSafeMerge.rawShareUrl) return;
    copyTextWithFallback(pendingSafeMerge.rawShareUrl, '共有URLをコピーしました。普段のアプリの「LINE共有 → 受け取る」へ貼り付けてください');
  }

  function renderSafeMergeStoreMapping() {
    const box = document.getElementById('smStoreMapBox');
    if (!box || !pendingSafeMerge || !ctx) return;
    const stObj = ctx.getState();
    const srcStores = pendingSafeMerge.srcStores || [];
    box.innerHTML = srcStores.map(function (ss, idx) {
      const curTarget = pendingSafeMerge.storeMapping[ss.srcId] || '__new__';
      const cnt = pendingSafeMerge.records.filter(function (r) { return r.storeId === ss.srcId; }).length;
      const matchedHit = stObj.stores.find(function (s) { return norm(s.name) === norm(ss.name); });
      const opts = [];
      stObj.stores.forEach(function (s) {
        const isExact = matchedHit && matchedHit.id === s.id;
        const isArch = !!s.archived;
        let prefix = '';
        if (isExact && isArch) prefix = '[一致・非表示] ';
        else if (isExact) prefix = '[一致] ';
        else if (isArch) prefix = '[非表示] ';
        const lbl = prefix + '既存店舗「' + s.name + '」へ統合';
        opts.push('<option value="' + esc(s.id) + '"' + (curTarget === s.id ? ' selected' : '') + '>' + esc(lbl) + '</option>');
      });
      opts.push('<option value="__new__"' + (curTarget === '__new__' ? ' selected' : '') + '>新規店舗「' + esc(ss.name) + '」として作成</option>');
      return '<div class="sm-store-row">'
        + '<div style="font-size:11px;color:var(--muted);">送信元: <strong style="color:var(--text);">' + esc(ss.name) + '</strong> (' + cnt + '件)</div>'
        + '<select data-sm-store-idx="' + idx + '">' + opts.join('') + '</select>'
        + '</div>';
    }).join('');

    box.querySelectorAll('select[data-sm-store-idx]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        const idx = Number(sel.getAttribute('data-sm-store-idx'));
        if (!pendingSafeMerge || !pendingSafeMerge.srcStores[idx]) return;
        const srcId = pendingSafeMerge.srcStores[idx].srcId;
        pendingSafeMerge.storeMapping[srcId] = sel.value;
        updateSafeMergePreview();
      });
    });
  }

  function analyzeSafeMergePlan() {
    if (!pendingSafeMerge || !ctx) return null;
    const stObj = ctx.getState();
    const modeEl = document.querySelector('#' + MERGE_MODAL_ID + ' input[name="smConflictMode"]:checked');
    const conflictMode = modeEl ? modeEl.value : 'skip';

    const machTargetBySrcId = {};
    const newMachNames = [];
    (pendingSafeMerge.srcMachines || []).forEach(function (sm) {
      const hit = stObj.machines.find(function (m) { return norm(m.name) === norm(sm.name); });
      if (hit) {
        machTargetBySrcId[sm.id] = hit.id;
      } else {
        machTargetBySrcId[sm.id] = null;
        if (!newMachNames.includes(sm.name)) newMachNames.push(sm.name);
      }
    });

    const existingMap = new Map();
    stObj.records.forEach(function (x) {
      existingMap.set(x.storeId + '__' + x.machineId + '__' + x.date + '__' + x.unit, x);
    });

    let newCount = 0;
    let dupSameCount = 0;
    let dupDiffCount = 0;
    let willUpdateCount = 0;
    let willSkipCount = 0;

    const dates = new Set();
    const machNames = new Set();
    const srcMachById = {};
    (pendingSafeMerge.srcMachines || []).forEach(function (m) { srcMachById[m.id] = m; });

    pendingSafeMerge.records.forEach(function (r) {
      dates.add(r.date);
      if (srcMachById[r.machineId]) machNames.add(srcMachById[r.machineId].name);

      const targetStoreId = pendingSafeMerge.storeMapping[r.storeId];
      const targetMachId = machTargetBySrcId[r.machineId];
      const ex = (targetStoreId && targetStoreId !== '__new__' && targetMachId)
        ? existingMap.get(targetStoreId + '__' + targetMachId + '__' + r.date + '__' + r.unit)
        : null;

      if (!ex) {
        newCount++;
      } else {
        const exDiff = (ex.diff === undefined ? null : ex.diff);
        const inDiff = (r.diff === undefined ? null : r.diff);
        const isDiff = (ex.games !== r.games || ex.big !== r.big || ex.reg !== r.reg || exDiff !== inDiff || ex.dayType !== r.dayType || (ex.memo || '') !== (r.memo || ''));
        if (isDiff) dupDiffCount++;
        else dupSameCount++;

        if (conflictMode === 'skip') {
          willSkipCount++;
        } else if (conflictMode === 'maxGames') {
          if (r.games > ex.games) willUpdateCount++;
          else willSkipCount++;
        } else if (conflictMode === 'overwrite') {
          if (isDiff) willUpdateCount++;
          else willSkipCount++;
        }
      }
    });

    const sortedDates = Array.from(dates).sort();
    return {
      conflictMode: conflictMode,
      totalCount: pendingSafeMerge.records.length,
      newCount: newCount,
      dupTotal: dupSameCount + dupDiffCount,
      dupSameCount: dupSameCount,
      dupDiffCount: dupDiffCount,
      willUpdateCount: willUpdateCount,
      willSkipCount: willSkipCount,
      skippedInvalid: pendingSafeMerge.skippedInvalid || 0,
      dateFrom: sortedDates[0] || '',
      dateTo: sortedDates[sortedDates.length - 1] || '',
      dayCount: sortedDates.length,
      machCount: machNames.size,
      newMachNames: newMachNames
    };
  }

  function updateSafeMergePreview() {
    const plan = analyzeSafeMergePlan();
    if (!plan || !pendingSafeMerge) return;

    const metaEl = document.getElementById('smMetaBox');
    const rangeTxt = plan.dayCount === 1 ? plan.dateFrom : (plan.dateFrom + '〜' + plan.dateTo + ' (' + plan.dayCount + '日)');
    const invalidPart = plan.skippedInvalid > 0 ? (' ／ <span style="color:#fca5a5;">破損除外 ' + plan.skippedInvalid + '件</span>') : '';
    metaEl.innerHTML = '読込元: <strong>' + esc(pendingSafeMerge.sourceLabel) + '</strong><br>対象: <strong>' + plan.totalCount + '件</strong>（' + plan.machCount + '機種・' + esc(rangeTxt) + '）' + invalidPart;

    const gridEl = document.getElementById('smSummaryGrid');
    gridEl.innerHTML = [
      '<div class="sm-sum-card"><div class="sm-sum-lbl">新規追加</div><div class="sm-sum-val pos">+' + plan.newCount + '件</div></div>',
      '<div class="sm-sum-card"><div class="sm-sum-lbl">重複→更新</div><div class="sm-sum-val ' + (plan.willUpdateCount > 0 ? 'warn' : '') + '">' + plan.willUpdateCount + '件</div></div>',
      '<div class="sm-sum-card"><div class="sm-sum-lbl">既存保護(スキップ)</div><div class="sm-sum-val">' + plan.willSkipCount + '件</div></div>'
    ].join('');

    const stObjNow = ctx ? ctx.getState() : null;
    const archivedTargets = [];
    if (stObjNow && pendingSafeMerge && pendingSafeMerge.storeMapping) {
      Object.values(pendingSafeMerge.storeMapping).forEach(function (tid) {
        if (!tid || tid === '__new__') return;
        const hit = stObjNow.stores.find(function (s) { return s.id === tid && s.archived; });
        if (hit && !archivedTargets.includes(hit.name)) archivedTargets.push(hit.name);
      });
    }
    const archWrap = document.getElementById('smArchivedRestoreWrap');
    if (archWrap) archWrap.style.display = archivedTargets.length > 0 ? 'block' : 'none';

    const notes = [];
    if (archivedTargets.length > 0) {
      notes.push('非表示店舗（' + archivedTargets.join('・') + '）が取込先に含まれています。');
    }
    if (plan.dupTotal > 0) {
      notes.push('既存データと一致する台が ' + plan.dupTotal + '件 あります（うち値・メモに差分あり ' + plan.dupDiffCount + '件／完全一致 ' + plan.dupSameCount + '件）。');
    } else {
      notes.push('既存データとの重複はありません（全件が新規追加されます）。');
    }
    if (plan.newMachNames.length > 0) {
      notes.push('未登録機種 ' + plan.newMachNames.length + '件（' + plan.newMachNames.slice(0, 3).join('・') + (plan.newMachNames.length > 3 ? ' 他' : '') + '）も自動で追加されます。');
    }
    document.getElementById('smDetailNote').textContent = notes.join(' ');

    const execBtn = document.getElementById('smExecBtn');
    if (execBtn) {
      const totalApply = plan.newCount + plan.willUpdateCount;
      if (totalApply === 0) {
        execBtn.textContent = '変更対象なし（すべて既存保護）';
        execBtn.disabled = true;
      } else {
        execBtn.textContent = '統合を実行（新規+' + plan.newCount + ' / 更新' + plan.willUpdateCount + '）';
        execBtn.disabled = false;
      }
    }
  }

  function executeSafeMerge() {
    if (!pendingSafeMerge || !ctx) return;
    const plan = analyzeSafeMergePlan();
    if (!plan || (plan.newCount + plan.willUpdateCount) === 0) {
      toast('変更対象のデータがありません（すべて既存保護）');
      closeSafeMergeModal();
      return;
    }

    const stObj = ctx.getState();
    const defList = Array.isArray(ctx.defaultMachines) ? ctx.defaultMachines : [];
    const undoLbl = pendingSafeMerge.sourceType === 'json' ? '予測JSONマージ統合' : 'LINE共有データ統合';
    ctx.saveUndoSnapshot(undoLbl);
    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    // 1. 店舗解決（非表示店舗の自動再表示オプション対応）
    const unarchChk = document.getElementById('smAutoUnarchiveChk');
    const allowUnarchive = !unarchChk || unarchChk.checked;
    const resolvedStoreIdMap = {};
    let firstResolvedStoreId = '';
    let unarchivedCount = 0;
    (pendingSafeMerge.srcStores || []).forEach(function (ss) {
      const choice = pendingSafeMerge.storeMapping[ss.srcId] || '__new__';
      const chosenStore = choice !== '__new__' ? stObj.stores.find(function (s) { return s.id === choice; }) : null;
      if (chosenStore) {
        if (chosenStore.archived && allowUnarchive) {
          delete chosenStore.archived;
          unarchivedCount++;
        }
        resolvedStoreIdMap[ss.srcId] = chosenStore.id;
        if (!firstResolvedStoreId) firstResolvedStoreId = chosenStore.id;
      } else {
        const sName = String(ss.name || '').trim().slice(0, 40) || '共有店舗';
        const existingSame = stObj.stores.find(function (s) { return norm(s.name) === norm(sName); });
        if (existingSame) {
          if (existingSame.archived && allowUnarchive) {
            delete existingSame.archived;
            unarchivedCount++;
          }
          resolvedStoreIdMap[ss.srcId] = existingSame.id;
          if (!firstResolvedStoreId) firstResolvedStoreId = existingSame.id;
        } else {
          const nid = 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
          stObj.stores.push({ id: nid, name: sName });
          resolvedStoreIdMap[ss.srcId] = nid;
          if (!firstResolvedStoreId) firstResolvedStoreId = nid;
        }
      }
    });

    // 2. 機種解決
    const resolvedMachIdMap = {};
    let firstResolvedMachId = '';
    (pendingSafeMerge.srcMachines || []).forEach(function (sm) {
      const hit = stObj.machines.find(function (m) { return norm(m.name) === norm(sm.name); });
      if (hit) {
        resolvedMachIdMap[sm.id] = hit.id;
        if (!firstResolvedMachId) firstResolvedMachId = hit.id;
      } else {
        const defMatch = defList.find(function (d) { return d.id === sm.id || norm(d.name) === norm(sm.name); });
        const nid = defMatch ? defMatch.id : ('m_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5));
        const newObj = defMatch ? Object.assign({}, defMatch) : Object.assign({}, sm, { id: nid });
        stObj.machines.push(newObj);
        stObj.hiddenDefaultMachineIds = (stObj.hiddenDefaultMachineIds || []).filter(function (id) { return id !== nid; });
        resolvedMachIdMap[sm.id] = nid;
        if (!firstResolvedMachId) firstResolvedMachId = nid;
      }
    });

    // 3. レコード統合
    const existingRecIds = new Set(stObj.records.map(function (x) { return x.id; }));
    const conflictMode = plan.conflictMode;
    let added = 0, updated = 0, skippedDup = 0;

    pendingSafeMerge.records.forEach(function (r) {
      const sid = resolvedStoreIdMap[r.storeId] || r.storeId;
      const mid = resolvedMachIdMap[r.machineId] || r.machineId;
      const mapped = Object.assign({}, r, { storeId: sid, machineId: mid });
      const idx = stObj.records.findIndex(function (x) {
        return x.storeId === sid && x.machineId === mid && x.date === r.date && x.unit === r.unit;
      });
      if (idx >= 0) {
        const ex = stObj.records[idx];
        if (conflictMode === 'skip') {
          skippedDup++;
        } else if (conflictMode === 'maxGames') {
          if (mapped.games > ex.games) {
            const keepMemo = (mapped.memo && mapped.memo.trim()) ? mapped.memo : (ex.memo || '');
            stObj.records[idx] = Object.assign({}, ex, mapped, { memo: keepMemo, id: ex.id });
            updated++;
          } else {
            skippedDup++;
          }
        } else {
          const exDiff = (ex.diff === undefined ? null : ex.diff);
          const inDiff = (mapped.diff === undefined ? null : mapped.diff);
          const isDiff = (ex.games !== mapped.games || ex.big !== mapped.big || ex.reg !== mapped.reg || exDiff !== inDiff || ex.dayType !== mapped.dayType || (ex.memo || '') !== (mapped.memo || ''));
          if (isDiff) {
            stObj.records[idx] = Object.assign({}, ex, mapped, { id: ex.id });
            updated++;
          } else {
            skippedDup++;
          }
        }
      } else {
        while (existingRecIds.has(mapped.id)) mapped.id = ctx.sanitizeSafeId('', 'rec');
        existingRecIds.add(mapped.id);
        stObj.records.push(mapped);
        added++;
      }
    });

    // 4. 取材・イベントタグの安全引継ぎ（未設定の日付のみ補完、既存タグ保護）
    let mergedEvTags = 0;
    if (pendingSafeMerge.eventTagByStoreDate && typeof pendingSafeMerge.eventTagByStoreDate === 'object') {
      if (!stObj.eventTagByStoreDate || typeof stObj.eventTagByStoreDate !== 'object') stObj.eventTagByStoreDate = {};
      Object.keys(pendingSafeMerge.eventTagByStoreDate).forEach(function (k) {
        const km = String(k).match(/^(.+)_(\d{4}-\d{2}-\d{2})$/);
        if (!km) return;
        const srcSid = km[1];
        const dtStr = km[2];
        const dstSid = resolvedStoreIdMap[srcSid];
        if (!dstSid || !ctx.isValidRealDateStr(dtStr)) return;
        const cleanTag = String(pendingSafeMerge.eventTagByStoreDate[k] || '').trim().slice(0, 30);
        if (!cleanTag) return;
        const dstKey = dstSid + '_' + dtStr;
        if (!stObj.eventTagByStoreDate[dstKey]) {
          stObj.eventTagByStoreDate[dstKey] = cleanTag;
          mergedEvTags++;
        }
      });
    }

    const isSingleShare = (pendingSafeMerge.srcStores || []).length === 1;
    const skippedInv = pendingSafeMerge.skippedInvalid || 0;
    closeSafeMergeModal();

    ctx.saveState(true);
    if (typeof ctx.onAfterMerge === 'function') {
      ctx.onAfterMerge({
        isSingleShare: isSingleShare,
        firstResolvedStoreId: firstResolvedStoreId,
        firstResolvedMachId: firstResolvedMachId,
        machCount: plan.machCount
      });
    }

    const parts = ['新規+' + added + '件'];
    if (updated > 0) parts.push('更新' + updated + '件');
    if (skippedDup > 0) parts.push('既存保護' + skippedDup + '件');
    if (skippedInv > 0) parts.push('破損除外' + skippedInv + '件');
    if (mergedEvTags > 0) parts.push('取材タグ+' + mergedEvTags + '日');
    if (unarchivedCount > 0) parts.push('非表示解除' + unarchivedCount + '店');
    toast('安全統合完了: ' + parts.join(' / '));
  }

  function isOpen(id) {
    const el = document.getElementById(id);
    return !!(el && el.classList.contains('open'));
  }

  function init(context) {
    ctx = context;
    if (!initialized) {
      initialized = true;
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (isOpen(MERGE_MODAL_ID)) {
          closeSafeMergeModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } else if (isOpen(LINE_MODAL_ID)) {
          closeLineShareModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }, true);
      global.addEventListener('hashchange', checkIncomingShareHash);
    }
    checkIncomingShareHash();
  }

  global.SlotShareMerge = {
    init: init,
    openLineShareModal: openLineShareModal,
    closeLineShareModal: closeLineShareModal,
    openSafeMergeModal: openSafeMergeModal,
    closeSafeMergeModal: closeSafeMergeModal,
    checkIncomingShareHash: checkIncomingShareHash
  };
})(window);
