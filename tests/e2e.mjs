/* 셋탑 앱 E2E 테스트 — 로컬 서버를 띄우고 headless Chrome으로 주요 시나리오를 확인한다.
   실행: npm install && npm test   (Chrome 경로: CHROME_PATH 환경변수, 기본은 macOS 기본 경로) */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'tests', 'shots');
mkdirSync(SHOTS, { recursive: true });
const PORT = 5199;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const ok = (cond, name) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };

/* 서버 기동 */
const srv = spawn(process.execPath, [path.join(ROOT, 'scripts/serve.js')], { env: { ...process.env, PORT: String(PORT), SETTOP_MOCK: 'true' } });
await new Promise((res, rej) => {
  srv.stdout.on('data', d => String(d).includes('http://') && res());
  srv.on('exit', c => rej(new Error('server exited ' + c)));
  setTimeout(() => rej(new Error('server timeout')), 5000);
});

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setViewport({ width: 1920, height: 1080 });
const URL = `http://127.0.0.1:${PORT}/`;

const mode = () => page.evaluate(() => window.__settop.mode);
const waitMode = (m, t = 4000) => page.waitForFunction(x => window.__settop.mode === x, { timeout: t }, m);
const menuText = () => page.$eval('.mgr', e => e.innerText).catch(() => null);
const moreVisible = () => page.$eval('#more-btn', b => getComputedStyle(b).opacity === '1' && getComputedStyle(b).pointerEvents !== 'none');
/* 우측 상단에 마우스를 올려 ⋯ 버튼을 띄운 뒤 클릭 */
const openMenu = async () => { await page.mouse.move(page.viewport().width - 30, 30); await sleep(250); await page.click('#more-btn'); await page.waitForSelector('.mgr'); };
const away = async () => { await page.mouse.move(960, 540); await sleep(250); };

try {
  /* 1) 실행 → 바로 송출 */
  await page.goto(URL);
  await waitMode('playing');
  ok(!!(await page.$('.player .slide.on')), '앱 실행 시 바로 콘텐츠 송출');
  ok(!(await page.$('.dev, .wait')), '프로토타입 패널·연결 대기 화면 없음');
  await page.screenshot({ path: path.join(SHOTS, '01-playing.png') });

  /* 2) 호버 → ⋯ 버튼 → 메뉴 */
  await away();
  ok(!(await moreVisible()), '평소에는 ⋯ 버튼 숨김');
  await page.mouse.move(1890, 30); await sleep(250);
  ok(await moreVisible(), '우측 상단 호버 시 ⋯ 버튼 노출');
  ok(!(await page.$('.mgr')), '호버만으로는 메뉴 미노출');
  await away();
  ok(!(await moreVisible()), '영역을 벗어나면 ⋯ 버튼 숨김');
  await openMenu();
  const mt = await menuText();
  ok(mt?.includes('연결 상태') && mt?.includes('연결됨'), '연결 상태: 연결됨');
  ok(mt?.includes('올데이디저트 본점') && mt?.includes('메인 메뉴보드'), '매장명·화면명 표시');
  const order = await page.$$eval('.mgr-btn', a => a.map(b => b.textContent));
  ok(order.join('|') === '앱 종료|셋탑 연결 해제', '버튼 순서: 앱 종료 → 셋탑 연결 해제');
  const box = await page.$eval('.mgr', e => { const r = e.getBoundingClientRect(); return { r: innerWidth - r.right, t: r.top, w: r.width }; });
  ok(box.r === 16 && box.t === 64 && box.w === 384, '메뉴 위치: ⋯ 버튼 아래 우측 정렬, 폭 384px');
  await away();
  ok(await moreVisible(), '메뉴가 열린 동안 ⋯ 버튼 유지');
  await sleep(200); await page.screenshot({ path: path.join(SHOTS, '02-menu.png') });
  await page.click('#more-btn');
  ok(!(await page.$('.mgr')), '⋯ 버튼 다시 클릭 시 메뉴 닫힘');

  /* 3) 오프라인 표시 */
  await page.setOfflineMode(true); await openMenu();
  ok((await menuText())?.includes('오프라인'), '네트워크 끊김 시 연결 상태: 오프라인');
  await page.keyboard.press('Escape'); await page.setOfflineMode(false);

  /* 4) 연결 해제 실패 → 확인창 없이 즉시 요청 · 메뉴 안 안내 · 송출 유지 · 중복 클릭 1회만 */
  await page.evaluate(() => { const A = window.SettopApi, orig = A.unpair; window.__calls = 0; A.unpair = async () => { window.__calls++; await new Promise(r => setTimeout(r, 400)); A.unpair = orig; throw Object.assign(new Error('x'), { code: 'NETWORK' }); }; });
  await openMenu();
  await page.click('[data-act="unpair"]');
  ok(!(await page.$('.modal, .overlay')), '확인창 없이 바로 연결 해제 요청');
  ok((await page.$eval('[data-act="unpair"]', b => b.disabled && b.textContent.includes('연결 해제 중'))), '처리 중: 버튼 잠금 + 「연결 해제 중」');
  await page.$eval('[data-act="unpair"]', b => b.click()); await page.$eval('[data-act="unpair"]', b => b.click());
  await page.waitForSelector('.mgr-err', { timeout: 3000 });
  ok((await page.evaluate(() => window.__calls)) === 1, '처리 중 중복 클릭 방지');
  ok((await page.$eval('.mgr-err', e => e.innerText)).includes('연결을 해제하지 못했어요'), '실패 안내 표시(메뉴 안)');
  ok((await page.$eval('[data-act="unpair"]', b => b.textContent)) === '다시 시도', '실패 후 버튼: 다시 시도');
  ok((await mode()) === 'playing', '실패 시 송출 유지');
  await sleep(200); await page.screenshot({ path: path.join(SHOTS, '03-unpair-fail.png') });

  /* 5) 다시 시도 → 해제 → 송출 종료(검게 덮음) → 등록 페이지 로그인 화면(같은 기기 ID), 검은 막은 걷힘 */
  const toLogin = async () => {
    await page.waitForFunction(() => location.pathname.endsWith('/register.html') && document.readyState === 'complete', { timeout: 5000 });
    await sleep(700);
    return page.evaluate(() => ({ q: location.search, login: !document.getElementById('login-view').hidden, dark: /enter-dark|lift/.test(document.documentElement.className) }));
  };
  await page.click('[data-act="unpair"]');
  await waitMode('unpaired');
  ok(!(await page.$('.mgr')) && await page.$eval('#screen', e => e.classList.contains('leaving')), '연결 해제 후 송출 종료(화면을 검게 덮음)');
  const back = await toLogin();
  ok(back.login && !back.dark && back.q.includes('from=player') && back.q.includes('settopUniqueId=STB-000142'), '연결 해제 → 등록 페이지 로그인 화면(같은 기기 ID)');
  await page.screenshot({ path: path.join(SHOTS, '04-unpaired-login.png') });
  await page.goto(URL); await waitMode('playing');

  /* 6) 메뉴를 다시 열면 실패 안내는 초기화 */
  await openMenu();
  ok(!(await page.$('.mgr-err')) && (await page.$eval('[data-act="unpair"]', b => b.textContent)) === '셋탑 연결 해제', '메뉴 다시 열면 기본 상태');

  /* 7) CMS에서 연결 해제 → 같은 경로(메뉴 열린 상태) */
  await page.evaluate(() => window.SettopApi.simulateRemoteUnpair());
  await waitMode('unpaired');
  ok(!(await page.$('.mgr')), 'CMS 해제 시 메뉴 닫힘');
  ok((await toLogin()).login, 'CMS 해제 → 같은 경로로 등록 페이지 로그인 화면');
  await page.goto(URL); await waitMode('playing');

  /* 8) 앱 종료 — 확인 없이 즉시, 네이티브 브리지 호출 */
  await openMenu(); await page.click('[data-act="exit"]');
  ok((await mode()) === 'exited', '앱 종료: 확인 없이 즉시 종료');
  await page.click('[data-relaunch]'); await waitMode('playing');
  const called = await page.evaluate(() => { let c = 0; window.SyncsignNative = { exitApp: () => c++ }; const r = window.SettopNative.exitApp(); delete window.SyncsignNative; return r && c === 1; });
  ok(called, '네이티브 브리지 exitApp 호출');

  /* 9) 연결 정보를 못 받았을 때 → 안내 + 다시 불러오기 */
  const p2 = await browser.newPage();
  p2.on('pageerror', e => errors.push('[p2] ' + e.message));
  await p2.setViewport({ width: 1280, height: 720 });
  await p2.evaluateOnNewDocument(() => {
    let api; Object.defineProperty(window, 'SettopApi', { configurable: true, get: () => api, set: v => { api = v; v.getPairing = async () => { throw new Error('fail'); }; } });
  });
  await p2.goto(URL);
  await p2.waitForFunction(() => window.__settop.mode === 'playing');
  await p2.mouse.move(1250, 30); await sleep(250); await p2.click('#more-btn'); await p2.waitForSelector('.mgr');
  ok((await p2.$eval('.mgr', e => e.innerText)).includes('매장·화면 정보를 불러오지 못했어요'), '연결 정보 없음: 안내 표시');
  await p2.click('[data-act="reload"]');
  await p2.waitForSelector('.mgr dd[data-v="store"]', { timeout: 3000 });
  ok((await p2.$eval('.mgr', e => e.innerText)).includes('올데이디저트 본점'), '다시 불러오기로 복구');
  const fits = await p2.$eval('.mgr', e => e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().bottom <= innerHeight);
  ok(fits, '1280×720: 메뉴가 화면 안에 표시');

  /* 10) 파일로 직접 열기 */
  const p3 = await browser.newPage();
  p3.on('pageerror', e => errors.push('[file] ' + e.message));
  await p3.goto('file://' + path.join(ROOT, 'public/index.html'));
  await p3.waitForFunction(() => window.__settop && window.__settop.mode === 'playing', { timeout: 4000 });
  ok(true, 'index.html 직접 열기(서버 없이)도 동작');

  /* ═══ 셋탑 등록(화면 연결) 페이지 — 로그인 → 매장·화면 선택(한 화면) → 연결 완료. 1280×720, 목 모드 ═══ */
  const REG = `http://127.0.0.1:${PORT}/register.html`;
  const KP = 264; /* 목 키패드 시뮬레이터 높이(register-keypad.js SIM_HEIGHT) */
  const regPage = async (q = '?settopUniqueId=DEMO-SETTOP-01') => {
    const ctx = await browser.createBrowserContext(); /* 세션 저장소(토큰)를 시나리오마다 분리 */
    const r = await ctx.newPage(); await r.setViewport({ width: 1280, height: 720 });
    r.on('pageerror', e => errors.push('[register] ' + e.message));
    await r.goto(REG + q); await r.evaluate(() => document.fonts.ready); return r;
  };
  const view = r => r.evaluate(() => ['login', 'register', 'success'].find(v => !document.getElementById(v + '-view').hidden));
  const text = (r, sel) => r.$eval(sel, e => e.hidden ? '' : e.textContent).catch(() => '');
  const regShot = (r, n) => r.screenshot({ path: path.join(SHOTS, `reg-${n}.png`) });
  const kpOpen = r => r.evaluate(() => { const k = document.getElementById('kp-sim'); return !!k && !k.hidden; });
  const appH = r => r.$eval('#app', e => e.getBoundingClientRect().height);
  const storeNames = r => r.$$eval('#store-list .row[data-branch] .row-name', es => es.map(e => e.textContent));
  const screenRows = r => r.$$eval('#screen-list .row[data-settop]', es => es.map(e => [e.querySelector('.row-name').textContent, e.querySelector('.badge').textContent, e.disabled, e.classList.contains('is-on')]));
  const waitStores = r => r.waitForFunction(() => document.querySelector('#store-list .row[data-branch], #store-list .state'), { timeout: 4000 });
  const waitScreens = r => r.waitForFunction(() => document.querySelector('#screen-list .row[data-settop], #screen-list .state'), { timeout: 4000 });
  /* 목 키패드 키를 눌러 입력(두벌식 자모) */
  const kpType = async (r, keys) => { for (const k of keys) await r.click(`#kp-sim [data-kp="char"][data-v="${k}"]`); };
  const kpKey = (r, act) => r.click(`#kp-sim [data-kp="${act}"]`);
  const regLogin = async (r, pw = 'demo1234') => {
    await r.click('#login-id'); await r.keyboard.type('demo@example.com'); await r.click('#password'); await r.keyboard.type(pw); await r.click('#login-button');
    await r.waitForFunction(() => !/로그인 중/.test(document.querySelector('#login-button').textContent));
    if (await view(r) === 'register') await waitStores(r);
  };
  const searchStore = async (r, q) => {
    await r.$eval('#store-search', e => { e.value = ''; }); await r.click('#store-search'); if (q) await r.keyboard.type(q);
    await r.keyboard.press('Enter'); await sleep(50); await waitStores(r);
  };
  const pickStore = async (r, name) => {
    await r.evaluate(n => [...document.querySelectorAll('#store-list .row[data-branch]')].find(b => b.querySelector('.row-name').textContent === n).click(), name);
    await waitScreens(r);
  };
  /* 로그인 입력창(Floating Label) 측정: 라벨 중심을 입력창 위 테두리 기준으로 잰다(0 = 테두리 위, 입력창 높이/2 = 안쪽 기본 위치) */
  const fl = (r, id) => r.evaluate(id => {
    const i = document.getElementById(id), l = i.nextElementSibling, ib = i.getBoundingClientRect(), lb = l.getBoundingClientRect(), e = document.getElementById(id + '-error');
    return { mid: lb.top + lb.height / 2 - ib.top, ih: ib.height, iw: ib.width, lh: lb.height, inside: lb.left >= ib.left && lb.right <= ib.right, ltop: lb.top, lgap: lb.bottom - ib.top,
      lc: getComputedStyle(l).color, bc: getComputedStyle(i).borderTopColor, cls: i.parentNode.className, err: e.hidden ? '' : e.textContent,
      errBelow: e.hidden || e.getBoundingClientRect().top >= ib.bottom, focused: document.activeElement === i, disabled: i.disabled };
  }, id);
  const C = { gray: 'rgb(216, 221, 230)', label: 'rgb(154, 163, 178)', blue: 'rgb(59, 102, 241)', red: 'rgb(201, 84, 78)' };
  const atRest = g => Math.abs(g.mid - g.ih / 2) < 1 && Math.abs(g.lh - 20) < .5;
  const floated = g => Math.abs(g.mid) < 1.5 && Math.abs(g.lh - 16) < .5;
  const settle = () => sleep(280);   /* 라벨 200ms · 테두리 180ms 전환이 끝날 때까지 */
  const countLogin = r => r.evaluate(() => { const api = window.SettopRegApi, f = api.login; window.__loginCalls = 0; api.login = function () { window.__loginCalls++; return f.apply(this, arguments); }; });

  /* 등록 API 호출 횟수 세기(중복 제출·앱 복귀 재시도 확인용) */
  const countRegister = r => r.evaluate(() => { const api = window.SettopRegApi, f = api.register; window.__regCalls = 0; api.register = function () { window.__regCalls++; return f.apply(this, arguments); }; });

  /* A) 기기 정보 누락 */
  const ra = await regPage('?settopUniqueId=');
  ok(await ra.$eval('#login-button', b => b.disabled) && await ra.$eval('#google-login', b => b.disabled) && (await text(ra, '#login-message')).includes('기기 정보가 없습니다'), '등록: 기기 정보 없으면 로그인(이메일·Google) 막고 안내');
  const raE = await fl(ra, 'login-id'), raP = await fl(ra, 'password');
  await ra.click('#login-id'); await sleep(50);
  ok(raE.disabled && raP.disabled && /is-disabled/.test(raE.cls) && /is-disabled/.test(raP.cls) && await ra.$eval('#toggle-password', b => b.disabled)
    && !(await kpOpen(ra)) && !(await ra.evaluate(() => document.activeElement && document.activeElement.id === 'login-id')), '로그인 입력창: 비활성 상태(기기 정보 없음) — 눌러도 포커스·키패드 없음');
  await regShot(ra, 'A-no-device');

  /* Google 계정 로그인 — 성공(키패드가 열린 채 눌러도 동작) · 실패 · 취소 */
  const rgo = await regPage();
  ok(await rgo.$eval('#google-label', e => e.textContent) === 'Google 계정으로 로그인' && await rgo.$eval('#login-id', e => e.labels[0].textContent) === '이메일', '등록: 로그인 화면에 이메일 입력 + [Google 계정으로 로그인]');
  await rgo.click('#login-id'); ok(await kpOpen(rgo), '등록: (준비) 이메일 입력창 키패드 열림');
  await rgo.click('#google-login'); await sleep(100);
  ok(!(await kpOpen(rgo)) && await rgo.evaluate(() => document.getElementById('login-button').disabled && document.getElementById('google-login').disabled
    && document.getElementById('google-login').classList.contains('is-loading') && document.getElementById('google-label').textContent === 'Google 계정 확인 중…'), '등록: Google 로그인 중 키패드 닫힘·두 로그인 버튼 잠금');
  await rgo.waitForSelector('#register-view:not([hidden])', { timeout: 4000 }); await waitStores(rgo);
  ok((await storeNames(rgo)).length === 20, '등록: Google 로그인 성공 → 매장·화면 선택');
  const rgf = await regPage('?settopUniqueId=DEMO-SETTOP-01&google=fail');
  await rgf.click('#google-login'); await rgf.waitForSelector('#login-message:not([hidden])', { timeout: 4000 });
  ok(await text(rgf, '#login-message') === 'Google 계정으로 로그인하지 못했습니다. 계정 권한을 확인해 주세요.' && !(await rgf.$eval('#google-login', b => b.disabled)) && !(await rgf.$eval('#login-button', b => b.disabled)), '등록: Google 로그인 실패 안내, 버튼 복구');
  await regShot(rgf, 'I-google-fail');
  const rgc = await regPage('?settopUniqueId=DEMO-SETTOP-01&google=cancel');
  await rgc.click('#google-login'); await rgc.waitForFunction(() => !document.getElementById('google-login').disabled, { timeout: 4000 });
  ok(await view(rgc) === 'login' && await text(rgc, '#login-message') === '' && await rgc.$eval('#google-label', e => e.textContent) === 'Google 계정으로 로그인', '등록: Google 로그인 취소 → 안내 없이 원래 상태');

  /* 로그인 입력창 Floating Label — 기본 · 포커스 모션 · 값 유지 · 복귀 · 라벨 클릭 · Tab 이동 */
  const rfl = await regPage();
  let fe = await fl(rfl, 'login-id'), fp = await fl(rfl, 'password');
  ok(atRest(fe) && atRest(fp) && fe.inside && fe.bc === C.gray && fe.lc === C.label && !(await rfl.$('#login-form .field-label')),
    '로그인 입력창 ①: 기본은 라벨이 입력창 안(위쪽 별도 라벨 없음) · 회색 테두리');
  const tr = await rfl.$eval('#login-id', i => { const l = getComputedStyle(i.nextElementSibling); return [l.transitionDuration, l.transitionTimingFunction, getComputedStyle(i).transitionDuration]; });
  ok(tr[0] === '0.2s, 0.2s' && tr[1].startsWith('cubic-bezier(0, 0, 0.2, 1)') && tr[2] === '0.18s, 0.18s', '로그인 입력창: 라벨 200ms · 테두리 180ms, ease-out');
  /* 포커스 순간부터 프레임마다 라벨 위치를 기록: 중간 위치를 거쳐 0.26초 안에 테두리 위에 도착 */
  const mv = await rfl.evaluate(() => new Promise(res => {
    const i = document.getElementById('login-id'), l = i.nextElementSibling, out = [], t0 = performance.now();
    const tick = () => { const ib = i.getBoundingClientRect(), lb = l.getBoundingClientRect(); out.push([performance.now() - t0, lb.top + lb.height / 2 - ib.top]); if (performance.now() - t0 < 320) requestAnimationFrame(tick); else res(out); };
    i.focus(); requestAnimationFrame(tick);
  }));
  const arrive = (mv.find(([, m]) => Math.abs(m) < .5) || [999])[0];
  ok(mv.some(([, m]) => m > 1 && m < 23) && arrive > 120 && arrive < 260, `로그인 입력창 ②: 포커스 → 라벨이 중간 위치를 거쳐 ${Math.round(arrive)}ms에 테두리 위 도착`);
  fe = await fl(rfl, 'login-id');
  ok(floated(fe) && fe.lc === C.blue && fe.bc === C.blue && fe.ih === 48 && await kpOpen(rfl), '로그인 입력창 ②: 라벨 80%·#3B66F1, 테두리 #3B66F1, 입력창 높이 그대로(48)');
  await rfl.keyboard.type('demo@example.com'); await kpKey(rfl, 'enter'); await settle();
  fe = await fl(rfl, 'login-id'); fp = await fl(rfl, 'password');
  ok(floated(fe) && fe.lc === C.label && fe.bc === C.gray && /is-filled/.test(fe.cls) && !fe.focused, '로그인 입력창 ③: 이메일 입력 후 포커스 해제 → 라벨 위 유지, 테두리 회색');
  await rfl.keyboard.type('pw'); await settle(); fp = await fl(rfl, 'password');
  ok(floated(fp) && fp.focused && fp.lc === C.blue && fp.bc === C.blue && await rfl.$eval('#password', i => i.value) === 'pw', '로그인 입력창 ④: 비밀번호 포커스·입력 중 라벨 위 고정, 파란 테두리 유지');
  await rfl.keyboard.down('Shift'); await rfl.keyboard.press('Tab'); await rfl.keyboard.up('Shift');
  ok(await rfl.evaluate(() => document.activeElement.id) === 'login-id' && await kpOpen(rfl), '로그인 입력창 ⑧: Shift+Tab으로 이메일로 이동(키패드 유지)');
  for (let k = 0; k < 16; k++) await rfl.keyboard.press('Backspace');
  await rfl.keyboard.press('Tab'); await settle(); fe = await fl(rfl, 'login-id');
  ok(atRest(fe) && fe.bc === C.gray && fe.lc === C.label && await rfl.evaluate(() => document.activeElement.id) === 'password', '로그인 입력창 ⑥: 값을 지우고 포커스 해제 → 라벨이 안쪽으로 복귀 · Tab으로 비밀번호 이동');
  await rfl.click('#login-id-field .fl-label');
  ok(await rfl.evaluate(() => document.activeElement.id) === 'login-id' && await kpOpen(rfl), '로그인 입력창: 안쪽 라벨을 누르면 이메일 입력창으로 포커스');
  await rfl.keyboard.type('a@b.co'); await rfl.click('#password'); await settle();
  await rfl.click('#login-id-field .fl-label'); await settle(); fe = await fl(rfl, 'login-id');
  ok(fe.focused && floated(fe) && await kpOpen(rfl), '로그인 입력창: 위로 올라간 라벨을 눌러도 이메일 입력창으로 포커스(키패드 유지)');
  await regShot(rfl, 'L-floating-label');
  /* 동작 줄이기 설정: 전환 없이 바로 */
  const rrm = await (async () => { const ctx = await browser.createBrowserContext(); const r = await ctx.newPage(); await r.setViewport({ width: 1280, height: 720 }); await r.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); r.on('pageerror', e => errors.push('[register rm] ' + e.message)); await r.goto(REG + '?settopUniqueId=DEMO-SETTOP-01'); await r.evaluate(() => document.fonts.ready); return r; })();
  const rmv = await rrm.evaluate(() => new Promise(res => { const i = document.getElementById('login-id'), l = i.nextElementSibling; i.focus(); requestAnimationFrame(() => { const ib = i.getBoundingClientRect(), lb = l.getBoundingClientRect(); res([lb.top + lb.height / 2 - ib.top, getComputedStyle(l).transitionDuration]); }); }));
  ok(Math.abs(rmv[0]) < 1 && /^0s/.test(rmv[1]), '로그인 입력창: 동작 줄이기(prefers-reduced-motion) → 라벨 즉시 이동');
  /* 브라우저 자동 완성(저장된 계정): 크롬 기본 연파랑 배경(#E8F0FE)이 생기지 않고 흰 배경 · 본래 글자색 유지. CDP로 :autofill 상태를 강제해 확인 */
  const autofill = async (r, id, focus) => {
    const c = await r.createCDPSession(); await c.send('DOM.enable'); await c.send('CSS.enable');
    const { root } = await c.send('DOM.getDocument'); const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + id });
    if (focus) await r.focus('#' + id); else await r.evaluate(() => document.activeElement && document.activeElement.blur());
    await c.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] }); await settle(); await sleep(200);
    const v = await r.$eval('#' + id, e => [e.matches(':-webkit-autofill'), getComputedStyle(e).backgroundColor, getComputedStyle(e).webkitTextFillColor]);
    await c.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); await c.detach(); return v;
  };
  const afs = [await autofill(rfl, 'login-id', false), await autofill(rfl, 'password', true), await autofill(rrm, 'login-id', false)];
  ok(afs.every(v => v[0] && v[1] === 'rgb(255, 255, 255)' && v[2] === 'rgb(26, 33, 48)'), '로그인 입력창: 브라우저 자동 완성 → 연파랑 배경 없이 흰 배경·글자색 유지(이메일·비밀번호·포커스·동작 줄이기)');

  /* 로그인 입력창 오류 — 빈 값 · 이메일 형식 · 서버 거절(비밀번호 오류). 확인을 통과하지 못하면 로그인 API를 부르지 않는다 */
  const rv = await regPage(); await countLogin(rv);
  await rv.click('#login-button'); await settle();
  fe = await fl(rv, 'login-id'); fp = await fl(rv, 'password');
  ok(fe.err === '이메일을 입력해 주세요.' && fp.err === '비밀번호를 입력해 주세요.' && fe.errBelow && fp.errBelow && fe.bc === C.red && fe.lc === C.red && fp.bc === C.red
    && await rv.evaluate(() => window.__loginCalls) === 0 && await text(rv, '#login-message') === '', '로그인 입력창 ⑦: 빈 값 → 두 입력창 빨간 테두리·라벨, 아래에 안내, API 호출 없음');
  await rv.click('#login-id'); await rv.keyboard.type('demo'); await settle(); fe = await fl(rv, 'login-id');
  ok(fe.err === '' && !/is-error/.test(fe.cls) && fe.bc === C.blue, '로그인 입력창: 입력하면 그 칸의 오류가 지워짐');
  await rv.click('#password'); await rv.keyboard.type('x'); await rv.keyboard.press('Enter'); await settle();
  fe = await fl(rv, 'login-id'); fp = await fl(rv, 'password');
  ok(fe.err === '이메일 형식이 올바르지 않습니다. 예: name@company.com' && /is-error/.test(fe.cls) && fp.err === '' && !/is-error/.test(fp.cls)
    && await rv.evaluate(() => window.__loginCalls) === 0 && !(await kpOpen(rv)), '로그인 입력창 ⑦: 이메일 형식 오류(Enter 키) → 이메일만 오류, API 호출 없음');
  await regShot(rv, 'L-email-format-error');
  await rv.click('#login-id'); await settle(); fe = await fl(rv, 'login-id');
  ok(fe.focused && fe.bc === C.red && fe.lc === C.red && floated(fe), '로그인 입력창: 오류 칸에 포커스해도 빨간색 유지');
  await rv.keyboard.type('@example.com'); await rv.keyboard.press('Enter');
  ok(await rv.evaluate(() => document.activeElement.id) === 'password', '로그인 입력창 ⑧: 이메일에서 Enter → 비밀번호로 이동(기존 [다음] 동작)');
  await rv.keyboard.press('Enter');
  await rv.waitForSelector('#password-error:not([hidden])', { timeout: 4000 }); await settle();
  fe = await fl(rv, 'login-id'); fp = await fl(rv, 'password');
  ok(fp.err === '로그인하지 못했습니다. 이메일·비밀번호와 계정 권한을 확인해 주세요.' && /is-error/.test(fe.cls) && /is-error/.test(fp.cls) && fe.err === '' && fp.bc === C.red
    && await rv.evaluate(() => window.__loginCalls) === 1 && await text(rv, '#login-message') === '', '로그인 입력창 ⑦: 비밀번호 오류(서버 거절) → 두 칸 빨간색, 안내는 비밀번호 아래 한 번');
  await regShot(rv, 'L-password-error');
  await rv.click('#password'); await rv.keyboard.press('Backspace'); fe = await fl(rv, 'login-id'); fp = await fl(rv, 'password');
  ok(!/is-error/.test(fe.cls) && !/is-error/.test(fp.cls) && fp.err === '', '로그인 입력창: 다시 입력하면 서버 거절 오류가 두 칸 모두 지워짐');
  await rv.keyboard.type('demo1234'); await rv.keyboard.press('Enter');
  await rv.waitForSelector('#register-view:not([hidden])', { timeout: 4000 }); await waitStores(rv);
  ok(await rv.evaluate(() => window.__loginCalls) === 2 && await rv.$eval('#password', i => i.value) === '' && !/is-filled/.test(await rv.$eval('#password-field', e => e.className)),
    '로그인 입력창 ⑨: Enter 키로 로그인 성공 → 매장·화면 선택, 비밀번호 칸 비움');
  await rv.click('#store-search');
  ok(await rv.$eval('#store-search', i => { const c = getComputedStyle(i); return c.boxShadow.includes('rgb(219, 231, 255)') && c.borderTopWidth === '1px' && i.className === 'input'; }),
    '로그인 입력창 ⑩: 다른 입력창(매장 검색 · 공통 .input) 스타일은 그대로');

  /* 1) 로그인 — 키패드 완료 키 흐름(이메일 '다음' → 비밀번호 '로그인'), 비밀번호 표시/숨김, 실패 안내 */
  const r1 = await regPage();
  await regShot(r1, '01-login');
  await r1.click('#login-id');
  ok(await kpOpen(r1) && await r1.$eval('#kp-sim .kp-enter', b => b.textContent) === '다음', '등록: 로그인 입력창 누르면 키패드 표시(완료 키 = 다음)');
  await r1.keyboard.type('demo@example.com'); await kpKey(r1, 'enter');
  ok(await r1.evaluate(() => document.activeElement.id) === 'password' && await r1.$eval('#kp-sim .kp-enter', b => b.textContent) === '로그인', '등록: 이메일 [다음] → 비밀번호로 이동');
  await r1.keyboard.type('x'); await r1.click('#toggle-password');
  const shown = await r1.$eval('#password', e => e.type) === 'text' && await r1.$eval('#toggle-password', b => b.getAttribute('aria-pressed') === 'true' && getComputedStyle(b.querySelector('.ic-eye')).display === 'block' && getComputedStyle(b.querySelector('.ic-eye-off')).display === 'none') && await kpOpen(r1);
  await r1.click('#toggle-password');
  ok(shown && await r1.$eval('#password', e => e.type) === 'password' && await r1.$eval('#toggle-password', b => b.getAttribute('aria-pressed') === 'false' && getComputedStyle(b.querySelector('.ic-eye-off')).display === 'block'), '등록: 비밀번호 표시/숨김 아이콘 전환(키패드 유지)');
  ok(await r1.$eval('#toggle-password', b => { const r = b.querySelector('.ic-eye-off').getBoundingClientRect(); return r.width === 24 && r.height === 24; }), '등록: 비밀번호 눈 아이콘 24×24');
  await regShot(r1, '02-login-keypad');
  await kpKey(r1, 'enter');
  await r1.waitForFunction(() => !document.querySelector('#password-error').hidden, { timeout: 4000 });
  ok(await view(r1) === 'login' && (await text(r1, '#password-error')).includes('로그인하지 못했습니다') && !(await kpOpen(r1)), '등록: 로그인 실패 안내(비밀번호 아래, 키패드 닫힘)');
  await r1.$eval('#login-id', e => { e.value = ''; }); await r1.$eval('#password', e => { e.value = ''; });
  await regLogin(r1);
  ok(await view(r1) === 'register' && await r1.$eval('#workspace', e => e.textContent) === '검증용 워크스페이스' && (await storeNames(r1)).length === 20, '등록: 로그인 후 매장 목록(20개씩)');
  ok(await r1.$eval('.reg-head', h => !/기기 ID|DEMO-SETTOP-01/.test(h.textContent) && h.querySelectorAll('.meta-item').length === 1), '등록: 상단에 기기 ID 없음(워크스페이스만)');
  ok(await r1.$eval('#register-button', b => b.disabled) && await r1.$eval('#screen-search', e => e.disabled)
    && await text(r1, '#picked-store') === '선택 안 함' && (await text(r1, '#screen-list')).includes('매장을 선택하면'), '등록: 매장 선택 전 화면 검색·연결 버튼 비활성');
  await regShot(r1, '03-select');

  /* 11) 1280×720 — 페이지 스크롤 없음, 상단·하단 고정 위치 */
  const layout = r => r.evaluate(() => {
    const R = id => document.getElementById(id).getBoundingClientRect(), de = document.documentElement;
    return { sw: de.scrollWidth, sh: de.scrollHeight, head: R('register-view').top, foot: R('register-button').bottom, footBar: document.querySelector('.reg-foot').getBoundingClientRect().bottom,
      search: R('store-search').bottom, storeTop: R('store-list').top, panels: [...document.querySelectorAll('.panel')].map(p => [p.getBoundingClientRect().left, p.getBoundingClientRect().right]) };
  });
  const L0 = await layout(r1);
  ok(L0.sw <= 1280 && L0.sh <= 720 && L0.head === 0 && L0.footBar === 720 && L0.panels.every(([a, b]) => a >= 0 && b <= 1280), '등록: 1280×720 잘림·페이지 스크롤 없음');

  /* 6) 키패드 표시·숨김 — 목록만 키패드 높이만큼 줄고 입력창·하단 버튼은 가려지지 않음 */
  await r1.click('#store-search');
  const L1 = await layout(r1);
  ok(await kpOpen(r1) && await appH(r1) === 720 - KP && L1.footBar === 720 - KP && L1.search < 720 - KP && L1.foot < 720 - KP, '등록: 키패드 열림 → 레이아웃 높이 조정, 검색창·연결 버튼 안 가려짐');
  await kpKey(r1, 'close');
  ok(!(await kpOpen(r1)) && await appH(r1) === 720 && (await layout(r1)).footBar === 720, '등록: 키패드 닫힘 → 레이아웃 복원');

  /* 2) 매장 검색 — 키패드로 '강남' 입력, 입력을 멈추면 검색 */
  await r1.click('#store-search'); await kpType(r1, ['ㄱ', 'ㅏ', 'ㅇ', 'ㄴ', 'ㅏ', 'ㅁ']);
  ok(await r1.$eval('#store-search', e => e.value) === '강남', '등록: 가상 키패드 한글 조합 입력');
  await r1.waitForFunction(() => document.querySelectorAll('#store-list .row[data-branch]').length === 1, { timeout: 4000 });
  /* 7) 키패드가 열린 채 결과 확인·선택 */
  const hitBottom = await r1.$eval('#store-list .row[data-branch]', b => b.getBoundingClientRect().bottom);
  ok(await kpOpen(r1) && hitBottom < 720 - KP && JSON.stringify(await storeNames(r1)) === '["강남점"]' && await r1.$eval('#store-list mark', m => m.textContent) === '강남', '등록: 키패드 열린 채 매장 검색 결과 보임(일치 부분 강조)');
  await regShot(r1, '04-store-keypad');
  await r1.click('#store-list .row[data-branch]'); await waitScreens(r1);
  /* 3) 매장 선택 → 같은 화면에서 화면 목록 갱신 */
  ok(!(await kpOpen(r1)) && await text(r1, '#screen-store') === '강남점' && await text(r1, '#picked-store') === '강남점'
    && await r1.$eval('#store-list .row.is-on .row-name', e => e.textContent) === '강남점', '등록: 매장 선택 → 키패드 닫힘·선택 표시');
  ok(JSON.stringify(await screenRows(r1)) === JSON.stringify([['카운터 화면', '연결 가능', false, false], ['입구 화면', '연결됨', true, false]])
    && await text(r1, '#screen-count') === '화면 2 · 연결 가능 1', '등록: 선택한 매장의 화면 목록·연결 상태 표시');
  /* 5) 연결된 화면은 선택 불가 */
  await r1.evaluate(() => document.querySelector('#screen-list .row[data-settop="102"]').click());
  ok(await r1.$eval('#register-button', b => b.disabled) && await text(r1, '#picked-screen') === '선택 안 함', '등록: 연결됨 화면은 선택 불가·연결 버튼 비활성 유지');
  await r1.click('#screen-list .row[data-settop="101"]');
  ok(!(await r1.$eval('#register-button', b => b.disabled)) && await text(r1, '#picked-screen') === '카운터 화면', '등록: 화면 선택 → 하단에 매장·화면 표시, 연결 버튼 활성');
  await regShot(r1, '05-selected');

  /* B) 매장 검색 결과 없음 → [다시 검색] */
  await searchStore(r1, '없는매장');
  ok((await text(r1, '#store-list')).includes('‘없는매장’ 검색 결과가 없어요') && await text(r1, '#picked-store') === '강남점', '등록: 매장 검색 결과 없음(선택은 유지)');
  ok(await r1.$eval('#store-list .state', s => !s.querySelector('p') && s.querySelector('[data-act="clear-store-search"]').textContent === '다시 검색'), '등록: 매장 검색 결과 없음 → 제목과 [다시 검색]만');
  await regShot(r1, 'B-store-empty');
  await r1.click('#store-list [data-act="clear-store-search"]'); await r1.waitForFunction(() => document.querySelectorAll('#store-list .row[data-branch]').length === 20, { timeout: 4000 });
  ok(await r1.$eval('#store-search', e => e.value) === '', '등록: [다시 검색] → 검색어 지움·전체 매장 목록');

  /* 8) 목록 독립 스크롤 + 끝까지 내리면 다음 페이지 */
  const before = await layout(r1);
  await r1.$eval('#store-list', e => { e.scrollTop = e.scrollHeight; });
  await r1.waitForFunction(() => document.querySelectorAll('#store-list .row[data-branch]').length > 20, { timeout: 4000 });
  const after = await layout(r1);
  ok(await r1.$eval('#store-list', e => e.scrollTop > 0) && await r1.$eval('#screen-list', e => e.scrollTop === 0) && after.search === before.search && after.footBar === 720 && after.sh <= 720,
    '등록: 매장 목록만 스크롤(검색창·하단 고정), 끝에서 다음 페이지');

  /* 3) 다른 매장 선택 → 화면 목록 갱신, 선택한 화면 초기화. CMS 임시 ID(myscreen-) 화면은 연결 가능(기존 정책) */
  await searchStore(r1, '서초'); await pickStore(r1, '서초점');
  ok(JSON.stringify(await screenRows(r1)) === JSON.stringify([['입구 화면', '연결 가능', false, false], ['주문 대기 화면', '연결 가능', false, false]])
    && await text(r1, '#picked-screen') === '선택 안 함' && await r1.$eval('#register-button', b => b.disabled), '등록: 매장 바꾸면 화면 목록 갱신·화면 선택 초기화(임시 ID 화면은 연결 가능)');

  /* 4) 화면 검색 + 단일 선택 (화면 20개 매장) */
  await searchStore(r1, '롯데'); await pickStore(r1, '롯데월드몰 잠실 지하 1층 푸드코트점');
  ok((await screenRows(r1)).length === 20 && await r1.$eval('#screen-list', e => e.scrollHeight > e.clientHeight), '등록: 화면이 많으면 화면 목록 안에서 스크롤');
  await r1.click('#screen-search'); await kpType(r1, ['1']);
  const filtered = (await screenRows(r1)).map(x => x[0]);
  ok(await kpOpen(r1) && filtered.length === 11 && filtered.every(n => n.includes('1')), '등록: 키패드 열린 채 화면명 검색(바로 거름)');
  await r1.click('#screen-list .row[data-settop]:not([disabled])');
  ok(!(await kpOpen(r1)) && (await screenRows(r1)).filter(x => x[3]).length === 1, '등록: 화면 선택 → 키패드 닫힘');
  const firstPick = await text(r1, '#picked-screen');
  await r1.evaluate(() => [...document.querySelectorAll('#screen-list .row[data-settop]:not([disabled])')][1].click());
  const on = (await screenRows(r1)).filter(x => x[3]);
  ok(on.length === 1 && on[0][0] === await text(r1, '#picked-screen') && on[0][0] !== firstPick, '등록: 화면은 하나만 선택(단일 선택)');
  await r1.click('#screen-search'); await kpType(r1, ['9']);
  ok(JSON.stringify((await screenRows(r1)).map(x => x[0])) === '["푸드코트 메뉴보드 19"]', '등록: 화면 검색 결과 1건(19)');
  await kpType(r1, ['9']);
  ok((await text(r1, '#screen-list')).includes('‘199’와 일치하는 화면이 없어요') && await r1.$eval('#screen-list .state', s => !s.querySelector('p') && s.querySelector('[data-act="clear-screen-search"]').textContent === '다시 검색'), '등록: 화면 검색 결과 없음 → 제목과 [다시 검색]만');
  await regShot(r1, 'H-screen-empty');
  await r1.click('#screen-list [data-act="clear-screen-search"]');
  ok((await screenRows(r1)).length === 20 && await r1.$eval('#screen-search', e => e.value) === '', '등록: 화면 [다시 검색] → 검색어 지움·전체 화면 목록');
  await kpKey(r1, 'close');

  /* C) 모든 화면이 연결된 매장 */
  await searchStore(r1, '역삼'); await pickStore(r1, '역삼점');
  ok(!(await r1.$('#screen-note, .list-note')) && /연결 가능 0$/.test(await text(r1, '#screen-count')) && (await screenRows(r1)).every(x => x[2]) && await r1.$eval('#register-button', b => b.disabled), '등록: 모든 화면이 연결된 매장 → 안내 배너 없이 연결 가능 0·모두 선택 불가·연결 버튼 비활성(C)');
  await regShot(r1, 'C-all-linked');

  /* 9) 연결 요청 → 연결 중 잠금(중복 제출 방지) → 완료(매장·화면 표시, 앱 복귀) */
  await searchStore(r1, '강남'); await pickStore(r1, '강남점'); await r1.click('#screen-list .row[data-settop="101"]');
  await countRegister(r1);
  /* 완료 화면이 한 번이라도 보였는지·완료 신호 횟수를 기록(송출 화면으로 넘어가도 남게 sessionStorage) */
  await r1.evaluate(() => {
    const n = window.SettopRegNative, f = n.notifyRegistered, done = document.getElementById('success-view');
    n.notifyRegistered = function () { sessionStorage.setItem('__notified', String(+(sessionStorage.getItem('__notified') || 0) + 1)); return f.apply(this, arguments); };
    new MutationObserver(() => { if (!done.hidden) sessionStorage.setItem('__doneShown', '1'); }).observe(done, { attributes: true });
  });
  await r1.click('#register-button'); await r1.click('#register-button'); await sleep(150);
  const locked = await r1.evaluate(() => ['register-button', 'store-search', 'screen-search', 'reload-stores', 'reload-screens', 'logout'].every(id => document.getElementById(id).disabled)
    && document.getElementById('register-button').textContent === '연결 중…' && !!document.querySelector('#register-button .spinner') && window.__regCalls === 1);
  ok(locked, '등록: 연결 중 로딩·선택 잠금·중복 제출 방지(요청 1회)');
  await regShot(r1, '06-connecting');
  /* 연결 완료 → 완료 화면 없이 화면을 검게 덮고 바로 송출 화면(목 모드: index.html) → 방금 연결한 매장·화면으로 송출 */
  await r1.waitForFunction(() => window.__settop && window.__settop.mode === 'playing', { timeout: 6000 });
  const played = await r1.evaluate(() => { const p = window.__settop.pairing; return { path: location.pathname, store: p.store.name, panel: p.panel.name, sn: p.stb.sn,
    doneShown: sessionStorage.getItem('__doneShown') === '1', notified: +sessionStorage.getItem('__notified') }; });
  ok(!played.doneShown && played.notified === 1 && played.path.endsWith('/index.html') && played.store === '강남점' && played.panel === '카운터 화면' && played.sn === 'DEMO-SETTOP-01',
    '등록: 연결 완료 → 완료 화면 없이 바로 송출 화면(완료 신호 1회, 관리 메뉴 연결 정보는 방금 연결한 매장·화면)');
  await sleep(900); await regShot(r1, '07-player');

  /* 10) 앱 복귀 실패(D) → [앱으로 돌아가기]는 완료 신호만 다시 보냄(등록 API 재호출 없음) */
  const rd = await regPage('?settopUniqueId=DEMO-SETTOP-01&bridge=fail');
  await regLogin(rd); await searchStore(rd, '강남'); await pickStore(rd, '강남점'); await rd.click('#screen-list .row[data-settop="101"]');
  await countRegister(rd);
  await rd.click('#register-button'); await rd.waitForSelector('#success-view:not([hidden])', { timeout: 4000 });
  ok(!(await rd.$eval('#retry-bridge', b => b.hidden)) && (await text(rd, '#bridge-status')).includes('앱으로 돌아가지 못했어요') && await text(rd, '#done-screen') === '카운터 화면',
    '등록: 앱 복귀 실패 때만 완료 화면 + 안내 + [앱으로 돌아가기](D)');
  await regShot(rd, 'D-bridge-fail');
  ok(await rd.evaluate(() => { window.SyncsignNative = { notifyRegistered() {} }; const u = window.SettopRegNative.playerUrl({ store: '강남점', panel: '카운터 화면', sn: 'X' }); delete window.SyncsignNative; return u === ''; }),
    '등록: 실제 앱(브리지 있음)에서는 페이지가 송출 화면으로 이동하지 않음(전환은 앱이 함)');
  await rd.click('#retry-bridge');
  ok(await rd.evaluate(() => document.getElementById('retry-bridge').hidden && !!document.querySelector('.leave-veil') && window.__regCalls === 1),
    '등록: [앱으로 돌아가기] → 완료 신호만 재전송(등록 요청 1회 그대로) → 송출 화면으로');

  /* 연결 요청 실패 — 응답 없음 / 거절 → 안내 + 화면 목록 다시 불러옴, 화면 다시 선택해야 연결 가능 */
  const rt = await regPage('?settopUniqueId=DEMO-SETTOP-01&connect=timeout');
  await regLogin(rt); await searchStore(rt, '강남'); await pickStore(rt, '강남점'); await rt.click('#screen-list .row[data-settop="101"]');
  await rt.click('#register-button'); await rt.waitForFunction(() => !document.querySelector('#reg-message').hidden, { timeout: 4000 }); await waitScreens(rt);
  ok((await text(rt, '#reg-message')).includes('서버에 연결하지 못했습니다') && (await text(rt, '#reg-message')).includes('화면 목록을 다시 불러왔어요')
    && await text(rt, '#picked-screen') === '선택 안 함' && await rt.$eval('#register-button', b => b.disabled && b.textContent === '셋탑 연결') && (await screenRows(rt)).length === 2, '등록: 연결 응답 없음 → 안내·화면 목록 새로 불러옴·다시 선택');
  await regShot(rt, 'E-connect-fail');
  await rt.click('#screen-list .row[data-settop="101"]'); await rt.click('#register-button');
  await rt.waitForFunction(() => location.pathname.endsWith('/index.html') || !!document.querySelector('.leave-veil'), { timeout: 4000 });
  ok(true, '등록: 다시 선택 후 연결 성공 → 송출 화면으로');
  /* 실제 앱(브리지 있음): 완료 신호 뒤 화면을 검게 덮고 앱의 전환을 기다림. 5초가 지나도 페이지가 보이면 완료 화면으로 안내 */
  const rn = await (async () => { const ctx = await browser.createBrowserContext(); const r = await ctx.newPage(); await r.setViewport({ width: 1280, height: 720 });
    r.on('pageerror', e => errors.push('[register native] ' + e.message));
    await r.evaluateOnNewDocument(() => { window.SyncsignNative = { notifyRegistered() { window.__nativeCalls = (window.__nativeCalls || 0) + 1; } }; });
    await r.goto(REG + '?settopUniqueId=DEMO-SETTOP-01'); await r.evaluate(() => document.fonts.ready); return r; })();
  await regLogin(rn); await searchStore(rn, '강남'); await pickStore(rn, '강남점'); await rn.click('#screen-list .row[data-settop="101"]'); await rn.click('#register-button');
  await rn.waitForSelector('.leave-veil.on', { timeout: 4000 });
  const waiting = await rn.evaluate(() => ({ done: !document.getElementById('success-view').hidden, calls: window.__nativeCalls, path: location.pathname }));
  await rn.waitForSelector('#success-view:not([hidden])', { timeout: 7000 });
  const fallback = await rn.evaluate(() => ({ veil: !!document.querySelector('.leave-veil'), path: location.pathname, status: document.getElementById('bridge-status').textContent }));
  ok(!waiting.done && waiting.calls === 1 && fallback.path.endsWith('/register.html') && !fallback.veil && fallback.status.includes('앱으로 연결 완료를 전달했어요'),
    '등록: 실제 앱은 완료 신호 1회 후 앱 전환을 기다림, 5초 넘게 남아 있으면 완료 화면으로 안내');
  const rj = await regPage('?settopUniqueId=DEMO-SETTOP-01&connect=reject');
  await regLogin(rj); await searchStore(rj, '강남'); await pickStore(rj, '강남점'); await rj.click('#screen-list .row[data-settop="101"]');
  await rj.click('#register-button'); await rj.waitForFunction(() => !document.querySelector('#reg-message').hidden, { timeout: 4000 });
  ok((await text(rj, '#reg-message')).includes('요청을 처리하지 못했습니다') && await view(rj) === 'register', '등록: 연결 요청 거절 안내');

  /* 매장 조회 실패 · 다음 페이지 실패 · 화면 목록 조회 실패 → [다시 시도] */
  const rs = await regPage('?settopUniqueId=DEMO-SETTOP-01&fail=stores');
  await regLogin(rs);
  ok((await text(rs, '#store-list')).includes('매장 목록을 불러오지 못했어요') && await text(rs, '#workspace') === '불러오기 실패', '등록: 매장 조회 실패 안내');
  await regShot(rs, 'F-stores-fail');
  await rs.click('#store-list [data-act="retry-stores"]'); await rs.waitForSelector('#store-list .row[data-branch]', { timeout: 4000 });
  ok((await storeNames(rs)).length === 20 && await text(rs, '#workspace') === '검증용 워크스페이스', '등록: 매장 조회 [다시 시도]');
  const rm = await regPage('?settopUniqueId=DEMO-SETTOP-01&fail=more');
  await regLogin(rm); await rm.$eval('#store-list', e => { e.scrollTop = e.scrollHeight; });
  await rm.waitForSelector('#store-list .row-more-fail', { timeout: 4000 });
  await rm.$eval('#store-list', e => { e.scrollTop = e.scrollHeight; }); await rm.click('#store-list [data-act="more-stores"]');
  await rm.waitForFunction(() => document.querySelectorAll('#store-list .row[data-branch]').length === 40, { timeout: 4000 });
  ok(true, '등록: 매장 다음 페이지 실패 → [다시 시도]로 이어서 불러옴');
  const rg = await regPage('?settopUniqueId=DEMO-SETTOP-01&fail=screens');
  await regLogin(rg); await searchStore(rg, '강남'); await pickStore(rg, '강남점');
  ok((await text(rg, '#screen-list')).includes('화면 목록을 불러오지 못했어요') && await rg.$eval('#register-button', b => b.disabled), '등록: 화면 목록 조회 실패 안내');
  await regShot(rg, 'G-screens-fail');
  await rg.click('#screen-list [data-act="retry-screens"]'); await rg.waitForSelector('#screen-list .row[data-settop]', { timeout: 4000 });
  ok((await screenRows(rg)).length === 2, '등록: 화면 목록 [다시 시도]');

  /* 세션 만료(401) → 로그인 화면 */
  const rx = await regPage(); await regLogin(rx);
  await rx.evaluate(() => sessionStorage.setItem('syncsign.settop.registration.token', 'EXPIRED')); await rx.click('#reload-stores');
  await rx.waitForSelector('#login-view:not([hidden])', { timeout: 4000 });
  ok((await text(rx, '#login-message')).includes('로그인이 만료되었습니다'), '등록: 세션 만료 → 로그인 화면');

  /* 다른 계정으로 로그인 → 로그인 화면 */
  const rl = await regPage(); await regLogin(rl); await rl.click('#logout');
  ok(await view(rl) === 'login' && await text(rl, '#login-message') === '', '등록: 다른 계정으로 로그인 → 로그인 화면');

  /* ═══ 해상도별(1920×540 · 1920×360 · 1280×720) — 같은 구조, 높이에 맞춘 크기. 각 해상도에서 7가지 상황 ═══ */
  const SPEC = { /* 크기 단계별 기대값: 상단 · 하단 · 검색창 · 목록 행 · 연결 버튼 */
    't-wide': { head: 52, foot: 72, search: 46, row: 56, btn: 56 },
    't-compact': { head: 40, foot: 60, search: 38, row: 44, btn: 48 },
    't-roomy': { head: 64, foot: 76, search: 44, row: 52, btn: 52 },
  };
  const geo = r => r.evaluate(() => {
    const R = e => { if (typeof e === 'string') e = document.querySelector(e); if (!e) return null; const b = e.getBoundingClientRect(); return b.width || b.height ? { t: b.top, b: b.bottom, l: b.left, r: b.right, h: b.height, w: b.width } : null; };
    const de = document.documentElement, rows = [...document.querySelectorAll('#screen-list .row[data-settop], #store-list .row[data-branch]')];
    const sim = document.getElementById('kp-sim');
    return { W: innerWidth, H: innerHeight, sw: de.scrollWidth, sh: de.scrollHeight, cls: document.getElementById('app').className,
      head: R('.reg-head'), body: R('.reg-body'), foot: R('.reg-foot'), msg: R('#reg-message'), store: R('.panel-store'), screen: R('.panel-screen'),
      sTitle: R('.panel-store .panel-title'), sSearch: R('.panel-store .search-row'), cTitle: R('.panel-screen .panel-title'), cSearch: R('.panel-screen .search-row'),
      pickStore: R('.pick-store'), pickScreen: R('.pick-screen'), btn: R('#register-button'), storeSearch: R('#store-search'), screenSearch: R('#screen-search'),
      storeList: R('#store-list'), screenList: R('#screen-list'), row: rows.length ? R(rows[0]) : null,
      sim: sim && !sim.hidden ? R(sim) : null, nameSize: rows.length ? parseFloat(getComputedStyle(rows[0]).fontSize) : 0 };
  });
  const inView = (g, x) => x && x.t >= 0 && x.b <= g.H + 0.5 && x.l >= 0 && x.r <= g.W + 0.5;
  /* 잘림·겹침 없음: 상단 < 본문 < 하단, 좌우 패널, 패널 머리(제목·검색), 하단(매장·화면·버튼) */
  const layoutOk = g => g.sw <= g.W && g.sh <= g.H && inView(g, g.body) && inView(g, g.btn) && inView(g, g.foot)
    && (!g.head || g.head.b <= g.body.t + 0.5) && g.body.b <= g.foot.t + 0.5 && g.store.r <= g.screen.l
    && (g.sTitle.r <= g.sSearch.l + 0.5 || g.sTitle.b <= g.sSearch.t + 0.5) && (g.cTitle.r <= g.cSearch.l + 0.5 || g.cTitle.b <= g.cSearch.t + 0.5)
    && g.pickStore.r <= g.pickScreen.l + 0.5 && g.pickScreen.r <= g.btn.l + 0.5;
  for (const [W, H, tier] of [[1920, 540, 't-wide'], [1920, 360, 't-compact'], [1280, 720, 't-roomy']]) {
    const res = `${W}×${H}`, sp = SPEC[tier], shotR = (r, n) => r.screenshot({ path: path.join(SHOTS, `reg-${W}x${H}-${n}.png`) });
    const rr = await (async () => { const ctx = await browser.createBrowserContext(); const r = await ctx.newPage(); await r.setViewport({ width: W, height: H }); r.on('pageerror', e => errors.push(`[register ${res}] ` + e.message)); await r.goto(REG + '?settopUniqueId=DEMO-SETTOP-01&bridge=fail'); /* 끝에서 앱 복귀 실패 → 완료 화면 크기 확인 */ await r.evaluate(() => document.fonts.ready); return r; })();
    /* 로그인 카드: 화면 안에 들어오고, 키패드가 열려도 입력창이 키패드 위에 보임 */
    const card = await rr.$eval('#login-view .card', e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; });
    await rr.click('#login-id'); const lg = await geo(rr);
    const idBottom = await rr.$eval('#login-id', e => e.getBoundingClientRect().bottom);
    ok(card && lg.sim && idBottom <= lg.sim.t && lg.cls.includes(tier), `${res}: 로그인 화면 잘림 없음, 키패드 위에 입력창 보임(${tier})`);
    await settle();
    const le = await fl(rr, 'login-id'), lp = await fl(rr, 'password'), cardTop = await rr.$eval('#login-view .card', e => e.getBoundingClientRect().top);
    const ih = tier === 't-roomy' ? 48 : 43;   /* 세로가 짧은 화면은 2026-12-21 시안(입력창 43px) */
    ok(floated(le) && le.inside && le.ltop >= Math.max(0, cardTop) && atRest(lp) && le.ih === ih && lp.ih === ih && Math.abs(le.iw - lp.iw) < 1 && (ih - 20) / 2 - le.lgap >= 3,
      `${res}: 입력창 ${ih}px, 위로 올라간 라벨이 잘리지 않고 입력 글자와 ${Math.round((ih - 20) / 2 - le.lgap)}px 이상 떨어짐`);
    const lb = await rr.$eval('#login-button', e => e.getBoundingClientRect().toJSON()), gb = await rr.$eval('#google-login', e => e.getBoundingClientRect().toJSON());
    ok(tier === 't-roomy' ? gb.top >= lb.bottom && Math.abs(gb.width - lb.width) < 1 : Math.abs(gb.top - lb.top) < 1 && Math.abs(lb.left - gb.right - 8) < .5 && Math.abs(gb.height - lb.height) < 1 && gb.height === 43,
      `${res}: Google 로그인 버튼 ${tier === 't-roomy' ? '[로그인] 아래' : '[로그인] 왼쪽 한 줄(간격 8px, 높이 43px)'}, 겹침 없음`);
    if (tier !== 't-roomy') { /* 2026-12-21 짧은 화면 로그인 시안: 카드 855×207, 태그는 안내 문구 아래(로고 옆 태그 숨김) */
      const lc = await rr.evaluate(() => { const v = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { w: b.width, h: b.height, t: b.top, l: b.left, shown: !!(b.width || b.height) }; };
        return { card: v('#login-view .card'), headTag: v('#login-view .card-head .tag'), under: v('#login-view .tag-under'), desc: v('#login-view .card-desc') }; });
      ok(Math.round(lc.card.w) === 855 && lc.card.h >= 207 && !lc.headTag.shown && lc.under.shown && lc.under.t >= lc.desc.t + lc.desc.h && Math.abs(lc.under.l - lc.desc.l) < .5,
        `${res}: 로그인 카드 855px, 「셋탑 등록」 태그는 안내 문구 아래`);
    }
    if (W === 1920) await shotR(rr, '0-login-keypad');
    await rr.keyboard.type('demo@example.com'); await kpKey(rr, 'enter'); await rr.keyboard.type('demo1234'); await kpKey(rr, 'enter');
    await rr.waitForSelector('#register-view:not([hidden])'); await waitStores(rr);
    /* 1) 매장이 많은 경우 */
    let g = await geo(rr);
    ok(layoutOk(g) && Math.round(g.head.h) === sp.head && Math.round(g.foot.h) === sp.foot && Math.round(g.storeSearch.h) === sp.search && Math.round(g.row.h) === sp.row && Math.round(g.btn.h) === sp.btn,
      `${res}: 상단 ${sp.head} · 하단 ${sp.foot} · 검색 ${sp.search} · 행 ${sp.row} · 버튼 ${sp.btn}, 잘림·겹침 없음`);
    const ratio = g.store.w / (g.screen.r - g.store.l);
    ok(ratio >= 0.25 && ratio <= 0.28 && Math.abs(g.pickScreen.l - g.screen.l) < 1, `${res}: 매장 영역 ${(ratio * 100).toFixed(1)}%(25~28%), 하단 선택 값이 패널 열과 맞음`);
    ok(await rr.$eval('#store-list', e => e.scrollHeight > e.clientHeight) && g.storeList.h >= 3 * sp.row, `${res}: 매장 많음 → 매장 목록 안에서 스크롤, 3줄 이상 보임`);
    await shotR(rr, '1-stores');
    /* 2) 화면 2개 매장 */
    await searchStore(rr, '강남'); await pickStore(rr, '강남점');
    g = await geo(rr);
    const lastRow = await rr.$$eval('#screen-list .row[data-settop]', es => es[es.length - 1].getBoundingClientRect().bottom);
    ok((await screenRows(rr)).length === 2 && lastRow <= g.screenList.b && layoutOk(g), `${res}: 화면 2개 매장 → 두 줄 모두 보임`);
    await rr.click('#screen-list .row[data-settop="101"]');
    await shotR(rr, '2-two-screens');
    /* 3) 화면 20개 매장 */
    await searchStore(rr, '롯데'); await pickStore(rr, '롯데월드몰 잠실 지하 1층 푸드코트점');
    const before = await geo(rr);
    await rr.$eval('#screen-list', e => { e.scrollTop = e.scrollHeight; });
    const after = await geo(rr);
    ok((await screenRows(rr)).length === 20 && await rr.$eval('#screen-list', e => e.scrollTop > 0) && await rr.$eval('#store-list', e => e.scrollTop === 0)
      && after.foot.t === before.foot.t && after.screenSearch.t === before.screenSearch.t && layoutOk(after), `${res}: 화면 20개 → 화면 목록만 스크롤, 검색창·하단 고정`);
    await rr.$eval('#screen-list', e => { e.scrollTop = 0; });
    await shotR(rr, '3-many-screens');
    /* 4) 연결 가능한 화면 없음 */
    await searchStore(rr, '역삼'); await pickStore(rr, '역삼점');
    g = await geo(rr);
    ok(Math.abs(g.screenList.t - g.cSearch.b) < 20 && await rr.$eval('#register-button', b => b.disabled) && layoutOk(g), `${res}: 연결 가능한 화면 없음 → 안내 배너 없이 검색창 바로 아래 목록, 연결 버튼 비활성`);
    await shotR(rr, '4-all-linked');
    /* 5) 검색창 포커스 → 키패드 열림: 검색창·결과가 키패드 위, 연결 버튼은 키패드와 겹치지 않음 */
    await rr.$eval('#store-search', e => { e.value = ''; }); await rr.click('#store-search');
    g = await geo(rr);
    const tight = H - g.sim.h < 360;
    ok(g.sim && Math.round(await appH(rr)) === Math.round(H - g.sim.h) && !g.head && g.storeSearch.b <= g.sim.t && g.storeList.b <= g.sim.t + 0.5
      && (tight ? !g.foot : g.foot.b <= g.sim.t + 0.5) && g.cls.includes(tier), `${res}: 키패드 열림 → 상단 숨김${tight ? '·하단 숨김' : ''}, 검색창·목록·버튼이 키패드와 안 겹침`);
    /* 6) 키패드 열린 채 검색 → 선택 → 키패드 닫힘·레이아웃 복원·입력값 유지 */
    await kpType(rr, ['ㅅ', 'ㅓ']);
    await rr.waitForFunction(() => [...document.querySelectorAll('#store-list .row[data-branch] .row-name')].map(e => e.textContent).join() === '서초점', { timeout: 4000 });
    g = await geo(rr);
    ok(g.row && g.row.b <= g.sim.t && JSON.stringify(await storeNames(rr)) === '["서초점"]', `${res}: 키패드 열린 채 매장 검색 결과가 키패드 위에 보임`);
    await shotR(rr, '5-store-keypad');
    await rr.click('#store-list .row[data-branch]'); await waitScreens(rr);
    g = await geo(rr);
    ok(!g.sim && Math.round(await appH(rr)) === H && g.head && Math.round(g.foot.b) === H && layoutOk(g) && await rr.$eval('#store-search', e => e.value) === '서' && await text(rr, '#picked-store') === '서초점',
      `${res}: 매장 선택 → 키패드 닫힘, 레이아웃 복원, 검색어·선택 유지`);
    await searchStore(rr, '롯데'); await pickStore(rr, '롯데월드몰 잠실 지하 1층 푸드코트점');
    await rr.click('#screen-search'); await kpType(rr, ['1']);
    g = await geo(rr);
    const visibleRows = await rr.$$eval('#screen-list .row[data-settop]', (es, top) => es.filter(e => e.getBoundingClientRect().bottom <= top + 0.5).length, Math.min(g.sim.t, g.screenList.b));
    ok(g.screenSearch.b <= g.sim.t && visibleRows >= 2, `${res}: 키패드 열린 채 화면 검색 결과 ${visibleRows}줄 보임`);
    await shotR(rr, '6-screen-keypad');
    await rr.click('#screen-list .row[data-settop]:not([disabled])');
    g = await geo(rr);
    ok(!g.sim && await rr.$eval('#screen-search', e => e.value) === '1' && await text(rr, '#picked-screen') === '푸드코트 메뉴보드 01' && layoutOk(g), `${res}: 화면 선택 → 키패드 닫힘, 검색어·선택 유지`);
    /* 7) 하단 연결 버튼 노출 → 연결 → (앱 복귀 실패 시) 완료 화면도 잘림 없음 */
    ok(inView(g, g.btn) && Math.round(g.foot.b) === H && !(await rr.$eval('#register-button', b => b.disabled)) && g.nameSize >= 16, `${res}: 하단 연결 버튼 보임·활성(화면명 ${g.nameSize}px)`);
    await shotR(rr, '7-ready');
    await rr.click('#register-button'); await rr.waitForSelector('#success-view:not([hidden])', { timeout: 4000 });
    const done = await rr.$eval('#success-view .card', e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.right <= innerWidth; });
    ok(done && await text(rr, '#done-screen') === '푸드코트 메뉴보드 01' && !(await rr.$eval('#retry-bridge', b => b.hidden)), `${res}: 앱 복귀 실패 때의 완료 화면 잘림 없음`);
    await shotR(rr, '8-done');
  }

  /* 파일로 직접 열기(쿼리 없음) → 데모 기기 ID로 시작 */
  const rf = await browser.newPage();
  rf.on('pageerror', e => errors.push('[register file] ' + e.message));
  await rf.goto('file://' + path.join(ROOT, 'public/register.html')); await sleep(400);
  ok(rf.url().includes('settopUniqueId=DEMO-SETTOP-01') && !(await rf.$eval('#login-button', b => b.disabled)), '등록: register.html 직접 열기(서버 없이)도 동작');

  ok(errors.length === 0, `페이지 오류 없음${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  fail++; console.log('FAIL  예외: ' + e.message);
} finally {
  await browser.close(); srv.kill();
}
console.log(`\n${pass} passed, ${fail} failed  (스크린샷: tests/shots/)`);
process.exit(fail ? 1 : 0);
