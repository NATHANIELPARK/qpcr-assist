// evidence.js — 판정 근거 사전(A)과 공개 논문 검색(B)
// A: 문헌은 PubMed에서 서지를 확인한 것만 넣는다. 배수 기준값(2·10·50배)은 문헌 값이 아니라 이 도구의 실무 기준이다.
// B: 사용자가 누를 때만 마커 이름과 배엽 이름을 PubMed(안 되면 Europe PMC)로 보낸다. 파일·시료 이름·숫자는 보내지 않는다.
(function (root) {
  "use strict";
  const REFS = {
    livak: { a: "Livak & Schmittgen", y: 2001, j: "Methods", pmid: "11846609", t: "Analysis of relative gene expression data using real-time quantitative PCR and the 2(-Delta Delta C(T)) Method" },
    miqe: { a: "Bustin 외", y: 2009, j: "Clin Chem", pmid: "19246619", t: "The MIQE guidelines: minimum information for publication of quantitative real-time PCR experiments" },
    vandesompele: { a: "Vandesompele 외", y: 2002, j: "Genome Biol", pmid: "12184808", t: "Accurate normalization of real-time quantitative RT-PCR data by geometric averaging of multiple internal control genes" },
    damour: { a: "D'Amour 외", y: 2005, j: "Nat Biotechnol", pmid: "16258519", t: "Efficient differentiation of human embryonic stem cells to definitive endoderm" },
    chambers: { a: "Chambers 외", y: 2009, j: "Nat Biotechnol", pmid: "19252484", t: "Highly efficient neural conversion of human ES and iPS cells by dual inhibition of SMAD signaling" },
    zhang: { a: "Zhang 외", y: 2010, j: "Cell Stem Cell", pmid: "20621053", t: "Pax6 is a human neuroectoderm cell fate determinant" },
    bock: { a: "Bock 외", y: 2011, j: "Cell", pmid: "21295703", t: "Reference Maps of human ES and iPS cell variation enable high-throughput characterization of pluripotent cell lines" },
    tsankov: { a: "Tsankov 외", y: 2015, j: "Nat Biotechnol", pmid: "26501952", t: "A qPCR ScoreCard quantifies the differentiation potential of human pluripotent stem cells" },
    loh14: { a: "Loh 외", y: 2014, j: "Cell Stem Cell", pmid: "24412311", t: "Efficient endoderm induction from human pluripotent stem cells by logically directing signals controlling lineage bifurcations" },
    loh16: { a: "Loh 외", y: 2016, j: "Cell", pmid: "27419872", t: "Mapping the Pairwise Choices Leading from Pluripotency to Human Bone, Heart, and Other Mesoderm Cell Types" },
    isci: { a: "International Stem Cell Initiative", y: 2018, j: "Nat Commun", pmid: "29765017", t: "Assessment of established techniques to determine developmental and malignant potential of human pluripotent stem cells" },
    tada: { a: "Tada 외", y: 2005, j: "Development", pmid: "16141227", t: "Characterization of mesendoderm: a diverging point of the definitive endoderm and mesoderm in embryonic stem cell differentiation culture" },
  };
  // 마커별 한 줄 설명. refs가 빈 마커는 널리 쓰이는 마커지만 이 사전에 특정 문헌을 붙이지 않은 것이다.
  const MARKERS = {
    PAX6: { role: "사람 신경외배엽의 운명을 정하는 전사인자", refs: ["zhang", "chambers"] },
    SOX1: { role: "초기 신경외배엽 전사인자", refs: [] },
    OTX2: { role: "앞쪽 신경외배엽 전사인자. 분화 전 세포에서도 일부 발현", refs: [] },
    NESTIN: { role: "신경 전구세포의 중간섬유. 다른 계통 전구세포에서도 발현해 경보에서 제외", refs: [] },
    TUBB3: { role: "미성숙 신경세포의 튜불린 (TUJ1)", refs: [] }, TUJ1: { role: "미성숙 신경세포의 튜불린 (TUBB3)", refs: [] },
    BRACHYURY: { role: "원시선·초기 중배엽 전사인자. 내배엽으로 가는 길목(mesendoderm)에서도 잠깐 오름", refs: ["damour", "tada", "loh16"] },
    TBXT: { role: "BRACHYURY의 공식 유전자 이름", refs: ["damour", "tada", "loh16"] }, T: { role: "BRACHYURY의 옛 유전자 이름", refs: ["damour", "tada", "loh16"] },
    PDGFRA: { role: "중배엽 계통의 수용체", refs: [] },
    SMA: { role: "평활근 액틴 (ACTA2)", refs: [] }, ACTA2: { role: "평활근 액틴 (SMA)", refs: [] },
    VIMENTIN: { role: "중간엽 세포의 중간섬유. 여러 계통에서 발현해 경보에서 제외", refs: [] },
    BMP2: { role: "중배엽·mesendoderm 단계에서 오르는 신호 분자", refs: [] },
    SOX17: { role: "완성 내배엽(definitive endoderm) 전사인자", refs: ["damour", "loh14"] },
    FOXA2: { role: "완성 내배엽 전사인자", refs: ["damour", "loh14"] },
    GATA4: { role: "내배엽과 심장 중배엽 양쪽에서 발현하는 전사인자", refs: [] },
    AFP: { role: "내배엽 유래 세포(난황낭·초기 간)가 만드는 단백질", refs: [] },
    HNF4A: { role: "내배엽·간 계통 전사인자", refs: [] },
  };
  const RULES = {
    ddct: { text: "배수는 2^−ΔΔCt 방식으로 계산", refs: ["livak"] },
    ref: { text: "기준 유전자는 실험 조건에서 발현이 변하지 않아야 함", refs: ["vandesompele", "miqe"] },
    qc: { text: "반복 간 차이, 음성 대조, 검출 한계 점검은 MIQE 권고 항목", refs: ["miqe"] },
    panel: { text: "배엽별 마커 묶음의 발현으로 분화 능력을 평가하는 방식", refs: ["bock", "tsankov", "isci"] },
    mesendo: { text: "내배엽은 BRACHYURY가 잠깐 오르는 mesendoderm 단계를 거쳐 만들어짐", refs: ["damour", "tada", "loh14"] },
    cutoff: { text: "배수 기준값(2배·10배·50배)은 문헌 값이 아니라 이 도구가 정한 실무 기준", refs: [] },
  };
  const LIN_EN = { ectoderm: "ectoderm", mesoderm: "mesoderm", endoderm: "endoderm" };

  // B: Europe PMC 검색식. 마커 이름과 배엽 이름만 쓴다.
  const sym = (t) => (t === "BRACHYURY" || t === "T" ? "TBXT[tiab] OR Brachyury[tiab]" : t === "SMA" ? "ACTA2[tiab]" : t === "TUJ1" ? "TUBB3[tiab]" : t === "VIMENTIN" ? "vimentin[tiab]" : t + "[tiab]");
  function buildQuery(markers, lineage) {
    const m = [...new Set(markers.map((t) => String(t).toUpperCase()).filter((t) => /^[A-Z0-9]{1,12}$/.test(t)).map(sym))].slice(0, 4);
    if (!m.length) return null;
    return `(${m.join(" OR ")}) AND ${LIN_EN[lineage] || "differentiation"}[tiab] AND (pluripotent[tiab] OR iPSC[tiab] OR hESC[tiab]) AND differentiation[tiab]`;
  }
  const getJson = async (url) => { const r = await fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // PubMed(NCBI E-utilities)를 먼저 쓰고, 안 되면 Europe PMC로 한 번 더 시도한다.
  async function searchPubMed(query, n) {
    const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/", tool = "&tool=qpcr-assist";
    const ids = ((await getJson(base + "esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=" + n + tool + "&term=" + encodeURIComponent(query))).esearchresult || {}).idlist || [];
    if (!ids.length) return [];
    await wait(400);
    const res = (await getJson(base + "esummary.fcgi?db=pubmed&retmode=json" + tool + "&id=" + ids.join(","))).result || {};
    return ids.map((id) => res[id]).filter((x) => x && x.title).map((x) => ({ pmid: String(x.uid), title: String(x.title), authors: (x.authors || []).map((a) => a.name).join(", "), journal: String(x.source || ""), year: String(x.pubdate || "").slice(0, 4), cited: null, src: "PubMed" }));
  }
  async function searchEpmc(query, n) {
    const d = await getJson("https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=" + n + "&query=" + encodeURIComponent(query + " AND SRC:MED"));
    return ((d.resultList && d.resultList.result) || []).filter((x) => x.pmid && x.title).map((x) => ({ pmid: String(x.pmid), title: String(x.title), authors: String(x.authorString || ""), journal: String(x.journalTitle || ""), year: String(x.pubYear || ""), cited: +x.citedByCount || 0, src: "Europe PMC" }));
  }
  async function search(query, n) { try { return await searchPubMed(query, n || 5); } catch (e) { return searchEpmc(query.replace(/\[tiab\]/g, ""), n || 5); } }
  root.QEvidence = { REFS, MARKERS, RULES, buildQuery, search };
})(typeof window !== "undefined" ? window : globalThis);
