// Design tabs: "Design Method" (reference) and "Design Studio" (12-week, 30 min/day training with exercises).
(function () {
  "use strict";
  const rootM = document.getElementById("tab-dmethod");
  const rootS = document.getElementById("tab-dstudio");
  if (!rootM || !rootS || !window.hub || !window.DESIGN_METHOD || !window.DESIGN_UNITS) return;
  const { el, save, today } = window.hub;
  const M = window.DESIGN_METHOD, UNITS = window.DESIGN_UNITS;
  const unitOf = Object.fromEntries(UNITS.map(u => [u.id, u]));

  function store() {
    const s = window.hub.state();
    s.design = s.design || {};
    const d = s.design;
    d.start = d.start || today();
    d.days = d.days || {};
    d.sheets = d.sheets || {};
    d.shown = d.shown || {};
    d.rubric = d.rubric || {};
    d.notes = d.notes || {};
    return d;
  }

  const css = `
  .ds-sub{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
  .ds-sub button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  .ds-intro{border-left:4px solid var(--accent);background:var(--panel2);padding:12px 16px;border-radius:6px;margin-bottom:16px}
  .ds-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
  .ds-card{background:var(--panel);border:1px solid var(--border);border-top:4px solid var(--c,var(--accent));border-radius:10px;padding:14px}
  .ds-card.click{cursor:pointer}.ds-card.click:hover{box-shadow:var(--shadow)}
  .ds-card h3{margin:0 0 6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .ds-card .lbl,.ds-lbl{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-top:10px}
  .ds-card ul,.ds-card ol{margin:4px 0 6px 18px;padding:0}.ds-card li{margin:2px 0}
  .ds-num{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;border-radius:50%;background:var(--c,var(--accent));color:#111;font-weight:700;font-size:13px}
  .ds-red{color:var(--warn)}
  .ds-say{font-style:italic;background:var(--panel2);border-radius:6px;padding:8px 10px;margin:6px 0;font-size:14px}
  .ds-flow{display:flex;flex-wrap:wrap;gap:6px;align-items:stretch;margin:10px 0 18px}
  .ds-flow .st{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:8px 10px;min-width:110px;flex:1;cursor:pointer}
  .ds-flow .st.on{border-color:var(--accent);box-shadow:var(--shadow)}
  .ds-flow .st b{display:block}
  .ds-flow .ar{align-self:center;color:var(--muted);font-size:18px}
  .ds-tbl{width:100%;border-collapse:collapse;margin:6px 0 18px}
  .ds-tbl th{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
  .ds-tbl td,.ds-tbl th{border-bottom:1px solid var(--border);padding:8px;text-align:left;vertical-align:top}
  .ds-wrap{overflow-x:auto}
  .ds-pre{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:10px 12px;white-space:pre-wrap;font-family:Consolas,monospace;font-size:13px;line-height:1.4;overflow:auto;margin:6px 0}
  .ds-code{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:10px 12px;white-space:pre;font-family:Consolas,monospace;font-size:12.5px;line-height:1.35;overflow:auto;margin:6px 0;max-height:520px}
  .ds-bar{height:6px;background:var(--panel2);border-radius:4px;overflow:hidden;margin-top:8px}.ds-bar span{display:block;height:100%;background:var(--ok)}
  .ds-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
  .ds-pill{border:1px solid var(--border);border-radius:999px;padding:1px 9px;font-size:12px;color:var(--muted)}
  .ds-pill.ok{border-color:var(--ok);color:var(--ok)}
  .ds-days{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin:10px 0 16px}
  .ds-day{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:10px 12px}
  .ds-day.done{border-color:var(--ok);background:rgba(39,174,96,.08)}
  .ds-day label{display:flex;gap:8px;align-items:flex-start;cursor:pointer}
  .ds-day small{display:block;color:var(--muted);margin-top:4px}
  .ds-step{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin:8px 0;animation:dsIn .25s ease}
  .ds-step .t{font-weight:600}
  .ds-step .th{margin-top:6px}.ds-step .rs{margin-top:6px;border-left:3px solid var(--ok);padding-left:10px}
  .ds-field{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:12px;margin:10px 0}
  .ds-field textarea{min-height:90px;font-family:Consolas,monospace;font-size:13px}
  .ds-ref{margin-top:8px;border-left:4px solid var(--ok);background:var(--panel2);border-radius:6px;padding:8px 12px;white-space:pre-wrap;font-family:Consolas,monospace;font-size:13px}
  .ds-rub label{display:flex;gap:8px;align-items:flex-start;margin:6px 0;cursor:pointer}
  .ds-score{font-size:22px;font-weight:700}
  .ds-req{border:1px dashed var(--accent);border-radius:8px;padding:12px;white-space:pre-wrap;margin:8px 0}
  .ds-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:800px){.ds-two{grid-template-columns:1fr}}
  .ds-warn{border:1px solid var(--warn);background:rgba(242,153,74,.08);border-radius:8px;padding:8px 12px;margin:8px 0}
  @keyframes dsIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  `;
  document.head.append(el("style", null, css));

  const text = (t, cls) => el("div", { class: cls || "", style: "white-space:pre-wrap" }, t);
  const ul = items => el("ul", null, items.map(i => el("li", null, i)));
  const table = (heads, rows) => el("div", { class: "ds-wrap" }, el("table", { class: "ds-tbl" }, el("thead", null, el("tr", null, heads.map(h => el("th", null, h)))), el("tbody", null, rows.map(r => el("tr", null, r.map(c => el("td", null, c)))))));
  const lbl = t => el("div", { class: "ds-lbl" }, t);
  function subnav(root, items, cur, on) {
    return el("div", { class: "ds-sub" }, items.map(([id, label]) => el("button", { class: id === cur ? "on" : "", onclick: () => on(id) }, label)));
  }

  // ───────────────────────── METHOD TAB ─────────────────────────
  let mView = "overview", mStep = 0;
  const M_VIEWS = [["overview", "Overview"], ["loop", "The 7-step loop"], ["lenses", "9 lenses (parameters)"], ["decide", "Where does it go?"], ["patterns", "Patterns"], ["smells", "Smells"], ["interview", "Interview script"], ["real", "Read real code"]];

  function renderMethod() {
    rootM.innerHTML = "";
    rootM.append(el("h2", null, "🏗 Design Method — how an architect thinks"), subnav(rootM, M_VIEWS, mView, v => { mView = v; renderMethod(); }));
    ({ overview: mOverview, loop: mLoop, lenses: mLenses, decide: mDecide, patterns: mPatterns, smells: mSmells, interview: mInterview, real: mReal })[mView]();
  }

  function mOverview() {
    rootM.append(el("div", { class: "ds-intro" }, M.intro));
    rootM.append(el("h3", null, "Why you freeze at 'implement X' — and what the fix is"),
      table(["What you can already do", "What this track trains"], [
        ["Understand the concept (BPE, KV cache, scheduler)", "Turn a requirement into: state, units, contracts, flows"],
        ["Write a loop or an algorithm when told exactly what to write", "Decide WHICH loop belongs in WHICH method, and why"],
        ["Read someone else's class", "Create the class boundaries yourself, and defend them"]
      ]));
    rootM.append(el("h3", null, "The 12 skills (each is one week in the Studio)"));
    rootM.append(el("div", { class: "ds-grid" }, M.skills.map(s => {
      const u = unitOf[s.units.split(/[ ,–]+/)[0]];
      return el("div", { class: "ds-card click", style: "--c:" + (u ? u.color : "var(--accent)"), onclick: () => { if (u) window.designStudio.open(u.id); } },
        el("h3", null, el("span", { class: "ds-num" }, s.n), s.name, el("span", { class: "ds-pill" }, s.units)),
        el("div", null, s.what), lbl("You have it when"), el("div", null, s.test));
    })));
    rootM.append(el("h3", { style: "margin-top:20px" }, "How the training works"),
      ul(["30 minutes a day, 5 days a week, 12 weeks (parallel to the inference plan).", "Each week = one skill: learn (10 min) → worked example → exercise on a design sheet → reveal reference and score yourself → transfer problem.", "Exercises are language-neutral. Code appears only as a mechanical translation of a finished design (neutral notation, Python, C++).", "Every exercise is an inference-engine component or a classic 'implement X' round, so the skill transfers to both interviews and real work."]));
  }

  function mLoop() {
    rootM.append(el("div", { class: "ds-intro" }, "Use the same seven steps for every requirement. In a 45-minute round the suggested time is shown on each step. Click a step."));
    rootM.append(el("div", { class: "ds-flow" }, M.loop.flatMap((l, i) => [el("div", { class: "st" + (i === mStep ? " on" : ""), onclick: () => { mStep = i; renderMethod(); } }, el("b", null, l.n + ". " + l.name), el("small", { class: "muted" }, l.mins)), i < M.loop.length - 1 ? el("span", { class: "ar" }, "→") : null])));
    const l = M.loop[mStep];
    rootM.append(el("div", { class: "ds-card", style: "--c:var(--accent)" },
      el("h3", null, el("span", { class: "ds-num" }, l.n), l.name), el("div", { style: "font-weight:600" }, l.ask),
      lbl("Do"), ul(l.do), lbl("Output you should have"), el("div", null, l.out), lbl("Red flag"), el("div", { class: "ds-red" }, l.red)));
  }

  function mLenses() {
    rootM.append(el("div", { class: "ds-intro" }, M.lensesIntro));
    rootM.append(el("div", { class: "ds-grid" }, M.lenses.map(l => el("div", { class: "ds-card" },
      el("h3", null, l.icon + " " + l.name), el("div", { style: "font-weight:600" }, l.q),
      lbl("How it changes the design"), el("div", null, l.changes), lbl("Probe questions"), ul(l.probe), lbl("Inference example"), el("div", { class: "ds-say" }, l.ex)))));
  }

  function mDecide() {
    const d = M.decide;
    rootM.append(el("h3", null, d.whereTitle), el("div", { class: "muted" }, d.whereIntro), table(["Ask", "Then it is a…", "Example"], d.where));
    rootM.append(el("h3", null, d.splitTitle), table(["Signal", "Example", "Decision"], d.split));
    rootM.append(el("h3", null, d.verbTitle), table(["In the requirement text", "Becomes", "Example"], d.verbs));
    rootM.append(el("h3", null, d.lifeTitle), table(["Lifetime", "Lives as", "Example"], d.life));
    rootM.append(el("h3", null, d.extractTitle), el("div", { class: "ds-two" },
      el("div", { class: "ds-card", style: "--c:var(--ok)" }, el("b", null, "Extract when"), ul(d.extractYes)),
      el("div", { class: "ds-card", style: "--c:var(--warn)" }, el("b", null, "Don't extract when"), ul(d.extractNo))));
  }

  function mPatterns() {
    rootM.append(el("div", { class: "ds-intro" }, "Order of thinking: variation point → force → pattern. Never start from the pattern name."));
    rootM.append(el("div", { class: "ds-grid" }, M.patterns.map(p => el("div", { class: "ds-card" },
      el("h3", null, p.name), el("div", null, p.problem), lbl("Shape"), el("div", { class: "ds-say", style: "font-style:normal;font-family:Consolas,monospace" }, p.shape),
      lbl("In inference"), el("div", null, p.inf), lbl("Do NOT use when"), el("div", { class: "ds-red" }, p.not)))));
  }

  function mSmells() { rootM.append(table(["Smell", "What it looks like", "Fix"], M.smells)); }

  function mInterview() {
    const p = M.protocol;
    rootM.append(el("h3", null, p.title), table(["Minutes", "Phase", "What to do"], p.steps));
    rootM.append(el("h3", null, "Sentences to say out loud"), ...p.say.map(s => el("div", { class: "ds-say" }, s)));
  }

  function mReal() {
    rootM.append(el("div", { class: "ds-intro" }, "Reading real systems is part of the training. Use these only after the matching unit."));
    rootM.append(el("div", { class: "ds-grid" }, M.real.map(r => el("div", { class: "ds-card" }, el("h3", null, r.name, el("span", { class: "ds-pill" }, r.week)), lbl("Look at"), el("div", null, r.look), lbl("What to learn"), el("div", null, r.learn)))));
    rootM.append(el("h3", { style: "margin-top:18px" }, "How to read it"), ul(M.realHow));
  }

  // ───────────────────────── STUDIO TAB ─────────────────────────
  let sView = "path", sUnit = null, sTab = "learn", wStep = {}, skel = "neutral";
  const TABS = [["learn", "1 · Learn"], ["worked", "2 · Worked example"], ["exercise", "3 · Exercise"], ["transfer", "4 · Transfer"]];

  function daysOf(u) { return store().days[u.id] || (store().days[u.id] = [false, false, false, false, false]); }
  function dayPlan(u) {
    const n = u.exercise.sheet.length, h = Math.ceil(n / 2);
    const names = u.exercise.sheet.map(s => s.label);
    return [
      ["Learn + worked example", "10 min read the ideas · 15 min step through the worked example · 5 min write 3 takeaways in your words"],
      ["Exercise, first half", "Fill sheet fields 1–" + h + " WITHOUT peeking: " + names.slice(0, h).join(", ")],
      ["Exercise, second half", "Fill fields " + (h + 1) + "–" + n + ": " + names.slice(h).join(", ")],
      ["Reveal, score, redo", "Open references field by field, tick the rubric honestly, redo the weakest field from memory"],
      ["Transfer + recall", "10 min transfer problem · 10 min redo last unit's key decision from memory · 10 min optional: translate your finished sheet into code"]
    ];
  }
  const unitDone = u => daysOf(u).every(Boolean);
  function score(u) { const r = store().rubric[u.exercise.id] || {}; return Object.values(r).filter(Boolean).length; }

  function renderStudio() {
    rootS.innerHTML = "";
    rootS.append(el("h2", null, "🛠 Design Studio — 12 weeks · 30 min/day"));
    if (sView === "path") return sPath();
    sUnitView(unitOf[sUnit]);
  }

  function curWeek() {
    const d = Math.floor((new Date(today() + "T00:00:00") - new Date(store().start + "T00:00:00")) / 86400000);
    return d < 0 ? 0 : Math.min(12, Math.floor(d / 7) + 1);
  }

  function sPath() {
    const st = store();
    const done = UNITS.filter(unitDone).length;
    rootS.append(el("div", { class: "ds-intro" },
      "Each week trains one design skill with a 30-minute daily routine (5 days). Do exercises on paper or in a text file first — code comes last. ",
      el("b", null, "Done: " + done + "/12 units · current week " + (curWeek() || "not started"))));
    rootS.append(el("div", { class: "row", style: "margin-bottom:12px" }, el("label", { class: "muted" }, "Start date"),
      el("input", { type: "date", value: st.start, onchange: e => { st.start = e.target.value || today(); save(); renderStudio(); } })));
    rootS.append(el("div", { class: "ds-grid" }, UNITS.map(u => {
      const dd = daysOf(u), n = dd.filter(Boolean).length, sc = score(u);
      return el("div", { class: "ds-card click", style: "--c:" + u.color + (curWeek() === u.week ? ";box-shadow:0 0 0 2px var(--accent)" : ""), onclick: () => { sUnit = u.id; sView = "unit"; sTab = "learn"; renderStudio(); window.scrollTo(0, 0); } },
        el("h3", null, el("span", { class: "ds-num" }, u.week), u.title),
        el("div", { class: "muted", style: "font-size:13px" }, u.exercise.title),
        el("div", { style: "margin-top:8px;font-size:13px" }, el("span", { class: "ds-pill" + (n === 5 ? " ok" : "") }, n + "/5 days"), " ", el("span", { class: "ds-pill" + (sc >= u.exercise.rubric.length - 1 ? " ok" : "") }, "rubric " + sc + "/" + u.exercise.rubric.length)),
        el("div", { class: "ds-bar" }, el("span", { style: "width:" + (n * 20) + "%" })));
    })));
  }

  function sUnitView(u) {
    const dd = daysOf(u);
    rootS.append(el("div", { class: "ds-head" }, el("button", { onclick: () => { sView = "path"; renderStudio(); } }, "← All units"),
      el("span", { class: "ds-num", style: "--c:" + u.color }, u.week), el("h3", { style: "margin:0" }, u.title),
      el("button", { onclick: () => { sUnit = UNITS[Math.max(0, u.week - 2)].id; renderStudio(); }, disabled: u.week === 1 ? "disabled" : null }, "‹ prev"),
      el("button", { onclick: () => { sUnit = UNITS[Math.min(11, u.week)].id; renderStudio(); } }, "next ›")));
    rootS.append(el("div", { class: "ds-intro", style: "border-left-color:" + u.color }, el("b", null, "Why this skill: "), u.why));
    const plan = dayPlan(u);
    rootS.append(el("div", { class: "ds-days" }, plan.map(([t, d], i) => el("div", { class: "ds-day" + (dd[i] ? " done" : "") },
      el("label", null, el("input", { type: "checkbox", checked: dd[i] ? "checked" : null, onchange: e => { dd[i] = e.target.checked; save(); renderStudio(); } }), el("span", null, el("b", null, "Day " + (i + 1) + " · " + t), el("small", null, d)))))));
    rootS.append(subnav(rootS, TABS, sTab, t => { sTab = t; renderStudio(); }));
    ({ learn: sLearn, worked: sWorked, exercise: sExercise, transfer: sTransfer })[sTab](u);
  }

  function sLearn(u) {
    rootS.append(el("div", { class: "ds-grid" }, u.ideas.map((i, k) => el("div", { class: "ds-card", style: "--c:" + u.color }, el("h3", null, el("span", { class: "ds-num" }, k + 1), i.h), el("div", null, i.p)))));
    rootS.append(el("h3", { style: "margin-top:18px" }, "Common mistakes"), ul(u.mistakes));
    rootS.append(el("h3", null, "Where this shows up in inference"), el("div", { class: "ds-say" }, u.link));
    rootS.append(el("div", { style: "margin-top:14px" }, el("button", { class: "primary", onclick: () => { sTab = "worked"; renderStudio(); } }, "Next: worked example →")));
  }

  function sWorked(u) {
    const w = u.worked, n = wStep[u.id] || 0;
    rootS.append(el("h3", null, w.title), el("div", { class: "ds-req" }, w.req));
    rootS.append(el("div", { class: "muted", style: "margin-bottom:6px" }, "Before revealing each step, say out loud what YOU would do. The reveal shows the thinking and the result."));
    w.steps.forEach((s, i) => {
      const open = i < n;
      rootS.append(el("div", { class: "ds-step" }, el("div", { class: "t" }, (i + 1) + ". " + s[0]),
        open ? el("div", null, el("div", { class: "th" }, el("span", { class: "muted" }, "Thinking: "), s[1]), el("div", { class: "rs" }, el("b", null, "Result: "), s[2])) : null));
    });
    rootS.append(el("div", { class: "row", style: "margin-top:10px" },
      n < w.steps.length ? el("button", { class: "primary", onclick: () => { wStep[u.id] = n + 1; renderStudio(); } }, "Reveal step " + (n + 1)) : el("button", { class: "primary", onclick: () => { sTab = "exercise"; renderStudio(); } }, "Go to the exercise →"),
      n < w.steps.length ? el("button", { onclick: () => { wStep[u.id] = w.steps.length; renderStudio(); } }, "Show all") : null,
      n > 0 ? el("button", { onclick: () => { wStep[u.id] = 0; renderStudio(); } }, "Reset") : null));
  }

  function sExercise(u) {
    const e = u.exercise, st = store();
    const shown = st.shown[e.id] = st.shown[e.id] || {};
    const sheets = st.sheets[e.id] = st.sheets[e.id] || {};
    const rub = st.rubric[e.id] = st.rubric[e.id] || {};
    rootS.append(el("h3", null, e.title), el("div", { class: "ds-req" }, e.req), el("div", { class: "ds-warn" }, e.intro, " Attempt each field before revealing its reference; a wrong attempt teaches more than reading the answer."));
    e.sheet.forEach((f, i) => {
      const refBox = el("div");
      const showRef = () => { refBox.innerHTML = ""; refBox.append(el("div", { class: "ds-ref" }, f.ref)); };
      if (shown[f.k]) showRef();
      const ta = el("textarea", { placeholder: "Your answer (saved in this browser)…", oninput: () => { sheets[f.k] = ta.value; save(); } });
      ta.value = sheets[f.k] || "";
      rootS.append(el("div", { class: "ds-field" }, el("b", null, (i + 1) + ". " + f.label), el("div", { class: "muted" }, f.prompt), ta,
        el("div", { class: "row", style: "margin-top:6px" }, el("button", { onclick: () => { shown[f.k] = true; save(); showRef(); } }, "Show reference")), refBox));
    });
    const out = el("span", { class: "ds-score" }, score(u) + "/" + e.rubric.length);
    rootS.append(el("h3", { style: "margin-top:18px" }, "Self-check rubric"), el("div", { class: "muted" }, "Tick only what you did WITHOUT looking at the reference. Be strict."),
      el("div", { class: "ds-rub" }, e.rubric.map((r, i) => el("label", null, el("input", { type: "checkbox", checked: rub[i] ? "checked" : null, onchange: ev => { rub[i] = ev.target.checked; save(); out.textContent = score(u) + "/" + e.rubric.length; } }), el("span", null, r)))), out);
    if (e.skeleton) {
      const box = el("div");
      const draw = () => { box.innerHTML = ""; const names = { neutral: "Neutral notation", py: "Python", cpp: "C++ (declarations)" };
        box.append(el("div", { class: "ds-sub" }, ["neutral", "py", "cpp"].map(k => el("button", { class: k === skel ? "on" : "", onclick: () => { skel = k; draw(); } }, names[k]))));
        box.append(el("div", { class: "muted" }, skel === "neutral" ? "The design itself: this is what you produce." : skel === "py" ? "Mechanical translation. Python code in this skeleton was executed/checked." : "Mechanical translation of the same design (declarations; not compiled by the course tooling)."));
        box.append(el("pre", { class: "ds-code" }, e.skeleton[skel])); };
      rootS.append(el("h3", { style: "margin-top:18px" }, "Same design, three notations"), el("div", { class: "muted" }, "Open only after your sheet is complete. Notice that the structure is identical; only the syntax changes."), el("button", { onclick: () => { box.style.display = box.style.display === "none" ? "" : "none"; if (!box.childNodes.length) draw(); } }, "Show / hide skeleton"), box);
      box.style.display = "none";
    }
  }

  function sTransfer(u) {
    const t = u.transfer, st = store();
    const note = st.notes[u.id] = st.notes[u.id] || "";
    const hint = el("div");
    const ta = el("textarea", { placeholder: "Your 10-minute answer…", oninput: () => { st.notes[u.id] = ta.value; save(); } });
    ta.value = note;
    rootS.append(el("h3", null, "Transfer problem (10 minutes, a different domain)"), el("div", { class: "ds-req" }, t.req), ta,
      el("div", { class: "row", style: "margin-top:6px" }, el("button", { onclick: () => { hint.innerHTML = ""; hint.append(el("div", { class: "ds-ref" }, t.hint)); } }, "Show hint")), hint);
    rootS.append(el("div", { class: "ds-warn", style: "margin-top:14px" }, "Then, still on Day 5: without looking, redo the key decision of the PREVIOUS unit on a fresh mini-requirement (e.g. 'where does each piece of logic go?'). Retrieval, not rereading, builds the skill."));
  }

  window.designStudio = { open: id => { sUnit = id; sView = "unit"; sTab = "learn"; window.hub.showTab("dstudio"); renderStudio(); window.scrollTo(0, 0); } };
  renderMethod();
  renderStudio();
})();
