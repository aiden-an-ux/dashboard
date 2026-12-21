(function () {
  const loaders = {}, calcs = {}, draws = {}, data = {}, onDataFns = [];
  const DEFAULTS = { sgroup: '전체', hmrow: '채널', axis: '상품' };
  // 파일마다 찾을 경로(앞에서부터). optional이면 없어도 되고, 그때 데이터는 null로 둡니다.
  // 퍼널은 일·주·월 파일을 따로 읽습니다. 일 파일은 예전 이름(funnel.csv)도 받습니다.
  const FILES = {
    funnel: { paths: ['data/funnel_day.csv', 'data/funnel.csv'] },
    funnel_week: { paths: ['data/funnel_week.csv'], optional: true },
    funnel_month: { paths: ['data/funnel_month.csv'], optional: true },
    targets: { paths: ['data/targets.csv'] },
    activities: { paths: ['data/activities.csv'] },
    // 바른플랜 탭(없으면 그 탭만 '데이터 없음')
    barun_auth: { paths: ['data/barun_auth.csv'], optional: true },   // 본인인증 전환율
    barun_cov: { paths: ['data/barun_cov.csv'], optional: true },     // 보장분석 전환율
    barun_funnel: { paths: ['data/barun_funnel.csv'], optional: true }, // 예전 합본(새 두 파일이 없을 때만 사용)
    barun_menu: { paths: ['data/barun_menu.csv'], optional: true },
    barun_click: { paths: ['data/barun_click.csv'], optional: true },
    // 라플피드 탭(가상 데이터, 없으면 그 탭만 '데이터 없음')
    rf_contents: { paths: ['data/rf_contents.csv'], optional: true },
    rf_views: { paths: ['data/rf_views.csv'], optional: true },
    rf_daily: { paths: ['data/rf_daily.csv'], optional: true },
    rf_inflow: { paths: ['data/rf_inflow.csv'], optional: true },
    rf_revisit: { paths: ['data/rf_revisit.csv'], optional: true },
    rf_demo: { paths: ['data/rf_demo.csv'], optional: true },
    rf_tags: { paths: ['data/rf_tags.csv'], optional: true },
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
  window.__dashBoot = async () => {
    if (location.protocol === 'file:') {
      status('이 파일은 웹서버에 올려서 열어야 합니다. 내 PC에서 더블클릭으로 열면 브라우저 보안 때문에 data 폴더의 파일을 읽지 못합니다. (README 참고)', true);
      return;
    }
    status('데이터를 불러오는 중입니다…');
    const v = Date.now();
    try {
      for (const [id, f] of Object.entries(FILES)) {
        let res = null, path = f.paths[0];
        for (const pth of f.paths) {
          try { const r = await fetch(`${pth}?v=${v}`, { cache: 'no-store' }); if (r.ok) { res = r; path = pth; break; } } catch (e) { /* 다음 경로 */ }
        }
        if (!res) {
          if (f.optional) { data[id] = null; continue; }
          throw new Error(`${f.paths[0]} 파일을 찾을 수 없습니다.`);
        }
        const buf = await res.arrayBuffer();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('euc-kr').decode(buf); }
        const out = loaders[id].fn({ answer: text, path });
        data[id] = Array.isArray(out) ? out : out.rows;
      }
    } catch (e) {
      status('데이터를 불러오지 못했습니다. ' + e.message, true);
      console.error(e);
      return;
    }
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
    let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(schedule, 150); });
  };
})();
