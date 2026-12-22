/* data-fix.js v3.4.8 - 店舗名・機種名・カスタムタグ名の全ツール横断修正＆重複統合（実戦支援v3店舗同期・整合性保護・差枚未入力対応・両ツールUndo退避対応） */
(function (global) {
  'use strict';

  const STYLE_ID = 'slotDataFixStyle';
  const STORE_MODAL_ID = 'slotDataFixModal';
  const MACH_MODAL_ID = 'slotMachineFixModal';
  const TAG_MODAL_ID = 'slotTagFixModal';
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const BUILTIN_REASON_TAGS = [
    '特定日・根拠あり',
    '予測ツール上位',
    '高設定挙動(後ヅモ)',
    '並び・末尾狙い',
    'ゾーン・天井狙い',
    'なんとなく・遊び',
    '取り戻し(チルト)'
  ];
  const MAX_CUSTOM_TAGS = 15;
  const MAX_TAG_LEN = 16;

  let ctx = null;
  let initialized = false;

  // Store modal state
  let currentTab = 'rename';
  let storeCatalog = [];
  let pendingCollisionDst = '';

  // Machine modal state
  let currentMachTab = 'rename';
  let machCatalog = [];
  let machDstCatalog = [];
  let pendingMachCollisionDst = '';

  // Tag modal state
  let tagCatalog = [];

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
      est: p + 'neraidai_estimator_draft_v1',
      sup: p + 'neraidai_support_v3_data',
      custom: p + 'neraidai_estimator_custom_machines_v1',
      fav: p + 'neraidai_fav_machines_v1'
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
    let sup = readStorageJson(keys.sup);
    let custom = (ctx && ctx.host === 'estimator' && typeof ctx.getCustomMachines === 'function')
      ? deepClone(ctx.getCustomMachines())
      : readStorageJson(keys.custom);
    let fav = readStorageJson(keys.fav);

    if (!pred || !Array.isArray(pred.stores) || !Array.isArray(pred.records)) pred = null;
    if (!log || !Array.isArray(log.logs)) log = null;
    if (!est || !Array.isArray(est.workTabs)) est = null;
    if (!sup || !Array.isArray(sup.sessions)) sup = null;
    if (!custom || typeof custom !== 'object' || Array.isArray(custom)) custom = null;
    if (!Array.isArray(fav)) fav = [];

    return { keys: keys, pred: pred, log: log, est: est, sup: sup, custom: custom, fav: fav };
  }

  function savePredUndo(keys, predData, reason) {
    if (!predData) return;
    try {
      localStorage.setItem(keys.predUndo, JSON.stringify({
        savedAt: Date.now(),
        reason: String(reason || 'データ修正'),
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
        reason: String(reason || 'データ修正'),
        count: Array.isArray(logData.logs) ? logData.logs.length : 0,
        bankCount: logData.medalBank ? Object.keys(logData.medalBank).length : 0,
        data: logData
      }));
    } catch (e) {}
  }

  function getStdMachineMeta() {
    const defPred = (global.SlotMachinesData && Array.isArray(global.SlotMachinesData.PREDICTOR_DEFAULTS))
      ? global.SlotMachinesData.PREDICTOR_DEFAULTS
      : [];
    const stdMap = (global.SlotMachinesData && global.SlotMachinesData.MACHINES) || {};
    const defIdSet = new Set(defPred.map(function (d) { return d && d.id; }).filter(Boolean));
    const stdNormSet = new Set();
    defPred.forEach(function (d) { if (d && d.name) stdNormSet.add(norm(d.name)); });
    Object.values(stdMap).forEach(function (m) { if (m && m.name) stdNormSet.add(norm(m.name)); });
    return { defPred: defPred, stdMap: stdMap, defIdSet: defIdSet, stdNormSet: stdNormSet };
  }

  function validateRecordForMachine(r, m) {
    if (ctx && typeof ctx.validateRecordValues === 'function') {
      return ctx.validateRecordValues(r.unit, r.games, r.big, r.reg, r.diff, m);
    }
    const g = Number(r.games) || 0;
    const b = Number(r.big) || 0;
    const rg = Number(r.reg) || 0;
    const hasD = (r.diff !== null && r.diff !== undefined && r.diff !== '');
    const d = hasD ? Number(r.diff) : null;
    if (g <= 0 || g > 15000) return '総回転数が範囲外です';
    if (hasD && (!isFinite(d) || d < -25000 || d > 25000 || d < -3 * g)) return '差枚数が範囲外です';
    if (m && m.ruleType === 'comb') {
      if (b > 200 || rg > 200 || (b + rg) > 300 || (b + rg) > g) return 'Aタイプのボーナス回数上限を超えています';
      if (g >= 200 && (b + rg) > g / 15) return 'Aタイプ合算確率が異常値です';
      if (hasD && d > b * 350 + rg * 150 + 1000) return '差枚数がAタイプ獲得上限を超えています';
    } else if (m && m.ruleType === 'diff') {
      if (b > 300 || rg > 500 || b > g || rg > g) return 'AT機の当たり回数上限を超えています';
      if (/カバネリ/.test(m.name || '') && rg > b) return 'ST初当りがボーナス初当りを超えています';
      if (g >= 200 && b > g / 15) return 'AT初当り確率が異常値です';
    }
    return null;
  }

  // =========================================================================
  // Shared Styles
  // =========================================================================
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + STORE_MODAL_ID + ', #' + MACH_MODAL_ID + ', #' + TAG_MODAL_ID + ' { z-index: 145; }',
      '#' + STORE_MODAL_ID + ' .modal, #' + MACH_MODAL_ID + ' .modal { max-width: 520px; }',
      '#' + TAG_MODAL_ID + ' .modal { max-width: 460px; }',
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
      '.df-warn-box.show { display: block; }',
      '.df-info-box { display: none; background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.4); color: #bae6fd; border-radius: 8px; padding: 8px 10px; margin: 8px 0; font-size: 11px; line-height: 1.45; }',
      '.df-info-box.show { display: block; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  // =========================================================================
  // 1. Store Rename & Merge Modal (Phase 1)
  // =========================================================================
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
          isArchived: false,
          logCount: 0,
          bankEntry: null,
          estTabCount: 0,
          supTabCount: 0,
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
          if (s.archived) entry.isArchived = true;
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

    if (domains.sup) {
      domains.sup.sessions.forEach(function (s) {
        if (!s || !s.store) return;
        const entry = ensure(s.store);
        if (entry) entry.supTabCount++;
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
    if (entry.predStoreIds.length > 0) parts.push((entry.isArchived ? '予測(非表示):' : '予測:') + entry.predRecCount + '件');
    if (entry.logCount > 0) parts.push('収支:' + entry.logCount + '件');
    if (entry.bankEntry) parts.push('台帳:' + (Number(entry.bankEntry.balance) || 0).toLocaleString() + '枚');
    if (entry.estTabCount > 0) parts.push('判別:' + entry.estTabCount + 'タブ');
    if (entry.supTabCount > 0) parts.push('支援:' + entry.supTabCount + 'タブ');
    return entry.name + (parts.length > 0 ? ' [' + parts.join(' / ') + ']' : '');
  }

  function ensureStoreModal() {
    ensureStyle();
    if (document.getElementById(STORE_MODAL_ID)) return;

    const div = document.createElement('div');
    div.id = STORE_MODAL_ID;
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
      '      <label class="df-chk-row" id="dfRenRowPred"><input type="checkbox" id="dfRenChkPred"><div><strong>狙い台予測</strong><span class="df-chk-sub" id="dfRenSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfRenRowLog"><input type="checkbox" id="dfRenChkLog"><div><strong>収支ログ＆貯メダル台帳</strong><span class="df-chk-sub" id="dfRenSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfRenRowEst"><input type="checkbox" id="dfRenChkEst"><div><strong>空き台判別 保持タブ</strong><span class="df-chk-sub" id="dfRenSubEst">-</span></div></label>',
      '      <label class="df-chk-row" id="dfRenRowSup"><input type="checkbox" id="dfRenChkSup"><div><strong>実戦支援 稼働タブ</strong><span class="df-chk-sub" id="dfRenSubSup">-</span></div></label>',
      '    </div>',
      '    <div id="dfRenWarnBox" class="df-warn-box"></div>',
      '    <div id="dfRenErrBox" class="df-err-box" role="alert"></div>',
      '    <div id="dfRenSwitchMergeWrap" style="display:none;margin-bottom:8px;">',
      '      <button type="button" class="small primary" style="width:100%;" id="dfRenSwitchMergeBtn">「重複店舗を統合」タブで既存店舗へ統合する →</button>',
      '    </div>',
      '    <div class="df-note-amber">',
      '      ※実行直前に、変更対象となるツール（狙い台予測／収支ログ）の直前データを自動でUndo退避します。貯メダル台帳は残高を再計算せずキー名のみ安全に付け替えます。',
      '    </div>',
      '    <div class="btn-row" style="margin-top:0;">',
      '      <button type="button" id="dfRenCancelBtn">キャンセル</button>',
      '      <button type="button" class="primary" id="dfRenExecBtn" disabled>この条件で店舗名を変更</button>',
      '    </div>',
      '  </div>',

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
      '      <label class="df-chk-row" id="dfMrgRowPred"><input type="checkbox" id="dfMrgChkPred"><div><strong>狙い台予測</strong><span class="df-chk-sub" id="dfMrgSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfMrgRowLog"><input type="checkbox" id="dfMrgChkLog"><div><strong>収支ログ＆貯メダル台帳</strong><span class="df-chk-sub" id="dfMrgSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfMrgRowEst"><input type="checkbox" id="dfMrgChkEst"><div><strong>空き台判別 保持タブ</strong><span class="df-chk-sub" id="dfMrgSubEst">-</span></div></label>',
      '      <label class="df-chk-row" id="dfMrgRowSup"><input type="checkbox" id="dfMrgChkSup"><div><strong>実戦支援 稼働タブ</strong><span class="df-chk-sub" id="dfMrgSubSup">-</span></div></label>',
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
    document.getElementById('dfTabRename').addEventListener('click', function () { switchStoreTab('rename'); });
    document.getElementById('dfTabMerge').addEventListener('click', function () { switchStoreTab('merge'); });

    document.getElementById('dfRenSrcSelect').addEventListener('change', onRenameSourceChanged);
    document.getElementById('dfRenNewInput').addEventListener('input', updateRenamePreview);
    document.getElementById('dfRenNewInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!document.getElementById('dfRenExecBtn').disabled) executeRename();
      }
    });
    ['dfRenChkPred', 'dfRenChkLog', 'dfRenChkEst', 'dfRenChkSup'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateRenamePreview);
    });
    document.getElementById('dfRenExecBtn').addEventListener('click', executeRename);
    document.getElementById('dfRenSwitchMergeBtn').addEventListener('click', jumpToMergeFromCollision);

    document.getElementById('dfMrgSrcSelect').addEventListener('change', onMergeSelectChanged);
    document.getElementById('dfMrgDstSelect').addEventListener('change', onMergeSelectChanged);
    ['dfMrgChkPred', 'dfMrgChkLog', 'dfMrgChkEst', 'dfMrgChkSup'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateMergePreview);
    });
    div.querySelectorAll('input[name="dfMrgPredPolicy"], input[name="dfMrgBankPolicy"]').forEach(function (r) {
      r.addEventListener('change', updateMergePreview);
    });
    document.getElementById('dfMrgExecBtn').addEventListener('click', executeMerge);
  }

  function closeStoreFixModal() {
    const el = document.getElementById(STORE_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function switchStoreTab(tab) {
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
    ensureStoreModal();
    const o = opts || {};
    populateStoreSelects(o.initialStoreName || '', o.initialStoreId || '');
    switchStoreTab(o.initialTab === 'merge' ? 'merge' : 'rename');
    document.getElementById(STORE_MODAL_ID).classList.add('open');
  }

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
      estTargetNames: [],
      supTabCount: 0,
      supTargetNames: []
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

    if (domains.sup) {
      const exactSup = domains.sup.sessions.filter(function (s) { return s && s.store === srcName; });
      const normSup = domains.sup.sessions.filter(function (s) { return s && s.store && norm(s.store) === srcNorm; });
      if (exactSup.length > 0) {
        out.supTargetNames = [srcName];
        out.supTabCount = exactSup.length;
      } else if (normSup.length > 0) {
        const uniqSup = Array.from(new Set(normSup.map(function (s) { return s.store; })));
        if (uniqSup.length === 1) {
          out.supTargetNames = uniqSup;
          out.supTabCount = normSup.length;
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
      chk.checked = avail;
      sub.textContent = subText;
    };

    if (!tgt) {
      setChk('dfRenRowPred', 'dfRenChkPred', 'dfRenSubPred', false, '対象データなし');
      setChk('dfRenRowLog', 'dfRenChkLog', 'dfRenSubLog', false, '対象データなし');
      setChk('dfRenRowEst', 'dfRenChkEst', 'dfRenSubEst', false, '対象データなし');
      setChk('dfRenRowSup', 'dfRenChkSup', 'dfRenSubSup', false, '対象データなし');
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

      const supAvail = tgt.supTabCount > 0;
      setChk('dfRenRowSup', 'dfRenChkSup', 'dfRenSubSup', supAvail,
        supAvail ? ('稼働中タブ ' + tgt.supTabCount + '件の連携店舗名を更新') : '連携中タブなし');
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
    const doSup = document.getElementById('dfRenChkSup').checked && !document.getElementById('dfRenChkSup').disabled;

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
    if (!doPred && !doLog && !doEst && !doSup) {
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
        collisions.push('収支ログの既存店舗「' + logHit.store + '」');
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
    switchStoreTab('merge');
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
    const doSup = document.getElementById('dfRenChkSup').checked && !document.getElementById('dfRenChkSup').disabled;

    const domains = readAllDomains();
    const tgt = resolveRenameTargets(domains, entry.name);
    const summaryLines = [];
    if (doPred && domains.pred && tgt.predStoreIds.length > 0) {
      summaryLines.push('・狙い台予測: 店舗名変更（データ ' + tgt.predRecCount + '件・設定維持）');
    }
    if (doLog && domains.log && (tgt.logExactCount > 0 || tgt.bankTargetKeys.length > 0)) {
      summaryLines.push('・収支ログ: ログ ' + tgt.logExactCount + '件' + (tgt.bankTargetKeys.length > 0 ? ' ＋ 貯メダル台帳(残高維持)' : ''));
    }
    if (doEst && domains.est && tgt.estTabCount > 0) {
      summaryLines.push('・空き台判別: 保持中タブ ' + tgt.estTabCount + '件');
    }
    if (doSup && domains.sup && tgt.supTabCount > 0) {
      summaryLines.push('・実戦支援: 稼働中タブ ' + tgt.supTabCount + '件');
    }

    if (!confirm('店舗名を「' + entry.name + '」→「' + newName + '」へ変更しますか？\n' + summaryLines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedEst = false, touchedSup = false;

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
      if (Array.isArray(domains.log.bankHistory)) {
        const histNames = new Set(tgt.logTargetNames.concat(tgt.bankTargetKeys, [entry.name]));
        domains.log.bankHistory.forEach(function (h) {
          if (h && histNames.has(h.store)) h.store = newName;
        });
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

    if (doSup && domains.sup && tgt.supTabCount > 0) {
      const supNameSet = new Set(tgt.supTargetNames);
      domains.sup.sessions.forEach(function (s) {
        if (s && supNameSet.has(s.store)) s.store = newName;
      });
      try { localStorage.setItem(domains.keys.sup, JSON.stringify(domains.sup)); touchedSup = true; } catch (e) {}
    }

    closeStoreFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        domain: 'store',
        type: 'rename',
        oldName: entry.name,
        newName: newName,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedEst: touchedEst,
        touchedSup: touchedSup
      });
    }
    toast('店舗名を「' + newName + '」へ変更しました');
  }

  function analyzeMergePlan(domains, srcName, dstName) {
    const predPolicyEl = document.querySelector('#' + STORE_MODAL_ID + ' input[name="dfMrgPredPolicy"]:checked');
    const predPolicy = predPolicyEl ? predPolicyEl.value : 'skip';
    const bankPolicyEl = document.querySelector('#' + STORE_MODAL_ID + ' input[name="dfMrgBankPolicy"]:checked');
    const bankPolicy = bankPolicyEl ? bankPolicyEl.value : 'sum';

    const plan = {
      srcName: srcName,
      dstName: dstName,
      predPolicy: predPolicy,
      bankPolicy: bankPolicy,
      predAvail: false,
      predMode: 'none',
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
      estCount: 0,
      supAvail: false,
      supCount: 0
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

    if (domains.sup) {
      plan.supCount = domains.sup.sessions.filter(function (s) { return s && s.store === srcName; }).length;
      plan.supAvail = plan.supCount > 0;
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
      chk.checked = avail;
      sub.textContent = txt;
    };

    if (!srcE || !dstE || srcE.name === dstE.name) {
      setChk('dfMrgRowPred', 'dfMrgChkPred', 'dfMrgSubPred', false, '-');
      setChk('dfMrgRowLog', 'dfMrgChkLog', 'dfMrgSubLog', false, '-');
      setChk('dfMrgRowEst', 'dfMrgChkEst', 'dfMrgSubEst', false, '-');
      setChk('dfMrgRowSup', 'dfMrgChkSup', 'dfMrgSubSup', false, '-');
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

      setChk('dfMrgRowSup', 'dfMrgChkSup', 'dfMrgSubSup', p.supAvail,
        p.supAvail ? ('稼働中タブ ' + p.supCount + '件の連携店舗を統一') : '統合元の連携タブなし');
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
    const doSup = document.getElementById('dfMrgChkSup').checked && !document.getElementById('dfMrgChkSup').disabled;

    if (!doPred && !doLog && !doEst && !doSup) {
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
    const doSup = document.getElementById('dfMrgChkSup').checked && !document.getElementById('dfMrgChkSup').disabled;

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
      lines.push('・収支ログ: ログ ' + p.logCount + '件統合' + bTxt);
    }
    if (doEst && p.estAvail) {
      lines.push('・空き台判別: 保持タブ ' + p.estCount + '件の店舗名統一');
    }
    if (doSup && p.supAvail) {
      lines.push('・実戦支援: 稼働タブ ' + p.supCount + '件の店舗名統一');
    }

    if (!confirm('「' + srcE.name + '」を「' + dstE.name + '」へ統合しますか？\n' + lines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedEst = false, touchedSup = false;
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

        p.predSrcIds.forEach(function (sid) {
          if (domains.pred.specialRules && domains.pred.specialRules[sid]) {
            if (!domains.pred.specialRules[dstId]) {
              domains.pred.specialRules[dstId] = domains.pred.specialRules[sid];
            }
            delete domains.pred.specialRules[sid];
          }
          if (domains.pred.storeStartDateByStoreId && domains.pred.storeStartDateByStoreId[sid]) {
            if (!domains.pred.storeStartDateByStoreId[dstId]) {
              domains.pred.storeStartDateByStoreId[dstId] = domains.pred.storeStartDateByStoreId[sid];
            }
            delete domains.pred.storeStartDateByStoreId[sid];
          }
          ['islands', 'bulkFormatByKey', 'bulkCustomColsByKey', 'manualOrderByKey', 'relocationDateByKey', 'eventTagByStoreDate'].forEach(function (prop) {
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

        const hadActiveSrc = domains.pred.stores.some(function (s) { return s && srcIdSet.has(s.id) && !s.archived; });
        domains.pred.stores = domains.pred.stores.filter(function (s) { return s && !srcIdSet.has(s.id); });
        const dstStoreObj = domains.pred.stores.find(function (s) { return s && s.id === dstId; });
        if (dstStoreObj && dstStoreObj.archived && hadActiveSrc) {
          delete dstStoreObj.archived;
        }
        if (domains.pred.stores.length > 0 && !domains.pred.stores.some(function (s) { return s && !s.archived; })) {
          delete (dstStoreObj || domains.pred.stores[0]).archived;
        }
        if (srcIdSet.has(domains.pred.lastStoreId)) {
          const fallbackAct = domains.pred.stores.find(function (s) { return s && !s.archived; });
          domains.pred.lastStoreId = (dstStoreObj && !dstStoreObj.archived) ? dstId : (fallbackAct ? fallbackAct.id : dstId);
        }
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
      if (Array.isArray(domains.log.bankHistory)) {
        domains.log.bankHistory.forEach(function (h) {
          if (h && h.store === srcE.name) h.store = dstE.name;
        });
      }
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

    if (doSup && domains.sup && p.supAvail) {
      domains.sup.sessions.forEach(function (s) {
        if (s && s.store === srcE.name) s.store = dstE.name;
      });
      try { localStorage.setItem(domains.keys.sup, JSON.stringify(domains.sup)); touchedSup = true; } catch (e) {}
    }

    closeStoreFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        domain: 'store',
        type: 'merge',
        srcName: srcE.name,
        dstName: dstE.name,
        dstPredStoreId: resolvedDstPredId,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedEst: touchedEst,
        touchedSup: touchedSup
      });
    }
    toast('「' + srcE.name + '」を「' + dstE.name + '」へ統合しました');
  }

  // =========================================================================
  // 2. Machine Name Fix & Merge Modal (Phase 2)
  // =========================================================================
  function collectMachineCatalog(domains, includeAllStdForDst) {
    const stdMeta = getStdMachineMeta();
    const favNormSet = new Set((domains.fav || []).map(function (x) { return norm(x); }).filter(Boolean));
    const map = new Map();

    const ensure = function (rawName) {
      const name = String(rawName || '').trim();
      if (!name || FORBIDDEN_KEYS.has(name)) return null;
      if (!map.has(name)) {
        const n = norm(name);
        map.set(name, {
          name: name,
          norm: n,
          isStd: stdMeta.stdNormSet.has(n),
          predManualIds: [],
          predStdIds: [],
          predRecCount: 0,
          customKeys: [],
          logCount: 0,
          isFav: favNormSet.has(n),
          order: map.size
        });
      }
      return map.get(name);
    };

    if (domains.pred && Array.isArray(domains.pred.machines)) {
      const recCntByMid = {};
      domains.pred.records.forEach(function (r) {
        if (r && r.machineId) recCntByMid[r.machineId] = (recCntByMid[r.machineId] || 0) + 1;
      });
      domains.pred.machines.forEach(function (m) {
        if (!m || !m.name) return;
        const isManual = !stdMeta.defIdSet.has(m.id);
        if (!includeAllStdForDst && !isManual) return; // Source catalog only adds standard machines if logs exist
        const entry = ensure(m.name);
        if (!entry) return;
        if (isManual) {
          if (!entry.predManualIds.includes(m.id)) {
            entry.predManualIds.push(m.id);
            entry.predRecCount += (recCntByMid[m.id] || 0);
          }
        } else {
          if (!entry.predStdIds.includes(m.id)) {
            entry.predStdIds.push(m.id);
            entry.predRecCount += (recCntByMid[m.id] || 0);
          }
        }
      });
    }

    if (domains.custom) {
      Object.keys(domains.custom).forEach(function (k) {
        const cm = domains.custom[k];
        if (!cm || !cm.name) return;
        const entry = ensure(cm.name);
        if (entry && !entry.customKeys.includes(k)) entry.customKeys.push(k);
      });
    }

    if (domains.log) {
      domains.log.logs.forEach(function (l) {
        if (!l || !l.machine) return;
        const entry = ensure(l.machine);
        if (entry) entry.logCount++;
      });
    }

    if (includeAllStdForDst) {
      stdMeta.defPred.forEach(function (d) {
        if (!d || d.archived || !d.name) return;
        ensure(d.name);
      });
    }

    return Array.from(map.values()).sort(function (a, b) {
      const aCustom = (a.predManualIds.length > 0 || a.customKeys.length > 0) ? 1 : 0;
      const bCustom = (b.predManualIds.length > 0 || b.customKeys.length > 0) ? 1 : 0;
      if (!includeAllStdForDst && aCustom !== bCustom) return bCustom - aCustom;
      if (a.logCount > 0 !== b.logCount > 0) return (b.logCount > 0 ? 1 : 0) - (a.logCount > 0 ? 1 : 0);
      return a.order - b.order;
    });
  }

  function formatMachOptionLabel(entry) {
    const parts = [];
    if (entry.predManualIds.length > 0) parts.push('予測手動:' + entry.predRecCount + '件');
    else if (entry.isStd) parts.push('標準');
    if (entry.customKeys.length > 0) parts.push('判別カスタム');
    if (entry.logCount > 0) parts.push('収支:' + entry.logCount + '件');
    if (entry.isFav) parts.push('★');
    return entry.name + (parts.length > 0 ? ' [' + parts.join(' / ') + ']' : '');
  }

  function ensureMachineModal() {
    ensureStyle();
    if (document.getElementById(MACH_MODAL_ID)) return;

    const div = document.createElement('div');
    div.id = MACH_MODAL_ID;
    div.className = 'modal-backdrop';
    div.innerHTML = [
      '<div class="modal">',
      '  <h2>',
      '    <span>機種名の修正・統合（全ツール同期）</span>',
      '    <button type="button" class="small" id="dfmCloseBtn">閉じる</button>',
      '  </h2>',
      '  <div class="df-tabs">',
      '    <button type="button" class="df-tab-btn active" id="dfmTabRename">機種名を変更（誤記修正）</button>',
      '    <button type="button" class="df-tab-btn" id="dfmTabMerge">重複機種を統合（表記統一）</button>',
      '  </div>',

      '  <!-- Tab 1: 機種名変更 -->',
      '  <div id="dfmPanelRename" class="df-panel active">',
      '    <div class="alert info" style="margin-bottom:8px;">',
      '      手動追加した新台・カスタム機種・実戦ログの機種名を修正できます。※標準40機種のマスター名称はスペック整合保護のため変更対象外です。',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>変更する機種</label>',
      '      <select id="dfmRenSrcSelect"></select>',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>新しい機種名（1〜40文字）</label>',
      '      <input type="text" id="dfmRenNewInput" maxlength="40" placeholder="正しい機種名を入力">',
      '    </div>',
      '    <div class="df-scope-box">',
      '      <div class="df-scope-title">同時更新する範囲（検出時は初期ON）</div>',
      '      <label class="df-chk-row" id="dfmRenRowPred"><input type="checkbox" id="dfmRenChkPred"><div><strong>狙い台予測・手動追加機種</strong><span class="df-chk-sub" id="dfmRenSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfmRenRowCust"><input type="checkbox" id="dfmRenChkCust"><div><strong>空き台判別・カスタム機種</strong><span class="df-chk-sub" id="dfmRenSubCust">-</span></div></label>',
      '      <label class="df-chk-row" id="dfmRenRowLog"><input type="checkbox" id="dfmRenChkLog"><div><strong>収支ログ</strong><span class="df-chk-sub" id="dfmRenSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfmRenRowFav"><input type="checkbox" id="dfmRenChkFav"><div><strong>共通 ★お気に入り機種</strong><span class="df-chk-sub" id="dfmRenSubFav">-</span></div></label>',
      '    </div>',
      '    <div id="dfmRenInfoBox" class="df-info-box"></div>',
      '    <div id="dfmRenErrBox" class="df-err-box" role="alert"></div>',
      '    <div id="dfmRenSwitchMergeWrap" style="display:none;margin-bottom:8px;">',
      '      <button type="button" class="small primary" style="width:100%;" id="dfmRenSwitchMergeBtn">「重複機種を統合」タブで既存機種へ統合する →</button>',
      '    </div>',
      '    <div class="df-note-amber">',
      '      ※実行前に変更対象ツール（狙い台予測／収支ログ）の直前データを自動でUndo退避します。',
      '    </div>',
      '    <div class="btn-row" style="margin-top:0;">',
      '      <button type="button" id="dfmRenCancelBtn">キャンセル</button>',
      '      <button type="button" class="primary" id="dfmRenExecBtn" disabled>この条件で機種名を変更</button>',
      '    </div>',
      '  </div>',

      '  <!-- Tab 2: 機種統合 -->',
      '  <div id="dfmPanelMerge" class="df-panel">',
      '    <div class="alert info" style="margin-bottom:8px;">',
      '      表記ゆれ（例：マイジャグ6 → マイジャグラーⅥ）や手動追加した新台を既存・標準機種へ統合します。',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>統合元（データを移す側）</label>',
      '      <select id="dfmMrgSrcSelect"></select>',
      '    </div>',
      '    <div class="field" style="margin-bottom:8px;">',
      '      <label>統合先（統一後の機種名・標準40機種も選択可）</label>',
      '      <select id="dfmMrgDstSelect"></select>',
      '    </div>',
      '    <div class="df-scope-box">',
      '      <div class="df-scope-title">統合を実行する範囲（検出時は初期ON）</div>',
      '      <label class="df-chk-row" id="dfmMrgRowPred"><input type="checkbox" id="dfmMrgChkPred"><div><strong>狙い台予測・手動追加機種</strong><span class="df-chk-sub" id="dfmMrgSubPred">-</span></div></label>',
      '      <label class="df-chk-row" id="dfmMrgRowLog"><input type="checkbox" id="dfmMrgChkLog"><div><strong>収支ログ</strong><span class="df-chk-sub" id="dfmMrgSubLog">-</span></div></label>',
      '      <label class="df-chk-row" id="dfmMrgRowFav"><input type="checkbox" id="dfmMrgChkFav"><div><strong>共通 ★お気に入り機種</strong><span class="df-chk-sub" id="dfmMrgSubFav">-</span></div></label>',
      '    </div>',
      '    <div id="dfmMrgSummaryGrid" class="df-summary-grid"></div>',
      '    <div id="dfmMrgPredConflictBox" class="df-rule-box" style="display:none;">',
      '      <div class="df-scope-title" style="color:#fbbf24;">狙い台予測：同一店舗・同一日・同一台番の重複ルール</div>',
      '      <label class="df-radio-row"><input type="radio" name="dfmMrgPredPolicy" value="skip" checked><span><strong>統合先（既存データ）を優先（重複スキップ・推奨）</strong></span></label>',
      '      <label class="df-radio-row"><input type="radio" name="dfmMrgPredPolicy" value="maxGames"><span><strong>回転数が多い方を採用（進捗優先）</strong></span></label>',
      '      <label class="df-radio-row"><input type="radio" name="dfmMrgPredPolicy" value="overwrite"><span>統合元のデータで統合先を上書きする</span></label>',
      '    </div>',
      '    <div id="dfmMrgErrBox" class="df-err-box" role="alert"></div>',
      '    <div class="df-note-amber">',
      '      ※標準40機種は予測データから誤削除されないよう保護しています（ログ側のみ統合可）。空き台判別のカスタム機種はスペック構造が異なるため自動統合しません（不要時は空き台判別の「＋機種管理」から削除してください）。',
      '    </div>',
      '    <div class="btn-row" style="margin-top:0;">',
      '      <button type="button" id="dfmMrgCancelBtn">キャンセル</button>',
      '      <button type="button" class="success" id="dfmMrgExecBtn" disabled>この条件で機種を統合</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');

    document.body.appendChild(div);
    div.addEventListener('click', function (e) { if (e.target === div) closeMachineFixModal(); });
    document.getElementById('dfmCloseBtn').addEventListener('click', closeMachineFixModal);
    document.getElementById('dfmRenCancelBtn').addEventListener('click', closeMachineFixModal);
    document.getElementById('dfmMrgCancelBtn').addEventListener('click', closeMachineFixModal);
    document.getElementById('dfmTabRename').addEventListener('click', function () { switchMachTab('rename'); });
    document.getElementById('dfmTabMerge').addEventListener('click', function () { switchMachTab('merge'); });

    document.getElementById('dfmRenSrcSelect').addEventListener('change', onMachRenameSourceChanged);
    document.getElementById('dfmRenNewInput').addEventListener('input', updateMachRenamePreview);
    document.getElementById('dfmRenNewInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!document.getElementById('dfmRenExecBtn').disabled) executeMachRename();
      }
    });
    ['dfmRenChkPred', 'dfmRenChkCust', 'dfmRenChkLog', 'dfmRenChkFav'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateMachRenamePreview);
    });
    document.getElementById('dfmRenExecBtn').addEventListener('click', executeMachRename);
    document.getElementById('dfmRenSwitchMergeBtn').addEventListener('click', jumpToMachMergeFromCollision);

    document.getElementById('dfmMrgSrcSelect').addEventListener('change', onMachMergeSelectChanged);
    document.getElementById('dfmMrgDstSelect').addEventListener('change', onMachMergeSelectChanged);
    ['dfmMrgChkPred', 'dfmMrgChkLog', 'dfmMrgChkFav'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', updateMachMergePreview);
    });
    div.querySelectorAll('input[name="dfmMrgPredPolicy"]').forEach(function (r) {
      r.addEventListener('change', updateMachMergePreview);
    });
    document.getElementById('dfmMrgExecBtn').addEventListener('click', executeMachMerge);
  }

  function closeMachineFixModal() {
    const el = document.getElementById(MACH_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function switchMachTab(tab) {
    currentMachTab = tab === 'merge' ? 'merge' : 'rename';
    document.getElementById('dfmTabRename').classList.toggle('active', currentMachTab === 'rename');
    document.getElementById('dfmTabMerge').classList.toggle('active', currentMachTab === 'merge');
    document.getElementById('dfmPanelRename').classList.toggle('active', currentMachTab === 'rename');
    document.getElementById('dfmPanelMerge').classList.toggle('active', currentMachTab === 'merge');
    if (currentMachTab === 'rename') updateMachRenamePreview();
    else updateMachMergePreview();
  }

  function openMachineFixModal(opts) {
    if (!ctx) return;
    ensureMachineModal();
    const o = opts || {};
    const domains = readAllDomains();
    machCatalog = collectMachineCatalog(domains, false);
    machDstCatalog = collectMachineCatalog(domains, true);

    const srcOpts = machCatalog.length > 0
      ? machCatalog.map(function (it, idx) { return '<option value="' + idx + '">' + esc(formatMachOptionLabel(it)) + '</option>'; }).join('')
      : '<option value="">修正可能な手動機種・ログ機種がありません</option>';
    const dstOpts = machDstCatalog.length > 0
      ? machDstCatalog.map(function (it, idx) { return '<option value="' + idx + '">' + esc(formatMachOptionLabel(it)) + '</option>'; }).join('')
      : '<option value="">統合先候補がありません</option>';

    const renSel = document.getElementById('dfmRenSrcSelect');
    const mrgSrc = document.getElementById('dfmMrgSrcSelect');
    const mrgDst = document.getElementById('dfmMrgDstSelect');
    renSel.innerHTML = srcOpts;
    mrgSrc.innerHTML = srcOpts;
    mrgDst.innerHTML = dstOpts;

    let initIdx = 0;
    if (o.initialMachineId) {
      const hitId = machCatalog.findIndex(function (it) { return it.predManualIds.includes(o.initialMachineId); });
      if (hitId >= 0) initIdx = hitId;
    } else if (o.initialMachineName) {
      const clean = String(o.initialMachineName).trim();
      let hit = machCatalog.findIndex(function (it) { return it.name === clean; });
      if (hit < 0) hit = machCatalog.findIndex(function (it) { return it.norm === norm(clean); });
      if (hit >= 0) initIdx = hit;
    }

    if (machCatalog.length > 0) {
      renSel.value = String(initIdx);
      mrgSrc.value = String(initIdx);
      const srcName = machCatalog[initIdx].name;
      const otherDst = machDstCatalog.findIndex(function (it) { return it.name !== srcName; });
      mrgDst.value = String(otherDst >= 0 ? otherDst : 0);
    }

    onMachRenameSourceChanged();
    onMachMergeSelectChanged();
    switchMachTab(o.initialTab === 'merge' ? 'merge' : 'rename');
    document.getElementById(MACH_MODAL_ID).classList.add('open');
  }

  function resolveMachRenameTargets(domains, entry) {
    const stdMeta = getStdMachineMeta();
    const out = {
      predManualIds: [],
      predRecCount: 0,
      customKeys: [],
      logCount: 0,
      hasFav: false
    };
    if (!entry) return out;

    if (domains.pred && Array.isArray(domains.pred.machines)) {
      const manualMachs = domains.pred.machines.filter(function (m) {
        return m && !stdMeta.defIdSet.has(m.id) && m.name === entry.name;
      });
      out.predManualIds = manualMachs.map(function (m) { return m.id; });
      if (out.predManualIds.length > 0) {
        const idSet = new Set(out.predManualIds);
        out.predRecCount = domains.pred.records.filter(function (r) { return r && idSet.has(r.machineId); }).length;
      }
    }

    if (domains.custom) {
      Object.keys(domains.custom).forEach(function (k) {
        const cm = domains.custom[k];
        if (cm && cm.name === entry.name) out.customKeys.push(k);
      });
    }

    if (domains.log) {
      out.logCount = domains.log.logs.filter(function (l) { return l && l.machine === entry.name; }).length;
    }

    const n = norm(entry.name);
    out.hasFav = !entry.isStd && (domains.fav || []).some(function (x) { return norm(x) === n; });
    return out;
  }

  function onMachRenameSourceChanged() {
    const idx = Number(document.getElementById('dfmRenSrcSelect').value);
    const entry = machCatalog[idx];
    const inp = document.getElementById('dfmRenNewInput');
    inp.value = entry ? entry.name : '';

    const domains = readAllDomains();
    const tgt = resolveMachRenameTargets(domains, entry);

    const setChk = function (rowId, chkId, subId, avail, txt) {
      const row = document.getElementById(rowId);
      const chk = document.getElementById(chkId);
      const sub = document.getElementById(subId);
      row.classList.toggle('disabled', !avail);
      chk.disabled = !avail;
      chk.checked = avail;
      sub.textContent = txt;
    };

    if (!entry) {
      setChk('dfmRenRowPred', 'dfmRenChkPred', 'dfmRenSubPred', false, '対象なし');
      setChk('dfmRenRowCust', 'dfmRenChkCust', 'dfmRenSubCust', false, '対象なし');
      setChk('dfmRenRowLog', 'dfmRenChkLog', 'dfmRenSubLog', false, '対象なし');
      setChk('dfmRenRowFav', 'dfmRenChkFav', 'dfmRenSubFav', false, '対象なし');
    } else {
      const predAvail = tgt.predManualIds.length > 0;
      setChk('dfmRenRowPred', 'dfmRenChkPred', 'dfmRenSubPred', predAvail,
        predAvail ? ('手動追加機種（データ ' + tgt.predRecCount + '件・島配置/基準/列順はそのまま維持）')
          : (entry.isStd ? '標準マスター機種のため改名不可（保護対象）' : '未登録（手動追加機種なし）'));

      const custAvail = tgt.customKeys.length > 0;
      setChk('dfmRenRowCust', 'dfmRenChkCust', 'dfmRenSubCust', custAvail,
        custAvail ? ('カスタム機種 ' + tgt.customKeys.length + '件の名称を更新（スペック維持）') : 'カスタム機種なし');

      const logAvail = tgt.logCount > 0;
      setChk('dfmRenRowLog', 'dfmRenChkLog', 'dfmRenSubLog', logAvail,
        logAvail ? ('実戦ログ ' + tgt.logCount + '件の機種名を一括置換') : '対象ログなし');

      setChk('dfmRenRowFav', 'dfmRenChkFav', 'dfmRenSubFav', tgt.hasFav,
        tgt.hasFav ? 'お気に入り登録を新しい機種名へ引き継ぎ' : (entry.isStd ? '標準機種のお気に入りは保護' : 'お気に入り未登録'));
    }

    updateMachRenamePreview();
  }

  function updateMachRenamePreview() {
    const errBox = document.getElementById('dfmRenErrBox');
    const infoBox = document.getElementById('dfmRenInfoBox');
    const swWrap = document.getElementById('dfmRenSwitchMergeWrap');
    const execBtn = document.getElementById('dfmRenExecBtn');
    const inp = document.getElementById('dfmRenNewInput');

    errBox.classList.remove('show'); errBox.textContent = '';
    infoBox.classList.remove('show'); infoBox.textContent = '';
    swWrap.style.display = 'none';
    inp.classList.remove('input-err');
    pendingMachCollisionDst = '';

    const idx = Number(document.getElementById('dfmRenSrcSelect').value);
    const entry = machCatalog[idx];
    if (!entry) { execBtn.disabled = true; return; }

    const doPred = document.getElementById('dfmRenChkPred').checked && !document.getElementById('dfmRenChkPred').disabled;
    const doCust = document.getElementById('dfmRenChkCust').checked && !document.getElementById('dfmRenChkCust').disabled;
    const doLog = document.getElementById('dfmRenChkLog').checked && !document.getElementById('dfmRenChkLog').disabled;
    const doFav = document.getElementById('dfmRenChkFav').checked && !document.getElementById('dfmRenChkFav').disabled;

    const newName = (inp.value || '').trim();
    if (!newName || newName === entry.name) { execBtn.disabled = true; return; }
    if (newName.length > 40) {
      errBox.textContent = '機種名は40文字以内で入力してください。';
      errBox.classList.add('show'); inp.classList.add('input-err'); execBtn.disabled = true; return;
    }
    if (FORBIDDEN_KEYS.has(newName)) {
      errBox.textContent = '「' + newName + '」は予約語のため使用できません。';
      errBox.classList.add('show'); inp.classList.add('input-err'); execBtn.disabled = true; return;
    }
    if (!doPred && !doCust && !doLog && !doFav) {
      errBox.textContent = '更新対象のツールを1つ以上チェックしてください。';
      errBox.classList.add('show'); execBtn.disabled = true; return;
    }

    const domains = readAllDomains();
    const tgt = resolveMachRenameTargets(domains, entry);
    const stdMeta = getStdMachineMeta();
    const newNorm = norm(newName);
    const collisions = [];
    let firstHitExact = '';

    if (doPred && domains.pred) {
      const excl = new Set(tgt.predManualIds);
      const hitM = domains.pred.machines.find(function (m) {
        return m && !excl.has(m.id) && norm(m.name) === newNorm;
      });
      if (hitM) {
        collisions.push('狙い台予測の既存機種「' + hitM.name + '」');
        if (!firstHitExact) firstHitExact = hitM.name;
      }
      if (!hitM && stdMeta.stdNormSet.has(newNorm)) {
        const defHit = stdMeta.defPred.find(function (d) { return d && norm(d.name) === newNorm; });
        const dName = defHit ? defHit.name : newName;
        collisions.push('標準マスター機種「' + dName + '」');
        if (!firstHitExact) firstHitExact = dName;
      }
    }

    if (doCust) {
      const stdHit = Object.values(stdMeta.stdMap).find(function (sm) { return sm && norm(sm.name) === newNorm; });
      if (stdHit) {
        collisions.push('空き台判別の標準プリセット「' + stdHit.name + '」');
        if (!firstHitExact) firstHitExact = stdHit.name;
      } else if (domains.custom) {
        const exclK = new Set(tgt.customKeys);
        const dupK = Object.keys(domains.custom).find(function (k) {
          return !exclK.has(k) && domains.custom[k] && norm(domains.custom[k].name) === newNorm;
        });
        if (dupK) {
          collisions.push('空き台判別の別カスタム機種「' + domains.custom[dupK].name + '」');
          if (!firstHitExact) firstHitExact = domains.custom[dupK].name;
        }
      }
    }

    if (collisions.length > 0) {
      errBox.textContent = '変更先の機種名「' + newName + '」は、' + collisions.join('・') + 'と重複するためリネームできません。既存機種へまとめる場合は「重複機種を統合」を使用してください。';
      errBox.classList.add('show');
      inp.classList.add('input-err');
      pendingMachCollisionDst = firstHitExact;
      if (firstHitExact) {
        document.getElementById('dfmRenSwitchMergeBtn').textContent = '「重複機種を統合」で「' + entry.name + '」→「' + firstHitExact + '」へ統合する →';
        swWrap.style.display = 'block';
      }
      execBtn.disabled = true;
      return;
    }

    if (doLog && domains.log) {
      const existingLogHit = domains.log.logs.find(function (l) {
        return l && l.machine && l.machine !== entry.name && norm(l.machine) === newNorm;
      });
      if (existingLogHit) {
        infoBox.textContent = '※収支ログでは既存の「' + existingLogHit.machine + '」と同じ表記（または同系統）へ統一されます。';
        infoBox.classList.add('show');
      }
    }

    execBtn.disabled = false;
  }

  function jumpToMachMergeFromCollision() {
    const srcIdx = Number(document.getElementById('dfmRenSrcSelect').value);
    const dstIdx = machDstCatalog.findIndex(function (it) { return it.name === pendingMachCollisionDst; });
    if (srcIdx >= 0 && dstIdx >= 0) {
      document.getElementById('dfmMrgSrcSelect').value = String(srcIdx);
      document.getElementById('dfmMrgDstSelect').value = String(dstIdx);
      onMachMergeSelectChanged();
    }
    switchMachTab('merge');
  }

  function executeMachRename() {
    updateMachRenamePreview();
    if (document.getElementById('dfmRenExecBtn').disabled) return;

    const idx = Number(document.getElementById('dfmRenSrcSelect').value);
    const entry = machCatalog[idx];
    const newName = (document.getElementById('dfmRenNewInput').value || '').trim();
    if (!entry || !newName || newName === entry.name) return;

    const doPred = document.getElementById('dfmRenChkPred').checked && !document.getElementById('dfmRenChkPred').disabled;
    const doCust = document.getElementById('dfmRenChkCust').checked && !document.getElementById('dfmRenChkCust').disabled;
    const doLog = document.getElementById('dfmRenChkLog').checked && !document.getElementById('dfmRenChkLog').disabled;
    const doFav = document.getElementById('dfmRenChkFav').checked && !document.getElementById('dfmRenChkFav').disabled;

    const domains = readAllDomains();
    const tgt = resolveMachRenameTargets(domains, entry);

    const lines = [];
    if (doPred && tgt.predManualIds.length > 0) lines.push('・狙い台予測: 手動機種名を変更（データ ' + tgt.predRecCount + '件維持）');
    if (doCust && tgt.customKeys.length > 0) lines.push('・空き台判別: カスタム機種 ' + tgt.customKeys.length + '件の名称変更');
    if (doLog && tgt.logCount > 0) lines.push('・収支ログ: ログ ' + tgt.logCount + '件の機種名変更');
    if (doFav && tgt.hasFav) lines.push('・共通★お気に入り: 登録名称を更新');

    if (!confirm('機種名を「' + entry.name + '」→「' + newName + '」へ変更しますか？\n' + lines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedCust = false, touchedFav = false;

    if (doPred && domains.pred && tgt.predManualIds.length > 0) {
      savePredUndo(domains.keys, domains.pred, '機種名変更(' + entry.name + '→' + newName + ')');
      const idSet = new Set(tgt.predManualIds);
      domains.pred.machines.forEach(function (m) {
        if (m && idSet.has(m.id)) m.name = newName;
      });
      if (!domains.pred.backupMeta) domains.pred.backupMeta = { lastExportAt: null, changes: 0 };
      domains.pred.backupMeta.changes = (Number(domains.pred.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.pred, JSON.stringify(domains.pred)); touchedPred = true; } catch (e) { alert('予測データの保存に失敗: ' + e.message); return; }
    }

    if (doCust && domains.custom && tgt.customKeys.length > 0) {
      tgt.customKeys.forEach(function (k) {
        if (domains.custom[k]) domains.custom[k].name = newName;
      });
      try { localStorage.setItem(domains.keys.custom, JSON.stringify(domains.custom)); touchedCust = true; } catch (e) { alert('カスタム機種の保存に失敗: ' + e.message); return; }
    }

    if (doLog && domains.log && tgt.logCount > 0) {
      saveLogUndo(domains.keys, domains.log, '機種名変更(' + entry.name + '→' + newName + ')');
      domains.log.logs.forEach(function (l) {
        if (l && l.machine === entry.name) l.machine = newName;
      });
      if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
      domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.log, JSON.stringify(domains.log)); touchedLog = true; } catch (e) { alert('収支データの保存に失敗: ' + e.message); return; }
    }

    if (doFav && tgt.hasFav) {
      const oldN = norm(entry.name);
      const newN = norm(newName);
      const nextFav = Array.from(new Set(domains.fav.map(function (x) { return norm(x) === oldN ? newN : norm(x); }).filter(Boolean)));
      try { localStorage.setItem(domains.keys.fav, JSON.stringify(nextFav)); touchedFav = true; } catch (e) {}
    }

    closeMachineFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        domain: 'machine',
        type: 'rename',
        oldName: entry.name,
        newName: newName,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedCust: touchedCust,
        touchedFav: touchedFav
      });
    }
    toast('機種名を「' + newName + '」へ変更しました');
  }

  // Machine Merge analysis & execution
  function analyzeMachMergePlan(domains, srcEntry, dstEntry) {
    const stdMeta = getStdMachineMeta();
    const predPolicyEl = document.querySelector('#' + MACH_MODAL_ID + ' input[name="dfmMrgPredPolicy"]:checked');
    const predPolicy = predPolicyEl ? predPolicyEl.value : 'skip';

    const plan = {
      srcName: srcEntry.name,
      dstName: dstEntry.name,
      predPolicy: predPolicy,
      predAvail: false,
      predSrcIds: [],
      predDstObj: null,
      predDstWillRestoreDef: null,
      predTotal: 0,
      predNew: 0,
      predDup: 0,
      predUpdate: 0,
      predSkip: 0,
      predInvalidCount: 0,
      predInvalidSample: '',
      logAvail: false,
      logCount: 0,
      favAvail: false
    };

    if (domains.pred && Array.isArray(domains.pred.machines)) {
      const manualSrcs = domains.pred.machines.filter(function (m) {
        return m && !stdMeta.defIdSet.has(m.id) && m.name === srcEntry.name;
      });
      if (manualSrcs.length > 0) {
        let dstObj = domains.pred.machines.find(function (m) {
          return m && m.name === dstEntry.name && !manualSrcs.some(function (s) { return s.id === m.id; });
        }) || null;
        if (!dstObj) {
          const defHit = stdMeta.defPred.find(function (d) { return d && d.name === dstEntry.name; });
          if (defHit) {
            dstObj = Object.assign({}, defHit);
            plan.predDstWillRestoreDef = dstObj;
          }
        }
        if (dstObj) {
          plan.predAvail = true;
          plan.predSrcIds = manualSrcs.map(function (m) { return m.id; });
          plan.predDstObj = dstObj;
          const srcIdSet = new Set(plan.predSrcIds);
          const srcRecs = domains.pred.records.filter(function (r) { return r && srcIdSet.has(r.machineId); });
          plan.predTotal = srcRecs.length;

          const dstMap = new Map();
          domains.pred.records.forEach(function (r) {
            if (r && r.machineId === dstObj.id) {
              dstMap.set(r.storeId + '__' + r.date + '__' + r.unit, r);
            }
          });

          srcRecs.forEach(function (r) {
            const vErr = validateRecordForMachine(r, dstObj);
            if (vErr) {
              plan.predInvalidCount++;
              if (!plan.predInvalidSample) plan.predInvalidSample = r.date + ' #' + r.unit + ': ' + vErr;
              return;
            }
            const ex = dstMap.get(r.storeId + '__' + r.date + '__' + r.unit);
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
        }
      }
    }

    if (domains.log) {
      plan.logCount = domains.log.logs.filter(function (l) { return l && l.machine === srcEntry.name; }).length;
      plan.logAvail = plan.logCount > 0;
    }

    const srcN = norm(srcEntry.name);
    plan.favAvail = !srcEntry.isStd && (domains.fav || []).some(function (x) { return norm(x) === srcN; });

    return plan;
  }

  function onMachMergeSelectChanged() {
    const srcIdx = Number(document.getElementById('dfmMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfmMrgDstSelect').value);
    const srcE = machCatalog[srcIdx];
    const dstE = machDstCatalog[dstIdx];
    const domains = readAllDomains();

    const setChk = function (rowId, chkId, subId, avail, txt) {
      const row = document.getElementById(rowId);
      const chk = document.getElementById(chkId);
      const sub = document.getElementById(subId);
      row.classList.toggle('disabled', !avail);
      chk.disabled = !avail;
      chk.checked = avail;
      sub.textContent = txt;
    };

    if (!srcE || !dstE || srcE.name === dstE.name) {
      setChk('dfmMrgRowPred', 'dfmMrgChkPred', 'dfmMrgSubPred', false, '-');
      setChk('dfmMrgRowLog', 'dfmMrgChkLog', 'dfmMrgSubLog', false, '-');
      setChk('dfmMrgRowFav', 'dfmMrgChkFav', 'dfmMrgSubFav', false, '-');
    } else {
      const p = analyzeMachMergePlan(domains, srcE, dstE);
      const predTxt = p.predAvail
        ? ('手動機種データ ' + p.predTotal + '件を統合先へ移管（重複 ' + p.predDup + '件）' + (p.predDstWillRestoreDef ? ' ※標準機種を再表示' : ''))
        : (srcE.isStd ? '標準マスター機種のため予測側からは削除しません（保護対象）' : '予測側に移管対象の手動機種または統合先なし');
      setChk('dfmMrgRowPred', 'dfmMrgChkPred', 'dfmMrgSubPred', p.predAvail, predTxt);

      setChk('dfmMrgRowLog', 'dfmMrgChkLog', 'dfmMrgSubLog', p.logAvail,
        p.logAvail ? ('実戦ログ ' + p.logCount + '件を「' + dstE.name + '」へ付け替え') : '統合元に実戦ログなし');

      setChk('dfmMrgRowFav', 'dfmMrgChkFav', 'dfmMrgSubFav', p.favAvail,
        p.favAvail ? 'お気に入り登録を統合先へ引き継ぎ' : '対象なし');
    }

    updateMachMergePreview();
  }

  function updateMachMergePreview() {
    const errBox = document.getElementById('dfmMrgErrBox');
    const gridEl = document.getElementById('dfmMrgSummaryGrid');
    const predConfBox = document.getElementById('dfmMrgPredConflictBox');
    const execBtn = document.getElementById('dfmMrgExecBtn');

    errBox.classList.remove('show'); errBox.textContent = '';
    predConfBox.style.display = 'none';

    const srcIdx = Number(document.getElementById('dfmMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfmMrgDstSelect').value);
    const srcE = machCatalog[srcIdx];
    const dstE = machDstCatalog[dstIdx];

    if (!srcE || !dstE) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合元・統合先の機種を選択してください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }
    if (srcE.name === dstE.name) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合元と統合先には異なる機種を選択してください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const doPred = document.getElementById('dfmMrgChkPred').checked && !document.getElementById('dfmMrgChkPred').disabled;
    const doLog = document.getElementById('dfmMrgChkLog').checked && !document.getElementById('dfmMrgChkLog').disabled;
    const doFav = document.getElementById('dfmMrgChkFav').checked && !document.getElementById('dfmMrgChkFav').disabled;

    if (!doPred && !doLog && !doFav) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合対象のツールを1つ以上チェックしてください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const domains = readAllDomains();
    const p = analyzeMachMergePlan(domains, srcE, dstE);

    if (doPred && p.predInvalidCount > 0) {
      gridEl.innerHTML = '';
      errBox.textContent = '統合先機種「' + dstE.name + '」の数値ルール（Aタイプ／AT機）と矛盾するデータが ' + p.predInvalidCount + '件あるため予測側の統合はできません（例: ' + p.predInvalidSample + '）。予測側のチェックを外すかデータを見直してください。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    if (doPred && p.predDup > 0) predConfBox.style.display = 'block';

    const predTxt = !doPred ? '対象外' : ('+' + p.predNew + ' / 更新' + p.predUpdate + (p.predSkip > 0 ? ' / 保護' + p.predSkip : ''));
    const logTxt = !doLog ? '対象外' : (p.logCount + '件');
    const favTxt = doFav ? '引き継ぎ' : '変更なし';

    gridEl.innerHTML = [
      '<div class="df-sum-card"><div class="df-sum-lbl">狙い台予測</div><div class="df-sum-val ' + (doPred ? 'pos' : '') + '">' + esc(predTxt) + '</div></div>',
      '<div class="df-sum-card"><div class="df-sum-lbl">実戦ログ</div><div class="df-sum-val ' + (doLog ? 'pos' : '') + '">' + esc(logTxt) + '</div></div>',
      '<div class="df-sum-card"><div class="df-sum-lbl">★お気に入り</div><div class="df-sum-val">' + esc(favTxt) + '</div></div>'
    ].join('');

    execBtn.disabled = false;
  }

  function executeMachMerge() {
    updateMachMergePreview();
    if (document.getElementById('dfmMrgExecBtn').disabled) return;

    const srcIdx = Number(document.getElementById('dfmMrgSrcSelect').value);
    const dstIdx = Number(document.getElementById('dfmMrgDstSelect').value);
    const srcE = machCatalog[srcIdx];
    const dstE = machDstCatalog[dstIdx];
    if (!srcE || !dstE || srcE.name === dstE.name) return;

    const doPred = document.getElementById('dfmMrgChkPred').checked && !document.getElementById('dfmMrgChkPred').disabled;
    const doLog = document.getElementById('dfmMrgChkLog').checked && !document.getElementById('dfmMrgChkLog').disabled;
    const doFav = document.getElementById('dfmMrgChkFav').checked && !document.getElementById('dfmMrgChkFav').disabled;

    const domains = readAllDomains();
    const p = analyzeMachMergePlan(domains, srcE, dstE);

    const lines = [];
    if (doPred && p.predAvail) {
      lines.push('・狙い台予測: 新規移管 ' + p.predNew + '件 / 更新 ' + p.predUpdate + '件 / 既存保護 ' + p.predSkip + '件');
    }
    if (doLog && p.logAvail) {
      lines.push('・収支ログ: ログ ' + p.logCount + '件を「' + dstE.name + '」へ統合');
    }
    if (doFav && p.favAvail) {
      lines.push('・共通★お気に入り: 統合先へ引き継ぎ');
    }

    if (!confirm('機種「' + srcE.name + '」を「' + dstE.name + '」へ統合しますか？\n' + lines.join('\n'))) return;

    if (typeof ctx.cancelEditIfEditing === 'function') ctx.cancelEditIfEditing();

    let touchedPred = false, touchedLog = false, touchedFav = false;
    let resolvedDstPredMachId = p.predDstObj ? p.predDstObj.id : '';

    if (doPred && domains.pred && p.predAvail && p.predDstObj) {
      savePredUndo(domains.keys, domains.pred, '機種統合(' + srcE.name + '→' + dstE.name + ')');
      if (p.predDstWillRestoreDef) {
        domains.pred.machines.push(Object.assign({}, p.predDstWillRestoreDef));
        domains.pred.hiddenDefaultMachineIds = (domains.pred.hiddenDefaultMachineIds || []).filter(function (id) {
          return id !== p.predDstObj.id;
        });
      }

      const dstId = p.predDstObj.id;
      const srcIdSet = new Set(p.predSrcIds);
      const dstKeyToIdx = {};
      domains.pred.records.forEach(function (r, idx) {
        if (r && r.machineId === dstId) {
          dstKeyToIdx[r.storeId + '__' + r.date + '__' + r.unit] = idx;
        }
      });

      const replaceDstIdx = new Set();
      const movedSrc = [];
      domains.pred.records.forEach(function (r) {
        if (!r || !srcIdSet.has(r.machineId)) return;
        const k = r.storeId + '__' + r.date + '__' + r.unit;
        if (Object.prototype.hasOwnProperty.call(dstKeyToIdx, k)) {
          const ex = domains.pred.records[dstKeyToIdx[k]];
          if (p.predPolicy === 'overwrite') {
            replaceDstIdx.add(dstKeyToIdx[k]);
            movedSrc.push(Object.assign({}, r, { machineId: dstId }));
          } else if (p.predPolicy === 'maxGames' && r.games > ex.games) {
            replaceDstIdx.add(dstKeyToIdx[k]);
            const keepMemo = (r.memo && r.memo.trim()) ? r.memo : (ex.memo || '');
            movedSrc.push(Object.assign({}, r, { machineId: dstId, memo: keepMemo }));
          }
        } else {
          movedSrc.push(Object.assign({}, r, { machineId: dstId }));
        }
      });

      const nextRecords = [];
      domains.pred.records.forEach(function (r, idx) {
        if (!r || srcIdSet.has(r.machineId) || replaceDstIdx.has(idx)) return;
        nextRecords.push(r);
      });
      domains.pred.records = nextRecords.concat(movedSrc);

      p.predSrcIds.forEach(function (mid) {
        const sufSrc = '_' + mid;
        const sufDst = '_' + dstId;
        ['islands', 'bulkFormatByKey', 'bulkCustomColsByKey', 'manualOrderByKey', 'relocationDateByKey'].forEach(function (prop) {
          const obj = domains.pred[prop];
          if (!obj || typeof obj !== 'object') return;
          Object.keys(obj).forEach(function (k) {
            if (k.endsWith(sufSrc)) {
              const dstKey = k.slice(0, -sufSrc.length) + sufDst;
              if (!obj[dstKey]) obj[dstKey] = obj[k];
              delete obj[k];
            }
          });
        });
      });

      domains.pred.machines = domains.pred.machines.filter(function (m) { return m && !srcIdSet.has(m.id); });
      if (srcIdSet.has(domains.pred.lastMachineId)) domains.pred.lastMachineId = dstId;
      resolvedDstPredMachId = dstId;

      if (!domains.pred.backupMeta) domains.pred.backupMeta = { lastExportAt: null, changes: 0 };
      domains.pred.backupMeta.changes = (Number(domains.pred.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.pred, JSON.stringify(domains.pred)); touchedPred = true; } catch (e) { alert('予測データの保存に失敗: ' + e.message); return; }
    }

    if (doLog && domains.log && p.logAvail) {
      saveLogUndo(domains.keys, domains.log, '機種統合(' + srcE.name + '→' + dstE.name + ')');
      domains.log.logs.forEach(function (l) {
        if (l && l.machine === srcE.name) l.machine = dstE.name;
      });
      if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
      domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.log, JSON.stringify(domains.log)); touchedLog = true; } catch (e) { alert('収支データの保存に失敗: ' + e.message); return; }
    }

    if (doFav && p.favAvail) {
      const srcN = norm(srcE.name);
      const dstN = norm(dstE.name);
      const nextFav = Array.from(new Set(domains.fav.map(function (x) { return norm(x) === srcN ? dstN : norm(x); }).filter(Boolean)));
      try { localStorage.setItem(domains.keys.fav, JSON.stringify(nextFav)); touchedFav = true; } catch (e) {}
    }

    closeMachineFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        domain: 'machine',
        type: 'merge',
        srcName: srcE.name,
        dstName: dstE.name,
        dstPredMachId: resolvedDstPredMachId,
        touchedPred: touchedPred,
        touchedLog: touchedLog,
        touchedFav: touchedFav
      });
    }
    toast('「' + srcE.name + '」を「' + dstE.name + '」へ統合しました');
  }

  // =========================================================================
  // 3. Custom Tag Rename Modal (Phase 2 - log.html)
  // =========================================================================
  function collectTagCatalog(logData) {
    const builtInSet = new Set(BUILTIN_REASON_TAGS);
    const builtInNorms = new Set(BUILTIN_REASON_TAGS.map(norm));
    const map = new Map();
    const ensure = function (t, isActive) {
      const clean = String(t || '').trim();
      if (!clean || clean === 'タグなし' || builtInSet.has(clean) || builtInNorms.has(norm(clean))) return null;
      if (!map.has(clean)) {
        map.set(clean, { name: clean, norm: norm(clean), isActive: !!isActive, logCount: 0, order: map.size });
      } else if (isActive) {
        map.get(clean).isActive = true;
      }
      return map.get(clean);
    };

    if (logData) {
      (logData.customTags || []).forEach(function (t) { ensure(t, true); });
      (logData.logs || []).forEach(function (l) {
        if (!l || !Array.isArray(l.tags)) return;
        l.tags.forEach(function (t) {
          const e = ensure(t, false);
          if (e) e.logCount++;
        });
      });
    }
    return Array.from(map.values()).sort(function (a, b) {
      if (a.isActive !== b.isActive) return (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0);
      return b.logCount - a.logCount || a.order - b.order;
    });
  }

  function ensureTagModal() {
    ensureStyle();
    if (document.getElementById(TAG_MODAL_ID)) return;

    const div = document.createElement('div');
    div.id = TAG_MODAL_ID;
    div.className = 'modal-backdrop';
    div.innerHTML = [
      '<div class="modal">',
      '  <h2>',
      '    <span>カスタムタグ名の変更（過去ログ連動）</span>',
      '    <button type="button" class="small" id="dftCloseBtn">閉じる</button>',
      '  </h2>',
      '  <div class="alert info" style="margin-bottom:8px;">',
      '    カスタムタグ（削除済みで過去ログに残っているタグ含む）の名称を変更し、過去の実戦ログ内も一括で書き換えます。※標準7タグはチルト分析連動のため固定です。',
      '  </div>',
      '  <div class="field" style="margin-bottom:8px;">',
      '    <label>変更するカスタムタグ</label>',
      '    <select id="dftSrcSelect"></select>',
      '  </div>',
      '  <div class="field" style="margin-bottom:8px;">',
      '    <label>新しいタグ名（1〜16文字）</label>',
      '    <input type="text" id="dftNewInput" maxlength="16" placeholder="新しいタグ名を入力">',
      '  </div>',
      '  <div id="dftInfoBox" class="df-info-box"></div>',
      '  <div id="dftErrBox" class="df-err-box" role="alert"></div>',
      '  <div class="df-note-amber">',
      '    ※実行前に収支ログデータを自動でUndo退避します。既存の別カスタムタグと同名を指定した場合は1つのタグへ統合され、同一ログ内の重複タグは自動整理されます。',
      '  </div>',
      '  <div class="btn-row" style="margin-top:0;">',
      '    <button type="button" id="dftCancelBtn">キャンセル</button>',
      '    <button type="button" class="primary" id="dftExecBtn" disabled>タグ名を変更</button>',
      '  </div>',
      '</div>'
    ].join('\n');

    document.body.appendChild(div);
    div.addEventListener('click', function (e) { if (e.target === div) closeTagFixModal(); });
    document.getElementById('dftCloseBtn').addEventListener('click', closeTagFixModal);
    document.getElementById('dftCancelBtn').addEventListener('click', closeTagFixModal);
    document.getElementById('dftSrcSelect').addEventListener('change', onTagSrcChanged);
    document.getElementById('dftNewInput').addEventListener('input', updateTagPreview);
    document.getElementById('dftNewInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!document.getElementById('dftExecBtn').disabled) executeTagRename();
      }
    });
    document.getElementById('dftExecBtn').addEventListener('click', executeTagRename);
  }

  function closeTagFixModal() {
    const el = document.getElementById(TAG_MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function openTagFixModal() {
    if (!ctx) return;
    ensureTagModal();
    const domains = readAllDomains();
    tagCatalog = collectTagCatalog(domains.log);

    const sel = document.getElementById('dftSrcSelect');
    if (tagCatalog.length === 0) {
      sel.innerHTML = '<option value="">変更可能なカスタムタグがありません</option>';
    } else {
      sel.innerHTML = tagCatalog.map(function (it, idx) {
        const stLbl = it.isActive ? '候補登録中' : '過去ログのみ';
        return '<option value="' + idx + '">' + esc(it.name + ' [' + stLbl + ' / ログ' + it.logCount + '件]') + '</option>';
      }).join('');
      sel.value = '0';
    }
    onTagSrcChanged();
    document.getElementById(TAG_MODAL_ID).classList.add('open');
  }

  function onTagSrcChanged() {
    const idx = Number(document.getElementById('dftSrcSelect').value);
    const entry = tagCatalog[idx];
    document.getElementById('dftNewInput').value = entry ? entry.name : '';
    updateTagPreview();
  }

  function updateTagPreview() {
    const errBox = document.getElementById('dftErrBox');
    const infoBox = document.getElementById('dftInfoBox');
    const execBtn = document.getElementById('dftExecBtn');
    const inp = document.getElementById('dftNewInput');
    errBox.classList.remove('show'); errBox.textContent = '';
    infoBox.classList.remove('show'); infoBox.textContent = '';
    inp.classList.remove('input-err');

    const idx = Number(document.getElementById('dftSrcSelect').value);
    const entry = tagCatalog[idx];
    if (!entry) {
      errBox.textContent = 'カスタムタグがまだ作成されていません。「＋タグ追加・管理」から作成後に変更できます。';
      errBox.classList.add('show');
      execBtn.disabled = true;
      return;
    }

    const newName = (inp.value || '').trim();
    if (!newName || newName === entry.name) { execBtn.disabled = true; return; }
    if (newName.length > MAX_TAG_LEN) {
      errBox.textContent = 'タグ名は' + MAX_TAG_LEN + '文字以内で入力してください。';
      errBox.classList.add('show'); inp.classList.add('input-err'); execBtn.disabled = true; return;
    }
    if (newName === 'タグなし' || FORBIDDEN_KEYS.has(newName)) {
      errBox.textContent = '「' + newName + '」は予約語のため使用できません。';
      errBox.classList.add('show'); inp.classList.add('input-err'); execBtn.disabled = true; return;
    }
    const newNorm = norm(newName);
    const hitBuiltIn = BUILTIN_REASON_TAGS.find(function (t) { return norm(t) === newNorm; });
    if (hitBuiltIn) {
      errBox.textContent = '標準タグ「' + hitBuiltIn + '」と同名のため変更できません。';
      errBox.classList.add('show'); inp.classList.add('input-err'); execBtn.disabled = true; return;
    }

    const dupOther = tagCatalog.find(function (t) { return t.name !== entry.name && t.norm === newNorm; });
    if (dupOther) {
      infoBox.textContent = '既存のカスタムタグ「' + dupOther.name + '」へ統合します（対象ログ ' + entry.logCount + '件のタグを置換し、重複タグを自動整理します）。';
      infoBox.classList.add('show');
      execBtn.textContent = '既存タグへ統合する';
    } else {
      infoBox.textContent = '変更対象: ' + (entry.isActive ? '選択候補 ＋ ' : '') + '過去ログ ' + entry.logCount + '件';
      infoBox.classList.add('show');
      execBtn.textContent = 'タグ名を変更';
    }
    execBtn.disabled = false;
  }

  function executeTagRename() {
    updateTagPreview();
    if (document.getElementById('dftExecBtn').disabled) return;

    const idx = Number(document.getElementById('dftSrcSelect').value);
    const entry = tagCatalog[idx];
    const rawNew = (document.getElementById('dftNewInput').value || '').trim();
    if (!entry || !rawNew || rawNew === entry.name) return;

    const dupOther = tagCatalog.find(function (t) { return t.name !== entry.name && t.norm === norm(rawNew); });
    const finalName = dupOther ? dupOther.name : rawNew;

    const msg = dupOther
      ? 'カスタムタグ「' + entry.name + '」を既存タグ「' + finalName + '」へ統合しますか？（対象ログ ' + entry.logCount + '件）'
      : 'カスタムタグ「' + entry.name + '」を「' + finalName + '」へ変更しますか？（対象ログ ' + entry.logCount + '件）';
    if (!confirm(msg)) return;

    const domains = readAllDomains();
    if (!domains.log) return;

    saveLogUndo(domains.keys, domains.log, 'タグ名変更(' + entry.name + '→' + finalName + ')');

    const curCustom = Array.isArray(domains.log.customTags) ? domains.log.customTags.slice() : [];
    const nextCustom = [];
    const seenNorm = new Set();
    curCustom.forEach(function (t) {
      const val = (t === entry.name) ? finalName : t;
      const n = norm(val);
      if (!val || !n || seenNorm.has(n) || nextCustom.length >= MAX_CUSTOM_TAGS) return;
      seenNorm.add(n);
      nextCustom.push(val);
    });
    domains.log.customTags = nextCustom;

    let updatedLogs = 0;
    domains.log.logs.forEach(function (l) {
      if (!l || !Array.isArray(l.tags)) return;
      if (!l.tags.includes(entry.name)) return;
      const replaced = [];
      l.tags.forEach(function (t) {
        const v = (t === entry.name) ? finalName : t;
        if (v && !replaced.includes(v)) replaced.push(v);
      });
      l.tags = replaced;
      updatedLogs++;
    });

    if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
    domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;

    try {
      localStorage.setItem(domains.keys.log, JSON.stringify(domains.log));
    } catch (e) {
      alert('保存に失敗しました: ' + e.message);
      return;
    }

    closeTagFixModal();
    if (typeof ctx.onAfterDataFix === 'function') {
      ctx.onAfterDataFix({
        domain: 'tag',
        type: dupOther ? 'merge' : 'rename',
        oldName: entry.name,
        newName: finalName,
        touchedLog: true
      });
    }
    toast(dupOther
      ? 'タグ「' + entry.name + '」を「' + finalName + '」へ統合しました（ログ' + updatedLogs + '件）'
      : 'タグ名を「' + finalName + '」へ変更しました（ログ' + updatedLogs + '件）');
  }

  // =========================================================================
  // 4. Estimator Custom Machine Rename Sync Helper (Phase 2 - estimator.html)
  // =========================================================================
  function inspectMachineRenameImpact(oldName, newName) {
    const domains = readAllDomains();
    const stdMeta = getStdMachineMeta();
    const oldClean = String(oldName || '').trim();
    const newClean = String(newName || '').trim();
    const oldN = norm(oldClean);
    const newN = norm(newClean);

    const res = {
      predManualIds: [],
      predRecCount: 0,
      predConflict: false,
      logCount: 0,
      hasFav: false,
      hasAny: false
    };
    if (!oldClean || !newClean || oldClean === newClean) return res;

    if (domains.pred && Array.isArray(domains.pred.machines)) {
      const manualHits = domains.pred.machines.filter(function (m) {
        return m && !stdMeta.defIdSet.has(m.id) && (m.name === oldClean || norm(m.name) === oldN);
      });
      if (manualHits.length > 0) {
        const hitIds = new Set(manualHits.map(function (m) { return m.id; }));
        const conflict = domains.pred.machines.some(function (m) {
          return m && !hitIds.has(m.id) && norm(m.name) === newN;
        }) || stdMeta.stdNormSet.has(newN);
        res.predManualIds = Array.from(hitIds);
        res.predConflict = conflict;
        res.predRecCount = domains.pred.records.filter(function (r) { return r && hitIds.has(r.machineId); }).length;
      }
    }

    if (domains.log) {
      res.logCount = domains.log.logs.filter(function (l) { return l && l.machine === oldClean; }).length;
    }

    res.hasFav = (domains.fav || []).some(function (x) { return norm(x) === oldN; });
    res.hasAny = ((res.predManualIds.length > 0 && !res.predConflict) || res.logCount > 0 || res.hasFav);
    return res;
  }

  function applyMachineRenameFromEstimator(oldName, newName) {
    const impact = inspectMachineRenameImpact(oldName, newName);
    if (!impact.hasAny) return { synced: [] };

    const domains = readAllDomains();
    const oldClean = String(oldName || '').trim();
    const newClean = String(newName || '').trim();
    const synced = [];

    if (domains.pred && impact.predManualIds.length > 0 && !impact.predConflict) {
      savePredUndo(domains.keys, domains.pred, '機種名変更同期(' + oldClean + '→' + newClean + ')');
      const idSet = new Set(impact.predManualIds);
      domains.pred.machines.forEach(function (m) {
        if (m && idSet.has(m.id)) m.name = newClean;
      });
      if (!domains.pred.backupMeta) domains.pred.backupMeta = { lastExportAt: null, changes: 0 };
      domains.pred.backupMeta.changes = (Number(domains.pred.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.pred, JSON.stringify(domains.pred)); synced.push('狙い台予測'); } catch (e) {}
    }

    if (domains.log && impact.logCount > 0) {
      saveLogUndo(domains.keys, domains.log, '機種名変更同期(' + oldClean + '→' + newClean + ')');
      domains.log.logs.forEach(function (l) {
        if (l && l.machine === oldClean) l.machine = newClean;
      });
      if (!domains.log.backupMeta) domains.log.backupMeta = { lastExportAt: null, changes: 0 };
      domains.log.backupMeta.changes = (Number(domains.log.backupMeta.changes) || 0) + 1;
      try { localStorage.setItem(domains.keys.log, JSON.stringify(domains.log)); synced.push('収支ログ(' + impact.logCount + '件)'); } catch (e) {}
    }

    if (impact.hasFav) {
      const oldN = norm(oldClean);
      const newN = norm(newClean);
      const nextFav = Array.from(new Set(domains.fav.map(function (x) { return norm(x) === oldN ? newN : norm(x); }).filter(Boolean)));
      try { localStorage.setItem(domains.keys.fav, JSON.stringify(nextFav)); synced.push('★お気に入り'); } catch (e) {}
    }

    return { synced: synced, predConflictSkipped: impact.predManualIds.length > 0 && impact.predConflict };
  }

  // =========================================================================
  // Common Open / Close / Init
  // =========================================================================
  function isModalOpen(id) {
    const el = document.getElementById(id);
    return !!(el && el.classList.contains('open'));
  }

  function isOpen() {
    return isModalOpen(STORE_MODAL_ID) || isModalOpen(MACH_MODAL_ID) || isModalOpen(TAG_MODAL_ID);
  }

  function init(context) {
    ctx = context;
    if (!initialized) {
      initialized = true;
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (isModalOpen(TAG_MODAL_ID)) {
          closeTagFixModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } else if (isModalOpen(MACH_MODAL_ID)) {
          closeMachineFixModal();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } else if (isModalOpen(STORE_MODAL_ID)) {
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
    openMachineFixModal: openMachineFixModal,
    closeMachineFixModal: closeMachineFixModal,
    openTagFixModal: openTagFixModal,
    closeTagFixModal: closeTagFixModal,
    inspectMachineRenameImpact: inspectMachineRenameImpact,
    applyMachineRenameFromEstimator: applyMachineRenameFromEstimator,
    isOpen: isOpen
  };
})(window);
