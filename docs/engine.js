// engine.js — qPCR 결과 파일 읽기 · ΔΔCt · 품질 점검 · 3배엽 판정 (브라우저와 node 공용, 파일은 어디에도 보내지 않음)
// 실험실 규칙(2026-12-10~11 확정):
//  - 기준 유전자는 매뉴얼대로 GAPDH. 장비 분석이 다른 유전자를 기준으로 잡았으면 설정 오류로 알림.
//  - 반복(n=3) 간 Ct 차이 ≤ 1.0 정상, 1.0~1.5 주의(평균 사용), > 1.5 신뢰 낮음. 1개만 Undetermined면 나머지 평균.
//  - Ct 35~40 발현 가능성 있으나 매우 낮음, 40 이상 검출 안 됨으로 보는 범위.
//  - 배수는 실험실 계산 시트와 같은 방식: 반복별 ΔCt(같은 순서 well끼리) → 기준 시료 ΔCt 평균을 빼 반복별 2^−ΔΔCt → 평균·SD·SE.
(function (root) {
  "use strict";
  const HK = new Set(["GAPDH", "ACTB", "B2M", "HPRT1", "RPLP0", "TBP", "YWHAZ", "18S", "RN18S1", "UBC", "PPIA", "GUSB", "EEF1A1"]);
  const CT_NAMES = ["CT", "Cт", "Ct", "Cq", "CЃ"], DCT_NAMES = ["Delta Ct Mean", "ΔCт Mean", "ΔCt Mean"];
  const NEG = /^(ntc|nc|neg(ative)?|dw|d\.?w\.?|water|h2o|blank)$/i;
  const S = (v) => (v === undefined || v === null ? "" : String(v).trim());
  const num = (v) => { const x = typeof v === "number" ? v : parseFloat(S(v)); return Number.isFinite(x) ? x : NaN; };
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const f1 = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : "-");

  // ---------- 읽기: 시트 배열(행×열) → 표준 표 ----------
  function parseRows(rows, fileName) {
    const hr = rows.slice(0, 80).findIndex((r) => r && r.some((c) => S(c) === "Sample Name"));
    if (hr < 0) throw new Error("'Sample Name' 열을 찾지 못했습니다 (장비 Results 내보내기 파일인지 확인)");
    const head = rows[hr].map(S), col = (names) => head.findIndex((h) => names.includes(h));
    const cS = col(["Sample Name"]), cT = col(["Target Name"]), cCt = col(CT_NAMES), cTask = col(["Task"]), cW = col(["Well", "Well Position"]), cD = col(DCT_NAMES);
    if (cT < 0 || cCt < 0) throw new Error("'Target Name' 또는 Ct 열이 없습니다");
    let wells = [];
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (!r.some((c) => S(c) !== "")) break;                       // 표는 첫 빈 줄에서 끝 (아래는 분석 설정)
      const sample = S(r[cS]), target = S(r[cT]);
      if (!sample || !target) continue;
      const ct = num(r[cCt]);
      wells.push({ well: S(r[cW]), sample, target, task: cTask >= 0 ? S(r[cTask]).toUpperCase() || "UNKNOWN" : "UNKNOWN", ct, undet: !Number.isFinite(ct), instDct: cD >= 0 ? num(r[cD]) : NaN });
    }
    const notes = [];
    const up = (x) => x.toUpperCase();
    if (wells.some((w) => HK.has(up(w.sample))) && !wells.some((w) => HK.has(up(w.target)))) {
      wells = wells.map((w) => ({ ...w, sample: w.target, target: w.sample }));
      notes.push({ level: "warn", text: "Sample Name과 Target Name이 서로 바뀌어 입력된 판으로 보여 바꿔서 계산했습니다." });
    }
    wells.forEach((w) => { if (NEG.test(w.sample)) w.task = "NTC"; if (w.task === "SAMPLE") w.task = "UNKNOWN"; });
    if (wells.length && wells.every((w) => w.undet)) notes.push({ level: "error", text: "모든 well이 Undetermined입니다. 장비에서 분석(Analyze)하기 전에 내보낸 파일일 수 있습니다." });
    return { file: fileName, wells, notes, hasInstDct: wells.some((w) => Number.isFinite(w.instDct)) };
  }

  // ---------- 읽기: 장비 원본 EDS (QuantStudio 3/5 소프트웨어 1.x 형식에서 확인) ----------
  // EDS는 zip 묶음이고 well별 Ct가 apldbio/sds/analysis_result.txt 에 탭 구분으로 들어 있다.
  // get(이름 끝) → 그 파일의 글 또는 null. 검출 안 된 well은 Ct가 사이클 수(예: 40.0)로 적혀 있어 Undetermined로 바꾼다.
  const EDS_HELP = "이 EDS 파일은 읽지 못했습니다. 장비 소프트웨어에서 Results를 Excel(.xls/.xlsx)로 내보내 올려 주세요";
  function parseEds(get, fileName) {
    const txt = get("apldbio/sds/analysis_result.txt");
    if (!txt) throw new Error(EDS_HELP + " (분석 결과가 들어 있지 않거나 다른 형식의 EDS)");
    const L = txt.split(/\r?\n/), hi = L.findIndex((l) => /^Well\t/.test(l));
    if (hi < 0) throw new Error(EDS_HELP);
    const H = L[hi].split("\t"), c = (n) => H.indexOf(n), cS = c("Sample Name"), cT = c("Detector"), cCt = c("Ct"), cTask = c("Task");
    if (cS < 0 || cT < 0 || cCt < 0) throw new Error(EDS_HELP);
    const setup = get("apldbio/sds/plate_setup.xml") || "", cols = +(setup.match(/<Columns>(\d+)<\/Columns>/) || [])[1] || 0;
    const omit = new Set(), task = new Map();
    for (const m of setup.matchAll(/<Well>\s*<Index>(\d+)<\/Index>\s*<IsOmit>true<\/IsOmit>/g)) omit.add(+m[1]);
    for (const fv of setup.split("<FeatureValue>").slice(1)) {
      const ix = (fv.match(/<Index>(\d+)<\/Index>/) || [])[1];
      for (const m of fv.matchAll(/<Task>([^<]*)<\/Task>[\s\S]*?<Name>([^<]*)<\/Name>/g)) task.set(ix + "\u0000" + m[2].trim(), m[1].trim());
    }
    const data = [];
    for (let i = hi + 1; i < L.length; i++) {
      if (!/^\d+\t/.test(L[i])) continue;
      const r = L[i].split("\t"), rn = /^Rn values\t/.test(L[i + 1] || "") ? L[i + 1].split("\t").length - 1 : 0;
      data.push({ ix: +r[0], sample: S(r[cS]), target: S(r[cT]), task: S(r[cTask]), ct: num(r[cCt]), cycles: rn });
    }
    const nCol = cols || (data.some((d) => d.ix > 95) ? 24 : 12);
    const rows = [["Well Position", "Sample Name", "Target Name", "Task", "CT"]];
    let nOmit = 0;
    for (const d of data) {
      if (omit.has(d.ix)) { if (d.sample && d.target) nOmit++; continue; }
      const t = task.get(d.ix + "\u0000" + d.target) || (/^target$/i.test(d.task) ? "UNKNOWN" : d.task);
      const und = !Number.isFinite(d.ct) || (d.cycles > 0 && d.ct >= d.cycles);
      rows.push([String.fromCharCode(65 + Math.floor(d.ix / nCol)) + (d.ix % nCol + 1), d.sample, d.target, t, und ? "Undetermined" : d.ct]);
    }
    if (rows.length < 2) throw new Error(EDS_HELP + " (well 정보가 없음)");
    const plate = parseRows(rows, fileName);
    const ec = (get("apldbio/sds/analysis_protocol.xml") || "").match(/<Name>EndogenousControl<\/Name>\s*<JaxbValueItem[^>]*>\s*<StringValue>([^<]+)</);
    if (ec) plate.instRefName = ec[1].trim();
    if (nOmit) plate.notes.push({ level: "info", text: `장비에서 제외(Omit)한 well ${nOmit}개는 빼고 계산했습니다.` });
    return plate;
  }
  // 파일 하나(ArrayBuffer) → 표준 표. EDS는 zip을 풀고, 엑셀은 Results 시트만 읽는다(증폭 곡선 등 큰 시트는 건너뜀).
  function parseFile(buf, fileName, X) {
    if (/\.eds$/i.test(fileName)) {
      let z; try { z = X.CFB.read(new Uint8Array(buf), { type: "array" }); } catch (e) { throw new Error(EDS_HELP); }
      const dec = new TextDecoder("utf-8");
      return parseEds((name) => { const i = z.FullPaths.findIndex((p) => p.endsWith(name)); return i < 0 || !z.FileIndex[i].content ? null : dec.decode(Uint8Array.from(z.FileIndex[i].content)); }, fileName);
    }
    let wb = X.read(buf, { type: "array", sheets: "Results" });
    if (!wb.Sheets.Results) wb = X.read(buf, { type: "array", sheets: 0 });
    const sh = wb.Sheets.Results ? "Results" : wb.SheetNames.find((n) => wb.Sheets[n]);
    return parseRows(X.utils.sheet_to_json(wb.Sheets[sh], { header: 1, raw: true, defval: null }), fileName);
  }

  // ---------- 반복 처리 ----------
  const R = { agree: 1.0, agreeMax: 1.5, ctLow: 35, ctMax: 40, sdMax: 0.5, ntcGap: 5 };
  function replicate(cts) {
    const v = cts.filter(Number.isFinite), nU = cts.length - v.length, spread = v.length ? Math.max(...v) - Math.min(...v) : NaN;
    if (!v.length) return { mean: NaN, status: "not_detected", note: "검출 안 됨 (모든 반복 Undetermined)", level: "info" };
    if (!nU) return { mean: mean(v), status: "ok", spread };
    if (nU === 1 && v.length >= 2 && spread <= R.agree) return { mean: mean(v), status: "dropped", spread, level: "info", note: `반복 ${cts.length}개 중 1개 Undetermined → 나머지 ${v.length}개 평균 사용` };
    if (nU === 1 && v.length >= 2 && spread <= R.agreeMax) return { mean: mean(v), status: "dropped_wide", spread, level: "info", note: `반복 ${cts.length}개 중 1개 Undetermined → 나머지 ${v.length}개 평균 사용 (차이 ${f1(spread, 2)} cycle, 1.0 초과 — 주의)` };
    return { mean: mean(v), status: "unreliable", spread, level: "warn", note: `반복 ${cts.length}개 중 ${nU}개 Undetermined${v.length >= 2 ? `, 나머지 차이 ${f1(spread, 2)} cycle` : ""} — 신뢰 낮음` };
  }

  // ---------- 판 하나 분석 ----------
  function analyzePlate(plate, opt = {}) {
    const ref = opt.ref || "GAPDH", flags = plate.notes.map((n) => ({ sample: "-", target: "-", ...n }));
    const U = plate.wells.filter((w) => w.task !== "NTC" && !/STANDARD/.test(w.task));
    const key = (w) => w.sample + "\u0000" + w.target, groups = new Map();
    U.forEach((w) => { if (!groups.has(key(w))) groups.set(key(w), []); groups.get(key(w)).push(w); });
    const cells = [];
    for (const ws of groups.values()) {
      const { sample, target } = ws[0], cts = ws.map((w) => w.ct), r = replicate(cts), v = cts.filter(Number.isFinite);
      cells.push({ sample, target, cts, ...r, sd: sd(v), n: cts.length });
      if (r.note) flags.push({ sample, target, level: r.level, text: r.note });
      if (r.status === "ok" && v.length >= 2) {
        if (r.spread > R.agreeMax) flags.push({ sample, target, level: "warn", text: `반복 간 Ct 차이 ${f1(r.spread, 2)} cycle > ${R.agreeMax} — 반복 결과가 크게 다름` });
        else if (r.spread > R.agree) flags.push({ sample, target, level: "info", text: `반복 간 Ct 차이 ${f1(r.spread, 2)} cycle (1.0~${R.agreeMax}, 주의)` });
        else if (sd(v) > R.sdMax) flags.push({ sample, target, level: "info", text: `반복 간 Ct SD ${f1(sd(v), 2)} > ${R.sdMax}` });
      }
      if (r.mean >= R.ctMax) flags.push({ sample, target, level: "warn", text: `평균 Ct ${f1(r.mean)} ≥ ${R.ctMax} — 검출 안 됨으로 보는 범위` });
      else if (r.mean > R.ctLow) flags.push({ sample, target, level: "info", text: `평균 Ct ${f1(r.mean)} — 발현 가능성은 있으나 매우 낮은 수준(${R.ctLow}~${R.ctMax})` });
    }
    // 음성 대조
    const ntc = plate.wells.filter((w) => w.task === "NTC");
    if (!ntc.length) flags.push({ sample: "-", target: "-", level: "info", text: "음성 대조(NC/NTC) 없음 — 오염·primer dimer를 확인할 수 없습니다" });
    const byT = {}; ntc.forEach((w) => { (byT[w.target] = byT[w.target] || []).push(w.ct); });
    for (const [t, a] of Object.entries(byT)) {
      const amp = a.filter(Number.isFinite); if (!amp.length) continue;
      const nc = Math.min(...amp), close = cells.filter((c) => c.target === t && Number.isFinite(c.mean) && nc - c.mean < R.ntcGap);
      if (close.length) flags.push({ sample: "NC/NTC", target: t, level: "warn", text: `NC 증폭 Ct ${f1(nc)} — NC와 ${R.ntcGap} cycle 안쪽인 시료: ${close.map((c) => `${c.sample}(${f1(c.mean)})`).join(", ")}. 이 시료들의 값은 배경 신호와 구분이 어렵습니다 (오염·primer dimer, melt curve 확인)` });
      else flags.push({ sample: "NC/NTC", target: t, level: "info", text: `NC 증폭 Ct ${f1(nc)} — 모든 시료와 ${R.ntcGap} cycle 이상 차이 나 결과 영향은 작음 (primer dimer 가능성)` });
    }
    // 장비 분석 설정 확인: 장비 ΔCt를 재현하는 기준 유전자
    let instRef = null;
    if (plate.hasInstDct) {
      const rawMean = new Map(); for (const [k, ws] of groups) { const v = ws.map((w) => w.ct).filter(Number.isFinite); if (v.length) rawMean.set(k, mean(v)); }
      const inst = new Map(); U.forEach((w) => { if (Number.isFinite(w.instDct) && !inst.has(key(w))) inst.set(key(w), w.instDct); });
      for (const t of [...new Set(U.map((w) => w.target))].sort()) {
        let n = 0, ok = true;
        for (const [k, d] of inst) {
          const [s, tg] = k.split("\u0000"); if (tg === t) continue;
          const a = rawMean.get(k), b = rawMean.get(s + "\u0000" + t); if (a === undefined || b === undefined) continue;
          n++; if (Math.abs(a - b - d) > 1e-3) { ok = false; break; }
        }
        if (ok && n) { instRef = t; break; }
      }
    } else if (plate.instRefName) {                                  // EDS: 장비 분석 설정에 적힌 기준 유전자 (판에 있는 경우만)
      instRef = [...new Set(U.map((w) => w.target))].find((t) => t.toUpperCase() === plate.instRefName.toUpperCase()) || null;
    }
    {
      if (instRef && instRef.toUpperCase() !== ref.toUpperCase()) flags.unshift({ sample: "-", target: instRef, level: "warn", text: `장비 분석의 기준 유전자가 ${instRef}로 설정돼 있습니다 (매뉴얼 기준 ${ref}). 장비 값 대신 ${ref} 기준으로 다시 계산했습니다.` });
    }
    // 배수: 실험실 시트 방식 (반복별 짝)
    const refCells = new Map(cells.filter((c) => c.target === ref).map((c) => [c.sample, c]));
    if (!refCells.size) { flags.unshift({ sample: "-", target: ref, level: "error", text: `기준 유전자 ${ref}가 판에 없습니다` }); return { plate, cells, flags, fold: [], instRef, calibrator: null }; }
    const samples = [...new Set(cells.map((c) => c.sample))];
    const calibrator = opt.calibrator && samples.includes(opt.calibrator) ? opt.calibrator : (samples.find((s) => /IPSC|HIPSC|IPS\b|BASELINE|D0\b/i.test(s)) || samples[0]);
    const pairDct = (c) => { const r = refCells.get(c.sample); if (!r) return []; const o = []; for (let i = 0; i < c.cts.length; i++) if (Number.isFinite(c.cts[i]) && Number.isFinite(r.cts[i])) o.push(c.cts[i] - r.cts[i]); return o; };
    const fold = [];
    cells.filter((c) => c.sample === calibrator && c.target !== ref && (c.status === "unreliable" || c.spread > R.agreeMax)).forEach((c) =>
      flags.unshift({ sample: calibrator, target: c.target, level: "warn", text: "기준 시료의 반복이 불안정합니다 — 이 유전자의 배수는 모든 시료에서 신뢰가 낮습니다" }));
    { const rc = refCells.get(calibrator); if (rc && (rc.status === "unreliable" || rc.spread > R.agreeMax)) flags.unshift({ sample: calibrator, target: ref, level: "warn", text: `기준 시료의 ${ref} 반복이 불안정합니다 — 모든 배수의 신뢰가 낮습니다` }); }
    for (const c of cells) {
      if (c.target === ref) continue;
      const calCell = cells.find((x) => x.sample === calibrator && x.target === c.target);
      const base = calCell ? pairDct(calCell) : [], dcts = pairDct(c);
      let reps = [], dct = NaN, ddct = NaN;
      if (base.length && dcts.length && Number.isFinite(c.mean)) {
        const b = mean(base); reps = dcts.map((d) => 2 ** -(d - b)); dct = mean(dcts); ddct = dct - b;
      }
      const m = reps.length ? mean(reps) : NaN, s = sd(reps);
      fold.push({ sample: c.sample, target: c.target, ctMean: c.mean, refCt: refCells.get(c.sample) ? refCells.get(c.sample).mean : NaN, dct, ddct, fold: m, foldSD: s, foldSE: s / Math.sqrt(reps.length), nRep: reps.length, status: c.status });
    }
    return { plate, cells, flags, fold, instRef, calibrator, samples };
  }

  // ---------- 3배엽 판정 ----------
  const PANEL = { ectoderm: ["PAX6", "NESTIN", "TUBB3", "TUJ1", "SOX1", "OTX2"], mesoderm: ["PDGFRA", "BRACHYURY", "TBXT", "T", "SMA", "ACTA2", "VIMENTIN", "BMP2"], endoderm: ["GATA4", "SOX17", "AFP", "FOXA2", "HNF4A"] };
  const SHARED = new Set(["NESTIN", "VIMENTIN"]), MESENDO = new Set(["BRACHYURY", "TBXT", "T", "BMP2", "MIXL1"]);
  const ON = 10, WEAK = 2, OFF = { default: [10, 50], separated: [2, 10] };
  const KO = { ectoderm: "외배엽 마커", mesoderm: "중배엽 마커", endoderm: "내배엽 마커" };
  const lineageOf = (t) => { t = t.toUpperCase(); for (const k in PANEL) if (PANEL[k].includes(t)) return k; return null; };
  const guessLineage = (s) => { s = s.toUpperCase(); return s.includes("ECTO") ? "ectoderm" : s.includes("MESO") ? "mesoderm" : s.includes("ENDO") ? "endoderm" : null; };
  function judgeLineage(rows) {           // rows: {sample, target, fold} — 여러 판을 합친 값
    const bySample = {}; rows.forEach((r) => { if (Number.isFinite(r.fold)) (bySample[r.sample] = bySample[r.sample] || {})[r.target.toUpperCase()] = r.fold; });
    const out = [];
    for (const [sample, F] of Object.entries(bySample)) {
      const exp = guessLineage(sample); if (!exp) continue;
      const mine = Object.entries(F).filter(([t]) => lineageOf(t) === exp).sort((a, b) => b[1] - a[1]);
      const strong = mine.filter(([, f]) => f >= ON).length, weak = mine.filter(([, f]) => f >= WEAK && f < ON).length;
      const verdict = !mine.length ? "none" : strong >= 2 ? "pass" : strong === 1 || strong + weak >= 2 ? "border" : "fail";
      const notes = [], alarms = [];
      const deOk = exp === "endoderm" && (F.SOX17 || 0) >= ON && (F.FOXA2 || 0) >= ON;
      const meUp = [...MESENDO].filter((t) => (F[t] || 0) >= OFF.default[0]);
      if (deOk && meUp.length) notes.push("Mesendoderm 경유 추정 — SOX17·FOXA2가 충분히 높고 " + meUp.map((t) => `${t} ×${F[t].toFixed(0)}`).join(", ") + " 동반 상승");
      else if (exp === "endoderm" && meUp.length) notes.push(!("SOX17" in F && "FOXA2" in F) ? "BRACHYURY·BMP2 상승을 경유 과정으로 볼지 판단하려면 SOX17·FOXA2가 필요합니다 — 같은 시료의 endoderm 판을 함께 넣어 주세요" : "SOX17·FOXA2가 충분히 높지 않아 BRACHYURY·BMP2 상승을 경보로 봅니다");
      const deMix = (F.SOX17 || 0) >= ON || (F.FOXA2 || 0) >= ON;
      const gata4Alone = exp === "mesoderm" && (F.GATA4 || 0) >= OFF.default[0] && !deMix;
      if (gata4Alone) notes.push(`GATA4 ×${F.GATA4.toFixed(0)} 단독 상승 — SOX17·FOXA2 동반 상승이 없어 타 배엽 경보에서 제외`);
      for (const [t, f] of Object.entries(F)) {
        const lin = lineageOf(t); if (!lin || lin === exp) continue;
        if (SHARED.has(t) || (deOk && MESENDO.has(t)) || (gata4Alone && t === "GATA4")) continue;
        const sep = new Set([exp, lin]).has("ectoderm") && new Set([exp, lin]).has("endoderm");
        const [w, b] = sep ? OFF.separated : OFF.default;
        if (f >= b) alarms.push({ level: "bad", text: `${t} (${KO[lin]}) ×${f.toFixed(0)}` + (sep ? " — 발생 계통이 다른 배엽의 마커가 높음. 오염·시료 뒤바뀜 의심" : " — 높음") });
        else if (f >= w) alarms.push({ level: "warn", text: `${t} (${KO[lin]}) ×${f.toFixed(f < 10 ? 1 : 0)} — 주의` });
      }
      out.push({ sample, lineage: exp, verdict, markers: mine, alarms, notes });
    }
    return out;
  }
  const VERDICT = { pass: "분화 확인", border: "경계 — 추가 확인(ICC 등)", fail: "분화 확인 안 됨", none: "해당 배엽 마커를 재지 않음" };

  // 여러 판 합치기: 시료 이름(대소문자·공백 정리)으로 합쳐 판마다 자기 기준 시료로 낸 배수를 평균
  const normName = (s) => s.toUpperCase().replace(/\s+/g, " ").trim();
  function merge(results) {
    const m = new Map();
    results.forEach((r) => r.fold.forEach((f) => { const k = normName(f.sample) + "\u0000" + f.target.toUpperCase(); if (!m.has(k)) m.set(k, []); m.get(k).push(f); }));
    return [...m.values()].map((a) => ({ sample: normName(a[0].sample), target: a[0].target.toUpperCase(), fold: mean(a.map((x) => x.fold).filter(Number.isFinite)), n: a.length }));
  }

  root.QEngine = { parseRows, parseEds, parseFile, analyzePlate, judgeLineage, merge, VERDICT, PANEL, R, lineageOf, guessLineage, HK };
})(typeof window !== "undefined" ? window : globalThis);
