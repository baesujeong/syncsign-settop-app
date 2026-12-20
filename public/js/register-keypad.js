/* 셋탑 등록 페이지 — 가상 키패드 대응(ES5).
   ─ 실제(Real): 셋탑 앱의 기존 키패드를 그대로 쓴다. 이 페이지는 키패드를 그리지 않는다.
     입력창에 포커스가 가면 앱 키패드가 뜨고, 페이지는 '키패드를 뺀 보이는 높이'를 재서 레이아웃을 그 높이에 맞춘다.
     보이는 높이: window.visualViewport.height(없으면 window.innerHeight). 키패드 닫기 = 입력창 포커스 해제(blur).
     TODO(NATIVE): 셋탑 앱 WebView의 키패드 표시 방식(windowSoftInputMode adjustResize/adjustPan)과 실제 키패드 높이를 네이티브 팀과 확인한다.
       앱이 키패드 열림·닫힘이나 높이를 브리지로 알려 주면 applyHeight()에 그 값을 넣으면 된다.
   ─ 목(Mock): 브라우저에는 앱 키패드가 없으므로, 같은 자리를 차지하는 '키패드 시뮬레이터'를 띄운다(프로토타입 전용).
     두벌식 한글 조합·영문·숫자·검색(완료) 키를 지원한다. 물리 키보드로 입력해도 된다.
   ─ 입력창은 data-keypad="ko|en"(기본 언어)과 data-enter="검색|다음|로그인"(완료 키 이름)을 가진다.
   ─ 완료 키(물리 Enter 포함)는 입력창에 'kpenter' 이벤트로 알린다. 페이지는 이 이벤트 하나만 처리하면 된다.
   API: init(onLayout(availHeight, open, fullHeight)) · close() · isOpen()
     availHeight = 키패드를 뺀 보이는 높이 · fullHeight = 키패드가 닫혔을 때의 높이(크기 단계 판단용) */
(function (window, document) {
  'use strict';
  var Api = window.SettopRegApi;
  /* 시뮬레이터 높이: 화면 높이의 43%(150~264px). 1280×720 → 264 · 1920×540 → 232 · 1920×360 → 155.
     실제 앱 키패드 높이는 네이티브 확인 필요 */
  function simHeight() { return Math.min(264, Math.max(150, Math.round(window.innerHeight * 0.43))); }
  var keyH = 41;
  var OPEN_THRESHOLD = 120;      /* 실제 모드: 보이는 높이가 이만큼 줄면 키패드가 열린 것으로 본다 */
  var onLayout = function () {};
  var simOpen = false, target = null, lang = 'ko', shift = false, composing = false, lastCaret = -1;

  function fire(el, type) { var e = document.createEvent('Event'); e.initEvent(type, true, true); el.dispatchEvent(e); }
  function isKeypadInput(el) { return !!(el && el.tagName === 'INPUT' && el.getAttribute('data-keypad')); }

  /* ═══════════ 실제: 앱 키패드 높이 감지 ═══════════ */
  var fullHeight = window.innerHeight;
  function visibleHeight() { return window.visualViewport ? window.visualViewport.height : window.innerHeight; }
  function applyHeight() {
    if (Api.MOCK) {
      if (simOpen && sim) drawSim();   /* 화면 크기가 바뀌면 키패드 높이도 다시 계산 */
      onLayout(window.innerHeight - (simOpen ? simHeight() : 0), simOpen, window.innerHeight); return;
    }
    var h = visibleHeight();
    if (!isKeypadInput(document.activeElement)) fullHeight = Math.max(window.innerHeight, h);
    var open = fullHeight - h > OPEN_THRESHOLD;
    onLayout(Math.round(h), open, Math.round(fullHeight));
    if (open && (window.pageYOffset || document.documentElement.scrollTop)) window.scrollTo(0, 0); /* adjustPan으로 밀린 화면 되돌림 */
  }

  /* ═══════════ 목: 키패드 시뮬레이터 ═══════════ */
  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  var JUNG_PAIR = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
  var JONG_PAIR = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
  function pairSplit(map, v) { for (var k in map) if (map[k] === v) return [k.charAt(0), k.charAt(1)]; return null; }
  function syl(c, j, t) { return String.fromCharCode(0xAC00 + (c * 21 + j) * 28 + t); }
  function parts(ch) { var n = ch.charCodeAt(0) - 0xAC00; return n >= 0 && n < 11172 ? { c: Math.floor(n / 588), j: Math.floor(n % 588 / 28), t: n % 28 } : null; }
  function isVowel(k) { return JUNG.indexOf(k) !== -1; }
  /* 두벌식 조합: 앞 글자(prev)에 자모(k)를 더한 결과 문자열 */
  function compose(prev, k) {
    var p = prev ? parts(prev) : null;
    if (isVowel(k)) {
      if (p && p.t) {                                           /* 받침이 다음 글자 초성으로 넘어감: 갑+ㅏ → 가바, 값+ㅏ → 갑사 */
        var jong = JONG.charAt(p.t), split = pairSplit(JONG_PAIR, jong);
        var keep = split ? JONG.indexOf(split[0]) : 0, move = split ? split[1] : jong;
        return syl(p.c, p.j, keep) + syl(CHO.indexOf(move), JUNG.indexOf(k), 0);
      }
      if (p && JUNG_PAIR[JUNG.charAt(p.j) + k]) return syl(p.c, JUNG.indexOf(JUNG_PAIR[JUNG.charAt(p.j) + k]), 0);
      if (!p && prev && CHO.indexOf(prev) !== -1) return syl(CHO.indexOf(prev), JUNG.indexOf(k), 0);
      if (!p && prev && JUNG_PAIR[prev + k]) return JUNG_PAIR[prev + k];
      return (prev || '') + k;
    }
    if (p && !p.t && JONG.indexOf(k) > 0) return syl(p.c, p.j, JONG.indexOf(k));
    if (p && p.t && JONG_PAIR[JONG.charAt(p.t) + k]) return syl(p.c, p.j, JONG.indexOf(JONG_PAIR[JONG.charAt(p.t) + k]));
    return (prev || '') + k;
  }
  /* 조합 중 지우기: 자모 하나씩 되돌림 */
  function decompose(ch) {
    var p = parts(ch);
    if (!p) { var s = pairSplit(JUNG_PAIR, ch); return s ? s[0] : ''; }
    if (p.t) { var js = pairSplit(JONG_PAIR, JONG.charAt(p.t)); return syl(p.c, p.j, js ? JONG.indexOf(js[0]) : 0); }
    var vs = pairSplit(JUNG_PAIR, JUNG.charAt(p.j));
    return vs ? syl(p.c, JUNG.indexOf(vs[0]), 0) : CHO.charAt(p.c);
  }

  var LAYOUT = {
    ko: [['ㅂ', 'ㅈ', 'ㄷ', 'ㄱ', 'ㅅ', 'ㅛ', 'ㅕ', 'ㅑ', 'ㅐ', 'ㅔ'], ['ㅁ', 'ㄴ', 'ㅇ', 'ㄹ', 'ㅎ', 'ㅗ', 'ㅓ', 'ㅏ', 'ㅣ'], ['ㅋ', 'ㅌ', 'ㅊ', 'ㅍ', 'ㅠ', 'ㅜ', 'ㅡ']],
    en: [['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'], ['z', 'x', 'c', 'v', 'b', 'n', 'm']]
  };
  var SHIFT_KO = { 'ㅂ': 'ㅃ', 'ㅈ': 'ㅉ', 'ㄷ': 'ㄸ', 'ㄱ': 'ㄲ', 'ㅅ': 'ㅆ', 'ㅐ': 'ㅒ', 'ㅔ': 'ㅖ' };
  var sim = null;
  function keyLabel(k) { return lang === 'ko' ? (shift && SHIFT_KO[k] ? SHIFT_KO[k] : k) : (shift ? k.toUpperCase() : k); }
  function btn(cls, act, label, val) { return '<button type="button" tabindex="-1" class="kp-key ' + cls + '" data-kp="' + act + '"' + (val != null ? ' data-v="' + val + '"' : '') + ' style="height:' + keyH + 'px;line-height:' + keyH + 'px">' + label + '</button>'; }
  function drawSim() {
    /* 높이에 맞춰 키 높이를 나눈다(안내 줄 + 키 5줄) */
    var H = simHeight(), cap = H < 200 ? 16 : 22, rowH = Math.floor((H - cap - 4) / 5);
    keyH = rowH - 6; sim.style.height = H + 'px'; sim.className = 'kp-sim' + (H < 200 ? ' kp-small' : '');
    var L = LAYOUT[lang], h = '<div class="kp-inner"><div class="kp-cap" style="height:' + cap + 'px"><span class="kp-tag">가상 키패드 · 프로토타입 시뮬레이션</span><span>실제 셋탑에서는 앱 키패드가 이 자리에 열려요</span></div>';
    h += '<div class="kp-row">'; for (var n = 1; n <= 10; n++) h += btn('', 'char', String(n % 10), String(n % 10)); h += '</div>';
    h += '<div class="kp-row">'; for (var a = 0; a < L[0].length; a++) h += btn('', 'char', keyLabel(L[0][a]), keyLabel(L[0][a])); h += '</div>';
    h += '<div class="kp-row kp-indent">'; for (var b = 0; b < L[1].length; b++) h += btn('', 'char', keyLabel(L[1][b]), keyLabel(L[1][b])); h += '</div>';
    h += '<div class="kp-row">' + btn('kp-fn' + (shift ? ' on' : ''), 'shift', '⇧');
    for (var c = 0; c < L[2].length; c++) h += btn('', 'char', keyLabel(L[2][c]), keyLabel(L[2][c]));
    h += btn('kp-fn kp-wide', 'back', '⌫ 지우기') + '</div>';
    var enter = (target && target.getAttribute('data-enter')) || '완료';
    h += '<div class="kp-row">' + btn('kp-fn kp-wide', 'lang', lang === 'ko' ? '<b>한</b>/영' : '한/<b>영</b>') + btn('kp-fn', 'char', '@', '@') + btn('kp-fn', 'char', '-', '-')
      + btn('kp-space', 'char', '띄어쓰기', ' ') + btn('kp-fn', 'char', '.', '.') + btn('kp-enter', 'enter', enter) + btn('kp-fn kp-wide', 'close', '키패드 닫기') + '</div></div>';
    sim.innerHTML = h.replace(/<div class="kp-row( kp-indent)?">/g, function (m) { return m.slice(0, -1) + ' style="height:' + rowH + 'px">'; });
  }
  function caret() { try { return target.selectionStart; } catch (e) { return target.value.length; } }
  function setValue(before, after) {
    target.value = before + after;
    try { target.setSelectionRange(before.length, before.length); } catch (e) { /* type=password 등 선택 미지원 */ }
    lastCaret = before.length; fire(target, 'input');
  }
  function press(act, v) {
    if (!target) return;
    var pos = caret(), end = target.selectionEnd != null ? target.selectionEnd : pos;
    var before = target.value.slice(0, pos), after = target.value.slice(end);
    if (pos !== lastCaret || end !== pos) composing = false;   /* 커서가 옮겨졌으면 조합을 새로 시작 */
    if (act === 'char') {
      var hangul = CHO.indexOf(v) !== -1 || isVowel(v);
      if (hangul && composing && before) setValue(before.slice(0, -1) + compose(before.slice(-1), v), after);
      else if (hangul) setValue(before + compose('', v), after);
      else setValue(before + v, after);
      composing = hangul;
      if (shift) { shift = false; drawSim(); }
    } else if (act === 'back') {
      if (!before) return;
      if (composing) { var d = decompose(before.slice(-1)); setValue(before.slice(0, -1) + d, after); composing = !!d; }
      else setValue(before.slice(0, -1), after);
    } else if (act === 'shift') { shift = !shift; drawSim(); }
    else if (act === 'lang') { lang = lang === 'ko' ? 'en' : 'ko'; shift = false; composing = false; drawSim(); }
    else if (act === 'enter') { composing = false; fire(target, 'kpenter'); }
    else if (act === 'close') close();
  }
  function openSim(input) {
    if (!sim) {
      sim = document.createElement('div'); sim.id = 'kp-sim'; sim.className = 'kp-sim'; sim.setAttribute('aria-hidden', 'true');
      /* 키를 눌러도 입력창 포커스가 유지되게 mousedown 기본 동작을 막는다 */
      sim.addEventListener('mousedown', function (e) { e.preventDefault(); });
      sim.addEventListener('click', function (e) {
        var k = e.target; while (k && k !== sim && !k.getAttribute('data-kp')) k = k.parentNode;
        if (k && k !== sim) press(k.getAttribute('data-kp'), k.getAttribute('data-v'));
      });
      document.body.appendChild(sim);
    }
    if (target !== input) { lang = input.getAttribute('data-keypad') || 'ko'; shift = false; }
    target = input; composing = false; lastCaret = -1;
    drawSim(); sim.hidden = false;
    if (!simOpen) { simOpen = true; applyHeight(); }
  }
  function closeSim() {
    if (!simOpen) return;
    simOpen = false; target = null; composing = false;
    if (sim) sim.hidden = true;
    applyHeight();
  }

  /* ═══════════ 공통 ═══════════ */
  function close() {
    var a = document.activeElement;
    if (isKeypadInput(a)) a.blur();
    if (Api.MOCK) closeSim();
  }
  function init(cb) {
    onLayout = cb || onLayout;
    /* 물리 Enter도 완료 키와 같은 이벤트로 */
    document.addEventListener('keydown', function (e) {
      if ((e.keyCode === 13) && isKeypadInput(e.target)) { e.preventDefault(); fire(e.target, 'kpenter'); }
      if (e.keyCode === 27 && isKeypadInput(e.target)) close();
    }, true);
    if (Api.MOCK) {
      document.addEventListener('focusin', function (e) { if (isKeypadInput(e.target)) openSim(e.target); });
      document.addEventListener('focusout', function (e) {
        var next = e.relatedTarget;
        if (isKeypadInput(next)) return;                 /* 다른 입력창으로 이동하면 키패드 유지 */
        window.setTimeout(function () { if (!isKeypadInput(document.activeElement)) closeSim(); }, 0);
      });
      document.addEventListener('mousedown', function (e) {  /* 입력창이 포커스된 채 입력창을 다시 누르면 다시 열기 */
        if (isKeypadInput(e.target) && document.activeElement === e.target && !simOpen) openSim(e.target);
      });
    } else if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', applyHeight);
    }
    window.addEventListener('resize', applyHeight);
    applyHeight();
  }
  window.SettopRegKeypad = { init: init, close: close, isOpen: function () { return Api.MOCK ? simOpen : fullHeight - visibleHeight() > OPEN_THRESHOLD; }, simHeight: simHeight };
})(window, document);
