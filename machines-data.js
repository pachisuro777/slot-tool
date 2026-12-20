/* machines-data.js v3.4.1 - 3ツール共通 標準40機種マスター（全機種スペック・天井・ベース再照合済） */
(function (global) {
  'use strict';

  function makeJugglerSpec(cfg) {
    return {
      name: cfg.name,
      group: 'juggler',
      category: 'Aタイプ（6段階）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: cfg.payout,
      priors: {
        strict: [0.48, 0.37, 0.08, 0.05, 0.015, 0.005],
        event:  [0.25, 0.25, 0.15, 0.15, 0.12, 0.08],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'juggler',
      predictor: {
        id: cfg.predId,
        ruleType: 'comb',
        combThreshold: cfg.combThreshold,
        regThreshold: cfg.regThreshold,
        diffThreshold: 1500,
        firstHitThreshold: 0,
        minGames: 3000
      },
      grapeCalc: {
        bigMedals: cfg.bigMedals || 240,
        regMedals: cfg.regMedals || 96,
        grapePay: 8,
        cherryPay: cfg.cherryPay || 2,
        cherryDenom: cfg.cherryDenom || 35.0
      },
      primary: [
        { id: 'games', label: '総回転数 (G)', placeholder: '例: 4200' },
        { id: 'big',   label: 'BIG回数', denom: cfg.big, placeholder: '0' },
        { id: 'reg',   label: 'REG回数', denom: cfg.reg, placeholder: '0' },
        { id: 'diff',  label: '差枚数 (任意・ブドウ逆算用)', placeholder: '例: +1200' }
      ],
      details: [
        { id: 'myGames',      label: '自力稼働ゲーム数 (G)', isTrial: true, placeholder: '例: 1500' },
        { id: 'grape',        label: 'ブドウ回数 (推定値)', denom: cfg.grape, steps: [1, 10] },
        { id: 'soloReg',      label: '単独REG回数 (推定値)', denom: cfg.soloReg, steps: [1] },
        { id: 'cherReg',      label: 'チェリー重複REG (推定値)', denom: cfg.cherReg, steps: [1] },
        { id: 'nonDupCherry', label: '非重複チェリー回数 (推定値)', denom: cfg.nonDupCherry, steps: [1, 5] },
        { id: 'soloBig',      label: '単独BIG回数 (推定値)', denom: cfg.soloBig, steps: [1] },
        { id: 'cherBig',      label: 'チェリー重複BIG (推定値)', denom: cfg.cherBig, steps: [1] }
      ],
      confirms: [],
      note: cfg.note
    };
  }

  function makeOtherASpec(cfg) {
    const stages = cfg.settings || [1, 2, 3, 4, 5, 6];
    return {
      name: cfg.name,
      group: 'a_other',
      category: `Aタイプ（${stages.length}段階）`,
      settings: stages,
      payout: cfg.payout,
      priors: cfg.priors || {
        strict: [0.48, 0.37, 0.08, 0.05, 0.015, 0.005],
        event:  [0.25, 0.25, 0.15, 0.15, 0.12, 0.08],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'custom_a',
      predictor: {
        id: cfg.predId,
        ruleType: 'comb',
        combThreshold: cfg.combThreshold,
        regThreshold: cfg.regThreshold,
        diffThreshold: 1500,
        firstHitThreshold: 0,
        minGames: 3000
      },
      primary: [
        { id: 'games', label: '総回転数 (G)', placeholder: '例: 4000' },
        { id: 'big',   label: 'BIG回数', denom: cfg.big, placeholder: '0' },
        { id: 'reg',   label: 'REG回数', denom: cfg.reg, placeholder: '0' }
      ],
      details: cfg.details || [],
      confirms: [],
      note: cfg.note
    };
  }

  function makeAtSimpleSpec(cfg) {
    const stages = cfg.settings || [1, 2, 3, 4, 5, 6];
    const defaultPriors = stages.length === 5
      ? { strict: [0.50, 0.36, 0.09, 0.035, 0.015], event: [0.25, 0.25, 0.22, 0.16, 0.12], flat: [0.2, 0.2, 0.2, 0.2, 0.2] }
      : { strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01], event: [0.24, 0.24, 0.14, 0.16, 0.13, 0.09], flat: [1/6, 1/6, 1/6, 1/6, 1/6, 1/6] };
    const maxStage = stages[stages.length - 1];
    return {
      name: cfg.name,
      group: 'at',
      category: cfg.category || `スマスロAT（${stages.length}段階）`,
      settings: stages,
      payout: cfg.payout,
      priors: cfg.priors || defaultPriors,
      mode: 'at_simple',
      predictor: {
        id: cfg.predId,
        ruleType: 'diff',
        combThreshold: 135,
        regThreshold: 0,
        diffThreshold: 1500,
        firstHitThreshold: cfg.firstHitThreshold,
        minGames: 3000
      },
      atSpec: cfg.atSpec,
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: cfg.hitLabel || 'AT初当り回数', denom: cfg.hitDenom, placeholder: '0' }
      ],
      details: cfg.details || [],
      confirms: cfg.confirms || [
        { label: 'なし（確定演出未確認）', allowed: stages },
        ...(stages.includes(2) && stages[0] < 2 ? [{ label: '設定2以上濃厚演出', allowed: stages.filter(s => s >= 2) }] : []),
        ...(stages.includes(3) && stages[0] < 3 ? [{ label: '設定3以上濃厚演出', allowed: stages.filter(s => s >= 3) }] : []),
        { label: '設定4以上濃厚演出', allowed: stages.filter(s => s >= 4) },
        { label: '設定5以上濃厚演出', allowed: stages.filter(s => s >= 5) },
        { label: `設定${maxStage}濃厚演出`, allowed: [maxStage] }
      ],
      note: cfg.note
    };
  }

  const MACHINES = {
    myjuggler6: makeJugglerSpec({
      predId: 'm1', combThreshold: 135, regThreshold: 300,
      name: 'マイジャグラーⅥ',
      payout: [97.0, 98.0, 99.9, 102.8, 105.3, 109.4],
      big:     [273.1, 270.8, 266.4, 254.0, 240.1, 229.1],
      reg:     [409.6, 385.5, 336.1, 290.0, 268.6, 229.1],
      grape:   [5.90, 5.85, 5.80, 5.78, 5.76, 5.66],
      soloReg: [655.4, 595.8, 496.5, 404.5, 390.1, 327.7],
      cherReg: [1092.3, 1092.3, 1040.3, 1024.0, 862.3, 762.0],
      nonDupCherry: [38.10, 38.10, 36.82, 35.62, 35.62, 35.62],
      soloBig: [420.1, 414.8, 404.5, 376.6, 348.6, 341.3],
      cherBig: [1365.3, 1365.3, 1365.3, 1365.3, 1337.5, 1129.9],
      bigMedals: 240, cherryPay: 2, cherryDenom: 36.0,
      note: '※BIG/REG確率・機械割は北電子公表値（P-WORLD等参照）。ブドウ・単独/チェリー重複BIG＆REG・非重複チェリーは非公表のため前作マイジャグラーV解析推定値を代替使用。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    myjuggler5: makeJugglerSpec({
      predId: 'm7', combThreshold: 135, regThreshold: 300,
      name: 'マイジャグラーV',
      payout: [97.0, 98.0, 99.9, 102.8, 105.3, 109.4],
      big:     [273.1, 270.8, 266.4, 254.0, 240.1, 229.1],
      reg:     [409.6, 385.5, 336.1, 290.0, 268.6, 229.1],
      grape:   [5.90, 5.85, 5.80, 5.78, 5.76, 5.66],
      soloReg: [655.4, 595.8, 496.5, 404.5, 390.1, 327.7],
      cherReg: [1092.3, 1092.3, 1040.3, 1024.0, 862.3, 762.0],
      nonDupCherry: [38.10, 38.10, 36.82, 35.62, 35.62, 35.62],
      soloBig: [420.1, 414.8, 404.5, 376.6, 348.6, 341.3],
      cherBig: [1365.3, 1365.3, 1365.3, 1365.3, 1337.5, 1129.9],
      bigMedals: 240, cherryPay: 2, cherryDenom: 36.0,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリーは主要解析推定値（DMMぱちタウン・GrapeReverse等参照）。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    neo_imjuggler: makeJugglerSpec({
      predId: 'm8', combThreshold: 142, regThreshold: 315,
      name: 'ネオアイムジャグラーEX',
      payout: [97.0, 98.0, 99.5, 101.1, 103.3, 105.5],
      big:     [273.1, 269.7, 269.7, 259.0, 259.0, 255.0],
      reg:     [439.8, 399.6, 331.0, 315.1, 255.0, 255.0],
      grape:   [6.02, 6.02, 6.02, 6.02, 6.02, 5.78],
      soloReg: [630.2, 574.9, 474.9, 448.9, 364.1, 364.1],
      cherReg: [1456.4, 1310.7, 1092.3, 1057.0, 851.1, 851.1],
      nonDupCherry: [35.62, 35.62, 35.62, 35.62, 35.62, 35.62],
      soloBig: [431.2, 422.8, 422.8, 417.4, 417.4, 407.1],
      cherBig: [1129.9, 1129.9, 1129.9, 1092.3, 1092.3, 1092.3],
      bigMedals: 252, cherryPay: 2, cherryDenom: 33.0,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ（設定6のみ優遇）・単独/チェリー重複BIG＆REG・非重複チェリー（全設定共通）は6号機アイムEX同等推定値（DMMぱちタウン・GrapeReverse等参照）。差枚逆算はBIG252枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    imjuggler_ex: makeJugglerSpec({
      predId: 'm9', combThreshold: 142, regThreshold: 315,
      name: 'アイムジャグラーEX',
      payout: [97.0, 98.0, 99.5, 101.1, 103.3, 105.5],
      big:     [273.1, 269.7, 269.7, 259.0, 259.0, 255.0],
      reg:     [439.8, 399.6, 331.0, 315.1, 255.0, 255.0],
      grape:   [6.02, 6.02, 6.02, 6.02, 6.02, 5.78],
      soloReg: [630.2, 574.9, 474.9, 448.9, 364.1, 364.1],
      cherReg: [1456.4, 1310.7, 1092.3, 1057.0, 851.1, 851.1],
      nonDupCherry: [35.62, 35.62, 35.62, 35.62, 35.62, 35.62],
      soloBig: [431.2, 422.8, 422.8, 417.4, 417.4, 407.1],
      cherBig: [1129.9, 1129.9, 1129.9, 1092.3, 1092.3, 1092.3],
      bigMedals: 252, cherryPay: 2, cherryDenom: 33.0,
      note: '※6号機アイムジャグラーEX。BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリー（全設定共通）は解析推定値（DMMぱちタウン・GrapeReverse等参照）。差枚逆算はBIG252枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    gogojuggler3: makeJugglerSpec({
      predId: 'm10', combThreshold: 130, regThreshold: 270,
      name: 'ゴーゴージャグラー3',
      payout: [97.2, 98.2, 99.4, 101.6, 103.8, 106.5],
      big:     [259.0, 258.0, 257.0, 254.0, 247.3, 234.9],
      reg:     [354.2, 332.7, 306.2, 268.6, 247.3, 234.9],
      grape:   [6.25, 6.20, 6.15, 6.07, 6.00, 5.92],
      soloReg: [468.1, 445.8, 412.2, 356.2, 327.7, 313.6],
      cherReg: [1456.4, 1310.7, 1191.6, 1092.3, 1008.2, 936.2],
      nonDupCherry: [35.43, 35.43, 35.43, 35.43, 35.43, 35.43],
      soloBig: [376.6, 376.6, 376.6, 376.6, 370.3, 352.3],
      cherBig: [1337.5, 1337.5, 1337.5, 1337.5, 1310.7, 1260.3],
      bigMedals: 240, cherryPay: 2, cherryDenom: 33.2,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリー（全設定共通）は解析推定値（GrapeReverse等参照）。ブドウ確率の段階差が広い機種です。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    funkyjuggler2: makeJugglerSpec({
      predId: 'm11', combThreshold: 140, regThreshold: 325,
      name: 'ファンキージャグラー2',
      payout: [97.0, 98.5, 99.8, 102.0, 104.3, 109.0],
      big:     [266.4, 259.0, 256.0, 249.2, 240.1, 219.9],
      reg:     [439.8, 407.1, 366.1, 322.8, 299.3, 262.1],
      grape:   [5.94, 5.92, 5.88, 5.83, 5.76, 5.67],
      soloReg: [636.3, 574.9, 512.0, 448.9, 409.6, 356.2],
      cherReg: [1424.7, 1394.4, 1285.0, 1149.8, 1110.8, 993.0],
      nonDupCherry: [35.62, 35.62, 35.62, 35.62, 35.62, 35.62],
      soloBig: [404.5, 397.2, 394.8, 383.3, 374.5, 334.4],
      cherBig: [1424.7, 1365.3, 1365.3, 1365.3, 1285.0, 1260.3],
      bigMedals: 240, cherryPay: 2, cherryDenom: 33.0,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリー（全設定共通）は解析推定値（DMMぱちタウン・GrapeReverse等参照）。BIG比率が高いスペックです。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    happyjuggler_v3: makeJugglerSpec({
      predId: 'm12', combThreshold: 137, regThreshold: 300,
      name: 'ハッピージャグラーVⅢ',
      payout: [97.0, 98.1, 99.9, 102.9, 105.8, 108.4],
      big:     [273.1, 270.8, 263.2, 254.0, 239.2, 226.0],
      reg:     [397.2, 362.1, 332.7, 300.6, 273.1, 256.0],
      grape:   [6.04, 6.01, 5.98, 5.86, 5.84, 5.82],
      soloReg: [636.3, 569.9, 532.8, 478.4, 436.9, 425.6],
      cherReg: [1057.0, 993.0, 885.6, 809.1, 728.2, 642.5],
      nonDupCherry: [62.24, 62.47, 62.95, 64.00, 64.57, 65.34],
      soloBig: [436.9, 431.2, 412.2, 414.8, 376.6, 344.9],
      cherBig: [1489.5, 1489.5, 1489.5, 1213.6, 1213.6, 1213.6],
      bigMedals: 240, cherryPay: 4, cherryDenom: 56.6,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリー（高設定ほど重い）は解析推定値（DMMぱちタウン・ななプレス等参照）。チェリー重複REGの設定差が大きい機種です。差枚逆算はBIG240枚・チェリー4枚基準（標準重み0.6）。'
    }),
    jugglergirls_ss: makeJugglerSpec({
      predId: 'm13', combThreshold: 133, regThreshold: 285,
      name: 'ジャグラーガールズSS',
      payout: [97.0, 97.9, 99.9, 102.1, 104.0, 107.5],
      big:     [273.1, 270.8, 260.1, 250.1, 243.6, 226.0],
      reg:     [381.0, 350.5, 316.6, 281.3, 270.8, 252.1],
      grape:   [6.01, 6.01, 6.01, 6.01, 5.92, 5.89],
      soloReg: [523.8, 485.3, 440.1, 399.2, 385.2, 358.9],
      cherReg: [1396.2, 1261.2, 1128.4, 952.7, 911.9, 847.2],
      nonDupCherry: [35.73, 35.73, 35.73, 35.73, 35.73, 35.73],
      soloBig: [389.5, 383.1, 371.5, 352.4, 340.0, 313.7],
      cherBig: [913.9, 923.8, 867.4, 861.5, 859.2, 808.4],
      bigMedals: 240, cherryPay: 2, cherryDenom: 33.2,
      note: '※BIG/REG・機械割は北電子公表値（P-WORLD参照）、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリー（全設定共通）は解析推定値（チェリー重複BIGは単独チェリー重複込み）。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    mrjuggler: makeJugglerSpec({
      predId: 'm14', combThreshold: 134, regThreshold: 295,
      name: 'ミスタージャグラー',
      payout: [97.0, 98.0, 99.8, 102.7, 105.5, 107.3],
      big:     [268.6, 267.5, 260.1, 249.2, 240.9, 237.4],
      reg:     [374.5, 354.2, 331.0, 291.3, 257.0, 237.4],
      grape:   [6.24, 6.18, 6.14, 6.10, 6.06, 6.02],
      soloReg: [512.0, 478.4, 439.8, 378.8, 327.7, 297.9],
      cherReg: [1394.4, 1365.3, 1337.5, 1260.3, 1191.6, 1170.3],
      nonDupCherry: [38.96, 39.01, 39.06, 39.20, 39.34, 39.39],
      soloBig: [348.6, 348.6, 337.8, 324.4, 315.1, 310.6],
      cherBig: [1724.6, 1680.4, 1638.4, 1524.1, 1424.7, 1394.4],
      bigMedals: 240, cherryPay: 4, cherryDenom: 37.2,
      note: '※BIG/REG・機械割は北電子公表値（P-WORLD・DMMぱちタウン参照）、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリーは解析推定値（ピエロ重複BIG等は残余BIG扱い）。差枚逆算はBIG240枚・チェリー4枚基準（標準重み0.6）。'
    }),
    ultramiracle: makeJugglerSpec({
      predId: 'm15', combThreshold: 138, regThreshold: 325,
      name: 'ウルトラミラクルジャグラー',
      payout: [97.0, 98.1, 99.8, 102.1, 104.5, 108.1],
      big:     [267.5, 261.1, 256.0, 242.7, 233.2, 216.3],
      reg:     [425.6, 402.1, 350.5, 322.8, 297.9, 277.7],
      grape:   [5.93, 5.93, 5.93, 5.93, 5.87, 5.81],
      soloReg: [590.4, 546.1, 489.1, 436.9, 414.8, 378.8],
      cherReg: [1524.1, 1524.1, 1236.5, 1236.5, 1057.0, 1040.3],
      nonDupCherry: [37.22, 37.22, 37.22, 37.09, 36.13, 35.48],
      soloBig: [334.4, 332.7, 328.8, 310.7, 304.3, 281.8],
      cherBig: [1337.5, 1213.6, 1149.8, 1110.8, 993.0, 936.2],
      bigMedals: 240, cherryPay: 2, cherryDenom: 35.0,
      note: '※BIG/REG・機械割は北電子公表値、ブドウ・単独/チェリー重複BIG＆REG・非重複チェリーは解析推定値（DMMぱちタウン等参照）。BIG確率の設定差が大きい機種です。差枚逆算はBIG240枚・REG96枚・ブドウ8枚基準（標準重み0.6）。'
    }),
    hokuto_l: {
      name: 'スマスロ北斗の拳',
      group: 'at',
      category: 'スマスロAT（5段階：設定3なし）',
      settings: [1, 2, 4, 5, 6],
      payout: [98.0, 98.9, 105.7, 110.0, 113.0],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      mode: 'at_simple',
      predictor: { id: 'm2', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 300, minGames: 3000 },
      atSpec: { ceiling: 1268, coinHold: 34.7, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT(BB)初当り回数', denom: [383.4, 370.5, 297.8, 258.7, 235.1], placeholder: '0' }
      ],
      details: [
        { id: 'myGames', label: '小役カウント区間 総回転数 (G)', isTrial: true, placeholder: '例: 2000' },
        { id: 'suika',   label: '弱・強スイカ合算回数', denom: [86.1, 85.7, 82.6, 78.3, 76.1], steps: [1, 5] },
        { id: 'cherry',  label: '中段チェリー合算回数', denom: [210.1, 204.8, 199.8, 195.0, 190.5], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,4,5,6] },
        { label: '銅トロフィー等（設定2以上濃厚）', allowed: [2,4,5,6] },
        { label: '金トロフィー等（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'キリン柄 / ユリアボイス等（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー / 666枚突破等（設定6濃厚）', allowed: [6] }
      ],
      note: '※AT初当り確率・機械割はサミー公表値（パチ&スロ必勝本・DMMぱちタウン参照）。スイカ合算・中段チェリー合算は解析値。設定3は非搭載（設定Lは除外）。'
    },
    tokyoghoul_l: {
      name: 'L 東京喰種（スマスロ東京グール）',
      group: 'at',
      category: 'スマスロAT（6段階）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.5, 99.0, 101.6, 105.6, 110.3, 114.9],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'tokyoghoul',
      predictor: { id: 'm4', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 330, minGames: 3000 },
      atSpec: { ceiling: 1200, coinHold: 31.0, vol: 'wild' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [394.4, 380.5, 357.0, 325.9, 291.2, 261.3], placeholder: '0' },
        { id: 'czHit', label: 'CZ合算回数（任意・未入力可）', denom: [262.6, 255.6, 246.5, 233.1, 216.4, 203.7], placeholder: '' }
      ],
      details: [
        { id: 'myGames',   label: '自力カウント区間 通常時回転数 (G)', isTrial: true, placeholder: '例: 2000' },
        { id: 'epBonus',   label: 'エピソードボーナス回数', denom: [6620.2, 5879.7, 5114.5, 4062.5, 3166.7, 2639.5], steps: [1] },
        { id: 'directAt',  label: 'リプレイAT直撃回数', denom: [28460.6, 24453.5, 18093.0, 12019.5, 8615.4, 7036.8], steps: [1] },
        { id: 'rizeCz',    label: '上位CZ「大喰いの利世」回数', denom: [2079.1, 1906.5, 1722.8, 1478.9, 1226.6, 1074.9], steps: [1] },
        { id: 'lowReplay', label: '下段リプレイ回数', denom: [1260.3, 1213.6, 1170.3, 1129.9, 1092.3, 1024.0], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '設定1否定（AT終了:利世 / 銅トロフィー / 招待状:不思議な香り）', allowed: [2,3,4,5,6] },
        { label: '偶数設定濃厚（CZ終了カード:鈴屋什造 赤枠）', allowed: [2,4,6] },
        { label: '設定3以上濃厚（銀トロフィー / ED銀カード:金木）', allowed: [3,4,5,6] },
        { label: '設定4以上濃厚（AT終了:金木&董香 / 梟カード / 456OVER / 金トロフィー）', allowed: [4,5,6] },
        { label: '設定5以上濃厚（喰種柄トロフィー / ED金カード:隻眼の梟）', allowed: [5,6] },
        { label: '設定6濃厚（あんていく全員 / 有馬カード / 666・1000-7OVER / 虹トロフィー）', allowed: [6] }
      ],
      note: '※AT初当り・CZ合算・機械割・エピボ・AT直撃・上位CZ・下段リプレイ確率は公表・解析値（一撃・ななプレス・DMMぱちタウン参照）。AT初当りとCZ合算は相関が高いため、両方入力時は二重計上を抑える相関補正を適用しています。'
    },
    kabaneri_unato: {
      name: 'スマスロ 甲鉄城のカバネリ 海門決戦',
      group: 'at',
      category: 'スマスロAT（6段階・2026年導入）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.5, 98.5, 100.8, 106.0, 111.0, 114.9],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'kabaneri',
      predictor: { id: 'm3', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 220, minGames: 3000 },
      atSpec: { ceiling: 996, coinHold: 31.4, vol: 'mild' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3200' },
        { id: 'bonus', label: 'ボーナス初当り回数（エピ＋駿城）', denom: [254.2, 242.3, 239.6, 214.0, 203.2, 195.1], placeholder: '0' },
        { id: 'stHit', label: 'ST初当り回数（任意・未入力可）', denom: [422.5, 405.9, 398.7, 357.2, 332.6, 318.5], placeholder: '' }
      ],
      details: [
        { id: 'myGames', label: '小役カウント区間 回転数 (G)', isTrial: true, placeholder: '例: 1500' },
        { id: 'lowBell', label: '下段ベル回数', denom: [121.1, 114.4, 112.8, 106.2, 104.2, 99.1], steps: [1, 5] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '銅トロフィー / アイテム小吉等（設定2以上濃厚）', allowed: [2,3,4,5,6] },
        { label: '銀トロフィー（設定3以上濃厚）', allowed: [3,4,5,6] },
        { label: '金トロフィー / 中吉 / +44枚 / 美馬等（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'キリン柄 / +55枚等（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー / 大吉 / 水着画面 / +66・77枚等（設定6濃厚）', allowed: [6] }
      ],
      note: '※ボーナス初当り・ST確率・機械割・下段ベル確率は公表・解析値（ななプレス・一撃・DMMぱちタウン参照）。ボーナス回数とST回数を両方入力した場合は条件付き確率で計算し二重計上を防止します。'
    },
    kabaneri_65: {
      name: 'パチスロ甲鉄城のカバネリ（6.5号機）',
      group: 'at',
      category: '6.5号機AT（6段階・メダル機）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.8, 98.8, 100.7, 105.9, 108.4, 110.0],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'kabaneri',
      predictor: { id: 'm16', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 200, minGames: 3000 },
      atSpec: { ceiling: 1000, coinHold: 33.0, vol: 'mild' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3200' },
        { id: 'bonus', label: 'ボーナス初当り合算回数', denom: [237.0, 230.7, 214.0, 186.5, 171.3, 151.3], placeholder: '0' },
        { id: 'stHit', label: 'ST初当り回数（任意・未入力可）', denom: [407.9, 393.2, 372.4, 327.2, 307.3, 290.6], placeholder: '' }
      ],
      details: [
        { id: 'myGames', label: '小役カウント区間 回転数 (G)', isTrial: true, placeholder: '例: 1500' },
        { id: 'bell6',   label: '共通6枚ベル回数', denom: [26.6, 26.6, 25.9, 25.4, 24.9, 24.2], steps: [1, 10] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '銅トロフィー / おみくじ小吉等（設定2以上濃厚）', allowed: [2,3,4,5,6] },
        { label: '銀トロフィー（設定3以上濃厚）', allowed: [3,4,5,6] },
        { label: '金トロフィー / おみくじ中吉 / +44枚等（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'キリン柄 / +55枚等（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー / おみくじ大吉 / +66・77枚等（設定6濃厚）', allowed: [6] }
      ],
      note: '※ボーナス合算・ST合算・機械割・共通6枚ベルは公表・解析値（DMMぱちタウン・777パチガブ参照）。ボーナス回数とST回数を両方入力した場合は条件付き確率で計算し二重計上を防止します。'
    },
    otome5: {
      name: 'L戦国乙女5 業火を穿つ宿焔の双刃',
      group: 'at',
      category: 'スマスロAT（6段階・2026年導入）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.9, 98.9, 101.0, 106.2, 111.1, 114.9],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'at_simple',
      predictor: { id: 'm5', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 305, minGames: 3000 },
      atSpec: { ceiling: 999, coinHold: 31.0, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [359.5, 350.8, 332.5, 302.8, 281.0, 262.9], placeholder: '0' }
      ],
      details: [
        { id: 'myGames',    label: '自力カウント区間 通常時回転数 (G)', isTrial: true, placeholder: '例: 2000' },
        { id: 'otomeBonus', label: '戦国乙女ボーナス回数', denom: [21206.7, 15648.9, 13143.5, 8143.4, 6427.6, 5502.7], steps: [1] },
        { id: 'mikoTrials', label: '巫女pt 0pt到達回数（カンスケ除く）', isRateTrial: true, steps: [1] },
        { id: 'mikoHits',   label: 'うち乙女アタック当選回数', rateTrialId: 'mikoTrials', rate: [0.203, 0.214, 0.232, 0.247, 0.252, 0.257], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '設定2否定（ED中ゴエモン「なになに、気になるー？」）', allowed: [1,3,4,5,6] },
        { label: '設定3否定（ED中ゴエモン「ちょ～っとホンキ出しちゃおっかな？」）', allowed: [1,2,4,5,6] },
        { label: '設定2以上濃厚（可スタンプ / 222枚OVER / 乙女集合(金) / 隠れ凪:青）', allowed: [2,3,4,5,6] },
        { label: '設定3以上濃厚（吉スタンプ / 333枚OVER / 隠れ凪:緑）', allowed: [3,4,5,6] },
        { label: '設定4以上濃厚（良スタンプ / 444枚OVER / ハルルナPUSH / 隠れ凪:赤）', allowed: [4,5,6] },
        { label: '設定5以上濃厚（優スタンプ / 555枚OVER / 隠れ凪:銀）', allowed: [5,6] },
        { label: '設定6濃厚（極スタンプ / 666枚OVER / 隠れ凪:金）', allowed: [6] }
      ],
      note: '※AT初当り確率・機械割・戦国乙女ボーナス確率・巫女pt0pt時乙女アタック当選率は公表・解析値（DMMぱちタウン・ななプレス・P-WORLD・一撃参照）。巫女ptの乙女アタック当選は乙女ストラップ「カンスケ」滞在時およびリールロック2段階契機を除外してカウントしてください。'
    },
    nangoku_sp: {
      name: 'L南国育ち SPECIAL',
      group: 'at',
      category: 'スマスロAT（5段階：設定3なし・2026年導入）',
      settings: [1, 2, 4, 5, 6],
      payout: [97.5, 98.6, 102.6, 105.0, 110.4],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      mode: 'at_simple',
      predictor: { id: 'm6', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 280, minGames: 3000 },
      atSpec: { ceiling: 799, coinHold: 33.0, vol: 'mild' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3000' },
        { id: 'atHit', label: 'ボーナス初当り回数', denom: [299.7, 296.2, 276.3, 269.1, 262.4], placeholder: '0' }
      ],
      details: [
        { id: 'suikaExTrials', label: '規定外スイカ回数（通常A/B推測・3/5/7/9回目除く）', isRateTrial: true, steps: [1, 5] },
        { id: 'suikaExHits',   label: 'うちボーナス当選回数', rateTrialId: 'suikaExTrials', rate: [0.012, 0.012, 0.051, 0.051, 0.051], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,4,5,6] },
        { label: '終了時ボイス「今日の運勢は…可！」（設定2以上濃厚）', allowed: [2,4,5,6] },
        { label: '終了時ボイス「今日の運勢は…良！」（設定4以上濃厚）', allowed: [4,5,6] },
        { label: '終了時ボイス「今日の運勢は…極み！」（設定6濃厚）', allowed: [6] }
      ],
      note: '※ボーナス初当り確率・機械割・規定外スイカ当選率・終了時ボイスは公表・解析値（P-WORLD・DMMぱちタウン・ちょんぼりすた等参照）。設定3は非搭載（設定Lは除外）。'
    },
    monkeyturn5: {
      name: 'スマスロモンキーターンV',
      group: 'at',
      category: 'スマスロAT（5段階：設定3なし）',
      settings: [1, 2, 4, 5, 6],
      payout: [97.9, 98.9, 104.5, 110.2, 114.9],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      mode: 'at_simple',
      predictor: { id: 'm17', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 260, minGames: 3000 },
      atSpec: { ceiling: 795, coinHold: 31.5, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [299.8, 295.5, 258.8, 235.7, 222.9], placeholder: '0' }
      ],
      details: [
        { id: 'sokuTrials', label: 'AT終了後の即優出 抽選回数', isRateTrial: true, steps: [1] },
        { id: 'sokuHits',   label: 'うち即優出 突入回数', rateTrialId: 'sokuTrials', rate: [0.016, 0.017, 0.022, 0.030, 0.037], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,4,5,6] },
        { label: '銅トロフィー / 青メダル等（設定2以上濃厚）', allowed: [2,4,5,6] },
        { label: '金トロフィー / 弱レア役AT直撃等（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'ケロット柄トロフィー等（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー / 虹舟券等（設定6濃厚）', allowed: [6] }
      ],
      note: '※AT初当り確率・機械割・即優出突入率は公表・解析値（なな徹・777パチガブ・DMMぱちタウン参照）。設定3は非搭載。実戦では5枚役確率やライバルモード移行率も併せて参照してください。'
    },
    vvv2: {
      name: 'Lパチスロ 革命機ヴァルヴレイヴ2',
      group: 'at',
      category: 'スマスロAT（5段階：設定3なし）',
      settings: [1, 2, 4, 5, 6],
      payout: [97.7, 99.3, 104.7, 110.8, 114.9],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      mode: 'at_simple',
      predictor: { id: 'm18', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 465, minGames: 3000 },
      atSpec: { ceiling: 1500, coinHold: 32.7, vol: 'wild' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 4000' },
        { id: 'atHit', label: '初当り合算回数（革命B＋決戦B＋直撃）', denom: [476.0, 473.0, 464.0, 459.0, 456.0], placeholder: '0' }
      ],
      details: [],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,4,5,6] },
        { label: '終了画面：紫（設定2以上濃厚）', allowed: [2,4,5,6] },
        { label: '終了画面：銀 / ラウンド開始：200年後のサキ（設定4以上濃厚）', allowed: [4,5,6] },
        { label: '終了画面：金 / ラウンド開始：リーゼロッテ（設定6濃厚）', allowed: [6] }
      ],
      note: '※初当り合算確率・機械割・終了画面示唆は公表・解析値（なな徹・DMMぱちタウン参照）。本機は初当り確率の設定差が非常に小さいため、終了画面・ラウンド開始画面の確定系を重視してください。設定3は非搭載。'
    },
    lycoris_recoil: {
      name: 'スマスロ リコリス・リコイル',
      group: 'at',
      category: 'スマスロAT（6段階・2026年導入）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.9, 98.9, 101.3, 106.1, 110.4, 114.6],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'at_simple',
      predictor: { id: 'm19', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 290, minGames: 3000 },
      atSpec: { ceiling: 850, coinHold: 31.8, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [328.8, 323.4, 312.1, 288.3, 271.6, 256.7], placeholder: '0' }
      ],
      details: [
        { id: 'myGames',   label: '自力カウント区間 通常時回転数 (G)', isTrial: true, placeholder: '例: 2000' },
        { id: 'comBell',   label: '共通ベル回数', denom: [95.8, 95.8, 95.8, 87.6, 83.2, 79.1], steps: [1, 5] },
        { id: 'directAt',  label: 'AT直撃回数（アフターエピソード）', denom: [22429.5, 19006.5, 15454.1, 10809.3, 7809.6, 6263.7], steps: [1] },
        { id: 'firstLyco', label: 'ファーストリコリス回数', denom: [3965.0, 3706.6, 3107.3, 2925.9, 2425.8, 2084.8], steps: [1] },
        { id: 'cz400Tr',   label: '400G到達回数', isRateTrial: true, steps: [1] },
        { id: 'cz400Hit',  label: 'うち400G時CZ当選回数', rateTrialId: 'cz400Tr', rate: [0.109, 0.117, 0.145, 0.168, 0.195, 0.254], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '銅トロフィー（設定2以上濃厚）', allowed: [2,3,4,5,6] },
        { label: '銀トロフィー（設定3以上濃厚）', allowed: [3,4,5,6] },
        { label: '金トロフィー（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'キリン柄トロフィー（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー（設定6濃厚）', allowed: [6] }
      ],
      note: '※AT初当り・機械割・共通ベル・AT直撃・ファーストリコリス・400G到達時CZ当選率は公表・解析値（P-WORLD・なな徹・DMMぱちタウン参照）。天井到達時のATは直撃から除外してください。'
    },
    sao2: {
      name: 'スロット ソードアート・オンラインⅡ',
      group: 'at',
      category: 'スマスロAT（6段階・2026年導入）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.6, 98.8, 100.2, 105.3, 110.4, 114.9],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'at_simple',
      predictor: { id: 'm20', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 330, minGames: 3000 },
      atSpec: { ceiling: 1200, coinHold: 31.0, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [386.2, 364.3, 368.1, 326.8, 340.6, 269.6], placeholder: '0' }
      ],
      details: [
        { id: 'myGames',  label: '自力カウント区間 通常時回転数 (G)', isTrial: true, placeholder: '例: 2000' },
        { id: 'chanceB',  label: '強チャンス目B回数', denom: [1057.0, 993.0, 936.2, 885.6, 840.2, 799.2], steps: [1] },
        { id: 'shinoAt',  label: '詩乃モードAT直撃回数', denom: [18091.8, 14160.5, 14390.8, 8498.0, 4723.3, 3415.7], steps: [1] },
        { id: 'endCz',    label: '確定CZ（THE END）回数', denom: [20177.5, 17579.1, 17586.3, 13784.5, 11459.0, 7077.2], steps: [1] },
        { id: 'suikaTr',  label: '通常時スイカ回数（SC抽選）', isRateTrial: true, steps: [1, 5] },
        { id: 'suikaHit', label: 'うちSC当選回数', rateTrialId: 'suikaTr', rate: [0.402, 0.445, 0.410, 0.484, 0.422, 0.551], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '設定2以上濃厚演出', allowed: [2,3,4,5,6] },
        { label: '設定3以上濃厚演出', allowed: [3,4,5,6] },
        { label: '設定4以上濃厚演出', allowed: [4,5,6] },
        { label: '設定5以上濃厚演出', allowed: [5,6] },
        { label: '設定6濃厚演出', allowed: [6] }
      ],
      note: '※AT初当り・機械割・強チャンス目B・詩乃モードAT直撃・確定CZ・通常時スイカSC当選率は公表・解析値（なな徹・一撃・DMMぱちタウン参照）。偶数設定ほど初当りが軽い傾向があります。'
    },
    hokuto_tensei2: {
      name: 'スマスロ 北斗の拳 転生の章2',
      group: 'at',
      category: 'スマスロAT（6段階・2026年導入）',
      settings: [1, 2, 3, 4, 5, 6],
      payout: [97.6, 98.4, 100.7, 106.2, 111.1, 114.9],
      priors: {
        strict: [0.46, 0.36, 0.09, 0.06, 0.02, 0.01],
        event:  [0.24, 0.24, 0.14, 0.16, 0.13, 0.09],
        flat:   [1/6, 1/6, 1/6, 1/6, 1/6, 1/6]
      },
      mode: 'at_simple',
      predictor: { id: 'm21', ruleType: 'diff', combThreshold: 135, regThreshold: 0, diffThreshold: 1500, firstHitThreshold: 300, minGames: 3000 },
      atSpec: { ceiling: 1000, coinHold: 31.5, vol: 'standard' },
      primary: [
        { id: 'games', label: '通常時 総回転数 (G)', placeholder: '例: 3500' },
        { id: 'atHit', label: 'AT初当り回数', denom: [366.0, 357.0, 336.3, 298.7, 283.2, 273.1], placeholder: '0' }
      ],
      details: [
        { id: 'myGames', label: '通常時カウント区間（天破中G除く）', isTrial: true, placeholder: '例: 2000' },
        { id: 'tenha',   label: '天破の刻 突入回数（伝承非滞在時）', denom: [100.2, 99.4, 97.1, 91.4, 85.8, 81.3], steps: [1, 5] },
        { id: 'tengTr',  label: '天撃 ハズレ成立回数（突入・最終G）', isRateTrial: true, steps: [1] },
        { id: 'tengHit', label: 'うち天撃 成功回数', rateTrialId: 'tengTr', rate: [0.047, 0.047, 0.051, 0.055, 0.094, 0.164], steps: [1] }
      ],
      confirms: [
        { label: 'なし（確定演出未確認）', allowed: [1,2,3,4,5,6] },
        { label: '銅トロフィー（設定2以上濃厚）', allowed: [2,3,4,5,6] },
        { label: '銀トロフィー（設定3以上濃厚）', allowed: [3,4,5,6] },
        { label: '金トロフィー（設定4以上濃厚）', allowed: [4,5,6] },
        { label: 'キリン柄トロフィー（設定5以上濃厚）', allowed: [5,6] },
        { label: '虹トロフィー / 中央ランプ金点灯（設定6濃厚）', allowed: [6] }
      ],
      note: '※AT初当り・機械割・天破の刻突入率（伝承非滞在・天破中G除く）・ハズレでの天撃成功率は公表・解析値（なな徹・DMMぱちタウン参照）。'
    },
    hanahana_houou_tensho30: makeOtherASpec({
      predId: 'm22', combThreshold: 158, regThreshold: 397,
      name: 'ハナハナホウオウ～天翔～-30',
      payout: [97.0, 99.0, 101.0, 103.0, 106.0, 109.0],
      big:    [297.0, 284.0, 273.0, 262.0, 249.0, 236.0],
      reg:    [496.0, 458.0, 425.0, 397.0, 366.0, 337.0],
      note: '※BIG/REG確率・機械割は公表値（777パチガブ・P-WORLD参照）。ジャグラー専用ロジック（差枚ブドウ逆算）は適用せず、BIG・REG確率のみでベイズ推定を行います。'
    }),
    mh_rise: makeAtSimpleSpec({
      predId: 'm23', firstHitThreshold: 260,
      name: 'スマスロ モンスターハンターライズ',
      payout: [97.9, 98.8, 100.3, 105.4, 110.1, 114.3],
      hitDenom: [309.5, 301.4, 290.8, 256.4, 237.1, 230.8],
      atSpec: { ceiling: 999, coinHold: 32.7, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井・ベースは公表・解析値（777パチガブ・P-WORLD・なな徹参照）。'
    }),
    mh_rise_sunbreak: makeAtSimpleSpec({
      predId: 'm24', firstHitThreshold: 285,
      name: 'スマスロ モンスターハンターライズ：サンブレイク',
      payout: [97.5, 98.8, 100.8, 105.2, 108.4, 112.4],
      hitDenom: [349.9, 337.0, 319.8, 283.6, 264.0, 242.3],
      atSpec: { ceiling: 999, coinHold: 31.9, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井・ベースは公表・解析値（777パチガブ・ちょんぼりすた参照）。'
    }),
    milliongod_kiseki: makeAtSimpleSpec({
      predId: 'm25', firstHitThreshold: 340,
      name: 'スマスロ ミリオンゴッド-神々の軌跡-',
      payout: [97.2, 99.1, 102.1, 106.9, 111.7, 114.6],
      hitDenom: [532.8, 420.4, 495.9, 338.4, 455.4, 294.8],
      atSpec: { ceiling: 1480, coinHold: 30.8, vol: 'wild' },
      note: '※AT初当り確率・機械割・天井・ベースは公表・解析値（ちょんぼりすた・DMMぱちタウン参照）。偶数設定の初当りが軽く奇数設定が重い偶奇逆転スペックのため、初当り回数のみの推定では偶奇差が強く反映されます。確定演出・示唆カウンター併用推奨。'
    }),
    godzilla_eva2: makeAtSimpleSpec({
      predId: 'm26', firstHitThreshold: 210,
      name: 'Ｌパチスロ ゴジラ対エヴァンゲリオン ２',
      payout: [97.7, 98.9, 101.2, 105.8, 110.6, 114.9],
      hitLabel: 'ボーナス初当り回数',
      hitDenom: [234.2, 229.0, 221.8, 207.0, 201.5, 195.0],
      atSpec: { ceiling: 850, coinHold: 30.0, vol: 'wild' },
      note: '※ボーナス初当り確率・機械割・天井（ボーナス間850G／AT間1500G）・ベースは公表・解析値（ちょんぼりすた・DMMぱちタウン参照）。参考AT初当り確率：設定1 1/460.5・設定2 1/446.5・設定3 1/425.5・設定4 1/390.4・設定5 1/374.2・設定6 1/355.5。'
    }),
    toaru_index2: makeAtSimpleSpec({
      predId: 'm27', firstHitThreshold: 370,
      name: 'スマスロ とある魔術の禁書目録2',
      payout: [97.9, 98.7, 100.0, 104.5, 108.2, 113.3],
      hitDenom: [398.8, 394.5, 389.6, 369.5, 358.0, 338.4],
      atSpec: { ceiling: 1200, coinHold: 30.8, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井・ベースは公表・解析値（ちょんぼりすた・なな徹参照）。参考CZ確率：設定1 1/235.6〜設定6 1/207.2。'
    }),
    shinuchi_yoshimune: makeAtSimpleSpec({
      predId: 'm28', firstHitThreshold: 400,
      name: '真打 吉宗',
      payout: [97.8, 98.6, 101.0, 104.5, 108.0, 114.0],
      hitDenom: [488.9, 471.5, 438.5, 398.1, 377.0, 354.9],
      atSpec: { ceiling: 1500, coinHold: 31.0, vol: 'wild' },
      note: '※AT初当り確率・機械割・天井・ベースは公表・解析値（なな徹・一撃参照）。参考CZ確率：設定1 1/313.0〜設定6 1/250.6。'
    }),
    magia_record: makeAtSimpleSpec({
      predId: 'm29', firstHitThreshold: 210,
      name: 'スマスロ マギアレコード 魔法少女まどか☆マギカ外伝',
      payout: [97.6, 98.9, 102.0, 106.0, 110.4, 114.9],
      hitLabel: 'ボーナス初当り回数',
      hitDenom: [240.6, 236.1, 222.8, 208.5, 195.1, 184.3],
      atSpec: { ceiling: 600, coinHold: 32.6, vol: 'standard' },
      note: '※ボーナス初当り確率・機械割・天井（600G/950pt）・ベースは公表・解析値（ちょんぼりすた・なな徹・パチンコビスタ参照）。参考AT初当り確率：設定1 1/654.6・設定2 1/633.4・設定3 1/571.8・設定4 1/516.6・設定5 1/456.5・設定6 1/416.7。'
    }),
    aobuta: makeAtSimpleSpec({
      predId: 'm30', firstHitThreshold: 300,
      name: 'L青春ブタ野郎はバニーガール先輩の夢を見ない',
      settings: [2, 3, 4, 5, 6],
      payout: [98.1, 99.3, 105.3, 108.4, 110.3],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      hitDenom: [350.8, 336.5, 295.1, 274.6, 207.8],
      atSpec: { ceiling: 899, coinHold: 31.5, vol: 'standard' },
      note: '※設定2〜6の5段階構成（設定1非搭載・設定L除外）。初当り確率・機械割・天井（899G+α）・ベースは公表・解析値（ちょんぼりすた・DMMぱちタウン・パチマガスロマガ・ななプレス参照）。'
    }),
    mahoako: makeAtSimpleSpec({
      predId: 'm31', firstHitThreshold: 280,
      name: 'L魔法少女にあこがれて',
      payout: [97.6, 98.8, 100.5, 105.0, 110.2, 112.0],
      hitLabel: 'CZ合算回数',
      hitDenom: [357.0, 333.8, 310.7, 273.3, 243.0, 235.4],
      atSpec: { ceiling: 999, coinHold: 31.4, vol: 'standard' },
      note: '※CZ合算・機械割・天井（AT間999G+α）・ベースは公表・解析値（ちょんぼりすた・DMMぱちタウン・なな徹・777パチガブ参照）。参考トータルAT初当り：設定1 1/436.3〜設定6 1/305.7（ボーナス契機抜き：1/680.7〜1/414.9）。'
    }),
    karakuri2: makeAtSimpleSpec({
      predId: 'm32', firstHitThreshold: 460,
      name: 'Lパチスロ からくりサーカス2',
      payout: [97.7, 98.8, 101.2, 104.3, 110.5, 114.9],
      hitDenom: [519.0, 504.0, 474.0, 458.0, 430.0, 410.0],
      atSpec: { ceiling: 2500, coinHold: 31.8, vol: 'wild' },
      note: '※AT初当り確率・機械割・天井（AT間実2500G／CZ間実890G・液晶1200G）・ベースは公表・解析値（ちょんぼりすた・777パチガブ参照）。参考CZ確率：設定1 1/342〜設定6 1/318。'
    }),
    enen2: makeAtSimpleSpec({
      predId: 'm33', firstHitThreshold: 245,
      name: 'Lパチスロ 炎炎ノ消防隊2',
      payout: [97.7, 98.8, 101.2, 105.6, 110.2, 114.9],
      hitLabel: 'ボーナス初当り回数',
      hitDenom: [272.0, 269.0, 257.0, 242.0, 236.0, 227.0],
      atSpec: { ceiling: 850, coinHold: 33.1, vol: 'standard' },
      note: '※ボーナス初当り確率・機械割・天井（B間850G+α）・ベースは公表・解析値（ちょんぼりすた・P-WORLD・777パチガブ参照）。参考炎炎ループ：設定1 1/684〜設定6 1/486。'
    }),
    kokaku: makeAtSimpleSpec({
      predId: 'm34', firstHitThreshold: 300,
      name: 'スマスロ 攻殻機動隊',
      payout: [97.9, 98.7, 100.8, 104.9, 109.3, 112.2],
      hitDenom: [336.3, 332.0, 319.6, 298.7, 285.8, 278.0],
      atSpec: { ceiling: 999, coinHold: 32.0, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井（通常時999G+α／リセット699G+α）・ベースは公表・解析値（ちょんぼりすた・なな徹・DMMぱちタウン参照）。参考CZ確率：設定1 1/238.0〜設定6 1/210.1。'
    }),
    ragnarok: makeAtSimpleSpec({
      predId: 'm35', firstHitThreshold: 275,
      name: 'スマスロ ラグナドール',
      payout: [97.6, 98.8, 100.3, 105.7, 110.5, 114.5],
      hitDenom: [326.4, 317.2, 307.7, 271.2, 260.8, 258.3],
      atSpec: { ceiling: 999, coinHold: 31.0, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井（AT間999G+α）・ベースは公表・解析値（ちょんぼりすた・DMMぱちタウン参照）。参考CZ確率：設定1 1/172.8〜設定6 1/142.4。'
    }),
    tolove87: makeAtSimpleSpec({
      predId: 'm36', firstHitThreshold: 330,
      name: 'L ToLOVEるダークネス TRANCE ver.8.7',
      settings: [2, 3, 4, 5, 6],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      payout: [98.0, 99.0, 103.1, 110.3, 112.0],
      hitDenom: [353.3, 346.3, 328.9, 312.3, 307.6],
      atSpec: { ceiling: 999, coinHold: 30.0, vol: 'wild' },
      note: '※設定2〜6の5段階構成（設定1使用時は上下パネル消灯仕様・設定L除外）。AT初当り・機械割・天井（通常時999G+α／リセット650G+α）・ベース（約30.0G）は公表・解析値参照。'
    }),
    world_daistar: makeAtSimpleSpec({
      predId: 'm37', firstHitThreshold: 265,
      name: 'スロット ワールドダイスター',
      payout: [97.8, 98.8, 101.1, 104.0, 107.0, 112.4],
      hitLabel: 'ボーナス初当り回数',
      hitDenom: [306.5, 297.1, 284.1, 262.1, 257.1, 246.6],
      atSpec: { ceiling: 999, coinHold: 30.0, vol: 'standard' },
      note: '※ボーナス初当り確率・機械割・天井（ボーナス間999G+α／リセ・上位ST後600G+α）・ベース（約30.0G）は公表・解析値（P-WORLD・一撃・なな徹・ちょんぼりすた参照）。参考CZ確率：設定1 1/180.6・設定2 1/173.8・設定3 1/168.3・設定4 1/164.9・設定5 1/163.0・設定6 1/156.0。'
    }),
    kanokari: makeAtSimpleSpec({
      predId: 'm38', firstHitThreshold: 235,
      name: 'Lパチスロ 彼女、お借りします',
      payout: [97.7, 98.7, 101.0, 105.5, 110.4, 114.9],
      hitLabel: 'ボーナス初当り回数',
      hitDenom: [269.0, 263.0, 254.0, 235.0, 231.0, 226.0],
      atSpec: { ceiling: 1000, coinHold: 31.0, vol: 'standard' },
      note: '※ボーナス初当り確率・機械割・天井（BIG後1000G／REG後800G）・ベース（約31.0G）は公表・解析値（P-WORLD・DMMぱちタウン・なな徹参照）。参考CZ確率：設定1 1/172〜設定5 1/151。'
    }),
    sengoku_collection6: makeAtSimpleSpec({
      predId: 'm39', firstHitThreshold: 290,
      name: '戦国コレクション6',
      payout: [97.9, 99.1, 100.9, 106.0, 110.1, 114.9],
      hitDenom: [363.6, 350.4, 329.8, 289.4, 268.5, 252.2],
      atSpec: { ceiling: 999, coinHold: 33.7, vol: 'standard' },
      note: '※AT初当り確率・機械割・天井（999G+α／6周期）・ベース（約33.7G）は公表・解析値（ちょんぼりすた・なな徹・777パチガブ参照）。'
    }),
    chibariyo2: makeAtSimpleSpec({
      predId: 'm40', firstHitThreshold: 280,
      name: 'チバリヨ2',
      settings: [1, 2, 4, 5, 6],
      priors: {
        strict: [0.50, 0.36, 0.09, 0.035, 0.015],
        event:  [0.25, 0.25, 0.22, 0.16, 0.12],
        flat:   [0.2, 0.2, 0.2, 0.2, 0.2]
      },
      payout: [97.3, 99.3, 104.7, 109.6, 114.9],
      hitLabel: 'ボーナス初当り回数（天国連チャン除外）',
      hitDenom: [328.0, 314.4, 281.1, 263.3, 224.8],
      atSpec: { ceiling: 999, coinHold: 27.9, vol: 'wild' },
      note: '※設定1・2・4・5・6の5段階。初当り確率・機械割・コイン持ちは解析値参照。データランプの天国連チャン分を含めると過大評価になるため、初当りベースで入力してください。'
    })
  };

  // index.html 用デフォルト機種リスト（既存 m1〜m21 ID 互換を維持し m22〜m40 を追加）
  const PREDICTOR_ORDER = [
    'myjuggler6', 'myjuggler5', 'neo_imjuggler', 'imjuggler_ex', 'gogojuggler3',
    'funkyjuggler2', 'happyjuggler_v3', 'jugglergirls_ss', 'mrjuggler', 'ultramiracle',
    'hokuto_l', 'kabaneri_unato', 'kabaneri_65', 'tokyoghoul_l', 'otome5',
    'nangoku_sp', 'monkeyturn5', 'vvv2', 'lycoris_recoil', 'sao2', 'hokuto_tensei2',
    'hanahana_houou_tensho30', 'mh_rise', 'mh_rise_sunbreak', 'milliongod_kiseki',
    'godzilla_eva2', 'toaru_index2', 'shinuchi_yoshimune', 'magia_record',
    'aobuta', 'mahoako', 'karakuri2', 'enen2', 'kokaku', 'ragnarok',
    'tolove87', 'world_daistar', 'kanokari', 'sengoku_collection6', 'chibariyo2'
  ];

  const PREDICTOR_DEFAULTS = PREDICTOR_ORDER.map((key) => {
    const m = MACHINES[key];
    return {
      id: m.predictor.id,
      name: m.name,
      ruleType: m.predictor.ruleType,
      combThreshold: m.predictor.combThreshold,
      regThreshold: m.predictor.regThreshold,
      diffThreshold: m.predictor.diffThreshold,
      firstHitThreshold: m.predictor.firstHitThreshold,
      minGames: m.predictor.minGames,
      archived: !!m.archived,
      group: m.group
    };
  });

  // ジャグラー10機種のベース設定・ヒキ乖離スペックを MACHINES から自動導出
  const JUGGLER_BASE_SPECS = {};
  const JUGGLER_LUCK_SPECS = {};
  Object.keys(MACHINES).forEach((key) => {
    const m = MACHINES[key];
    if (m.group !== 'juggler') return;
    const bigF = m.primary.find((f) => f.id === 'big');
    const regF = m.primary.find((f) => f.id === 'reg');
    if (!bigF || !regF) return;
    const comb = bigF.denom.map((b, i) => Number((1 / (1 / b + 1 / regF.denom[i])).toFixed(1)));
    JUGGLER_BASE_SPECS[m.name] = {
      comb: comb,
      reg: regF.denom.slice()
    };
    JUGGLER_LUCK_SPECS[m.name] = {
      payout: m.payout.slice(),
      big: bigF.denom.slice(),
      reg: regF.denom.slice(),
      bigM: (m.grapeCalc && m.grapeCalc.bigMedals) || 240,
      regM: (m.grapeCalc && m.grapeCalc.regMedals) || 96
    };
  });

  // log.html 用デフォルト機種名一覧
  const DEFAULT_MACHINE_NAMES = Object.keys(MACHINES).map((key) => MACHINES[key].name);

  global.SlotMachinesData = {
    MACHINES: MACHINES,
    PREDICTOR_DEFAULTS: PREDICTOR_DEFAULTS,
    JUGGLER_BASE_SPECS: JUGGLER_BASE_SPECS,
    JUGGLER_LUCK_SPECS: JUGGLER_LUCK_SPECS,
    DEFAULT_MACHINE_NAMES: DEFAULT_MACHINE_NAMES
  };

  // === v2.7.0 基盤機構パッチ（アーカイブ・検索正規化・汎用Aタイプ拡張対応） ===
  (function () {
    const D = global.SlotMachinesData;
    if (!D) return;

    function normalizeSearchText(str) {
      return String(str || '')
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
        .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
        .replace(/Ⅵ/g, '6').replace(/Ⅴ/g, '5').replace(/Ⅳ/g, '4').replace(/Ⅲ/g, '3').replace(/Ⅱ/g, '2').replace(/Ⅰ/g, '1')
        .replace(/[\s （）()・\-_]/g, '')
        .toLowerCase();
    }

    D.normalizeSearchText = normalizeSearchText;

    const byNorm = {};
    Object.values(D.MACHINES || {}).forEach(m => {
      if (m && m.name) byNorm[normalizeSearchText(m.name)] = m;
    });

    if (Array.isArray(D.PREDICTOR_DEFAULTS)) {
      D.PREDICTOR_DEFAULTS.forEach(p => {
        const hit = byNorm[normalizeSearchText(p.name)];
        p.archived = !!(p.archived || (hit && hit.archived));
        if (!p.group) p.group = (hit && hit.group) ? hit.group : (p.ruleType === 'comb' ? 'juggler' : 'at');
      });
    }

    if (Array.isArray(D.DEFAULT_MACHINE_NAMES)) {
      D.ALL_MACHINE_NAMES = [...D.DEFAULT_MACHINE_NAMES];
      D.DEFAULT_MACHINE_NAMES = D.ALL_MACHINE_NAMES.filter(name => {
        const hit = byNorm[normalizeSearchText(name)];
        return !(hit && hit.archived);
      });
    }
  })();
})(window);