// Visual kit used by the 🎓 Learn tab lessons (lessons-*.js). Loaded before the lessons and learn.js.
//
// A lesson frame is { t, say, steps, v(box, s, V) }. The player clears `box` and calls v() again for each
// step s = 0 … steps-1, so a frame "animates" by drawing more (or something different) as s grows.
//
// Helpers (all draw into `box`, an HTML element, and return the created element):
//   V.flow(box, nodes, active, o)      pipeline of boxes with arrows. nodes: [{l, s, c}]. Nodes after `active` are dimmed.
//   V.mem(box, segs, cap, o)           stacked memory bar. segs: [{l, v, c}], cap = capacity, o.unit (default "GB").
//   V.grid(box, rows, cols, fn, o)     cell grid. fn(r, c) → {t, c, o, b, title} | null. o: {rowLabels, colLabels, cell, gap}.
//   V.bars(box, items, o)              horizontal bars. items: [{l, v, c, note}]. o: {unit, max, digits}.
//   V.gantt(box, lanes, items, o)      timeline. lanes: ["GPU", …]; items: [{lane, x, w, l, c}]. o: {T, tick, unit, marks:[{x,l}]}.
//   V.roof(box, o)                     roofline. o: {peak (TFLOP/s), bw (TB/s), pts:[{ai, l, c}], xmin, xmax}.
//   V.lab(box, inputs, compute)        slider lab. inputs: [{id, l, min, max, step, v, unit, opts:[[value,label]]}];
//                                      compute(vals, out) draws into `out` on every change.
//   V.tokens(box, toks, o)             token chips. toks: strings or {t, id, c, on, dim}.
//   V.vec(box, arr, o)                 vector heat strip. o: {label, nums, digits, max}.
//   V.cmp(box, cols)                   side-by-side cards. cols: [{h, c, items:[…], foot}].
//   V.steps(box, list, active)         numbered list; items < active get ✓, item == active is highlighted.
//   V.callout(box, html, kind)         kind: "key" (default) | "warn" | "ok".
//   V.kv(box, rows)                    two-column table: [[key, value], …].
//   V.code(box, text)                  code block.
//   V.html(box, html)                  raw HTML paragraph.
//   V.row(box) / V.col(box)            flex containers to place several visuals side by side / stacked.
// Low-level SVG: V.svg(box, w, h) → svg;  V.s(parent, tag, attrs, text);  V.text(svg, x, y, str, o);
//   V.rbox(svg, x, y, w, h, label, o{c, sub, on, dim, fs});  V.arrow(svg, x1, y1, x2, y2, o{c, dash, label}).
// Animation inside a frame: V.tick(box, ms, fn) — interval that the player stops when the frame changes.
// Numbers: V.f(n, digits) formats; V.C = palette {blue, orange, green, purple, red, yellow, teal, pink, gray, sky, lime}.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const C = { blue: "#4f9cf9", orange: "#f2994a", green: "#27ae60", purple: "#bb6bd9", red: "#eb5757", yellow: "#e2b93b",
    teal: "#2dd4bf", pink: "#e879a6", gray: "#94a3b8", sky: "#7dd3fc", lime: "#a3e635" };

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props) for (const k of Object.keys(props)) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "style") e.style.cssText = v;
      else if (k === "text") e.textContent = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const k of kids.flat()) {
      if (k == null || k === false) continue;
      e.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
    return e;
  }
  const add = (box, node) => { box.append(node); return node; };
  const f = (n, d) => {
    if (n == null || !isFinite(n)) return "–";
    const dd = d == null ? (Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2) : d;
    return Number(n).toLocaleString("en-US", { maximumFractionDigits: dd, minimumFractionDigits: 0 });
  };

  // ── SVG ───────────────────────────────────────────────
  let svgId = 0;
  function svg(box, w, hh) {
    const e = document.createElementNS(NS, "svg");
    e.setAttribute("viewBox", "0 0 " + w + " " + hh);
    e.setAttribute("class", "lk-svg");
    e.style.cssText = "width:100%;max-width:" + w + "px;height:auto";
    e._id = "lk" + (++svgId);
    e._mk = {};
    e._defs = s(e, "defs", {});
    box.append(e);
    return e;
  }
  function s(parent, tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k of Object.keys(attrs)) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = String(text);
    parent.append(e);
    return e;
  }
  function text(sv, x, y, str, o) {
    o = o || {};
    const t = s(sv, "text", { x, y, "text-anchor": o.anchor || "middle", "dominant-baseline": "middle",
      "font-size": o.size || 13, "font-weight": o.weight || 400, opacity: o.opacity }, str);
    t.style.cssText = "fill:" + (o.color || "currentColor");
    return t;
  }
  function marker(sv, color) {
    if (sv._mk[color]) return sv._mk[color];
    const id = sv._id + "m" + Object.keys(sv._mk).length;
    const m = s(sv._defs, "marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
    const p = s(m, "path", { d: "M0,0 L10,5 L0,10 z" });
    p.style.cssText = "fill:" + color;
    sv._mk[color] = id;
    return id;
  }
  function arrow(sv, x1, y1, x2, y2, o) {
    o = o || {};
    const c = o.c || C.gray;
    const l = s(sv, "line", { x1, y1, x2, y2, "marker-end": "url(#" + marker(sv, c) + ")", "stroke-dasharray": o.dash ? "5 4" : null });
    l.style.cssText = "stroke:" + c + ";stroke-width:" + (o.w || 2);
    if (o.label) text(sv, (x1 + x2) / 2, (y1 + y2) / 2 - 9, o.label, { size: 11, color: c });
    return l;
  }
  function rbox(sv, x, y, w, hh, label, o) {
    o = o || {};
    const c = o.c || C.blue;
    const g = s(sv, "g", { opacity: o.dim ? 0.28 : 1 });
    const r = s(g, "rect", { x, y, width: w, height: hh, rx: o.r == null ? 8 : o.r });
    r.style.cssText = "fill:" + c + ";fill-opacity:" + (o.on ? 0.38 : 0.14) + ";stroke:" + c + ";stroke-width:" + (o.on ? 3 : 1.5);
    if (label != null) text(g, x + w / 2, y + hh / 2 - (o.sub ? 8 : 0), label, { size: o.fs || 13, weight: 600 });
    if (o.sub) text(g, x + w / 2, y + hh / 2 + 10, o.sub, { size: 11, opacity: 0.8 });
    return g;
  }

  // ── HTML visuals ──────────────────────────────────────
  function flow(box, nodes, active, o) {
    o = o || {};
    const wrap = h("div", { class: "lk-flow" + (o.vertical ? " v" : "") });
    nodes.forEach((n, i) => {
      if (i) wrap.append(h("span", { class: "lk-ar" + (active != null && i > active ? " dim" : "") }, o.vertical ? "↓" : "→"));
      const st = active == null ? "" : i < active ? " done" : i === active ? " on" : " dim";
      wrap.append(h("div", { class: "lk-node" + st, style: "--c:" + (n.c || C.blue) }, h("b", null, n.l), n.s ? h("small", null, n.s) : null));
    });
    return add(box, wrap);
  }
  function mem(box, segs, cap, o) {
    o = o || {};
    const unit = o.unit == null ? "GB" : o.unit;
    const total = segs.reduce((a, x) => a + Math.max(0, x.v), 0);
    const max = Math.max(cap || 0, total) || 1;
    const wrap = h("div", { class: "lk-mem" });
    if (o.title) wrap.append(h("div", { class: "lk-cap" }, o.title));
    const bar = h("div", { class: "lk-membar" });
    segs.forEach(x => {
      if (x.v <= 0) return;
      bar.append(h("div", { class: "seg", title: x.l + ": " + f(x.v) + " " + unit,
        style: "width:" + (100 * x.v / max) + "%;--c:" + (x.c || C.blue) }, 100 * x.v / max > 9 ? x.l : ""));
    });
    if (cap) {
      bar.append(h("div", { class: "capline", style: "left:" + (100 * cap / max) + "%" }, h("span", { class: cap / max > 0.7 ? "r" : null }, "capacity " + f(cap) + " " + unit)));
      if (total > cap) bar.append(h("div", { class: "over", style: "left:" + (100 * cap / max) + "%;width:" + (100 * (total - cap) / max) + "%" }));
    }
    wrap.append(bar);
    const lg = h("div", { class: "lk-legend" });
    segs.forEach(x => lg.append(h("span", null, h("i", { style: "background:" + (x.c || C.blue) }), x.l + " ", h("b", null, f(x.v) + " " + unit))));
    if (cap) lg.append(h("span", { class: total > cap ? "bad" : "good" }, total > cap
      ? "✗ over by " + f(total - cap) + " " + unit
      : "✓ free " + f(cap - total) + " " + unit));
    wrap.append(lg);
    return add(box, wrap);
  }
  function grid(box, rows, cols, fn, o) {
    o = o || {};
    const cell = o.cell || 30;
    const hasR = !!o.rowLabels, hasC = !!o.colLabels;
    const g = h("div", { class: "lk-grid", style: "grid-template-columns:" + (hasR ? "auto " : "") + "repeat(" + cols + "," + cell + "px);gap:" + (o.gap == null ? 3 : o.gap) + "px" });
    if (hasC) {
      if (hasR) g.append(h("span"));
      for (let c = 0; c < cols; c++) g.append(h("span", { class: "lbl col" }, o.colLabels[c] == null ? "" : o.colLabels[c]));
    }
    for (let r = 0; r < rows; r++) {
      if (hasR) g.append(h("span", { class: "lbl row" }, o.rowLabels[r] == null ? "" : o.rowLabels[r]));
      for (let c = 0; c < cols; c++) {
        const v = fn(r, c) || {};
        g.append(h("span", { class: "cell", title: v.title || null,
          style: "height:" + cell + "px;background:" + (v.c || "var(--panel2)") + ";opacity:" + (v.o == null ? 1 : v.o) +
            (v.b ? ";outline:2px solid " + v.b + ";outline-offset:-2px" : "") }, v.t == null ? "" : v.t));
      }
    }
    const wrap = h("div", { class: "lk-gridwrap" }, g);
    if (o.caption) wrap.append(h("div", { class: "lk-cap" }, o.caption));
    return add(box, wrap);
  }
  function bars(box, items, o) {
    o = o || {};
    const max = o.max || Math.max(...items.map(x => x.v), 1e-9);
    const wrap = h("div", { class: "lk-bars" });
    items.forEach(x => wrap.append(h("div", { class: "lk-barrow" },
      h("span", { class: "l" }, x.l),
      h("span", { class: "track" }, h("span", { class: "fill", style: "width:" + Math.max(0.5, Math.min(100, 100 * x.v / max)) + "%;background:" + (x.c || C.blue) })),
      h("span", { class: "v" }, f(x.v, o.digits) + (o.unit ? " " + o.unit : "") + (x.note ? " · " + x.note : "")))));
    return add(box, wrap);
  }
  function gantt(box, lanes, items, o) {
    o = o || {};
    const W = 760, LW = 110, LH = 34, top = o.marks ? 26 : 8;
    const T = o.T || Math.max(...items.map(x => x.x + x.w), 1);
    const H = top + lanes.length * LH + 26;
    const sv = svg(box, W, H);
    const X = x => LW + (W - LW - 10) * x / T;
    lanes.forEach((l, i) => {
      text(sv, LW - 8, top + i * LH + LH / 2, l, { anchor: "end", size: 12, weight: 600 });
      const bg = s(sv, "rect", { x: LW, y: top + i * LH + 3, width: W - LW - 10, height: LH - 6, rx: 4 });
      bg.style.cssText = "fill:currentColor;fill-opacity:.05";
    });
    items.forEach(it => {
      const li = typeof it.lane === "number" ? it.lane : lanes.indexOf(it.lane);
      const x = X(it.x), w = Math.max(2, X(it.x + it.w) - X(it.x)), y = top + li * LH + 5;
      const r = s(sv, "rect", { x, y, width: w, height: LH - 10, rx: 4 });
      r.style.cssText = "fill:" + (it.c || C.blue) + ";fill-opacity:" + (it.o == null ? 0.75 : it.o);
      if (it.l && w > it.l.length * 6.5) text(sv, x + w / 2, y + (LH - 10) / 2, it.l, { size: 11, color: "#fff", weight: 600 });
    });
    const tick = o.tick || niceTick(T);
    for (let t = 0; t <= T + 1e-9; t += tick) {
      text(sv, X(t), H - 10, f(t) + (o.unit && t === 0 ? " " + o.unit : ""), { size: 10, opacity: 0.7 });
    }
    (o.marks || []).forEach(m => {
      const l = s(sv, "line", { x1: X(m.x), x2: X(m.x), y1: 14, y2: H - 20, "stroke-dasharray": "4 3" });
      l.style.cssText = "stroke:" + (m.c || C.red) + ";stroke-width:1.5";
      text(sv, X(m.x), 10, m.l, { size: 11, color: m.c || C.red, weight: 600 });
    });
    return sv;
  }
  function niceTick(T) { const p = Math.pow(10, Math.floor(Math.log10(T / 5))); const m = T / 5 / p; return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10); }

  function roof(box, o) {
    const W = 640, H = 340, L = 60, B = 40, R = 20, T = 20;
    const peak = o.peak, bw = o.bw, xmin = o.xmin || 1, xmax = o.xmax || 4096;
    const ymax = peak * 2, ymin = Math.min(xmin * bw, peak) / 2;
    const sv = svg(box, W, H);
    const lx = v => L + (W - L - R) * Math.log2(v / xmin) / Math.log2(xmax / xmin);
    const ly = v => H - B - (H - B - T) * Math.log2(v / ymin) / Math.log2(ymax / ymin);
    const ax = s(sv, "path", { d: "M" + L + "," + T + " V" + (H - B) + " H" + (W - R) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    for (let v = xmin; v <= xmax; v *= 4) text(sv, lx(v), H - B + 14, f(v), { size: 10, opacity: 0.7 });
    text(sv, (L + W) / 2, H - 8, "arithmetic intensity (FLOP per byte moved) — log scale", { size: 11, opacity: 0.8 });
    const ridge = peak / bw;
    const pts = [];
    for (let i = 0; i <= 80; i++) { const ai = xmin * Math.pow(xmax / xmin, i / 80); pts.push(lx(ai) + "," + ly(Math.min(peak, ai * bw))); }
    const line = s(sv, "polyline", { points: pts.join(" ") });
    line.style.cssText = "fill:none;stroke:" + C.orange + ";stroke-width:3";
    const mx = lx(Math.max(xmin * 1.5, ridge / 8)), my = ly(Math.max(xmin * 1.5, ridge / 8) * bw), roomL = mx - L > 190;
    text(sv, roomL ? mx - 10 : mx + 10, my - (roomL ? 14 : 22), "memory-bound: " + f(bw) + " TB/s × AI", { size: 11, color: C.orange, anchor: roomL ? "end" : "start" });
    text(sv, lx(Math.min(xmax / 1.5, ridge * 4)), ly(peak) - 12, "compute-bound: " + f(peak) + " TFLOP/s", { size: 11, color: C.orange });
    const rl = s(sv, "line", { x1: lx(ridge), x2: lx(ridge), y1: ly(peak), y2: H - B, "stroke-dasharray": "4 3" });
    rl.style.cssText = "stroke:" + C.gray;
    text(sv, lx(ridge), H - B - 10, "ridge ≈ " + f(ridge, 0), { size: 11, color: C.gray });
    text(sv, 14, (T + H - B) / 2, "TFLOP/s", { size: 11, opacity: 0.8 }).setAttribute("transform", "rotate(-90 14 " + (T + H - B) / 2 + ")");
    (o.pts || []).forEach(p => {
      const y = Math.min(peak, p.ai * bw);
      const c = s(sv, "circle", { cx: lx(p.ai), cy: ly(y), r: 7 });
      c.style.cssText = "fill:" + (p.c || C.blue) + ";stroke:#fff;stroke-width:1.5";
      text(sv, lx(p.ai), ly(y) + (p.below ? 18 : -16), p.l + " (" + f(y) + ")", { size: 11, color: p.c || C.blue, weight: 600 });
    });
    return sv;
  }

  function lab(box, inputs, compute) {
    const vals = {};
    const wrap = h("div", { class: "lk-lab" });
    const ctr = h("div", { class: "lk-ctr" });
    const out = h("div", { class: "lk-out" });
    const run = () => { out.innerHTML = ""; try { compute(Object.assign({}, vals), out); } catch (e) { out.append(h("div", { class: "lk-call warn" }, "Lab error: " + e.message)); } };
    inputs.forEach(inp => {
      vals[inp.id] = inp.v;
      let ctl, show = h("b", null, "");
      const upd = v => { show.textContent = (inp.opts ? (inp.opts.find(o => String(o[0]) === String(v)) || [v, v])[1] : f(Number(v), 4)) + (inp.unit ? " " + inp.unit : ""); };
      if (inp.opts) {
        ctl = h("select", null, inp.opts.map(o => h("option", { value: o[0] }, o[1])));
        ctl.value = String(inp.v);
        show = h("b", null, "");
      } else {
        ctl = h("input", { type: "range", min: inp.min, max: inp.max, step: inp.step || 1 });
        ctl.value = inp.v;
      }
      ctl.addEventListener("input", () => {
        const raw = ctl.value, n = Number(raw);
        vals[inp.id] = raw !== "" && !isNaN(n) ? n : raw;
        if (!inp.opts) upd(raw);
        run();
      });
      if (!inp.opts) upd(inp.v);
      ctr.append(h("label", null, h("span", null, inp.l), ctl, inp.opts ? null : show));
    });
    wrap.append(ctr, out);
    add(box, wrap);
    run();
    return wrap;
  }
  function tokens(box, toks, o) {
    o = o || {};
    const wrap = h("div", { class: "lk-toks" });
    toks.forEach(t => {
      const x = typeof t === "string" ? { t } : t;
      wrap.append(h("span", { class: "lk-tok" + (x.on ? " on" : "") + (x.dim ? " dim" : ""), style: "--c:" + (x.c || C.blue) },
        h("span", null, x.t.replace(/ /g, "·")), x.id != null ? h("small", null, x.id) : null));
    });
    return add(box, wrap);
  }
  function vec(box, arr, o) {
    o = o || {};
    const max = o.max || Math.max(...arr.map(Math.abs), 1e-9);
    const wrap = h("div", { class: "lk-vec" });
    if (o.label) wrap.append(h("span", { class: "lbl" }, o.label));
    arr.forEach(v => {
      const a = Math.min(1, Math.abs(v) / max);
      wrap.append(h("span", { class: "c", title: f(v, 3), style: "background:" + (v >= 0 ? "rgba(235,87,87," : "rgba(79,156,249,") + (0.15 + 0.85 * a) + ")" },
        o.nums ? f(v, o.digits == null ? 1 : o.digits) : ""));
    });
    return add(box, wrap);
  }
  function cmp(box, cols) {
    const wrap = h("div", { class: "lk-cmp" });
    cols.forEach(c => wrap.append(h("div", { class: "lk-card", style: "--c:" + (c.c || C.blue) },
      h("h4", null, c.h), c.items ? h("ul", null, c.items.map(i => h("li", { html: i }))) : null, c.foot ? h("div", { class: "foot", html: c.foot }) : null)));
    return add(box, wrap);
  }
  function steps(box, list, active) {
    const ol = h("ol", { class: "lk-steps" });
    list.forEach((x, i) => ol.append(h("li", { class: active == null ? "" : i < active ? "done" : i === active ? "on" : "dim", html: x })));
    return add(box, ol);
  }
  const callout = (box, html, kind) => add(box, h("div", { class: "lk-call " + (kind || "key"), html }));
  const kv = (box, rows) => add(box, h("table", { class: "lk-kv" }, rows.map(r => h("tr", null, h("td", { html: String(r[0]) }), h("td", { html: String(r[1]) })))));
  const code = (box, t) => add(box, h("pre", { class: "lk-code" }, t));
  const html = (box, t) => add(box, h("p", { class: "lk-p", html: t }));
  const row = box => add(box, h("div", { class: "lk-row" }));
  const col = box => add(box, h("div", { class: "lk-colw" }));
  function tick(box, ms, fn) {
    box._lkTimers = box._lkTimers || [];
    let n = 0;
    box._lkTimers.push(setInterval(() => { try { fn(n++); } catch (e) { stop(box); } }, ms));
  }
  function stop(box) { (box._lkTimers || []).forEach(clearInterval); box._lkTimers = []; }

  const css = `
  .lk-svg{display:block;margin:6px auto;color:var(--text,inherit)}
  .lk-flow{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px;margin:8px 0}
  .lk-flow.v{flex-direction:column;align-items:flex-start}
  .lk-node{border:2px solid var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);border-radius:10px;padding:8px 12px;min-width:84px;transition:all .35s}
  .lk-node b{display:block;font-size:14px}.lk-node small{display:block;font-size:12px;opacity:.85;margin-top:2px}
  .lk-node.on{background:color-mix(in srgb,var(--c) 40%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--c) 30%,transparent);transform:translateY(-2px)}
  .lk-node.dim{opacity:.25}.lk-node.done{opacity:.75}
  .lk-ar{align-self:center;color:var(--muted);font-size:20px;transition:opacity .35s}.lk-ar.dim{opacity:.2}
  .lk-mem{margin:10px 0}
  .lk-membar{position:relative;display:flex;height:40px;border-radius:8px;background:var(--panel2);overflow:visible;border:1px solid var(--border)}
  .lk-membar .seg{background:color-mix(in srgb,var(--c) 70%,transparent);border-right:2px solid var(--panel);color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap;transition:width .4s}
  .lk-membar .seg:first-child{border-radius:7px 0 0 7px}
  .lk-membar .capline{position:absolute;top:-8px;bottom:-8px;border-left:3px dashed var(--text,#fff);margin-left:-3px}
  .lk-membar .capline span{position:absolute;top:-18px;left:4px;font-size:11px;white-space:nowrap;color:var(--muted)}.lk-membar .capline span.r{left:auto;right:4px}
  .lk-mem{margin-top:22px}
  .lk-membar .over{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(45deg,rgba(235,87,87,.55) 0 6px,transparent 6px 12px)}
  .lk-legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;margin-top:8px}
  .lk-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
  .lk-legend .bad{color:#eb5757;font-weight:700}.lk-legend .good{color:#27ae60;font-weight:700}
  .lk-gridwrap{overflow-x:auto;margin:8px 0}
  .lk-grid{display:inline-grid;align-items:center}
  .lk-grid .cell{display:flex;align-items:center;justify-content:center;border-radius:4px;font-size:11px;font-weight:600;color:#fff;text-shadow:0 0 3px rgba(0,0,0,.6);transition:all .3s;min-width:0;overflow:hidden}
  .lk-grid .lbl{font-size:11px;color:var(--muted);text-align:center;white-space:nowrap}.lk-grid .lbl.row{text-align:right;padding-right:4px}
  .lk-cap{font-size:12px;color:var(--muted);margin:4px 0}
  .lk-bars{margin:8px 0;display:grid;gap:6px}
  .lk-barrow{display:grid;grid-template-columns:minmax(90px,200px) 1fr minmax(80px,auto);gap:8px;align-items:center;font-size:13px}
  .lk-barrow .track{background:var(--panel2);border-radius:6px;height:18px;overflow:hidden}
  .lk-barrow .fill{display:block;height:100%;border-radius:6px;transition:width .4s}
  .lk-barrow .v{font-weight:600;font-variant-numeric:tabular-nums}
  .lk-lab{border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--panel2);margin:8px 0}
  .lk-ctr{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px 16px;margin-bottom:10px}
  .lk-ctr label{display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:13px;align-items:center}
  .lk-ctr label span{grid-column:1/3;color:var(--muted)}
  .lk-ctr input[type=range]{width:100%}.lk-ctr select{grid-column:1/3}
  .lk-out{min-height:40px}
  .lk-toks{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
  .lk-tok{display:inline-flex;flex-direction:column;align-items:center;border:2px solid var(--c);border-radius:8px;padding:4px 8px;background:color-mix(in srgb,var(--c) 14%,transparent);font-family:ui-monospace,monospace;font-size:14px;transition:all .3s}
  .lk-tok small{font-size:11px;opacity:.75}.lk-tok.on{background:color-mix(in srgb,var(--c) 45%,transparent);transform:translateY(-2px)}.lk-tok.dim{opacity:.3}
  .lk-vec{display:flex;flex-wrap:wrap;gap:2px;align-items:center;margin:4px 0}
  .lk-vec .lbl{font-size:12px;color:var(--muted);margin-right:6px;min-width:60px}
  .lk-vec .c{min-width:26px;height:24px;border-radius:3px;font-size:10px;display:flex;align-items:center;justify-content:center;color:#fff;padding:0 2px}
  .lk-cmp{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:8px 0}
  .lk-card{border:1px solid var(--border);border-top:4px solid var(--c);border-radius:10px;padding:10px 12px;background:var(--panel)}
  .lk-card h4{margin:0 0 6px}.lk-card ul{margin:0 0 0 18px;padding:0}.lk-card li{margin:3px 0;font-size:14px}
  .lk-card .foot{margin-top:8px;font-size:13px;font-weight:600}
  .lk-steps{margin:8px 0 8px 22px;padding:0}.lk-steps li{margin:4px 0;padding:4px 8px;border-radius:6px;transition:all .3s}
  .lk-steps li.on{background:color-mix(in srgb,var(--accent) 22%,transparent);font-weight:600}
  .lk-steps li.done::marker{content:"✓ "}.lk-steps li.dim{opacity:.35}
  .lk-call{border-left:4px solid var(--accent);background:var(--panel2);border-radius:6px;padding:8px 12px;margin:8px 0;font-size:14px}
  .lk-call.warn{border-color:#eb5757}.lk-call.ok{border-color:#27ae60}
  .lk-kv{width:auto!important;border-collapse:collapse;margin:8px 0;font-size:14px}
  .lk-kv td{padding:4px 12px 4px 0;border-bottom:1px solid var(--border)}.lk-kv td:first-child{color:var(--muted)}
  .lk-code{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:10px;overflow-x:auto;font-size:12.5px;line-height:1.45}
  .lk-p{margin:6px 0}
  .lk-row{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}.lk-row>*{flex:1 1 260px;min-width:0}
  .lk-colw{display:flex;flex-direction:column;gap:6px}
  `;
  if (typeof document !== "undefined" && document.head) document.head.append(h("style", null, css));

  window.V = { C, h, f, svg, s, text, arrow, rbox, flow, mem, grid, bars, gantt, roof, lab, tokens, vec, cmp, steps, callout, kv, code, html, row, col, tick, stop };
  window.LESSONS = window.LESSONS || {};
})();
