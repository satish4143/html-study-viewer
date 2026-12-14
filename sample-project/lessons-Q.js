// Visual lessons — pillar Q (Numerics & Quantization). Schema: see learn-kit.js header and lessons-M.js.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C, K = window.V;

  // ── shared numerics helpers ─────────────────────────────
  const FMT = {
    fp32: { n: "FP32", e: 8, m: 23, bias: 127, ieee: true },
    bf16: { n: "BF16", e: 8, m: 7, bias: 127, ieee: true },
    fp16: { n: "FP16", e: 5, m: 10, bias: 15, ieee: true },
    e5m2: { n: "FP8 E5M2", e: 5, m: 2, bias: 15, ieee: true },
    e4m3: { n: "FP8 E4M3", e: 4, m: 3, bias: 7, max: 448 },
    fp4: { n: "FP4 E2M1", e: 2, m: 1, bias: 1, max: 6 },
    int8: { n: "INT8", int: true, max: 127 }
  };
  Object.keys(FMT).forEach(k => {
    const f = FMT[k];
    if (f.ieee) f.max = (2 - Math.pow(2, -f.m)) * Math.pow(2, Math.pow(2, f.e) - 2 - f.bias);
    f.tiny = f.int ? 1 : Math.pow(2, 1 - f.bias - f.m);
  });

  // round |x| to nearest representable value of format f (round-to-nearest; IEEE overflow → inf, others saturate)
  function fq(x, f) {
    const sg = x < 0 ? -1 : 1, a = Math.abs(x);
    if (f.int) { const r = Math.min(sg < 0 ? 128 : 127, Math.round(a)); return { q: sg * r, sat: Math.round(a) > r, under: r === 0 && a > 0 }; }
    if (a === 0) return { q: 0 };
    const emin = 1 - f.bias;
    const e = Math.max(Math.floor(Math.log2(a)), emin);
    const st = Math.pow(2, e - f.m);
    let q = Math.round(a / st) * st;
    if (q > f.max) {
      if (f.ieee) return { q: sg * Infinity, inf: true };
      return { q: sg * f.max, sat: true };
    }
    return { q: sg * q, under: q === 0 };
  }
  const FP4V = [0, 0.5, 1, 1.5, 2, 3, 4, 6];
  function fp4r(v) {
    const a = Math.min(Math.abs(v), 6);
    let best = 0;
    FP4V.forEach(g => { if (Math.abs(a - g) < Math.abs(a - best)) best = g; });
    return v < 0 && best ? -best : best;
  }
  function fmtN(v) {
    if (!isFinite(v)) return "∞";
    if (v === 0) return "0";
    const a = Math.abs(v);
    if (a >= 1e5 || a < 1e-3) return v.toExponential(3);
    return String(Number(v.toPrecision(6)));
  }
  function bitsOf(f, v, inf) {
    if (f.int) { const u = (Math.round(v) + 256) % 256; const b = u.toString(2).padStart(8, "0"); return { s: b[0], e: "", m: b.slice(1) }; }
    const s = v < 0 ? "1" : "0", a = Math.abs(v), emin = 1 - f.bias;
    let E = 0, M = 0;
    if (inf) { E = Math.pow(2, f.e) - 1; M = 0; }
    else if (a > 0) {
      const e = Math.floor(Math.log2(a));
      if (e < emin) { E = 0; M = Math.round(a / Math.pow(2, emin - f.m)); }
      else { E = e + f.bias; M = Math.round((a / Math.pow(2, e) - 1) * Math.pow(2, f.m)); }
    }
    return { s, e: E.toString(2).padStart(f.e, "0"), m: M.toString(2).padStart(f.m, "0") };
  }
  function drawBits(sv, x, y, b, cw, o) {
    o = o || {};
    const hh = o.h || 26;
    const segs = [["s", b.s, C.red, "sign"], ["e", b.e, C.blue, "exponent"], ["m", b.m, o.int ? C.purple : C.green, o.int ? "value (two's complement)" : "mantissa"]];
    let cx = x;
    segs.forEach(sg => {
      const k = sg[0], str = sg[1], c = sg[2], name = sg[3];
      if (!str) return;
      const dim = o.hl && o.hl !== k;
      for (let i = 0; i < str.length; i++) {
        const r = K.s(sv, "rect", { x: cx + i * cw, y, width: cw - 2, height: hh, rx: 3 });
        r.style.cssText = "fill:" + c + ";fill-opacity:" + (dim ? 0.1 : 0.55) + ";stroke:" + c;
        if (o.digits !== false) K.text(sv, cx + i * cw + (cw - 2) / 2, y + hh / 2, str[i], { size: Math.min(14, cw * 0.75), weight: 600, opacity: dim ? 0.4 : 1 });
      }
      if (o.names) K.text(sv, cx + (str.length * cw) / 2, y + hh + 12, name + " (" + str.length + ")", { size: 11, color: c, opacity: dim ? 0.4 : 1 });
      cx += str.length * cw + (o.gap == null ? 4 : o.gap);
    });
    return cx;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function gauss(n, seed) {
    const r = rng(seed), out = [];
    while (out.length < n) { const u = Math.max(r(), 1e-12), v = r(); out.push(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); }
    return out;
  }
  // FP4 block quantization. sc: "e8m0" (power-of-two scale), "e4m3" (FP8 scale × FP32 tensor scale), "fp16" (exact scale)
  function blockQ(x, B, sc) {
    const amaxT = Math.max.apply(null, x.map(Math.abs)) || 1;
    const sT = amaxT / (6 * 448);
    const out = [];
    for (let i = 0; i < x.length; i += B) {
      const blk = x.slice(i, i + B);
      const amax = Math.max.apply(null, blk.map(Math.abs));
      let s = amax > 0 ? amax / 6 : 1;
      if (sc === "e8m0") s = Math.pow(2, Math.ceil(Math.log2(s)));
      else if (sc === "e4m3") { s = fq(s / sT, FMT.e4m3).q * sT; if (!(s > 0)) s = sT; }
      blk.forEach(v => out.push(fp4r(v / s) * s || 0));
    }
    return out;
  }
  function nGPU(wGB, mem) { const k = Math.ceil(wGB / (0.7 * mem)); let n = 1; while (n < k) n *= 2; return n; }

  // ═════════════════════════ Q1 ═════════════════════════
  L.Q1 = {
    min: 45,
    goals: [
      "Draw the sign / exponent / mantissa layout of FP32, BF16, FP16, FP8 (E4M3, E5M2) and FP4 from memory",
      "Explain range vs precision, and why LLMs serve in BF16 rather than FP16",
      "Convert model size between formats and predict overflow, saturation and underflow"
    ],
    frames: [
      {
        t: "Fewer bits = fewer bytes to move",
        say: "Same Llama-3-70B in four formats. Decode reads every weight for every token, so half the bytes ≈ twice the speed ceiling.",
        steps: 4,
        v: (box, s, V) => {
          const rows = [["FP32", 4, C.gray], ["BF16", 2, C.blue], ["FP8", 1, C.orange], ["FP4", 0.5, C.red]];
          V.bars(box, rows.slice(0, s + 1).map(r => ({ l: r[0] + " · " + r[1] + " B/param", v: 70 * r[1], c: r[2],
            note: "batch-1 ceiling ≈ " + V.f(3350 / (70 * r[1]), 0) + " tok/s at 3.35 TB/s" })), { unit: "GB", max: 280, digits: 0 });
          V.mem(box, [{ l: rows[s][0] + " weights", v: 70 * rows[s][1], c: rows[s][2] }], 80, { title: "one H100 (80 GB)" });
          V.callout(box, [
            "FP32: 4 bytes per number → 280 GB. Never used to serve; it lives in accumulators and training master weights.",
            "BF16: 2 bytes → 140 GB. The serving default. Still needs 2 H100s.",
            "FP8: 1 byte → 70 GB. Fits one H100, with little room left for KV (topic M1).",
            "FP4: ½ byte → 35 GB (+ scale overhead, topic Q3). Only 16 bit patterns, so it needs scaling to be usable."][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "Anatomy of a float: sign · exponent · mantissa",
        say: "A float is base-2 scientific notation: ± 1.mantissa × 2^(exponent − bias). Step through BF16 encoding 6.5.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 90);
          const end = drawBits(sv, 60, 20, { s: "0", e: "10000001", m: "1010000" }, 36, { hl: s === 0 ? null : ["s", "e", "m"][s - 1], names: true, gap: 10 });
          V.text(sv, end + 30, 33, "= 6.5", { size: 18, weight: 700, color: s === 3 ? C.green : "currentColor", opacity: s === 3 ? 1 : 0.3 });
          V.kv(box, [
            ["sign", s >= 1 ? "0 → <b>+</b>" : "?"],
            ["exponent", s >= 2 ? "10000001₂ = 129 → 129 − bias 127 = 2 → <b>× 2² = × 4</b>" : "?"],
            ["mantissa", s >= 3 ? ".1010000₂ → 1 + ½ + ⅛ = <b>1.625</b> (the leading 1 is implicit)" : "?"],
            ["value", s >= 3 ? "+ 1.625 × 4 = <b>6.5</b> ✓" : "?"]
          ]);
          V.callout(box, "Exponent bits buy <b>range</b> (how big or small). Mantissa bits buy <b>precision</b> (how fine the steps are inside each power of two).", s === 3 ? "ok" : "key");
        }
      },
      {
        t: "The family, drawn to scale",
        say: "One square = one bit. Same colours: red sign, blue exponent, green mantissa. Fewer bits means less memory and fewer, coarser values.",
        steps: 3,
        v: (box, s, V) => {
          const rows = [
            ["FP32", 8, 23, "max 3.4e38", 0], ["BF16", 8, 7, "max 3.4e38", 0], ["FP16", 5, 10, "max 65,504", 0],
            ["FP8 E4M3", 4, 3, "max 448", 1], ["FP8 E5M2", 5, 2, "max 57,344", 1], ["INT8", 0, 7, "−128 … 127", 1],
            ["FP4 E2M1", 2, 1, "max 6", 2]
          ];
          const sv = V.svg(box, 720, rows.length * 34 + 10);
          rows.forEach((r, i) => {
            const y = 8 + i * 34, on = r[4] <= s;
            const g = V.s(sv, "g", { opacity: on ? 1 : 0.12 });
            V.text(g, 88, y + 12, r[0], { anchor: "end", size: 12, weight: 600 });
            const end = drawBits(g, 96, y, { s: "S", e: "E".repeat(r[1]), m: (r[1] ? "M" : "V").repeat(r[2]) }, 15, { h: 24, digits: false, gap: 2, int: !r[1] });
            V.text(g, end + 8, y + 12, (1 + r[1] + r[2]) + " bits · 1-" + r[1] + "-" + r[2] + " · " + r[3], { anchor: "start", size: 11 });
          });
          V.callout(box, ["16/32-bit: BF16 keeps FP32's 8 exponent bits (same range) and drops mantissa. FP16 does the opposite.",
            "8-bit: E4M3 = more precision (inference weights + activations). E5M2 = more range (gradients). INT8 = evenly spaced integers, needs a scale.",
            "FP4 E2M1: 1 sign, 2 exponent, 1 mantissa → only ±{0, 0.5, 1, 1.5, 2, 3, 4, 6}."][s]);
        }
      },
      {
        t: "Range vs precision",
        say: "Exponent bits set the range; mantissa bits set the precision. You never get both cheaply.",
        steps: 2,
        v: (box, s, V) => {
          const fs = ["fp32", "bf16", "fp16", "e5m2", "e4m3", "fp4"];
          const cols = [C.gray, C.blue, C.sky, C.purple, C.orange, C.red];
          const rw = V.row(box);
          const a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Range</b>: log₁₀ of the largest finite value");
          V.bars(a, fs.map((k, i) => ({ l: FMT[k].n, v: Math.log10(FMT[k].max), c: cols[i], note: fmtN(FMT[k].max) })), { digits: 1, max: 40 });
          V.html(b, "<b>Precision</b>: decimal digits kept ≈ (mantissa + 1) × 0.30");
          V.bars(b, fs.map((k, i) => ({ l: FMT[k].n, v: (FMT[k].m + 1) * Math.log10(2), c: cols[i], note: "step " + fmtN(100 * Math.pow(2, -FMT[k].m)) + "%" })), { digits: 1, max: 8 });
          if (s >= 1) { a.style.opacity = 0.35; } else { b.style.opacity = 0.35; }
          V.callout(box, s === 0
            ? "BF16 reaches 3.4e38 like FP32. FP16 stops at 65,504 — a large activation overflows to ∞."
            : "'step' = gap between neighbours as a % of the value. BF16 steps are 0.78%: coarse, but fine for weights and activations that already carry noise.");
        }
      },
      {
        t: "FP4: only 15 distinct values",
        say: "Every number must snap to a point on this short ruler. Big values clip at 6, small ones vanish to 0 — unless you scale first.",
        steps: 3,
        v: (box, s, V) => {
          const xs = [0.2, 0.7, 1.2, 2.4, 3.6, 5.1, 9.0];
          const sc = s === 2 ? 9 / 6 : 1;
          const W = 720, X = v => 30 + (W - 60) * (v + 9.5) / 19;
          const sv = V.svg(box, W, 150);
          const ln = V.s(sv, "line", { x1: X(-9.5), x2: X(9.5), y1: 100, y2: 100 });
          ln.style.cssText = "stroke:currentColor;stroke-opacity:.4";
          const grid = [];
          FP4V.forEach(g => { grid.push(g * sc); if (g) grid.push(-g * sc); });
          grid.forEach(g => {
            const c = V.s(sv, "circle", { cx: X(g), cy: 100, r: 5 });
            c.style.cssText = "fill:" + C.green;
            V.text(sv, X(g), 120, fmtN(g), { size: 10, opacity: 0.8 });
          });
          let err = 0;
          if (s >= 1) xs.forEach((x, i) => {
            const q = fp4r(x / sc) * sc;
            err += Math.abs(x - q);
            const y = 30 + (i % 3) * 14;
            const d = V.s(sv, "circle", { cx: X(x), cy: y, r: 4 });
            d.style.cssText = "fill:" + C.orange;
            V.arrow(sv, X(x), y + 4, X(q), 93, { c: Math.abs(x - q) > 1 ? C.red : C.orange, w: 1.5 });
          });
          V.text(sv, W / 2, 140, s === 2 ? "grid × scale 1.5 (= 9 ÷ 6)" : "FP4 E2M1 grid", { size: 11, opacity: 0.8 });
          if (s >= 1) V.kv(box, [["inputs", xs.join(", ")], ["stored", xs.map(x => fmtN(fp4r(x / sc) * sc)).join(", ")], ["total |error|", "<b>" + V.f(err, 2) + "</b>"]]);
          if (s === 2) V.callout(box, "Store x ÷ s in FP4 and keep one higher-precision scale s. 9.0 no longer clips. Picking s per small block is topic Q3.", "ok");
          else if (s === 1) V.callout(box, "9.0 clips to 6 (error 3) and 0.2 rounds to 0. The ruler is too short for these numbers.", "warn");
        }
      },
      {
        t: "The FP16 overflow trap",
        say: "Some LLM layers have a few activations above 65,504. FP16 turns them into ∞ and the output becomes garbage. BF16 just rounds them.",
        steps: 2,
        v: (box, s, V) => {
          const acts = [1200, 8000, 31000, 52000, 70000, 98000];
          const f = s === 0 ? FMT.fp16 : FMT.bf16;
          V.bars(box, acts.map(a => {
            const r = fq(a, f);
            return { l: "activation " + V.f(a, 0), v: a, c: r.inf ? C.red : C.green, note: f.n + " → " + (r.inf ? "∞ ✗" : fmtN(r.q) + " ✓") };
          }), { digits: 0 });
          const sv = V.svg(box, 720, 40);
          drawBits(sv, 20, 6, bitsOf(f, s === 0 ? Infinity : 70144, s === 0), 22, { gap: 4 });
          V.text(sv, 470, 19, s === 0 ? "FP16 ∞: exponent all ones" : "BF16 70144 = 1.0703 × 2¹⁶", { size: 12, anchor: "start" });
          V.callout(box, s === 0 ? "FP16 max is 65,504. Two values overflow → ∞ → softmax / norm turn the whole sequence into garbage."
            : "BF16 has FP32's range: 70,000 becomes 70,144 (step 512 at this size). Slight rounding, no crash. That is why LLMs use BF16.", s === 0 ? "warn" : "ok");
        }
      },
      {
        t: "Lab: round any number into any format",
        say: "Pick a value and a format. See the stored value, the error, the actual bits, and the neighbouring representable values.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "mant", l: "Value: mantissa (×10^power)", min: 1, max: 9.99, step: 0.01, v: 3.14 },
            { id: "pw", l: "Value: power of ten", min: -4, max: 6, step: 1, v: 0 },
            { id: "dt", l: "Format", v: "bf16", opts: Object.keys(FMT).map(k => [k, FMT[k].n]) }
          ], (x, out) => {
            const val = x.mant * Math.pow(10, x.pw), f = FMT[x.dt], r = fq(val, f);
            const rel = r.inf ? null : Math.abs(r.q - val) / val;
            const status = r.inf ? "overflow → ∞" : r.sat ? "saturated to max" : r.under ? "underflow → 0" : r.q === val ? "exact" : "rounded";
            V.kv(out, [
              ["your number", fmtN(val)],
              ["stored in " + f.n, "<b>" + fmtN(r.q) + "</b> (" + status + ")"],
              ["relative error", rel == null ? "∞" : fmtN(100 * rel) + " %"],
              ["max finite / smallest > 0", fmtN(f.max) + " / " + fmtN(f.tiny)]
            ]);
            const sv = V.svg(out, 720, 150);
            drawBits(sv, 10, 6, bitsOf(f, r.q, r.inf), Math.min(22, 690 / (f.int ? 9 : 1 + f.e + f.m + 1)), { names: true, int: f.int });
            // number line of neighbours
            const c0 = r.inf ? f.max : Math.abs(r.q);
            const up = v => f.int ? 1 : Math.pow(2, Math.max(v > 0 ? Math.floor(Math.log2(v)) : 1 - f.bias, 1 - f.bias) - f.m);
            const dn = v => { if (f.int) return 1; const emin = 1 - f.bias; let e = v > 0 ? Math.max(Math.floor(Math.log2(v)), emin) : emin; if (v === Math.pow(2, e) && e > emin) e--; return Math.pow(2, e - f.m); };
            const pts = [c0];
            let v = c0;
            for (let i = 0; i < 2 && v > 0; i++) { v = v - dn(v); if (v >= 0) pts.unshift(v); }
            v = c0;
            for (let i = 0; i < 2; i++) { const nv = v + up(v); if (nv > f.max) break; v = nv; pts.push(v); }
            const lo = pts[0], hi = pts[pts.length - 1], span = hi - lo || 1;
            const X = t => 40 + 640 * (t - lo) / span;
            const ln = V.s(sv, "line", { x1: 30, x2: 690, y1: 100, y2: 100 });
            ln.style.cssText = "stroke:currentColor;stroke-opacity:.4";
            let labs = pts.map(fmtN);
            if (new Set(labs).size < labs.length) labs = pts.map((p, i) => { const k = i - pts.indexOf(c0); return k === 0 ? "stored" : (k > 0 ? "+" : "−") + Math.abs(k) + "δ"; });
            pts.forEach((p, i) => {
              const cc = V.s(sv, "circle", { cx: X(p), cy: 100, r: p === c0 ? 7 : 5 });
              cc.style.cssText = "fill:" + (p === c0 ? C.green : C.gray);
              V.text(sv, X(p), 122, labs[i], { size: 10 });
            });
            const ax = Math.abs(val);
            const inside = ax >= lo && ax <= hi;
            const mx = inside ? X(ax) : ax > hi ? 690 : 30;
            const mk = V.s(sv, "line", { x1: mx, x2: mx, y1: 80, y2: 108 });
            mk.style.cssText = "stroke:" + C.orange + ";stroke-width:3";
            V.text(sv, mx, 72, inside ? "your x" : ax > hi ? "x is far right →" : "← x is far left", { size: 11, color: C.orange, anchor: inside ? "middle" : ax > hi ? "end" : "start" });
            V.text(sv, 360, 142, "neighbouring " + f.n + " values (δ = spacing " + fmtN(up(c0)) + ")", { size: 11, opacity: 0.8 });
            V.html(out, "<b>Same number in every format</b> — decimal digits kept (0 = overflow or underflow):");
            V.bars(out, Object.keys(FMT).map(k => {
              const rr = fq(val, FMT[k]);
              const re = rr.inf ? 1 : Math.abs(rr.q - val) / val;
              const dg = re === 0 ? 8 : Math.max(0, Math.min(8, -Math.log10(re)));
              return { l: FMT[k].n, v: dg, c: k === x.dt ? C.green : C.blue, note: rr.inf ? "∞" : fmtN(rr.q) };
            }), { digits: 1, max: 8 });
          });
        }
      },
      {
        t: "What engineers watch: where each format lives",
        say: "Real models mix formats. Low bits where bytes or FLOPs dominate; high bits where errors compound.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "FP32", c: C.gray, items: ["Matmul <b>accumulators</b>", "Softmax / norm statistics", "Logits before sampling"], foot: "Rarely stored, always accumulated in" },
            { h: "BF16", c: C.blue, items: ["Default weights + activations", "Embeddings, LM head", "Reference for quality (Q4)"], foot: "2 B · range of FP32" },
            { h: "FP8 E4M3 / E5M2", c: C.orange, items: ["E4M3: inference weights, activations, KV cache", "E5M2: gradients in training", "H100 / B200 tensor cores, not A100"], foot: "1 B · 2× BF16 FLOP/s on H100" },
            { h: "INT8 / INT4", c: C.purple, items: ["Evenly spaced, needs a scale", "W8A8 SmoothQuant, W4A16 AWQ/GPTQ (Q2)"], foot: "1 B / 0.5 B" },
            { h: "FP4 E2M1", c: C.red, items: ["Only with small-block scales (MXFP4, NVFP4, Q3)", "Native on Blackwell (B200)"], foot: "0.5 B + scale overhead" }
          ]);
          V.callout(box, "Watch for: FP16 overflow (∞, then not-a-number), FP8 saturation at 448, and tiny values flushing to 0. Accumulate in FP32 no matter what you store.", "warn");
        }
      }
    ],
    quiz: [
      { q: "Why do LLMs prefer BF16 over FP16?", opts: ["BF16 has more mantissa bits", "BF16 keeps FP32's 8-bit exponent, so large activations don't overflow", "BF16 uses fewer bytes", "Only BF16 runs on tensor cores"], a: 1,
        why: "Both are 2 bytes. BF16 trades mantissa (7 vs 10 bits) for FP32's exponent range: max ~3.4e38 vs 65,504." },
      { q: "BF16 has 7 mantissa bits. What is the gap between consecutive BF16 values in the range [64, 128)?", num: 0.5, tol: 0.01, unit: "",
        why: "64 = 2⁶. Spacing = 2^(6 − 7) = 0.5. So 100.3 is stored as 100.5." },
      { q: "Which number can FP4 E2M1 NOT represent exactly?", opts: ["1.5", "3", "5", "6"], a: 2,
        why: "FP4 E2M1 values are ±{0, 0.5, 1, 1.5, 2, 3, 4, 6}. 5 lies halfway between 4 and 6." },
      { q: "Llama-3-70B weights stored in FP8 (ignore scales). How many GB?", num: 70, tol: 0.03, unit: "GB",
        why: "70e9 params × 1 byte = 70 GB (vs 140 GB in BF16, 35 GB in 4-bit)." }
    ],
    build: {
      task: "Write fpcast.py: a generic float quantizer for any (exponent, mantissa) format, verified against numpy's float16 and a BF16 bit trick.",
      steps: [
        "max_value(e, m, bias, ieee): IEEE formats reserve the top exponent; E4M3 has max 448; FP4 has no specials.",
        "quantize(x, ...): exponent = floor(log2|x|) clamped to the subnormal minimum, step = 2^(exp − m), round, then overflow → inf (IEEE) or saturate.",
        "Assert your FP16 equals x.astype(np.float16) and your BF16 equals the round-to-nearest-even bit trick.",
        "Print the max of every format and how 0.1, 3.14159, 300 and 70000 are stored."
      ],
      code: `import numpy as np
FMTS = {"FP16": (5, 10, 15, True), "BF16": (8, 7, 127, True), "E5M2": (5, 2, 15, True),
        "E4M3": (4, 3, 7, False), "FP4": (2, 1, 1, False)}

def max_value(e, m, bias, ieee):
    if ieee: return (2 - 2.0**-m) * 2.0**(2**e - 2 - bias)
    if (e, m) == (4, 3): return 448.0             # E4M3: only S.1111.111 is NaN, no inf
    return (2 - 2.0**-m) * 2.0**(2**e - 1 - bias)  # FP4 E2M1: no inf/NaN → 6

def quantize(x, e, m, bias, ieee):
    x = np.asarray(x, dtype=np.float64)
    a, mx = np.abs(x), max_value(e, m, bias, ieee)
    ex = np.maximum(np.floor(np.log2(np.maximum(a, 1e-300))), 1 - bias)
    step = 2.0 ** (ex - m)
    q = np.round(a / step) * step                 # round half to even
    q = np.where(q > mx, np.inf if ieee else mx, q)
    return np.sign(x) * q

def bf16_bits(x32):                               # reference: RNE on the top 16 bits
    u = x32.view(np.uint32).astype(np.uint64)
    u = ((u + 0x7FFF + ((u >> 16) & 1)) & 0xFFFF0000).astype(np.uint32)
    return u.view(np.float32).astype(np.float64)

r = np.random.default_rng(0)
x = (r.standard_normal(200000) * 10.0 ** r.uniform(-6, 4, 200000)).astype(np.float32)
assert np.array_equal(quantize(x, *FMTS["FP16"]), x.astype(np.float16).astype(np.float64))
assert np.array_equal(quantize(x, *FMTS["BF16"]), bf16_bits(x))
print("FP16 and BF16 match the references")
for name, f in FMTS.items():
    vals = quantize([0.1, 3.14159, 300, 70000], *f)
    print(f"{name:5} max={max_value(*f):<12.6g} stores 0.1, pi, 300, 70000 as {vals}")`,
      check: "Prints 'FP16 and BF16 match the references'; FP16 max 65504, BF16 ~3.39e38, E5M2 57344, E4M3 448, FP4 6; FP16 stores 70000 as inf, E4M3 stores 300 as 288."
    },
    misc: [
      "Specials: IEEE formats (FP32, BF16, FP16, E5M2) reserve the all-ones exponent for ∞/NaN. E4M3 (the 'FN' variant used by NVIDIA/OCP) gives up ∞ and keeps only one NaN pattern per sign, which is why its max is 448 = 1.75 × 2⁸ instead of 240. FP4 E2M1 has no specials at all.",
      "Floats are log-spaced: the relative step is constant (2^−m), so a float handles bell-shaped data with tails well. INT8 is evenly spaced: good when the values are bounded and well spread, poor with outliers unless the scale is fine-grained (Q2, Q3).",
      "Storage format ≠ math format. Tensor cores multiply BF16/FP8/FP4 inputs but accumulate in FP32 (Hopper's FP8 path keeps fewer accumulator bits, which is why DeepSeek-V3 promoted partial sums to FP32 every 128 elements). TF32 (1-8-10) is what 'FP32' matmuls use on tensor cores by default.",
      "Subnormals let values fall gradually toward 0 (FP16 down to 6e-8). Some kernels flush them to zero for speed — a source of tiny but real differences between engines.",
      "Interview line: 'BF16 = FP32 range with FP16 size. FP8 E4M3 for forward pass, E5M2 for gradients. FP4 only works with block scales.'"
    ]
  };

  // ═════════════════════════ Q2 ═════════════════════════
  const Q2F = {
    bf16: { n: "BF16", b: 2, pk: 989, c: C.gray },
    w8a16: { n: "W8A16 (INT8 weights)", b: 1, pk: 989, c: C.sky },
    w4a16: { n: "W4A16 (AWQ/GPTQ g128)", b: 4.25 / 8, pk: 989, c: C.teal },
    fp8: { n: "FP8 W8A8", b: 1, pk: 1979, c: C.orange },
    int8: { n: "INT8 W8A8 (SmoothQuant)", b: 1, pk: 1979, c: C.purple }
  };
  const Q2M = { "8b": { n: "Llama-3-8B", p: 8e9 }, "70b": { n: "Llama-3-70B", p: 70e9 } };
  function int4Demo() {
    const g = gauss(128, 7).map(v => v * 0.5);
    g[2 * 16 + 5] = 4; g[6 * 16 + 12] = -3.5;
    const W = [];
    for (let r = 0; r < 8; r++) W.push(g.slice(r * 16, r * 16 + 16));
    const q = (v, s) => Math.max(-7, Math.min(7, Math.round(v / s)));
    const amax = arr => Math.max.apply(null, arr.map(Math.abs));
    const tensorS = amax(g) / 7;
    const schemes = [
      { n: "per-tensor (1 scale)", sc: () => tensorS },
      { n: "per-channel (1 per row)", sc: r => amax(W[r]) / 7 },
      { n: "per-group of 4 (4 per row)", sc: (r, c) => amax(W[r].slice(c - c % 4, c - c % 4 + 4)) / 7 }
    ];
    schemes.forEach(sch => {
      let e = 0, m = 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 16; c++) { const s = sch.sc(r, c); e += Math.abs(W[r][c] - q(W[r][c], s) * s); m += Math.abs(W[r][c]); }
      sch.err = 100 * e / m;
    });
    return { W, q, schemes };
  }

  L.Q2 = {
    min: 50,
    goals: [
      "Explain why weight-only quantization speeds decode but not prefill",
      "Explain why W8A8 / FP8 speeds prefill (low-precision tensor cores)",
      "Choose per-tensor, per-channel or per-group scales and say why outliers matter",
      "Estimate weight GB, decode ceiling and prefill time for any format on H100"
    ],
    frames: [
      {
        t: "Two phases, two bottlenecks",
        say: "Decode sits left of the ridge (memory-bound); prefill sits right (compute-bound). Each quantization style moves a different point.",
        steps: 3,
        v: (box, s, V) => {
          const pts = s === 0 ? [{ ai: 8, l: "decode b=8 BF16", c: C.green }, { ai: 2048, l: "prefill BF16", c: C.purple, below: true }]
            : s === 1 ? [{ ai: 8 * 2 / (4.25 / 8), l: "decode b=8 W4A16", c: C.teal }, { ai: 2048, l: "prefill W4A16", c: C.purple, below: true }]
              : [{ ai: 16, l: "decode b=8 FP8", c: C.orange }, { ai: 2048, l: "prefill FP8", c: C.orange, below: true }];
          V.roof(box, { peak: s === 2 ? 1979 : 989, bw: 3.35, pts, xmin: 1, xmax: 4096 });
          V.callout(box, [
            "H100 BF16. Decode at batch 8: ~8 FLOP per weight byte → bandwidth-limited. Prefill of 2K tokens: thousands of FLOP/byte → compute-limited.",
            "W4A16: weights are ~3.8× smaller, so decode does ~3.8× more FLOPs per byte → moves up the slope. Prefill math is still BF16 → <b>no gain</b>.",
            "FP8 W8A8: the roof itself doubles (1979 TFLOP/s) <b>and</b> bytes halve. Prefill gets ~2× faster; decode ~2×."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "W4A16: dequantize on the fly",
        say: "Weights stay 4-bit in HBM. The kernel loads them, expands to BF16 in registers, and runs ordinary BF16 tensor-core math.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "HBM", s: "INT4 weights + group scales", c: C.red },
            { l: "Load tile", s: "~3.8× fewer bytes", c: C.orange },
            { l: "Dequantize", s: "w = (q − z) × s → BF16", c: C.yellow },
            { l: "BF16 tensor core", s: "x(BF16) · w(BF16)", c: C.blue },
            { l: "Output", s: "BF16 activations", c: C.green }
          ], s);
          V.bars(box, [{ l: "BF16 bytes / decode step", v: 16, c: C.gray }, { l: "W4A16 bytes / decode step", v: 4.25, c: C.teal, note: "this is the win" }], { unit: "GB (Llama-3-8B)", digits: 2, max: 16 });
          V.callout(box, ["Weights live in HBM as 4-bit integers plus one FP16 scale (and zero point) per group of 128.",
            "The decode kernel reads 4.25 GB instead of 16 GB per token → up to ~3.8× faster when bandwidth-bound.",
            "Dequantization is a few integer ops per weight in registers (Marlin/Machete kernels). Free when memory-bound…",
            "…but the multiply is still BF16. Same FLOPs as BF16, so compute-bound prefill gets no faster.",
            "Activations never leave BF16 → no activation-outlier problem. That's why 4-bit weight-only is easy to ship."][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "W8A8 / FP8: both operands go low-precision",
        say: "Quantize activations too, and the tensor core itself runs in 8 bits — double the FLOP/s of BF16 on H100.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Activations", s: "BF16 → FP8 (scale s_x)", c: C.purple },
            { l: "Weights", s: "FP8 in HBM (scale s_w)", c: C.red },
            { l: "FP8 tensor core", s: "x8 · w8", c: C.orange },
            { l: "Accumulate", s: "FP32", c: C.blue },
            { l: "Rescale", s: "× s_x·s_w → BF16", c: C.green }
          ], s);
          if (s >= 2) V.bars(box, [{ l: "H100 BF16 dense", v: 989, c: C.gray }, { l: "H100 FP8 / INT8 dense", v: 1979, c: C.orange }], { unit: "TFLOP/s", digits: 0 });
          V.callout(box, ["Activations are quantized at runtime: compute amax (per tensor or per token), divide, cast to E4M3.",
            "Weights were quantized offline (per tensor or per output channel).",
            "Both inputs 8-bit → the FP8 tensor-core path: ~1979 TFLOP/s vs 989 for BF16.",
            "Products are summed in higher precision so long dot products don't drift.",
            "One multiply by s_x·s_w restores the real scale. Prefill ~2× faster, decode ~2× fewer bytes."][s]);
        }
      },
      {
        t: "Scales: per-tensor → per-channel → per-group",
        say: "INT4 has 15 levels. One outlier sets the scale for everything that shares it. Smaller groups = outliers hurt fewer weights.",
        steps: 3,
        v: (box, s, V) => {
          const d = int4Demo(), sch = d.schemes[s];
          const gc = [C.blue, C.purple, C.teal, C.orange];
          V.grid(box, 8, 16, (r, c) => {
            const w = d.W[r][c], sc = sch.sc(r, c), q = d.q(w, sc);
            return { t: q, c: (w >= 0 ? "rgba(235,87,87," : "rgba(79,156,249,") + (0.2 + 0.8 * Math.min(1, Math.abs(w) / 2)) + ")",
              b: s === 2 ? gc[Math.floor(c / 4)] : s === 1 ? gc[r % 4] : null, title: "w=" + w.toFixed(3) };
          }, { cell: 28, rowLabels: d.W.map((_, r) => s === 0 ? "s=" + sch.sc(0, 0).toFixed(2) : s === 1 ? "s=" + sch.sc(r, 0).toFixed(2) : "4 scales"),
            caption: "cell text = stored INT4 code (−7…7); colour = real weight. Outliers in rows 3 and 7." });
          V.bars(box, d.schemes.slice(0, s + 1).map((x, i) => ({ l: x.n, v: x.err, c: [C.red, C.orange, C.green][i] })), { unit: "% mean |error|", digits: 1 });
          V.callout(box, ["One scale for the whole tensor: the outlier 4.0 sets s = 0.57, so most weights round to 0 or ±1.",
            "Per output channel: only rows 3 and 7 suffer. Standard for INT8/FP8 weights.",
            "Per group (real kernels: 128 weights): the outlier hurts only its own group. Standard for 4-bit (AWQ, GPTQ). Cost: one FP16 scale per group → +0.125 bit/weight."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Activation outliers and SmoothQuant",
        say: "LLM activations have a few channels ~50× larger than the rest. Weights are tame. SmoothQuant moves the difficulty from X into W.",
        steps: 3,
        v: (box, s, V) => {
          const X = [0.8, -1.1, 0.5, 60, -0.9, 1.3, -0.6, 0.7];
          const q8 = arr => { const sc = Math.max.apply(null, arr.map(Math.abs)) / 127; return arr.map(v => Math.round(v / sc) * sc); };
          const relErr = (a, b) => 100 * a.reduce((t, v, i) => i === 3 ? t : t + Math.abs(v - b[i]) / Math.abs(v), 0) / 7;
          V.vec(box, X, { label: "X (BF16)", nums: true, digits: 1, max: 4 });
          if (s >= 1) { const d = q8(X); V.vec(box, d, { label: "X → INT8", nums: true, digits: 2, max: 4 }); V.html(box, "per-tensor scale = 60/127 = 0.47 → normal channels keep ±2 levels, mean error <b>" + V.f(relErr(X, d), 0) + "%</b>"); }
          if (s >= 2) {
            const Xs = X.map((v, i) => i === 3 ? v / 8 : v), d2 = q8(Xs);
            V.vec(box, Xs, { label: "X ÷ smooth", nums: true, digits: 1, max: 4 });
            V.vec(box, d2, { label: "→ INT8", nums: true, digits: 2, max: 4 });
            V.html(box, "channel 4 divided by 8 (and W row 4 multiplied by 8, so X·W is unchanged) → error <b>" + V.f(relErr(Xs, d2), 1) + "%</b>");
          }
          V.callout(box, ["One channel is 60; the others are ~1. Outlier channels are consistent across tokens.",
            "One scale for the whole tensor wastes the range on the outlier: everyone else gets only a few levels.",
            "SmoothQuant: X·W = (X·diag(1/s))·(diag(s)·W). Activations become easy; weights absorb the outlier (they handle it fine)."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Worked numbers: Llama-3-8B on one H100",
        say: "Decode ceiling = bandwidth ÷ weight bytes. Prefill time = 2 × params × tokens ÷ peak FLOP/s. Two formulas, two winners.",
        steps: 2,
        v: (box, s, V) => {
          const P = 8e9, T = 2048;
          const ks = ["bf16", "w8a16", "w4a16", "fp8"];
          if (s === 0) V.bars(box, ks.map(k => ({ l: Q2F[k].n, v: 3350 / (P * Q2F[k].b / 1e9), c: Q2F[k].c, note: V.f(P * Q2F[k].b / 1e9, 2) + " GB" })), { unit: "tok/s (batch-1 ceiling)", digits: 0 });
          else V.bars(box, ks.map(k => ({ l: Q2F[k].n, v: 2 * P * T / (Q2F[k].pk * 1e12) * 1e3, c: Q2F[k].c, note: Q2F[k].pk + " TFLOP/s" })), { unit: "ms to prefill 2,048 tokens", digits: 1 });
          V.callout(box, s === 0
            ? "Decode: 3,350 GB/s ÷ 16 GB = 209 tok/s (BF16) → 419 (8-bit) → 788 (4-bit, 4.25 GB incl. scales). Weight-only wins."
            : "Prefill: 2 × 8e9 × 2048 = 32.8 TFLOP ÷ 989 TFLOP/s = 33 ms. Only FP8 halves it (17 ms). W4A16 = BF16 speed, sometimes slower.", s === 0 ? "ok" : "warn");
        }
      },
      {
        t: "Lab: format → GB, decode ceiling, prefill time",
        say: "Pick a model, format and prompt length on H100. GPUs are added (powers of 2) until weights use ≤ 70% of HBM.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: [["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"]] },
            { id: "dt", l: "Format", v: "w4a16", opts: Object.keys(Q2F).map(k => [k, Q2F[k].n]) },
            { id: "p", l: "Prompt tokens (prefill)", min: 256, max: 32768, step: 256, v: 4096 }
          ], (x, out) => {
            const M = Q2M[x.m];
            const calc = k => {
              const F = Q2F[k], W = M.p * F.b / 1e9, n = nGPU(W, 80);
              return { W, n, dec: n * 3350 / W, pre: 2 * M.p * x.p / (n * F.pk * 1e12) * 1e3 };
            };
            const r = calc(x.dt), base = calc("bf16");
            V.kv(out, [
              ["weights", "<b>" + V.f(r.W, 1) + " GB</b> (" + V.f(Q2F[x.dt].b * 8, 2) + " bits/weight)"],
              ["H100s used", r.n + " (TP" + r.n + ")"],
              ["decode ceiling, batch 1", "<b>" + V.f(r.dec, 0) + " tok/s</b> (" + V.f(r.dec / base.dec, 1) + "× BF16)"],
              ["prefill " + V.f(x.p, 0) + " tokens (ideal)", "<b>" + V.f(r.pre, 0) + " ms</b> (" + V.f(base.pre / r.pre, 1) + "× BF16 speed)"]
            ]);
            V.mem(out, [{ l: "weights", v: r.W, c: Q2F[x.dt].c }, { l: "room for KV", v: r.n * 80 * 0.9 - r.W, c: C.green }], r.n * 80, { title: r.n + " × H100 80 GB" });
            const ks = Object.keys(Q2F);
            V.html(out, "<b>Decode ceiling</b> (tok/s) vs <b>prefill speed-up</b> for every format:");
            V.bars(out, ks.map(k => { const c = calc(k); return { l: Q2F[k].n, v: c.dec, c: k === x.dt ? C.green : C.blue, note: "TP" + c.n }; }), { digits: 0, unit: "tok/s" });
            V.bars(out, ks.map(k => { const c = calc(k); return { l: Q2F[k].n, v: base.pre / c.pre, c: k === x.dt ? C.green : C.blue }; }), { digits: 1, unit: "× prefill" });
          });
        }
      },
      {
        t: "Common mistake: AWQ for a RAG workload",
        say: "32K-token prompt, 50-token answer, Llama-3-8B on one H100. Prefill dominates. W4A16 shrinks only the small green part.",
        v: (box, s, V) => {
          const P = 8e9, T = 32768, out = 50;
          const rows = [["BF16", "bf16"], ["W4A16 (AWQ)", "w4a16"], ["FP8 W8A8", "fp8"]];
          const items = [], tot = [];
          rows.forEach(r => {
            const F = Q2F[r[1]];
            const pre = 2 * P * T / (F.pk * 1e12) * 1e3, dec = (out - 1) * (P * F.b / 1e9) / 3350 * 1e3;
            items.push({ lane: r[0], x: 0, w: pre, l: "prefill " + V.f(pre, 0) + " ms", c: C.purple });
            items.push({ lane: r[0], x: pre, w: dec, l: V.f(dec, 0), c: C.green });
            tot.push(r[0] + ": TTFT " + V.f(pre, 0) + " ms, total " + V.f(pre + dec, 0) + " ms");
          });
          V.gantt(box, rows.map(r => r[0]), items, { T: 800, unit: "ms", tick: 100 });
          V.callout(box, tot.join(" · ") + ". For long prompts pick <b>FP8 W8A8</b> (attention FLOPs at 32K add more on top, same story).", "warn");
        }
      }
    ],
    quiz: [
      { q: "Your traffic is RAG with long prompts and short answers. Which quantization improves TTFT most on H100?", opts: ["W4A16 (AWQ)", "W8A16 (INT8 weight-only)", "FP8 W8A8", "FP8 KV cache only"], a: 2,
        why: "TTFT is prefill, which is compute-bound. Only quantizing activations too uses the 2× faster FP8 tensor cores. Weight-only still does BF16 math." },
      { q: "Llama-3-8B (8e9 params) in INT4 with one FP16 scale per group of 128 (no zero points). Weight size in GB?", num: 4.125, tol: 0.03, unit: "GB",
        why: "Bits/weight = 4 + 16/128 = 4.125. 8e9 × 4.125 / 8 = 4.125e9 B ≈ 4.125 GB." },
      { q: "Batch-1 decode ceiling for Llama-3-8B in FP8 (8 GB) on one H100 (3.35 TB/s)?", num: 418.75, tol: 0.05, unit: "tok/s",
        why: "3,350 GB/s ÷ 8 GB per token = ~419 tok/s (2× the BF16 ceiling of 209)." },
      { q: "Why is activation quantization harder than weight quantization?", opts: ["Activations are bigger tensors", "A few activation channels have huge outliers, so a shared scale wastes the range for the rest", "Activations are stored in FP32", "Tensor cores can't read quantized activations"], a: 1,
        why: "Outlier channels (often 50–100× larger) dominate amax. Fixes: per-token scales, SmoothQuant, or rotations (Q3 misc)." }
    ],
    build: {
      task: "Write int4_groups.py: quantize a weight matrix to INT4 per-tensor, per-channel and per-group-128; report error, bits/weight and the H100 consequences for Llama-3-8B.",
      steps: [
        "Make a 1024×4096 Gaussian weight matrix and plant ~20 outliers.",
        "Reshape to (rows, groups, group) so one amax → one scale per group; symmetric INT4: q = clip(round(w/s), −8, 7).",
        "Measure mean |error| / mean |w| and bits/weight = 4 + 16 × n_scales / n_weights.",
        "Turn bits/weight into 8B weight GB, decode ceiling (3350 / GB) and prefill speed-up (1× for W4A16)."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
W = rng.standard_normal((1024, 4096)).astype(np.float32) * 0.02
W[rng.integers(0, 1024, 20), rng.integers(0, 4096, 20)] = 0.5   # planted outliers

def quant_int(W, bits=4, mode="group", group=128):
    qmax = 2 ** (bits - 1) - 1
    if mode == "group":     Wg = W.reshape(W.shape[0], -1, group)
    elif mode == "channel": Wg = W.reshape(W.shape[0], 1, -1)
    else:                   Wg = W.reshape(1, 1, -1)
    s = np.abs(Wg).max(axis=-1, keepdims=True) / qmax
    q = np.clip(np.round(Wg / s), -qmax - 1, qmax)
    return (q * s).reshape(W.shape), s.size

for mode in ("tensor", "channel", "group"):
    Wq, n_scales = quant_int(W, 4, mode)
    err = np.abs(W - Wq).mean() / np.abs(W).mean()
    bpw = 4 + 16 * n_scales / W.size
    gb = 8e9 * bpw / 8 / 1e9
    print(f"{mode:8} error={err:6.1%}  bits/weight={bpw:.4f}  8B={gb:.2f} GB  "
          f"decode ceiling={3350 / gb:4.0f} tok/s (BF16: {3350 / 16:.0f})  prefill: 1.0x")`,
      check: "Error drops sharply from per-tensor to per-group; group-128 prints bits/weight = 4.1250, 8B ≈ 4.12 GB, ceiling ≈ 812 tok/s."
    },
    misc: [
      "GPTQ quantizes column by column and uses second-order (Hessian) information from calibration data to push each rounding error onto not-yet-quantized weights. AWQ instead finds the ~1% of weight channels that see large activations and scales them up before rounding so they keep precision. Both produce W4A16 with group-128 scales; kernels like Marlin make the dequant nearly free.",
      "Weight-only gains shrink as batch grows. At large batch the GEMM becomes compute-bound, and the dequant ops add work: W4A16 can be slower than BF16 above batch ~64–128 on H100. That's the crossover where FP8 W8A8 wins.",
      "FP8 scale choices: per-tensor static (calibrated offline, fastest), per-token dynamic activations + per-channel weights (more accurate, small overhead). DeepSeek-V3 used 1×128 activation tiles and 128×128 weight blocks — a step toward block scaling (Q3).",
      "Quantizing the KV cache (FP8 KV) is a separate knob: it saves KV memory and attention bandwidth, not weight bytes (topic M1). Combine it with any weight format.",
      "Rotation methods (QuaRot, SpinQuant) multiply by a Hadamard matrix so outliers are spread across all channels before quantizing — this is what makes W4A4 feasible."
    ]
  };

  // ═════════════════════════ Q3 ═════════════════════════
  const SB = { e8m0: { n: "E8M0 (power of 2, MX)", bits: 8 }, e4m3: { n: "E4M3 + FP32 tensor scale (NV)", bits: 8 }, fp16: { n: "FP16 (exact)", bits: 16 } };
  function q3Err(x, xq, skip) {
    let e = 0, m = 0, z = 0, n = 0;
    x.forEach((v, i) => { if (i === skip) return; e += Math.abs(v - xq[i]); m += Math.abs(v); if (xq[i] === 0 && v !== 0) z++; n++; });
    return { err: 100 * e / (m || 1), zero: 100 * z / (n || 1) };
  }

  L.Q3 = {
    min: 50,
    goals: [
      "Explain why one scale per tensor fails at 4 bits and how small blocks fix it",
      "Draw the MXFP4 and NVFP4 layouts and compute their bits per element (4.25 and 4.5)",
      "Size a model in MXFP4 / NVFP4 including scale overhead"
    ],
    frames: [
      {
        t: "One scale + one outlier = mostly zeros",
        say: "32 normal values and one outlier (40). With a single FP4 scale, the outlier sets the step size and nearly everything else rounds to 0.",
        steps: 2,
        v: (box, s, V) => {
          const x = gauss(32, 11); x[9] = 40;
          V.vec(box, x, { label: "original", nums: true, digits: 1, max: 3 });
          if (s >= 1) {
            const q = blockQ(x, 32, "fp16"), e = q3Err(x, q, 9);
            V.vec(box, q, { label: "FP4, 1 scale", nums: true, digits: 1, max: 3 });
            V.bars(box, [{ l: "values flushed to 0", v: e.zero, c: C.red }, { l: "mean |error| (non-outliers)", v: e.err, c: C.orange }], { unit: "%", digits: 0, max: 100 });
          }
          V.callout(box, s === 0 ? "Scale s = amax / 6 maps the largest value to FP4's max (6). Here amax = 40 → s = 6.67."
            : "Grid points are now 0, 3.3, 6.7, 10 … Anything below 1.67 becomes 0. The information is gone.", s === 0 ? "key" : "warn");
        }
      },
      {
        t: "Give each block its own scale",
        say: "Split the vector into blocks. Each block gets its own amax → its own scale. The outlier now damages only its own block.",
        steps: 2,
        v: (box, s, V) => {
          const x = gauss(32, 11); x[9] = 40;
          const B = s === 0 ? 32 : 8, q = blockQ(x, B, "fp16");
          V.grid(box, 4, 8, (r, c) => {
            const i = r * 8 + c, err = Math.abs(x[i] - q[i]) / Math.max(0.3, Math.abs(x[i]));
            return { t: V.f(q[i], 1), c: err < 0.15 ? C.green : err < 0.5 ? C.yellow : C.red, b: i === 9 ? C.purple : null, title: "x=" + x[i].toFixed(2) };
          }, { cell: 44, rowLabels: [0, 1, 2, 3].map(r => "s=" + V.f(Math.max.apply(null, (B === 32 ? x : x.slice(r * 8, r * 8 + 8)).map(Math.abs)) / 6, 2)),
            caption: "cell = dequantized value · green = < 15% error · red = > 50% · purple border = the outlier" });
          const e = q3Err(x, q, 9);
          V.bars(box, [{ l: "mean |error|", v: e.err, c: s ? C.green : C.red }, { l: "flushed to 0", v: e.zero, c: s ? C.green : C.red }], { unit: "%", digits: 0, max: 100 });
          V.callout(box, s === 0 ? "Block = whole vector: one scale (6.67) for all rows." : "Blocks of 8: rows 1, 3, 4 get scales of 0.2–0.4 and keep their detail. Only row 2 (with the outlier) is coarse.", s ? "ok" : "warn");
        }
      },
      {
        t: "MXFP4: 32 values share a power-of-two scale",
        say: "OCP Microscaling standard. 32 FP4 elements + one 8-bit E8M0 scale (exponent only, so the scale is always 2^k).",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 120);
          for (let i = 0; i < 32; i++) V.rbox(sv, 10 + i * 18, 40, 16, 34, null, { c: C.green, r: 3, on: s === 0 });
          V.text(sv, 10 + 16 * 18, 92, "32 × FP4 E2M1 (4 bits each) = 128 bits", { size: 12 });
          V.rbox(sv, 600, 40, 100, 34, "E8M0", { c: C.orange, r: 4, on: s === 1, dim: s < 1, sub: "8 bits" });
          if (s >= 1) V.text(sv, 650, 25, "scale = 2^(k − 127)", { size: 12, color: C.orange });
          V.text(sv, 360, 112, "x ≈ fp4 × 2^k", { size: 12, opacity: 0.8 });
          if (s >= 2) V.kv(box, [["bits per block", "32 × 4 + 8 = <b>136</b>"], ["bits per element", "136 / 32 = <b>4.25</b>"], ["vs BF16", "16 / 4.25 = 3.8× smaller"]]);
          else V.callout(box, s === 0 ? "Each element is a plain FP4 E2M1 value: ±{0, 0.5, 1, 1.5, 2, 3, 4, 6}." : "E8M0 = 8 exponent bits, 0 mantissa. Cheap to apply (just add to the exponent), but it can only scale by powers of two.");
        }
      },
      {
        t: "NVFP4: 16 values, an FP8 scale, plus a tensor scale",
        say: "NVIDIA's Blackwell format. Smaller blocks (16) and a finer E4M3 scale; a per-tensor FP32 scale keeps the E4M3 scales in range.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 130);
          for (let i = 0; i < 16; i++) V.rbox(sv, 10 + i * 30, 40, 27, 34, null, { c: C.green, r: 3, on: s === 0 });
          V.text(sv, 10 + 8 * 30, 90, "16 × FP4 E2M1 = 64 bits", { size: 12 });
          V.rbox(sv, 500, 40, 90, 34, "E4M3", { c: C.orange, r: 4, on: s === 1, dim: s < 1, sub: "8 bits / block" });
          V.rbox(sv, 610, 40, 100, 34, "FP32", { c: C.purple, r: 4, on: s === 2, dim: s < 2, sub: "1 per tensor" });
          V.text(sv, 360, 118, "x ≈ fp4 × s_block(E4M3) × s_tensor(FP32)", { size: 12, opacity: 0.85 });
          if (s >= 2) V.kv(box, [["bits per block", "16 × 4 + 8 = <b>72</b>"], ["bits per element", "72 / 16 = <b>4.5</b> (+32 bits per whole tensor ≈ 0)"], ["vs MXFP4", "+0.25 bit/element for half-size blocks and 3-bit-mantissa scales"]]);
          else V.callout(box, s === 0 ? "Half the block size of MX → an outlier hurts only 15 neighbours, not 31."
            : "E4M3 scale has 3 mantissa bits → it can be 1.125, 1.25 … not just powers of two. The block's amax lands close to FP4's max of 6.");
        }
      },
      {
        t: "Why an FP8 scale fits better than a power of two",
        say: "Block amax = 6.1. A power-of-two scale must jump to 2, doubling the grid step. An E4M3 scale lands near 1.07 and keeps the fine grid.",
        steps: 2,
        v: (box, s, V) => {
          const b = [0.4, -1.1, 2.3, -3.5, 4.4, 0.9, -2.6, 6.1];
          const W = 720, X = v => 30 + (W - 60) * (v + 7) / 14;
          const rows = [["MX: E8M0 scale", "e8m0", C.orange], ["NV: E4M3 scale", "e4m3", C.green]];
          const sv = V.svg(box, W, 190);
          const res = [];
          rows.forEach((r, k) => {
            const y = 50 + k * 80, on = k <= s;
            const g = V.s(sv, "g", { opacity: on ? 1 : 0.12 });
            const amax = 6.1, sT = 40 / (6 * 448);
            const sc = r[1] === "e8m0" ? Math.pow(2, Math.ceil(Math.log2(amax / 6))) : fq(amax / 6 / sT, FMT.e4m3).q * sT;
            V.text(g, 30, y - 30, r[0] + " → s = " + V.f(sc, 3), { anchor: "start", size: 12, weight: 600, color: r[2] });
            const ln = V.s(g, "line", { x1: X(-7), x2: X(7), y1: y, y2: y });
            ln.style.cssText = "stroke:currentColor;stroke-opacity:.35";
            FP4V.forEach(p => [p, -p].forEach(v => { const vv = v * sc; if (Math.abs(vv) <= 7) { const t = V.s(g, "line", { x1: X(vv), x2: X(vv), y1: y - 7, y2: y + 7 }); t.style.cssText = "stroke:" + r[2] + ";stroke-width:2"; } }));
            let err = 0;
            b.forEach(v => { const q = fp4r(v / sc) * sc; err += Math.abs(v - q); const c = V.s(g, "circle", { cx: X(v), cy: y - 16, r: 4 }); c.style.cssText = "fill:currentColor"; if (on) V.arrow(sv, X(v), y - 12, X(q), y - 3, { c: r[2], w: 1.2 }); });
            res.push([r[0], V.f(err / b.length, 3)]);
            V.text(g, W - 30, y + 22, "mean |error| = " + V.f(err / b.length, 3), { anchor: "end", size: 11 });
          });
          V.callout(box, s === 0 ? "MX: 6.1/6 = 1.017 → round UP to 2¹ = 2 (to avoid clipping). Grid becomes 0, 1, 2, 3, 4, 6, 8, 12 — the top two levels are wasted."
            : "NV: 1.017 ÷ tensor scale (tensor amax 40) → nearest E4M3 → s = 1.071. Grid tops out at 6.43, so nothing clips and every value keeps the fine grid.", s ? "ok" : "warn");
        }
      },
      {
        t: "Worked example: Llama-3-70B in 4 bits",
        say: "Bits per element × params ÷ 8 = bytes. Don't forget the scales: 35 GB is the INT4 fantasy; NVFP4 is 39.4 GB.",
        v: (box, s, V) => {
          const rows = [["BF16", 16, C.gray], ["FP8", 8, C.orange], ["4-bit, no scales", 4, C.sky], ["INT4 g128 (+FP16 scale)", 4.125, C.teal], ["MXFP4 (4.25 b)", 4.25, C.purple], ["NVFP4 (4.5 b)", 4.5, C.red]];
          V.bars(box, rows.map(r => ({ l: r[0], v: 70e9 * r[1] / 8 / 1e9, c: r[2] })), { unit: "GB", digits: 1 });
          V.mem(box, [{ l: "NVFP4 weights", v: 39.375, c: C.red }, { l: "free for KV", v: 80 * 0.9 - 39.375, c: C.green }], 80, { title: "on one 80 GB GPU (90% usable)" });
          V.callout(box, "Scale overhead 39.4 − 35 = 4.4 GB ≈ " + V.f(4.375e9 / 327680, 0) + " tokens of Llama-3-70B KV cache (320 KiB/token, M1). Forgetting it breaks capacity plans.", "warn");
        }
      },
      {
        t: "Lab: block size, scale type and outliers",
        say: "256 Gaussian values with one outlier. Change the block size and scale type; watch bits per element and error trade off.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "B", l: "Block size", v: 16, opts: [[8, "8"], [16, "16 (NVFP4)"], [32, "32 (MXFP4)"], [64, "64"], [128, "128"], [256, "256 (= whole vector)"]] },
            { id: "sc", l: "Scale format", v: "e4m3", opts: Object.keys(SB).map(k => [k, SB[k].n]) },
            { id: "o", l: "Outlier magnitude (× σ)", min: 1, max: 100, step: 1, v: 30 }
          ], (x, out) => {
            const v = gauss(256, 3); v[37] = x.o;
            const sizes = [8, 16, 32, 64, 128, 256];
            const one = B => { const q = blockQ(v, B, x.sc); return { q, e: q3Err(v, q, 37), bits: 4 + SB[x.sc].bits / B }; };
            const r = one(x.B);
            V.kv(out, [
              ["bits per element", "<b>" + V.f(r.bits, 3) + "</b> = 4 + " + SB[x.sc].bits + " / " + x.B + (x.sc === "e4m3" ? " (+ one FP32 per tensor)" : "")],
              ["mean |error| (normal values)", "<b>" + V.f(r.e.err, 1) + " %</b>"],
              ["normal values flushed to 0", V.f(r.e.zero, 1) + " %"],
              ["70B model size", V.f(70e9 * r.bits / 8 / 1e9, 1) + " GB"]
            ]);
            V.vec(out, v.slice(0, 64), { label: "x[0:64]", max: 2.5 });
            V.vec(out, r.q.slice(0, 64), { label: "dequant", max: 2.5 });
            V.vec(out, v.slice(0, 64).map((t, i) => Math.abs(t - r.q[i])), { label: "|error|", max: 1 });
            V.html(out, "<b>Error vs block size</b> (same scale format and outlier):");
            V.bars(out, sizes.map(B => { const o = one(B); return { l: "block " + B + " · " + V.f(o.bits, 2) + " b", v: o.e.err, c: B === x.B ? C.green : C.blue }; }), { unit: "% error", digits: 1 });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Three 4-bit options you'll meet in production. Same 4-bit payload; they differ in block size, scale format and hardware.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "MXFP4", c: C.purple, items: ["Block 32, E8M0 power-of-2 scale", "<b>4.25</b> bits/element", "OCP standard: Blackwell, AMD MI350-class", "gpt-oss ships MoE weights in MXFP4"], foot: "Simple, portable, slightly less accurate" },
            { h: "NVFP4", c: C.red, items: ["Block 16, E4M3 scale + FP32 per tensor", "<b>4.5</b> bits/element", "Native FP4 tensor cores on Blackwell (B200)", "Weights and activations (W4A4)"], foot: "Most accurate FP4; Blackwell only" },
            { h: "INT4 g128 (AWQ/GPTQ)", c: C.teal, items: ["Block 128, FP16 scale (+ zero point)", "~4.125–4.25 bits/weight", "Any GPU: dequantized to BF16 (Q2)", "Weights only"], foot: "Helps decode, not prefill" }
          ]);
          V.callout(box, "Always: count scale bits in memory plans, check the block count divides the dimension, and validate quality (Q4) — 4-bit errors show up first in reasoning and long context.", "warn");
        }
      }
    ],
    quiz: [
      { q: "MXFP4: 32 FP4 elements share one 8-bit E8M0 scale. Bits per element?", num: 4.25, tol: 0.01, unit: "bits",
        why: "(32 × 4 + 8) / 32 = 4 + 8/32 = 4.25." },
      { q: "A 405B-parameter model stored in NVFP4 (4.5 bits/element). Weight size in GB?", num: 227.8, tol: 0.03, unit: "GB",
        why: "405e9 × 4.5 / 8 = 227.8e9 bytes ≈ 228 GB (vs 202.5 GB if you forget the scales)." },
      { q: "Why is NVFP4 usually more accurate than MXFP4?", opts: ["It uses 8-bit elements", "Smaller blocks (16) and E4M3 scales that aren't limited to powers of two", "It has no scale at all", "It stores outliers separately in FP32"], a: 1,
        why: "Smaller blocks localise outliers; a scale with mantissa bits maps each block's amax closer to FP4's max, wasting less of the 15-value grid." },
      { q: "In NVFP4, one huge outlier appears in a block. Which values lose precision?", opts: ["The whole tensor", "The whole row", "Only the other 15 values in its block", "None — outliers are free"], a: 2,
        why: "Each 16-element block has its own scale, so the outlier only stretches its own block's scale." }
    ],
    build: {
      task: "Write blockfp4.py: quantize a vector to FP4 E2M1 with per-block scales (MX-style E8M0 and NV-style E4M3 + FP32), and measure error vs bits per element.",
      steps: [
        "fp4(x): snap to the nearest of ±{0, .5, 1, 1.5, 2, 3, 4, 6}, saturating at 6.",
        "Per block: s = amax / 6. MX: round s up to a power of two. NV: s_tensor = amax_tensor / (6 × 448), store E4M3(s / s_tensor).",
        "Dequantize = fp4(x/s) × s. Report relative L2 error and bits/element = 4 + 8 / block.",
        "Compare per-tensor, MXFP4 (32), NVFP4 (16) on data with planted outliers."
      ],
      code: `import numpy as np
GRID = np.array([0, 0.5, 1, 1.5, 2, 3, 4, 6])

def fp4(x):                                   # nearest E2M1 value, saturate at 6
    a = np.minimum(np.abs(x), 6)
    return np.sign(x) * GRID[np.abs(a[..., None] - GRID).argmin(-1)]

def e4m3(x):                                  # positive x → nearest FP8 E4M3, max 448
    e = np.maximum(np.floor(np.log2(np.maximum(x, 1e-30))), -6)
    step = 2.0 ** (e - 3)
    return np.minimum(np.round(x / step) * step, 448)

def quant(x, block, scale):
    xb = x.reshape(-1, block)
    s = np.maximum(np.abs(xb).max(1, keepdims=True) / 6, 1e-12)
    if scale == "e8m0":
        s = 2.0 ** np.ceil(np.log2(s))        # power of two, rounded up: no clipping
    else:                                     # NVFP4: E4M3 block scale x FP32 tensor scale
        st = np.abs(x).max() / (6 * 448)
        s = np.maximum(e4m3(s / st), 2.0**-9) * st
    return (fp4(xb / s) * s).reshape(x.shape), 4 + 8 / block

rng = np.random.default_rng(0)
x = rng.standard_normal(4096)
x[::512] *= 30                                # 8 outliers
for name, block, sc in [("per-tensor", 4096, "e8m0"), ("MXFP4", 32, "e8m0"),
                        ("NVFP4", 16, "e4m3"), ("E4M3 scale, 32", 32, "e4m3")]:
    xq, bpe = quant(x, block, sc)
    rel = np.linalg.norm(x - xq) / np.linalg.norm(x)
    print(f"{name:15} bits/elem={bpe:.3f}  relative L2 error={rel:.2%}")`,
      check: "MXFP4 prints 4.250 bits, NVFP4 4.500; per-tensor error is several times larger than either block format; NVFP4 has the lowest error."
    },
    misc: [
      "The OCP MX spec computes the shared exponent as floor(log2(amax)) − 2 (FP4's largest exponent), then clamps elements that overflow to ±6. That can clip up to ~25% of the block max; many implementations round up instead (as in this lesson) and accept a coarser grid. Both lose accuracy that an E4M3 scale avoids.",
      "Why two levels in NVFP4: E4M3 can only express ~2⁻⁹ to 448. The FP32 tensor scale shifts all block scales into that window, so very small or very large tensors still get good block scales.",
      "For W4A4 (both operands FP4), activation block scales are computed on the fly inside the previous kernel's epilogue: amax over 16 values, one division, one cast. The tensor core consumes the FP4 values and scales directly — no separate dequant pass.",
      "Blocks are laid out along the reduction (K) dimension, so each dot-product chunk shares one scale: the tensor core multiplies block partial sums by s_a·s_b. Block size must divide K.",
      "Microscaling also exists for 8 and 6 bits (MXFP8, MXFP6). Rotations (Hadamard, as in QuaRot) are complementary: they spread outliers so every block's amax is smaller."
    ]
  };

  // ═════════════════════════ Q4 ═════════════════════════
  const ppl = ps => Math.exp(ps.reduce((a, p) => a - Math.log(p), 0) / ps.length);
  const kl = (p, q) => p.reduce((a, pi, i) => a + (pi > 0 ? pi * Math.log(pi / q[i]) : 0), 0);
  const POL = {
    strict: { n: "Strict (FP8, production)", ppl: 1, ev: 0.5, top1: 97, gold: 0, lc: 1 },
    relaxed: { n: "Relaxed (4-bit, cost-first)", ppl: 3, ev: 1.5, top1: 92, gold: 2, lc: 3 }
  };

  L.Q4 = {
    min: 45,
    goals: [
      "Name the layers of quality evidence and what each one catches",
      "Compute perplexity, top-1 agreement and KL divergence against a BF16 baseline",
      "Tell a real regression from noise using confidence intervals",
      "Apply acceptance thresholds to make a ship / don't-ship call"
    ],
    frames: [
      {
        t: "The evidence ladder",
        say: "Cheap, fast checks first; expensive, realistic checks last. A quantized model must pass every rung before users see it.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Perplexity", s: "minutes · held-out text", c: C.blue },
            { l: "Task evals", s: "hours · MMLU, GSM8K, HumanEval, long-ctx", c: C.purple },
            { l: "Logit diff", s: "vs BF16 · top-1, KL", c: C.orange },
            { l: "Golden set", s: "your prompts · 0 new failures", c: C.teal },
            { l: "Canary", s: "1–5% real traffic · A/B", c: C.green }
          ], s);
          V.callout(box, [
            "Perplexity: sensitive smoke test. Catches broken kernels and bad scales fast. Misses reasoning failures (it averages easy tokens).",
            "Task evals (lm-evaluation-harness): accuracy on standard tasks. Run reasoning (GSM8K), code and long-context separately — they degrade first.",
            "Same inputs through BF16 and quantized: how often does the top token match? How far apart are the distributions? Needs no labels.",
            "Your own product prompts with known-good answers. Count individual flips, not just the average.",
            "Real users: compare thumbs-down, retry and error rates against the BF16 control. Roll back on any regression."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Perplexity in one picture",
        say: "Perplexity = exp(mean of −ln p(correct next token)). Lower = less surprised. Compare quantized vs BF16 on the same text.",
        steps: 2,
        v: (box, s, V) => {
          const toks = [" capital", " of", " France", " is", " Paris"];
          const pb = [0.30, 0.62, 0.91, 0.85, 0.70], pq = [0.30, 0.61, 0.91, 0.84, 0.69];
          V.tokens(box, [{ t: "The", c: C.gray }].concat(toks.map((t, i) => ({ t, id: "p=" + pb[i], c: C.blue, on: true }))));
          const items = [];
          toks.forEach((t, i) => { items.push({ l: "\"" + t.trim() + "\" BF16", v: -Math.log(pb[i]), c: C.blue }); if (s >= 1) items.push({ l: "\"" + t.trim() + "\" FP8", v: -Math.log(pq[i]), c: C.orange }); });
          V.bars(box, items, { unit: "nats (−ln p)", digits: 3 });
          const a = ppl(pb), b = ppl(pq);
          V.kv(box, [["BF16 perplexity", V.f(a, 4)], ["FP8 perplexity", s >= 1 ? V.f(b, 4) : "?"], ["Δ", s >= 1 ? "<b>+" + V.f(100 * (b / a - 1), 2) + " %</b>" : "?"]]);
          V.callout(box, s === 0 ? "Each bar = surprise at the true next token. Perplexity ≈ 'the model is choosing among this many tokens'." : "Tiny probability losses on every token add up. Real runs use ~1M tokens (e.g. WikiText); a healthy FP8 Δ is well under 1%.", s ? "ok" : "key");
        }
      },
      {
        t: "Logit diff: compare distributions, not just answers",
        say: "Feed the same prefix to both models. Top-1 agreement asks 'same pick?'; KL divergence asks 'how far did the probabilities move?'.",
        steps: 2,
        v: (box, s, V) => {
          const cases = [
            { w: [" Paris", " Lyon", " the", " a", " France"], b: [0.55, 0.2, 0.1, 0.08, 0.04, 0.03], q: [0.52, 0.22, 0.11, 0.08, 0.04, 0.03] },
            { w: [" 42", " 24", " 40", " 44", " 12"], b: [0.40, 0.37, 0.1, 0.07, 0.03, 0.03], q: [0.36, 0.41, 0.1, 0.07, 0.03, 0.03] }
          ];
          const c = cases[s];
          const sv = V.svg(box, 720, 220);
          const H = 150, y0 = 180;
          c.w.forEach((w, i) => {
            const x = 60 + i * 130;
            [[c.b[i], C.blue, 0], [c.q[i], C.orange, 36]].forEach(p => {
              const h = H * p[0] / 0.6;
              const r = V.s(sv, "rect", { x: x + p[2], y: y0 - h, width: 32, height: h, rx: 3 });
              r.style.cssText = "fill:" + p[1] + ";fill-opacity:.8";
              V.text(sv, x + p[2] + 16, y0 - h - 8, V.f(p[0], 2), { size: 10 });
            });
            V.text(sv, x + 34, y0 + 14, w.replace(/ /g, "·"), { size: 12, weight: 600 });
          });
          V.text(sv, 600, 20, "■ BF16", { size: 12, color: C.blue, anchor: "start" });
          V.text(sv, 600, 38, "■ quantized", { size: 12, color: C.orange, anchor: "start" });
          const agree = c.b.indexOf(Math.max.apply(null, c.b)) === c.q.indexOf(Math.max.apply(null, c.q));
          V.kv(box, [["top-1", agree ? "same ✓" : "<b>flipped ✗</b>"], ["KL(BF16 ‖ quant)", V.f(kl(c.b, c.q), 4) + " nats"]]);
          V.callout(box, s === 0 ? "Small shift, same top token. KL ≈ 0.002: typical for good FP8." : "Same size of shift, but the baseline was nearly tied → the answer flips. Flips cluster on uncertain tokens; in reasoning chains one flip changes everything after it.", s ? "warn" : "ok");
        }
      },
      {
        t: "Averages hide flips: the golden set",
        say: "200 product prompts. Net accuracy barely moves, but individual prompts break. Look at every flip, not just the mean.",
        steps: 2,
        v: (box, s, V) => {
          const r = rng(5), ok = Array.from({ length: 200 }, () => r() < 0.82);
          const reg = new Set(), fix = new Set();
          for (let i = 7, n = 0; reg.size < 7 && n < 400; i = (i + 29) % 200, n++) if (ok[i]) reg.add(i);
          for (let i = 3, n = 0; fix.size < 4 && n < 400; i = (i + 41) % 200, n++) if (!ok[i]) fix.add(i);
          V.grid(box, 10, 20, (rr, cc) => {
            const i = rr * 20 + cc;
            if (s === 0) return { c: ok[i] ? C.green : C.gray, o: ok[i] ? 0.8 : 0.4 };
            if (reg.has(i)) return { c: C.red, t: "✗" };
            if (fix.has(i)) return { c: C.blue, t: "✓" };
            return { c: ok[i] ? C.green : C.gray, o: ok[i] ? 0.35 : 0.2 };
          }, { cell: 22, gap: 2, caption: s === 0 ? "BF16 baseline: green = correct, gray = wrong" : "quantized vs BF16: red = regression, blue = newly fixed" });
          const base = ok.filter(Boolean).length;
          V.kv(box, [["BF16 accuracy", V.f(100 * base / 200, 1) + " %"], ["quantized accuracy", s ? V.f(100 * (base - reg.size + fix.size) / 200, 1) + " %" : "?"],
            ["flips", s ? reg.size + " regressions, " + fix.size + " fixes → net " + (fix.size - reg.size) + " (" + V.f(100 * (fix.size - reg.size) / 200, 1) + " pts)" : "?"]]);
          if (s) V.callout(box, "Net −1.5 points sounds small; 7 broken customer prompts may not be. Triage each red cell — often one category (e.g. long JSON) breaks together.", "warn");
        }
      },
      {
        t: "Is the drop real? Noise and confidence intervals",
        say: "GSM8K has 1,319 problems. At 80% accuracy the 95% interval is ±2.2 points — bigger than the drop you're trying to detect.",
        steps: 2,
        v: (box, s, V) => {
          const n = 1319, pb = 0.800, pq = 0.794;
          const hw = p => 1.96 * Math.sqrt(p * (1 - p) / n) * 100;
          const sv = V.svg(box, 720, 170);
          const axis = (y, lo, hi, lab) => {
            const X = v => 60 + 600 * (v - lo) / (hi - lo);
            const l = V.s(sv, "line", { x1: 60, x2: 660, y1: y, y2: y }); l.style.cssText = "stroke:currentColor;stroke-opacity:.3";
            for (let v = lo; v <= hi + 1e-9; v += (hi - lo) / 6) V.text(sv, X(v), y + 14, V.f(v, 1), { size: 10, opacity: 0.7 });
            V.text(sv, 360, y + 30, lab, { size: 11, opacity: 0.8 });
            return X;
          };
          const bar = (X, y, c0, h, col, lab) => {
            const l = V.s(sv, "line", { x1: X(c0 - h), x2: X(c0 + h), y1: y, y2: y }); l.style.cssText = "stroke:" + col + ";stroke-width:4;stroke-linecap:round";
            const d = V.s(sv, "circle", { cx: X(c0), cy: y, r: 6 }); d.style.cssText = "fill:" + col;
            V.text(sv, X(c0 + h) + 8, y, lab, { size: 11, anchor: "start", color: col });
          };
          if (s === 0) {
            const X = axis(130, 76, 84, "accuracy (%) — unpaired 95% intervals");
            bar(X, 50, 100 * pb, hw(pb), C.blue, "BF16 80.0 ± " + V.f(hw(pb), 1));
            bar(X, 90, 100 * pq, hw(pq), C.orange, "FP8 79.4 ± " + V.f(hw(pq), 1));
          } else {
            const b = 25, c = 17, d = 100 * (c - b) / n, h = 1.96 * Math.sqrt(b + c) / n * 100;
            const X = axis(130, -3, 3, "Δ accuracy (points) — paired: only the 42 flipped problems matter");
            const z = V.s(sv, "line", { x1: X(0), x2: X(0), y1: 30, y2: 120, "stroke-dasharray": "4 3" }); z.style.cssText = "stroke:" + C.gray;
            bar(X, 70, d, h, C.green, "Δ = " + V.f(d, 2) + " ± " + V.f(h, 2));
          }
          V.callout(box, s === 0 ? "The intervals overlap almost completely: unpaired comparison can't tell 0.6 points from noise." : "Paired test (same problems, count flips b=25, c=17): ±0.96 instead of ±3. Still includes 0 — and can't rule out −1.5. Need more data or accept the risk.");
        }
      },
      {
        t: "Acceptance thresholds",
        say: "Decide the budget BEFORE you look at the numbers. Example policies (tune to your product):",
        v: (box, s, V) => {
          V.cmp(box, ["strict", "relaxed"].map((k, i) => ({ h: POL[k].n, c: i ? C.orange : C.green, items: [
            "perplexity Δ ≤ <b>" + POL[k].ppl + "%</b>", "avg task accuracy drop ≤ <b>" + POL[k].ev + " pt</b>", "top-1 agreement ≥ <b>" + POL[k].top1 + "%</b>",
            "golden-set new failures ≤ <b>" + POL[k].gold + "</b>", "long-context drop ≤ <b>" + POL[k].lc + " pt</b>"] }))
            .concat([{ h: "Always", c: C.blue, items: ["same prompts, chat template, harness version", "greedy or fixed seeds", "report Δ with a confidence interval", "measure BF16-vs-BF16 noise floor first"] }]));
          V.bars(box, [{ l: "typical FP8 W8A8 drop", v: 0.3, c: C.green }, { l: "typical good W4A16 drop", v: 1, c: C.orange }, { l: "naive per-tensor INT4", v: 5, c: C.red }], { unit: "pts (illustrative)", digits: 1, max: 5 });
        }
      },
      {
        t: "Lab: ship or don't ship?",
        say: "Enter the measured deltas. Each bar shows how much of its budget a metric uses. Any bar over 100% blocks the release.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "pol", l: "Policy", v: "strict", opts: Object.keys(POL).map(k => [k, POL[k].n]) },
            { id: "ppl", l: "Perplexity increase (%)", min: 0, max: 10, step: 0.1, v: 0.6 },
            { id: "ev", l: "Avg task accuracy drop (points)", min: 0, max: 5, step: 0.1, v: 0.3 },
            { id: "top1", l: "Top-1 agreement vs BF16 (%)", min: 80, max: 100, step: 0.5, v: 98 },
            { id: "gold", l: "Golden-set new failures", min: 0, max: 10, step: 1, v: 0 },
            { id: "lc", l: "Long-context accuracy drop (points)", min: 0, max: 10, step: 0.1, v: 0.8 }
          ], (x, out) => {
            const P = POL[x.pol];
            const use = (v, t) => t > 0 ? 100 * v / t : (v > 0 ? 200 : 0);
            const m = [
              ["perplexity", use(x.ppl, P.ppl), V.f(x.ppl, 1) + "% / " + P.ppl + "%"],
              ["task accuracy", use(x.ev, P.ev), V.f(x.ev, 1) + " / " + P.ev + " pt"],
              ["top-1 miss", use(100 - x.top1, 100 - P.top1), V.f(100 - x.top1, 1) + "% / " + (100 - P.top1) + "%"],
              ["golden set", use(x.gold, P.gold), x.gold + " / " + P.gold],
              ["long context", use(x.lc, P.lc), V.f(x.lc, 1) + " / " + P.lc + " pt"]
            ];
            V.bars(out, m.map(r => ({ l: r[0], v: Math.min(r[1], 200), c: r[1] > 100 ? C.red : r[1] > 75 ? C.yellow : C.green, note: r[2] })), { unit: "% of budget", digits: 0, max: 200 });
            const fail = m.filter(r => r[1] > 100).map(r => r[0]);
            const sv = V.svg(out, 720, 60);
            V.rbox(sv, 210, 6, 300, 46, fail.length ? "DON'T SHIP" : "SHIP ✓", { c: fail.length ? C.red : C.green, on: true, fs: 18 });
            V.callout(out, fail.length ? "Blocked by: <b>" + fail.join(", ") + "</b>. Fix: finer scales (Q3), keep sensitive layers in BF16, or step up a format (Q5)."
              : "All metrics within budget. Next: canary on 1–5% of traffic with automatic rollback.", fail.length ? "warn" : "ok");
          });
        }
      },
      {
        t: "Common mistake: short prompts + perplexity only",
        say: "An aggressive 4-bit model, illustrative but typical pattern. Perplexity and short chat look fine; reasoning, code and long context don't.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "perplexity (WikiText)", v: 0.8, c: C.green, note: "+0.8% — looks fine" },
            { l: "short chat win-rate", v: 0.5, c: C.green, note: "−0.5 pt" },
            { l: "MMLU", v: 0.4, c: C.green, note: "−0.4 pt" },
            { l: "HumanEval (code)", v: 1.8, c: C.yellow, note: "−1.8 pt" },
            { l: "GSM8K (multi-step math)", v: 2.6, c: C.red, note: "−2.6 pt" },
            { l: "32K-token retrieval", v: 4.5, c: C.red, note: "−4.5 pt" }
          ], { unit: "", digits: 1, max: 5 });
          V.callout(box, "Errors compound over long chains (one flipped step ruins a solution) and over long contexts (attention over thousands of slightly-off keys). Test those explicitly.", "warn");
        }
      }
    ],
    quiz: [
      { q: "Baseline perplexity 6.00, quantized 6.12. Perplexity increase in %?", num: 2, tol: 0.02, unit: "%",
        why: "(6.12 − 6.00) / 6.00 = 0.02 = 2%. Over a strict 1% budget." },
      { q: "GSM8K has 1,319 problems and your model scores 80%. Half-width of the 95% confidence interval, in accuracy points?", num: 2.16, tol: 0.05, unit: "points",
        why: "1.96 × √(0.8 × 0.2 / 1319) = 1.96 × 0.0110 = 0.0216 → ±2.16 points." },
      { q: "Why can perplexity look fine while the quantized model fails users?", opts: ["Perplexity is computed in FP32", "It averages over many easy tokens; reasoning chains, long contexts and rare tokens degrade first", "Perplexity only measures speed", "Users use a different tokenizer"], a: 1,
        why: "Most tokens are easy and barely move. The rare decisive tokens (a digit in a calculation, a retrieved fact) carry the failures." },
      { q: "Which metric compares the quantized model to BF16 on the same inputs without needing labelled answers?", opts: ["MMLU accuracy", "Top-1 agreement and KL divergence of the logits", "HumanEval pass@1", "Tokens per second"], a: 1,
        why: "Logit diff tests treat the BF16 model as the reference, so any text works — including your production prompts." }
    ],
    build: {
      task: "Write qeval.py: compute perplexity Δ, KL, top-1 agreement and a paired accuracy CI for a simulated quantized model, then apply a ship policy.",
      steps: [
        "Simulate BF16 logits (N positions × V vocab) and quantized logits = BF16 + small noise; sample targets from BF16.",
        "Perplexity = exp(mean −log p[target]) for both; KL = mean Σ p_b (log p_b − log p_q); top-1 = mean(argmax equal).",
        "Simulate a 1,319-item eval with a few flips; compute paired Δ and its 95% CI = 1.96 √(b + c) / n.",
        "Compare every metric with the strict policy and print SHIP or DON'T SHIP with reasons."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
N, V = 2000, 1000
base = rng.standard_normal((N, V)) * 3.0               # BF16 logits
quant = base + rng.standard_normal((N, V)) * 0.03      # quantized = BF16 + noise

def log_softmax(z):
    z = z - z.max(1, keepdims=True)
    return z - np.log(np.exp(z).sum(1, keepdims=True))

lb, lq = log_softmax(base), log_softmax(quant)
pb = np.exp(lb)
targets = np.array([rng.choice(V, p=p) for p in pb])   # "true" text from the baseline
ppl = lambda l: np.exp(-l[np.arange(N), targets].mean())
d_ppl = 100 * (ppl(lq) / ppl(lb) - 1)
kl = (pb * (lb - lq)).sum(1).mean()
top1 = 100 * (lb.argmax(1) == lq.argmax(1)).mean()

n = 1319                                               # paired eval: flips only
ok_b = rng.random(n) < 0.80
ok_q = ok_b.copy(); flip = rng.random(n) < 0.01; ok_q[flip] = ~ok_q[flip]
b, c = np.sum(ok_b & ~ok_q), np.sum(~ok_b & ok_q)
drop = 100 * (b - c) / n
ci = 196 * np.sqrt(b + c) / n

policy = {"ppl %": (d_ppl, 1.0), "acc drop pt": (drop, 0.5), "top-1 miss %": (100 - top1, 3.0)}
print(f"ppl {ppl(lb):.2f} -> {ppl(lq):.2f} ({d_ppl:+.2f}%)  KL={kl:.4f}  top-1={top1:.1f}%")
print(f"paired accuracy drop {drop:.2f} pt +/- {ci:.2f} (regressions {b}, fixes {c})")
fails = [k for k, (v, t) in policy.items() if v > t]
print("DON'T SHIP: " + ", ".join(fails) if fails else "SHIP")`,
      check: "Default run: Δppl ≈ +0.01%, KL ≈ 0.0004, top-1 ≈ 98%, paired drop 0.30 ± 0.36 pt → SHIP. Raise the logit noise to 0.15 and it prints DON'T SHIP: top-1 miss %."
    },
    misc: [
      "Measure the noise floor first: BF16 vs BF16 with a different batch size or kernel already gives non-zero KL and a few top-1 flips (floating-point sums are not associative). A quantized model is only 'worse' by what exceeds that floor.",
      "KL vs top-1: top-1 agreement is intuitive but ignores how close the call was; KL captures the whole distribution and matters when you sample with temperature. Track both, plus 'flip rate on the first N generated tokens' for greedy decoding.",
      "lm-evaluation-harness details that change scores by points: chat template on/off, few-shot count, answer extraction regex, max_new_tokens. Pin them, or your Δ measures the harness, not the quantization.",
      "Long-context checks: needle-in-a-haystack is too easy; use multi-needle / RULER-style tasks at your real context lengths. KV-cache quantization (FP8 KV) mostly shows up here.",
      "For open-ended generation use pairwise LLM-as-judge (quantized vs BF16 answer, randomized order) and report win/tie/loss. In canary, watch user signals: thumbs-down, regenerate rate, conversation length, tool-call error rate."
    ]
  };

  // ═════════════════════════ Q5 ═════════════════════════
  const GPUS = {
    a100: { n: "A100 80GB", bw: 2.0, mem: 80, pk: { bf16: 312, int8: 624 }, f: ["bf16", "w8a16", "int8", "w4a16"] },
    h100: { n: "H100 SXM 80GB", bw: 3.35, mem: 80, pk: { bf16: 989, int8: 1979, fp8: 1979 }, f: ["bf16", "w8a16", "int8", "fp8", "w4a16"] },
    b200: { n: "B200 180GB", bw: 8.0, mem: 180, pk: { bf16: 2250, int8: 4500, fp8: 4500, fp4: 9000 }, f: ["bf16", "int8", "fp8", "w4a16", "nvfp4"] }
  };
  const PF = {
    bf16: { n: "BF16", b: 2, c: "bf16", col: C.gray },
    w8a16: { n: "W8A16 (8-bit weight-only)", b: 1, c: "bf16", col: C.sky },
    int8: { n: "INT8 W8A8", b: 1, c: "int8", col: C.purple },
    fp8: { n: "FP8 W8A8", b: 1, c: "fp8", col: C.orange },
    w4a16: { n: "W4A16 (AWQ/GPTQ)", b: 4.25 / 8, c: "bf16", col: C.teal },
    nvfp4: { n: "NVFP4 W4A4", b: 4.5 / 8, c: "fp4", col: C.red }
  };
  const Q5M = { "8b": { n: "Llama-3-8B", p: 8e9, kv: 131072 }, "70b": { n: "Llama-3-70B", p: 70e9, kv: 327680 } };
  function pick(g, wl, ql) {
    const has = k => GPUS[g].f.indexOf(k) >= 0, why = [];
    let f;
    if (wl === "b1") {
      why.push("Small batch → decode reads every weight for every token: <b>bytes</b> are the bottleneck.");
      if (ql === "strict") { f = has("fp8") ? "fp8" : "w8a16"; why.push("Strict quality → 8-bit is the safest step down (2× fewer bytes)."); }
      else if (ql === "relaxed" && has("nvfp4")) { f = "nvfp4"; why.push("Blackwell runs NVFP4 natively: 4.5-bit weights, no dequant step."); }
      else { f = "w4a16"; why.push("4-bit weights → ~3.8× fewer bytes than BF16 → ~3.8× decode ceiling."); }
    } else if (wl === "thr" || wl === "rag") {
      why.push(wl === "rag" ? "Long prompts → prefill dominates TTFT, and prefill is <b>compute</b>-bound." : "Large batches push decode past the ridge → <b>compute</b>-bound.");
      if (ql === "relaxed" && has("nvfp4")) { f = "nvfp4"; why.push("FP4 tensor cores: 4× BF16 FLOP/s on B200."); }
      else if (has("fp8")) { f = "fp8"; why.push("FP8 tensor cores: 2× BF16 FLOP/s, typically < 0.5 pt quality loss."); }
      else { f = "int8"; why.push("A100 has no FP8 tensor cores → INT8 W8A8 (SmoothQuant) for 2× FLOP/s."); }
      why.push("Weight-only 4-bit would not speed up the math (it dequantizes to BF16).");
    } else {
      why.push("Long contexts × many users → the <b>KV cache</b> fills memory first.");
      why.push("FP8 KV cache halves bytes per token → ~2× sessions" + (g === "a100" ? " (storage-only on A100: upcast inside attention)." : "."));
      if (ql === "strict") f = has("fp8") ? "fp8" : "w8a16";
      else if (ql === "relaxed") f = has("nvfp4") ? "nvfp4" : "w4a16";
      else f = has("fp8") ? "fp8" : "int8";
      why.push("Smaller weights also free HBM for KV.");
    }
    why.push(ql === "strict" ? "Validate against strict Q4 thresholds before shipping." : "Confirm with Q4 evals — 4-bit hurts reasoning and long context first.");
    return { f, kv8: wl === "kv", why };
  }
  function predict(g, m, f, kv8) {
    const G = GPUS[g], M = Q5M[m], F = PF[f];
    const W = M.p * F.b / 1e9, n = nGPU(W, G.mem);
    const perSess = 8192 * M.kv * (kv8 ? 0.5 : 1) / 1e9;
    const free = n * G.mem * 0.9 - W;
    return { W, n, dec: n * G.bw * 1000 / W, pre: G.pk[F.c] / G.pk.bf16, sess: free > 0 ? Math.floor(free / perSess) : 0, free };
  }

  L.Q5 = {
    min: 45,
    goals: [
      "Pick a precision from three gates: GPU support, bottleneck (bytes vs FLOPs vs KV), quality budget",
      "Know which formats each GPU runs natively (A100: INT8, H100: FP8, B200: FP4)",
      "Predict memory, decode ceiling and prefill speed-up for the chosen format"
    ],
    frames: [
      {
        t: "Pick the format that shrinks the dominant cost",
        say: "First find the bottleneck. Then choose the format that cuts exactly that cost: bytes, FLOPs or KV memory.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 260);
          V.rbox(sv, 260, 10, 200, 46, "What limits you?", { c: C.gray, on: s === 0, sub: "measure first (H3)" });
          const br = [
            ["weight bandwidth", "batch 1–16 decode", "W4A16 (AWQ/GPTQ)", "or FP8 if quality-strict", C.teal],
            ["compute", "big batch · long prompts", "FP8 W8A8 (H100)", "NVFP4 (B200) · INT8 (A100)", C.orange],
            ["KV capacity", "long context × many users", "FP8 KV cache", "+ smaller weights", C.green]
          ];
          br.forEach((b, i) => {
            const x = 20 + i * 240, on = s >= i + 1;
            V.arrow(sv, 360, 56, x + 100, 98, { c: on ? b[4] : C.gray, dash: !on });
            V.rbox(sv, x, 100, 200, 50, b[0], { c: b[4], sub: b[1], dim: !on, on: s === i + 1 });
            V.arrow(sv, x + 100, 150, x + 100, 180, { c: on ? b[4] : C.gray });
            V.rbox(sv, x, 182, 200, 50, b[2], { c: b[4], sub: b[3], dim: !on, on: s === i + 1, fs: 12 });
          });
          V.callout(box, ["Profile first (H7): is the GPU waiting on HBM, on math, or out of KV room?",
            "Small batch decode: every token re-reads all weights. Shrink the <b>bytes</b>: 4-bit weight-only.",
            "Large batch or long prompts: tensor cores are busy. Shrink the <b>FLOP cost</b>: activations must be low-precision too.",
            "Can't admit more users because KV is full: shrink the <b>KV bytes</b>. Then always validate (Q4)."][s], s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Gate 1: what does the GPU support natively?",
        say: "A format only speeds up math if the tensor cores run it. Otherwise it's a storage trick that saves bytes, not FLOPs.",
        steps: 3,
        v: (box, s, V) => {
          const cols = ["BF16", "INT8 W8A8", "FP8 W8A8", "W4A16", "FP4"];
          const cells = [
            ["✓ 312", "✓ 624", "✗ W-only", "✓", "✗"],
            ["✓ 989", "✓ 1979", "✓ 1979", "✓", "✗ W-only"],
            ["✓ 2250", "✓ 4500", "✓ 4500", "✓", "✓ 9000"]
          ];
          V.grid(box, 3, 5, (r, c) => {
            const t = cells[r][c];
            return { t, c: t[0] === "✓" ? C.green : C.red, o: r === s ? 0.95 : 0.25 };
          }, { cell: 96, gap: 4, rowLabels: ["A100", "H100", "B200"], colLabels: cols, caption: "dense TFLOP/s for the math each format runs on · 'W-only' = can store weights, math stays BF16" });
          V.callout(box, ["A100 (Ampere): no FP8 tensor cores. Speed up compute with INT8 W8A8; FP8 weights work only as weight-only (W8A16).",
            "H100 (Hopper): FP8 tensor cores at 2× BF16. FP8 W8A8 is the default 'safe and fast' choice.",
            "B200 (Blackwell): adds FP4 tensor cores (NVFP4/MXFP4) at 2× FP8, and 8 TB/s HBM."][s]);
        }
      },
      {
        t: "Gate 2: where is the time going?",
        say: "Place your workload on the H100 roofline. Left of the ridge, cut bytes. Right of it, cut FLOP cost.",
        v: (box, s, V) => {
          V.roof(box, { peak: 989, bw: 3.35, xmin: 1, xmax: 4096, pts: [
            { ai: 1, l: "decode b=1", c: C.teal }, { ai: 64, l: "decode b=64", c: C.sky }, { ai: 2048, l: "prefill 2K", c: C.orange, below: true }] });
          V.callout(box, "Decode linear layers do ≈ batch FLOP per weight byte (BF16). Below ~295 (the ridge) bandwidth rules → W4A16 / FP8 weights. Above it compute rules → FP8 / FP4 tensor cores.");
        }
      },
      {
        t: "The candidates side by side",
        say: "Five formats you'll actually deploy. Bytes per parameter set decode speed; the math format sets prefill speed.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "BF16", c: C.gray, items: ["2 B/param", "baseline speed", "every GPU"], foot: "Quality reference" },
            { h: "FP8 W8A8", c: C.orange, items: ["1 B/param", "decode ~2×, prefill ~2×", "H100, B200"], foot: "Risk: very low (< 0.5 pt)" },
            { h: "INT8 W8A8", c: C.purple, items: ["1 B/param", "decode ~2×, prefill ~2×", "A100, H100 (needs SmoothQuant)"], foot: "Risk: low–moderate" },
            { h: "W4A16", c: C.teal, items: ["~0.53 B/param", "decode up to ~3.8×, prefill 1×", "every GPU"], foot: "Risk: moderate (reasoning)" },
            { h: "NVFP4", c: C.red, items: ["~0.56 B/param", "decode ~3.5×, prefill ~4× (B200)", "Blackwell only"], foot: "Risk: moderate — validate" }
          ]);
          V.bars(box, ["bf16", "fp8", "int8", "w4a16", "nvfp4"].map(k => ({ l: PF[k].n, v: 70 * PF[k].b, c: PF[k].col })), { unit: "GB for 70B", digits: 1 });
        }
      },
      {
        t: "Worked choices",
        say: "Two real services, two different answers — because the bottleneck differs.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.html(box, "<b>Batch-1 assistant, Llama-3-8B on one A100</b> (2.0 TB/s): decode ceiling = 2000 GB/s ÷ weight GB");
            V.bars(box, ["bf16", "w8a16", "w4a16"].map(k => ({ l: PF[k].n, v: 2000 / (8 * PF[k].b), c: k === "w4a16" ? C.green : C.gray, note: V.f(8 * PF[k].b, 2) + " GB" })), { unit: "tok/s", digits: 0 });
            V.callout(box, "Pick <b>W4A16</b>: 125 → 471 tok/s ceiling. INT8 W8A8 would add nothing here — the tensor cores are idle anyway.", "ok");
          } else {
            V.html(box, "<b>RAG API, Llama-3-70B on 4× H100</b>: prefill an 8K-token prompt = 2 × 70e9 × 8192 FLOP ÷ (4 × peak)");
            V.bars(box, ["bf16", "w4a16", "fp8"].map(k => ({ l: PF[k].n, v: 2 * 70e9 * 8192 / (4 * GPUS.h100.pk[PF[k].c] * 1e12) * 1e3, c: k === "fp8" ? C.green : C.gray })), { unit: "ms TTFT (ideal)", digits: 0 });
            V.callout(box, "Pick <b>FP8 W8A8</b>: 290 → 145 ms. W4A16 saves memory but leaves TTFT at 290 ms. Add FP8 KV if sessions are KV-limited.", "ok");
          }
        }
      },
      {
        t: "Lab: recommend a precision",
        say: "Choose GPU, model, workload and quality budget. The lab applies the three gates and predicts memory and speed.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "g", l: "GPU", v: "h100", opts: [["a100", "A100 80GB"], ["h100", "H100 SXM 80GB"], ["b200", "B200 180GB"]] },
            { id: "m", l: "Model", v: "70b", opts: [["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"]] },
            { id: "wl", l: "Workload", v: "rag", opts: [["b1", "Batch-1 assistant (decode-bound)"], ["thr", "High-throughput chat (big batches)"], ["rag", "RAG: long prompts (prefill-heavy)"], ["kv", "Long context × many users (KV-bound)"]] },
            { id: "ql", l: "Quality budget", v: "normal", opts: [["strict", "Strict (≤ 0.5 pt)"], ["normal", "Normal (≤ 1 pt)"], ["relaxed", "Relaxed (cost first)"]] }
          ], (x, out) => {
            const r = pick(x.g, x.wl, x.ql), G = GPUS[x.g];
            const p = predict(x.g, x.m, r.f, r.kv8), base = predict(x.g, x.m, "bf16", false);
            V.callout(out, "Recommended on " + G.n + ": <b>" + PF[r.f].n + (r.kv8 ? " + FP8 KV cache" : "") + "</b>", "ok");
            V.steps(out, r.why);
            V.kv(out, [
              ["weights", V.f(p.W, 1) + " GB on " + p.n + " GPU" + (p.n > 1 ? "s" : "") + " (BF16: " + V.f(base.W, 0) + " GB on " + base.n + ")"],
              ["decode ceiling, batch 1", "<b>" + V.f(p.dec, 0) + " tok/s</b> = " + V.f(p.dec / p.n, 0) + " per GPU (BF16: " + V.f(base.dec, 0) + " = " + V.f(base.dec / base.n, 0) + " per GPU)"],
              ["prefill speed vs BF16", "<b>" + V.f(p.pre, 1) + "×</b>"],
              ["8K-token sessions that fit", "<b>" + p.sess + "</b> on " + p.n + " GPU" + (p.n > 1 ? "s" : "") + " (BF16 on " + base.n + ": " + base.sess + ")"]
            ]);
            V.mem(out, [{ l: "weights", v: p.W, c: PF[r.f].col }, { l: "KV room", v: Math.max(0, p.free), c: C.green }], p.n * G.mem, { title: p.n + " × " + G.n });
            V.html(out, "<b>All formats this GPU runs</b> — decode ceiling (tok/s, each on the GPUs it needs):");
            V.bars(out, G.f.map(k => { const q = predict(x.g, x.m, k, r.kv8); return { l: PF[k].n, v: q.dec, c: k === r.f ? C.green : C.blue, note: q.n + " GPU · prefill " + V.f(q.pre, 1) + "×" }; }), { digits: 0 });
          });
        }
      },
      {
        t: "Common mistake: one precision everywhere",
        say: "Production configs are mixed. Quantize the big GEMMs and the KV cache; keep the sensitive, cheap parts in high precision.",
        steps: 7,
        v: (box, s, V) => {
          const parts = [
            ["Embedding", "BF16", C.blue, "A lookup, no FLOPs. Quantizing saves memory only (~1 GB for 128K vocab × 4096)."],
            ["QKV / O proj", "FP8", C.orange, "Big GEMMs: the main win. FP8 W8A8 on H100."],
            ["Attention math", "BF16 · FP32 softmax", C.purple, "exp() needs range; FlashAttention keeps running max/sum in FP32."],
            ["KV cache", "FP8", C.green, "Halves KV bytes → ~2× sessions (M1). Separate knob from weights."],
            ["MLP", "FP8 / 4-bit", C.orange, "~⅔ of the parameters → the biggest byte and FLOP saving."],
            ["LM head", "BF16", C.blue, "Logits feed sampling directly; errors here flip tokens. Often left unquantized."],
            ["Sampler", "FP32", C.gray, "Softmax / top-p on FP32 logits so tiny probabilities don't vanish."]
          ];
          V.flow(box, parts.map(p => ({ l: p[0], s: p[1], c: p[2] })), s);
          V.callout(box, "<b>" + parts[s][0] + " → " + parts[s][1] + ".</b> " + parts[s][3], s === 6 ? "ok" : "key");
        }
      }
    ],
    quiz: [
      { q: "A batch-1 on-device assistant, memory-bandwidth-bound decode. Best format?", opts: ["FP8 W8A8", "W4A16 (4-bit weight-only)", "INT8 W8A8", "BF16"], a: 1,
        why: "Batch-1 decode is bound by weight bytes; 4-bit weights cut bytes ~3.8×. W8A8 buys FLOPs the workload doesn't need." },
      { q: "You serve a compute-bound, high-throughput workload on A100. Which format speeds up the math?", opts: ["FP8 W8A8", "INT8 W8A8 (SmoothQuant)", "W4A16", "NVFP4"], a: 1,
        why: "A100 has INT8 tensor cores (624 TOPS) but no FP8 or FP4 tensor cores." },
      { q: "Llama-3-70B in W4A16 at 4.25 bits/weight on one H100 (3.35 TB/s). Batch-1 decode ceiling in tok/s?", num: 90.1, tol: 0.05, unit: "tok/s",
        why: "70e9 × 4.25 / 8 = 37.19 GB. 3,350 GB/s ÷ 37.19 GB = ~90 tok/s." },
      { q: "Your GPUs are fine on compute and bandwidth, but you can't admit more long-context users. First knob?", opts: ["W4A16 weights", "FP8 KV cache", "Bigger batch", "FP32 accumulators"], a: 1,
        why: "The bottleneck is KV capacity. FP8 KV halves bytes per token → ~2× concurrent sessions." }
    ],
    build: {
      task: "Write choose_precision.py: encode the three gates as a function and print a recommendation table with predicted GB, decode ceiling and prefill speed-up.",
      steps: [
        "Tables: GPU → bandwidth, memory, peak TFLOP/s per math type; format → bytes/param and math type.",
        "choose(gpu, workload, quality): decode-bound → bytes; compute-bound → best supported low-precision math; KV-bound → FP8 KV.",
        "predict(): weight GB, decode ceiling = BW ÷ GB, prefill speed-up = peak(math) ÷ peak(BF16).",
        "Print the table for every GPU × workload for Llama-3-70B."
      ],
      code: `GPUS = {"A100": (2.0, 80, {"bf16": 312, "int8": 624}),
        "H100": (3.35, 80, {"bf16": 989, "int8": 1979, "fp8": 1979}),
        "B200": (8.0, 180, {"bf16": 2250, "int8": 4500, "fp8": 4500, "fp4": 9000})}
FMTS = {"BF16": (2, "bf16"), "W8A16": (1, "bf16"), "INT8 W8A8": (1, "int8"),
        "FP8 W8A8": (1, "fp8"), "W4A16": (4.25 / 8, "bf16"), "NVFP4": (4.5 / 8, "fp4")}

def choose(gpu, workload, quality):
    peaks = GPUS[gpu][2]
    if workload == "decode":
        if quality == "strict":
            return "FP8 W8A8" if "fp8" in peaks else "W8A16"
        return "NVFP4" if quality == "relaxed" and "fp4" in peaks else "W4A16"
    if workload in ("prefill", "throughput"):
        if quality == "relaxed" and "fp4" in peaks: return "NVFP4"
        return "FP8 W8A8" if "fp8" in peaks else "INT8 W8A8"
    return ("FP8 W8A8" if "fp8" in peaks else "INT8 W8A8") + " + FP8 KV"

def predict(gpu, fmt, params=70e9):
    bw, mem, peaks = GPUS[gpu]
    bpp, math = FMTS[fmt.replace(" + FP8 KV", "")]
    gb = params * bpp / 1e9
    n = 1
    while gb > 0.7 * mem * n: n *= 2
    return gb, n, n * bw * 1000 / gb, peaks[math] / peaks["bf16"]

print(f"{'GPU':5} {'workload':10} {'choice':22} {'GB':>6} {'GPUs':>4} {'tok/s':>6} {'prefill':>7}")
for gpu in GPUS:
    for wl in ("decode", "prefill", "kv"):
        f = choose(gpu, wl, "normal")
        gb, n, tps, pre = predict(gpu, f)
        print(f"{gpu:5} {wl:10} {f:22} {gb:6.1f} {n:4d} {tps:6.0f} {pre:6.1f}x")`,
      check: "A100 decode → W4A16 (37.2 GB, 1 GPU, ~54 tok/s); A100 prefill → INT8 W8A8 (2.0×); H100 prefill → FP8 W8A8 (70 GB on 2 GPUs, 2.0×); every 'kv' row ends with '+ FP8 KV'."
    },
    misc: [
      "Order of operations in practice: (1) FP8 KV cache is almost free quality-wise — turn it on when KV-bound. (2) FP8 W8A8 on Hopper/Blackwell is the default step down. (3) Go to 4-bit only when bytes still dominate or the model must fit fewer GPUs, and only after Q4 evals.",
      "Fitting on fewer GPUs is often the real win: 70B FP8 on 2× H100 instead of BF16 on 4× halves cost per token even if per-GPU speed were equal, and avoids some tensor-parallel communication (D-pillar).",
      "Mixed workloads: prefill and decode want different formats. With prefill/decode disaggregation you can even run different precisions per pool — but they must produce compatible KV caches.",
      "MoE models: experts are most of the bytes but each token touches few of them, so decode is extremely bandwidth-bound per active byte — 4-bit expert weights (e.g. MXFP4 in gpt-oss) with higher-precision attention is a common split.",
      "Interview framing: 'I'd profile to find the bottleneck, pick the format that cuts that cost on this GPU's tensor cores, keep the LM head and softmax in high precision, and gate the rollout on eval deltas with confidence intervals.'"
    ]
  };
})();
