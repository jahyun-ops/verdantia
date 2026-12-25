# VERDANTIA 사이트

친환경 화장품 정보·구매 플랫폼 프로토타입이다. Hult Prize 시연용이며 실제 결제는 이루어지지 않는다.

## 폴더 구성

| 파일 | 내용 | 고칠 때 |
| --- | --- | --- |
| `index.html` | 사이트 뼈대(상단 메뉴, 하단 안내) | 메뉴 이름, 하단 문구 |
| `css/style.css` | 색, 글꼴, 배치 등 디자인 | 디자인 수정 |
| `js/app.js` | 화면, 판정 규칙, 문구 전부 | 화면 문구, 기능 수정 |
| `js/papaparse.min.js` | CSV를 읽는 라이브러리(MIT 라이선스) | 고치지 않는다 |
| `data/verdantia_products.csv` | 제품 데이터 86개 | 제품 정보 수정·추가 |
| `data/verdantia_criteria.csv` | 확인 기준 데이터(유해 성분 목록, 인증 목록, 탄소발자국 값 등) | 기준 목록 수정 |
| `images/` | 제품 사진. 파일 이름은 제품ID와 같다(예: `TN001.jpg`) | 사진 교체·추가 |
| `preview.html` | 데이터와 사진을 모두 넣은 미리보기용 단일 파일 | 고치지 않는다 |

## 여는 방법

- `index.html`은 `data` 폴더의 CSV를 불러와 화면을 만든다. 내 컴퓨터에서 더블클릭하면 브라우저가 CSV를 막아서 화면이 나오지 않는다. Vercel 등에 배포한 웹 주소로 연다.
- 배포 전에 바로 보려면 `preview.html`을 더블클릭한다. 인터넷 없이도 열린다.
- `preview.html`은 이 버전의 사본이다. `index.html`, `css`, `js`, `data`를 고쳐도 `preview.html`에는 반영되지 않는다.

## 자주 고치는 곳

- **제품 정보**: `data/verdantia_products.csv`를 고친다. 열 이름과 표기 값(재활용 최우수, 판매/미판매, 적용/미적용/미확인 등)은 바꾸지 않는다. 바꾸면 `js/app.js`도 함께 고쳐야 한다.
- **제품 추가**: CSV에 한 줄을 추가하고, `images` 폴더에 `제품ID.jpg` 사진을 넣는다. 사진은 1:1 정사각형 jpg, 800~1000px을 권장한다.
- **확인 기준·용어 사전·탄소발자국 문구**: `js/app.js`에서 `CRIT_TEXT`, `GLOSS`, `CARBON_TEXT`를 찾아 고친다.
- **정보 출처 링크**: 제품 데이터에 `정보출처`, `인증출처` 열을 추가하고 주소(https://로 시작)를 넣으면 제품 상세에 링크가 자동으로 생긴다.
- **배송비 등 설정**: `js/app.js` 맨 위의 `CONFIG`에서 고친다.
- **구글 시트로 데이터 관리**: 시트를 '웹에 게시(CSV)'로 공개하고 `CONFIG`의 `productsUrl`, `criteriaUrl`을 그 주소로 바꾼다.

## 깃허브에 올리기

1. 깃허브 저장소에서 'uploading an existing file'을 누른다.
2. 이 폴더 안의 파일과 폴더(`index.html`, `README.md`, `.gitignore`, `preview.html`, `css`, `js`, `data`, `images`)를 모두 끌어다 놓는다. 폴더째(verdantia_site 폴더 하나) 올리지 않는다.
3. Commit changes를 누른다. 저장소 첫 화면에 `index.html`이 바로 보이면 맞게 올라간 것이다.

## Vercel 배포

1. Vercel에서 Add New → Project → 저장소 Import를 누른다.
2. Framework Preset은 Other, Build Command와 Output Directory는 비워 두고 Deploy를 누른다.
3. 이후 깃허브의 파일을 고치면 Vercel이 자동으로 다시 배포한다.

## 구글 AI 스튜디오로 수정하기

1. AI 스튜디오 Build 화면의 입력창에서 + 버튼 → Import from GitHub로 이 저장소를 불러온다.
2. 채팅으로 수정을 요청한다. 요청할 때 아래 내용을 함께 적으면 구조가 바뀌지 않는다.
   > 이 프로젝트는 빌드 과정이 없는 정적 HTML 사이트다. index.html, css/style.css, js/app.js, data 폴더의 CSV, images 폴더 구조를 그대로 유지하고, React 등 다른 프레임워크로 바꾸지 말 것. CSV의 열 이름과 표기 값은 바꾸지 말 것.
3. 수정이 끝나면 Push to GitHub로 저장소에 올린다. Vercel이 자동으로 다시 배포한다.
4. AI 스튜디오의 Cloud Run 배포는 비용이 생길 수 있으므로 쓰지 않는다. 배포는 Vercel로 한다.

## 판정 원칙 (수정할 때 지킬 것)

- 점수, 등급, 순위를 매기지 않는다. 기업이나 브랜드를 평가하지 않는다.
- 기준 7개(환경 유해 우려 성분, 원료 인증, 생분해성 원료, 비건, 재활용 용이성 등급, PCR, 리필 판매)는 기준별 표시(일치 성분 N개, 인증명/인증 없음, 포함/미포함, 등급명, 적용/미적용/미확인, 판매/미판매)로 보여 준다.
- 인증·비건 칸이 비어 있으면 '인증 없음'으로 표시한다.
- 소재별 탄소발자국은 기준이 아니라 참고 정보다.
- 후기와 주문 내역은 시연용 예시 데이터다. 로그인, 장바구니, 비교함은 브라우저에 임시 저장된다.
