# 화면 크기별 캡처와 반응형 규칙

모든 캡처는 `tests/browser.mjs`가 실제 크롬으로 `npm run build`의 결과를 열어 찍습니다. 다시 찍으려면:

    npm run build
    PLAYWRIGHT=/경로/playwright-core node tests/browser.mjs fast

같은 검사가 폭마다 아래 네 가지를 확인하고, 하나라도 어긋나면 실패합니다.

- 옆으로 넘치는 곳이 없다 (`scrollWidth`가 화면 폭과 같다)
- 가운데 단추(밥 주기, 정하기)가 스크롤 없이 화면 안에 있다
- 단추 글자가 한 줄이고 잘리지 않는다
- 게임기 화면의 설명 글이 세 줄을 넘지 않는다

## 캡처

| 화면 | 320×568 | 360×740 | 390×844 | 430×932 | 1280×860 |
|---|---|---|---|---|---|
| 첫 화면: 배고픈 동물과 노란 밥 주기 | [보기](screens/w320-1-first.png) | [보기](screens/w360-1-first.png) | [보기](screens/w390-1-first.png) | [보기](screens/w430-1-first.png) | [보기](screens/w1280-1-first.png) |
| 남은 11년: 멈춰서 누가 맡을지 고르기 | [보기](screens/w320-2-years-stop.png) | [보기](screens/w360-2-years-stop.png) | [보기](screens/w390-2-years-stop.png) | [보기](screens/w430-2-years-stop.png) | [보기](screens/w1280-2-years-stop.png) |
| 남은 11년: 9년 뒤, 나이 든 개와 자란 아이 | [보기](screens/w320-3-years-old.png) | [보기](screens/w360-3-years-old.png) | [보기](screens/w390-3-years-old.png) | [보기](screens/w430-3-years-old.png) | [보기](screens/w1280-3-years-old.png) |
| 통지표 | [보기](screens/w320-4-report.png) | [보기](screens/w360-4-report.png) | [보기](screens/w390-4-report.png) | [보기](screens/w430-4-report.png) | [보기](screens/w1280-4-report.png) |
| 가족 약속표 | [보기](screens/w320-5-promise.png) | [보기](screens/w360-5-promise.png) | [보기](screens/w390-5-promise.png) | [보기](screens/w430-5-promise.png) | [보기](screens/w1280-5-promise.png) |

390×844의 첫 화면:

![첫 화면](screens/w390-1-first.png)

그 밖의 화면(휴대폰 390×844, 데스크톱 1280×860):

| 화면 | 파일 |
|---|---|
| 밥을 준 뒤 일주일 맡을지 묻기 | [phone-1-fed.png](screens/phone-1-fed.png) |
| 키우는 중: 오늘 할 돌봄이 먼저 | [phone-9-today.png](screens/phone-9-today.png) |
| 남은 11년 직전의 AI 답 숫자 | [phone-11-years-card.png](screens/phone-11-years-card.png) |
| 임시 보호자에게 간 주의 남은 햇수 | [phone-5-foster-years.png](screens/phone-5-foster-years.png) |
| 수명 자료가 없는 구피의 끝 | [phone-15-guppy-year.png](screens/phone-15-guppy-year.png) |
| 개의 빗질과 통지표의 AI 답 | [phone-16-brush.png](screens/phone-16-brush.png), [phone-17-brush-report.png](screens/phone-17-brush-report.png) |
| 질문마다 센 표와 GenRank 링크 | [phone-8-finding.png](screens/phone-8-finding.png) |
| 데스크톱 첫 화면, 통지표 | [desktop-1-start.png](screens/desktop-1-start.png), [desktop-3-report.png](screens/desktop-3-report.png) |

## 자료를 받지 못했을 때의 화면

정적 사이트라 방문자의 브라우저는 GenRank.com API를 부르지 않습니다. 실제로 생길 수 있는 상태는 아래가 전부이고, 모두 화면에 글로 나옵니다.

| 상태 | 언제 | 화면 |
|---|---|---|
| 새 측정을 읽지 못해 지난 자료를 보임 | 빌드할 때 API가 실패했고 저장된 요약이 있음 | [state-1-error-last-week.png](screens/state-1-error-last-week.png) |
| 자료를 한 번도 읽지 못함 | 빌드할 때 API가 실패했고 저장된 요약도 없음 | [state-2-error-no-data.png](screens/state-2-error-no-data.png) |
| 빈 결과 | 새 측정에 돌봄 자료를 확인한 동물이 없음 | [state-3-empty.png](screens/state-3-empty.png) |
| 키 없이 만듦 | `.env`에 키가 없음 | [phone-7-nodata.png](screens/phone-7-nodata.png) |
| 게임 파일을 받지 못함 | 방문자의 연결이 끊겨 스크립트가 오지 않음 | [state-4-game-not-loaded.png](screens/state-4-game-not-loaded.png) |
| 게임 파일을 받는 중 | 연결이 느림 | [state-5-game-loading.png](screens/state-5-game-loading.png) |
| 새 측정 확인이 느리거나 실패 | 열어 둔 창이 `week.json`을 다시 읽을 때 | 게임기 아래 한 줄. 검사 ‘새 측정 확인이 느리거나 실패하면 알린다’ |
| 저장이 막힘, 기록이 망가짐, 시계가 뒤로 감 | 방문자의 브라우저 | 게임기 아래 알림과 게임기 화면의 글. 같은 이름의 검사 |

## 규칙 (`src/style.css`)

기준은 휴대폰 한 손입니다. 폭을 따로 나누는 미디어 쿼리는 두 개뿐이고, 나머지는 한 가지 배치가 폭에 따라 줄어듭니다.

- **한 단, 가운데 400px.** `.toy`는 `max-width: 400px`이고 `main`의 좌우 여백은 16px입니다. 320 폭에서는 게임기가 288px, 430 폭에서는 398px이 됩니다.
- **게임기 화면은 비율로 줄어듭니다.** 캔버스는 가로 72점, 세로 46점을 `width: 100%; image-rendering: pixelated`로 그려 어느 폭에서도 점이 뭉개지지 않습니다.
- **단추 세 개는 폭을 똑같이 나눕니다** (`.buttons button { flex: 1 1 0 }`). 글자는 `white-space: nowrap`이고 가장 긴 ‘일주일 맡기’, ‘건너뛰기’가 320 폭에서 한 줄에 들어갑니다.
- **누르는 곳은 44px 이상.** 둥근 단추는 54px, 아래 단추와 링크는 `min-height: 44px`, 동물 줄은 52px입니다. 달력 단추처럼 테두리가 작아 보이는 것도 누르는 영역은 44px입니다.
- **첫 화면에는 제목, 한 줄 설명, 게임기만.** 통계와 동물 목록은 게임기 아래로 내려 320×568에서도 노란 단추가 스크롤 없이 보입니다.
- **키우는 중에는 순서가 바뀝니다** (`[data-going]`). 소개 글과 통계를 숨기고 제목을 230px로 줄여, 오늘 할 돌봄과 게임기가 한 화면에 들어옵니다.
- **`@media (max-height: 760px)`**: 낮은 화면에서 키우는 중이면 위쪽 장식을 숨기고 여백을 줄입니다. 달력 안내가 나온 동안에는 오늘 목록을 접어 하기 단추가 화면 밖으로 밀리지 않게 합니다.
- **`@media (max-width: 389px)`**: 표 머리글(‘햇수를 적음’)이 낱말 가운데서 끊기지 않게 합니다.
- **`@media (min-width: 900px)`**: 두 단이 됩니다. 왼쪽 400px에 게임기, 오른쪽에 통지표와 자료. 빨리 보기와 남은 햇수가 흐르는 동안에는 게임기가 `position: sticky`로 따라와, 오른쪽 통지표를 읽는 동안에도 보입니다.
- **글은 낱말 단위로 줄을 바꿉니다** (`word-break: keep-all; overflow-wrap: anywhere`). 숫자가 든 표 칸은 `white-space: nowrap`입니다.
- **`@media (prefers-reduced-motion: reduce)`**: 단추의 깜빡임과 눌림을 멈춥니다. 게임기 그림도 움직이지 않습니다(`src/app.js`의 `still`). 남은 햇수는 그림이 가만히 있는 채로 해만 넘어가고, 멈춤과 건너뛰기를 쓸 수 있습니다.
- **`@media print`**: 가족 약속표 한 장만 인쇄합니다.
