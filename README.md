# qpcr-assist — qPCR 점검 · 3배엽 판정

qPCR 장비의 결과 파일(QuantStudio·7500/StepOne의 Results 내보내기 `.xls`/`.xlsx`, 또는 QuantStudio 3/5의 `.eds` 원본)을 올리면 아래 일을 브라우저 안에서 해 줍니다. **파일은 어디에도 보내지 않습니다.**

- ΔΔCt 배수 계산 (평균 ± SD, 실험실 계산 시트와 같은 방식)
- 데이터 품질 점검 (장비 분석 설정, 이름 입력, 반복, Ct 범위, 음성 대조)
- 3배엽(trilineage) 분화 판정, 다른 배엽 마커 경보
- 리포트(HTML·인쇄/PDF)와 배수 표(CSV) 내려받기

웹: https://nathanielpark.github.io/qpcr-assist/ · "예시 데이터로 보기"로 바로 확인할 수 있습니다.

## 왜 만들었나

iPSC 연구실에서 18개월 동안 쌓인 qPCR 결과 파일 36개를 다시 점검해 보니, 사람 눈으로는 놓치기 쉬운 문제가 나왔습니다.

| 문제 | 건수 |
| --- | --- |
| 장비 분석의 기준 유전자가 매뉴얼(GAPDH)과 다르게 설정됨 (MAP2·FOXG1·PCNA·TFAP2A) | 학위 시절 1건 + 회사 3건 |
| Sample Name과 Target Name이 서로 바뀌어 입력됨 | 2건 |
| 분석(Analyze) 전에 내보낸 파일 (모든 well Undetermined) | 1건 |
| 음성 대조(NC)가 있는 판 | 36개 중 4개 |
| 반복 간 Ct 차이가 1.5 cycle을 넘는 시료·유전자 | 여러 판 |

이 도구는 이런 문제를 파일을 올리는 순간 알려 주고, 같은 규칙으로 계산·판정합니다.

## 판정 규칙

실험실에서 실제로 쓰던 기준을 그대로 옮겼습니다.

- **기준 유전자**: GAPDH (바꿀 수 있음). 장비 내보내기의 ΔCt를 다시 계산해 장비가 어떤 유전자를 기준으로 썼는지 찾고, 매뉴얼과 다르면 알립니다.
- **반복(n=3)**: 반복 간 Ct 차이 1.0 이하 정상 · 1.0~1.5 주의 · 1.5 초과 신뢰 낮음. 1개만 Undetermined이고 나머지 차이가 1.0(최대 1.5) 이하면 나머지 평균을 씁니다. 기준 시료의 반복이 불안정하면 그 유전자의 배수 전체를 신뢰 낮음으로 표시합니다.
- **Ct 범위**: 35 이하 정상 · 35~40 발현 가능성은 있으나 매우 낮음 · 40 이상 검출 안 됨으로 보는 범위.
- **음성 대조**: Task가 NTC이거나 시료 이름이 NC·NTC·DW·water. 없으면 안내만 합니다(실험실마다 기준이 다름). 증폭됐다면 NC와 5 cycle 안쪽인 시료를 짚어 줍니다.
- **배수**: 반복별 ΔCt(같은 순서 well끼리) → 기준 시료 ΔCt 평균을 빼 반복별 2^−ΔΔCt → 평균 ± SD. 기준 시료는 이름에 iPSC가 든 시료를 자동으로 고르고, 바꿀 수 있습니다.
- **3배엽 판정** (시료 이름에 ECTO·MESO·ENDO):
  - 해당 배엽 마커 2개 이상이 기준 대비 10배 이상 → 분화 확인
  - 10배 이상 1개, 또는 2배 이상 2개 → 경계(ICC 등 추가 확인)
  - 그 밖 → 분화 확인 안 됨
  - 다른 배엽 마커: 10배 이상 주의, 50배 이상 이상
  - 계통이 갈라진 짝(ectoderm ↔ endoderm): 2배 이상 주의, 10배 이상 이상 (오염·시료 뒤바뀜 의심)
  - 예외
    - NESTIN·VIMENTIN은 경보에서 제외합니다.
    - endoderm에서 SOX17·FOXA2가 모두 10배 이상이고 BRACHYURY·BMP2가 함께 오르면, 경보 대신 "Mesendoderm 경유 추정"으로 알립니다.
    - mesoderm에서 GATA4 단독 상승은 경보에서 제외합니다. SOX17 또는 FOXA2가 10배 이상 함께 오르면 경보합니다.
  - 배엽별로 나눠 잰 판 여러 개를 넣으면 시료 이름으로 합쳐 판정합니다.
- **패널**: Ectoderm PAX6·NESTIN·TUBB3(TUJ1)·SOX1·OTX2 / Mesoderm PDGFRA·BRACHYURY·SMA·VIMENTIN·BMP2 / Endoderm GATA4·SOX17·AFP·FOXA2·HNF4A

배수 기준(10배·2배·50배)은 STEMCELL Technologies Trilineage 자료(마커 조합만 제시)와 TaqMan hPSC Scorecard(미분화 대비 점수 > 1을 up으로 봄)를 참고하고, 실제 3배엽 분화 시료의 해당 마커 배수(20~5,800배)를 보고 정했습니다.

## 검증

- 장비 결과 파일 36개(2024-06 ~ 2025-08): 모두 읽힘. 기준 유전자를 장비 설정과 맞추면 장비가 낸 ΔCt와 0.001 이내로 일치.
- 실험실 ΔΔCt 계산 시트와 비교: ectoderm 시료 PAX6 배수 2938.26 ± 78.02 — 시트 값과 같음.
- 예시 데이터: 실제 3배엽 실험 3판(ectoderm·mesoderm·endoderm 마커판)에서 세포주 이름만 지운 값입니다.

## 파일

| 파일 | 내용 |
| --- | --- |
| `docs/index.html` | 화면 |
| `docs/engine.js` | 읽기·계산·품질 점검·판정 (브라우저와 node 공용) |
| `docs/app.js` | 화면 동작·그래프·리포트 |
| `docs/demo.js` | 예시 데이터 |

엑셀 읽기는 [SheetJS](https://sheetjs.com/) 0.18.5를 씁니다.

## 한계

- 연구용 보조 도구입니다. 최종 판단은 연구자가 합니다.
- 판정 규칙은 한 연구 현장의 기준을 옮긴 것이라, 실험실마다 맞춰 써야 합니다.
- melt curve는 아직 보지 않습니다(NC 증폭이 primer dimer인지 가리기 위해 추가 예정).

## 만든 사람

Nathaniel Park (GitHub NATHANIELPARK) · jubranp@gmail.com · MIT License

## EDS 원본 읽기 (v0.2.0)

장비가 저장하는 `.eds` 파일을 엑셀로 내보내지 않고 바로 올릴 수 있습니다. `.eds`는 zip 묶음이고, 그 안의 `apldbio/sds/analysis_result.txt`(well별 Ct)와 `plate_setup.xml`(Task, 제외한 well), `analysis_protocol.xml`(장비에 설정된 기준 유전자)을 읽습니다.

- 확인한 형식: QuantStudio 3/5 소프트웨어 1.5.2가 저장한 EDS(규격 1.3.2), 96-well, SYBR. 다른 장비·소프트웨어의 EDS는 확인하지 못했습니다. 읽지 못하면 엑셀로 내보내 달라는 안내가 나옵니다.
- 검출 안 된 well은 EDS에 Ct가 사이클 수(예: 40.0)로 적혀 있어 Undetermined로 바꿉니다.
- 장비에서 제외(Omit)한 well은 빼고 계산합니다.
- EDS에는 **마지막으로 저장한 분석 값**이 들어 있습니다. 저장하지 않고 threshold를 바꿔 엑셀로 내보냈다면 두 파일의 Ct가 다릅니다.
- 증폭 곡선·melt curve는 쓰지 않습니다.

검증(2026-12-16): 같은 실행의 EDS와 엑셀 34쌍을 각각 넣어 비교했습니다. 31쌍은 well 수, Undetermined 수, 반복별 판정, 알림 문구, 배수(상대 오차 1e-4 이내), 3배엽 판정이 모두 같았습니다. 다른 3쌍은 읽기 문제가 아니라 두 파일의 분석 상태가 달랐습니다(1쌍은 분석 전에 내보낸 엑셀, 2쌍은 엑셀을 자동 threshold로, EDS를 0.5로 저장).
