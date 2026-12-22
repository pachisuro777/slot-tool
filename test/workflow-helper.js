/* workflow-helper.js v3.4.8 - デイリーデータ収集チェックリスト＆朝一候補リスト（店舗別独立） */
(function (global) {
  'use strict';

  const VERSION = '3.4.8';
  const MAX_BOARD_ITEMS = 20;
  let cfg = null;
  let styleInjected = false;
  let boardModalEl = null;
  let openMemoItemId = null;

  function storageKey() {
    const isTest = cfg ? !!cfg.isTestEnv : /\/test(\/|$)/i.test(global.location.pathname || '');
    return (isTest ? 'test_' : '') + 'neraidai_morning_board_v1';
  }

  function esc(s) {
    if (global.SlotAppCore && typeof global.SlotAppCore.escapeHtml === 'function') {
      return global.SlotAppCore.escapeHtml(s);
    }
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function today() {
    if (cfg && typeof cfg.todayStr === 'function') return cfg.todayStr();
    if (global.SlotAppCore && typeof global.SlotAppCore.todayStr === 'function') return global.SlotAppCore.todayStr();
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addDaysStr(dateStr, delta) {
    if (cfg && typeof cfg.addDays === 'function') return cfg.addDays(dateStr, delta);
    if (global.SlotAppCore && typeof global.SlotAppCore.addDays === 'function') return global.SlotAppCore.addDays(dateStr, delta);
    const p = String(dateStr || today()).split('-').map(Number);
    const d = new Date(p[0], (p[1] || 1) - 1, (p[2] || 1) + delta);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function isValidDate(s) {
    if (global.SlotAppCore && typeof global.SlotAppCore.isValidDateStr === 'function') return global.SlotAppCore.isValidDateStr(s);
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }

  function toast(msg) {
    if (cfg && typeof cfg.showToast === 'function') cfg.showToast(msg);
    else if (global.SlotAppCore && typeof global.SlotAppCore.showToast === 'function') global.SlotAppCore.showToast(msg, 2300);
  }

  function shortMachName(name) {
    return String(name || '')
      .replace(/（[^）]*）|\([^)]*\)/g, '')
      .replace(/^スマスロ\s*|^パチスロ\s*|^スロット\s*/g, '')
      .trim() || String(name || '');
  }

  function calcMedianInt(arr) {
    if (!arr || arr.length === 0) return 0;
    const s = arr.slice().sort(function (a, b) { return a - b; });
    const mid = Math.floor(s.length / 2);
    const v = (s.length % 2 === 0) ? (s[mid - 1] + s[mid]) / 2 : s[mid];
    return Math.round(v);
  }

  function injectStyles() {
    if (styleInjected) return;
    styleInjected = true;
    const style = document.createElement('style');
    style.id = 'slot-workflow-helper-style';
    style.textContent = `
      /* A. デイリーデータ収集チェックリスト */
      .wf-chk-box {
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 7px 9px;
        margin-bottom: 8px;
      }
      .wf-chk-head {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
        font-size: 11px; margin-bottom: 6px;
      }
      .wf-chk-title { font-weight: 700; color: var(--accent); }
      .wf-chk-stat { color: var(--muted); font-weight: 600; margin-left: 4px; }
      .wf-chk-chips {
        display: flex; flex-wrap: wrap; gap: 5px;
      }
      .wf-chk-chip {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 4px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
        background: var(--card); color: var(--text);
        border: 1px solid var(--border); cursor: pointer; max-width: 100%;
      }
      .wf-chk-chip.unreg {
        border-color: rgba(245, 158, 11, 0.55);
        background: rgba(245, 158, 11, 0.08);
      }
      .wf-chk-chip.partial {
        border-color: rgba(245, 158, 11, 0.65);
        background: rgba(245, 158, 11, 0.14);
      }
      .wf-chk-chip.done {
        border-color: rgba(16, 185, 129, 0.45);
        background: rgba(16, 185, 129, 0.1);
        color: #cbd5e1;
      }
      .wf-chk-chip.active {
        box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.7);
        border-color: var(--accent);
      }
      .wf-chk-name {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 135px;
      }
      .wf-chk-badge {
        font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 999px; flex-shrink: 0;
      }
      .wf-chk-badge.unreg { background: rgba(239, 68, 68, 0.22); color: #fca5a5; }
      .wf-chk-badge.partial { background: rgba(245, 158, 11, 0.25); color: #fde68a; }
      .wf-chk-badge.done { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; }
      .wf-chk-note { font-size: 10px; color: var(--muted); margin-top: 5px; line-height: 1.35; }

      /* B. 朝一候補リスト */
      .wf-pin-btn { padding: 4px 7px; font-size: 11px; }
      .wf-pin-btn.pinned {
        background: var(--green-bg);
        border-color: rgba(16, 185, 129, 0.65);
        color: #4ade80;
      }
      .wf-board-trigger.has-items {
        background: rgba(16, 185, 129, 0.16);
        border-color: rgba(16, 185, 129, 0.65);
        color: #4ade80;
      }
      .wf-mb-summary {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
        padding: 8px 10px; margin-bottom: 10px; font-size: 12px;
      }
      .wf-mb-actions-top { display: flex; gap: 5px; flex-wrap: wrap; }
      .wf-mb-stale {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        background: var(--amber-bg); border: 1px solid rgba(245, 158, 11, 0.55);
        color: #fde68a; border-radius: 8px; padding: 8px 10px; margin-bottom: 10px; font-size: 11px;
      }
      .wf-mb-section-lbl {
        font-size: 11px; font-weight: 700; color: var(--muted);
        margin: 10px 0 6px 0; display: flex; align-items: center; justify-content: space-between;
      }
      .wf-mb-card {
        background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
        padding: 9px 10px; margin-bottom: 8px;
      }
      .wf-mb-card.first {
        border-color: rgba(16, 185, 129, 0.65);
        background: rgba(16, 185, 129, 0.08);
      }
      .wf-mb-card.taken {
        opacity: 0.58;
        border-style: dashed;
      }
      .wf-mb-card.taken .wf-mb-main-title {
        text-decoration: line-through;
        color: var(--muted);
      }
      .wf-mb-top {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
      }
      .wf-mb-left { flex: 1; min-width: 0; }
      .wf-mb-main-title {
        font-size: 13px; font-weight: 800; color: var(--text);
        display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      }
      .wf-mb-rank-pill {
        display: inline-block; font-size: 10px; font-weight: 800; padding: 1px 6px;
        border-radius: 999px; background: rgba(56, 189, 248, 0.18); color: var(--accent);
        border: 1px solid rgba(56, 189, 248, 0.45);
      }
      .wf-mb-card.first .wf-mb-rank-pill {
        background: rgba(16, 185, 129, 0.22); color: #4ade80; border-color: rgba(16, 185, 129, 0.6);
      }
      .wf-mb-score { font-size: 14px; font-weight: 900; color: var(--accent); flex-shrink: 0; }
      .wf-mb-reason { font-size: 11px; color: var(--muted); margin-top: 3px; line-height: 1.4; }
      .wf-mb-memo-view {
        font-size: 11px; color: #fde68a; margin-top: 4px;
        background: rgba(245, 158, 11, 0.1); border-left: 2px solid var(--amber);
        padding: 2px 7px; border-radius: 3px;
      }
      .wf-mb-memo-edit {
        display: flex; gap: 5px; margin-top: 6px; align-items: center;
      }
      .wf-mb-memo-edit input { flex: 1; padding: 5px 8px; font-size: 13px; }
      .wf-mb-btns {
        display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap;
        margin-top: 8px; padding-top: 7px; border-top: 1px dashed rgba(46, 61, 86, 0.8);
      }
      .wf-mb-btn-grp { display: inline-flex; gap: 4px; align-items: center; flex-wrap: wrap; }
      .wf-mb-empty {
        text-align: center; color: var(--muted); font-size: 12px; padding: 20px 10px;
        background: var(--bg); border: 1px dashed var(--border); border-radius: 8px; line-height: 1.6;
      }
    `;
    document.head.appendChild(style);
  }

  // ============================================================================
  // A. デイリーデータ収集チェックリスト（選択中店舗の直近30日データあり機種のみ）
  // ============================================================================
  function getDailyChecklistItems(sid, targetDate) {
    if (!cfg || !sid) return [];
    const st = cfg.getState();
    if (!st || !Array.isArray(st.records) || !Array.isArray(st.machines)) return [];

    const cutoff = addDaysStr(today(), -29);
    const storeStart = (st.storeStartDateByStoreId && isValidDate(st.storeStartDateByStoreId[sid]))
      ? st.storeStartDateByStoreId[sid] : '';
    const relocMap = (st.relocationDateByKey && typeof st.relocationDateByKey === 'object')
      ? st.relocationDateByKey : {};
    const byMach = {};
    st.records.forEach(function (r) {
      if (!r || r.storeId !== sid || !r.machineId || !r.date) return;
      const mRelocRaw = relocMap[sid + '_' + r.machineId];
      const mReloc = isValidDate(mRelocRaw) ? mRelocRaw : '';
      let effStart = storeStart;
      if (mReloc && (!effStart || mReloc > effStart)) effStart = mReloc;
      const effCutoff = (effStart && effStart > cutoff) ? effStart : cutoff;
      if (r.date >= effCutoff) {
        if (!byMach[r.machineId]) byMach[r.machineId] = { total30: 0, byDate: {} };
        byMach[r.machineId].total30++;
        byMach[r.machineId].byDate[r.date] = (byMach[r.machineId].byDate[r.date] || 0) + 1;
      }
    });

    const dayCountMap = {};
    if (isValidDate(targetDate)) {
      st.records.forEach(function (r) {
        if (r && r.storeId === sid && r.date === targetDate) {
          dayCountMap[r.machineId] = (dayCountMap[r.machineId] || 0) + 1;
        }
      });
    }

    const items = [];
    st.machines.forEach(function (m, idx) {
      if (!m || !byMach[m.id]) return;
      const info = byMach[m.id];
      const dayCounts = Object.values(info.byDate);
      const typical = calcMedianInt(dayCounts);
      const dayCnt = dayCountMap[m.id] || 0;
      let status = 'unreg';
      if (dayCnt > 0) {
        status = (typical >= 3 && dayCnt < typical) ? 'partial' : 'done';
      }
      const fav = cfg.isFavMachine ? !!cfg.isFavMachine(m.name) : false;
      items.push({
        id: m.id,
        name: m.name,
        shortName: shortMachName(m.name),
        ruleType: m.ruleType,
        dayCnt: dayCnt,
        typical: typical,
        total30: info.total30,
        status: status,
        fav: fav,
        idx: idx
      });
    });

    items.sort(function (a, b) {
      if (a.fav !== b.fav) return (b.fav ? 1 : 0) - (a.fav ? 1 : 0);
      if (b.total30 !== a.total30) return b.total30 - a.total30;
      return a.idx - b.idx;
    });
    return items;
  }

  function getNextUnregisteredMachine(excludeMachineId) {
    if (!cfg) return null;
    const sid = cfg.getCurrentStoreId();
    const dt = cfg.getInputDate();
    if (!isValidDate(dt)) return null;
    const items = getDailyChecklistItems(sid, dt);
    const curMid = excludeMachineId !== undefined ? excludeMachineId : cfg.getCurrentMachineId();
    for (let i = 0; i < items.length; i++) {
      if (items[i].status === 'unreg' && items[i].id !== curMid) return items[i];
    }
    return null;
  }

  function renderBulkChecklist() {
    const wrap = document.getElementById('bulkDailyChecklist');
    if (!wrap || !cfg) return;
    const sid = cfg.getCurrentStoreId();
    const curMid = cfg.getCurrentMachineId();
    const dt = cfg.getInputDate();
    const items = getDailyChecklistItems(sid, dt);

    if (items.length === 0) {
      wrap.innerHTML = '';
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = 'block';

    const doneCnt = items.filter(function (x) { return x.status === 'done'; }).length;
    const partialCnt = items.filter(function (x) { return x.status === 'partial'; }).length;
    const unregCnt = items.filter(function (x) { return x.status === 'unreg'; }).length;
    const nextUnreg = getNextUnregisteredMachine(curMid);

    const nextBtnHtml = nextUnreg
      ? `<button type="button" class="small primary-soft" data-wf-act="jump-next" data-mid="${esc(nextUnreg.id)}">次の未登録へ →</button>`
      : (unregCnt === 0 && partialCnt === 0
          ? '<span class="badge high">全機種完了</span>'
          : '');

    const chipsHtml = items.map(function (it) {
      const isAct = it.id === curMid;
      let badgeTxt = '未';
      if (it.status === 'done') badgeTxt = `済 ${it.dayCnt}台`;
      else if (it.status === 'partial') badgeTxt = `一部 ${it.dayCnt}/${it.typical}`;
      return `<button type="button" class="wf-chk-chip ${it.status}${isAct ? ' active' : ''}" data-wf-act="pick-mach" data-mid="${esc(it.id)}" title="${esc(it.name)}（直近通常約${it.typical}台）">
        <span class="wf-chk-name">${esc(it.shortName)}</span>
        <span class="wf-chk-badge ${it.status}">${badgeTxt}</span>
      </button>`;
    }).join('');

    const statExtra = partialCnt > 0 ? `・一部${partialCnt}` : '';
    wrap.innerHTML = `
      <div class="wf-chk-box">
        <div class="wf-chk-head">
          <div>
            <span class="wf-chk-title">対象日の収集チェック</span>
            <span class="wf-chk-stat">(済 ${doneCnt}/${items.length}機種${statExtra})</span>
          </div>
          ${nextBtnHtml}
        </div>
        <div class="wf-chk-chips">${chipsHtml}</div>
        <div class="wf-chk-note">※この店舗で直近30日にデータがある機種を表示。チップタップで即切替できます。</div>
      </div>
    `;

    wrap.querySelectorAll('[data-wf-act="pick-mach"], [data-wf-act="jump-next"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const mid = btn.getAttribute('data-mid');
        if (mid) switchBulkMachineWithConfirm(mid);
      });
    });
  }

  function switchBulkMachineWithConfirm(targetMid) {
    if (!cfg || !targetMid) return;
    if (targetMid === cfg.getCurrentMachineId()) return;
    const ta = document.getElementById('bulkTextarea');
    const hasDraftText = !!(ta && ta.value.trim());
    const st = cfg.getState();
    const targetM = (st && st.machines || []).find(function (m) { return m.id === targetMid; });
    if (hasDraftText) {
      if (!confirm(`貼り付け中の未登録テキストを破棄して「${targetM ? targetM.name : targetMid}」へ切り替えますか？`)) return;
      if (ta) ta.value = '';
      if (typeof cfg.clearBulkDraft === 'function') cfg.clearBulkDraft();
    }
    if (typeof cfg.switchBulkMachine === 'function') {
      cfg.switchBulkMachine(targetMid);
    }
  }

  function syncBulkCommitNextButton(commitDisabled, targetCount) {
    const nextBtn = document.getElementById('bulkCommitNextBtn');
    if (!nextBtn || !cfg) return;
    const nextUnreg = getNextUnregisteredMachine(cfg.getCurrentMachineId());
    if (!nextUnreg) {
      nextBtn.style.display = 'none';
      nextBtn.disabled = true;
      return;
    }
    nextBtn.style.display = 'inline-flex';
    nextBtn.disabled = !!commitDisabled;
    const shortN = nextUnreg.shortName.length > 10 ? (nextUnreg.shortName.slice(0, 10) + '…') : nextUnreg.shortName;
    nextBtn.textContent = targetCount > 0
      ? `${targetCount}台登録して次へ（${shortN}）`
      : `登録して次へ（${shortN}）`;
  }

  // ============================================================================
  // B. 朝一候補リスト（店舗別独立・機種またぎ優先候補・消し込み）
  // ============================================================================
  function loadBoardStore() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.byStore && typeof parsed.byStore === 'object') {
          return parsed;
        }
      }
    } catch (e) {}
    return { version: 1, byStore: {} };
  }

  function saveBoardStore(storeObj) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(storeObj));
    } catch (e) {
      toast('朝一候補リストの保存エラー: 端末容量を確認してください');
    }
  }

  function getStoreBoard(sid) {
    const all = loadBoardStore();
    const raw = (sid && all.byStore && all.byStore[sid]) ? all.byStore[sid] : null;
    if (!raw || !Array.isArray(raw.items)) {
      return { date: '', items: [] };
    }
    const cleanItems = raw.items.filter(function (it) {
      return it && typeof it === 'object' && it.machineId && isFinite(Number(it.unit));
    }).slice(0, MAX_BOARD_ITEMS);
    return {
      date: isValidDate(raw.date) ? raw.date : '',
      items: cleanItems
    };
  }

  function setStoreBoard(sid, boardObj) {
    if (!sid) return;
    const all = loadBoardStore();
    if (!boardObj || !Array.isArray(boardObj.items) || boardObj.items.length === 0) {
      delete all.byStore[sid];
    } else {
      all.byStore[sid] = {
        date: isValidDate(boardObj.date) ? boardObj.date : today(),
        items: boardObj.items.slice(0, MAX_BOARD_ITEMS)
      };
    }
    saveBoardStore(all);
  }

  function isPinned(sid, mid, unit) {
    const b = getStoreBoard(sid);
    const u = Number(unit);
    return b.items.some(function (it) { return it.machineId === mid && Number(it.unit) === u; });
  }

  function getBoardCounts(sid) {
    const b = getStoreBoard(sid);
    const active = b.items.filter(function (it) { return !it.taken; }).length;
    const taken = b.items.length - active;
    const isStale = !!(b.items.length > 0 && b.date && b.date < today());
    return { total: b.items.length, active: active, taken: taken, date: b.date, isStale: isStale };
  }

  function updateBoardTriggerButton() {
    const btn = document.getElementById('morningBoardTriggerBtn');
    if (!btn || !cfg) return;
    const sid = cfg.getCurrentStoreId();
    const c = getBoardCounts(sid);
    btn.classList.toggle('has-items', c.active > 0);
    if (c.total === 0) {
      btn.textContent = '朝一候補リスト';
    } else if (c.taken > 0) {
      btn.textContent = `朝一候補リスト (残${c.active}/${c.total})`;
    } else {
      btn.textContent = `朝一候補リスト (${c.active}台)`;
    }
  }

  function togglePinFromPredict(payload) {
    if (!cfg || !payload) return false;
    const sid = cfg.getCurrentStoreId();
    const mid = payload.machineId || cfg.getCurrentMachineId();
    const u = Number(payload.unit);
    if (!sid || !mid || !isFinite(u)) return false;

    const board = getStoreBoard(sid);
    const idx = board.items.findIndex(function (it) { return it.machineId === mid && Number(it.unit) === u; });
    if (idx >= 0) {
      board.items.splice(idx, 1);
      setStoreBoard(sid, board);
      updateBoardTriggerButton();
      toast(`#${u} を朝一候補リストから外しました`);
      return false;
    }

    if (board.items.length >= MAX_BOARD_ITEMS) {
      toast(`朝一候補リストは1店舗あたり最大${MAX_BOARD_ITEMS}台まで登録できます`);
      return false;
    }

    const predDate = (cfg.getPredDate && cfg.getPredDate()) || today();
    if (!board.date || board.items.length === 0) {
      board.date = isValidDate(predDate) ? predDate : today();
    } else if (isValidDate(predDate) && predDate > board.date) {
      board.date = predDate;
    }

    const st = cfg.getState();
    const mObj = (st && st.machines || []).find(function (m) { return m.id === mid; });
    const mName = payload.machineName || (mObj ? mObj.name : mid);
    const newItem = {
      id: 'mb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      machineId: mid,
      machineName: String(mName).slice(0, 40),
      unit: Math.round(u),
      score: isFinite(Number(payload.score)) ? Math.round(Number(payload.score)) : null,
      pos: String(payload.pos || '').slice(0, 12),
      reason: String(payload.reason || '').slice(0, 120),
      memo: '',
      taken: false,
      addedAt: Date.now()
    };

    // 未確保リストの末尾（埋まり退避行の直前）へ挿入
    const firstTakenIdx = board.items.findIndex(function (it) { return !!it.taken; });
    if (firstTakenIdx >= 0) board.items.splice(firstTakenIdx, 0, newItem);
    else board.items.push(newItem);

    setStoreBoard(sid, board);
    updateBoardTriggerButton();
    toast(`「${shortMachName(mName)} #${u}」を朝一候補リストへ追加しました（計${board.items.length}台）`);
    return true;
  }

  function ensureBoardModal() {
    if (boardModalEl) return boardModalEl;
    const wrap = document.createElement('div');
    wrap.id = 'morningBoardModal';
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal" style="max-width:520px;">
        <h2>
          <span id="wfMbTitle">朝一候補リスト</span>
          <button type="button" class="small" id="wfMbCloseBtn">閉じる</button>
        </h2>
        <div id="wfMbBody"></div>
      </div>
    `;
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) closeMorningBoard();
    });
    document.body.appendChild(wrap);
    wrap.querySelector('#wfMbCloseBtn').addEventListener('click', closeMorningBoard);
    boardModalEl = wrap;
    return wrap;
  }

  function resolveLatestMachineName(item) {
    if (!cfg) return item.machineName || '';
    const st = cfg.getState();
    const m = (st && st.machines || []).find(function (x) { return x.id === item.machineId; });
    return (m && m.name) ? m.name : (item.machineName || '');
  }

  function renderMorningBoardBody() {
    if (!cfg || !boardModalEl) return;
    const sid = cfg.getCurrentStoreId();
    const stObj = cfg.getCurrentStore ? cfg.getCurrentStore() : null;
    const storeName = stObj ? stObj.name : '';
    const board = getStoreBoard(sid);

    const titleEl = boardModalEl.querySelector('#wfMbTitle');
    if (titleEl) titleEl.textContent = `朝一候補リスト｜${storeName}`;

    const activeItems = board.items.filter(function (it) { return !it.taken; });
    const takenItems = board.items.filter(function (it) { return !!it.taken; });
    const isStale = !!(board.items.length > 0 && board.date && board.date < today());

    const staleHtml = isStale
      ? `<div class="wf-mb-stale">
          <span>過去日（${esc(board.date.slice(5).replace('-', '/'))}）の候補が残っています</span>
          <button type="button" class="small danger" data-mb-act="clear-all">全クリア</button>
        </div>`
      : '';

    const summaryHtml = `
      <div class="wf-mb-summary">
        <div>
          <strong>${board.date ? esc(board.date) : '未設定'}</strong>
          <span style="color:var(--muted);margin-left:6px;">残り <strong style="color:#4ade80;">${activeItems.length}台</strong>${takenItems.length > 0 ? ` ／ 埋まり ${takenItems.length}台` : ''}</span>
        </div>
        <div class="wf-mb-actions-top">
          ${takenItems.length > 0 ? '<button type="button" class="small" data-mb-act="clear-taken">埋まり整理</button>' : ''}
          ${board.items.length > 0 ? '<button type="button" class="small danger" data-mb-act="clear-all">全クリア</button>' : ''}
        </div>
      </div>
    `;

    let listHtml = '';
    if (board.items.length === 0) {
      listHtml = `<div class="wf-mb-empty">
        候補台はまだ登録されていません。<br>
        「4. 狙い台予測」のランキング各行にある <strong>「朝一候補+」</strong> をタップすると、<br>
        機種をまたいで当日の優先候補リストを作成できます（最大${MAX_BOARD_ITEMS}台・店舗別管理）。
      </div>`;
    } else {
      if (activeItems.length > 0) {
        listHtml += `<div class="wf-mb-section-lbl"><span>狙い台 優先候補（上から優先順）</span><span>タップで空き台判別／実戦支援へ</span></div>`;
        listHtml += activeItems.map(function (it, idx) {
          const mName = resolveLatestMachineName(it);
          const isEditingMemo = (openMemoItemId === it.id);
          const memoBlock = isEditingMemo
            ? `<div class="wf-mb-memo-edit">
                <input type="text" id="wfMbMemoIn_${esc(it.id)}" maxlength="40" placeholder="メモ（例: 抽選20番以内 / 本命）" value="${esc(it.memo || '')}">
                <button type="button" class="small primary" data-mb-act="save-memo" data-id="${esc(it.id)}">保存</button>
              </div>`
            : (it.memo ? `<div class="wf-mb-memo-view">メモ: ${esc(it.memo)}</div>` : '');
          return `
            <div class="wf-mb-card ${idx === 0 ? 'first' : ''}">
              <div class="wf-mb-top">
                <div class="wf-mb-left">
                  <div class="wf-mb-main-title">
                    <span class="wf-mb-rank-pill">第${idx + 1}候補</span>
                    <span>${esc(shortMachName(mName))} <strong>#${it.unit}</strong></span>
                    ${it.pos ? `<span class="badge short">${esc(it.pos)}</span>` : ''}
                  </div>
                  ${it.reason ? `<div class="wf-mb-reason">${esc(it.reason)}</div>` : ''}
                </div>
                ${it.score !== null && it.score !== undefined ? `<div class="wf-mb-score">${it.score}<span style="font-size:10px;color:var(--muted);font-weight:600;">pt</span></div>` : ''}
              </div>
              ${memoBlock}
              <div class="wf-mb-btns">
                <div class="wf-mb-btn-grp">
                  <button type="button" class="small" data-mb-act="up" data-id="${esc(it.id)}" ${idx === 0 ? 'disabled' : ''} title="優先順位を上げる">▲</button>
                  <button type="button" class="small" data-mb-act="down" data-id="${esc(it.id)}" ${idx === activeItems.length - 1 ? 'disabled' : ''} title="優先順位を下げる">▼</button>
                  <button type="button" class="small" data-mb-act="toggle-memo" data-id="${esc(it.id)}">${isEditingMemo ? '閉じる' : 'メモ'}</button>
                  <button type="button" class="small" data-mb-act="del" data-id="${esc(it.id)}" title="削除">×</button>
                </div>
                <div class="wf-mb-btn-grp">
                  <button type="button" class="small warn" data-mb-act="mark-taken" data-id="${esc(it.id)}">埋まり</button>
                  <button type="button" class="small primary-soft" data-mb-act="go-est" data-id="${esc(it.id)}">判別へ →</button>
                  <button type="button" class="small success" data-mb-act="go-sup" data-id="${esc(it.id)}">実戦へ →</button>
                </div>
              </div>
            </div>
          `;
        }).join('');
      } else {
        listHtml += `<div class="alert warn">未確保の候補がすべて「埋まり」になりました。必要に応じて下の埋まり台を復帰するか、ランキングから追加してください。</div>`;
      }

      if (takenItems.length > 0) {
        listHtml += `<div class="wf-mb-section-lbl"><span>埋まり（消し込み済み・${takenItems.length}台）</span><span>誤タップは「復帰」で戻せます</span></div>`;
        listHtml += takenItems.map(function (it) {
          const mName = resolveLatestMachineName(it);
          return `
            <div class="wf-mb-card taken">
              <div class="wf-mb-top">
                <div class="wf-mb-left">
                  <div class="wf-mb-main-title">
                    <span>${esc(shortMachName(mName))} <strong>#${it.unit}</strong></span>
                    ${it.pos ? `<span class="badge short">${esc(it.pos)}</span>` : ''}
                  </div>
                </div>
                <div class="wf-mb-btn-grp">
                  <button type="button" class="small primary-soft" data-mb-act="restore" data-id="${esc(it.id)}">復帰</button>
                  <button type="button" class="small danger" data-mb-act="del" data-id="${esc(it.id)}">削除</button>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    const bodyEl = boardModalEl.querySelector('#wfMbBody');
    bodyEl.innerHTML = staleHtml + summaryHtml + listHtml;

    bodyEl.querySelectorAll('[data-mb-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const act = btn.getAttribute('data-mb-act');
        const id = btn.getAttribute('data-id');
        handleBoardAction(act, id);
      });
    });

    if (openMemoItemId) {
      const inp = document.getElementById('wfMbMemoIn_' + openMemoItemId);
      if (inp) {
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleBoardAction('save-memo', openMemoItemId);
          }
        });
        try { inp.focus({ preventScroll: true }); } catch (e) {}
      }
    }
  }

  function handleBoardAction(act, id) {
    if (!cfg) return;
    const sid = cfg.getCurrentStoreId();
    const board = getStoreBoard(sid);

    if (act === 'clear-all') {
      if (!confirm('この店舗の朝一候補リストをすべてクリアしますか？')) return;
      openMemoItemId = null;
      setStoreBoard(sid, { date: '', items: [] });
      onBoardMutated();
      toast('朝一候補リストをクリアしました');
      return;
    }
    if (act === 'clear-taken') {
      board.items = board.items.filter(function (it) { return !it.taken; });
      setStoreBoard(sid, board);
      onBoardMutated();
      toast('埋まり済みの台を整理しました');
      return;
    }

    const idx = board.items.findIndex(function (it) { return it.id === id; });
    if (idx < 0) return;
    const item = board.items[idx];

    if (act === 'del') {
      board.items.splice(idx, 1);
      if (openMemoItemId === id) openMemoItemId = null;
      setStoreBoard(sid, board);
      onBoardMutated();
      return;
    }
    if (act === 'mark-taken') {
      item.taken = true;
      if (openMemoItemId === id) openMemoItemId = null;
      // 埋まり項目は末尾へ移動
      board.items.splice(idx, 1);
      board.items.push(item);
      setStoreBoard(sid, board);
      onBoardMutated();
      toast(`#${item.unit} を「埋まり」へ移動しました`);
      return;
    }
    if (act === 'restore') {
      item.taken = false;
      board.items.splice(idx, 1);
      const firstTakenIdx = board.items.findIndex(function (x) { return !!x.taken; });
      if (firstTakenIdx >= 0) board.items.splice(firstTakenIdx, 0, item);
      else board.items.push(item);
      setStoreBoard(sid, board);
      onBoardMutated();
      toast(`#${item.unit} を候補へ復帰しました`);
      return;
    }
    if (act === 'up' || act === 'down') {
      const actives = board.items.filter(function (x) { return !x.taken; });
      const takens = board.items.filter(function (x) { return !!x.taken; });
      const aIdx = actives.findIndex(function (x) { return x.id === id; });
      if (aIdx < 0) return;
      const swapIdx = act === 'up' ? aIdx - 1 : aIdx + 1;
      if (swapIdx < 0 || swapIdx >= actives.length) return;
      const tmp = actives[aIdx];
      actives[aIdx] = actives[swapIdx];
      actives[swapIdx] = tmp;
      board.items = actives.concat(takens);
      setStoreBoard(sid, board);
      onBoardMutated();
      return;
    }
    if (act === 'toggle-memo') {
      openMemoItemId = (openMemoItemId === id) ? null : id;
      renderMorningBoardBody();
      return;
    }
    if (act === 'save-memo') {
      const inp = document.getElementById('wfMbMemoIn_' + id);
      item.memo = inp ? String(inp.value || '').trim().slice(0, 40) : '';
      openMemoItemId = null;
      setStoreBoard(sid, board);
      renderMorningBoardBody();
      toast('メモを保存しました');
      return;
    }
    if (act === 'go-est') {
      const stObj = cfg.getCurrentStore ? cfg.getCurrentStore() : null;
      const mName = resolveLatestMachineName(item);
      const params = new URLSearchParams();
      if (stObj && stObj.name) params.set('store', stObj.name);
      if (mName) params.set('machine', mName);
      params.set('unit', String(item.unit));
      global.location.href = 'estimator.html?' + params.toString();
      return;
    }
    if (act === 'go-sup') {
      const stObj = cfg.getCurrentStore ? cfg.getCurrentStore() : null;
      const mName = resolveLatestMachineName(item);
      const params = new URLSearchParams();
      params.set('from', 'board');
      if (stObj && stObj.name) params.set('store', stObj.name);
      if (mName) params.set('machine', mName);
      params.set('unit', String(item.unit));
      global.location.href = 'support.html?' + params.toString();
    }
  }

  function onBoardMutated() {
    updateBoardTriggerButton();
    if (boardModalEl && boardModalEl.classList.contains('open')) {
      renderMorningBoardBody();
    }
    if (cfg && typeof cfg.onBoardChanged === 'function') {
      cfg.onBoardChanged();
    }
  }

  function openMorningBoard() {
    injectStyles();
    const el = ensureBoardModal();
    openMemoItemId = null;
    renderMorningBoardBody();
    el.classList.add('open');
  }

  function closeMorningBoard() {
    openMemoItemId = null;
    if (boardModalEl) boardModalEl.classList.remove('open');
  }

  function getMachinePinCount(sid, mid) {
    if (!sid || !mid) return 0;
    const b = getStoreBoard(sid);
    return b.items.filter(function (it) { return it.machineId === mid; }).length;
  }

  function clearMachinesPins(sid, midList) {
    if (!sid || !Array.isArray(midList) || midList.length === 0) return 0;
    const midSet = new Set(midList.filter(Boolean));
    if (midSet.size === 0) return 0;
    const b = getStoreBoard(sid);
    const before = b.items.length;
    if (before === 0) return 0;
    const nextItems = b.items.filter(function (it) { return !midSet.has(it.machineId); });
    const removed = before - nextItems.length;
    if (removed > 0) {
      b.items = nextItems;
      setStoreBoard(sid, b);
      updateBoardTriggerButton();
      if (boardModalEl && boardModalEl.classList.contains('open')) {
        renderMorningBoardBody();
      }
      if (cfg && typeof cfg.onBoardChanged === 'function') cfg.onBoardChanged();
    }
    return removed;
  }

  function purgeStore(sid) {
    if (!sid) return;
    const all = loadBoardStore();
    if (all.byStore && all.byStore[sid]) {
      delete all.byStore[sid];
      saveBoardStore(all);
    }
    updateBoardTriggerButton();
  }

  function init(options) {
    cfg = options || {};
    injectStyles();
    updateBoardTriggerButton();
    global.addEventListener('storage', function (e) {
      if (e && e.key === storageKey()) {
        updateBoardTriggerButton();
        if (boardModalEl && boardModalEl.classList.contains('open')) {
          renderMorningBoardBody();
        }
        if (cfg && typeof cfg.onBoardChanged === 'function') cfg.onBoardChanged();
      }
    });
  }

  global.SlotWorkflowHelper = {
    version: VERSION,
    getStorageKey: storageKey,
    init: init,
    getDailyChecklistItems: getDailyChecklistItems,
    getNextUnregisteredMachine: getNextUnregisteredMachine,
    renderBulkChecklist: renderBulkChecklist,
    syncBulkCommitNextButton: syncBulkCommitNextButton,
    isPinned: isPinned,
    getBoardCounts: getBoardCounts,
    updateBoardTriggerButton: updateBoardTriggerButton,
    togglePinFromPredict: togglePinFromPredict,
    openMorningBoard: openMorningBoard,
    closeMorningBoard: closeMorningBoard,
    getMachinePinCount: getMachinePinCount,
    clearMachinesPins: clearMachinesPins,
    purgeStore: purgeStore
  };
})(window);
