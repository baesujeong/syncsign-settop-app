# Syncsign 셋탑 앱 (프로토타입)

매장 TV에 연결된 셋탑박스에서 실행되는 Syncsign 플레이어 앱의 프로토타입입니다.
CMS 프로토타입([baesujeong/syncsign-saas-claude](https://github.com/baesujeong/syncsign-saas-claude))과 코드·저장소를 분리해 따로 실행하고 수정합니다. 서버 API와 데이터 규격은 CMS와 같은 운영 규격을 씁니다.

## 실행

Node.js 18 이상이 필요합니다. 실행에는 외부 패키지가 필요 없습니다.

```bash
git clone https://github.com/baesujeong/syncsign-settop-app.git
cd syncsign-settop-app
cp .env.example .env   # 선택 — 없으면 기본값으로 실행
npm start              # http://127.0.0.1:5174
```

서버 없이 `public/index.html`을 브라우저로 직접 열어도 목(mock) 모드로 동작합니다.

### 테스트

```bash
npm install            # 테스트용 puppeteer-core만 설치
npm test               # 32개 시나리오, 스크린샷은 tests/shots/
```

Chrome이 macOS 기본 위치에 없으면 `.env` 또는 셸에 `CHROME_PATH`를 지정합니다.

## 환경변수

`.env.example`을 복사해 `.env`로 씁니다. `.env`는 커밋하지 않습니다.

| 변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `5174` | 로컬 서버 포트 |
| `HOST` | `127.0.0.1` | 로컬 서버 주소 |
| `SETTOP_API_BASE` | (빈 값) | 서버 API 주소. 브라우저에 노출되므로 비밀 값 금지 |
| `SETTOP_MOCK` | `true` | `false`면 실제 API 사용. 실제 연동은 아직 `TODO(API)` |
| `CHROME_PATH` | macOS 기본 경로 | `npm test`용 Chrome 실행 파일 |

`scripts/serve.js`는 위 값 중 `SETTOP_API_BASE`와 `SETTOP_MOCK`만 `/env.js`로 브라우저에 전달합니다.

## 화면 흐름

```
앱 실행 ─ 연결 정보 있음 → 송출
        └ 없음 → 연결 대기(6자리 연결 코드) ─ CMS [화면 관리]에서 코드 입력 → 송출

송출 중 우측 상단 1.5초 길게 누르기 → 관리 메뉴
  ├ 현재 연결: 매장명 · 화면명
  ├ 셋탑 연결 해제 → 확인창 → 연결 해제 → 송출 종료 → 연결 대기 (앱은 계속 실행)
  └ 앱 종료 → 확인 없이 바로 종료 (연결은 유지, 다시 실행하면 송출 재개)

CMS에서 셋탑 연결 해제 → 앱에서 해제했을 때와 같은 연결 대기 화면
```

| 기능 | 결과 |
|---|---|
| 셋탑 연결 해제 | 연결 관계 해제 → 송출 종료 → 셋탑 연결 대기 화면 |
| 앱 종료 | 앱 종료(네이티브 `exitApp`). 연결 정보는 그대로 |

### 관리 메뉴 예외 처리

- 연결 대기 중에 열면 「연결된 화면이 없어요」를 보여주고 [셋탑 연결 해제]는 비활성입니다.
- 연결 정보를 받지 못했으면 「연결 정보를 불러오지 못했어요」와 [다시 불러오기]를 보여줍니다.
- 해제 요청 중에는 버튼이 잠겨 중복 요청이 나가지 않습니다.
- 해제에 실패하면 확인창 안에 실패 안내가 뜨고 송출은 계속됩니다. [다시 시도]로 재요청합니다.
- 확인창이 열린 사이 CMS에서 먼저 해제되면 확인창을 닫고 연결 대기로 이동합니다.
- 15초 동안 조작이 없으면 메뉴가 자동으로 닫힙니다. 바깥을 누르거나 Esc를 눌러도 닫힙니다.

### 프로토타입 컨트롤

목 모드에서는 좌측 하단에 [프로토타입] 버튼이 보입니다. 실제 앱 UI가 아니라 CMS 쪽 동작과 예외 상황을 재현하는 도구입니다.

- CMS에서 연결 코드 입력 / CMS에서 셋탑 연결 해제
- 다음 연결 해제 실패시키기 / 연결 정보 누락 / 다음 코드 발급 실패시키기

URL에 `?dev=0`을 붙이면 숨겨집니다. 브라우저에서는 탭을 닫을 수 없어서, [앱 종료]를 누르면 「앱이 종료됐어요」 대체 화면과 [다시 실행] 버튼이 나옵니다.

## 구조

```
public/
  index.html         화면 뼈대(연결 대기·송출 화면 영역, 롱프레스 영역, 메뉴 레이어)
  css/tokens.css     CMS 디자인 토큰·공통 컴포넌트 사본(버튼·모달·메뉴·토스트)
  css/settop.css     셋탑 화면 스타일
  js/config.js       설정값(롱프레스 시간·영역, 메뉴 자동 닫힘 등)
  js/api.js          데이터 계층 — 목 구현 + 실제 API 자리(TODO(API))
  js/native.js       앱 종료 네이티브 브리지(TODO(NATIVE))
  js/app.js          화면 흐름·관리 메뉴·연결 해제
  assets/logo-dark.svg
scripts/serve.js     의존성 없는 로컬 정적 서버 + /env.js
tests/e2e.mjs        headless Chrome E2E 테스트
HANDOFF.md           개발 인계: API·네이티브 연동 지점, 미확정 정책
```

CMS 파일은 참조하지 않습니다. 디자인 토큰과 로고는 CMS 프로토타입에서 복사했습니다(2026-12-15 기준). 토큰이 바뀌면 `public/css/tokens.css`도 함께 맞춰야 합니다.
