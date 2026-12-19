# 해석 서버 (C 기능)

qpcr-assist의 "AI 해석"이 부르는 Cloudflare Worker입니다.

- 받는 것: 배엽 이름, 판정, 마커 이름과 배수. 파일·시료 이름·자유 입력 글은 받지 않습니다.
- 하는 일: PubMed에서 같은 마커와 배엽을 다룬 논문 초록을 최대 10편 찾아 Claude에게 주고, 그 초록에 근거한 해석을 돌려줍니다. 초록에 없는 PMID 인용은 지웁니다.
- 한도: 하루 전체 10회, IP당 3회. 넘으면 429를 돌려줍니다.
- 저장: 한도 계산용 숫자(날짜별 횟수, 날짜·IP별 횟수)만 이틀 동안 KV에 둡니다. 요청 내용은 저장하지 않습니다.

## 배포

```
cd worker
npx wrangler login
npx wrangler kv namespace create QUOTA      # 나온 id를 wrangler.toml에 넣기
npx wrangler secret put ANTHROPIC_API_KEY   # 키는 여기에만 입력
npx wrangler deploy
```

배포 주소를 `docs/app.js`의 `INTERPRET_URL`에 넣으면 화면에 버튼이 나타납니다.
