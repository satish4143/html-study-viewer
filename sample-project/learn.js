// 🎓 Learn tab: day-by-day route map + visual lesson player.
// Lessons come from lessons-*.js (window.LESSONS, drawn with learn-kit.js). Topics without a hand-made lesson
// get an automatic summary lesson built from their topic card.
(function () {
  "use strict";
  const root = document.getElementById("tab-learn");
  if (!root || !window.hub || !window.V) return;
  const H = window.hub, V = window.V, { save, today, addDays } = H;
  const el = V.h;
  const TOPICS = window.TOPICS, SCHEDULE = window.SCHEDULE, LEVELS = window.LEVELS, PLAN = window.PLAN, PILLARS = window.PILLARS;
  const byCode = Object.fromEntries(TOPICS.map(t => [t.code, t]));
  const pillarOf = Object.fromEntries(PILLARS.map(p => [p.id, p]));
  const unlocks = {};
  TOPICS.forEach(t => (t.prereq || []).forEach(p => (unlocks[p] = unlocks[p] || []).push(t.code)));
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const lvColor = code => LEVELS[byCode[code].level].color;
  const put = (parent, ...kids) => { kids.flat().forEach(k => { if (k != null && k !== false) parent.append(k); }); return parent; };

  function store() {
    const s = H.state();
    s.learn = s.learn || {};
    const L = s.learn;
    L.done = L.done || {}; L.pos = L.pos || {}; L.quiz = L.quiz || {};
    L.view = L.view || "map";
    L.lessonPage = L.lessonPage || "learn";
    return L;
  }
  const persist = () => { save(); if (H.refresh) H.refresh(); };

  // ── dates & plan ──────────────────────────────────────
  const parse = s => new Date(s + "T00:00:00");
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const weekStart = w => addDays((w - 1) * 7, PLAN.start);
  const lastDay = addDays(PLAN.weeks * 7 - 1, PLAN.start);
  const fmtDay = d => parse(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const clampDate = d => d < PLAN.start ? PLAN.start : d > lastDay ? lastDay : d;
  function where(d) { const n = diffDays(PLAN.start, d); return { w: Math.floor(n / 7) + 1, dow: ((n % 7) + 7) % 7, day: n + 1 }; }

  function topo(codes) {
    const left = codes.slice(), out = [];
    while (left.length) {
      const i = left.findIndex(c => !(byCode[c].prereq || []).some(p => left.includes(p) && p !== c));
      out.push(left.splice(i < 0 ? 0 : i, 1)[0]);
    }
    return out;
  }
  function split(list, n) {
    const out = Array.from({ length: n }, () => []);
    const base = Math.floor(list.length / n), extra = list.length % n;
    let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < base + (i < extra ? 1 : 0); j++) out[i].push(list[k++]);
    return out;
  }
  function hours(w) { return w === 3 ? [1.5, 1.5, 1.5, 1.5, 1, 2, 1] : w <= 8 ? [2, 2, 2, 2, 1, 5, 4] : [1.5, 1.5, 1.5, 1.5, 1, 4.5, 3]; }
  function phase(w) { return w <= 8 ? "A · L0 sprint" : w <= 17 ? "B · L1 main track + L2 side track" : "C · finish L2 + specialize"; }

  const weekCache = {};
  function weekPlan(w) {
    if (weekCache[w]) return weekCache[w];
    const s = SCHEDULE.find(x => x.w === w) || { w, topics: [], build: "" };
    const codes = topo(s.topics);
    let learn;
    const l1 = codes.filter(c => byCode[c].level <= 1), l2 = codes.filter(c => byCode[c].level === 2);
    if (w >= 9 && l1.length && l2.length) learn = split(l1, 3).concat([l2]);
    else learn = split(codes, 4);
    const hr = hours(w);
    const days = DOW.map((name, i) => ({ date: addDays(i, weekStart(w)), dow: i, name, w, h: hr[i], items: [] }));
    learn.forEach((cs, i) => {
      if (cs.length) cs.forEach(c => days[i].items.push({ type: "lesson", code: c }));
      else if (codes.length) days[i].items.push({ type: "deepen" });
      else days[i].items.push({ type: "project", text: s.build });
    });
    if (w >= 9 && l1.length && l2.length) days[3].track = "L2 side track";
    days[4].items.push({ type: "review" }, { type: "gym" });
    days[5].items.push({ type: "build", text: s.build });
    days[6].items.push({ type: "writeup", text: s.build }, { type: "think" });
    if (s.checkpoint) days[6].items.push({ type: "checkpoint", text: s.checkpoint });
    days[6].items.push({ type: "plan" });
    weekCache[w] = { s, days };
    return weekCache[w];
  }
  const dayPlan = d => weekPlan(where(d).w).days[where(d).dow];

  // Route order of every lesson + the day it is planned for.
  const ROUTE = [], PLANNED = {};
  for (let w = 1; w <= PLAN.weeks; w++) weekPlan(w).days.forEach(d => d.items.forEach(it => {
    if (it.type === "lesson" && !PLANNED[it.code]) { ROUTE.push(it.code); PLANNED[it.code] = d.date; }
  }));

  // Curated "where is this explained?" pointers (learn-refs.js). Each one was chosen by reading the step:
  // it is attached only where a step relies on a detail it does not explain, with a short reason.
  const REFS = window.LEARN_REFS || {};
  const kindOf = (code, to) => to === code ? "here" : ROUTE.indexOf(to) > ROUTE.indexOf(code) ? "later" : "earlier";
  const PREFIX = { here: "This lesson: ", earlier: "Earlier: ", later: "Later: " };
  function refButton(code, ref) {
    const kind = ref.kind || kindOf(code, ref.to);
    const target = byCode[ref.to];
    const name = kind === "here" ? (ref.label || "frame " + ((ref.frame || 0) + 1)) : ref.to + (ref.why ? " · " + ref.why : ": " + target.title);
    const tip = kind === "here" ? "Jump to another frame of this lesson" :
      ref.to + " " + target.title + (kind === "later" ? " — covered in depth later" : " — taught earlier, revise it");
    return el("button", { class: "ln-ref " + kind, type: "button", title: tip,
      onclick: () => openLesson(ref.to, ref.frame == null ? 0 : ref.frame) }, PREFIX[kind] + name);
  }
  function refList(code, refs) {
    refs = (refs || []).filter(r => byCode[r.to]);
    return refs.length ? el("div", { class: "ln-refs" }, refs.map(r => refButton(code, r))) : null;
  }
  // Pointers for frame f, step s. Summary lessons replay the system flow in frame 0, so they reuse flow pointers.
  function frameRefs(code, les, f, s) {
    const R = REFS[code] || {};
    if (les.auto) return f === 0 ? (R.flow || {})[s] || [] : [];
    return ((R.frames || {})[f] || []).filter(r => r.s == null || r.s === s);
  }
  function attachFrameRefs(stage, code, les, f, s) {
    const refs = frameRefs(code, les, f, s), loose = [];
    const nodes = [...stage.querySelectorAll(".lk-node")];
    refs.forEach(r => {
      const node = r.box && nodes.find(n => (n.querySelector("b") || {}).textContent === r.box);
      if (!node) { loose.push(r); return; }
      let row = node.querySelector(".ln-refs");
      if (!row) { row = el("div", { class: "ln-refs" }); node.append(row); node.classList.add("has-ref"); }
      row.append(refButton(code, r));
    });
    const row = refList(code, loose);
    if (row) stage.append(row);
  }
  // "Where to learn each part": this lesson's frames + every curated pointer in the lesson, earlier first.
  function whereToLearn(code, les) {
    const R = REFS[code] || {}, seen = new Set(), picked = [];
    const add = r => { if (!byCode[r.to] || r.to === code || seen.has(r.to)) return; seen.add(r.to); picked.push(r); };
    Object.keys(R.frames || {}).sort((a, b) => a - b).forEach(f => R.frames[f].forEach(add));
    ["model", "flow"].forEach(k => Object.keys(R[k] || {}).sort((a, b) => a - b).forEach(i => R[k][i].forEach(add)));
    picked.sort((a, b) => ROUTE.indexOf(a.to) - ROUTE.indexOf(b.to));
    const frames = les.frames.map((fr, i) => ({ to: code, frame: i, kind: "here", label: "frame " + (i + 1) + " · " + fr.t }));
    return el("section", { class: "ln-deeper", "aria-label": "Where these concepts are explained" },
      el("h3", null, "Where to learn each part"),
      el("div", { class: "ln-meta" }, picked.length
        ? "Each link was picked for a step that uses a detail without explaining it. Earlier = revise it · Later = explained in depth further on. The same links appear on the step itself."
        : "This lesson is self-contained: every step explains what it uses. Jump to a frame:"),
      refList(code, frames.concat(picked)));
  }

  // ── lessons ───────────────────────────────────────────
  function autoLesson(t) {
    const txt = (box, s) => box.append(el("p", { class: "lk-p" }, s));
    const flow = window.SYSFLOW[t.code], scene = flow && window.SYSFLOW_SCENES[flow.scene];
    const frames = [
      { t: "The big idea, step by step", say: t.hook, steps: flow ? flow.steps.length : 1, v: (box, s) => {
        if (!flow || !scene) { txt(box, t.model); return; }
        const st = flow.steps[s];
        ["c", "d", "m"].forEach(kind => (st[kind] || []).forEach(move => {
          const colon = move.indexOf(":"), ids = (colon < 0 ? move : move.slice(0, colon)).split(">").map(id => id.trim());
          const label = colon < 0 ? "" : move.slice(colon + 1).trim();
          box.append(el("div", { class: "ln-meta" }, (kind === "c" ? "Control" : kind === "d" ? "Data" : "Memory") + (label ? ": " + label : "")));
          V.flow(box, (ids[0] === ids[1] ? [ids[0]] : ids).map(id => ({ l: scene.nodes[id][4], s: (st.n || {})[id] || scene.nodes[id][5], c: scene.nodes[id][6] })));
        }));
        if (!(st.c || []).length && !(st.d || []).length && !(st.m || []).length) {
          V.flow(box, Object.keys(st.n || {}).map(id => ({ l: scene.nodes[id][4], s: st.n[id], c: scene.nodes[id][6] })));
        }
        box.append(el("div", { class: "ln-meta" }, st.q));
        V.callout(box, "<b>Step " + (s + 1) + "/" + flow.steps.length + ": " + st.h + ".</b> " + st.s);
        const values = {};
        flow.steps.slice(0, s + 1).forEach(step => Object.entries(step.v || {}).forEach(([key, value]) => {
          if (value === "") delete values[key]; else values[key] = value;
        }));
        if (Object.keys(values).length) V.kv(box, Object.entries(values));
      } }
    ];
    if (t.diagram) frames.push({ t: "Picture", say: "Read the picture left to right, then redraw it from memory.", v: box => box.append(el("pre", { class: "lk-code" }, t.diagram)) });
    frames.push({ t: "Formula & worked numbers", say: "Re-derive the formula, then check it against the example.", v: box => {
      const tb = el("table", { class: "lk-kv" }, el("tr", null, el("td", null, "Formula"), el("td", null, t.formula || "–")), el("tr", null, el("td", null, "Example"), el("td", null, t.example || "–")));
      box.append(tb);
    } });
    if (t.pitfall) frames.push({ t: "The classic mistake", say: "Interviewers love this one.", v: box => box.append(el("div", { class: "lk-call warn" }, t.pitfall)) });
    return { auto: true, min: 20, goals: [t.hook], frames, quiz: [{ q: t.q, self: t.a }],
      build: { task: t.prove, steps: [], check: "Explain it out loud in under 2 minutes without notes." }, misc: [] };
  }
  const lessonOf = code => window.LESSONS[code] || autoLesson(byCode[code]);
  const hasRich = code => !!window.LESSONS[code];

  // ── CSS ───────────────────────────────────────────────
  const css = `
  .ln-sub{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;align-items:center}
  .ln-sub button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  .ln-current{margin-left:auto;color:var(--muted);font-size:13px;font-weight:600}
  .ln-pages{display:flex;gap:6px;margin:8px 0 14px;padding:4px;background:var(--panel2);border-radius:10px}
  .ln-pages button{flex:1;min-height:44px}
  .ln-pages button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  .ln-disclosure{background:var(--panel);border:1px solid var(--border);border-radius:10px;margin:10px 0}
  .ln-disclosure>summary{cursor:pointer;min-height:44px;padding:11px 14px;font-weight:600}
  .ln-disclosure-body{padding:0 14px 14px}
  .ln-overview .ln-goals{margin-bottom:0}
  .ln-more-actions{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
  body.focus-mode .hubbar h1,body.focus-mode #menuToggle{display:none}
  body.focus-mode .hubbar{justify-content:flex-end}
  body.focus-mode #hubPanel{display:none!important}
  body.focus-mode #tab-learn>:not(.ln-head):not(.ln-player){display:none!important}
  .ln-how{border-left:4px solid var(--accent);background:var(--panel2);padding:8px 14px;border-radius:6px;margin-bottom:14px;font-size:14px}
  .ln-top{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:14px;margin-bottom:16px}
  @media (max-width:900px){.ln-top{grid-template-columns:1fr}}
  .ln-panel{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px}
  .ln-panel h3{margin:0 0 4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .ln-meta{font-size:13px;color:var(--muted)}
  .ln-nav{display:flex;gap:6px;margin:8px 0 10px;flex-wrap:wrap}
  .ln-item{display:flex;align-items:center;gap:10px;border:1px solid var(--border);border-left:5px solid var(--lc,var(--accent));border-radius:10px;padding:9px 12px;margin:6px 0;background:var(--panel2)}
  .ln-item .ic{font-size:20px;width:26px;text-align:center}
  .ln-item .tx{flex:1;min-width:0}.ln-item .tx b{display:block}.ln-item .tx small{color:var(--muted)}
  .ln-item.done{opacity:.7}.ln-item.done .tx b::after{content:" ✓";color:var(--ok)}
  .ln-next{border:2px solid var(--accent);border-radius:12px;padding:12px;margin:6px 0 10px;background:color-mix(in srgb,var(--accent) 8%,transparent)}
  .ln-next .big{font-size:20px;font-weight:700;margin:2px 0}
  .ln-chain{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:6px 0}
  .ln-chip{border:2px solid var(--lc);border-radius:999px;padding:2px 10px;font-size:12.5px;background:color-mix(in srgb,var(--lc) 14%,transparent);cursor:pointer;color:var(--text)}
  .ln-chip.done{opacity:.5;text-decoration:line-through}
  .ln-refs{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-top:6px;color:var(--text);font-size:11.5px}
  .ln-ref{font-size:11.5px;line-height:1.3;padding:3px 6px;border:1px solid var(--accent);border-radius:5px;background:var(--panel2);color:var(--text);cursor:pointer;text-align:left}
  .ln-ref.here{border-color:#2dd4bf}.ln-ref.earlier{border-color:#94a3b8;border-style:dashed}.ln-ref.later{border-color:#e2b93b}
  .ln-inside{margin-top:8px}
  .ln-think-first{background:var(--panel2);border-left:4px solid var(--accent);border-radius:8px;padding:10px 12px;margin:10px 0;font-size:14px}
  .ln-think-first b{display:block;margin-bottom:4px}
  .ln-deeper{background:var(--panel2);border:1px solid var(--accent);border-radius:10px;padding:10px 12px;margin:10px 0}
  .ln-deeper h3{margin:0 0 4px;font-size:15px}
  .lk-node.has-ref.dim,.lk-node.has-ref.done{opacity:1}
  .lk-node.has-ref.dim>b,.lk-node.has-ref.dim>small{opacity:.45}
  .ln-chain .ar{color:var(--muted)}
  .ln-prog{display:grid;grid-template-columns:auto 1fr auto;gap:4px 10px;align-items:center;font-size:13px;margin-top:8px}
  .ln-prog .tr{height:10px;border-radius:6px;background:var(--panel2);overflow:hidden}.ln-prog .tr span{display:block;height:100%}
  .ln-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin:6px 0 10px}
  .ln-legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:4px;vertical-align:-2px}
  .ln-route{display:grid;grid-template-columns:92px repeat(7,minmax(0,1fr));gap:3px;font-size:11.5px}
  .ln-route .stage{grid-column:1/-1;font-weight:700;font-size:13px;margin:10px 0 2px;color:var(--text)}
  .ln-route .gate{grid-column:1/-1;margin:4px 0;padding:4px 10px;border-radius:6px;background:color-mix(in srgb,#eb5757 15%,transparent);border:1px dashed #eb5757;font-weight:600;font-size:12.5px}
  .ln-route .ln-wk{color:var(--muted);padding:4px 2px;line-height:1.2;font-size:11px}.ln-route .ln-wk b{color:var(--text);font-size:13px}
  .ln-route .hd{text-align:center;color:var(--muted);font-weight:600}
  .ln-cell{border-radius:6px;padding:4px 5px;min-height:34px;cursor:pointer;border:2px solid transparent;background:var(--panel2);line-height:1.25;overflow:hidden}
  .ln-cell:hover{border-color:var(--border)}
  .ln-cell.learn{background:color-mix(in srgb,var(--lc) 22%,transparent)}
  .ln-cell.review{background:color-mix(in srgb,#4f9cf9 16%,transparent)}
  .ln-cell.build{background:color-mix(in srgb,#f2994a 18%,transparent)}
  .ln-cell.past{opacity:.55}.ln-cell.today{border-color:var(--text)}.ln-cell.sel{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent)}
  .ln-cell.alldone{outline:2px solid var(--ok);outline-offset:-2px}
  .ln-cell .ck{display:inline-block;background:#eb5757;color:#fff;border-radius:4px;padding:0 4px;font-size:10px;font-weight:700}
  .ln-lib{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;margin-bottom:18px}
  .ln-tile{border:1px solid var(--border);border-left:5px solid var(--lc);border-radius:10px;padding:10px 12px;background:var(--panel);cursor:pointer}
  .ln-tile:hover{box-shadow:var(--shadow)}
  .ln-tile .t{font-weight:600;margin:2px 0}.ln-tile .m{font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:6px}
  .ln-tile.done{opacity:.65}
  .ln-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .ln-head h2{margin:0}.ln-code{font-weight:800;color:var(--pc);font-size:22px}
  .ln-goals{background:var(--panel2);border-radius:10px;padding:8px 14px;margin:10px 0}
  .ln-goals ul{margin:4px 0 0 18px;padding:0}
  .ln-player{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px;margin:12px 0}
  .ln-dots{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}
  .ln-dots button{width:26px;height:26px;border-radius:50%;padding:0;font-size:12px}
  .ln-dots button.on{background:var(--accent);border-color:var(--accent);color:#fff}.ln-dots button.seen{border-color:var(--accent)}
  .ln-ft{font-size:19px;font-weight:700;margin:2px 0}
  .ln-say{font-size:15px;margin:4px 0 8px;color:var(--text)}
  .ln-stage{min-height:300px;border-top:1px solid var(--border);border-bottom:1px solid var(--border);padding:10px 0;overflow-x:auto}
  .ln-ctl{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:10px;flex-wrap:wrap}
  .ln-ctl .mid{color:var(--muted);font-size:13px}
  .ln-sec{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:12px 14px;margin:12px 0}
  .ln-sec>h3{margin:0 0 8px}
  .ln-depth ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:8px;padding:0;margin:10px 0}
  .ln-depth li{list-style-position:inside;border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:8px;padding:9px 12px;background:var(--panel2);min-width:0;overflow-wrap:anywhere}
  .ln-depth li::marker{font-weight:700;color:var(--text)}
  .ln-depth p{margin:4px 0 0;font-size:14px}
  .ln-q{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--panel2)}
  .ln-q .opts{display:flex;flex-direction:column;gap:6px;margin-top:6px}
  .ln-q .opts button{text-align:left}
  .ln-q .opts button.right{background:color-mix(in srgb,#27ae60 30%,transparent);border-color:#27ae60}
  .ln-q .opts button.wrong{background:color-mix(in srgb,#eb5757 30%,transparent);border-color:#eb5757}
  .ln-why{margin-top:6px;font-size:14px;padding:6px 10px;border-radius:6px;background:var(--panel)}
  .ln-why.ok{border-left:4px solid #27ae60}.ln-why.bad{border-left:4px solid #eb5757}
  .ln-sec details{margin:6px 0}.ln-sec summary{cursor:pointer;font-weight:600}
  .ln-misc p{margin:6px 0}
  .ln-done{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0 30px}
  .ln-warn{color:var(--warn);font-size:13px}
  #notesBtn.has{border-color:var(--accent)}
  #notesBtn.open{background:var(--accent);border-color:var(--accent);color:#fff}
  .ln-notes{position:fixed;right:12px;z-index:6;width:min(560px,calc(100% - 24px));background:var(--panel);border:1px solid var(--accent);border-radius:12px;box-shadow:var(--shadow);padding:12px}
  .ln-notes[hidden]{display:none}
  .ln-notes .nh{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}
  .ln-notes textarea{width:100%;height:min(46vh,320px);min-height:120px;resize:vertical;font-size:14px;line-height:1.45}
  .ln-notes .nf{display:flex;justify-content:space-between;gap:8px;margin-top:4px;font-size:12px;color:var(--muted)}
  `;
  document.head.append(el("style", null, css));

  // ── notes dock: sits in the sticky header, so it stays reachable while scrolling ──
  // Same storage as the Revision card's "My notes", so both places show the same text.
  const hdr = document.querySelector("header");
  const notesBtn = el("button", { id: "notesBtn", title: "Notes for the open lesson (saved in this browser)", hidden: "hidden" }, "📝 Notes");
  const themeBtn = document.getElementById("themeBtn");
  themeBtn.parentNode.insertBefore(notesBtn, themeBtn);
  const focusBtn = document.getElementById("focusBtn");
  function setFocusMode(enabled) {
    document.body.classList.toggle("focus-mode", enabled);
    if (enabled) { H.closeMenu(); setNotesOpen(false); }
    focusBtn.textContent = enabled ? "Exit focus" : "Focus";
    focusBtn.setAttribute("aria-pressed", String(enabled));
  }
  focusBtn.addEventListener("click", () => setFocusMode(!document.body.classList.contains("focus-mode")));
  const nTitle = el("b"), nStat = el("span"), nCount = el("span");
  const nTa = el("textarea", { placeholder: "My own words, what I got wrong, questions to revisit… (saved automatically)" });
  const nClose = el("button", { title: "Close (Esc)", onclick: () => setNotesOpen(false) }, "✕");
  const nPanel = el("div", { class: "ln-notes", role: "dialog", "aria-label": "Lesson notes", hidden: "hidden" },
    el("div", { class: "nh" }, nTitle, nClose), nTa, el("div", { class: "nf" }, nStat, nCount));
  document.body.append(nPanel);
  let nCode = null;
  const cardNotes = c => ((H.state().cards[c] || {}).notes) || "";
  const words = s => (s.trim() ? s.trim().split(/\s+/).length : 0);
  function placePanel() { nPanel.style.top = (hdr.getBoundingClientRect().bottom + 6) + "px"; }
  function refreshNotesBtn() {
    const has = !!(nCode && cardNotes(nCode).trim());
    notesBtn.classList.toggle("has", has);
    notesBtn.textContent = "📝 Notes" + (has ? " •" : "");
    notesBtn.classList.toggle("open", !nPanel.hidden);
  }
  function setNotesOpen(open) {
    store().notesOpen = !!open; save();
    nPanel.hidden = !open;
    if (open) { placePanel(); nTa.focus(); }
    refreshNotesBtn();
  }
  function syncNotes() {
    const L = store();
    const show = root.classList.contains("active") && L.view === "lesson" && !!L.cur && !!byCode[L.cur];
    const canFocus = show && L.lessonPage === "learn";
    focusBtn.hidden = !canFocus;
    if (!canFocus && document.body.classList.contains("focus-mode")) setFocusMode(false);
    notesBtn.hidden = !show;
    if (!show) { nPanel.hidden = true; return; }
    nCode = L.cur;
    nTitle.textContent = "📝 " + nCode + " · " + byCode[nCode].title;
    nTa.value = cardNotes(nCode);
    nCount.textContent = words(nTa.value) + " words";
    nStat.textContent = "Saved in this browser · also shown on the topic's revision card";
    nPanel.hidden = !L.notesOpen;
    if (!nPanel.hidden) placePanel();
    refreshNotesBtn();
  }
  nTa.addEventListener("input", () => {
    if (!nCode) return;
    const s = H.state();
    s.cards[nCode] = Object.assign({}, s.cards[nCode], { notes: nTa.value });
    save();
    nCount.textContent = words(nTa.value) + " words";
    nStat.textContent = "Saved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    refreshNotesBtn();
  });
  notesBtn.addEventListener("click", () => setNotesOpen(nPanel.hidden));
  nPanel.addEventListener("keydown", e => { if (e.key === "Escape") { setNotesOpen(false); notesBtn.focus(); } });
  window.addEventListener("resize", () => { if (!nPanel.hidden) placePanel(); });
  document.getElementById("tabs").addEventListener("click", () => setTimeout(syncNotes, 0));

  // ── render dispatcher ─────────────────────────────────
  let player = null;
  function render() {
    const L = store();
    stopPlayer();
    root.innerHTML = "";
    const sub = el("div", { class: "ln-sub" });
    const tab = (id, label) => sub.append(el("button", { class: L.view === id ? "on" : null, onclick: () => { L.view = id; save(); render(); } }, label));
    if (L.view === "lesson" && L.cur) {
      sub.append(
        el("button", { onclick: () => { L.view = "library"; save(); render(); } }, "← Lesson library"),
        el("span", { class: "ln-current", "aria-current": "page" }, L.cur + " · " + byCode[L.cur].title)
      );
    } else {
      tab("map", "🗺 Day map");
      tab("library", "📖 Lesson library");
      if (L.cur) tab("lesson", "▶ " + L.cur + " · " + byCode[L.cur].title);
    }
    root.append(sub);
    if (L.view === "lesson" && L.cur) renderLesson(L.cur);
    else if (L.view === "library") renderLibrary();
    else renderMap();
    syncNotes();
  }

  // ── DAY MAP ───────────────────────────────────────────
  function itemNode(it, d) {
    const L = store();
    if (it.type === "lesson") {
      const t = byCode[it.code], les = lessonOf(it.code), done = !!L.done[it.code];
      const missing = (t.prereq || []).filter(p => !L.done[p] && PLANNED[p] && PLANNED[p] < PLANNED[it.code]);
      const pos = L.pos[it.code];
      return el("div", { class: "ln-item" + (done ? " done" : ""), style: "--lc:" + lvColor(it.code) },
        el("span", { class: "ic" }, les.auto ? "📄" : "🎬"),
        el("div", { class: "tx" }, el("b", null, it.code + " · " + t.title),
          el("small", null, "L" + t.level + " · ~" + les.min + " min · " + (les.auto ? "summary lesson" : les.frames.length + " visual frames + lab + quiz + build")),
          missing.length ? el("div", { class: "ln-warn" }, "⚠ finish first: " + missing.join(", ")) : null),
        el("button", { class: done ? null : "primary", onclick: () => openLesson(it.code) }, done ? "Revisit" : pos ? "Continue" : "▶ Start"));
    }
    const W = weekPlan(d.w).s;
    const map = {
      deepen: ["🔁", "Catch-up / deepen", "Finish any lesson you didn't complete this week, redo its lab with new numbers, and write one line per topic in its card notes."],
      project: ["🛠", "Project work", it.text],
      review: ["🔁", "Review session", "Review tab → 'Due today'. Answer before revealing; rate honestly."],
      gym: ["🧮", "Estimation gym (10 questions)", "Think tab → Estimation gym. Aim for ≥ 80%."],
      build: ["🛠", "Build the week's artifact", it.text],
      writeup: ["📝", "Finish the build + write-up", "Finish: " + it.text + ". Then write a short README: what you measured and what surprised you."],
      think: ["🧠", "One Think drill", "Think tab → Scenario drills → the next due drill. Write your reasoning before revealing."],
      checkpoint: ["🚩", "Checkpoint " + it.text, "Check the pass criteria in the plan (§6). Don't move on until you pass."],
      plan: ["🗓", "Plan next week", "Open next week in this map. Skim its lessons' goals (2 min each)."]
    }[it.type];
    let btn = null;
    if (it.type === "review") btn = el("button", { onclick: () => H.showTab("review") }, "Open Review");
    else if (it.type === "gym" || it.type === "think") btn = el("button", { onclick: () => H.showTab("think") }, "Open Think");
    else if (it.type === "build") {
      const s = H.state();
      const cb = el("input", { type: "checkbox" });
      cb.checked = !!s.weeksDone[W.w];
      cb.onchange = () => { s.weeksDone[W.w] = cb.checked; persist(); render(); };
      btn = el("label", { class: "row" }, cb, "done");
    }
    const lc = { review: "#4f9cf9", gym: "#4f9cf9", build: "#f2994a", writeup: "#f2994a", project: "#f2994a", think: "#bb6bd9", checkpoint: "#eb5757" }[it.type] || "var(--border)";
    return el("div", { class: "ln-item", style: "--lc:" + lc }, el("span", { class: "ic" }, map[0]),
      el("div", { class: "tx" }, el("b", null, map[1]), el("small", null, map[2])), btn);
  }

  function renderMap() {
    const L = store();
    const now = today();
    const sel = clampDate(L.sel || now);
    const d = dayPlan(sel), wh = where(sel);
    root.append(el("div", { class: "ln-how" },
      el("b", null, "How to learn here: "),
      "open the day → play each lesson (▶ / → key) → answer its quiz → do its mini-build → ✓ Mark complete. ",
      "Lessons are visual; deeper theory is folded into “Misc · theory” at the end of each lesson. You never need an outside manual up to L1."));

    const top = el("div", { class: "ln-top" });
    // left: the selected day
    const left = el("div", { class: "ln-panel" });
    let banner = null;
    if (now < PLAN.start) banner = "Plan starts " + fmtDay(PLAN.start) + " (in " + diffDays(now, PLAN.start) + " days). You can start early — lessons don't depend on the calendar.";
    else if (now > lastDay) banner = "The 26-week plan is finished — use the library and Review to keep it fresh.";
    put(left,
      el("h3", null, (sel === now ? "Today · " : "") + fmtDay(sel), el("span", { class: "badge" }, "W" + wh.w + " · day " + wh.day + "/" + PLAN.weeks * 7)),
      el("div", { class: "ln-meta" }, "Phase " + phase(wh.w) + " · ⏱ " + d.h + " h" + (wh.w === 3 ? " (holiday-light week)" : "") + (d.track ? " · " + d.track : "")),
      banner ? el("div", { class: "ln-meta", style: "margin-top:4px" }, "ℹ " + banner) : null,
      el("div", { class: "ln-nav" },
        el("button", { onclick: () => { L.sel = clampDate(addDays(-1, sel)); save(); render(); } }, "◀ Prev day"),
        el("button", { onclick: () => { L.sel = null; save(); render(); } }, "Today"),
        el("button", { onclick: () => { L.sel = clampDate(addDays(1, sel)); save(); render(); } }, "Next day ▶")));
    d.items.forEach(it => left.append(itemNode(it, d)));
    // right: next lesson + after this + progress
    const right = el("div", { class: "ln-panel" });
    const nextIdx = ROUTE.findIndex(c => !L.done[c]);
    if (nextIdx < 0) right.append(el("h3", null, "🎉 All lessons complete"));
    else {
      const code = ROUTE[nextIdx], t = byCode[code];
      const shouldBe = ROUTE.filter(c => PLANNED[c] <= now).length;
      const doneN = ROUTE.filter(c => L.done[c]).length;
      const pace = now < PLAN.start ? (doneN ? "Head start: " + doneN + " lesson" + (doneN > 1 ? "s" : "") + " done before day 1" : "Plan not started yet") : doneN >= shouldBe ? "On track" + (doneN > shouldBe ? " (+" + (doneN - shouldBe) + " ahead)" : "") : "Behind by " + (shouldBe - doneN) + " lesson" + (shouldBe - doneN > 1 ? "s" : "");
      put(right, el("h3", null, "Your next lesson"),
        el("div", { class: "ln-next", style: "--lc:" + lvColor(code) },
          el("div", { class: "ln-meta" }, "Planned for " + fmtDay(PLANNED[code]) + " · " + pace),
          el("div", { class: "big" }, code + " · " + t.title),
          el("div", { class: "ln-meta" }, t.hook),
          el("div", { style: "margin-top:8px" }, el("button", { class: "primary", onclick: () => openLesson(code) }, L.pos[code] ? "Continue ▶" : "Start ▶"))),
        el("b", null, "After this, in order:"));
      const ch = el("div", { class: "ln-chain" });
      ROUTE.slice(nextIdx, nextIdx + 8).forEach((c, i) => {
        if (i) ch.append(el("span", { class: "ar" }, "→"));
        ch.append(el("button", { class: "ln-chip" + (L.done[c] ? " done" : ""), style: "--lc:" + lvColor(c), title: byCode[c].title + " · " + fmtDay(PLANNED[c]), onclick: () => openLesson(c) }, c));
      });
      right.append(ch);
      const un = (unlocks[code] || []).filter(c => byCode[c]);
      if (un.length) right.append(el("div", { class: "ln-meta" }, "Finishing " + code + " unlocks: " + un.map(c => c + " " + byCode[c].title).join(" · ")));
    }
    const prog = el("div", { class: "ln-prog" });
    LEVELS.forEach(l => {
      const all = ROUTE.filter(c => byCode[c].level === l.id), dn = all.filter(c => L.done[c]).length;
      prog.append(el("span", null, "L" + l.id + " " + l.name), el("span", { class: "tr" }, el("span", { style: "width:" + (100 * dn / all.length) + "%;background:" + l.color })), el("b", null, dn + "/" + all.length));
    });
    right.append(el("b", { style: "display:block;margin-top:12px" }, "Progress"), prog);
    top.append(left, right);
    root.append(top);

    // route map
    const leg = el("div", { class: "ln-legend" });
    LEVELS.forEach(l => leg.append(el("span", null, el("i", { style: "background:" + l.color }), "learn L" + l.id)));
    [["#4f9cf9", "review"], ["#f2994a", "build"], ["#eb5757", "checkpoint / gate"]].forEach(x => leg.append(el("span", null, el("i", { style: "background:" + x[0] }), x[1])));
    leg.append(el("span", null, "outlined = all lessons that day done · white border = today"));
    root.append(el("h3", null, "Route map — every day of the 26 weeks (click a day)"), leg);
    const rt = el("div", { class: "ln-route" });
    let stage = "";
    for (let w = 1; w <= PLAN.weeks; w++) {
      const wp = weekPlan(w);
      if (wp.s.stage && wp.s.stage !== stage) { stage = wp.s.stage; rt.append(el("div", { class: "stage" }, stage)); put(rt, el("span"), DOW.map(n => el("span", { class: "hd" }, n))); }
      rt.append(el("div", { class: "ln-wk" }, el("b", null, "W" + w), el("br"), H.fmt ? H.fmt(weekStart(w)) : weekStart(w)));
      wp.days.forEach(dd => {
        const ls = dd.items.filter(i => i.type === "lesson").map(i => i.code);
        const kind = ls.length ? "learn" : dd.dow === 4 ? "review" : dd.dow >= 5 ? "build" : "";
        const allDone = ls.length && ls.every(c => L.done[c]);
        const cls = "ln-cell " + kind + (dd.date < now ? " past" : "") + (dd.date === now ? " today" : "") + (dd.date === sel ? " sel" : "") + (allDone ? " alldone" : "");
        const label = ls.length ? ls.join(" ") : dd.dow === 4 ? "review" : dd.dow === 5 ? "build" : dd.dow === 6 ? "build+think" : dd.items[0].type === "project" ? "project" : "catch-up";
        const ck = dd.items.find(i => i.type === "checkpoint");
        rt.append(el("div", { class: cls, style: ls.length ? "--lc:" + lvColor(ls[0]) : null, title: fmtDay(dd.date) + " · " + dd.h + " h",
          onclick: () => { L.sel = dd.date; save(); render(); window.scrollTo({ top: root.offsetTop - 80, behavior: "smooth" }); } },
          label, ck ? el("div", null, el("span", { class: "ck" }, "🚩 " + ck.text)) : null));
      });
      if (w === 8) rt.append(el("div", { class: "gate" }, "🚩 L0 gate (end of W8) — all 36 L0 lessons done + engine in Docker + benchmark → start applying"));
      if (w === 17) rt.append(el("div", { class: "gate" }, "🚩 L1 gate (end of W17) — all L1 lessons done → apply to senior / top-team roles"));
    }
    root.append(rt);
  }

  // ── LIBRARY ───────────────────────────────────────────
  function renderLibrary() {
    const L = store();
    root.append(el("p", { class: "muted" }, "Every lesson in route order, grouped by level. 🎬 = full visual lesson, 📄 = summary lesson from the topic card."));
    LEVELS.forEach(l => {
      root.append(el("h3", null, el("span", { class: "lvlpill", style: "--lc:" + l.color }, "L" + l.id), " " + l.name, el("span", { class: "muted", style: "font-weight:400;font-size:13px" }, " · " + l.desc)));
      const g = el("div", { class: "ln-lib" });
      ROUTE.filter(c => byCode[c].level === l.id).forEach(c => {
        const t = byCode[c], les = lessonOf(c);
        g.append(el("div", { class: "ln-tile" + (L.done[c] ? " done" : ""), style: "--lc:" + pillarOf[t.pillar].color, onclick: () => openLesson(c) },
          el("div", { class: "m" }, el("span", null, (les.auto ? "📄 " : "🎬 ") + c + " · W" + t.week), el("span", null, L.done[c] ? "✓ done" : "~" + les.min + " min")),
          el("div", { class: "t" }, t.title),
          el("div", { class: "m" }, el("span", null, pillarOf[t.pillar].name), el("span", null, les.auto ? "summary" : les.frames.length + " frames"))));
      });
      root.append(g);
    });
  }

  // ── LESSON PLAYER ─────────────────────────────────────
  function stopPlayer() { if (player) { clearInterval(player.auto); if (player.stage) V.stop(player.stage); player = null; } }

  function renderLesson(code) {
    const L = store();
    const t = byCode[code], les = lessonOf(code), p = pillarOf[t.pillar], lv = LEVELS[t.level];
    const idx = ROUTE.indexOf(code);
    const page = L.lessonPage || "learn";
    const showPage = name => {
      L.lessonPage = name;
      save();
      render();
      window.scrollTo(0, 0);
    };
    const pageNav = el("div", { class: "ln-pages", role: "tablist", "aria-label": "Lesson sections" });
    [["learn", "Learn"], ["practice", "Practice"], ["more", "More"]].forEach(([id, label]) => {
      pageNav.append(el("button", {
        class: page === id ? "on" : null,
        role: "tab",
        "aria-selected": String(page === id),
        onclick: () => showPage(id)
      }, label));
    });
    const chip = c => el("button", { class: "ln-chip" + (L.done[c] ? " done" : ""), style: "--lc:" + lvColor(c), onclick: () => openLesson(c), title: byCode[c].title }, c + " " + byCode[c].title);
    const head = el("div", { class: "ln-head", style: "--pc:" + p.color },
      el("span", { class: "ln-code" }, code), el("h2", null, t.title),
      el("span", { class: "lvlpill", style: "--lc:" + lv.color }, "L" + t.level + " · " + lv.name));
    root.append(head, pageNav);
    const overview = el("details", { class: "ln-disclosure ln-overview" },
      el("summary", null, "Lesson overview · goals & connections"),
      el("div", { class: "ln-disclosure-body" },
        el("div", { class: "ln-meta" }, p.name + " · ~" + les.min + " min · planned " + (PLANNED[code] ? fmtDay(PLANNED[code]) : "W" + t.week) +
          (les.auto ? " · summary lesson (built from the topic card)" : " · " + les.frames.length + " frames")),
        (t.prereq || []).length ? el("div", { class: "ln-chain" }, el("span", { class: "ln-meta" }, "Before this:"), t.prereq.map(chip)) : null,
        (unlocks[code] || []).length ? el("div", { class: "ln-chain" }, el("span", { class: "ln-meta" }, "This unlocks:"), unlocks[code].map(chip)) : null,
        el("div", { class: "ln-goals" }, el("b", null, "After this lesson you can:"), el("ul", null, les.goals.map(g => el("li", null, g)))),
        whereToLearn(code, les)));

    if (page === "practice") {
      root.append(el("p", { class: "ln-page-intro" }, "Recall first, reveal only after you have committed to an answer, then build a small artifact."));
      const quizSec = el("div", { class: "ln-sec" }, el("h3", null, "✅ Check yourself"));
      const res = L.quiz[code] = L.quiz[code] || {};
      const scoreEl = el("div", { class: "ln-meta" });
      const updScore = () => {
        const n = les.quiz.length, got = Object.values(res).filter(x => x === 1).length;
        scoreEl.textContent = "Score: " + got + "/" + n + (Object.keys(res).length < n ? " (" + (n - Object.keys(res).length) + " unanswered)" : "");
      };
      les.quiz.forEach((q, i) => {
        const box = el("div", { class: "ln-q" }, el("div", { html: "<b>Q" + (i + 1) + ".</b> " + q.q }));
        const why = (ok, extra) => box.append(el("div", { class: "ln-why " + (ok ? "ok" : "bad"), html: (ok ? "✓ Correct. " : "✗ Not quite. ") + (extra || "") + (q.why || "") }));
        const record = ok => { if (res[i] == null) { res[i] = ok ? 1 : 0; save(); updScore(); } };
        if (q.opts) {
          const opts = el("div", { class: "opts" });
          q.opts.forEach((o, j) => opts.append(el("button", { html: o, onclick: () => {
            if (opts.dataset.done) return;
            opts.dataset.done = "1";
            [...opts.children].forEach((b, k) => b.classList.add(k === q.a ? "right" : k === j ? "wrong" : "x"));
            record(j === q.a); why(j === q.a);
          } })));
          box.append(opts);
        } else if (q.num != null) {
          const inp = el("input", { type: "number", step: "any", placeholder: "your answer" + (q.unit ? " (" + q.unit + ")" : ""), style: "width:200px" });
          const b = el("button", { onclick: () => {
            if (b.disabled || inp.value === "") return;
            const v = Number(inp.value), ok = Math.abs(v - q.num) <= Math.abs(q.num) * q.tol + 1e-12;
            b.disabled = true; record(ok); why(ok, "Answer: <b>" + V.f(q.num, 4) + (q.unit ? " " + q.unit : "") + "</b>. ");
          } }, "Check");
          inp.addEventListener("keydown", e => { if (e.key === "Enter") b.click(); });
          box.append(el("div", { class: "row", style: "margin-top:6px" }, inp, b));
        } else if (q.self != null) {
          const b = el("button", { onclick: () => {
            b.remove();
            box.append(el("div", { class: "ln-why" }, q.self),
              el("div", { class: "row", style: "margin-top:6px" },
                el("button", { onclick: e => { record(true); e.target.parentNode.remove(); } }, "✓ I had it"),
                el("button", { onclick: e => { record(false); e.target.parentNode.remove(); } }, "✗ Not yet")));
          } }, "Answer in your head, then reveal");
          box.append(b);
        }
        quizSec.append(box);
      });
      updScore();
      quizSec.append(scoreEl);
      root.append(quizSec);

      const B = les.build || {};
      const build = el("div", { class: "ln-sec" }, el("h3", null, "🛠 Build it (mini-exercise)"), el("p", { html: B.task || "" }));
      if (B.steps && B.steps.length) build.append(el("ol", null, B.steps.map(x => el("li", { html: x }))));
      if (B.code) build.append(el("details", null, el("summary", null, "Reference solution (try first!)"), el("pre", { class: "lk-code" }, B.code)));
      if (B.check) build.append(el("div", { class: "lk-call ok", html: "<b>Done when:</b> " + B.check }));
      root.append(build);

      const done = !!L.done[code];
      root.append(el("div", { class: "ln-done" },
        el("button", { class: done ? null : "primary", onclick: () => {
          if (L.done[code]) delete L.done[code];
          else {
            const n = les.quiz.length, got = Object.values(res).filter(x => x === 1).length;
            L.done[code] = { d: today(), score: n ? got / n : null };
            const s = H.state();
            s.cards[code] = Object.assign({}, s.cards[code], { learned: true });
          }
          persist(); render();
        } }, done ? "↺ Mark as not done" : "✓ Mark lesson complete"),
        done ? el("span", { class: "ln-meta" }, "Completed " + L.done[code].d + (L.done[code].score != null ? " · quiz " + Math.round(100 * L.done[code].score) + "%" : "") + " · it's now in your Review queue") : null,
        idx >= 0 && idx < ROUTE.length - 1 ? el("button", { onclick: () => openLesson(ROUTE[idx + 1]) }, "Next lesson: " + ROUTE[idx + 1] + " " + byCode[ROUTE[idx + 1]].title + " →") : null));
      return;
    }

    if (page === "more") {
      const actions = el("div", { class: "ln-more-actions" },
        el("button", { onclick: () => H.openTopic(code) }, "📇 Open revision card"),
        idx > 0 ? el("button", { onclick: () => openLesson(ROUTE[idx - 1]) }, "◀ Previous lesson") : null,
        idx >= 0 && idx < ROUTE.length - 1 ? el("button", { onclick: () => openLesson(ROUTE[idx + 1]) }, "Next lesson ▶") : null);
      root.append(actions, overview);
      const disclosure = (title, node, id) => {
        const box = el("details", { class: "ln-disclosure", id }, el("summary", null, title));
        box.append(el("div", { class: "ln-disclosure-body" }, node));
        return box;
      };
      const depth = el("section", { class: "ln-sec ln-depth", "aria-labelledby": "ln-depth-heading" },
        el("h3", { id: "ln-depth-heading" }, "Under the hood"),
        el("div", { class: "ln-meta" }, "Follow the numbered steps: what goes in, what changes, and what carries forward."),
        el("ol", null, window.LEARN_DEPTH[code].map(([label, text]) => el("li", null, el("strong", null, label), el("p", null, text)))),
        el("button", { onclick: () => showPage("practice") }, "Go to practice ↓"));
      const depthDetails = disclosure("Under the hood · detailed explanation", depth, "more-depth");
      const R = REFS[code] || {};
      const sysFlow = window.renderSysFlow ? window.renderSysFlow(code, { related: i => refList(code, (R.flow || {})[i]) }) : null;
      const modelFlow = window.renderSysFlow && les.modelFlow ? window.renderSysFlow(code, {
        flow: les.modelFlow,
        heading: "🧩 Inside the model — follow every vector",
        endLabel: "Engine flow ↓",
        related: i => refList(code, (R.model || {})[i])
      }) : null;
      const sysDetails = sysFlow ? disclosure("System flow · how the components work together", sysFlow.sec, "more-system-flow") : null;
      const modelDetails = modelFlow ? disclosure("Model flow · how tensors move through the model", modelFlow.sec, "more-model-flow") : null;
      const revealAndScroll = (details, target) => {
        if (details) details.open = true;
        if (target) target.scrollIntoView({ behavior: "smooth" });
      };
      if (sysFlow) sysFlow.onEnd = () => revealAndScroll(depthDetails, depth);
      if (modelFlow) modelFlow.onEnd = () => sysFlow
        ? revealAndScroll(sysDetails, sysFlow.sec)
        : revealAndScroll(depthDetails, depth);
      put(root,
        modelDetails,
        sysDetails,
        depthDetails
      );
      const misc = el("div", { class: "ln-sec ln-misc" }, el("h3", null, "📚 Optional theory"));
      const det = (title, node) => node ? el("details", null, el("summary", null, title), node) : null;
      if (les.misc && les.misc.length) put(misc, det("Deeper notes", el("div", null, les.misc.map(x => el("p", { html: x })))));
      put(misc,
        det("Mental model (from the card)", t.model ? el("p", null, t.model) : null),
        det("ASCII picture", t.diagram ? el("pre", { class: "lk-code" }, t.diagram) : null),
        det("Formula & example", el("table", { class: "lk-kv" }, el("tr", null, el("td", null, "Formula"), el("td", null, t.formula || "–")), el("tr", null, el("td", null, "Example"), el("td", null, t.example || "–")))),
        det("Classic pitfall", t.pitfall ? el("p", null, t.pitfall) : null),
        det("Interview question", t.q ? el("div", null, el("p", null, el("b", null, t.q)), el("p", null, t.a)) : null),
        det("Prove you know it", t.prove ? el("p", null, t.prove) : null));
      root.append(disclosure("Theory, examples & reference material", misc, "more-theory"));
      return;
    }

    root.append(overview);
    const pl = el("div", { class: "ln-player" });
    const dots = el("div", { class: "ln-dots" });
    const ft = el("div", { class: "ln-ft" }), say = el("div", { class: "ln-say" }), stage = el("div", { class: "ln-stage" });
    const mid = el("span", { class: "mid" });
    const prevB = el("button", null, "◀ Back"), playB = el("button", null, "▶ Play"), nextB = el("button", { class: "primary" }, "Next ▶");
    pl.append(dots, ft, say, stage, el("div", { class: "ln-ctl" }, prevB, el("span", null, playB, " ", mid), nextB));
    root.append(pl);
    const seen = new Set();
    player = { code, f: Math.min(L.pos[code] || 0, les.frames.length - 1), s: 0, stage, auto: null };
    const draw = () => {
      const fr = les.frames[player.f], n = fr.steps || 1;
      seen.add(player.f);
      dots.innerHTML = "";
      les.frames.forEach((x, i) => dots.append(el("button", { class: (i === player.f ? "on" : seen.has(i) ? "seen" : ""), title: x.t, onclick: () => go(i, 0) }, i + 1)));
      ft.textContent = (player.f + 1) + "/" + les.frames.length + " · " + fr.t;
      say.innerHTML = fr.say || "";
      V.stop(stage);
      stage.innerHTML = "";
      try {
        fr.v(stage, player.s, V);
        const introWhy = code !== "F1" && player.f === 0 && player.s === 0 && window.SYSFLOW[code]
          ? window.SYSFLOW[code].steps.find(step => step.why) : null;
        if (introWhy) stage.prepend(el("div", { class: "ln-think-first" }, el("b", null, "Think first: " + introWhy.why.q), el("div", null, introWhy.why.a)));
        attachFrameRefs(stage, code, les, player.f, player.s);
        if (player.f === 0 && (window.SYSFLOW[code] || les.modelFlow)) {
          stage.append(el("button", { class: "ln-inside", type: "button", onclick: () => showPage("more") }, "More explanations & diagrams ↓"));
        }
      }
      catch (e) { stage.append(el("div", { class: "lk-call warn" }, "This frame failed to draw: " + e.message)); }
      mid.textContent = n > 1 ? "step " + (player.s + 1) + "/" + n : "";
      playB.style.display = n > 1 ? "" : "none";
      prevB.disabled = player.f === 0 && player.s === 0;
      nextB.textContent = player.s < n - 1 ? "Next step ▶" : player.f < les.frames.length - 1 ? "Next frame ▶" : "Practice questions →";
      if (L.pos[code] !== player.f) { L.pos[code] = player.f; save(); }
    };
    const go = (f, s) => { clearInterval(player.auto); player.auto = null; playB.textContent = "▶ Play"; player.f = f; player.s = s; draw(); };
    const next = () => {
      const n = les.frames[player.f].steps || 1;
      if (player.s < n - 1) { player.s++; draw(); return true; }
      if (player.f < les.frames.length - 1) { go(player.f + 1, 0); return true; }
      showPage("practice");
      return false;
    };
    const prev = () => {
      if (player.s > 0) { player.s--; draw(); }
      else if (player.f > 0) go(player.f - 1, (les.frames[player.f - 1].steps || 1) - 1);
    };
    nextB.onclick = () => { clearInterval(player.auto); player.auto = null; playB.textContent = "▶ Play"; next(); };
    prevB.onclick = () => { clearInterval(player.auto); player.auto = null; playB.textContent = "▶ Play"; prev(); };
    playB.onclick = () => {
      if (player.auto) { clearInterval(player.auto); player.auto = null; playB.textContent = "▶ Play"; return; }
      if (player.s >= (les.frames[player.f].steps || 1) - 1) { player.s = 0; draw(); }
      playB.textContent = "⏸ Pause";
      player.auto = setInterval(() => {
        const n = les.frames[player.f].steps || 1;
        if (player.s < n - 1) { player.s++; draw(); } else { clearInterval(player.auto); player.auto = null; playB.textContent = "↻ Replay"; }
      }, 1600);
    };
    draw();
    player.next = next; player.prev = prev;
  }

  function openLesson(code, frame) {
    if (!byCode[code]) return;
    const L = store();
    if (Number.isInteger(frame) && frame >= 0) L.pos[code] = frame;
    L.lessonPage = "learn";
    L.cur = code; L.view = "lesson"; save();
    if (!root.classList.contains("active")) H.showTab("learn");
    render();
    window.scrollTo(0, 0);
  }
  window.openLesson = openLesson;

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.body.classList.contains("focus-mode")) {
      setFocusMode(false);
      return;
    }
    if (!player || !root.classList.contains("active")) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (document.getElementById("overlay") && document.getElementById("overlay").classList.contains("open")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); player.next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); player.prev(); }
  });
  const navBtn = document.querySelector('nav button[data-tab="learn"]');
  if (navBtn) navBtn.addEventListener("click", render);
  // Deep links: #learn, #lesson=M1, #lesson=M1&f=3&s=2 (frame/step are 1-based)
  const hm = (location.hash || "").match(/^#(learn|lesson=([A-Z]\d+))(?:&f=(\d+))?(?:&s=(\d+))?/);
  if (hm) {
    const L = store();
    if (hm[2] && byCode[hm[2]]) { L.cur = hm[2]; L.view = "lesson"; if (hm[3]) L.pos[hm[2]] = Number(hm[3]) - 1; }
    H.showTab("learn");
  }
  render();
  if (hm && hm[4] && player) { for (let i = 1; i < Number(hm[4]); i++) player.next(); }
})();
