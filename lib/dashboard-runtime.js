(function () {
  const loaders = {}, calcs = {}, draws = {}, data = {}, onDataFns = [];
  const DEFAULTS = { sgroup: '전체', hmrow: '채널', axis: '상품' };
  // 파일마다 찾을 경로(앞에서부터). optional이면 없어도 되고, 그때 데이터는 null로 둡니다.
  // 퍼널은 일·주·월 파일을 따로 읽습니다. 일 파일은 예전 이름(funnel.csv)도 받습니다.
  // 데이터 폴더 위치: dashboard-config.js의 DASH_DATA_BASE(없으면 'data/'). '/'로 시작하면 사이트 루트 기준 절대경로.
  const DATA = window.DASH_DATA_BASE || 'data/';
  window.DASH_DATA = DATA;
  const FILES = {
    funnel: { paths: [DATA + 'funnel_day.csv', DATA + 'funnel.csv'] }, // 예전 이름 funnel.csv도 받음
    funnel_week: { paths: [DATA + 'funnel_week.csv'], optional: true },
    funnel_month: { paths: [DATA + 'funnel_month.csv'], optional: true },
    targets: { paths: [DATA + 'targets.csv'] },
    activities: { paths: [DATA + 'activities.csv'] },
    // 바른플랜 탭(없으면 그 탭만 '데이터 없음')
    barun_auth: { paths: [DATA + 'barun_auth.csv'], optional: true },   // 본인인증 전환율
    barun_cov: { paths: [DATA + 'barun_cov.csv'], optional: true },     // 보장분석 전환율
    barun_menu: { paths: [DATA + 'barun_menu.csv'], optional: true },
    barun_click: { paths: [DATA + 'barun_click.csv'], optional: true },
    // 라플피드 탭(가상 데이터, 없으면 그 탭만 '데이터 없음')
    rf_contents: { paths: [DATA + 'rf_contents.csv'], optional: true },
    rf_views: { paths: [DATA + 'rf_views.csv'], optional: true },
    rf_daily: { paths: [DATA + 'rf_daily.csv'], optional: true },
    rf_inflow: { paths: [DATA + 'rf_inflow.csv'], optional: true },
    rf_revisit: { paths: [DATA + 'rf_revisit.csv'], optional: true },
    rf_demo: { paths: [DATA + 'rf_demo.csv'], optional: true },
    rf_tags: { paths: [DATA + 'rf_tags.csv'], optional: true },
  };
  let params = { ...DEFAULTS };
  let queued = false;
  const runOne = (name, el) => {
    if (el.closest('[hidden]')) return;
    const fn = draws[name];
    if (!fn) return;
    try { fn(el); } catch (e) { console.error('draw ' + name, e); }
  };
  const render = () => {
    queued = false;
    for (const fn of onDataFns) { try { fn(); } catch (e) { console.error(e); } }
    document.querySelectorAll('[data-draw]').forEach((el) => runOne(el.dataset.draw, el));
  };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };
  window.dash = {
    colors: ['#28A65B', '#2F6FD8', '#F2994A', '#8E5BD8', '#E0567A', '#1FA3B8', '#B8860B', '#6B7C80'],
    loader: (id, o) => { loaders[id] = o; },
    calc: (id, o) => { calcs[id] = o; },
    draw: (name, fn) => {
      if (fn) { draws[name] = fn; return; }
      document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => runOne(name, el));
    },
    data: (id) => (id in data ? { status: 'ok', data: data[id] } : { status: 'loading', data: [] }),
    params: () => ({ ...params }),
    setParams: (o) => { for (const [k, v] of Object.entries(o)) { if (v == null) delete params[k]; else params[k] = String(v); } schedule(); },
    resetParams: () => { params = { ...DEFAULTS }; schedule(); },
    onData: (fn) => { onDataFns.push(fn); },
    setLink: (id) => { try { history.replaceState(null, '', '#' + id); } catch (e) {} schedule(); },
  };
  const status = (msg, isErr) => {
    const el = document.getElementById('load-status');
    if (!el) return;
    el.hidden = !msg; el.textContent = msg || ''; el.classList.toggle('is-error', !!isErr);
  };
  // ── 로딩 표시(dashboard.jsp의 #dash-loading) ──────────────────
  const $ = (id) => document.getElementById(id);
  const loading = {
    set: (pct, sub) => { const bar = $('dash-loading-bar'), s = $('dash-loading-s'); if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%'; if (s && sub != null) s.textContent = sub; },
    done: () => { const o = $('dash-loading'); if (!o) return; o.classList.add('is-done'); setTimeout(() => { o.hidden = true; }, 300); },
    fail: (msg) => {
      const o = $('dash-loading'); if (!o) return;
      o.classList.add('is-error'); $('dash-loading-t').textContent = '데이터를 불러오지 못했습니다';
      $('dash-loading-s').textContent = msg; loading.set(100);
    },
  };
  const tick = () => new Promise((r) => setTimeout(r, 0)); // 진행 표시를 그릴 틈
  const BASE = window.DASH_BASE || '';
  const TIMEOUT = window.DASH_FETCH_TIMEOUT_MS || 60000;
  // 파일 하나 받기: 경로 후보를 앞에서부터. 'no-cache'는 매번 서버에 확인하되 바뀌지 않았으면 304로 캐시를 씁니다.
  const getFile = async (f) => {
    for (const pth of f.paths) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT);
      try {
        const r = await fetch((/^(\/|https?:)/.test(pth) ? '' : BASE) + pth, { cache: 'no-cache', credentials: 'same-origin', signal: ctl.signal });
        if (r.ok) {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) throw Object.assign(new Error(`${pth} 대신 HTML 페이지가 왔습니다(로그인 만료 또는 경로 오류).`), { fatal: true });
          return { path: pth, buf: await r.arrayBuffer() };
        }
        if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`${pth} 접근 권한이 없습니다(HTTP ${r.status}). 다시 로그인해 주세요.`), { fatal: true });
      } catch (e) {
        if (e.fatal) throw e;
        if (e.name === 'AbortError') throw Object.assign(new Error(`${pth} 응답이 ${TIMEOUT / 1000}초 안에 오지 않았습니다.`), { fatal: true });
      } finally { clearTimeout(t); }
    }
    return null;
  };
  const V = window.DASH_VERSION ? `?v=${encodeURIComponent(window.DASH_VERSION)}` : '';
  // 화면 틀(lib/dashboard-body.html)과 화면 로직(lib/dashboard-app.js)을 불러온 뒤 데이터를 읽습니다.
  // index.html(개인 서버)과 dashboard.jsp(사내 서버)가 같은 순서로 이 함수를 부릅니다.
  window.__dashStart = async () => {
    if (location.protocol === 'file:') return window.__dashBoot();
    loading.set(1, '화면 준비 중…');
    try {
      const r = await fetch(`${BASE}lib/dashboard-body.html${V}`, { cache: 'no-cache', credentials: 'same-origin' });
      if (!r.ok) throw new Error(`lib/dashboard-body.html을 불러오지 못했습니다(HTTP ${r.status}).`);
      const body = await r.text();
      if (!/<header class="fn-head"/.test(body)) throw new Error('lib/dashboard-body.html 대신 다른 페이지가 왔습니다(로그인 만료 또는 경로 오류).');
      const app = document.getElementById('app'), st = document.getElementById('load-status');
      app.insertAdjacentHTML('beforeend', body);
      if (st) app.prepend(st);
      await new Promise((res, rej) => {
        const sc = document.createElement('script');
        sc.src = `${BASE}lib/dashboard-app.js${V}`;
        sc.onload = res; sc.onerror = () => rej(new Error('lib/dashboard-app.js를 불러오지 못했습니다.'));
        document.body.appendChild(sc);
      });
      // 추가 기능: 설정에서 켠 것만 불러옵니다. 불러오지 못해도 기본 화면은 그대로 뜹니다.
      if ((window.DASH_FEATURES || {}).periodCompare === true) {
        await new Promise((res) => {
          const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = `${BASE}lib/period-compare.css${V}`; document.head.appendChild(css);
          const sc = document.createElement('script'); sc.src = `${BASE}lib/period-compare.js${V}`;
          sc.onload = res; sc.onerror = () => { console.warn('기간 비교 기능을 불러오지 못했습니다.'); res(); };
          document.body.appendChild(sc);
        });
      }
    } catch (e) {
      status(e.message, true); loading.fail(e.message); console.error(e);
      return;
    }
    return window.__dashBoot();
  };
  window.__dashBoot = async () => {
    if (location.protocol === 'file:') {
      const m = '이 파일은 웹서버에서 열어야 합니다. 내 PC에서 바로 열면 브라우저 보안 때문에 data 폴더의 파일을 읽지 못합니다.';
      status(m, true); loading.fail(m);
      return;
    }
    const ids = Object.keys(FILES), total = ids.length;
    let got = 0;
    loading.set(2, `데이터 받는 중 0/${total}`);
    try {
      // 1) 모든 파일을 동시에 받습니다(받는 대로 진행률 갱신).
      const files = await Promise.all(ids.map((id) => getFile(FILES[id]).then((x) => { got++; loading.set(2 + (got / total) * 68, `데이터 받는 중 ${got}/${total}`); return x; })));
      // 2) 순서대로 읽어 정리합니다(큰 파일은 몇 초 걸릴 수 있음).
      for (let i = 0; i < total; i++) {
        const id = ids[i], f = FILES[id], x = files[i];
        if (!x) {
          if (f.optional) { data[id] = null; continue; }
          throw new Error(`${f.paths[0]} 파일을 찾을 수 없습니다.`);
        }
        loading.set(70 + (i / total) * 22, `데이터 정리 중 · ${x.path.split('/').pop()}`);
        await tick();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(x.buf); } catch (e) { text = new TextDecoder('euc-kr').decode(x.buf); }
        const out = loaders[id].fn({ answer: text, path: x.path });
        data[id] = Array.isArray(out) ? out : out.rows;
      }
    } catch (e) {
      status('데이터를 불러오지 못했습니다. ' + e.message, true);
      loading.fail(e.message);
      console.error(e);
      return;
    }
    loading.set(94, '화면 그리는 중…');
    await tick();
    let pending = Object.keys(calcs), guard = 0;
    while (pending.length && guard++ < 20) {
      pending = pending.filter((id) => {
        const c = calcs[id];
        if (!c.inputs.every((i) => i in data)) return true;
        try { data[id] = c.fn(...c.inputs.map((i) => data[i])); } catch (e) { console.error('calc ' + id, e); data[id] = []; }
        return false;
      });
    }
    status('');
    render();
    loading.set(100, '완료');
    requestAnimationFrame(() => loading.done());
    let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(schedule, 150); });
  };
})();
