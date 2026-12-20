/* bayes-core.js v3.3.7 - SLOT ANALYTICS 共通ベイズ推定・SPRT逐次検定・逆算ブドウ・確信度/Aタイプ残G/What-If・AT天井/MC計算コア */
(function (global) {
  'use strict';

  const VERSION = '3.3.7';

  function getNumFrom(obj, id) {
    const v = obj ? obj[id] : undefined;
    if (v === undefined || v === '' || v === null) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  }

  function logGamma(z) {
    const p = [
      676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012,
      9.9843695780195716e-6, 1.5056327351493116e-7
    ];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    z -= 1;
    let x = 0.99999999999980993;
    for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
    const t = z + p.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }

  function binomLogPmf(k, n, p) {
    if (k < 0 || k > n) return -1e300;
    if (p <= 0) return k === 0 ? 0 : -1e300;
    if (p >= 1) return k === n ? 0 : -1e300;
    return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log(1 - p);
  }

  function binomCdf(k, n, p) {
    const ki = Math.floor(k);
    const ni = Math.round(n);
    if (ni <= 0) return 1.0;
    if (ki < 0) return 0.0;
    if (ki >= ni) return 1.0;
    if (p <= 0) return 1.0;
    if (p >= 1) return 0.0;
    const mean = ni * p;
    if (ki <= mean) {
      let s = 0;
      for (let i = ki; i >= 0; i--) {
        const term = Math.exp(binomLogPmf(i, ni, p));
        s += term;
        if (term < 1e-15 && i < ki) break;
      }
      return Math.min(1, Math.max(0, s));
    } else {
      let s = 0;
      for (let i = ki + 1; i <= ni; i++) {
        const term = Math.exp(binomLogPmf(i, ni, p));
        s += term;
        if (term < 1e-15 && i > ki + 1) break;
      }
      return Math.min(1, Math.max(0, 1 - s));
    }
  }

  function logBinomLik(k, n, p) {
    if (n <= 0 || k < 0 || k > n) return 0;
    if (p <= 0) return k === 0 ? 0 : -1e9;
    if (p >= 1) return k === n ? 0 : -1e9;
    return k * Math.log(p) + (n - k) * Math.log(1 - p);
  }

  function normCdf(z) {
    const sign = z < 0 ? -1 : 1;
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return 0.5 * (1 + sign * y);
  }

  function logMeanExp(vals) {
    if (!vals || vals.length === 0) return 0;
    const mx = Math.max.apply(null, vals);
    if (mx < -1e11) return -1e12;
    const sum = vals.reduce(function (acc, v) { return acc + Math.exp(v - mx); }, 0);
    return mx + Math.log(sum / vals.length);
  }

  function estimateJugglerGrape(m, games, big, reg, diff, cherryAccOpt) {
    if (!m || !games || games <= 0 || big === null || reg === null || diff === null) return null;
    const gc = m.grapeCalc || { bigMedals: 240, regMedals: 96, grapePay: 8, cherryPay: 2, cherryDenom: 35.0 };
    const cherryAcc = (cherryAccOpt !== undefined && cherryAccOpt !== null && Number(cherryAccOpt) > 0) ? Number(cherryAccOpt) : 1.0;
    const totalIn = games * 3;
    const bonusOut = big * gc.bigMedals + reg * gc.regMedals;
    const replayOut = (games / 7.298) * 3;
    const cherryOut = (games / gc.cherryDenom) * gc.cherryPay * cherryAcc;
    const grapeMedals = diff + totalIn - bonusOut - replayOut - cherryOut;
    const estCount = Math.round(grapeMedals / gc.grapePay);
    if (estCount <= 0 || estCount >= games) return null;
    return { count: estCount, denom: games / estCount };
  }

  // 自力区間逆算ブドウの段階的重み（自力500G未満は0＝参考表示のみ、500〜1,500Gで0.20→maxWeightへ線形上昇）
  function calcSelfReverseGrapeWeight(selfGames, maxWeightOpt) {
    const g = Number(selfGames) || 0;
    const maxW = (typeof maxWeightOpt === 'number' && isFinite(maxWeightOpt)) ? Math.max(0, Math.min(1, maxWeightOpt)) : 0.60;
    if (g < 500 || maxW <= 0) return 0;
    if (g >= 1500) return maxW;
    const minW = Math.min(0.20, maxW);
    return minW + (maxW - minW) * ((g - 500) / 1000);
  }

  function calcLogBayesFactor(llArr, m) {
    const lowSet = m.settings.slice(0, 2);
    const highVals = [], lowVals = [];
    m.settings.forEach(function (s, i) {
      if (s >= 4) highVals.push(llArr[i]);
      if (lowSet.includes(s)) lowVals.push(llArr[i]);
    });
    if (highVals.length === 0 || lowVals.length === 0) return 0;
    return logMeanExp(highVals) - logMeanExp(lowVals);
  }

  // 内部共通：1設定インデックスに対する対数尤度（事前確率除く）
  function calcSettingLogLik(m, idx, baseGames, addG, addB, addR, myGames, srcInputs, cherryAcc, simpleOnly, estG, estGrapeWeight, selfRevGrape) {
    const games = baseGames + addG;
    let ll = 0;

    if (m.mode === 'juggler') {
      const big = getNumFrom(srcInputs, 'big');
      const reg = getNumFrom(srcInputs, 'reg');
      const pBig = 1 / m.primary.find(function (f) { return f.id === 'big'; }).denom[idx];
      const pReg = 1 / m.primary.find(function (f) { return f.id === 'reg'; }).denom[idx];

      if (simpleOnly) {
        if (games > 0 && big !== null) ll += logBinomLik(big + addB, games, pBig);
        if (games > 0 && reg !== null) ll += logBinomLik(reg + addR, games, pReg);
      } else {
        const grape = getNumFrom(srcInputs, 'grape');
        const soloReg = getNumFrom(srcInputs, 'soloReg');
        const cherReg = getNumFrom(srcInputs, 'cherReg');
        const nonDupCherry = getNumFrom(srcInputs, 'nonDupCherry');
        const soloBig = getNumFrom(srcInputs, 'soloBig');
        const cherBig = getNumFrom(srcInputs, 'cherBig');
        const fGrape = m.details.find(function (f) { return f.id === 'grape'; });
        const fSoloR = m.details.find(function (f) { return f.id === 'soloReg'; });
        const fCherR = m.details.find(function (f) { return f.id === 'cherReg'; });
        const fNonDupCh = m.details.find(function (f) { return f.id === 'nonDupCherry'; });
        const fSoloB = m.details.find(function (f) { return f.id === 'soloBig'; });
        const fCherB = m.details.find(function (f) { return f.id === 'cherBig'; });

        // BIG（単独BIG・チェリー重複BIGの残余BIG分離計算）
        const hasSoloB = !!(myGames > 0 && soloBig !== null && fSoloB && fSoloB.denom);
        const hasCherB = !!(myGames > 0 && cherBig !== null && fCherB && fCherB.denom);
        if (hasSoloB && hasCherB) {
          const pSoloB = 1 / fSoloB.denom[idx];
          const pCherB = 1 / fCherB.denom[idx];
          const pRareB = Math.max(0, pBig - pSoloB - pCherB);
          ll += logBinomLik(soloBig, myGames, pSoloB);
          ll += logBinomLik(cherBig, myGames, pCherB);
          if (big !== null && baseGames > 0) {
            const prevG = Math.max(0, baseGames - myGames);
            const remB = Math.max(0, big - (soloBig + cherBig));
            if (prevG > 0 || pRareB > 1e-6) {
              const nRem = prevG > 0 ? baseGames : myGames;
              const pRem = Math.min(0.999, Math.max(1e-9, (prevG * pBig + myGames * pRareB) / nRem));
              if (remB <= nRem) ll += logBinomLik(remB, nRem, pRem);
            }
          }
          if (addG > 0) ll += logBinomLik(addB, addG, pBig);
        } else if (hasSoloB || hasCherB) {
          const knownB = hasSoloB ? soloBig : cherBig;
          const pKnownB = hasSoloB ? (1 / fSoloB.denom[idx]) : (1 / fCherB.denom[idx]);
          const pOtherMyB = Math.max(1e-9, pBig - pKnownB);
          ll += logBinomLik(knownB, myGames, pKnownB);
          if (big !== null && baseGames > 0) {
            const prevG = Math.max(0, baseGames - myGames);
            const remB = Math.max(0, big - knownB);
            const pRemB = Math.min(0.999, Math.max(1e-9, (myGames * pOtherMyB + prevG * pBig) / baseGames));
            if (remB <= baseGames) ll += logBinomLik(remB, baseGames, pRemB);
          }
          if (addG > 0) ll += logBinomLik(addB, addG, pBig);
        } else if (games > 0 && big !== null) {
          ll += logBinomLik(big + addB, games, pBig);
        }

        // REG（単独REG・チェリー重複REG分離計算）
        const pGrape = 1 / fGrape.denom[idx];
        const pSolo = 1 / fSoloR.denom[idx];
        const pCher = 1 / fCherR.denom[idx];
        const hasSolo = myGames > 0 && soloReg !== null;
        const hasCher = myGames > 0 && cherReg !== null;
        if (hasSolo && hasCher) {
          ll += logBinomLik(soloReg, myGames, pSolo);
          ll += logBinomLik(cherReg, myGames, pCher);
          if (baseGames > myGames && reg !== null) {
            const prevG = baseGames - myGames;
            const prevR = Math.max(0, reg - (soloReg + cherReg));
            if (prevR <= prevG) ll += logBinomLik(prevR, prevG, pReg);
          }
          if (addG > 0) ll += logBinomLik(addR, addG, pReg);
        } else if (hasSolo || hasCher) {
          const knownR = hasSolo ? soloReg : cherReg;
          const pKnown = hasSolo ? pSolo : pCher;
          const pOtherMy = hasSolo ? pCher : pSolo;
          ll += logBinomLik(knownR, myGames, pKnown);
          if (reg !== null && baseGames > 0) {
            const prevG = Math.max(0, baseGames - myGames);
            const remR = Math.max(0, reg - knownR);
            const pRem = (myGames * pOtherMy + prevG * pReg) / baseGames;
            if (remR <= baseGames) ll += logBinomLik(remR, baseGames, pRem);
          }
          if (addG > 0) ll += logBinomLik(addR, addG, pReg);
        } else if (games > 0 && reg !== null) {
          ll += logBinomLik(reg + addR, games, pReg);
        }

        // 非重複チェリー（重複ボーナスと独立した非重複分のみ）
        if (myGames > 0 && nonDupCherry !== null && fNonDupCh && fNonDupCh.denom) {
          ll += logBinomLik(nonDupCherry, myGames, 1 / fNonDupCh.denom[idx]);
        }

        // ブドウ排他優先順位：1. 実測ブドウ(重み1.0) > 2. 自力区間逆算(重み段階付) > 3. 台全体差枚逆算(重みestGrapeWeight)
        if (myGames > 0 && grape !== null) {
          ll += logBinomLik(grape, myGames, pGrape);
        } else if (selfRevGrape && selfRevGrape.games > 0 && selfRevGrape.count > 0 && selfRevGrape.weight > 0) {
          ll += selfRevGrape.weight * logBinomLik(selfRevGrape.count, selfRevGrape.games, pGrape);
        } else if (estG && estGrapeWeight > 0) {
          ll += estGrapeWeight * logBinomLik(estG.count, baseGames, pGrape);
        }
      }
    } else if (m.mode === 'custom_a') {
      const big = getNumFrom(srcInputs, 'big');
      const reg = getNumFrom(srcInputs, 'reg');
      const pBig = 1 / m.primary.find(function (f) { return f.id === 'big'; }).denom[idx];
      const pReg = 1 / m.primary.find(function (f) { return f.id === 'reg'; }).denom[idx];
      if (games > 0 && big !== null) ll += logBinomLik(big + addB, games, pBig);
      if (games > 0 && reg !== null) ll += logBinomLik(reg + addR, games, pReg);
      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial || f.isRateTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (f.rateTrialId) {
            const tr = getNumFrom(srcInputs, f.rateTrialId) || 0;
            if (tr > 0 && v !== null && v <= tr) ll += logBinomLik(v, tr, f.rate[idx]);
          } else if (myGames > 0 && v !== null) {
            ll += logBinomLik(v, myGames, 1 / f.denom[idx]);
          }
        });
      }
    } else if (m.mode === 'at_simple') {
      const atHit = getNumFrom(srcInputs, 'atHit');
      const pAt = 1 / m.primary.find(function (f) { return f.id === 'atHit'; }).denom[idx];
      if (games > 0 && atHit !== null) ll += logBinomLik(atHit, games, pAt);

      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial || f.isRateTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (f.rateTrialId) {
            const tr = getNumFrom(srcInputs, f.rateTrialId) || 0;
            if (tr > 0 && v !== null && v <= tr) ll += logBinomLik(v, tr, f.rate[idx]);
          } else if (myGames > 0 && v !== null) {
            ll += logBinomLik(v, myGames, 1 / f.denom[idx]);
          }
        });
      }
    } else if (m.mode === 'tokyoghoul') {
      const atHit = getNumFrom(srcInputs, 'atHit');
      const czHit = simpleOnly ? null : getNumFrom(srcInputs, 'czHit');
      const pAt = 1 / m.primary.find(function (f) { return f.id === 'atHit'; }).denom[idx];
      const pCz = 1 / m.primary.find(function (f) { return f.id === 'czHit'; }).denom[idx];

      if (games > 0 && atHit !== null && czHit !== null) {
        ll += 0.7 * logBinomLik(atHit, games, pAt);
        ll += 0.5 * logBinomLik(czHit, games, pCz);
      } else if (games > 0 && atHit !== null) {
        ll += logBinomLik(atHit, games, pAt);
      } else if (games > 0 && czHit !== null) {
        ll += logBinomLik(czHit, games, pCz);
      }

      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (myGames > 0 && v !== null) {
            const weight = (f.id === 'rizeCz' && czHit !== null) ? 0.7 : 1.0;
            ll += weight * logBinomLik(v, myGames, 1 / f.denom[idx]);
          }
        });
      }
    } else if (m.mode === 'kabaneri') {
      const bonus = getNumFrom(srcInputs, 'bonus');
      const stHit = simpleOnly ? null : getNumFrom(srcInputs, 'stHit');
      const pBonus = 1 / m.primary.find(function (f) { return f.id === 'bonus'; }).denom[idx];
      const pSt = 1 / m.primary.find(function (f) { return f.id === 'stHit'; }).denom[idx];

      if (games > 0 && bonus !== null && stHit !== null && bonus >= stHit && bonus > 0) {
        ll += logBinomLik(bonus, games, pBonus);
        const pStGivenB = Math.min(0.999, Math.max(0.001, pSt / pBonus));
        ll += logBinomLik(stHit, bonus, pStGivenB);
      } else if (games > 0 && bonus !== null) {
        ll += logBinomLik(bonus, games, pBonus);
      } else if (games > 0 && stHit !== null) {
        ll += logBinomLik(stHit, games, pSt);
      }

      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (myGames > 0 && v !== null) ll += logBinomLik(v, myGames, 1 / f.denom[idx]);
        });
      }
    }
    return ll;
  }

  function computePosteriorFor(m, priorArr, allowedSettings, addNoBonusGames, srcInputs, cherryAcc, simpleOnly, extraBonus, opts) {
    const o = opts || {};
    const estGrapeWeight = (typeof o.estGrapeWeight === 'number' && isFinite(o.estGrapeWeight)) ? o.estGrapeWeight : 0.60;
    const selfRevGrape = o.selfReverseGrape || null;
    const addG = addNoBonusGames || 0;
    const addB = (extraBonus && extraBonus.addB) ? extraBonus.addB : 0;
    const addR = (extraBonus && extraBonus.addR) ? extraBonus.addR : 0;
    const baseGames = getNumFrom(srcInputs, 'games') || 0;
    const myGames = simpleOnly ? 0 : (getNumFrom(srcInputs, 'myGames') || 0);
    const estG = (!simpleOnly && m.mode === 'juggler' && !selfRevGrape)
      ? estimateJugglerGrape(m, baseGames, getNumFrom(srcInputs, 'big'), getNumFrom(srcInputs, 'reg'), getNumFrom(srcInputs, 'diff'), cherryAcc)
      : null;

    const logPosts = m.settings.map(function (s, idx) {
      if (!allowedSettings.includes(s)) return -1e12;
      const lp = Math.log(Math.max(priorArr[idx], 1e-9));
      const ll = calcSettingLogLik(m, idx, baseGames, addG, addB, addR, myGames, srcInputs, cherryAcc, simpleOnly, estG, estGrapeWeight, selfRevGrape);
      return lp + ll;
    });

    const maxLp = Math.max.apply(null, logPosts);
    const exps = logPosts.map(function (lp) { return (lp < -1e11) ? 0 : Math.exp(lp - maxLp); });
    const sumExp = exps.reduce(function (a, b) { return a + b; }, 0);
    const probs = sumExp > 0 ? exps.map(function (e) { return e / sumExp; }) : m.settings.map(function () { return 0; });

    let p4plus = 0, p56 = 0, expPayout = 0;
    m.settings.forEach(function (s, i) {
      if (s >= 4) p4plus += probs[i];
      if (s >= 5) p56 += probs[i];
      expPayout += probs[i] * m.payout[i];
    });
    return { probs: probs, p4plus: p4plus, p56: p56, expPayout: expPayout };
  }

  function computeFactorContributions(m, srcInputs, cherryAcc, simpleOnly, opts) {
    const o = opts || {};
    const estGrapeWeight = (typeof o.estGrapeWeight === 'number' && isFinite(o.estGrapeWeight)) ? o.estGrapeWeight : 0.60;
    const selfRevGrape = o.selfReverseGrape || null;
    const games = getNumFrom(srcInputs, 'games') || 0;
    const myGames = simpleOnly ? 0 : (getNumFrom(srcInputs, 'myGames') || 0);
    const factors = [];

    const pushFactor = function (id, label, measureTxt, llFn) {
      const llArr = m.settings.map(function (s, idx) { return llFn(idx); });
      const lbf = calcLogBayesFactor(llArr, m);
      if (isFinite(lbf)) {
        factors.push({ id: id, label: label, measureTxt: measureTxt, lbf: lbf });
      }
    };

    if (m.mode === 'juggler') {
      const big = getNumFrom(srcInputs, 'big');
      const reg = getNumFrom(srcInputs, 'reg');
      const bigD = m.primary.find(function (f) { return f.id === 'big'; }).denom;
      const regD = m.primary.find(function (f) { return f.id === 'reg'; }).denom;
      if (simpleOnly) {
        if (games > 0 && big !== null) {
          pushFactor('big', 'BIG確率', big > 0 ? '1/' + (games / big).toFixed(1) : '0回', function (i) { return logBinomLik(big, games, 1 / bigD[i]); });
        }
        if (games > 0 && reg !== null) {
          pushFactor('reg', 'REG確率', reg > 0 ? '1/' + (games / reg).toFixed(1) : '0回', function (i) { return logBinomLik(reg, games, 1 / regD[i]); });
        }
      } else {
        const grape = getNumFrom(srcInputs, 'grape');
        const soloReg = getNumFrom(srcInputs, 'soloReg');
        const cherReg = getNumFrom(srcInputs, 'cherReg');
        const nonDupCherry = getNumFrom(srcInputs, 'nonDupCherry');
        const soloBig = getNumFrom(srcInputs, 'soloBig');
        const cherBig = getNumFrom(srcInputs, 'cherBig');
        const gD = m.details.find(function (f) { return f.id === 'grape'; }).denom;
        const sD = m.details.find(function (f) { return f.id === 'soloReg'; }).denom;
        const cD = m.details.find(function (f) { return f.id === 'cherReg'; }).denom;
        const fNonDupCh = m.details.find(function (f) { return f.id === 'nonDupCherry'; });
        const fSoloB = m.details.find(function (f) { return f.id === 'soloBig'; });
        const fCherB = m.details.find(function (f) { return f.id === 'cherBig'; });

        const hasSoloB = !!(myGames > 0 && soloBig !== null && fSoloB && fSoloB.denom);
        const hasCherB = !!(myGames > 0 && cherBig !== null && fCherB && fCherB.denom);
        if (hasSoloB && hasCherB) {
          const sbD = fSoloB.denom;
          const cbD = fCherB.denom;
          pushFactor('soloBig', '単独BIG', soloBig > 0 ? '1/' + (myGames / soloBig).toFixed(0) : '0回', function (i) { return logBinomLik(soloBig, myGames, 1 / sbD[i]); });
          pushFactor('cherBig', 'チェリーBIG', cherBig > 0 ? '1/' + (myGames / cherBig).toFixed(0) : '0回', function (i) { return logBinomLik(cherBig, myGames, 1 / cbD[i]); });
          if (big !== null && games > 0) {
            const prevG = Math.max(0, games - myGames);
            const remB = Math.max(0, big - (soloBig + cherBig));
            const anyRare = m.settings.some(function (_s, i) { return Math.max(0, 1 / bigD[i] - 1 / sbD[i] - 1 / cbD[i]) > 1e-6; });
            if (prevG > 0 || anyRare) {
              const nRem = prevG > 0 ? games : myGames;
              const remLbl = prevG > 0 ? '前任/レアBIG' : 'レア役重複BIG';
              if (remB <= nRem) {
                pushFactor('prevBig', remLbl, remB > 0 ? '1/' + (nRem / remB).toFixed(0) : '0回', function (i) {
                  const pRare = Math.max(0, 1 / bigD[i] - 1 / sbD[i] - 1 / cbD[i]);
                  const pRem = Math.min(0.999, Math.max(1e-9, (prevG * (1 / bigD[i]) + myGames * pRare) / nRem));
                  return logBinomLik(remB, nRem, pRem);
                });
              }
            }
          }
        } else if (hasSoloB || hasCherB) {
          const knownB = hasSoloB ? soloBig : cherBig;
          const knownId = hasSoloB ? 'soloBig' : 'cherBig';
          const knownLbl = hasSoloB ? '単独BIG' : 'チェリーBIG';
          const knownD = hasSoloB ? fSoloB.denom : fCherB.denom;
          pushFactor(knownId, knownLbl, knownB > 0 ? '1/' + (myGames / knownB).toFixed(0) : '0回', function (i) { return logBinomLik(knownB, myGames, 1 / knownD[i]); });
          if (big !== null && games > 0) {
            const prevG = Math.max(0, games - myGames);
            const remB = Math.max(0, big - knownB);
            if (remB <= games) {
              const remLbl = prevG === 0 ? (hasSoloB ? '残余(チェリー等BIG)' : '残余(単独等BIG)') : '残余BIG(前任等)';
              const remBaseG = prevG === 0 ? myGames : games;
              pushFactor('prevBig', remLbl, remB > 0 ? '1/' + (remBaseG / remB).toFixed(0) : '0回', function (i) {
                const pOtherMy = Math.max(1e-9, 1 / bigD[i] - 1 / knownD[i]);
                const pRem = Math.min(0.999, Math.max(1e-9, (myGames * pOtherMy + prevG * (1 / bigD[i])) / games));
                return logBinomLik(remB, games, pRem);
              });
            }
          }
        } else if (games > 0 && big !== null) {
          pushFactor('big', 'BIG確率', big > 0 ? '1/' + (games / big).toFixed(1) : '0回', function (i) { return logBinomLik(big, games, 1 / bigD[i]); });
        }

        const hasSolo = myGames > 0 && soloReg !== null;
        const hasCher = myGames > 0 && cherReg !== null;
        if (hasSolo && hasCher) {
          pushFactor('soloReg', '単独REG', soloReg > 0 ? '1/' + (myGames / soloReg).toFixed(0) : '0回', function (i) { return logBinomLik(soloReg, myGames, 1 / sD[i]); });
          pushFactor('cherReg', 'チェリーREG', cherReg > 0 ? '1/' + (myGames / cherReg).toFixed(0) : '0回', function (i) { return logBinomLik(cherReg, myGames, 1 / cD[i]); });
          if (games > myGames && reg !== null) {
            const prevG = games - myGames;
            const prevR = Math.max(0, reg - (soloReg + cherReg));
            if (prevR <= prevG) {
              pushFactor('prevReg', '前任REG', prevR > 0 ? '1/' + (prevG / prevR).toFixed(0) : '0回', function (i) { return logBinomLik(prevR, prevG, 1 / regD[i]); });
            }
          }
        } else if (hasSolo || hasCher) {
          const knownR = hasSolo ? soloReg : cherReg;
          const knownId = hasSolo ? 'soloReg' : 'cherReg';
          const knownLbl = hasSolo ? '単独REG' : 'チェリーREG';
          const knownD = hasSolo ? sD : cD;
          const otherD = hasSolo ? cD : sD;
          pushFactor(knownId, knownLbl, knownR > 0 ? '1/' + (myGames / knownR).toFixed(0) : '0回', function (i) { return logBinomLik(knownR, myGames, 1 / knownD[i]); });
          if (reg !== null && games > 0) {
            const prevG = Math.max(0, games - myGames);
            const remR = Math.max(0, reg - knownR);
            if (remR <= games) {
              const remLbl = prevG === 0 ? (hasSolo ? '推定チェリーREG' : '推定単独REG') : '残余REG(前任等)';
              const remBaseG = prevG === 0 ? myGames : games;
              pushFactor('prevReg', remLbl, remR > 0 ? '1/' + (remBaseG / remR).toFixed(0) : '0回', function (i) {
                const pRem = (myGames * (1 / otherD[i]) + prevG * (1 / regD[i])) / games;
                return logBinomLik(remR, games, pRem);
              });
            }
          }
        } else if (games > 0 && reg !== null) {
          pushFactor('reg', 'REG確率', reg > 0 ? '1/' + (games / reg).toFixed(1) : '0回', function (i) { return logBinomLik(reg, games, 1 / regD[i]); });
        }

        if (myGames > 0 && nonDupCherry !== null && fNonDupCh && fNonDupCh.denom) {
          pushFactor('nonDupCherry', '非重複チェリー', nonDupCherry > 0 ? '1/' + (myGames / nonDupCherry).toFixed(1) : '0回', function (i) { return logBinomLik(nonDupCherry, myGames, 1 / fNonDupCh.denom[i]); });
        }

        const estG = !selfRevGrape ? estimateJugglerGrape(m, games, big, reg, getNumFrom(srcInputs, 'diff'), cherryAcc) : null;
        if (myGames > 0 && grape !== null) {
          pushFactor('grape', '実測ブドウ', grape > 0 ? '1/' + (myGames / grape).toFixed(2) : '0回', function (i) { return logBinomLik(grape, myGames, 1 / gD[i]); });
        } else if (selfRevGrape && selfRevGrape.games > 0 && selfRevGrape.count > 0 && selfRevGrape.weight > 0) {
          pushFactor('grape', '自力逆算ブドウ', '1/' + (selfRevGrape.games / selfRevGrape.count).toFixed(2), function (i) { return selfRevGrape.weight * logBinomLik(selfRevGrape.count, selfRevGrape.games, 1 / gD[i]); });
        } else if (estG && estGrapeWeight > 0) {
          pushFactor('grape', '逆算ブドウ', '1/' + estG.denom.toFixed(2), function (i) { return estGrapeWeight * logBinomLik(estG.count, games, 1 / gD[i]); });
        }
      }
    } else if (m.mode === 'custom_a') {
      const big = getNumFrom(srcInputs, 'big');
      const reg = getNumFrom(srcInputs, 'reg');
      const bigD = m.primary.find(function (f) { return f.id === 'big'; }).denom;
      const regD = m.primary.find(function (f) { return f.id === 'reg'; }).denom;
      if (games > 0 && big !== null) pushFactor('big', 'BIG確率', big > 0 ? '1/' + (games / big).toFixed(1) : '0回', function (i) { return logBinomLik(big, games, 1 / bigD[i]); });
      if (games > 0 && reg !== null) pushFactor('reg', 'REG確率', reg > 0 ? '1/' + (games / reg).toFixed(1) : '0回', function (i) { return logBinomLik(reg, games, 1 / regD[i]); });
      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial || f.isRateTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (f.rateTrialId) {
            const tr = getNumFrom(srcInputs, f.rateTrialId) || 0;
            if (tr > 0 && v !== null && v <= tr) {
              pushFactor(f.id, f.label.replace(/^うち|回数$/g, ''), ((v / tr) * 100).toFixed(1) + '%', function (i) { return logBinomLik(v, tr, f.rate[i]); });
            }
          } else if (myGames > 0 && v !== null) {
            pushFactor(f.id, f.label.replace(/回数$/, ''), v > 0 ? '1/' + (myGames / v).toFixed(1) : '0回', function (i) { return logBinomLik(v, myGames, 1 / f.denom[i]); });
          }
        });
      }
    } else if (m.mode === 'at_simple') {
      const atHit = getNumFrom(srcInputs, 'atHit');
      const atF = m.primary.find(function (f) { return f.id === 'atHit'; });
      if (games > 0 && atHit !== null && atF) {
        pushFactor('atHit', atF.label.replace(/回数$/, ''), atHit > 0 ? '1/' + (games / atHit).toFixed(1) : '0回', function (i) { return logBinomLik(atHit, games, 1 / atF.denom[i]); });
      }
      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial || f.isRateTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (f.rateTrialId) {
            const tr = getNumFrom(srcInputs, f.rateTrialId) || 0;
            if (tr > 0 && v !== null && v <= tr) {
              pushFactor(f.id, f.label.replace(/回数$/, ''), ((v / tr) * 100).toFixed(0) + '%', function (i) { return logBinomLik(v, tr, f.rate[i]); });
            }
          } else if (myGames > 0 && v !== null) {
            pushFactor(f.id, f.label.replace(/回数$/, ''), v > 0 ? '1/' + (myGames / v).toFixed(1) : '0回', function (i) { return logBinomLik(v, myGames, 1 / f.denom[i]); });
          }
        });
      }
    } else if (m.mode === 'tokyoghoul') {
      const atHit = getNumFrom(srcInputs, 'atHit');
      const czHit = simpleOnly ? null : getNumFrom(srcInputs, 'czHit');
      const atD = m.primary.find(function (f) { return f.id === 'atHit'; }).denom;
      const czD = m.primary.find(function (f) { return f.id === 'czHit'; }).denom;
      if (games > 0 && atHit !== null && czHit !== null) {
        pushFactor('atHit', 'AT初当り(重み0.7)', atHit > 0 ? '1/' + (games / atHit).toFixed(1) : '0回', function (i) { return 0.7 * logBinomLik(atHit, games, 1 / atD[i]); });
        pushFactor('czHit', 'CZ初当り(重み0.5)', czHit > 0 ? '1/' + (games / czHit).toFixed(1) : '0回', function (i) { return 0.5 * logBinomLik(czHit, games, 1 / czD[i]); });
      } else if (games > 0 && atHit !== null) {
        pushFactor('atHit', 'AT初当り', atHit > 0 ? '1/' + (games / atHit).toFixed(1) : '0回', function (i) { return logBinomLik(atHit, games, 1 / atD[i]); });
      } else if (games > 0 && czHit !== null) {
        pushFactor('czHit', 'CZ初当り', czHit > 0 ? '1/' + (games / czHit).toFixed(1) : '0回', function (i) { return logBinomLik(czHit, games, 1 / czD[i]); });
      }
      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (myGames > 0 && v !== null) {
            const w = (f.id === 'rizeCz' && czHit !== null) ? 0.7 : 1.0;
            pushFactor(f.id, f.label.replace(/回数$/, ''), v > 0 ? '1/' + (myGames / v).toFixed(1) : '0回', function (i) { return w * logBinomLik(v, myGames, 1 / f.denom[i]); });
          }
        });
      }
    } else if (m.mode === 'kabaneri') {
      const bonus = getNumFrom(srcInputs, 'bonus');
      const stHit = simpleOnly ? null : getNumFrom(srcInputs, 'stHit');
      const bD = m.primary.find(function (f) { return f.id === 'bonus'; }).denom;
      const stD = m.primary.find(function (f) { return f.id === 'stHit'; }).denom;
      if (games > 0 && bonus !== null && stHit !== null && bonus >= stHit && bonus > 0) {
        pushFactor('bonus', 'ボーナス初当り', '1/' + (games / bonus).toFixed(1), function (i) { return logBinomLik(bonus, games, 1 / bD[i]); });
        pushFactor('stHit', 'ST突入率(条件付)', ((stHit / bonus) * 100).toFixed(0) + '%', function (i) {
          const pStGivenB = Math.min(0.999, Math.max(0.001, (1 / stD[i]) / (1 / bD[i])));
          return logBinomLik(stHit, bonus, pStGivenB);
        });
      } else if (games > 0 && bonus !== null) {
        pushFactor('bonus', 'ボーナス初当り', bonus > 0 ? '1/' + (games / bonus).toFixed(1) : '0回', function (i) { return logBinomLik(bonus, games, 1 / bD[i]); });
      } else if (games > 0 && stHit !== null) {
        pushFactor('stHit', 'ST初当り', stHit > 0 ? '1/' + (games / stHit).toFixed(1) : '0回', function (i) { return logBinomLik(stHit, games, 1 / stD[i]); });
      }
      if (!simpleOnly) {
        (m.details || []).forEach(function (f) {
          if (f.isTrial) return;
          const v = getNumFrom(srcInputs, f.id);
          if (myGames > 0 && v !== null) {
            pushFactor(f.id, f.label.replace(/回数$/, ''), v > 0 ? '1/' + (myGames / v).toFixed(1) : '0回', function (i) { return logBinomLik(v, myGames, 1 / f.denom[i]); });
          }
        });
      }
    }
    return factors;
  }

  // Aタイプ用 逐次確率比検定（Wald SPRT: H1=設定5・6混合 vs H0=設定1・2混合）
  function computeATypeSPRT(m, srcInputs, opts) {
    const o = opts || {};
    const isAType = !!(m && (m.mode === 'juggler' || m.mode === 'custom_a'));
    const preset = o.preset || 'strict';
    const cherryAcc = (typeof o.cherryAcc === 'number' && o.cherryAcc > 0) ? o.cherryAcc : 1.0;
    const estGrapeWeight = (typeof o.estGrapeWeight === 'number' && isFinite(o.estGrapeWeight)) ? o.estGrapeWeight : 0.60;
    const selfRevGrape = o.selfReverseGrape || null;
    const expPayout = (typeof o.expPayout === 'number' && isFinite(o.expPayout)) ? o.expPayout : null;
    const borderPayout = (typeof o.borderPayout === 'number' && isFinite(o.borderPayout)) ? o.borderPayout : 100.0;

    // 通常日: 損切優先 (α=0.10, β=0.15) / 特定日・フラット: 誤捨て抑制 (α=0.05, β=0.20)
    const alpha = (preset === 'strict') ? 0.10 : 0.05;
    const beta = (preset === 'strict') ? 0.15 : 0.20;
    const A = Math.log((1 - beta) / alpha);
    const B = Math.log(beta / (1 - alpha));

    const games = getNumFrom(srcInputs, 'games') || 0;
    const myGames = getNumFrom(srcInputs, 'myGames') || 0;

    if (!isAType || games < 300) {
      return {
        ready: false,
        zone: 'wait',
        label: games <= 0 ? 'データ入力待ち' : '集計中（300G〜SPRT判定）',
        lambda: 0,
        A: A,
        B: B,
        alpha: alpha,
        beta: beta,
        gaugePct: 50,
        games: games,
        isUnder2k: games < 2000
      };
    }

    const estG = (m.mode === 'juggler' && !selfRevGrape && games >= 500)
      ? estimateJugglerGrape(m, games, getNumFrom(srcInputs, 'big'), getNumFrom(srcInputs, 'reg'), getNumFrom(srcInputs, 'diff'), cherryAcc)
      : null;

    const llArr = m.settings.map(function (s, idx) {
      return calcSettingLogLik(m, idx, games, 0, 0, 0, myGames, srcInputs, cherryAcc, false, estG, estGrapeWeight, selfRevGrape);
    });

    const lowSet = m.settings.slice(0, 2);
    const highVals = [], lowVals = [];
    m.settings.forEach(function (s, i) {
      if (s >= 5) highVals.push(llArr[i]);
      if (lowSet.includes(s)) lowVals.push(llArr[i]);
    });
    if (highVals.length === 0) highVals.push(llArr[llArr.length - 1]);
    if (lowVals.length === 0) lowVals.push(llArr[0]);

    const lambda = logMeanExp(highVals) - logMeanExp(lowVals);
    const span = A - B;
    const gaugePct = span > 0 ? Math.max(0, Math.min(100, ((lambda - B) / span) * 100)) : 50;

    let zone = 'hold';
    let label = '様子見ゾーン（継続検証）';
    let guardedByBorder = false;

    if (lambda >= A) {
      zone = 'continue';
      label = '続行ゾーン（高設定優位）';
    } else if (lambda <= B) {
      if (expPayout !== null && expPayout >= borderPayout) {
        zone = 'hold';
        label = '保留（ボーダー超え・慎重判断）';
        guardedByBorder = true;
      } else {
        zone = 'retreat';
        label = '早期撤退ゾーン（低設定優位）';
      }
    }

    return {
      ready: true,
      zone: zone,
      label: label,
      guardedByBorder: guardedByBorder,
      lambda: lambda,
      A: A,
      B: B,
      alpha: alpha,
      beta: beta,
      gaugePct: gaugePct,
      games: games,
      isUnder2k: games < 2000
    };
  }

  function calcATypeRetreatGames(m, priorArr, allowedSettings, srcInputs, cherryAcc, borderPayout, opts) {
    const g = getNumFrom(srcInputs, 'games') || 0;
    if (g <= 0) return null;
    const baseRes = computePosteriorFor(m, priorArr, allowedSettings, 0, srcInputs, cherryAcc, false, null, opts);
    if (baseRes.expPayout < borderPayout) return 0;
    for (let addG = 20; addG <= 3000; addG += 20) {
      const r = computePosteriorFor(m, priorArr, allowedSettings, addG, srcInputs, cherryAcc, false, null, opts);
      if (r.expPayout < borderPayout) return addG;
    }
    return 3001;
  }

  function getAtPrimaryDenoms(m) {
    if (!m || !Array.isArray(m.primary) || !Array.isArray(m.settings)) {
      return [330, 330, 330, 330, 330, 330];
    }
    const f = m.primary.find(function (x) {
      return x && Array.isArray(x.denom) && x.denom.length === m.settings.length;
    });
    return f ? f.denom : m.settings.map(function () { return 330; });
  }

  function computeAtCeilingEval(m, probs, params) {
    const p = params || {};
    const curG = Math.max(0, Math.min(5000, Math.round(Number(p.curGames) || 0)));
    const ceilG = Math.max(50, Math.min(5000, Math.round(Number(p.ceiling) || 1000)));
    const coinHold = Math.max(15, Math.min(80, Number(p.coinHold) || 33.0));
    const tyNum = (p.tyOverride !== '' && p.tyOverride !== null && p.tyOverride !== undefined) ? Number(p.tyOverride) : NaN;
    const tyManual = (isFinite(tyNum) && tyNum > 0) ? Math.max(50, Math.min(10000, tyNum)) : null;
    const lend = (isFinite(Number(p.lend)) && Number(p.lend) > 0) ? Number(p.lend) : 46;
    const exch = (isFinite(Number(p.exch)) && Number(p.exch) > 0) ? Number(p.exch) : 52;

    const defCeil = (m && m.atSpec && isFinite(Number(m.atSpec.ceiling)) && Number(m.atSpec.ceiling) >= 50)
      ? Math.round(Number(m.atSpec.ceiling))
      : ceilG;
    const normParam = Number(p.normalCeiling);
    const tyBaseCeil = (isFinite(normParam) && normParam >= 50 && normParam <= 5000)
      ? Math.max(ceilG, Math.round(normParam))
      : Math.max(ceilG, defCeil);

    const remToCeil = Math.max(0, ceilG - curG);
    const medalsPerG = 50 / coinHold;
    const denoms = getAtPrimaryDenoms(m);

    let ceilProb = 0;
    let expGames = 0;
    let autoTy = 0;

    m.settings.forEach(function (s, i) {
      const w = Number(probs[i]) || 0;
      if (w <= 0) return;
      const prob = 1 / denoms[i];
      const cp = remToCeil === 0 ? 1 : Math.pow(1 - prob, remToCeil);
      const eg = remToCeil === 0 ? 0 : (1 - cp) / prob;
      const eg0 = (1 - Math.pow(1 - prob, tyBaseCeil)) / prob;
      ceilProb += w * cp;
      expGames += w * eg;
      const cycTy = eg0 * (medalsPerG + 3 * (m.payout[i] - 100) / 100);
      autoTy += w * Math.max(50, cycTy);
    });

    const usedTy = tyManual !== null ? tyManual : autoTy;
    const avgInvMedals = Math.round(expGames * medalsPerG);
    const maxInvMedals = Math.round(remToCeil * medalsPerG);
    const avgInvYen = Math.round((avgInvMedals / lend) * 1000);
    const maxInvYen = Math.round((maxInvMedals / lend) * 1000);
    const expDiffNext = Math.round(usedTy - avgInvMedals);
    const expDiffNextYen = Math.round((expDiffNext / exch) * 1000);

    function expInvAtStart(startG) {
      const rem = Math.max(0, ceilG - startG);
      if (rem === 0) return 0;
      let eg = 0;
      m.settings.forEach(function (s, i) {
        const w = Number(probs[i]) || 0;
        if (w <= 0) return;
        const prob = 1 / denoms[i];
        eg += w * ((1 - Math.pow(1 - prob, rem)) / prob);
      });
      return eg * medalsPerG;
    }

    let carryBorderG = null;
    let cashBorderG = null;
    const cashMaxInv = (lend > 0 && exch > 0) ? usedTy * (lend / exch) : usedTy;
    for (let sg = 0; sg <= ceilG; sg += 10) {
      const inv = expInvAtStart(sg);
      if (carryBorderG === null && inv <= usedTy) carryBorderG = sg;
      if (cashBorderG === null && inv <= cashMaxInv) cashBorderG = sg;
      if (carryBorderG !== null && cashBorderG !== null) break;
    }

    return {
      curG: curG,
      ceilG: ceilG,
      coinHold: coinHold,
      remToCeil: remToCeil,
      medalsPerG: medalsPerG,
      ceilProb: ceilProb,
      expGames: expGames,
      autoTy: autoTy,
      usedTy: usedTy,
      tyManual: tyManual,
      avgInvMedals: avgInvMedals,
      maxInvMedals: maxInvMedals,
      avgInvYen: avgInvYen,
      maxInvYen: maxInvYen,
      expDiffNext: expDiffNext,
      expDiffNextYen: expDiffNextYen,
      carryBorderG: carryBorderG,
      cashBorderG: cashBorderG,
      curOverCeiling: curG > ceilG,
      lend: lend,
      exch: exch
    };
  }

  function randNormStd() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function runAtMonteCarloEval(m, probs, params) {
    const p = params || {};
    const curG = Math.max(0, Math.min(5000, Math.round(Number(p.curGames) || 0)));
    const ceilG = Math.max(50, Math.min(5000, Math.round(Number(p.ceiling) || 1000)));
    const coinHold = Math.max(15, Math.min(80, Number(p.coinHold) || 33.0));
    const tyNum = (p.tyOverride !== '' && p.tyOverride !== null && p.tyOverride !== undefined) ? Number(p.tyOverride) : NaN;
    const tyManual = (isFinite(tyNum) && tyNum > 0) ? Math.max(50, Math.min(10000, tyNum)) : null;
    const remG = Math.max(200, Math.min(9000, Math.round(Number(p.remGames) || 2000)));
    const sigma = (isFinite(Number(p.sigma)) && Number(p.sigma) > 0) ? Number(p.sigma) : 0.90;
    const trials = Math.max(200, Math.min(5000, Math.round(Number(p.trials) || 2000)));
    const halfSig2 = 0.5 * sigma * sigma;

    const defCeil = (m && m.atSpec && isFinite(Number(m.atSpec.ceiling)) && Number(m.atSpec.ceiling) >= 50)
      ? Math.round(Number(m.atSpec.ceiling))
      : ceilG;
    const normParam = Number(p.normalCeiling);
    const normalCeilG = (isFinite(normParam) && normParam >= 50 && normParam <= 5000)
      ? Math.max(ceilG, Math.round(normParam))
      : Math.max(ceilG, defCeil);

    const medalsPerG = 50 / coinHold;
    const denoms = getAtPrimaryDenoms(m);

    const cdf = [];
    let acc = 0;
    probs.forEach(function (w) {
      acc += Math.max(0, Number(w) || 0);
      cdf.push(acc);
    });
    if (acc <= 0) return null;

    let sumDiff = 0, wins = 0, plus2k = 0, minus2k = 0;
    for (let t = 0; t < trials; t++) {
      const r = Math.random() * acc;
      let sIdx = cdf.findIndex(function (c) { return r <= c; });
      if (sIdx < 0) sIdx = cdf.length - 1;

      const hitP = 1 / denoms[sIdx];
      const log1mp = Math.log(Math.max(1e-9, 1 - hitP));
      const eg0 = (1 - Math.pow(1 - hitP, normalCeilG)) / hitP;
      const settingTy = tyManual !== null
        ? tyManual
        : Math.max(50, eg0 * (medalsPerG + 3 * (m.payout[sIdx] - 100) / 100));

      let leftG = remG;
      let diff = 0;
      let firstCycle = true;

      while (leftG > 0) {
        const capG = firstCycle ? Math.max(1, ceilG - curG) : normalCeilG;
        firstCycle = false;

        let u = Math.random();
        if (u <= 1e-12) u = 1e-12;
        let hitG = Math.floor(Math.log(u) / log1mp) + 1;
        if (hitG > capG) hitG = capG;

        if (hitG > leftG) {
          diff -= leftG * medalsPerG;
          leftG = 0;
          break;
        }

        diff -= hitG * medalsPerG;
        leftG -= hitG;

        const gain = settingTy * Math.exp(sigma * randNormStd() - halfSig2);
        diff += gain;
      }

      sumDiff += diff;
      if (diff > 0) wins++;
      if (diff >= 2000) plus2k++;
      if (diff <= -2000) minus2k++;
    }

    return {
      trials: trials,
      remG: remG,
      sigma: sigma,
      avgDiff: Math.round(sumDiff / trials),
      winRate: (wins / trials) * 100,
      plus2kRate: (plus2k / trials) * 100,
      minus2kRate: (minus2k / trials) * 100
    };
  }


  function computeConfidenceAndSensitivity(m, allowedSettings, probs, expPayout, srcInputs, cherryAcc, simpleOnly, opts) {
    let variance = 0;
    m.settings.forEach(function (s, i) {
      variance += probs[i] * Math.pow(m.payout[i] - expPayout, 2);
    });
    const postSd = Math.sqrt(Math.max(0, variance));

    const lowSet = m.settings.slice(0, 2);
    const lowSurv = m.settings.reduce(function (acc, s, i) {
      return acc + (lowSet.includes(s) ? probs[i] : 0);
    }, 0) * 100;
    const lowLbl = lowSet.length >= 2 ? ('設定' + lowSet[0] + '・' + lowSet[1] + '残存率') : '低設定残存率';

    const resStrict = computePosteriorFor(m, m.priors.strict, allowedSettings, 0, srcInputs, cherryAcc, !!simpleOnly, null, opts);
    const resEvent = computePosteriorFor(m, m.priors.event, allowedSettings, 0, srcInputs, cherryAcc, !!simpleOnly, null, opts);
    const diffPay = Math.abs(resEvent.expPayout - resStrict.expPayout);
    const diffP4 = Math.abs(resEvent.p4plus - resStrict.p4plus) * 100;
    let depLabel = '小', depCls = 'num-pos';
    if (diffPay >= 1.5 || diffP4 >= 20) { depLabel = '大'; depCls = 'num-neg'; }
    else if (diffPay >= 0.7 || diffP4 >= 10) { depLabel = '中'; depCls = 'num-warn'; }

    const depMsg = depLabel === '大'
      ? 'データ量よりもホール配分（お店の信頼度）に強く左右されている段階です。'
      : (depLabel === '中' ? 'データとホール配分の双方が影響しています。' : '実戦データの蓄積により配分モデルの差が小さくなっています。');

    return {
      postSd: postSd,
      lowSurv: lowSurv,
      lowLbl: lowLbl,
      strictPayout: resStrict.expPayout,
      eventPayout: resEvent.expPayout,
      diffPay: diffPay,
      diffP4: diffP4,
      depLabel: depLabel,
      depCls: depCls,
      depMsg: depMsg
    };
  }

  function computeATypeRemainingSim(m, probs, remGamesRaw) {
    if (!m || (m.mode !== 'juggler' && m.mode !== 'custom_a')) return null;
    const remG = Math.max(100, Math.min(9000, Math.round(Number(remGamesRaw) || 2000)));
    const gc = m.grapeCalc || { bigMedals: 240, regMedals: 96, grapePay: 8, cherryPay: 2, cherryDenom: 35.0 };
    const bigMedals = Number(gc.bigMedals) || 240;
    const regMedals = Number(gc.regMedals) || 96;
    const grapePay = Number(gc.grapePay) || 8;
    const cherryPay = Number(gc.cherryPay) || 2;
    const pCh = (Number(gc.cherryDenom) > 0) ? (1 / Number(gc.cherryDenom)) : (1 / 35.0);
    const bigField = m.primary.find(function (f) { return f.id === 'big'; });
    const regField = m.primary.find(function (f) { return f.id === 'reg'; });
    if (!bigField || !regField) return null;
    const bigDenoms = bigField.denom;
    const regDenoms = regField.denom;
    const grapeField = (m.details || []).find(function (f) { return f.id === 'grape'; });

    let expDiff = 0, winProb = 0, plus1kProb = 0, minus1kProb = 0;
    m.settings.forEach(function (s, i) {
      const w = probs[i];
      if (w <= 0) return;
      const mu = 3 * remG * (m.payout[i] - 100) / 100;
      const pB = 1 / bigDenoms[i];
      const pR = 1 / regDenoms[i];
      const pG = grapeField ? (1 / grapeField.denom[i]) : (1 / 6.0);
      const pRep = 1 / 7.298;
      const meanOut = bigMedals * pB + regMedals * pR + grapePay * pG + 3 * pRep + cherryPay * pCh;
      const eOut2 = (bigMedals * bigMedals) * pB
                  + (regMedals * regMedals) * pR
                  + (grapePay * grapePay) * pG
                  + 9 * pRep
                  + (cherryPay * cherryPay) * pCh;
      const var1G = Math.max(1, eOut2 - meanOut * meanOut);
      const sd = Math.sqrt(Math.max(1, remG * var1G));

      expDiff += w * mu;
      winProb += w * (1 - normCdf((0 - mu) / sd));
      plus1kProb += w * (1 - normCdf((1000 - mu) / sd));
      minus1kProb += w * normCdf((-1000 - mu) / sd);
    });

    return {
      remG: remG,
      expMedals: Math.round(expDiff),
      winProb: winProb,
      plus1kProb: plus1kProb,
      minus1kProb: minus1kProb
    };
  }

  function computeATypeWhatIf(m, priorArr, allowedSettings, srcInputs, cherryAcc, borderPayout, opts) {
    if (!m || (m.mode !== 'juggler' && m.mode !== 'custom_a')) return [];
    const games = getNumFrom(srcInputs, 'games') || 0;
    const bigVal = getNumFrom(srcInputs, 'big');
    const regVal = getNumFrom(srcInputs, 'reg');
    if (games <= 0 || bigVal === null || regVal === null) return [];

    const scenarios = [
      { label: 'ノーボーナス (+0/+0)', addB: 0, addR: 0 },
      { label: 'BIG先行 (+2/+0)',      addB: 2, addR: 0 },
      { label: 'REG先行 (+0/+2)',      addB: 0, addR: 2 },
      { label: 'バランス良 (+2/+2)',   addB: 2, addR: 2 }
    ];
    return scenarios.map(function (sc) {
      const r = computePosteriorFor(m, priorArr, allowedSettings, 500, srcInputs, cherryAcc, false, { addB: sc.addB, addR: sc.addR }, opts);
      let pillCls = 'bad', pillTxt = '撤退圏';
      if (r.expPayout >= borderPayout) { pillCls = 'good'; pillTxt = '続行圏'; }
      else if (r.expPayout >= 100) { pillCls = 'warn'; pillTxt = 'ギャップ注意'; }
      const pCls = r.expPayout >= borderPayout ? 'num-pos' : (r.expPayout >= 100 ? 'num-warn' : 'num-neg');
      return {
        label: sc.label,
        p4plus: r.p4plus,
        expPayout: r.expPayout,
        pillCls: pillCls,
        pillTxt: pillTxt,
        pCls: pCls
      };
    });
  }

  global.SlotBayesCore = {
    version: VERSION,
    getNumFrom: getNumFrom,
    logGamma: logGamma,
    binomLogPmf: binomLogPmf,
    binomCdf: binomCdf,
    logBinomLik: logBinomLik,
    normCdf: normCdf,
    logMeanExp: logMeanExp,
    estimateJugglerGrape: estimateJugglerGrape,
    calcSelfReverseGrapeWeight: calcSelfReverseGrapeWeight,
    calcLogBayesFactor: calcLogBayesFactor,
    computePosteriorFor: computePosteriorFor,
    computeFactorContributions: computeFactorContributions,
    computeATypeSPRT: computeATypeSPRT,
    calcATypeRetreatGames: calcATypeRetreatGames,
    getAtPrimaryDenoms: getAtPrimaryDenoms,
    computeAtCeilingEval: computeAtCeilingEval,
    runAtMonteCarloEval: runAtMonteCarloEval,
    computeConfidenceAndSensitivity: computeConfidenceAndSensitivity,
    computeATypeRemainingSim: computeATypeRemainingSim,
    computeATypeWhatIf: computeATypeWhatIf
  };
})(window);
