/* Syncsign 셋탑 앱 — 송출 화면 + 우측 상단 관리 메뉴
   앱 실행 → 연결된 화면의 콘텐츠 송출
   송출 중 우측 상단 호버 → ⋯ 버튼 → 클릭 → 관리 메뉴(연결 상태 · 매장 · 화면)
     ├ 앱 종료 → 네이티브 종료(연결 정보 유지)
     └ 셋탑 연결 해제 → (확인창 없이) 서버 해제 → 송출 종료 → 셋탑 등록 페이지 로그인 화면(앱 유지)
   CMS에서 연결 해제(detachStb)도 같은 applyUnpaired() 경로.
   연결 해제 후에는 다시 연결할 수 있게 등록 페이지(register.html)의 로그인 화면으로 돌아간다(2026-12-21 요청). */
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
    mode: 'boot',     // boot | playing | unpaired | exited
    pairing: null,    // 현재 연결 정보(api.js 모델)
    run: 0,           // 화면 전환 토큰 — 이전 화면의 비동기 응답이 늦게 도착해도 무시
    slideTimer: null, menu: null, menuIdle: null, unpairing: false, unpairErr: false,
  };

  /* 등록 페이지에서 연결을 마치고 넘어온 첫 송출: 등록 페이지가 검게 덮으며 끝나므로, 검은 바탕에서 첫 콘텐츠가 서서히 나타나게 한다 */
  let fadeIn = new URLSearchParams(location.search).get('from') === 'register';

  function setMode(m) { S.mode = m; document.body.dataset.mode = m; }
  function stopAll() {
    S.run++;
    clearInterval(S.slideTimer); S.slideTimer = null;
    S.unpairing = false; S.unpairErr = false;
    closeMenu(true);
  }

  /* ═══════════ 부팅 → 송출 ═══════════ */
  async function boot() {
    stopAll(); setMode('boot'); screenEl.innerHTML = '';
    const run = S.run;
    let p = null;
    try { p = await Api.getPairing(); } catch { /* 조회 실패 — 송출은 하고 관리 메뉴에서 연결 정보 재조회 */ }
    if (run !== S.run) return;
    showPlayer(p || {});
  }

  /* 데모 콘텐츠(메뉴보드 2장 순환). TODO(API): 연결된 화면의 편성(일정·재생목록)을 받아 재생 */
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
    if (fadeIn) { fadeIn = false; slides[0].classList.remove('on'); void slides[0].offsetWidth; slides[0].classList.add('on'); }
    let i = 0;
    S.slideTimer = setInterval(() => {
      slides[i].classList.remove('on'); i = (i + 1) % slides.length; slides[i].classList.add('on');
    }, C.SLIDE_MS);
  }

  /* 결과 안내 화면(프로토타입 전용) — 브라우저에서 [앱 종료]를 대신한다. 실제 앱에서는 앱이 닫힌다 */
  function showEnd(mode, title, sub, actionLabel) {
    stopAll(); setMode(mode); S.pairing = null;
    screenEl.innerHTML = `<section class="end" aria-label="${esc(title)}"><b>${esc(title)}</b><span>${esc(sub)}</span><button class="btn" data-relaunch>${esc(actionLabel)}</button></section>`;
    $('[data-relaunch]', screenEl).onclick = boot;
  }

  /* 연결 해제 공통 처리 — 앱(관리 메뉴)·CMS(detachStb) 어느 쪽에서 해제돼도 동일하게:
     연결 정보 비움 → 송출 종료 → 등록 페이지 로그인 화면. 앱은 종료하지 않는다.
     송출 화면을 0.5초 동안 검게 덮은 뒤 이동하고, 등록 페이지는 검은 화면에서 서서히 나타난다(등록 완료 → 송출 전환을 거꾸로).
     기기 ID(stb.sn)를 settopUniqueId로 넘겨 등록 페이지가 같은 기기로 시작한다.
     TODO(NATIVE): 실제 앱은 연결 해제 후 기기 정보 쿼리(settopUniqueId·apkVer·settopModel 등)를 붙여 등록 페이지를 연다 */
  function applyUnpaired() {
    const sn = S.pairing && S.pairing.stb && S.pairing.stb.sn;
    stopAll(); setMode('unpaired'); S.pairing = null;
    screenEl.classList.add('leaving');
    setTimeout(() => location.replace('register.html?from=player' + (sn ? '&settopUniqueId=' + encodeURIComponent(sn) : '')), 500);
  }
  Api.onRemoteUnpair(() => { if (S.mode === 'playing') applyUnpaired(); });

  /* ═══════════ 우측 상단 호버 → 더보기(⋯) 버튼 → 관리 메뉴 ═══════════
     마우스: HOT_ZONE_PX 영역에 올리면 ⋯ 버튼 노출, 벗어나면 숨김.
     터치(마우스 없는 기기): 영역을 탭하면 버튼 노출, MORE_HIDE_MS 뒤 자동 숨김. */
  document.documentElement.style.setProperty('--hot-zone', C.HOT_ZONE_PX + 'px');
  hot.innerHTML = `<button class="more-btn" id="more-btn" aria-label="셋탑 관리" aria-haspopup="dialog" aria-expanded="false">${IC.dots}</button>`;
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
    const p = S.pairing || {};
    const status = navigator.onLine ? ['연결됨', 'on'] : ['오프라인', 'off'];
    const storeName = p.store && p.store.name, panelName = p.panel && p.panel.name;
    const missing = !storeName || !panelName;
    return `<dl class="mgr-kv">
        <dt>연결 상태</dt><dd data-v="status"><span class="st ${status[1]}"><span class="dot" aria-hidden="true"></span>${status[0]}</span></dd>
        ${missing ? '' : `<dt>매장</dt><dd title="${esc(storeName)}" data-v="store">${esc(storeName)}</dd><dt>화면</dt><dd title="${esc(panelName)}" data-v="panel">${esc(panelName)}</dd>`}
      </dl>
      ${missing ? `<div class="mgr-empty">매장·화면 정보를 불러오지 못했어요</div>
        <button class="mgr-retry" data-act="reload" ${info === 'loading' ? 'disabled' : ''}>${info === 'loading' ? '불러오는 중…' : '다시 불러오기'}</button>` : ''}`;
  }
  function drawMenu(info) {
    if (!S.menu) return;
    /* 연결 정보(회색 박스) → [앱 종료] → [셋탑 연결 해제] 순. 되돌리기 어려운 연결 해제를 맨 아래에 둔다.
       연결 해제는 확인창 없이 즉시 실행 — 처리 중에는 두 버튼 잠금 + 스피너, 실패하면 메뉴 안에 안내 + [다시 시도] */
    const busy = S.unpairing ? 'disabled' : '';
    S.menu.innerHTML = `<div class="mgr-card" role="dialog" aria-label="셋탑 관리">
      <div class="mgr-info">${infoHtml(info)}</div>
      ${S.unpairErr ? `<div class="mgr-err" role="alert">${IC.alert}<span>연결을 해제하지 못했어요. 네트워크 연결을 확인하고 다시 시도해주세요.</span></div>` : ''}
      <div class="mgr-actions">
        <button class="mgr-btn" data-act="exit" ${busy}>앱 종료</button>
        <button class="mgr-btn danger" data-act="unpair" ${busy} ${S.unpairing ? 'aria-busy="true"' : ''}>${S.unpairing ? '<span class="spinner"></span>연결 해제 중' : S.unpairErr ? '다시 시도' : '셋탑 연결 해제'}</button>
      </div>
    </div>`;
  }
  function openMenu() {
    if (S.menu || S.mode !== 'playing') return;
    S.unpairErr = false;
    S.menu = document.createElement('div'); S.menu.className = 'mgr';
    layer.appendChild(S.menu);
    drawMenu();
    S.menu.addEventListener('click', onMenuClick);
    S.menu.addEventListener('pointermove', bumpIdle);
    showMore(); moreBtn.setAttribute('aria-expanded', 'true');
    bumpIdle();
  }
  function closeMenu(force) {
    if (!S.menu || (S.unpairing && !force)) return; // 연결 해제 처리 중에는 닫지 않음
    clearTimeout(S.menuIdle); S.menu.remove(); S.menu = null;
    moreBtn.setAttribute('aria-expanded', 'false');
    if (!hot.matches(':hover')) hideMore();
  }
  /* 네트워크 상태가 바뀌면 열린 메뉴의 연결 상태를 갱신 */
  addEventListener('online', () => drawMenu());
  addEventListener('offline', () => drawMenu());
  function bumpIdle() { clearTimeout(S.menuIdle); S.menuIdle = setTimeout(closeMenu, C.MENU_IDLE_MS); }
  document.addEventListener('pointerdown', e => {
    if (S.menu && !S.menu.contains(e.target) && !moreBtn.contains(e.target)) closeMenu();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeMenu();
  });

  async function onMenuClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    bumpIdle();
    const act = b.dataset.act;
    if (act === 'unpair') unpairNow();
    else if (act === 'exit') { closeMenu(); exitApp(); }
    else if (act === 'reload') {
      drawMenu('loading');
      const run = S.run;
      try {
        const p = await Api.getConnection();
        if (run === S.run) S.pairing = p;
      } catch { /* 실패 시 안내 유지 */ }
      drawMenu();
    }
  }

  /* ═══════════ 셋탑 연결 해제 — 확인창 없이 즉시 ═══════════ */
  async function unpairNow() {
    if (S.unpairing || S.mode !== 'playing') return; // 처리 중 중복 클릭 · 이미 해제됨 방지
    S.unpairing = true; S.unpairErr = false; drawMenu();
    const run = S.run;
    try {
      await Api.unpair(S.pairing);
      if (run === S.run) applyUnpaired();
    } catch (ex) {
      if (run !== S.run) return; // 그 사이 CMS에서 해제돼 이미 전환됨
      if (ex && ex.code === 'ALREADY_UNPAIRED') { applyUnpaired(); return; }
      S.unpairing = false; S.unpairErr = true; drawMenu(); bumpIdle();
    }
  }

  /* ═══════════ 앱 종료 ═══════════
     기존 [닫기]와 동일 — 확인 없이 바로 종료. 연결 정보는 그대로 두므로 다시 실행하면 송출을 이어간다. */
  function exitApp() {
    if (Native.exitApp()) return;
    /* 브라우저 프로토타입: 탭을 닫을 수 없으므로 결과 안내 화면으로 대체 */
    showEnd('exited', '앱이 종료됐어요', '실제 앱에서는 Syncsign 앱이 닫혀요.', '다시 실행');
  }

  /* 테스트·디버깅용 읽기 전용 상태 */
  Object.defineProperty(window, '__settop', { value: { get mode() { return S.mode; }, get pairing() { return S.pairing; } } });

  boot();
})();
