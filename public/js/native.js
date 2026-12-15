/* 네이티브 셸 브리지 — 앱 종료.
   TODO(NATIVE): 기존 셋탑 앱의 [닫기] 버튼이 호출하던 종료 함수와 동일한 함수를 연결한다.
   (예: WebView JavascriptInterface로 노출된 window.SyncsignNative.exitApp) — 실제 이름·시그니처는 네이티브 팀 확인 필요.
   반환값: 네이티브 종료를 요청했으면 true, 브릿지가 없으면(브라우저 프로토타입) false. */
window.SettopNative = {
  exitApp() {
    const n = window.SyncsignNative;
    if (n && typeof n.exitApp === 'function') { n.exitApp(); return true; }
    return false;
  },
};
