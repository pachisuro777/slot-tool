(function (global) {
  'use strict';

  const VERSION = '2.28.1';
  const ADMIN_PIN = '7777';

  const SCHEMA = {
    est: {
      earlyStrictAlpha:      { min: 0.01, max: 0.50, step: 0.01, label: '序盤撤退 誤捨て率枠（通常日）', unit: '確率 (0.20=20%)', desc: '通常日モデルの1,000G/1,500G撤退目安で許容する設定5・6誤捨て率の上限' },
      earlyEventAlpha:       { min: 0.01, max: 0.50, step: 0.01, label: '序盤撤退 誤捨て率枠（特定日）', unit: '確率 (0.10=10%)', desc: '特定日・フラットモデルの1,000G/1,500G撤退目安で許容する誤捨て率の上限' },
      earlyCutoffCombP:      { min: 0.01, max: 0.30, step: 0.01, label: '早期撤退候補 合算下側確率', unit: '確率 (0.08=8%)', desc: '500G〜1,999Gで合算がこの下側確率未満かつボーダー割れなら早期撤退候補' },
      earlyCutoffRegP:       { min: 0.01, max: 0.30, step: 0.01, label: '早期撤退候補 REG単独下側確率', unit: '確率 (0.05=5%)', desc: 'REG単独がこの下側確率未満（かつ合算が上限未満）で早期撤退候補' },
      earlyCutoffRegCombCap: { min: 0.05, max: 0.60, step: 0.01, label: 'REG単独発動時の合算下側上限', unit: '確率 (0.25=25%)', desc: 'REG単独で早期撤退候補を出す際の合算下側確率の上限ガード' },
      estGrapeWeight:        { min: 0.00, max: 1.00, step: 0.05, label: '逆算ブドウの対数尤度重み', unit: '倍率 (0.60)', desc: '差枚目視誤差を考慮し、逆算ブドウの寄与を実測より抑える重み（0で無効）' },
      goodGrapeHoldLbf:      { min: 0.10, max: 2.00, step: 0.05, label: 'ブドウ良好による早期撤退保留閾値', unit: 'LBF (0.45)', desc: 'ジャグラーでブドウ寄与がこの値以上なら序盤の早期撤退を様子見へ緩和' },
      atSigmaMild:           { min: 0.20, max: 2.50, step: 0.05, label: 'AT機モンテカルロ σ（マイルド）', unit: 'σ (0.65)', desc: 'マイルドプリセットの対数正規獲得分布のばらつき係数' },
      atSigmaStandard:       { min: 0.20, max: 2.50, step: 0.05, label: 'AT機モンテカルロ σ（標準）', unit: 'σ (0.90)', desc: '標準プリセットの対数正規獲得分布のばらつき係数' },
      atSigmaWild:           { min: 0.20, max: 2.50, step: 0.05, label: 'AT機モンテカルロ σ（荒波）', unit: 'σ (1.25)', desc: '荒波プリセットの対数正規獲得分布のばらつき係数' }
    },
    pred: {
      smoothTailPosWeight: { min: 0, max: 20, step: 1, label: 'ベイズ平滑化 疑似標本数（末尾・位置）', unit: '台 (5)', desc: '末尾別・位置別の高挙動率を全体平均へ引き寄せる強度（0で生比率）' },
      smoothUnitWeight:    { min: 0, max: 20, step: 1, label: 'ベイズ平滑化 疑似標本数（台実績）', unit: '台 (4)', desc: '各台の高挙動率を全体平均へ引き寄せる強度' },
      smoothPrevWeight:    { min: 0, max: 20, step: 1, label: 'ベイズ平滑化 疑似標本数（前日遷移）', unit: '台 (4)', desc: '据え置き・上げ・凹み上げ傾向の平滑化強度' },
      diffShrinkK:         { min: 0, max: 20, step: 1, label: '平均差枚の縮小係数 K', unit: '台 (3)', desc: '平均差枚に n/(n+K) を掛けて少数日数の極端な差枚を抑制' },
      weightUnitRate:      { min: 0, max: 60, step: 1, label: 'スコア配点：台実績（高挙動差）', unit: '係数 (34)', desc: '台の補正高挙動率と全体平均の差に対する配点係数' },
      weightTail:          { min: 0, max: 30, step: 1, label: 'スコア配点：末尾傾向', unit: '係数 (14)', desc: '強い末尾（補正高挙動率）への最大配点係数' },
      weightPos:           { min: 0, max: 30, step: 1, label: 'スコア配点：位置傾向（角/角2/中）', unit: '係数 (10)', desc: '位置傾向が良好な場合の配点係数' },
      weightUnfired:       { min: 0, max: 30, step: 1, label: 'スコア加算：前日不発高挙動', unit: 'pt (12)', desc: '前日が不発高挙動（REG/初当り良好×マイナス差枚）だった台の加算点' },
      weightSue:           { min: 0, max: 30, step: 1, label: 'スコア加算：前日高挙動×据え置き', unit: 'pt (10)', desc: '据え置き傾向がある店舗で前日高挙動だった台の加算点' },
      weightAge:           { min: 0, max: 30, step: 1, label: 'スコア加算：前日低挙動×上げ狙い', unit: 'pt (8)', desc: '上げ傾向がある店舗で前日低挙動だった台の加算点' },
      decayHalfLifeDays:   { min: 30, max: 365, step: 10, label: '全期間の時間減衰・標準半減期', unit: '日 (90)', desc: '全期間かつ60日超のデータがある場合に自動適用される時間減衰の標準半減期（自動モード時）' }
    }
  };

  const DEFAULTS = {
    est: {
      earlyStrictAlpha: 0.20,
      earlyEventAlpha: 0.10,
      earlyCutoffCombP: 0.08,
      earlyCutoffRegP: 0.05,
      earlyCutoffRegCombCap: 0.25,
      estGrapeWeight: 0.60,
      goodGrapeHoldLbf: 0.45,
      atSigmaMild: 0.65,
      atSigmaStandard: 0.90,
      atSigmaWild: 1.25
    },
    pred: {
      smoothTailPosWeight: 5,
      smoothUnitWeight: 4,
      smoothPrevWeight: 4,
      diffShrinkK: 3,
      weightUnitRate: 34,
      weightTail: 14,
      weightPos: 10,
      weightUnfired: 12,
      weightSue: 10,
      weightAge: 8,
      decayHalfLifeDays: 90
    }
  };

  function getOverrideStorageKey(isTest) {
    return (isTest ? 'test_' : '') + 'neraidai_admin_tuning_override_v1';
  }

  function getAdminAuthKey(isTest) {
    return (isTest ? 'test_' : '') + 'neraidai_admin_auth_v1';
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (val === '' || val === null || val === undefined || !isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function cloneDefaults() {
    return {
      est: { ...DEFAULTS.est },
      pred: { ...DEFAULTS.pred }
    };
  }

  function clampConfig(raw, base) {
    const srcBase = base || DEFAULTS;
    const out = { est: {}, pred: {} };
    ['est', 'pred'].forEach((sec) => {
      const secSchema = SCHEMA[sec];
      const secBase = (srcBase && srcBase[sec]) || DEFAULTS[sec];
      const secRaw = (raw && raw[sec]) || {};
      Object.keys(secSchema).forEach((k) => {
        const meta = secSchema[k];
        const defVal = secBase[k] !== undefined ? secBase[k] : DEFAULTS[sec][k];
        out[sec][k] = clampNum(secRaw[k], meta.min, meta.max, defVal);
      });
    });
    // パラメータ間の論理的整合（大小関係の自動補正）
    if (out.est.earlyEventAlpha > out.est.earlyStrictAlpha) {
      out.est.earlyEventAlpha = out.est.earlyStrictAlpha;
    }
    if (out.est.earlyCutoffRegP > out.est.earlyCutoffRegCombCap) {
      out.est.earlyCutoffRegP = out.est.earlyCutoffRegCombCap;
    }
    if (out.est.atSigmaStandard < out.est.atSigmaMild) {
      out.est.atSigmaStandard = out.est.atSigmaMild;
    }
    if (out.est.atSigmaWild < out.est.atSigmaStandard) {
      out.est.atSigmaWild = out.est.atSigmaStandard;
    }
    return out;
  }

  function readOverrideRaw(isTest) {
    try {
      const s = localStorage.getItem(getOverrideStorageKey(isTest));
      if (!s) return null;
      const p = JSON.parse(s);
      return (p && typeof p === 'object') ? p : null;
    } catch (e) {
      return null;
    }
  }

  function loadEffectiveConfig(isTest) {
    const raw = readOverrideRaw(isTest);
    const config = clampConfig(raw, DEFAULTS);
    const overrideKeys = [];
    if (raw) {
      ['est', 'pred'].forEach((sec) => {
        Object.keys(SCHEMA[sec]).forEach((k) => {
          if (Math.abs(config[sec][k] - DEFAULTS[sec][k]) > 1e-9) {
            overrideKeys.push(`${sec}.${k}`);
          }
        });
      });
    }
    return {
      config,
      hasOverride: overrideKeys.length > 0,
      overrideCount: overrideKeys.length,
      overrideKeys
    };
  }

  function saveOverride(isTest, candidate) {
    const clamped = clampConfig(candidate, DEFAULTS);
    const diff = { est: {}, pred: {} };
    let changed = 0;
    ['est', 'pred'].forEach((sec) => {
      Object.keys(SCHEMA[sec]).forEach((k) => {
        if (Math.abs(clamped[sec][k] - DEFAULTS[sec][k]) > 1e-9) {
          diff[sec][k] = clamped[sec][k];
          changed++;
        }
      });
    });
    try {
      if (changed === 0) {
        localStorage.removeItem(getOverrideStorageKey(isTest));
      } else {
        localStorage.setItem(getOverrideStorageKey(isTest), JSON.stringify(diff));
      }
      return { ok: true, changed, config: clamped };
    } catch (e) {
      return { ok: false, error: e.message, changed: 0, config: clamped };
    }
  }

  function clearOverride(isTest) {
    try {
      localStorage.removeItem(getOverrideStorageKey(isTest));
      return true;
    } catch (e) {
      return false;
    }
  }

  function verifyPin(input) {
    return String(input || '').trim() === ADMIN_PIN;
  }

  function initAdminEntry(isTest) {
    try {
      const eff = loadEffectiveConfig(isTest);
      const wrap = document.querySelector('.title-wrap');
      if (wrap) {
        const existing = wrap.querySelector('.admin-override-badge');
        if (eff.hasOverride) {
          if (!existing) {
            const b = document.createElement('a');
            b.className = 'admin-override-badge';
            b.href = 'admin.html';
            b.textContent = `ADMIN調整中(${eff.overrideCount})`;
            b.style.cssText = 'font-size:9px;font-weight:800;padding:2px 6px;border-radius:999px;background:rgba(245,158,11,0.22);color:#fde68a;border:1px solid rgba(245,158,11,0.65);text-decoration:none;white-space:nowrap;';
            wrap.appendChild(b);
          } else {
            existing.textContent = `ADMIN調整中(${eff.overrideCount})`;
          }
        } else if (existing) {
          existing.remove();
        }
      }

      const verBadge = document.querySelector('.ver-badge');
      if (verBadge && !verBadge.dataset.adminHooked) {
        verBadge.dataset.adminHooked = '1';
        let tapCount = 0;
        let lastTap = 0;
        verBadge.addEventListener('click', () => {
          const now = Date.now();
          if (now - lastTap > 2500) tapCount = 0;
          lastTap = now;
          tapCount++;
          if (tapCount >= 5) {
            tapCount = 0;
            try {
              if (sessionStorage.getItem(getAdminAuthKey(isTest)) === '1') {
                window.location.href = 'admin.html';
                return;
              }
            } catch (e) {}
            const pin = prompt('管理者モード PIN を入力してください:');
            if (pin === null) return;
            if (verifyPin(pin)) {
              try { sessionStorage.setItem(getAdminAuthKey(isTest), '1'); } catch (e) {}
              window.location.href = 'admin.html';
            } else {
              alert('PIN が一致しません。');
            }
          }
        });
      }
    } catch (e) {
      console.warn('initAdminEntry skipped:', e);
    }
  }

  function generateConfigJsSource(newConfig, pinOverride) {
    const safeCfg = clampConfig(newConfig, DEFAULTS);
    const usePin = String(pinOverride || ADMIN_PIN).replace(/[^0-9A-Za-z_-]/g, '').slice(0, 12) || ADMIN_PIN;
    const schemaJson = JSON.stringify(SCHEMA, null, 2).replace(/\n/g, '\n  ');
    const defaultsJson = JSON.stringify(safeCfg, null, 2).replace(/\n/g, '\n  ');
    return [
      '(function (global) {',
      "  'use strict';",
      '',
      `  const VERSION = '${VERSION}';`,
      `  const ADMIN_PIN = '${usePin}';`,
      '',
      `  const SCHEMA = ${schemaJson};`,
      '',
      `  const DEFAULTS = ${defaultsJson};`,
      '',
      '  ' + getOverrideStorageKey.toString(),
      '',
      '  ' + getAdminAuthKey.toString(),
      '',
      '  ' + clampNum.toString(),
      '',
      '  ' + cloneDefaults.toString(),
      '',
      '  ' + clampConfig.toString(),
      '',
      '  ' + readOverrideRaw.toString(),
      '',
      '  ' + loadEffectiveConfig.toString(),
      '',
      '  ' + saveOverride.toString(),
      '',
      '  ' + clearOverride.toString(),
      '',
      '  ' + verifyPin.toString(),
      '',
      '  ' + initAdminEntry.toString(),
      '',
      '  ' + generateConfigJsSource.toString(),
      '',
      '  global.SlotTuningConfig = {',
      '    version: VERSION,',
      '    schema: SCHEMA,',
      '    defaults: DEFAULTS,',
      '    getOverrideStorageKey,',
      '    getAdminAuthKey,',
      '    cloneDefaults,',
      '    clampConfig,',
      '    loadEffectiveConfig,',
      '    saveOverride,',
      '    clearOverride,',
      '    verifyPin,',
      '    initAdminEntry,',
      '    generateConfigJsSource',
      '  };',
      '})(window);',
      ''
    ].join('\n');
  }

  global.SlotTuningConfig = {
    version: VERSION,
    schema: SCHEMA,
    defaults: DEFAULTS,
    getOverrideStorageKey,
    getAdminAuthKey,
    cloneDefaults,
    clampConfig,
    loadEffectiveConfig,
    saveOverride,
    clearOverride,
    verifyPin,
    initAdminEntry,
    generateConfigJsSource
  };
})(window);
