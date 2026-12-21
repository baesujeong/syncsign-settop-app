/* 셋탑 등록 페이지 네이티브 브리지 — 등록 완료를 셋탑 앱에 알리고 앱으로 복귀한다(ES5).
   TODO(NATIVE): 운영 등록 페이지가 등록 완료 후 호출하는 네이티브 함수와 같은 함수를 연결한다.
   (예: WebView JavascriptInterface로 노출된 window.SyncsignNative.notifyRegistered) — 실제 이름·인자는 운영 코드·네이티브 팀 확인 필요.
   앱 복귀에 실패해도 등록 요청은 다시 보내지 않는다. [앱으로 돌아가기]는 이 완료 신호만 다시 보낸다.
   반환: 'ok' 전달함 · 'fail' 브리지 호출 실패(예외) · 'none' 브리지 없음(일반 브라우저) */
(function (window) {
  'use strict';
  var Api = window.SettopRegApi, mockFailed = false;
  window.SettopRegNative = {
    notifyRegistered: function () {
      var n = window.SyncsignNative;
      if (n && typeof n.notifyRegistered === 'function') {
        try { n.notifyRegistered(); return 'ok'; } catch (e) { return 'fail'; }
      }
      /* 목 모드: 브리지가 없는 브라우저에서도 완료 화면(08)을 볼 수 있게 흉내 낸다. &bridge=fail은 첫 시도만 실패 */
      if (Api && Api.MOCK) {
        var mode = Api.query('bridge');
        if (mode === 'none') return 'none';
        if (mode === 'fail' && !mockFailed) { mockFailed = true; return 'fail'; }
        return 'ok';
      }
      return 'none';
    },
    /* 완료 신호 뒤 송출 화면으로 넘어가는 주소. 목(mock) 모드 전용: 브리지가 없는 브라우저에서 '앱이 송출 화면으로 돌아가는 것'을
       같은 저장소의 송출 화면(index.html)으로 이동해 흉내 낸다. store·panel·sn은 송출 화면의 목 연결 정보를 방금 연결한 매장·화면으로 맞추는 값.
       실제 기기(브리지 있음)·실제 모드에서는 빈 문자열 → 페이지는 이동하지 않는다.
       TODO(NATIVE): 실제 앱은 notifyRegistered를 받은 뒤 송출 화면으로 전환하고, 연결 정보는 서버에서 다시 받는다 */
    playerUrl: function (done) {
      if (window.SyncsignNative || !(Api && Api.MOCK) || !done) return '';
      return 'index.html?from=register&store=' + encodeURIComponent(done.store) + '&panel=' + encodeURIComponent(done.panel) + '&sn=' + encodeURIComponent(done.sn);
    }
  };
})(window);
