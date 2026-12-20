/* machine-info.js v3.4.7 - 共通「台情報（スペック一覧・時給目安・回数早見・現在値連動・外部検索）」モーダル */
(function (global) {
  'use strict';

  const MODAL_ID = 'slotMachineInfoModal';
  const STYLE_ID = 'slotMachineInfoStyle';

  const VOL_LABELS = {
    mild: 'マイルド',
    standard: '標準',
    wild: '荒波'
  };

  const LABEL_SHORT_MAP = {
    grape: 'ブドウ',
    soloReg: '単独REG',
    cherReg: 'チェリーREG',
    nonDupCherry: '非重複チェリー',
    soloBig: '単独BIG',
    cherBig: 'チェリーBIG',
    suika: 'スイカ合算',
    cherry: '中段チェリー',
    epBonus: 'エピボ',
    directAt: 'AT直撃',
    rizeCz: '上位CZ(利世)',
    lowReplay: '下段リプ',
    lowBell: '下段ベル',
    bell6: '共通6枚ベル',
    otomeBonus: '乙女ボナ',
    mikoHits: '巫女0pt→乙女AT',
    suikaExHits: '規定外スイカ当選',
    sokuHits: 'AT後即優出',
    comBell: '共通ベル',
    firstLyco: '1stリコリス',
    cz400Hit: '400G時CZ',
    chanceB: '強チャンス目B',
    shinoAt: '詩乃AT直撃',
    endCz: '確定CZ',
    suikaHit: '通常スイカSC',
    tenha: '天破の刻',
    tengHit: 'ハズレ天撃成功'
  };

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

  function normText(s) {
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

  function shortColLabel(f) {
    if (!f) return '';
    if (f.id && LABEL_SHORT_MAP[f.id]) return LABEL_SHORT_MAP[f.id];
    var s = String(f.label || '');
    s = s.replace(/（[^）]*）|\([^)]*\)/g, '');
    s = s.replace(/^うち/, '');
    s = s.replace(/回数$/, '');
    s = s.replace(/ボーナス初当り合算/, 'ボナ初当り');
    s = s.replace(/ボーナス初当り/, 'ボナ初当り');
    s = s.trim();
    return s || String(f.id || '');
  }

  function fmtDenom(val) {
    var n = Number(val);
    if (!isFinite(n) || n <= 0) return '-';
    if (n < 10) return '1/' + n.toFixed(2);
    return '1/' + n.toFixed(1);
  }

  function fmtRate(val) {
    var n = Number(val);
    if (!isFinite(n) || n < 0) return '-';
    return (n * 100).toFixed(1) + '%';
  }

  function fmtSignNum(n, suffix) {
    var num = Math.round(Number(n));
    if (!isFinite(num)) return '-';
    return (num > 0 ? '+' : '') + num.toLocaleString() + (suffix || '');
  }

  function calcHourlyYen(payout, isAType) {
    var p = Number(payout);
    if (!isFinite(p)) return null;
    var gPerH = isAType ? 750 : 550;
    var diffPerH = gPerH * 3 * (p - 100) / 100;
    var yen = Math.round((diffPerH * 20) / 10) * 10;
    return yen;
  }

  function fmtHourlyYen(yen) {
    if (yen === null || !isFinite(yen)) return '-';
    if (yen === 0) return '±0円/h';
    return (yen > 0 ? '+' : '') + yen.toLocaleString() + '円/h';
  }

  function isATypeSpec(spec, predictorMachine) {
    if (spec) return spec.mode === 'juggler' || spec.mode === 'custom_a' || spec.group === 'juggler' || spec.group === 'a_other';
    if (predictorMachine) return predictorMachine.ruleType === 'comb';
    return false;
  }

  function findNearestSettingInfo(obsDenom, denomArr, settings) {
    if (!isFinite(obsDenom) || obsDenom <= 0 || !Array.isArray(denomArr) || !Array.isArray(settings) || denomArr.length !== settings.length || denomArr.length === 0) {
      return null;
    }
    var bestIdx = -1;
    var bestErr = Infinity;
    var minIdx = 0, maxIdx = 0;
    var minD = Infinity, maxD = -Infinity;
    var isMonotonicDesc = true;

    for (var i = 0; i < denomArr.length; i++) {
      var d = Number(denomArr[i]);
      if (!isFinite(d) || d <= 0) continue;
      if (i > 0 && d > Number(denomArr[i - 1]) + 1e-6) isMonotonicDesc = false;
      if (d < minD) { minD = d; minIdx = i; }
      if (d > maxD) { maxD = d; maxIdx = i; }
      var err = Math.abs(Math.log(obsDenom / d));
      if (err < bestErr) {
        bestErr = err;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;

    var tag = '設定' + settings[bestIdx] + '付近';
    var tone = 'mid';
    if (isMonotonicDesc && denomArr.length >= 2) {
      var firstD = Number(denomArr[0]);
      var lastD = Number(denomArr[denomArr.length - 1]);
      if (obsDenom <= lastD * 0.999) {
        tag = '設定' + settings[denomArr.length - 1] + '以上';
        tone = 'high';
      } else if (obsDenom >= firstD * 1.001) {
        tag = '設定' + settings[0] + '以下';
        tone = 'low';
      } else if (Number(settings[bestIdx]) >= 4) {
        tone = 'high';
      } else if (bestIdx <= 1) {
        tone = 'low';
      }
    } else {
      if (obsDenom <= minD * 0.999) {
        tag = '設定' + settings[minIdx] + '超';
        tone = Number(settings[minIdx]) >= 4 ? 'high' : 'mid';
      } else if (obsDenom >= maxD * 1.001) {
        tag = '設定' + settings[maxIdx] + '以下';
        tone = 'low';
      } else if (Number(settings[bestIdx]) >= 4) {
        tone = 'high';
      }
    }
    return { bestIdx: bestIdx, tag: tag, tone: tone };
  }

  function resolveSpec(opts) {
    if (opts && opts.spec && Array.isArray(opts.spec.settings) && opts.spec.settings.length > 0) {
      return {
        spec: opts.spec,
        sourceLabel: opts.isCustom ? 'カスタム機種' : '標準マスター',
        isCustom: !!opts.isCustom
      };
    }

    var targetName = String((opts && opts.name) || (opts && opts.predictorMachine && opts.predictorMachine.name) || '').trim();
    if (!targetName) return { spec: null, sourceLabel: '詳細スペック未収録', isCustom: false };

    var targetNorm = normText(targetName);
    var stdMap = (global.SlotMachinesData && global.SlotMachinesData.MACHINES) || {};
    var stdList = Object.values(stdMap);
    var hitStd = stdList.find(function (m) { return m && m.name === targetName; })
      || stdList.find(function (m) { return m && m.name && normText(m.name) === targetNorm; });
    if (hitStd) {
      return { spec: hitStd, sourceLabel: '標準マスター', isCustom: false };
    }

    var isTest = !!(opts && opts.isTestEnv);
    var custKey = (isTest ? 'test_' : '') + 'neraidai_estimator_custom_machines_v1';
    try {
      var raw = localStorage.getItem(custKey);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          var custList = Object.values(parsed);
          var hitCust = custList.find(function (m) { return m && m.name && normText(m.name) === targetNorm; });
          if (hitCust && Array.isArray(hitCust.settings) && hitCust.settings.length > 0) {
            return { spec: hitCust, sourceLabel: 'カスタム機種', isCustom: true };
          }
        }
      }
    } catch (e) {}

    return { spec: null, sourceLabel: '詳細スペック未収録', isCustom: false };
  }

  function formatPredictorRuleLine(pm) {
    if (!pm) return '';
    var mg = Number(pm.minGames) || 3000;
    if (pm.ruleType === 'diff') {
      var dTh = (pm.diffThreshold !== undefined && pm.diffThreshold !== null && pm.diffThreshold !== '') ? Number(pm.diffThreshold) : 1500;
      var fTh = Number(pm.firstHitThreshold) || 0;
      var fPart = fTh > 0 ? (' ／ 初当り基準 1/' + fTh + '以下（不発AT・差枚なし代替）') : '';
      return mg.toLocaleString() + 'G〜 ／ 差枚 ' + fmtSignNum(dTh, '枚') + '以上' + fPart;
    }
    var cTh = Number(pm.combThreshold) || 135;
    var rTh = Number(pm.regThreshold) || 0;
    return mg.toLocaleString() + 'G〜 ／ 合算 1/' + cTh + '以下' + (rTh > 0 ? ('・REG 1/' + rTh + '以下') : '');
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + MODAL_ID + ' { z-index: 140; }',
      '#' + MODAL_ID + ' .modal { max-width: 500px; }',
      '.mi-meta-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin: -4px 0 10px 0; }',
      '.mi-pill { display: inline-block; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: rgba(148,163,184,0.16); color: var(--muted); border: 1px solid var(--border); }',
      '.mi-pill.std { background: rgba(56,189,248,0.14); color: var(--accent); border-color: rgba(56,189,248,0.45); }',
      '.mi-pill.custom { background: var(--green-bg); color: #4ade80; border-color: rgba(34,197,94,0.45); }',
      '.mi-pill.warn { background: var(--amber-bg); color: #fde68a; border-color: rgba(245,158,11,0.5); }',
      '.mi-quick-box { display: flex; flex-wrap: wrap; gap: 6px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; margin-bottom: 10px; font-size: 11px; color: var(--text); }',
      '.mi-quick-item strong { color: var(--accent); }',
      '.mi-cur-box { background: rgba(56,189,248,0.1); border: 1px solid rgba(56,189,248,0.42); border-radius: 8px; padding: 7px 10px; margin-bottom: 8px; font-size: 11px; color: var(--text); line-height: 1.5; }',
      '.mi-cur-head { font-weight: 800; color: var(--accent); margin-bottom: 2px; }',
      '.mi-cur-items { display: flex; flex-wrap: wrap; gap: 4px 10px; }',
      '.mi-cur-tag { display: inline-block; font-size: 10px; font-weight: 800; padding: 0 5px; border-radius: 4px; margin-left: 3px; }',
      '.mi-cur-tag.high { background: var(--green-bg); color: #4ade80; border: 1px solid rgba(34,197,94,0.45); }',
      '.mi-cur-tag.mid { background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.45); }',
      '.mi-cur-tag.low { background: var(--red-bg); color: #fca5a5; border: 1px solid rgba(239,68,68,0.45); }',
      '.mi-cur-note { font-size: 10px; color: var(--muted); margin-top: 4px; line-height: 1.4; }',
      '.mi-sec-title { font-size: 12px; font-weight: 800; color: var(--accent); margin: 0 0 6px 0; }',
      '.mi-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 6px; }',
      '.mi-table { width: 100%; border-collapse: collapse; font-size: 12px; min-width: 0; }',
      '.mi-table th, .mi-table td { padding: 6px 5px; text-align: right; border-bottom: 1px solid var(--border); white-space: nowrap; }',
      '.mi-table th { color: var(--muted); font-weight: 700; font-size: 11px; background: rgba(11,17,30,0.55); }',
      '.mi-table th:first-child, .mi-table td:first-child { text-align: center; font-weight: 800; }',
      '.mi-table tbody tr:last-child td { border-bottom: none; }',
      '.mi-th-sub { display: block; font-size: 9px; font-weight: 600; color: var(--muted); line-height: 1.15; }',
      '.mi-table td.mi-pay-pos { color: #4ade80; font-weight: 700; line-height: 1.25; }',
      '.mi-table td.mi-pay-neg { color: var(--text); font-weight: 600; line-height: 1.25; }',
      '.mi-pay-sub { display: block; font-size: 10px; font-weight: 600; color: var(--muted); margin-top: 1px; }',
      '.mi-pay-sub.pos { color: #86efac; }',
      '.mi-pay-sub.neg { color: #fca5a5; }',
      '.mi-table td.mi-hit-cell { background: rgba(56,189,248,0.22); color: #e0f2fe; font-weight: 800; box-shadow: inset 0 0 0 1px rgba(56,189,248,0.65); }',
      '.mi-table td.mi-hit-cell.high { background: rgba(34,197,94,0.2); color: #dcfce7; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.6); }',
      '.mi-table td.mi-hit-cell.low { background: rgba(239,68,68,0.18); color: #fee2e2; box-shadow: inset 0 0 0 1px rgba(239,68,68,0.55); }',
      '.mi-hourly-note { font-size: 10px; color: var(--muted); margin: 0 0 8px 0; line-height: 1.4; }',
      '.mi-details { background: var(--bg) !important; border: 1px solid var(--border) !important; border-radius: 8px !important; padding: 0 !important; margin: 0 0 8px 0 !important; overflow: hidden; }',
      '.mi-details > summary { padding: 8px 10px !important; font-size: 12px !important; font-weight: 700 !important; color: var(--accent) !important; list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between; user-select: none; }',
      '.mi-details > summary::-webkit-details-marker { display: none; }',
      '.mi-details > summary::after { content: "▸" !important; font-size: 13px !important; color: var(--muted) !important; }',
      '.mi-details[open] > summary::after { content: "▾" !important; color: var(--accent) !important; }',
      '.mi-details-body { padding: 0 8px 8px 8px; border-top: 1px solid rgba(46,61,86,0.75); }',
      '.mi-details-body .mi-table-wrap { margin-top: 8px; margin-bottom: 0; border-color: rgba(46,61,86,0.75); }',
      '.mi-guide-note { font-size: 10px; color: var(--muted); margin: 6px 0 0 0; line-height: 1.45; }',
      '.mi-pred-rule { background: rgba(56,189,248,0.09); border: 1px solid rgba(56,189,248,0.32); border-radius: 8px; padding: 7px 10px; margin-bottom: 8px; font-size: 11px; color: #bae6fd; line-height: 1.45; }',
      '.mi-empty-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 11px 12px; margin-bottom: 10px; font-size: 12px; color: var(--muted); line-height: 1.55; }',
      '.mi-note { font-size: 11px; color: var(--muted); line-height: 1.5; margin: 4px 0 0 0; }',
      '.mi-search-sec { margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--border); }',
      '.mi-search-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
      '.mi-search-btn { display: inline-flex; align-items: center; justify-content: center; text-align: center; text-decoration: none; padding: 10px 6px; border-radius: 8px; font-size: 12px; font-weight: 700; border: 1px solid var(--border); background: var(--card-alt); color: var(--text); touch-action: manipulation; }',
      '.mi-search-btn.primary { background: var(--accent-dark); border-color: rgba(56, 189, 248, 0.65); color: #fff; }',
      '.mi-search-btn:active { opacity: 0.78; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModal() {
    ensureStyle();
    var backdrop = document.getElementById(MODAL_ID);
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = MODAL_ID;
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = [
      '<div class="modal">',
      '  <h2>',
      '    <span id="miModalTitle" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;">台情報</span>',
      '    <button type="button" class="small" id="miCloseBtn">閉じる</button>',
      '  </h2>',
      '  <div id="miModalBody"></div>',
      '</div>'
    ].join('\n');

    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) close();
    });
    document.body.appendChild(backdrop);

    var closeBtn = document.getElementById('miCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', close);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) {
        close();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      }
    }, true);

    return backdrop;
  }

  function isOpen() {
    var el = document.getElementById(MODAL_ID);
    return !!(el && el.classList.contains('open'));
  }

  function close() {
    var el = document.getElementById(MODAL_ID);
    if (el) el.classList.remove('open');
  }

  function buildCountGuideHtml(spec, isAType, bigF, regF, denomCols) {
    var settings = spec.settings || [];
    if (settings.length === 0) return '';
    var refIdx = settings.indexOf(4);
    if (refIdx < 0) refIdx = Math.max(0, Math.floor(settings.length / 2));
    var refSetting = settings[refIdx];
    var steps = [1000, 2000, 3000, 4000];

    if (isAType && bigF && regF) {
      var bD = Number(bigF.denom[refIdx]);
      var rD = Number(regF.denom[refIdx]);
      if (!isFinite(bD) || bD <= 0 || !isFinite(rD) || rD <= 0) return '';
      var rowsA = steps.map(function (g) {
        var bCnt = Math.round(g / bD);
        var rCnt = Math.round(g / rD);
        var cCnt = Math.round(g * (1 / bD + 1 / rD));
        return '<tr>'
          + '<td>' + g.toLocaleString() + 'G</td>'
          + '<td>' + bCnt + '回</td>'
          + '<td>' + rCnt + '回</td>'
          + '<td><strong>' + cCnt + '回〜</strong></td>'
          + '</tr>';
      }).join('');
      return '<details class="mi-details">'
        + '<summary>設定' + escapeHtml(refSetting) + '基準の回数目安（1,000〜4,000G・シマ歩き用）</summary>'
        + '<div class="mi-details-body">'
        + '<div class="mi-table-wrap"><table class="mi-table">'
        + '<thead><tr><th>総G数</th><th>BIG目安</th><th>REG目安</th><th>合算目安</th></tr></thead>'
        + '<tbody>' + rowsA + '</tbody>'
        + '</table></div>'
        + '<p class="mi-guide-note">※設定' + escapeHtml(refSetting) + 'の理論平均回数です（2,000G未満は確率のブレが大きいため、目安を下回っても高設定の可能性は残ります）。</p>'
        + '</div></details>';
    }

    if (denomCols && denomCols.length > 0) {
      var validCols = denomCols.filter(function (f) {
        var d = Number(f.denom[refIdx]);
        return isFinite(d) && d > 0;
      });
      if (validCols.length === 0) return '';
      var ths = '<th>総G数</th>' + validCols.map(function (f) {
        return '<th>' + escapeHtml(shortColLabel(f)) + '目安</th>';
      }).join('');
      var rowsAt = steps.map(function (g) {
        var cells = validCols.map(function (f) {
          var d = Number(f.denom[refIdx]);
          var cnt = Math.round(g / d);
          return '<td><strong>' + cnt + '回〜</strong></td>';
        }).join('');
        return '<tr><td>' + g.toLocaleString() + 'G</td>' + cells + '</tr>';
      }).join('');
      return '<details class="mi-details">'
        + '<summary>設定' + escapeHtml(refSetting) + '基準の回数目安（1,000〜4,000G・シマ歩き用）</summary>'
        + '<div class="mi-details-body">'
        + '<div class="mi-table-wrap"><table class="mi-table">'
        + '<thead><tr>' + ths + '</tr></thead>'
        + '<tbody>' + rowsAt + '</tbody>'
        + '</table></div>'
        + '<p class="mi-guide-note">※設定' + escapeHtml(refSetting) + 'の通常時理論平均回数です（2,000G未満は確率のブレが大きいため、目安としてご活用ください）。</p>'
        + '</div></details>';
    }
    return '';
  }

  function buildSpecHtml(spec, sourceLabel, isCustom, predictorMachine, displayName, currentInputs) {
    var html = [];
    var isAType = isATypeSpec(spec, predictorMachine);

    // 1. Meta pills
    var catTxt = spec
      ? (spec.category || (isAType ? 'Aタイプ' : 'AT機'))
      : (predictorMachine ? (predictorMachine.ruleType === 'comb' ? 'Aタイプ' : 'AT機') : '');
    var srcCls = spec ? (isCustom ? 'custom' : 'std') : 'warn';
    var pills = [];
    if (catTxt) pills.push('<span class="mi-pill">' + escapeHtml(catTxt) + '</span>');
    pills.push('<span class="mi-pill ' + srcCls + '">' + escapeHtml(sourceLabel) + '</span>');
    if (spec && spec.archived) pills.push('<span class="mi-pill warn">アーカイブ</span>');
    html.push('<div class="mi-meta-row">' + pills.join('') + '</div>');

    if (spec) {
      // 2. Quick info bar (payout medals / ceiling & coinHold)
      var quickItems = [];
      if (spec.grapeCalc) {
        var gc = spec.grapeCalc;
        quickItems.push('<span class="mi-quick-item">獲得目安: <strong>BIG約' + (gc.bigMedals || 240) + '枚 / REG約' + (gc.regMedals || 96) + '枚</strong></span>');
        quickItems.push('<span class="mi-quick-item">小役払出: <strong>ブドウ' + (gc.grapePay || 8) + '枚 / チェリー' + (gc.cherryPay || 2) + '枚</strong></span>');
      } else if (spec.atSpec) {
        var as = spec.atSpec;
        if (as.ceiling) quickItems.push('<span class="mi-quick-item">天井目安: <strong>' + Number(as.ceiling).toLocaleString() + 'G</strong></span>');
        if (as.coinHold) quickItems.push('<span class="mi-quick-item">コイン持ち: <strong>約' + Number(as.coinHold).toFixed(1) + 'G/50枚</strong></span>');
        if (as.vol && VOL_LABELS[as.vol]) quickItems.push('<span class="mi-quick-item">荒波度: <strong>' + VOL_LABELS[as.vol] + '</strong></span>');
      }
      if (quickItems.length > 0) {
        html.push('<div class="mi-quick-box">' + quickItems.join('') + '</div>');
      }

      // 3. Prepare Basic Spec Table + Current Input Match (案2) + Hourly Yen (案3)
      var settings = spec.settings || [];
      var payouts = spec.payout || [];
      var primary = spec.primary || [];
      var bigF = isAType ? primary.find(function (f) { return f && f.id === 'big' && Array.isArray(f.denom); }) : null;
      var regF = isAType ? primary.find(function (f) { return f && f.id === 'reg' && Array.isArray(f.denom); }) : null;
      var denomCols = primary.filter(function (f) { return f && Array.isArray(f.denom) && f.denom.length === settings.length; });

      var curG = (currentInputs && isFinite(Number(currentInputs.games)) && Number(currentInputs.games) > 0)
        ? Math.round(Number(currentInputs.games))
        : 0;
      var curSummaryItems = [];
      var hitMap = {}; // colKey -> { bestIdx, tone }

      if (curG > 0) {
        if (isAType && bigF && regF) {
          var bRaw = currentInputs.big;
          var rRaw = currentInputs.reg;
          var bNum = (bRaw !== undefined && bRaw !== '' && bRaw !== null && isFinite(Number(bRaw))) ? Number(bRaw) : null;
          var rNum = (rRaw !== undefined && rRaw !== '' && rRaw !== null && isFinite(Number(rRaw))) ? Number(rRaw) : null;

          if (bNum !== null && bNum > 0) {
            var bObs = curG / bNum;
            var bInfo = findNearestSettingInfo(bObs, bigF.denom, settings);
            if (bInfo) {
              hitMap.big = bInfo;
              curSummaryItems.push('<span>BIG <strong>' + fmtDenom(bObs) + '</strong><span class="mi-cur-tag ' + bInfo.tone + '">' + escapeHtml(bInfo.tag) + '</span></span>');
            }
          }
          if (rNum !== null && rNum > 0) {
            var rObs = curG / rNum;
            var rInfo = findNearestSettingInfo(rObs, regF.denom, settings);
            if (rInfo) {
              hitMap.reg = rInfo;
              curSummaryItems.push('<span>REG <strong>' + fmtDenom(rObs) + '</strong><span class="mi-cur-tag ' + rInfo.tone + '">' + escapeHtml(rInfo.tag) + '</span></span>');
            }
          }
          if (bNum !== null && rNum !== null && (bNum + rNum) > 0) {
            var combArr = settings.map(function (st, i) {
              var bd = Number(bigF.denom[i]);
              var rd = Number(regF.denom[i]);
              return (bd > 0 && rd > 0) ? (1 / (1 / bd + 1 / rd)) : NaN;
            });
            var cObs = curG / (bNum + rNum);
            var cInfo = findNearestSettingInfo(cObs, combArr, settings);
            if (cInfo) {
              hitMap.comb = cInfo;
              curSummaryItems.push('<span>合算 <strong>' + fmtDenom(cObs) + '</strong><span class="mi-cur-tag ' + cInfo.tone + '">' + escapeHtml(cInfo.tag) + '</span></span>');
            }
          }
        } else {
          denomCols.forEach(function (f) {
            var raw = currentInputs[f.id];
            var vNum = (raw !== undefined && raw !== '' && raw !== null && isFinite(Number(raw))) ? Number(raw) : null;
            if (vNum !== null && vNum > 0) {
              var obs = curG / vNum;
              var info = findNearestSettingInfo(obs, f.denom, settings);
              if (info) {
                hitMap[f.id] = info;
                curSummaryItems.push('<span>' + escapeHtml(shortColLabel(f)) + ' <strong>' + fmtDenom(obs) + '</strong><span class="mi-cur-tag ' + info.tone + '">' + escapeHtml(info.tag) + '</span></span>');
              }
            }
          });
        }
      }

      if (curSummaryItems.length > 0) {
        html.push(
          '<div class="mi-cur-box">'
          + '<div class="mi-cur-head">現在の実測水準（単純照合・' + curG.toLocaleString() + 'G）</div>'
          + '<div class="mi-cur-items">' + curSummaryItems.join('') + '</div>'
          + '<div class="mi-cur-note">※実測確率に近い公表値の単純照合です。回転数やホール配分を加味した判断はメイン画面のベイズ推定を参照してください。</div>'
          + '</div>'
        );
      }

      html.push('<div class="mi-sec-title">■ 設定別 基本スペック＆時給目安</div>');
      if (isAType && bigF && regF) {
        var rowsA = settings.map(function (st, i) {
          var b = Number(bigF.denom[i]);
          var r = Number(regF.denom[i]);
          var comb = (b > 0 && r > 0) ? (1 / (1 / b + 1 / r)) : null;
          var pay = Number(payouts[i]);
          var payCls = isFinite(pay) && pay >= 100 ? 'mi-pay-pos' : 'mi-pay-neg';
          var hYen = calcHourlyYen(pay, true);
          var hCls = hYen !== null ? (hYen > 0 ? 'pos' : (hYen < 0 ? 'neg' : '')) : '';
          var bCls = (hitMap.big && hitMap.big.bestIdx === i) ? (' class="mi-hit-cell ' + hitMap.big.tone + '"') : '';
          var rCls = (hitMap.reg && hitMap.reg.bestIdx === i) ? (' class="mi-hit-cell ' + hitMap.reg.tone + '"') : '';
          var cCls = (hitMap.comb && hitMap.comb.bestIdx === i) ? (' class="mi-hit-cell ' + hitMap.comb.tone + '"') : '';
          return '<tr>'
            + '<td>' + escapeHtml(st) + '</td>'
            + '<td' + bCls + '>' + fmtDenom(b) + '</td>'
            + '<td' + rCls + '>' + fmtDenom(r) + '</td>'
            + '<td' + cCls + '><strong>' + fmtDenom(comb) + '</strong></td>'
            + '<td class="' + payCls + '">' + (isFinite(pay) ? pay.toFixed(1) + '%' : '-')
            + '<span class="mi-pay-sub ' + hCls + '">' + fmtHourlyYen(hYen) + '</span></td>'
            + '</tr>';
        }).join('');
        html.push(
          '<div class="mi-table-wrap"><table class="mi-table">'
          + '<thead><tr><th>設定</th><th>BIG</th><th>REG</th><th>合算</th><th>機械割<span class="mi-th-sub">(時給目安)</span></th></tr></thead>'
          + '<tbody>' + rowsA + '</tbody>'
          + '</table></div>'
        );
      } else {
        var ths = '<th>設定</th>'
          + denomCols.map(function (f) { return '<th>' + escapeHtml(shortColLabel(f)) + '</th>'; }).join('')
          + '<th>機械割<span class="mi-th-sub">(時給目安)</span></th>';
        var rowsAt = settings.map(function (st, i) {
          var pay = Number(payouts[i]);
          var payCls = isFinite(pay) && pay >= 100 ? 'mi-pay-pos' : 'mi-pay-neg';
          var hYen = calcHourlyYen(pay, false);
          var hCls = hYen !== null ? (hYen > 0 ? 'pos' : (hYen < 0 ? 'neg' : '')) : '';
          var cells = denomCols.map(function (f) {
            var hInfo = hitMap[f.id];
            var cAttr = (hInfo && hInfo.bestIdx === i) ? (' class="mi-hit-cell ' + hInfo.tone + '"') : '';
            return '<td' + cAttr + '>' + fmtDenom(f.denom[i]) + '</td>';
          }).join('');
          return '<tr><td>' + escapeHtml(st) + '</td>' + cells
            + '<td class="' + payCls + '">' + (isFinite(pay) ? pay.toFixed(1) + '%' : '-')
            + '<span class="mi-pay-sub ' + hCls + '">' + fmtHourlyYen(hYen) + '</span></td></tr>';
        }).join('');
        html.push(
          '<div class="mi-table-wrap"><table class="mi-table">'
          + '<thead><tr>' + ths + '</tr></thead>'
          + '<tbody>' + rowsAt + '</tbody>'
          + '</table></div>'
        );
      }

      var speedNote = isAType ? '750G/h' : '550G/h';
      html.push('<p class="mi-hourly-note">※時給目安は等価20スロ(50枚/千円)・持ちメダル・' + speedNote + '基準の理論値です。</p>');

      // 4. Collapsible Count Guide by Games (案1)
      var countGuideHtml = buildCountGuideHtml(spec, isAType, bigF, regF, denomCols);
      if (countGuideHtml) html.push(countGuideHtml);

      // 5. Collapsible Detail Probabilities (if present)
      var detailCols = (spec.details || []).filter(function (f) {
        if (!f || f.isTrial || f.isRateTrial) return false;
        return (Array.isArray(f.denom) && f.denom.length === settings.length)
          || (Array.isArray(f.rate) && f.rate.length === settings.length);
      });
      if (detailCols.length > 0) {
        var dThs = '<th>設定</th>' + detailCols.map(function (f) { return '<th>' + escapeHtml(shortColLabel(f)) + '</th>'; }).join('');
        var dRows = settings.map(function (st, i) {
          var cells = detailCols.map(function (f) {
            if (Array.isArray(f.rate)) return '<td>' + fmtRate(f.rate[i]) + '</td>';
            return '<td>' + fmtDenom(f.denom[i]) + '</td>';
          }).join('');
          return '<tr><td>' + escapeHtml(st) + '</td>' + cells + '</tr>';
        }).join('');
        var sumTxt = spec.mode === 'juggler'
          ? '詳細小役・内訳確率を見る（ブドウ・チェリー・BIG/REG内訳）'
          : '詳細項目・小役確率を見る（' + detailCols.length + '項目）';
        html.push(
          '<details class="mi-details">'
          + '<summary>' + escapeHtml(sumTxt) + '</summary>'
          + '<div class="mi-details-body">'
          + '<div class="mi-table-wrap"><table class="mi-table">'
          + '<thead><tr>' + dThs + '</tr></thead>'
          + '<tbody>' + dRows + '</tbody>'
          + '</table></div>'
          + '</div></details>'
        );
      }

      // 6. Predictor rule line (when opened from index.html)
      if (predictorMachine) {
        html.push('<div class="mi-pred-rule"><strong>狙い台予測の高挙動基準:</strong> ' + escapeHtml(formatPredictorRuleLine(predictorMachine)) + '</div>');
      }

      // 7. Spec note
      if (spec.note) {
        html.push('<p class="mi-note">' + escapeHtml(spec.note) + '</p>');
      }
    } else {
      // Unregistered machine fallback
      var ruleHtml = predictorMachine
        ? ('<div style="margin-top:6px;color:#bae6fd;"><strong>狙い台予測の高挙動基準:</strong> ' + escapeHtml(formatPredictorRuleLine(predictorMachine)) + '</div>')
        : '';
      html.push(
        '<div class="mi-empty-box">'
        + '詳細スペック（設定1〜6の確率表）は未収録です。'
        + ruleHtml
        + '<div style="margin-top:6px;font-size:11px;">※空き台判別の「＋機種管理」でカスタム機種として登録すると、ここにも設定別スペックが表示されます。</div>'
        + '</div>'
      );
    }

    // 8. Google Search buttons (2 purposes)
    var qBase = displayName || 'パチスロ';
    var qAnal = isAType ? (qBase + ' スロット 解析 打ち方') : (qBase + ' スロット 解析 打ち方 天井');
    var qProd = isAType ? (qBase + ' スロット プレミア 告知 演出') : (qBase + ' スロット 終了画面 示唆 トロフィー');
    var urlAnal = 'https://www.google.com/search?q=' + encodeURIComponent(qAnal);
    var urlProd = 'https://www.google.com/search?q=' + encodeURIComponent(qProd);

    var isOfflineNow = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var offNote = isOfflineNow
      ? '<div style="font-size:11px;color:#fde68a;margin-bottom:6px;">※現在オフラインのため外部Google検索は通信復帰後にご利用ください（上のスペック表はオフライン閲覧可）。</div>'
      : '';
    html.push(
      '<div class="mi-search-sec">'
      + '<div class="mi-sec-title">■ さらに詳しく調べる（Google検索・要通信）</div>'
      + offNote
      + '<div class="mi-search-grid">'
      + '<a class="mi-search-btn primary" href="' + escapeHtml(urlAnal) + '" target="_blank" rel="noopener noreferrer">解析・打ち方 ↗</a>'
      + '<a class="mi-search-btn" href="' + escapeHtml(urlProd) + '" target="_blank" rel="noopener noreferrer">演出・プレミア・示唆 ↗</a>'
      + '</div>'
      + '</div>'
    );

    return html.join('\n');
  }

  function open(opts) {
    var backdrop = ensureModal();
    var res = resolveSpec(opts || {});
    var displayName = String(
      (res.spec && res.spec.name)
      || (opts && opts.name)
      || (opts && opts.predictorMachine && opts.predictorMachine.name)
      || '台情報'
    );

    var titleEl = document.getElementById('miModalTitle');
    var bodyEl = document.getElementById('miModalBody');
    if (titleEl) titleEl.textContent = displayName;
    if (bodyEl) {
      bodyEl.innerHTML = buildSpecHtml(
        res.spec,
        res.sourceLabel,
        res.isCustom,
        opts && opts.predictorMachine,
        displayName,
        opts && opts.currentInputs
      );
    }
    backdrop.classList.add('open');
  }

  global.SlotMachineInfo = {
    open: open,
    close: close,
    isOpen: isOpen
  };
})(window);
