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

/* 1) 서버 기동 */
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
const stored = () => page.evaluate(() => localStorage.getItem('settop.pairing'));
const moreVisible = () => page.$eval('#more-btn', b => getComputedStyle(b).opacity === '1' && getComputedStyle(b).pointerEvents !== 'none');
/* 우측 상단에 마우스를 올려 ⋯ 버튼을 띄운 뒤 클릭 */
const openMenu = async () => { await page.mouse.move(page.viewport().width - 30, 30); await sleep(250); await page.click('#more-btn'); await page.waitForSelector('.mgr'); };
const menuText = () => page.$eval('.mgr', e => e.innerText).catch(() => null);
const devClick = async act => { await page.click('[data-dev="toggle"]'); await page.click(`[data-dev="${act}"]`); };
const waitingSnapshot = () => page.$eval('.wait', e => ({ label: e.querySelector('.wait-label').textContent, guide: e.querySelector('.wait-guide').textContent, cells: e.querySelectorAll('.wait-code span').length }));

try {
  /* 2) 첫 실행 → 연결 대기 */
  await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  await waitMode('waiting');
  await page.waitForFunction(() => !!window.__settop.code);
  const code = await page.evaluate(() => window.__settop.code);
  ok(/^[A-Z0-9]{6}$/.test(code) && /[A-Z]/.test(code) && /[0-9]/.test(code), `연결 대기: 6자리 영문·숫자 코드 표시 (${code})`);
  const waitInitial = await waitingSnapshot();
  await page.screenshot({ path: path.join(SHOTS, '01-waiting.png') });

  /* 3) 연결 대기에서 메뉴 → 연결 상태 '연결 대기', 연결 해제 비활성 */
  await openMenu();
  ok((await menuText())?.includes('연결 대기'), '연결 대기 중 관리 메뉴: 연결 상태 "연결 대기" 표시');
  ok(await page.$eval('[data-act="unpair"]', b => b.disabled), '연결 대기 중 관리 메뉴: 셋탑 연결 해제 비활성(중복 해제 방지)');
  await page.keyboard.press('Escape');

  /* 4) CMS에서 코드 입력 → 송출 */
  await devClick('pair');
  await waitMode('playing');
  ok(!!(await page.$('.player .slide.on')), '셋탑 연결 후 콘텐츠 송출');
  await page.screenshot({ path: path.join(SHOTS, '02-playing.png') });

  /* 5) 호버 전 숨김 → 우측 상단 호버 시 ⋯ 노출 → 벗어나면 숨김 → 클릭 시 메뉴 */
  await page.mouse.move(960, 540); await sleep(250);
  ok(!(await moreVisible()), '평소에는 ⋯ 버튼 숨김');
  await page.mouse.move(page.viewport().width - 30, 30); await sleep(250);
  ok(await moreVisible(), '우측 상단 호버 시 ⋯ 버튼 노출');
  ok(!(await page.$('.mgr')), '호버만으로는 메뉴 미노출');
  await page.mouse.move(960, 540); await sleep(250);
  ok(!(await moreVisible()), '영역을 벗어나면 ⋯ 버튼 숨김');
  await openMenu();
  const mt = await menuText();
  ok(!!mt, '⋯ 버튼 클릭 → 관리 메뉴 노출');
  ok(mt?.includes('연결 상태') && mt?.includes('연결됨'), '연결 상태: 연결됨 표시');
  ok(mt?.includes('올데이디저트 본점') && mt?.includes('메인 메뉴보드'), '연결 정보: 매장명·화면명 표시');
  await page.mouse.move(960, 540); await sleep(250);
  ok(await moreVisible(), '메뉴가 열린 동안 ⋯ 버튼 유지');
  await page.click('#more-btn');
  ok(!(await page.$('.mgr')), '⋯ 버튼 다시 클릭 시 메뉴 닫힘');
  await openMenu();
  ok(mt?.includes('셋탑 연결 해제') && mt?.includes('앱 종료'), '관리 기능: 셋탑 연결 해제 / 앱 종료 분리 노출');
  const box = await page.$eval('.mgr', e => { const r = e.getBoundingClientRect(); return { r: innerWidth - r.right, t: r.top, w: r.width }; });
  ok(box.r === 16 && box.t === 64 && box.w === 384, '관리 메뉴 위치: ⋯ 버튼 아래 우측 정렬, 폭 384px');
  await sleep(300); await page.screenshot({ path: path.join(SHOTS, '03-menu.png') });

  /* 6) 연결 해제 → 취소 → 연결 유지 */
  await page.click('[data-act="unpair"]');
  const dlg = await page.$eval('.modal', e => e.innerText);
  ok(dlg.includes('셋탑 연결을 해제할까요?') && dlg.includes('현재 연결된 화면과의 연결이 해제됩니다.') && dlg.includes('취소') && dlg.includes('연결 해제'), '확인창 문구: 제목·내용·취소/연결 해제');
  await page.screenshot({ path: path.join(SHOTS, '04-confirm.png') });
  await page.click('[data-cancel]');
  ok((await mode()) === 'playing' && !!(await stored()) && !(await page.$('.modal')), '취소 시 연결·송출 유지');

  /* 7) 연결 해제 실패 → 안내, 송출 유지, 중복 클릭 1회만 처리 */
  await devClick('fail');
  await openMenu(); await page.click('[data-act="unpair"]');
  const before = await page.evaluate(() => window.SettopApi.mock.stats.unpair);
  await page.click('[data-ok]'); await page.$eval('[data-ok]', b => b.click()); await page.$eval('[data-ok]', b => b.click());
  await page.waitForSelector('.modal-err:not([hidden])', { timeout: 3000 });
  const after = await page.evaluate(() => window.SettopApi.mock.stats.unpair);
  ok(after - before === 1, `처리 중 중복 클릭 방지 (요청 ${after - before}회)`);
  ok((await page.$eval('.modal-err', e => e.innerText)).includes('연결을 해제하지 못했어요'), '연결 해제 실패 안내 표시');
  ok((await mode()) === 'playing' && !!(await stored()), '실패 시 연결·송출 유지');
  await page.screenshot({ path: path.join(SHOTS, '05-fail.png') });

  /* 8) 다시 시도 → 연결 해제 → 연결 대기(앱 유지) */
  await page.click('[data-ok]');
  await waitMode('waiting');
  await page.waitForFunction(() => !!window.__settop.code);
  ok(!(await stored()), '연결 해제: 연결 관계 삭제');
  ok(!(await page.$('.player')), '연결 해제: 송출 종료');
  const waitAfterDevice = await waitingSnapshot();
  ok(JSON.stringify(waitAfterDevice) === JSON.stringify(waitInitial), '연결 해제 후 최초 연결 대기 화면과 동일한 화면');
  ok((await mode()) !== 'exited', '연결 해제 후 앱 종료되지 않음');
  const code2 = await page.evaluate(() => window.__settop.code);
  ok(code2 && code2 !== code, `연결 대기: 새 연결 코드 발급 (${code2})`);

  /* 9) CMS에서 연결 해제 → 같은 연결 대기 화면 */
  await devClick('pair'); await waitMode('playing');
  await devClick('remote'); await waitMode('waiting');
  await page.waitForFunction(() => !!window.__settop.code);
  ok(JSON.stringify(await waitingSnapshot()) === JSON.stringify(waitInitial), 'CMS에서 연결 해제 시에도 같은 연결 대기 화면');

  /* 10) 관리 메뉴 열린 채 CMS 해제 → 메뉴 닫히고 연결 대기 */
  await devClick('pair'); await waitMode('playing');
  await openMenu(); await page.click('[data-act="unpair"]');
  await page.evaluate(() => window.SettopApi.mock.remoteUnpair());
  await waitMode('waiting');
  ok(!(await page.$('.modal')) && !(await page.$('.mgr')), '확인창 열린 상태에서 CMS 해제 → 확인창 닫히고 연결 대기');

  /* 11) 연결 정보 누락 → 오류 상태 → 다시 불러오기 */
  await page.waitForFunction(() => !!window.__settop.code);
  await devClick('pair'); await waitMode('playing');
  await devClick('drop');
  await openMenu();
  ok((await menuText())?.includes('매장·화면 정보를 불러오지 못했어요'), '연결 정보 누락 시 오류 상태 표시');
  await page.click('[data-act="reload"]');
  await page.waitForFunction(() => document.querySelector('.mgr dd[data-v="store"]'), { timeout: 3000 });
  ok((await menuText())?.includes('올데이디저트 본점'), '다시 불러오기로 연결 정보 복구');
  await page.keyboard.press('Escape');

  /* 12) 새로고침 → 연결 유지 */
  await page.reload(); await waitMode('playing');
  ok(true, '새로고침 후 연결·송출 유지');

  /* 13) 앱 종료 → 종료 화면(프로토타입), 연결 정보 유지 → 다시 실행 시 송출 */
  await openMenu(); await page.click('[data-act="exit"]');
  ok((await mode()) === 'exited' && !(await page.$('.player')), '앱 종료: 확인 없이 즉시 종료');
  ok(!!(await stored()), '앱 종료는 연결을 해제하지 않음');
  await page.screenshot({ path: path.join(SHOTS, '06-exited.png') });
  await page.click('[data-relaunch]'); await waitMode('playing');
  ok(true, '다시 실행 시 기존 연결로 송출 재개');

  /* 14) 네이티브 브릿지가 있으면 네이티브 종료 호출 */
  const called = await page.evaluate(() => { let c = 0; window.SyncsignNative = { exitApp: () => c++ }; const r = window.SettopNative.exitApp(); delete window.SyncsignNative; return r && c === 1; });
  ok(called, '네이티브 브릿지 exitApp 호출');

  /* 15) 1280×720 화면에서도 메뉴·대기 화면 표시 */
  await page.setViewport({ width: 1280, height: 720 });
  await openMenu();
  const fits = await page.$eval('.mgr', e => e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().bottom <= innerHeight);
  ok(fits, '1280×720: 관리 메뉴 화면 안에 표시');
  await sleep(300); await page.screenshot({ path: path.join(SHOTS, '07-menu-720p.png') });

  /* 16) 파일로 직접 열기(env.js 없음) → 목 모드 동작 */
  const p2 = await browser.newPage();
  p2.on('pageerror', e => errors.push('[file] ' + e.message));
  await p2.goto('file://' + path.join(ROOT, 'public/index.html'));
  await p2.waitForFunction(() => window.__settop && (window.__settop.mode === 'waiting' || window.__settop.mode === 'playing'), { timeout: 4000 });
  ok(true, 'index.html 직접 열기(서버 없이)도 동작');

  ok(errors.length === 0, `페이지 오류 없음${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  fail++; console.log('FAIL  예외: ' + e.message);
} finally {
  await browser.close(); srv.kill();
}
console.log(`\n${pass} passed, ${fail} failed  (스크린샷: tests/shots/)`);
process.exit(fail ? 1 : 0);
