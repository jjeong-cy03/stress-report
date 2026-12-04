/* 브라우저용 계산 엔진 — 서버(app/survey.py · preprocessing.py · report.py)와 같은 규칙.
 * 모델 값은 scripts/build_static_site.py가 만든 model-data.js(window.STRESS_MODEL)에서 읽습니다.
 * Node에서도 require('./engine.js')(data)로 쓸 수 있습니다 (tests/test_static_engine.py 대조용).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else if (root.STRESS_MODEL) root.StressEngine = factory(root.STRESS_MODEL);
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';
  const TOL = 1e-9;
  const Q = M.survey.questions;
  const QV = Object.fromEntries(Q.map(q => [q.var, q]));
  const INPUT = Q.map(q => q.var);
  const ADD = ['qoa_01z1', 'soa_01z1', 'sod_02z1'];
  const TARGET = 'mta_01z1';
  const KR = M.code2kr;
  const KR2CODE = Object.fromEntries(Object.entries(KR).map(([k, v]) => [v, k]));
  const LR_USED = new Set(M.logistic.used_inputs);

  const codesOf = q => q.kind === 'number' ? range(q.min, q.max) : q.options.map(o => o.code);
  function range(a, b) { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }
  function labelOf(v, code) {
    const q = QV[v];
    if (q.kind === 'number') return `${code}${q.unit}`;
    const o = q.options.find(o => o.code === code);
    return o ? o.label : String(code);
  }

  // ----- survey.validate_answers -----
  function validate(raw) {
    const errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: [{ field: null, message: '응답은 {변수: 코드} 형식이어야 합니다.' }] };
    for (const k of Object.keys(raw)) if (!(k in QV))
      errors.push({ field: k, label: M.var_kr[k] || k, message: k === TARGET ? '스트레스 응답은 예측 대상이라 입력받지 않습니다.' : '설문에 없는 항목입니다.' });
    const out = {};
    for (const q of Q) {
      const lab = M.var_kr[q.var];
      const v = raw[q.var];
      if (v === undefined || v === null || v === '') { errors.push({ field: q.var, label: lab, message: '이 질문에 답해 주세요.' }); continue; }
      if (typeof v === 'boolean') { errors.push({ field: q.var, label: lab, message: '숫자 코드가 필요합니다.' }); continue; }
      const fv = Number(v);
      if (typeof v === 'string' && v.trim() === '' || Number.isNaN(fv)) { errors.push({ field: q.var, label: lab, message: `숫자가 아닙니다: ${v}` }); continue; }
      if (!Number.isInteger(fv)) { errors.push({ field: q.var, label: lab, message: `정수 코드만 허용됩니다 (입력 ${v}). 학습 자료가 정수 응답이라 반올림하지 않습니다.` }); continue; }
      const codes = codesOf(q);
      if (!codes.includes(fv)) {
        const rng = q.kind === 'number' ? `${q.min}~${q.max}` : codes.join(', ');
        errors.push({ field: q.var, label: lab, message: `허용 범위 밖의 값입니다 (입력 ${fv}, 허용 ${rng}).` }); continue;
      }
      out[q.var] = fv;
    }
    if (out.sma_03z2 === 2 && out.smd_02z3 === 1)
      errors.push({ field: 'smd_02z3', label: M.var_kr.smd_02z3, message: '코드북 규칙 충돌: 비흡연(현재 흡연=2)이면 금연 시도는 2(없음)로 기록됩니다. 응답을 확인해 주세요.' });
    return errors.length ? { errors } : { answers: out };
  }

  // ----- preprocessing -----
  function addDerived(d) {
    return Object.assign({}, d, {
      sleep_dev: Math.abs(d.mtc_01z1 - 7.5),
      sit_gap: d.pha_13z1 - d.pha_12z1,
      risk_cnt: (d.mtc_01z1 <= 5) + (d.nua_01z2 >= 3) + (d.sma_03z2 === 1) + (d.drb_01z2 >= 4) + (d.mtg_01z1 >= 4),
    });
  }
  const toKr = d => { const x = addDerived(d), o = {}; for (const [k, v] of Object.entries(x)) o[KR[k] || k] = v; return o; };

  // LightGBM: 수치형은 값 그대로, 범주형은 저장된 범주 목록의 위치(pandas 범주 코드)
  function lgbVector(d) {
    const x = toKr(d), L = M.lgb;
    return L.num_cols.map(c => x[c]).concat(L.cat_cols.map(c => {
      const i = L.cat_categories[c].indexOf(x[c]); return i < 0 ? NaN : i;
    }));
  }
  function treeValue(t, x) {
    if (!t.sf) return t.lv[0];
    let n = 0;
    while (n >= 0) {
      let f = x[t.sf[n]]; const dt = t.dt[n]; let left;
      if (dt & 1) {                                    // 범주형 분기 (비트셋)
        if (Number.isNaN(f) || Math.trunc(f) < 0) left = false;
        else {
          const iv = Math.trunc(f), ci = Math.trunc(t.th[n]);
          const lo = t.cb[ci], hi = t.cb[ci + 1], i1 = Math.floor(iv / 32), i2 = iv % 32;
          left = i1 < hi - lo && ((t.ct[lo + i1] >>> i2) & 1) === 1;
        }
      } else {                                         // 수치형 분기 (결측 처리 포함)
        const missing = (dt >> 2) & 3, defLeft = (dt & 2) !== 0;
        if (Number.isNaN(f) && missing !== 2) f = 0;
        if ((missing === 1 && Math.abs(f) <= 1e-35) || (missing === 2 && Number.isNaN(f))) left = defLeft;
        else left = f <= t.th[n];
      }
      n = left ? t.l[n] : t.r[n];
    }
    return t.lv[~n];
  }
  function lgbProb(d) {
    const x = lgbVector(d); let s = 0;
    for (const t of M.lgb.trees) s += treeValue(t, x);
    return 1 / (1 + Math.exp(-M.lgb.sigmoid * s));
  }

  // K-prototypes: (표준화 수치형 제곱거리) + gamma × (범주 불일치 수), 가장 작은 군집
  const fmtCat = v => String(Number(v));          // 노트북 format(float(v), '.15g')와 같은 결과 (정수 응답)
  function assignCluster(d) {
    const C = M.cluster, x = toKr(d);
    const num = C.numeric_features.map((c, i) => (x[c] - C.scaler_mean[i]) / C.scaler_scale[i]);
    const cat = C.categorical_features.map(c => fmtCat(x[c]));
    let best = -1, bestCost = Infinity;
    C.centroids_num.forEach((cn, k) => {
      let cost = 0;
      for (let i = 0; i < num.length; i++) cost += (num[i] - cn[i]) ** 2;
      let mis = 0; const cc = C.centroids_cat[k];
      for (let j = 0; j < cat.length; j++) if (cat[j] !== cc[j]) mis++;
      cost += C.gamma * mis;
      if (cost < bestCost) { bestCost = cost; best = k; }
    });
    return best;
  }

  // 로지스틱: lr_prepare → StandardScaler / OneHotEncoder(drop) → 계수
  function sleepGroup(h) {
    const e = M.logistic.sleep_edges, L = M.logistic.sleep_labels;
    for (let i = 0; i < e.length; i++) if (h <= e[i]) return L[i];
    return L[L.length - 1];
  }
  function lrProb(d) {
    const G = M.logistic;
    const row = {};
    G.num.forEach(c => { row[c] = d[c]; });
    G.cat.forEach(c => { row[c] = String(d[c]); });
    row.year = String(d.year ?? G.default_year);
    row.sleep_grp = sleepGroup(d.mtc_01z1);
    const feats = [];
    for (const b of G.blocks) {
      if (b.kind === 'scale') b.cols.forEach((c, i) => feats.push((row[c] - b.mean[i]) / b.scale[i]));
      else b.categories.forEach((v, i) => { if (i !== b.drop) feats.push(row[b.col] === v ? 1 : 0); });
    }
    let z = G.intercept;
    for (let i = 0; i < feats.length; i++) z += G.coef[i] * feats[i];
    return 1 / (1 + Math.exp(-z));
  }

  function habitMetrics(d) {
    const b = c => (c ? 100 : 0);
    const v = [d.mtc_01z1, d.phb_01z1, d.pha_04z1, d.pha_07z1, b(d.nua_01z2 >= 3), b(d.sma_03z2 === 1), b(d.drb_01z2 >= 4),
      b(d.pha_12z1 >= 4), b(d.pha_13z1 === 5), b(d.mtg_01z1 === 4 || d.mtg_01z1 === 5), b(d.enb_05z1 === 1), b(d.enb_06z1 === 1),
      ['enb_04z1', 'enb_05z1', 'enb_06z1', 'enb_07z1'].filter(c => d[c] === 1).length,
      b(d.qoa_01z1 >= 4), b(d.soa_01z1 === 1), b(d.sod_02z1 === 1)];
    return Object.fromEntries(M.habit_metric_names.map((m, i) => [m, v[i]]));
  }

  // 노트북 CHANGES (추가 변수 3개는 바꾸지 않음)
  const CHANGES = [
    ['수면', p => (p.mtc_01z1 === 7 || p.mtc_01z1 === 8) ? [] : [7, 8].map(h => [`수면 ${p.mtc_01z1}시간 → ${h}시간`, { mtc_01z1: h }])],
    ['아침 식사', p => p.nua_01z2 === 1 ? [] : [['아침 식사 주 5일 이상', { nua_01z2: 1 }]]],
    ['흡연', p => p.sma_03z2 === 2 ? [] : [['금연', { sma_03z2: 2, smd_02z3: 2 }]]],
    ['음주', p => p.drb_01z2 <= 3 ? [] : [['음주 월 2~4회 이하', { drb_01z2: 3 }]]],
    ['걷기', p => p.phb_01z1 >= 5 ? [] : [[`걷기 주 ${p.phb_01z1}일 → 5일`, { phb_01z1: 5 }]]],
    ['운동', p => Math.max(p.pha_04z1, p.pha_07z1) >= 3 ? [] : [['중강도 운동 주 3일', { pha_07z1: 3 }]]],
    ['스마트폰 과사용', p => (p.mtg_01z1 === 1 && p.mtg_02z1 <= 2) ? [] : [['스마트폰 과사용 없음', { mtg_01z1: 1, mtg_02z1: Math.min(p.mtg_02z1, 2) }]]],
    ['친목활동', p => p.enb_05z1 === 1 ? [] : [['친목활동 참여', { enb_05z1: 1 }]]],
    ['여가·레저활동', p => p.enb_06z1 === 1 ? [] : [['여가·레저활동 참여', { enb_06z1: 1 }]]],
    ['주말 여가 좌식', p => p.pha_13z1 <= 4 ? [] : [['주말 여가 좌식 4시간 이상 → 2~3시간', { pha_13z1: 3 }]]],
  ];
  const snap = x => (Math.abs(x) < TOL ? 0 : x);
  const odds = p => p / (1 - p);

  // ----- report.Engine.report -----
  function report(answers) {
    const thr = M.lgb.thr;
    const p0 = {}; INPUT.forEach(c => { p0[c] = answers[c]; }); p0.year = M.logistic.default_year;
    const prf0 = lgbProb(p0), plr0 = lrProb(p0);

    const best = {};
    for (const [habit, f] of CHANGES) for (const [desc, upd] of f(p0)) {
      const row = Object.assign({}, p0, upd);
      const p = lgbProb(row);
      if (!(habit in best) || p < best[habit].p) best[habit] = { desc, p, lr: lrProb(row), upd };
    }
    let scenarios = [];
    for (const [habit] of CHANGES) {
      if (!(habit in best)) continue;
      const { desc, p, lr, upd } = best[habit];
      const uses = Object.keys(upd).some(v => LR_USED.has(v));
      const item = {
        habit, change: desc, solution: M.solution[habit],
        changes: Object.entries(upd).map(([v, t]) => ({ var: v, name: M.var_kr[v], from: p0[v], to: t, from_label: labelOf(v, p0[v]), to_label: labelOf(v, t) })),
        prob_after: p, delta_pp: (p - prf0) * 100, improvement_pp: (prf0 - p) * 100,
      };
      if (uses) {
        const a = Math.sign(snap(p - prf0)), b = Math.sign(snap(lr - plr0));
        item.logistic = { uses_variables: true, prob_after: lr, delta_pp: (lr - plr0) * 100,
          odds_ratio_current_vs_changed: odds(plr0) / odds(lr),
          direction: (a === b && a === 0) ? 'both_unchanged' : (a === b ? 'agree' : 'disagree') };
      } else {
        item.logistic = { uses_variables: false, excluded_vars: Object.keys(upd).filter(v => !LR_USED.has(v)).map(v => M.var_kr[v]) };
      }
      scenarios.push(item);
    }
    scenarios = scenarios.map((s, i) => [s, i]).sort((a, b) => a[0].delta_pp - b[0].delta_pp || a[1] - b[1]).map(x => x[0]);
    const top = scenarios.filter(s => s.improvement_pp > M.improve_min_pp).slice(0, M.top_n);

    const applied = [], updAll = {};
    for (const s of scenarios) if (s.prob_after < prf0) {
      applied.push({ habit: s.habit, change: s.change, changes: s.changes });
      Object.assign(updAll, best[s.habit].upd);
    }
    let combined = null;
    if (applied.length) {
      const allp = Object.assign({}, p0, updAll), pa = lgbProb(allp), k = assignCluster(allp);
      combined = { rule: '단독 변경 시 LightGBM 확률이 감소한 습관의 변경을 모두 동시에 적용해 다시 예측', applied,
        prob_after: pa, delta_pp: (pa - prf0) * 100, improvement_pp: (prf0 - pa) * 100, improved: pa < prf0,
        cluster_after: { id: k, name: M.cluster_names[k] } };
    }
    const lrNotes = scenarios.filter(s => s.logistic.uses_variables && s.logistic.direction === 'disagree' && s.logistic.delta_pp < -M.improve_min_pp);

    const k = assignCluster(p0), st = M.stats, cl = st.clusters, ref = Number(st.reference_cluster);
    const cluster = { available: true, id: k, name: M.cluster_names[k], high_risk_rate: cl[k].high_risk_rate,
      reference: { id: ref, name: M.cluster_names[ref], high_risk_rate: cl[ref].high_risk_rate },
      all: Object.entries(cl).map(([i, v]) => ({ id: Number(i), name: v.name, high_risk_rate: v.high_risk_rate })).sort((a, b) => a.high_risk_rate - b.high_risk_rate) };
    const me = habitMetrics(p0);
    const comparison = { available: true, my_cluster: cluster.name, reference_cluster: M.cluster_names[ref],
      rows: M.habit_metric_names.map(m => ({ metric: m, is_percent: m.includes('(%)'), is_background: m.startsWith('[추가]'),
        me: me[m], me_display: m.includes('(%)') ? (me[m] ? '예' : '아니오') : String(me[m]),
        my_cluster_mean: cl[k].habit_means[m], reference_mean: cl[ref].habit_means[m] })) };
    const der = addDerived(p0);
    return {
      prediction: { model: 'LightGBM', probability: prf0, threshold: thr, is_high_risk: prf0 >= thr, label: prf0 >= thr ? '고위험군' : '일반군' },
      logistic: { available: true, probability: plr0, year: M.logistic.default_year, note: '로지스틱은 습관 변경 전후 비교와 오즈비 설명에만 사용 (판정은 LightGBM)' },
      percentile: { available: false, reason: '정적 사이트에는 평가 예측값을 넣지 않음' },
      cluster, comparison,
      scenarios: { evaluated: scenarios, top, threshold_pp: M.improve_min_pp, combined, logistic_notes: lrNotes },
      fixed_background: ADD.map(v => ({ var: v, name: M.var_kr[v].replace('[추가] ', ''), code: p0[v], label: labelOf(v, p0[v]) })),
      derived: { sleep_dev: der.sleep_dev, sit_gap: der.sit_gap, risk_cnt: der.risk_cnt },
      disclaimer: M.disclaimer,
    };
  }

  return { validate, report, lgbProb, lrProb, assignCluster };
});
