# 숫자마다 이어 둔 GenRank.com 페이지

화면의 숫자는 그 숫자가 나온 카테고리, 질문, 이름의 GenRank.com 페이지로 이어집니다. GenRank.com은 자동 요청에 확인 화면을 먼저 보여 주므로, 자동 검사는 주소의 모양과 개수만 봅니다(`tests/browser.mjs`의 ‘숫자마다 그 자료가 나온 GenRank 카테고리나 질문 페이지로 이어진다’). 실제로 열리는지는 2026-12-25에 `dist/`가 내보내는 주소 22개를 브라우저로 하나씩 열어, 페이지 제목이 링크의 글과 같은지 봤습니다. 22개 모두 열렸습니다.

| 화면의 숫자 | 이어지는 곳 | 열린 페이지의 제목 |
|---|---|---|
| 개: 답 36편 중 24편, 36편 중 햇수 0편 | [/c/animals-dogs](https://www.genrank.com/ko-kr/c/animals-dogs) | 강아지 |
| 고양이: 답 24편 중 17편, 24편 중 햇수 0편 | [/c/animals-cats](https://www.genrank.com/ko-kr/c/animals-cats) | 고양이 |
| 사랑앵무, 왕관앵무: 답 6편 중 6편, 6편 중 햇수 3편 | [/q/pets-best-general-2](https://www.genrank.com/ko-kr/q/pets-best-general-2) | 키우기 좋은 앵무새 종류 뭐 있어? |
| 구피: 답 6편 중 6편, 6편 중 햇수 0편 | [/q/pets-best-general](https://www.genrank.com/ko-kr/q/pets-best-general) | 관상어 처음 키울 때 좋은 물고기 추천해 줘 |
| 동물 페이지의 카테고리 | [/c/animals-pets](https://www.genrank.com/ko-kr/c/animals-pets) | 기타 반려동물 |
| 질문 하나씩 센 표 (강아지 6개) | [dog-breeds-apartment-living-ko](https://www.genrank.com/ko-kr/q/dog-breeds-apartment-living-ko), [dog-breeds-families-ko](https://www.genrank.com/ko-kr/q/dog-breeds-families-ko), [dog-breeds-easiest-train-ko](https://www.genrank.com/ko-kr/q/dog-breeds-easiest-train-ko), [dogs-best-general](https://www.genrank.com/ko-kr/q/dogs-best-general), [dogs-best-general-2](https://www.genrank.com/ko-kr/q/dogs-best-general-2), [dogs-best-general-3](https://www.genrank.com/ko-kr/q/dogs-best-general-3) | 각 질문의 글 |
| 질문 하나씩 센 표 (고양이 4개) | [cats-best-general](https://www.genrank.com/ko-kr/q/cats-best-general), [cat-breeds-affectionate-ko](https://www.genrank.com/ko-kr/q/cat-breeds-affectionate-ko), [cat-breeds-families-ko](https://www.genrank.com/ko-kr/q/cat-breeds-families-ko), [cats-best-general-2](https://www.genrank.com/ko-kr/q/cats-best-general-2) | 각 질문의 글 |
| 동물 페이지의 이름 (푸들, 랙돌, 사랑앵무, 코카틸, 구피) | `/e/이름` 예: [/e/푸들](https://www.genrank.com/ko-kr/e/%ED%91%B8%EB%93%A4) | 그 이름 |
| 강아지 답 36편 중 푸들 34편, 털 질문의 답 6편 모두 빗질 | [/q/dogs-best-general](https://www.genrank.com/ko-kr/q/dogs-best-general) | 털 잘 안 빠지는 강아지 품종 추천해 줘 |
| AI마다 센 표: 어떤 AI에게 어떻게 물었는지 | [/methodology#data-collection](https://www.genrank.com/methodology#data-collection) | GenRank.com: 대형 언어 모델에서 엔티티 가시성을 측정하는 방법론 |
| 출처 표기 | [/ko-kr](https://www.genrank.com/ko-kr) | AI가 추천하는 브랜드 순위 |

AI 서비스 하나만 따로 보여 주는 GenRank.com 페이지는 찾지 못했습니다. 그래서 AI마다 센 숫자는 방법론과, 같은 답을 질문별로 나눈 표로 이었습니다.

측정 주가 주소에 든 페이지(`/w/2026-52/c/animals-dogs`)도 있지만, 주 번호를 API가 주지 않아 쓰지 않았습니다. 화면에는 측정 주를 글로 적습니다.
