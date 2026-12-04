// 첫 화면 → 닉네임 → 설문 5단계 → 리포트. 응답·닉네임은 어디에도 저장하지 않습니다 (닉네임은 서버로 보내지도 않음).
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const form = $('#survey');
  const intro = $('#screen-intro');
  const nickScreen = $('#screen-nick');
  const nickInput = $('#nickname');
  const steps = [...form.querySelectorAll('.step')];
  const SCREENS = [intro, nickScreen, ...steps];
  const STEP0 = 2;                                         // SCREENS에서 첫 설문 단계 위치
  const report = $('#report');
  const resultEl = $('#result');
  const loading = $('#loading');
  const qs = [...form.querySelectorAll('.q')];
  const VARS = qs.map(q => q.dataset.var);
  let current = 0;
  let nick = '';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = p => `${(p * 100).toFixed(1)}%`;
  const pp = v => `${Math.abs(v).toFixed(1)}%p`;
  const sgn = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%p`;
  const qOf = v => form.querySelector(`.q[data-var="${v}"]`);
  const stepOf = v => steps.indexOf(qOf(v).closest('.step'));

  function readValue(v) {
    const q = qOf(v);
    const numInput = q.querySelector('input[type="number"]');
    if (numInput) return numInput.value === '' ? null : Number(numInput.value);
    const checked = q.querySelector('input[type="radio"]:checked');
    return checked ? Number(checked.value) : null;
  }
  const collect = () => Object.fromEntries(VARS.map(v => [v, readValue(v)]));

  function updateProgress() {
    const n = VARS.filter(v => readValue(v) !== null).length;
    form.querySelectorAll('.js-answered').forEach(e => { e.textContent = n; });
  }

  // 코드북 규칙 '금연 시도: 비흡연자는 2' — 안 피운다고 하면 ‘없어요’(2)로 고정 (충돌 응답은 서버도 거부)
  function syncSmoking() {
    const q = qOf('smd_02z3');
    const yes = q.querySelector('input[value="1"]'), no = q.querySelector('input[value="2"]');
    if (readValue('sma_03z2') === 2) { no.checked = true; yes.disabled = true; q.classList.add('is-locked'); }
    else { yes.disabled = false; q.classList.remove('is-locked'); }
  }

  // ----- 화면 전환 -----
  function show(idx, dir = 1) {
    SCREENS.forEach(s => s.classList.remove('is-active', 'enter-fwd', 'enter-back'));
    report.hidden = true;
    document.body.className = 'mode-paged';
    const target = SCREENS[idx];
    target.classList.add('is-active', dir >= 0 ? 'enter-fwd' : 'enter-back');
    const body = target.querySelector('.screen-body'); if (body) body.scrollTop = 0;
    current = idx;
    if (target === nickScreen) setTimeout(() => nickInput.focus({ preventScroll: true }), 80);
  }
  function showReport() {
    SCREENS.forEach(s => s.classList.remove('is-active', 'enter-fwd', 'enter-back'));
    document.body.className = 'mode-report';
    report.hidden = false;
    window.scrollTo(0, 0);
  }

  // ----- 오류 표시 -----
  function clearErrors(scope = form) {
    scope.querySelectorAll('.q').forEach(q => { q.classList.remove('has-error'); const e = q.querySelector('.q-error'); e.hidden = true; e.textContent = ''; });
    scope.querySelectorAll('.js-step-error').forEach(e => { e.hidden = true; e.textContent = ''; });
  }
  function markErrors(errors) {
    errors.forEach(err => {
      const q = err.field && qOf(err.field);
      if (!q) return;
      q.classList.add('has-error');
      const e = q.querySelector('.q-error'); e.hidden = false; e.textContent = err.message;
    });
  }
  function stepError(stepIdx, text) {
    const e = steps[stepIdx].querySelector('.js-step-error'); e.hidden = false; e.textContent = text;
  }
  function checkStep(stepIdx) {
    const step = steps[stepIdx];
    clearErrors(step);
    const errs = [];
    step.querySelectorAll('.q').forEach(q => {
      const v = q.dataset.var, val = readValue(v), label = q.dataset.label;
      const num = q.querySelector('input[type="number"]');
      if (val === null) errs.push({ field: v, label, message: '이 질문에 답해 주세요.' });
      else if (num && (!Number.isInteger(val) || val < +num.min || val > +num.max))
        errs.push({ field: v, label, message: `${num.min}~${num.max} 사이의 정수로 적어 주세요.` });
    });
    if (errs.length) {
      markErrors(errs);
      stepError(stepIdx, `아직 답하지 않은 질문이 ${errs.length}개 있어요 🙂`);
      qOf(errs[0].field).scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return errs.length === 0;
  }

  // ----- 닉네임 -----
  function applyNick() {
    const v = nickInput.value.trim().slice(0, 12);
    if (!v) { const e = $('#nick-error'); e.hidden = false; e.textContent = '불러 드릴 이름을 적어 주세요 🙂'; return false; }
    nick = v;
    $('#nick-error').hidden = true;
    document.querySelectorAll('.js-nick').forEach(e => { e.textContent = nick; });
    return true;
  }

  // ----- 이벤트 -----
  $('#start').addEventListener('click', () => show(1, 1));
  $('#nick-prev').addEventListener('click', () => show(0, -1));
  $('#nick-next').addEventListener('click', () => { if (applyNick()) show(STEP0, 1); });
  nickInput.addEventListener('input', () => { $('#nick-error').hidden = true; });
  nickInput.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (applyNick()) show(STEP0, 1); } });

  form.addEventListener('click', ev => {
    const s = current - STEP0;
    if (ev.target.closest('.js-prev')) show(current - 1, -1);
    if (ev.target.closest('.js-next') && checkStep(s)) show(current + 1, 1);
  });
  function clearIfAnswered(q) {   // 숫자 입력은 입력 중에 지워서, 다른 보기를 누를 때 레이아웃이 밀리지 않게 함
    if (q && q.classList.contains('has-error') && readValue(q.dataset.var) !== null) {
      q.classList.remove('has-error'); q.querySelector('.q-error').hidden = true;
    }
  }
  form.addEventListener('change', ev => {
    syncSmoking(); updateProgress();
    if (ev.target.type === 'radio') clearIfAnswered(ev.target.closest('.q'));
  });
  form.addEventListener('input', ev => { updateProgress(); clearIfAnswered(ev.target.closest('.q')); });
  form.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') {
      ev.preventDefault();
      const s = current - STEP0;
      if (s < steps.length - 1) { if (checkStep(s)) show(current + 1, 1); } else form.requestSubmit();
    }
  });
  $('#edit').addEventListener('click', () => show(STEP0, -1));
  $('#restart').addEventListener('click', () => {
    form.reset(); clearErrors(); syncSmoking(); updateProgress();
    nickInput.value = ''; nick = ''; resultEl.innerHTML = '';
    show(0, -1);
  });

  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (form.dataset.disabled) return;
    const s = current - STEP0;
    if (!checkStep(s)) return;
    const answers = collect();
    const missing = VARS.filter(v => answers[v] === null);
    if (missing.length) { show(STEP0 + stepOf(missing[0]), -1); checkStep(current - STEP0); return; }

    loading.hidden = false;
    try {
      let res, data;
      if (window.StressEngine) {                  // 정적 사이트: 브라우저에서 바로 계산 (서버로 보내지 않음)
        await new Promise(r => setTimeout(r, 30));
        const v = window.StressEngine.validate(answers);
        res = v.errors ? { status: 422, ok: false } : { status: 200, ok: true };
        data = v.errors ? { errors: v.errors } : window.StressEngine.report(v.answers);
      } else {
        res = await fetch('/api/report', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers }), cache: 'no-store',
        });
        data = await res.json();
      }
      if (res.status === 422) {                    // 서버 검증 오류 → 해당 문항이 있는 단계로 이동
        const errs = data.errors || [];
        const target = errs.find(e => e.field && qOf(e.field));
        if (target) show(STEP0 + stepOf(target.field), -1);
        markErrors(errs);
        stepError(current - STEP0, '확인이 필요한 답변이 있어요: ' + errs.map(e => e.label || e.field).join(', '));
        return;
      }
      if (!res.ok) { stepError(s, data.message || '리포트를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
      render(data);
      showReport();
    } catch (e) {
      console.error(e);
      stepError(s, window.StressEngine ? '계산 중 문제가 생겼어요. 페이지를 새로고침해 주세요.' : '서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
    } finally {
      loading.hidden = true;
    }
  });

  // ================= 리포트 =================
  const TYPE_EMOJI = { 0: '🛋️', 1: '🌿', 2: '🚲', 3: '🍺', 4: '🌙', 5: '🏃' };
  const ICON_SEARCH = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/><path d="M8 8.6a3.2 3.2 0 0 1 3-1.6" stroke-width="1.8" opacity=".85"/></svg>`;
  const CHEV = '<span class="chev" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></span>';
  const head = (icon, title, sub) => `<div class="card-head"><span class="card-icon" aria-hidden="true">${icon}</span>
      <div><h2>${title}</h2>${sub ? `<p class="card-sub">${sub}</p>` : ''}</div></div>`;

  function gaugeSVG(p, thr) {
    const cx = 130, cy = 128, r = 106;
    const pt = f => { const a = Math.PI * (1 - Math.min(Math.max(f, 0), 1)); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
    const [vx, vy] = pt(p);
    const [t1x, t1y] = [cx + (r - 13) * Math.cos(Math.PI * (1 - thr)), cy - (r - 13) * Math.sin(Math.PI * (1 - thr))];
    const [t2x, t2y] = [cx + (r + 13) * Math.cos(Math.PI * (1 - thr)), cy - (r + 13) * Math.sin(Math.PI * (1 - thr))];
    const [lx, ly] = [cx + (r + 34) * Math.cos(Math.PI * (1 - thr)), cy - (r + 30) * Math.sin(Math.PI * (1 - thr))];
    return `<svg class="gauge-svg" viewBox="0 0 260 160" role="img" aria-label="내가 고위험군에 속할 확률 ${pct(p)}">
      <defs><linearGradient id="gg" gradientUnits="userSpaceOnUse" x1="24" y1="0" x2="236" y2="0">
        <stop offset="0" stop-color="#5fbf9c"/><stop offset=".45" stop-color="#f1bf73"/><stop offset="1" stop-color="#e5846f"/></linearGradient></defs>
      <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(120,140,160,.14)" stroke-width="20" stroke-linecap="round"/>
      ${p > 0.001 ? `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${vx.toFixed(2)} ${vy.toFixed(2)}" fill="none" stroke="url(#gg)" stroke-width="20" stroke-linecap="round"/>` : ''}
      <line x1="${t1x.toFixed(1)}" y1="${t1y.toFixed(1)}" x2="${t2x.toFixed(1)}" y2="${t2y.toFixed(1)}" stroke="#2d3a45" stroke-width="2.5" stroke-linecap="round"/>
      <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" class="gauge-cap">기준</text>
      <text x="${cx}" y="${cy - 10}" text-anchor="middle" class="gauge-num">${pct(p)}</text>
      <text x="${cx}" y="${cy + 16}" text-anchor="middle" class="gauge-cap">내가 고위험군에 속할 확률</text>
    </svg>`;
  }

  function predictCard(r) {
    const P = r.prediction;
    const msg = P.is_high_risk
      ? `${esc(nick)}님은 스트레스 고위험군에 가깝게 예측됐어요. 아래에서 도움이 될 만한 습관을 함께 찾아봐요.`
      : `${esc(nick)}님은 스트레스 고위험군 기준보다 낮게 예측됐어요. 지금의 좋은 습관을 이어가 보세요.`;
    return `<article class="card ${P.is_high_risk ? 'is-high' : 'is-normal'}">
      ${head('🫧', '스트레스 고위험군 예측', '설문 답변을 바탕으로 예측한 스트레스 고위험 확률이에요.')}
      <div class="predict">
        ${gaugeSVG(P.probability, P.threshold)}
        <div class="predict-text">
          <span class="badge ${P.is_high_risk ? 'risk' : 'ok'}">${esc(P.label)}</span>
          <p class="predict-msg">${msg}</p>
          <p class="thr-line">판정 기준 ${pct(P.threshold)} (질병관리청 데이터로 학습한 모델 기준)</p>
        </div>
      </div>
    </article>`;
  }

  function typeCard(r) {
    const C = r.cluster;
    if (!C.available) return '';
    const all = C.all || [];
    const tiles = (all.length ? [...all].sort((a, b) => a.id - b.id) : []).map(k => `
      <button type="button" class="type-tile js-reveal">
        <span class="type-emoji" aria-hidden="true">${TYPE_EMOJI[k.id] || '🫧'}</span>
        <span class="type-name">${esc(k.name)}</span>
        <span class="type-q">나일까? 🤔</span>
      </button>`).join('');
    return `<article class="card" id="type-card">
      ${head('🧩', '생활습관 유형', `사람들의 생활습관을 6가지 유형으로 나눠 봤어요. ${esc(nick)}님은 어디에 가까울까요?`)}
      ${all.length ? `<div class="types" id="type-tiles">${tiles}</div>
        <p class="reveal-cta"><button type="button" class="btn js-reveal">내 유형 확인하기</button></p>
        <div id="type-result" hidden></div>`
        : `<div class="my-type"><span class="type-emoji">${TYPE_EMOJI[C.id] || '🫧'}</span><div>
            <p class="my-type-label">${esc(nick)}님의 생활습관 유형</p><p class="my-type-name">${esc(C.name)}</p></div></div>`}
    </article>`;
  }

  function typeResultHTML(C) {
    const sorted = [...C.all].sort((a, b) => b.high_risk_rate - a.high_risk_rate);
    const max = Math.max(...sorted.map(k => k.high_risk_rate), 0.01);
    const lowestId = C.reference ? C.reference.id : sorted[sorted.length - 1].id;
    const rows = sorted.map((k, i) => `
      <li class="rank ${k.id === C.id ? 'me' : ''} ${k.id === lowestId ? 'lowest' : ''}">
        <span class="rank-no">${i + 1}</span>
        <span class="rank-name">${TYPE_EMOJI[k.id] || ''} ${esc(k.name)}
          ${k.id === C.id ? '<span class="pill me">나</span>' : ''}${k.id === lowestId ? '<span class="pill low">가장 낮아요</span>' : ''}</span>
        <span class="rank-bar"><span style="width:${(k.high_risk_rate / max) * 100}%;animation-delay:${i * 0.08}s"></span></span>
        <span class="rank-val">${pct(k.high_risk_rate)}</span>
      </li>`).join('');
    return `<div class="type-result">
      <div class="my-type"><span class="type-emoji" aria-hidden="true">${TYPE_EMOJI[C.id] || '🫧'}</span><div>
        <p class="my-type-label">${esc(nick)}님의 생활습관 유형은</p><p class="my-type-name">${esc(C.name)}</p></div></div>
      <p class="rank-title">유형별 스트레스 고위험 비율 순위 (높은 순)</p>
      <ol class="ranks">${rows}</ol>
      <p class="note">각 유형에 속한 사람 중 스트레스 고위험군의 비율이에요.</p>
    </div>`;
  }

  function compareCard(r) {
    const cmp = r.comparison;
    if (!cmp.available) return '';
    const rows = cmp.rows.map(x => {
      const label = x.metric.replace('[추가] ', '').replace(' (%)', '');
      const me = x.is_percent ? (x.me ? '<span class="yes">예</span>' : '<span class="no">아니오</span>') : `${x.me}`;
      const f = v => x.is_percent ? `${Math.round(v)}%` : v.toFixed(1);
      return `<tr><th scope="row">${esc(label)}</th><td class="me">${me}</td><td>${f(x.my_cluster_mean)}</td><td>${f(x.reference_mean)}</td></tr>`;
    }).join('');
    return `<details class="card toggle">
      <summary class="toggle-sum">${head('📊', '내 생활습관 비교', '내 유형의 평균값, 스트레스 최저 유형의 평균값과 비교해볼 수 있어요!')}${CHEV}</summary>
      <div class="toggle-body">
        <div class="table-wrap"><table class="tbl tbl-compact">
          <thead><tr><th>항목</th><th>나</th><th>내 유형 평균<span class="th-sub">${esc(cmp.my_cluster)}</span></th>
            <th>최저 유형 평균<span class="th-sub">${esc(cmp.reference_cluster)}</span></th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <p class="note">‘나’의 예/아니오는 해당 여부, 유형 평균의 %는 그 유형에서 해당하는 사람의 비율이에요.</p>
      </div>
    </details>`;
  }

  const baBars = (now, after) => `<div class="ba">
      <div class="ba-row ba-now"><span>지금</span><span class="ba-track"><span style="width:${now * 100}%"></span></span><span class="ba-val">${pct(now)}</span></div>
      <div class="ba-row ba-after"><span>바꾸면</span><span class="ba-track"><span style="width:${after * 100}%"></span></span><span class="ba-val">${pct(after)}</span></div>
    </div>`;

  function suggestCard(r) {
    const P = r.prediction, sc = r.scenarios;
    const tops = sc.top.map((s, i) => `
      <li class="sugg">
        <div class="sugg-rank">${i + 1}</div>
        <div>
          <div class="sugg-top"><p class="sugg-change">${esc(s.change)}</p>
            <span class="stress-idx">스트레스 지수 ${pp(s.improvement_pp)} ↓</span></div>
          <p class="sugg-sol">${esc(s.solution)}</p>
          ${baBars(P.probability, s.prob_after)}
        </div>
      </li>`).join('');

    let combined = '';
    const cb = sc.combined;
    if (cb) {
      const chips = cb.applied.map(a => `<li>${esc(a.change)}</li>`).join('');
      combined = cb.improved
        ? `<div class="combined">
            <h3>함께 바꾸면 어떨까요? ✨</h3>
            <p class="card-sub">아래 습관을 한꺼번에 바꿨을 때를 다시 예측했어요.</p>
            <ul class="chips-static">${chips}</ul>
            ${baBars(P.probability, cb.prob_after)}
            <div class="combined-big"><span class="from">${pct(P.probability)}</span><span class="arrow">→</span>
              <span class="to">${pct(cb.prob_after)}</span><span class="stress-idx">스트레스 지수 ${pp(cb.improvement_pp)} ↓</span></div>
            ${cb.cluster_after ? `<p class="combined-type">이렇게 바꾸면 <strong>${esc(cb.cluster_after.name)}</strong> 유형에 가까워져요.</p>` : ''}
          </div>`
        : `<div class="combined not-improved">
            <h3>함께 바꾸면 어떨까요?</h3>
            <ul class="chips-static">${chips}</ul>
            <p class="card-sub">한꺼번에 바꿔서 다시 예측해 보니 확률이 낮아지지 않았어요 (${pct(P.probability)} → ${pct(cb.prob_after)}).</p>
          </div>`;
    }

    const table = sc.evaluated.length ? `<details class="all-scen"><summary>분석한 습관 후보 모두 보기 (${sc.evaluated.length}개)</summary>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>습관</th><th class="text">바꾼 상태</th><th>바꾼 뒤 예측</th><th>변화</th><th>로지스틱 변화</th><th>오즈비<span class="th-sub">현재 ÷ 변경</span></th></tr></thead>
        <tbody>${sc.evaluated.map(s => {
          const lr = s.logistic && s.logistic.uses_variables ? s.logistic : null;
          return `<tr><th scope="row">${esc(s.habit)}</th><td class="text">${esc(s.change)}</td><td>${pct(s.prob_after)}</td>
            <td class="${s.delta_pp < 0 ? 'down' : s.delta_pp > 0 ? 'up' : ''}">${sgn(s.delta_pp)}</td>
            <td>${lr ? sgn(lr.delta_pp) : '–'}</td><td>${lr ? lr.odds_ratio_current_vs_changed.toFixed(2) : '–'}</td></tr>`;
        }).join('')}</tbody></table></div>
      <p class="note">‘–’는 로지스틱 모델이 쓰지 않는 습관이라 표시하지 않았어요.</p></details>` : '';

    const body = sc.top.length ? `<ol class="suggs">${tops}</ol>`
      : `<p class="empty">${sc.evaluated.length ? '눈에 띄게 낮아지는 습관이 없었어요. 지금의 생활습관을 잘 유지해 보세요 🌿'
                                              : '이미 건강한 생활습관을 갖고 계세요! 지금처럼만 지내 보세요 🌿'}</p>`;
    return `<article class="card">
      ${head('🌱', '생활습관 개선 제안', `습관을 하나씩 바꿔 봤을 때 예측이 가장 많이 낮아진 순서예요. ‘스트레스 지수’는 지금보다 줄어드는 예측 확률(%p)이에요.`)}
      ${body}${combined}${table}
    </article>`;
  }

  function render(r) {
    const d = new Date();
    const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    resultEl.innerHTML = `
      <header class="report-head">
        <div class="report-icon">${ICON_SEARCH}</div>
        <div><p class="report-kicker">${esc(nick)}님을 위한</p><h1>스트레스 리포트</h1><p class="report-date">${date}</p></div>
      </header>
      ${predictCard(r)}
      ${typeCard(r)}
      ${compareCard(r)}
      ${suggestCard(r)}
      <p class="disclaimer">${esc(r.disclaimer)}.</p>`;
    resultEl.querySelectorAll('.js-reveal').forEach(b => b.addEventListener('click', () => {
      const box = $('#type-result');
      box.innerHTML = typeResultHTML(r.cluster); box.hidden = false;
      $('#type-tiles').remove(); resultEl.querySelector('.reveal-cta').remove();
    }));
  }

  syncSmoking();
  updateProgress();
  show(0, 0);
})();
