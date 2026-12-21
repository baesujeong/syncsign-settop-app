/* 셋탑 등록(화면 연결) 페이지 — 로그인 → 매장·화면 선택(한 화면) → 셋탑 연결 → 완료·앱 복귀.
   기존 기능·예외는 SB_SetTop_20261217(flow.pdf)과 같다. 바뀐 것은 선택 화면의 구성뿐이다
   (select 두 개 + 이전/다음 페이지 → 좌우 목록 + 하단 고정 연결 버튼, 앱 가상 키패드 대응).
   ES5(구형 셋탑 WebView 대응), 외부 라이브러리 없음.
   데이터: window.SettopRegApi(register-api.js) · 앱 복귀: window.SettopRegNative(register-native.js)
   키패드: window.SettopRegKeypad(register-keypad.js) */
(function (window, document) {
  'use strict';
  var Api = window.SettopRegApi, Native = window.SettopRegNative, Keypad = window.SettopRegKeypad;
  var device = {};
  /* 매장: getStores 응답(root = 워크스페이스 customerId·name), 검색어별로 페이지를 이어 붙인다 */
  var root = null, stores = [], storeKeyword = '', storePage = 0, storeHasNext = false;
  var storeLoading = false, storeError = '', storeMoreFailed = false, storeTimer = null;
  /* 화면: 선택한 매장의 getScreens 응답. 상태 idle(매장 미선택) | loading | ready | error */
  var screens = [], screenState = 'idle', screenError = '';
  var store = null, screen = null;   /* 선택한 매장·화면(각 1개) */
  var treeRequest = 0, screenRequest = 0, registering = false, completed = false;
  var donePairing = null, leaving = false;   /* 연결을 마친 매장·화면, 송출 화면으로 넘어가는 중인지 */
  var APP_WAIT_MS = 5000;                    /* 실제 앱: 완료 신호 뒤 이만큼 지나도 이 페이지가 보이면 완료 화면으로 안내 */
  /* 셋탑 앱이 쿼리로 넘겨주는 기기 정보 */
  var KEYS = ['settopUniqueId', 'apkVer', 'settopModel', 'volume', 'maxVolume', 'publicIp'];
  var SESSION_KEY = 'syncsign.settop.registration.token';
  var TEXT = {
    rejected: '요청을 처리하지 못했습니다. 입력 내용과 계정 권한을 확인해 주세요.',
    expired: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
    forbidden: '이 작업을 수행할 권한이 없습니다.',
    network: '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    googleRejected: 'Google 계정으로 로그인하지 못했습니다. 계정 권한을 확인해 주세요.',
    loginRejected: '로그인하지 못했습니다. 이메일·비밀번호와 계정 권한을 확인해 주세요.',
    emailEmpty: '이메일을 입력해 주세요.',
    emailFormat: '이메일 형식이 올바르지 않습니다. 예: name@company.com',
    passwordEmpty: '비밀번호를 입력해 주세요.'
  };

  function el(id) { return document.getElementById(id); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function view() { return !el('login-view').hidden ? 'login' : !el('register-view').hidden ? 'register' : 'success'; }
  function loginMessage(text) { el('login-message').textContent = text || ''; el('login-message').hidden = !text; }
  function regMessage(text) { el('reg-message').textContent = text || ''; el('reg-message').hidden = !text; }
  function token() { try { return window.sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; } }
  function saveToken(value) {
    try { if (value) window.sessionStorage.setItem(SESSION_KEY, value); else window.sessionStorage.removeItem(SESSION_KEY); return true; }
    catch (e) { (view() === 'register' ? regMessage : loginMessage)('브라우저 저장소를 사용할 수 없습니다. 앱 설정을 확인해 주세요.'); return false; }
  }
  function show(name) {
    Keypad.close();
    el('login-view').hidden = name !== 'login'; el('register-view').hidden = name !== 'register'; el('success-view').hidden = name !== 'success';
  }
  function resetSelection() {
    root = null; stores = []; storeKeyword = ''; storePage = 0; storeHasNext = false; storeLoading = false; storeError = ''; storeMoreFailed = false;
    screens = []; screenState = 'idle'; screenError = ''; store = null; screen = null;
    el('store-search').value = ''; el('screen-search').value = ''; regMessage('');
  }
  function expire() {
    screenRequest++; treeRequest++; window.clearTimeout(storeTimer); saveToken('');
    registering = false; setBusy(false); resetSelection(); show('login'); loginMessage(TEXT.expired);
  }

  /* API 호출 + 오류 문구 변환(운영 등록 페이지와 같은 규칙).
     로그인 이후 요청이 401이면 세션 만료 → 상태를 비우고 로그인 화면으로 돌아간다(이때 failed는 부르지 않는다) */
  function call(fn, args, authenticated, done, failed) {
    fn.apply(null, args.concat([done, function (err) {
      err = err || {};
      if (err.status == null) { failed(typeof err.message === 'string' && err.message ? err.message : TEXT.rejected); return; }
      if (authenticated && err.status === 401) { expire(); return; }
      failed(err.status === 403 ? TEXT.forbidden : TEXT.network);
    }]));
  }

  /* 로그인 요청 중에는 두 로그인 버튼(이메일 · Google)을 함께 잠근다. kind: 'email' | 'google' | '' */
  function setLoginBusy(kind) {
    el('login-button').disabled = !!kind; el('google-login').disabled = !!kind;
    el('login-button').textContent = kind === 'email' ? '로그인 중…' : '로그인';
    el('google-login').className = 'btn-google' + (kind === 'google' ? ' is-loading' : '');
    el('google-label').textContent = kind === 'google' ? 'Google 계정 확인 중…' : 'Google 계정으로 로그인';
  }
  /* 로그인 입력창(Floating Label) 상태. 라벨 이동은 CSS(:focus + label)가 하고, 여기서는 값·오류·비활성 여부를
     .fl-field 클래스로 알려 준다(구형 WebView는 :placeholder-shown을 모름). 값을 코드로 바꾼 뒤에도 syncField를 부른다 */
  var LOGIN_FIELDS = ['login-id', 'password'];
  var fieldError = {};   /* id → 'empty' | 'format' | 'auth' */
  function syncField(id) {
    var input = el(id);
    el(id + '-field').className = 'fl-field' + (id === 'password' ? ' fl-pw' : '')
      + (input.value ? ' is-filled' : '') + (fieldError[id] ? ' is-error' : '') + (input.disabled ? ' is-disabled' : '');
  }
  /* kind가 있으면 오류 표시(테두리·라벨), text가 있으면 입력창 아래 안내까지 */
  function setFieldError(id, kind, text) {
    fieldError[id] = kind || '';
    el(id + '-error').textContent = text || ''; el(id + '-error').hidden = !text;
    if (kind) el(id).setAttribute('aria-invalid', 'true'); else el(id).removeAttribute('aria-invalid');
    syncField(id);
  }
  function clearFieldErrors() { setFieldError('login-id', '', ''); setFieldError('password', '', ''); }
  /* 로그인 전 확인: 빈 값 · 이메일 형식. 통과하지 못하면 로그인 API를 부르지 않는다 */
  function checkLoginFields() {
    var id = trim(el('login-id').value), ok = true;
    clearFieldErrors();
    if (!id) { setFieldError('login-id', 'empty', TEXT.emailEmpty); ok = false; }
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) { setFieldError('login-id', 'format', TEXT.emailFormat); ok = false; }
    if (!el('password').value) { setFieldError('password', 'empty', TEXT.passwordEmpty); ok = false; }
    return ok;
  }
  /* 서버가 로그인을 거절하면 두 입력창을 오류로 표시하고 안내는 비밀번호 아래 한 번만 */
  function setAuthError(text) { setFieldError('login-id', 'auth', ''); setFieldError('password', 'auth', text); }

  /* 두 로그인 방법 모두 같은 형태의 토큰을 받는다 → 매장·화면 선택으로 */
  function loggedIn(res) {
    setLoginBusy('');
    if (!res || !res.token) { loginMessage('로그인 토큰을 받지 못했습니다. 계정 정보를 확인해 주세요.'); return; }
    if (!saveToken(res.token)) return;
    el('password').value = ''; clearFieldErrors(); completed = false; resetSelection(); show('register'); renderScreens(); renderFooter(); loadStores(0);
  }

  /* CMS가 셋탑 없이 만든 화면은 임시 ID(myscreen-{숫자})를 가진다 → 미연결(연결 가능)로 본다. 기존 정책 그대로 */
  function isFree(item) { var serial = trim(item.settopUniqueId); return !serial || /^myscreen-\d+$/.test(serial); }

  /* ═══════════ 그리기 ═══════════ */
  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.appendChild(document.createTextNode(text)); return n; }
  /* 검색어와 일치하는 부분을 <mark>로 강조 */
  function nameNode(text, keyword) {
    var span = node('span', 'row-name'), at = keyword ? text.toLowerCase().indexOf(keyword.toLowerCase()) : -1;
    span.title = text;
    if (at < 0) { span.appendChild(document.createTextNode(text)); return span; }
    span.appendChild(document.createTextNode(text.slice(0, at)));
    span.appendChild(node('mark', '', text.slice(at, at + keyword.length)));
    span.appendChild(document.createTextNode(text.slice(at + keyword.length)));
    return span;
  }
  function stateNode(title, desc, action, actionText, isError) {
    var box = node('div', 'state' + (isError ? ' is-error' : ''));
    box.appendChild(node('b', '', title));
    if (desc) box.appendChild(node('p', '', desc));
    if (action) { var b = node('button', 'btn-line', actionText); b.type = 'button'; b.setAttribute('data-act', action); box.appendChild(b); }
    return box;
  }
  function skeleton(list) {
    var widths = [62, 48, 70, 54, 40, 66];
    for (var i = 0; i < widths.length; i++) {
      var r = node('div', 'row skel'), bar = node('span', 'skel-bar'); bar.style.width = widths[i] + '%'; r.appendChild(bar); list.appendChild(r);
    }
  }

  function renderStores() {
    var list = el('store-list'), top = list.scrollTop;
    list.innerHTML = '';
    if (storeError) list.appendChild(stateNode('매장 목록을 불러오지 못했어요', storeError, 'retry-stores', '다시 시도', true));
    else if (storeLoading && !stores.length) skeleton(list);
    else if (!stores.length) {
      if (storeKeyword) list.appendChild(stateNode('‘' + storeKeyword + '’ 검색 결과가 없어요', '', 'clear-store-search', '다시 검색'));
      else list.appendChild(stateNode('연결할 매장이 없어요', 'SaaS 매장 관리에서 매장을 먼저 등록해 주세요.'));
    } else {
      for (var i = 0; i < stores.length; i++) {
        /* 매장은 연결 여부를 표시하지 않는다. 연결 상태는 화면 목록에서만 보여 준다(기존과 같음) */
        var on = !!store && String(store.branchId) === String(stores[i].branchId);
        var row = node('button', 'row' + (on ? ' is-on' : ''));
        row.type = 'button'; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(on));
        row.setAttribute('data-branch', String(stores[i].branchId));
        row.appendChild(nameNode(String(stores[i].name || ''), storeKeyword));
        if (on) row.appendChild(node('span', 'row-check'));
        list.appendChild(row);
      }
      if (storeMoreFailed) list.appendChild(node('p', 'row-more-fail', '매장을 더 불러오지 못했어요.'));
      if (storeLoading || storeHasNext || storeMoreFailed) {
        var more = node('button', 'row-more' + (storeLoading ? ' is-loading' : ''), storeLoading ? '불러오는 중…' : storeMoreFailed ? '다시 시도' : '매장 더 보기');
        more.type = 'button'; more.disabled = storeLoading; more.setAttribute('data-act', 'more-stores'); list.appendChild(more);
      }
    }
    list.scrollTop = top;
  }

  function screenKeyword() { return trim(el('screen-search').value); }
  function renderScreens() {
    var list = el('screen-list'), keyword = screenKeyword(), free = 0, shown = 0, i;
    el('screen-store').textContent = store ? store.name : '화면';
    for (i = 0; i < screens.length; i++) if (isFree(screens[i])) free++;
    el('screen-count').textContent = screenState === 'ready' ? '화면 ' + screens.length + ' · 연결 가능 ' + free : '';
    el('screen-search').disabled = registering || screenState !== 'ready' || !screens.length;
    el('reload-screens').disabled = registering || !store || screenState === 'loading';
    toggleClear('screen-search');
    list.innerHTML = '';
    if (screenState === 'idle') { list.appendChild(stateNode('매장을 선택하면 화면 목록이 표시돼요')); return; }
    if (screenState === 'loading') { skeleton(list); return; }
    if (screenState === 'error') { list.appendChild(stateNode('화면 목록을 불러오지 못했어요', screenError, 'retry-screens', '다시 시도', true)); return; }
    if (!screens.length) { list.appendChild(stateNode('이 매장에 등록된 화면이 없어요', 'SaaS 화면 관리에서 화면을 먼저 만들어 주세요.')); return; }
    for (i = 0; i < screens.length; i++) {
      var item = screens[i], name = String(item.name || '');
      if (keyword && name.toLowerCase().indexOf(keyword.toLowerCase()) === -1) continue;
      var ok = isFree(item), on = !!screen && String(screen.settopId) === String(item.settopId);
      var row = node('button', 'row' + (on ? ' is-on' : ''));
      row.type = 'button'; row.disabled = !ok; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(on));
      if (!ok) row.setAttribute('aria-disabled', 'true');
      row.setAttribute('data-settop', String(item.settopId));
      row.appendChild(node('span', 'radio'));
      row.appendChild(nameNode(name, keyword));
      row.appendChild(node('span', 'badge ' + (ok ? 'badge-green' : 'badge-gray'), ok ? '연결 가능' : '연결됨'));
      list.appendChild(row); shown++;
    }
    if (!shown) list.appendChild(stateNode('‘' + keyword + '’와 일치하는 화면이 없어요', '', 'clear-screen-search', '다시 검색'));
  }

  function renderFooter() {
    el('picked-store').textContent = store ? store.name : '선택 안 함'; el('picked-store').className = store ? '' : 'none';
    el('picked-screen').textContent = screen ? screen.name : '선택 안 함'; el('picked-screen').className = screen ? '' : 'none';
    el('register-button').disabled = registering || completed || !root || !store || !screen;
  }
  function toggleClear(id) { var b = document.querySelector('[data-clear="' + id + '"]'); b.hidden = !el(id).value || el(id).disabled; }
  function setBusy(on) {
    var b = el('register-button');
    el('register-view').className = 'reg' + (on ? ' is-busy' : '');
    b.innerHTML = ''; if (on) b.appendChild(node('span', 'spinner')); b.appendChild(document.createTextNode(on ? '연결 중…' : '셋탑 연결'));
    el('store-search').disabled = on; el('reload-stores').disabled = on; el('logout').disabled = on;
    toggleClear('store-search'); renderScreens(); renderFooter();
  }

  /* ═══════════ 불러오기 ═══════════ */
  /* page 0 = 새 검색(목록 교체), 그 외 = 다음 페이지 이어 붙이기. 기존 API(getStores page·keyword)를 그대로 쓴다 */
  function loadStores(page) {
    var request = page === 0 ? ++treeRequest : treeRequest;
    if (page === 0) { stores = []; storeHasNext = false; storeError = ''; el('store-list').scrollTop = 0; }
    storeLoading = true; storeMoreFailed = false; renderStores();
    if (!root) el('workspace').textContent = '불러오는 중…';
    call(Api.getStores, [token(), page, storeKeyword], true, function (data) {
      if (request !== treeRequest) return;
      storeLoading = false;
      if (!data || data.customerId == null) { storeError = '워크스페이스 정보를 찾을 수 없습니다.'; root = null; el('workspace').textContent = '-'; renderStores(); renderFooter(); return; }
      root = data; el('workspace').textContent = data.name || '워크스페이스';
      storePage = page; storeHasNext = !!data.hasNext;
      stores = stores.concat(data.stores || []);
      renderStores(); renderFooter();
    }, function (text) {
      if (request !== treeRequest) return;
      storeLoading = false;
      if (page === 0) { storeError = text; if (!root) el('workspace').textContent = '불러오기 실패'; } else storeMoreFailed = true;
      renderStores();
    });
  }
  function searchStores() {
    window.clearTimeout(storeTimer);
    var keyword = trim(el('store-search').value);
    if (keyword === storeKeyword && !storeError) return;
    storeKeyword = keyword; loadStores(0);
  }
  /* keep: 새로고침처럼 같은 매장을 다시 불러올 때, 선택한 화면이 여전히 연결 가능하면 선택을 유지 */
  function loadScreens(keep) {
    var request = ++screenRequest, branchId = String(store.branchId), picked = keep ? screen : null;
    screens = []; screen = null; screenError = ''; screenState = 'loading'; renderScreens(); renderFooter();
    call(Api.getScreens, [token(), branchId], true, function (list) {
      if (request !== screenRequest) return;
      list = list || [];
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].branchId) !== branchId) continue;
        screens.push(list[i]);
        if (picked && String(list[i].settopId) === String(picked.settopId) && isFree(list[i])) screen = list[i];
      }
      screenState = 'ready'; renderScreens(); renderFooter();
    }, function (text) {
      if (request !== screenRequest) return;
      screenState = 'error'; screenError = text; renderScreens(); renderFooter();
    });
  }

  /* ═══════════ 선택 ═══════════ */
  function selectStore(branchId) {
    if (registering) return;
    var next = null;
    for (var i = 0; i < stores.length; i++) if (String(stores[i].branchId) === branchId) next = stores[i];
    Keypad.close();
    if (!next) return;
    regMessage('');
    if (store && String(store.branchId) === branchId && screenState !== 'error') return;
    store = next; el('screen-search').value = '';
    renderStores(); loadScreens(false);
  }
  function selectScreen(settopId) {
    if (registering) return;
    for (var i = 0; i < screens.length; i++) if (String(screens[i].settopId) === settopId && isFree(screens[i])) screen = screens[i];
    Keypad.close(); regMessage(''); renderScreens(); renderFooter();
  }
  function clearSearch(id) {
    el(id).value = '';
    if (id === 'store-search') { toggleClear(id); searchStores(); } else renderScreens();
  }

  /* ═══════════ 연결 · 완료 ═══════════ */
  /* 등록 완료 → 앱에 완료 신호 → 완료 화면 없이 바로 송출 화면으로(2026-12-21 요청).
     완료 화면(#success-view)은 신호를 보내지 못했을 때(fail)와 앱 연동이 없을 때(none)만 보여 준다.
     실패해도 등록은 끝난 상태이므로 [앱으로 돌아가기]는 신호만 다시 보낸다(등록 API 재호출 없음) */
  function notifyApp() {
    var status = el('bridge-status'), result = Native.notifyRegistered();
    el('retry-bridge').hidden = true; status.className = 'bridge-status';
    if (result === 'ok') {
      status.textContent = '앱으로 연결 완료를 전달했어요. 앱에서 재접속 후 일정을 확인해 주세요.';
      goToPlayer(Native.playerUrl(donePairing)); return;
    }
    if (result === 'fail') { status.textContent = '등록은 완료되었지만 앱으로 돌아가지 못했어요.'; status.className = 'bridge-status is-fail'; el('retry-bridge').hidden = false; }
    else status.textContent = '앱에서 다시 연결하면 등록한 화면의 일정을 받을 수 있어요.';
    showDone();
  }
  function showDone() { setBusy(false); show('success'); }
  /* 송출 화면으로: 화면을 0.5초 동안 검게 덮는다. 목 모드(url 있음)는 이어서 송출 화면(index.html)으로 바꾼다(뒤로 가기로 돌아오지 않게 replace).
     송출 화면은 검은 바탕에서 첫 콘텐츠가 서서히 나타나므로 두 화면이 끊기지 않고 이어진다.
     실제 앱(url 없음)은 완료 신호를 받은 앱이 송출 화면으로 바꾼다(TODO(NATIVE)). APP_WAIT_MS가 지나도 이 페이지가 보이면 검은 막을 걷고 완료 화면으로 안내 */
  function goToPlayer(url) {
    if (leaving) return;
    leaving = true;
    var veil = document.createElement('div');
    veil.className = 'leave-veil'; document.body.appendChild(veil);
    void veil.offsetWidth;   /* 처음 상태(투명)를 먼저 그려야 전환이 보인다 */
    veil.className = 'leave-veil on';
    if (url) window.setTimeout(function () { window.location.replace(url); }, 500);
    else window.setTimeout(function () { leaving = false; document.body.removeChild(veil); showDone(); }, APP_WAIT_MS);
  }
  function connect() {
    if (registering || completed || !root || !store || !screen) return;
    var selected = screen, selectedStore = store;
    var data = { customerId: root.customerId, settopId: selected.settopId, settopUniqueId: device.settopUniqueId, settopModel: device.settopModel || '', apkVer: device.apkVer || '', publicIp: device.publicIp || '' };
    if (device.volume != null && /^\d+$/.test(device.volume)) data.volume = Number(device.volume);
    if (device.maxVolume != null && /^\d+$/.test(device.maxVolume)) data.maxVolume = Number(device.maxVolume);
    /* 응답을 기다리는 동안 선택·검색·중복 제출을 막는다(07) */
    registering = true; regMessage(''); Keypad.close(); setBusy(true);
    call(Api.register, [token(), data], true, function () {
      registering = false; completed = true; saveToken('');   /* 송출 화면으로 넘어가는 동안 [셋탑 연결]은 「연결 중…」 그대로 */
      el('done-store').textContent = selectedStore.name; el('done-screen').textContent = selected.name; el('done-device').textContent = device.settopUniqueId;
      donePairing = { store: selectedStore.name, panel: selected.name, sn: device.settopUniqueId };
      notifyApp();
    }, function (text) {
      registering = false; setBusy(false);
      /* 응답이 없었어도 서버에서는 연결됐을 수 있다 → 화면 목록을 새로 불러온 뒤에만 다시 연결할 수 있게 한다(기존 정책).
         SB에서는 사용자가 [목록 새로고침]을 눌러야 했고, 여기서는 같은 매장의 화면 목록을 바로 다시 불러온다 */
      regMessage(text + '\n화면 목록을 다시 불러왔어요. 연결 상태를 확인한 뒤 화면을 다시 선택해 주세요.');
      loadScreens(false);
    });
  }

  /* 키패드가 열린 채 버튼(목록 행·로그인·연결 등)을 누르면, 누르는 순간 입력창 포커스를 잃지 않게 한다.
     포커스를 잃으면 키패드가 먼저 닫히며 레이아웃이 바뀌어 누른 버튼이 손을 떼기 전에 움직일 수 있다.
     키패드는 각 버튼 동작(선택·로그인·연결)이 끝난 뒤 Keypad.close()로 닫는다 */
  function keepKeypadOnButton(event) {
    var a = document.activeElement, t = event.target;
    if (!a || a.tagName !== 'INPUT' || !a.getAttribute('data-keypad')) return;
    while (t && t !== document) { if (t.tagName === 'BUTTON') { event.preventDefault(); return; } t = t.parentNode; }
  }
  function actionOf(target, stop) {
    while (target && target !== stop) { if (target.getAttribute && (target.getAttribute('data-act') || target.getAttribute('data-branch') || target.getAttribute('data-settop'))) return target; target = target.parentNode; }
    return null;
  }
  /* 크기 단계: 키패드가 닫혔을 때의 높이로 정한다(키패드가 열려도 글자·행 크기는 그대로)
     t-roomy 640px 이상(1280×720) · t-wide 460~639px(1920×540) · t-compact 460px 미만(1920×360) */
  function tierOf(full) { return full < 460 ? 't-compact' : full < 640 ? 't-wide' : 't-roomy'; }
  /* 키패드가 열려 보이는 높이가 줄면 #app 높이를 맞춘다.
     열림(kp-open): 상단 영역을 숨겨 검색창·결과에 높이를 준다.
     남은 높이가 360px 미만(kp-tight): 하단 선택 영역도 숨긴다. 키패드를 닫으면(선택 시 자동) 다시 보인다.
     로그인 카드처럼 스크롤되는 곳은 포커스된 입력창이 보이게 스크롤한다 */
  var TIGHT_HEIGHT = 360;
  function onLayout(height, open, full) {
    var app = el('app');
    app.style.height = height + 'px';
    app.className = 'app ' + tierOf(full || height) + (open ? ' kp-open' : '') + (open && height < TIGHT_HEIGHT ? ' kp-tight' : '');
    var input = document.activeElement, box = input;
    if (!open || !input || input.tagName !== 'INPUT') return;
    while (box && box !== app && !/center-view/.test(box.className || '')) box = box.parentNode;
    if (!box || box === app) return;
    var row = /fl-field/.test(input.parentNode.className || '') ? input.parentNode.parentNode : input;   /* 로그인 입력창은 오류 안내까지 */
    var r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.bottom + 16 > b.bottom) box.scrollTop += r.bottom + 16 - b.bottom;
    else if (r.top - 16 < b.top) box.scrollTop -= b.top - r.top + 16;
  }

  function init() {
    Keypad.init(onLayout);
    el('mock-note').hidden = !Api.MOCK;
    var pairs = window.location.search.slice(1).split('&');
    for (var i = 0; i < pairs.length; i++) {
      var pair = pairs[i].split('=');
      try { var key = decodeURIComponent(pair.shift()); if (KEYS.indexOf(key) !== -1) device[key] = decodeURIComponent(pair.join('=').replace(/\+/g, ' ')); }
      catch (e) { /* 잘못된 쿼리 조각은 무시 */ }
    }
    /* 기기 정보가 없으면 로그인을 막고 셋탑 앱에서 다시 열도록 안내(A) — API는 호출하지 않는다 */
    if (!device.settopUniqueId || device.settopUniqueId === 'null' || device.settopUniqueId === 'undefined') {
      el('login-button').disabled = true; el('google-login').disabled = true;
      el('login-id').disabled = true; el('password').disabled = true; el('toggle-password').disabled = true; syncField('login-id'); syncField('password');
      loginMessage('기기 정보가 없습니다. 셋탑 앱에서 등록 페이지를 다시 열어 주세요.'); return;
    }

    /* 로그인 입력창: 값이 바뀌면 그 칸의 오류를 지운다(서버 거절 오류는 두 칸 모두). 라벨이 위에 있을 때 라벨을 누르면 입력창으로 */
    for (var f = 0; f < LOGIN_FIELDS.length; f++) (function (id) {
      var input = el(id), label = el(id + '-field').getElementsByTagName('label')[0];
      function sync() { syncField(id); }
      input.addEventListener('input', function () {
        if (fieldError['login-id'] === 'auth' || fieldError.password === 'auth') clearFieldErrors();
        else if (fieldError[id]) setFieldError(id, '', '');
        else sync();
      });
      input.addEventListener('change', sync); input.addEventListener('focus', sync); input.addEventListener('blur', sync);
      label.addEventListener('mousedown', function (e) {   /* 기본 동작(포커스 빠짐)을 막고 바로 이 입력창으로 → 키패드가 닫혔다 열리며 화면이 흔들리지 않음 */
        if (input.disabled) return;
        e.preventDefault(); if (document.activeElement !== input) input.focus();
      });
      sync();
    })(LOGIN_FIELDS[f]);

    /* 로그인 */
    el('toggle-password').onclick = function () {
      var visible = el('password').type === 'password';
      el('password').type = visible ? 'text' : 'password';
      this.setAttribute('aria-pressed', String(visible)); this.setAttribute('aria-label', visible ? '비밀번호 숨기기' : '비밀번호 표시');
    };
    el('login-id').addEventListener('kpenter', function () { el('password').focus(); });
    el('password').addEventListener('kpenter', function () { Keypad.close(); el('login-button').click(); });
    el('login-form').onsubmit = function (event) {
      event.preventDefault(); if (el('login-button').disabled) return;
      Keypad.close(); loginMessage('');
      if (!checkLoginFields()) return;
      saveToken(''); setLoginBusy('email');
      call(Api.login, [el('login-id').value, el('password').value], false, loggedIn, function (text) {
        setLoginBusy('');
        if (text === TEXT.network || text === TEXT.forbidden) loginMessage(text);   /* 입력과 무관한 오류는 카드 안내 */
        else setAuthError(text === TEXT.rejected ? TEXT.loginRejected : text);
      });
    };
    /* Google 계정 로그인. 사용자가 계정 선택을 닫으면(cancelled) 안내 없이 원래 상태로 */
    el('google-login').onclick = function () {
      if (this.disabled) return;
      Keypad.close(); loginMessage(''); clearFieldErrors(); saveToken(''); setLoginBusy('google');
      call(function (done, fail) {
        Api.loginWithGoogle(done, function (err) { if (err && err.cancelled) { setLoginBusy(''); return; } fail(err); });
      }, [], false, loggedIn, function (text) { setLoginBusy(''); loginMessage(text === TEXT.rejected ? TEXT.googleRejected : text); });
    };

    /* 매장 검색: 입력을 멈추면 0.4초 뒤 검색, 완료(검색) 키는 바로 검색하고 키패드를 닫는다 */
    el('store-search').addEventListener('input', function () {
      toggleClear('store-search'); window.clearTimeout(storeTimer); storeTimer = window.setTimeout(searchStores, 400);
    });
    el('store-search').addEventListener('kpenter', function () { searchStores(); Keypad.close(); });
    /* 화면 검색: 불러온 목록 안에서 바로 거른다(화면 조회 API에는 검색어가 없다) */
    el('screen-search').addEventListener('input', renderScreens);
    el('screen-search').addEventListener('kpenter', function () { Keypad.close(); });
    var clears = document.querySelectorAll('[data-clear]');
    for (var c = 0; c < clears.length; c++) clears[c].onclick = function () { clearSearch(this.getAttribute('data-clear')); };
    document.addEventListener('mousedown', keepKeypadOnButton, true);
    el('store-list').onclick = function (event) {
      var t = actionOf(event.target, this); if (!t || registering) return;
      var act = t.getAttribute('data-act');
      if (act === 'retry-stores') loadStores(0);
      else if (act === 'more-stores') loadStores(storePage + 1);
      else if (act === 'clear-store-search') clearSearch('store-search');
      else selectStore(t.getAttribute('data-branch'));
    };
    /* 목록 끝까지 내리면 다음 페이지를 자동으로 불러온다([매장 더 보기]와 같은 동작) */
    el('store-list').onscroll = function () {
      if (storeHasNext && !storeLoading && !storeMoreFailed && !storeError && this.scrollTop + this.clientHeight >= this.scrollHeight - 60) loadStores(storePage + 1);
    };
    el('screen-list').onclick = function (event) {
      var t = actionOf(event.target, this); if (!t || registering) return;
      var act = t.getAttribute('data-act');
      if (act === 'retry-screens') loadScreens(false);
      else if (act === 'clear-screen-search') clearSearch('screen-search');
      else if (!t.disabled) selectScreen(t.getAttribute('data-settop'));
    };
    el('reload-stores').onclick = function () { if (!registering) { window.clearTimeout(storeTimer); storeKeyword = trim(el('store-search').value); loadStores(0); } };
    el('reload-screens').onclick = function () { if (!registering && store) loadScreens(true); };
    el('register-button').onclick = connect;
    el('logout').onclick = function () { if (registering) return; expire(); el('password').value = ''; clearFieldErrors(); loginMessage(''); };
    el('retry-bridge').onclick = notifyApp;

    if (token()) { resetSelection(); show('register'); renderScreens(); renderFooter(); loadStores(0); }
    liftVeil();
  }
  /* 송출 화면에서 연결 해제로 넘어왔으면(register.html 머리에서 붙인 enter-dark) 검은 막을 0.5초에 걸쳐 걷어 낸다 */
  function liftVeil() {
    var html = document.documentElement;
    if (!/(^|\s)enter-dark(\s|$)/.test(html.className)) return;
    window.setTimeout(function () {
      html.className += ' lift';
      window.setTimeout(function () { html.className = html.className.replace(/(^|\s)(enter-dark|lift)(?=\s|$)/g, ''); }, 520);
    }, 50);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window, document);
