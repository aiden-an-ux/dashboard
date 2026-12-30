/* 기간 비교(추가 기능). dashboard-config.js의 DASH_FEATURES.periodCompare가 true일 때만 불러옵니다.
   기존 화면 파일은 고치지 않고 버튼·결과 영역을 덧붙입니다. 끄거나 이 파일을 지우면 이전 화면과 같습니다. */
(() => {
const F = window.FN, dash = window.dash;
if (!F || !dash) return;
const MAX = 6;
const COLORS = [dash.colors[0], ...['#2F6FD8', '#F2994A', '#8E5BD8', '#E0567A', '#1FA3B8']];
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const OFF = { pc: null, pcList: null, pcBase: null, pcMetric: null, pcDim: null, pcView: null };

// ── 기간 ─────────────────────────────────────────────
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const first = () => F.memo('firstDay', (rows) => rows.reduce((m, r) => (r.일자 < m ? r.일자 : m), '9999'));
const cap = () => F.period().기준일;
const mk = (s, e) => ({ s, e, id: `${s}~${e}`, n: F.days(s, e) + 1 });
const clamp = (s, e) => {
  if (!DATE.test(s) || !DATE.test(e)) return null;
  if (s > e) [s, e] = [e, s];
  if (s < first()) s = first();
  if (e > cap()) e = cap();
  return s <= e ? mk(s, e) : null;
};
const qStart = (d) => `${d.slice(0, 4)}-${F.pad(Math.floor((+d.slice(5, 7) - 1) / 3) * 3 + 1)}-01`;
const qEnd = (s) => F.endOf('month', F.shiftMonth(s, 2));
const isQ = (p) => p.s === qStart(p.s) && (p.e === qEnd(p.s) || (p.e === cap() && p.e > F.endOf('month', F.shiftMonth(p.s, 1))));
const isM = (p) => p.s.slice(8) === '01' && p.s.slice(0, 7) === p.e.slice(0, 7) && (p.e === F.endOf('month', p.s) || p.e === cap());
const range = (p) => (p.s === p.e ? F.md(p.s) : `${F.md(p.s)}~${F.md(p.e)}`);
const label = (p) => {
  const open = p.e === cap();
  if (isQ(p)) return `${+p.s.slice(0, 4)}년 ${(+p.s.slice(5, 7) + 2) / 3}분기${open && p.e !== qEnd(p.s) ? ` (${F.md(p.e)}까지)` : ''}`;
  if (isM(p)) return `${+p.s.slice(0, 4)}년 ${+p.s.slice(5, 7)}월${open && p.e !== F.endOf('month', p.s) ? ` (${F.md(p.e)}까지)` : ''}`;
  return range(p) + (p.s.slice(0, 4) !== cap().slice(0, 4) ? ` (${p.s.slice(0, 4)})` : '');
};
const on = () => dash.params().pc === '1' && F.ready();
const mainP = () => { const st = F.state(); return clamp(st.start, st.end); };
const extras = () => F.list(dash.params().pcList).map((t) => clamp(...t.split('~'))).filter(Boolean);
// 비교할 기간: 필터의 선택 기간 + 추가한 기간. 화면에는 날짜순으로 놓습니다.
const periods = () => {
  const out = [], seen = new Set();
  [mainP(), ...extras()].forEach((p, i) => { if (p && !seen.has(p.id) && out.length < MAX) { seen.add(p.id); out.push({ ...p, main: i === 0, color: COLORS[out.length] }); } });
  return out.sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.e < b.e ? -1 : 1));
};
const baseOf = (ps) => ps.find((p) => p.id === dash.params().pcBase) || ps[0];
const setExtras = (list) => dash.setParams({ pcList: F.enc([...new Set(list.map((p) => p.id))]) });
const add = (s, e) => {
  const p = clamp(s, e), ps = periods();
  if (!p) return '데이터가 없는 기간입니다';
  if (ps.some((x) => x.id === p.id)) return '이미 있는 기간입니다';
  if (ps.length >= MAX) return `최대 ${MAX}개까지 비교할 수 있습니다`;
  setExtras([...extras(), p]);
  return '';
};
// 처음 켤 때는 바로 앞 기간을 하나 넣어 둡니다(분기면 앞 분기, 월이면 앞 달, 그 밖에는 직전 같은 길이).
const prevOf = (p) => {
  if (isQ(p)) { const s = F.shiftMonth(p.s, -3); return [s, qEnd(s)]; }
  if (isM(p)) { const s = F.shiftMonth(p.s, -1); return [s, F.endOf('month', s)]; }
  const e = F.addDays(p.s, -1); return [F.addDays(e, -(p.n - 1)), e];
};

// ── 집계 ─────────────────────────────────────────────
const unitOf = (p) => {
  if (p.s === p.e) return 'day';
  if (isM(p) && F.keySet('month').has(p.s)) return 'month';
  if (F.keyOf('week', p.s) === p.s && p.e === F.addDays(p.s, 6) && F.keySet('week').has(p.s)) return 'week';
  return 'range';
};
// 유저 수를 세는 방식이 섞이면 전환율을 비교할 수 없으므로, 모든 기간이 월(또는 주)일 때만 그 파일(고유 유저)을 쓰고 아니면 모두 일 합산으로 맞춥니다.
const basisOf = (ps) => { const u = new Set(ps.map(unitOf)); return u.size === 1 ? [...u][0] : 'range'; };
const METRICS = {
  rL: { t: '랜딩 기준 청약 전환율', sub: '랜딩 → 청약완료', rate: ['C', 'L'] },
  r1: { t: '설계 단계 전환율', sub: '랜딩 → 설계', rate: ['S', 'L'] },
  r2: { t: '청약 단계 전환율', sub: '설계 → 청약진입', rate: ['A', 'S'] },
  r3: { t: '청약 완료율', sub: '청약진입 → 청약완료', rate: ['C', 'A'] },
  Ld: { t: '하루 평균 랜딩', day: 'L', users: true, fmt: (v) => d3.format(',.0f')(v) + '명' },
  Nd: { t: '하루 평균 청약 건수', day: 'N', fmt: (v) => d3.format(v < 100 ? ',.1f' : ',.0f')(v) + '건' },
  Pd: { t: '하루 평균 월P', day: 'P', fmt: (v) => d3.format(',.0f')(v) + '원' },
};
const val = (k, a, n) => { const m = METRICS[k]; return m.rate ? F.rate(a[m.rate[0]], a[m.rate[1]]) : n ? a[m.day] / n : null; };
const fmtV = (k, v) => (v == null ? '—' : METRICS[k].rate ? F.fmt.pct(v) : METRICS[k].fmt(v));
const delta = (k, v, b) => {
  if (v == null || b == null) return null;
  if (METRICS[k].rate) return { d: v - b, t: F.fmt.pp(v - b) };
  return b ? { d: v / b - 1, t: F.fmt.chg(v / b - 1) } : null;
};
const DIMS = { 채널: '채널', 채널세부: '세부채널', 상품: '상품' };
const cut = (ps, basis, dim) => {
  const st = F.state();
  const f = { group: st.group, product: st.product, channel: st.channel, subch: st.subch };
  return F.memo(`pc|${basis}|${dim}|${ps.map((p) => p.id)}|${JSON.stringify(f)}`, () => {
    const kT = F.keepOf(st), kD = F.keepOf(st, dim);
    const tot = ps.map(() => F.zero()), by = new Map();
    for (const r of F.rowsOf(basis === 'range' ? 'day' : basis) || []) {
      const d = r.일자; let hit = false;
      for (const p of ps) if (basis === 'range' ? d >= p.s && d <= p.e : d === p.s) { hit = true; break; }
      if (!hit || !F.match(r, st)) continue;
      ps.forEach((p, i) => {
        if (!(basis === 'range' ? d >= p.s && d <= p.e : d === p.s)) return;
        F.add(tot[i], r, kT);
        if (dim) { let a = by.get(r[dim]); if (!a) by.set(r[dim], a = ps.map(() => F.zero())); F.add(a[i], r, kD); }
      });
    }
    return { tot, by };
  });
};
// 추이: 기간마다 시작일을 1일차로 맞춥니다. 가장 긴 기간이 45일을 넘으면 7일씩 묶습니다.
const trend = (ps) => {
  const st = F.state(), size = Math.max(...ps.map((p) => p.n)) > 45 ? 7 : 1;
  const f = [st.group, st.product, st.channel, st.subch];
  const acc = F.memo(`pcT|${size}|${ps.map((p) => p.id)}|${JSON.stringify(f)}`, (rows) => {
    const k = F.keepOf(st), out = ps.map((p) => d3.range(Math.ceil(p.n / size)).map((i) => ({ i, a: F.zero(), from: F.addDays(p.s, i * size), n: Math.min(size, p.n - i * size) })));
    const lo = ps.reduce((m, p) => (p.s < m ? p.s : m), '9999'), hi = ps.reduce((m, p) => (p.e > m ? p.e : m), '');
    for (const r of rows) {
      if (r.일자 < lo || r.일자 > hi || !F.match(r, st)) continue;
      ps.forEach((p, j) => { if (r.일자 >= p.s && r.일자 <= p.e) F.add(out[j][Math.floor(F.days(p.s, r.일자) / size)].a, r, k); });
    }
    return out;
  });
  return { size, acc };
};
const metric = () => (METRICS[dash.params().pcMetric] ? dash.params().pcMetric : 'rL');

// ── 화면 틀 ───────────────────────────────────────────
const head = document.getElementById('fg-period')?.parentElement;
const filters = document.getElementById('filters');
const after = document.getElementById('funnel-metrics');
if (!head || !filters || !after) { console.warn('기간 비교: 넣을 위치를 찾지 못했습니다'); return; }
const act = el('span', 'fn-fg-act'), btn = el('button', 'fn-fg-cmp', '기간 비교');
btn.type = 'button'; btn.id = 'pc-btn'; btn.dataset.draw = 'pc-btn'; btn.title = '기간을 여러 개 골라 나란히 비교합니다';
btn.setAttribute('aria-pressed', 'false');
act.append(btn); head.append(act);
const bar = el('div', 'pc-bar'); bar.hidden = true; bar.dataset.draw = 'pc-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '비교할 기간');
filters.append(bar);
const sec = el('div', 'fn-section pc-sec'); sec.id = 'period-compare'; sec.hidden = true;
const segHtml = (param, def, list, lab) => `<div class="fn-seg" data-param="${param}" data-default="${def}" role="group" aria-label="${lab}">${list.map(([v, t]) => `<button type="button" data-value="${v}">${t}</button>`).join('')}</div>`;
sec.innerHTML = `
  <div class="fn-card-head"><div><h2 class="fn-h2">기간 비교</h2>
    <p class="fn-sub" data-draw="pc-basis">—</p></div>
    ${segHtml('pcView', 'bar', [['bar', '막대'], ['table', '표']], '보기 방식')}</div>
  <div class="pc-panels pc-panels-kpi" data-view="bar" data-draw="pc-bars"></div>
  <div class="fn-card" data-view="table"><div class="fn-tablebox pc-first" data-draw="pc-table"></div></div>
  <div class="pc-ctl"><span>아래에서 볼 지표</span>${segHtml('pcMetric', 'rL', [['rL', '청약 전환율'], ['r1', '설계 단계'], ['r2', '청약 단계'], ['r3', '청약 완료율'], ['Ld', '하루 랜딩'], ['Nd', '하루 청약 건수']], '비교 지표')}</div>
  <div class="fn-card pc-gap">
    <div class="fn-card-title" data-draw="pc-title" data-kind="chart">—</div>
    <p class="fn-note" data-draw="pc-chart-note">—</p>
    <div class="fn-cmp-legend pc-legend" data-draw="pc-legend"></div>
    <div class="fn-chart" data-draw="pc-chart" style="min-height:240px"></div>
  </div>
  <div class="fn-card pc-gap">
    <div class="fn-card-head"><div><div class="fn-card-title" data-draw="pc-title" data-kind="dim">—</div>
      <p class="fn-note" data-view="bar">청약 건수가 많은 순입니다. 막대 길이는 항목마다 따로 맞췄으니 같은 항목 안에서 기간끼리만 비교하세요. 막대에 마우스를 올리면 랜딩 수와 청약 건수가 나옵니다.</p>
      <p class="fn-note" data-view="table">청약 건수가 많은 순입니다. 작은 글씨는 기준 기간과의 차이이고, 칸에 마우스를 올리면 랜딩 수와 청약 건수가 나옵니다.</p></div>
      ${segHtml('pcDim', '채널', Object.entries(DIMS), '나눠 보기')}</div>
    <div class="pc-panels" data-view="bar" data-draw="pc-dimbars"></div>
    <div class="fn-tablebox pc-first" data-view="table" data-draw="pc-dim"></div>
  </div>`;
after.after(sec);
sec.querySelectorAll('.fn-seg button').forEach((b) => b.addEventListener('click', () => dash.setParams({ [b.parentElement.dataset.param]: b.dataset.value })));
const dl = [...document.querySelectorAll('#defs dt')].find((x) => x.textContent === '기간과 비교')?.nextElementSibling;
if (dl) dl.after(el('dt', '', '기간 비교'), el('dd', '', `기간 필터의 [기간 비교]를 누르면 선택 기간에 다른 기간을 더해 최대 ${MAX}개까지 나란히 봅니다. 상품·채널 필터가 그대로 적용됩니다. 모든 기간이 달력 월(또는 월~일 한 주)이면 그 기간의 고유 유저로, 하나라도 아니면 모든 기간을 날짜별 합으로 맞춰 셉니다. 길이가 다른 기간은 하루 평균으로 비교합니다. 차트는 각 기간의 첫날을 같은 위치에 맞춥니다.`));
// 빠른 선택에 분기를 더합니다(서비스 탭은 그대로).
const presets0 = F.presets;
F.presets = (svcCap) => {
  const list = presets0(svcCap);
  if (svcCap) return list;
  const q = qStart(cap()), pq = F.shiftMonth(q, -3);
  return [...list, ['이번 분기', q, cap()], ...(pq >= first() ? [['지난 분기', pq, qEnd(pq)]] : [])];
};

// ── 동작 ─────────────────────────────────────────────
const goResult = () => { F.showTab('funnel'); requestAnimationFrame(() => requestAnimationFrame(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }))); };
btn.onclick = () => {
  if (!F.ready()) return;
  if (on()) { dash.setParams({ pc: null }); return; }
  const o = { pc: '1' };
  if (!extras().length) { const m = mainP(), p = m && clamp(...prevOf(m)); if (p && p.id !== m.id) o.pcList = F.enc([p.id]); }
  dash.setParams(o); goResult();
};
document.querySelectorAll('.fn-reset').forEach((b) => b.addEventListener('click', () => dash.setParams(OFF)));
dash.onData(() => { const v = on(); bar.hidden = !v; sec.hidden = !v;
  const view = dash.params().pcView === 'table' ? 'table' : 'bar';
  sec.querySelectorAll('[data-view]').forEach((x) => { x.hidden = x.dataset.view !== view; });
});

dash.draw('pc-btn', (b) => { const v = on(); b.textContent = v ? '기간 비교 중' : '기간 비교'; b.setAttribute('aria-pressed', String(v)); });
let custom = false, msg = '';
dash.draw('pc-bar', (box) => {
  if (!on() || box.contains(document.activeElement) && document.activeElement.type === 'date') return;
  const ps = periods(), base = baseOf(ps);
  const say = (t) => { msg = t; dash.draw('pc-bar'); };
  const chips = ps.map((p) => {
    const c = el('span', 'pc-chip'); const i = el('i'); i.style.background = p.color;
    const t = el('span', 'pc-chip-t'); t.append(el('b', '', label(p)), el('small', '', `${range(p)} · ${p.n}일${p.main ? ' · 선택 기간' : ''}`));
    c.append(i, t);
    const b = el('button', 'pc-base', p === base ? '기준' : '기준으로'); b.type = 'button'; b.setAttribute('aria-pressed', String(p === base));
    b.setAttribute('aria-label', `${label(p)}을 기준 기간으로`); b.onclick = () => dash.setParams({ pcBase: p.id }); c.append(b);
    if (!p.main) { const x = el('button', 'pc-x', '×'); x.type = 'button'; x.setAttribute('aria-label', `${label(p)} 빼기`); x.onclick = () => { msg = ''; setExtras(extras().filter((q) => q.id !== p.id)); }; c.append(x); }
    return c;
  });
  const sel = el('select', 'dash-select pc-add'); sel.setAttribute('aria-label', '비교할 기간 추가'); sel.append(new Option('+ 기간 추가', ''));
  const grp = (t, list) => { const g = el('optgroup'); g.label = t; list.forEach((p) => { const o = new Option(label(p), p.id); o.disabled = ps.some((q) => q.id === p.id); g.append(o); }); if (list.length) sel.append(g); };
  const qs = [], ms = []; const f0 = first();
  for (let q = qStart(cap()); qEnd(q) >= f0; q = F.shiftMonth(q, -3)) { const p = clamp(q, qEnd(q)); if (p && p.s === q) qs.push(p); }
  for (let m = cap().slice(0, 8) + '01'; F.endOf('month', m) >= f0; m = F.shiftMonth(m, -1)) { const p = clamp(m, F.endOf('month', m)); if (p && p.s === m) ms.push(p); }
  const g0 = el('optgroup'); g0.label = '직접'; g0.append(new Option('날짜 직접 입력…', 'custom')); sel.append(g0);
  grp('분기', qs); grp('월', ms);
  sel.disabled = ps.length >= MAX; if (sel.disabled) sel.options[0].text = `최대 ${MAX}개`;
  sel.onchange = () => { const v = sel.value; if (!v) return; if (v === 'custom') { custom = true; say(''); box.querySelector('input')?.focus(); return; } say(add(...v.split('~'))); };
  const parts = [el('span', 'pc-bar-t', '비교할 기간'), ...chips, sel];
  if (custom && ps.length < MAX) {
    const w = el('span', 'pc-custom'); const mkI = (t) => { const i = el('input', 'dash-select fn-date'); i.type = 'date'; i.min = f0; i.max = cap(); i.setAttribute('aria-label', t); return i; };
    const a = mkI('추가할 기간 시작일'), b = mkI('추가할 기간 종료일');
    const ok = el('button', 'fn-btn', '추가'), no = el('button', 'fn-btn', '취소'); ok.type = no.type = 'button';
    ok.onclick = () => { if (!a.value || !b.value) { box.querySelector('.pc-msg').textContent = '시작일과 종료일을 모두 넣어 주세요'; return; } const m = add(a.value, b.value); if (!m) custom = false; say(m); };
    no.onclick = () => { custom = false; say(''); };
    w.append(a, el('span', '', '~'), b, ok, no); parts.push(w);
  }
  const m = el('span', 'pc-msg', msg || (ps.length < 2 ? '비교할 기간을 하나 이상 추가해 주세요' : '')); m.setAttribute('role', 'status');
  const go = el('button', 'pc-link', '결과 보기'); go.type = 'button'; go.onclick = goResult;
  const off = el('button', 'pc-link', '비교 끄기'); off.type = 'button'; off.onclick = () => { custom = false; msg = ''; dash.setParams({ pc: null }); };
  const end = el('span', 'pc-end'); end.append(go, off);
  box.replaceChildren(...parts, m, end);
});
dash.draw('pc-basis', (p) => {
  const ps = periods(), b = basisOf(ps), st = F.state();
  const lens = new Set(ps.map((x) => x.n)).size > 1;
  const t = { month: '월 데이터 기준(그 달의 고유 유저)', week: '주 데이터 기준(그 주의 고유 유저)', day: '일 데이터 기준', range: '일 데이터 합(유저 수는 날짜별 합이라 중복 포함)' }[b];
  const word = { month: '월 고유 유저', week: '주 고유 유저' }[st.unit];
  p.textContent = `기준 기간 ${label(baseOf(ps))} · ${t}${lens ? ' · 기간 길이가 달라 건수와 월P는 하루 평균으로 비교합니다' : ''}${b === 'range' && word ? `. 위 KPI는 ${word} 기준이라 여기 값과 다릅니다` : ''}`;
});
const headCells = (ps, base) => ps.map((p) => {
  const th = el('th'); const w = el('span', 'pc-th'); const i = el('i'); i.style.background = p.color; w.append(i, document.createTextNode(label(p))); th.append(w);
  th.append(el('span', 'fn-th-sub', `${range(p)} · ${p.n}일${p === base ? ' · 기준' : ''}`)); if (p === base) th.className = 'pc-isbase'; return th;
});
const cell = (txt, d, isBase, title) => {
  const td = el('td', isBase ? 'pc-isbase' : ''); td.append(el('span', 'pc-v', txt));
  const s = el('small', d ? (d.d > 0 ? 'fn-up' : d.d < 0 ? 'fn-down' : '') : '', isBase ? '기준' : d ? d.t : '—'); td.append(s);
  if (title) td.title = title; return td;
};
const table = (hd, rows) => { const t = el('table', 'pc-table'); t.style.setProperty('--pc-n', hd.length - 1); const h = el('thead'), r = el('tr'), b = el('tbody'); r.append(...hd); h.append(r); b.append(...rows); t.append(h, b); return t; };
dash.draw('pc-table', (box) => {
  const ps = periods(), base = baseOf(ps), bi = ps.indexOf(base), basis = basisOf(ps), { tot } = cut(ps, basis, '');
  const uniq = basis === 'month' || basis === 'week', same = new Set(ps.map((p) => p.n)).size === 1;
  const row = (t, sub, f, d) => { const tr = el('tr'), h = el('td', '', t); if (sub) h.append(el('span', 'fn-lab-sub', sub)); tr.append(h, ...ps.map((p, i) => cell(f(i), d(i), i === bi))); return tr; };
  const m = (k) => { const v = ps.map((p, i) => val(k, tot[i], p.n)); return row(METRICS[k].t, METRICS[k].sub, (i) => fmtV(k, v[i]), (i) => delta(k, v[i], v[bi])); };
  // 합계는 길이가 같을 때만 증감을 보여 줍니다.
  const sum = (t, k, fmt) => row(t, '', (i) => fmt(tot[i][k]), (i) => (same && tot[bi][k] ? { d: tot[i][k] / tot[bi][k] - 1, t: F.fmt.chg(tot[i][k] / tot[bi][k] - 1) } : null));
  box.replaceChildren(table([el('th', '', '지표'), ...headCells(ps, base)], [
    m('rL'), m('r1'), m('r2'), m('r3'),
    sum('랜딩 방문자 수', 'L', (v) => F.fmt.count(v) + '명'), ...(uniq ? [] : [m('Ld')]),
    sum('청약 건수', 'N', (v) => F.fmt.count(v) + '건'), m('Nd'), sum('월P', 'P', F.fmt.won), m('Pd')]));
});
// 막대: 한 항목 안에서 기간끼리 비교합니다. 길이는 0부터, 그 항목의 가장 큰 값을 끝으로 맞춥니다.
const barPanel = (ps, bi, title, sub, v, fmt, dl, tips, cls) => {
  const box = el('div', `pc-panel${cls ? ` ${cls}` : ''}`), h = el('div', 'pc-panel-h'); h.append(el('b', '', title)); if (sub) h.append(el('span', '', sub)); box.append(h);
  const max = Math.max(0, ...v.map((x) => x || 0));
  ps.forEach((p, i) => {
    const r = el('div', `pc-row${i === bi ? ' is-base' : ''}`), tr = el('span', 'pc-track'), f = el('i'), d = i === bi ? null : dl(i);
    f.style.background = p.color; f.style.width = max && v[i] ? `${Math.max(0.6, (v[i] / max) * 100)}%` : '0'; tr.append(f);
    r.append(el('span', 'pc-row-l', label(p)), tr, el('span', 'pc-row-v', fmt(v[i])), el('small', d ? (d.d > 0 ? 'fn-up' : d.d < 0 ? 'fn-down' : '') : '', i === bi ? '기준' : d ? d.t : '—'));
    r.title = `${label(p)} (${range(p)})${tips ? ` · ${tips[i]}` : ''}`; box.append(r);
  });
  return box;
};
const tipsOf = (a) => a.map((z) => `랜딩 ${F.fmt.count(z.L)}명 · 청약 ${F.fmt.count(z.N)}건`);
dash.draw('pc-bars', (box) => {
  const ps = periods(), bi = ps.indexOf(baseOf(ps)), basis = basisOf(ps), { tot } = cut(ps, basis, ''), tips = tipsOf(tot);
  const m = (k) => { const v = ps.map((p, i) => val(k, tot[i], p.n)); return barPanel(ps, bi, METRICS[k].t, METRICS[k].sub, v, (x) => fmtV(k, x), (i) => delta(k, v[i], v[bi]), tips); };
  // 고유 유저 기준(월·주)에서는 랜딩을 하루 평균으로 나눌 수 없어 합계로 보여 주고, 길이가 다르면 증감은 비웁니다.
  const uniq = basis === 'month' || basis === 'week', same = new Set(ps.map((p) => p.n)).size === 1, L = tot.map((z) => z.L);
  const land = uniq ? barPanel(ps, bi, '랜딩 방문자 수', same ? '기간 합계' : '기간 합계 · 길이가 달라 증감은 표시하지 않음', L, (x) => F.fmt.count(x) + '명', (i) => (same && L[bi] ? { d: L[i] / L[bi] - 1, t: F.fmt.chg(L[i] / L[bi] - 1) } : null), tips) : m('Ld');
  box.replaceChildren(m('rL'), m('r1'), m('r2'), m('r3'), land, m('Nd'), m('Pd'));
});
const dimRows = (by) => [...by].filter(([, a]) => a.some((z) => z.L || z.N)).sort((a, b) => d3.sum(b[1], (z) => z.N) - d3.sum(a[1], (z) => z.N) || d3.sum(b[1], (z) => z.L) - d3.sum(a[1], (z) => z.L));
const dimName = (dim, v) => (dim === '채널세부' ? v.split('|').filter(Boolean).join(' · ') : v);
const TOP = 11; let allFor = '';
dash.draw('pc-dimbars', (box) => {
  const ps = periods(), bi = ps.indexOf(baseOf(ps)), basis = basisOf(ps), k = metric();
  const dim = DIMS[dash.params().pcDim] ? dash.params().pcDim : '채널', { tot, by } = cut(ps, basis, dim), rows = dimRows(by);
  const one = (t, a, cls) => { const v = ps.map((p, i) => val(k, a[i], p.n)); return barPanel(ps, bi, t, '', v, (x) => fmtV(k, x), (i) => delta(k, v[i], v[bi]), tipsOf(a), cls); };
  const open = allFor === dim, show = open ? rows : rows.slice(0, TOP);
  box.replaceChildren(one('전체', tot, 'is-total'), ...show.map(([v, a]) => one(dimName(dim, v), a)));
  if (rows.length > TOP) { const b = el('button', 'fn-btn pc-more', open ? '접기' : `나머지 ${rows.length - TOP}개 더 보기`); b.type = 'button'; b.setAttribute('aria-expanded', String(open)); b.onclick = () => { allFor = open ? '' : dim; dash.draw('pc-dimbars'); }; box.append(b); }
});
dash.draw('pc-title', (x) => { const k = METRICS[metric()]; x.textContent = x.dataset.kind === 'chart' ? `${k.t} 추이` : `${DIMS[dash.params().pcDim] || '채널'}별 ${k.t}`; });
dash.draw('pc-chart-note', (x) => {
  const ps = periods(), s = trend(ps).size;
  x.textContent = `각 기간의 첫날을 같은 위치에 맞췄습니다. ${s === 7 ? '7일씩 묶은 값이고, 7일이 안 되는 마지막 구간은 빈 점입니다.' : '하루 단위 값입니다.'} 유저 수는 날짜별 합입니다.`;
});
dash.draw('pc-legend', (x) => x.replaceChildren(...periods().map((p) => F.legendBtn('pc', p.id, label(p), { cls: 'sw', c: p.color }))));
dash.draw('pc-chart', (box) => {
  box.replaceChildren();
  const ps = periods(), k = metric(), { size, acc } = trend(ps), hid = F.hidden('pc');
  const ser = ps.map((p, j) => ({ p, pts: acc[j].map((b) => ({ ...b, v: val(k, b.a, b.n), open: b.n < size })) })).filter((s) => !hid.has(s.p.id));
  const all = ser.flatMap((s) => s.pts.filter((q) => q.v != null));
  if (!all.length) { box.append(el('p', 'fn-empty', ser.length ? '이 조건에 맞는 데이터가 없습니다.' : '범례에서 볼 기간을 켜 주세요.')); return; }
  const n = Math.max(...ser.map((s) => s.pts.length)), W = Math.max(260, box.clientWidth), H = 240, m = { t: 12, r: 26, b: 26, l: 8 };
  const y = d3.scaleLinear([0, (d3.max(all, (q) => q.v) || 0.01) * 1.08], [H - m.b, m.t]).nice(4);
  const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', `${METRICS[k].t} 기간 비교`);
  const ya = svg.append('g').call(d3.axisLeft(y).ticks(4).tickFormat(METRICS[k].rate ? F.axisPct(...y.domain(), 4) : d3.format('~s')).tickSize(0)).attr('font-size', null).attr('font-family', null);
  ya.select('.domain').remove(); let lw = 0; ya.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12; ya.attr('transform', `translate(${m.l - 6},0)`);
  const x = d3.scaleLinear([0, Math.max(1, n - 1)], [m.l + 10, W - m.r]);
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y).attr('stroke', 'var(--cds-chart-grid)');
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - m.l) / 58)))), w = size === 7 ? '주차' : '일차';
  svg.append('g').selectAll('text').data(d3.range(0, n, step)).join('text').attr('x', x).attr('y', H - 7).attr('text-anchor', 'middle').text((i) => `${i + 1}${w}`);
  const line = d3.line().defined((q) => q.v != null).x((q) => x(q.i)).y((q) => y(q.v));
  for (const s of ser) {
    svg.append('path').attr('d', line(s.pts)).attr('fill', 'none').attr('stroke', s.p.color).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
    svg.append('g').selectAll('circle').data(s.pts.filter((q) => q.v != null && (n <= 20 || q.open))).join('circle').attr('cx', (q) => x(q.i)).attr('cy', (q) => y(q.v)).attr('r', 3).attr('fill', (q) => (q.open ? 'var(--color-panel)' : s.p.color)).attr('stroke', s.p.color).attr('stroke-width', 1.5);
  }
  const tip = F.tip(box), rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--cds-chart-reference)').attr('visibility', 'hidden');
  svg.append('rect').attr('x', m.l).attr('width', W - m.l).attr('height', H - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev) => {
      const i = Math.max(0, Math.min(n - 1, Math.round(x.invert(d3.pointer(ev)[0])))); rule.attr('x1', x(i)).attr('x2', x(i)).attr('visibility', 'visible');
      F.tipLines(tip, `${i + 1}${w}`, ser.map((s) => { const q = s.pts[i]; if (!q) return `${label(s.p)}: 기간 끝`; const e = F.addDays(q.from, q.n - 1); return `${label(s.p)} ${fmtV(k, q.v)} (${q.n > 1 ? `${F.md(q.from)}~${F.md(e)}` : F.md(q.from)})`; }));
      const [px, py] = d3.pointer(ev, box); F.place(box, tip, px, py);
    }).on('pointerleave', () => { tip.hidden = true; rule.attr('visibility', 'hidden'); });
});
dash.draw('pc-dim', (box) => {
  const ps = periods(), base = baseOf(ps), bi = ps.indexOf(base), basis = basisOf(ps), k = metric();
  const dim = DIMS[dash.params().pcDim] ? dash.params().pcDim : '채널', { tot, by } = cut(ps, basis, dim);
  const line = (t, a, cls) => {
    const v = ps.map((p, i) => val(k, a[i], p.n)), tr = el('tr', cls);
    tr.append(el('td', '', t), ...ps.map((p, i) => cell(fmtV(k, v[i]), delta(k, v[i], v[bi]), i === bi, `랜딩 ${F.fmt.count(a[i].L)}명 · 청약 ${F.fmt.count(a[i].N)}건`))); return tr;
  };
  const rows = dimRows(by);
  box.replaceChildren(table([el('th', '', DIMS[dim]), ...headCells(ps, base)], [line('전체', tot, 'fn-total'), ...rows.map(([v, a]) => line(dimName(dim, v), a))]));
});
})();
