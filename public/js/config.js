/* 셋탑 앱 설정 — window.SETTOP_ENV는 npm start 시 /env.js로 주입된다(.env 기반).
   index.html을 파일로 직접 열면 env.js가 없으므로 기본값(목 모드)으로 동작한다. */
(() => {
  const E = window.SETTOP_ENV || {};
  window.SETTOP_CONFIG = Object.freeze({
    APP_VERSION: '0.1.0',
    API_BASE: E.API_BASE || '',
    MOCK: E.MOCK !== false,
    HOT_ZONE_PX: 120,         // 우측 상단 호버 감지 영역 — 이 안에 마우스를 올리면 ⋯ 버튼 노출
    MORE_HIDE_MS: 4000,       // 터치 기기에서 탭으로 띄운 ⋯ 버튼이 자동으로 사라지는 시간
    MENU_IDLE_MS: 15000,      // 관리 메뉴 무조작 시 자동 닫힘 — 송출 화면을 오래 가리지 않도록
    SLIDE_MS: 8000,           // 데모 콘텐츠 전환 간격
  });
})();
