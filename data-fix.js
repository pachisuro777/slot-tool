/* data-fix.js v2.22.0 - 店舗名の全ツール横断リネーム＆重複店舗統合（整合性保護・両ツールUndo退避対応） */
(function (global) {
  'use strict';

  const STYLE_ID = 'slotDataFixStyle';
  const MODAL_ID = 'slotDataFixModal';
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  let ctx = null;
  let initialized = false;
  let currentTab = 'rename';
  let storeCatalog = [];
  let pendingCollisionDst = '';

  function esc(str) {
    if (ctx && typeof ctx.escapeHtml === 'function') return ctx.escapeHtml(str);
    const a = '&';
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (s) {
      return { '&': a + 'amp;', '<': a + 'lt;', '>': a + 'gt;', '"': a + 'quot;', "'": a + '#39;' }[s];
    });
  }

  function norm(s) {
    if (ctx && typeof ctx.normStr === 'function') return ctx.normStr(s);
    if (global.SlotMachinesData && typeof global.SlotMachinesData.normalizeSearchText === 'function') {
      return global.SlotMachinesData.normalizeSearchText(s);
    }
    return String(s || '')
      .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); })
      .replace(/Ⅵ/g, '6').replace(/Ⅴ/g, '5').replace(/Ⅳ/g, '4').replace(/Ⅲ/g, '3').replace(/Ⅱ/g, '2').replace(/Ⅰ/g, '1')
      .replace(/[\s （）()・\-_]/g, '')
      .toLowerCase();
  }

  function todayStr() {
    if (ctx && typeof ctx.todayStr === 'function') return ctx.todayStr();
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function toast(msg) {
    if (ctx && typeof ctx.showToast === 'function') ctx.showToast(msg);
  }

  function getKeys() {
    const p = (ctx && ctx.isTestEnv) ? 'test_' : '';
    return {
      pred: p + 'neraidai_predictor_v1_data',
      predUndo: p + 'neraidai_predictor_undo_v1',
      log: p + 'neraidai_personal_log_v1_data',
      logUndo: p + 'neraidai_personal_log_undo_v1',
      est: p + 'neraidai_estimator_draft_v1'
    };
  }

  function readStorageJson(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function deepClone(obj) {
    return obj ? JSON.parse(JSON.stringify(obj)) : null;
  }

  function readAllDomains() {
    const keys = getKeys();
    let pred = (ctx && ctx.host === 'predictor' && typeof ctx.getState === 'function')
      ? deepClone(ctx.getState())
      : readStorageJson(keys.pred);
    let log = (ctx && ctx.host === 'log' && typeof ctx.getLogState === 'function')
      ? deepClone(ctx.getLogState())
      : readStorageJson(keys.log);
    let est = readStorageJson(keys.est);

    if (!pred || !Array.isArray(pred.stores) || !Array.isArray(pred.records)) pred = null;
    if (!log || !Array.isArray(log.logs)) log = null;
    if (!est || !Array.isArray(est.workTabs)) est = null;

    return { keys: keys, pred: pred, log: log, est: est };
  }

  function savePredUndo(keys, predData, reason) {
    if (!predData) return;
    try {
      localStorage.setItem(keys.predUndo, JSON.stringify({
        savedAt: Date.now(),
        reason: String(reason || '店舗データ修正'),
        count: Array.isArray(predData.records) ? predData.records.length : 0,
        storesCount: Array.isArray(predData.stores) ? predData.stores.length : 0,
        data: predData
      }));
    } catch (e) {}
  }

  function saveLogUndo(keys, logData, reason) {
    if (!logData) return;
    try {
      localStorage.setItem(keys.logUndo, JSON.stringify({
        savedAt: Date.now(),
        reason: String(reason || '店舗データ修正'),
        count: Array.isArray(logData.logs) ? logData.logs.length : 0,
        bankCount: logData.medalBank ? Object.keys(logData.medalBank).length : 0,
        data: logData
      }));
    } catch (e) {}
  }

  function collectStoreCatalog(domains) {
    const map = new Map();
    const ensure = function (rawName) {
      const name = String(rawName || '').trim();
      if (!name || name === '未設定ホール' || FORBIDDEN_KEYS.has(name)) return null;
      if (!map.has(name)) {
        map.set(name, {
          name: name,
          norm: norm(name),
          predStoreIds: [],
          predRecCount: 0,
          logCount: 0,
          bankEntry: null,
          estTabCount: 0,
          order: map.size
        });
      }
      return map.get(name);
    };

    if (domains.pred) {
      const recCntBySid = {};
      domains.pred.records.forEach(function (r) {
        if (r && r.storeId) recCntBySid[r.storeId] = (recCntBySid[r.storeId] || 0) + 1;
      });
      domains.pred.stores.forEach(function (s) {
        if (!s || !s.name) return;
        const entry = ensure(s.name);
        if (!entry) return;
        if (s.id && !entry.predStoreIds.includes(s.id)) {
          entry.predStoreIds.push(s.id);
          entry.predRecCount += (recCntBySid[s.id] || 0);
        }
      });
    }

    if (domains.log) {
      domains.log.logs.forEach(function (l) {
        if (!l || !l.store) return;
        const entry = ensure(l.store);
        if (entry) entry.logCount++;
      });
      const bank = domains.log.medalBank || {};
      Object.keys(bank).forEach(function (k) {
        const entry = ensure(k);
        if (entry) entry.bankEntry = bank[k];
      });
    }

    if (domains.est) {
      domains.est.workTabs.forEach(function (t) {
        if (!t || !t.store) return;
        const entry = ensure(t.store);
        if (entry) entry.estTabCount++;
      });
    }

    return Array.from(map.values()).sort(function (a, b) {
      const aPred = a.predStoreIds.length > 0 ? 1 : 0;
      const bPred = b.predStoreIds.length > 0 ? 1 : 0;
      if (aPred !== bPred) return bPred - aPred;
      return a.order - b.order;
    });
  }

  function formatStoreOptionLabel(entry) {
    const parts = [];
    if (entry.predStoreIds.length > 0) parts.push('予測:' + entry.predRecCount + '件');
    if (entry.logCount > 0) parts.push('収支:' + entry.logCount + '件');
    if (entry.bankEntry) parts.push('台帳:' + (Number(entry.bankEntry.balance) || 0).toLocaleString() + '枚');
    if (entry.estTabCount > 0) parts.push('判別:' + entry.estTabCount + 'タブ');
    return entry.name + (parts.length > 0 ? ' [' + parts.join(' / ') + ']' : '');
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + MODAL_ID + ' { z-index: 145; }',
      '#' + MODAL_ID + ' .modal { max-width: 520px; }',
      '.df-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 10px; }',
      '.df-tab-btn { padding: 8px 6px; font-size: 12px; font-weight: 700; text-align: center; background: var(--bg); border: 1px solid var(--border); color: var(--muted); border-radius: 8px; }',
      '.df-tab-btn.active { background: var(--accent-dark); border-color: var(--accent); color: #fff; }',
      '.df-panel { display: none; }',
      '.df-panel.active { display: block; }',
      '.df-scope-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }',
      '.df-scope-title { font-size: 11px; font-weight: 700; color: var(--accent); margin-bottom: 5px; }',
      '.df-chk-row { display: flex; align-items: flex-start; gap: 8px; padding: 5px 0; font-size: 12px; cursor: pointer; border-bottom: 1px dashed rgba(51,65,85,0.7); }',
      '.df-chk-row:last-child { border-bottom: none; padding-bottom: 0; }',
      '.df-chk-row.disabled { opacity: 0.45; cursor: not-allowed; }',
      '.df-chk-row input[type="checkbox"] { width: 16px; height: 16px; margin: 2px 0 0 0; flex-shrink: 0; }',
      '.df-chk-sub { display: block; font-size: 10px; color: var(--muted); margin-top: 1px; line-height: 1.35; }',
      '.df-summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; text-align: center; margin: 8px 0; }',
      '.df-sum-card { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 7px 4px; }',
      '.df-sum-lbl { font-size: 10px; color: var(--muted); }',
      '.df-sum-val { font-size: 13px; font-weight: 800; color: var(--accent); margin-top: 2px; line-height: 1.3; }',
      '.df-sum-val.pos { color: #4ade80; }',
      '.df-sum-val.warn { color: #fbbf24; }',
      '.df-rule-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }',
      '.df-radio-row { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; padding: 4px 0; cursor: pointer; }',
      '.df-radio-row input[type="radio"] { width: auto; margin: 3px 0 0 0; flex-shrink: 0; }',
      '.df-radio-sub { display: block; font-size: 10px; color: var(--muted); margin-left: 20px; margin-top: -2px; margin-bottom: 4px; line-height: 1.35; }',
      '.df-note-amber { font-size: 11px; color: #fde68a; background: var(--amber-bg); border: 1px solid rgba(245,158,11,0.4); border-radius: 7px; padding: 7px 9px; margin: 8px 0; line-height: 1.45; }',
      '.df-err-box { display: none; background: var(--red-bg); border: 1px solid rgba(239,68,68,0.55); color: #fecaca; border-radius: 8px; padding: 8px 10px; margin: 8px 0; font-size: 12px; line-height: 1.45; }',
      '.df-err-box.show { display: block; }',
      '.df-warn-box { display: none; background: var(--amber-bg); border: 1px solid rgba(245,158,11,0.5); color: #fde68a; border-radius: 8px; padding: 8px 10px; margin: 8px 0; font-size: 11px; line-height: 1.45; }',
      '.df-warn-box.show { display: block; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModal() {
    ensureStyle();
    if (document.getElementById(MODAL_ID)) return;

    const div = document.createElement('div');
    div.id = MODAL_ID;
    div.className = 'modal-backdrop';
    div.innerHTML = [
      '<div class="modal">',
      '  <h2>',
      '    <span>店舗名の修正・統合（全ツール同期）</span>',
      '    <button type="button" class="small" id="dfCloseBtn">閉じる</button>',
      '  </h2>',
      '  <div class="df-tabs">',
      '    <button type="button" class="df-tab-btn active" id="dfTabRename">店舗名を変更（誤記修正）</button>',
      '    <button type="button" class="df-tab-btn" id="dfTabMerge">重複店舗を統合（マージ）</button>',
      '  </div>',

      '  <!-- Tab 1: リネーム -->',
      '  <div id="dfPanelRename" class="df-panel active">',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>変更する店舗（現在登録中）</label>',
      '      <select id="dfRenSrcSelect"></select>',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>新しい店舗名（1〜40文字）</label>',
      '      <input type="text" id="dfRenNewInput" maxlength="40" placeholder="正しい店舗名を入力">',
      '    </div>',
      '    <div class="df-scope-box">',
      '      <div class="df-scope-title">同時更新する範囲（他ツール検出時は初期ON・貯メダル残高はズレません）</div>',
      '      <label class="df-chk-row" id="dfRenRowPred"><input type="checkbox" id="dfRenChkPred"><div><strong>狙い台予測 (index.html)</strong><span class="df-chk-sub" id="dfRenSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfRenRowLog"><input type="checkbox" id="dfRenChkLog"><div><strong>実戦収支＆貯メダル台帳 (log.html)</strong><span class="df-chk-sub" id="dfRenSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfRenRowEst"><input type="checkbox" id="dfRenChkEst"><div><strong>設定判別 保持タブ (estimator.html)</strong><span class="df-chk-sub" id="dfRenSubEst">-</span></div></label>',
      '    </div>',
      '    <div id="dfRenWarnBox" class="df-warn-box"></div>',
      '    <div id="dfRenErrBox" class="df-err-box" role="alert"></div>',
      '    <div id="dfRenSwitchMergeWrap" style="display:none;margin-bottom:8px;">',
      '      <button type="button" class="small primary" style="width:100%;" id="dfRenSwitchMergeBtn">「重複店舗を統合」タブで既存店舗へ統合する →</button>',
      '    </div>',
      '    <div class="df-note-amber">',
      '      ※実行直前に、変更対象となるツール（狙い台予測／実戦収支）の直前データを自動でUndo退避します。貯メダル台帳は残高を再計算せずキー名のみ安全に付け替えます。',
      '    </div>',
      '    <div class="btn-row" style="margin-top:0;">',
      '      <button type="button" id="dfRenCancelBtn">キャンセル</button>',
      '      <button type="button" class="primary" id="dfRenExecBtn" disabled>この条件で店舗名を変更</button>',
      '    </div>',
      '  </div>',

      '  <!-- Tab 2: 統合 -->',
      '  <div id="dfPanelMerge" class="df-panel">',
      '    <div class="alert info" style="margin-bottom:8px;">',
      '      表記ゆれ（全角/半角違い等）や誤登録で分裂した2つの店舗を1つにまとめます。',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>統合元（データを移して削除する側）</label>',
      '      <select id="dfMrgSrcSelect"></select>',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>統合先（データを残す側）</label>',
      '      <select id="dfMrgDstSelect"></select>',
      '    </div>',
      '    <div class="df-scope-box">',
      '      <div class="df-scope-title">統合を実行するツール（検出時は初期ON）</div>',
      '      <label class="df-chk-row" id="dfMrgRowPred"><input type="checkbox" id="dfMrgChkPred"><div><strong>狙い台予測 (index.html)</strong><span class="df-chk-sub" id="dfMrgSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfMrgRowLog"><input type="checkbox" id="dfMrgChkLog"><div><strong>実戦収支＆貯メダル台帳 (log.html)</strong><span class="df-chk-sub" id="dfMrgSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfMrgRowEst"><input type="checkbox" id="dfMrgChkEst"><div><strong>設定判別 保持タブ (estimator.html)</strong><span class="df-chk-sub" id="dfMrgSubEst">-</span></div></label>',
      '    </div>',
      '    <div id="dfMrgSummaryGrid" class="df-summary-grid"></div>',
      '    <div id="dfMrgPredConflictBox" class="df-rule-box" style="display:none;">',
      '      <div class="df-scope-title" style="color:#fbbf24;">狙い台予測：同一日・同一機種・同一台番の重複ルール</div>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgPredPolicy" value="skip" checked><span><strong>統合先（既存データ）を優先（重複スキップ・推奨）</strong></span></label>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgPredPolicy" value="maxGames"><span><strong>回転数が多い方を採用（進捗優先）</strong></span></label>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgPredPolicy" value="overwrite"><span>統合元のデータで統合先を上書きする</span></label>',
      '    </div>',
      '    <div id="dfMrgBankPolicyBox" class="df-rule-box" style="display:none;">',
      '      <div class="df-scope-title" style="color:#fbbf24;">貯メダル台帳：両店舗に残高がある場合の統合ルール</div>',
      '      <div id="dfMrgBankBalancesInfo" style="font-size:11px;color:var(--muted);margin-bottom:4px;"></div>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgBankPolicy" value="sum" checked><span><strong>両店舗の残高を合算する（推奨）</strong></span></label>',
      '      <span class="df-radio-sub">レート・1日再プレイ上限は統合先の設定を維持します。</span>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgBankPolicy" value="dst"><span>統合先の残高・設定のみ維持する（統合元の台帳行を破棄）</span></label>',
      '      <label class="df-radio-row"><input type="radio" name="dfMrgBankPolicy" value="src"><span>統合元の残高・設定で統合先を上書きする</span></label>',
      '    </div>',
      '    <div id="dfMrgErrBox" class="df-err-box" role="alert"></div>',
      '    <div class="df-note-amber">',
      '      ※特定日ルール・島配置・列順記憶は統合先が未設定の項目のみ自動引継ぎされます。実行前に両ツールの直前データをUndo自動退避します。',
      '    </div>',
      '    <div class="btn-row" style="margin-top:0;">',
      '      <button type="button" id="dfMrgCancelBtn">キャンセル</button>',
      '      <button type="button" class="success" id="dfMrgExecBtn" disabled>この条件で店舗を統合</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');

    document.body.appendChild(div);
    div.addEventListener('click', function (e) { if (e.target === div) closeStoreFixModal(); });
    document.getElementById('dfCloseBtn').addEventListener('click', closeStoreFixModal);
    document.getElementById('dfRenCancelBtn').addEventListener('click', closeStoreFixModal);
    document.getElementById('dfMrgCancelBtn').addEventListener('click', closeStoreFixModal);
    document.getElementById('dfTabRename').addEventListener('click', function () { switchTab('rename'); });
    document.getElementById('dfTabMerge').addEventListener('click', function () { switchTab('merge'); });

    document.getElementById('dfRenSrcSelect').addEventListener('change', onRenameSourceChanged);
    document.getElementById('dfRenNewInput').addEventListener('input', updateRenamePreview);
    document.getElementById('dfRenNewInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!document.getElementById('dfRenExecBtn').disabled) executeRename();
      }
    });
    ['dfRenChkPred', 'dfRenChkLog', 'dfRenChkEst'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateRenamePreview);
    });
    document.getElementById('dfRenExecBtn').addEventListener('click', executeRename);
    document.getElementById('dfRenSwitchMergeBtn').addEventListener('click', jumpToMergeFromCollision);

    document.getElementById('dfMrgSrcSelect').addEventListener('change', onMergeSelectChanged);
    document.getElementById('dfMrgDstSelect').addEventListener('change', onMergeSelectChanged);
    ['dfMrgChkPred', 'dfMrgChkLog', 'dfMrgChkEst'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateMergePreview);
    });
    div.querySelectorAll('input[name="dfMrgPredPolicy"], input[name="dfMrgBankPolicy"]').forEach(function (r) {
      r.addEventListener('change', updateMergePreview);
    });
    document.getElementById('dfMrgExecBtn').addEventListener('click', executeMerge);
  }

  function isOpen() {
    const el = document.getElementById(MODAL_ID);
    return !!(el && el.classList.contains('open'));
  }

  function closeStoreFixModal() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function switchTab(tab) {
    currentTab = tab === 'merge' ? 'merge' : 'rename';
    document.getElementById('dfTabRename').classList.toggle('active', currentTab === 'rename');
    document.getElementById('dfTabMerge').classList.toggle('active', currentTab === 'merge');
    document.getElementById('dfPanelRename').classList.toggle('active', currentTab === 'rename');
    document.getElementById('dfPanelMerge').classList.toggle('active', currentTab === 'merge');
    if (currentTab === 'rename') updateRenamePreview();
    else updateMergePreview();
  }

  function populateStoreSelects(initialStoreName, initialStoreId) {
    const domains = readAllDomains();
    storeCatalog = collectStoreCatalog(domains);

    const optsHtml = storeCatalog.length > 0
      ? storeCatalog.map(function (it, idx) {
          return '<option value="' + idx + '">' + esc(formatStoreOptionLabel(it)) + '</option>';
        }).join('')
      : '<option value="">登録店舗がありません</option>';

    const renSel = document.getElementById('dfRenSrcSelect');
    const mrgSrc = document.getElementById('dfMrgSrcSelect');
    const mrgDst = document.getElementById('dfMrgDstSelect');
    renSel.innerHTML = optsHtml;
    mrgSrc.innerHTML = optsHtml;
    mrgDst.innerHTML = optsHtml;

    let initIdx = 0;
    if (initialStoreId) {
      const hitById = storeCatalog.findIndex(function (it) { return it.predStoreIds.includes(initialStoreId); });
      if (hitById >= 0) initIdx = hitById;
    } else if (initialStoreName) {
      const cleanInit = String(initialStoreName).trim();
      let hit = storeCatalog.findIndex(function (it) { return it.name === cleanInit; });
      if (hit < 0) hit = storeCatalog.findIndex(function (it) { return it.norm === norm(cleanInit); });
      if (hit >= 0) initIdx = hit;
    }

    if (storeCatalog.length > 0) {
      renSel.value = String(initIdx);
      mrgSrc.value = String(initIdx);
      const otherIdx = storeCatalog.findIndex(function (_, i) { return i !== initIdx; });
      mrgDst.value = String(otherIdx >= 0 ? otherIdx : initIdx);
    }

    onRenameSourceChanged();
    onMergeSelectChanged();
  }

  function openStoreFixModal(opts) {
    if (!ctx) return;
    ensureModal();
    const o = opts || {};
    populateStoreSelects(o.initialStoreName || '', o.initialStoreId || '');
    switchTab(o.initialTab === 'merge' ? 'merge' : 'rename');
    document.getElementById(MODAL_ID).classList.add('open');
  }

  // === Tab 1: リネーム分析＆実行 ===
  function resolveRenameTargets(domains, srcName) {
    const srcNorm = norm(srcName);
    const out = {
      predStoreIds: [],
      predStoreNames: [],
      predRecCount: 0,
      predAmbiguous: false,
      logExactCount: 0,
      logTargetNames: [],
      bankTargetKeys: [],
      bankBalance: 0,
      bankAmbiguous: false,
      estTabCount: 0,
      estTargetNames: []
    };

    if (domains.pred) {
      const exactStores = domains.pred.stores.filter(function (s) { return s && s.name === srcName; });
      const normStores = domains.pred.stores.filter(function (s) { return s && norm(s.name) === srcNorm; });
      if (exactStores.length > 0) {
        out.predStoreIds = exactStores.map(function (s) { return s.id; });
        out.predStoreNames = exactStores.map(function (s) { return s.name; });
        if (normStores.length > exactStores.length) out.predAmbiguous = true;
      } else if (normStores.length === 1) {
        out.predStoreIds = [normStores[0].id];
        out.predStoreNames = [normStores[0].name];
      } else if (normStores.length >= 2) {
        out.predAmbiguous = true;
      }
      if (out.predStoreIds.length > 0) {
        const idSet = new Set(out.predStoreIds);
        out.predRecCount = domains.pred.records.filter(function (r) { return r && idSet.has(r.storeId); }).length;
      }
    }

    if (domains.log) {
      const bank = domains.log.medalBank || {};
      const bankKeys = Object.keys(bank);
      const exactBank = bankKeys.filter(function (k) { return k === srcName; });
      const normBank = bankKeys.filter(function (k) { return norm(k) === srcNorm; });
      if (exactBank.length > 0) {
        out.bankTargetKeys = exactBank;
        out.bankBalance = Number(bank[exactBank[0]].balance) || 0;
        if (normBank.length > exactBank.length) out.bankAmbiguous = true;
      } else if (normBank.length === 1) {
        out.bankTargetKeys = normBank;
        out.bankBalance = Number(bank[normBank[0]].balance) || 0;
      } else if (normBank.length >= 2) {
        out.bankAmbiguous = true;
      }

      const exactLogs = domains.log.logs.filter(function (l) { return l && l.store === srcName; });
      const normLogNames = new Set();
      domains.log.logs.forEach(function (l) {
        if (l && l.store && norm(l.store) === srcNorm) normLogNames.add(l.store);
      });
      if (exactLogs.length > 0) {
        out.logTargetNames = [srcName];
        out.logExactCount = exactLogs.length;
      } else if (normLogNames.size === 1) {
        const onlyName = Array.from(normLogNames)[0];
        out.logTargetNames = [onlyName];
        out.logExactCount = domains.log.logs.filter(function (l) { return l && l.store === onlyName; }).length;
      } else if (normLogNames.size >= 2) {
        out.bankAmbiguous = true;
      }
    }

    if (domains.est) {
      const exactTabs = domains.est.workTabs.filter(function (t) { return t && t.store === srcName; });
      const normTabs = domains.est.workTabs.filter(function (t) { return t && t.store && norm(t.store) === srcNorm; });
      if (exactTabs.length > 0) {
        out.estTargetNames = [srcName];
        out.estTabCount = exactTabs.length;
      } else if (normTabs.length > 0) {
        const uniq = Array.from(new Set(normTabs.map(function (t) { return t.store; })));
        if (uniq.length === 1) {
          out.estTargetNames = uniq;
          out.estTabCount = normTabs.length;
        }
      }
    }

    return out;
  }

  function onRenameSourceChanged() {
    const idx = Number(document.getElementById('dfRenSrcSelect').value);
    const entry = storeCatalog[idx];
    const inp = document.getElementById('dfRenNewInput');
    inp.value = entry ? entry.name : '';

    const domains = readAllDomains();
    const tgt = entry ? resolveRenameTargets(domains, entry.name) : null;

    const setChk = function (rowId, chkId, subId, avail, subText) {
      const row = document.getElementById(rowId);
      const chk = document.getElementById(chkId);
      const sub = document.getElementById(subId);
      row.classList.toggle('disabled', !avail);
      chk.disabled = !avail;
      chk.checked = avail; // 初期ON
      sub.textContent = subText;
    };

    if (!tgt) {
      setChk('dfRenRowPred', 'dfRenChkPred', 'dfRenSubPred', false, '対象データなし');
      setChk('dfRenRowLog', 'dfRenChkLog', 'dfRenSubLog', false, '対象データなし');
      setChk('dfRenRowEst', 'dfRenChkEst', 'dfRenSubEst', false, '対象データなし');
    } else {
      const predAvail = tgt.predStoreIds.length > 0;
      const predAlias = (predAvail && tgt.predStoreNames[0] !== entry.name) ? '（表記ゆれ一致: ' + tgt.predStoreNames[0] + '）' : '';
      setChk('dfRenRowPred', 'dfRenChkPred', 'dfRenSubPred', predAvail,
        predAvail ? ('登録データ ' + tgt.predRecCount + '件・特定日/島配置/列順はそのまま維持' + predAlias) : 'この店舗は未登録');

      const logAvail = tgt.logExactCount > 0 || tgt.bankTargetKeys.length > 0;
      const logParts = [];
      if (tgt.logExactCount > 0) {
        const lAlias = tgt.logTargetNames[0] !== entry.name ? ' (' + tgt.logTargetNames[0] + ')' : '';
        logParts.push('実戦ログ ' + tgt.logExactCount + '件' + lAlias);
      }
      if (tgt.bankTargetKeys.length > 0) {
        const bAlias = tgt.bankTargetKeys[0] !== entry.name ? ' (' + tgt.bankTargetKeys[0] + ')' : '';
        logParts.push('貯メダル台帳 ' + tgt.bankBalance.toLocaleString() + '枚' + bAlias + ' ※残高維持');
      }
      setChk('dfRenRowLog', 'dfRenChkLog', 'dfRenSubLog', logAvail, logAvail ? logParts.join(' ／ ') : '対象ログ・台帳なし');

      const estAvail = tgt.estTabCount > 0;
      setChk('dfRenRowEst', 'dfRenChkEst', 'dfRenSubEst', estAvail,
        estAvail ? ('保持中タブ ' + tgt.estTabCount + '件の連携店舗名を更新') : '連携中タブなし');
    }

    updateRenamePreview();
  }

  function updateRenamePreview() {
    const errBox = document.getElementById('dfRenErrBox');
    const warnBox = document.getElementById('dfRenWarnBox');
    const swWrap = document.getElementById('dfRenSwitchMergeWrap');
    const execBtn = document.getElementById('dfRenExecBtn');
    const inp = document.getElementById('dfRenNewInput');
    errBox.classList.remove('show');
    errBox.textContent = '';
    warnBox.classList.remove('show');
    warnBox.textContent = '';
    swWrap.style.display = 'none';
    inp.classList.remove('input-err');
    pendingCollisionDst = '';

    const idx = Number(document.getElementById('dfRenSrcSelect').value);
    const entry = storeCatalog[idx];
    if (!entry) {
      execBtn.disabled = true;
      return;
    }

    const domains = readAllDomains();
    const tgt = resolveRenameTargets(domains, entry.name);
    if (tgt.predAmbiguous || tgt.bankAmbiguous) {
      warnBox.textContent = '※同じ読み・表記ゆれの別店舗名が複数検出されました。分裂した店舗を1つにまとめる場合は「重複店舗を統合」タブをご利用ください。';
      warnBox.classList.add('show');
    }

    const doPred = document.getElementById('dfRenChkPred').checked && !document.getElementById('dfRenChkPred').disabled;
    const doLog = document.getElementById('dfRenChkLog').checked && !document.getElementById('dfRenChkLog').disabled;
    const doEst = document.getElementById('dfRenChkEst').checked && !document.getElementById('dfRenChkEst').disabled;

    const newName = (inp.value || '').trim();
    if (!newName) {
      execBtn.disabled = true;
      return;
    }
    if (newName.length > 40) {
      errBox.textContent = '店舗名は40文字以内で入力してください。';
      errBox.classList.add('show');
      inp.classList.add('input-err');
      execBtn.disabled = true;
      return;
    }
    if (newName === '未設定ホール' || FORBIDDEN_KEYS.has(newName)) {
      errBox.textContent = '「' + newName + '」は予約語のため店舗名に使用できません。';
      errBox.classList.add('show');
      inp.classList.add('input-err');
      execBtn.disabled = true;
      return;
    }
    if (newName === entry.name) {
      execBtn.disabled = true;
      return;
    }
    if (!doPred && !doLog && !doEst) {
      errBox.textContent = '更新対象のツールを1つ以上チェックしてください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const newNorm = norm(newName);
    const collisions = [];
    let firstHitExact = '';

    if (domains.pred) {
      const exclIds = new Set(doPred ? tgt.predStoreIds : []);
      const hitS = domains.pred.stores.find(function (s) {
        return s && !exclIds.has(s.id) && norm(s.name) === newNorm;
      });
      if (hitS) {
        collisions.push('狙い台予測の既存店舗「' + hitS.name + '」');
        if (!firstHitExact) firstHitExact = hitS.name;
      }
    }
    if (domains.log) {
      const exclBank = new Set(doLog ? tgt.bankTargetKeys : []);
      const bankHit = Object.keys(domains.log.medalBank || {}).find(function (k) {
        return !exclBank.has(k) && norm(k) === newNorm;
      });
      if (bankHit) {
        collisions.push('貯メダル台帳の既存店舗「' + bankHit + '」');
        if (!firstHitExact) firstHitExact = bankHit;
      }
      const exclLogNames = new Set(doLog ? tgt.logTargetNames : []);
      const logHit = domains.log.logs.find(function (l) {
        return l && l.store && l.store !== '未設定ホール' && !exclLogNames.has(l.store) && norm(l.store) === newNorm;
      });
      if (logHit && !bankHit) {
        collisions.push('実戦収支ログの既存店舗「' + logHit.store + '」');
        if (!firstHitExact) firstHitExact = logHit.store;
      }
    }

    if (collisions.length > 0) {
      errBox.textContent = '変更先の店舗名「' + newName + '」は、' + collisions.join('・') + 'と重複するためリネームできません。既存店舗へまとめる場合は「重複店舗を統合」を使用してください。';
      errBox.classList.add('show');
      inp.classList.add('input-err');
      pendingCollisionDst = firstHitExact;
      if (firstHitExact) {
        document.getElementById('dfRenSwitchMergeBtn').textContent = '「重複店舗を統合」で「' + entry.name + '」→「' + firstHitExact + '」へ統合する →';
        swWrap.style.display = 'block';
      }
      execBtn.disabled = true;
      return;
    }

    execBtn.disabled = false;
  }

  function jumpToMergeFromCollision() {
    const srcIdx = Number(document.getElementById('dfRenSrcSelect').value);
    const dstIdx = storeCatalog.findIndex(function (it) { return it.name === pendingCollisionDst; });
    if (srcIdx >= 0 && dstIdx >= 0 && srcIdx !== dstIdx) {
      document.getElementById('dfMrgSrcSelect').value = String(srcIdx);
      document.getElementById('dfMrgDstSelect').value = String(dstIdx);
      onMergeSelectChanged();
    }
    switchTab('merge');
  }

  function executeRename() {
    updateRenamePreview();
    if (document.getElementById('dfRenExecBtn').disabled) return;

    const idx = Number(document.getElementById('dfRenSrcSelect').value);
    const entry = storeCatalog[idx];
    const newName = (document.getElementById('dfRenNewInput').value || '').trim();
    if (!entry || !newName || newName === entry.name) return;

    const doPred = document.getElementById('dfRenChkPred').checked && !document.getElementById('dfRenChkPred').disabled;
    const doLog = document.getElementById('dfRenChkLog').checked && !document.getElementById('dfRenChkLog').disabled;
    const doEst = document.getElementById('dfRenChkEst').checked && !document.getElementById('dfRenChkEst').disabled;

    const domains = readAllDomains();
    const tgt = resolveRenameTargets(domains, entry.name);
    const summaryLines = [];
    if (doPred && domains.pred && tgt.predStoreIds.length > 0) {
      summaryLines.push('・狙い台予測: 店舗名変更（データ ' + tgt.predRecCount + '件・設定維持）');
    }
    if (doLog && domains.log && (tgt.logExactCount > 0 || tgt.bankTargetKeys.length > 0)) {
      summaryLines.push('・実戦収支: ログ ' + tgt.logExactCount + '件' + (tgt.bankTargetKeys.length > 0 ? ' ＋ 貯メダル台帳(残高維持)' : ''));
    }
    if (doEst && domains.est && tgt.estTabCount > 0) {
      summaryLines.push('・設定判別: 保持中タブ ' + tgt.estTabCount + '件');
    }

    if (!confirm('店舗名を「' + entry.name + '」→「' + newName + '」へ変更しますか？\n' + summaryLines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedEst = false;

    if (doPred && domains.pred && tgt.predStoreIds.length > 0) {
      savePredUndo(domains.keys, domains.pred, '店舗名変更(' + entry.name + '→' + newName + ')');
      const idSet = new Set(tgt.predStoreIds);
      domains.pred.stores.forEach(function (s) {
        if (s && idSet.has(s.id)) s.name = newName;
      });
      if (!domains.pred.backupMeta) domains.pred.backupMeta = { lastExportAt: null, changes: 0 };
      domains.pred.backupMeta.changes = (Number(domains.pred.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.pred, JSON.stringify(domains.pred)); touchedPred = true; } catch (e) { alert('予測データの保存に失敗: ' + e.message); return; }
    }

    if (doLog && domains.log && (tgt.logExactCount > 0 || tgt.bankTargetKeys.length > 0)) {
      saveLogUndo(domains.keys, domains.log, '店舗名変更(' + entry.name + '→' + newName + ')');
      const logNameSet = new Set(tgt.logTargetNames);
      domains.log.logs.forEach(function (l) {
        if (l && logNameSet.has(l.store)) l.store = newName;
      });
      if (tgt.bankTargetKeys.length > 0 && domains.log.medalBank) {
        const oldKey = tgt.bankTargetKeys[0];
        if (Object.prototype.hasOwnProperty.call(domains.log.medalBank, oldKey) && oldKey !== newName) {
          domains.log.medalBank[newName] = Object.assign({}, domains.log.medalBank[oldKey], { updatedAt: todayStr() });
          delete domains.log.medalBank[oldKey];
        }
      }
      if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
      domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.log, JSON.stringify(domains.log)); touchedLog = true; } catch (e) { alert('収支データの保存に失敗: ' + e.message); return; }
    }

    if (doEst && domains.est && tgt.estTabCount > 0) {
      const estNameSet = new Set(tgt.estTargetNames);
      domains.est.workTabs.forEach(function (t) {
        if (t && estNameSet.has(t.store)) t.store = newName;
      });
      try { localStorage.setItem(domains.keys.est, JSON.stringify(domains.est)); touchedEst = true; } catch (e) {}
    }

    closeStoreFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        type: 'rename',
        oldName: entry.name,
        newName: newName,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedEst: touchedEst
      });
    }
    toast('店舗名を「' + newName + '」へ変更しました');
  }

  // === Tab 2: 重複店舗統合の分析＆実行 ===
  function analyzeMergePlan(domains, srcName, dstName) {
    const predPolicyEl = document.querySelector('#' + MODAL_ID + ' input[name="dfMrgPredPolicy"]:checked');
    const predPolicy = predPolicyEl ? predPolicyEl.value : 'skip';
    const bankPolicyEl = document.querySelector('#' + MODAL_ID + ' input[name="dfMrgBankPolicy"]:checked');
    const bankPolicy = bankPolicyEl ? bankPolicyEl.value : 'sum';

    const plan = {
      srcName: srcName,
      dstName: dstName,
      predPolicy: predPolicy,
      bankPolicy: bankPolicy,
      predAvail: false,
      predMode: 'none', // 'merge' | 'rename'
      predSrcIds: [],
      predDstId: '',
      predTotal: 0,
      predNew: 0,
      predDup: 0,
      predUpdate: 0,
      predSkip: 0,
      logAvail: false,
      logCount: 0,
      srcBank: null,
      dstBank: null,
      bankBoth: false,
      bankAfterBal: null,
      estAvail: false,
      estCount: 0
    };

    if (domains.pred) {
      const srcStores = domains.pred.stores.filter(function (s) { return s && s.name === srcName; });
      const dstStore = domains.pred.stores.find(function (s) { return s && s.name === dstName; });
      if (srcStores.length > 0) {
        plan.predAvail = true;
        plan.predSrcIds = srcStores.map(function (s) { return s.id; });
        const srcIdSet = new Set(plan.predSrcIds);
        const srcRecs = domains.pred.records.filter(function (r) { return r && srcIdSet.has(r.storeId); });
        plan.predTotal = srcRecs.length;

        if (dstStore) {
          plan.predMode = 'merge';
          plan.predDstId = dstStore.id;
          const dstMap = new Map();
          domains.pred.records.forEach(function (r) {
            if (r && r.storeId === dstStore.id) {
              dstMap.set(r.machineId + '__' + r.date + '__' + r.unit, r);
            }
          });
          srcRecs.forEach(function (r) {
            const ex = dstMap.get(r.machineId + '__' + r.date + '__' + r.unit);
            if (!ex) {
              plan.predNew++;
            } else {
              plan.predDup++;
              if (predPolicy === 'skip') plan.predSkip++;
              else if (predPolicy === 'maxGames') {
                if (r.games > ex.games) plan.predUpdate++;
                else plan.predSkip++;
              } else {
                plan.predUpdate++;
              }
            }
          });
        } else {
          plan.predMode = 'rename';
          plan.predDstId = srcStores[0].id;
          plan.predNew = srcRecs.length;
        }
      }
    }

    if (domains.log) {
      plan.logCount = domains.log.logs.filter(function (l) { return l && l.store === srcName; }).length;
      const bank = domains.log.medalBank || {};
      plan.srcBank = Object.prototype.hasOwnProperty.call(bank, srcName) ? bank[srcName] : null;
      plan.dstBank = Object.prototype.hasOwnProperty.call(bank, dstName) ? bank[dstName] : null;
      plan.logAvail = plan.logCount > 0 || !!plan.srcBank;
      plan.bankBoth = !!(plan.srcBank && plan.dstBank);
      if (plan.srcBank && plan.dstBank) {
        const sb = Number(plan.srcBank.balance) || 0;
        const db = Number(plan.dstBank.balance) || 0;
        plan.bankAfterBal = bankPolicy === 'sum' ? (db + sb) : (bankPolicy === 'src' ? sb : db);
      } else if (plan.srcBank) {
        plan.bankAfterBal = Number(plan.srcBank.balance) || 0;
      } else if (plan.dstBank) {
        plan.bankAfterBal = Number(plan.dstBank.balance) || 0;
      }
    }

    if (domains.est) {
      plan.estCount = domains.est.workTabs.filter(function (t) { return t && t.store === srcName; }).length;
      plan.estAvail = plan.estCount > 0;
    }

    return plan;
  }

  function onMergeSelectChanged() {
    const srcIdx = Number(document.getElementById('dfMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfMrgDstSelect').value);
    const srcE = storeCatalog[srcIdx];
    const dstE = storeCatalog[dstIdx];
    const domains = readAllDomains();

    const setChk = function (rowId, chkId, subId, avail, txt) {
      const row = document.getElementById(rowId);
      const chk = document.getElementById(chkId);
      const sub = document.getElementById(subId);
      row.classList.toggle('disabled', !avail);
      chk.disabled = !avail;
      chk.checked = avail; // 初期ON
      sub.textContent = txt;
    };

    if (!srcE || !dstE || srcE.name === dstE.name) {
      setChk('dfMrgRowPred', 'dfMrgChkPred', 'dfMrgSubPred', false, '-');
      setChk('dfMrgRowLog', 'dfMrgChkLog', 'dfMrgSubLog', false, '-');
      setChk('dfMrgRowEst', 'dfMrgChkEst', 'dfMrgSubEst', false, '-');
    } else {
      const p = analyzeMergePlan(domains, srcE.name, dstE.name);
      const predTxt = !p.predAvail
        ? '統合元が未登録のため対象外'
        : (p.predMode === 'rename'
            ? ('統合先が未登録のため名称を「' + dstE.name + '」へ変更（データ' + p.predTotal + '件維持）')
            : ('データ ' + p.predTotal + '件を移管（重複 ' + p.predDup + '件）'));
      setChk('dfMrgRowPred', 'dfMrgChkPred', 'dfMrgSubPred', p.predAvail, predTxt);

      const logParts = [];
      if (p.logCount > 0) logParts.push('実戦ログ ' + p.logCount + '件を付け替え');
      if (p.srcBank) {
        logParts.push(p.bankBoth
          ? ('貯メダル台帳あり（両店舗重複・下でルール選択）')
          : ('貯メダル台帳 ' + (Number(p.srcBank.balance) || 0).toLocaleString() + '枚を移管'));
      }
      setChk('dfMrgRowLog', 'dfMrgChkLog', 'dfMrgSubLog', p.logAvail, p.logAvail ? logParts.join(' ／ ') : '統合元にログ・台帳なし');

      setChk('dfMrgRowEst', 'dfMrgChkEst', 'dfMrgSubEst', p.estAvail,
        p.estAvail ? ('保持中タブ ' + p.estCount + '件の連携店舗を統一') : '統合元の連携タブなし');
    }

    updateMergePreview();
  }

  function updateMergePreview() {
    const errBox = document.getElementById('dfMrgErrBox');
    const gridEl = document.getElementById('dfMrgSummaryGrid');
    const predConfBox = document.getElementById('dfMrgPredConflictBox');
    const bankBox = document.getElementById('dfMrgBankPolicyBox');
    const execBtn = document.getElementById('dfMrgExecBtn');

    errBox.classList.remove('show');
    errBox.textContent = '';
    predConfBox.style.display = 'none';
    bankBox.style.display = 'none';

    const srcIdx = Number(document.getElementById('dfMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfMrgDstSelect').value);
    const srcE = storeCatalog[srcIdx];
    const dstE = storeCatalog[dstIdx];

    if (storeCatalog.length < 2) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合するには2つ以上の登録店舗が必要です。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }
    if (!srcE || !dstE || srcE.name === dstE.name) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合元と統合先には異なる店舗を選択してください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const doPred = document.getElementById('dfMrgChkPred').checked && !document.getElementById('dfMrgChkPred').disabled;
    const doLog = document.getElementById('dfMrgChkLog').checked && !document.getElementById('dfMrgChkLog').disabled;
    const doEst = document.getElementById('dfMrgChkEst').checked && !document.getElementById('dfMrgChkEst').disabled;

    if (!doPred && !doLog && !doEst) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合対象のツールを1つ以上チェックしてください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const domains = readAllDomains();
    const p = analyzeMergePlan(domains, srcE.name, dstE.name);

    if (doPred && p.predMode === 'merge' && p.predDup > 0) {
      predConfBox.style.display = 'block';
    }
    if (doLog && p.bankBoth) {
      bankBox.style.display = 'block';
      const sb = Number(p.srcBank.balance) || 0;
      const db = Number(p.dstBank.balance) || 0;
      document.getElementById('dfMrgBankBalancesInfo').textContent =
        '統合先「' + dstE.name + '」: ' + db.toLocaleString() + '枚 ／ 統合元「' + srcE.name + '」: ' + sb.toLocaleString() + '枚 → 統合後: ' + p.bankAfterBal.toLocaleString() + '枚';
    }

    const predValTxt = !doPred ? '対象外'
      : (p.predMode === 'rename' ? ('名称統一 (' + p.predTotal + '件)')
        : ('+' + p.predNew + ' / 更新' + p.predUpdate + (p.predSkip > 0 ? ' / 保護' + p.predSkip : '')));
    const logValTxt = !doLog ? '対象外' : (p.logCount + '件');
    const bankValTxt = (!doLog || !p.srcBank) ? '変更なし' : (p.bankAfterBal.toLocaleString() + '枚');

    gridEl.innerHTML = [
      '<div class="df-sum-card"><div class="df-sum-lbl">狙い台予測</div><div class="df-sum-val ' + (doPred ? 'pos' : '') + '">' + esc(predValTxt) + '</div></div>',
      '<div class="df-sum-card"><div class="df-sum-lbl">実戦ログ</div><div class="df-sum-val ' + (doLog && p.logCount > 0 ? 'pos' : '') + '">' + esc(logValTxt) + '</div></div>',
      '<div class="df-sum-card"><div class="df-sum-lbl">統合後 貯メダル</div><div class="df-sum-val ' + (doLog && p.srcBank ? 'warn' : '') + '">' + esc(bankValTxt) + '</div></div>'
    ].join('');

    execBtn.disabled = false;
  }

  function executeMerge() {
    updateMergePreview();
    if (document.getElementById('dfMrgExecBtn').disabled) return;

    const srcIdx = Number(document.getElementById('dfMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfMrgDstSelect').value);
    const srcE = storeCatalog[srcIdx];
    const dstE = storeCatalog[dstIdx];
    if (!srcE || !dstE || srcE.name === dstE.name) return;

    const doPred = document.getElementById('dfMrgChkPred').checked && !document.getElementById('dfMrgChkPred').disabled;
    const doLog = document.getElementById('dfMrgChkLog').checked && !document.getElementById('dfMrgChkLog').disabled;
    const doEst = document.getElementById('dfMrgChkEst').checked && !document.getElementById('dfMrgChkEst').disabled;

    const domains = readAllDomains();
    const p = analyzeMergePlan(domains, srcE.name, dstE.name);

    const lines = [];
    if (doPred && p.predAvail) {
      if (p.predMode === 'rename') {
        lines.push('・狙い台予測: 「' + srcE.name + '」を「' + dstE.name + '」へ改名（' + p.predTotal + '件維持）');
      } else {
        lines.push('・狙い台予測: 新規移管 ' + p.predNew + '件 / 更新 ' + p.predUpdate + '件 / 既存保護 ' + p.predSkip + '件');
      }
    }
    if (doLog && p.logAvail) {
      let bTxt = '';
      if (p.srcBank) bTxt = ' ＋ 貯メダル台帳統合（統合後 ' + p.bankAfterBal.toLocaleString() + '枚）';
      lines.push('・実戦収支: ログ ' + p.logCount + '件統合' + bTxt);
    }
    if (doEst && p.estAvail) {
      lines.push('・設定判別: 保持タブ ' + p.estCount + '件の店舗名統一');
    }

    if (!confirm('「' + srcE.name + '」を「' + dstE.name + '」へ統合しますか？\n' + lines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedEst = false;
    let resolvedDstPredId = p.predDstId;

    if (doPred && domains.pred && p.predAvail) {
      savePredUndo(domains.keys, domains.pred, '店舗統合(' + srcE.name + '→' + dstE.name + ')');
      const srcIdSet = new Set(p.predSrcIds);

      if (p.predMode === 'rename') {
        domains.pred.stores.forEach(function (s) {
          if (s && srcIdSet.has(s.id)) s.name = dstE.name;
        });
        resolvedDstPredId = p.predSrcIds[0];
      } else {
        const dstId = p.predDstId;
        const dstKeyToIdx = {};
        domains.pred.records.forEach(function (r, idx) {
          if (r && r.storeId === dstId) {
            dstKeyToIdx[r.machineId + '__' + r.date + '__' + r.unit] = idx;
          }
        });

        const replaceDstIdx = new Set();
        const movedSrc = [];
        domains.pred.records.forEach(function (r) {
          if (!r || !srcIdSet.has(r.storeId)) return;
          const k = r.machineId + '__' + r.date + '__' + r.unit;
          if (Object.prototype.hasOwnProperty.call(dstKeyToIdx, k)) {
            const ex = domains.pred.records[dstKeyToIdx[k]];
            if (p.predPolicy === 'overwrite') {
              replaceDstIdx.add(dstKeyToIdx[k]);
              movedSrc.push(Object.assign({}, r, { storeId: dstId }));
            } else if (p.predPolicy === 'maxGames' && r.games > ex.games) {
              replaceDstIdx.add(dstKeyToIdx[k]);
              const keepMemo = (r.memo && r.memo.trim()) ? r.memo : (ex.memo || '');
              movedSrc.push(Object.assign({}, r, { storeId: dstId, memo: keepMemo }));
            }
          } else {
            movedSrc.push(Object.assign({}, r, { storeId: dstId }));
          }
        });

        const nextRecords = [];
        domains.pred.records.forEach(function (r, idx) {
          if (!r || srcIdSet.has(r.storeId) || replaceDstIdx.has(idx)) return;
          nextRecords.push(r);
        });
        domains.pred.records = nextRecords.concat(movedSrc);

        // 付帯設定（未設定分のみ引き継ぎ、統合元キー削除）
        p.predSrcIds.forEach(function (sid) {
          if (domains.pred.specialRules && domains.pred.specialRules[sid]) {
            if (!domains.pred.specialRules[dstId]) {
              domains.pred.specialRules[dstId] = domains.pred.specialRules[sid];
            }
            delete domains.pred.specialRules[sid];
          }
          ['islands', 'bulkFormatByKey', 'bulkCustomColsByKey', 'manualOrderByKey'].forEach(function (prop) {
            const obj = domains.pred[prop];
            if (!obj || typeof obj !== 'object') return;
            const pref = sid + '_';
            Object.keys(obj).forEach(function (k) {
              if (k.startsWith(pref)) {
                const dstKey = dstId + '_' + k.slice(pref.length);
                if (!obj[dstKey]) obj[dstKey] = obj[k];
                delete obj[k];
              }
            });
          });
        });

        domains.pred.stores = domains.pred.stores.filter(function (s) { return s && !srcIdSet.has(s.id); });
        if (srcIdSet.has(domains.pred.lastStoreId)) domains.pred.lastStoreId = dstId;
        resolvedDstPredId = dstId;
      }

      if (!domains.pred.backupMeta) domains.pred.backupMeta = { lastExportAt: null, changes: 0 };
      domains.pred.backupMeta.changes = (Number(domains.pred.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.pred, JSON.stringify(domains.pred)); touchedPred = true; } catch (e) { alert('予測データの保存に失敗: ' + e.message); return; }
    }

    if (doLog && domains.log && p.logAvail) {
      saveLogUndo(domains.keys, domains.log, '店舗統合(' + srcE.name + '→' + dstE.name + ')');
      domains.log.logs.forEach(function (l) {
        if (l && l.store === srcE.name) l.store = dstE.name;
      });
      if (p.srcBank && domains.log.medalBank) {
        if (p.bankBoth) {
          const dstEntry = domains.log.medalBank[dstE.name];
          const srcEntry = domains.log.medalBank[srcE.name];
          if (p.bankPolicy === 'sum') {
            domains.log.medalBank[dstE.name] = Object.assign({}, dstEntry, {
              balance: Math.min(1000000, Math.max(0, (Number(dstEntry.balance) || 0) + (Number(srcEntry.balance) || 0))),
              updatedAt: todayStr()
            });
          } else if (p.bankPolicy === 'src') {
            domains.log.medalBank[dstE.name] = Object.assign({}, srcEntry, { updatedAt: todayStr() });
          }
          delete domains.log.medalBank[srcE.name];
        } else {
          domains.log.medalBank[dstE.name] = Object.assign({}, p.srcBank, { updatedAt: todayStr() });
          delete domains.log.medalBank[srcE.name];
        }
      }
      if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
      domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.log, JSON.stringify(domains.log)); touchedLog = true; } catch (e) { alert('収支データの保存に失敗: ' + e.message); return; }
    }

    if (doEst && domains.est && p.estAvail) {
      domains.est.workTabs.forEach(function (t) {
        if (t && t.store === srcE.name) t.store = dstE.name;
      });
      try { localStorage.setItem(domains.keys.est, JSON.stringify(domains.est)); touchedEst = true; } catch (e) {}
    }

    closeStoreFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        type: 'merge',
        srcName: srcE.name,
        dstName: dstE.name,
        dstPredStoreId: resolvedDstPredId,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedEst: touchedEst
      });
    }
    toast('「' + srcE.name + '」を「' + dstE.name + '」へ統合しました');
  }

  function init(context) {
    ctx = context;
    if (!initialized) {
      initialized = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && isOpen()) {
          closeStoreFixModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }, true);
    }
  }

  global.SlotDataFix = {
    init: init,
    openStoreFixModal: openStoreFixModal,
    closeStoreFixModal: closeStoreFixModal,
    isOpen: isOpen
  };
})(window);
