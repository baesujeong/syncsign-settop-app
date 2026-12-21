/* 셋탑 앱 데이터 계층.
   ─ 서버 API와 데이터 규격은 CMS와 공통이다. 이 프로젝트에서 엔드포인트·필드를 새로 정의하거나 복제하지 않는다.
     실제 연동 시 서버 문서의 규격으로 Real 구현을 채운다(TODO(API)).
   ─ 연결 정보 모델은 CMS 화면(panel) 데이터와 같은 의미를 쓴다:
       pairing = { panel:{id,name}, store:{id,name}, stb:{sn} }
       CMS: p.name(화면명) · p.store(매장) · p.stb.sn(셋탑 S/N) — p.stb가 null이면 '셋탑 미연결'
   ─ 연결 해제는 CMS detachStb()와 같은 서버 처리를 호출한다:
       CMS detachStb(p): p.stb=null · p.status='off' · p.content=null (화면 정보·일정·태그는 유지) */
(() => {
  const C = window.SETTOP_CONFIG;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const apiError = (code, message) => Object.assign(new Error(message || code), { code });

  /* ═══════════ 목(mock) 구현 — 프로토타입은 아래 데모 화면(등록 페이지에서 넘어오면 그 화면)에 연결된 상태로 시작 ═══════════ */
  /* 등록 페이지(register.html)에서 연결을 마치고 넘어오면(?from=register&store=…&panel=…&sn=…) 방금 연결한 매장·화면으로 시작한다.
     목 모드 전용 — 실제 앱은 getPairing()으로 서버에서 새 연결 정보를 받는다 */
  const q = new URLSearchParams(location.search);
  const FROM_REGISTER = q.get('from') === 'register' && q.get('store') && q.get('panel')
    ? { panel: { id: '', name: q.get('panel') }, store: { id: '', name: q.get('store') }, stb: { sn: q.get('sn') || '' } } : null;
  const DEMO = FROM_REGISTER || { panel: { id: 'p-1001', name: '메인 메뉴보드' }, store: { id: 's-01', name: '올데이디저트 본점' }, stb: { sn: 'STB-000142' } };
  const remote = new EventTarget();
  const Mock = {
    async getPairing() { await wait(150); return structuredClone(DEMO); },
    async getConnection() { await wait(400); return structuredClone(DEMO); },
    async unpair() { await wait(700); },
    onRemoteUnpair(cb) { remote.addEventListener('unpair', () => cb()); },
    /* 테스트 전용: CMS에서 연결을 해제했을 때 기기로 오는 신호를 흉내 낸다 */
    simulateRemoteUnpair() { remote.dispatchEvent(new Event('unpair')); },
  };

  /* ═══════════ 실제 API — TODO(API) ═══════════
     각 함수는 CMS와 공통인 서버 규격으로 구현한다. 아래는 '무엇을 해야 하는지'만 정의하며 엔드포인트를 정하지 않는다.
     - getPairing():    기기(S/N) 기준 현재 연결 정보 조회
     - getConnection(): 매장명·화면명 등 현재 연결 정보 재조회(관리 메뉴 [다시 불러오기])
     - unpair():        CMS detachStb()와 동일한 서버 연결 해제 처리. 이미 해제된 경우 ALREADY_UNPAIRED 오류로 구분
     - onRemoteUnpair(cb): CMS에서 연결 해제 시 기기로 오는 신호 수신 */
  const notReady = name => async () => { throw apiError('NOT_IMPLEMENTED', `TODO(API): ${name}`); };
  const Real = {
    getPairing: notReady('getPairing'),
    getConnection: notReady('getConnection'),
    unpair: notReady('unpair'),
    onRemoteUnpair() {},
  };

  window.SettopApi = C.MOCK ? Mock : Real;
})();
