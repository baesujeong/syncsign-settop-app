/* 셋탑 앱 설정 — window.SETTOP_ENV는 npm start 시 /env.js로 주입된다(.env 기반).
   index.html을 파일로 직접 열면 env.js가 없으므로 기본값(목 모드)으로 동작한다. */
(() => {
  const E = window.SETTOP_ENV || {};
  const q = new URLSearchParams(location.search);
  const MOCK = E.MOCK !== false;
  window.SETTOP_CONFIG = Object.freeze({
    APP_VERSION: '0.1.0',
    API_BASE: E.API_BASE || '',
    MOCK,
    CODE_LEN: 6,              // 연결 코드 자릿수 — CMS STB_CODE_LEN과 동일(영문 A-Z·숫자 0-9 혼용)
    LONG_PRESS_MS: 1500,      // 미확정: 기존 앱의 롱프레스 시간 확인 필요
    HOT_ZONE_PX: 120,         // 미확정: 기존 앱의 우측 상단 감지 영역 크기 확인 필요 (settop.css --hot-zone과 함께 변경)
    MENU_IDLE_MS: 15000,      // 관리 메뉴 무조작 시 자동 닫힘 — 송출 화면을 오래 가리지 않도록
    SLIDE_MS: 8000,           // 데모 콘텐츠 전환 간격
    CODE_RETRY_MS: 5000,      // 연결 코드 발급 실패 시 재시도 간격
    DEV_TOOLS: MOCK && q.get('dev') !== '0', // 프로토타입 컨트롤 표시(목 모드 전용, ?dev=0으로 숨김)
  });
})();
