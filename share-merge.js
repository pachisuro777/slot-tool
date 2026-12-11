/**
 * SLOT TOOLS 仲間内LINE共有（圧縮URL）＆ 共通・安全マージ確認モジュール (v2.21.0)
 * 狙い台予測（index.html）の本体肥大化を防ぎ、共有・マージ処理を独立保守するための外部モジュール
 */
(function (global) {
  'use strict';

  const VERSION = '2.21.0';
  const STYLE_ID = 'slotShareMergeStyle';
  const SHARE_MODAL_ID = 'smLineShareModal';
  const MERGE_MODAL_ID = 'smSafeMergeModal';

  const SHARE_DAY_TYPES = ['normal', 'special', 'weekend', 'new'];
  const SHARE_URL_WARN_LEN = 3500;
  const SHARE_URL_HARD_MAX = 6000;
  const SHARE_TOKEN_MAX_LEN = 50000;
  const SHARE_DECOMPRESSED_MAX_BYTES = 2 * 1024 * 1024;

  let host = null;
  let initialized = false;
  let domReady = false;
  let lsBuildSeq = 0;
  let lsCurrentShareUrl = '';
  let lsCurrentShareText = '';
  let lsCurrentRecCount = 0;
  let pendingSafeMerge = null;

  function esc(str) {
    if (host && typeof host.escapeHtml === 'function') return host.escapeHtml(str);
    const a = '&';
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, s => ({
      '&': a + 'amp;', '<': a + 'lt;', '>': a + 'gt;', '"': a + 'quot;', "'": a + '#39;'
    }[s]));
  }

  function norm(s) {
    if (host && typeof host.normStr === 'function') return host.normStr(s);
    return String(s || '').trim().toLowerCase();
  }

  function toast(msg) {
    if (host && typeof host.showToast === 'function') host.showToast(msg);
  }

  function copyTextWithFallback(text, okMsg) {
    if (!text) return;
    const doFallback = () => {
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
      navigator.clipboard.writeText(text).then(() => toast(okMsg || 'コピーしました')).catch(doFallback);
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
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          totalLen += value.byteLength;
          if (totalLen > SHARE_DECOMPRESSED_MAX_BYTES) {
            try { reader.cancel(); } catch (e) {}
            throw new Error('展開後のデータサイズが上限を超えています。');
          }
          chunks.push(value);
        }
      }
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      chunks.forEach(c => { merged.set(c, offset); offset += c.byteLength; });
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
      const baseUrl = window.location.origin + window.location.pathname;
      return { token: hashMatch[1], rawUrl: `${baseUrl}#share=${hashMatch[1]}` };
    }
    const bareMatch = txt.match(/\b([zu]\.[A-Za-z0-9_-]{20,})\b/);
    if (bareMatch) {
      const baseUrl = window.location.origin + window.location.pathname;
      return { token: bareMatch[1], rawUrl: `${baseUrl}#share=${bareMatch[1]}` };
    }
    return { token: '', rawUrl: '' };
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      `#${SHARE_MODAL_ID} { z-index: 135; }`,
      `#${MERGE_MODAL_ID} { z-index: 145; }`,
      '.sm-ls-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 10px; }',
      '.sm-ls-tab-btn { padding: 7px 6px; font-size: 12px; font-weight: 700; text-align: center; background: var(--bg); border: 1px solid var(--border); color: var(--muted); border-radius: 8px; }',
      '.sm-ls-tab-btn.active { background: var(--accent-dark); border-color: var(--accent); color: #fff; }',
      '.sm-ls-panel { display: none; }',
      '.sm-ls-panel.active { display: block; }',
      '.sm-ls-custom-dates { display: none; grid-template-columns: 1fr auto 1fr; gap: 6px; align-items: center; background: var(--bg); border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 8px; padding: 8px; margin-top: 8px; }',
      '.sm-ls-custom-dates.open { display: grid; }',
      '.sm-ls-custom-dates input[type="date"] { padding: 6px 7px; font-size: 13px; }',
      '.sm-ls-status-box { border-radius: 8px; padding: 9px 10px; margin-top: 10px; font-size: 12px; line-height: 1.5; border: 1px solid var(--border); background: var(--bg); color: var(--text); }',
      '.sm-ls-status-box.good { background: var(--green-bg); border-color: rgba(34, 197, 94, 0.5); color: #bbf7d0; }',
      '.sm-ls-status-box.warn { background: var(--amber-bg); border-color: rgba(245, 158, 11, 0.5); color: #fde68a; }',
      '.sm-ls-status-box.danger { background: var(--red-bg); border-color: rgba(239, 68, 68, 0.5); color: #fecaca; }',
      '.sm-ls-preview-pre { background: #020617; border: 1px solid var(--border); border-radius: 6px; padding: 8px; font-size: 11px; color: #cbd5e1; white-space: pre-wrap; word-break: break-all; margin: 8px 0 0 0; line-height: 1.45; max-height: 110px; overflow-y: auto; font-family: inherit; }',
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
    document.head.appendChild(style);
  }

  function ensureModals() {
    if (domReady && document.getElementById(SHARE_MODAL_ID) && document.getElementById(MERGE_MODAL_ID)) return;
    ensureStyle();

    if (!document.getElementById(SHARE_MODAL_ID)) {
      const wrap = document.createElement('div');
      wrap.id = SHARE_MODAL_ID;
      wrap.className = 'modal-backdrop';
      wrap.innerHTML = `
        <div class="modal">
          <h2>
            <span>仲間内 LINE共有・取込</span>
            <button type="button" class="small" id="smLsCloseBtn">閉じる</button>
          </h2>
          <div class="sm-ls-tabs">
            <button type="button" class="sm-ls-tab-btn active" id="smLsTabSend">送る（共有URL作成）</button>
            <button type="button" class="sm-ls-tab-btn" id="smLsTabRecv">受け取る（貼り付け取込）</button>
          </div>
          <div id="smLsPanelSend" class="sm-ls-panel active">
            <div style="font-size:12px;color:var(--muted);margin-bottom:8px;">
              送信対象店舗: <strong id="smLsStoreName" style="color:var(--accent);">-</strong>
            </div>
            <div class="form-grid">
              <div class="field">
                <label>対象期間</label>
                <select id="smLsPeriodSelect">
                  <option value="day">選択日のみ</option>
                  <option value="3">直近3日</option>
                  <option value="5" selected>直近5日（標準）</option>
                  <option value="7">直近7日</option>
                  <option value="15">直近15日</option>
                  <option value="custom">任意期間（開始〜終了）</option>
                </select>
              </div>
              <div class="field">
                <label>対象機種</label>
                <select id="smLsScopeSelect">
                  <option value="current">選択機種のみ</option>
                  <option value="all">データあり全機種</option>
                </select>
              </div>
            </div>
            <div id="smLsCustomDateRow" class="sm-ls-custom-dates">
              <input type="date" id="smLsDateFrom" min="2000-01-01" max="2099-12-31">
              <span style="font-size:12px;color:var(--muted);font-weight:700;">〜</span>
              <input type="date" id="smLsDateTo" min="2000-01-01" max="2099-12-31">
            </div>
            <div id="smLsStatusBox" class="sm-ls-status-box">集計中...</div>
            <pre id="smLsPreviewPre" class="sm-ls-preview-pre" style="display:none;"></pre>
            <div class="btn-row" style="margin-top:10px;">
              <button type="button" class="success" id="smLsShareBtn" disabled>LINE等で送る</button>
              <button type="button" class="primary" id="smLsCopyAllBtn" disabled>共有文面をコピー</button>
              <button type="button" id="smLsCopyUrlBtn" disabled>URLのみコピー</button>
            </div>
            <div style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.45;">
              ※店舗名を含めて圧縮URLを生成します（サーバーには送信されません）。データ量が多い場合は期間や機種を分けて送信してください。
            </div>
          </div>
          <div id="smLsPanelRecv" class="sm-ls-panel">
            <div class="alert info" style="margin-bottom:8px;">
              LINEで届いた<strong>共有メッセージ全文（または共有URL）</strong>を貼り付けてください。実行前に必ず「安全マージ確認画面」が開くため、既存データが勝手に消えることはありません。
            </div>
            <div class="field">
              <label>共有メッセージ / 共有URLを貼り付け</label>
              <textarea id="smLsPasteInput" rows="5" placeholder="例:&#10;【予測データ共有】〇〇店...&#10;https://...index.html#share=z.eJw..."></textarea>
            </div>
            <div id="smLsRecvError" class="form-error-box" role="alert"></div>
            <div class="btn-row" style="margin-top:10px;">
              <button type="button" class="primary" id="smLsParseBtn">内容を確認して取込画面へ →</button>
              <button type="button" id="smLsClearBtn">クリア</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(wrap);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) closeShareModal(); });
      document.getElementById('smLsCloseBtn').addEventListener('click', closeShareModal);
      document.getElementById('smLsTabSend').addEventListener('click', () => switchShareTab('send'));
      document.getElementById('smLsTabRecv').addEventListener('click', () => switchShareTab('recv'));
      document.getElementById('smLsPeriodSelect').addEventListener('change', onPeriodChange);
      document.getElementById('smLsScopeSelect').addEventListener('change', updateShareBuild);
      document.getElementById('smLsDateFrom').addEventListener('change', updateShareBuild);
      document.getElementById('smLsDateTo').addEventListener('change', updateShareBuild);
      document.getElementById('smLsShareBtn').addEventListener('click', sendShareMessage);
      document.getElementById('smLsCopyAllBtn').addEventListener('click', copyShareMessage);
      document.getElementById('smLsCopyUrlBtn').addEventListener('click', copyShareUrlOnly);
      document.getElementById('smLsParseBtn').addEventListener('click', parseAndPreviewPastedShare);
      document.getElementById('smLsClearBtn').addEventListener('click', clearPasteInput);
      document.getElementById('smLsPasteInput').addEventListener('input', clearRecvError);
    }

    if (!document.getElementById(MERGE_MODAL_ID)) {
      const mWrap = document.createElement('div');
      mWrap.id = MERGE_MODAL_ID;
      mWrap.className = 'modal-backdrop';
      mWrap.innerHTML = `
        <div class="modal">
          <h2>
            <span id="smMergeTitle">共有データの安全マージ確認</span>
            <button type="button" class="small" id="smMergeCloseBtn">閉じる</button>
          </h2>
          <div id="smLineWarnBox" class="alert danger" style="display:none;margin-bottom:10px;">
            <strong>LINEアプリ内ブラウザで開いています:</strong><br>
            このまま取り込むと、普段使っているホーム画面アプリ（PWA）やSafari/Chromeのデータには反映されません。<br>
            下のボタンで共有URLをコピーし、普段のアプリの<strong>「LINE共有 → 受け取る」</strong>から貼り付けて取り込んでください。
            <div style="margin-top:8px;">
              <button type="button" class="small primary" id="smCopyPendingUrlBtn">共有URLをコピーする</button>
            </div>
          </div>
          <div id="smMetaBox" style="font-size:12px;color:var(--muted);margin-bottom:8px;line-height:1.5;"></div>
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">1. 取込先店舗の確認（表記ゆれによる別店舗増殖を防止）</div>
            <div id="smStoreMapBox" class="sm-store-map-box"></div>
          </div>
          <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">2. 事前差分サマリー（まだ保存されていません）</div>
          <div id="smSummaryGrid" class="sm-summary-grid"></div>
          <div id="smDetailNote" style="font-size:11px;color:var(--muted);margin-bottom:8px;line-height:1.45;"></div>
          <div class="sm-rule-box">
            <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:4px;">3. 既存台と重複したデータの扱い</div>
            <label class="radio-row"><input type="radio" name="smConflictMode" value="skip" checked> <strong>既存データを優先（重複台はスキップ・推奨）</strong></label>
            <span class="sm-rule-sub">自分の端末にある台は1件も変更せず、未登録の台・日付だけを安全に追加します。</span>
            <label class="radio-row"><input type="radio" name="smConflictMode" value="maxGames"> <strong>回転数が多い方を採用（進捗優先）</strong></label>
            <span class="sm-rule-sub">同一台で総G数が大きい方を採用します（同G数時は既存優先／相手メモ空欄時は既存メモを保持）。</span>
            <label class="radio-row"><input type="radio" name="smConflictMode" value="overwrite"> 相手のデータで上書きする</label>
            <span class="sm-rule-sub">修正版の再送など、重複台を相手データで明示的に差し替えたい場合のみ選択してください。</span>
          </div>
          <div style="font-size:11px;color:#fde68a;background:var(--amber-bg);border:1px solid rgba(245,158,11,0.4);border-radius:7px;padding:7px 9px;margin-bottom:10px;line-height:1.45;">
            ※統合実行の直前に現在のデータを自動退避します。意図と異なる結果になっても「データ管理 → 直前の状態へ戻す (Undo)」から復旧できます。
          </div>
          <div class="btn-row" style="margin-top:0;">
            <button type="button" id="smCancelBtn">キャンセル</button>
            <button type="button" class="success" id="smExecBtn">この条件で統合を実行</button>
          </div>
        </div>
      `;
      document.body.appendChild(mWrap);
      document.getElementById('smMergeCloseBtn').addEventListener('click', closeSafeMergeModal);
      document.getElementById('smCancelBtn').addEventListener('click', closeSafeMergeModal);
      document.getElementById('smCopyPendingUrlBtn').addEventListener('click', copyPendingShareUrl);
      document.getElementById('smExecBtn').addEventListener('click', executeSafeMerge);
      mWrap.querySelectorAll('input[name="smConflictMode"]').forEach(r => {
        r.addEventListener('change', updateSafeMergePreview);
      });
    }
    domReady = true;
  }

  function clearRecvError() {
    const box = document.getElementById('smLsRecvError');
    if (box) { box.classList.remove('show'); box.innerHTML = ''; }
    const ta = document.getElementById('smLsPasteInput');
    if (ta) ta.classList.remove('input-err');
  }

  function showRecvError(msg) {
    const box = document.getElementById('smLsRecvError');
    if (box) {
      box.innerHTML = `<strong>入力エラー:</strong> ${esc(msg)}`;
      box.classList.add('show');
    }
    const ta = document.getElementById('smLsPasteInput');
    if (ta) {
      ta.classList.add('input-err');
      try { ta.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function setLsButtonsDisabled(dis) {
    ['smLsShareBtn', 'smLsCopyAllBtn', 'smLsCopyUrlBtn'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.disabled = !!dis;
    });
  }

  function openShareModal(initialTab) {
    if (!host) return;
    ensureModals();
    clearRecvError();
    const state = host.getState();
    const st = state.stores.find(s => s.id === host.getCurrentStoreId());
    const stEl = document.getElementById('smLsStoreName');
    if (stEl) stEl.textContent = st ? st.name : '未選択';

    const m = host.getCurrentMachine();
    const scopeSel = document.getElementById('smLsScopeSelect');
    if (scopeSel && scopeSel.options.length >= 2) {
      scopeSel.options[0].textContent = m ? `選択機種のみ（${m.name}）` : '選択機種のみ';
    }
    const perSel = document.getElementById('smLsPeriodSelect');
    const selDate = host.getSelectedDate() || host.todayStr();
    if (perSel && perSel.options.length >= 1) {
      perSel.options[0].textContent = `選択日のみ（${selDate}）`;
    }

    switchShareTab(initialTab === 'recv' ? 'recv' : 'send');
    document.getElementById(SHARE_MODAL_ID).classList.add('open');
  }

  function closeShareModal() {
    clearRecvError();
    const el = document.getElementById(SHARE_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function switchShareTab(tab) {
    const isSend = tab !== 'recv';
    document.getElementById('smLsTabSend').classList.toggle('active', isSend);
    document.getElementById('smLsTabRecv').classList.toggle('active', !isSend);
    document.getElementById('smLsPanelSend').classList.toggle('active', isSend);
    document.getElementById('smLsPanelRecv').classList.toggle('active', !isSend);
    if (isSend) updateShareBuild();
  }

  function onPeriodChange() {
    const mode = document.getElementById('smLsPeriodSelect').value;
    const row = document.getElementById('smLsCustomDateRow');
    const isCustom = mode === 'custom';
    row.classList.toggle('open', isCustom);
    if (isCustom && host) {
      const fEl = document.getElementById('smLsDateFrom');
      const tEl = document.getElementById('smLsDateTo');
      if (!fEl.value || !tEl.value) {
        const state = host.getState();
        const sid = host.getCurrentStoreId();
        const scope = document.getElementById('smLsScopeSelect').value;
        const mid = scope === 'all' ? null : host.getCurrentMachineId();
        const pool = state.records.filter(r => r.storeId === sid && (mid ? r.machineId === mid : true));
        const baseEnd = pool.length > 0
          ? pool.reduce((mx, r) => (r.date > mx ? r.date : mx), pool[0].date)
          : (host.getSelectedDate() || host.todayStr());
        if (!tEl.value) tEl.value = baseEnd;
        if (!fEl.value) fEl.value = host.addDays(baseEnd, -4);
      }
    }
    updateShareBuild();
  }

  async function updateShareBuild() {
    if (!host) return;
    const seq = ++lsBuildSeq;
    const state = host.getState();
    const sid = host.getCurrentStoreId();
    const st = state.stores.find(s => s.id === sid);
    const stBox = document.getElementById('smLsStatusBox');
    const preEl = document.getElementById('smLsPreviewPre');
    lsCurrentShareUrl = '';
    lsCurrentShareText = '';
    lsCurrentRecCount = 0;

    if (!st) {
      stBox.className = 'sm-ls-status-box danger';
      stBox.textContent = '対象店舗が選択されていません。';
      preEl.style.display = 'none';
      setLsButtonsDisabled(true);
      return;
    }

    const periodMode = document.getElementById('smLsPeriodSelect').value;
    const scopeMode = document.getElementById('smLsScopeSelect').value;
    const mid = scopeMode === 'all' ? null : host.getCurrentMachineId();
    let recs = state.records.filter(r => r.storeId === sid && (mid ? r.machineId === mid : true));

    let periodLabel = '';
    if (periodMode === 'day') {
      const selDate = host.getSelectedDate() || host.todayStr();
      recs = recs.filter(r => r.date === selDate);
      periodLabel = selDate;
    } else if (periodMode === 'custom') {
      const dFrom = (document.getElementById('smLsDateFrom').value || '').trim();
      const dTo = (document.getElementById('smLsDateTo').value || '').trim();
      if (dFrom && !host.isValidRealDateStr(dFrom)) {
        stBox.className = 'sm-ls-status-box danger';
        stBox.textContent = '開始日の形式が不正です。';
        preEl.style.display = 'none';
        setLsButtonsDisabled(true);
        return;
      }
      if (dTo && !host.isValidRealDateStr(dTo)) {
        stBox.className = 'sm-ls-status-box danger';
        stBox.textContent = '終了日の形式が不正です。';
        preEl.style.display = 'none';
        setLsButtonsDisabled(true);
        return;
      }
      if (dFrom && dTo && dFrom > dTo) {
        stBox.className = 'sm-ls-status-box danger';
        stBox.textContent = '開始日が終了日より後になっています。日付を見直してください。';
        preEl.style.display = 'none';
        setLsButtonsDisabled(true);
        return;
      }
      if (dFrom) recs = recs.filter(r => r.date >= dFrom);
      if (dTo) recs = recs.filter(r => r.date <= dTo);
      periodLabel = `${dFrom || '最初'}〜${dTo || '最新'}`;
    } else {
      const days = Number(periodMode) || 5;
      if (recs.length > 0) {
        const latestDate = recs.reduce((mx, r) => (r.date > mx ? r.date : mx), recs[0].date);
        const cutoff = host.addDays(latestDate, -(days - 1));
        recs = recs.filter(r => r.date >= cutoff);
      }
      periodLabel = `直近${days}日`;
    }

    if (recs.length === 0) {
      stBox.className = 'sm-ls-status-box';
      stBox.textContent = '選択された条件に該当する登録データがありません（0件）。期間または対象機種を変更してください。';
      preEl.style.display = 'none';
      setLsButtonsDisabled(true);
      return;
    }

    const machList = [];
    const machIdxMap = {};
    const dateList = [...new Set(recs.map(r => r.date))].sort();
    const dateIdxMap = {};
    dateList.forEach((d, i) => { dateIdxMap[d] = i; });

    const dateDayTypeMap = {};
    recs.forEach(r => {
      const dt = host.normalizeDayTypeCode(r.dayType);
      if (!dateDayTypeMap[r.date] || dt === 'special') dateDayTypeMap[r.date] = dt;
    });
    const dtArr = dateList.map(d => {
      const idx = SHARE_DAY_TYPES.indexOf(dateDayTypeMap[d] || 'normal');
      return idx >= 0 ? idx : 0;
    });

    const groupMap = {};
    recs.forEach(r => {
      let mi = machIdxMap[r.machineId];
      if (mi === undefined) {
        const mObj = state.machines.find(x => x.id === r.machineId);
        const mName = mObj ? mObj.name : r.machineId;
        const rtCode = (mObj && mObj.ruleType === 'diff') ? 1 : 0;
        mi = machList.length;
        machIdxMap[r.machineId] = mi;
        machList.push([mName, rtCode]);
      }
      const di = dateIdxMap[r.date];
      const gKey = `${mi}_${di}`;
      if (!groupMap[gKey]) groupMap[gKey] = { mi, di, rows: [] };
      const memoStr = String(r.memo || '').trim();
      const row = memoStr
        ? [r.unit, r.games, r.big, r.reg, r.diff, memoStr]
        : [r.unit, r.games, r.big, r.reg, r.diff];
      groupMap[gKey].rows.push(row);
    });

    const groups = Object.values(groupMap)
      .sort((a, b) => (a.mi - b.mi) || (a.di - b.di))
      .map(g => {
        g.rows.sort((a, b) => a[0] - b[0]);
        return [g.mi, g.di, g.rows];
      });

    const payload = { v: 1, s: st.name, m: machList, d: dateList, t: dtArr, g: groups };
    let token = '';
    try {
      token = await encodeSharePayloadToToken(payload);
    } catch (err) {
      if (seq !== lsBuildSeq) return;
      stBox.className = 'sm-ls-status-box danger';
      stBox.textContent = '共有データの生成に失敗しました: ' + err.message;
      preEl.style.display = 'none';
      setLsButtonsDisabled(true);
      return;
    }
    if (seq !== lsBuildSeq) return;

    const baseUrl = window.location.origin + window.location.pathname;
    const shareUrl = `${baseUrl}#share=${token}`;
    const urlLen = shareUrl.length;
    const dateRangeTxt = dateList.length === 1
      ? dateList[0]
      : `${dateList[0].slice(5).replace('-', '/')}〜${dateList[dateList.length - 1].slice(5).replace('-', '/')} (${dateList.length}日)`;
    const machTxt = machList.length === 1 ? machList[0][0] : `${machList.length}機種`;
    const shareText = [
      `【予測データ共有】${st.name}｜${machTxt}`,
      `期間: ${dateRangeTxt} ／ 計${recs.length}件（${periodLabel}）`,
      '※ホーム画面アプリ利用時はこの文面をコピーし、アプリ内「LINE共有→受け取る」へ貼付',
      shareUrl
    ].join('\n');

    lsCurrentShareUrl = shareUrl;
    lsCurrentShareText = shareText;
    lsCurrentRecCount = recs.length;

    const previewUrlShort = shareUrl.length > 96 ? (shareUrl.slice(0, 72) + '...' + shareUrl.slice(-16)) : shareUrl;
    preEl.textContent = [
      `【予測データ共有】${st.name}｜${machTxt}`,
      `期間: ${dateRangeTxt} ／ 計${recs.length}件`,
      '※ホーム画面アプリ利用時はこの文面をコピーし、アプリ内「LINE共有→受け取る」へ貼付',
      previewUrlShort
    ].join('\n');

    if (urlLen > SHARE_URL_HARD_MAX) {
      stBox.className = 'sm-ls-status-box danger';
      stBox.innerHTML = `<strong>URL長超過 (${urlLen.toLocaleString()}文字 / ${recs.length}件):</strong> このままではLINEでURLが途中切断される恐れが高いため送信を制限しています。期間を短くするか、対象機種を「選択機種のみ」に分けて送信してください（全件まとめ共有は「データ管理 → JSON書き出し」をご利用ください）。`;
      preEl.style.display = 'none';
      setLsButtonsDisabled(true);
    } else if (urlLen > SHARE_URL_WARN_LEN) {
      stBox.className = 'sm-ls-status-box warn';
      stBox.innerHTML = `<strong>やや長め (${urlLen.toLocaleString()}文字 / ${recs.length}件・${esc(machTxt)}・${esc(dateRangeTxt)}):</strong> 送信は可能ですが、端末環境によりURLが途切れる場合は期間や機種を2回に分けて送ってください。`;
      preEl.style.display = 'block';
      setLsButtonsDisabled(false);
    } else {
      stBox.className = 'sm-ls-status-box good';
      stBox.innerHTML = `<strong>送信準備OK (${urlLen.toLocaleString()}文字 / ${recs.length}件・${esc(machTxt)}・${esc(dateRangeTxt)}):</strong> LINE共有に適したサイズです。`;
      preEl.style.display = 'block';
      setLsButtonsDisabled(false);
    }
  }

  async function sendShareMessage() {
    if (!lsCurrentShareText || !lsCurrentShareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: '狙い台予測データ共有', text: lsCurrentShareText });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    copyShareMessage();
  }

  function copyShareMessage() {
    if (!lsCurrentShareText) return;
    copyTextWithFallback(lsCurrentShareText, `共有文面（${lsCurrentRecCount}件・URL付き）をコピーしました`);
  }

  function copyShareUrlOnly() {
    if (!lsCurrentShareUrl) return;
    copyTextWithFallback(lsCurrentShareUrl, `共有URL（${lsCurrentRecCount}件）をコピーしました`);
  }

  function clearPasteInput() {
    const el = document.getElementById('smLsPasteInput');
    if (el) el.value = '';
    clearRecvError();
  }

  function parseCompactSharePayloadToMergeData(payload, sourceType, sourceLabel, rawShareUrl) {
    const defs = host.getDefaultMachines() || [];
    const storeName = String(payload.s || '').trim().slice(0, 40) || '共有店舗';
    const srcStoreId = 'share_store_0';
    const srcStores = [{ srcId: srcStoreId, name: storeName }];

    const srcMachines = [];
    const machMap = {};
    payload.m.forEach((entry, idx) => {
      const mName = Array.isArray(entry) ? String(entry[0] || '').trim().slice(0, 40) : String(entry || '').trim().slice(0, 40);
      if (!mName) return;
      const rtCode = Array.isArray(entry) ? Number(entry[1]) : 0;
      const defHit = defs.find(d => norm(d.name) === norm(mName));
      const mid = 'share_m_' + idx;
      const mItem = defHit
        ? { ...defHit, id: mid }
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

    payload.g.forEach(grp => {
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
      rows.forEach(row => {
        if (!Array.isArray(row) || row.length < 5) {
          skippedInvalid++;
          return;
        }
        const rawRec = {
          id: host.sanitizeSafeId('', 'rec'),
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
        const clean = host.sanitizeRecord(rawRec, machMap);
        if (clean) validRecs.push(clean);
        else skippedInvalid++;
      });
    });

    return {
      sourceType,
      sourceLabel,
      rawShareUrl: rawShareUrl || '',
      srcStores,
      srcMachines,
      records: validRecs,
      skippedInvalid
    };
  }

  async function parseAndPreviewPastedShare() {
    clearRecvError();
    const rawText = document.getElementById('smLsPasteInput').value;
    const { token, rawUrl } = extractShareTokenFromText(rawText);
    if (!token) {
      showRecvError('共有URL（#share=...）が見つかりませんでした。LINEのメッセージ全文または共有URLをそのまま貼り付けてください。');
      return;
    }
    try {
      const payload = await decodeShareTokenToPayload(token);
      const mergeData = parseCompactSharePayloadToMergeData(payload, 'paste', 'LINE貼り付け共有', rawUrl);
      if (mergeData.records.length === 0) {
        showRecvError('取り込める有効な台データが見つかりませんでした。');
        return;
      }
      closeShareModal();
      openSafeMergeModal(mergeData);
    } catch (err) {
      showRecvError('読み込み失敗: ' + err.message);
    }
  }

  async function checkIncomingHash() {
    if (!host) return;
    const hash = window.location.hash || '';
    const m = hash.match(/^#share=([zu]\.[A-Za-z0-9_-]+)$/);
    if (!m) return;
    const token = m[1];
    const fullUrl = window.location.href;
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
    }
    try {
      const payload = await decodeShareTokenToPayload(token);
      const mergeData = parseCompactSharePayloadToMergeData(payload, 'url', 'LINE共有URL', fullUrl);
      if (mergeData.records.length === 0) {
        if (host.showBanner) host.showBanner('warn', '<strong>共有URL読込エラー:</strong> 有効な台データが見つかりませんでした。');
        return;
      }
      openSafeMergeModal(mergeData);
    } catch (err) {
      if (host.showBanner) host.showBanner('danger', `<strong>共有URL読込エラー:</strong> ${esc(err.message)}`);
    }
  }

  function openFromJson(parsed, validRecs, skippedInvalid, fileName) {
    if (!host) return;
    const state = host.getState();
    const defs = host.getDefaultMachines() || [];

    // 店舗リスト抽出＋レコード上の未収載storeId補完
    const srcStores = [];
    const srcStoreSeen = new Set();
    (parsed.stores || []).forEach(ps => {
      const sName = String(ps && ps.name || '').trim().slice(0, 40);
      const sid = ps && ps.id ? host.sanitizeSafeId(String(ps.id), 's') : '';
      if (!sName || !sid || srcStoreSeen.has(sid)) return;
      srcStoreSeen.add(sid);
      srcStores.push({ srcId: sid, name: sName });
    });
    validRecs.forEach(r => {
      if (!srcStoreSeen.has(r.storeId)) {
        srcStoreSeen.add(r.storeId);
        const curHit = state.stores.find(s => s.id === r.storeId);
        srcStores.push({ srcId: r.storeId, name: curHit ? curHit.name : r.storeId });
      }
    });

    // 機種リスト抽出＋レコード上の未収載machineId補完
    const srcMachines = [];
    const srcMachSeen = new Set();
    (parsed.machines || []).forEach(pm => {
      const res = host.sanitizeMachineItem(pm);
      if (!res) return;
      const mid = res.item.id;
      if (srcMachSeen.has(mid)) return;
      srcMachSeen.add(mid);
      srcMachines.push(res.item);
    });
    validRecs.forEach(r => {
      if (!srcMachSeen.has(r.machineId)) {
        srcMachSeen.add(r.machineId);
        const hit = state.machines.find(m => m.id === r.machineId) || defs.find(d => d.id === r.machineId);
        if (hit) {
          srcMachines.push({ ...hit, id: r.machineId });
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

    openSafeMergeModal({
      sourceType: 'json',
      sourceLabel: `JSONファイル（${fileName || '無題'}）`,
      rawShareUrl: '',
      srcStores,
      srcMachines,
      records: validRecs,
      skippedInvalid: skippedInvalid || 0
    });
  }

  function openSafeMergeModal(mergeData) {
    if (!host) return;
    ensureModals();
    const state = host.getState();

    // 同一ペイロード内の重複 (storeId, machineId, date, unit) は後勝ち正規化
    const dedupMap = new Map();
    (mergeData.records || []).forEach(r => {
      const k = `${r.storeId}__${r.machineId}__${r.date}__${r.unit}`;
      dedupMap.set(k, r);
    });
    const dedupRecs = [...dedupMap.values()];

    const storeMapping = {};
    (mergeData.srcStores || []).forEach(ss => {
      const hit = state.stores.find(s => norm(s.name) === norm(ss.name));
      storeMapping[ss.srcId] = hit ? hit.id : '__new__';
    });

    pendingSafeMerge = {
      ...mergeData,
      records: dedupRecs,
      storeMapping
    };

    const titleEl = document.getElementById('smMergeTitle');
    if (titleEl) {
      titleEl.textContent = mergeData.sourceType === 'json' ? 'JSONマージの安全確認' : '共有データの安全マージ確認';
    }

    const isLineInApp = mergeData.sourceType === 'url' && /\bLine\//i.test(navigator.userAgent || '');
    const warnBox = document.getElementById('smLineWarnBox');
    if (warnBox) warnBox.style.display = isLineInApp ? 'block' : 'none';

    const skipRadio = document.querySelector(`#${MERGE_MODAL_ID} input[name="smConflictMode"][value="skip"]`);
    if (skipRadio) skipRadio.checked = true;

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
    if (!box || !pendingSafeMerge || !host) return;
    const state = host.getState();
    const srcStores = pendingSafeMerge.srcStores || [];
    box.innerHTML = srcStores.map((ss, idx) => {
      const curTarget = pendingSafeMerge.storeMapping[ss.srcId] || '__new__';
      const cnt = pendingSafeMerge.records.filter(r => r.storeId === ss.srcId).length;
      const matchedHit = state.stores.find(s => norm(s.name) === norm(ss.name));
      const opts = [];
      state.stores.forEach(s => {
        const isExact = matchedHit && matchedHit.id === s.id;
        const lbl = isExact ? `[一致] 既存店舗「${s.name}」へ統合` : `既存店舗「${s.name}」へ統合`;
        opts.push(`<option value="${esc(s.id)}" ${curTarget === s.id ? 'selected' : ''}>${esc(lbl)}</option>`);
      });
      opts.push(`<option value="__new__" ${curTarget === '__new__' ? 'selected' : ''}>新規店舗「${esc(ss.name)}」として作成</option>`);
      return `<div class="sm-store-row">
        <div style="font-size:11px;color:var(--muted);">送信元: <strong style="color:var(--text);">${esc(ss.name)}</strong> (${cnt}件)</div>
        <select data-sm-sidx="${idx}">${opts.join('')}</select>
      </div>`;
    }).join('');
    box.querySelectorAll('select[data-sm-sidx]').forEach(sel => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.smSidx);
        if (!pendingSafeMerge || !pendingSafeMerge.srcStores[idx]) return;
        pendingSafeMerge.storeMapping[pendingSafeMerge.srcStores[idx].srcId] = e.target.value;
        updateSafeMergePreview();
      });
    });
  }

  function analyzeSafeMergePlan() {
    if (!pendingSafeMerge || !host) return null;
    const state = host.getState();
    const modeEl = document.querySelector(`#${MERGE_MODAL_ID} input[name="smConflictMode"]:checked`);
    const conflictMode = modeEl ? modeEl.value : 'skip';

    const machTargetBySrcId = {};
    const newMachNames = [];
    (pendingSafeMerge.srcMachines || []).forEach(sm => {
      const hit = state.machines.find(m => norm(m.name) === norm(sm.name));
      if (hit) {
        machTargetBySrcId[sm.id] = hit.id;
      } else {
        machTargetBySrcId[sm.id] = null;
        if (!newMachNames.includes(sm.name)) newMachNames.push(sm.name);
      }
    });

    const existingMap = new Map();
    state.records.forEach(x => {
      existingMap.set(`${x.storeId}__${x.machineId}__${x.date}__${x.unit}`, x);
    });

    let newCount = 0, dupSameCount = 0, dupDiffCount = 0, willUpdateCount = 0, willSkipCount = 0;
    const dates = new Set();
    const machNames = new Set();
    const srcMachById = {};
    (pendingSafeMerge.srcMachines || []).forEach(m => { srcMachById[m.id] = m; });

    pendingSafeMerge.records.forEach(r => {
      dates.add(r.date);
      if (srcMachById[r.machineId]) machNames.add(srcMachById[r.machineId].name);

      const targetStoreId = pendingSafeMerge.storeMapping[r.storeId];
      const targetMachId = machTargetBySrcId[r.machineId];
      const ex = (targetStoreId && targetStoreId !== '__new__' && targetMachId)
        ? existingMap.get(`${targetStoreId}__${targetMachId}__${r.date}__${r.unit}`)
        : null;

      if (!ex) {
        newCount++;
      } else {
        const isDiff = (ex.games !== r.games || ex.big !== r.big || ex.reg !== r.reg || ex.diff !== r.diff || ex.dayType !== r.dayType || (ex.memo || '') !== (r.memo || ''));
        if (isDiff) dupDiffCount++;
        else dupSameCount++;

        if (conflictMode === 'skip') {
          willSkipCount++;
        } else if (conflictMode === 'maxGames') {
          if (r.games > ex.games) willUpdateCount++;
          else willSkipCount++;
        } else {
          if (isDiff) willUpdateCount++;
          else willSkipCount++;
        }
      }
    });

    const sortedDates = [...dates].sort();
    return {
      conflictMode,
      totalCount: pendingSafeMerge.records.length,
      newCount,
      dupTotal: dupSameCount + dupDiffCount,
      dupSameCount,
      dupDiffCount,
      willUpdateCount,
      willSkipCount,
      skippedInvalid: pendingSafeMerge.skippedInvalid || 0,
      dateFrom: sortedDates[0] || '',
      dateTo: sortedDates[sortedDates.length - 1] || '',
      dayCount: sortedDates.length,
      machCount: machNames.size,
      newMachNames
    };
  }

  function updateSafeMergePreview() {
    const plan = analyzeSafeMergePlan();
    if (!plan || !pendingSafeMerge) return;

    const metaEl = document.getElementById('smMetaBox');
    const rangeTxt = plan.dayCount === 1 ? plan.dateFrom : `${plan.dateFrom}〜${plan.dateTo} (${plan.dayCount}日)`;
    const invalidPart = plan.skippedInvalid > 0 ? ` ／ <span style="color:#fca5a5;">破損除外 ${plan.skippedInvalid}件</span>` : '';
    metaEl.innerHTML = `読込元: <strong>${esc(pendingSafeMerge.sourceLabel)}</strong><br>対象: <strong>${plan.totalCount}件</strong>（${plan.machCount}機種・${esc(rangeTxt)}）${invalidPart}`;

    document.getElementById('smSummaryGrid').innerHTML = `
      <div class="sm-sum-card">
        <div class="sm-sum-lbl">新規追加</div>
        <div class="sm-sum-val pos">+${plan.newCount}件</div>
      </div>
      <div class="sm-sum-card">
        <div class="sm-sum-lbl">重複→更新</div>
        <div class="sm-sum-val ${plan.willUpdateCount > 0 ? 'warn' : ''}">${plan.willUpdateCount}件</div>
      </div>
      <div class="sm-sum-card">
        <div class="sm-sum-lbl">既存保護(スキップ)</div>
        <div class="sm-sum-val">${plan.willSkipCount}件</div>
      </div>
    `;

    const notes = [];
    if (plan.dupTotal > 0) {
      notes.push(`既存データと一致する台が ${plan.dupTotal}件 あります（うち値・メモに差分あり ${plan.dupDiffCount}件／完全一致 ${plan.dupSameCount}件）。`);
    } else {
      notes.push('既存データとの重複はありません（全件が新規追加されます）。');
    }
    if (plan.newMachNames.length > 0) {
      notes.push(`未登録機種 ${plan.newMachNames.length}件（${plan.newMachNames.slice(0, 3).join('・')}${plan.newMachNames.length > 3 ? ' 他' : ''}）も自動で追加されます。`);
    }
    document.getElementById('smDetailNote').textContent = notes.join(' ');

    const execBtn = document.getElementById('smExecBtn');
    if (execBtn) {
      const totalApply = plan.newCount + plan.willUpdateCount;
      if (totalApply === 0) {
        execBtn.textContent = '変更対象なし（すべて既存保護）';
        execBtn.disabled = true;
      } else {
        execBtn.textContent = `統合を実行（新規+${plan.newCount} / 更新${plan.willUpdateCount}）`;
        execBtn.disabled = false;
      }
    }
  }

  function executeSafeMerge() {
    if (!pendingSafeMerge || !host) return;
    const plan = analyzeSafeMergePlan();
    if (!plan || (plan.newCount + plan.willUpdateCount) === 0) {
      toast('変更対象のデータがありません（すべて既存保護）');
      closeSafeMergeModal();
      return;
    }

    const state = host.getState();
    const defs = host.getDefaultMachines() || [];
    const undoLbl = pendingSafeMerge.sourceType === 'json' ? '予測JSONマージ統合' : 'LINE共有データ統合';
    host.saveUndoSnapshot(undoLbl);
    if (typeof host.cancelEditIfEditing === 'function') host.cancelEditIfEditing();

    // 1. 店舗解決
    const resolvedStoreIdMap = {};
    let firstResolvedStoreId = '';
    (pendingSafeMerge.srcStores || []).forEach(ss => {
      const choice = pendingSafeMerge.storeMapping[ss.srcId] || '__new__';
      if (choice !== '__new__' && state.stores.some(s => s.id === choice)) {
        resolvedStoreIdMap[ss.srcId] = choice;
        if (!firstResolvedStoreId) firstResolvedStoreId = choice;
      } else {
        const sName = String(ss.name || '').trim().slice(0, 40) || '共有店舗';
        const existingSame = state.stores.find(s => norm(s.name) === norm(sName));
        if (existingSame) {
          resolvedStoreIdMap[ss.srcId] = existingSame.id;
          if (!firstResolvedStoreId) firstResolvedStoreId = existingSame.id;
        } else {
          const nid = 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
          state.stores.push({ id: nid, name: sName });
          resolvedStoreIdMap[ss.srcId] = nid;
          if (!firstResolvedStoreId) firstResolvedStoreId = nid;
        }
      }
    });

    // 2. 機種解決
    const resolvedMachIdMap = {};
    let firstResolvedMachId = '';
    (pendingSafeMerge.srcMachines || []).forEach(sm => {
      const hit = state.machines.find(m => norm(m.name) === norm(sm.name));
      if (hit) {
        resolvedMachIdMap[sm.id] = hit.id;
        if (!firstResolvedMachId) firstResolvedMachId = hit.id;
      } else {
        const defMatch = defs.find(d => d.id === sm.id || norm(d.name) === norm(sm.name));
        const nid = defMatch ? defMatch.id : ('m_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5));
        const newObj = defMatch ? { ...defMatch } : { ...sm, id: nid };
        state.machines.push(newObj);
        state.hiddenDefaultMachineIds = (state.hiddenDefaultMachineIds || []).filter(id => id !== nid);
        resolvedMachIdMap[sm.id] = nid;
        if (!firstResolvedMachId) firstResolvedMachId = nid;
      }
    });

    // 3. レコード統合
    const existingRecIds = new Set(state.records.map(x => x.id));
    const conflictMode = plan.conflictMode;
    let added = 0, updated = 0, skippedDup = 0;

    pendingSafeMerge.records.forEach(r => {
      const sid = resolvedStoreIdMap[r.storeId] || r.storeId;
      const mid = resolvedMachIdMap[r.machineId] || r.machineId;
      const mapped = { ...r, storeId: sid, machineId: mid };
      const idx = state.records.findIndex(x => x.storeId === sid && x.machineId === mid && x.date === r.date && x.unit === r.unit);
      if (idx >= 0) {
        const ex = state.records[idx];
        if (conflictMode === 'skip') {
          skippedDup++;
        } else if (conflictMode === 'maxGames') {
          if (mapped.games > ex.games) {
            const keepMemo = (mapped.memo && mapped.memo.trim()) ? mapped.memo : (ex.memo || '');
            state.records[idx] = { ...ex, ...mapped, memo: keepMemo, id: ex.id };
            updated++;
          } else {
            skippedDup++;
          }
        } else {
          const isDiff = (ex.games !== mapped.games || ex.big !== mapped.big || ex.reg !== mapped.reg || ex.diff !== mapped.diff || ex.dayType !== mapped.dayType || (ex.memo || '') !== (mapped.memo || ''));
          if (isDiff) {
            state.records[idx] = { ...ex, ...mapped, id: ex.id };
            updated++;
          } else {
            skippedDup++;
          }
        }
      } else {
        while (existingRecIds.has(mapped.id)) mapped.id = host.sanitizeSafeId('', 'rec');
        existingRecIds.add(mapped.id);
        state.records.push(mapped);
        added++;
      }
    });

    const isSingleShare = (pendingSafeMerge.srcStores || []).length === 1;
    const skippedInv = pendingSafeMerge.skippedInvalid || 0;
    closeSafeMergeModal();

    if (typeof host.onMerged === 'function') {
      host.onMerged({
        isSingleShare,
        firstResolvedStoreId,
        firstResolvedMachId,
        machCount: plan.machCount
      });
    }

    const parts = [`新規+${added}件`];
    if (updated > 0) parts.push(`更新${updated}件`);
    if (skippedDup > 0) parts.push(`既存保護${skippedDup}件`);
    if (skippedInv > 0) parts.push(`破損除外${skippedInv}件`);
    toast(`安全統合完了: ${parts.join(' / ')}`);
  }

  function isModalOpen(id) {
    const el = document.getElementById(id);
    return !!(el && el.classList.contains('open'));
  }

  function init(hostConfig) {
    host = hostConfig;
    if (!initialized) {
      initialized = true;
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (isModalOpen(MERGE_MODAL_ID)) {
          closeSafeMergeModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } else if (isModalOpen(SHARE_MODAL_ID)) {
          closeShareModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }, true);
      window.addEventListener('hashchange', checkIncomingHash);
    }
    checkIncomingHash();
  }

  global.SlotShareMerge = {
    version: VERSION,
    init,
    openShareModal,
    closeShareModal,
    openFromJson,
    closeSafeMergeModal,
    checkIncomingHash,
    _codec: { encodeSharePayloadToToken, decodeShareTokenToPayload, extractShareTokenFromText }
  };
})(window);
