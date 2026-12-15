/* Syncsign 셋탑 앱 — 화면 흐름
   boot → (연결 정보 있음) 송출 / (없음) 연결 대기
   연결 대기 ─CMS에서 코드 입력→ 송출
   송출 ─우측 상단 호버→ ⋯ 버튼 ─클릭→ 관리 메뉴(연결 상태·매장·화면)
        ├ 셋탑 연결 해제 → 확인 → 서버 해제 → 송출 종료 → 연결 대기(앱 유지)
        └ 앱 종료 → 네이티브 종료(연결 정보 유지)
   CMS에서 연결 해제(detachStb) → 같은 applyUnpaired() 경로로 연결 대기 */
(() => {
  'use strict';
  const C = window.SETTOP_CONFIG, Api = window.SettopApi, Native = window.SettopNative;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const screenEl = $('#screen'), layer = $('#layer'), hot = $('#hot');

  /* CMS 아이콘(mod-panels.js IC) 재사용 */
  const IC = {
    dots: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
    alert: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
  };

  const S = {
    mode: 'boot',     // boot | waiting | playing | exited
    pairing: null,    // 현재 연결 정보(api.js 모델)
    run: 0,           // 화면 전환 토큰 — 이전 화면의 비동기 응답이 늦게 도착해도 무시
    pairAbort: null, slideTimer: null, codeTimer: null,
    menu: null, menuIdle: null, dialog: null, unpairing: false,
  };

  function setMode(m) { S.mode = m; document.body.dataset.mode = m; renderDev(); }
  function stopAll() {
    S.run++;
    clearInterval(S.slideTimer); S.slideTimer = null;
    clearTimeout(S.codeTimer); S.codeTimer = null;
    if (S.pairAbort) { S.pairAbort.abort(); S.pairAbort = null; }
    closeMenu(); closeDialog(true);
  }

  /* ═══════════ 부팅 ═══════════ */
  async function boot() {
    stopAll(); setMode('boot'); screenEl.innerHTML = '';
    const run = S.run;
    let p = null;
    try { p = await Api.getPairing(); } catch { /* 조회 실패 시 연결 대기로 */ }
    if (run !== S.run) return;
    p ? showPlayer(p) : showWaiting();
  }

  /* ═══════════ 연결 대기 화면 ═══════════
     앱 최초 실행 · 앱에서 연결 해제 · CMS에서 연결 해제 — 세 경우 모두 이 화면 하나를 쓴다. */
  function waitingHtml(code, err) {
    const chars = code ? code.split('') : Array(C.CODE_LEN).fill('');
    return `<section class="wait" aria-label="셋탑 연결 대기">
      <div class="wait-top"><img src="assets/logo-dark.svg" alt="Syncsign"></div>
      <div class="wait-main">
        <div class="wait-label">연결 코드</div>
        <div class="wait-code${code ? '' : ' loading'}" aria-label="연결 코드 ${esc(code || '')}">${chars.map(c => `<span>${esc(c)}</span>`).join('')}</div>
        <div class="wait-guide">Syncsign CMS <b>화면 관리</b>에서 이 코드를 입력하면 송출이 시작돼요.</div>
        <div class="wait-status${err ? ' err' : ''}" role="status">${err ? `${IC.alert}<span>연결 코드를 받지 못했어요. 잠시 후 다시 시도해요.</span>` : `<span class="spinner"></span><span>${code ? '연결을 기다리는 중' : '연결 코드를 받는 중'}</span>`}</div>
      </div>
      <div class="wait-foot"><span class="num">${esc(Api.deviceSn || '')}</span><span class="num">v${esc(C.APP_VERSION)}</span></div>
    </section>`;
  }
  async function showWaiting() {
    stopAll(); S.pairing = null; S.code = null; setMode('waiting');
    const run = S.run;
    screenEl.innerHTML = waitingHtml(null);
    let code;
    try { code = await Api.issueCode(); }
    catch {
      if (run !== S.run) return;
      screenEl.innerHTML = waitingHtml(null, true);
      S.codeTimer = setTimeout(() => { if (run === S.run) showWaiting(); }, C.CODE_RETRY_MS);
      return;
    }
    if (run !== S.run) return;
    S.code = code;
    screenEl.innerHTML = waitingHtml(code);
    const ac = new AbortController(); S.pairAbort = ac;
    renderDev();
    Api.waitForPairing(code, ac.signal)
      .then(p => { if (run === S.run) { S.pairAbort = null; showPlayer(p); } })
      .catch(() => { /* 화면 전환으로 취소됨 */ });
  }

  /* ═══════════ 송출 화면 ═══════════
     데모 콘텐츠(메뉴보드 2장 순환). TODO(API): 연결된 화면의 편성(일정·재생목록)을 받아 재생 */
  const MENU = [
    ['딸기 생크림 케이크', '6,800', '#F7C6CF', '#E27D8F'],
    ['바스크 치즈케이크', '6,500', '#F3D9A4', '#B9782F'],
    ['피스타치오 타르트', '7,200', '#D6E6B5', '#7E9E4A'],
    ['얼그레이 마들렌', '3,200', '#EED9BE', '#B48552'],
    ['무화과 크림치즈 스콘', '4,500', '#E7CBD8', '#8E5A73'],
    ['초코 브라우니', '4,800', '#C9A58E', '#5A3726'],
  ];
  function playerHtml() {
    return `<section class="player" aria-label="콘텐츠 송출">
      <div class="slide mb on">
        <div class="mb-head"><h1>DESSERT MENU</h1><span>매일 아침 굽는 디저트</span></div>
        <div class="mb-grid">${MENU.map(([n, pr, a, b]) => `<div class="mb-item"><span class="mb-ph" style="background:radial-gradient(circle at 35% 30%,${a},${b})"></span><div><b>${n}</b><i>${pr}원</i></div></div>`).join('')}</div>
      </div>
      <div class="slide promo">
        <span class="promo-ph"></span>
        <div><small>시즌 한정 · 12.1 – 2.28</small><h2>생딸기<br>타르트</h2><p>단 하나의 겨울 디저트<em>7,800원</em></p></div>
      </div>
    </section>`;
  }
  function showPlayer(p) {
    stopAll(); setMode('playing'); S.pairing = p;
    screenEl.innerHTML = playerHtml();
    const slides = [...screenEl.querySelectorAll('.slide')];
    let i = 0;
    S.slideTimer = setInterval(() => {
      slides[i].classList.remove('on'); i = (i + 1) % slides.length; slides[i].classList.add('on');
    }, C.SLIDE_MS);
  }

  /* 연결 해제 공통 처리 — 앱(관리 메뉴)·CMS(detachStb) 어느 쪽에서 해제돼도 동일하게:
     연결 정보 비움 → 송출 종료 → 연결 대기 화면. 앱은 종료하지 않는다. */
  function applyUnpaired() {
    S.pairing = null;
    showWaiting();
  }
  Api.onRemoteUnpair(() => { if (S.mode === 'playing') applyUnpaired(); });

  /* ═══════════ 우측 상단 호버 → 더보기(⋯) 버튼 → 관리 메뉴 ═══════════
     마우스: HOT_ZONE_PX 영역에 올리면 ⋯ 버튼 노출, 벗어나면 숨김.
     터치(마우스 없는 기기): 영역을 탭하면 버튼 노출, MORE_HIDE_MS 뒤 자동 숨김. */
  document.documentElement.style.setProperty('--hot-zone', C.HOT_ZONE_PX + 'px');
  hot.innerHTML = `<button class="more-btn" id="more-btn" aria-label="셋탑 관리" aria-haspopup="menu" aria-expanded="false">${IC.dots}</button>`;
  const moreBtn = $('#more-btn');
  let hideT = null;
  const showMore = () => { clearTimeout(hideT); hot.classList.add('show'); };
  const hideMore = (delay = 0) => {
    clearTimeout(hideT);
    hideT = setTimeout(() => { if (!S.menu) hot.classList.remove('show'); }, delay);
  };
  hot.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') showMore(); });
  hot.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideMore(); });
  hot.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { showMore(); hideMore(C.MORE_HIDE_MS); } });
  hot.addEventListener('contextmenu', e => e.preventDefault());
  moreBtn.addEventListener('click', () => { S.menu ? closeMenu() : openMenu(); });

  function infoHtml(info) {
    const p = S.pairing;
    const offline = !navigator.onLine;
    const status = !p ? ['연결 대기', 'wait'] : offline ? ['오프라인', 'off'] : ['연결됨', 'on'];
    const storeName = p && p.store && p.store.name, panelName = p && p.panel && p.panel.name;
    const missing = p && (!storeName || !panelName);
    const val = (v, key) => v ? `<dd title="${esc(v)}" data-v="${key}">${esc(v)}</dd>` : `<dd class="none" data-v="${key}">—</dd>`;
    return `<dl class="mgr-kv">
        <dt>연결 상태</dt><dd data-v="status"><span class="st ${status[1]}"><span class="dot" aria-hidden="true"></span>${status[0]}</span></dd>
        ${missing ? '' : `<dt>매장</dt>${val(storeName, 'store')}<dt>화면</dt>${val(panelName, 'panel')}`}
      </dl>
      ${missing ? `<div class="mgr-empty err">매장·화면 정보를 불러오지 못했어요</div>
        <button class="mgr-retry" data-act="reload" ${info === 'loading' ? 'disabled' : ''}>${info === 'loading' ? '불러오는 중…' : '다시 불러오기'}</button>` : ''}`;
  }
  function drawMenu(info) {
    if (!S.menu) return;
    const p = S.pairing;
    /* 연결 정보(회색 박스) → [앱 종료] → [셋탑 연결 해제] 순. 되돌리기 어려운 연결 해제를 맨 아래에 둔다 */
    S.menu.innerHTML = `<div class="mgr-card" role="dialog" aria-label="셋탑 관리">
      <div class="mgr-info">${infoHtml(info)}</div>
      <div class="mgr-actions">
        <button class="mgr-btn" data-act="exit">앱 종료</button>
        <button class="mgr-btn danger" data-act="unpair" ${p ? '' : 'disabled aria-disabled="true"'}>셋탑 연결 해제</button>
      </div>
    </div>`;
  }
  function openMenu() {
    if (S.menu || S.dialog || S.mode === 'exited' || S.mode === 'boot') return;
    S.menu = document.createElement('div'); S.menu.className = 'mgr';
    layer.appendChild(S.menu);
    drawMenu();
    S.menu.addEventListener('click', onMenuClick);
    S.menu.addEventListener('pointermove', bumpIdle);
    showMore(); moreBtn.setAttribute('aria-expanded', 'true');
    bumpIdle();
  }
  function closeMenu() {
    if (!S.menu) return;
    clearTimeout(S.menuIdle); S.menu.remove(); S.menu = null;
    moreBtn.setAttribute('aria-expanded', 'false');
    if (!hot.matches(':hover')) hideMore();
  }
  /* 네트워크 상태가 바뀌면 열린 메뉴의 연결 상태를 갱신 */
  addEventListener('online', () => drawMenu());
  addEventListener('offline', () => drawMenu());
  function bumpIdle() { clearTimeout(S.menuIdle); S.menuIdle = setTimeout(closeMenu, C.MENU_IDLE_MS); }
  document.addEventListener('pointerdown', e => {
    if (S.menu && !S.menu.contains(e.target) && !moreBtn.contains(e.target) && !S.dialog) closeMenu();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (S.dialog) closeDialog(); else closeMenu();
  });

  async function onMenuClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    bumpIdle();
    const act = b.dataset.act;
    if (act === 'unpair') { closeMenu(); openUnpairDialog(); }
    else if (act === 'exit') { closeMenu(); exitApp(); }
    else if (act === 'reload') {
      drawMenu('loading');
      const run = S.run;
      try {
        const p = await Api.getConnection();
        if (run === S.run && S.pairing) S.pairing = p;
      } catch { /* 실패 시 오류 상태 유지 */ }
      drawMenu();
    }
  }

  /* ═══════════ 셋탑 연결 해제 확인창 (CMS confirmDialog 구조 재사용) ═══════════ */
  function openUnpairDialog() {
    if (!S.pairing) return; // 이미 해제됨 — 중복 해제 방지
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="modal" style="width:min(420px,94vw)" role="alertdialog" aria-modal="true" aria-labelledby="ud-t" aria-describedby="ud-d">
      <div class="modal-head"><h2 id="ud-t">셋탑 연결을 해제할까요?</h2><div class="sub" id="ud-d">현재 연결된 화면과의 연결이 해제됩니다.</div></div>
      <div class="modal-err" role="alert" hidden></div>
      <div class="modal-foot"><span class="grow"></span><button class="btn" data-cancel>취소</button><button class="btn btn-danger" data-ok>연결 해제</button></div>
    </div>`;
    layer.appendChild(ov); S.dialog = ov;
    const ok = $('[data-ok]', ov), cancel = $('[data-cancel]', ov), err = $('.modal-err', ov);
    cancel.onclick = () => closeDialog();
    ov.addEventListener('pointerdown', e => { if (e.target === ov) closeDialog(); });
    ok.onclick = async () => {
      if (S.unpairing) return; // 처리 중 중복 클릭 방지
      if (!S.pairing) { closeDialog(true); return; }
      S.unpairing = true;
      ok.disabled = cancel.disabled = true; err.hidden = true;
      ok.innerHTML = '<span class="spinner inv"></span>연결 해제 중';
      const run = S.run;
      try {
        await Api.unpair(S.pairing);
        S.unpairing = false;
        if (run === S.run) { closeDialog(true); applyUnpaired(); }
      } catch (ex) {
        S.unpairing = false;
        if (run !== S.run) return; // 그 사이 CMS에서 해제돼 이미 연결 대기로 이동함
        if (ex && ex.code === 'ALREADY_UNPAIRED') { closeDialog(true); applyUnpaired(); return; }
        ok.disabled = cancel.disabled = false; ok.textContent = '다시 시도';
        err.innerHTML = `${IC.alert}<span>연결을 해제하지 못했어요. 네트워크 연결을 확인하고 다시 시도해주세요.</span>`;
        err.hidden = false;
      }
    };
    ok.focus();
  }
  function closeDialog(force) {
    if (!S.dialog) return;
    if (S.unpairing && !force) return; // 처리 중에는 닫지 않음
    S.dialog.remove(); S.dialog = null;
  }

  /* ═══════════ 앱 종료 ═══════════
     기존 [닫기]와 동일 — 확인 없이 바로 종료. 연결 정보는 그대로 두므로 다시 실행하면 송출을 이어간다. */
  function exitApp() {
    if (Native.exitApp()) return;
    /* 브라우저 프로토타입: 탭을 닫을 수 없으므로 종료 상태 화면으로 대체 */
    stopAll(); setMode('exited');
    screenEl.innerHTML = `<section class="exited" aria-label="앱 종료됨"><span>앱이 종료됐어요 (프로토타입 화면)</span><button class="btn" data-relaunch>다시 실행</button></section>`;
    $('[data-relaunch]', screenEl).onclick = boot;
  }

  /* ═══════════ 프로토타입 컨트롤 (목 모드 전용, 실제 앱 UI 아님) ═══════════ */
  let devEl = null, devOpen = false;
  function renderDev() {
    if (!C.DEV_TOOLS || !Api.mock) return;
    if (!devEl) {
      devEl = document.createElement('div'); devEl.className = 'dev'; document.body.appendChild(devEl);
      devEl.addEventListener('click', onDevClick);
    }
    const m = S.mode;
    devEl.classList.toggle('open', devOpen);
    devEl.innerHTML = `<button class="dev-tog" data-dev="toggle">프로토타입</button>
      ${devOpen ? `<div class="dev-panel">
        <div class="mp-title">CMS 동작 재현</div>
        <button data-dev="pair" ${m === 'waiting' && S.code && S.pairAbort ? '' : 'disabled'}>CMS에서 연결 코드 입력</button>
        <button data-dev="remote" ${m === 'playing' ? '' : 'disabled'}>CMS에서 셋탑 연결 해제</button>
        <div class="mp-title">예외 상황</div>
        <button data-dev="fail" ${m === 'playing' ? '' : 'disabled'}>다음 연결 해제 실패시키기</button>
        <button data-dev="drop" ${m === 'playing' && S.pairing ? '' : 'disabled'}>연결 정보 누락</button>
        <button data-dev="codefail" ${m === 'playing' ? '' : 'disabled'}>다음 코드 발급 실패시키기</button>
        <div class="mp-title">관리 메뉴: 우측 상단에 마우스를 올리고 ⋯ 클릭</div>
      </div>` : ''}`;
  }
  function onDevClick(e) {
    const b = e.target.closest('[data-dev]'); if (!b || b.disabled) return;
    const a = b.dataset.dev;
    if (a === 'toggle') devOpen = !devOpen;
    else {
      devOpen = false;
      if (a === 'pair') Api.mock.pair(S.code);
      else if (a === 'remote') Api.mock.remoteUnpair();
      else if (a === 'fail') { Api.mock.failNextUnpair(); toast('다음 연결 해제 요청이 실패해요'); }
      else if (a === 'drop') { S.pairing = { ...S.pairing, store: null, panel: null }; toast('연결 정보가 비었어요. 관리 메뉴에서 확인하세요'); }
      else if (a === 'codefail') { Api.mock.failNextCode(); toast('다음 연결 코드 발급이 실패해요'); }
    }
    renderDev();
  }

  /* ═══════════ 토스트 ═══════════ */
  function toast(msg) {
    let wrap = $('.toasts');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toasts'; layer.appendChild(wrap); }
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 2400);
  }

  /* 테스트·디버깅용 읽기 전용 상태 */
  Object.defineProperty(window, '__settop', { value: { get mode() { return S.mode; }, get pairing() { return S.pairing; }, get code() { return S.code; } } });

  boot();
})();
