// app.js — 화면: 파일 올리기 → 판마다 품질 점검·배수 → 여러 판을 합친 3배엽 판정 → 리포트
(function () {
  "use strict";
  const APP_VERSION = "0.5.2";
  const INTERPRET_URL = "https://qpcr-assist-interpret.nathanielpark.workers.dev/";   // 해석 서버 주소. 비어 있으면 "AI 해석" 버튼을 보이지 않는다.
  const E = window.QEngine, $ = (s) => document.querySelector(s);
  const state = { plates: [], open: new Set(), lit: new Map(), ai: new Map() };   // {plate, opt:{ref, calibrator}, result} · open: 펼친 근거 · lit: 논문 검색 결과
  const V = window.QEvidence;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fx = (x) => (!Number.isFinite(x) ? "-" : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  const LV = { error: "오류", bad: "이상", warn: "경고", info: "안내" };
  $("#ver").textContent = "v" + APP_VERSION;

  // ---------- 파일 읽기 ----------
  async function addFiles(files) {
    for (const f of files) {
      try { addPlate(E.parseFile(await f.arrayBuffer(), f.name, XLSX)); }
      catch (e) { state.plates.push({ error: `${f.name}: ${e.message}` }); }
    }
    render();
  }
  function addPlate(plate) { const p = { plate, opt: { ref: "GAPDH", calibrator: null } }; p.result = E.analyzePlate(plate, p.opt); p.opt.calibrator = p.result.calibrator; state.plates.push(p); }

  // ---------- 그래프: 판 하나의 마커별 배수 (로그 축) ----------
  const seen = new Set();
  function chart(res) {
    const rows = res.fold.filter((r) => Number.isFinite(r.fold) && r.sample !== res.calibrator);
    if (!rows.length) return "";
    const targets = [...new Set(rows.map((r) => r.target))], samples = [...new Set(rows.map((r) => r.sample))];
    const W = Math.max(520, targets.length * (samples.length * 18 + 26) + 90), H = 240, L = 70, B = 46, top = 12, ih = H - B - top;
    const vals = rows.flatMap((r) => [r.fold, r.fold + (r.foldSD || 0), r.fold - (r.foldSD || 0)]).filter((v) => v > 0);
    const lo = Math.min(0, Math.floor(Math.log10(Math.min(...vals)))), hi = Math.max(1, Math.ceil(Math.log10(Math.max(...vals))));
    const y = (v) => top + ih - ((Math.log10(Math.max(v, 10 ** lo)) - lo) / (hi - lo)) * ih;
    const pal = ["var(--ink)", "#b0853f", "#5f8496", "#a8a59b", "#96606e", "#74895a", "#6a6a94", "#c9a58a"];   // 시료 구분용. 첫 시료만 진하게
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="마커별 배수">`;
    for (let e = lo; e <= hi; e++) s += `<line x1="${L}" x2="${W - 8}" y1="${y(10 ** e)}" y2="${y(10 ** e)}" stroke="currentColor" opacity="${e === 0 ? .45 : .12}"/><text x="${L - 6}" y="${y(10 ** e) + 4}" text-anchor="end">${Math.abs(e) <= 3 ? (10 ** e).toLocaleString() : "10^" + e}</text>`;
    let x = L + 14, bi = 0; const gw = samples.length * 18;
    targets.forEach((t) => {
      samples.forEach((smp, i) => {
        const r = rows.find((q) => q.target === t && q.sample === smp); if (!r) return;
        const xx = x + i * 18, y0 = y(1), y1 = y(r.fold);
        const k = bi++;
        s += `<rect class="bar ${y1 > y0 ? "dn" : ""}" style="--i:${k}" x="${xx}" y="${Math.min(y0, y1)}" width="14" height="${Math.max(1, Math.abs(y0 - y1))}" fill="${pal[i % pal.length]}"><title>${esc(smp)} · ${esc(t)}: ×${fx(r.fold)}${Number.isFinite(r.foldSD) ? " ± " + fx(r.foldSD) : ""}</title></rect>`;
        if (Number.isFinite(r.foldSD) && r.foldSD > 0) { const a = y(r.fold + r.foldSD), b = y(Math.max(r.fold - r.foldSD, 10 ** lo)); s += `<line class="err" style="--i:${k}" x1="${xx + 7}" x2="${xx + 7}" y1="${a}" y2="${b}" stroke="currentColor" opacity=".7"/>`; }
      });
      s += `<text x="${x + gw / 2 - 2}" y="${H - B + 16}" text-anchor="middle">${esc(t)}</text>`;
      x += gw + 26;
    });
    s += `<text x="12" y="${top + ih / 2}" transform="rotate(-90 12 ${top + ih / 2})" text-anchor="middle">기준 시료 대비 배수 (로그)</text></svg>`;
    const legend = samples.map((smp, i) => `<span class="small" style="margin-right:12px"><span style="display:inline-block;width:10px;height:10px;background:${pal[i % pal.length]};"></span> ${esc(smp)}</span>`).join("");
    const sig = JSON.stringify(rows.map((r) => [r.sample, r.target, +r.fold.toPrecision(4)])), fresh = !seen.has(sig); seen.add(sig);   // 같은 값의 차트는 다시 움직이지 않음
    return `<div class="chart ${fresh ? "anim" : ""}" style="color:var(--muted)">${s}</div><div>${legend}</div>`;
  }

  // ---------- 판 하나 카드 ----------
  function plateCard(p, k) {
    if (p.error) return `<div class="card"><ul class="flags"><li class="error">${esc(p.error)}</li></ul></div>`;
    const r = p.result, pl = p.plate, cnt = { error: 0, warn: 0, info: 0 };
    r.flags.forEach((f) => cnt[f.level] = (cnt[f.level] || 0) + 1);
    const targets = [...new Set(pl.wells.map((w) => w.target))], samples = r.samples || [];
    const opts = (arr, cur) => arr.map((v) => `<option ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
    const top = r.flags.filter((f) => f.level !== "info"), info = r.flags.filter((f) => f.level === "info");
    const li = (f) => `<li class="${f.level}"><b>${LV[f.level]}</b> ${f.sample !== "-" ? esc(f.sample) + " · " : ""}${f.target !== "-" ? esc(f.target) + " — " : ""}${esc(f.text)}</li>`;
    const tg = [...new Set(r.fold.map((f) => f.target))];
    const table = r.fold.some((f) => Number.isFinite(f.fold)) ? `<div class="scroll"><table><tr><th>시료</th>${tg.map((t) => `<th>${esc(t)}</th>`).join("")}</tr>` +
      samples.map((s) => `<tr><td>${esc(s)}${s === r.calibrator ? ' <span class="muted small">(기준)</span>' : ""}</td>` + tg.map((t) => { const f = r.fold.find((q) => q.sample === s && q.target === t);
        return `<td class="num" title="${f ? `Ct ${fx(f.ctMean)} / ${esc(p.opt.ref)} ${fx(f.refCt)} / ΔCt ${fx(f.dct)} / 반복 ${f.nRep}` : ""}">${f && Number.isFinite(f.fold) ? "×" + fx(f.fold) + (Number.isFinite(f.foldSD) ? `<span class="muted small"> ±${fx(f.foldSD)}</span>` : "") : f ? '<span class="muted">미검출</span>' : ""}</td>`; }).join("") + "</tr>").join("") + "</table></div>" : "";
    return `<div class="card">
      <div class="row"><h3 style="margin:0">${esc(pl.file)}</h3><span class="muted small">well ${pl.wells.length} · 시료 ${samples.length} · 유전자 ${targets.length}</span><span style="flex:1"></span>
        <button class="noprint" data-rm="${k}">빼기</button></div>
      <div class="row small noprint" style="margin:8px 0"><label>기준 유전자 <select data-ref="${k}">${opts(targets, p.opt.ref)}</select></label>
        <label>기준 시료 <select data-cal="${k}">${opts(samples, r.calibrator)}</select></label></div>
      <div class="small"><span class="stat"><b style="color:var(--bad)">${cnt.error || 0}</b>오류</span><span class="stat"><b style="color:var(--warn)">${cnt.warn || 0}</b>경고</span><span class="stat"><b style="color:var(--info)">${cnt.info || 0}</b>안내</span>
        ${r.instRef ? `<span class="muted">장비 분석 기준 유전자: ${esc(r.instRef)}</span>` : ""}</div>
      <ul class="flags">${top.map(li).join("")}</ul>
      ${info.length ? `<details><summary>안내 ${info.length}건 보기</summary><ul class="flags">${info.map(li).join("")}</ul></details>` : ""}
      ${table ? `<h3 style="margin-top:14px">기준 시료 대비 배수 (평균 ± SD)</h3>${table}${chart(r)}` : ""}
    </div>`;
  }

  // ---------- 판정 근거 (사전) · 비슷한 조건의 논문 (검색) ----------
  const cite = (k) => { const r = V.REFS[k]; return `<a href="https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/" target="_blank" rel="noopener" title="${esc(r.t)}">${esc(r.a)} ${r.y}, ${esc(r.j)}</a>`; };
  const cites = (ks) => (ks.length ? ` <span class="refs">${ks.map(cite).join(" · ")}</span>` : "");
  const offMarkers = (j) => j.alarms.map((a) => a.text.split(" ")[0]);
  function litBlock(key) {
    const L = state.lit.get(key); if (!L) return "";
    if (L.loading) return `<p class="muted small" role="status">찾는 중…</p>`;
    if (L.error) return `<p class="small" role="status">논문 검색에 연결하지 못했습니다 (${esc(L.error)}). 잠시 뒤 다시 눌러 주세요.</p>`;
    const grp = (title, q, items) => `<h4>${title}</h4>${items.length ? `<ol class="lit">${items.map((x) => `<li><a href="https://pubmed.ncbi.nlm.nih.gov/${esc(x.pmid)}/" target="_blank" rel="noopener">${esc(x.title)}</a><div class="muted">${[x.authors && x.authors.split(",").slice(0, 3).join(",") + (x.authors.split(",").length > 3 ? " 외" : ""), `${x.journal} ${x.year}`.trim(), x.cited == null ? "" : `인용 ${x.cited}회`].filter(Boolean).map(esc).join(" · ")}</div></li>`).join("")}</ol>` : `<p class="muted small">찾은 논문이 없습니다.</p>`}<p class="muted q">검색식: ${esc(q)}</p>`;
    return L.groups.map((g) => grp(g.title, g.q, g.items)).join("") + `<p class="muted small">PubMed의 관련도 순 결과입니다. 이 시료의 판정을 뒷받침한다는 뜻이 아니라 같은 마커와 배엽을 다룬 논문 목록입니다.</p>`;
  }
  function evidence(j) {
    const key = j.sample + "|" + j.lineage, R = V.RULES;
    const rules = [R.panel, ...(j.notes.some((n) => n.includes("Mesendoderm")) || j.lineage === "endoderm" ? [R.mesendo] : []), R.ddct, R.ref, R.cutoff];
    const ms = [...j.markers.map(([t]) => t), ...offMarkers(j)].filter((t, i, a) => V.MARKERS[t] && a.indexOf(t) === i);
    return `<details class="evid" data-ev="${esc(key)}"${state.open.has(key) ? " open" : ""}><summary>근거</summary>
      <h4>적용한 규칙</h4><ul>${rules.map((r) => `<li>${esc(r.text)}${cites(r.refs)}</li>`).join("")}</ul>
      <h4>마커</h4><ul>${ms.map((t) => `<li><b>${esc(t)}</b> ${esc(V.MARKERS[t].role)}${cites(V.MARKERS[t].refs)}</li>`).join("")}</ul>
      <p class="noprint"><button type="button" data-lit="${esc(key)}">비슷한 조건의 논문 찾기</button> <span class="muted small">누르면 마커 이름과 배엽 이름만 공개 논문 데이터베이스(PubMed)로 보냅니다. 파일, 시료 이름, 숫자는 보내지 않습니다.</span></p>
      <div class="litout">${litBlock(key)}</div>
      ${INTERPRET_URL ? `<p class="noprint"><button type="button" data-ai="${esc(key)}">AI 해석 받기</button> <span class="muted small">누르면 배엽 이름, 판정, 마커 이름과 배수를 해석 서버로 보냅니다. 파일과 시료 이름은 보내지 않습니다. 하루 전체 10회까지 무료입니다.</span></p>` : ""}
      <div class="aiout">${aiBlock(key)}</div></details>`;
  }
  async function findLit(key) {
    const ok = state.plates.filter((p) => p.result), j = E.judgeLineage(E.merge(ok.map((p) => p.result))).find((x) => x.sample + "|" + x.lineage === key); if (!j) return;
    const own = j.markers.filter(([, f]) => f >= 2).map(([t]) => t), q1 = V.buildQuery(own.length ? own : j.markers.map(([t]) => t), j.lineage), q2 = V.buildQuery(offMarkers(j), j.lineage);
    state.lit.set(key, { loading: true }); render();
    try {
      const groups = [];
      if (q1) groups.push({ title: "해당 배엽 마커를 다룬 논문", q: q1, items: await V.search(q1, 5) });
      if (q1 && q2) await new Promise((r) => setTimeout(r, 500));
      if (q2) groups.push({ title: "함께 오른 다른 배엽 마커를 다룬 논문", q: q2, items: await V.search(q2, 5) });
      state.lit.set(key, { groups });
    } catch (e) { state.lit.set(key, { error: e.message || "오류" }); }
    render();
  }

  // ---------- AI 해석 (서버가 PubMed 초록을 찾아 Claude에게 주고 받은 글) ----------
  const AI_ERR = { quota_day: "오늘 무료 횟수(전체 10회)를 다 썼습니다. 내일 다시 눌러 주세요.", quota_ip: "오늘 이 네트워크에서 쓸 수 있는 횟수(3회)를 다 썼습니다.", no_evidence: "근거로 쓸 논문 초록을 찾지 못해 해석을 만들지 않았습니다.", input: "보낼 수 있는 마커가 없습니다.", upstream: "해석 서버가 응답하지 못했습니다. 잠시 뒤 다시 눌러 주세요." };
  function aiBlock(key) {
    const A = state.ai.get(key); if (!A) return "";
    if (A.loading) return `<p class="muted small" role="status">해석을 쓰는 중… (10~20초)</p>`;
    if (A.error) return `<p class="small" role="status">${esc(AI_ERR[A.error] || AI_ERR.upstream)}</p>`;
    const body = esc(A.text).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\[PMID:(\d+)\]/g, '<a class="refs" href="https://pubmed.ncbi.nlm.nih.gov/$1/" target="_blank" rel="noopener">[PMID:$1]</a>').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
    return `<h4>AI 해석</h4><div class="aitext">${body}</div>
      <h4>인용한 논문 ${A.refs.length}편${A.read ? ` (검색된 초록 ${A.read}편 중)` : ""}</h4><ol class="lit">${A.refs.map((r) => `<li><a href="https://pubmed.ncbi.nlm.nih.gov/${esc(r.pmid)}/" target="_blank" rel="noopener">${esc(r.title)}</a><div class="muted">${esc(`${r.journal} ${r.year}`.trim())}</div></li>`).join("")}</ol>
      <p class="muted small">AI가 위 초록만 보고 쓴 글입니다. 틀릴 수 있으니 인용된 논문을 직접 확인하세요. 최종 판단은 연구자가 합니다.${Number.isFinite(A.left) ? ` 오늘 남은 무료 횟수 ${A.left}회.` : ""}</p>`;
  }
  async function askAI(key) {
    const ok = state.plates.filter((p) => p.result), merged = E.merge(ok.map((p) => p.result)), j = E.judgeLineage(merged).find((x) => x.sample + "|" + x.lineage === key); if (!j) return;
    const markers = merged.filter((r) => r.sample === j.sample && E.lineageOf(r.target) && Number.isFinite(r.fold) && r.fold > 0).map((r) => [r.target, +r.fold.toPrecision(4)]).slice(0, 20);
    if (!markers.length) { state.ai.set(key, { error: "input" }); return render(); }
    state.ai.set(key, { loading: true }); render();
    try {
      const r = await fetch(INTERPRET_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lineage: j.lineage, verdict: j.verdict, markers }), referrerPolicy: "no-referrer", credentials: "omit" });
      const d = await r.json();
      state.ai.set(key, d.text ? { text: String(d.text), refs: Array.isArray(d.refs) ? d.refs : [], read: +d.read || 0, left: +d.left } : { error: d.error || "upstream" });
    } catch (e) { state.ai.set(key, { error: "upstream" }); }
    render();
  }

  // ---------- 3배엽 판정 (여러 판 합침) ----------
  function lineageCard() {
    const ok = state.plates.filter((p) => p.result);
    const merged = E.merge(ok.map((p) => p.result)), J = E.judgeLineage(merged);
    if (!J.length) return "";
    const cls = { pass: "b-pass", border: "b-border", fail: "b-fail", none: "b-none" };
    const rows = J.map((j) => `<tr><td><b>${esc(j.sample)}</b><div class="muted small">${j.lineage}</div></td>
      <td><span class="badge ${cls[j.verdict]}">${E.VERDICT[j.verdict]}</span></td>
      <td class="small">${j.markers.map(([t, f]) => `${esc(t)} ×${fx(f)}`).join(", ") || "-"}</td>
      <td><ul class="flags">${j.alarms.map((a) => `<li class="${a.level}">${esc(a.text)}</li>`).join("")}${j.notes.map((n) => `<li class="info">${esc(n)}</li>`).join("")}</ul></td></tr>
      ${V ? `<tr class="evrow"><td colspan="4">${evidence(j)}</td></tr>` : ""}`).join("");
    return `<h2>3배엽 분화 판정</h2><div class="card"><p class="small muted" style="margin-top:0">파일 ${ok.length}개를 시료 이름으로 합쳤습니다. 배수는 판마다 그 판의 기준 시료로 계산했습니다.</p>
      <div class="scroll"><table><tr><th>시료</th><th>판정</th><th>해당 배엽 마커 (배수)</th><th>다른 배엽 경보 · 알림</th></tr>${rows}</table></div></div>`;
  }

  function summary() {
    const ok = state.plates.filter((p) => p.result), c = { error: 0, warn: 0, info: 0 };
    ok.forEach((p) => p.result.flags.forEach((f) => c[f.level]++));
    const err = state.plates.filter((p) => p.error).length;
    return `<div class="card"><span class="stat"><b>${state.plates.length}</b>파일</span><span class="stat"><b style="color:var(--bad)">${c.error + err}</b>오류</span><span class="stat"><b style="color:var(--warn)">${c.warn}</b>경고</span><span class="stat"><b style="color:var(--info)">${c.info}</b>안내</span></div>`;
  }

  function render() {
    const any = state.plates.length > 0;
    ["#dlCsv", "#dlHtml", "#print"].forEach((s) => ($(s).disabled = !any));
    $("#clear").disabled = !state.plates.length;
    $("#out").innerHTML = any ? `<h2>요약</h2>${summary()}${lineageCard()}<h2>파일별 품질 점검 · 배수</h2>${state.plates.map(plateCard).join("")}` : "";
  }

  // ---------- 내려받기 ----------
  function csv() {
    const L = [["file", "sample", "target", "ref_gene", "calibrator", "ct_mean", "ref_ct", "dCt", "ddCt", "fold_mean", "fold_sd", "fold_se", "n_rep", "status"]];
    state.plates.filter((p) => p.result).forEach((p) => p.result.fold.forEach((f) => L.push([p.plate.file, f.sample, f.target, p.opt.ref, p.result.calibrator, f.ctMean, f.refCt, f.dct, f.ddct, f.fold, f.foldSD, f.foldSE, f.nRep, f.status]
      .map((v) => (typeof v === "number" ? (Number.isFinite(v) ? +v.toFixed(5) : "") : `"${String(v).replace(/"/g, '""')}"`)))));
    return "﻿" + L.map((r) => r.join(",")).join("\n");
  }
  function save(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  function report() {
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n"), when = new Date().toLocaleString("ko-KR");
    const rules = `<div class="card small"><h3>판정 규칙</h3>${$("#rules").innerHTML}</div>`;
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>qPCR 점검 리포트</title><style>${css}</style></head><body><main>
      <h1>qPCR 점검 리포트</h1><p class="lead">만든 시각 ${esc(when)} · 도구 v${APP_VERSION} · 파일 ${state.plates.map((p) => esc(p.plate ? p.plate.file : p.error)).join(", ")}</p>
      ${$("#out").innerHTML.replace(/<select[\s\S]*?<\/select>/g, "").replace(/<button[\s\S]*?<\/button>/g, "")}${rules}</main></body></html>`;
  }

  // ---------- 이벤트 ----------
  const drop = $("#drop");
  $("#file").addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => addFiles([...e.dataTransfer.files]));
  $("#demo").onclick = () => { state.plates = []; (window.QDEMO || []).forEach((d) => addPlate(E.parseRows(d.rows, d.name))); render(); };
  $("#clear").onclick = () => { state.plates = []; state.open.clear(); state.lit.clear(); state.ai.clear(); render(); };
  $("#dlCsv").onclick = () => save("qpcr_fold.csv", csv(), "text/csv");
  $("#dlHtml").onclick = () => save(`qpcr_report_${(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); })()}.html`, report(), "text/html");
  // ---------- 의견 보내기 (판정 개수·숫자와 적은 글만. 파일·시료 이름은 넣지 않는다) ----------
  const FEEDBACK = { formUrl: "https://docs.google.com/forms/d/e/1FAIpQLSdimr_lyEyhXcFbP64QeKR0RFrb_3e5p4uhtYNCxvBsF4a3rw/viewform", entries: { summary: "entry.1893405636", comment: "entry.1725748936" } };
  function feedbackText() {
    const ok = state.plates.filter((p) => p.result), c = { error: 0, warn: 0, info: 0 };
    ok.forEach((p) => p.result.flags.forEach((f) => c[f.level]++));
    const lines = [`tool: qpcr-assist web ${APP_VERSION}`, `files: ${state.plates.length} (unreadable ${state.plates.filter((p) => p.error).length}) | flags: error ${c.error} warn ${c.warn} info ${c.info}`];
    if (ok.length) { const J = E.judgeLineage(E.merge(ok.map((p) => p.result)));
      if (J.length) lines.push("lineage: " + J.map((j) => `${j.lineage} ${j.verdict} [${j.markers.map(([t, f]) => `${t} x${fx(f)}`).join(", ")}]${j.alarms.length ? " alarms " + j.alarms.length : ""}`).join("; ")); }
    lines.push(`comment: ${$("#fbCom").value.trim()}`);
    return lines.join("\n").slice(0, 1800);
  }
  const fbSync = () => { $("#fbPreview").textContent = feedbackText(); $("#fbSend").disabled = !$("#fbOk").checked; };
  $("#fbCom").oninput = fbSync; $("#fbOk").onchange = fbSync; $("#fbDet").ontoggle = fbSync;
  $("#fbDlg").addEventListener("pointerdown", fbSync, true);
  // 도움말·의견 보내기 대화창
  const openDlg = (id) => { const d = document.querySelector(id); if (d.showModal) d.showModal(); else d.setAttribute("open", ""); };
  document.querySelectorAll("dialog.sheet").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close ? d.close() : d.removeAttribute("open"); }));
  $("#helpBtn").onclick = () => openDlg("#helpDlg");
  $("#fbBtn").onclick = () => { fbSync(); openDlg("#fbDlg"); };
  $("#fbSend").onclick = () => {
    if (!$("#fbOk").checked) return;
    const p = new URLSearchParams({ usp: "pp_url" }); p.set(FEEDBACK.entries.summary, feedbackText());
    if ($("#fbCom").value.trim()) p.set(FEEDBACK.entries.comment, $("#fbCom").value.trim());
    window.open(FEEDBACK.formUrl + "?" + p.toString(), "_blank", "noopener");
  };
  $("#print").onclick = () => { document.querySelectorAll("details").forEach((d) => (d.open = true)); $("#printRules").innerHTML = "<b>판정 규칙</b>" + $("#rules").innerHTML; window.print(); };
  $("#out").addEventListener("click", (e) => { const k = e.target.dataset.rm; if (k !== undefined) { state.plates.splice(+k, 1); render(); } if (e.target.dataset.lit !== undefined) findLit(e.target.dataset.lit); if (e.target.dataset.ai !== undefined) askAI(e.target.dataset.ai); });
  $("#out").addEventListener("toggle", (e) => { const k = e.target.dataset && e.target.dataset.ev; if (k === undefined) return; if (e.target.open) state.open.add(k); else state.open.delete(k); }, true);
  $("#out").addEventListener("change", (e) => {
    const t = e.target, k = t.dataset.ref ?? t.dataset.cal; if (k === undefined) return;
    const p = state.plates[+k]; if (t.dataset.ref !== undefined) p.opt.ref = t.value; else p.opt.calibrator = t.value;
    p.result = E.analyzePlate(p.plate, p.opt); p.opt.calibrator = p.result.calibrator; render();
  });
})();
