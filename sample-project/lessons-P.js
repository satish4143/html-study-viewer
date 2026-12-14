// Visual lessons — pillar P (Production: SLOs, benchmarks, observability, Kubernetes, cost, capacity).
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C, K = window.V;

  // ── shared helpers (deterministic, no globals) ─────────────────────────
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const gauss = r => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
  const expo = (r, mean) => -Math.log(Math.max(1e-12, r())) * mean;
  const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  function pct(sorted, p) {
    if (!sorted.length) return 0;
    const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1));
    return sorted[i];
  }
  function niceStep(span) {
    if (!(span > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(span / 5))), m = span / 5 / p;
    return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
  }
  function ln(sv, x1, y1, x2, y2, c, dash, w) {
    const e = K.s(sv, "line", { x1, y1, x2, y2, "stroke-dasharray": dash ? "5 4" : null });
    e.style.cssText = "stroke:" + c + ";stroke-width:" + (w || 1.5);
    return e;
  }
  function rect(sv, x, y, w, h, c, op, rx) {
    const e = K.s(sv, "rect", { x, y, width: Math.max(0, w), height: Math.max(0, h), rx: rx == null ? 2 : rx });
    e.style.cssText = "fill:" + c + ";fill-opacity:" + (op == null ? 0.8 : op);
    return e;
  }
  // TTFT samples (ms): lognormal service time (median 120 ms, spread sigma) + M/M/1-style queue wait at load rho.
  function ttftSamples(sigma, rho, n, seed) {
    const r = rng(seed || 7), out = [];
    const p = Math.max(0, Math.min(0.97, rho));
    for (let i = 0; i < n; i++) {
      const svc = 120 * Math.exp(sigma * gauss(r));
      const wait = r() < p ? expo(r, 120 / (1 - p)) : 0;
      out.push(svc + wait);
    }
    return out.sort((a, b) => a - b);
  }
  // Histogram in SVG. o: {xmax, bins, marks:[{v,l,c}], slo, xl, c, colorOf, w, h}
  function hist(box, xs, o) {
    o = o || {};
    const W = o.w || 680, H = o.h || 230, Lm = 40, Rm = 16, T = o.marks && o.marks.length ? 46 : 14, B = 36;
    const xmax = o.xmax > 0 ? o.xmax : Math.max(1, ...xs);
    const nb = o.bins || 40, bw = xmax / nb, cnt = new Array(nb).fill(0);
    xs.forEach(x => { cnt[Math.max(0, Math.min(nb - 1, Math.floor(x / bw)))]++; });
    const cmax = Math.max(1, ...cnt);
    const sv = K.svg(box, W, H), pw = W - Lm - Rm, ph = H - T - B;
    const X = x => Lm + pw * Math.max(0, Math.min(1, x / xmax));
    if (o.slo != null && o.slo < xmax) {
      rect(sv, X(o.slo), T, X(xmax) - X(o.slo), ph, C.red, 0.08, 0);
      K.text(sv, Math.min(W - 60, X(o.slo) + 6), T + 10, "misses SLO →", { size: 10, color: C.red, anchor: "start" });
    }
    cnt.forEach((c, i) => {
      if (!c) return;
      const hh = ph * c / cmax;
      rect(sv, X(i * bw) + 0.5, T + ph - hh, Math.max(1, pw / nb - 1), hh, o.colorOf ? o.colorOf((i + 0.5) * bw) : (o.c || C.blue), 0.8, 1);
    });
    const ax = K.s(sv, "path", { d: "M" + Lm + "," + T + " V" + (T + ph) + " H" + (W - Rm) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    const st = niceStep(xmax);
    for (let k = 0; k < 60; k++) { const t = k * st; if (t > xmax + 1e-9) break; K.text(sv, X(t), T + ph + 13, K.f(t), { size: 10, opacity: 0.7 }); }
    K.text(sv, Lm + pw / 2, H - 6, (o.xl || "") + "   (last bar = everything beyond the axis)", { size: 11, opacity: 0.8 });
    K.text(sv, 12, T + ph / 2, "count", { size: 10, opacity: 0.7 }).setAttribute("transform", "rotate(-90 12 " + (T + ph / 2) + ")");
    (o.marks || []).forEach((m, i) => {
      const x = X(m.v);
      ln(sv, x, 10 + (i % 3) * 12 + 6, x, T + ph, m.c, true, 2);
      K.text(sv, x, 10 + (i % 3) * 12, m.l, { size: 11, color: m.c, weight: 700, anchor: x > W - 70 ? "end" : x < 70 ? "start" : "middle" });
    });
    return sv;
  }
  // Line chart. series: [{pts:[[x,y]], c, l, dots, area, w}]; o: {xmin,xmax,ymin,ymax,xl,yl,hlines,vlines,bands,pts,w,h,xfmt,yfmt}
  function chart(box, series, o) {
    o = o || {};
    const W = o.w || 680, H = o.h || 260, Lm = 56, Rm = 18, T = 26, B = 40;
    const xmin = o.xmin || 0, xmax = o.xmax == null ? 1 : o.xmax, ymin = o.ymin || 0, ymax = o.ymax == null ? 1 : o.ymax;
    const sv = K.svg(box, W, H), pw = W - Lm - Rm, ph = H - T - B;
    const X = x => Lm + pw * Math.max(0, Math.min(1, (x - xmin) / ((xmax - xmin) || 1)));
    const Y = y => T + ph - ph * Math.max(0, Math.min(1, (y - ymin) / ((ymax - ymin) || 1)));
    (o.bands || []).forEach(b => {
      rect(sv, X(b.x1), T, X(b.x2) - X(b.x1), ph, b.c, 0.12, 0);
      if (b.l) K.text(sv, (X(b.x1) + X(b.x2)) / 2, T + 10, b.l, { size: 10, color: b.c, weight: 600 });
    });
    const xs = o.xstep || niceStep(xmax - xmin), ys = o.ystep || niceStep(ymax - ymin);
    for (let k = 0; k < 60; k++) {
      const t = ymin + k * ys; if (t > ymax + 1e-9) break;
      ln(sv, Lm, Y(t), W - Rm, Y(t), "rgba(148,163,184,.18)", false, 1);
      K.text(sv, Lm - 6, Y(t), o.yfmt ? o.yfmt(t) : K.f(t), { size: 10, opacity: 0.7, anchor: "end" });
    }
    for (let k = 0; k < 60; k++) {
      const t = xmin + k * xs; if (t > xmax + 1e-9) break;
      K.text(sv, X(t), T + ph + 13, o.xfmt ? o.xfmt(t) : K.f(t), { size: 10, opacity: 0.7 });
    }
    const ax = K.s(sv, "path", { d: "M" + Lm + "," + T + " V" + (T + ph) + " H" + (W - Rm) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.45;fill:none";
    if (o.xl) K.text(sv, Lm + pw / 2, H - 8, o.xl, { size: 11, opacity: 0.85 });
    if (o.yl) K.text(sv, 13, T + ph / 2, o.yl, { size: 11, opacity: 0.85 }).setAttribute("transform", "rotate(-90 13 " + (T + ph / 2) + ")");
    (o.hlines || []).forEach(h => {
      ln(sv, Lm, Y(h.y), W - Rm, Y(h.y), h.c, true, 2);
      if (h.l) K.text(sv, W - Rm - 4, Y(h.y) - 9, h.l, { size: 11, color: h.c, weight: 700, anchor: "end" });
    });
    (o.vlines || []).forEach(v => {
      ln(sv, X(v.x), T, X(v.x), T + ph, v.c, true, 2);
      if (v.l) K.text(sv, X(v.x), T - 9, v.l, { size: 11, color: v.c, weight: 700, anchor: X(v.x) > W - 90 ? "end" : X(v.x) < Lm + 60 ? "start" : "middle" });
    });
    series.forEach(sr => {
      if (!sr.pts.length) return;
      const p = sr.pts.map(q => X(q[0]) + "," + Y(q[1])).join(" ");
      if (sr.area) {
        const a = K.s(sv, "polygon", { points: X(sr.pts[0][0]) + "," + Y(ymin) + " " + p + " " + X(sr.pts[sr.pts.length - 1][0]) + "," + Y(ymin) });
        a.style.cssText = "fill:" + sr.c + ";fill-opacity:.18;stroke:none";
      }
      const pl = K.s(sv, "polyline", { points: p, "stroke-dasharray": sr.dash ? "6 4" : null });
      pl.style.cssText = "fill:none;stroke:" + sr.c + ";stroke-width:" + (sr.w || 2.5);
      if (sr.dots) sr.pts.forEach(q => { const c = K.s(sv, "circle", { cx: X(q[0]), cy: Y(q[1]), r: 3.5 }); c.style.cssText = "fill:" + sr.c; });
    });
    let lx = Lm + 8;
    series.filter(sr => sr.l).forEach(sr => {
      rect(sv, lx, 6, 12, 4, sr.c, 1, 1);
      K.text(sv, lx + 16, 8, sr.l, { size: 11, anchor: "start" });
      lx += 26 + sr.l.length * 6.2;
    });
    (o.pts || []).forEach(q => {
      const c = K.s(sv, "circle", { cx: X(q.x), cy: Y(q.y), r: 6 });
      c.style.cssText = "fill:" + q.c + ";stroke:#fff;stroke-width:1.5";
      if (q.l) K.text(sv, X(q.x) + (q.anchor === "end" ? -10 : 10), Y(q.y) - 12, q.l, { size: 11, color: q.c, weight: 700, anchor: q.anchor || "start" });
    });
    return { sv, X, Y };
  }
  // Small dashboard panel: title, latest value, sparkline.
  function panel(parent, title, data, o) {
    o = o || {};
    const W = 220, H = 92, sv = K.svg(parent, W, H);
    sv.style.maxWidth = "220px";
    const bad = o.alert != null && data.length && (o.low ? data[data.length - 1] < o.alert : data[data.length - 1] > o.alert);
    const bg = K.s(sv, "rect", { x: 1, y: 1, width: W - 2, height: H - 2, rx: 8 });
    bg.style.cssText = "fill:" + (bad ? C.red : "currentColor") + ";fill-opacity:" + (bad ? 0.12 : 0.04) + ";stroke:" + (bad ? C.red : "rgba(148,163,184,.4)");
    K.text(sv, 10, 15, title, { size: 11, anchor: "start", opacity: 0.85 });
    const last = data.length ? data[data.length - 1] : 0;
    K.text(sv, W - 10, 15, (o.fmt ? o.fmt(last) : K.f(last)) + (o.unit || ""), { size: 13, anchor: "end", weight: 700, color: bad ? C.red : (o.c || C.blue) });
    const max = Math.max(o.max || 0, ...data, 1e-9), n = o.n || 60;
    const X = i => 10 + (W - 20) * i / Math.max(1, n - 1), Y = v => H - 8 - (H - 36) * Math.max(0, v) / max;
    if (o.alert != null) ln(sv, 10, Y(o.alert), W - 10, Y(o.alert), C.red, true, 1);
    if (data.length > 1) {
      const pl = K.s(sv, "polyline", { points: data.map((v, i) => X(i) + "," + Y(v)).join(" ") });
      pl.style.cssText = "fill:none;stroke:" + (o.c || C.blue) + ";stroke-width:2";
    }
    return sv;
  }

  // ═════════════════════════════ P1 ═════════════════════════════
  L.P1 = {
    min: 45,
    goals: [
      "Read a latency histogram and place p50, p90 and p99 on it",
      "Write a complete SLO: metric + percentile + target + window, per traffic class",
      "Compute an error budget and goodput from raw numbers",
      "Explain why the mean and averaged percentiles mislead"
    ],
    frames: [
      {
        t: "Averages lie: look at the whole distribution",
        say: "2,000 TTFTs from a server at 70% load. Most are fast, a few are terrible. Press ▶ to add the percentile markers.",
        steps: 3,
        v: (box, s, V) => {
          const xs = ttftSamples(0.55, 0.7, 2000, 11);
          const m = avg(xs), p50 = pct(xs, 50), p90 = pct(xs, 90), p99 = pct(xs, 99);
          const marks = [{ v: m, l: "mean " + V.f(m, 0), c: C.yellow }];
          if (s >= 1) marks.push({ v: p50, l: "p50 " + V.f(p50, 0), c: C.green });
          if (s >= 2) marks.push({ v: p90, l: "p90 " + V.f(p90, 0), c: C.orange }, { v: p99, l: "p99 " + V.f(p99, 0), c: C.red });
          hist(box, xs, { xmax: p99 * 1.25, bins: 50, marks, xl: "TTFT (ms)" });
          V.callout(box, [
            "The <b>mean</b> is " + V.f(m, 0) + " ms. It sits where almost nobody actually is — dragged right by the long tail.",
            "<b>p50</b> (median): half the requests are faster than " + V.f(p50, 0) + " ms. The typical user.",
            "<b>p99</b> = " + V.f(p99, 0) + " ms: 1 user in 100 waits this long or longer — that is " + V.f(p99 / m, 1) + "× the mean. A chat user sends dozens of messages a day, so they <b>will</b> hit the tail."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "A percentile is just: sort, then count",
        say: "100 requests sorted from fastest to slowest. p90 is the 90th cell. No formulas, just rank.",
        steps: 4,
        v: (box, s, V) => {
          const all = ttftSamples(0.55, 0.7, 2000, 11);
          const xs = Array.from({ length: 100 }, (_, i) => all[Math.min(1999, Math.floor((i + 0.5) * 20))]);
          const hi = [null, 49, 89, 98][s];
          V.grid(box, 10, 10, (r, c) => {
            const i = r * 10 + c, x = xs[i];
            const col = x < 300 ? C.green : x < 800 ? C.orange : C.red;
            return { t: V.f(x, 0), c: col, o: hi != null && i > hi ? 0.35 : 1, b: i === hi ? "#fff" : null, title: "rank " + (i + 1) };
          }, { cell: 40, caption: "rank 1 (top-left, fastest) → rank 100 (bottom-right, slowest). Values in ms." });
          V.callout(box, [
            "Step 1: sort all latencies. Green < 300 ms, orange < 800 ms, red ≥ 800 ms.",
            "<b>p50</b> = value at rank 50 = " + V.f(xs[49], 0) + " ms. Half of the requests are at or below it.",
            "<b>p90</b> = rank 90 = " + V.f(xs[89], 0) + " ms. Only the last row is slower.",
            "<b>p99</b> = rank 99 = " + V.f(xs[98], 0) + " ms. With 100 samples, p99 rests on ONE request — you need thousands of samples for a stable p99."][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "An SLO has four parts",
        say: "\"Fast\" is not an SLO. Metric + percentile + target + window is. Different traffic classes get different SLOs.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Metric", s: "TTFT, TPOT or E2E", c: C.blue },
            { l: "Percentile", s: "p95 or p99", c: C.purple },
            { l: "Target", s: "< 500 ms", c: C.orange },
            { l: "Window", s: "over 30 days", c: C.green }
          ], s);
          V.callout(box, "Example: <b>p95 TTFT &lt; 500 ms and p95 TPOT &lt; 50 ms, measured over 30 days</b> (for interactive chat).", s === 3 ? "ok" : "key");
          if (s >= 3) V.cmp(box, [
            { h: "Interactive chat", c: C.blue, items: ["p95 TTFT &lt; 500 ms", "p95 TPOT &lt; 50 ms (≈ 20+ tok/s, faster than reading)"], foot: "users stare at the screen" },
            { h: "Agent / tool calls", c: C.purple, items: ["p95 E2E &lt; 3 s", "short outputs; total time matters"], foot: "a program waits, chains add up" },
            { h: "Offline batch", c: C.gray, items: ["job done within 24 h", "maximize tokens per $"], foot: "no latency SLO, cheap capacity (topic P5)" }
          ]);
        }
      },
      {
        t: "Error budget: how much failure you may spend",
        say: "A 99% SLO means 1% of requests may miss it. That 1% is a budget. Incidents spend it; when it's gone, you stop risky releases.",
        steps: 3,
        v: (box, s, V) => {
          const ideal = [[0, 100], [30, 0]];
          const actual = [];
          let rem = 100;
          for (let d = 0; d <= 30; d++) {
            actual.push([d, Math.max(-20, rem)]);
            rem -= 100 / 30 * 0.6 + (d === 12 ? 45 : 0) + (d >= 20 ? 1.5 : 0);
          }
          const series = [{ pts: ideal, c: C.gray, l: "even spend (burn rate 1)", dash: true }];
          if (s >= 1) series.push({ pts: actual, c: C.orange, l: "actual", dots: true });
          chart(box, series, { xmax: 30, ymin: -20, ymax: 100, xl: "day of 30-day window", yl: "budget left (%)",
            hlines: [{ y: 0, c: C.red, l: "budget exhausted" }], vlines: s >= 1 ? [{ x: 12, c: C.red, l: "bad deploy: 45% gone in a day" }] : [] });
          V.kv(box, [["requests / 30 days", "10,000,000"], ["SLO", "99% of requests: TTFT &lt; 500 ms"],
            ["error budget", "1% × 10M = <b>100,000</b> slow requests allowed"]]);
          if (s === 2) V.callout(box, "Budget runs out before day 30 → freeze risky changes, spend effort on reliability. Budget left over → you can ship faster or run hotter (cheaper).", "warn");
        }
      },
      {
        t: "Goodput: count only requests that met the SLO",
        say: "Throughput counts everything. Goodput counts only requests that met every SLO. Tune for goodput.",
        steps: 2,
        v: (box, s, V) => {
          const cfg = [["A: max batch 256", 50, 0.70, C.red], ["B: max batch 64", 40, 0.98, C.green]];
          V.bars(box, cfg.map(c => ({ l: c[0] + " — throughput", v: c[1], c: C.gray })).concat(s >= 1
            ? cfg.map(c => ({ l: c[0] + " — goodput", v: c[1] * c[2], c: c[3], note: V.f(c[2] * 100, 0) + "% met SLO" })) : []), { unit: "req/s", max: 55, digits: 1 });
          V.callout(box, s === 0
            ? "Config A serves 50 req/s, config B only 40. A looks 25% better…"
            : "…but A's big batches push 30% of requests past the TPOT SLO. Goodput: A = 50 × 0.70 = <b>35</b>, B = 40 × 0.98 = <b>39.2</b> req/s. <b>B wins.</b>", s ? "ok" : "key");
        }
      },
      {
        t: "Lab: tail, load and the SLO",
        say: "Move load toward 95%: the median barely moves while p99 explodes. Goodput (chart below) peaks BEFORE full load.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "sig", l: "Tail heaviness (service-time spread σ)", min: 0.1, max: 1.2, step: 0.05, v: 0.5 },
            { id: "load", l: "Load (% of capacity 20 req/s)", min: 0, max: 95, step: 5, v: 60, unit: "%" },
            { id: "slo", l: "TTFT SLO (ms)", min: 100, max: 3000, step: 50, v: 500, unit: "ms" }
          ], (x, out) => {
            const rho = x.load / 100, xs = ttftSamples(x.sig, rho, 2000, 5);
            const p50 = pct(xs, 50), p90 = pct(xs, 90), p99 = pct(xs, 99), m = avg(xs);
            const ok = xs.filter(v => v <= x.slo).length / xs.length, qps = 20 * rho;
            V.kv(out, [["mean / p50", V.f(m, 0) + " / " + V.f(p50, 0) + " ms"], ["p90 / p99", V.f(p90, 0) + " / <b>" + V.f(p99, 0) + "</b> ms"],
              ["meeting SLO", "<b>" + V.f(ok * 100, 1) + "%</b>"], ["throughput → goodput", V.f(qps, 1) + " → <b>" + V.f(qps * ok, 1) + "</b> req/s"]]);
            hist(out, xs, { xmax: Math.max(p99 * 1.2, x.slo * 1.2), bins: 50, slo: x.slo, xl: "TTFT (ms)",
              marks: [{ v: p50, l: "p50", c: C.green }, { v: p99, l: "p99", c: C.red }, { v: x.slo, l: "SLO", c: C.yellow }], h: 200 });
            const gp = [];
            for (let l = 0; l <= 95; l += 5) { const ys = ttftSamples(x.sig, l / 100, 600, 9); gp.push([l, 20 * l / 100 * ys.filter(v => v <= x.slo).length / ys.length]); }
            const best = gp.reduce((a, b) => b[1] > a[1] ? b : a, gp[0]);
            chart(out, [{ pts: gp.map(g => [g[0], 20 * g[0] / 100]), c: C.gray, l: "throughput", dash: true }, { pts: gp, c: C.green, l: "goodput", dots: true }],
              { xmax: 95, ymax: 20, h: 200, xl: "load (%)", yl: "req/s", pts: [{ x: x.load, y: qps * ok, c: C.orange, l: "you" }],
                vlines: [{ x: best[0], c: C.green, l: "goodput peak ≈ " + best[0] + "%" }] });
          });
        }
      },
      {
        t: "Common mistake: averaging percentiles",
        say: "Two replicas. You cannot average their p99s, and the mean hides the sick one. Merge raw samples (or histograms) first.",
        steps: 2,
        v: (box, s, V) => {
          const a = ttftSamples(0.4, 0.3, 1500, 3), b = ttftSamples(0.6, 0.9, 500, 4);
          const all = a.concat(b).sort((x, y) => x - y);
          const pa = pct(a, 99), pb = pct(b, 99), pall = pct(all, 99);
          const items = [{ l: "replica A p99", v: pa, c: C.green }, { l: "replica B p99 (overloaded)", v: pb, c: C.red }];
          if (s >= 1) items.push({ l: "average of the two p99s ✗", v: (pa + pb) / 2, c: C.gray, note: "meaningless" }, { l: "true fleet p99 ✓", v: pall, c: C.orange, note: "from merged samples" });
          V.bars(box, items, { unit: "ms", digits: 0 });
          V.callout(box, s === 0 ? "Replica A gets 75% of traffic and is healthy. Replica B gets 25% and is overloaded."
            : "The true p99 is " + V.f(pall, 0) + " ms, not " + V.f((pa + pb) / 2, 0) + " ms. Prometheus histograms can be summed across replicas before taking a quantile — that is why engines export histograms (topic P3).", s ? "warn" : "key");
        }
      }
    ],
    quiz: [
      { q: "Mean TTFT is 200 ms and p99 TTFT is 4 s. What can you say?", opts: ["Nobody waits more than ~200 ms", "About 1 request in 100 waits 4 s or more", "Half the requests take about 4 s", "The p99 must be a measurement error"], a: 1,
        why: "p99 = 4 s means 1% of requests are at or above 4 s. A long tail barely moves the mean." },
      { q: "10,000,000 requests per 30 days, SLO = 99.9% of requests meet TTFT target. How many slow requests may you 'spend' (error budget)?", num: 10000, tol: 0.01, unit: "requests",
        why: "(1 − 0.999) × 10,000,000 = 10,000." },
      { q: "A config serves 50 req/s and 80% of requests meet all SLOs. Goodput in req/s?", num: 40, tol: 0.01, unit: "req/s",
        why: "Goodput = 50 × 0.80 = 40 req/s. The other 10 req/s are served but count as failures." },
      { q: "Why tune for goodput instead of throughput?", opts: ["Goodput is easier to measure", "It counts only requests that met the SLO, so it penalizes configs that are fast on average but fail users", "Throughput ignores output tokens", "Goodput is always higher"], a: 1,
        why: "Bigger batches raise throughput but can push the tail past the SLO; goodput catches that." }
    ],
    build: {
      task: "Write slo_report.py: turn raw latencies into percentiles, SLO attainment, goodput and error-budget use.",
      steps: [
        "Generate 100k fake TTFTs: lognormal service time + an exponential queue wait for some requests.",
        "Print mean, p50, p90, p99 with numpy.percentile.",
        "Compute % meeting a 500 ms SLO, throughput and goodput over a 10-minute window.",
        "Compute the error budget for a 99% SLO and how much of it was used; also print p99 per minute to see how noisy windows are."
      ],
      code: `import numpy as np

rng = np.random.default_rng(0)
N, WINDOW_S, SLO_MS, TARGET = 100_000, 600, 500.0, 0.99
svc = 120 * rng.lognormal(0.0, 0.5, N)                       # service time, ms
load = 0.7                                                   # M/M/1-ish: 70% of requests queue
wait = np.where(rng.random(N) < load, rng.exponential(120 / (1 - load), N), 0.0)
ttft = svc + wait
arrive = np.sort(rng.uniform(0, WINDOW_S, N))                # arrival time, s

p50, p90, p99 = np.percentile(ttft, [50, 90, 99])
print(f"mean {ttft.mean():.0f}  p50 {p50:.0f}  p90 {p90:.0f}  p99 {p99:.0f} ms")

ok = ttft <= SLO_MS
print(f"meets SLO: {ok.mean():.2%}")
print(f"throughput {N / WINDOW_S:.1f} req/s, goodput {ok.sum() / WINDOW_S:.1f} req/s")

budget = (1 - TARGET) * N
used = (~ok).sum()
print(f"error budget {budget:.0f} slow requests, used {used} = {used / budget:.0%}")
if used > budget:
    print("budget exhausted -> freeze risky releases, fix the tail")

minute = (arrive // 60).astype(int)
per_min = [np.percentile(ttft[minute == m], 99) for m in range(WINDOW_S // 60)]
print("p99 per minute:", [round(x) for x in per_min])`,
      check: "p99 is several times the mean; meets-SLO is well under 99%, so the budget-used line prints far above 100% at 70% load. Lower load to 0.4 and watch it drop."
    },
    misc: [
      "Percentile definitions differ (nearest-rank vs interpolated). They agree on large samples; on small samples p99 is noisy. Rule of thumb: you need at least ~100/(1−p) samples per window, e.g. ≥ 10,000 for a trustworthy p99.",
      "SLO vs SLA vs SLI: the SLI is the measured number (p95 TTFT this hour), the SLO is your internal target, and the SLA is the contractual promise (usually looser, with money attached).",
      "Measure from where the user sits. Server-side TTFT excludes network and client queueing; the gateway or client view is what the user experiences. Streaming makes TTFT and TPOT separate SLIs, while non-streaming APIs only have E2E = TTFT + TPOT × (n_out − 1).",
      "Goodput (DistServe, 2024) is the maximum request rate at which a target fraction (e.g., 90%) of requests meet both the TTFT and TPOT SLO. Disaggregation (prefill vs decode workers) is justified by goodput, not by raw throughput.",
      "Interview nuance: queueing theory says latency grows like 1/(1 − utilization). That's why p99 explodes near full load and why you keep headroom (topic P6)."
    ]
  };

  // ═════════════════════════════ P2 ═════════════════════════════
  // A request takes 1 s, unless it overlaps a server stall [4, 7): then it finishes after the stall.
  function finishAt(start, stall) {
    if (!stall) return start + 1;
    if (start + 1 <= 4 || start >= 7) return start + 1;
    return start < 4 ? 7 + (1 - (4 - start)) : 8;
  }
  function closedLoop(users, stall, T) {
    const items = [];
    for (let u = 0; u < users; u++) {
      let t = u * 0.3;
      while (t < T) { const f = finishAt(t, stall); items.push({ lane: u, x: t, w: f - t }); t = f + 0.2; }
    }
    return items;
  }
  function openLoop(qps, stall, T, seed) {
    const r = rng(seed), items = [], ends = [];
    let t = expo(r, 1 / qps);
    while (t < T) {
      const f = finishAt(t, stall);
      let lane = ends.findIndex(e => e <= t);
      if (lane < 0) { lane = Math.min(ends.length, 7); }
      ends[lane] = f;
      items.push({ lane, x: t, w: f - t });
      t += expo(r, 1 / qps);
    }
    return items;
  }
  // Stylized queueing curve used in the knee frame and lab: p99 TTFT = base × (1 + c·ρ/(1−ρ)).
  const p99At = (q, mu, base, c) => { const rho = Math.min(0.995, q / mu); return base * (1 + c * rho / (1 - rho)); };
  function maxQpsUnderSlo(mu, base, c, slo) {
    if (slo <= base) return 0;
    const r = (slo / base - 1) / c;
    return mu * Math.min(0.995, r / (1 + r));
  }

  L.P2 = {
    min: 50,
    goals: [
      "Choose open-loop (fixed arrival rate) vs closed-loop (fixed concurrency) load and explain coordinated omission",
      "Design a reproducible benchmark: dataset, warm-up, seeds, sweep, percentiles, versions",
      "Read a latency-vs-throughput curve and find the knee and the max QPS under an SLO"
    ],
    frames: [
      {
        t: "Closed loop vs open loop",
        say: "Closed loop: N users, each waits for its answer before sending again. Open loop: requests arrive on a clock (Poisson), no matter what.",
        steps: 2,
        v: (box, s, V) => {
          const T = 12, stall = s === 1;
          const cl = closedLoop(3, stall, T), op = openLoop(2.5, stall, T, 21);
          const hold = V.col(box);
          const draw = now => {
            hold.innerHTML = "";
            const clip = it => it.x < now ? [{ lane: it.lane, x: it.x, w: Math.max(0.05, Math.min(it.w, now - it.x)), c: finishAt(it.x, stall) - it.x > 1.01 ? C.red : C.blue }] : [];
            const marks = [{ x: now, l: "t = " + V.f(now, 1) + " s", c: C.yellow }];
            if (stall) marks.push({ x: 4, l: "stall", c: C.red }, { x: 7, l: "", c: C.red });
            V.html(hold, "<b>Closed loop</b> — 3 virtual users, send → wait → think 0.2 s → send");
            V.gantt(hold, ["user 1", "user 2", "user 3"], [].concat(...cl.map(clip)), { T, unit: "s", tick: 2, marks });
            V.html(hold, "<b>Open loop</b> — Poisson arrivals at 2.5 req/s (each row = an in-flight slot)");
            const lanes = Array.from({ length: 1 + Math.max(0, ...op.map(i => i.lane)) }, (_, i) => "slot " + (i + 1));
            V.gantt(hold, lanes, [].concat(...op.map(clip)), { T, unit: "s", tick: 2, marks });
          };
          draw(T);
          if (stall) {
            const bc = cl.filter(i => i.w > 1.01).length, bo = op.filter(i => i.w > 1.01).length;
            V.callout(box, "Server stalls 3 s. Closed loop: only <b>" + bc + " of " + cl.length + "</b> requests (" + V.f(100 * bc / cl.length, 0) + "%) are slow — the users simply stopped sending. Open loop: <b>" + bo + " of " + op.length +
              "</b> (" + V.f(100 * bo / op.length, 0) + "%). Closed loop hides the stall: <b>coordinated omission</b>.", "warn");
          } else V.callout(box, "Real users don't wait for each other — traffic arrives on its own clock. Use open loop (fixed QPS) to measure latency; closed loop is fine for 'max throughput' tests.");
          V.tick(box, 450, n => draw(Math.min(T, 0.5 + ((n * 0.5) % T))));
        }
      },
      {
        t: "A benchmark you can trust: five stages",
        say: "Same dataset, same seed, warm-up discarded, a sweep (not one point), percentiles and the full environment in the report.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Dataset", s: "real length mix, fixed seed", c: C.blue },
            { l: "Warm-up", s: "discard first ~1 min", c: C.gray },
            { l: "Sweep", s: "QPS 1, 2, 4, 8 …", c: C.purple },
            { l: "Measure", s: "TTFT/TPOT/E2E p50-p99, goodput", c: C.orange },
            { l: "Report", s: "GPU, versions, flags", c: C.green }
          ], s);
          const notes = [
            ["What", "Prompts sampled from production logs or a public chat set (e.g., ShareGPT-like). Same file + seed every run."],
            ["Why warm-up", "First requests pay for CUDA-graph capture, allocator growth, cold prefix cache. They aren't steady state."],
            ["Why a sweep", "One load level tells you nothing about the knee. Sweep request rate (open loop) or concurrency."],
            ["What to record", "Per request: send time, first-token time, every token time. Compute percentiles AFTER the run."],
            ["Must state", "Hardware + count, driver/CUDA, engine version + flags, model + dtype, workload, arrival pattern, repeats."]
          ];
          V.kv(box, notes.slice(0, s + 1));
          V.grid(box, 3, 8, (r, c) => ({ c: [C.blue, C.purple, C.green][r], o: s >= 2 ? 0.35 + 0.08 * c : 0.15, t: s >= 2 ? (r === 0 ? [1, 2, 4, 6, 8, 10, 12, 16][c] : "") : "" }),
            { rowLabels: ["QPS", "run 1", "run 2"], cell: 34, caption: "sweep × repeats: each cell is one measured run (repeat to see run-to-run noise)" });
        }
      },
      {
        t: "Realistic lengths, not fixed ones",
        say: "Fixed 256-token outputs make every request identical. Real outputs vary widely and stop at EOS. The mix changes batching and the tail.",
        steps: 2,
        v: (box, s, V) => {
          const r = rng(31);
          const real = Array.from({ length: 3000 }, () => Math.min(2048, Math.max(1, Math.round(220 * Math.exp(0.9 * gauss(r))))));
          const xs = s === 0 ? new Array(3000).fill(256) : real;
          const srt = real.slice().sort((a, b) => a - b);
          hist(box, xs, { xmax: 2100, bins: 50, c: s ? C.green : C.gray, xl: "output tokens per request",
            marks: s ? [{ v: pct(srt, 50), l: "p50 " + pct(srt, 50), c: C.green }, { v: pct(srt, 99), l: "p99 " + pct(srt, 99), c: C.red }] : [{ v: 256, l: "all 256", c: C.gray }] });
          V.callout(box, s === 0 ? "<code>--ignore-eos</code> + fixed length: every request finishes together. Batching looks perfect; nothing like production."
            : "Real mix (lognormal): p50 " + pct(srt, 50) + ", p99 " + pct(srt, 99) + " tokens. Long requests hold KV memory and slots for a long time → queueing and tail latency you'd never see with fixed lengths.", s ? "ok" : "warn");
        }
      },
      {
        t: "Sweep the load: find the knee",
        say: "At low QPS latency is flat. Near capacity, queueing makes it explode. The knee is your operating point; the SLO line gives max QPS.",
        steps: 3,
        v: (box, s, V) => {
          const mu = 10, base = 250, c = 1.5, slo = 1000;
          const pts = [], tp = [];
          for (let q = 0.5; q <= 9.6; q += 0.5) { pts.push([q, p99At(q, mu, base, c)]); tp.push([q, q * 300]); }
          const shown = s === 0 ? pts.filter(p => p[0] <= 5) : pts;
          const qmax = maxQpsUnderSlo(mu, base, c, slo);
          const rw = V.row(box);
          chart(rw, [{ pts: shown, c: C.orange, l: "p99 TTFT", dots: true }], {
            xmax: 10, ymax: 3000, xl: "offered load (req/s)", yl: "p99 TTFT (ms)", h: 250,
            hlines: s >= 2 ? [{ y: slo, c: C.red, l: "SLO 1,000 ms" }] : [],
            vlines: s >= 2 ? [{ x: qmax, c: C.green, l: "max ≈ " + V.f(qmax, 1) + " req/s" }] : [],
            bands: s >= 1 ? [{ x1: 7, x2: 10, c: C.red, l: "past the knee" }] : [] });
          if (s >= 1) chart(rw, [{ pts: tp, c: C.blue, l: "output tok/s", dots: true }], { xmax: 10, ymax: 3000, xl: "offered load (req/s)", yl: "tok/s", h: 250 });
          V.callout(box, ["Low load: latency ≈ the bare cost of prefill. Adding QPS is almost free.",
            "Throughput keeps rising linearly to capacity (10 req/s), but latency grows like 1/(1 − utilization). Past the knee you buy a little throughput with a lot of latency.",
            "Operate at the largest QPS whose p99 still meets the SLO: here ≈ " + V.f(qmax, 1) + " req/s = " + V.f(qmax / mu * 100, 0) + "% of capacity. Report goodput at that point."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: one row of a report",
        say: "Llama-3-8B, BF16, one H100 SXM, Poisson arrivals at 4 req/s. Illustrative numbers — but every field is one you must state.",
        steps: 2,
        v: (box, s, V) => {
          const rw = V.row(box);
          const a = V.col(rw), b = V.col(rw);
          V.kv(a, [["hardware", "1× H100 SXM 80 GB, driver + CUDA version"], ["engine", "vLLM x.y.z, flags (max-num-seqs, chunked prefill…)"], ["model", "Llama-3-8B-Instruct, BF16"],
            ["workload", "1,000 chat prompts, seed 0, input p50 400 / output p50 250 tok"], ["arrivals", "Poisson, 4 req/s, 60 s warm-up discarded"], ["repeats", "3 runs, report median run"]]);
          if (s >= 1) {
            V.kv(b, [["TTFT p50 / p99", "85 / 310 ms"], ["TPOT p50 / p99", "14 / 22 ms"], ["E2E p50 (250 tokens)", "85 + 14 × 249 ≈ <b>3.6 s</b>"],
              ["output throughput", "4 req/s × 300 avg tok = <b>1,200 tok/s</b>"], ["goodput (p95 TTFT&lt;500, TPOT&lt;50)", "99.4% → <b>3.98 req/s</b>"]]);
            V.bars(b, [{ l: "TTFT p50", v: 85, c: C.green }, { l: "TTFT p99", v: 310, c: C.red }, { l: "SLO", v: 500, c: C.gray }], { unit: "ms", max: 500, digits: 0 });
          }
          V.callout(box, s ? "E2E uses the topic-F8 formula: <b>E2E = TTFT + TPOT × (n_out − 1)</b>. Next row: 6 req/s, 8 req/s… until the SLO breaks." : "Left: the setup. Without it, nobody (including future you) can reproduce or compare the numbers.");
        }
      },
      {
        t: "Lab: QPS sweep → max QPS under SLO",
        say: "Set server capacity, bare latency, tail factor and SLO. The green line marks the highest QPS that still meets p99 TTFT.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "mu", l: "Server capacity (req/s at 100% busy)", min: 2, max: 40, step: 1, v: 10, unit: "req/s" },
            { id: "base", l: "p99 TTFT at zero load (ms)", min: 50, max: 800, step: 10, v: 250, unit: "ms" },
            { id: "c", l: "Queueing sensitivity c (burstier → higher)", min: 0.5, max: 5, step: 0.1, v: 1.5 },
            { id: "slo", l: "p99 TTFT SLO (ms)", min: 200, max: 5000, step: 50, v: 1000, unit: "ms" },
            { id: "out", l: "Avg output tokens / request", min: 50, max: 2000, step: 50, v: 300 }
          ], (x, out) => {
            const pts = [];
            for (let i = 0; i <= 40; i++) { const q = x.mu * 0.98 * i / 40; pts.push([q, p99At(q, x.mu, x.base, x.c)]); }
            const qmax = maxQpsUnderSlo(x.mu, x.base, x.c, x.slo);
            const ymax = Math.max(x.slo, x.base) * 2.5;
            V.kv(out, [["p99 model", "base × (1 + c·ρ/(1−ρ)), ρ = QPS ÷ capacity"],
              ["max QPS under SLO", qmax > 0 ? "<b>" + V.f(qmax, 1) + " req/s</b> (" + V.f(100 * qmax / x.mu, 0) + "% of capacity)" : "<b style='color:#eb5757'>none — SLO below zero-load latency</b>"],
              ["throughput there", V.f(qmax * x.out, 0) + " output tok/s"]]);
            chart(out, [{ pts, c: C.orange, l: "p99 TTFT" }], { xmax: x.mu, ymax, xl: "offered load (req/s)", yl: "p99 TTFT (ms)",
              hlines: [{ y: x.slo, c: C.red, l: "SLO" }], vlines: qmax > 0 ? [{ x: qmax, c: C.green, l: "max " + V.f(qmax, 1) }] : [],
              bands: qmax > 0 ? [{ x1: 0, x2: qmax, c: C.green, l: "meets SLO" }] : [] });
            V.callout(out, "Tight SLO or bursty traffic (big c) → you must run further below capacity. Doubling capacity doubles max QPS only if the SLO stays the same.");
          });
        }
      },
      {
        t: "Mistakes that make numbers lie",
        say: "Each of these is common in blog posts and vendor slides. Spot them before you trust (or publish) a number.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "✗ Misleading", c: C.red, items: ["concurrency 1 only (no batching)", "fixed lengths + ignore-EOS", "closed loop → coordinated omission", "no warm-up; one run", "mean latency only", "versions and flags not recorded"] },
            { h: "✓ Trustworthy", c: C.green, items: ["sweep QPS or concurrency to past the knee", "production length distribution", "open-loop Poisson for latency SLOs", "warm-up discarded; ≥ 3 repeats", "p50/p90/p99 TTFT, TPOT, E2E + goodput", "full environment in the report"] }
          ]);
          V.bars(box, [{ l: "vendor 'peak' (batch max, no SLO)", v: 9000, c: C.gray }, { l: "throughput at p99 SLO", v: 5200, c: C.green }], { unit: "tok/s", digits: 0 });
          V.callout(box, "Tools that do this for you: <code>vllm bench serve</code>, NVIDIA GenAI-Perf, GuideLLM. Use the cost of throughput <b>at SLO</b> in cost math (topic P5).", "ok");
        }
      }
    ],
    quiz: [
      { q: "An open-loop generator sends Poisson arrivals at 5 req/s for 120 s. Expected number of requests?", num: 600, tol: 0.01, unit: "requests",
        why: "Poisson mean count = rate × time = 5 × 120 = 600 (the actual count varies run to run unless the seed is fixed)." },
      { q: "Model: p99 TTFT = 200 ms × (1 + ρ/(1−ρ)), ρ = QPS ÷ 10. Max QPS with p99 TTFT ≤ 1,000 ms?", num: 8, tol: 0.02, unit: "req/s",
        why: "1 + ρ/(1−ρ) = 1/(1−ρ). 200/(1−ρ) ≤ 1000 → 1−ρ ≥ 0.2 → ρ ≤ 0.8 → 8 req/s." },
      { q: "Why can a closed-loop benchmark under-report tail latency?", opts: ["It uses fewer GPUs", "When the server stalls, virtual users stop sending, so few requests experience the stall (coordinated omission)", "It ignores TTFT", "Poisson arrivals are always slower"], a: 1,
        why: "Users wait for responses, so the load generator slows down exactly when the server is slow." },
      { q: "Which is NOT enough for a benchmark report?", opts: ["GPU model and count", "Engine version and flags", "Arrival pattern and length distribution", "Mean latency alone"], a: 3,
        why: "Mean latency hides the tail; you need percentiles (p50/p99 TTFT, TPOT, E2E) plus throughput/goodput." }
    ],
    build: {
      task: "Write loadgen.py: an asyncio open-loop load generator against a fake streaming server, reporting TTFT/TPOT percentiles per QPS.",
      steps: [
        "Fake server: an async generator with 8 batch slots (Semaphore); prefill sleep ∝ prompt length, then one sleep per output token.",
        "Open loop: create a task per request at Poisson times (random.expovariate) — never await the response before sending the next.",
        "Record send time and each token time; drop requests sent during warm-up.",
        "Sweep QPS and print p50/p99 TTFT and TPOT plus output tok/s. Watch the knee appear."
      ],
      code: `import asyncio, random, time, statistics as st

async def fake_server(sem, prompt, out):
    async with sem:                               # 8 batch slots: extra requests queue here
        await asyncio.sleep(0.0001 * prompt)      # prefill
        for _ in range(out):
            await asyncio.sleep(0.02)             # one decode step per token
            yield time.perf_counter()

async def one(sem, t_send, prompt, out, res):
    toks = [t async for t in fake_server(sem, prompt, out)]
    res.append((t_send, toks[0] - t_send, (toks[-1] - toks[0]) / max(1, len(toks) - 1), len(toks)))

def p(xs, q):
    return st.quantiles(xs, n=100)[q - 1] if len(xs) > 1 else float("nan")

async def run(qps, duration=8.0, warmup=2.0, seed=0):
    rnd, sem, res, tasks = random.Random(seed), asyncio.Semaphore(8), [], []
    t0 = time.perf_counter()
    while time.perf_counter() - t0 < duration:
        prompt = int(rnd.lognormvariate(6.0, 0.8))          # realistic, skewed lengths
        out = max(1, int(rnd.lognormvariate(3.3, 0.6)))
        tasks.append(asyncio.create_task(one(sem, time.perf_counter(), prompt, out, res)))
        await asyncio.sleep(rnd.expovariate(qps))           # open loop: don't wait for replies
    await asyncio.gather(*tasks)
    res = [r for r in res if r[0] - t0 >= warmup]
    ttft, tpot = [r[1] * 1e3 for r in res], [r[2] * 1e3 for r in res]
    tok_s = sum(r[3] for r in res) / (duration - warmup)
    print(f"qps {qps:5.1f} n={len(res):4d}  TTFT p50 {p(ttft, 50):7.0f} p99 {p(ttft, 99):7.0f} ms"
          f"  TPOT p50 {p(tpot, 50):5.1f} p99 {p(tpot, 99):5.1f} ms  {tok_s:6.0f} tok/s")

async def main():
    for qps in (2, 6, 10, 14):
        await run(qps)

asyncio.run(main())`,
      check: "TTFT p99 stays near the prefill time at 2 req/s and jumps 10×+ once QPS passes capacity (8 slots ÷ ~1 s per request ≈ 8 req/s); tok/s stops growing linearly. TPOT stays flat (the fake server has no batch slowdown). On Windows, sleep granularity makes TPOT ≈ 31 ms instead of 20."
    },
    misc: [
      "Open loop vs closed loop is the single most important design choice. Production traffic is open (users don't coordinate), so latency SLOs must be measured open-loop. Closed loop (fixed concurrency) is useful to find max throughput and to model agent workloads where one client really does wait.",
      "Poisson arrivals are the default, but real traffic is burstier (diurnal peaks, retries, batch jobs). Some tools add a gamma 'burstiness' factor; burstier arrivals push the knee left.",
      "Warm-up matters more for LLM engines than for normal services: CUDA graph capture, torch.compile, JIT kernels, allocator growth and an empty prefix cache all make the first minute unrepresentative.",
      "When comparing two engines, fix everything except the engine: same GPU, model weights, dtype, tokenizer, dataset file, seed, max output length, sampling params and SLO. Then compare goodput at the SLO, not peak throughput.",
      "Use enough requests per point: a stable p99 needs thousands of samples. Report the spread across repeats; differences smaller than run-to-run noise are not real."
    ]
  };

  // ═════════════════════════════ P3 ═════════════════════════════
  // One simulated hour (per-minute samples) with a traffic spike from minute 25 to 40. Capacity 12 req/s.
  function dashData() {
    const d = { qps: [], wait: [], kv: [], pre: [], ttft: [], tpot: [], tok: [] };
    let w = 0;
    for (let t = 0; t < 60; t++) {
      const q = 8 + (t >= 25 && t < 40 ? 10 : 0) + 0.8 * Math.sin(t * 1.7);
      w = Math.max(0, w + (q - 12) * 2);
      const kv = Math.min(99, 52 + 3.2 * Math.min(q, 12) - 30 + 47 * Math.min(1, w / 60));
      const pre = kv > 95 ? 4 + w / 25 : 0;
      d.qps.push(q); d.wait.push(w); d.kv.push(kv); d.pre.push(pre);
      d.ttft.push(0.3 + w * 0.04); d.tpot.push(24 + (kv > 90 ? 12 : 0) + pre * 1.5); d.tok.push(Math.min(q, 12) * 250 - pre * 40);
    }
    return d;
  }
  const SYMPTOMS = {
    ttft: { n: "TTFT p99 high, TPOT normal", cul: "waiting", look: "num_requests_waiting + queue span in traces",
      cause: "requests queue before prefill: arrivals exceed capacity", act: "scale out, or cap max batch tokens so prefill isn't starved; check the router" },
    tpot: { n: "TPOT p99 creeping up", cul: "pre", look: "KV cache usage % + preemptions", cause: "KV cache full → sequences preempted and recomputed",
      act: "lower max-num-seqs, FP8 KV cache, more GPUs; long prompts → chunked prefill" },
    tput: { n: "tokens/s dropped at the same QPS", cul: "hit", look: "prefix-cache hit rate + prompt tokens/s", cause: "prefix cache hit rate collapsed (new system prompt, bad routing) → far more prefill",
      act: "restore prefix-aware routing / stable system prompt" },
    err: { n: "5xx errors and timeouts", cul: "err", look: "error counter by reason + pod restarts", cause: "requests over max_model_len rejected, OOM, or pods restarting (topic P4 probes)",
      act: "read logs by request ID; fix limits or probe settings" },
    cpu: { n: "latency up but GPU looks idle", cul: "sm", look: "DCGM SM activity + trace spans outside the GPU", cause: "CPU bottleneck: tokenization, detokenization, scheduler or Python overhead",
      act: "more CPU cores per GPU, async detokenize, multi-step scheduling" }
  };

  L.P3 = {
    min: 50,
    goals: [
      "Name the golden metrics of an LLM server and where in a request's life each one is measured",
      "Pick the right Prometheus type (counter, gauge, histogram) and compute a quantile from buckets",
      "Read a per-request trace (queue → prefill → decode) to locate latency",
      "Go from a symptom to the metric that explains it, and alert on SLO burn rate"
    ],
    frames: [
      {
        t: "Three signals, three questions",
        say: "Metrics say HOW MUCH (aggregates). Traces say WHERE one request spent its time. Logs say WHAT exactly happened.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 20, 95, 130, 60, "LLM engine", { c: C.purple, sub: "vLLM / SGLang / TRT-LLM", on: true });
          const rows = [["Metrics", "Prometheus", "Grafana", "how much? how often?", C.blue], ["Traces", "OpenTelemetry", "Jaeger / Tempo", "where did request #81 wait?", C.orange],
            ["Logs", "log shipper", "Loki / ELK", "what exactly failed?", C.green]];
          rows.forEach((r, i) => {
            const y = 20 + i * 80, on = i === s, dim = i > s;
            V.arrow(sv, 150, 125, 200, y + 30, { c: dim ? C.gray : r[4] });
            V.rbox(sv, 205, y, 140, 60, r[1], { c: r[4], sub: r[0], on, dim });
            V.arrow(sv, 345, y + 30, 395, y + 30, { c: dim ? C.gray : r[4] });
            V.rbox(sv, 400, y, 130, 60, r[2], { c: r[4], on, dim });
            V.text(sv, 545, y + 30, r[3], { size: 12, anchor: "start", opacity: dim ? 0.3 : 1 });
          });
          V.callout(box, ["<b>Metrics</b>: cheap numbers scraped every ~15 s — queue length, KV usage, TTFT histogram. Drive dashboards and alerts.",
            "<b>Traces</b>: one record per request with timed spans (queue → prefill → decode). Explain a single slow request.",
            "<b>Logs</b>: events with a <b>request ID</b> so you can join them to the trace. GPU health comes from DCGM (SM activity, memory BW, power, XID errors)."][s]);
        }
      },
      {
        t: "Golden metrics along a request's life",
        say: "Follow one request. At each stage the engine exports a metric. vLLM names shown; other engines are similar.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Arrive", s: "request + prompt", c: C.gray },
            { l: "Waiting queue", s: "no slot / no KV", c: C.red },
            { l: "Scheduled", s: "joins the batch", c: C.purple },
            { l: "Prefill", s: "→ first token", c: C.orange },
            { l: "Decode", s: "→ token by token", c: C.green }
          ], s);
          const m = [
            [["vllm:request_success_total", "counter — finished requests (by finish reason)"], ["vllm:prompt_tokens_total", "counter — input tokens; rate() = prefill load"]],
            [["vllm:num_requests_waiting", "gauge — <b>queue depth</b>. First sign of overload"], ["queue time (trace span / histogram)", "how long requests wait before prefill"]],
            [["vllm:num_requests_running", "gauge — sequences in the batch"], ["vllm:kv_cache_usage_perc", "gauge — KV blocks in use (topic M1)"], ["vllm:num_preemptions_total", "counter — evicted when KV is full"]],
            [["vllm:time_to_first_token_seconds", "<b>histogram</b> — TTFT"], ["prefix cache hit rate", "share of prompt tokens served from cache"]],
            [["vllm:inter_token_latency_seconds", "<b>histogram</b> — TPOT (older name: time_per_output_token)"], ["vllm:generation_tokens_total", "counter — rate() = output tok/s"], ["vllm:e2e_request_latency_seconds", "histogram — E2E"]]
          ];
          V.kv(box, m[s]);
          V.callout(box, "Exact names change between engine versions — check <code>/metrics</code> on yours. The <b>concepts</b> are stable.", "key");
        }
      },
      {
        t: "Counter, gauge, histogram",
        say: "Counter: only goes up, you graph its rate. Gauge: goes up and down. Histogram: counts per latency bucket, so percentiles can be computed later.",
        steps: 3,
        v: (box, s, V) => {
          if (s === 0) {
            const cum = [], rate = [];
            let c = 0;
            for (let t = 0; t <= 30; t++) { const r = 2000 + (t > 15 ? 1500 : 0); c += r * 60; cum.push([t, c / 1e6]); rate.push([t, r]); }
            const rw = V.row(box);
            chart(rw, [{ pts: cum, c: C.blue, l: "generation_tokens_total" }], { xmax: 30, ymax: Math.ceil(c / 1e6), h: 220, xl: "minute", yl: "M tokens (cumulative)" });
            chart(rw, [{ pts: rate, c: C.green, l: "rate(…[1m])" }], { xmax: 30, ymax: 4000, h: 220, xl: "minute", yl: "tok/s" });
            V.callout(box, "A counter's raw value is useless to look at. <code>rate()</code> turns it into tokens/s — and handles counter resets when a pod restarts.");
          } else if (s === 1) {
            const g = [];
            for (let t = 0; t <= 30; t++) g.push([t, Math.min(100, 55 + 30 * Math.sin(t / 4) + (t > 20 ? 20 : 0))]);
            chart(box, [{ pts: g, c: C.purple, l: "kv_cache_usage_perc", area: true }], { xmax: 30, ymax: 100, h: 220, xl: "minute", yl: "%", hlines: [{ y: 90, c: C.red, l: "alert 90%" }] });
            V.callout(box, "Gauges (queue depth, running seqs, KV usage %) are a snapshot at scrape time. Short spikes between scrapes are invisible — use max_over_time().");
          } else {
            const le = [0.1, 0.25, 0.5, 1, 2.5, 5], cum = [310, 720, 900, 965, 993, 999], n = 1000;
            const q = p => { const rank = p * n; let lo = 0, prev = 0; for (let i = 0; i < le.length; i++) { if (cum[i] >= rank) return lo + (le[i] - lo) * (rank - prev) / (cum[i] - prev); lo = le[i]; prev = cum[i]; } return le[le.length - 1]; };
            V.bars(box, le.map((b, i) => ({ l: "le=\"" + b + "\" s", v: cum[i], c: i === 4 ? C.red : C.blue, note: i ? "+" + (cum[i] - cum[i - 1]) + " in bucket" : "" })).concat([{ l: "le=\"+Inf\"", v: n, c: C.gray }]), { max: n, digits: 0 });
            V.kv(box, [["p50 estimate", "rank 500 falls in (0.1, 0.25] → 0.1 + 0.15 × (500−310)/(720−310) = <b>" + V.f(q(0.5), 3) + " s</b>"],
              ["p99 estimate", "rank 990 falls in (1, 2.5] → 1 + 1.5 × (990−965)/(993−965) = <b>" + V.f(q(0.99), 2) + " s</b>"],
              ["PromQL", "<code>histogram_quantile(0.99, sum by (le) (rate(ttft_seconds_bucket[5m])))</code>"]]);
            V.callout(box, "Buckets are <b>cumulative</b> counts. The quantile is linearly interpolated inside a bucket, so its precision is only as good as your bucket edges — put edges near your SLO.", "ok");
          }
        }
      },
      {
        t: "One trace per request",
        say: "Each request is a trace; each phase is a span. Three requests with the same TTFT can have completely different causes.",
        steps: 3,
        v: (box, s, V) => {
          const reqs = [
            { n: "req 81", q: 0.05, p: 0.12, d: 2.6, note: "healthy" },
            { n: "req 82", q: 1.6, p: 0.12, d: 2.6, note: "TTFT 1.7 s — waited in queue" },
            { n: "req 83", q: 0.05, p: 1.5, d: 2.6, note: "TTFT 1.6 s — 30K-token prompt prefill" }
          ].slice(0, s + 1);
          const items = [];
          reqs.forEach(r => {
            items.push({ lane: r.n, x: 0, w: r.q, l: "queue", c: C.red });
            items.push({ lane: r.n, x: r.q, w: r.p, l: "prefill", c: C.orange });
            items.push({ lane: r.n, x: r.q + r.p, w: r.d, l: "decode (200 tok)", c: C.green });
          });
          V.gantt(box, reqs.map(r => r.n), items, { T: 5, unit: "s", tick: 0.5 });
          V.kv(box, reqs.map(r => [r.n, "TTFT = queue + prefill = <b>" + V.f(r.q + r.p, 2) + " s</b> · " + r.note]));
          if (s === 2) V.callout(box, "Fix for 82: capacity/scheduling. Fix for 83: chunked prefill or a prefill pool (disaggregation). A TTFT metric alone can't tell them apart — the trace can.", "ok");
        }
      },
      {
        t: "Dashboard: watch a traffic spike unfold",
        say: "A one-hour replay. At minute 25 traffic jumps 8 → 18 req/s (capacity 12). Watch the order in which panels turn red.",
        v: (box, s, V) => {
          const d = dashData(), hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            const rw = V.row(hold);
            const sl = a => a.slice(0, n);
            panel(rw, "incoming req/s", sl(d.qps), { c: C.blue, max: 20, fmt: v => V.f(v, 1) });
            panel(rw, "requests waiting", sl(d.wait), { c: C.red, max: 200, alert: 20, fmt: v => V.f(v, 0) });
            panel(rw, "KV cache usage", sl(d.kv), { c: C.purple, max: 100, alert: 90, unit: "%", fmt: v => V.f(v, 0) });
            panel(rw, "preemptions /min", sl(d.pre), { c: C.orange, max: 12, alert: 1, fmt: v => V.f(v, 1) });
            panel(rw, "TTFT p99", sl(d.ttft), { c: C.yellow, max: 8, alert: 1, unit: " s", fmt: v => V.f(v, 1) });
            panel(rw, "TPOT p99", sl(d.tpot), { c: C.teal, max: 60, alert: 50, unit: " ms", fmt: v => V.f(v, 0) });
            panel(rw, "output tok/s", sl(d.tok), { c: C.green, max: 3200, fmt: v => V.f(v, 0) });
            V.html(hold, "minute <b>" + n + "</b> / 60 " + (n > 25 && n < 40 ? "— spike in progress" : n >= 40 ? "— spike over, queue draining" : ""));
          };
          draw(60);
          V.tick(box, 300, k => draw(1 + (k * 2) % 60));
          V.callout(box, "Order: queue grows first → KV fills → preemptions → TTFT then TPOT degrade, while tokens/s just <b>flattens</b>. Throughput alone never tells you users are suffering.");
        }
      },
      {
        t: "Lab: symptom → which metric reveals it",
        say: "Pick a symptom and the load. The dashboard shows each metric as % of its alert level; the red bar is the one that explains it.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "sym", l: "Symptom reported", v: "ttft", opts: Object.keys(SYMPTOMS).map(k => [k, SYMPTOMS[k].n]) },
            { id: "load", l: "Load (% of capacity)", min: 20, max: 150, step: 5, v: 110, unit: "%" }
          ], (x, out) => {
            const S = SYMPTOMS[x.sym], r = x.load / 100;
            const m = {
              waiting: r > 1 ? (r - 1) * 200 : r * 3, kv: Math.min(100, 30 + 55 * r), pre: 0, hit: 60, ttft: 0.25, tpot: 20 + 12 * Math.min(r, 1), tok: Math.min(r, 1) * 5000, err: 0.1, sm: Math.min(95, 85 * r)
            };
            m.ttft = 0.25 + m.waiting * 0.04;
            if (x.sym === "tpot") { m.kv = Math.min(100, m.kv + 30); m.pre = 2 + 12 * r; m.tpot += 10 + m.pre * 2; m.tok *= 0.85; }
            if (x.sym === "tput") { m.hit = 5; m.tok *= 0.6; m.ttft += 0.6; m.sm = Math.min(98, m.sm + 8); }
            if (x.sym === "err") { m.err = 2 + 3 * r; }
            if (x.sym === "cpu") { m.sm = 20 + 10 * r; m.tok *= 0.5; m.ttft += 0.8; m.tpot += 25; }
            if (x.sym === "ttft") { m.waiting = Math.max(m.waiting, 40 * r); m.ttft = 0.25 + m.waiting * 0.04; }
            const rows = [
              ["waiting", "requests waiting", m.waiting, 20, V.f(m.waiting, 0)], ["kv", "KV cache usage", m.kv, 90, V.f(m.kv, 0) + "%"],
              ["pre", "preemptions /min", m.pre, 1, V.f(m.pre, 1)], ["hit", "prefix-cache hit rate (low = bad)", 30 * 30 / Math.max(1, m.hit), 30, V.f(m.hit, 0) + "%"],
              ["ttft", "TTFT p99", m.ttft, 1, V.f(m.ttft, 2) + " s"], ["tpot", "TPOT p99", m.tpot, 50, V.f(m.tpot, 0) + " ms"],
              ["err", "error rate", m.err, 1, V.f(m.err, 1) + "%"], ["sm", "GPU SM activity vs expected (low = bad)", 0.6 * 30 * Math.min(95, 85 * r) / Math.max(1, m.sm), 30, V.f(m.sm, 0) + "%"]
            ];
            V.bars(out, rows.map(q => ({ l: q[1], v: 100 * q[2] / q[3], c: q[0] === S.cul ? C.red : 100 * q[2] / q[3] > 100 ? C.orange : C.green, note: q[4] })), { unit: "% of alert", max: 300, digits: 0 });
            V.kv(out, [["look at", "<b>" + S.look + "</b>"], ["likely cause", S.cause], ["next action", S.act], ["output tok/s", V.f(m.tok, 0)]]);
            const qd = Math.min(3, m.waiting * 0.04), pf = x.sym === "tput" ? 0.7 : 0.15, cpu = x.sym === "cpu" ? 0.8 : 0.05;
            V.gantt(out, ["trace"], [{ lane: 0, x: 0, w: cpu, l: "tokenize", c: C.gray }, { lane: 0, x: cpu, w: Math.max(0.02, qd), l: "queue", c: C.red },
              { lane: 0, x: cpu + qd, w: pf, l: "prefill", c: C.orange }, { lane: 0, x: cpu + qd + pf, w: 2 * m.tpot / 20, l: "decode", c: C.green }], { unit: "s" });
          });
        }
      },
      {
        t: "Alert on SLO burn rate, not on CPU",
        say: "Burn rate = how fast you spend the error budget. Burn 1 empties it exactly at day 30. Page on fast burn, ticket on slow burn.",
        steps: 2,
        v: (box, s, V) => {
          const line = b => { const p = []; for (let d = 0; d <= 30; d += 0.25) p.push([d, Math.max(0, 100 - 100 * b * d / 30)]); return p; };
          const series = [{ pts: line(1), c: C.green, l: "burn 1" }];
          if (s >= 1) series.push({ pts: line(6), c: C.orange, l: "burn 6 → empty in 5 days" }, { pts: line(14.4), c: C.red, l: "burn 14.4 → empty in ~2 days" });
          chart(box, series, { xmax: 30, ymax: 100, xl: "days", yl: "error budget left (%)", h: 240 });
          V.kv(box, [["burn rate", "observed bad fraction ÷ (1 − SLO). SLO 99%, 5% bad → burn <b>5</b>"],
            ["page (wake someone)", "burn &gt; 14.4 over 1 h (and 5 min) = 2% of the monthly budget in an hour"], ["ticket", "burn &gt; 6 over 6 h, or &gt; 1 over 3 days"]]);
          if (s >= 1) V.callout(box, "Alert on symptoms users feel (SLO burn), use the golden metrics to <b>diagnose</b>. GPU utilization alone is a poor alert: a GPU can be 100% busy while every request misses its SLO.", "warn");
        }
      }
    ],
    quiz: [
      { q: "SLO: 99.5% of requests meet TTFT. Right now 2% of requests miss it. Burn rate?", num: 4, tol: 0.01, unit: "×",
        why: "Burn rate = 0.02 ÷ (1 − 0.995) = 0.02 ÷ 0.005 = 4." },
      { q: "At that burn rate (4), how many days until a 30-day error budget is gone?", num: 7.5, tol: 0.01, unit: "days",
        why: "30 ÷ 4 = 7.5 days." },
      { q: "Which metric rising first predicts a TPOT regression from KV-cache pressure?", opts: ["prompt_tokens_total", "num_preemptions_total", "request_success_total", "GPU temperature"], a: 1,
        why: "When KV is full, the scheduler preempts sequences; recomputing/swapping them stretches inter-token latency." },
      { q: "Why do engines export TTFT as a histogram rather than a precomputed p99 (summary)?", opts: ["Histograms use less memory on the GPU", "Histogram buckets from many replicas can be summed, then a fleet-wide quantile computed", "Summaries can't store seconds", "Prometheus can't scrape summaries"], a: 1,
        why: "Quantiles can't be averaged across replicas (topic P1); bucket counts can be added." }
    ],
    build: {
      task: "Write metrics_demo.py: expose LLM-server metrics (histograms, gauges, counters) with prometheus_client from a fake engine loop.",
      steps: [
        "pip install prometheus-client (the only non-stdlib piece here).",
        "Define TTFT/TPOT Histograms with buckets near your SLO, gauges for waiting/running/KV usage, counters for tokens and preemptions.",
        "Run a fake engine loop that updates them every 100 ms with a slow traffic wave.",
        "Open http://localhost:8000/metrics and write the PromQL for p99 TTFT and output tok/s."
      ],
      code: `import math, random, time
from prometheus_client import Counter, Gauge, Histogram, start_http_server

TTFT = Histogram("llm_ttft_seconds", "Time to first token",
                 buckets=(0.05, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 10))
TPOT = Histogram("llm_tpot_seconds", "Time per output token",
                 buckets=(0.01, 0.02, 0.03, 0.04, 0.05, 0.075, 0.1, 0.2))
WAITING = Gauge("llm_requests_waiting", "Requests in the waiting queue")
RUNNING = Gauge("llm_requests_running", "Sequences in the running batch")
KV_USAGE = Gauge("llm_kv_cache_usage_ratio", "Fraction of KV blocks in use")
TOKENS = Counter("llm_generation_tokens", "Output tokens generated")   # exported as ..._total
PREEMPT = Counter("llm_preemptions", "Sequences preempted (KV full)")

def engine_tick(t, cap=64):
    load = 0.6 + 0.5 * math.sin(t / 60)            # slow traffic wave, peaks above capacity
    running = min(cap, int(cap * load))
    waiting = max(0, int(cap * (load - 1) * 5))
    kv = min(1.0, 0.3 + 0.7 * running / cap)
    RUNNING.set(running); WAITING.set(waiting); KV_USAGE.set(kv)
    TOKENS.inc(running)                             # one token per running seq per step
    if kv > 0.97:
        PREEMPT.inc(random.randint(1, 3))
    for _ in range(max(1, running // 8)):           # a few requests finish their prefill
        TTFT.observe(random.lognormvariate(math.log(0.15), 0.4) + 0.05 * waiting)
    TPOT.observe(0.02 + 0.015 * kv + random.random() * 0.005)

if __name__ == "__main__":
    start_http_server(8000)                          # GET /metrics
    t0 = time.time()
    while True:
        engine_tick(time.time() - t0)
        time.sleep(0.1)

# PromQL:
#   p99 TTFT : histogram_quantile(0.99, sum by (le) (rate(llm_ttft_seconds_bucket[5m])))
#   tok/s    : sum(rate(llm_generation_tokens_total[1m]))
#   overload : max_over_time(llm_requests_waiting[5m]) > 20`,
      check: "curl localhost:8000/metrics shows llm_ttft_seconds_bucket{le=\"0.25\"} lines, llm_requests_waiting and llm_generation_tokens_total; after ~3 minutes the waiting gauge rises above 0 at the wave peak."
    },
    misc: [
      "USE vs RED: for the GPU (a resource) watch Utilization, Saturation, Errors (DCGM: SM activity, memory-bandwidth utilization, XID errors, power/thermal throttling). For the service watch Rate, Errors, Duration (requests/s, error %, TTFT/TPOT/E2E). LLM serving adds the KV pool as a second saturating resource.",
      "nvidia-smi 'GPU utilization' only means 'a kernel was running' during the sample window — a tiny kernel counts as 100%. Prefer DCGM's SM activity / tensor-pipe activity to judge how busy the GPU really is.",
      "Cardinality: never put request IDs, user IDs or prompts in metric labels — each unique label value creates a new time series and can take down Prometheus. Put them in traces and logs instead.",
      "Tracing tips: propagate a trace context from the gateway (W3C traceparent) so router, engine and tool calls appear in one trace; sample (e.g., 1%) plus always keep traces of errors and slow requests (tail sampling).",
      "Burn-rate alerts (Google SRE workbook) use two windows: a long one to be sure (1 h) and a short one to reset quickly (5 min). A preemption or queue-depth alert is a useful early warning, but page on the SLO."
    ]
  };

  // ═════════════════════════════ P4 ═════════════════════════════
  L.P4 = {
    min: 45,
    goals: [
      "Explain image vs container, and why the GPU driver is NOT in the image",
      "Describe how Kubernetes finds and assigns a GPU: device plugin, nvidia.com/gpu, node selectors, taints",
      "Choose startup, readiness and liveness probes for a model that takes minutes to load",
      "Estimate pod startup time from image size, weight size and load bandwidth"
    ],
    frames: [
      {
        t: "Image vs container",
        say: "An image is a read-only stack of layers (a file). A container is a running process made from it, plus a writable layer, volumes and devices.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 290);
          const layers = [["base OS (Ubuntu)", "~80 MB", C.gray], ["CUDA runtime + cuBLAS/NCCL", "~4 GB", C.green], ["PyTorch + engine (vLLM)", "~6 GB", C.purple], ["your server code + config", "~1 MB", C.blue]];
          V.text(sv, 150, 16, "IMAGE (read-only layers)", { size: 12, weight: 700 });
          layers.forEach((l, i) => V.rbox(sv, 20, 190 - i * 44, 260, 38, l[0], { c: l[2], sub: l[1], fs: 12 }));
          if (s >= 1) {
            V.arrow(sv, 290, 130, 360, 130, { c: C.orange, label: "docker run / pod" });
            V.text(sv, 530, 16, "CONTAINER (running)", { size: 12, weight: 700 });
            V.rbox(sv, 370, 40, 320, 34, "writable layer (logs, tmp)", { c: C.gray, fs: 12 });
            V.rbox(sv, 370, 80, 320, 100, "same image layers", { c: C.purple, sub: "shared by every container on the node" });
            V.rbox(sv, 370, 186, 155, 40, "volume: weights", { c: C.orange, sub: "140 GB, NOT in image", fs: 12, on: s === 2 });
            V.rbox(sv, 535, 186, 155, 40, "/dev/nvidia0", { c: C.green, sub: "GPU device", fs: 12, on: s === 2 });
          }
          if (s >= 2) {
            V.rbox(sv, 20, 240, 670, 40, "HOST: Linux kernel + NVIDIA driver (kernel module) — shared by all containers", { c: C.red, on: true, fs: 12 });
          }
          V.callout(box, ["The image bundles user-space: CUDA runtime libraries, Python, the engine. Build once, run anywhere with a compatible driver.",
            "Starting a container = unpack layers (cached after the first pull) + add a writable layer. Weights are mounted as a volume — baking 140 GB into an image makes pulls painfully slow.",
            "The <b>driver</b> lives on the host. Rule: the container's CUDA version must be supported by the host driver (newer driver, older CUDA = OK)."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Cluster → node → pod → GPU",
        say: "Kubernetes schedules pods onto nodes. The NVIDIA device plugin tells it how many GPUs each node has, as a resource named nvidia.com/gpu.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 300);
          V.rbox(sv, 5, 5, 710, 290, null, { c: C.gray });
          V.text(sv, 70, 22, "cluster", { size: 12, weight: 700 });
          const pods = [[0, 0, 1, "8B", C.blue], [0, 1, 4, "70B TP=4", C.purple], [1, 0, 8, "training job", C.orange]];
          [0, 1].forEach(n => {
            const x = 20 + n * 350;
            V.rbox(sv, x, 35, 330, 250, null, { c: C.teal, dim: s < 1 });
            V.text(sv, x + 165, 52, "node-" + (n ? "b" : "a") + " (8× H100)", { size: 12, weight: 700, opacity: s < 1 ? 0.3 : 1 });
            if (s >= 2) V.text(sv, x + 165, 72, "device plugin → allocatable nvidia.com/gpu: 8", { size: 11, color: C.green });
            for (let g = 0; g < 8; g++) {
              const gx = x + 15 + g * 38;
              let owner = null, start = 0;
              if (s >= 3) pods.filter(p => p[0] === n).forEach(p => { if (g >= start && g < start + p[2]) owner = p; start += p[2]; });
              V.rbox(sv, gx, 200, 34, 60, "G" + g, { c: owner ? owner[4] : C.gray, on: !!owner, dim: s < 1, fs: 11 });
            }
            if (s >= 1) V.text(sv, x + 165, 272, "GPUs (NVLink-connected)", { size: 10, opacity: s < 1 ? 0.3 : 0.7 });
            if (s >= 3) {
              let start = 0;
              pods.filter(p => p[0] === n).forEach(p => {
                V.rbox(sv, x + 15 + start * 38, 95, p[2] * 38 - 4, 70, p[2] > 1 ? "pod: " + p[3] : p[3], { c: p[4], sub: p[2] > 1 ? "nvidia.com/gpu: " + p[2] : "1", on: true, fs: 11 });
                V.arrow(sv, x + 15 + start * 38 + (p[2] * 38 - 4) / 2, 166, x + 15 + start * 38 + (p[2] * 38 - 4) / 2, 197, { c: p[4] });
                start += p[2];
              });
            }
          });
          V.callout(box, ["A cluster is a set of machines managed by one control plane.", "Each <b>node</b> is one machine — here 8× H100 SXM connected by NVLink.",
            "The device plugin (installed by the NVIDIA GPU Operator, with the driver and container toolkit) advertises GPUs as a countable resource.",
            "A pod asks for whole GPUs: <code>resources.limits: nvidia.com/gpu: 4</code>. The scheduler only places it where 4 are free. Node-a still has 3 free; node-b has 0."][s]);
        }
      },
      {
        t: "How a GPU pod gets placed",
        say: "The scheduler filters nodes (enough free GPUs? right GPU type? taint tolerated?), then the kubelet and device plugin hand specific GPUs to the container.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Pod spec", s: "gpu: 1, selector, toleration", c: C.blue },
            { l: "Filter", s: "free GPUs ≥ 1?", c: C.purple },
            { l: "Match", s: "nodeSelector gpu=H100", c: C.purple },
            { l: "Taint ok?", s: "gpu=true:NoSchedule", c: C.orange },
            { l: "Bind + start", s: "GPU 3 → container", c: C.green }
          ], s);
          const nodes = [["node-a H100 (tainted)", 3, true, true], ["node-b H100 (tainted)", 8, true, true], ["node-c L4 (tainted)", 1, false, true], ["node-d CPU only", 0, false, false]];
          const ok = (n, i) => (s < 1 || n[1] < 8) && (s < 2 || n[2]) && (s < 3 || n[3]) && (i < 3);
          V.grid(box, 4, 8, (r, c) => {
            const n = nodes[r];
            if (r === 3) return { c: C.gray, o: 0.15, t: c === 0 ? "–" : "" };
            const used = c < n[1];
            const chosen = s === 4 && r === 0 && c === 3;
            return { c: used ? C.red : chosen ? C.green : C.teal, o: ok(n, r) ? 1 : 0.2, t: used ? "used" : chosen ? "YOU" : "free", b: chosen ? "#fff" : null };
          }, { rowLabels: nodes.map(n => n[0]), cell: 46, caption: "red = GPU already allocated · faded = node filtered out" });
          V.callout(box, ["The pod asks for 1 GPU, selects H100 nodes, and tolerates the GPU taint.",
            "node-b is full (8/8 used) → filtered out. node-d has no GPUs → never a candidate.",
            "nodeSelector (or node affinity) on a label like <code>gpu=H100</code> removes node-c (L4).",
            "GPU nodes carry a <b>taint</b> so ordinary pods stay off them; only pods with the matching toleration land. node-d is also out.",
            "Placed on node-a. The device plugin picks a free GPU and exposes only it — inside the container it appears as GPU 0 (CUDA_VISIBLE_DEVICES)."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Startup takes minutes: worked numbers",
        say: "Llama-3-70B BF16 = 140 GB of weights. Startup ≈ image pull + weight download + weight load + graph capture.",
        steps: 2,
        v: (box, s, V) => {
          const cold = [["pull 12 GB image @0.4 GB/s", 30, C.gray], ["download 140 GB @1 GB/s", 140, C.orange], ["load to GPUs @2 GB/s", 70, C.purple], ["graphs + warm-up", 40, C.green]];
          const warm = [["pull", 0, C.gray], ["download", 0, C.orange], ["load 140 GB @2 GB/s", 70, C.purple], ["graphs + warm-up", 40, C.green]];
          const toItems = (arr, lane) => { let t = 0; return arr.filter(a => a[1] > 0).map(a => { const it = { lane, x: t, w: a[1], l: a[0], c: a[2] }; t += a[1]; return it; }); };
          const items = toItems(cold, 0).concat(s ? toItems(warm, 1) : []);
          V.gantt(box, s ? ["cold node", "warm node"] : ["cold node"], items, { T: 300, unit: "s", tick: 30, marks: [{ x: 280, l: "ready 280 s", c: C.red }].concat(s ? [{ x: 110, l: "ready 110 s", c: C.green }] : []) });
          V.kv(box, [["weight load", "140 GB ÷ 2 GB/s = <b>70 s</b>"], ["cold total", "30 + 140 + 70 + 40 = <b>280 s</b> (≈ 4.7 min)"]].concat(s ? [["warm total", "image cached + weights on local NVMe: 70 + 40 = <b>110 s</b>"]] : []));
          if (s) V.callout(box, "Warm pools (pre-pulled images, weights cached on node disks, or idle standby pods) cut minutes off scale-up. Autoscaling that takes 5 minutes cannot absorb a 1-minute spike (topic P6).", "ok");
        }
      },
      {
        t: "Three probes, three jobs",
        say: "Startup probe: 'still booting — leave me alone'. Readiness: 'send me traffic?'. Liveness: 'am I stuck — restart me?'.",
        steps: 3,
        v: (box, s, V) => {
          const load = 110;
          if (s === 0) {
            V.gantt(box, ["container", "liveness"], [
              { lane: 0, x: 0, w: 60, l: "loading… killed", c: C.purple }, { lane: 0, x: 62, w: 60, l: "loading… killed", c: C.purple }, { lane: 0, x: 124, w: 60, l: "loading… killed", c: C.purple },
              { lane: 1, x: 30, w: 30, l: "fail ×3", c: C.red }, { lane: 1, x: 92, w: 30, l: "fail ×3", c: C.red }, { lane: 1, x: 154, w: 30, l: "fail ×3", c: C.red }
            ], { T: 200, unit: "s", tick: 20, marks: [{ x: 60, l: "restart", c: C.red }, { x: 122, l: "restart", c: C.red }, { x: 184, l: "CrashLoopBackOff", c: C.red }] });
            V.callout(box, "Liveness only, initialDelaySeconds 30, period 10, failureThreshold 3: killed at 60 s, every time. The model (110 s to load) <b>never</b> becomes ready.", "warn");
          } else {
            const items = [{ lane: 0, x: 0, w: load, l: "loading weights + graphs", c: C.purple }, { lane: 0, x: load, w: 90, l: "serving", c: C.green },
              { lane: 1, x: 0, w: load, l: "startup probe: failing is OK (budget 300 s)", c: C.orange }, { lane: 1, x: load, w: 90, l: "liveness on", c: C.teal }];
            if (s === 2) items.push({ lane: 2, x: 0, w: load, l: "not ready → no traffic", c: C.gray, o: 0.4 }, { lane: 2, x: load, w: 90, l: "ready → in Service", c: C.green });
            V.gantt(box, s === 2 ? ["container", "startup/liveness", "readiness"] : ["container", "startup/liveness"], items, { T: 200, unit: "s", tick: 20, marks: [{ x: load, l: "GET /health = 200", c: C.green }] });
            V.callout(box, s === 1 ? "<b>startupProbe</b> period 10 × failureThreshold 30 = 300 s to boot. Liveness and readiness are paused until it succeeds once."
              : "<b>readinessProbe</b> gates the Service/load balancer: no request reaches a pod that can't serve. It also pulls an overloaded pod out temporarily without killing it.", "ok");
          }
        }
      },
      {
        t: "Lab: will the pod survive its own startup?",
        say: "Set the model size, load speed and probe settings. The timeline shows whether the pod becomes ready or gets killed mid-load.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "gb", l: "Weights (GB)", min: 1, max: 800, step: 1, v: 140, unit: "GB" },
            { id: "bw", l: "Weight load speed (GB/s)", min: 0.2, max: 10, step: 0.1, v: 2, unit: "GB/s" },
            { id: "cap", l: "Graph capture + warm-up (s)", min: 0, max: 180, step: 5, v: 40, unit: "s" },
            { id: "mode", l: "Probe setup", v: "startup", opts: [["startup", "startupProbe + liveness"], ["live", "liveness only (no startupProbe)"]] },
            { id: "per", l: "periodSeconds", min: 1, max: 30, step: 1, v: 10, unit: "s" },
            { id: "thr", l: "startupProbe failureThreshold", min: 1, max: 120, step: 1, v: 30 },
            { id: "delay", l: "liveness initialDelaySeconds", min: 0, max: 600, step: 10, v: 30, unit: "s" }
          ], (x, out) => {
            const ready = x.gb / x.bw + x.cap;
            const budget = x.mode === "startup" ? x.per * x.thr : x.delay + 3 * x.per;
            const killed = ready > budget;
            const T = Math.max(ready, budget) * 1.1 + 1;
            V.kv(out, [["time to ready", V.f(x.gb, 0) + " GB ÷ " + V.f(x.bw, 1) + " GB/s + " + x.cap + " s = <b>" + V.f(ready, 0) + " s</b>"],
              ["probe budget before a kill", x.mode === "startup" ? x.per + " s × " + x.thr + " = <b>" + V.f(budget, 0) + " s</b>" : x.delay + " s + 3 × " + x.per + " s = <b>" + V.f(budget, 0) + " s</b>"],
              ["result", killed ? "<b style='color:#eb5757'>killed at " + V.f(budget, 0) + " s → restart loop (CrashLoopBackOff)</b>" : "<b style='color:#27ae60'>ready at " + V.f(ready, 0) + " s, " + V.f(budget - ready, 0) + " s spare</b>"]]);
            V.gantt(out, ["container", "probe window"], [
              { lane: 0, x: 0, w: x.gb / x.bw, l: "load weights", c: C.purple },
              { lane: 0, x: x.gb / x.bw, w: x.cap, l: "graphs", c: C.green },
              { lane: 1, x: 0, w: budget, l: x.mode === "startup" ? "startup budget" : "delay + 3 failures", c: killed ? C.red : C.orange, o: 0.5 }
            ], { T, unit: "s", marks: [killed ? { x: budget, l: "KILLED", c: C.red } : { x: ready, l: "READY", c: C.green }] });
            V.callout(out, killed ? "Fix: add/raise the startupProbe (failureThreshold × period > worst-case load time + margin), or make loading faster (local NVMe, safetensors, parallel load)."
              : "Rule of thumb: budget ≈ 2× the slowest load you have measured (cold node, slow disk).", killed ? "warn" : "ok");
          });
        }
      },
      {
        t: "What engineers watch on GPU clusters",
        say: "Most production incidents are boring: drivers, shared memory, slow pulls, wrong probes. Check these before blaming the engine.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Packaging", c: C.blue, items: ["CUDA in image ≤ what the host driver supports", "weights outside the image (PVC, node cache, object store)", "pin image digests, not :latest"] },
            { h: "Scheduling", c: C.purple, items: ["whole GPUs via nvidia.com/gpu (limits)", "MIG splits an H100 into up to 7 isolated slices", "TP group on ONE node (NVLink), not across nodes"] },
            { h: "Runtime", c: C.orange, items: ["big /dev/shm (emptyDir: Medium Memory) for NCCL / workers", "startupProbe for load time; readiness on /health", "graceful shutdown: drain in-flight streams"] }
          ]);
          V.bars(box, [{ l: "image pull (cold, 12 GB)", v: 30, c: C.gray }, { l: "weight download (140 GB)", v: 140, c: C.orange }, { l: "weight load (2 GB/s)", v: 70, c: C.purple }, { l: "graph capture", v: 40, c: C.green }],
            { unit: "s", digits: 0 });
          V.callout(box, "Biggest startup lever: don't download weights on every start. Serving stacks built on Kubernetes: KServe, llm-d, NVIDIA Dynamo.", "ok");
        }
      }
    ],
    quiz: [
      { q: "140 GB of weights load at 2 GB/s. Load time in seconds?", num: 70, tol: 0.01, unit: "s", why: "140 ÷ 2 = 70 s (before graph capture and warm-up)." },
      { q: "startupProbe: periodSeconds 10, failureThreshold 30. Maximum boot time before Kubernetes kills the container?", num: 300, tol: 0.01, unit: "s",
        why: "10 × 30 = 300 s. Liveness checks only begin after the startup probe succeeds." },
      { q: "Which probe should decide whether a pod receives traffic?", opts: ["livenessProbe", "readinessProbe", "startupProbe", "none — Kubernetes knows automatically"], a: 1,
        why: "Readiness controls Service endpoints. Liveness restarts the container; startup protects slow boots." },
      { q: "How does a pod request one GPU?", opts: ["env CUDA_VISIBLE_DEVICES=0", "resources.limits: nvidia.com/gpu: 1", "nodeName: gpu-node", "requests.cpu: gpu"], a: 1,
        why: "GPUs are an extended resource advertised by the device plugin; you set it in limits (requests default to the same). Fractions need MIG or time-slicing." }
    ],
    build: {
      task: "Write a minimal Kubernetes Deployment for a vLLM server on one GPU, with probes that survive a slow model load.",
      steps: [
        "Request 1 GPU in limits; select H100 nodes and tolerate the GPU taint.",
        "Mount a model cache volume (ReadWriteMany PVC if replicas share it, or a node-local cache) and a memory-backed /dev/shm.",
        "Add a startupProbe with failureThreshold × periodSeconds well above the worst load time (here 10 × 60 = 600 s).",
        "Add readiness (traffic) and liveness (stuck) probes on /health. Apply with kubectl apply -f and watch kubectl get pods -w."
      ],
      code: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: llama3-8b
spec:
  replicas: 2
  selector: {matchLabels: {app: llama3-8b}}
  template:
    metadata: {labels: {app: llama3-8b}}
    spec:
      nodeSelector: {nvidia.com/gpu.product: NVIDIA-H100-80GB-HBM3}
      tolerations: [{key: nvidia.com/gpu, operator: Exists, effect: NoSchedule}]
      containers:
      - name: vllm
        image: vllm/vllm-openai:v0.6.3          # pin a version
        args: ["--model", "meta-llama/Meta-Llama-3-8B-Instruct", "--port", "8000"]
        ports: [{containerPort: 8000}]
        resources:
          limits: {nvidia.com/gpu: 1, memory: 64Gi}
          requests: {cpu: "8", memory: 32Gi}
        volumeMounts:
        - {name: model-cache, mountPath: /root/.cache/huggingface}
        - {name: shm, mountPath: /dev/shm}
        startupProbe:                            # up to 600 s to load weights
          httpGet: {path: /health, port: 8000}
          periodSeconds: 10
          failureThreshold: 60
        readinessProbe:                          # only route traffic when healthy
          httpGet: {path: /health, port: 8000}
          periodSeconds: 5
          failureThreshold: 3
        livenessProbe:                           # restart if stuck (after startup)
          httpGet: {path: /health, port: 8000}
          periodSeconds: 15
          failureThreshold: 4
      volumes:
      - name: model-cache
        persistentVolumeClaim: {claimName: hf-model-cache}
      - name: shm
        emptyDir: {medium: Memory, sizeLimit: 16Gi}`,
      check: "kubectl get pods shows 0/1 Running (not ready) for the load time, then 1/1 with RESTARTS 0. kubectl describe pod lists 'Startup probe failed' events during load but no kill."
    },
    misc: [
      "Driver vs runtime: the kernel driver (host) is backward compatible with older CUDA runtimes in containers. A container built for a newer CUDA than the driver supports fails at the first CUDA call (or needs NVIDIA's forward-compatibility package on datacenter GPUs).",
      "GPU sharing: whole-GPU allocation is the default. MIG gives hardware-isolated slices (memory + SMs) on A100/H100 — good for small models. Time-slicing shares a GPU with no memory isolation; MPS shares SMs concurrently. For LLM serving, MIG or whole GPUs are the safe choices.",
      "Multi-GPU pods: keep a tensor-parallel group inside one node so all-reduce runs over NVLink (~900 GB/s) rather than the network (~50 GB/s). Multi-node models (pipeline parallel or very large MoE) use LeaderWorkerSet or Ray on Kubernetes.",
      "Termination: set terminationGracePeriodSeconds long enough to finish in-flight streams, and fail readiness first so the load balancer stops sending new requests (preStop hook).",
      "Topology: the GPU Operator also installs DCGM exporter (GPU metrics, topic P3) and node feature discovery labels such as nvidia.com/gpu.product, which you can use in nodeSelector."
    ]
  };

  // ═════════════════════════════ P5 ═════════════════════════════
  const perM = (dollarsPerHour, tokPerSec) => dollarsPerHour / Math.max(1e-9, tokPerSec * 3600) * 1e6;
  // Illustrative decode model: Llama-3-8B BF16 on one H100 SXM, avg context 1,024 tokens, 70% of HBM BW, 50% of peak FLOP/s.
  function decodeTps(B, ctx) {
    const bytes = 16e9 + B * (ctx || 1024) * 131072;
    const tMem = bytes / (3.35e12 * 0.7), tCmp = 2 * 8e9 * B / (989e12 * 0.5);
    return B / Math.max(tMem, tCmp);
  }
  // Relative traffic over a day (peak in the evening, smaller late-morning bump).
  const traffic = h => 4 + 8 * Math.exp(-Math.pow(h - 20, 2) / 8) + 3 * Math.exp(-Math.pow(h - 11, 2) / 6);

  L.P5 = {
    min: 45,
    goals: [
      "Convert $/GPU-hour and tokens/s into $/million tokens in your head",
      "Explain why batch size, utilization and token type (input vs output) dominate cost",
      "Compare on-demand, reserved and spot pricing and pick one per workload",
      "Find the utilization at which self-hosting beats an API price"
    ],
    frames: [
      {
        t: "From $/GPU-hour to $/M tokens",
        say: "You rent GPUs by the hour but sell tokens by the million. One formula connects them. Press ▶ to build it with real numbers.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "$/GPU-hour", s: "$3.00 (H100)", c: C.orange },
            { l: "tokens/hour", s: "2,500 tok/s × 3,600 = 9.0M", c: C.blue },
            { l: "$/token", s: "$3 ÷ 9M", c: C.purple },
            { l: "$/M tokens", s: "× 1,000,000 = $0.33", c: C.green }
          ], s + 1);
          V.callout(box, "<b>$/M tokens = $/GPU-hour ÷ (tokens/s × 3,600) × 1,000,000</b>", s === 2 ? "ok" : "key");
          V.bars(box, [{ l: "1 GPU-hour costs ($)", v: 3, c: C.orange }].concat(s >= 1 ? [{ l: "tokens made in that hour (millions)", v: 9, c: C.blue }] : [])
            .concat(s >= 2 ? [{ l: "$ per M tokens", v: perM(3, 2500), c: C.green }] : []), { digits: 2, max: 10 });
          if (s === 2) V.kv(box, [["tokens/s", "is per GPU, <b>at your SLO</b> (topic P1), not the peak"], ["2× tokens/s", "→ ½ the cost per token"]]);
        }
      },
      {
        t: "Batch size moves the denominator",
        say: "Decode reads all weights once per step, whatever the batch. Batch 1 wastes that read on one token; batch 128 shares it across 128.",
        steps: 4,
        v: (box, s, V) => {
          const Bs = [1, 8, 32, 128].slice(0, s + 1);
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>tokens/s per H100</b> (Llama-3-8B decode)");
          V.bars(a, Bs.map(B => ({ l: "batch " + B, v: decodeTps(B), c: C.blue })), { max: 10000, digits: 0 });
          V.html(b, "<b>$/M output tokens</b> at $3/GPU-h");
          V.bars(b, Bs.map(B => ({ l: "batch " + B, v: perM(3, decodeTps(B)), c: B === 1 ? C.red : C.green })), { max: perM(3, decodeTps(1)), digits: 2, unit: "$/M" });
          const B = Bs[Bs.length - 1];
          V.callout(box, "Batch " + B + ": ≈ " + V.f(decodeTps(B), 0) + " tok/s → <b>$" + V.f(perM(3, decodeTps(B)), 3) + "/M</b>. " +
            (s === 0 ? "Batch 1 is capped by 3.35 TB/s ÷ 16 GB ≈ 209 tok/s at best (topic H2)." : s === 3 ? "≈ " + V.f(decodeTps(128) / decodeTps(1), 0) + "× cheaper than batch 1. But each user's TPOT grows with batch — the SLO sets the max batch." : "Same weights read, more tokens per read."), s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Idle hours still cost money",
        say: "You provision for the peak, but traffic sags at night. Average utilization = average ÷ peak. Your real $/M is the full-load $/M ÷ utilization.",
        steps: 2,
        v: (box, s, V) => {
          const pts = [];
          for (let h = 0; h <= 24; h += 0.5) pts.push([h, traffic(h)]);
          const peak = Math.max(...pts.map(p => p[1])), av = avg(pts.slice(0, -1).map(p => p[1])), util = av / peak;
          chart(box, [{ pts, c: C.blue, l: "traffic", area: true }], { xmax: 24, ymax: 14, xstep: 4, xl: "hour of day", yl: "req/s",
            hlines: [{ y: peak, c: C.red, l: "provisioned for peak" }].concat(s ? [{ y: av, c: C.green, l: "average = " + V.f(util * 100, 0) + "% of peak" }] : []) });
          V.kv(box, [["full-load cost (2,500 tok/s, $3/h)", "$" + V.f(perM(3, 2500), 3) + " /M"]].concat(s ? [["average utilization", V.f(util * 100, 0) + "%"],
            ["effective cost", "$" + V.f(perM(3, 2500), 3) + " ÷ " + V.f(util, 2) + " = <b>$" + V.f(perM(3, 2500) / util, 3) + " /M</b>"]] : []));
          if (s) V.callout(box, "Levers: autoscale replicas down at night, fill troughs with offline batch jobs, or share GPUs across models. Every point of utilization is margin.", "ok");
        }
      },
      {
        t: "Input tokens are cheap, output tokens are dear",
        say: "Prefill processes thousands of prompt tokens in one compute-bound pass. Decode makes one token per sequence per step, memory-bound.",
        steps: 2,
        v: (box, s, V) => {
          const pre = 0.5 * 989e12 / (2 * 8e9), dec = decodeTps(64);
          V.bars(box, [{ l: "prefill (input) tok/s", v: pre, c: C.purple, note: "≈ 50% of 989 TFLOP/s ÷ 16 GFLOP/token" }, { l: "decode (output) tok/s, batch 64", v: dec, c: C.green }], { digits: 0 });
          if (s) V.bars(box, [{ l: "input tokens", v: perM(3, pre), c: C.purple }, { l: "output tokens", v: perM(3, dec), c: C.green }], { digits: 3, unit: "$/M" });
          V.callout(box, s ? "Output costs ≈ " + V.f(pre / dec, 1) + "× input here. That's why API price sheets charge output tokens several times more than input — and why long answers cost more than long prompts."
            : "Llama-3-8B on one H100: prefill ≈ " + V.f(pre, 0) + " tok/s vs decode ≈ " + V.f(dec, 0) + " tok/s (illustrative model).");
        }
      },
      {
        t: "On-demand, reserved, spot",
        say: "Same H100, three prices. Commitment buys a discount; spot is cheapest but can vanish with short notice.",
        steps: 2,
        v: (box, s, V) => {
          const tiers = [["on-demand", 4.0, C.red], ["reserved 1–3 yr", 2.5, C.orange], ["spot / preemptible", 1.8, C.green]];
          V.bars(box, tiers.map(t => ({ l: t[0], v: t[1], c: t[2] })), { digits: 2, unit: "$/GPU-h", max: 4.5 });
          if (s) {
            V.bars(box, tiers.map(t => ({ l: t[0] + " → $/M", v: perM(t[1], 2500), c: t[2], note: "at 2,500 tok/s" })), { digits: 3, unit: "$/M" });
            V.cmp(box, [
              { h: "On-demand", c: C.red, items: ["burst above your base", "new launches, unknown demand"] },
              { h: "Reserved", c: C.orange, items: ["the steady base load", "only pays off if you keep it busy"] },
              { h: "Spot", c: C.green, items: ["offline batch, evals, embeddings", "must checkpoint / retry"] }
            ]);
          }
          V.callout(box, "Illustrative prices — they vary by cloud, region and year. Plug your own into the lab.", "key");
        }
      },
      {
        t: "Lab: self-host or call an API?",
        say: "Set GPU price, tokens/s per GPU at SLO, utilization, and an API's price for a similar model. Find the break-even utilization.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "p", l: "$ per GPU-hour", min: 0.5, max: 10, step: 0.1, v: 3, unit: "$" },
            { id: "t", l: "tokens/s per GPU at SLO", min: 100, max: 20000, step: 100, v: 2500 },
            { id: "u", l: "average utilization", min: 5, max: 100, step: 5, v: 60, unit: "%" },
            { id: "api", l: "API price ($/M tokens)", min: 0.05, max: 20, step: 0.05, v: 0.6, unit: "$" }
          ], (x, out) => {
            const full = perM(x.p, x.t), eff = full / (x.u / 100), be = 100 * full / x.api;
            V.kv(out, [["at 100% busy", "$" + x.p + " ÷ (" + V.f(x.t) + " × 3,600) × 1e6 = $" + V.f(full, 3) + " /M"],
              ["at " + x.u + "% utilization", "<b>$" + V.f(eff, 3) + " /M</b>"],
              ["break-even utilization", be <= 100 ? "<b>" + V.f(be, 0) + "%</b> — above this, self-hosting is cheaper" : "<b style='color:#eb5757'>never</b> — even 100% busy costs more than the API"],
              ["monthly GPU bill (1 GPU, 730 h)", "$" + V.f(x.p * 730, 0)]]);
            V.bars(out, [{ l: "self-host @100%", v: full, c: C.teal }, { l: "self-host @" + x.u + "%", v: eff, c: eff <= x.api ? C.green : C.red }, { l: "API", v: x.api, c: C.gray }], { unit: "$/M", digits: 3 });
            const curve = [];
            for (let u = 5; u <= 100; u += 2.5) curve.push([u, full / (u / 100)]);
            chart(out, [{ pts: curve, c: C.orange, l: "self-host $/M vs utilization" }], { xmin: 0, xmax: 100, ymax: Math.max(x.api, full) * 4, h: 220, xl: "utilization (%)", yl: "$/M",
              hlines: [{ y: x.api, c: C.gray, l: "API" }], pts: [{ x: x.u, y: eff, c: eff <= x.api ? C.green : C.red, l: "you" }], yfmt: v => V.f(v, 2) });
          });
        }
      },
      {
        t: "Levers, and the classic mistake",
        say: "Each lever multiplies tokens/s at the same SLO. Gains are illustrative — measure yours. The mistake: pricing from peak, not from SLO throughput.",
        steps: 4,
        v: (box, s, V) => {
          const steps = [["baseline BF16, at SLO", 2500], ["+ FP8 weights & KV (×1.6)", 4000], ["+ prefix caching (×1.3)", 5200], ["+ speculative decoding (×1.4)", 7280]];
          V.bars(box, steps.slice(0, s + 1).map((q, i) => ({ l: q[0], v: perM(3, q[1]), c: i ? C.green : C.gray, note: V.f(q[1], 0) + " tok/s" })), { unit: "$/M", digits: 3, max: 0.35 });
          if (s === 3) {
            V.bars(box, [{ l: "✗ peak tok/s (SLO violated)", v: perM(3, 4000), c: C.red, note: "4,000 tok/s — looks cheap" }, { l: "✓ tok/s at SLO", v: perM(3, 2500), c: C.green, note: "2,500 tok/s — the real cost" }], { unit: "$/M", digits: 3 });
            V.callout(box, "Never quote cost from peak throughput: if users get bad latency, that capacity isn't sellable. Use goodput (topic P1).", "warn");
          }
        }
      }
    ],
    quiz: [
      { q: "H100 at $3/hour serving 2,500 tokens/s. Cost per million tokens ($)?", num: 0.3333, tol: 0.02, unit: "$/M",
        why: "3 ÷ (2,500 × 3,600) × 1e6 = 3 ÷ 9,000,000 × 1e6 ≈ $0.33." },
      { q: "$4/GPU-hour, 2,000 tokens/s at full load, but the GPU is busy only 50% of the time. Effective $/M tokens?", num: 1.111, tol: 0.02, unit: "$/M",
        why: "Full load: 4 ÷ (2,000 × 3,600) × 1e6 = $0.556. ÷ 0.5 utilization = $1.11." },
      { q: "Output throughput doubles at the same SLO. Cost per token…", opts: ["doubles", "stays the same", "halves", "drops 4×"], a: 2,
        why: "Throughput at SLO is the denominator; $/hour is unchanged." },
      { q: "Best workload for spot/preemptible GPUs?", opts: ["Interactive chat with a p95 TTFT SLO", "Offline batch summarization that can retry", "The single replica of a critical API", "Anything latency-sensitive"], a: 1,
        why: "Spot can be reclaimed at short notice; only interruptible, retryable work fits." }
    ],
    build: {
      task: "Write cost_model.py: $/M tokens across pricing tiers and utilizations, plus break-even against an API price.",
      steps: [
        "Function cost_per_m(dollars_per_hour, tok_s, util=1.0).",
        "Table: tiers (on-demand, reserved, spot) × utilization (30, 60, 90%).",
        "Separate input (prefill) and output (decode) token costs and blend them for a 3:1 input:output workload.",
        "Print the break-even utilization vs an API price."
      ],
      code: `def cost_per_m(dollars_per_hour, tok_s, util=1.0):
    return dollars_per_hour / (tok_s * util * 3600) * 1e6

TIERS = {"on-demand": 4.0, "reserved": 2.5, "spot": 1.8}       # $/GPU-hour, illustrative
OUT_TOK_S, IN_TOK_S = 2500, 30000                               # per GPU, measured at SLO
API_OUT, API_IN = 0.60, 0.15                                    # $/M from a provider's price sheet

print(f"{'tier':10} " + " ".join(f"util {u:>3.0%}" for u in (0.3, 0.6, 0.9)))
for name, price in TIERS.items():
    row = [cost_per_m(price, OUT_TOK_S, u) for u in (0.3, 0.6, 0.9)]
    print(f"{name:10} " + " ".join(f"   \${c:6.3f}" for c in row))

# Blended cost for a workload with 3 input tokens per output token.
price, util = TIERS["reserved"], 0.6
gpu_s_per_req = 3000 / IN_TOK_S + 1000 / OUT_TOK_S           # 3,000 in + 1,000 out tokens
cost_req = price / 3600 * gpu_s_per_req / util
api_req = 3000 / 1e6 * API_IN + 1000 / 1e6 * API_OUT
print(f"per request: self-host \${cost_req:.5f} vs API \${api_req:.5f}")

full = cost_per_m(price, OUT_TOK_S)
print(f"output-only break-even utilization vs API: {full / API_OUT:.0%}")`,
      check: "reserved @60% prints ≈ $0.463/M; on-demand @30% ≈ $1.48/M. Per-request self-host ≈ $0.00056 vs API $0.00105; break-even ≈ 46%."
    },
    misc: [
      "Measure tokens/s at SLO with your real length mix (topic P2). A config that doubles throughput but breaks TPOT SLO doesn't halve cost — it loses customers.",
      "Prefill and decode cost differently, so a single $/M is a blend. Long-context RAG (10K-token prompts, 200-token answers) is prefill-dominated; prefix caching can remove most of that cost. Chat with long answers is decode-dominated; batching, FP8 and speculative decoding help most.",
      "Tokens per joule matters at scale: an H100 SXM draws up to ~700 W. Power and cooling are a large share of on-prem total cost of ownership; FP8/FP4 and higher batch raise tokens per joule.",
      "Hidden costs: idle warm pools (topic P4), N+1 redundancy (topic P6), engineers' time, egress, storage of weights, and evaluation runs. Self-hosting usually wins only at high, steady utilization or when you need control (privacy, custom models, latency).",
      "Right-size the GPU: a small model on an H100 may be memory-bandwidth-bound at low batch; an L4 or A10 can give a lower $/M if the SLO allows. Compare $/M at SLO across GPU types, not $/hour."
    ]
  };

  // ═════════════════════════════ P6 ═════════════════════════════
  const PLAN_MODELS = {
    "8b": { n: "Llama-3-8B · 1× H100", gpus: 1, kib: 128, pool: 80 * 0.9 - 16 },
    "70b": { n: "Llama-3-70B · 4× H100 (TP=4)", gpus: 4, kib: 320, pool: 4 * 80 * 0.9 - 140 }
  };
  const TPEAK = Math.max(...Array.from({ length: 241 }, (_, i) => traffic(i / 10)));
  function littleReqs() {
    const r = rng(77), out = [];
    let t = 0;
    while (t < 24) { t += expo(r, 0.5); out.push({ a: t, d: 2 + 2 * r() }); }
    return out;
  }

  L.P6 = {
    min: 50,
    goals: [
      "Size a deployment from the PEAK hour: demand ÷ per-replica rate at SLO × headroom, then N+1",
      "Use Little's law to get concurrent sessions and check they fit in KV memory",
      "Tell whether a replica is compute-limited or KV-limited",
      "Explain why autoscaling alone can't replace headroom"
    ],
    frames: [
      {
        t: "Plan for the peak, not the average",
        say: "Traffic has a daily shape. Capacity sized for the average fails every evening. Size for the peak plus headroom.",
        steps: 3,
        v: (box, s, V) => {
          const pts = [];
          for (let h = 0; h <= 24; h += 0.5) pts.push([h, traffic(h) * 20 / TPEAK]);
          const peak = Math.max(...pts.map(p => p[1])), av = avg(pts.slice(0, -1).map(p => p[1]));
          const hl = [{ y: av, c: C.orange, l: "capacity = average (" + V.f(av, 1) + " req/s)" }];
          if (s >= 2) hl.push({ y: peak * 1.3, c: C.green, l: "peak × 1.3 headroom = " + V.f(peak * 1.3, 1) });
          const bands = [];
          if (s >= 1) { let st = null; pts.forEach(p => { if (p[1] > av && st == null) st = p[0]; if (p[1] <= av && st != null) { bands.push({ x1: st, x2: p[0], c: C.red, l: "unserved" }); st = null; } }); if (st != null) bands.push({ x1: st, x2: 24, c: C.red }); }
          chart(box, [{ pts, c: C.blue, l: "arrivals (req/s)", area: true }], { xmax: 24, xstep: 4, ymax: 28, xl: "hour of day", yl: "req/s", hlines: hl, bands });
          V.callout(box, ["Peak ≈ " + V.f(peak, 1) + " req/s around 20:00; average ≈ " + V.f(av, 1) + ".",
            "Sized for the average: every red period has more arrivals than capacity → queues grow → TTFT p99 explodes (topic P1).",
            "Sized for peak × 1.3: absorbs bursts within the peak hour, forecast error, and a slow replica. Night-time idle capacity is the price (topic P5)."][s], s === 1 ? "warn" : s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Little's law: how many are in flight",
        say: "Requests arrive at λ per second and each stays W seconds. On average L = λ × W are inside at once. Watch the cursor count them.",
        v: (box, s, V) => {
          const reqs = littleReqs(), ends = [];
          reqs.forEach(q => { let l = ends.findIndex(e => e <= q.a); if (l < 0) l = ends.length; ends[l] = q.a + q.d; q.lane = l; });
          const nl = ends.length, hold = V.col(box);
          const draw = t => {
            hold.innerHTML = "";
            const W = 700, H = 40 + nl * 14, X = x => 20 + (W - 40) * x / 20;
            const sv = V.svg(hold, W, H);
            let inside = 0;
            reqs.forEach(q => {
              if (q.a > 20) return;
              const on = q.a <= t && t < q.a + q.d;
              if (on) inside++;
              rect(sv, X(q.a), 8 + q.lane * 14, X(Math.min(20, q.a + q.d)) - X(q.a), 10, on ? C.orange : C.blue, on ? 0.95 : 0.35, 3);
            });
            ln(sv, X(t), 2, X(t), H - 22, C.red, false, 2.5);
            for (let k = 0; k <= 20; k += 2) V.text(sv, X(k), H - 10, k + (k ? "" : " s"), { size: 10, opacity: 0.7 });
            V.kv(hold, [["arrival rate λ", "2 req/s"], ["avg time inside W", "3 s"], ["Little's law L = λ × W", "<b>6</b> in flight on average"],
              ["counted at t = " + V.f(t, 1) + " s", "<b style='color:" + C.orange + "'>" + inside + "</b> (fluctuates around 6)"]]);
          };
          draw(10);
          V.tick(box, 350, n => draw(4 + (n * 0.25) % 16));
          V.callout(box, "For LLMs: W = E2E latency = TTFT + TPOT × (n_out − 1). 20 req/s × 10 s = <b>200 concurrent sessions</b>, each holding KV memory (topic M1).");
        }
      },
      {
        t: "Two ceilings: compute and KV memory",
        say: "A replica's capacity is the LOWER of two limits: tokens/s at SLO (compute) and sessions that fit in KV memory ÷ latency.",
        steps: 2,
        v: (box, s, V) => {
          const pool = 56, kib = 128, e2e = 10, rate = 2500, out = 500;
          const prompt = s ? 32000 : 1500, ctx = prompt + out;
          const sessGB = ctx * kib * 1024 / 1e9, sess = Math.floor(pool / sessGB);
          const comp = rate / out, kvq = sess / e2e, bind = comp <= kvq ? "compute" : "KV";
          V.bars(box, [{ l: "compute ceiling", v: comp, c: bind === "compute" ? C.red : C.green, note: V.f(rate) + " tok/s ÷ " + out + " out tok" },
            { l: "KV ceiling", v: kvq, c: bind === "KV" ? C.red : C.green, note: sess + " sessions ÷ " + e2e + " s" }], { unit: "req/s", digits: 1 });
          V.mem(box, [{ l: "weights", v: 16, c: C.blue }, { l: sess + " sessions × " + V.f(sessGB, 2) + " GB", v: sess * sessGB, c: C.purple }], 72, { title: "Llama-3-8B on H100 — usable 72 GB (90%)" });
          V.callout(box, s ? "32K-token prompts: each session needs " + V.f(sessGB, 1) + " GB → only " + sess + " fit → <b>KV-limited</b> at " + V.f(kvq, 1) + " req/s. Fixes: FP8 KV (2×), GQA models, more GPUs per replica, prefix caching."
            : "Chat (1,500 in + 500 out): " + sess + " sessions fit, KV ceiling " + V.f(kvq, 1) + " req/s ≫ compute ceiling " + V.f(comp, 1) + " req/s → <b>compute-limited</b>.", s ? "warn" : "key");
        }
      },
      {
        t: "N+1: survive one failure at peak",
        say: "GPUs fail (XID errors, node drains, deploys). With one spare replica, losing one still leaves enough capacity for the peak.",
        steps: 2,
        v: (box, s, V) => {
          const demand = 10000, rate = 2500;
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          const show = (col, n, title) => {
            const alive = s ? n - 1 : n, per = demand / alive / rate * 100;
            V.html(col, "<b>" + title + "</b> — " + (s ? "1 replica down" : "all healthy"));
            V.bars(col, Array.from({ length: n }, (_, i) => ({ l: "replica " + (i + 1), v: s && i === n - 1 ? 0 : per, c: s && i === n - 1 ? C.gray : per >= 95 ? C.red : per >= 80 ? C.orange : C.green, note: s && i === n - 1 ? "down" : "" })),
              { unit: "% busy", max: 100, digits: 0 });
          };
          show(a, 5, "5 replicas (headroom only)");
          show(b, 6, "6 replicas (N+1)");
          V.callout(box, s ? "Without the spare: 4 replicas at 100% → queues, SLO breach until a new pod loads (minutes, topic P4). With N+1: 5 replicas at 80% → still inside SLO."
            : "Peak demand 10,000 tok/s, each replica 2,500 tok/s at SLO.", s ? "warn" : "key");
        }
      },
      {
        t: "Worked example: 20 req/s chat on H100s",
        say: "Llama-3-8B, peak 20 req/s, 1,500 prompt + 500 output tokens, TTFT 0.5 s, TPOT 19 ms. Press ▶ to walk the pipeline.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Demand", s: "20 × 500 = 10,000 tok/s", c: C.blue },
            { l: "÷ rate at SLO", s: "÷ 2,500 = 4.0", c: C.purple },
            { l: "× headroom", s: "× 1.3 = 5.2", c: C.orange },
            { l: "round up", s: "6 replicas", c: C.orange },
            { l: "+1 spare", s: "7 replicas = 7 H100", c: C.green },
            { l: "KV check", s: "Little's law", c: C.teal }
          ], s);
          const rows = [["output demand at peak", "20 req/s × 500 tokens = <b>10,000 tok/s</b>"], ["per-replica rate (measured at SLO, topic P2)", "2,500 tok/s → 10,000 ÷ 2,500 = <b>4.0</b> replicas"],
            ["headroom 30%", "4.0 × 1.3 = <b>5.2</b>"], ["whole replicas", "<b>6</b>"], ["N+1", "<b>7 replicas → 7 H100</b> (≈ $21/h at $3/GPU-h)"],
            ["KV check", "E2E = 0.5 + 0.019 × 499 ≈ 10 s → 20 × 10 = 200 sessions; ÷ 6 ≈ 34 per replica × 0.26 GB = <b>8.7 GB ≪ 56 GB</b> ✓"]];
          V.kv(box, rows.slice(0, s + 1));
          if (s === 5) V.mem(box, [{ l: "weights", v: 16, c: C.blue }, { l: "34 sessions KV", v: 34 * 0.262, c: C.purple }], 72, { title: "one replica at peak (usable 72 GB)" });
        }
      },
      {
        t: "Lab: capacity calculator",
        say: "Set peak traffic, lengths, per-replica speed, latency and headroom. See replicas, GPUs, which ceiling binds, and the daily curve against capacity.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model / replica", v: "8b", opts: Object.keys(PLAN_MODELS).map(k => [k, PLAN_MODELS[k].n]) },
            { id: "qps", l: "Peak arrivals (req/s)", min: 1, max: 200, step: 1, v: 20 },
            { id: "out", l: "Output tokens / request", min: 50, max: 4000, step: 50, v: 500 },
            { id: "inp", l: "Prompt tokens / request", min: 100, max: 32000, step: 100, v: 1500 },
            { id: "rate", l: "Replica output tok/s at SLO", min: 200, max: 20000, step: 100, v: 2500 },
            { id: "ttft", l: "TTFT (s)", min: 0.1, max: 5, step: 0.1, v: 0.5 },
            { id: "tpot", l: "TPOT (ms)", min: 5, max: 100, step: 1, v: 19 },
            { id: "h", l: "Headroom", min: 0, max: 100, step: 5, v: 30, unit: "%" },
            { id: "n1", l: "Redundancy", v: "1", opts: [["1", "N+1 spare"], ["0", "no spare"]] }
          ], (x, out) => {
            const M = PLAN_MODELS[x.m], hr = 1 + x.h / 100, spare = Number(x.n1) || 0;
            const e2e = x.ttft + x.tpot / 1000 * (x.out - 1), conc = x.qps * e2e;
            const sessGB = (x.inp + x.out) * M.kib * 1024 / 1e9, perSess = Math.floor(M.pool / sessGB);
            const compRep = x.qps * x.out / x.rate;
            if (perSess < 1) {
              V.kv(out, [["KV per session", V.f(sessGB, 1) + " GB"], ["KV pool per replica", V.f(M.pool, 0) + " GB"]]);
              V.callout(out, "One session doesn't fit in a replica's KV pool. Use more GPUs per replica (bigger TP), FP8 KV, or shorter contexts.", "warn");
              return;
            }
            const kvRep = conc / perSess, base = Math.max(compRep, kvRep), need = Math.max(1, Math.ceil(base * hr - 1e-9));
            const reps = need + spare, gpus = reps * M.gpus, bind = compRep >= kvRep ? "compute" : "KV memory";
            const perRepQps = Math.min(x.rate / x.out, perSess / e2e);
            V.kv(out, [["E2E = TTFT + TPOT × (n−1)", V.f(e2e, 1) + " s → concurrency " + V.f(x.qps, 0) + " × " + V.f(e2e, 1) + " = <b>" + V.f(conc, 0) + "</b> sessions"],
              ["KV per session / fit per replica", V.f(sessGB, 2) + " GB / " + perSess],
              ["replicas: compute vs KV", V.f(compRep, 2) + " vs " + V.f(kvRep, 2) + " → <b>" + bind + "-limited</b>"],
              ["× headroom, round up, + spare", V.f(base * hr, 2) + " → " + need + (spare ? " + 1" : "") + " = <b>" + reps + " replicas = " + gpus + " GPUs</b>"],
              ["cost at $3/GPU-h", "$" + V.f(gpus * 3, 0) + "/h · $" + V.f(gpus * 3 * 730, 0) + "/month"]]);
            V.bars(out, [{ l: "compute-limited", v: compRep, c: bind === "compute" ? C.red : C.gray }, { l: "KV-limited", v: kvRep, c: bind === "KV memory" ? C.red : C.gray },
              { l: "× headroom", v: base * hr, c: C.orange }, { l: "final (incl. spare)", v: reps, c: C.green }], { unit: "replicas", digits: 2 });
            const pts = [];
            for (let hh = 0; hh <= 24; hh += 0.5) pts.push([hh, traffic(hh) * x.qps / TPEAK]);
            const capQ = need * perRepQps;
            chart(out, [{ pts, c: C.blue, l: "arrivals", area: true }], { xmax: 24, xstep: 4, ymax: Math.max(capQ, x.qps) * 1.25, h: 220, xl: "hour of day", yl: "req/s",
              hlines: [{ y: capQ, c: C.green, l: need + " replicas ≈ " + V.f(capQ, 1) + " req/s" }].concat(spare ? [{ y: reps * perRepQps, c: C.teal, l: "with spare" }] : []) });
          });
        }
      },
      {
        t: "Mistakes that break capacity plans",
        say: "Most capacity incidents come from the same few assumptions. Check each before you sign off a plan.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "✗ Common mistakes", c: C.red, items: ["average hour instead of peak", "vendor peak tok/s, not tok/s at SLO", "ignoring prompt tokens (prefill load)", "no KV check — long contexts", "no spare; one zone", "assuming autoscaling reacts in seconds"] },
            { h: "✓ What engineers do", c: C.green, items: ["forecast peak per traffic class", "benchmark rate at SLO with real lengths (P2)", "budget prefill + decode tokens", "Little's law → sessions → KV GB", "N+1 per zone/failure domain", "warm pools: pods take minutes (P4)"] }
          ]);
          V.gantt(box, ["traffic", "autoscaler"], [{ lane: 0, x: 0, w: 2, l: "spike starts", c: C.red }, { lane: 0, x: 2, w: 6, l: "users see queueing", c: C.orange },
            { lane: 1, x: 0.5, w: 1, l: "detect", c: C.gray }, { lane: 1, x: 1.5, w: 0.5, l: "", c: C.gray }, { lane: 1, x: 2, w: 4.5, l: "new pod loading (≈ 4.5 min)", c: C.purple }, { lane: 1, x: 6.5, w: 1.5, l: "serving", c: C.green }],
            { T: 8, unit: "min", tick: 1 });
          V.callout(box, "Headroom covers the minutes before autoscaling catches up. Autoscale on queue depth or KV usage (topic P3), not on CPU.", "ok");
        }
      }
    ],
    quiz: [
      { q: "20 requests/s arrive; each takes 10 s end to end. How many concurrent sessions (Little's law)?", num: 200, tol: 0.01, unit: "sessions",
        why: "L = λ × W = 20 × 10 = 200." },
      { q: "Peak demand 10,000 output tok/s, each GPU sustains 2,500 tok/s at SLO, headroom 1.3. How many GPUs (round up, before N+1)?", num: 6, tol: 0.001, unit: "GPUs",
        why: "10,000 ÷ 2,500 = 4; × 1.3 = 5.2; round up → 6 (7 with N+1)." },
      { q: "200 concurrent sessions × 2,000 tokens each × 128 KiB/token (Llama-3-8B BF16). Total KV in GB (10⁹ bytes)?", num: 52.4, tol: 0.03, unit: "GB",
        why: "200 × 2,000 × 131,072 B = 52,428,800,000 B ≈ 52.4 GB — spread across replicas, compare with each replica's KV pool." },
      { q: "A plan uses the average hourly traffic. What happens?", opts: ["It's fine; autoscaling fixes it instantly", "It under-provisions every peak: queues grow and TTFT p99 breaks the SLO", "It over-provisions", "Only cost changes"], a: 1,
        why: "Peaks exceed the average by 2× or more; new pods take minutes to load (P4), so headroom must exist in advance." }
    ],
    build: {
      task: "Write capacity.py: a peak-hour capacity calculator that checks compute AND KV memory.",
      steps: [
        "Inputs: peak QPS, prompt/output tokens, TTFT, TPOT, per-replica tok/s at SLO, KV bytes/token, KV pool per replica, headroom, spare.",
        "E2E = TTFT + TPOT × (n_out − 1); concurrency = QPS × E2E (Little's law).",
        "Replicas = max(compute-limited, KV-limited) × headroom, round up, + N+1.",
        "Print both limits, which one binds, replicas and GPUs. Try a 32K-token prompt and watch KV take over."
      ],
      code: `import math

def plan(qps, prompt, out, ttft, tpot, rate, kv_bytes_tok, pool_gb, gpus_per_rep=1, headroom=1.3, spare=1):
    e2e = ttft + tpot * (out - 1)                          # seconds
    conc = qps * e2e                                       # Little's law
    sess_gb = (prompt + out) * kv_bytes_tok / 1e9
    fit = int(pool_gb // sess_gb)
    if fit < 1:
        raise ValueError(f"one session needs {sess_gb:.1f} GB > pool {pool_gb} GB")
    compute_reps = qps * out / rate
    kv_reps = conc / fit
    need = max(1, math.ceil(max(compute_reps, kv_reps) * headroom - 1e-9))
    reps = need + spare
    print(f"E2E {e2e:.1f}s  concurrency {conc:.0f}  KV/session {sess_gb:.2f} GB  fit/replica {fit}")
    print(f"replicas: compute {compute_reps:.2f}  KV {kv_reps:.2f}  -> "
          f"{'compute' if compute_reps >= kv_reps else 'KV'}-limited")
    print(f"=> {need} + {spare} spare = {reps} replicas = {reps * gpus_per_rep} GPUs\\n")
    return reps * gpus_per_rep

KV_8B = 2 * 32 * 8 * 128 * 2                               # 131,072 B/token (topic M1)
POOL_8B = 80 * 0.9 - 16                                    # GB per H100 replica
plan(20, 1500, 500, 0.5, 0.019, 2500, KV_8B, POOL_8B)      # chat: compute-limited
plan(20, 32000, 500, 2.0, 0.025, 2000, KV_8B, POOL_8B)     # long RAG: KV-limited`,
      check: "Chat prints concurrency ≈ 200, compute-limited, 6 + 1 = 7 GPUs. Long-RAG prints ~4.3 GB per session, 13 fit per replica, KV-limited, ≈ 30 GPUs."
    },
    misc: [
      "Little's law (L = λW) holds for any stable system regardless of arrival distribution — but only on averages. Peaks in concurrency are higher, so give KV the same headroom as compute.",
      "Prefill counts too: 20 req/s × 1,500 prompt tokens = 30,000 prefill tok/s. On one H100 an 8B model prefills ≈ 30K tok/s at 50% MFU, so prompt-heavy traffic can need its own capacity (or a separate prefill pool with disaggregation).",
      "Per-replica rate is not a constant: it depends on batch size, which depends on concurrency, which depends on the SLO. Always measure 'tok/s at SLO' with your length mix (topic P2) and plan from that point on the curve.",
      "Redundancy is per failure domain: N+1 inside one zone doesn't help if the zone goes down. Critical services spread replicas across zones (N+1 per zone or 2N), which can dominate cost for small deployments.",
      "Autoscaling for LLMs reacts on queue depth, KV usage or SLO burn (topic P3), with scale-up delays of minutes (topic P4). Scheduled scaling for known daily peaks plus a warm pool is often better than purely reactive scaling."
    ]
  };

  // @@END
})();
