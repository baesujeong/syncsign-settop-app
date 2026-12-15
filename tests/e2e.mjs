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

  /* 5) 다시 시도 → 해제 → 송출 종료, 앱은 유지 */
  await page.click('[data-act="unpair"]');
  await waitMode('unpaired');
  ok(!(await page.$('.player')) && !(await page.$('.mgr')), '연결 해제 후 송출 종료');
  ok((await page.$eval('.end', e => e.innerText)).includes('셋탑 연결이 해제됐어요'), '연결 해제 결과 안내');
  await page.screenshot({ path: path.join(SHOTS, '04-unpaired.png') });
  await page.click('[data-relaunch]'); await waitMode('playing');
  ok(true, '[다시 연결] → 송출');

  /* 6) 메뉴를 다시 열면 실패 안내는 초기화 */
  await openMenu();
  ok(!(await page.$('.mgr-err')) && (await page.$eval('[data-act="unpair"]', b => b.textContent)) === '셋탑 연결 해제', '메뉴 다시 열면 기본 상태');

  /* 7) CMS에서 연결 해제 → 같은 경로(메뉴 열린 상태) */
  await page.evaluate(() => window.SettopApi.simulateRemoteUnpair());
  await waitMode('unpaired');
  ok(!(await page.$('.mgr')), 'CMS 해제 시 메뉴 닫히고 같은 결과 화면');
  await page.click('[data-relaunch]'); await waitMode('playing');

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

  ok(errors.length === 0, `페이지 오류 없음${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  fail++; console.log('FAIL  예외: ' + e.message);
} finally {
  await browser.close(); srv.kill();
}
console.log(`\n${pass} passed, ${fail} failed  (스크린샷: tests/shots/)`);
process.exit(fail ? 1 : 0);
