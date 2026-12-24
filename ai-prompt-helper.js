/* ai-prompt-helper.js v3.4.8-r10 - 外部AI検証・振り返りプロンプト生成モジュール（標準／抑制 2モード切替） */
(function (global) {
  'use strict';

  const MODAL_ID = 'slotAiPromptModal';
  const STYLE_ID = 'slotAiPromptStyle';

  // === プロンプト定型テンプレート（微調整はここだけ編集すればOK） ===
  const TEMPLATES = {
    predict: {
      standard: {
        label: '標準（検証・提案あり）',
        desc: '環境評価・各候補の強み/弱み・見落としやすい罠や反論材料・当日朝の優先順位づけと早期見切り観点まで整理します（特定1台の断定・外部知識の補完は禁止）。',
        header: [
          'あなたは冷静なデータ検証担当です。以下のパチスロ狙い台予測データを確認し、候補台の「根拠の強さ」と「見落とし・過信リスク（反論材料）」を整理してください。',
          '',
          '【厳守ルール】',
          '1. 提示した数値のみを根拠にし、機種スペック・特定ホールの噂・一般的な攻略論を推測で混ぜないこと。',
          '2. 特定の1台を「これを打つべき」と断定せず、各候補の採用根拠と懸念点を対等に並べること。',
          '3. サンプル数が少ない項目（有効データ20〜30台未満、単台3件未満など）は過大評価しないよう明確に警告すること。',
          '4. 出力は以下の4見出し・全体600字程度で簡潔にまとめること。'
        ],
        footer: [
          '【出力形式】',
          '1. 予測日の環境評価（そもそも狙いに行く妥当性があるか）',
          '2. 候補ごとの強みと弱み（バックテスト結果との整合・サンプル不足の指摘を含む）',
          '3. 順位づけで見落としやすい罠・反論材料（例：機能していないファクターへの依存など）',
          '4. 当日朝の優先順位づけ・早期見切りで確認すべき観点（最大3点）'
        ]
      },
      strict: {
        label: '抑制（事実解説のみ）',
        desc: '数値が示す事実とデータ不足・制約事項だけを平易に整理します（評価語・行動提案を全面除外）。',
        header: [
          'あなたは実戦データの数値解説担当です。以下のパチスロ狙い台予測データを読み取り、全体環境・上位候補の根拠・データ不足の箇所を事実ベースで整理してください。',
          '',
          '【厳守ルール】',
          '1. 提示した数値のみを使い、機種スペック・特定ホールの噂・一般的な攻略論などの外部知識を一切補完しないこと。',
          '2. どの台を打つべきか、優先順位づけ、当日の行動提案や助言は書かないこと（最終判断は利用者が行う）。',
          '3. 断定的な評価語（「本命」「狙い目」「おすすめ」「危険」等）や脚色を使わず、数値が示す事実だけを平易な日本語で説明すること。',
          '4. 統計上の制約（有効データ20〜30台未満、単台3件未満、バックテストで非有効とされた項目への依存）に該当する数値がある場合のみ、事実として併記すること。',
          '5. 出力は以下の3見出し・全体400〜500字程度で簡潔にまとめること。'
        ],
        footer: [
          '【出力形式】',
          '1. 全体環境の整理',
          '2. 上位候補ごとの根拠とバックテストとの整合',
          '3. データ不足・未確認の箇所'
        ]
      }
    },
    log: {
      standard: {
        label: '標準（検証・提案あり）',
        desc: '実力とヒキの切り分け・最優先で潰すべきロス要因・過信注意点・次期間に検証すべき具体的アクションまで整理します（外部知識の補完・迎合は禁止）。',
        header: [
          'あなたは客観的なデータ監査役です。以下のパチスロ実戦収支サマリーを分析し、立ち回りの癖・再現性の低い勝ち方・次期間の改善点を整理してください。',
          '',
          '【厳守ルール】',
          '1. 提示した数値のみを根拠にし、機種解析・ホール傾向・オカルト等の外部知識を推測で補完しないこと。',
          '2. ユーザーを持ち上げたり過度に慰めたりせず、データ上の弱点や偏りをフラットに指摘すること。',
          '3. 期待機械割には「出た台ほど高く判定されやすい事後バイアス」が含まれる前提で解釈すること。',
          '4. 出力は以下の4見出し・各3点以内（全体600字程度）で簡潔にまとめること。'
        ],
        footer: [
          '【出力形式】',
          '1. 現在の成績評価（実力とヒキの切り分け）',
          '2. 最優先で潰すべきロス要因（タグ別・4象限・ヤメ時から）',
          '3. サンプル不足や事後バイアスで過信してはいけない点',
          '4. 次期間に検証すべき具体的アクション（最大3点）'
        ]
      },
      strict: {
        label: '抑制（事実解説のみ）',
        desc: '実測値の要約・内訳の偏り・データ解釈上の制限事項のみを平易に整理します（提案・評価語を除外）。',
        header: [
          'あなたは実戦データの数値解説担当です。以下のパチスロ収支ログ集計データを読み取り、数値が示している事実と解釈上の制限事項を整理してください。',
          '',
          '【厳守ルール】',
          '1. 提示した数値のみを使い、機種仕様・ホール傾向・一般的な攻略論などの外部知識を一切補完しないこと。',
          '2. 押し引きの判断、次回の立ち回り提案、行動の助言（「〜すべき」「〜を減らそう」等）は書かないこと（最終判断は利用者が行う）。',
          '3. 断定的な評価語（「優秀」「危険」「素晴らしい」「甘い」等）や感情的な励まし・脚色を使わず、数値が示す事実だけを平易な日本語で説明すること。',
          '4. 統計上の制約（試行回数・照合件数の不足、期待機械割の事後バイアス等）に該当する点がある場合のみ、事実として併記すること。',
          '5. 出力は以下の3見出し・各3点以内（全体400〜500字程度）で簡潔にまとめること。'
        ],
        footer: [
          '【出力形式】',
          '1. 実測値の要約（何が起きているか）',
          '2. 内訳の特徴（プラス要因とマイナス要因の偏り）',
          '3. データ解釈上の制限事項（サンプル規模・事後バイアスで断定できない範囲）'
        ]
      }
    }
  };

  let currentKind = null;    // 'predict' | 'log'
  let currentMode = 'standard'; // 'standard' | 'strict'
  let currentPayload = null;
  let currentOnToast = null;

  function fmtSign(val, unit) {
    if (val === null || val === undefined || !isFinite(Number(val))) return '-';
    const n = Math.round(Number(val));
    return (n > 0 ? '+' : '') + n.toLocaleString() + (unit || '');
  }

  function fmtPct(val, digits) {
    if (val === null || val === undefined || !isFinite(Number(val))) return '-';
    return (Number(val) * 100).toFixed(digits === undefined ? 1 : digits) + '%';
  }

  function buildPredictDataBlock(d) {
    const lines = [];
    lines.push('【予測条件・全体環境】');
    lines.push(`- 対象: 対象店舗（名称マスク済） / ${d.machineName || '不明機種'}（予測日: ${d.predDate || '-'} / 日区分: ${d.predDayTypeLabel || '-'} / 取材タグ: ${d.eventTag || 'なし'}）`);
    lines.push(`- 集計範囲: ${d.periodLabel || '全期間'}${d.specialDayOnly ? '（特定日のみ）' : ''}（全${d.totalRecs || 0}件 / 有効データ ${d.validRecs || 0}台 / 時間減衰: ${d.decayLabel || 'OFF'}）`);

    if ((d.validRecs || 0) < 30) {
      lines.push(`- ※サンプル規模注意: 有効データ数が ${d.validRecs || 0}台（30台未満）のため、一時的な出玉の偏りがスコアに強く出る段階です。`);
    }

    if (d.sameDayType && d.sameDayType.count >= 3) {
      const sd = d.sameDayType;
      const rateTxt = sd.valid > 0 ? `${(sd.high / sd.valid * 100).toFixed(1)}%（${sd.high}/${sd.valid}台）` : '-';
      lines.push(`- 同日区分（${d.predDayTypeLabel}）実績: ${sd.count}台 / 平均差枚 ${fmtSign(sd.avgDiff, '枚')} / 高挙動率 ${rateTxt}`);
    } else {
      lines.push(`- 同日区分（${d.predDayTypeLabel}）実績: データ不足（${d.sameDayType ? d.sameDayType.count : 0}台）`);
    }

    if (d.eventTag && d.eventTagStats && d.eventTagStats.count >= 3) {
      const et = d.eventTagStats;
      const rateTxt = et.valid > 0 ? `${(et.high / et.valid * 100).toFixed(1)}%（${et.high}/${et.valid}台）` : '-';
      lines.push(`- 取材「${d.eventTag}」過去実績: ${et.days}日 / ${et.count}台 / 平均差枚 ${fmtSign(et.avgDiff, '枚')} / 高挙動率 ${rateTxt}`);
    }

    if (d.dateDigitStats && d.dateDigitStats.valid >= 4) {
      const dd = d.dateDigitStats;
      const rateTxt = `${(dd.high / dd.valid * 100).toFixed(1)}%（${dd.high}/${dd.valid}台）`;
      lines.push(`- 日付末尾「${dd.digit}のつく日」実績: 高挙動率 ${rateTxt}`);
    }

    const sueTxt = d.sueRate > 0 ? fmtPct(d.sueRate, 0) : 'データ不足';
    const ageTxt = d.ageRate > 0 ? fmtPct(d.ageRate, 0) : 'データ不足';
    const negTxt = d.negRate > 0 ? fmtPct(d.negRate, 0) : 'データ不足';
    lines.push(`- 全体傾向（補正後）: ベース高挙動率 ${fmtPct(d.basePriorRate, 1)} / 据え置き率 ${sueTxt} / 上げ率 ${ageTxt} / 凹み上げ率 ${negTxt}`);

    lines.push('- 過去バックテスト（答え合わせ）:');
    if (d.backtest && d.backtest.testedDays > 0) {
      const bt = d.backtest;
      const top1Pt = (bt.top1Rate !== null && bt.baseRate !== null) ? ((bt.top1Rate - bt.baseRate) * 100) : null;
      const top3Pt = (bt.top3Rate !== null && bt.baseRate !== null) ? ((bt.top3Rate - bt.baseRate) * 100) : null;
      lines.push(`  ・検証日数: ${bt.testedDays}日 / 全体ベース高挙動率 ${fmtPct(bt.baseRate, 1)}（${bt.baseHigh}/${bt.baseValid}台）`);
      if (bt.top3Valid > 0 && bt.top3Rate !== null) {
        lines.push(`  ・予測上位3台の高挙動率: ${fmtPct(bt.top3Rate, 1)}（${bt.top3High}/${bt.top3Valid}台・ベース比 ${top3Pt >= 0 ? '+' : ''}${top3Pt.toFixed(1)}pt）`);
      } else if (bt.top1Valid > 0 && bt.top1Rate !== null) {
        lines.push(`  ・予測1位の高挙動率: ${fmtPct(bt.top1Rate, 1)}（${bt.top1High}/${bt.top1Valid}台・ベース比 ${top1Pt >= 0 ? '+' : ''}${top1Pt.toFixed(1)}pt）`);
      }
      lines.push(`  ・有効ファクター上位（有効5件以上・ベース比1.1倍以上）: ${bt.effectiveFactors.length > 0 ? bt.effectiveFactors.join('、') : '該当なし（または検証件数不足）'}`);
      lines.push(`  ・機能していないファクター（有効5件以上・ベース比0.95倍未満）: ${bt.weakFactors.length > 0 ? bt.weakFactors.join('、') : '該当なし（または検証件数不足）'}`);
    } else {
      lines.push(`  ・未実施（検証には4稼働日以上のデータが必要・現在 ${d.availableDays || 0}日分）`);
    }

    lines.push('');
    const cands = Array.isArray(d.candidates) ? d.candidates : [];
    lines.push(`【予測上位候補（上位${cands.length}台）】`);
    if (cands.length === 0) {
      lines.push('- 候補台なし');
    } else {
      cands.forEach(function (c, i) {
        const relTxt = c.relLabel ? String(c.relLabel).replace(/^信頼(?:度)?[:：]\s*/, '') : '-';
        lines.push(`${i + 1}. ${c.unit}番台（${c.pos || '-'} / スコア ${c.score} / 信頼度: ${relTxt} / 有効${c.validN}件・記録${c.n}日分）`);
        lines.push(`   ・加点根拠: ${(c.reasons && c.reasons.length > 0) ? c.reasons.join('、') : '特記根拠なし'}`);
      });
    }
    return lines.join('\n');
  }

  function buildLogDataBlock(d) {
    const lines = [];
    lines.push('【対象データ（収支ログ集計・金額/実店舗名/メモ除外済）】');
    lines.push(`- 集計条件: ${d.conditionLabel || '全期間 / 全レート / 全店舗 / 全機種'}`);
    if ((d.count || 0) < 5) {
      lines.push(`- ※サンプル極小注意: 対象稼働が ${d.count || 0}戦のみのため、傾向や勝率の数値は参考段階です。`);
    }
    lines.push(`- 基本成績: ${d.count || 0}戦 / 総自力 ${(d.totalGames || 0).toLocaleString()}G / 勝率 ${d.winRate || '-'}`);
    lines.push(`- 実差枚: ${fmtSign(d.totalDiff, '枚')}（実機械割 ${d.actualRate || '-'} / 最大ドローダウン ${d.maxDdDiff < 0 ? fmtSign(d.maxDdDiff, '枚') : '0枚'} / 最大連勝${d.maxWinStreak || 0}・連敗${d.maxLossStreak || 0}）`);

    if (d.expCount > 0) {
      lines.push(`- 理論期待差枚（入力済 ${d.expCount}戦）: ${fmtSign(d.totalExpDiff, '枚')}（期待値プラス稼働率 ${d.expPosRate || '-'} / ヒキ乖離 ${fmtSign(d.totalLuckDiff, '枚')}）`);
      const q = d.quad || { pp: { n: 0, diff: 0 }, pm: { n: 0, diff: 0 }, mp: { n: 0, diff: 0 }, mm: { n: 0, diff: 0 } };
      lines.push('- 4象限内訳（期待割100%基準）:');
      lines.push(`  ・理想（期待＋×勝）: ${q.pp.n}回（${fmtSign(q.pp.diff, '枚')}）`);
      lines.push(`  ・下振れ（期待＋×負）: ${q.pm.n}回（${fmtSign(q.pm.diff, '枚')}）`);
      lines.push(`  ・ヒキ勝（期待－×勝）: ${q.mp.n}回（${fmtSign(q.mp.diff, '枚')}）`);
      lines.push(`  ・要改善（期待－×負）: ${q.mm.n}回（${fmtSign(q.mm.diff, '枚')}）`);
    } else {
      lines.push('- 理論期待差枚・4象限: 期待機械割/自力Gの入力ログなし');
    }

    if (d.closing && d.closing.matched > 0) {
      const cl = d.closing;
      const validTot = cl.high + cl.low;
      const tsumoTxt = validTot > 0 ? `${(cl.high / validTot * 100).toFixed(1)}%（${cl.high}/${validTot}台）` : '-';
      const earlyTxt = cl.highWithG > 0 ? `${Math.round(cl.earlyCnt / cl.highWithG * 100)}%（${cl.earlyCnt}/${cl.highWithG}）` : '-';
      const overTxt = cl.lowWithG > 0 ? `${Math.round(cl.overstayCnt / cl.lowWithG * 100)}%（${cl.overstayCnt}/${cl.lowWithG}）` : '-';
      lines.push(`- 閉店データ照合（照合済 ${cl.matched}台）:`);
      lines.push(`  ・ツモ率（閉店高挙動）: ${tsumoTxt}`);
      lines.push(`  ・ヤメ時妥当性（自力Gあり高${cl.highWithG}/低${cl.lowWithG}）: 早見切り率 ${earlyTxt} / 粘りすぎ率 ${overTxt} / 他者区間平均差枚 ${cl.otherDiffCnt > 0 ? fmtSign(cl.avgOtherDiff, '枚') + '（' + cl.otherDiffCnt + '戦）' : '-'}`);
    } else {
      lines.push('- 閉店データ照合: 該当データなし');
    }

    if (Array.isArray(d.tags) && d.tags.length > 0) {
      lines.push('- 着席理由タグ別（回数上位）:');
      d.tags.slice(0, 6).forEach(function (t) {
        const expRateTxt = t.avgExpPayout !== null ? `${t.avgExpPayout.toFixed(1)}%` : '-';
        const expDiffTxt = t.expDiff !== null ? fmtSign(t.expDiff, '枚') : '-';
        lines.push(`  ・${t.tag}: ${t.n}回 / 実差枚 ${fmtSign(t.diff, '枚')} / 平均期待割 ${expRateTxt} / 期待差枚 ${expDiffTxt}`);
      });
    }

    if (Array.isArray(d.topMachines) && d.topMachines.length > 0) {
      lines.push('- 機種別（稼働回数上位）:');
      d.topMachines.slice(0, 5).forEach(function (m) {
        lines.push(`  ・${m.name}: ${m.n}戦 / 実差枚 ${fmtSign(m.diff, '枚')}`);
      });
    }

    const subLines = [];
    if (d.jugglerLuck && d.jugglerLuck.count > 0) {
      const jl = d.jugglerLuck;
      const bStr = jl.bigN > 0 ? `BIG ${jl.bigDiff >= 0 ? '+' : ''}${jl.bigDiff.toFixed(1)}発(${fmtSign(jl.bigMedals, '枚')})` : 'BIG未入力';
      const rStr = jl.regN > 0 ? `REG ${jl.regDiff >= 0 ? '+' : ''}${jl.regDiff.toFixed(1)}発(${fmtSign(jl.regMedals, '枚')})` : 'REG未入力';
      subLines.push(`  ・ジャグラーBIG/REGヒキ乖離（${jl.count}戦）: ${bStr} / ${rStr} / 合計 ${fmtSign(jl.totalMedals, '枚')}`);
    }
    if (d.atVol && d.atVol.count > 0) {
      const av = d.atVol;
      const sdTxt = av.sd !== null ? `±${Math.round(av.sd).toLocaleString()}枚` : '-';
      subLines.push(`  ・AT機荒波度（${av.count}戦）: 平均 ${fmtSign(av.avgDiff, '枚')} / 中央値 ${fmtSign(av.medianDiff, '枚')} / 標準偏差1σ ${sdTxt} / 最大投資 ${av.maxInvMedals.toLocaleString()}枚`);
    }
    if (subLines.length > 0) {
      lines.push('- 種別補助レポート:');
      subLines.forEach(function (s) { lines.push(s); });
    }

    return lines.join('\n');
  }

  function buildPromptText(kind, mode, payload) {
    const k = TEMPLATES[kind] ? kind : 'predict';
    const m = TEMPLATES[k][mode] ? mode : 'standard';
    const tpl = TEMPLATES[k][m];
    const dataBlock = (k === 'predict') ? buildPredictDataBlock(payload || {}) : buildLogDataBlock(payload || {});
    return []
      .concat(tpl.header)
      .concat(['', dataBlock, ''])
      .concat(tpl.footer)
      .join('\n');
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#predictAiPromptBtn, #logAiPromptBtn { background: linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%); border: 1px solid rgba(196, 181, 253, 0.78); color: #ffffff; font-weight: 700; letter-spacing: 0.02em; box-shadow: 0 1px 6px rgba(109, 40, 217, 0.40); }',
      '#predictAiPromptBtn { padding: 5px 10px; font-size: 11px; }',
      '#logAiPromptBtn { padding: 6px 12px; font-size: 11px; }',
      '#predictAiPromptBtn:active, #logAiPromptBtn:active { opacity: 0.78; }',
      '#' + MODAL_ID + ' { position: fixed; inset: 0; z-index: 95; background: rgba(3, 7, 18, 0.80); display: none; align-items: flex-start; justify-content: center; padding: 14px 10px 32px; overflow-y: auto; }',
      '#' + MODAL_ID + '.open { display: flex; }',
      '#' + MODAL_ID + ' .aip-box { width: 100%; max-width: 600px; background: #111827; border: 1px solid #25324a; border-radius: 12px; padding: 14px; color: #e2e8f0; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6); }',
      '#' + MODAL_ID + ' .aip-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }',
      '#' + MODAL_ID + ' .aip-head h3 { margin: 0; font-size: 15px; font-weight: 800; color: #f8fafc; }',
      '#' + MODAL_ID + ' .aip-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 8px; }',
      '#' + MODAL_ID + ' .aip-mode-btn { padding: 8px 6px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1px solid #25324a; background: #0b111e; color: #94a3b8; cursor: pointer; text-align: center; touch-action: manipulation; }',
      '#' + MODAL_ID + ' .aip-mode-btn.active { background: rgba(56, 189, 248, 0.16); border-color: #38bdf8; color: #f8fafc; }',
      '#' + MODAL_ID + ' .aip-desc { font-size: 11px; color: #cbd5e1; margin: 0 0 8px 0; line-height: 1.45; }',
      '#' + MODAL_ID + ' .aip-privacy { font-size: 11px; color: #86efac; background: rgba(34, 197, 94, 0.10); border: 1px solid rgba(34, 197, 94, 0.35); border-radius: 7px; padding: 6px 9px; margin-bottom: 8px; line-height: 1.45; }',
      '#' + MODAL_ID + ' .aip-ta { width: 100%; min-height: 250px; max-height: 52vh; resize: vertical; background: #0b111e; color: #e2e8f0; border: 1px solid #25324a; border-radius: 8px; padding: 9px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 1.5; }',
      '#' + MODAL_ID + ' .aip-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: #94a3b8; margin-top: 5px; }',
      '#' + MODAL_ID + ' .aip-foot { display: flex; gap: 8px; margin-top: 10px; }',
      '#' + MODAL_ID + ' .aip-foot button { flex: 1; padding: 10px; font-size: 13px; font-weight: 800; border-radius: 8px; cursor: pointer; touch-action: manipulation; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModal() {
    ensureStyle();
    let el = document.getElementById(MODAL_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = MODAL_ID;
    el.innerHTML = [
      '<div class="aip-box" role="dialog" aria-modal="true" aria-labelledby="aipTitle">',
      '  <div class="aip-head">',
      '    <h3 id="aipTitle">AI検証プロンプト作成</h3>',
      '    <button type="button" class="small" id="aipCloseTopBtn">閉じる</button>',
      '  </div>',
      '  <div class="aip-modes">',
      '    <button type="button" class="aip-mode-btn active" data-aip-mode="standard">標準（検証・提案あり）</button>',
      '    <button type="button" class="aip-mode-btn" data-aip-mode="strict">抑制（事実解説のみ）</button>',
      '  </div>',
      '  <p class="aip-desc" id="aipModeDesc"></p>',
      '  <div class="aip-privacy">プライバシー保護：実店舗名・現金収支(円)・個人メモは自動除外されています。コピー後、Gemini等のチャット欄へそのまま貼り付けてご利用ください。</div>',
      '  <textarea class="aip-ta" id="aipPreviewTa" readonly></textarea>',
      '  <div class="aip-meta">',
      '    <span id="aipCharCount">-</span>',
      '    <span>※コピー内容はテキスト選択でも確認可</span>',
      '  </div>',
      '  <div class="aip-foot">',
      '    <button type="button" id="aipCloseBtn">閉じる</button>',
      '    <button type="button" class="primary" id="aipCopyBtn">プロンプトをコピー</button>',
      '  </div>',
      '</div>'
    ].join('\n');

    el.addEventListener('click', function (e) {
      if (e.target === el) close();
    });
    el.querySelector('#aipCloseTopBtn').addEventListener('click', close);
    el.querySelector('#aipCloseBtn').addEventListener('click', close);
    el.querySelectorAll('[data-aip-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const m = btn.getAttribute('data-aip-mode');
        if (m === 'standard' || m === 'strict') {
          currentMode = m;
          renderModal();
        }
      });
    });
    el.querySelector('#aipCopyBtn').addEventListener('click', copyCurrentPrompt);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && el.classList.contains('open')) close();
    });

    document.body.appendChild(el);
    return el;
  }

  function renderModal() {
    const el = document.getElementById(MODAL_ID);
    if (!el || !currentKind) return;
    const tpl = TEMPLATES[currentKind][currentMode];
    const titleEl = el.querySelector('#aipTitle');
    const descEl = el.querySelector('#aipModeDesc');
    const taEl = el.querySelector('#aipPreviewTa');
    const cntEl = el.querySelector('#aipCharCount');
    const copyBtn = el.querySelector('#aipCopyBtn');

    if (titleEl) {
      titleEl.textContent = currentKind === 'predict'
        ? 'AI検証プロンプト作成（狙い台予測）'
        : 'AI振り返りプロンプト作成（収支ログ）';
    }
    if (descEl) descEl.textContent = tpl.desc;
    el.querySelectorAll('[data-aip-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-aip-mode') === currentMode);
    });

    const text = buildPromptText(currentKind, currentMode, currentPayload);
    if (taEl) {
      taEl.value = text;
      taEl.scrollTop = 0;
    }
    if (cntEl) cntEl.textContent = `文字数: ${text.length.toLocaleString()}文字`;
    if (copyBtn) copyBtn.textContent = 'プロンプトをコピー';
  }

  function notify(msg) {
    if (typeof currentOnToast === 'function') {
      try { currentOnToast(msg); return; } catch (e) {}
    }
    if (typeof global.showToast === 'function') {
      try { global.showToast(msg); return; } catch (e) {}
    }
  }

  function copyCurrentPrompt() {
    const el = document.getElementById(MODAL_ID);
    const taEl = el && el.querySelector('#aipPreviewTa');
    const copyBtn = el && el.querySelector('#aipCopyBtn');
    if (!taEl || !taEl.value) return;
    const text = taEl.value;
    const modeLbl = currentMode === 'strict' ? '抑制' : '標準';

    const onDone = function () {
      if (copyBtn) {
        copyBtn.textContent = 'コピーしました ✓';
        setTimeout(function () {
          if (copyBtn) copyBtn.textContent = 'プロンプトをコピー';
        }, 1600);
      }
      notify(`AIプロンプト（${modeLbl}モード）をコピーしました`);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onDone).catch(function () {
        taEl.focus();
        taEl.select();
        try { document.execCommand('copy'); } catch (e) {}
        onDone();
      });
    } else {
      taEl.focus();
      taEl.select();
      try { document.execCommand('copy'); } catch (e) {}
      onDone();
    }
  }

  function open(kind, payload, opts) {
    const el = ensureModal();
    currentKind = (kind === 'log') ? 'log' : 'predict';
    currentPayload = payload || {};
    currentOnToast = opts && typeof opts.onToast === 'function' ? opts.onToast : null;
    if (opts && (opts.mode === 'standard' || opts.mode === 'strict')) {
      currentMode = opts.mode;
    }
    renderModal();
    el.classList.add('open');
  }

  function close() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.classList.remove('open');
  }

  if (typeof document !== 'undefined') {
    if (document.head) {
      ensureStyle();
    } else {
      document.addEventListener('DOMContentLoaded', ensureStyle);
    }
  }

  global.SlotAiPromptHelper = {
    openPredict: function (payload, opts) { open('predict', payload, opts); },
    openLog: function (payload, opts) { open('log', payload, opts); },
    buildPromptText: buildPromptText,
    close: close
  };
})(window);
