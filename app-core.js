/* app-core.js v3.4.7 - SLOT ANALYTICS 共通コア基盤（ユーティリティ・検証・ストレージ容量・フォームエラー・タブ固定・PWA/オフライン制御） */
(function (global) {
  'use strict';

  const VERSION = '3.4.7';
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const FULL_BUNDLE_TYPE = 'slot_tools_full_backup_v1';
  const FULL_BUNDLE_TYPE_ALT = 'neraidai_slot_tools_full_bundle_v1';

  let toastTimer = null;

  function isTestEnv() {
    try {
      return /\/test(\/|$)/i.test(global.location.pathname || '');
    } catch (e) {
      return false;
    }
  }

  function escapeHtml(str) {
    const a = '&';
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (s) {
      return {
        '&': a + 'amp;',
        '<': a + 'lt;',
        '>': a + 'gt;',
        '"': a + 'quot;',
        "'": a + '#39;'
      }[s];
    });
  }

  function normStr(s) {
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

  function formatDateLocal(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function todayStr() {
    return formatDateLocal(new Date());
  }

  function addDays(dateStr, delta) {
    const parts = String(dateStr || todayStr()).split('-').map(Number);
    const d = new Date(parts[0], (parts[1] || 1) - 1, (parts[2] || 1) + delta);
    return formatDateLocal(d);
  }

  function isValidDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const parts = s.split('-').map(Number);
    const y = parts[0], m = parts[1], d = parts[2];
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function sanitizeSafeId(raw, prefix) {
    const s = String(raw || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    if (!s || FORBIDDEN_KEYS.has(s)) {
      return (prefix || 'id') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    }
    return s;
  }

  function csvEsc(v) {
    const s = String(v === null || v === undefined ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function csvEscText(v) {
    let s = String(v === null || v === undefined ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return csvEsc(s);
  }

  function readLocalJsonSafe(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function calcTotalAppStorageUsage(isTest) {
    const limitBytes = 5 * 1024 * 1024;
    let totalBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        const match = isTest ? k.startsWith('test_neraidai_') : k.startsWith('neraidai_');
        if (!match) continue;
        const v = localStorage.getItem(k);
        if (v) totalBytes += new Blob([v]).size;
      }
    } catch (e) {}
    return { totalBytes: totalBytes, limitBytes: limitBytes, pct: Math.min(100, (totalBytes / limitBytes) * 100) };
  }

  function isValidCustomMachineSpec(item) {
    if (!item || typeof item !== 'object') return false;
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 60) return false;
    if (!['custom_a', 'at_simple'].includes(item.mode)) return false;
    if (!Array.isArray(item.settings) || !Array.isArray(item.payout)) return false;
    const n = item.settings.length;
    if (n < 2 || n > 6 || item.payout.length !== n) return false;
    if (item.settings.some(function (s) { return !Number.isInteger(Number(s)) || Number(s) < 1 || Number(s) > 6; })) return false;
    if (item.payout.some(function (p) { return !isFinite(Number(p)) || Number(p) < 50 || Number(p) > 200; })) return false;
    if (!item.priors || typeof item.priors !== 'object') return false;
    const pKeys = ['strict', 'event', 'flat'];
    for (let pi = 0; pi < pKeys.length; pi++) {
      const arr = item.priors[pKeys[pi]];
      if (!Array.isArray(arr) || arr.length !== n || arr.some(function (v) { return !isFinite(Number(v)) || Number(v) <= 0; })) return false;
    }
    if (!Array.isArray(item.primary) || item.primary.length < 2) return false;
    for (let i = 0; i < item.primary.length; i++) {
      const f = item.primary[i];
      if (f && f.denom) {
        if (!Array.isArray(f.denom) || f.denom.length !== n) return false;
        if (f.denom.some(function (d) { return !isFinite(Number(d)) || Number(d) < 10 || Number(d) > 100000; })) return false;
      }
    }
    if (item.mode === 'custom_a') {
      const bf = item.primary.find(function (f) { return f && f.id === 'big' && Array.isArray(f.denom); });
      const rf = item.primary.find(function (f) { return f && f.id === 'reg' && Array.isArray(f.denom); });
      if (!bf || !rf) return false;
      for (let i = 0; i < n; i++) {
        if ((1 / Number(bf.denom[i]) + 1 / Number(rf.denom[i])) >= 0.99) return false;
      }
    }
    const details = item.details || [];
    if (!Array.isArray(details) || details.length > 12) return false;
    const seenDetIds = new Set();
    const rateTrialIds = new Set();
    for (let i = 0; i < details.length; i++) {
      const f = details[i];
      if (!f || typeof f !== 'object') return false;
      if (typeof f.id !== 'string' || !f.id || FORBIDDEN_KEYS.has(f.id) || seenDetIds.has(f.id)) return false;
      seenDetIds.add(f.id);
      if (f.isRateTrial) rateTrialIds.add(f.id);
    }
    for (let i = 0; i < details.length; i++) {
      const f = details[i];
      if (f.denom !== undefined) {
        if (!Array.isArray(f.denom) || f.denom.length !== n) return false;
        if (f.denom.some(function (d) { return !isFinite(Number(d)) || Number(d) < 1.01 || Number(d) > 100000; })) return false;
      }
      if (f.rate !== undefined || f.rateTrialId !== undefined) {
        if (typeof f.rateTrialId !== 'string' || !rateTrialIds.has(f.rateTrialId)) return false;
        if (!Array.isArray(f.rate) || f.rate.length !== n) return false;
        if (f.rate.some(function (r) { return !isFinite(Number(r)) || Number(r) < 0.0001 || Number(r) > 0.9999; })) return false;
      }
    }
    if (item.atSpec !== undefined && item.atSpec !== null) {
      if (typeof item.atSpec !== 'object') return false;
      const c = Number(item.atSpec.ceiling), h = Number(item.atSpec.coinHold);
      if (!isFinite(c) || c < 50 || c > 5000 || !isFinite(h) || h < 15 || h > 80) return false;
    }
    return true;
  }

  function extractFullBundlePayload(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.bundleType === FULL_BUNDLE_TYPE && parsed.data && typeof parsed.data === 'object') {
      return parsed.data;
    }
    if (parsed.bundleType === FULL_BUNDLE_TYPE_ALT && (parsed.predictor || parsed.personalLog || parsed.customMachines)) {
      return {
        predictor: parsed.predictor || null,
        personalLog: parsed.personalLog || null,
        customMachines: parsed.customMachines || null
      };
    }
    return null;
  }

  function applyTestEnvUI(isTest) {
    if (!isTest) return;
    if (document.title && !document.title.startsWith('[TEST] ')) {
      document.title = '[TEST] ' + document.title;
    }
    const wrap = document.querySelector('.title-wrap');
    if (wrap && !wrap.querySelector('.test-badge')) {
      const badge = document.createElement('span');
      badge.className = 'test-badge';
      badge.textContent = 'TEST';
      wrap.appendChild(badge);
    }
  }

  function showToast(msg, durationMs) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
      toastTimer = null;
    }, typeof durationMs === 'number' ? durationMs : 2300);
  }

  function clearFormError(boxId) {
    const box = document.getElementById(boxId);
    if (!box) return;
    box.classList.remove('show');
    box.innerHTML = '';
    const scope = box.closest('.modal') || box.closest('section') || box.closest('.card') || document;
    scope.querySelectorAll('.input-err').forEach(function (el) { el.classList.remove('input-err'); });
  }

  function showFormError(boxId, messages, focusId) {
    const box = document.getElementById(boxId);
    const list = (Array.isArray(messages) ? messages : [messages]).filter(Boolean);
    if (!box || list.length === 0) return;
    const scope = box.closest('.modal') || box.closest('section') || box.closest('.card') || document;
    scope.querySelectorAll('.input-err').forEach(function (el) { el.classList.remove('input-err'); });
    if (list.length === 1) {
      box.innerHTML = '<strong>入力エラー:</strong> ' + escapeHtml(list[0]);
    } else {
      box.innerHTML = '<strong>入力エラー（' + list.length + '件）:</strong><ul>'
        + list.map(function (m) { return '<li>' + escapeHtml(m) + '</li>'; }).join('')
        + '</ul>';
    }
    box.classList.add('show');
    if (focusId) {
      const fEl = document.getElementById(focusId);
      if (fEl) {
        fEl.classList.add('input-err');
        try { fEl.focus({ preventScroll: true }); } catch (e) { try { fEl.focus(); } catch (e2) {} }
      }
    }
    try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
  }

  function bindFormErrorAutoClear(containerId, boxId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const handler = function () {
      const box = document.getElementById(boxId);
      if (box && box.classList.contains('show')) clearFormError(boxId);
    };
    container.addEventListener('input', handler);
    container.addEventListener('change', handler);
  }

  function createStickyTabsController(opts) {
    const o = opts || {};
    const storageKey = o.storageKey || 'neraidai_sticky_tabs_v1';
    const onToast = typeof o.onToast === 'function' ? o.onToast : showToast;
    let enabled = false;

    function syncHeaderHeight() {
      const h = document.querySelector('header');
      if (!h) return;
      const rect = h.getBoundingClientRect();
      if (rect && rect.height > 0) {
        document.documentElement.style.setProperty('--header-h', Math.round(rect.height) + 'px');
      }
    }

    function applyUI() {
      const dock = document.getElementById('tabsDock');
      const headerSlot = document.getElementById('headerTabsSlot');
      const homeSlot = document.getElementById('tabsDockSlot');
      const btn = document.getElementById('tabPinBtn');
      if (dock && headerSlot && homeSlot) {
        const target = enabled ? headerSlot : homeSlot;
        if (dock.parentNode !== target) target.appendChild(dock);
      }
      if (btn) {
        btn.classList.toggle('active', enabled);
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        btn.title = enabled ? '1〜4タブ固定中（タップで解除）' : '1〜4タブをヘッダーへ固定（ON/OFF）';
      }
      document.body.classList.toggle('tabs-sticky-on', enabled);
      syncHeaderHeight();
    }

    function loadPref() {
      try {
        enabled = localStorage.getItem(storageKey) === '1';
      } catch (e) {
        enabled = false;
      }
      applyUI();
    }

    function toggle() {
      enabled = !enabled;
      try {
        localStorage.setItem(storageKey, enabled ? '1' : '0');
      } catch (e) {}
      applyUI();
      if (typeof onToast === 'function') {
        onToast(enabled ? '1〜4タブの固定をONにしました' : '1〜4タブの固定を解除しました');
      }
    }

    function init() {
      syncHeaderHeight();
      loadPref();
      const h = document.querySelector('header');
      if (h && typeof ResizeObserver === 'function') {
        new ResizeObserver(syncHeaderHeight).observe(h);
      }
      global.addEventListener('resize', syncHeaderHeight);
    }

    return {
      isEnabled: function () { return enabled; },
      syncHeaderHeight: syncHeaderHeight,
      applyUI: applyUI,
      loadPref: loadPref,
      toggle: toggle,
      init: init
    };
  }

  function initOfflineAndPwa(opts) {
    const o = opts || {};
    const testEnv = typeof o.isTestEnv === 'boolean' ? o.isTestEnv : isTestEnv();
    const reloadBtnClass = o.reloadBtnClass || 'small primary-soft';
    const onlineToastMsg = o.onlineToastMsg || 'オンラインに復帰しました';
    const offlineToastMsg = o.offlineToastMsg || 'オフライン状態です（保存済み機能は継続利用できます）';
    const onOfflineChange = typeof o.onOfflineChange === 'function' ? o.onOfflineChange : null;
    const onToast = typeof o.onToast === 'function' ? o.onToast : null;

    function updateOfflineBadgeUI() {
      const isOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
      const badge = document.getElementById('offlineBadge');
      if (badge) badge.classList.toggle('show', isOffline);
      if (onOfflineChange) onOfflineChange(isOffline);
    }

    global.addEventListener('online', function () {
      updateOfflineBadgeUI();
      if (onToast) onToast(onlineToastMsg);
    });
    global.addEventListener('offline', function () {
      updateOfflineBadgeUI();
      if (onToast) onToast(offlineToastMsg);
    });
    updateOfflineBadgeUI();

    let waitingWorker = null;

    function dismissBanner() {
      const el = document.getElementById('pwaUpdateBanner');
      if (el) el.innerHTML = '';
    }

    function applyReload() {
      if (waitingWorker) {
        try { waitingWorker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
      }
      global.location.reload();
    }

    function showBanner(worker) {
      if (worker) waitingWorker = worker;
      const el = document.getElementById('pwaUpdateBanner');
      if (!el || el.dataset.shown === '1') return;
      el.dataset.shown = '1';
      el.innerHTML = '<div class="alert info alert-dismissible">'
        + '<div class="alert-body" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">'
        + '<span><strong>最新版が利用可能です:</strong> 再読み込みすると最新バージョンへ切り替わります（保存データは消えません）。</span>'
        + '<button type="button" class="' + escapeHtml(reloadBtnClass) + '" data-pwa-act="reload">今すぐ再読み込み</button>'
        + '</div>'
        + '<button type="button" class="alert-close" title="閉じる" data-pwa-act="dismiss">×</button>'
        + '</div>';
      const reloadBtn = el.querySelector('[data-pwa-act="reload"]');
      const dismissBtn = el.querySelector('[data-pwa-act="dismiss"]');
      if (reloadBtn) reloadBtn.addEventListener('click', applyReload);
      if (dismissBtn) dismissBtn.addEventListener('click', dismissBanner);
    }

    if ('serviceWorker' in navigator && !testEnv) {
      global.addEventListener('load', function () {
        const hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (hadController) showBanner(null);
        });
        navigator.serviceWorker.register('./sw.js').then(function (reg) {
          if (reg.waiting && hadController) showBanner(reg.waiting);
          reg.addEventListener('updatefound', function () {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', function () {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                showBanner(reg.waiting || nw);
              }
            });
          });
        }).catch(function (e) { console.warn('SW register failed:', e); });
      });
    }

    return {
      updateOfflineBadge: updateOfflineBadgeUI,
      showBanner: showBanner,
      dismissBanner: dismissBanner,
      applyReload: applyReload
    };
  }

  global.SlotAppCore = {
    version: VERSION,
    FORBIDDEN_KEYS: FORBIDDEN_KEYS,
    FULL_BUNDLE_TYPE: FULL_BUNDLE_TYPE,
    FULL_BUNDLE_TYPE_ALT: FULL_BUNDLE_TYPE_ALT,
    isTestEnv: isTestEnv,
    escapeHtml: escapeHtml,
    normStr: normStr,
    formatDateLocal: formatDateLocal,
    todayStr: todayStr,
    addDays: addDays,
    isValidDateStr: isValidDateStr,
    sanitizeSafeId: sanitizeSafeId,
    csvEsc: csvEsc,
    csvEscText: csvEscText,
    readLocalJsonSafe: readLocalJsonSafe,
    calcTotalAppStorageUsage: calcTotalAppStorageUsage,
    isValidCustomMachineSpec: isValidCustomMachineSpec,
    extractFullBundlePayload: extractFullBundlePayload,
    applyTestEnvUI: applyTestEnvUI,
    showToast: showToast,
    clearFormError: clearFormError,
    showFormError: showFormError,
    bindFormErrorAutoClear: bindFormErrorAutoClear,
    createStickyTabsController: createStickyTabsController,
    initOfflineAndPwa: initOfflineAndPwa
  };
})(window);
