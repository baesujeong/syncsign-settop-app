/* 셋탑 앱 데이터 계층.
   ─ 서버 API와 데이터 규격은 CMS와 공통이다. 이 프로젝트에서 엔드포인트·필드를 새로 정의하거나 복제하지 않는다.
     실제 연동 시 서버 문서의 규격으로 Real 구현을 채운다(TODO(API)).
   ─ 연결 정보 모델은 CMS 화면(panel) 데이터와 같은 의미를 쓴다:
       pairing = { panel:{id,name}, store:{id,name}, stb:{sn}, pairedAt }
       CMS: p.name(화면명) · p.store(매장) · p.stb.sn(셋탑 S/N) — p.stb가 null이면 '셋탑 미연결'
   ─ 연결 해제는 CMS detachStb()와 같은 서버 처리를 호출한다:
       CMS detachStb(p): p.stb=null · p.status='off' · p.content=null (화면 정보·일정·태그는 유지) */
(() => {
  const C = window.SETTOP_CONFIG;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const apiError = (code, message) => Object.assign(new Error(message || code), { code });

  /* ═══════════ 목(mock) 구현 — 프로토타입 전용 ═══════════ */
  const KEY = 'settop.pairing', SN_KEY = 'settop.sn';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const bus = new EventTarget();
  const flags = { failNextUnpair: false, failNextCode: false };
  const stats = { unpair: 0 };
  const DEMO = { panel: { id: 'p-1001', name: '메인 메뉴보드' }, store: { id: 's-01', name: '올데이디저트 본점' } };

  /* 연결 코드 — CMS genStbCode 규칙과 동일: 영문(A-Z)·숫자(0-9) 혼용 6자리, 구분 기호 없음 */
  function genCode() {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', D = '0123456789', S = A + D;
    const r = new Uint32Array(C.CODE_LEN + 1); crypto.getRandomValues(r);
    let out = '';
    for (let i = 0; i < C.CODE_LEN; i++) out += S[r[i] % 36];
    if (!/[A-Z]/.test(out)) out = out.slice(0, -1) + A[r[C.CODE_LEN] % 26];
    else if (!/[0-9]/.test(out)) out = out.slice(0, -1) + D[r[C.CODE_LEN] % 10];
    return out;
  }
  function deviceSn() {
    let sn = store.get(SN_KEY);
    if (!sn) { sn = 'STB-' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0'); store.set(SN_KEY, sn); }
    return sn;
  }

  const Mock = {
    deviceSn: deviceSn(),
    async getPairing() { await wait(200); return store.get(KEY); },
    async issueCode() {
      await wait(300);
      if (flags.failNextCode) { flags.failNextCode = false; throw apiError('NETWORK'); }
      return genCode();
    },
    /* CMS에서 이 코드를 입력하면 resolve(목: 프로토타입 컨트롤의 'CMS에서 코드 입력') */
    waitForPairing(code, signal) {
      return new Promise((resolve, reject) => {
        const h = e => {
          if (e.detail.code !== code) return;
          bus.removeEventListener('pair', h);
          const p = { ...structuredClone(DEMO), stb: { sn: Mock.deviceSn }, pairedAt: Date.now() };
          store.set(KEY, p); resolve(p);
        };
        bus.addEventListener('pair', h);
        signal && signal.addEventListener('abort', () => { bus.removeEventListener('pair', h); reject(apiError('ABORTED')); });
      });
    },
    async getConnection() {
      await wait(400);
      const p = store.get(KEY);
      if (!p) throw apiError('NOT_PAIRED');
      return p;
    },
    async unpair() {
      stats.unpair++;
      await wait(700);
      if (flags.failNextUnpair) { flags.failNextUnpair = false; throw apiError('NETWORK'); }
      if (!store.get(KEY)) throw apiError('ALREADY_UNPAIRED');
      store.set(KEY, null);
    },
    /* CMS(관리자)에서 연결을 해제했을 때 기기로 전달되는 신호 */
    onRemoteUnpair(cb) { bus.addEventListener('remote-unpair', () => cb()); },

    /* 프로토타입 컨트롤 전용 */
    mock: {
      pair(code) { bus.dispatchEvent(new CustomEvent('pair', { detail: { code } })); },
      remoteUnpair() { if (!store.get(KEY)) return false; store.set(KEY, null); bus.dispatchEvent(new Event('remote-unpair')); return true; },
      failNextUnpair() { flags.failNextUnpair = true; },
      failNextCode() { flags.failNextCode = true; },
      flags, stats,
    },
  };

  /* ═══════════ 실제 API — TODO(API) ═══════════
     각 함수는 CMS와 공통인 서버 규격으로 구현한다. 아래는 '무엇을 해야 하는지'만 정의하며 엔드포인트를 정하지 않는다.
     - getPairing():   기기(S/N) 기준 현재 연결 정보 조회. 미연결이면 null
     - issueCode():    셋탑 연결 코드 발급(CMS [셋탑 연결하기]에 입력하는 6자리 코드). 재발급 시 기존 코드 만료
     - waitForPairing(code, signal): CMS에서 코드가 입력돼 연결되면 연결 정보로 resolve (폴링 또는 푸시)
     - getConnection(): 매장명·화면명 등 현재 연결 정보 재조회
     - unpair():       CMS detachStb()와 동일한 서버 연결 해제 처리. 이미 해제된 경우 ALREADY_UNPAIRED 오류로 구분
     - onRemoteUnpair(cb): CMS에서 연결 해제 시 기기로 오는 신호 수신 */
  const notReady = name => async () => { throw apiError('NOT_IMPLEMENTED', `TODO(API): ${name}`); };
  const Real = {
    deviceSn: '',
    getPairing: notReady('getPairing'),
    issueCode: notReady('issueCode'),
    waitForPairing: notReady('waitForPairing'),
    getConnection: notReady('getConnection'),
    unpair: notReady('unpair'),
    onRemoteUnpair() {},
  };

  window.SettopApi = C.MOCK ? Mock : Real;
})();
