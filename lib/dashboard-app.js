/* 보험 상품 퍼널 대시보드 화면·계산 로직 */
(() => {
// 퍼널 파일은 일·주·월 세 가지를 같은 열 구성으로 받습니다. 일자 열은 그 기간의 시작일입니다.
// 주: 월~일 달력 주 → 그 주 월요일로 맞춤 / 월: 그 달 1일로 맞춤(2026-11, 202611, 2026년 11월도 받음)
const makeFunnelLoader = (unit) => ({
  description: `퍼널 ${{ day: '일', week: '주', month: '월' }[unit]} 파일(UTF-8 또는 엑셀 기본 CP949)을 읽습니다. 열 이름 상품명→상품, 월p→월P로 맞추고, 같은 상품명이 두 상품군에 있으면 랜딩이 많은 상품군으로 행을 옮기고, 여러 날짜 표기와 따옴표 칸, 천 단위 쉼표를 정리하고 빈 숫자 칸은 0으로, 지표가 모두 0인 행은 뺍니다.`,
  fn: ({ answer, path }) => {
    const FILE = String(path || `funnel_${unit}.csv`).split('/').pop();
    const text = String(answer).replace(/^\uFEFF/, '');
    const out = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    // 열 이름: 한글 이름과 DB 컬럼 이름(std_ymd, prdgr …)을 모두 받습니다.
    const ALIAS = {
      상품명: '상품', 월p: '월P', 월p_원: '월P',
      std_ymd: '일자', 기간: '일자', 주차시작일: '일자', std_wk: '일자', std_yymm: '일자', 주차: '일자', 월: '일자',
      prdgr: '상품군', good_nm: '상품', chnn: '채널', chnn_mdcl: '채널중분류', chnn_deta: '세부채널',
      good_vstr_cstcn: '랜딩유저수', pln_vstr_cstcn: '설계진입유저수', suco_vstr_cstcn: '청약진입유저수', suco_cpl_cstcn: '청약완료유저수',
      suco_ccn: '청약건수', mm_prm: '월P',
    };
    // 일자로 쓸 수 있는 열이 여럿이면 이 순서로 하나만 씁니다(std_ymd = 그 기간의 마지막 날 → 아래에서 시작일로 바꿈).
    const DATE_PRI = ['일자', 'std_ymd', '기간', '주차시작일', 'std_wk', 'std_yymm', '주차', '월'];
    const raw = out[0].map((c) => c.trim().replace(/^\uFEFF/, ''));
    const dateCol = DATE_PRI.find((k) => raw.some((c) => c === k || c.toLowerCase() === k));
    const columns = raw.map((c) => { const k = ALIAS[c] || ALIAS[c.toLowerCase()] || c; return k === '일자' && c !== dateCol && c.toLowerCase() !== dateCol ? `_${c}` : k; });
    const need = ['일자', '상품군', '상품', '채널', '랜딩유저수', '설계진입유저수', '청약진입유저수', '청약완료유저수', '청약건수', '월P'];
    const miss = need.filter((k) => !columns.includes(k));
    if (miss.length) throw new Error(`${FILE}에 필요한 열이 없습니다: ${miss.join(', ')}. 첫 줄의 열 이름을 확인해 주세요.`);
    const nums = ['랜딩유저수', '설계진입유저수', '청약진입유저수', '청약완료유저수', '청약건수', '월P'];
    const pad = (n) => String(n).padStart(2, '0');
    const day = (v) => {
      const s = String(v).trim();
      let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
      if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
      m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
      if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 10);
      // 주 파일 std_wk: 251229~260104 → 앞 날짜
      m = s.match(/^(\d{2})(\d{2})(\d{2})\s*~/);
      if (m) return `20${m[1]}-${m[2]}-${m[3]}`;
      // 월 파일: 2026-11, 2026.11, 202611, 2026년 11월
      m = s.match(/^(\d{4})\s*(?:[-./]|년)?\s*(\d{1,2})\s*월?$/);
      if (m && unit === 'month') return `${m[1]}-${pad(m[2])}-01`;
      return s;
    };
    // 기간 시작일로 맞춥니다: 주는 그 주 월요일, 월은 1일.
    const startOf = (d) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || unit === 'day') return d;
      if (unit === 'month') return d.slice(0, 8) + '01';
      const t = Date.parse(d + 'T00:00:00Z'), wd = (new Date(t).getUTCDay() + 6) % 7;
      return new Date(t - wd * 864e5).toISOString().slice(0, 10);
    };
    const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s원]/g, '')); return Number.isFinite(n) ? n : 0; };
    const rows = [];
    for (const r of out.slice(1)) {
      const o = {};
      columns.forEach((k, i) => { o[k] = nums.includes(k) ? num(r[i]) : (r[i] ?? '').trim(); });
      if (!o.일자) continue;
      o.일자 = startOf(day(o.일자));
      if (nums.every((k) => !o[k])) continue;
      if (!o.세부채널) o.세부채널 = '(미지정)';
      if (!o.상품) o.상품 = '(상품명 없음)';
      // 같은 이름의 중분류·세부채널이 여러 채널에 있으므로 채널을 붙인 키로 묶습니다.
      o.채널세부 = `${o.채널}|${o.채널중분류 || ''}|${o.세부채널}`;
      o.채널중 = o.채널중분류 ? `${o.채널}|${o.채널중분류}` : '';
      rows.push(o);
    }
    // 일자를 읽지 못한 행은 빼고, 같은 일자·상품군·상품·채널·중분류·세부채널 행이 여러 번 있으면 마지막 행만 씁니다.
    const uniq = new Map();
    let badN = 0, badEx = '';
    for (const r of rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.일자)) { badN++; badEx = badEx || r.일자; continue; }
      uniq.set([r.일자, r.상품군, r.상품, r.채널, r.채널중분류 || '', r.세부채널].join('|'), r);
    }
    if (badN) console.warn(`${FILE}: 날짜를 읽지 못한 ${badN}행을 뺐습니다. 예: ${badEx}`);
    if (uniq.size < rows.length - badN) console.warn(`${FILE}: 중복 행 ${rows.length - badN - uniq.size}개는 마지막 행만 썼습니다.`);
    rows.length = 0;
    for (const r of uniq.values()) rows.push(r);
    if (!rows.length) throw new Error(`${FILE}에서 읽을 수 있는 행이 없습니다. 일자 형식(예: 20261001, 2026-10-01${unit === 'month' ? ', 2026-10' : ''})을 확인해 주세요.`);
    // 같은 상품명이 두 상품군에 있으면 랜딩 유저가 더 많은 상품군으로 모든 행을 옮깁니다.
    // (예: 정기(순수보장)·암보험(순수보장) 등 보장성 상품이 미니 랜딩에도 소량 잡힌 경우)
    const land = new Map();
    for (const r of rows) {
      if (!land.has(r.상품)) land.set(r.상품, new Map());
      const m = land.get(r.상품);
      m.set(r.상품군, (m.get(r.상품군) ?? 0) + r.랜딩유저수);
    }
    const home = new Map([...land].map(([p, m]) => [p, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
    for (const r of rows) { const g = home.get(r.상품); if (g && r.상품군 !== g) { r.원래상품군 = r.상품군; r.상품군 = g; } }
    return { columns, rows };
  },
});
dash.loader('funnel', makeFunnelLoader('day'));
dash.loader('funnel_week', makeFunnelLoader('week'));
dash.loader('funnel_month', makeFunnelLoader('month'));

// 주·월 파일이 없으면 일 파일을 주(월~일)·월로 합쳐 대신 씁니다. 이때 유저수는 날짜별 합이라 같은 사람이 중복으로 들어갑니다.
// 상품군은 일 파일 기준(랜딩이 많은 쪽)으로 맞춥니다.
const rollup = (day, given, unit) => {
  const home = new Map();
  for (const r of day) home.set(r.상품, r.상품군);
  if (given) {
    for (const r of given) { const g = home.get(r.상품); if (g && r.상품군 !== g) { r.원래상품군 = r.원래상품군 || r.상품군; r.상품군 = g; } }
    given.derived = false;
    return given;
  }
  const keyOf = (d) => {
    if (unit === 'month') return d.slice(0, 8) + '01';
    const t = Date.parse(d + 'T00:00:00Z'), wd = (new Date(t).getUTCDay() + 6) % 7;
    return new Date(t - wd * 864e5).toISOString().slice(0, 10);
  };
  const nums = ['랜딩유저수', '설계진입유저수', '청약진입유저수', '청약완료유저수', '청약건수', '월P'];
  const acc = new Map();
  for (const r of day) {
    const 일자 = keyOf(r.일자);
    const k = [일자, r.상품군, r.상품, r.채널, r.채널중분류 || '', r.세부채널].join('|');
    let o = acc.get(k);
    if (!o) { o = { ...r, 일자 }; for (const n of nums) o[n] = 0; acc.set(k, o); }
    for (const n of nums) o[n] += r[n];
  }
  const out = [...acc.values()];
  out.derived = true;
  return out;
};
dash.calc('fweek', { inputs: ['funnel', 'funnel_week'], title: '퍼널 주 데이터', description: '주 파일(월~일). 없으면 일 파일을 주로 합침', fn: (day, wk) => rollup(day, wk, 'week') });
dash.calc('fmonth', { inputs: ['funnel', 'funnel_month'], title: '퍼널 월 데이터', description: '월 파일. 없으면 일 파일을 월로 합침', fn: (day, mo) => rollup(day, mo, 'month') });
dash.loader('targets', {
  description: '목표 파일을 읽습니다. “2026년 10월” 같은 월 표기를 YYYY-MM으로 맞추고 빈 목표는 0으로 둡니다. 같은 월·상품군 행이 여러 번 있으면 마지막 행만 씁니다.',
  fn: ({ answer }) => {
    const text = String(answer).replace(/^\uFEFF/, '');
    const out = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    const columns = out[0].map((c) => c.trim());
    const pad = (n) => String(n).padStart(2, '0');
    const month = (v) => {
      const s = String(v).trim();
      const m = s.match(/^(\d{4})\s*(?:[-./]|년)\s*(\d{1,2})/);
      if (m) return `${m[1]}-${pad(m[2])}`;
      if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 7);
      return s;
    };
    const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s원]/g, '')); return Number.isFinite(n) ? n : 0; };
    const tmiss = ['월', '상품군', '청약건수목표', '월P목표'].filter((k) => !columns.includes(k));
    if (tmiss.length) throw new Error(`targets.csv에 필요한 열이 없습니다: ${tmiss.join(', ')}.`);
    const rows = out.slice(1).filter((r) => (r[0] ?? '').trim()).map((r) => {
      const o = {};
      columns.forEach((k, i) => { o[k] = k === '청약건수목표' || k === '월P목표' ? num(r[i]) : (r[i] ?? '').trim(); });
      o.월 = month(o.월);
      return o;
    });
    const last = new Map(rows.map((o) => [o.월 + '|' + o.상품군, o]));
    return { columns, rows: rows.filter((o) => last.get(o.월 + '|' + o.상품군) === o) };
  },
});
dash.loader('activities', {
  description: 'CSV 텍스트를 행으로 읽습니다. 따옴표로 감싼 칸 안의 쉼표와 줄바꿈을 그대로 둡니다.',
  fn: ({ answer }) => {
    const text = String(answer).replace(/^\uFEFF/, '');
    const out = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); out.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    const columns = out[0].map((s) => { const k = s.trim(); return k === '이미지 경로' || k === '이미지경로' ? '이미지' : k; });
    const pad = (n) => String(n).padStart(2, '0');
    const day = (v) => {
      const t = String(v).trim();
      let m = t.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
      if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
      if (/^\d{5}$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 864e5).toISOString().slice(0, 10);
      return t;
    };
    const amiss = ['활동ID', '시작일', '제목'].filter((k) => !columns.includes(k));
    if (amiss.length) throw new Error(`activities.csv에 필요한 열이 없습니다: ${amiss.join(', ')}.`);
    const rows = out.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(columns.map((k, i) => [k, (r[i] ?? '').trim()])))
      .filter((o) => o.시작일 || o.제목).map((o) => ({ ...o, 시작일: day(o.시작일), 종료일: o.종료일 ? day(o.종료일) : '' }))
      .map((o) => {
        o.공통필드 = ['상품군', '상품', '채널', '세부채널'].filter((k) => o[k] === '공통');
        o.공통 = o.상품 === '공통'; // 상품이 ‘공통’인 활동만 어떤 필터에서도 표시
        for (const k of o.공통필드) o[k] = '';
        return o;
      });
    return { columns, rows };
  },
});

// 무료미니: 청약 건수·월P에는 넣고, 방문수·단계별 유저 수·전환율에서는 뺍니다(보장성 GSM과 같은 방식).
function isFreeMini(name) { return /^무료\s*미니(보험)?$/.test(String(name || '').trim()); }
// 전환율 계산에서 빼는 행의 종류: 'gsm'(보장성 GSM) | 'free'(무료미니) | null
function rateExKind(r) { return r.채널 === 'GSM' && r.상품군 === '보장성' ? 'gsm' : isFreeMini(r.상품) ? 'free' : null; }

dash.calc('period', {
  inputs: ['funnel'],
  title: '이번 달 기간',
  description: '데이터의 마지막 일자를 기준일로, 그 달 1일부터와 전월 같은 날짜 구간을 정합니다. 마지막 날의 랜딩이 직전 7일 중앙값의 20%에도 못 미치면 아직 덜 들어온 날로 보고 그 전날을 기준일로 씁니다.',
  fn: (funnel) => {
    const byDay = new Map();
    for (const r of funnel) byDay.set(r.일자, (byDay.get(r.일자) ?? 0) + r.랜딩유저수);
    const days = [...byDay.keys()].sort();
    const skipped = [];
    while (days.length > 8 && skipped.length < 3) {
      const last = days[days.length - 1];
      const prev = days.slice(-8, -1).map((d) => byDay.get(d)).sort((a, b) => a - b);
      if (byDay.get(last) >= prev[3] * 0.2) break;
      skipped.unshift(last); days.pop();
    }
    const end = days[days.length - 1];
    const y = +end.slice(0, 4), m = +end.slice(5, 7), day = +end.slice(8, 10);
    const pad = (n) => String(n).padStart(2, '0');
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const pDim = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return [{
      기준일: end, 기간시작: `${end.slice(0, 7)}-01`, 월키: `${end.slice(0, 7)}-01`, 전월키: `${py}-${pad(pm)}-01`, 전월말: `${py}-${pad(pm)}-${pad(pDim)}`,
      전월시작: `${py}-${pad(pm)}-01`, 전월종료: `${py}-${pad(pm)}-${pad(Math.min(day, pDim))}`,
      월: end.slice(0, 7), 경과일수: day, 월일수: new Date(Date.UTC(y, m, 0)).getUTCDate(),
      제외일: skipped, 제외안내: skipped.length ? `${skipped.map((d) => `${+d.slice(5, 7)}/${+d.slice(8)}`).join(', ')} 데이터는 랜딩 ${skipped.map((d) => d3.format(',')(byDay.get(d))).join(', ')}명뿐이라 덜 들어온 날로 보고 집계에서 뺐습니다` : '',
    }];
  },
});

dash.calc('kpi', {
  inputs: ['fmonth', 'targets', 'period'],
  title: '이번 달 KPI (상품군별)',
  description: '월 데이터 기준. 이번 달(기준일까지 누적) 실적, 증감(청약 건수·월P는 월말 예상 ÷ 전월 실적, 전환율·방문수는 기준일까지 누적 vs 전월 전체), 경과 일수로 환산한 월말 예상 목표 달성률. 보장성 GSM과 무료미니는 청약 건수·월P에는 넣고 방문수·전환율에서는 뺍니다.',
  fn: (funnel, targets, period) => {
    const p = period[0];
    const agg = {};
    for (const r of funnel) {
      const k = r.일자 === p.월키 ? 'c' : r.일자 === p.전월키 ? 'p' : null;
      if (!k) continue;
      const a = (agg[r.상품군 + k] ??= { L: 0, C: 0, N: 0, P: 0 });
      a.N += r.청약건수; a.P += r.월P;
      if (rateExKind(r)) continue; // 보장성 GSM·무료미니는 전환율·방문수에서 제외
      a.L += r.랜딩유저수; a.C += r.청약완료유저수;
    }
    const pace = p.월일수 / p.경과일수;
    return ['보장성', '미니'].map((g) => {
      const c = agg[g + 'c'] ?? { L: 0, C: 0, N: 0, P: 0 };
      const q = agg[g + 'p'] ?? { L: 0, C: 0, N: 0, P: 0 };
      const ts = targets.filter((x) => x.월 === p.월 && x.상품군 === g);
      const tN = ts.reduce((s, x) => s + x.청약건수목표, 0), tP = ts.reduce((s, x) => s + x.월P목표, 0);
      return {
        상품군: g,
        청약건수: c.N, 청약건수_월말예상: Math.round(c.N * pace), 청약건수_증감률: q.N ? (c.N * pace) / q.N - 1 : null, 청약건수_예상달성률: tN ? (c.N * pace) / tN : null,
        월P: Math.round(c.P), 월P_월말예상: Math.round(c.P * pace), 월P_증감률: q.P ? (c.P * pace) / q.P - 1 : null, 월P_예상달성률: tP ? (c.P * pace) / tP : null,
        랜딩기준전환율: c.L ? c.C / c.L : null, 랜딩기준전환율_증감: c.L && q.L ? c.C / c.L - q.C / q.L : null,
        랜딩유저수: c.L, 랜딩유저수_증감률: q.L ? c.L / q.L - 1 : null,
      };
    });
  },
});

dash.calc('pacing', {
  inputs: ['funnel', 'targets', 'period'],
  title: '월 누적 청약 건수와 목표 페이스',
  description: '이번 달 일자별 누적 청약 건수·월P와, 월 목표를 일수로 나눈 누적 목표',
  fn: (funnel, targets, period) => {
    const p = period[0];
    const daily = {}, dailyP = {};
    for (const r of funnel) {
      if (r.일자 < p.기간시작 || r.일자 > p.기준일) continue;
      const k = r.상품군 + '|' + r.일자;
      daily[k] = (daily[k] ?? 0) + r.청약건수;
      dailyP[k] = (dailyP[k] ?? 0) + r.월P;
    }
    const out = [];
    for (const g of ['보장성', '미니']) {
      const ts = targets.filter((x) => x.월 === p.월 && x.상품군 === g);
      const t = ts.length ? { 청약건수목표: ts.reduce((s, x) => s + x.청약건수목표, 0), 월P목표: ts.reduce((s, x) => s + x.월P목표, 0) } : null;
      let cum = 0, cumP = 0;
      for (let d = 1; d <= p.경과일수; d++) {
        const day = `${p.월}-${String(d).padStart(2, '0')}`;
        cum += daily[g + '|' + day] ?? 0;
        cumP += dailyP[g + '|' + day] ?? 0;
        out.push({ 키: `${g}|${day}`, 상품군: g, 일자: day, 누적청약건수: cum, 목표페이스: t ? Math.round((t.청약건수목표 * d) / p.월일수) : null, 월목표: t ? t.청약건수목표 : null, 누적월P: Math.round(cumP), 월P목표페이스: t && t.월P목표 ? Math.round((t.월P목표 * d) / p.월일수) : null, 월P목표: t && t.월P목표 ? Math.round(t.월P목표) : null });
      }
    }
    return out;
  },
});

dash.calc('mix', {
  inputs: ['fmonth', 'period'],
  title: '채널별 청약 건수 비중',
  description: '월 데이터 기준. 상품군(전체 포함)별로 채널이 차지하는 청약 건수 비중, 이번 달과 전월',
  fn: (funnel, period) => {
    const p = period[0];
    const n = {};
    const add = (k, v) => { n[k] = (n[k] ?? 0) + v; };
    for (const r of funnel) {
      const k = r.일자 === p.월키 ? 'c' : r.일자 === p.전월키 ? 'p' : null;
      if (!k) continue;
      for (const g of ['전체', r.상품군]) { add(`${g}|${r.채널}|${k}`, r.청약건수); add(`${g}||${k}`, r.청약건수); }
    }
    const out = [];
    const pref = ['앱', '디광', '오가닉', '제휴', 'GSM', '기타'];
    const found = [...new Set(funnel.map((r) => r.채널))];
    const chans = [...pref.filter((c) => found.includes(c)), ...found.filter((c) => !pref.includes(c)).sort()];
    for (const g of ['전체', '보장성', '미니']) {
      for (const ch of chans) {
        const c = n[`${g}|${ch}|c`] ?? 0, q = n[`${g}|${ch}|p`] ?? 0;
        const tc = n[`${g}||c`] ?? 0, tq = n[`${g}||p`] ?? 0;
        out.push({ 키: `${g}|${ch}`, 상품군: g, 채널: ch, 청약건수: c, 청약건수_전월: q, 비중: tc ? c / tc : null, 비중_전월: tq ? q / tq : null });
      }
    }
    return out;
  },
});

dash.calc('movers', {
  inputs: ['fmonth', 'period'],
  title: '전환율 변동 세그먼트',
  description: '월 데이터 기준. 상품 × 채널 중 이번 달과 전월 모두 랜딩 300명 이상이고 랜딩 기준 청약 전환율이 20% 이상 변한 세그먼트',
  fn: (funnel, period) => {
    const p = period[0];
    const a = {};
    const land = {};
    for (const r of funnel) land[r.상품] = { ...(land[r.상품] || {}), [r.상품군]: ((land[r.상품] || {})[r.상품군] || 0) + r.랜딩유저수 };
    const groupOf = (pr) => Object.entries(land[pr] || {}).sort((x, y) => y[1] - x[1])[0]?.[0];
    for (const r of funnel) {
      const k = r.일자 === p.월키 ? 'c' : r.일자 === p.전월키 ? 'p' : null;
      if (!k) continue;
      const s = (a[`${r.상품} · ${r.채널}`] ??= { 상품군: groupOf(r.상품), 상품: r.상품, 채널: r.채널, Lc: 0, Cc: 0, Lp: 0, Cp: 0 });
      s['L' + k] += r.랜딩유저수; s['C' + k] += r.청약완료유저수;
    }
    return Object.entries(a)
      .filter(([, s]) => s.Lc >= 300 && s.Lp >= 300 && s.Cp > 0)
      .map(([seg, s]) => ({ 세그먼트: seg, 상품군: s.상품군, 상품: s.상품, 채널: s.채널, 랜딩유저수: s.Lc, 랜딩기준전환율: s.Cc / s.Lc, 랜딩기준전환율_전월: s.Cp / s.Lp, 변화율: (s.Cc / s.Lc) / (s.Cp / s.Lp) - 1 }))
      .filter((s) => Math.abs(s.변화율) >= 0.2)
      .sort((x, y) => Math.abs(y.변화율) - Math.abs(x.변화율));
  },
});

const F = (window.FN = window.FN || {});
F.CONST = { MIN: 100, MOVER_L: 300, MOVER_CHG: 0.2 };
// 표시 순서. 데이터에 다른 상품군·채널이 있으면 뒤에 붙여 보여 줍니다.
F.GROUP_ORDER = ['보장성', '미니'];
F.CHANNEL_ORDER = ['앱', '디광', '오가닉', '제휴', 'GSM', '기타'];
F.ordered = (pref, found) => [...pref.filter((x) => found.includes(x)), ...found.filter((x) => !pref.includes(x)).sort((a, b) => a.localeCompare(b, 'ko'))];
Object.defineProperty(F, 'GROUPS', { get: () => (F.rowsOf() ? F.memo('groups', (rows) => F.ordered(F.GROUP_ORDER, [...new Set(rows.map((r) => r.상품군))])) : F.GROUP_ORDER) });
Object.defineProperty(F, 'CHANNELS', { get: () => (F.rowsOf() ? F.memo('channels', (rows) => F.ordered(F.CHANNEL_ORDER, [...new Set(rows.map((r) => r.채널))])) : F.CHANNEL_ORDER) });
F.fmt = {
  count: (v) => d3.format(',')(Math.round(v)),
  pct: (v) => (Math.abs(v) < 0.01 && v !== 0 ? d3.format('.2%')(v) : d3.format('.1%')(v)),
  pct0: (v) => d3.format('.0%')(v),
  chg: (v) => (v > 0 ? '+' : '') + d3.format('.1%')(v),
  pp: (v) => { const x = v * 100, a = Math.abs(x); return (x > 0 ? '+' : '') + (a === 0 ? '0.0' : a < 0.01 ? x.toFixed(3) : a < 1 ? x.toFixed(2) : x.toFixed(1)).replace('-', '−') + '%p'; },
  chun: (v) => d3.format(',')(Math.round(v)) + '천원',
  won: (v) => d3.format(',')(Math.round(v)) + '원',
  raw: (v) => String(v),
};
F.axisPct = (lo, hi, n = 5) => { const step = d3.tickStep(lo, hi, n) * 100; return d3.format(`.${Math.min(3, d3.precisionFixed(step))}%`); };
F.pad = (n) => String(n).padStart(2, '0');
F.shiftMonth = (s, k) => {
  let y = +s.slice(0, 4), m = +s.slice(5, 7) + k;
  const d = +s.slice(8, 10);
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${F.pad(m)}-${F.pad(Math.min(d, dim))}`;
};
F.period = () => { const g = dash.data('period'); return g.status === 'ok' ? g.data[0] : null; };
// 단위별 퍼널 행: day = 일 파일, week = 주 파일(월~일), month = 월 파일. 행의 일자는 그 기간의 시작일입니다.
F.rowsOf = (unit = 'day') => { const g = dash.data({ day: 'funnel', week: 'fweek', month: 'fmonth' }[unit] || 'funnel'); return g.status === 'ok' ? g.data : null; };
F.ready = () => !!(F.rowsOf() && F.rowsOf('week') && F.rowsOf('month') && F.period());
F.UNITS = { day: '일', week: '주', month: '월' };
F.addDays = (d, k) => F.iso(new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5));
F.keyOf = (unit, d) => {
  if (unit === 'month') return d.slice(0, 8) + '01';
  if (unit === 'week') { const wd = (new Date(Date.parse(d + 'T00:00:00Z')).getUTCDay() + 6) % 7; return F.addDays(d, -wd); }
  return d;
};
F.prevKey = (unit, k) => (unit === 'month' ? F.shiftMonth(k, -1) : F.addDays(k, unit === 'week' ? -7 : -1));
F.endOf = (unit, k) => (unit === 'month' ? F.iso(new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0))) : unit === 'week' ? F.addDays(k, 6) : k);
F.md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
F.periodLabel = (unit, k, cap) => {
  const e = F.endOf(unit, k), open = cap && e > cap, to = open ? cap : e;
  if (unit === 'month') return `${k.slice(0, 4)}년 ${+k.slice(5, 7)}월${open ? ` (${F.md(to)}까지)` : ''}`;
  if (unit === 'week') return `${F.md(k)}~${F.md(e)}${open ? ` (${F.md(to)}까지)` : ''}`;
  return `${k.slice(0, 4)}.${F.md(k).replace('/', '.')} (${'일월화수목금토'[new Date(Date.parse(k + 'T00:00:00Z')).getUTCDay()]})`;
};
// 그 단위 파일에 있는 가장 최근 기간(기준일 이후는 제외). 주 파일이 완료된 주까지만 있으면 진행 중인 주는 쓰지 않습니다.
F.lastKey = (unit) => F.memo(`lastKey|${unit}`, () => {
  const cap = F.period().기준일, want = F.keyOf(unit, cap);
  let mx = '';
  for (const r of F.rowsOf(unit) || []) if (r.일자 <= want && r.일자 > mx) mx = r.일자;
  return mx || want;
});
F.cmpWord = (unit) => ({ day: '전일', week: '전주', month: '전월' }[unit] || '직전 기간');
// 보는 기간: 시작일~종료일(start, end). 기본은 이번 달 1일~기준일.
// 구간이 하루, 월~일 한 주, 달력 월(이번 달은 1일~기준일)과 정확히 맞으면 그 단위 파일(고유 유저)을 쓰고,
// 아니면 일 파일을 더합니다(unit 'range': 유저수는 날짜별 합이라 중복 포함).
// 비교: 일·주·월은 바로 앞 기간 전체(전일·전주·전월), 임의 구간은 바로 앞의 같은 길이 구간.
F.keySet = (unit) => F.memo(`keys|${unit}`, () => new Set((F.rowsOf(unit) || []).map((r) => r.일자)));
F.days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
F.state = () => {
  const p = dash.params(), per = F.period();
  const cap = per ? per.기준일 : '';
  const okD = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  let start = okD(p.start) ? p.start : '', end = okD(p.end) ? p.end : '';
  if (!start && !end && cap && F.rowsOf('month')) { start = F.lastKey('month'); const me = F.endOf('month', start); end = me > cap ? cap : me; }
  if (!start) start = end || cap;
  if (!end) end = cap || start;
  if (cap && end > cap) end = cap;
  if (start > end) [start, end] = [end, start];
  let unit = 'range', key = '';
  if (start && F.rowsOf('week') && F.rowsOf('month')) {
    const mEnd = F.endOf('month', start);
    if (start === end && F.keySet('day').has(start)) { unit = 'day'; key = start; }
    else if (start.slice(8) === '01' && start.slice(0, 7) === end.slice(0, 7) && (end === mEnd || end === cap) && F.keySet('month').has(start)) { unit = 'month'; key = start; }
    else if (F.keyOf('week', start) === start && end === F.addDays(start, 6) && F.keySet('week').has(start)) { unit = 'week'; key = start; }
  }
  let pkey = '', ps = '', pe = '';
  if (unit === 'range') { const n = F.days(start, end) + 1; pe = F.addDays(start, -1); ps = F.addDays(pe, -(n - 1)); }
  else { pkey = F.prevKey(unit, key); ps = pkey; pe = F.endOf(unit, pkey); }
  return {
    unit, key, start, end, pkey, ps, pe,
    group: F.list(p.group), product: F.list(p.product), channel: F.list(p.channel), subch: F.list(p.subch),
  };
};
// 필터 값은 여러 개를 고를 수 있습니다. 같은 항목 안에서는 하나라도 맞으면(또는), 항목끼리는 모두 맞아야(그리고) 합니다.
// 파라미터에는 JSON 배열로 저장하고, 예전처럼 값 하나만 넘겨도 받습니다.
F.list = (v) => { if (v == null || v === '') return []; if (Array.isArray(v)) return v; const t = String(v); if (t.startsWith('[')) { try { const a = JSON.parse(t); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; } } return [t]; };
F.enc = (a) => (a && a.length ? JSON.stringify(a) : null);
F.match = (r, st) => (!st.group.length || st.group.includes(r.상품군)) && (!st.product.length || st.product.includes(r.상품)) && (!st.channel.length || st.channel.includes(r.채널)) && (!st.subch.length || st.subch.includes(r.세부채널));
F.memo = (key, make) => {
  const rows = F.rowsOf();
  if (F._ref !== rows) { F._ref = rows; F._c = new Map(); }
  if (!F._c.has(key)) F._c.set(key, make(rows));
  return F._c.get(key);
};
F.short = (k) => String(k).split('|').pop() || '(미지정)';
F.zero = () => ({ L: 0, S: 0, A: 0, C: 0, N: 0, P: 0 });
// 보장성 GSM(상담 연계 채널)과 무료미니는 청약 건수·월P에는 넣고, 유저 단계 수와 전환율에서는 뺍니다.
// keep = { gsm, free }: 그 대상만 보는 경우(GSM 채널·무료미니 상품 필터)나 자기 행(채널별 GSM 행·상품별 무료미니 행)에서는 유저도 셉니다.
F.gsmEx = (r) => rateExKind(r) === 'gsm';
F.isFree = isFreeMini;
F.keepOf = (st, dim = '') => {
  // GSM·무료미니만 골랐을 때는 그 대상의 유저도 셉니다. 다른 값과 섞어 고르면 평소처럼 뺍니다.
  const k = { gsm: st.channel.length > 0 && st.channel.every((c) => c === 'GSM'), free: st.product.length > 0 && st.product.every(isFreeMini) };
  if (['채널', '채널세부', '채널중'].includes(dim)) k.gsm = true;
  if (dim === '상품') k.free = true;
  return k;
};
F.keepGsm = (st) => F.keepOf(st);
F.add = (a, r, keep) => { const ex = rateExKind(r); if (ex && !(keep && keep[ex])) { a.N += r.청약건수; a.P += r.월P; return a; } a.L += r.랜딩유저수; a.S += r.설계진입유저수; a.A += r.청약진입유저수; a.C += r.청약완료유저수; a.N += r.청약건수; a.P += r.월P; return a; };
F.rate = (n, d) => (d > 0 ? n / d : null);
F.rates = (a) => ({ r1: F.rate(a.S, a.L), r2: F.rate(a.A, a.S), r3: F.rate(a.C, a.A), rL: F.rate(a.C, a.L) });
F.cut = (st, dim) => F.memo(`cut|${dim}|${JSON.stringify(st)}`, () => {
  const range = st.unit === 'range';
  const rows = F.rowsOf(range ? 'day' : st.unit) || [];
  const out = { cur: new Map(), prev: new Map(), tc: F.zero(), tp: F.zero(), ps: st.ps, pe: st.pe };
  const keepT = F.keepOf(st), keepD = F.keepOf(st, dim);
  for (const r of rows) {
    const d = r.일자;
    const k = range ? (d >= st.start && d <= st.end ? 'cur' : d >= st.ps && d <= st.pe ? 'prev' : null) : d === st.key ? 'cur' : d === st.pkey ? 'prev' : null;
    if (!k || !F.match(r, st)) continue;
    F.add(k === 'cur' ? out.tc : out.tp, r, keepT);
    if (dim) {
      const m = out[k];
      if (!m.has(r[dim])) m.set(r[dim], F.zero());
      F.add(m.get(r[dim]), r, keepD);
    }
  }
  return out;
});
F.parents = () => F.memo('parents', (rows) => {
  const 상품 = new Map(), 세부채널 = new Map(), 채널세부 = new Map(), 채널중 = new Map(), 세부중분류 = new Map(), 채널별세부 = new Map();
  const land = new Map(), subCh = new Map();
  for (const r of rows) {
    const k = r.상품 + '\u0000' + r.상품군;
    land.set(k, (land.get(k) ?? 0) + r.랜딩유저수 + 1e-6);
    채널세부.set(r.채널세부, r.채널); 세부중분류.set(r.채널세부, r.채널중);
    if (r.채널중) 채널중.set(r.채널중, r.채널);
    if (!채널별세부.has(r.채널)) 채널별세부.set(r.채널, new Set());
    채널별세부.get(r.채널).add(r.세부채널);
    if (!subCh.has(r.세부채널)) subCh.set(r.세부채널, new Set());
    subCh.get(r.세부채널).add(r.채널);
  }
  // 세부채널 이름 → 채널은 한 채널에만 있는 이름일 때만 정합니다(기타·메인팝업 등은 여러 채널에 있음).
  for (const [n, set] of subCh) 세부채널.set(n, set.size === 1 ? [...set][0] : null);
  // 같은 상품명이 두 상품군에 있으면 랜딩 유저가 더 많은 상품군으로 분류합니다.
  const best = new Map();
  for (const [k, v] of land) { const [p, g] = k.split('\u0000'); if (!best.has(p) || v > best.get(p).v) best.set(p, { g, v }); }
  for (const [p, b] of best) 상품.set(p, b.g);
  return { 상품, 세부채널, 채널세부, 채널중, 세부중분류, 채널별세부 };
});
// 주별 막대: 주 데이터의 최근 12주(월~일). 이번 주는 기준일까지.
F.weekly = (st) => F.trend(st, 'week');
// 추이: 일 = 일 데이터 84일, 주 = 주 데이터 12주(월~일), 월 = 월 데이터 12개월.
// 선택한 기간이 항상 들어가도록, 기간의 끝이 든 구간을 오른쪽 끝으로 잡고 기간이 더 길면 시작일까지 늘립니다.
F.trend = (st, unit) => F.memo(`tr|${unit}|${JSON.stringify({ ...st, unit: '', key: '', pkey: '', ps: '', pe: '' })}`, (dayRows) => {
  const endS = F.period().기준일;
  const first = F.memo('firstDay', (rows) => rows.reduce((m, r) => (r.일자 < m ? r.일자 : m), '9999'));
  const n = unit === 'day' ? 84 : 12, maxN = unit === 'day' ? 400 : unit === 'week' ? 60 : 36;
  const latest = unit === 'day' ? endS : F.lastKey(unit);
  const selEnd = st.end ? F.keyOf(unit, st.end) : latest;
  const last = selEnd < latest ? selEnd : latest;
  const need = st.start ? F.keyOf(unit, st.start < first ? first : st.start) : last;
  let keys = [last];
  while ((keys.length < n || keys[0] > need) && keys.length < maxN) keys.unshift(F.prevKey(unit, keys[0]));
  // 데이터가 시작되기 전 구간은 빼고, 그래서 칸이 모자라면 선택 기간 뒤쪽(최신 쪽)으로 채웁니다.
  keys = keys.filter((k) => F.endOf(unit, k) >= first);
  const nextKey = (k) => (unit === 'month' ? F.shiftMonth(k, 1) : F.addDays(k, unit === 'week' ? 7 : 1));
  while (keys.length < n && keys.length && nextKey(keys[keys.length - 1]) <= latest) keys.push(nextKey(keys[keys.length - 1]));
  const idx = new Map(keys.map((k, j) => [k, j]));
  const acc = keys.map(() => F.zero());
  for (const r of F.rowsOf(unit) || []) {
    const j = idx.get(r.일자);
    if (j == null || !F.match(r, st)) continue;
    F.add(acc[j], r, F.keepGsm(st));
  }
  const out = keys.map((k, j) => {
    const e = F.endOf(unit, k), open = e > endS;
    const to = open ? endS : e;
    return { from: k, to, open: unit !== 'day' && open, insel: !!st.start && to >= st.start && k <= st.end, d: new Date(Date.parse(k + 'T00:00:00Z')), part: k < first, ...F.rates(acc[j]), N: acc[j].N, P: acc[j].P, L: acc[j].L, S: acc[j].S, A: acc[j].A, C: acc[j].C };
  });
  // 데이터가 시작되기 전 구간은 뺍니다.
  const k0 = out.findIndex((b) => b.to >= first);
  return k0 > 0 ? out.slice(k0) : out;
});
F.tip = (el) => {
  let t = el.querySelector(':scope > .fn-tip');
  if (!t) { t = document.createElement('div'); t.className = 'fn-tip'; t.hidden = true; el.appendChild(t); }
  return t;
};
F.place = (el, tip, x, y) => {
  const w = el.clientWidth;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  tip.style.left = Math.max(0, Math.min(w - tw, x + 12)) + 'px';
  tip.style.top = Math.max(0, y - 10) + 'px';
};
F.tipLines = (tip, head, lines) => {
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'fn-tip-h'; h.textContent = head; tip.appendChild(h);
  for (const l of lines) { const d = document.createElement('div'); d.textContent = l; tip.appendChild(d); }
};
F.iso = d3.utcFormat('%Y-%m-%d');
F.ATYPES = ['메시지', 'UI', '내부광고채널1', '내부광고채널2', '내부광고채널3', '내부광고채널4', '기타'];
// 활동유형 묶음: '안내장: T309'처럼 콜론 앞이 같으면 한 유형으로 보고 같은 색을 씁니다.
F.atCat = (t) => String(t || '').split(/[:：]/)[0].trim();
F.atCats = () => { const rows = F.actRows() || []; const found = [...new Set(rows.map((a) => F.atCat(a.활동유형)).filter(Boolean))]; return F.ATYPES.filter((x) => found.includes(x)).concat(found.filter((x) => !F.ATYPES.includes(x))); };
F.APAL = ['#2F6FD8', '#F2994A', '#8E5BD8', '#E0567A', '#1FA3B8', '#B8860B', '#8C564B', '#C0392B', '#5D7A99', '#B03AA8', '#7A8B1F', '#1F3A93'];
F.typeColor = (t) => {
  const i = F.atCats().indexOf(F.atCat(t));
  return i < 0 ? 'var(--cds-chart-muted)' : F.APAL[i % F.APAL.length];
};
F.actRows = () => { const g = dash.data('activities'); return g.status === 'ok' ? g.data : null; };
F.sameName = (x, y) => x === y || x.replace(/\s*보험$/, '') === y || y.replace(/\s*보험$/, '') === x;
F.actScope = (a, st) => a.공통 || [['상품군', 'group'], ['상품', 'product'], ['채널', 'channel'], ['세부채널', 'subch']].every(([col, key]) => !st[key].length || !a[col] || st[key].some((v) => F.sameName(a[col], v)));
F.acts = (st) => {
  const rows = F.actRows() || [];
  const t = dash.params().atype || '';
  return rows.filter((a) => (!t || F.atCat(a.활동유형) === t) && F.actScope(a, st));
};
F.overlap = (a, from, to) => a.시작일 <= to && (a.종료일 || a.시작일) >= from;
F.sel = () => {
  const s = dash.params().asel || '', st = F.state();
  if (s.startsWith('d:')) return { from: s.slice(2), to: s.slice(2), label: s.slice(2), kind: 'd' };
  if (s.startsWith('w:')) { const [from, to] = s.slice(2).split('~'); return { from, to, label: `${from} ~ ${to}`, kind: 'w' }; }
  if (s.startsWith('a:')) return { id: s.slice(2), label: s.slice(2), kind: 'a' };
  return { from: st.start, to: st.end, label: `${st.start} ~ ${st.end}`, kind: '' };
};
// 데이터 폴더 주소(dashboard-config.js의 DASH_DATA_BASE)
F.DATA = () => window.DASH_DATA || window.DASH_DATA_BASE || 'data/';
F.dataUrl = (name) => { const d = F.DATA(); return (/^(\/|https?:)/.test(d) ? '' : (window.DASH_BASE || '')) + d + name; };
// 화면 안내 문구의 경로 표시(<code data-dpath="activities.csv">)
document.querySelectorAll('[data-dpath]').forEach((el) => { el.textContent = F.DATA() + el.dataset.dpath; });
F.imgSrc = (v) => {
  const s = String(v || '').trim();
  if (/^[\w.()\- 가-힣]+\.(png|jpe?g|gif|webp)$/i.test(s)) return F.dataUrl('images/' + encodeURIComponent(s));
  if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp)(\?\S*)?$/i.test(s)) return s;
  return s.startsWith('data:image/') ? s : '';
};
// 이미지 레이어 팝업: 페이지 안에서 크게 보여 주고 Esc·배경 클릭·닫기 버튼으로 닫습니다.
F.lightbox = (src, caption) => {
  let box = document.getElementById('fn-lightbox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'fn-lightbox'; box.className = 'fn-lb'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '활동 이미지');
    box.innerHTML = '<div class="fn-lb-panel"><div class="fn-lb-head"><span class="fn-lb-cap"></span><button type="button" class="fn-lb-close" aria-label="닫기">✕</button></div><div class="fn-lb-body"><img class="fn-lb-img" alt=""><p class="fn-lb-err" hidden>이미지를 불러오지 못했습니다. 주소가 맞는지, 이 화면에서 그 주소에 접근할 수 있는지 확인해 주세요.<br><a class="fn-lb-link" target="_blank" rel="noopener noreferrer">새 창에서 열기 ↗</a></p></div></div>';
    document.body.appendChild(box);
    const close = () => { box.hidden = true; document.documentElement.style.overflow = ''; F._lbFrom?.focus?.(); };
    box.querySelector('.fn-lb-close').addEventListener('click', close);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.addEventListener('keydown', (e) => { if (!box.hidden && e.key === 'Escape') close(); });
    const im = box.querySelector('.fn-lb-img');
    im.addEventListener('error', () => { im.hidden = true; box.querySelector('.fn-lb-err').hidden = false; });
    im.addEventListener('load', () => { im.hidden = false; box.querySelector('.fn-lb-err').hidden = true; });
  }
  F._lbFrom = document.activeElement;
  const im = box.querySelector('.fn-lb-img');
  box.querySelector('.fn-lb-cap').textContent = caption || '';
  box.querySelector('.fn-lb-link').href = src;
  box.querySelector('.fn-lb-err').hidden = true;
  im.hidden = false; im.alt = caption || '활동 이미지'; im.src = src;
  box.hidden = false;
  document.documentElement.style.overflow = 'hidden';
  box.querySelector('.fn-lb-close').focus();
};
F.fitTicks = (axisG, W) => axisG.selectAll('.tick').each(function () {
  const m = /translate\(([-\d.]+)/.exec(this.getAttribute('transform') || '');
  const t = this.querySelector('text');
  if (!m || !t) return;
  const x = +m[1], w = t.getComputedTextLength();
  if (x + w / 2 > W - 2) t.setAttribute('text-anchor', 'end');
  else if (x - w / 2 < 0) t.setAttribute('text-anchor', 'start');
});
F.TABS = ['summary', 'funnel', 'segment', 'defs', 'barun', 'rfeed', 'actin'];
F.showTab = (id) => {
  if (!F.TABS.includes(id)) id = 'summary';
  document.querySelectorAll('.fn-page').forEach((s) => { s.hidden = s.id !== id; });
  document.querySelectorAll('.fn-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
  document.querySelectorAll('.fn-filters').forEach((f) => { f.hidden = !(id === 'funnel' || id === 'segment'); });
  dash.setLink(id);
};
F.go = (id, params) => { dash.setParams(params); F.showTab(id); window.scrollTo?.(0, 0); };

document.querySelectorAll('.fn-tab').forEach((b) => b.addEventListener('click', () => F.showTab(b.dataset.tab)));
document.querySelectorAll('.fn-seg').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => dash.setParams({ [seg.dataset.param]: b.dataset.value }))));
document.querySelectorAll('.fn-reset').forEach((b) => b.addEventListener('click', () => dash.setParams({ start: null, end: null, group: null, product: null, channel: null, subch: null, asel: null, atype: null, cmp: null, hide: null })));
document.querySelectorAll('.fn-act-clear').forEach((b) => b.addEventListener('click', () => dash.setParams({ asel: null })));
dash.onData(() => {
  const p = dash.params();
  document.querySelectorAll('.fn-seg').forEach((seg) => {
    const v = p[seg.dataset.param] || seg.dataset.default;
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
  });
  document.querySelectorAll('.fn-act-clear').forEach((b) => { b.hidden = !p.asel; });
});
F.showTab(location.hash.slice(1));
window.addEventListener('hashchange', () => F.showTab(location.hash.slice(1)));
})();

(() => {
const F = window.FN;
dash.draw('kv', (el) => {
  const g = dash.data(el.getAttribute('data-source'));
  el.classList.remove('fn-up', 'fn-down');
  if (g.status !== 'ok') { el.textContent = '—'; return; }
  let row;
  if (el.dataset.row != null) row = g.data[+el.dataset.row];
  else {
    const w = [...new URLSearchParams(el.dataset.where || '')];
    row = g.data.find((r) => w.every(([k, v]) => String(r[k]) === v));
  }
  const v = row ? row[el.dataset.field] : null;
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) { el.textContent = '—'; return; }
  el.textContent = F.fmt[el.dataset.fmt || 'raw'](v);
  if (el.dataset.tone) { if (v > 0) el.classList.add('fn-up'); else if (v < 0) el.classList.add('fn-down'); }
  if (el.closest('.fn-kpis4')) F.fitKpis4();
});
// 보장성 4칸: 가장 긴 값이 한 줄에 들어가는 크기로 네 칸 숫자를 똑같이 맞춥니다(22px → 최소 14px).
F.fitKpis4 = () => {
  if (F._fit4) return;
  F._fit4 = requestAnimationFrame(() => {
    F._fit4 = 0;
    document.querySelectorAll('.fn-kpis4').forEach((g) => {
      const vs = [...g.querySelectorAll(':scope > .fn-kpi > .fn-kv')];
      vs.forEach((v) => { v.style.fontSize = ''; });
      const base = parseFloat(getComputedStyle(vs[0] || g).fontSize) || 22;
      const ratio = Math.min(1, ...vs.map((v) => (v.scrollWidth > 0 ? v.clientWidth / v.scrollWidth : 1)));
      if (ratio < 1) { const fs = Math.max(14, Math.floor(base * ratio * 0.98)); vs.forEach((v) => { v.style.fontSize = fs + 'px'; }); }
    });
  });
};

dash.draw('asof-note', (el) => {
  const p = F.period();
  const miss = [['week', '주'], ['month', '월']].filter(([u]) => F.rowsOf(u)?.derived).map(([, t]) => t);
  const msgs = [];
  if (p && p.제외안내) msgs.push(p.제외안내);
  if (miss.length) msgs.push(`${miss.join('·')} 파일이 없어 일 데이터를 합쳐 표시합니다(유저수는 날짜별 합이라 중복 포함)`);
  el.textContent = msgs.join(' · ');
});

dash.draw('const', (el) => {
  const v = F.CONST[el.dataset.key];
  el.textContent = v == null ? '—' : v < 1 ? d3.format('.0%')(v) : d3.format(',')(v);
});

dash.draw('pace', (el) => {
  const g = dash.data('pacing');
  el.replaceChildren();
  if (g.status !== 'ok') { el.textContent = '—'; return; }
  const per = F.period();
  const rows = g.data.filter((r) => r.상품군 === el.dataset.group);
  if (!rows.length || !per) { el.textContent = '—'; return; }
  const isP = el.dataset.metric === 'P';
  const fA = isP ? '누적월P' : '누적청약건수', fT = isP ? '월P목표페이스' : '목표페이스', fG = isP ? '월P목표' : '월목표', unit = isP ? '원' : '건';
  const goal = rows[0][fG];
  const dim = per.월일수;
  const fmtV = (v) => (isP ? d3.format('.1f')(v / 1e8) + '억' : d3.format(',')(Math.round(v)));
  const lastRow = rows[rows.length - 1], lastDay = +lastRow.일자.slice(8, 10);
  // 월말 예상: 지금까지의 하루 평균 속도로 남은 날을 이어 그립니다(월말 예상 달성률과 같은 계산).
  const proj = lastDay < dim && lastDay > 0 ? (lastRow[fA] / lastDay) * dim : null;
  const W = Math.max(280, el.clientWidth), H = +(el.dataset.h || 220), m = { t: 14, r: 70, b: 24, l: 8 };
  {
    const probe = d3.select(el).append('svg').attr('width', 0).attr('height', 0).style('position', 'absolute');
    const lab = goal ? '목표 ' + (isP ? d3.format('.1f')(goal / 1e8) + '억' : d3.format(',')(goal)) : '';
    const lastLab = isP ? d3.format('.1f')(rows[rows.length - 1][fA] / 1e8) + '억' : d3.format(',')(rows[rows.length - 1][fA]);
    const w1 = lab ? probe.append('text').text(lab).node().getComputedTextLength() : 0;
    const w2 = probe.append('text').attr('class', 'fn-strong').text(lastLab).node().getComputedTextLength();
    const w3 = proj != null ? probe.append('text').attr('class', 'fn-strong').text('예상 ' + fmtV(proj)).node().getComputedTextLength() : 0;
    probe.remove();
    m.r = Math.max(w1 + 12, w3 + 12, proj == null ? w2 + 14 : 0, 40);
  }
  const last = rows[rows.length - 1];
  const yMax = Math.max(goal ?? 0, last[fA], proj ?? 0) * 1.08;
  const y = d3.scaleLinear([0, yMax], [H - m.b, m.t]).nice();
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const yAxis = svg.append('g').call(d3.axisLeft(y).ticks(4).tickFormat(isP ? (v) => (v === 0 ? '0' : d3.format('~')(v / 1e8) + '억') : d3.format('~s')).tickSize(0)).attr('font-size', null).attr('font-family', null);
  yAxis.select('.domain').remove();
  let lw = 0;
  yAxis.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12;
  yAxis.attr('transform', `translate(${m.l - 6},0)`);
  const x = d3.scaleLinear([1, dim], [m.l, W - m.r]);
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).attr('stroke', 'var(--cds-chart-grid)');
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([1, 8, 15, 22, dim]).tickFormat((d) => d + '일').tickSizeOuter(0)).attr('font-size', null).attr('font-family', null).call((g) => F.fitTicks(g, W));
  // 오른쪽 끝 라벨(목표·예상)이 겹치지 않게 최소 16px 띄웁니다.
  let yGoalLab = goal ? y(goal) + 4 : null, yProjLab = proj != null ? y(proj) + 4 : null;
  if (yGoalLab != null && yProjLab != null && Math.abs(yGoalLab - yProjLab) < 16) {
    const mid = (yGoalLab + yProjLab) / 2, up = yProjLab <= yGoalLab;
    yProjLab = mid + (up ? -8 : 8); yGoalLab = mid + (up ? 8 : -8);
  }
  if (goal) {
    svg.append('line').attr('x1', x(1)).attr('y1', y(goal / dim)).attr('x2', x(dim)).attr('y2', y(goal)).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-width', 1.5).attr('stroke-dasharray', '4 4');
    svg.append('text').attr('x', x(dim) + 6).attr('y', yGoalLab).text('목표 ' + (isP ? d3.format('.1f')(goal / 1e8) + '억' : d3.format(',')(goal)));
  }
  const pts = rows.map((r) => [x(+r.일자.slice(8, 10)), y(r[fA])]);
  svg.append('path').attr('d', d3.line()(pts)).attr('fill', 'none').attr('stroke', dash.colors[0]).attr('stroke-width', 2).attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
  const lp = pts[pts.length - 1];
  if (proj != null) {
    svg.append('line').attr('x1', lp[0]).attr('y1', lp[1]).attr('x2', x(dim)).attr('y2', y(proj)).attr('stroke', dash.colors[0]).attr('stroke-width', 2).attr('stroke-dasharray', '5 4').attr('stroke-linecap', 'round');
    svg.append('circle').attr('cx', x(dim)).attr('cy', y(proj)).attr('r', 3.5).attr('fill', 'var(--color-panel)').attr('stroke', dash.colors[0]).attr('stroke-width', 1.5);
    svg.append('text').attr('class', 'fn-strong').attr('x', x(dim) + 6).attr('y', yProjLab).attr('fill', dash.colors[0]).text('예상 ' + fmtV(proj));
  }
  svg.append('circle').attr('cx', lp[0]).attr('cy', lp[1]).attr('r', 3.5).attr('fill', dash.colors[0]);
  svg.append('text').attr('class', 'fn-strong').attr('x', proj != null ? lp[0] - 6 : lp[0] + 8).attr('y', proj != null ? lp[1] - 9 : lp[1] + 4).attr('text-anchor', proj != null ? 'end' : null).text(isP ? d3.format('.1f')(last[fA] / 1e8) + '억' : d3.format(',')(last[fA]));
  const dot = svg.append('circle').attr('r', 4).attr('fill', dash.colors[0]).attr('visibility', 'hidden');
  const tip = F.tip(el);
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev) => {
      const [mx] = d3.pointer(ev);
      const d = Math.max(1, Math.min(proj != null ? dim : rows.length, Math.round(x.invert(mx))));
      const pace = goal ? (goal / dim) * d : null;
      let v, head, lines;
      if (d <= rows.length) {
        const r = rows[d - 1]; v = r[fA]; head = r.일자;
        lines = ['누적 ' + d3.format(',')(v) + unit, '목표 페이스 ' + (r[fT] == null ? '—' : d3.format(',')(r[fT]) + unit)];
      } else {
        v = (lastRow[fA] / lastDay) * d; head = per.월 + '-' + String(d).padStart(2, '0') + ' (예상)';
        lines = ['예상 누적 ' + d3.format(',')(Math.round(v)) + unit, '목표 페이스 ' + (pace == null ? '—' : d3.format(',')(Math.round(pace)) + unit)];
      }
      dot.attr('cx', x(d)).attr('cy', y(v)).attr('visibility', 'visible');
      F.tipLines(tip, head, lines);
      const box = el.getBoundingClientRect(), sv = svg.node().getBoundingClientRect();
      F.place(el, tip, (x(d) / W) * sv.width + sv.left - box.left, (y(v) / H) * sv.height + sv.top - box.top);
    })
    .on('pointerleave', () => { tip.hidden = true; dot.attr('visibility', 'hidden'); });
});

dash.draw('mix', (el) => {
  const g = dash.data('mix');
  el.replaceChildren();
  if (g.status !== 'ok') { el.textContent = '—'; return; }
  const sg = dash.params().sgroup || '전체';
  const rows = F.CHANNELS.map((ch) => g.data.find((r) => r.상품군 === sg && r.채널 === ch)).filter(Boolean);
  const W = Math.max(280, el.clientWidth), rh = 44, H = rows.length * rh;
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const probe = svg.append('g');
  let lw = 0, vw = 0;
  rows.forEach((r) => {
    const t = probe.append('text').text(r.채널); lw = Math.max(lw, t.node().getComputedTextLength());
    const v = probe.append('text').text(`${F.fmt.pct(r.비중 ?? 0)}  ${r.비중 != null && r.비중_전월 != null ? F.fmt.pp(r.비중 - r.비중_전월) : ''}`); vw = Math.max(vw, v.node().getComputedTextLength());
  });
  probe.remove();
  const x0 = lw + 12, x1 = W - vw - 12;
  const max = d3.max(rows, (r) => Math.max(r.비중 ?? 0, r.비중_전월 ?? 0)) || 1;
  const x = d3.scaleLinear([0, max], [x0, x1]);
  const tip = F.tip(el);
  const gs = svg.selectAll('g.row').data(rows).join('g').attr('class', 'row').attr('transform', (_, i) => `translate(0,${i * rh})`).style('cursor', 'pointer')
    .on('click', (_, r) => F.go('funnel', { start: null, end: null, channel: r.채널, subch: null, group: sg === '전체' ? null : sg, product: null }))
    .on('pointermove', (ev, r) => {
      F.tipLines(tip, r.채널, ['이번 달 ' + d3.format(',')(r.청약건수) + '건 · ' + F.fmt.pct(r.비중 ?? 0), '전월 ' + d3.format(',')(r.청약건수_전월) + '건 · ' + F.fmt.pct(r.비중_전월 ?? 0)]);
      const [px, py] = d3.pointer(ev, el); F.place(el, tip, px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; });
  gs.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', rh).attr('fill', 'transparent');
  gs.append('text').attr('class', 'fn-strong').attr('x', 0).attr('y', 20).text((r) => r.채널);
  gs.append('rect').attr('x', x0).attr('y', 8).attr('height', 16).attr('rx', 3).attr('width', (r) => Math.max(1, x(r.비중 ?? 0) - x0)).attr('fill', dash.colors[0]);
  gs.append('rect').attr('x', x0).attr('y', 28).attr('height', 8).attr('rx', 3).attr('width', (r) => Math.max(1, x(r.비중_전월 ?? 0) - x0)).attr('fill', 'var(--cds-chart-muted)');
  const lab = gs.append('text').attr('x', x1 + 8).attr('y', 20);
  lab.append('tspan').attr('class', 'fn-strong').text((r) => F.fmt.pct(r.비중 ?? 0));
  lab.append('tspan').attr('dx', 6).style('fill', (r) => (r.비중 - r.비중_전월 > 0 ? 'var(--color-ok)' : r.비중 - r.비중_전월 < 0 ? 'var(--color-bad)' : 'var(--color-fg-muted)')).text((r) => (r.비중 != null && r.비중_전월 != null ? F.fmt.pp(r.비중 - r.비중_전월) : ''));
});

dash.draw('movers-body', (tb) => {
  const g = dash.data('movers');
  tb.replaceChildren();
  if (g.status !== 'ok') return;
  const sg = dash.params().sgroup || '전체';
  const rows = g.data.filter((r) => sg === '전체' || r.상품군 === sg).slice(0, 5);
  for (const r of rows) {
    const tr = tb.insertRow();
    tr.dataset.key = r.세그먼트;
    tr.className = 'fn-click';
    tr.tabIndex = 0;
    tr.title = '퍼널 진단에서 보기';
    const open = () => {
      const group = F.parents().상품.get(r.상품) || r.상품군;
      F.go('funnel', { start: null, end: null, group, product: r.상품, channel: r.채널, subch: null, asel: null });
    };
    tr.onclick = open;
    tr.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    [r.세그먼트, F.fmt.count(r.랜딩유저수), F.fmt.pct(r.랜딩기준전환율), F.fmt.pct(r.랜딩기준전환율_전월), F.fmt.chg(r.변화율)].forEach((t, i) => {
      const td = tr.insertCell(); td.textContent = t;
      if (i === 4) td.className = r.변화율 > 0 ? 'fn-up' : 'fn-down';
    });
  }
});
dash.draw('movers-empty', () => {
  const g = dash.data('movers');
  const sg = dash.params().sgroup || '전체';
  const n = g.status === 'ok' ? g.data.filter((r) => sg === '전체' || r.상품군 === sg).length : 1;
  document.querySelectorAll('.fn-movers-none').forEach((p) => { p.hidden = n > 0; });
});
})();

(() => {
const F = window.FN;
// 다중 선택 필터: 버튼을 누르면 체크 목록이 열리고, '적용'·바깥 클릭·Esc로 닫으면 반영합니다.
F.msValues = (dim, p) => {
  if (!F.rowsOf()) return [];
  const groups = F.list(p.group), chans = F.list(p.channel);
  if (dim === 'group') return F.GROUPS;
  if (dim === 'channel') return F.CHANNELS;
  if (dim === 'product') return [...F.parents().상품].filter(([, g]) => !groups.length || groups.includes(g)).map(([k]) => k).sort((a, b) => a.localeCompare(b, 'ko'));
  if (dim === 'subch') {
    const by = F.parents().채널별세부;
    const set = chans.length ? new Set(chans.flatMap((c) => [...(by.get(c) || [])])) : new Set(F.parents().세부채널.keys());
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
  }
  return [];
};
F.msApply = (dim, vals) => {
  const p = dash.params(), next = { [dim]: F.enc(vals) };
  // 상위 선택이 바뀌면 거기에 없는 하위 값은 뺍니다.
  if (dim === 'group') { const ok = new Set(F.msValues('product', { ...p, group: next.group })); const keep = F.list(p.product).filter((v) => ok.has(v)); next.product = F.enc(keep); }
  if (dim === 'channel') { const ok = new Set(F.msValues('subch', { ...p, channel: next.channel })); const keep = F.list(p.subch).filter((v) => ok.has(v)); next.subch = F.enc(keep); }
  dash.setParams(next);
};
F.msClose = (apply = true) => {
  const box = F.msOpenBox;
  if (!box) return;
  F.msOpenBox = null;
  const panel = box.querySelector('.fn-ms-panel');
  const draft = box._draft;
  if (panel) panel.remove();
  box.querySelector('.fn-ms-btn')?.setAttribute('aria-expanded', 'false');
  const before = F.list(dash.params()[box.dataset.dim]);
  if (apply && draft && (draft.length !== before.length || draft.some((v) => !before.includes(v)))) F.msApply(box.dataset.dim, draft);
  else dash.draw('opt');
};
document.addEventListener('pointerdown', (ev) => { if (F.msOpenBox && !F.msOpenBox.contains(ev.target)) F.msClose(true); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && F.msOpenBox) { F.msClose(true); } });
dash.draw('opt', (box) => {
  if (F.msOpenBox === box) return; // 열려 있는 동안은 다시 그리지 않음
  const dim = box.dataset.dim, lab = box.dataset.label || dim;
  const p = dash.params();
  const values = F.msValues(dim, p);
  const sel = F.list(p[dim]).filter((v) => values.includes(v));
  box.replaceChildren();
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'fn-ms-btn'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  btn.dataset.on = sel.length ? '1' : '';
  btn.textContent = !sel.length ? '전체' : sel.length === 1 ? sel[0] : `${sel[0]} 외 ${sel.length - 1}`;
  btn.title = sel.length ? sel.join(', ') : `${lab} 전체`;
  btn.setAttribute('aria-label', `${lab}: ${btn.title}`);
  box.append(btn);
  btn.onclick = () => {
    if (F.msOpenBox === box) { F.msClose(true); return; }
    if (F.msOpenBox) F.msClose(true);
    F.msOpenBox = box;
    btn.setAttribute('aria-expanded', 'true');
    box._draft = [...sel];
    const panel = document.createElement('div');
    panel.className = 'fn-ms-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', `${lab} 선택`);
    let search = null;
    if (values.length > 8) {
      search = document.createElement('input');
      search.type = 'search'; search.className = 'fn-ms-search'; search.placeholder = `${lab} 검색`;
      panel.append(search);
    }
    const list = document.createElement('div');
    list.className = 'fn-ms-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-multiselectable', 'true');
    const count = document.createElement('span');
    const syncCount = () => { count.textContent = box._draft.length ? `${box._draft.length}개 선택` : '전체(선택 없음)'; };
    const items = values.map((v) => {
      const row = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = box._draft.includes(v);
      cb.onchange = () => { box._draft = cb.checked ? [...box._draft, v] : box._draft.filter((x) => x !== v); syncCount(); };
      const tx = document.createElement('span'); tx.textContent = v;
      row.append(cb, tx); list.append(row);
      return { v, row, cb };
    });
    const none = document.createElement('div'); none.className = 'fn-ms-none'; none.textContent = values.length ? '맞는 항목이 없습니다' : '고를 수 있는 항목이 없습니다'; none.hidden = values.length > 0; list.append(none);
    if (search) search.oninput = () => { const q = search.value.trim().toLowerCase(); let n = 0; items.forEach((it) => { const on = !q || it.v.toLowerCase().includes(q); it.row.hidden = !on; n += on; }); none.hidden = n > 0; };
    const foot = document.createElement('div'); foot.className = 'fn-ms-foot';
    const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'fn-btn'; clear.textContent = '선택 해제';
    clear.onclick = () => { box._draft = []; items.forEach((it) => { it.cb.checked = false; }); syncCount(); };
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'fn-btn'; ok.textContent = '적용';
    ok.onclick = () => F.msClose(true);
    const right = document.createElement('span'); right.style.display = 'flex'; right.style.gap = '6px'; right.append(clear, ok);
    foot.append(count, right); syncCount();
    panel.append(list, foot);
    box.append(panel);
    (search || items[0]?.cb)?.focus();
  };
});


// 비교하기: 상품(상품군·상품) 또는 채널(채널·세부채널) 중 하나. 하위에서 2개 이상 골랐으면 하위, 아니면 상위로 나눠 봅니다.
F.PASTEL = ['#8DB8F2', '#F7A699', '#BBA4EE', '#F2CB72', '#86D3C2', '#EE9DC0', '#A9D18E', '#9BBCDD', '#F8B784', '#CDAFE0'];
F.cmpDims = { prod: [['product', '상품'], ['group', '상품군']], ch: [['subch', '세부채널'], ['channel', '채널']] };
F.cmpAvail = (grp, p = dash.params()) => F.cmpDims[grp].find(([d]) => F.list(p[d]).length >= 2) || null;
// 범례 토글: 숨긴 계열을 params.hide({차트키: [이름…]})에 둡니다.
F.hidden = (key) => { try { return new Set((JSON.parse(dash.params().hide || '{}') || {})[key] || []); } catch (e) { return new Set(); } };
F.toggleHidden = (key, name) => {
  let o = {}; try { o = JSON.parse(dash.params().hide || '{}') || {}; } catch (e) { o = {}; }
  const set = new Set(o[key] || []); if (set.has(name)) set.delete(name); else set.add(name);
  if (set.size) o[key] = [...set]; else delete o[key];
  dash.setParams({ hide: Object.keys(o).length ? JSON.stringify(o) : null });
};
F.legendBtn = (key, name, label, sw) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'k';
  const on = !F.hidden(key).has(name);
  b.setAttribute('aria-pressed', String(on)); b.title = on ? '눌러서 숨기기' : '눌러서 보이기';
  const i = document.createElement('i'); i.className = sw.cls; i.style.background = sw.c; b.append(i, document.createTextNode(label));
  b.onclick = () => F.toggleHidden(key, name);
  return b;
};
F.cmpInfo = () => {
  const p = dash.params(), grp = p.cmp;
  if (!F.cmpDims[grp]) return null;
  const hit = F.cmpAvail(grp, p);
  if (!hit) return null;
  const vals = F.list(p[hit[0]]);
  return { grp, dim: hit[0], label: hit[1], values: vals.slice(0, F.PASTEL.length), more: Math.max(0, vals.length - F.PASTEL.length) };
};
// 상품·채널 필터 묶음: 하나라도 고르면 테두리를 강조하고 '지우기'를 보여 줍니다.
dash.draw('fgroup', (box) => {
  const dims = box.dataset.dims.split(','), p = dash.params();
  const on = dims.some((d) => F.list(p[d]).length);
  box.dataset.on = on ? '1' : '';
  const btn = box.querySelector('.fn-fg-clear');
  btn.hidden = !on;
  btn.onclick = () => dash.setParams(Object.fromEntries([...dims.map((d) => [d, null]), ['asel', null], ...(dash.params().cmp === box.querySelector('.fn-fg-cmp')?.dataset.grp ? [['cmp', null]] : [])]));
  const cb = box.querySelector('.fn-fg-cmp');
  if (cb) {
    const grp = cb.dataset.grp, avail = F.cmpAvail(grp, p), active = p.cmp === grp && !!avail;
    cb.hidden = !avail;
    cb.textContent = active ? '비교 중' : '비교하기';
    cb.setAttribute('aria-pressed', active ? 'true' : 'false');
    cb.title = avail ? `${avail[1]}별로 전환율 추이를 나눠 봅니다` : '';
    cb.onclick = () => { dash.setParams({ cmp: active ? null : grp }); if (!active) document.getElementById('weekly')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  }
});
// 비교 범례
dash.draw('tr-legend', (el) => {
  const info = F.ready() ? F.cmpInfo() : null;
  if (!info) { el.replaceChildren(); return; }
  const k = (sw, text) => { const s = document.createElement('span'); s.className = 'k'; const i = document.createElement('i'); i.className = sw.cls; i.style.background = sw.c; s.append(i, document.createTextNode(text)); return s; };
  const t = document.createElement('span'); t.className = 't'; t.textContent = `${info.label} 비교`;
  const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '비교 끄기'; x.onclick = () => dash.setParams({ cmp: null });
  el.replaceChildren(t, F.legendBtn('cmp', '__main', `선택 전체 (${info.values.length + info.more}개 합)`, { cls: 'sw main', c: dash.colors[0] }), ...info.values.map((v, i) => F.legendBtn('cmp', v, v, { cls: 'sw', c: F.PASTEL[i] })),
    ...(info.more ? [document.createTextNode(`외 ${info.more}개는 선택 전체에만 포함`)] : []), x);
});
// 시작일·종료일 입력
// 서비스 탭(바른플랜·라플피드)은 그 탭 데이터의 첫날~마지막 날로 기간을 고릅니다(상품 퍼널 기준일과 따로).
F.svcCtx = (el) => {
  const sec = el.closest('#barun, #rfeed'); if (!sec) return null;
  const S = sec.id === 'barun' ? F.B : F.R; const D = S && S.data();
  if (!D || D.missing || !D.last) return null;
  return { st: () => S.state(), first: D.first, cap: D.last };
};
dash.draw('pdate', (inp) => {
  if (!F.ready()) return;
  const sv = F.svcCtx(inp), stf = () => (sv ? sv.st() : F.state());
  const st = stf(), which = inp.dataset.end;
  const first = sv ? sv.first : F.memo('firstDay', (rows) => rows.reduce((m, r) => (r.일자 < m ? r.일자 : m), '9999'));
  inp.min = first; inp.max = sv ? sv.cap : F.period().기준일;
  // 입력 중(아직 날짜가 완성되지 않음)일 때만 건드리지 않습니다.
  if (inp !== document.activeElement || (inp.value && inp.validity.valid)) inp.value = st[which];
  inp.onchange = () => { if (inp.value && inp.validity.valid) dash.setParams({ [which]: inp.value, ...(which === 'start' && !dash.params().end ? { end: st.end } : {}), ...(which === 'end' && !dash.params().start ? { start: st.start } : {}), asel: null }); };
  inp.onblur = () => { inp.value = stf()[which]; };
});
// 빠른 선택: 자주 보는 구간
F.presets = (svcCap) => {
  const cap = svcCap || F.period().기준일, m1 = cap.slice(0, 8) + '01', pm = F.shiftMonth(m1, -1);
  const dow = (new Date(cap + 'T00:00:00Z').getUTCDay() + 6) % 7; // 월=0
  const lw = svcCap ? (dow === 6 ? F.addDays(cap, -6) : F.addDays(cap, -dow - 7)) : F.lastKey('week');
  return [
    ['이번 달', m1, cap],
    ['지난달', pm, F.endOf('month', pm)],
    ['최근 완료 주 (월~일)', lw, F.addDays(lw, 6) > cap ? cap : F.addDays(lw, 6)],
    ['최근 7일', F.addDays(cap, -6), cap],
    ['최근 30일', F.addDays(cap, -29), cap],
    ['기준일 하루', cap, cap],
  ];
};
dash.draw('ppreset', (sel) => {
  if (!F.ready()) { sel.replaceChildren(new Option('—', '')); return; }
  const sv = F.svcCtx(sel), st = sv ? sv.st() : F.state(), list = F.presets(sv ? sv.cap : null);
  sel.replaceChildren(new Option('직접 지정', ''), ...list.map(([t, a, b], i) => new Option(t, String(i))));
  const hit = list.findIndex(([, a, b]) => a === st.start && b === st.end);
  sel.value = hit >= 0 ? String(hit) : '';
  sel.onchange = () => { const x = list[+sel.value]; if (sel.value !== '' && x) dash.setParams({ start: x[1], end: x[2], asel: null }); };
});
dash.draw('cmp-lab', (el) => { el.textContent = F.ready() ? F.cmpWord(F.state().unit) : '전월'; });
dash.draw('f-period', (el) => {
  if (!F.ready()) { el.textContent = '—'; return; }
  const st = F.state(), cap = F.period().기준일;
  if (st.unit === 'range') {
    const n = F.days(st.start, st.end) + 1;
    el.textContent = `${st.start} ~ ${st.end} (${n}일) · 비교 직전 ${n}일 ${F.md(st.ps)}~${F.md(st.pe)} · 일 데이터 합(유저수는 날짜별 합이라 중복 포함)`;
  } else {
    el.textContent = `${st.start} ~ ${st.end} · 비교 ${F.cmpWord(st.unit)} ${F.periodLabel(st.unit, st.pkey, cap)} 전체 · ${{ day: '일', week: '주', month: '월' }[st.unit]} 데이터 기준(고유 유저)`;
  }
});

dash.draw('f-chip', (el) => {
  el.classList.remove('fn-up', 'fn-down');
  if (!F.ready()) { el.textContent = '—'; return; }
  const c = F.cut(F.state(), '');
  const k = el.dataset.metric, part = el.dataset.part;
  let v, fmt;
  if (k === 'N' || k === 'P') {
    const a = c.tc[k], b = c.tp[k];
    if (part === 'val') { v = a; fmt = k === 'N' ? F.fmt.count : F.fmt.won; }
    else { v = b ? a / b - 1 : null; fmt = F.fmt.chg; }
  } else {
    const a = F.rates(c.tc)[k], b = F.rates(c.tp)[k];
    if (part === 'val') { v = a; fmt = F.fmt.pct; }
    else { v = a != null && b != null ? a - b : null; fmt = F.fmt.pp; }
  }
  if (v == null) { el.textContent = '—'; return; }
  el.textContent = fmt(v);
  if (part === 'delta') { if (v > 0) el.classList.add('fn-up'); else if (v < 0) el.classList.add('fn-down'); }
});

dash.draw('funnel-chart', (el) => {
  el.replaceChildren();
  if (!F.ready()) { el.textContent = '—'; return; }
  const c = F.cut(F.state(), '');
  const names = ['상품랜딩', '설계 진입', '청약 진입', '청약 완료'];
  const keys = ['L', 'S', 'A', 'C'];
  const cur = keys.map((k) => c.tc[k]), prev = keys.map((k) => c.tp[k]);
  const loss = [1, 2, 3].map((i) => (cur[i - 1] ? 1 - cur[i] / cur[i - 1] : 0));
  const worst = loss.indexOf(Math.max(...loss));
  const W = Math.max(280, el.clientWidth), rh = 68, H = rh * 4;
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const probe = svg.append('g');
  let lw = 0, vw = 0;
  names.forEach((n, i) => {
    lw = Math.max(lw, probe.append('text').text(n).node().getComputedTextLength());
    vw = Math.max(vw, probe.append('text').text(d3.format(',')(cur[i])).node().getComputedTextLength());
  });
  probe.remove();
  const x0 = lw + 14, x1 = W - vw - 14;
  const x = d3.scaleLinear([0, Math.max(cur[0], prev[0]) || 1], [x0, x1]);
  const tip = F.tip(el);
  names.forEach((n, i) => {
    const gy = i * rh;
    const g = svg.append('g').attr('transform', `translate(0,${gy})`);
    g.append('text').attr('class', 'fn-strong').attr('x', 0).attr('y', 18).text(n);
    g.append('rect').attr('x', x0).attr('y', 4).attr('height', 20).attr('rx', 3).attr('width', Math.max(1, x(cur[i]) - x0)).attr('fill', dash.colors[0]);
    g.append('rect').attr('x', x0).attr('y', 28).attr('height', 8).attr('rx', 3).attr('width', Math.max(1, x(prev[i]) - x0)).attr('fill', 'var(--cds-chart-muted)');
    g.append('text').attr('class', 'fn-strong').attr('x', x(cur[i]) + 8).attr('y', 18).text(d3.format(',')(cur[i]));
    if (i > 0) {
      const t = g.append('text').attr('x', x0).attr('y', -14);
      t.text(`↓ ${F.fmt.pct(1 - loss[i - 1])} 진행 · ${F.fmt.pct(loss[i - 1])} 이탈`);
      if (i - 1 === worst) t.style('fill', 'var(--cds-chart-status-critical)');
    }
    g.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', 40).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        F.tipLines(tip, n, ['선택 기간 ' + d3.format(',')(cur[i]) + '명', F.cmpWord(F.state().unit) + ' ' + d3.format(',')(prev[i]) + '명', prev[i] ? '증감 ' + F.fmt.chg(cur[i] / prev[i] - 1) : '']);
        const [px, py] = d3.pointer(ev, el); F.place(el, tip, px, py);
      })
      .on('pointerleave', () => { tip.hidden = true; });
  });
});

dash.draw('heat-body', (tb) => {
  tb.replaceChildren();
  if (!F.ready()) return;
  const dim = dash.params().hmrow || '채널';
  const col = { 채널: '채널', 상품: '상품' }[dim] || '채널';
  const st = F.state(), c = F.cut(st, col);
  const order = col === '채널' ? F.CHANNELS : [...F.parents().상품.keys()];
  const total = F.rates(c.tc);
  // 채널 행에서 GSM, 상품 행에서 무료미니는 뺍니다(필터로 그 대상을 고른 경우만 표시).
  const rows = [['전체', c.tc, true], ...order.filter((k) => c.cur.has(k) && (col === '채널' ? k !== 'GSM' || st.channel.includes('GSM') : !F.isFree(k) || st.product.some(F.isFree))).map((k) => [k, c.cur.get(k), false])];
  for (const [name, a, isTotal] of rows) {
    const tr = tb.insertRow();
    tr.dataset.key = name;
    if (isTotal) tr.className = 'fn-total'; else tr.className = 'fn-click';
    tr.insertCell().textContent = name;
    tr.insertCell().textContent = F.fmt.count(a.L);
    const r = F.rates(a);
    for (const k of ['r1', 'r2', 'r3', 'rL']) {
      const td = tr.insertCell();
      if (r[k] == null) { td.textContent = '—'; td.className = 'fn-na'; continue; }
      td.textContent = F.fmt.pct(r[k]);
      if (!isTotal && total[k]) {
        const dev = r[k] / total[k] - 1;
        const pct = Math.round(Math.min(Math.abs(dev) / 0.3, 1) * 32);
        td.style.background = `color-mix(in srgb, var(${dev > 0 ? '--color-ok' : '--color-bad'}) ${pct}%, transparent)`;
      }
    }
    if (!isTotal) tr.onclick = () => {
      if (dim === '채널') F.go('segment', { channel: name, subch: null, axis: '채널' });
      else F.go('segment', { product: name, group: F.parents().상품.get(name), axis: '상품' });
    };
  }
});

dash.draw('weekly', (el) => {
  el.replaceChildren();
  if (!F.ready()) { el.textContent = '—'; return; }
  const k = el.dataset.metric;
  const isN = k === 'N' || k === 'L'; // 개수 차트(청약 건수·랜딩 방문자 수): 막대, 0부터 시작하는 축, 진행 중인 구간은 흐린 막대
  const st = F.state();
  const unit = ['day', 'week', 'month'].includes(dash.params().tunit) ? dash.params().tunit : 'week';
  const denKey = { rL: 'L', r1: 'L', r2: 'S', r3: 'A', N: 'L', L: 'L' }[k];
  const denLab = { L: '랜딩', S: '설계 진입', A: '청약 진입' }[denKey];
  const series = F.trend(st, unit).map((w) => ({ d: w.d, v: w[k], den: w[denKey], to: w.to, from: w.from, open: w.open, part: w.part, insel: w.insel }));
  // 비교: 고른 항목마다 따로 추이를 구합니다(분모가 그 항목 평소의 10% 미만인 점은 빈칸).
  const info = F.cmpInfo();
  const comps = info ? info.values.map((val, i) => {
    const pts = F.trend({ ...st, [info.dim]: [val] }, unit).map((w) => ({ d: w.d, from: w.from, v: w[k], den: w[denKey] }));
    const md = d3.median(pts.filter((q) => q.v != null), (q) => q.den) || 0;
    pts.forEach((q) => { if (q.v != null && q.den < md * 0.1) q.v = null; });
    return { name: val, color: F.PASTEL[i], pts, by: new Map(pts.map((q) => [q.from, q])) };
  }) : [];
  const hid = F.hidden('cmp'), hideMain = comps.length > 0 && hid.has('__main');
  const compsAll = comps; comps.splice(0, comps.length, ...compsAll.filter((c) => !hid.has(c.name)));
  const all = series.filter((s) => s.v != null);
  // 분모가 평소의 10%도 안 되는 점(예: 덜 들어온 날)은 축 범위를 정할 때 빼고 가장자리에 빈 점으로 표시합니다.
  const medDen = d3.median(all, (s) => s.den) || 0;
  all.forEach((s) => { s.thin = s.den < medDen * 0.1; });
  const vals = all.filter((s) => !s.thin).length ? all.filter((s) => !s.thin) : all;
  if (!vals.length) { el.textContent = '—'; return; }
  const acts = F.acts(st);
  series.forEach((s) => { s.n = acts.filter((a) => F.overlap(a, s.from, s.to)).length; });
  const sel = F.sel();
  const W = Math.max(240, el.clientWidth), H = 176, m = { t: 28, r: 52, b: 22, l: 8 };
  // 청약 건수: 이번 달처럼 아직 진행 중인 월 구간은 값이 작게 나오므로 축 범위에는 넣되 빈 점·점선으로 구분합니다.
  if (isN) series.forEach((s) => { s.cur = !!s.open; });
  const extOf = (main) => d3.extent([...(main ? vals.map((s) => s.v) : []), ...comps.flatMap((c) => c.pts.filter((q) => q.v != null && series.some((s) => s.from === q.from)).map((q) => q.v))]);
  const ext = hideMain && comps.length ? extOf(false) : extOf(true);
  // 변화가 작을 때 축을 너무 좁히면 작은 차이가 급변처럼 보이므로, 축 폭을 최고값의 50% 이상으로 둡니다.
  let lo = ext[0] - (ext[1] - ext[0]) * 0.25, hi = ext[1] + (ext[1] - ext[0]) * 0.25;
  const minSpan = ext[1] * 0.5;
  if (hi - lo < minSpan) { const mid = (ext[0] + ext[1]) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  if (hi > 1 && ext[1] <= 1) { lo -= hi - 1; hi = 1; }
  if (lo < 0) { hi = Math.min(ext[1] <= 1 ? 1 : Infinity, hi - lo); lo = 0; }
  if (isN) { lo = 0; hi = (ext[1] || 1) * 1.12; }
  const y = isN ? d3.scaleLinear([lo, hi], [H - m.b, m.t]).nice(3) : d3.scaleLinear([lo, hi || 0.01], [H - m.b, m.t]);
  const fmtV = isN ? (v) => d3.format(',')(v) : F.fmt.pct;
  if (comps.length) m.r = Math.max(m.r, 52);
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const ya = svg.append('g').call(d3.axisLeft(y).ticks(3).tickFormat(isN ? d3.format('~s') : F.axisPct(...y.domain(), 3)).tickSize(0)).attr('font-size', null).attr('font-family', null);
  ya.select('.domain').remove();
  let lw = 0; ya.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12; ya.attr('transform', `translate(${m.l - 6},0)`);
  const slot = isN ? (W - m.r - m.l - 8) / Math.max(1, series.length) : 0;
  const x = d3.scaleUtc(d3.extent(series, (s) => s.d), isN ? [m.l + 8 + slot / 2, W - m.r - slot / 2] : [m.l + 8, W - m.r]);
  const step = series.length > 1 ? x(series[1].d) - x(series[0].d) : 20;
  const ins = series.filter((q) => q.insel);
  if (ins.length) {
    const x0 = Math.max(m.l, x(ins[0].d) - step / 2), x1 = Math.min(W - m.r + step / 2, x(ins[ins.length - 1].d) + step / 2);
    svg.append('rect').attr('class', 'fn-insel').attr('x', x0).attr('y', 0).attr('width', Math.max(2, x1 - x0)).attr('height', H - m.b).attr('rx', 4);
  }
  if (sel.kind === 'w' || sel.kind === 'd') {
    const s = series.find((q) => q.from === sel.from && q.to === sel.to);
    if (s) svg.append('rect').attr('x', x(s.d) - step / 2).attr('y', 0).attr('width', step).attr('height', H - m.b).attr('rx', 4).attr('fill', 'var(--cds-chart-grid)');
  }
  svg.append('g').selectAll('line').data(y.ticks(3)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).attr('stroke', 'var(--cds-chart-grid)');
  const xt = unit === 'day' ? null : series.map((s) => s.d);
  const every = xt ? Math.max(1, Math.ceil(xt.length / Math.max(2, Math.floor((W - m.l - m.r) / 56)))) : 1;
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call((xt ? d3.axisBottom(x).tickValues(xt.filter((_, i) => (xt.length - 1 - i) % every === 0)) : d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - m.l - m.r) / 72)))).tickFormat(d3.utcFormat(unit === 'month' ? '%y.%m' : unit === 'week' ? '%-m/%-d~' : '%-m/%-d')).tickSizeOuter(0)).attr('font-size', null).attr('font-family', null).call((g) => F.fitTicks(g, W));
  const mk = svg.append('g').selectAll('g').data(series.filter((s) => s.n > 0)).join('g').attr('transform', (s) => `translate(${x(s.d)},11)`);
  if (step >= 20) {
    mk.append('rect').attr('x', -9).attr('y', -8).attr('width', 18).attr('height', 16).attr('rx', 8).attr('fill', 'var(--cds-chart-reference)').attr('fill-opacity', 0.25);
    mk.append('text').attr('class', 'fn-strong').attr('text-anchor', 'middle').attr('y', 4).text((s) => s.n);
  } else mk.append('circle').attr('r', 3).attr('fill', 'var(--cds-chart-reference)');
  const [y0, y1] = y.domain();
  const yc = (v) => y(Math.max(y0, Math.min(y1, v)));
  const line = d3.line().defined((s) => s.v != null && !s.thin).x((s) => x(s.d)).y((s) => y(s.v));
  function drawComps() {
    const keep = new Set(series.map((s) => s.from));
    const cl = d3.line().defined((q) => q.v != null).x((q) => x(q.d)).y((q) => yc(q.v));
    for (const c of comps) {
      const pts = c.pts.filter((q) => keep.has(q.from));
      svg.append('path').attr('d', cl(pts)).attr('fill', 'none').attr('stroke', c.color).attr('stroke-width', 2).attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
      if (series.length <= 16) svg.append('g').selectAll('circle').data(pts.filter((q) => q.v != null)).join('circle').attr('cx', (q) => x(q.d)).attr('cy', (q) => yc(q.v)).attr('r', 2.25).attr('fill', c.color);
    }
  }
  if (isN) {
    // 막대: 진행 중인 달·덜 들어온 날은 흐리게
    const bw = Math.max(2, Math.min(28, slot * 0.66));
    if (!hideMain) svg.append('g').selectAll('rect').data(series.filter((s) => s.v != null)).join('rect')
      .attr('x', (s) => x(s.d) - bw / 2).attr('width', bw).attr('y', (s) => yc(s.v)).attr('height', (s) => Math.max(0, y(0) - yc(s.v))).attr('rx', Math.min(3, bw / 3))
      .attr('fill', dash.colors[0]).attr('fill-opacity', (s) => (s.cur || s.thin ? 0.35 : 1));
    drawComps();
    const lastB = hideMain ? null : series.filter((s) => s.v != null).pop();
    if (lastB) svg.append('text').attr('class', 'fn-strong').attr('x', x(lastB.d) + bw / 2 + 6).attr('y', yc(lastB.v) + 4).text(fmtV(lastB.v));
  } else if (hideMain) {
    drawComps();
  } else {
  drawComps();
  svg.append('g').selectAll('circle').data(all.filter((s) => s.thin)).join('circle').attr('cx', (s) => x(s.d)).attr('cy', (s) => yc(s.v)).attr('r', 3.5)
    .attr('fill', 'var(--color-panel)').attr('stroke', 'var(--cds-chart-reference)').attr('stroke-width', 1.5);
  const solid = isN ? series.filter((s) => !s.thin && !s.cur) : series.filter((s) => !s.thin);
  if (isN) {
    const cur = series.filter((s) => s.cur && s.v != null && !s.thin);
    const prevPt = solid.filter((s) => s.v != null).pop();
    if (cur.length && prevPt) svg.append('path').attr('d', line([prevPt, ...cur])).attr('fill', 'none').attr('stroke', dash.colors[0]).attr('stroke-width', 2).attr('stroke-dasharray', '5 4');
  }
  svg.append('path').attr('d', line(solid)).attr('fill', 'none').attr('stroke', dash.colors[0]).attr('stroke-width', 2).attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
  if (series.length <= 16) svg.append('g').selectAll('circle').data(all.filter((s) => !s.thin && !s.cur)).join('circle').attr('cx', (s) => x(s.d)).attr('cy', (s) => y(s.v)).attr('r', 2.5).attr('fill', dash.colors[0]);
  const lastV = vals[vals.length - 1];
  svg.append('circle').attr('cx', x(lastV.d)).attr('cy', y(lastV.v)).attr('r', 3.5).attr('fill', lastV.cur ? 'var(--color-panel)' : dash.colors[0]).attr('stroke', dash.colors[0]).attr('stroke-width', lastV.cur ? 1.5 : 0);
  svg.append('text').attr('class', 'fn-strong').attr('x', x(lastV.d) + 8).attr('y', y(lastV.v) + 4).text(fmtV(lastV.v));
  }
  const tip = F.tip(el);
  const dot = svg.append('circle').attr('r', 4).attr('fill', dash.colors[0]).attr('visibility', 'hidden');
  const near = (mx) => { const t = x.invert(mx); return series.reduce((b, s2) => (Math.abs(s2.d - t) < Math.abs(b.d - t) ? s2 : b)); };
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H - m.b).attr('fill', 'transparent').style('cursor', 'pointer')
    .on('pointermove', (ev) => {
      const s = near(d3.pointer(ev)[0]);
      if (s.v == null) { tip.hidden = true; dot.attr('visibility', 'hidden'); return; }
      dot.attr('cx', x(s.d)).attr('cy', yc(s.v)).attr('visibility', s.thin || isN || hideMain ? 'hidden' : 'visible');
      const md = (d) => d.slice(5).replace('-', '/');
      const head = unit === 'day' ? md(s.from) : unit === 'month' ? `${+s.from.slice(5, 7)}월${s.open ? ` (${md(s.to)}까지)` : ''}` : `${md(s.from)} ~ ${md(s.to)}`;
      F.tipLines(tip, head + (s.part ? ' · 데이터 일부' : ''), [...(hideMain ? [] : [(comps.length ? '선택 전체 · ' : '') + (k === 'L' ? `랜딩 ${d3.format(',')(s.v)}명` : isN ? `청약 ${d3.format(',')(s.v)}건 (${denLab} ${d3.format(',')(s.den)}명)` : `${F.fmt.pct(s.v)} (${denLab} ${d3.format(',')(s.den)}명)`)]), ...(s.cur ? ['진행 중인 달이라 기준일까지 누적'] : []), ...(s.thin ? [isN ? '평소보다 매우 적은 구간(덜 들어온 날 등)' : '표본이 평소보다 매우 적어 축 범위에서 뺐습니다'] : []), ...comps.map((c) => { const q = c.by.get(s.from); return `${c.name}: ${q && q.v != null ? fmtV(q.v) : '—'}`; }), `활동 ${s.n}건`]);
      const [px, py] = d3.pointer(ev, el); F.place(el, tip, px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; dot.attr('visibility', 'hidden'); })
    .on('click', (ev) => { const s = near(d3.pointer(ev)[0]); dash.setParams({ asel: s.from === s.to ? `d:${s.from}` : `w:${s.from}~${s.to}` }); });
});

dash.draw('weekbars', (el) => {
  el.replaceChildren();
  if (!F.ready()) { el.textContent = '—'; return; }
  const st = F.state();
  const first = F.memo('firstDay', (rows) => rows.reduce((m, r) => (r.일자 < m ? r.일자 : m), '9999'));
  const weeks = F.weekly(st).map((w) => ({ ...w, partial: (w.part && w.to >= first) || w.open, empty: w.to < first }));
  const lo = weeks[0].from, hi = weeks[weeks.length - 1].to;
  const idxOf = (d) => weeks.findIndex((w) => d >= w.from && d <= w.to);
  const acts = F.acts(st).filter((a) => F.overlap(a, lo, hi)).sort((a, b) => (a.시작일 < b.시작일 ? -1 : 1));
  const MAXL = 4, lanes = [];
  let overflow = 0;
  const placed = [];
  for (const a of acts) {
    const s = Math.max(0, idxOf(a.시작일 < lo ? lo : a.시작일));
    const e0 = a.종료일 || a.시작일, e = idxOf(e0 > hi ? hi : e0);
    let i = lanes.findIndex((end) => end < s);
    if (i < 0) i = lanes.length;
    if (i >= MAXL) { overflow++; continue; }
    lanes[i] = e;
    placed.push({ a, s, e, i });
  }
  const sel = F.sel();
  const W = Math.max(280, el.clientWidth), laneH = 14, m = { r: 8, b: 24, l: 8 };
  const svg = d3.select(el).append('svg').attr('width', '100%');
  const types = F.atCats().filter((t) => placed.some((p) => F.atCat(p.a.활동유형) === t)).concat(placed.some((p) => !F.atCat(p.a.활동유형)) ? [''] : []);
  // 범례: 카드 폭을 넘으면 다음 줄로
  let lx = 0, ly = 8, lrows = types.length ? 1 : 0;
  const legendRight = W - m.r - (overflow ? 130 : 0);
  types.forEach((t) => {
    const g = svg.append('g');
    g.append('circle').attr('cx', 4).attr('cy', 0).attr('r', 4).attr('fill', F.typeColor(t));
    const tx = g.append('text').attr('x', 12).attr('y', 4).text(t || '유형 미지정');
    const iw = 12 + tx.node().getComputedTextLength() + 12;
    if (lx > 0 && lx + iw > legendRight) { lx = 0; ly += 18; lrows++; }
    g.attr('transform', `translate(${lx},${ly})`);
    lx += iw;
  });
  const legendH = Math.max(1, lrows) * 18 + 4;
  const top = legendH + Math.max(1, lanes.length) * laneH + 10;
  const H = top + 190;
  svg.attr('viewBox', `0 0 ${W} ${H}`);
  const yMax = d3.max(weeks, (w) => w.N) || 1;
  const y = d3.scaleLinear([0, yMax * 1.1], [H - m.b, top]).nice();
  const ya = svg.append('g').call(d3.axisLeft(y).ticks(4).tickFormat(d3.format('~s')).tickSize(0)).attr('font-size', null).attr('font-family', null);
  ya.select('.domain').remove();
  let lw = 0; ya.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12; ya.attr('transform', `translate(${m.l - 6},0)`);
  const x = d3.scaleBand(weeks.map((w) => w.to), [m.l, W - m.r]).padding(0.25);
  const xs = (i) => x(weeks[i].to);
  if (overflow) svg.append('text').attr('x', W - m.r).attr('y', 12).attr('text-anchor', 'end').text(`+${overflow}건은 목록에서 확인`);
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).attr('stroke', 'var(--cds-chart-grid)');
  const every = Math.max(1, Math.ceil(weeks.length / Math.max(2, Math.floor((W - m.l) / 74))));
  svg.append('g').attr('transform', `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x).tickValues(weeks.filter((_, i) => (weeks.length - 1 - i) % every === 0).map((w) => w.to)).tickFormat((d) => { const w = weeks.find((q) => q.to === d); return `${+w.from.slice(5, 7)}/${+w.from.slice(8)}~`; }).tickSizeOuter(0))
    .attr('font-size', null).attr('font-family', null).call((g) => F.fitTicks(g, W));
  // 필터에서 선택한 기간에 걸친 주를 옅게 칠합니다.
  const ins = weeks.map((w, i) => (w.insel ? i : -1)).filter((i) => i >= 0);
  if (ins.length) {
    const pad = x.step() * x.paddingInner() / 2;
    const x0 = xs(ins[0]) - pad, x1 = xs(ins[ins.length - 1]) + x.bandwidth() + pad;
    svg.insert('rect', ':first-child').attr('class', 'fn-insel').attr('x', x0).attr('y', top - 6).attr('width', x1 - x0).attr('height', H - m.b - top + 6).attr('rx', 4);
  }
  const inSel = (w) => (sel.kind === 'w' || sel.kind === 'd' ? w.to >= sel.from && w.from <= sel.to : true);
  svg.append('g').selectAll('rect').data(weeks.filter((w) => !w.empty)).join('rect')
    .attr('x', (w) => x(w.to)).attr('width', x.bandwidth())
    .attr('y', (w) => y(w.N)).attr('height', (w) => y(0) - y(w.N))
    .attr('rx', Math.min(3, x.bandwidth() / 2)).attr('fill', dash.colors[0])
    .attr('fill-opacity', (w) => (!inSel(w) ? 0.3 : w.partial ? 0.5 : 1));
  svg.append('g').selectAll('text').data(weeks.filter((w) => w.empty)).join('text')
    .attr('x', (w) => x(w.to) + x.bandwidth() / 2).attr('y', y(0) - 6).attr('text-anchor', 'middle').attr('fill', 'var(--color-fg-muted)').text('—');
  const tip = F.tip(el);
  const showTip = (ev, head, lines) => { F.tipLines(tip, head, lines); const [px, py] = d3.pointer(ev, el); F.place(el, tip, px, py); };
  svg.append('g').selectAll('rect').data(weeks).join('rect')
    .attr('x', (w) => x(w.to) - (x.step() - x.bandwidth()) / 2).attr('width', x.step()).attr('y', top - 4).attr('height', H - m.b - top + 4)
    .attr('fill', 'transparent').style('cursor', 'pointer')
    .on('pointermove', (ev, w) => {
      const here = acts.filter((q) => F.overlap(q, w.from, w.to));
      const head = `${w.from.slice(5).replace('-', '/')} ~ ${w.to.slice(5).replace('-', '/')}`;
      if (w.empty) { showTip(ev, head, ['데이터 없음']); return; }
      showTip(ev, head, [`청약 ${d3.format(',')(w.N)}건${w.open ? ' (진행 중인 주)' : w.partial ? ' (일부 날짜만)' : ''}`, `랜딩 기준 전환율(랜딩 → 청약완료) ${w.rL == null ? '—' : F.fmt.pct(w.rL)}`, `활동 ${here.length}건`, ...here.slice(0, 3).map((q) => `· ${q.제목}`), ...(here.length > 3 ? [`· 외 ${here.length - 3}건`] : [])]);
    })
    .on('pointerleave', () => { tip.hidden = true; })
    .on('click', (_, w) => dash.setParams({ asel: `w:${w.from}~${w.to}` }));
  svg.append('g').selectAll('rect').data(placed).join('rect')
    .attr('x', (p) => xs(p.s)).attr('width', (p) => Math.max(8, xs(p.e) - xs(p.s) + x.bandwidth()))
    .attr('y', (p) => legendH + p.i * laneH + 3).attr('height', 8).attr('rx', 4)
    .attr('fill', (p) => F.typeColor(p.a.활동유형)).attr('fill-opacity', (p) => (sel.kind === 'a' && sel.id !== p.a.활동ID ? 0.3 : 1))
    .style('cursor', 'pointer')
    .on('pointermove', (ev, p) => showTip(ev, `${p.a.활동ID} · ${p.a.활동유형}`, [p.a.제목, `${p.a.시작일} ~ ${p.a.종료일 || p.a.시작일}`]))
    .on('pointerleave', () => { tip.hidden = true; })
    .on('click', (_, p) => dash.setParams({ asel: `a:${p.a.활동ID}` }));
});

F.actList = () => {
  const sel = F.sel();
  const list = sel.kind === 'a' ? (F.actRows() || []).filter((a) => a.활동ID === sel.id) : F.acts(F.state()).filter((a) => F.overlap(a, sel.from, sel.to));
  return list.sort((a, b) => (a.시작일 < b.시작일 ? 1 : -1));
};

dash.draw('act-sel', (el) => {
  if (!F.ready() || !F.actRows()) { el.textContent = '—'; return; }
  el.textContent = F.sel().label;
});

dash.draw('act-type', (sel) => {
  const rows = F.actRows() || [];
  const types = F.atCats();
  sel.replaceChildren(new Option('활동유형 전체', ''), ...types.map((t) => new Option(t, t)));
  const cur = dash.params().atype || '';
  sel.value = types.includes(cur) ? cur : '';
  sel.onchange = () => dash.setParams({ atype: sel.value || null });
});

dash.draw('act-list', (el) => {
  el.replaceChildren();
  if (!F.ready() || !F.actRows()) return;
  const sel = F.sel();
  const scope = (a) => ['상품군', '상품', '채널', '세부채널'].map((k) => a[k] || ((a.공통필드 || []).includes(k) ? '공통' : '')).filter(Boolean).join(' · ') || '전체 적용';
  for (const a of F.actList()) {
    const art = document.createElement('article');
    art.className = 'fn-act' + (sel.kind === 'a' ? ' fn-act-on' : '');
    const head = document.createElement('div'); head.className = 'fn-act-head';
    const type = document.createElement('span'); type.className = 'fn-act-type';
    const dot = document.createElement('span'); dot.className = 'fn-act-dot'; dot.style.background = F.typeColor(a.활동유형);
    type.append(dot, document.createTextNode(a.활동유형 || '유형 없음'));
    const when = document.createElement('span'); when.textContent = a.종료일 && a.종료일 !== a.시작일 ? `${a.시작일} ~ ${a.종료일}` : a.시작일;
    const sc = document.createElement('span'); sc.textContent = scope(a);
    head.append(type, when, sc);
    const title = document.createElement('div'); title.className = 'fn-act-title'; title.textContent = `${a.활동ID} ${a.제목}`;
    art.append(head, title);
    if (a.내용) { const p = document.createElement('p'); p.className = 'fn-act-body'; p.textContent = a.내용; art.append(p); }
    const src = F.imgSrc(a.이미지);
    if (src) {
      const img = document.createElement('img');
      img.className = 'fn-act-img'; img.src = src; img.alt = a.제목 || a.활동ID; img.loading = 'lazy';
      const cap = `${a.활동ID} ${a.제목 || ''}`.trim();
      img.tabIndex = 0; img.setAttribute('role', 'button'); img.title = '크게 보기';
      img.addEventListener('click', () => F.lightbox(src, cap));
      img.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); F.lightbox(src, cap); } });
      img.addEventListener('error', () => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fn-act-imglink'; btn.textContent = '이미지 열기';
        btn.addEventListener('click', () => F.lightbox(src, cap));
        img.replaceWith(btn);
      });
      art.append(img);
    }
    el.append(art);
  }
});

dash.draw('act-empty', () => {
  const n = F.ready() && F.actRows() ? F.actList().length : 1;
  document.querySelectorAll('.fn-acts-none').forEach((p) => { p.hidden = n > 0; });
});
})();

(() => {
const F = window.FN;
F.sort = { key: 'N', dir: -1 };
F.open = new Set();
document.querySelectorAll('#seg-table th[data-sort]').forEach((th) => th.querySelector('button')?.addEventListener('click', () => {
  const k = th.dataset.sort;
  F.sort = F.sort.key === k ? { key: k, dir: -F.sort.dir } : { key: k, dir: k === 'name' ? 1 : -1 };
  document.querySelectorAll('#seg-table th[data-sort]').forEach((h) => {
    if (h.dataset.sort === F.sort.key) h.setAttribute('aria-sort', F.sort.dir > 0 ? 'ascending' : 'descending');
    else h.removeAttribute('aria-sort');
  });
  dash.draw('seg-body');
}));
F.AXES = { 상품: ['상품군', '상품'], 채널: ['채널', '채널세부'] };
F.segRow = (name, a, b) => {
  const r = F.rates(a), q = F.rates(b || F.zero());
  return { name, L: a.L, r1: r.r1, r2: r.r2, r3: r.r3, rL: r.rL, dL: r.rL != null && q.rL != null ? r.rL - q.rL : null, N: a.N, P: a.P };
};
F.sortRows = (rows) => {
  const { key, dir } = F.sort;
  return rows.sort((x, y) => {
    if (key === 'name') return dir * String(x.name).localeCompare(String(y.name), 'ko');
    const a = x[key], b = y[key];
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    return dir * (a - b);
  });
};

dash.draw('seg-body', (tb) => {
  tb.replaceChildren();
  if (!F.ready()) return;
  const axis = dash.params().axis || '상품';
  const [pd, cd] = F.AXES[axis] || F.AXES.상품;
  const st = F.state();
  const pc = F.cut(st, pd);
  const cc = cd ? F.cut(st, cd) : null;
  const md = axis === '채널' ? '채널중' : null;
  const mc = md ? F.cut(st, md) : null;
  const par = F.parents();
  const parentOf = cd ? par[cd] : null;
  const cells = (tr, r) => {
    tr.insertCell().textContent = r.name;
    tr.insertCell().textContent = F.fmt.count(r.L);
    for (const k of ['r1', 'r2', 'rL']) {
      const td = tr.insertCell();
      if (r[k] == null) { td.textContent = '—'; td.className = 'fn-na'; } else td.textContent = F.fmt.pct(r[k]);
    }
    const d = tr.insertCell();
    if (r.dL == null) d.textContent = '—'; else { d.textContent = F.fmt.pp(r.dL); d.className = r.dL > 0 ? 'fn-up' : r.dL < 0 ? 'fn-down' : ''; }
    tr.insertCell().textContent = F.fmt.count(r.N);
    tr.insertCell().textContent = F.fmt.won(r.P);
  };
  const total = tb.insertRow(); total.className = 'fn-total';
  cells(total, F.segRow('전체', pc.tc, pc.tp));
  const parents = F.sortRows([...pc.cur].map(([k, a]) => F.segRow(k, a, pc.prev.get(k))));
  for (const p of parents) {
    const tr = tb.insertRow();
    tr.dataset.key = p.name;
    const open = F.open.has(axis + '|' + p.name);
    cells(tr, { ...p, name: cd ? (open ? '▾ ' : '▸ ') + p.name : p.name });
    if (!cd) continue;
    tr.className = 'fn-click';
    tr.onclick = () => { const key = axis + '|' + p.name; if (F.open.has(key)) F.open.delete(key); else F.open.add(key); dash.draw('seg-body'); };
    if (!open) continue;
    const kidsOf = (mid) => F.sortRows([...cc.cur].filter(([k]) => parentOf.get(k) === p.name && (!md || (par.세부중분류.get(k) || '') === mid)).map(([k, a]) => ({ ...F.segRow(F.short(k), a, cc.prev.get(k)), key: k })));
    const mids = md ? F.sortRows([...mc.cur].filter(([k]) => k && par.채널중.get(k) === p.name).map(([k, a]) => ({ ...F.segRow(F.short(k), a, mc.prev.get(k)), key: k }))) : [];
    for (const m of mids) {
      const mkey = `${axis}|${m.key}`;
      const mopen = F.open.has(mkey);
      const mr = tb.insertRow(); mr.className = 'fn-mid fn-click'; mr.dataset.key = m.key;
      cells(mr, { ...m, name: (mopen ? '▾ ' : '▸ ') + m.name });
      mr.onclick = () => { if (F.open.has(mkey)) F.open.delete(mkey); else F.open.add(mkey); dash.draw('seg-body'); };
      if (mopen) for (const k of kidsOf(m.key)) { const cr = tb.insertRow(); cr.className = 'fn-child fn-child2'; cr.dataset.key = k.key; cells(cr, k); }
    }
    for (const k of kidsOf('')) { const cr = tb.insertRow(); cr.className = 'fn-child'; cr.dataset.key = k.key; cells(cr, k); }
  }
});

dash.draw('scatter', (el) => {
  el.replaceChildren();
  if (!F.ready()) { el.textContent = '—'; return; }
  const axis = dash.params().axis || '상품';
  const cd = axis === '상품' ? '상품' : '채널세부';
  const pd = axis === '상품' ? '상품군' : '채널';
  const st = F.state(), c = F.cut(st, cd);
  const parentOf = F.parents()[cd];
  // 무료미니와 상품명 없는 미니는 이 차트에서 뺍니다: 상품 점을 없애고, 세부채널 점에서도 그 몫을 뺍니다.
  // 무료미니는 이미 랜딩·완료 유저에서 빠져 있으므로 월P(점 크기)만, 상품명 없는 미니는 랜딩·완료·월P를 모두 뺍니다.
  // 상품 필터로 그 상품을 직접 고른 경우만 그대로 보여 줍니다.
  const par상품 = F.parents().상품;
  const isBlankMini = (k) => k === '(상품명 없음)' && par상품.get(k) === '미니';
  const drop = (k) => !st.product.includes(k) && (F.isFree(k) || isBlankMini(k));
  const sub = new Map();
  for (const dp of [...par상품.keys()].filter(drop)) {
    const onlyP = F.isFree(dp);
    for (const [k, a] of F.cut({ ...st, product: [dp] }, cd).cur) {
      const t = sub.get(k) ?? { L: 0, C: 0, P: 0 };
      t.P += a.P; if (!onlyP) { t.L += a.L; t.C += a.C; }
      sub.set(k, t);
    }
  }
  const pts = [...c.cur].filter(([k]) => !(cd === '상품' && drop(k)))
    .map(([k, a]) => { const t = sub.get(k) ?? { L: 0, C: 0, P: 0 }; const L = a.L - t.L; return { k, p: parentOf.get(k), L, r: F.rate(a.C - t.C, L), P: Math.max(0, a.P - t.P) }; })
    .filter((d) => d.r != null);
  if (!pts.length) { el.textContent = '—'; return; }
  const parents = axis === '상품' ? F.GROUPS : F.CHANNELS;
  const color = (p) => dash.colors[Math.max(0, parents.indexOf(p)) % dash.colors.length];
  const W = Math.max(280, el.clientWidth), H = 340, m = { t: 30, r: 16, b: 34, l: 8 };
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  // 랜딩이 아주 적은 점(기준 미만)은 전환율이 0%·100%로 튀기 쉬워 축 범위에서 빼고 위쪽 가장자리에 빈 점으로 둡니다.
  const big = pts.filter((d) => d.L >= F.CONST.MIN);
  const yTop = d3.max(big.length ? big : pts, (d) => d.r) * 1.12 || 0.01;
  pts.forEach((d) => { d.out = d.r > yTop; });
  const y = d3.scaleLinear([0, yTop], [H - m.b, m.t]).nice();
  const ya = svg.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(F.axisPct(...y.domain(), 5)).tickSize(0)).attr('font-size', null).attr('font-family', null);
  ya.select('.domain').remove();
  let lw = 0; ya.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12; ya.attr('transform', `translate(${m.l - 6},0)`);
  const xe = d3.extent(pts, (d) => d.L);
  const x = d3.scaleLog([Math.max(1, xe[0] * 0.8), xe[1] * 1.25], [m.l + 10, W - m.r - 10]);
  const rr = d3.scaleSqrt([0, d3.max(pts, (d) => d.P) || 1], [3, 18]);
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).attr('stroke', 'var(--cds-chart-grid)');
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5, '~s').tickSizeOuter(0)).attr('font-size', null).attr('font-family', null);
  const mx = d3.median(pts, (d) => d.L), my = d3.median(pts, (d) => d.r);
  svg.append('line').attr('x1', x(mx)).attr('x2', x(mx)).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 4');
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(my)).attr('y2', y(my)).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 4');
  const shown = parents.filter((p) => pts.some((d) => d.p === p));
  let lx = m.l;
  shown.forEach((p) => {
    const g = svg.append('g').attr('transform', `translate(${lx},10)`);
    g.append('circle').attr('cx', 5).attr('cy', 0).attr('r', 5).attr('fill', color(p));
    const t = g.append('text').attr('x', 14).attr('y', 4).text(p);
    lx += 14 + t.node().getComputedTextLength() + 16;
  });
  const tip = F.tip(el);
  svg.append('g').selectAll('circle').data(pts.sort((a, b) => b.P - a.P)).join('circle')
    .attr('cx', (d) => x(d.L)).attr('cy', (d) => (d.out ? m.t : y(d.r))).attr('r', (d) => (d.out ? 5 : rr(d.P)))
    .attr('fill', (d) => (d.out ? 'var(--color-panel)' : color(d.p))).attr('fill-opacity', (d) => (d.out ? 1 : 0.55)).attr('stroke-width', (d) => (d.out ? 1.5 : 1)).attr('stroke', (d) => color(d.p))
    .on('pointermove', (ev, d) => {
      F.tipLines(tip, `${F.short(d.k)} · ${d.p}`, ['랜딩 ' + F.fmt.count(d.L) + '명', '랜딩 기준 전환율(랜딩 → 청약완료) ' + F.fmt.pct(d.r), '월P ' + F.fmt.won(d.P), ...(d.out ? ['표본이 작아 축 위쪽 가장자리에 표시'] : [])]);
      const [px, py] = d3.pointer(ev, el); F.place(el, tip, px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; });
});
})();

(() => {
// ───────── 바른플랜 탭 ─────────
// 데이터: barun_auth.csv(본인인증: 일자×랜딩타입), barun_cov.csv(보장분석: 일자), barun_menu.csv(일자×메뉴), barun_click.csv(일자×버튼).
// 예전 barun_funnel.csv(두 파일을 합친 형식)만 있으면 그 파일로 두 데이터를 대신합니다. 파일이 없거나 형식이 틀려도 다른 탭은 그대로 동작합니다.
const F = window.FN;
const B = (F.B = {});
// 건수 축: 작은 수에서 0.5 같은 소수 눈금(500m)을 찍지 않습니다.
B.intTick = (v) => (Number.isInteger(v) ? d3.format('~s')(v) : '');
const pad = (n) => String(n).padStart(2, '0');
const normDate = (v) => {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return '';
};
const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s원]/g, '')); return Number.isFinite(n) ? n : 0; };
// key: 같은 값이 두 번 나오면 파일에서 뒤에 있는 행만 씁니다(같은 날을 다시 붙여도 두 배가 되지 않음).
// DB 추출 열 이름도 그대로 받습니다(왼쪽 → 오른쪽 이름으로 읽음).
const BARUN_ALIAS = { 기준일자: '일자', std_ymd: '일자', 내보험: '내보험수', 월납환산보험료합계: '월P', 월납환산보험료: '월P', 상담수: '상담건수' };
const mkLoader = (file, need, nums, key, optKey = []) => ({
  description: `${file}: 바른플랜 데이터`,
  fn: ({ answer }) => {
    try {
      const rows = d3.csvParse(String(answer).replace(/^﻿/, ''));
      const raw = rows.columns.map((c) => c.trim());
      const nameOf = (c) => (BARUN_ALIAS[c] && !raw.includes(BARUN_ALIAS[c]) ? BARUN_ALIAS[c] : c);
      const cols = raw.map(nameOf);
      const miss = need.filter((c) => !cols.includes(c));
      if (miss.length) { const out = []; out.err = `${file}에 필요한 열이 없습니다: ${miss.join(', ')}`; return out; }
      const out = [];
      for (const r of rows) {
        const o = {};
        for (const k of rows.columns) o[nameOf(k.trim())] = String(r[k] ?? '').trim();
        o.일자 = normDate(o.일자);
        if (!o.일자) continue;
        for (const c of nums) o[c] = num(o[c]);
        out.push(o);
      }
      const kk = key.concat(optKey.filter((c) => cols.includes(c)));
      const uniq = new Map();
      for (const o of out) uniq.set(kk.map((k) => o[k]).join('|'), o);
      if (uniq.size < out.length) console.warn(`${file}: 중복 행 ${out.length - uniq.size}개는 마지막 행만 썼습니다.`);
      const res = [...uniq.values()];
      return res;
    } catch (e) { const out = []; out.err = `${file}을 읽지 못했습니다: ${e.message}`; return out; }
  },
});
dash.loader('barun_funnel', mkLoader('barun_funnel.csv', ['일자', '랜딩타입', '랜딩수', '본인인증수', '내보험수', '맞춤설계수', '청약진입수', '청약완료수', '청약건수', '월P'], ['랜딩수', '본인인증수', '내보험수', '맞춤설계수', '청약진입수', '청약완료수', '청약건수', '월P'], ['일자', '랜딩타입']));
dash.loader('barun_auth', mkLoader('barun_auth.csv', ['일자', '랜딩타입', '랜딩수', '본인인증수', '내보험수'], ['랜딩수', '본인인증수', '내보험수'], ['일자', '랜딩타입']));
dash.loader('barun_cov', mkLoader('barun_cov.csv', ['일자', '내보험수', '맞춤설계수', '청약진입수', '청약완료수', '청약건수', '월P'], ['내보험수', '맞춤설계수', '청약진입수', '청약완료수', '청약건수', '월P'], ['일자'], ['랜딩타입']));
dash.loader('barun_menu', mkLoader('barun_menu.csv', ['일자', '메뉴', '진입수', '상담건수'], ['진입수', '상담건수'], ['일자', '메뉴']));
dash.loader('barun_click', mkLoader('barun_click.csv', ['일자', '버튼', '클릭수'], ['클릭수'], ['일자', '버튼']));

// 데이터 묶음(날짜별 색인)과 캐시
let cacheA = null, cacheV = null, cache = new Map();
B.data = () => {
  const fa = dash.data('barun_auth'), fv = dash.data('barun_cov'), f = dash.data('barun_funnel');
  if (fa.status !== 'ok' || fv.status !== 'ok') return null;
  // 새 파일이 없으면 예전 합본(barun_funnel.csv)으로 대신합니다.
  const legacy = f.status === 'ok' ? f.data : null;
  const A = fa.data || legacy, V = fv.data || legacy;
  const m = dash.data('barun_menu').data, c = dash.data('barun_click').data;
  if (A !== cacheA || V !== cacheV || !B.D) {
    cacheA = A; cacheV = V; cache = new Map();
    const by = new Map();
    const put = (d, k, r) => { let o = by.get(d); if (!o) { o = { a: [], v: [], m: [], c: [] }; by.set(d, o); } o[k].push(r); };
    for (const r of A || []) put(r.일자, 'a', r);
    for (const r of V || []) put(r.일자, 'v', r);
    for (const r of m || []) put(r.일자, 'm', r);
    for (const r of c || []) put(r.일자, 'c', r);
    const days = [...by.keys()].filter((d) => by.get(d).a.length || by.get(d).v.length).sort();
    const uniq = (arr, k) => { const s = []; for (const r of arr || []) if (!s.includes(r[k])) s.push(r[k]); return s; };
    B.D = { by, first: days[0] || '', last: days[days.length - 1] || '', types: uniq(A, '랜딩타입').sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })), menus: uniq(m, '메뉴'), buttons: uniq(c, '버튼').sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })),
      err: [...new Set([A?.err, V?.err, m?.err, c?.err].filter(Boolean))], missing: !A && !V, noAuth: !A, noCov: !V,
      noPlan: !!V && V.length > 0 && V.every((r) => !r.맞춤설계수) }; // 맞춤설계를 수집하지 않으면 그 단계를 뺍니다
  }
  return B.D;
};
B.memo = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };
B.state = () => {
  const D = B.data(), p = dash.params();
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  // 기간을 고르지 않았으면 이 탭 데이터 마지막 날이 속한 달(1일~마지막 날)
  let start = ok(p.start) ? p.start : D.last.slice(0, 8) + '01';
  let end = ok(p.end) ? p.end : D.last;
  if (end > D.last) end = D.last;
  if (start > end) [start, end] = [end, start];
  const n = F.days(start, end) + 1, pe = F.addDays(start, -1), ps = F.addDays(pe, -(n - 1));
  const unit = ['day', 'week', 'month'].includes(p.bunit) ? p.bunit : 'day';
  const lt = D.types.includes(p.blt) ? p.blt : '';
  return { start, end, n, ps, pe, unit, lt };
};
const ZERO = () => ({ L: 0, A: 0, MA: 0, M: 0, P: 0, E: 0, C: 0, N: 0, W: 0, cons: 0, menu: {}, click: {}, type: {} });
// 기간 합계 (a~b, 랜딩타입 lt 지정 시 그 타입만)
B.sum = (a, b, lt = '') => B.memo(`sum|${a}|${b}|${lt}`, () => {
  const o = ZERO(), by = B.D.by;
  for (let d = a; d <= b; d = F.addDays(d, 1)) {
    const x = by.get(d);
    if (!x) continue;
    // 본인인증(랜딩타입별): 랜딩 → 본인인증 → 내보험(MA)
    for (const r of x.a) {
      const t = (o.type[r.랜딩타입] ??= { L: 0, A: 0, M: 0 });
      t.L += r.랜딩수; t.A += r.본인인증수; t.M += r.내보험수;
      if (lt && r.랜딩타입 !== lt) continue;
      o.L += r.랜딩수; o.A += r.본인인증수; o.MA += r.내보험수;
    }
    // 보장분석(랜딩타입 전체): 내보험(M = 유입 수) → 맞춤설계 → 청약진입 → 청약완료, 청약건수·월P
    for (const r of x.v) { o.M += r.내보험수; o.P += r.맞춤설계수; o.E += r.청약진입수; o.C += r.청약완료수; o.N += r.청약건수; o.W += r.월P; }
    for (const r of x.m) { const t = (o.menu[r.메뉴] ??= { in: 0, cons: 0 }); t.in += r.진입수; t.cons += r.상담건수; o.cons += r.상담건수; }
    for (const r of x.c) o.click[r.버튼] = (o.click[r.버튼] ?? 0) + r.클릭수;
  }
  return o;
});
// 추이 구간: 고른 기간을 일·주(월~일)·월로 나눔. 양끝 구간은 고른 기간 안쪽만 셉니다.
B.buckets = (st) => B.memo(`bk|${st.start}|${st.end}|${st.unit}`, () => {
  const out = [];
  for (let k = F.keyOf(st.unit, st.start); k <= st.end; k = st.unit === 'month' ? F.shiftMonth(k, 1) : F.addDays(k, st.unit === 'week' ? 7 : 1)) {
    const a = k < st.start ? st.start : k, e = F.endOf(st.unit, k), b = e > st.end ? st.end : e;
    out.push({ k, a, b, part: a !== k || b !== e });
  }
  return out;
});
B.rate = (n, d) => (d > 0 ? n / d : null);
B.pct2 = d3.format('.2%');
B.won = (v) => d3.format(',')(Math.round(v)) + '원';
B.cnt = (v) => d3.format(',')(Math.round(v));
B.chg = (c, p) => (p > 0 ? c / p - 1 : null);
B.lab = (st, bk) => (st.unit === 'day' ? F.md(bk.a) : st.unit === 'month' ? `${bk.k.slice(2, 4)}.${bk.k.slice(5, 7)}` : `${F.md(bk.k)}~`);
B.head = (st, bk) => (st.unit === 'day' ? `${bk.a} (${'일월화수목금토'[new Date(Date.parse(bk.a + 'T00:00:00Z')).getUTCDay()]})` : `${bk.a} ~ ${bk.b}${bk.part ? ' · 기간 경계라 일부만' : ''}`);
B.TYPEC = (i) => F.APAL[i % F.APAL.length];

const ready = () => { const D = B.data(); return D && !D.missing && D.last ? D : null; };

dash.draw('bp-msg', (el) => {
  const D = B.data();
  if (!D) { el.textContent = '데이터를 불러오는 중입니다…'; return; }
  if (D.missing) { el.textContent = F.DATA() + 'barun_auth.csv·barun_cov.csv 파일이 없어 바른플랜 화면을 그릴 수 없습니다.'; return; }
  const warn = [...D.err];
  if (D.noAuth) warn.push('본인인증 데이터(barun_auth)가 없어 본인인증 전환율을 그리지 않습니다.');
  if (D.noCov) warn.push('보장분석 데이터(barun_cov)가 없어 유입·청약·보장분석 지표를 그리지 않습니다.');
  el.textContent = warn.join(' · ');
});
dash.draw('bp-badge', (el) => { el.textContent = '가상 데이터'; });
dash.draw('bp-period', (el) => {
  const D = ready(); if (!D) { el.textContent = ''; return; }
  const st = B.state();
  el.textContent = `${st.start} ~ ${st.end} (${st.n}일) · 비교 직전 ${st.n}일 ${F.md(st.ps)}~${F.md(st.pe)} · 데이터 ${D.first} ~ ${D.last}`;
});

// KPI
const KPI = {
  consult: { v: (o) => o.cons, fmt: B.cnt, sub: (o) => `상담 전환율 ${o.M ? B.pct2(o.cons / o.M) : '—'} (상담 ÷ 유입)` },
  inflow: { v: (o) => o.M, fmt: B.cnt, sub: (o) => `랜딩페이지 ${B.cnt(o.L)} 중 내보험 도달 ${o.L ? B.pct2(o.MA / o.L) : '—'}` },
  subs: { v: (o) => o.N, fmt: B.cnt, sub: (o) => `청약전환율 ${o.M ? B.pct2(o.N / o.M) : '—'} (청약 건수 ÷ 내보험)` },
  prem: { v: (o) => o.W, fmt: B.won, sub: (o) => `건당 ${o.N ? B.won(o.W / o.N) : '—'}` },
};
dash.draw('bp-kpi', (el) => {
  const D = ready(); if (!D) { el.textContent = '—'; return; }
  const st = B.state(), k = KPI[el.dataset.k];
  if (D.noCov && el.dataset.k !== 'consult') { el.textContent = '—'; return; } // 보장분석 데이터 없음
  el.textContent = k.fmt(k.v(B.sum(st.start, st.end)));
});
dash.draw('bp-kpi-foot', (el) => {
  const D = ready(); if (!D) { el.textContent = ''; return; }
  if (D.noCov && el.dataset.k !== 'consult') { el.textContent = ''; return; }
  const st = B.state(), k = KPI[el.dataset.k], c = B.sum(st.start, st.end), p = B.sum(st.ps, st.pe);
  const ch = st.ps >= D.first ? B.chg(k.v(c), k.v(p)) : null;
  el.replaceChildren();
  const b = document.createElement('b');
  b.textContent = ch == null ? '—' : F.fmt.chg(ch);
  if (ch > 0) b.className = 'fn-up'; else if (ch < 0) b.className = 'fn-down';
  el.append(b, document.createTextNode(` 직전 ${st.n}일 대비`), document.createElement('br'), document.createTextNode(k.sub(c)));
});

// 범례
const LEG = {
  consult: () => [['bar', 'var(--bp-accent)', '상담 건수 (막대·왼쪽 축)', '상담 건수'], ['line', 'var(--bp-orange)', '상담 전환율 (선·오른쪽 축)', '상담 전환율']],
  subs: () => [['bar', 'var(--color-ok)', '청약 건수 (막대·왼쪽 축)', '청약 건수'], ['line', 'var(--bp-purple)', '월P (선·오른쪽 축)', '월P']],
};
dash.draw('bp-legend', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const k = el.dataset.k;
  const mk = (tag, kind, c, t) => { const s = document.createElement(tag); s.className = 'k'; const i = document.createElement('i'); i.className = 'sw' + (kind === 'bar' ? ' bar' : ''); i.style.background = c; s.append(i, document.createTextNode(t)); return s; };
  if (LEG[k]) { el.append(...LEG[k]().map(([kind, c, t, id]) => F.legendBtn('b-' + k, id, t, { cls: 'sw' + (kind === 'bar' ? ' bar' : ''), c }))); return; }
  if (k === 'auth') el.append(...D.types.map((t, i) => F.legendBtn('b-auth', t, t, { cls: 'sw', c: B.TYPEC(i) })));
});

// 공통 시계열 차트: 막대(왼쪽 축) + 선(오른쪽 축) 또는 선 여러 개
B.chart = (el, o) => {
  el.replaceChildren();
  if (o.hideKey) { // 범례에서 숨긴 계열 빼기
    const hid = F.hidden(o.hideKey);
    o = { ...o, lines: o.lines.filter((l) => !hid.has(l.name)) };
    if (o.bars && hid.has(o.bars.name)) { o.bars = null; if (o.right) { o.right = false; o.fmtL = o.fmtR; o.zero = o.rightZero; } }
  }
  const st = o.st, bks = o.bks, n = bks.length;
  if (!n) { el.textContent = '—'; return; }
  const W = Math.max(240, el.clientWidth), H = o.H || 220, TK = H < 200 ? 3 : 4;
  const m = { t: 14, r: o.right ? 56 : 14, b: 24, l: 44 };
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  const yAxis = (vals, zero, minSpanRatio) => {
    const v = vals.filter((x) => x != null && Number.isFinite(x));
    if (!v.length) return d3.scaleLinear([0, 1], [H - m.b, m.t]);
    let [lo, hi] = d3.extent(v);
    if (zero) { lo = 0; hi = hi * 1.1 || 1; }
    else { const sp = Math.max((hi - lo) * 1.5, hi * (minSpanRatio ?? 0.4)); const mid = (hi + lo) / 2; lo = Math.max(0, mid - sp / 2); hi = mid + sp / 2; if (hi > 1 && d3.max(v) <= 1) { lo = Math.max(0, lo - (hi - 1)); hi = 1; } }
    return d3.scaleLinear([lo, hi], [H - m.b, m.t]).nice(TK);
  };
  const yL = yAxis([...(o.bars ? o.bars.vals : []), ...(o.right ? [] : o.lines.flatMap((l) => l.vals))], !!o.bars || o.zero);
  const yR = o.right ? yAxis(o.lines.flatMap((l) => l.vals), !!o.rightZero) : null;
  // 축 폭
  const axL = svg.append('g').call(d3.axisLeft(yL).ticks(TK).tickFormat(o.fmtL).tickSize(0)).attr('font-size', null).attr('font-family', null);
  axL.select('.domain').remove();
  let lw = 0; axL.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
  m.l = lw + 12; axL.attr('transform', `translate(${m.l - 6},0)`);
  if (yR) {
    const axR = svg.append('g').call(d3.axisRight(yR).ticks(TK).tickFormat(o.fmtR).tickSize(0)).attr('font-size', null).attr('font-family', null);
    axR.select('.domain').remove();
    let rw = 0; axR.selectAll('text').each(function () { rw = Math.max(rw, this.getComputedTextLength()); });
    m.r = rw + 12; axR.attr('transform', `translate(${W - m.r + 6},0)`);
  }
  const x = d3.scaleBand(d3.range(n), [m.l, W - m.r]).paddingInner(o.bars ? 0.3 : 0).paddingOuter(0.15);
  const cx = (i) => x(i) + x.bandwidth() / 2;
  svg.insert('g', ':first-child').selectAll('line').data(yL.ticks(TK)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => yL(d)).attr('y2', (d) => yL(d)).attr('stroke', 'var(--cds-chart-grid)');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - m.l - m.r) / 58))));
  const xa = svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(d3.range(n).filter((i) => (n - 1 - i) % every === 0)).tickFormat((i) => B.lab(st, bks[i])).tickSizeOuter(0)).attr('font-size', null).attr('font-family', null);
  xa.select('.domain').attr('stroke', 'var(--color-border-line)');
  F.fitTicks(xa, W);
  if (o.bars) {
    svg.append('g').selectAll('rect').data(o.bars.vals.map((v, i) => [v, i]).filter(([v]) => v != null)).join('rect')
      .attr('x', ([, i]) => x(i)).attr('width', x.bandwidth()).attr('y', ([v]) => yL(v)).attr('height', ([v]) => Math.max(0, yL(0) - yL(v))).attr('rx', Math.min(3, x.bandwidth() / 3))
      .attr('fill', o.bars.color).attr('fill-opacity', ([, i]) => (bks[i].part ? 0.45 : 0.9));
  }
  const yy = yR || yL;
  for (const l of o.lines) {
    const ln = d3.line().defined((v) => v != null).x((_, i) => cx(i)).y((v) => yy(v));
    svg.append('path').attr('d', ln(l.vals)).attr('fill', 'none').attr('stroke', l.color).attr('stroke-width', l.w || 2).attr('stroke-opacity', l.dim ? 0.22 : 1).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
    if (n <= 35) svg.append('g').selectAll('circle').data(l.vals.map((v, i) => [v, i]).filter(([v]) => v != null)).join('circle').attr('cx', ([, i]) => cx(i)).attr('cy', ([v]) => yy(v)).attr('r', l.dim ? 1.5 : 2.5).attr('fill', l.color).attr('fill-opacity', l.dim ? 0.3 : 1);
  }
  const tip = F.tip(el);
  const guide = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '3 3').attr('visibility', 'hidden');
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev) => {
      const px = d3.pointer(ev)[0];
      const i = Math.max(0, Math.min(n - 1, Math.floor((px - m.l - x.step() * x.paddingOuter()) / x.step())));
      guide.attr('x1', cx(i)).attr('x2', cx(i)).attr('visibility', 'visible');
      const lines = [];
      if (o.bars) lines.push(`${o.bars.name} ${o.bars.vals[i] == null ? '—' : o.fmtBarTip(o.bars.vals[i])}`);
      for (const l of o.lines) lines.push(`${l.name} ${l.vals[i] == null ? '—' : (o.fmtLineTip || o.fmtR || o.fmtL)(l.vals[i])}${l.note ? l.note(i) : ''}`);
      F.tipLines(tip, B.head(st, bks[i]), lines);
      const [qx, qy] = d3.pointer(ev, el); F.place(el, tip, qx, qy);
    })
    .on('pointerleave', () => { tip.hidden = true; guide.attr('visibility', 'hidden'); });
};
const pctTick = (s) => (v) => d3.format(s)(v);
dash.draw('bp-chart', (el) => {
  const D = ready(); if (!D) { el.replaceChildren(); el.textContent = '—'; return; }
  const st = B.state(), bks = B.buckets(st), k = el.dataset.k;
  const S = bks.map((b) => B.sum(b.a, b.b));
  if (k === 'inflow') {
    B.chart(el, { st, bks, lines: [{ name: '유입(내보험 방문)', vals: S.map((s) => s.M), color: 'var(--bp-accent)', w: 2.5 }], zero: true, fmtL: B.intTick, fmtLineTip: (v) => B.cnt(v) + '명' });
  } else if (k === 'consult') {
    B.chart(el, { st, bks, hideKey: 'b-consult', bars: { name: '상담 건수', vals: S.map((s) => s.cons), color: 'var(--bp-accent)' }, fmtBarTip: (v) => B.cnt(v) + '건',
      lines: [{ name: '상담 전환율', vals: S.map((s) => B.rate(s.cons, s.M)), color: 'var(--bp-orange)' }], right: true, fmtL: B.intTick, fmtR: pctTick('.1%'), fmtLineTip: B.pct2 });
  } else if (k === 'subs') {
    B.chart(el, { st, bks, hideKey: 'b-subs', bars: { name: '청약 건수', vals: S.map((s) => s.N), color: 'var(--color-ok)' }, fmtBarTip: (v) => B.cnt(v) + '건',
      lines: [{ name: '월P', vals: S.map((s) => s.W), color: 'var(--bp-purple)' }], right: true, rightZero: true, fmtL: B.intTick, fmtR: (v) => (v >= 1e8 ? d3.format('.1f')(v / 1e8) + '억' : d3.format('~s')(v / 1e4) + '만'), fmtLineTip: B.won });
  } else if (k === 'auth') {
    const lines = D.types.map((t, i) => ({ name: t, color: B.TYPEC(i), dim: !!st.lt && st.lt !== t, w: st.lt === t ? 3 : 2,
      vals: S.map((s) => (s.type[t] ? B.rate(s.type[t].M, s.type[t].L) : null)) }));
    lines.sort((a, b) => (a.dim === b.dim ? 0 : a.dim ? -1 : 1)); // 강조한 선을 위에
    B.chart(el, { st, bks, lines, H: 260, hideKey: 'b-auth', fmtL: pctTick('.0%'), fmtLineTip: B.pct2 });
  } else if (k.startsWith('r-')) {
    const f = { 'r-plan': (s) => B.rate(s.P, s.M), 'r-entry': (s) => (D.noPlan ? B.rate(s.E, s.M) : B.rate(s.E, s.P)), 'r-done': (s) => B.rate(s.C, s.E), 'r-conv': (s) => B.rate(s.N, s.M) }[k];
    const vals = S.map(f);
    const hi = d3.max(vals.filter((v) => v != null)) || 0;
    B.chart(el, { st, bks, H: 150, lines: [{ name: el.closest('.fn-card').querySelector('.fn-card-title').firstChild.textContent.trim(), vals, color: 'var(--bp-accent)' }], fmtL: pctTick(hi < 0.1 ? '.1%' : '.0%'), fmtLineTip: B.pct2 });
  }
});

// 상담 전환율(메뉴별)
dash.draw('bp-menu', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = B.state(), c = B.sum(st.start, st.end), p = B.sum(st.ps, st.pe);
  const rows = D.menus.map((mn) => { const a = c.menu[mn] || { in: 0, cons: 0 }, b = p.menu[mn]; return { mn, r: B.rate(a.cons, a.in), a, pr: b ? B.rate(b.cons, b.in) : null }; });
  const mx = d3.max(rows, (r) => r.r) || 1;
  const box = document.createElement('div'); box.className = 'fn-bp-rows';
  for (const r of rows) {
    const row = document.createElement('div'); row.className = 'fn-bp-row';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = r.mn;
    const bar = document.createElement('span'); bar.className = 'bar'; const i = document.createElement('i'); i.style.width = `${((r.r || 0) / mx) * 100}%`; bar.append(i);
    const v = document.createElement('span'); v.className = 'v';
    const bb = document.createElement('b'); bb.textContent = r.r == null ? '—' : B.pct2(r.r);
    const sm = document.createElement('small');
    const d = r.r != null && r.pr != null && st.ps >= D.first ? r.r - r.pr : null;
    sm.textContent = `상담 ${B.cnt(r.a.cons)} / 진입 ${B.cnt(r.a.in)}${d == null ? '' : ` · ${F.fmt.pp(d)}`}`;
    v.append(bb, sm); row.append(nm, bar, v); box.append(row);
  }
  el.append(box);
});
// 버튼 클릭 히트맵
dash.draw('bp-heat', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = B.state(), c = B.sum(st.start, st.end);
  const tot = d3.sum(D.buttons, (b) => c.click[b] || 0) || 1, mx = d3.max(D.buttons, (b) => c.click[b] || 0) || 1;
  const heat = d3.scaleSequential([0, 1], d3.interpolateRgb('rgba(47,111,216,0.08)', 'rgba(47,111,216,0.95)'));
  const box = document.createElement('div'); box.className = 'fn-bp-heat';
  const order = [...D.buttons].sort((a, b) => (c.click[b] || 0) - (c.click[a] || 0) || a.localeCompare(b, 'ko')); // 많이 눌린 순
  for (const b of order) {
    const v = c.click[b] || 0, t = v / mx;
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = b;
    const cell = document.createElement('span'); cell.className = 'cell'; cell.style.background = heat(t); cell.style.color = t > 0.55 ? '#fff' : 'var(--color-fg)';
    cell.title = `${b}: ${B.cnt(v)}건 (${d3.format('.1%')(v / tot)})`;
    const bb = document.createElement('b'); bb.textContent = `${B.cnt(v)}건`;
    const sp = document.createElement('span'); sp.textContent = d3.format('.1%')(v / tot);
    cell.append(bb, sp); box.append(nm, cell);
  }
  el.append(box);
});
// 랜딩 타입 선택
dash.draw('bp-ltype', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = B.state();
  const mk = (val, text, color) => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', String(st.lt === val));
    if (color) { const i = document.createElement('i'); i.style.background = color; b.append(i); }
    b.append(document.createTextNode(text)); b.onclick = () => dash.setParams({ blt: val || null }); return b;
  };
  el.append(mk('', '전체'), ...D.types.map((t, i) => mk(t, t, B.TYPEC(i))));
});
// 퍼널(본인인증·보장분석)
dash.draw('bp-funnel', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = B.state(), k = el.dataset.k;
  const s = k === 'auth' ? B.sum(st.start, st.end, st.lt) : B.sum(st.start, st.end);
  const steps = k === 'auth' ? [['랜딩페이지', s.L], ['본인인증', s.A], ['내보험', s.MA]] : [['내보험', s.M], ...(D.noPlan ? [] : [['맞춤설계', s.P]]), ['청약진입', s.E], ['청약완료', s.C]];
  if (k === 'cov') { // 맞춤설계가 없으면 설계 전환율 카드를 숨기고 청약진입율 분모를 내보험으로
    document.querySelectorAll('[data-bp-plan]').forEach((c) => { c.hidden = D.noPlan; });
    document.querySelectorAll('[data-bp-entry-sub]').forEach((c) => { c.textContent = D.noPlan ? '(청약진입 ÷ 내보험)' : '(청약진입 ÷ 맞춤설계)'; });
  }
  const mx = d3.max(steps, (x) => x[1]) || 1;
  const box = document.createElement('div'); box.className = 'fn-bp-fun';
  const title = document.createElement('div'); title.className = 'fn-card-title'; title.textContent = k === 'auth' ? `${st.lt || '전체'} · 랜딩페이지 › 본인인증 › 내보험` : steps.map((x) => x[0]).join(' › ');
  box.append(title);
  steps.forEach(([nm, v], i) => {
    if (i) {
      const g = document.createElement('div'); g.className = 'fn-bp-fgap';
      const r = B.rate(v, steps[i - 1][1]);
      g.append(document.createElement('span'));
      const t = document.createElement('span'); t.innerHTML = '↓ '; const b = document.createElement('b'); b.textContent = r == null ? '—' : B.pct2(r); t.append(b, document.createTextNode(` ${steps[i - 1][0]} → ${nm}`));
      if (r != null && r > 1) { const w = document.createElement('span'); w.className = 'fn-bp-warn'; w.textContent = ` · ${nm}이 앞 단계보다 많음(집계 기준 확인 필요)`; t.append(w); }
      g.append(t);
      box.append(g);
    }
    const row = document.createElement('div'); row.className = 'fn-bp-fstep';
    const a = document.createElement('span'); a.className = 'nm'; a.textContent = nm;
    const bar = document.createElement('span'); bar.className = 'bar'; const ii = document.createElement('i'); ii.style.width = `${Math.max(0.5, (v / mx) * 100)}%`;
    if (k === 'auth' && st.lt) ii.style.background = B.TYPEC(D.types.indexOf(st.lt));
    bar.append(ii);
    const c = document.createElement('span'); c.className = 'v'; c.textContent = B.cnt(v);
    row.append(a, bar, c); box.append(row);
  });
  const tot = document.createElement('div'); tot.className = 'fn-bp-ftotal';
  const last = k === 'auth' ? steps[steps.length - 1] : ['청약 건수', s.N]; // 보장분석은 실제 청약 건수 기준
  const b = document.createElement('b'); b.textContent = B.rate(last[1], steps[0][1]) == null ? '—' : B.pct2(last[1] / steps[0][1]);
  tot.append(document.createTextNode(`전체 전환율 (${last[0]} ÷ ${steps[0][0]}) `), b);
  if (k === 'cov') tot.append(document.createTextNode(` · 청약 건수 ${B.cnt(s.N)}건`));
  box.append(tot);
  el.append(box);
});
})();

(() => {
// ───────── 라플피드 탭 (가상 데이터) ─────────
// 데이터(모두 선택, 없으면 이 탭만 '데이터 없음'):
//   rf_contents.csv 콘텐츠ID·제목·해시태그(쉼표로 구분)·게시일 / rf_views.csv 일자·콘텐츠ID·조회수·조회자수
//   rf_daily.csv 일자·방문자수·콘텐츠조회자수·콘텐츠조회수 / rf_inflow.csv 일자·유입경로·방문수·콘텐츠조회수·CTA클릭수·상품랜딩수·청약완료수
//   rf_revisit.csv 일자(첫 방문일)·신규방문자수·재방문2일·재방문5일·재방문7일·재방문30일(아직 N일이 안 지났으면 빈칸)
//   rf_demo.csv 일자·연령대·성별·조회자수·조회수 / rf_tags.csv 분류·해시태그
const F = window.FN, B = F.B;
const pad = (n) => String(n).padStart(2, '0');
const normDate = (v) => {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return '';
};
const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const numOrNull = (v) => (String(v ?? '').trim() === '' ? null : num(v));
// 같은 키가 두 번 나오면 뒤 행만 씁니다.
const mk = (file, need, nums, key, { date = '일자', blank = false } = {}) => ({
  description: `${file}: 라플피드 데이터`,
  fn: ({ answer }) => {
    try {
      const rows = d3.csvParse(String(answer).replace(/^\uFEFF/, ''));
      const cols = rows.columns.map((c) => c.trim());
      const miss = need.filter((c) => !cols.includes(c));
      if (miss.length) { const out = []; out.err = `${file}에 필요한 열이 없습니다: ${miss.join(', ')}`; return out; }
      const uniq = new Map();
      for (const r of rows) {
        const o = {};
        for (const k of rows.columns) o[k.trim()] = String(r[k] ?? '').trim();
        if (date) { o[date] = normDate(o[date]); if (!o[date]) continue; }
        for (const c of nums) o[c] = blank ? numOrNull(o[c]) : num(o[c]);
        uniq.set(key.map((k) => o[k]).join('|'), o);
      }
      return [...uniq.values()];
    } catch (e) { const out = []; out.err = `${file}을 읽지 못했습니다: ${e.message}`; return out; }
  },
});
dash.loader('rf_contents', mk('rf_contents.csv', ['콘텐츠ID', '제목', '해시태그'], [], ['콘텐츠ID'], { date: null }));
dash.loader('rf_views', mk('rf_views.csv', ['일자', '콘텐츠ID', '조회수', '조회자수'], ['조회수', '조회자수'], ['일자', '콘텐츠ID']));
dash.loader('rf_daily', mk('rf_daily.csv', ['일자', '방문자수', '콘텐츠조회자수', '콘텐츠조회수'], ['방문자수', '콘텐츠조회자수', '콘텐츠조회수'], ['일자']));
dash.loader('rf_inflow', mk('rf_inflow.csv', ['일자', '유입경로', '방문수', '콘텐츠조회수', 'CTA클릭수', '상품랜딩수', '청약완료수'], ['방문수', '콘텐츠조회수', 'CTA클릭수', '상품랜딩수', '청약완료수'], ['일자', '유입경로']));
dash.loader('rf_revisit', mk('rf_revisit.csv', ['일자', '신규방문자수', '재방문2일', '재방문5일', '재방문7일', '재방문30일'], ['신규방문자수', '재방문2일', '재방문5일', '재방문7일', '재방문30일'], ['일자'], { blank: true }));
dash.loader('rf_demo', mk('rf_demo.csv', ['일자', '연령대', '성별', '조회자수', '조회수'], ['조회자수', '조회수'], ['일자', '연령대', '성별']));
dash.loader('rf_tags', mk('rf_tags.csv', ['분류', '해시태그'], [], ['해시태그'], { date: null }));

const IDS = ['rf_contents', 'rf_views', 'rf_daily', 'rf_inflow', 'rf_revisit', 'rf_demo', 'rf_tags'];
const REV = [2, 5, 7, 30];
const REVC = ['#7FB8AE', '#1FA3B8', 'var(--bp-accent)', '#8E5BD8'];
const SEXC = { 남: '#2F6FD8', 여: '#E0567A' };
const tagsOf = (s) => String(s || '').split(/[,|]/).map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : '#' + t));
const R = (F.R = {});
let ref = null, cache = new Map();
R.memo = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };
R.data = () => {
  const g = IDS.map((id) => dash.data(id));
  if (g.some((x) => x.status !== 'ok')) return null;
  const [C, V, Dd, I, Rv, G, T] = g.map((x) => x.data);
  const key = g.map((x) => x.data);
  if (ref && key.every((x, i) => x === ref[i]) && R.D) return R.D;
  ref = key; cache = new Map();
  const by = new Map();
  const put = (d, k, r) => { let o = by.get(d); if (!o) { o = { v: [], f: [], d: [], r: [], g: [] }; by.set(d, o); } o[k].push(r); };
  for (const r of V || []) put(r.일자, 'v', r);
  for (const r of I || []) put(r.일자, 'f', r);
  for (const r of Dd || []) put(r.일자, 'd', r);
  for (const r of Rv || []) put(r.일자, 'r', r);
  for (const r of G || []) put(r.일자, 'g', r);
  const days = [...by.keys()].filter((d) => { const o = by.get(d); return o.d.length || o.f.length || o.v.length; }).sort();
  const contents = new Map();
  for (const r of C || []) contents.set(r.콘텐츠ID, { id: r.콘텐츠ID, title: r.제목, tags: tagsOf(r.해시태그), pub: normDate(r.게시일) });
  const tagCat = new Map(), cats = [];
  for (const r of T || []) { const t = tagsOf(r.해시태그)[0]; if (!t) continue; tagCat.set(t, r.분류); if (!cats.includes(r.분류)) cats.push(r.분류); }
  const uniq = (arr, k) => { const s = []; for (const r of arr || []) if (!s.includes(r[k])) s.push(r[k]); return s; };
  const AGE = ['10대', '20대', '30대', '40대', '50대', '60대 이상'];
  const ages = uniq(G, '연령대').sort((a, b) => (AGE.indexOf(a) + 1 || 99) - (AGE.indexOf(b) + 1 || 99) || a.localeCompare(b, 'ko'));
  R.D = { by, first: days[0] || '', last: days[days.length - 1] || '', contents, tagCat, cats, paths: uniq(I, '유입경로'), ages,
    err: [...new Set([C, V, Dd, I, Rv, G, T].map((x) => x?.err).filter(Boolean))],
    hasUnc: [...contents.values()].some((c) => c.tags.some((t) => !tagCat.has(t))), missing: !Dd && !I && !V, has: { c: !!C, v: !!V, d: !!Dd, f: !!I, r: !!Rv, g: !!G, t: !!T } };
  return R.D;
};
const ready = () => { const D = R.data(); return D && !D.missing && D.last ? D : null; };
// 해시태그의 대분류(rf_tags.csv에 없으면 '미분류')
R.catOf = (t) => R.D.tagCat.get(t) || '미분류';
const catOrder = () => [...R.D.cats, ...(R.D.hasUnc ? ['미분류'] : [])];
R.state = () => {
  const D = R.data(), p = dash.params();
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  // 기간을 고르지 않았으면 이 탭 데이터 마지막 날이 속한 달(1일~마지막 날)
  let start = ok(p.start) ? p.start : D.last.slice(0, 8) + '01';
  let end = ok(p.end) ? p.end : D.last;
  if (end > D.last) end = D.last;
  if (start > end) [start, end] = [end, start];
  const n = F.days(start, end) + 1, pe = F.addDays(start, -1), ps = F.addDays(pe, -(n - 1));
  const unit = ['day', 'week', 'month'].includes(p.runit) ? p.runit : 'day';
  const path = D.paths.includes(p.rpath) ? p.rpath : '';
  const tag = p.rtag || '';
  const cat = catOrder().includes(p.rtcat) ? p.rtcat : '';
  const dm = ['v', 'u', 'p'].includes(p.rdm) ? p.rdm : 'v';
  return { start, end, n, ps, pe, unit, path, tag, cat, dm, prevOk: ps >= D.first };
};
const Z5 = () => ({ n: 0, cv: 0, cta: 0, land: 0, done: 0 });
// 기간 합계(a~b). path를 주면 퍼널(F)은 그 경로만
R.sum = (a, b, path = '') => R.memo(`s|${a}|${b}|${path}`, () => {
  const o = { vis: 0, cu: 0, cv: 0, paths: {}, F: Z5(), views: new Map(), tags: new Map(), cats: new Map(), demo: {}, rev: {} };
  for (const N of REV) o.rev[N] = { num: 0, den: 0 };
  const D = R.D;
  for (let d = a; d <= b; d = F.addDays(d, 1)) {
    const x = D.by.get(d);
    if (!x) continue;
    for (const r of x.d) { o.vis += r.방문자수; o.cu += r.콘텐츠조회자수; o.cv += r.콘텐츠조회수; }
    for (const r of x.f) {
      const t = (o.paths[r.유입경로] ??= Z5());
      const add = (z) => { z.n += r.방문수; z.cv += r.콘텐츠조회수; z.cta += r.CTA클릭수; z.land += r.상품랜딩수; z.done += r.청약완료수; };
      add(t); if (!path || r.유입경로 === path) add(o.F);
    }
    for (const r of x.v) {
      const c = o.views.get(r.콘텐츠ID) || { v: 0, u: 0 }; c.v += r.조회수; c.u += r.조회자수; o.views.set(r.콘텐츠ID, c);
      const ct = D.contents.get(r.콘텐츠ID);
      for (const t of ct ? ct.tags : []) { const z = o.tags.get(t) || { v: 0, ids: new Set() }; z.v += r.조회수; z.ids.add(r.콘텐츠ID); o.tags.set(t, z); }
      // 대분류: 그 분류 해시태그가 하나라도 붙은 콘텐츠의 조회수(콘텐츠당 한 번만)
      for (const k of new Set((ct ? ct.tags : []).map(R.catOf))) { const z = o.cats.get(k) || { v: 0, ids: new Set() }; z.v += r.조회수; z.ids.add(r.콘텐츠ID); o.cats.set(k, z); }
    }
    for (const r of x.r) for (const N of REV) { const v = r['재방문' + N + '일']; if (v == null) continue; o.rev[N].num += v; o.rev[N].den += r.신규방문자수; }
    for (const r of x.g) { const z = (o.demo[r.연령대 + '|' + r.성별] ??= { u: 0, v: 0 }); z.u += r.조회자수; z.v += r.조회수; }
  }
  return o;
});
const rate = (n, d) => (d > 0 ? n / d : null);
const pct1 = d3.format('.1%'), pct2 = B.pct2, cnt = B.cnt, f2 = d3.format('.2f');
const el$ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const deltaB = (v, kind) => {
  const b = el$('b', null, v == null ? '—' : kind === 'pp' ? F.fmt.pp(v) : kind === 'abs' ? (v > 0 ? '+' : v < 0 ? '−' : '') + f2(Math.abs(v)) + '편' : F.fmt.chg(v));
  if (v > 0) b.className = 'fn-up'; else if (v < 0) b.className = 'fn-down';
  return b;
};
// 같은 탭 안에서만 쓰는 필터(유입경로·해시태그)는 기간과 함께 비웁니다.
dash.draw('rf-msg', (el) => {
  const D = R.data();
  if (!D) { el.textContent = '데이터를 불러오는 중입니다…'; return; }
  if (D.missing) { el.textContent = F.DATA() + 'rf_*.csv 파일이 없어 라플피드 화면을 그릴 수 없습니다.'; return; }
  const w = [...D.err];
  const name = { c: 'rf_contents', v: 'rf_views', d: 'rf_daily', f: 'rf_inflow', r: 'rf_revisit', g: 'rf_demo', t: 'rf_tags' };
  const miss = Object.entries(D.has).filter(([, v]) => !v).map(([k]) => name[k]);
  if (miss.length) w.push(`없는 파일: ${miss.join(', ')} — 해당 영역은 비워 둡니다.`);
  el.textContent = w.join(' · ');
});
dash.draw('rf-period', (el) => {
  const D = ready(); if (!D) { el.textContent = ''; return; }
  const st = R.state();
  el.textContent = `${st.start} ~ ${st.end} (${st.n}일) · 비교 직전 ${st.n}일 ${F.md(st.ps)}~${F.md(st.pe)} · 데이터 ${D.first} ~ ${D.last}`;
});

// KPI
const KPI = {
  vis: { v: (o) => o.vis, fmt: (v) => cnt(v) + '명', sub: (o) => `콘텐츠 조회 전환 ${o.vis ? pct1(o.cu / o.vis) : '—'} (조회자 ÷ 방문자)` },
  views: { v: (o) => o.cv, fmt: (v) => cnt(v) + '회', sub: (o) => `조회자 ${cnt(o.cu)}명` },
  per: { v: (o) => rate(o.cv, o.cu), fmt: (v) => f2(v) + '편', kind: 'abs', sub: (o) => `조회 ${cnt(o.cv)} ÷ 조회자 ${cnt(o.cu)}` },
  rev7: { v: (o) => rate(o.rev[7].num, o.rev[7].den), fmt: pct1, kind: 'pp', sub: (o) => `신규 ${cnt(o.rev[7].den)}명 중 ${cnt(o.rev[7].num)}명` },
};
dash.draw('rf-kpi', (el) => {
  const D = ready(); if (!D) { el.textContent = '—'; return; }
  const st = R.state(), k = KPI[el.dataset.k], v = k.v(R.sum(st.start, st.end));
  el.textContent = v == null ? '—' : k.fmt(v);
});
dash.draw('rf-kpi-foot', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), k = KPI[el.dataset.k], c = R.sum(st.start, st.end), p = R.sum(st.ps, st.pe);
  const cv = k.v(c), pv = k.v(p);
  const d = !st.prevOk || cv == null || pv == null ? null : k.kind ? cv - pv : B.chg(cv, pv);
  el.append(deltaB(d, k.kind), document.createTextNode(` 직전 ${st.n}일 대비`), el$('br'), document.createTextNode(k.sub(c)));
});

// 선택한 해시태그 표시
dash.draw('rf-tagsel', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(); if (!st.tag) return;
  const b = el$('button', 'fn-rf-tagchip'); b.type = 'button';
  b.append(document.createTextNode(`${st.tag} 콘텐츠만 보는 중`), el$('span', null, '선택 해제 ✕'));
  b.onclick = () => dash.setParams({ rtag: null });
  el.append(b);
});
// Top 100
const rankOf = (o) => [...o.views.entries()].sort((a, b) => b[1].v - a[1].v || a[0].localeCompare(b[0]));
dash.draw('rf-top', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), c = R.sum(st.start, st.end), p = R.sum(st.ps, st.pe);
  const flt = ([id]) => !st.tag || (D.contents.get(id)?.tags || []).includes(st.tag);
  const cur = rankOf(c).filter(flt).slice(0, 100);
  const prev = new Map(rankOf(p).filter(flt).map(([id], i) => [id, i + 1]));
  if (!cur.length) { const tr = el$('tr'); const td = el$('td', 'fn-na', '선택 기간에 조회된 콘텐츠가 없습니다.'); td.colSpan = 4; tr.append(td); el.append(tr); return; }
  cur.forEach(([id, z], i) => {
    const ct = D.contents.get(id) || { title: id, tags: [] };
    const tr = el$('tr');
    tr.append(el$('td', 'fn-rf-rank', String(i + 1)));
    const td = el$('td', 'fn-rf-ttl'); td.append(el$('div', 'fn-rf-t', ct.title));
    const tg = el$('div', 'fn-rf-ttags');
    for (const t of ct.tags) { const b = el$('button', t === st.tag ? 'on' : '', t); b.type = 'button'; b.onclick = () => dash.setParams({ rtag: st.tag === t ? null : t }); tg.append(b); }
    td.append(tg); tr.append(td);
    tr.append(el$('td', null, cnt(z.v)));
    const pr = prev.get(id), d = el$('td', 'fn-rf-mv');
    if (!st.prevOk) d.textContent = '—';
    else if (!pr) { d.textContent = 'NEW'; d.classList.add('new'); }
    else if (pr === i + 1) d.textContent = '–';
    else { d.textContent = (pr > i + 1 ? '▲' : '▼') + Math.abs(pr - (i + 1)); d.classList.add(pr > i + 1 ? 'fn-up' : 'fn-down'); }
    tr.append(d); el.append(tr);
  });
});
// 해시태그 순위: 대분류 순위 → 분류를 누르면 그 분류 안의 해시태그 순위
const tagRank = (o, cat) => [...o.tags.entries()].filter(([t]) => !cat || R.catOf(t) === cat).sort((a, b) => b[1].v - a[1].v || a[0].localeCompare(b[0], 'ko'));
const catRank = (o) => catOrder().map((k) => [k, o.cats.get(k) || { v: 0, ids: new Set() }]).sort((a, b) => b[1].v - a[1].v || catOrder().indexOf(a[0]) - catOrder().indexOf(b[0]));
// 같은 값은 같은 순위(1, 1, 3 …)
const ranks = (rows) => { let r = 0, prev = null; return rows.map(([, z], i) => { if (z.v !== prev) { r = i + 1; prev = z.v; } return r; }); };
dash.draw('rf-tags', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), c = R.sum(st.start, st.end), p = R.sum(st.ps, st.pe);
  const box = el$('div', 'fn-rf-tags');
  const addRow = (cls, onclick, rk, nmEl, frac, vEl, dvEl) => {
    const row = el$('button', 'fn-rf-tag' + cls); row.type = 'button'; row.onclick = onclick;
    const bar = el$('span', 'bar'); const ii = el$('i'); ii.style.width = `${Math.max(0, frac) * 100}%`; bar.append(ii);
    row.append(el$('span', 'rk', rk), nmEl, bar, vEl, dvEl); box.append(row);
  };
  if (!st.cat) {
    const rows = catRank(c), rk = ranks(rows), mx = (rows.length && rows[0][1].v) || 1;
    rows.forEach(([k, z], i) => {
      const nTag = [...D.tagCat.values()].filter((x) => x === k).length || [...c.tags.keys()].filter((t) => R.catOf(t) === k).length;
      const nm = el$('span', 'nm', k + ' ›'); nm.append(el$('small', null, `해시태그 ${nTag}개 · 콘텐츠 ${z.ids.size}개`));
      const pv = p.cats.get(k)?.v || 0;
      const v = el$('span', 'v'); v.append(el$('b', null, cnt(z.v)), el$('small', null, c.cv ? `조회의 ${pct1(z.v / c.cv)}` : ''));
      const dv = el$('span', 'dv'); dv.append(deltaB(st.prevOk && pv ? B.chg(z.v, pv) : null));
      addRow(' fn-rf-cat', () => dash.setParams({ rtcat: k, rtag: null }), String(rk[i]), nm, z.v / mx, v, dv);
    });
    el.append(box);
    el.append(el$('p', 'fn-note fn-rf-unused', '분류 조회수 = 그 분류 해시태그가 하나라도 붙은 콘텐츠의 조회수 합(콘텐츠당 한 번). 값이 같으면 같은 순위입니다.'));
    return;
  }
  const head = el$('div', 'fn-rf-crumb');
  const back = el$('button', 'fn-btn', '‹ 대분류 순위'); back.type = 'button'; back.onclick = () => dash.setParams({ rtcat: null, rtag: null });
  const cz = c.cats.get(st.cat) || { v: 0, ids: new Set() };
  head.append(back, el$('b', null, st.cat), el$('span', null, `조회 ${cnt(cz.v)} · 콘텐츠 ${cz.ids.size}개`));
  el.append(head);
  const rows = tagRank(c, st.cat), mx = (rows.length && rows[0][1].v) || 1;
  const used = new Set(rows.map(([t]) => t));
  const unused = [...D.tagCat.keys()].filter((t) => D.tagCat.get(t) === st.cat && !used.has(t));
  rows.forEach(([t, z], i) => {
    const pv = p.tags.get(t)?.v || 0;
    const v = el$('span', 'v'); v.append(el$('b', null, cnt(z.v)), el$('small', null, `콘텐츠 ${z.ids.size}개`));
    const dv = el$('span', 'dv'); dv.append(deltaB(st.prevOk && pv ? B.chg(z.v, pv) : null));
    addRow(t === st.tag ? ' on' : '', () => dash.setParams({ rtag: st.tag === t ? null : t }), String(i + 1), el$('span', 'nm', t), z.v / mx, v, dv);
  });
  el.append(box);
  if (!rows.length) el.append(el$('p', 'fn-note', '이 기간에 조회된 해시태그가 없습니다.'));
  if (unused.length) el.append(el$('p', 'fn-note fn-rf-unused', `이 기간 조회가 없는 해시태그 ${unused.length}개: ${unused.join(' ')}`));
});
dash.draw('rf-tagtrend-title', (el) => {
  const D = ready(); if (!D) return;
  const st = R.state();
  el.textContent = st.tag ? `${st.tag} 조회 추이` : st.cat ? `${st.cat} · 해시태그 조회 추이(상위 5개)` : '대분류별 조회 추이';
});

// 범례
// 범례: 누르면 그 계열을 숨기거나 다시 보입니다. items = [종류, 색, 글자, 계열 이름]
const legend = (el, key, items) => { for (const [kind, c, t, id] of items) el.append(F.legendBtn(key, id ?? t, t, { cls: 'sw' + (kind === 'bar' ? ' bar' : ''), c })); };
const topTags = (st) => (st.tag ? [st.tag] : st.cat ? tagRank(R.sum(st.start, st.end), st.cat).slice(0, 5).map(([t]) => t) : catOrder());
dash.draw('rf-legend', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), k = el.dataset.k;
  if (k === 'tag') legend(el, 'r-tag', topTags(st).map((t, i) => ['line', B.TYPEC(i), t]));
  else if (k === 'path') legend(el, 'r-path', D.paths.map((p, i) => ['line', B.TYPEC(i), p]));
  else if (k === 'per') legend(el, 'r-per', [['bar', 'var(--bp-accent)', '콘텐츠 조회자 (막대·왼쪽 축)', '콘텐츠 조회자'], ['line', 'var(--bp-orange)', '1인당 소비수 (선·오른쪽 축)', '1인당 소비수']]);
  else if (k === 'rev') legend(el, 'r-rev', REV.map((N, i) => ['line', REVC[i], N === 7 ? '일주일 내' : N === 30 ? '한 달 내' : `${N}일 내`]));
});
// 차트
dash.draw('rf-chart', (el) => {
  const D = ready(); if (!D) { el.replaceChildren(); el.textContent = '—'; return; }
  const st = R.state(), bks = B.buckets(st), k = el.dataset.k;
  const S = bks.map((b) => R.sum(b.a, b.b, st.path));
  const P = (f) => (v) => d3.format(f)(v);
  if (k === 'tag') {
    const tags = topTags(st), byCat = !st.tag && !st.cat;
    if (!tags.length) { el.replaceChildren(); el.textContent = '—'; return; }
    const val = (s, t) => (byCat ? s.cats.get(t)?.v : s.tags.get(t)?.v) || 0;
    B.chart(el, { st, bks, lines: tags.map((t, i) => ({ name: t, color: B.TYPEC(i), vals: S.map((s) => val(s, t)), w: st.tag ? 2.5 : 2 })), hideKey: 'r-tag', zero: true, fmtL: B.intTick, fmtLineTip: (v) => cnt(v) + '회' });
  } else if (k === 'path') {
    const lines = D.paths.map((p, i) => ({ name: p, color: B.TYPEC(i), dim: !!st.path && st.path !== p, w: st.path === p ? 3 : 1.8, vals: S.map((s) => s.paths[p]?.n ?? null) }));
    lines.sort((a, b) => (a.dim === b.dim ? 0 : a.dim ? -1 : 1));
    B.chart(el, { st, bks, lines, H: 260, hideKey: 'r-path', zero: true, fmtL: B.intTick, fmtLineTip: (v) => cnt(v) + '명' });
  } else if (k.startsWith('s-')) {
    const f = { 's-view': (s) => rate(s.F.cv, s.F.n), 's-cta': (s) => rate(s.F.cta, s.F.cv), 's-land': (s) => rate(s.F.land, s.F.cta), 's-done': (s) => rate(s.F.done, s.F.n) }[k];
    const vals = S.map(f), hi = d3.max(vals.filter((v) => v != null)) || 0;
    B.chart(el, { st, bks, H: 150, lines: [{ name: el.closest('.fn-card').querySelector('.fn-card-title').firstChild.textContent.trim(), vals, color: 'var(--bp-accent)' }], fmtL: P(hi < 0.05 ? '.1%' : '.0%'), fmtLineTip: pct2 });
  } else if (k === 'per') {
    B.chart(el, { st, bks, hideKey: 'r-per', bars: { name: '콘텐츠 조회자', vals: S.map((s) => s.cu), color: 'var(--bp-accent)' }, fmtBarTip: (v) => cnt(v) + '명',
      lines: [{ name: '1인당 소비수', vals: S.map((s) => rate(s.cv, s.cu)), color: 'var(--bp-orange)' }], right: true, fmtL: B.intTick, fmtR: (v) => d3.format('.1f')(v) + '편', fmtLineTip: (v) => f2(v) + '편' });
  } else if (k === 'rev') {
    B.chart(el, { st, bks, H: 200, hideKey: 'r-rev', lines: REV.map((N, i) => ({ name: N === 7 ? '일주일 내' : N === 30 ? '한 달 내' : `${N}일 내`, color: REVC[i], vals: S.map((s) => rate(s.rev[N].num, s.rev[N].den)) })), zero: true, fmtL: P('.0%'), fmtLineTip: pct1 });
  }
});
// 유입 경로
dash.draw('rf-paths', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), c = R.sum(st.start, st.end), p = R.sum(st.ps, st.pe);
  const rows = D.paths.map((pt, i) => ({ pt, i, z: c.paths[pt] || Z5(), q: p.paths[pt] })).sort((a, b) => b.z.n - a.z.n);
  const tot = d3.sum(rows, (r) => r.z.n) || 1, mx = d3.max(rows, (r) => r.z.n) || 1;
  const head = el$('div', 'fn-rf-path fn-rf-path-h');
  head.append(el$('span', null, '유입 경로'), el$('span', null, '방문'), el$('span', null, '콘텐츠 조회율'));
  const box = el$('div', 'fn-rf-pathlist'); box.append(head);
  for (const r of rows) {
    const b = el$('button', 'fn-rf-path' + (st.path === r.pt ? ' on' : '')); b.type = 'button';
    b.onclick = () => dash.setParams({ rpath: st.path === r.pt ? null : r.pt });
    const nm = el$('span', 'nm'); const dot = el$('i'); dot.style.background = B.TYPEC(r.i); nm.append(dot, document.createTextNode(r.pt));
    const bar = el$('span', 'bar'); const ii = el$('i'); ii.style.width = `${(r.z.n / mx) * 100}%`; ii.style.background = B.TYPEC(r.i); bar.append(ii);
    const v = el$('span', 'v'); v.append(el$('b', null, cnt(r.z.n)), el$('small', null, pct1(r.z.n / tot)));
    const cr = rate(r.z.cv, r.z.n), pr = r.q ? rate(r.q.cv, r.q.n) : null;
    const v2 = el$('span', 'v'); v2.append(el$('b', null, cr == null ? '—' : pct1(cr)), el$('small'));
    v2.lastChild.append(deltaB(st.prevOk && cr != null && pr != null ? cr - pr : null, 'pp'));
    const left = el$('span', 'l'); left.append(nm, bar);
    b.append(left, v, v2); box.append(b);
  }
  el.append(box);
  if (st.path) { const x = el$('button', 'fn-btn fn-rf-clear', '경로 선택 해제'); x.type = 'button'; x.onclick = () => dash.setParams({ rpath: null }); el.append(x); }
});
// 이후 퍼널
dash.draw('rf-funnel', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), s = R.sum(st.start, st.end, st.path).F;
  const steps = [['피드 방문', s.n], ['콘텐츠 조회', s.cv], ['CTA 클릭', s.cta], ['상품 랜딩', s.land], ['청약 완료', s.done]];
  const mx = steps[0][1] || 1;
  const box = el$('div', 'fn-bp-fun');
  box.append(el$('div', 'fn-card-title', `${st.path || '전체 경로'} · 피드 이후 퍼널`));
  steps.forEach(([nm, v], i) => {
    if (i) {
      const g = el$('div', 'fn-bp-fgap'), r = rate(v, steps[i - 1][1]);
      g.append(el$('span')); const t = el$('span', null, '↓ '); t.append(el$('b', null, r == null ? '—' : pct2(r)), document.createTextNode(` ${steps[i - 1][0]} → ${nm}`)); g.append(t); box.append(g);
    }
    const row = el$('div', 'fn-bp-fstep');
    const bar = el$('span', 'bar'); const ii = el$('i'); ii.style.width = `${Math.max(0.5, (v / mx) * 100)}%`;
    if (st.path) ii.style.background = B.TYPEC(D.paths.indexOf(st.path));
    bar.append(ii);
    row.append(el$('span', 'nm', nm), bar, el$('span', 'v', cnt(v))); box.append(row);
  });
  const tot = el$('div', 'fn-bp-ftotal'); const r = rate(s.done, s.n);
  tot.append(document.createTextNode('전체 전환율 (청약 완료 ÷ 피드 방문) '), el$('b', null, r == null ? '—' : pct2(r)));
  box.append(tot); el.append(box);
});
// 재방문율 4칸
dash.draw('rf-rev', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), c = R.sum(st.start, st.end), p = R.sum(st.ps, st.pe);
  REV.forEach((N, i) => {
    const t = el$('div', 'fn-rf-revt'); t.style.borderTopColor = REVC[i];
    const v = rate(c.rev[N].num, c.rev[N].den), pv = rate(p.rev[N].num, p.rev[N].den);
    t.append(el$('div', 'fn-kpi-label', N === 7 ? '일주일 내' : N === 30 ? '한 달 내' : `${N}일 내`), el$('span', 'fn-kv', v == null ? '—' : pct1(v)));
    const f = el$('div', 'fn-kpi-foot'); f.append(deltaB(st.prevOk && v != null && pv != null ? v - pv : null, 'pp'), el$('br'), document.createTextNode(c.rev[N].den ? `신규 ${cnt(c.rev[N].den)}명 기준` : `N일이 아직 안 지남`));
    t.append(f); el.append(t);
  });
});
// 연령/성별 나비 차트
dash.draw('rf-demo-note', (el) => {
  const D = ready(); if (!D) { el.textContent = ''; return; }
  const st = R.state(), c = R.sum(st.start, st.end);
  const tot = { 남: { u: 0, v: 0 }, 여: { u: 0, v: 0 } }, age = {};
  for (const [k, z] of Object.entries(c.demo)) { const [a, g] = k.split('|'); if (tot[g]) { tot[g].u += z.u; tot[g].v += z.v; } const q = (age[a] ??= { v: 0 }); q.v += z.v; }
  const all = tot.남.v + tot.여.v;
  const topA = Object.entries(age).sort((a, b) => b[1].v - a[1].v)[0];
  el.textContent = all ? `조회수 기준 여성 ${pct1(tot.여.v / all)} · 남성 ${pct1(tot.남.v / all)}, 가장 많이 본 연령대 ${topA[0]}(${pct1(topA[1].v / all)}). 왼쪽 남성, 오른쪽 여성.` : '';
});
dash.draw('rf-demo', (el) => {
  const D = ready(); el.replaceChildren(); if (!D) return;
  const st = R.state(), c = R.sum(st.start, st.end);
  const val = (a, g) => { const z = c.demo[a + '|' + g] || { u: 0, v: 0 }; return st.dm === 'v' ? z.v : st.dm === 'u' ? z.u : rate(z.v, z.u); };
  const fmt = st.dm === 'p' ? (v) => (v == null ? '—' : f2(v) + '편') : (v) => cnt(v);
  const all = st.dm === 'p' ? null : d3.sum(D.ages, (a) => (val(a, '남') || 0) + (val(a, '여') || 0)) || 1;
  const W = Math.max(300, el.clientWidth), rowH = 34, mt = 26, H = mt + D.ages.length * rowH + 8;
  const mid = W / 2, lab = 64, half = mid - lab / 2 - 8;
  const mx = d3.max(D.ages.flatMap((a) => [val(a, '남') || 0, val(a, '여') || 0])) || 1;
  const x = d3.scaleLinear([0, mx], [0, half - 96]);
  const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`);
  svg.append('text').attr('x', mid - lab / 2 - 6).attr('y', 14).attr('text-anchor', 'end').attr('class', 'fn-strong').text('남성');
  svg.append('text').attr('x', mid + lab / 2 + 6).attr('y', 14).attr('class', 'fn-strong').text('여성');
  const tip = F.tip(el);
  D.ages.forEach((a, i) => {
    const y = mt + i * rowH, bh = rowH - 12;
    svg.append('text').attr('x', mid).attr('y', y + bh / 2 + 4).attr('text-anchor', 'middle').attr('class', 'fn-strong').text(a);
    for (const g of ['남', '여']) {
      const v = val(a, g) || 0, w = x(v), left = g === '남';
      const x0 = left ? mid - lab / 2 - w : mid + lab / 2;
      svg.append('rect').attr('x', x0).attr('y', y).attr('width', Math.max(1, w)).attr('height', bh).attr('rx', 3).attr('fill', SEXC[g]).attr('fill-opacity', 0.85)
        .on('pointermove', (ev) => { const z = c.demo[a + '|' + g] || { u: 0, v: 0 }; F.tipLines(tip, `${a} ${g === '남' ? '남성' : '여성'}`, [`조회수 ${cnt(z.v)}회`, `조회자 ${cnt(z.u)}명`, `1인당 ${z.u ? f2(z.v / z.u) : '—'}편`]); const [qx, qy] = d3.pointer(ev, el); F.place(el, tip, qx, qy); })
        .on('pointerleave', () => { tip.hidden = true; });
      const txt = fmt(val(a, g)) + (all ? ` (${pct1(v / all)})` : '');
      svg.append('text').attr('x', left ? x0 - 6 : x0 + w + 6).attr('y', y + bh / 2 + 4).attr('text-anchor', left ? 'end' : 'start').text(txt);
    }
  });
});
})();

(() => {
// ───────── 활동 입력 ─────────
// 서버에 저장하는 기능은 없습니다. 기존 activities.csv를 읽고, 이 화면에서 추가·수정·삭제한 내용을
// 브라우저(localStorage)에 임시 저장했다가, 합친 activities.csv를 내려받게 합니다.
const F = window.FN;
const sec = document.getElementById('actin');
if (!sec) return;
const $ = (k) => sec.querySelector(`[data-ai="${k}"]`);
const form = $('form');
const KEY = 'dash-actin-v1';
const COLS = ['활동ID', '시작일', '종료일', '상품군', '상품', '채널', '세부채널', '활동유형', '제목', '내용', '이미지 경로'];
const FIELD = (c) => (c === '이미지 경로' || c === '이미지경로' || c === '이미지' ? '이미지' : c);
const S = { cols: COLS.slice(), base: [], changes: {}, editing: null, loaded: false, err: '', localImg: null };
const load = () => { try { S.changes = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { S.changes = {}; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S.changes)); } catch (e) { /* 저장 불가(사생활 보호 모드 등) */ } };
const parseCsv = (text) => {
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
};
const pad = (n) => String(n).padStart(2, '0');
const toISO = (v) => { const m = String(v || '').trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/); return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : ''; };
const cell = (v) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
// 원본 파일 읽기(대시보드와 같은 파일)
const fetchBase = async () => {
  try {
    const r = await fetch(F.dataUrl('activities.csv'), { cache: 'no-cache', credentials: 'same-origin' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = await r.arrayBuffer();
    let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('euc-kr').decode(buf); }
    const rows = parseCsv(text.replace(/^\uFEFF/, '')).filter((r) => r.some((c) => String(c).trim()));
    S.cols = rows[0].map((c) => c.trim());
    for (const c of COLS) if (!S.cols.map(FIELD).includes(FIELD(c))) S.cols.push(c);
    S.base = rows.slice(1).map((r) => { const o = {}; rows[0].forEach((c, i) => { o[FIELD(c.trim())] = String(r[i] ?? '').trim(); }); return o; }).filter((o) => o.활동ID || o.제목);
  } catch (e) { S.err = `${F.DATA()}activities.csv를 읽지 못했습니다(${e.message}). 새 파일로 시작합니다.`; S.base = []; }
  S.loaded = true;
};
// 기존 + 변경을 합친 목록
const merged = () => {
  const out = S.base.map((o) => { const ch = S.changes[o.활동ID]; return ch ? { ...o, ...(ch.row || {}), _st: ch.op } : { ...o, _st: '' }; });
  for (const [id, ch] of Object.entries(S.changes)) if (ch.op === 'add') out.push({ ...ch.row, _st: 'add' });
  return out;
};
const nextId = () => {
  let mx = 0, pre = 'A-', w = 3;
  for (const o of merged()) { const m = String(o.활동ID).match(/^(.*?)(\d+)$/); if (m && +m[2] >= mx) { mx = +m[2]; pre = m[1]; w = m[2].length; } }
  return pre + String(mx + 1).padStart(w, '0');
};
// 입력 목록(상품군·상품·채널·세부채널·유형)
const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
const funnelRows = () => { const d = dash.data('funnel'); return d.status === 'ok' && d.data ? d.data : []; };
const fillOptions = () => {
  const fr = funnelRows(), v = Object.fromEntries(new FormData(form));
  const sel = (name, list) => { const el = form.elements[name], cur = el.value; el.replaceChildren(...['공통', ...list].map((x) => new Option(x, x))); el.value = list.includes(cur) || cur === '공통' ? cur : '공통'; };
  sel('상품군', uniq(fr.map((r) => r.상품군)));
  sel('채널', uniq(fr.map((r) => r.채널)));
  const g = form.elements.상품군.value, ch = form.elements.채널.value;
  const dl = (id, list) => { document.getElementById(id).replaceChildren(...list.map((x) => new Option(x))); };
  dl('ai-products', ['공통', ...uniq(fr.filter((r) => g === '공통' || r.상품군 === g).map((r) => r.상품))]);
  dl('ai-subch', ['공통', ...uniq(fr.filter((r) => ch === '공통' || r.채널 === ch).map((r) => r.세부채널))]);
  dl('ai-types', uniq(merged().map((o) => o.활동유형)));
  void v;
};
const readForm = () => {
  const o = Object.fromEntries(new FormData(form));
  for (const k of Object.keys(o)) o[k] = String(o[k]).trim();
  if (!o.상품) o.상품 = '공통';
  return o;
};
const writeForm = (o) => {
  for (const c of ['활동ID', '활동유형', '상품', '세부채널', '제목', '내용', '이미지']) form.elements[c].value = o[c] || '';
  form.elements.시작일.value = toISO(o.시작일); form.elements.종료일.value = toISO(o.종료일);
  fillOptions();
  form.elements.상품군.value = o.상품군 || '공통'; form.elements.채널.value = o.채널 || '공통';
  fillOptions();
};
const validate = (o) => {
  const e = [];
  if (!o.활동ID) e.push('활동ID를 적어 주세요.');
  else if (/[,"]/.test(o.활동ID)) e.push('활동ID에는 쉼표나 따옴표를 쓸 수 없습니다.');
  else if (o.활동ID !== S.editing && merged().some((x) => x.활동ID === o.활동ID && x._st !== 'del')) e.push(`활동ID ${o.활동ID}는 이미 있습니다.`);
  if (!o.시작일) e.push('시작일을 골라 주세요.');
  if (o.종료일 && o.시작일 && o.종료일 < o.시작일) e.push('종료일이 시작일보다 앞입니다.');
  if (!o.제목) e.push('제목을 적어 주세요.');
  return e;
};
const scopeText = (o) => ['상품군', '상품', '채널', '세부채널'].map((k) => o[k]).filter(Boolean).join(' · ') || '전체 적용';
const card = (o, imgUrl) => {
  const art = document.createElement('article'); art.className = 'fn-act';
  const head = document.createElement('div'); head.className = 'fn-act-head';
  const type = document.createElement('span'); type.className = 'fn-act-type';
  const dot = document.createElement('span'); dot.className = 'fn-act-dot'; dot.style.background = F.typeColor ? F.typeColor(o.활동유형) : 'var(--cds-chart-reference)';
  type.append(dot, document.createTextNode(o.활동유형 || '유형 없음'));
  const s = toISO(o.시작일), e = toISO(o.종료일);
  const when = document.createElement('span'); when.textContent = s ? (e && e !== s ? `${s} ~ ${e}` : s) : '시작일 미입력';
  const sc = document.createElement('span'); sc.textContent = scopeText(o);
  head.append(type, when, sc);
  const t = document.createElement('div'); t.className = 'fn-act-title'; t.textContent = `${o.활동ID || '(ID)'} ${o.제목 || '(제목)'}`;
  art.append(head, t);
  if (o.내용) { const p = document.createElement('p'); p.className = 'fn-act-body'; p.textContent = o.내용; art.append(p); }
  const src = imgUrl || (o.이미지 && F.imgSrc ? F.imgSrc(o.이미지) : '');
  if (src) {
    const img = document.createElement('img'); img.className = 'fn-act-img'; img.src = src; img.alt = o.제목 || '';
    img.addEventListener('error', () => { const n = document.createElement('p'); n.className = 'fn-note'; n.textContent = `이미지를 찾지 못했습니다: ${o.이미지} (서버에 올린 뒤 보입니다)`; img.replaceWith(n); });
    art.append(img);
  }
  return art;
};
const preview = () => { const o = readForm(); $('preview').replaceChildren(card(o, S.localImg && S.localImg.name === o.이미지 ? S.localImg.url : '')); };
const counts = () => { const c = { add: 0, edit: 0, del: 0 }; for (const ch of Object.values(S.changes)) c[ch.op]++; return c; };
const STL = { add: '신규', edit: '수정', del: '삭제', '': '' };
const renderList = () => {
  const q = ($('search').value || '').trim().toLowerCase();
  const rows = merged().filter((o) => !q || [o.활동ID, o.제목, o.상품, o.채널, o.세부채널, o.활동유형].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (toISO(b.시작일) || '').localeCompare(toISO(a.시작일) || '') || String(b.활동ID).localeCompare(String(a.활동ID)));
  const tb = $('rows'); tb.replaceChildren();
  if (!rows.length) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 7; td.className = 'fn-na'; td.textContent = q ? '검색 결과가 없습니다.' : '활동이 없습니다.'; tr.append(td); tb.append(tr); }
  for (const o of rows) {
    const tr = document.createElement('tr'); if (o._st) tr.className = 'st-' + o._st;
    const td = (t, cls) => { const d = document.createElement('td'); if (cls) d.className = cls; d.textContent = t; return d; };
    const st = td('', 'st'); if (o._st) { const b = document.createElement('span'); b.className = 'fn-ai-badge ' + o._st; b.textContent = STL[o._st]; st.append(b); }
    const s = toISO(o.시작일), e = toISO(o.종료일);
    tr.append(st, td(o.활동ID), td(e && e !== s ? `${s} ~ ${e}` : s), td(o.활동유형 || '—'), td(o.제목, 'ttl'), td(scopeText(o)));
    const act = document.createElement('td'); act.className = 'btns';
    const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'fn-btn'; b.textContent = t; b.onclick = f; return b; };
    if (o._st === 'del') act.append(btn('되살리기', () => { delete S.changes[o.활동ID]; save(); refresh(); }));
    else {
      act.append(btn('수정', () => { S.editing = o.활동ID; writeForm(o); $('form-title').textContent = `수정: ${o.활동ID}`; $('save').textContent = '수정 반영'; preview(); form.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
      act.append(btn(o._st === 'add' ? '빼기' : '삭제', () => {
        if (o._st === 'add') delete S.changes[o.활동ID];
        else S.changes[o.활동ID] = { op: 'del' };
        if (S.editing === o.활동ID) clearForm();
        save(); refresh();
      }));
    }
    tr.append(act); tb.append(tr);
  }
  const c = counts(), n = c.add + c.edit + c.del;
  $('summary').textContent = n ? `신규 ${c.add}건 · 수정 ${c.edit}건 · 삭제 ${c.del}건이 아직 서버에 반영되지 않았습니다. (파일의 활동 ${S.base.length}건 기준)` : `변경 없음 · 파일의 활동 ${S.base.length}건`;
  for (const k of ['download', 'copy', 'reset']) $(k).disabled = !n;
};
const msg = (t, kind) => { const m = $('msg'); m.hidden = !t; m.textContent = t || ''; m.className = 'fn-ai-msg' + (kind ? ' ' + kind : ''); };
const refresh = () => { fillOptions(); renderList(); preview(); };
const clearForm = () => {
  S.editing = null; S.localImg = null; form.reset(); form.elements.활동ID.value = nextId();
  $('form-title').textContent = '새 활동'; $('save').textContent = '목록에 추가'; $('err').hidden = true;
  fillOptions(); preview();
};
form.addEventListener('input', (e) => { if (e.target.name === '상품군' || e.target.name === '채널') fillOptions(); preview(); });
form.addEventListener('change', (e) => { if (e.target.name === '상품군' || e.target.name === '채널') fillOptions(); preview(); });
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const o = readForm(), errs = validate(o);
  const box = $('err'); box.hidden = !errs.length; box.textContent = errs.join(' ');
  if (errs.length) return;
  const row = { 활동ID: o.활동ID, 시작일: o.시작일, 종료일: o.종료일, 상품군: o.상품군, 상품: o.상품, 채널: o.채널, 세부채널: o.세부채널, 활동유형: o.활동유형, 제목: o.제목, 내용: o.내용, 이미지: o.이미지 };
  const inBase = (id) => S.base.some((b) => b.활동ID === id);
  if (S.editing && S.editing !== o.활동ID) { // ID를 바꾼 수정: 예전 것은 삭제, 새 ID로 추가
    if (inBase(S.editing)) S.changes[S.editing] = { op: 'del' }; else delete S.changes[S.editing];
  }
  S.changes[o.활동ID] = { op: inBase(o.활동ID) ? 'edit' : 'add', row };
  save();
  msg(`${o.활동ID} ${S.editing ? '수정 내용을' : '활동을'} 목록에 넣었습니다. 서버에 반영하려면 [activities.csv 내려받기] 파일을 올려 주세요.`, 'ok');
  clearForm(); renderList();
});
$('clear').onclick = () => clearForm();
$('back').onclick = () => F.showTab('funnel');
$('search').addEventListener('input', renderList);
$('file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (S.localImg) URL.revokeObjectURL(S.localImg.url);
  S.localImg = { name: f.name, url: URL.createObjectURL(f) };
  form.elements.이미지.value = f.name; preview();
  msg(`이미지 ${f.name}은 미리보기용입니다. 서버의 ${F.DATA()}images/ 폴더에 같은 이름으로 올려야 대시보드에 보입니다.`, '');
});
const csvAll = () => {
  const out = merged().filter((o) => o._st !== 'del');
  const head = S.cols;
  const lines = [head.map(cell).join(',')];
  for (const o of out) lines.push(head.map((c) => cell(o[FIELD(c)])).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
};
const csvChanged = () => {
  const head = S.cols;
  return Object.entries(S.changes).filter(([, ch]) => ch.op !== 'del').map(([, ch]) => head.map((c) => cell(ch.row[FIELD(c)])).join(',')).join('\r\n');
};
$('download').onclick = () => {
  const blob = new Blob([csvAll()], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'activities.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  const c = counts(); msg(`activities.csv를 만들었습니다(신규 ${c.add} · 수정 ${c.edit} · 삭제 ${c.del}). 내려받기가 안 되면 [변경 행만 복사]를 쓰세요.`, 'ok');
};
$('copy').onclick = async () => {
  const t = csvChanged(), box = $('copybox');
  const del = Object.entries(S.changes).filter(([, ch]) => ch.op === 'del').map(([id]) => id);
  try { await navigator.clipboard.writeText(t); msg(`신규·수정 행을 복사했습니다. 엑셀의 activities.csv 맨 아래에 붙여 넣으세요(수정한 ID는 기존 행을 지우고 붙여 넣기).${del.length ? ` 삭제할 ID: ${del.join(', ')}` : ''}`, 'ok'); box.hidden = true; }
  catch (e) { box.hidden = false; box.value = t; box.select(); msg('복사 권한이 없어 아래 칸에 표시했습니다. 직접 복사해 주세요.', ''); }
};
$('reset').onclick = () => {
  const b = $('reset');
  if (b.dataset.armed) { S.changes = {}; save(); delete b.dataset.armed; b.textContent = '임시 저장 비우기'; msg('임시 저장을 비웠습니다.', ''); clearForm(); renderList(); return; }
  b.dataset.armed = '1'; b.textContent = '정말 비울까요? 한 번 더 누르기';
  setTimeout(() => { delete b.dataset.armed; b.textContent = '임시 저장 비우기'; }, 4000);
};
// 탭이 처음 열릴 때 데이터를 준비합니다.
const start = async () => {
  if (S.loaded) { refresh(); return; }
  load(); await fetchBase();
  // 서버 파일에 이미 반영된 변경은 임시 저장에서 지웁니다.
  const F2 = ['시작일', '종료일', '상품군', '상품', '채널', '세부채널', '활동유형', '제목', '내용', '이미지'];
  const same = (a, b) => F2.every((k) => (k === '시작일' || k === '종료일' ? toISO(a[k]) === toISO(b[k]) : String(a[k] || '') === String(b[k] || '')));
  let done = 0;
  for (const [id, ch] of Object.entries(S.changes)) {
    const base = S.base.find((x) => x.활동ID === id);
    if ((ch.op === 'del' && !base) || (ch.op !== 'del' && base && same(base, ch.row))) { delete S.changes[id]; done++; }
    else if (ch.op === 'add' && base) ch.op = 'edit';
  }
  if (done) save();
  if (S.err) msg(S.err, 'bad');
  else if (done) msg(`서버 파일에 이미 반영된 변경 ${done}건은 임시 저장에서 지웠습니다.`, 'ok');
  clearForm(); renderList();
};
F.actinOpen = start;
dash.onData(() => { if (!sec.hidden) start(); });
const obs = new MutationObserver(() => { if (!sec.hidden) start(); });
obs.observe(sec, { attributes: true, attributeFilter: ['hidden'] });
// 상단 [활동입력] 버튼
const entry = document.querySelector('[data-ai-entry]');
if (entry) entry.addEventListener('click', () => F.showTab('actin'));
const syncEntry = () => { if (entry) entry.setAttribute('aria-pressed', String(!sec.hidden)); };
new MutationObserver(syncEntry).observe(sec, { attributes: true, attributeFilter: ['hidden'] }); syncEntry();
})();
