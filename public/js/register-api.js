/* 셋탑 등록(화면 연결) 페이지 데이터 계층.
   ─ ES5로 작성: 구형 셋탑 WebView 대응(Promise·fetch·URLSearchParams·화살표 함수 미사용). 운영 등록 페이지와 같은 제약.
   ─ 호출 순서는 운영 등록 페이지와 같다: 로그인 → 워크스페이스·매장 목록(페이지·매장명 검색) → 매장의 화면 목록 → 셋탑 연결.
   ─ 이 저장소는 public이므로 실제 엔드포인트·호스트·로그인 파라미터를 적지 않는다.
     Real 구현은 운영 등록 페이지 코드와 서버 문서 기준으로 채운다(TODO(API)). 여기서 규격을 새로 정하지 않는다.
   ─ 데이터 필드명은 운영 등록 페이지와 같다:
       워크스페이스 { customerId, name, stores:[{ branchId, name }], hasNext }
       화면        { settopId, branchId, name, settopUniqueId }   settopUniqueId가 비어 있거나 CMS 임시 ID(myscreen-{숫자})면 미연결
       연결 요청    { customerId, settopId, settopUniqueId, settopModel, apkVer, publicIp, volume?, maxVolume? }
   ─ 모든 함수는 콜백 형식: fn(…, done(data), fail(err))
       err.status 없음 = 서버가 요청을 거절(err.message가 있으면 그 문구 노출) · 401 세션 만료 · 403 권한 없음 · 0 등 그 외 = 연결 실패 */
(function (window) {
  'use strict';
  var env = window.SETTOP_ENV || {};
  var MOCK = env.MOCK !== false;

  /* ═══════════ 목(mock) 구현 — 가상 데이터. 새로고침하면 초기화된다 ═══════════
     로그인: demo@example.com / demo1234 · Google 로그인은 0.9초 뒤 성공
     매장 49곳(이름순, 20곳씩 페이지): SB와 같은 강남점(카운터 화면 연결 가능 · 입구 화면 연결됨) · 서초점 · 역삼점(모든 화면 연결됨)
       + 목록 스크롤 확인용 매장, 화면 20개인 매장(롯데월드몰…), 화면 없는 매장(신규 오픈 준비점), 이름이 긴 매장
     데모 전용 쿼리(목 모드에서만). 실패는 모두 '한 번만' 일어나고 다시 시도하면 성공한다:
       쿼리 없이 열면 ?settopUniqueId=DEMO-SETTOP-01 을 붙여 다시 연다(SB 오프라인 미리보기와 동일)
       ?settopUniqueId=          → 기기 정보 누락
       &fail=stores              → 매장 목록 조회 실패
       &fail=more                → 매장 목록 다음 페이지 조회 실패
       &fail=screens             → 화면 목록 조회 실패
       &connect=timeout          → 셋탑 연결 요청 응답 없음(목록 새로고침 요구)
       &connect=reject           → 셋탑 연결 요청 거절(서버 응답 실패)
       &bridge=fail              → 등록 후 앱 복귀 실패. [앱으로 돌아가기]를 누르면 두 번째 시도에서 성공
       &bridge=none              → 앱 연동이 없는 일반 브라우저 안내
       &google=fail              → Google 로그인 실패
       &google=cancel            → Google 로그인 취소(사용자가 계정 선택을 닫음) */
  /* 목 모드에서 기기 ID 쿼리가 아예 없으면(파일로 직접 열기 · 송출 화면에서 기기 ID 없이 넘어옴) 데모 기기 ID를 붙인다.
     ?settopUniqueId= 처럼 값만 비어 있으면 그대로 둔다(기기 정보 누락 상태 확인용) */
  if (MOCK && !/[?&]settopUniqueId=/.test(window.location.search)) {
    var here = window.location.href.split('#')[0];
    window.location.replace(here + (window.location.search ? '&' : '?') + 'settopUniqueId=DEMO-SETTOP-01');
  }
  function query(name) {
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(window.location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null;
  }
  var MOCK_TOKEN = 'MOCK_TOKEN';
  var workspace = { customerId: 1, name: '검증용 워크스페이스' };
  var stores = [{ branchId: 2, name: '강남점' }, { branchId: 3, name: '서초점' }, { branchId: 4, name: '역삼점' }];
  var screens = [
    { settopId: 101, branchId: 2, name: '카운터 화면', settopUniqueId: null },
    { settopId: 102, branchId: 2, name: '입구 화면', settopUniqueId: 'OTHER-SETTOP' },
    { settopId: 103, branchId: 3, name: '입구 화면', settopUniqueId: null },
    /* CMS가 셋탑 없이 만든 화면(임시 ID) — 기존 정책상 미연결이므로 연결 가능 */
    { settopId: 105, branchId: 3, name: '주문 대기 화면', settopUniqueId: 'myscreen-1734400000000' },
    { settopId: 104, branchId: 4, name: '매장 입구', settopUniqueId: 'OTHER-SETTOP' }
  ];
  /* 목록 스크롤·긴 이름 확인용 매장과 화면(결정적으로 생성) */
  (function () {
    var names = ['가로수길점', '건대입구점', '광화문점', '교대점', '구로디지털단지점', '노원점', '논현점', '당산점', '대치점', '동대문점',
      '마곡점', '마포점', '명동점', '목동점', '문정점', '방배점', '삼성점', '상암점', '성수점', '송파점', '수원역점', '신논현점', '신림점',
      '신사점', '신촌점', '압구정점', '양재점', '여의도점', '연남점', '영등포점', '왕십리점', '용산점', '을지로점', '이태원점', '잠실점',
      '종로점', '천호점', '청담점', '판교점', '합정점', '홍대입구점', '스타필드 하남 2층 이벤트홀 앞 팝업스토어점'];
    var pool = ['카운터 화면', '입구 화면', '메뉴보드 1', '메뉴보드 2', '주문 대기 화면', '쇼윈도', '계산대 후면', '키오스크 상단'];
    var id = 10, sid = 1000;
    for (var i = 0; i < names.length; i++) {
      var b = id++; stores.push({ branchId: b, name: names[i] });
      for (var j = 0, n = 1 + (i * 7) % 6; j < n; j++) screens.push({ settopId: sid++, branchId: b, name: pool[(i + j) % pool.length], settopUniqueId: (i + j) % 3 === 0 ? 'OTHER-SETTOP' : null });
    }
    var mall = id++; stores.push({ branchId: mall, name: '롯데월드몰 잠실 지하 1층 푸드코트점' });
    for (var k = 1; k <= 20; k++) screens.push({ settopId: sid++, branchId: mall, name: '푸드코트 메뉴보드 ' + (k < 10 ? '0' : '') + k, settopUniqueId: k % 4 === 0 ? 'OTHER-SETTOP' : null });
    stores.push({ branchId: id++, name: '신규 오픈 준비점' }); /* 화면 없음 */
    stores.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
  })();
  var STORE_PAGE_SIZE = 20;
  var failedOnce = {};
  /* &fail= / &connect= 데모 실패를 종류별로 한 번만 일으킨다 */
  function failOnce(param, value) {
    var key = param + ':' + value;
    if (query(param) !== value || failedOnce[key]) return false;
    failedOnce[key] = true; return true;
  }
  function later(ms, fn) { window.setTimeout(fn, ms); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function authed(token, fail) { if (token === MOCK_TOKEN) return true; fail({ status: 401 }); return false; }

  var Mock = {
    login: function (loginId, password, done, fail) {
      later(400, function () {
        if (loginId === 'demo@example.com' && password === 'demo1234') done({ token: MOCK_TOKEN });
        else fail({});
      });
    },
    loginWithGoogle: function (done, fail) {
      later(900, function () {
        if (failOnce('google', 'fail')) { fail({}); return; }
        if (failOnce('google', 'cancel')) { fail({ cancelled: true }); return; }
        done({ token: MOCK_TOKEN });
      });
    },
    getStores: function (token, page, keyword, done, fail) {
      later(page ? 500 : 250, function () {
        if (!authed(token, fail)) return;
        if (failOnce('fail', page ? 'more' : 'stores')) { fail({ status: 0 }); return; }
        var hit = [];
        for (var i = 0; i < stores.length; i++) if (stores[i].name.indexOf(keyword || '') !== -1) hit.push(stores[i]);
        var from = page * STORE_PAGE_SIZE;
        done({ customerId: workspace.customerId, name: workspace.name, stores: copy(hit.slice(from, from + STORE_PAGE_SIZE)), hasNext: hit.length > from + STORE_PAGE_SIZE });
      });
    },
    getScreens: function (token, branchId, done, fail) {
      later(250, function () {
        if (!authed(token, fail)) return;
        if (failOnce('fail', 'screens')) { fail({ status: 0 }); return; }
        var list = [];
        /* 목은 SB 캡처와 같은 순서(배열 순서)로 준다. 실제 API는 이름순 */
        for (var i = 0; i < screens.length; i++) if (String(screens[i].branchId) === String(branchId)) list.push(screens[i]);
        done(copy(list));
      });
    },
    register: function (token, data, done, fail) {
      /* 연결 중 상태(07)를 볼 수 있게 응답을 1.2초 늦춘다 */
      later(1200, function () {
        if (!authed(token, fail)) return;
        if (failOnce('connect', 'timeout')) { fail({ status: 0 }); return; }
        if (failOnce('connect', 'reject')) { fail({}); return; }
        for (var i = 0; i < screens.length; i++) {
          var serial = screens[i].settopUniqueId; /* 비었거나 CMS 임시 ID(myscreen-숫자)면 미연결 */
          if (screens[i].settopId === data.settopId && (!serial || /^myscreen-\d+$/.test(serial))) { screens[i].settopUniqueId = data.settopUniqueId; done({}); return; }
        }
        fail({});
      });
    }
  };

  /* ═══════════ 실제 API — TODO(API) ═══════════
     운영 등록 페이지와 같은 서버 규격으로 구현한다. 아래는 '무엇을 해야 하는지'만 적는다.
     - login(loginId, password):        셋탑 등록용 로그인(운영 등록 페이지의 로그인 계약 그대로). 응답 토큰은 페이지가 세션 저장소에 보관
     - loginWithGoogle():               Google 계정 로그인 → login과 같은 형태의 토큰({ token }). 사용자가 취소하면 fail({ cancelled: true })
                                        Google은 WebView 안의 OAuth 화면을 막으므로(disallowed_useragent) 셋탑 앱 네이티브 로그인 또는
                                        TV용 기기 코드 방식으로 받아야 한다. 기존 Google 연동 방식은 네이티브·서버 팀 확인 필요(HANDOFF 6-3)
     - getStores(token, page, keyword): 토큰 계정의 워크스페이스와 매장 목록. 페이지 단위 + 매장명 검색. 다음 페이지 여부(hasNext) 포함
     - getScreens(token, branchId):     매장의 화면 목록(이름순). 셋탑이 연결된 화면은 settopUniqueId가 채워져 온다
     - register(token, data):           선택한 화면에 이 셋탑을 연결. 이미 연결된 화면이면 거절
     응답 오류는 위 err 규칙(status · message)으로 넘긴다. */
  function notReady(name) { return function () { var fail = arguments[arguments.length - 1]; fail({ message: 'TODO(API): ' + name }); }; }
  var Real = { login: notReady('login'), loginWithGoogle: notReady('loginWithGoogle'), getStores: notReady('getStores'), getScreens: notReady('getScreens'), register: notReady('register') };

  window.SettopRegApi = MOCK ? Mock : Real;
  window.SettopRegApi.MOCK = MOCK;
  window.SettopRegApi.query = query;
})(window);
