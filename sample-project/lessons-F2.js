// Visual lessons — pillar F, part 2: F7 sampling, F8 metrics, F9 MoE, F10 reasoning, F11 formats, F14 correctness.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // ── small helpers (local to this file) ─────────────────
  const sum = a => a.reduce((x, y) => x + y, 0);
  const softmax = (z, T) => {
    if (!(T > 0)) { const m = z.indexOf(Math.max(...z)); return z.map((_, i) => (i === m ? 1 : 0)); }
    const fin = z.filter(v => isFinite(v));
    const m = fin.length ? Math.max(...fin) : 0;
    const e = z.map(v => (isFinite(v) ? Math.exp((v - m) / T) : 0));
    const s = sum(e) || 1;
    return e.map(v => v / s);
  };
  // temperature → top-k → top-p → min-p; returns probs after T, keep mask and renormalised final probs
  function sampler(z, T, k, topP, minP) {
    const p = softmax(z, T);
    const order = p.map((_, i) => i).sort((a, b) => p[b] - p[a]);
    const keep = p.map(() => false);
    let cum = 0;
    order.forEach((i, r) => {
      if (r === 0 || (r < k && cum < topP - 1e-12 && p[i] >= minP * p[order[0]] && p[i] > 0)) keep[i] = true;
      cum += p[i];
    });
    const ks = sum(p.filter((_, i) => keep[i])) || 1;
    return { p, keep, fin: p.map((v, i) => (keep[i] ? v / ks : 0)) };
  }
  const rnd = seed => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };
  const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const pct = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

  function hist(V, box, vals, o) {
    const W = 700, H = 230, Lm = 30, B = 40, T = 34;
    const lo = o.lo, hi = o.hi, n = o.bins || 30, bw = (hi - lo) / n;
    const cnt = new Array(n).fill(0);
    vals.forEach(v => { cnt[Math.min(n - 1, Math.max(0, Math.floor((v - lo) / bw)))]++; });
    const mx = Math.max(...cnt, 1);
    const sv = V.svg(box, W, H);
    const X = v => Lm + (W - Lm - 14) * (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo);
    cnt.forEach((c, i) => {
      const h = (H - B - T) * c / mx;
      const r = V.s(sv, "rect", { x: X(lo + i * bw) + 1, y: H - B - h, width: Math.max(1, (W - Lm - 14) / n - 2), height: h, rx: 2 });
      r.style.cssText = "fill:" + (o.c || C.blue) + ";fill-opacity:.7";
    });
    for (let i = 0; i <= 5; i++) { const v = lo + (hi - lo) * i / 5; V.text(sv, X(v), H - B + 14, V.f(v), { size: 10, opacity: 0.7 }); }
    if (o.unit) V.text(sv, W / 2, H - 10, o.unit, { size: 11, opacity: 0.8 });
    (o.marks || []).forEach((m, j) => {
      const x = X(m.v);
      const l = V.s(sv, "line", { x1: x, x2: x, y1: T - 8, y2: H - B, "stroke-dasharray": "4 3" });
      l.style.cssText = "stroke:" + m.c + ";stroke-width:2";
      V.text(sv, x, 10 + (j % 2) * 13, m.l, { size: 11, color: m.c, weight: 600 });
    });
    return sv;
  }

  function lines(V, box, series, o) {
    const W = 700, H = 250, Lm = 60, B = 42, T = 18, R = 90;
    const sv = V.svg(box, W, H);
    const X = x => Lm + (W - Lm - R) * x / o.xmax, Y = y => H - B - (H - B - T) * y / o.ymax;
    const ax = V.s(sv, "path", { d: "M" + Lm + "," + T + " V" + (H - B) + " H" + (W - R) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    for (let i = 0; i <= 5; i++) {
      V.text(sv, X(o.xmax * i / 5), H - B + 14, V.f(o.xmax * i / 5), { size: 10, opacity: 0.7 });
      V.text(sv, Lm - 6, Y(o.ymax * i / 5), V.f(o.ymax * i / 5), { size: 10, opacity: 0.7, anchor: "end" });
    }
    V.text(sv, (Lm + W - R) / 2, H - 10, o.xl, { size: 11, opacity: 0.8 });
    V.text(sv, Lm, 8, o.yl, { size: 11, opacity: 0.8, anchor: "start" });
    series.forEach(s => {
      if (!s.pts.length) return;
      const pl = V.s(sv, "polyline", { points: s.pts.map(p => X(p[0]) + "," + Y(p[1])).join(" ") });
      pl.style.cssText = "fill:none;stroke:" + s.c + ";stroke-width:3";
      const e = s.pts[s.pts.length - 1];
      V.text(sv, X(e[0]) + 6, Y(e[1]), s.l, { size: 11, color: s.c, weight: 600, anchor: "start" });
    });
    return sv;
  }

  // ════════════════════════════════════════════════════════
  // F7 — Sampling & structured output
  // ════════════════════════════════════════════════════════
  const PET = {
    w: [" dog", " cat", " fish", " bird", " rabbit", " horse", " snake", " hamster", " turtle", " dragon"],
    z: [5.0, 4.6, 3.2, 2.8, 2.5, 1.9, 1.4, 1.2, 0.8, 0.1]
  };
  const GV = ["{", "}", "\"name\"", "\"age\"", ":", ",", "\"Ann\"", "42", "true", "Hello", " the", "[", "]", "null", "⏎", "EOS"];
  const GSEQ = [
    [[0], 0, "Start of a JSON object: only <code>{</code> is legal. Every other logit is set to −∞."],
    [[2], 2, "Schema says the first key is <code>\"name\"</code>. The model wanted <code>Hello</code>; it is masked."],
    [[4], 4, "After a key comes <code>:</code> — one legal token."],
    [[6], 6, "Value must be a string → only string tokens survive."],
    [[5], 5, "<code>age</code> is still required, so <code>}</code> is illegal here; only <code>,</code>."],
    [[3], 3, "Next key: <code>\"age\"</code>."],
    [[4], 4, "<code>:</code> again."],
    [[7], 7, "Integer value: digits only. <code>true</code>, <code>null</code>, strings are masked."],
    [[1], 1, "All required keys done → close with <code>}</code>."],
    [[15], 15, "Grammar accepts → only EOS is legal. Output is guaranteed valid JSON."]
  ];

  L.F7 = {
    min: 40,
    goals: [
      "Turn logits into probabilities and predict what temperature does to them",
      "Apply top-k, top-p and min-p by hand on a small vocabulary",
      "Explain structured output as a per-step token mask and where it can bottleneck"
    ],
    frames: [
      {
        t: "Scores in, probabilities out",
        say: "The model gives one score (logit) per vocab entry. Softmax turns scores into probabilities. The sampler picks ONE token.",
        steps: 2,
        v: (box, s, V) => {
          V.tokens(box, ["My", " favourite", " pet", " is", " a"].map(t => ({ t, c: C.gray })).concat([{ t: " ?", c: C.green, on: true }]));
          if (s === 0) V.bars(box, PET.w.map((w, i) => ({ l: "\"" + w + "\"", v: PET.z[i], c: C.orange })), { digits: 1, unit: "logit" });
          else V.bars(box, PET.w.map((w, i) => ({ l: "\"" + w + "\"", v: 100 * softmax(PET.z, 1)[i], c: C.blue })), { unit: "%", digits: 1, max: 50 });
          V.callout(box, s === 0 ? "Top 10 of 128,256 logits (Llama-3 vocab). Raw scores: any real number, no units."
            : "<b>p<sub>i</sub> = e<sup>z<sub>i</sub></sup> / Σ e<sup>z<sub>j</sub></sup></b>. Only the gaps between logits matter: adding a constant to all changes nothing.");
        }
      },
      {
        t: "Temperature: divide the logits, then softmax",
        say: "T < 1 stretches the gaps (sharper). T > 1 shrinks them (flatter). T → 0 is greedy.",
        steps: 3,
        v: (box, s, V) => {
          const T = [0.5, 1, 2][s];
          const p = softmax(PET.z, T);
          V.kv(box, [["Temperature", "<b>T = " + T + "</b>"], ["dog − cat logit gap", "0.4 ÷ " + T + " = <b>" + V.f(0.4 / T, 2) + "</b>"],
            ["P(dog)", V.f(100 * p[0], 1) + " %"], ["P(dragon)", V.f(100 * p[9], 2) + " %"]]);
          V.bars(box, PET.w.map((w, i) => ({ l: "\"" + w + "\"", v: 100 * p[i], c: [C.teal, C.blue, C.pink][s] })), { unit: "%", digits: 1, max: 70 });
          V.callout(box, ["T = 0.5 doubles every gap → the top token dominates. Good for code and facts.",
            "T = 1: the model's own distribution.", "T = 2 halves every gap → long-tail tokens become plausible. Creative but riskier."][s]);
        }
      },
      {
        t: "Top-k, top-p, min-p trim the tail",
        say: "Filters delete unlikely tokens before sampling, then the survivors are renormalised to 100%.",
        steps: 4,
        v: (box, s, V) => {
          const cfg = [[10, 1, 0], [3, 1, 0], [10, 0.9, 0], [10, 1, 0.1]][s];
          const r = sampler(PET.z, 1, cfg[0], cfg[1], cfg[2]);
          let cum = 0;
          const order = r.p.map((_, i) => i).sort((a, b) => r.p[b] - r.p[a]);
          const cumAt = {};
          order.forEach(i => { cum += r.p[i]; cumAt[i] = cum; });
          V.bars(box, PET.w.map((w, i) => ({ l: "\"" + w + "\"", v: 100 * r.p[i], c: r.keep[i] ? C.green : C.gray,
            note: r.keep[i] ? (s === 2 ? "cum " + V.f(100 * cumAt[i], 1) + "%" : "kept") : "cut" })), { unit: "%", digits: 1, max: 50 });
          V.callout(box, [
            "No filter (T = 1). Ten candidates, the tail still carries ~" + V.f(100 * (1 - cumAt[3]), 0) + "% of the mass.",
            "<b>top-k = 3</b>: keep the 3 highest, whatever their probabilities.",
            "<b>top-p = 0.9</b>: keep the smallest set whose cumulative probability reaches 90% → " + r.keep.filter(x => x).length + " tokens. Adapts to how confident the model is.",
            "<b>min-p = 0.1</b>: keep tokens with p ≥ 0.1 × p<sub>max</sub> = " + V.f(10 * r.p[0], 1) + "% → " + r.keep.filter(x => x).length + " tokens."][s], s ? "ok" : "key");
        }
      },
      {
        t: "Greedy vs sampling, and the repetition penalty",
        say: "Greedy (argmax) is deterministic but can loop. A repetition penalty lowers the logits of tokens already used.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.html(box, "<b>Greedy</b> (T = 0, same as top-k = 1):");
            V.tokens(box, ["I", " like", " cats", ".", " I", " like", " cats", ".", " I", " like", " cats", "."].map((t, i) => ({ t, c: i > 3 ? C.red : C.blue })));
            V.html(box, "<b>Sampled</b> (T = 0.8, top-p = 0.95):");
            V.tokens(box, ["I", " like", " cats", ".", " They", " nap", " in", " sunny", " spots", "."].map(t => ({ t, c: C.green })));
            V.callout(box, "Greedy always takes the max, so once a loop starts it tends to repeat forever.", "warn");
          } else {
            const w = [" cats", " dogs", " birds", " fish"], z = [5.0, 4.2, 3.1, 2.7], pen = 1.3;
            const z2 = z.map((v, i) => (i === 0 ? v / pen : v));
            const p1 = softmax(z, 1), p2 = softmax(z2, 1);
            const rw = V.row(box), a = V.col(rw), b = V.col(rw);
            V.html(a, "Before: next token after \"…I like\"");
            V.bars(a, w.map((x, i) => ({ l: x, v: 100 * p1[i], c: C.blue })), { unit: "%", digits: 0, max: 70 });
            V.html(b, "After penalty 1.3 on \" cats\" (5.0 → " + V.f(z2[0], 2) + ")");
            V.bars(b, w.map((x, i) => ({ l: x, v: 100 * p2[i], c: i === 0 ? C.orange : C.green })), { unit: "%", digits: 0, max: 70 });
            V.callout(box, "CTRL-style penalty: positive logit ÷ penalty, negative logit × penalty, for every token already in the context. Frequency/presence penalties subtract instead.", "ok");
          }
        }
      },
      {
        t: "Structured output = mask illegal tokens each step",
        say: "A grammar (from a JSON schema) knows which tokens are legal next. Illegal logits become −∞ before softmax.",
        steps: 10,
        v: (box, s, V) => {
          const st = GSEQ[s];
          V.tokens(box, GSEQ.slice(0, s).map(g => ({ t: GV[g[1]], c: C.green })).concat([{ t: "▮", c: C.yellow, on: true }]));
          V.grid(box, 2, 8, (r, c) => {
            const i = r * 8 + c, ok = st[0].indexOf(i) >= 0;
            return { t: GV[i], c: ok ? C.green : C.red, o: ok ? 1 : 0.22, b: i === st[1] ? C.yellow : null };
          }, { cell: 52, caption: "toy vocabulary · green = legal (logit kept) · red = masked (−∞) · step " + (s + 1) + "/10" });
          V.callout(box, st[2], s === 9 ? "ok" : "key");
        }
      },
      {
        t: "The full sampler pipeline, in order",
        say: "Engines apply these stages to the logits of every sequence in the batch, every decode step.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Logits", s: "[batch, vocab]", c: C.orange },
            { l: "Penalties", s: "repetition / freq.", c: C.pink },
            { l: "÷ T", s: "temperature", c: C.teal },
            { l: "Filters", s: "top-k, top-p, min-p", c: C.blue },
            { l: "Grammar mask", s: "illegal → −∞", c: C.red },
            { l: "Softmax + draw", s: "1 token / seq", c: C.green }
          ], s);
          V.callout(box, [
            "128,256 floats per sequence. At batch 256 that's 32.8 M logits per step.",
            "Penalties use the token history of each sequence, so they need per-sequence state.",
            "T = 0 is special-cased as argmax (no divide by zero).",
            "Top-k/top-p need a partial sort of the vocab — done on GPU with fused kernels.",
            "Mask is a bitmask of vocab size, computed on CPU by a grammar engine (XGrammar, Outlines).",
            "One random draw per sequence (seeded per request for reproducibility). Result feeds the next decode step."][s], s === 5 ? "ok" : "key");
        }
      },
      {
        t: "Lab: shape the distribution yourself",
        say: "Move T, top-k, top-p and min-p. Green = survives, gray = cut. Watch how many tokens stay and how confident the pick is.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "T", l: "Temperature T (0 = greedy)", min: 0, max: 2, step: 0.05, v: 1 },
            { id: "k", l: "top-k (10 = off)", min: 1, max: 10, step: 1, v: 10 },
            { id: "p", l: "top-p", min: 0.05, max: 1, step: 0.05, v: 1 },
            { id: "m", l: "min-p", min: 0, max: 0.5, step: 0.01, v: 0 }
          ], (x, out) => {
            const r = sampler(PET.z, x.T, x.k, x.p, x.m);
            const n = r.keep.filter(v => v).length;
            const H = -sum(r.fin.filter(v => v > 0).map(v => v * Math.log2(v)));
            V.kv(out, [["Tokens that can be sampled", "<b>" + n + "</b> of 10"], ["P(\" dog\") after filters", V.f(100 * r.fin[0], 1) + " %"],
              ["Entropy (randomness)", V.f(H, 2) + " bits" + (H < 0.01 ? " — deterministic" : "")]]);
            V.bars(out, PET.w.map((w, i) => ({ l: "\"" + w + "\"", v: 100 * r.fin[i], c: r.keep[i] ? C.green : C.gray, note: r.keep[i] ? "" : "cut" })), { unit: "%", digits: 1, max: 100 });
            V.callout(out, x.T === 0 ? "T = 0 → greedy: always \" dog\". Same as top-k = 1." : n === 1 ? "Only one survivor → effectively greedy." : "Try T = 0.5 vs 1.5 with top-p = 0.9: the number of survivors changes because top-p adapts to the shape.");
          });
        }
      },
      {
        t: "What engineers watch: the CPU mask can stall the GPU",
        say: "Grammar masks are computed on the CPU. If that runs after the forward pass instead of during it, the GPU sits idle.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          for (let i = 0; i < 4; i++) {
            if (s === 0) {
              items.push({ lane: "GPU forward", x: i * 13, w: 8, l: "step " + (i + 1), c: C.purple });
              items.push({ lane: "CPU mask", x: i * 13 + 8, w: 5, l: "mask", c: C.red });
            } else {
              items.push({ lane: "GPU forward", x: i * 8.3, w: 8, l: "step " + (i + 1), c: C.purple });
              items.push({ lane: "CPU mask", x: i * 8.3 + 1, w: 5, l: "mask", c: C.green });
            }
          }
          V.gantt(box, ["GPU forward", "CPU mask"], items, { T: 52, unit: "ms", tick: 8 });
          V.callout(box, s === 0 ? "Serial: 8 ms forward + 5 ms mask = 13 ms per step → the GPU is idle 38% of the time. Gets worse at large batch (one mask per sequence)."
            : "Overlapped: compute the next mask while the GPU runs the forward; only the final apply waits. Step time ≈ 8.3 ms. XGrammar precomputes most token checks to make masks cheap.", s ? "ok" : "warn");
        }
      }
    ],
    quiz: [
      { q: "Logits [4, 2, 0] → after T = 0.5 the top token's probability is (in %)?", num: 98.2, tol: 0.01, unit: "%",
        why: "Divide by 0.5 → [8, 4, 0]. e⁸ = 2981, e⁴ = 54.6, e⁰ = 1 → 2981 / 3036.6 = 98.2%." },
      { q: "Probabilities sorted: 0.5, 0.3, 0.15, 0.05. How many tokens does top-p = 0.9 keep?", num: 3, tol: 0.001, unit: "tokens",
        why: "Cumulative 0.5, 0.8, 0.95. The smallest set reaching 0.9 has 3 tokens." },
      { q: "Is temperature 0 the same as top-k = 1?", opts: ["No, T = 0 is invalid", "Effectively yes: both pick the argmax", "No, top-k = 1 still samples randomly", "Only with a grammar mask"], a: 1,
        why: "Both are greedy. Engines special-case T = 0 to avoid dividing by zero." },
      { q: "How does structured (JSON-schema) output work inside the engine?", opts: ["Retry until the text parses", "Set illegal tokens' logits to −∞ each step using a grammar automaton", "Fine-tune the model on JSON", "Post-process the text with a regex"], a: 1,
        why: "A grammar engine (XGrammar, Outlines) tracks the parse state and builds a vocab mask each step, so every sampled token keeps the output valid." }
    ],
    build: {
      task: "Write a NumPy sampler with temperature, top-k, top-p, min-p, repetition penalty and an allowed-token mask, plus unit tests.",
      steps: [
        "Apply the repetition penalty to logits of tokens already seen (÷ if positive, × if negative).",
        "Apply the mask: logits of disallowed tokens → −inf.",
        "T = 0 → return argmax. Otherwise divide by T and softmax (subtract the max first).",
        "Keep tokens passing top-k, top-p (smallest set reaching p) and min-p; renormalise; draw.",
        "Assert each filter's behaviour on a 4-token example."
      ],
      code: `import numpy as np

def sample(logits, T=1.0, top_k=0, top_p=1.0, min_p=0.0, rep_pen=1.0, prev=(), allowed=None, rng=None):
    z = np.asarray(logits, dtype=np.float64).copy()
    for t in set(prev):                                   # repetition penalty (CTRL style)
        z[t] = z[t] / rep_pen if z[t] > 0 else z[t] * rep_pen
    if allowed is not None:                               # structured output: grammar mask
        mask = np.full_like(z, -np.inf)
        mask[list(allowed)] = 0
        z = z + mask
    if T == 0:
        return int(np.argmax(z))                          # greedy
    p = np.exp((z - z.max()) / T)
    p /= p.sum()
    order = np.argsort(-p)
    k = top_k if top_k > 0 else len(p)
    n_p = int(np.searchsorted(np.cumsum(p[order]), top_p) + 1)   # smallest set with mass >= top_p
    keep = np.zeros(len(p), dtype=bool)
    keep[order[:min(k, n_p)]] = True
    keep &= p >= min_p * p.max()
    p = np.where(keep, p, 0)
    p /= p.sum()
    rng = rng or np.random.default_rng()
    return int(rng.choice(len(p), p=p))

logits = [2.0, 1.0, 0.0, -1.0]                # softmax: .644 .237 .087 .032
rng = np.random.default_rng(0)
assert sample(logits, T=0) == 0
assert all(sample(logits, top_k=1, rng=rng) == 0 for _ in range(100))
assert set(sample(logits, top_k=2, rng=rng) for _ in range(500)) == {0, 1}
assert set(sample(logits, top_p=0.85, rng=rng) for _ in range(500)) == {0, 1}
assert set(sample(logits, min_p=0.3, rng=rng) for _ in range(500)) == {0, 1}
assert sample(logits, T=0, allowed=[2, 3]) == 2
assert sample(logits, T=0, rep_pen=3.0, prev=[0]) == 1   # 2/3 < 1.0
draws = np.array([sample(logits, T=0.5, rng=rng) for _ in range(20000)])
print("P(top) at T=0.5:", (draws == 0).mean(), "(expected 0.865)")
print("all sampler tests passed")`,
      check: "Prints P(top) ≈ 0.865 and 'all sampler tests passed'. Then add a test of your own for top-k + top-p together."
    },
    misc: [
      "Order matters. vLLM and most engines apply penalties, then temperature, then top-k/top-p/min-p, then sample. Swapping temperature and top-p changes which tokens survive: top-p after T sees the sharpened or flattened distribution. When results differ across engines, check the order and the defaults first.",
      "Min-p scales with confidence. When the model is sure (p_max = 0.9), min-p 0.1 cuts everything below 9%. When it is unsure (p_max = 0.2), it keeps everything above 2%. That is why min-p works well at high temperature, where top-p lets the long tail back in.",
      "Structured output cost: the grammar engine walks a pushdown automaton over the token trie. Most tokens are context-independent and their legality can be precomputed (XGrammar's trick), so per-step work is small. Batch 256 still means 256 masks per step, so engines overlap mask building with the GPU forward (frame 8). Constrained decoding can also hurt quality if the tokenizer splits a required string awkwardly; schemas with free-text fields mitigate it.",
      "Reproducibility: seeded sampling is only reproducible if the logits are bit-identical, and batching can change them (topic F14). Speculative decoding (topic S-series) must use rejection sampling so it keeps the exact same output distribution as the sampler above."
    ]
  };

  // ════════════════════════════════════════════════════════
  // F8 — Latency & throughput metrics
  // ════════════════════════════════════════════════════════
  const tpotAt = b => 6 + 0.15 * b; // illustrative Llama-3-8B on H100: ~5 ms weight read + per-sequence cost (ms)

  L.F8 = {
    min: 40,
    goals: [
      "Define TTFT, TPOT/ITL, E2E, throughput and goodput, and draw them on a timeline",
      "Compute E2E = TTFT + TPOT × (n − 1) in your head",
      "Explain why batch size trades per-user speed for total throughput, and why p99 beats the mean"
    ],
    frames: [
      {
        t: "Anatomy of one streamed request",
        say: "A user sends a prompt. They wait (queue + prefill), see the first token, then tokens stream at a steady pace.",
        steps: 3,
        v: (box, s, V) => {
          const items = [{ lane: "request", x: 0, w: 80, l: "queue", c: C.gray }, { lane: "request", x: 80, w: 220, l: "prefill", c: C.purple }];
          if (s >= 1) for (let i = 1; i <= 11; i++) items.push({ lane: "request", x: 300 + 25 * (i - 1) + 2, w: 21, c: C.green });
          const marks = [{ x: 300, l: "TTFT 300 ms", c: C.orange }];
          if (s >= 2) marks.push({ x: 575, l: "E2E 575 ms", c: C.red });
          V.gantt(box, ["request"], items, { T: 600, unit: "ms", tick: 100, marks });
          V.callout(box, [
            "<b>TTFT</b> (time to first token) = queue wait + prefill + first sample. This is what the user feels as \"is it working?\".",
            "<b>TPOT</b> (time per output token, also called <b>ITL</b> inter-token latency) = gap between streamed tokens. Here 25 ms. This is how fast the text appears.",
            "<b>E2E</b> = whole request. 12 tokens: 300 + 25 × 11 = 575 ms."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: E2E = TTFT + TPOT × (n − 1)",
        say: "The first token is covered by TTFT. Each of the remaining n − 1 tokens costs one TPOT.",
        steps: 3,
        v: (box, s, V) => {
          V.kv(box, [["TTFT", "300 ms"], ["TPOT", "25 ms"], ["output tokens n", "400"],
            ["decode part", s >= 1 ? "25 ms × 399 = <b>9.975 s</b>" : "?"],
            ["E2E", s >= 2 ? "0.3 + 9.975 = <b>10.275 s</b>" : "?"]]);
          if (s >= 1) V.bars(box, [{ l: "TTFT", v: 0.3, c: C.purple }, { l: "decode (399 × TPOT)", v: 9.975, c: C.green }], { unit: "s", digits: 2 });
          if (s >= 2) V.callout(box, "Decode is 97% of this request. For long answers, cutting TPOT matters far more than TTFT.", "ok");
        }
      },
      {
        t: "Many users on one GPU",
        say: "The server batches requests: each user gets their own TTFT and TPOT, while the GPU produces tokens for all of them.",
        steps: 2,
        v: (box, s, V) => {
          const R = [["A", 0, 0, 200], ["B", 0.5, 0, 150], ["C", 1.0, 0, 250], ["D", 1.5, 0.5, 100]];
          const items = [];
          let end = 0, toks = 0;
          R.forEach(r => {
            const p0 = r[1] + r[2], d0 = p0 + 0.2, e = d0 + 0.03 * (r[3] - 1);
            if (r[2]) items.push({ lane: "req " + r[0], x: r[1], w: r[2], l: "queue", c: C.gray });
            items.push({ lane: "req " + r[0], x: p0, w: 0.2, c: C.purple });
            items.push({ lane: "req " + r[0], x: d0, w: e - d0, l: r[3] + " tokens @ 30 ms", c: C.green });
            end = Math.max(end, e); toks += r[3];
          });
          V.gantt(box, R.map(r => "req " + r[0]), items, { T: 9, unit: "s", tick: 1 });
          if (s >= 1) V.kv(box, [["tokens produced", V.f(toks)], ["wall time", V.f(end, 2) + " s"],
            ["<b>throughput</b> (all users)", "<b>" + V.f(toks / end, 1) + " tok/s</b>"], ["<b>per-user speed</b> while streaming", "<b>" + V.f(1000 / 30, 1) + " tok/s</b> (1 / TPOT)"]]);
          V.callout(box, s === 0 ? "Purple = prefill, green = streaming. D waited 0.5 s in the queue: that adds directly to its TTFT."
            : "Two different numbers: throughput is the operator's metric (cost), per-user speed is the user's metric (experience).", s ? "ok" : "key");
        }
      },
      {
        t: "Bigger batch: more total tokens/s, slower for each user",
        say: "Decode reads all weights once per step whatever the batch, so batching is nearly free at first — until per-sequence work adds up.",
        v: (box, s, V) => {
          const B = [1, 8, 32, 64, 128, 256];
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Throughput</b> (tok/s, all users)");
          V.bars(a, B.map(x => ({ l: "batch " + x, v: 1000 * x / tpotAt(x), c: C.blue })), { digits: 0 });
          V.html(b, "<b>Per-user speed</b> (tok/s = 1000 / TPOT)");
          V.bars(b, B.map(x => ({ l: "batch " + x, v: 1000 / tpotAt(x), c: C.orange, note: V.f(tpotAt(x), 1) + " ms" })), { digits: 0 });
          V.callout(box, "Illustrative Llama-3-8B on H100: TPOT ≈ 6 ms + 0.15 ms × batch. Batch 1 → 256: throughput ×35, but each user slows 7×.");
        }
      },
      {
        t: "Lab: what does the user actually feel?",
        say: "Set TTFT, TPOT and answer length. The timeline and numbers update. People read ~4–5 words/s.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "ttft", l: "TTFT", min: 50, max: 3000, step: 10, v: 300, unit: "ms" },
            { id: "tpot", l: "TPOT", min: 5, max: 200, step: 1, v: 25, unit: "ms" },
            { id: "n", l: "Output tokens n", min: 1, max: 4000, step: 1, v: 400 }
          ], (x, out) => {
            const dec = x.tpot * (x.n - 1), e2e = x.ttft + dec;
            const tps = 1000 / x.tpot, wps = tps * 0.75;
            const items = [{ lane: "request", x: 0, w: x.ttft, l: "TTFT", c: C.purple }];
            if (dec > 0) items.push({ lane: "request", x: x.ttft, w: dec, l: "decode " + (x.n - 1) + " × TPOT", c: C.green });
            V.gantt(out, ["request"], items, { T: e2e, unit: "ms" });
            V.kv(out, [["E2E", "<b>" + V.f(e2e / 1000, 2) + " s</b>"], ["streaming speed", V.f(tps, 1) + " tok/s ≈ " + V.f(wps, 1) + " words/s"],
              ["average incl. TTFT", V.f(1000 * x.n / e2e, 1) + " tok/s"], ["decode share of E2E", V.f(100 * dec / e2e, 1) + " %"]]);
            V.callout(out, wps < 4.5 ? "Streaming slower than reading speed — users notice the text crawling." : "Streaming faster than reading — users feel TTFT more than TPOT.", wps < 4.5 ? "warn" : "ok");
          });
        }
      },
      {
        t: "Averages lie: look at p50, p95, p99",
        say: "TTFT of 400 requests. Most are fast, a few waited in a queue. The mean hides the tail that angry users live in.",
        steps: 2,
        v: (box, s, V) => {
          const r = rnd(7), vals = [];
          for (let i = 0; i < 400; i++) vals.push(0.25 * Math.exp(0.3 * gauss(r)) + (r() < 0.06 ? 0.5 + 1.5 * r() : 0));
          const mean = sum(vals) / vals.length, p50 = pct(vals, 0.5), p95 = pct(vals, 0.95), p99 = pct(vals, 0.99);
          const marks = [{ v: p50, l: "p50", c: C.green }, { v: mean, l: "mean", c: C.gray }];
          if (s >= 1) marks.push({ v: p95, l: "p95", c: C.orange }, { v: p99, l: "p99", c: C.red });
          hist(V, box, vals, { lo: 0, hi: 2.5, bins: 40, unit: "TTFT (s)", marks });
          V.kv(box, [["p50 / mean", V.f(p50, 2) + " s / " + V.f(mean, 2) + " s"], ["p95 / p99", s ? V.f(p95, 2) + " s / <b>" + V.f(p99, 2) + " s</b>" : "?"]]);
          if (s >= 1) V.callout(box, "p99 is ~" + V.f(p99 / p50, 0) + "× the median. SLOs are written on p95/p99 (e.g. \"p99 TTFT < 2 s\"), never on the mean.", "warn");
        }
      },
      {
        t: "Lab: goodput — throughput that meets the SLO",
        say: "Raise the batch until TPOT breaks the SLO. Past that point extra throughput is worthless: goodput falls to zero.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "b", l: "Batch size (concurrent sequences)", min: 1, max: 256, step: 1, v: 64 },
            { id: "slo", l: "SLO: TPOT must be ≤", min: 10, max: 60, step: 1, v: 30, unit: "ms" }
          ], (x, out) => {
            const t = tpotAt(x.b), thr = 1000 * x.b / t, ok = t <= x.slo;
            const bmax = Math.floor((x.slo - 6) / 0.15);
            V.kv(out, [["TPOT at this batch", V.f(t, 1) + " ms " + (ok ? "✓" : "✗ violates SLO")], ["throughput", V.f(thr, 0) + " tok/s"],
              ["<b>goodput</b>", "<b>" + V.f(ok ? thr : 0, 0) + " tok/s</b>"], ["largest batch inside SLO", V.f(bmax) + " → " + V.f(1000 * bmax / tpotAt(bmax), 0) + " tok/s"]]);
            V.bars(out, [{ l: "throughput", v: thr, c: C.blue }, { l: "goodput", v: ok ? thr : 0, c: ok ? C.green : C.red, note: ok ? "" : "SLO missed" },
              { l: "best goodput", v: 1000 * bmax / tpotAt(bmax), c: C.teal }], { digits: 0, max: 6000 });
            V.callout(out, "Benchmarks must report TTFT and TPOT percentiles <i>and</i> goodput at a stated SLO. (Simplified: real goodput counts requests that met every SLO.)");
          });
        }
      }
    ],
    quiz: [
      { q: "TTFT 300 ms, TPOT 25 ms, 400 output tokens. E2E in seconds?", num: 10.275, tol: 0.01, unit: "s",
        why: "0.3 + 0.025 × 399 = 10.275 s." },
      { q: "TPOT is 20 ms. How many tokens per second does one user see while streaming?", num: 50, tol: 0.01, unit: "tok/s",
        why: "1 / 0.020 s = 50 tok/s per user, regardless of how many users share the GPU." },
      { q: "Why is maximum throughput a misleading target?", opts: ["Throughput can't be measured", "Huge batches raise throughput while breaking latency SLOs", "Throughput ignores prefill", "It is always equal to goodput"], a: 1,
        why: "Goodput counts only work that met the SLO. Max-throughput batches often violate TPOT/TTFT targets." },
      { q: "Which statistic should a TTFT SLO be written on?", opts: ["Mean", "Minimum", "p95 / p99", "Median only"], a: 2,
        why: "Users experience the tail. Queueing creates long tails that the mean and median hide." }
    ],
    build: {
      task: "Simulate streamed requests with timestamps and compute a proper benchmark report: TTFT/TPOT/E2E percentiles, throughput and goodput.",
      steps: [
        "Generate requests with Poisson arrivals, a queue delay (with rare long waits), prefill time and a list of token timestamps.",
        "TTFT = first token time − arrival. TPOT = (last − first) / (n − 1). E2E = last − arrival.",
        "Print p50/p95/p99 and mean for each; throughput = all tokens / wall time.",
        "Goodput = requests meeting both SLOs / wall time. Assert E2E = TTFT + TPOT × (n − 1)."
      ],
      code: `import numpy as np
rng = np.random.default_rng(1)

def simulate(n_req=300, tpot_ms=25.0):
    reqs, t = [], 0.0
    for _ in range(n_req):
        t += rng.exponential(0.5)                              # ~2 requests/s
        queue = rng.exponential(0.05) + (2.0 * rng.random() if rng.random() < 0.05 else 0)
        prefill = 0.1 + 0.3 * rng.random()
        n_out = int(rng.integers(50, 600))
        gaps = np.clip(rng.normal(tpot_ms, 4, n_out - 1), 5, None) / 1000
        stamps = t + queue + prefill + np.concatenate([[0], np.cumsum(gaps)])
        reqs.append((t, stamps))
    return reqs

def report(reqs, slo_ttft=1.0, slo_tpot=0.030):
    arr = np.array([a for a, _ in reqs])
    n = np.array([len(s) for _, s in reqs])
    ttft = np.array([s[0] for _, s in reqs]) - arr
    tpot = np.array([(s[-1] - s[0]) / max(1, len(s) - 1) for _, s in reqs])
    e2e = np.array([s[-1] for _, s in reqs]) - arr
    assert np.allclose(e2e, ttft + tpot * (n - 1))
    span = max(s[-1] for _, s in reqs) - arr.min()
    for name, x in (("TTFT s", ttft), ("TPOT ms", 1000 * tpot), ("E2E s", e2e)):
        p50, p95, p99 = np.percentile(x, [50, 95, 99])
        print(f"{name:8} p50 {p50:7.3f} p95 {p95:7.3f} p99 {p99:7.3f} mean {x.mean():7.3f}")
    good = int(np.sum((ttft <= slo_ttft) & (tpot <= slo_tpot)))
    print(f"throughput {n.sum() / span:.0f} tok/s | goodput {good / span:.2f} req/s ({good}/{len(reqs)} met SLO)")

report(simulate())`,
      check: "TTFT p99 is several times p50 (the rare queue waits), the assert passes, and goodput < arrival rate because some requests miss the SLO."
    },
    misc: [
      "Where to start the clock matters. Client-side TTFT includes network and tokenization; server-side TTFT may exclude queueing. Always state which. vLLM's benchmark reports TTFT, TPOT (mean over a request's decode), ITL (every individual gap) and E2E, each with percentiles.",
      "TPOT vs ITL: TPOT is usually a per-request average, ITL is every gap. ITL exposes stalls: when a long prefill joins the batch, everyone's next token is delayed. Chunked prefill (topic S-series) exists to smooth those ITL spikes.",
      "Throughput vs latency is the central trade-off. Decode is memory-bound (topic H-series roofline): one step reads ~16 GB of weights for Llama-3-8B whether it serves 1 or 64 users, so batching is almost free at first. Past the point where per-sequence KV reads and compute dominate, TPOT rises roughly linearly with batch.",
      "Little's law ties it together: concurrent requests = arrival rate × E2E. At 2 req/s and 10 s E2E you hold 20 requests in flight, which sets the batch size and the KV memory you need (topic M1)."
    ]
  };

  // ════════════════════════════════════════════════════════
  // F9 — Mixture of Experts
  // ════════════════════════════════════════════════════════
  const touched = (E, k, B) => E * (1 - Math.pow(1 - Math.min(k, E) / E, B));
  const routerLogit = (r, c) => 2 * Math.sin(r * 2.1 + c * 1.3) + Math.cos(r * c * 0.7);

  L.F9 = {
    min: 45,
    goals: [
      "Draw how a router sends each token to its top-k experts and mixes the results",
      "Compute total vs active parameters, weight memory and FLOPs per token for a real MoE",
      "Explain why MoE is cheap to compute but hard to serve (memory, small batches, hot experts, all-to-all)"
    ],
    frames: [
      {
        t: "One FFN becomes many experts",
        say: "Attention stays the same. The FFN is replaced by E smaller FFNs (experts) plus a tiny router that picks k of them per token.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 280);
          if (s === 0) {
            V.rbox(sv, 40, 110, 110, 50, "token h", { c: C.gray });
            V.arrow(sv, 152, 135, 268, 135, { c: C.purple });
            V.rbox(sv, 270, 90, 220, 90, "dense FFN", { c: C.purple, on: true, sub: "all 3 × 4096 × 14336 weights" });
            V.arrow(sv, 492, 135, 600, 135, { c: C.purple });
            V.rbox(sv, 602, 110, 90, 50, "out", { c: C.gray });
            V.text(sv, 360, 225, "Dense (Llama-3-8B): every token uses every FFN weight.", { size: 12 });
            return;
          }
          const pick = { 2: 0.7, 5: 0.3 };
          V.rbox(sv, 10, 115, 80, 44, "token h", { c: C.gray });
          V.rbox(sv, 120, 112, 90, 50, "router", { c: C.orange, on: true, sub: "h·W_r → 8 scores" });
          V.arrow(sv, 92, 137, 118, 137, { c: C.gray });
          for (let e = 0; e < 8; e++) {
            const y = 8 + e * 33, on = s >= 2 && pick[e] != null;
            V.rbox(sv, 300, y, 150, 28, "expert " + e, { c: C.blue, on, dim: s >= 2 && !on, fs: 12 });
            V.arrow(sv, 212, 137, 298, y + 14, { c: on ? C.green : C.gray, dash: !on });
            if (on) {
              V.arrow(sv, 452, y + 14, 568, 137, { c: C.green, label: "× " + pick[e] });
            }
          }
          V.rbox(sv, 570, 112, 140, 50, "Σ weighted", { c: C.green, on: s >= 2, sub: "0.7·E2 + 0.3·E5" });
          V.text(sv, 360, 274, s === 1 ? "Router: one small linear layer → a score per expert." : "Top-2: only experts 2 and 5 run for this token; their outputs are mixed by gate weights.", { size: 12 });
        }
      },
      {
        t: "The router picks top-k experts for every token",
        say: "Each row is a token, each column an expert. Mixtral-style: 8 experts, top-2. Different tokens use different experts.",
        steps: 6,
        v: (box, s, V) => {
          const toks = ["The", " cat", " sat", " on", " the", " mat"];
          const pickRow = r => {
            const z = Array.from({ length: 8 }, (_, c) => routerLogit(r, c));
            const top = z.map((_, i) => i).sort((a, b) => z[b] - z[a]).slice(0, 2);
            const g = softmax(top.map(i => z[i]), 1);
            const w = {}; top.forEach((i, j) => { w[i] = g[j]; });
            return w;
          };
          const rows = toks.map((_, r) => pickRow(r));
          V.grid(box, 6, 8, (r, c) => {
            if (r > s) return { o: 0.3 };
            const w = rows[r][c];
            return w != null ? { t: V.f(100 * w, 0) + "%", c: r === s ? C.green : "rgba(39,174,96,.6)", b: r === s ? C.yellow : null } : { c: "var(--panel2)" };
          }, { rowLabels: toks.map(t => "\"" + t + "\""), colLabels: ["E0", "E1", "E2", "E3", "E4", "E5", "E6", "E7"], cell: 40, caption: "cell = gate weight (softmax over the chosen 2)" });
          const load = new Array(8).fill(0);
          rows.slice(0, s + 1).forEach(w => Object.keys(w).forEach(i => { load[i]++; }));
          V.bars(box, load.map((v, i) => ({ l: "E" + i, v, c: v ? C.blue : C.gray })), { digits: 0, unit: "tokens", max: 6 });
        }
      },
      {
        t: "Total vs active parameters",
        say: "Total = what must sit in memory. Active = what one token actually multiplies. The 'A' in names like 30B-A3B is the active count.",
        steps: 2,
        v: (box, s, V) => {
          const M = [["Mixtral 8x7B", 46.7, 12.9, "8 experts, top-2"], ["Qwen3-30B-A3B", 30.5, 3.3, "128 experts, top-8"],
            ["DeepSeek-V3", 671, 37, "256 routed + 1 shared, top-8"], ["Llama-3-70B (dense)", 70.6, 70.6, "every weight active"]];
          const items = [];
          M.forEach(m => {
            items.push({ l: m[0] + " total", v: m[1], c: C.blue, note: m[3] });
            if (s >= 1) items.push({ l: m[0] + " active", v: m[2], c: C.green, note: V.f(100 * m[2] / m[1], 0) + "% of total" });
          });
          V.bars(box, items, { unit: "B params", digits: 1 });
          V.callout(box, s === 0 ? "Memory follows <b>total</b>: DeepSeek-V3 needs 671 GB in FP8 just for weights."
            : "Compute follows <b>active</b>: FLOPs/token ≈ 2 × active. DeepSeek-V3 computes like a 37B model but must be stored like a 671B one.", s ? "ok" : "warn");
        }
      },
      {
        t: "Worked example: Mixtral 8x7B on H100",
        say: "Count the parameters from the config, then size memory by total and compute by active.",
        steps: 3,
        v: (box, s, V) => {
          V.kv(box, [
            ["one expert, one layer", "3 × 4096 × 14336 = <b>176 M</b> (gate, up, down)"],
            ["all experts", s >= 1 ? "176 M × 8 experts × 32 layers = <b>45.1 B</b>" : "?"],
            ["attention + embeddings", s >= 1 ? "≈ 1.6 B (shared by all tokens)" : "?"],
            ["total / active (top-2)", s >= 1 ? "<b>46.7 B</b> / 2 × 5.64 + 1.6 = <b>12.9 B</b>" : "?"],
            ["FLOPs per token", s >= 2 ? "2 × 12.9 B ≈ <b>26 GFLOP</b> (a dense 47B would be 93)" : "?"]
          ]);
          if (s >= 2) {
            V.mem(box, [{ l: "Mixtral BF16 weights", v: 93.4, c: C.blue }], 80, { title: "One H100 80 GB, BF16 (2 B/param)" });
            V.mem(box, [{ l: "Mixtral FP8 weights", v: 46.7, c: C.green }], 80, { title: "One H100 80 GB, FP8 (1 B/param)" });
          }
        }
      },
      {
        t: "Small decode batches still read most experts",
        say: "Every token picks its own k experts. With several tokens per step, the union covers most experts, so weight reads approach the total.",
        v: (box, s, V) => {
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Mixtral</b> (8 experts, top-2): % of expert weights read per step");
          V.bars(a, [1, 2, 4, 8, 16].map(B => ({ l: "batch " + B, v: 100 * touched(8, 2, B) / 8, c: C.orange })), { unit: "%", digits: 0, max: 100 });
          V.html(b, "<b>DeepSeek-V3</b> (256 routed, top-8)");
          V.bars(b, [1, 8, 32, 64, 128].map(B => ({ l: "batch " + B, v: 100 * touched(256, 8, B) / 256, c: C.purple })), { unit: "%", digits: 0, max: 100 });
          V.callout(box, "Expected experts touched ≈ E × (1 − (1 − k/E)<sup>B</sup>) for uniform routing. At batch 8, Mixtral already reads 90% of its expert weights per step — decode bytes look like a dense 47B model, not a 13B one.");
        }
      },
      {
        t: "Lab: design an MoE and size it",
        say: "Defaults are Mixtral 8x7B. Try DeepSeek-V3: 256 experts, top-8, 2.55 B per expert, 18 B shared. Or Qwen3-30B-A3B: 128, top-8, 0.23 B, 1.5 B.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "E", l: "Experts per layer E", min: 2, max: 256, step: 2, v: 8 },
            { id: "k", l: "Top-k (experts per token)", min: 1, max: 16, step: 1, v: 2 },
            { id: "xs", l: "Params per expert (all layers)", min: 0.05, max: 8, step: 0.05, v: 5.65, unit: "B" },
            { id: "sh", l: "Shared params (attention, embeddings)", min: 0.5, max: 40, step: 0.5, v: 1.5, unit: "B" },
            { id: "B", l: "Decode batch (tokens per step)", min: 1, max: 256, step: 1, v: 1 },
            { id: "by", l: "Weight dtype", v: 2, opts: [[2, "BF16 (2 B)"], [1, "FP8 (1 B)"], [0.5, "INT4 (0.5 B)"]] }
          ], (x, out) => {
            const k = Math.min(x.k, x.E);
            const total = x.sh + x.E * x.xs, active = x.sh + k * x.xs;
            const tch = touched(x.E, k, x.B), readB = x.sh + tch * x.xs;
            const memGB = total * x.by, readGB = readB * x.by;
            const gpus = Math.max(1, Math.ceil(memGB / 72));
            const step = readGB / (3.35 * gpus);
            V.kv(out, [["total / active params", "<b>" + V.f(total, 1) + " B</b> / <b>" + V.f(active, 1) + " B</b> (" + V.f(100 * active / total, 1) + "%)" + (x.k > x.E ? " · k capped at E" : "")],
              ["weight memory", V.f(memGB, 1) + " GB → at least <b>" + gpus + "× H100</b> (72 GB usable each)"],
              ["FLOPs per token", V.f(2 * active, 1) + " GFLOP"],
              ["experts touched per step", V.f(tch, 1) + " of " + x.E + " → reads " + V.f(readGB, 1) + " GB/step"],
              ["decode step floor (HBM 3.35 TB/s × " + gpus + ")", V.f(1000 * step, 2) + " ms → " + V.f(x.B / step, 0) + " tok/s total"]]);
            V.bars(out, [{ l: "total params", v: total, c: C.blue }, { l: "read per decode step", v: readB, c: C.orange }, { l: "active per token", v: active, c: C.green }], { unit: "B", digits: 1 });
            V.mem(out, [{ l: "weights", v: memGB, c: C.blue }], gpus * 72, { title: gpus + " GPU(s) × 72 GB usable" });
          });
        }
      },
      {
        t: "What engineers watch: hot experts and all-to-all",
        say: "Routing is uneven, and big MoEs spread experts over GPUs. Both create waiting.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            const load = [310, 95, 120, 60, 240, 80, 55, 40];
            const mean = sum(load) / 8;
            V.bars(box, load.map((v, i) => ({ l: "expert " + i, v, c: v > 1.5 * mean ? C.red : C.blue, note: v > 1.5 * mean ? "hot" : "" })), { unit: "tokens", digits: 0 });
            V.callout(box, "1,000 token-slots in a batch: mean " + V.f(mean, 0) + " per expert, hottest " + V.f(310 / mean, 1) + "×. The slowest expert sets the layer time. Fixes: load-balancing loss in training, capacity limits, replicating hot experts.", "warn");
          } else {
            const sv = V.svg(box, 720, 230);
            for (let g = 0; g < 4; g++) V.rbox(sv, 30 + g * 175, 20, 140, 54, "GPU " + g, { c: C.blue, sub: "experts " + (g * 2) + "," + (g * 2 + 1) });
            for (let g = 0; g < 4; g++) V.rbox(sv, 30 + g * 175, 156, 140, 54, "GPU " + g, { c: C.green, sub: "tokens back" });
            for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) V.arrow(sv, 100 + a * 175, 76, 100 + b * 175 + (a - b) * 6, 154, { c: C.orange, dash: true });
            V.text(sv, 360, 115, "all-to-all: dispatch tokens to expert owners, then combine", { size: 12, color: C.orange, weight: 600 });
            V.callout(box, "Expert parallelism: each GPU holds some experts. Every MoE layer does two all-to-all exchanges (dispatch + combine), so interconnect bandwidth and latency matter (topic H-series).");
          }
        }
      }
    ],
    quiz: [
      { q: "DeepSeek-V3 has 671 B total and 37 B active parameters. Weight memory in FP8 (GB)?", num: 671, tol: 0.02, unit: "GB",
        why: "Memory follows total: 671 B × 1 byte = 671 GB. More than 8 × 80 GB = 640 GB, so it needs more than one 8-GPU H100 node (or FP4/H200)." },
      { q: "Same model: FLOPs per generated token (GFLOP)?", num: 74, tol: 0.03, unit: "GFLOP",
        why: "FLOPs ≈ 2 × active = 2 × 37 B = 74 GFLOP." },
      { q: "A team sizes GPUs for Qwen3-30B-A3B as if it were a 3B model. What goes wrong?", opts: ["Nothing — active params decide memory", "Weights need ~61 GB in BF16, not ~6 GB: it won't fit", "It runs 10× slower than a 3B model", "The router can't run"], a: 1,
        why: "All 30.5 B parameters must be resident: ≈ 61 GB in BF16. Only compute scales with the 3B active." },
      { q: "Mixtral (8 experts, top-2), decode batch 8, uniform routing. Expected experts touched per layer?", num: 7.2, tol: 0.02, unit: "experts",
        why: "8 × (1 − 0.75⁸) = 8 × (1 − 0.100) = 7.2. Nearly every expert's weights are read every step." }
    ],
    build: {
      task: "Implement a toy top-k MoE layer in NumPy, measure expert load imbalance, and check the 'experts touched' formula by simulation.",
      steps: [
        "Router = one [D, E] matrix. For each token: logits → top-k indices → softmax over those k → gate weights.",
        "Group tokens by expert (like a real kernel), run each expert once on its group, scatter-add weighted outputs.",
        "Print tokens per expert and hottest/mean ratio.",
        "For batch 1…64, compare simulated unique experts per step with E × (1 − (1 − k/E)^B)."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
E, K, D = 8, 2, 64                                      # experts, top-k, hidden size
Wr = rng.standard_normal((D, E)) / np.sqrt(D)           # router
Wx = rng.standard_normal((E, D, D)) / np.sqrt(D)        # toy expert = one matrix

def moe(x):
    logits = x @ Wr                                     # [B, E]
    top = np.argsort(-logits, axis=1)[:, :K]            # top-k experts per token
    g = np.take_along_axis(logits, top, 1)
    g = np.exp(g - g.max(1, keepdims=True))
    g /= g.sum(1, keepdims=True)                        # gate weights over chosen k
    y = np.zeros_like(x)
    for e in range(E):                                  # group tokens by expert
        rows, slot = np.nonzero(top == e)
        if len(rows):
            y[rows] += g[rows, slot, None] * (x[rows] @ Wx[e])
    return y, top

y, top = moe(rng.standard_normal((512, D)))
load = np.bincount(top.ravel(), minlength=E)
print("tokens per expert:", load, "hottest/mean =", round(load.max() / load.mean(), 2))
for b in (1, 2, 4, 8, 16, 64):
    sim = np.mean([len(np.unique(moe(rng.standard_normal((b, D)))[1])) for _ in range(300)])
    print(f"batch {b:3}: touched sim {sim:5.2f} | uniform formula {E * (1 - (1 - K / E) ** b):5.2f}")
print("params: total", E * D * D, "active per token", K * D * D)`,
      check: "Load is uneven (hottest/mean > 1). Simulated 'touched' is close to the formula and approaches 8 by batch 16 (slightly below it when the router is skewed)."
    },
    misc: [
      "Shared experts: DeepSeek-V3 and Qwen-style models add one or more always-on experts per layer, so common knowledge isn't duplicated across routed experts. They count as active for every token. DeepSeek-V3 also routes each token to at most 4 nodes to bound all-to-all traffic.",
      "Arithmetic intensity per expert: with batch B and top-k of E, each expert sees about B × k / E tokens. DeepSeek-V3 at batch 256 gives 256 × 8 / 256 = 8 tokens per expert, so expert GEMMs stay memory-bound until the batch is very large. That's why MoE serving prefers huge batches and wide expert parallelism (DeepEP, wide-EP deployments).",
      "Kernels: a grouped GEMM (one launch for all experts, variable rows per expert) beats looping over experts. Tokens are sorted by expert id (permute), multiplied, then un-permuted and weighted (the scatter-add in the build).",
      "Interview line: 'MoE decouples knowledge (total params, memory) from compute (active params, FLOPs). Serving pays for the first in HBM and interconnect, and only gets the second's savings at large batch.'"
    ]
  };

  // ════════════════════════════════════════════════════════
  // F10 — Reasoning workloads
  // ════════════════════════════════════════════════════════
  const RM = {
    "8b": { n: "Llama-3-8B on 1× H100", kv: 131072, w: 16, g: 1, P: 8e9 },
    "70b": { n: "Llama-3-70B BF16 on 4× H100", kv: 327680, w: 140, g: 4, P: 70e9 }
  };

  L.F10 = {
    min: 35,
    goals: [
      "Explain why reasoning traffic is decode-dominated and how long one request lives",
      "Compute decode time and end-of-request KV size for a thinking model",
      "Name the serving levers that matter for reasoning: KV capacity, TPOT, budgets and scheduling"
    ],
    frames: [
      {
        t: "Same prompt, very different request",
        say: "A chat answer is ~300 tokens. A reasoning model first 'thinks' for thousands of tokens, then answers.",
        steps: 2,
        v: (box, s, V) => {
          const items = [{ lane: "chat", x: 0, w: 0.4, c: C.purple }, { lane: "chat", x: 0.4, w: 6, l: "answer 6 s", c: C.green }];
          if (s >= 1) items.push({ lane: "reasoning", x: 0, w: 0.4, c: C.purple }, { lane: "reasoning", x: 0.4, w: 160, l: "thinking: 8,000 tokens × 20 ms = 160 s", c: C.orange },
            { lane: "reasoning", x: 160.4, w: 6, c: C.green });
          V.gantt(box, ["chat", "reasoning"], items, { T: 170, unit: "s", tick: 20 });
          V.tokens(box, [{ t: "prompt 500", c: C.purple }].concat(s >= 1 ? [{ t: "thinking 8,000", c: C.orange, on: true }] : []).concat([{ t: "answer 300", c: C.green }]));
          V.callout(box, s === 0 ? "Chat: prefill ~50 ms, then 300 tokens × 20 ms = 6 s." : "Reasoning: same prompt, 8,300 output tokens → <b>166 s</b> of decode. 28× longer than chat.", s ? "warn" : "key");
        }
      },
      {
        t: "Decode dominates everything",
        say: "Prefill processes the prompt in one parallel pass. Every output token is a sequential decode step.",
        steps: 2,
        v: (box, s, V) => {
          V.flow(box, [{ l: "prompt 500", s: "1 prefill pass", c: C.purple }, { l: "thinking 8,000", s: "8,000 decode steps", c: C.orange }, { l: "answer 300", s: "300 decode steps", c: C.green }], s ? 2 : 0);
          V.bars(box, [{ l: "prefill (500 tok)", v: 0.05, c: C.purple, note: "≈ 50 ms" }, { l: "decode (8,300 tok × 20 ms)", v: 166, c: C.orange }], { unit: "s", digits: 2 });
          if (s >= 1) V.callout(box, "Decode is 99.97% of the request time. Optimise TPOT (speculative decoding, FP8 weights/KV, bigger decode batches), not TTFT. Formula: <b>decode time ≈ n_out × TPOT</b>.", "ok");
        }
      },
      {
        t: "KV grows while the model thinks",
        say: "Every generated token adds its K and V to the cache (topic M1). Llama-3-8B: 128 KiB per token.",
        steps: 4,
        v: (box, s, V) => {
          const tNow = 166.4 * (s + 1) / 4;
          const kvAt = (t, outMax) => (500 + Math.min(outMax, Math.max(0, (t - 0.4) / 0.02))) * 131072 / 1e9;
          const curve = (outMax, end) => { const p = []; for (let i = 0; i <= 60; i++) { const t = Math.min(end, tNow) * i / 60; p.push([t, kvAt(t, outMax)]); } return p; };
          lines(V, box, [{ pts: curve(300, 6.4), c: C.green, l: "chat" }, { pts: curve(8300, 166.4), c: C.orange, l: "reasoning" }],
            { xmax: 170, ymax: 1.25, xl: "time (s)", yl: "KV of one request (GB)" });
          V.kv(box, [["time", V.f(tNow, 0) + " s"], ["chat KV (done at 6 s)", "800 tok × 128 KiB = <b>0.10 GB</b>"],
            ["reasoning KV now", "<b>" + V.f(kvAt(tNow, 8300), 2) + " GB</b>" + (s === 3 ? " (8,800 tokens)" : "")]]);
        }
      },
      {
        t: "Fewer sessions fit on the GPU",
        say: "H100: 80 GB × 90% usable − 16 GB weights = 56 GB for KV. Divide by KV per session.",
        steps: 2,
        v: (box, s, V) => {
          const free = 56, chat = 800 * 131072 / 1e9, rea = 8800 * 131072 / 1e9;
          const nc = Math.floor(free / chat), nr = Math.floor(free / rea);
          V.mem(box, [{ l: "weights", v: 16, c: C.blue }, { l: nc + " chat sessions", v: nc * chat, c: C.green }], 72, { title: "Chat: " + V.f(chat, 3) + " GB per session" });
          if (s >= 1) {
            V.mem(box, [{ l: "weights", v: 16, c: C.blue }, { l: nr + " reasoning sessions", v: nr * rea, c: C.orange }], 72, { title: "Reasoning: " + V.f(rea, 2) + " GB per session (at the end)" });
            V.callout(box, "≈ " + nc + " vs " + nr + " concurrent sessions — 11× fewer, and each one lives 28× longer. Capacity plans built on chat lengths are off by 100×+.", "warn");
          }
        }
      },
      {
        t: "Output length is unpredictable",
        say: "The scheduler doesn't know how long a request will think. Reasoning output spans 100× ranges.",
        v: (box, s, V) => {
          const bk = ["< 500", "500–2K", "2K–8K", "8K–32K", "> 32K"];
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Chat</b> output lengths (illustrative)");
          V.bars(a, [70, 25, 4.5, 0.5, 0].map((v, i) => ({ l: bk[i], v, c: C.green })), { unit: "%", digits: 1, max: 70 });
          V.html(b, "<b>Reasoning</b> output lengths (illustrative)");
          V.bars(b, [5, 15, 40, 32, 8].map((v, i) => ({ l: bk[i], v, c: C.orange })), { unit: "%", digits: 1, max: 70 });
          V.callout(box, "Admit too many and KV runs out mid-thought → preempt (recompute or swap, topic M4). Admit too few and the GPU idles. Thinking budgets (max thinking tokens) cap the tail.", "warn");
        }
      },
      {
        t: "Lab: one reasoning request, end to end",
        say: "Pick a model and lengths. See decode time, KV per request, how many fit, and GPU cost per request.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: [["8b", RM["8b"].n], ["70b", RM["70b"].n]] },
            { id: "p", l: "Prompt tokens", min: 100, max: 8000, step: 100, v: 500 },
            { id: "o", l: "Output tokens (thinking + answer)", min: 50, max: 32000, step: 50, v: 8300 },
            { id: "tp", l: "TPOT", min: 5, max: 100, step: 1, v: 20, unit: "ms" },
            { id: "kb", l: "KV dtype", v: 2, opts: [[2, "BF16 KV"], [1, "FP8 KV"]] },
            { id: "usd", l: "$ per GPU-hour", min: 1, max: 10, step: 0.5, v: 3 }
          ], (x, out) => {
            const m = RM[x.m];
            const pre = 2 * m.P * x.p / (400e12 * m.g), dec = x.o * x.tp / 1000, e2e = pre + dec;
            const kvGB = (x.p + x.o) * m.kv * x.kb / 2 / 1e9;
            const free = 80 * m.g * 0.9 - m.w, n = Math.max(1, Math.floor(free / kvGB));
            const cost = m.g * x.usd * e2e / 3600 / n;
            V.gantt(out, ["request"], [{ lane: "request", x: 0, w: pre, c: C.purple }, { lane: "request", x: pre, w: dec, l: "decode " + V.f(dec, 1) + " s", c: C.orange }], { T: e2e, unit: "s" });
            V.kv(out, [["prefill / decode", V.f(1000 * pre, 0) + " ms / <b>" + V.f(dec, 1) + " s</b> (" + V.f(100 * dec / e2e, 2) + "% decode)"],
              ["KV at end of request", "<b>" + V.f(kvGB, 2) + " GB</b>"],
              ["sessions that fit (KV-limited)", "<b>" + n + "</b> in " + V.f(free, 0) + " GB free"],
              ["GPU cost per request (full batch, ideal)", "$" + V.f(cost, 4) + " → $" + V.f(1000 * cost, 2) + " per 1,000 requests"]]);
            V.mem(out, [{ l: "weights", v: m.w, c: C.blue }, { l: n + " sessions KV", v: n * kvGB, c: C.orange }], 80 * m.g * 0.9, { title: "usable memory (90% of " + 80 * m.g + " GB)" });
          });
        }
      },
      {
        t: "What engineers do about it",
        say: "Each lever attacks one of: tokens produced, time per token, or KV held per session.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Thinking budget", s: "cap n_out", c: C.red },
            { l: "Speculative decoding", s: "↓ TPOT", c: C.green },
            { l: "FP8 KV / offload", s: "↓ KV per session", c: C.teal },
            { l: "Length-aware scheduling", s: "predict + admit", c: C.blue },
            { l: "Preemption policy", s: "swap vs recompute", c: C.purple }
          ], s);
          const eff = [["n_out 8,300 → 4,000", 166, 80], ["TPOT 20 → 10 ms (2 tok/step accepted)", 166, 83], ["1.15 → 0.58 GB per session", 48, 96], ["fewer mid-thought preemptions", 100, 70], ["long sessions swap to CPU, short ones recompute", 100, 80]][s];
          V.bars(box, [{ l: "before", v: eff[1], c: C.gray }, { l: "after", v: eff[2], c: C.green }], { digits: 0, unit: s === 2 ? "sessions" : s < 2 ? "s decode" : "relative" });
          V.callout(box, eff[0] + ".", "ok");
        }
      }
    ],
    quiz: [
      { q: "8,000 thinking tokens at 20 ms TPOT. Decode time in seconds?", num: 160, tol: 0.01, unit: "s",
        why: "decode time ≈ n_out × TPOT = 8,000 × 0.02 = 160 s." },
      { q: "Llama-3-8B (128 KiB/token, BF16). KV for a 10,000-token request, in MiB?", num: 1250, tol: 0.01, unit: "MiB",
        why: "10,000 × 128 KiB = 1,280,000 KiB = 1,250 MiB ≈ 1.22 GiB." },
      { q: "Which capacity-planning mistake is most common for reasoning models?", opts: ["Using p99 TTFT", "Assuming chat-style ~300-token outputs", "Counting KV heads instead of query heads", "Using FP8 KV"], a: 1,
        why: "Reasoning outputs are 10–100× longer: KV per session and request lifetime explode." },
      { q: "For a decode-dominated workload, which optimisation helps request latency most?", opts: ["Faster prefill kernels", "Speculative decoding to cut TPOT", "A bigger tokenizer", "Prefix caching of the prompt"], a: 1,
        why: "Latency ≈ n_out × TPOT. Prefill is < 1% of the time; cutting TPOT scales the whole request." }
    ],
    build: {
      task: "Profile a chat vs a reasoning workload: output-length distributions, decode time, KV at end and KV-GB-seconds per request.",
      steps: [
        "Sample 10,000 prompt and output lengths from log-normal distributions (chat median 300 out, reasoning 6,000).",
        "decode_s = n_out × TPOT; KV at end = (prompt + out) × 128 KiB.",
        "KV-GB-seconds = KV held integrated over the request's life (grows linearly during decode).",
        "Print p50/p99 and a text histogram of output length; compare the two workloads."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
N, TPOT, KV_TOK = 10_000, 0.020, 131072                 # Llama-3-8B BF16: 128 KiB per token

def profile(name, p_med, o_med, o_sigma):
    p = rng.lognormal(np.log(p_med), 0.6, N).astype(int) + 1
    o = rng.lognormal(np.log(o_med), o_sigma, N).astype(int) + 1
    dec = o * TPOT
    kv_end = (p + o) * KV_TOK / 1e9
    kv_gbs = KV_TOK * (p * o + o * o / 2) * TPOT / 1e9   # integral of KV over decode time
    print(f"{name:9} out p50 {np.median(o):6.0f} p99 {np.percentile(o, 99):7.0f} | "
          f"decode p50 {np.median(dec):6.1f}s p99 {np.percentile(dec, 99):6.1f}s | "
          f"KV end p99 {np.percentile(kv_end, 99):5.2f} GB | KV GB*s mean {kv_gbs.mean():8.2f}")
    hist, edges = np.histogram(np.log10(o), bins=8, range=(1, 5))
    for h, e in zip(hist, edges):
        print(f"   out >= 10^{e:.1f}: " + "#" * int(60 * h / N))
    return kv_gbs.mean()

a = profile("chat", 500, 300, 0.7)
b = profile("reasoning", 500, 6000, 0.8)
print(f"reasoning holds {b / a:.0f}x more KV-GB-seconds per request")`,
      check: "Reasoning p50 decode ≈ 120 s vs chat ≈ 6 s, and KV-GB-seconds per request are hundreds of times higher — that ratio is how much more GPU memory-time each request costs."
    },
    misc: [
      "KV-GB-seconds is the real cost unit for long decodes: memory held × time held. It grows with n_out², because the cache gets bigger while the request also lasts longer. A request with 10× more output costs about 100× more KV-time.",
      "Attention cost per decode step grows with context: at 8K+ tokens, reading the KV cache can cost as much bandwidth as reading the weights for small models. That's why reasoning TPOT drifts upward over the life of the request, and why FP8 KV and GQA/MLA (topic M1, F4) matter more here.",
      "Speculative decoding pays off well here: long, fairly predictable thinking text gets high acceptance rates. Expected tokens per step = (1 − α^(k+1)) / (1 − α).",
      "Scheduling: shortest-job-first needs length prediction. Some systems use a small predictor or the user's thinking budget. Others use priority aging so long thinkers aren't starved. Disaggregated prefill/decode (topic S-series) suits reasoning, since decode pools dominate the fleet."
    ]
  };

  // ════════════════════════════════════════════════════════
  // F11 — Model formats & weight loading
  // ════════════════════════════════════════════════════════
  const L8 = [["q_proj", 4096, 4096], ["k_proj", 1024, 4096], ["v_proj", 1024, 4096], ["o_proj", 4096, 4096],
    ["gate_proj", 14336, 4096], ["up_proj", 14336, 4096], ["down_proj", 4096, 14336]];

  L.F11 = {
    min: 45,
    goals: [
      "Read a Hugging Face model folder: config, tokenizer, shards and index",
      "Draw the safetensors byte layout and parse its header by hand",
      "Know Linear weight shapes ([out, in]) and estimate file size and load time"
    ],
    frames: [
      {
        t: "What's in a model folder",
        say: "A checkpoint = named tensors + a config that says how to wire them. Walk through Llama-3-8B's folder.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "config.json", s: "architecture numbers", c: C.blue },
            { l: "tokenizer.json", s: "+ tokenizer_config", c: C.teal },
            { l: "generation_config.json", s: "default sampling, EOS", c: C.green },
            { l: "model-0000N-of-00004", s: ".safetensors × 4", c: C.orange },
            { l: "model.safetensors.index.json", s: "tensor → shard", c: C.purple }
          ], s, { vertical: true });
          const notes = [
            [["hidden_size", "4096"], ["num_hidden_layers", "32"], ["num_attention_heads / num_key_value_heads", "32 / 8"], ["intermediate_size", "14336"], ["vocab_size", "128256"], ["rope_theta", "500000"]],
            [["what", "vocab + merges + special tokens + chat template"], ["why it matters", "wrong template = silently worse answers"]],
            [["eos_token_id", "[128001, 128008, 128009]"], ["temperature / top_p", "0.6 / 0.9 (defaults the server may apply)"]],
            [["what", "raw tensors, ~5 GB per shard"], ["total", "≈ 16 GB in BF16"]],
            [["what", "\"weight_map\": name → shard file"], ["why", "load a tensor without opening every shard"]]
          ][s];
          V.kv(box, notes);
        }
      },
      {
        t: "Inside one .safetensors file",
        say: "8 bytes of length N, then N bytes of JSON, then raw tensor bytes. Offsets in the JSON point into the data section.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 10, 30, 70, 60, "u64 N", { c: C.red, on: s === 0, sub: "8 bytes LE" });
          V.rbox(sv, 82, 30, 220, 60, "JSON header", { c: C.blue, on: s === 1, sub: "N bytes", dim: s < 1 });
          const segs = [["q_proj", 140, C.orange], ["k_proj", 50, C.yellow], ["v_proj", 50, C.lime], ["o_proj", 140, C.pink]];
          let x = 304;
          segs.forEach(g => { V.rbox(sv, x, 30, g[1] * 0.73, 60, g[0], { c: g[2], on: s === 2, dim: s < 2, fs: 11, r: 2 }); x += g[1] * 0.73 + 2; });
          V.text(sv, 10, 16, "byte 0", { size: 10, anchor: "start", opacity: 0.7 });
          V.text(sv, 304, 16, "8 + N  (data starts)", { size: 10, anchor: "start", opacity: 0.7 });
          if (s >= 1) {
            V.text(sv, 82, 120, "\"model.layers.0.self_attn.k_proj.weight\": {", { size: 12, anchor: "start" });
            V.text(sv, 100, 140, "\"dtype\": \"BF16\", \"shape\": [1024, 4096],", { size: 12, anchor: "start" });
            V.text(sv, 100, 160, "\"data_offsets\": [33554432, 41943040] }", { size: 12, anchor: "start", color: C.yellow });
          }
          if (s >= 2) {
            V.arrow(sv, 360, 170, 304 + 140 * 0.73 + 20, 94, { c: C.yellow, label: "offset relative to data start" });
            V.text(sv, 360, 215, "41,943,040 − 33,554,432 = 8,388,608 B = 1024 × 4096 × 2 ✓", { size: 12, weight: 600, color: C.green });
            V.text(sv, 360, 238, "mmap the file → each tensor is a zero-copy view at (8 + N + start)", { size: 12 });
          }
        }
      },
      {
        t: "Worked example: bytes per tensor in Llama-3-8B",
        say: "Shapes come straight from config.json. Bytes = rows × cols × 2 (BF16). The FFN dominates.",
        steps: 2,
        v: (box, s, V) => {
          V.bars(box, L8.map(t => ({ l: t[0] + " [" + t[1] + ", " + t[2] + "]", v: t[1] * t[2] * 2 / 1e6, c: t[0].indexOf("proj") >= 0 && t[1] + t[2] > 18000 ? C.orange : C.blue })), { unit: "MB", digits: 1 });
          const perLayer = sum(L8.map(t => t[1] * t[2] * 2)) / 1e9;
          if (s >= 1) V.kv(box, [["one layer", V.f(perLayer, 3) + " GB (+ two tiny RMSNorm vectors)"], ["× 32 layers", V.f(32 * perLayer, 2) + " GB"],
            ["embed_tokens + lm_head", "2 × 128256 × 4096 × 2 = " + V.f(2 * 128256 * 4096 * 2 / 1e9, 2) + " GB (not tied in 8B)"],
            ["file total", "<b>" + V.f(32 * perLayer + 2 * 128256 * 4096 * 2 / 1e9, 2) + " GB</b> ≈ 8.03 B params × 2 B"]]);
        }
      },
      {
        t: "Linear weights are stored [out, in]",
        say: "HF/PyTorch nn.Linear keeps W as [out_features, in_features] and computes y = x · Wᵀ. Get this wrong and shapes may still line up.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 220);
          V.rbox(sv, 20, 80, 150, 30, "x [1, 4096]", { c: C.blue, r: 3 });
          V.text(sv, 190, 95, "·", { size: 26 });
          V.rbox(sv, 210, 20, 150, 180, "Wᵀ", { c: C.orange, r: 3, sub: "[4096, 1024]" });
          V.text(sv, 380, 95, "=", { size: 22 });
          V.rbox(sv, 400, 80, 120, 30, "k [1, 1024]", { c: C.green, r: 3 });
          V.rbox(sv, 560, 60, 140, 40, "stored W", { c: C.gray, r: 3, sub: "[1024, 4096] = [out, in]" });
          V.text(sv, 630, 130, "k_proj: 8 KV heads × 128", { size: 11, opacity: 0.8 });
          if (s >= 1) V.text(sv, 360, 212, "q_proj is square [4096, 4096]: a missing transpose does NOT crash — it gives fluent garbage.", { size: 12, color: C.red, weight: 600 });
          if (s >= 1) V.callout(box, "Second trap: Meta-original checkpoints pair RoPE dims differently from HF (q/k rows are permuted by the HF conversion script). Load the wrong one with the other's RoPE → plausible-looking nonsense. Check with a logit diff (topic F14).", "warn");
        }
      },
      {
        t: "Sharded checkpoints and index.json",
        say: "Big models are split into ~5 GB shards. The index maps every tensor name to its file, so each loader opens only what it needs.",
        steps: 2,
        v: (box, s, V) => {
          const shardOf = l => (l < 9 ? 0 : l < 20 ? 1 : l < 31 ? 2 : 3);
          const rows = ["embed", "layers 0–8", "layers 9–19", "layers 20–30", "layer 31", "norm + lm_head"];
          const sh = [0, 0, 1, 2, 3, 3];
          V.grid(box, rows.length, 4, (r, c) => (sh[r] === c ? { c: [C.blue, C.green, C.orange, C.purple][c], t: "●", b: s >= 1 && r === 2 && c === 1 ? C.yellow : null } : { o: 0.5 }),
            { rowLabels: rows, colLabels: ["shard 1", "shard 2", "shard 3", "shard 4"], cell: 54, caption: "Llama-3-8B: 4 shards (≈ 5.0, 5.0, 4.9, 1.2 GB) — layer split approximate" });
          if (s >= 1) V.code(box, "{ \"metadata\": { \"total_size\": 16060522496 },\n  \"weight_map\": {\n    \"model.layers.12.mlp.up_proj.weight\": \"model-00002-of-00004.safetensors\",\n    \"lm_head.weight\": \"model-00004-of-00004.safetensors\", … } }");
          V.callout(box, s === 0 ? "Tensors are grouped by layer (mostly). Shards are a transport detail: the loader merges all of them into one name → tensor map."
            : "Layer 5 lives in shard " + (shardOf(5) + 1) + ", layer 12 in shard " + (shardOf(12) + 1) + ". Tensor-parallel rank r reads only rows/cols r/TP of each tensor (slice of the mmap).", s ? "ok" : "key");
        }
      },
      {
        t: "Load path: disk → page cache → GPU",
        say: "Loading is a pipeline. Its speed is set by the slowest link, usually storage or network, not PCIe.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Storage", s: "NVMe / network FS / S3", c: C.gray },
            { l: "Page cache (mmap)", s: "host RAM, zero-copy", c: C.blue },
            { l: "Pinned buffer", s: "DMA-able RAM", c: C.teal },
            { l: "GPU HBM", s: "cudaMemcpy over PCIe", c: C.green }
          ], s);
          V.bars(box, [{ l: "network 10 GbE", v: 1.25, c: C.red }, { l: "NVMe Gen4 (single)", v: 2, c: C.gray }, { l: "NVMe Gen5 RAID", v: 12, c: C.gray }, { l: "PCIe 5 ×16 (practical)", v: 50, c: C.teal }, { l: "HBM3 (H100)", v: 3350, c: C.green }].slice(0, Math.max(2, s + 2)),
            { unit: "GB/s", digits: 1 });
          V.callout(box, ["16 GB at 2 GB/s NVMe = 8 s. From S3 / 10 GbE: ≈ 13 s.",
            "mmap: the OS pages bytes in lazily. A second load is served from RAM (warm cache) — often 10× faster.",
            "Copies from pageable memory are staged; pinned buffers let the GPU DMA directly.",
            "PCIe 5 at ~50 GB/s moves 16 GB in 0.3 s — rarely the bottleneck. <b>load time ≈ bytes ÷ min(storage, network, PCIe)</b>."][s], s === 3 ? "ok" : "key");
        }
      },
      {
        t: "GGUF: one self-describing file for llama.cpp",
        say: "GGUF packs metadata (config + tokenizer) and tensors in one file, often block-quantized (Q4_K, Q8_0).",
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 110);
          const parts = [["magic \"GGUF\"", 90, C.red], ["version, counts", 100, C.gray], ["key-value metadata", 170, C.blue], ["tensor infos", 120, C.purple], ["aligned tensor data (Q4_K blocks…)", 220, C.orange]];
          let x = 5;
          parts.forEach(p => { V.rbox(sv, x, 20, p[1], 56, p[0], { c: p[2], fs: 11, r: 2 }); x += p[1] + 2; });
          V.text(sv, 360, 98, "metadata holds architecture, hyperparameters AND the tokenizer — no separate config.json", { size: 12, opacity: 0.85 });
          V.cmp(box, [
            { h: "safetensors", c: C.blue, items: ["Folder: config + tokenizer + shards", "Plain dtypes (BF16, FP8) + quant scales as extra tensors", "Used by vLLM, SGLang, TensorRT-LLM, HF"], foot: "GPU serving default" },
            { h: "GGUF", c: C.orange, items: ["Single file, self-describing", "Block quant: Q8_0 = 8.5 bits/weight, Q4_K ≈ 4.5", "Used by llama.cpp, Ollama, LM Studio"], foot: "CPU / laptop / edge" },
            { h: "PyTorch .bin", c: C.red, items: ["Python pickle", "Loading can execute arbitrary code", "No lazy/partial load"], foot: "avoid" }
          ]);
        }
      },
      {
        t: "Lab: file size and load time",
        say: "Choose parameters, dtype, storage speed and TP ranks. Each rank pulls its own slice; the shared disk is read once.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "P", l: "Parameters", min: 0.5, max: 700, step: 0.5, v: 8, unit: "B" },
            { id: "b", l: "Format", v: 2, opts: [[4, "FP32 (4 B)"], [2, "BF16 (2 B)"], [1, "FP8 (1 B)"], [0.5625, "GGUF Q4_K (~4.5 bits)"]] },
            { id: "disk", l: "Storage / network read", min: 0.2, max: 14, step: 0.1, v: 2, unit: "GB/s" },
            { id: "pcie", l: "PCIe host→GPU per GPU", min: 8, max: 64, step: 1, v: 50, unit: "GB/s" },
            { id: "tp", l: "Tensor-parallel GPUs", v: 1, opts: [[1, "1"], [2, "2"], [4, "4"], [8, "8"]] }
          ], (x, out) => {
            const GB = x.P * x.b, per = GB / x.tp;
            const tDisk = GB / x.disk, tPcie = per / x.pcie, t = Math.max(tDisk, tPcie);
            const fits = per <= 80 * 0.9;
            V.kv(out, [["file size", "<b>" + V.f(GB, 1) + " GB</b> ≈ " + Math.max(1, Math.ceil(GB / 5)) + " shards of ≤ 5 GB"],
              ["per GPU", V.f(per, 1) + " GB " + (fits ? "✓ fits in 72 GB usable" : "<b style='color:#eb5757'>✗ exceeds one H100</b>")],
              ["storage time (read once)", V.f(tDisk, 1) + " s"], ["PCIe time (ranks in parallel)", V.f(tPcie, 2) + " s"],
              ["≈ cold load time", "<b>" + V.f(t, 1) + " s</b> · bottleneck: " + (tDisk >= tPcie ? "storage" : "PCIe")]]);
            V.gantt(out, ["storage", "PCIe → GPUs"], [{ lane: "storage", x: 0, w: tDisk, l: "read " + V.f(GB, 0) + " GB", c: C.gray }, { lane: "PCIe → GPUs", x: 0, w: tPcie, l: "copy", c: C.teal }], { T: t, unit: "s" });
          });
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B k_proj.weight in BF16: shape [1024, 4096]. Size in MiB?", num: 8, tol: 0.01, unit: "MiB",
        why: "1024 × 4096 × 2 B = 8,388,608 B = 8 MiB. 1024 = 8 KV heads × 128 head_dim." },
      { q: "16 GB of BF16 weights from NVMe at 2 GB/s, PCIe at 50 GB/s. Approximate load time (s)?", num: 8, tol: 0.05, unit: "s",
        why: "Bottleneck = min bandwidth = storage: 16 / 2 = 8 s. PCIe alone would take 0.32 s." },
      { q: "nn.Linear(in=4096, out=1024) stores its weight as…", opts: ["[4096, 1024], y = x · W", "[1024, 4096], y = x · Wᵀ", "[1024, 4096], y = W · x for row vectors x", "Flattened 1-D only"], a: 1,
        why: "PyTorch keeps W as [out, in] and computes y = x Wᵀ + b." },
      { q: "Why is safetensors preferred over PyTorch .bin?", opts: ["Smaller files", "No pickle (can't run code) and a header with byte offsets enables mmap and partial loads", "It compresses weights", "It's required by CUDA"], a: 1,
        why: "Safety (no code execution) plus fast zero-copy / per-rank slicing via known offsets." }
    ],
    build: {
      task: "Write and parse a safetensors file by hand (struct + json + NumPy), then load one tensor lazily via mmap.",
      steps: [
        "Writer: build the JSON header (dtype, shape, data_offsets), pad to 8 bytes, write u64 length + header + raw bytes.",
        "Reader: read 8 bytes → N, then N bytes of JSON; print every tensor's name, dtype, shape and offsets.",
        "Lazy load: np.memmap at offset 8 + N + start, view as the dtype, reshape.",
        "Use it as a Linear [out, in]: y = x @ W.T and check the output shape."
      ],
      code: `import json, struct, numpy as np

DT = {"float32": "F32", "float16": "F16"}
NP = {"F32": np.float32, "F16": np.float16}

def save(path, tensors):
    header, off = {}, 0
    for name, a in tensors.items():
        header[name] = {"dtype": DT[str(a.dtype)], "shape": list(a.shape), "data_offsets": [off, off + a.nbytes]}
        off += a.nbytes
    h = json.dumps(header).encode()
    h += b" " * (-len(h) % 8)                          # pad header to 8-byte alignment
    with open(path, "wb") as f:
        f.write(struct.pack("<Q", len(h)))
        f.write(h)
        for a in tensors.values():
            f.write(np.ascontiguousarray(a).tobytes())

def read_header(path):
    with open(path, "rb") as f:
        n = struct.unpack("<Q", f.read(8))[0]
        return n, json.loads(f.read(n))

def load_one(path, name):                             # partial load: only this tensor's bytes
    n, hdr = read_header(path)
    m = hdr[name]
    a, b = m["data_offsets"]
    raw = np.memmap(path, dtype=np.uint8, mode="r", offset=8 + n + a, shape=(b - a,))
    return raw.view(NP[m["dtype"]]).reshape(m["shape"])

rng = np.random.default_rng(0)
W = {"layers.0.q_proj.weight": rng.standard_normal((64, 64)).astype(np.float16),
     "layers.0.k_proj.weight": rng.standard_normal((16, 64)).astype(np.float16)}   # [out, in]
save("tiny.safetensors", W)
n, hdr = read_header("tiny.safetensors")
print("header bytes:", n)
for k, m in hdr.items():
    print(f"{k:24} {m['dtype']} {m['shape']} offsets {m['data_offsets']}")
k = load_one("tiny.safetensors", "layers.0.k_proj.weight")
assert np.array_equal(k, W["layers.0.k_proj.weight"])
print("y = x @ W.T ->", (rng.standard_normal((1, 64)).astype(np.float16) @ k.T).shape)`,
      check: "Prints both tensors with offsets [0, 8192] and [8192, 10240], the assert passes, and the output shape is (1, 16). Bonus: run read_header on a real HF shard."
    },
    misc: [
      "Name mapping is most of the loader. HF names (model.layers.N.self_attn.q_proj.weight) must map onto your modules. Engines commonly fuse q/k/v into one qkv_proj [(32 + 8 + 8) × 128, 4096] = [6144, 4096] and gate/up into one [28672, 4096], concatenating along the out dimension at load time. With tensor parallelism, column-parallel layers (qkv, gate/up) are split along out and row-parallel layers (o, down) along in. Each rank slices its part straight from the mmap.",
      "Tied embeddings: small models (e.g. Llama-3.2-1B) set tie_word_embeddings = true and ship no lm_head.weight. The loader must reuse embed_tokens. A missing-key error, or a randomly initialised lm_head, is the classic symptom.",
      "Quantized checkpoints (FP8, AWQ, GPTQ) carry extra tensors such as weight_scale, input_scale, qweight, qzeros and g_idx, plus a quantization_config in config.json. The loader must pick the matching kernel. Q4_K in GGUF uses 256-weight super-blocks with 6-bit sub-block scales, giving ≈ 4.5 bits/weight.",
      "Fast loading at scale: keep weights on local NVMe or in host RAM (page cache), stream directly to GPU (GPUDirect Storage, fastsafetensors), load per-rank slices in parallel, or snapshot a loaded engine. Cold starts are a real autoscaling cost: a 140 GB 70B model at 1.25 GB/s takes ~2 minutes."
    ]
  };

  // ════════════════════════════════════════════════════════
  // F14 — Correctness: logit diff, determinism, batch invariance
  // ════════════════════════════════════════════════════════
  const UNIT = { fp32: [Math.pow(2, -24), "FP32"], fp16: [Math.pow(2, -11), "FP16"], bf16: [Math.pow(2, -8), "BF16"], fp8: [Math.pow(2, -4), "FP8 E4M3"] };
  const bf16 = x => { if (x === 0 || !isFinite(x)) return x; const e = Math.floor(Math.log2(Math.abs(x))), q = Math.pow(2, e - 7); return Math.round(x / q) * q; };
  const nines = d => -Math.log10(Math.max(1e-15, d));

  L.F14 = {
    min: 45,
    goals: [
      "Compare your engine to a reference layer by layer and find the first divergence",
      "Use the right metrics (cosine, max-abs, top-k agreement, KL) and dtype-aware tolerances",
      "Separate benign numerical noise (reduction order, batch size) from real bugs"
    ],
    frames: [
      {
        t: "Run the same prompt through a golden reference",
        say: "Reference = HF transformers (FP32 or same dtype). Dump every stage in both, then compare stage by stage.",
        steps: 3,
        v: (box, s, V) => {
          const st = ["embed", "L0", "L1", "L2", "…", "logits"];
          const sv = V.svg(box, 720, 200);
          st.forEach((n, i) => {
            const x = 20 + i * 115;
            V.rbox(sv, x, 20, 95, 44, n, { c: C.blue, sub: i === 0 ? "HF ref" : null });
            V.rbox(sv, x, 136, 95, 44, n, { c: C.orange, sub: i === 0 ? "your engine" : null });
            if (s >= 1 && i !== 4) {
              const bad = s >= 2 && i >= 3;
              V.arrow(sv, x + 47, 66, x + 47, 98, { c: bad ? C.red : C.green });
              V.text(sv, x + 47, 116, bad ? "✗" : "✓", { size: 18, weight: 700, color: bad ? C.red : C.green });
            }
          });
          V.callout(box, ["Same token IDs, same weights, deterministic (greedy) settings. Register hooks to capture each block's output.",
            "Compare each stage: shapes, then numbers. Embedding and early layers match…",
            "…first mismatch at L2, and everything after inherits it. <b>Bisect inside L2</b>; ignore later stages."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Per-layer agreement: count the nines",
        say: "Plot −log₁₀(1 − cosine): 3 = 0.999, 5 = 0.99999. BF16 noise stays around 4–5 nines; a bug drops below the gate.",
        steps: 2,
        v: (box, s, V) => {
          const lab = ["embed", "L0", "L1", "L2", "L3", "L4", "L5", "L6", "L7", "logits"];
          const good = [6.8, 5.2, 5.0, 4.9, 4.8, 4.7, 4.7, 4.6, 4.5, 4.4];
          const bug = [6.8, 5.2, 5.0, 1.7, 1.5, 1.4, 1.3, 1.3, 1.2, 1.1];
          const d = s ? bug : good;
          V.bars(box, lab.map((l, i) => ({ l, v: d[i], c: d[i] >= 3 ? C.green : C.red, note: "cos " + (1 - Math.pow(10, -d[i])).toFixed(Math.min(7, Math.ceil(d[i]) + 1)) + (s && i === 3 ? " ← first divergence" : "") })), { digits: 1, max: 7, unit: "nines" });
          V.callout(box, s ? "L0, L1 pass; L2 collapses to 0.98. The bug is in L2's code path (shared code means it likely hits every layer; L2 is just where you can see it first)."
            : "Healthy BF16 engine: nines drift down slowly with depth (rounding accumulates) but stay above the 3-nines gate (cos ≥ 0.999).", s ? "warn" : "ok");
        }
      },
      {
        t: "Bisect inside the bad layer",
        say: "Dump sub-steps of L2: norm, projections, RoPE, attention, o_proj, FFN. The first sub-step that differs is the bug.",
        steps: 4,
        v: (box, s, V) => {
          const ok = ["✓", "✓", "✗", "✗", "✗", "✗"];
          V.flow(box, ["input RMSNorm", "q/k/v proj", "RoPE", "attention", "o_proj", "FFN"].map((l, i) => ({ l, s: i <= Math.min(s + 1, 5) ? ok[i] : "?", c: i <= Math.min(s + 1, 5) && ok[i] === "✗" ? C.red : C.green })), Math.min(s + 1, 5));
          if (s >= 2) {
            const n = 16, x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.9 + 0.3)), th = j => 1.1 / Math.pow(3, j);
            const rot = (pairs) => { const y = x.slice(); pairs.forEach((p, j) => { const c = Math.cos(th(j)), sn = Math.sin(th(j)); y[p[0]] = x[p[0]] * c - x[p[1]] * sn; y[p[1]] = x[p[0]] * sn + x[p[1]] * c; }); return y; };
            const half = Array.from({ length: 8 }, (_, j) => [j, j + 8]), inter = Array.from({ length: 8 }, (_, j) => [2 * j, 2 * j + 1]);
            const ref = rot(half), test = rot(inter);
            V.vec(box, ref, { label: "ref q (half-split pairs)", max: 1.2 });
            V.vec(box, test, { label: "test q (interleaved)", max: 1.2 });
            V.vec(box, ref.map((v, i) => v - test[i]), { label: "difference", max: 1.2 });
            V.callout(box, "Found it: RoPE pairs dims (i, i + d/2) in HF layout but this kernel paired (2i, 2i+1). Same math, wrong pairing → every q/k is rotated wrongly.", "warn");
          }
        }
      },
      {
        t: "Four numbers to compare logits",
        say: "Max-abs diff catches outliers, cosine catches direction, top-k agreement catches decisions, KL catches distribution shift.",
        v: (box, s, V) => {
          const w = [" Paris", " the", " a", " located", " known", " Lyon", " France", " in"];
          const ref = [9.1, 6.2, 5.8, 5.1, 4.7, 3.2, 3.0, 2.6];
          const tst = ref.map((v, i) => v + 0.03 * Math.sin(i * 2.3 + 1));
          const pr = softmax(ref, 1), pt = softmax(tst, 1);
          const dot = sum(ref.map((v, i) => v * tst[i])), na = Math.sqrt(sum(ref.map(v => v * v))), nb = Math.sqrt(sum(tst.map(v => v * v)));
          const top = a => a.map((_, i) => i).sort((x, y) => a[y] - a[x]);
          const t5r = top(ref).slice(0, 5), t5t = top(tst).slice(0, 5);
          const kl = sum(pr.map((p, i) => p * Math.log(p / pt[i])));
          const rw = V.row(box), a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Reference</b> P(next)");
          V.bars(a, w.map((x, i) => ({ l: x, v: 100 * pr[i], c: C.blue })), { unit: "%", digits: 2, max: 100 });
          V.html(b, "<b>Your engine</b> P(next)");
          V.bars(b, w.map((x, i) => ({ l: x, v: 100 * pt[i], c: C.orange })), { unit: "%", digits: 2, max: 100 });
          V.kv(box, [["max |Δ logit|", V.f(Math.max(...ref.map((v, i) => Math.abs(v - tst[i]))), 3)], ["cosine(logits)", (dot / (na * nb)).toFixed(6)],
            ["top-1 / top-5 agree", (t5r[0] === t5t[0] ? "yes" : "NO") + " / " + t5r.filter(i => t5t.indexOf(i) >= 0).length + " of 5"], ["KL(ref ‖ test)", kl.toExponential(1) + " nats"]]);
        }
      },
      {
        t: "Determinism and batch invariance",
        say: "Floating-point addition is not associative. Change the reduction order (split-K, batch size, atomics) and the last bits change.",
        steps: 2,
        v: (box, s, V) => {
          const r = rnd(3), xs = Array.from({ length: 256 }, () => gauss(r));
          let seq = 0; xs.forEach(v => { seq = bf16(seq + v); });
          const parts = [0, 1, 2, 3].map(p => { let a = 0; xs.slice(p * 64, p * 64 + 64).forEach(v => { a = bf16(a + v); }); return a; });
          const split = bf16(bf16(parts[0] + parts[1]) + bf16(parts[2] + parts[3]));
          const exact = sum(xs);
          V.grid(box, 2, 32, (rr, c) => ({ c: rr === 0 ? C.blue : [C.green, C.orange, C.purple, C.pink][Math.floor(c / 8)], o: rr === 1 && s === 0 ? 0.25 : 1 }),
            { rowLabels: ["batch 1: one chain", "batch 8: split-K × 4"], cell: 14, gap: 1, caption: "same 256 numbers (32 cells drawn), summed in BF16 in two orders" });
          V.kv(box, [["exact (FP64)", exact.toFixed(5)], ["sequential, BF16", seq.toFixed(5)], ["split-K × 4, BF16", s ? split.toFixed(5) : "?"],
            ["difference", s ? V.f(Math.abs(seq - split), 4) + " — same prompt, different batch → different logits" : "?"]]);
          if (s >= 1) V.callout(box, "Real kernels accumulate in FP32 so gaps are smaller, but nonzero. <b>Batch-invariant</b> kernels fix the reduction order regardless of batch size, at some speed cost.", "ok");
        }
      },
      {
        t: "Text diverges on near-ties — that's not a bug",
        say: "Two correct engines can produce different greedy text when the top-2 logits are nearly tied. Compare logits and margins, not text.",
        steps: 2,
        v: (box, s, V) => {
          const base = ["The", " answer", " is", " simple", ":"], a = [" first", ",", " check"], b = [" start", " by", " checking"];
          V.tokens(box, base.map(t => ({ t, c: C.gray })).concat(a.map((t, i) => ({ t, c: C.blue, on: i === 0 }))));
          V.tokens(box, base.map(t => ({ t, c: C.gray })).concat(b.map((t, i) => ({ t, c: C.orange, on: i === 0 }))));
          const m = [3.1, 2.4, 4.0, 1.8, 2.7, 0.004, 1.9, 2.2];
          if (s >= 1) V.bars(box, m.map((v, i) => ({ l: "step " + (i + 1), v, c: v < 0.01 ? C.red : C.green, note: v < 0.01 ? "near-tie → flip" : "" })), { unit: "top-2 margin (logit)", digits: 3 });
          V.callout(box, s ? "At step 6 the top-2 margin is 0.004, below BF16 noise (~0.01–0.05 on logits of ~10). Either choice is 'correct'. Gate on per-step logits, not on the text."
            : "Both outputs are identical for 5 tokens, then differ. Bug? Look at the margin first.", s ? "ok" : "key");
        }
      },
      {
        t: "Lab: is this difference noise or a bug?",
        say: "Pick dtype and depth, then enter the 1 − cosine you measured. The rule of thumb tells you if it's within the dtype's noise floor.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "dt", l: "Test dtype (reference is FP32)", v: "bf16", opts: [["fp32", "FP32"], ["fp16", "FP16"], ["bf16", "BF16"], ["fp8", "FP8 E4M3"]] },
            { id: "L", l: "Layers", min: 1, max: 128, step: 1, v: 32 },
            { id: "x", l: "Measured 1 − cosine = 10^x, x =", min: -12, max: -0.5, step: 0.1, v: -4 }
          ], (x, out) => {
            const u = UNIT[x.dt][0], rel = u * Math.sqrt(x.L), floor = Math.max(1e-15, 0.5 * rel * rel);
            const obs = Math.pow(10, x.x), ratio = obs / floor;
            const verdict = ratio <= 3 ? ["within noise ✓", "ok"] : ratio <= 30 ? ["suspicious — check top-1 agreement and per-layer trend", "key"] : ["bug-level difference ✗ — bisect", "warn"];
            V.kv(out, [["unit roundoff u (" + UNIT[x.dt][1] + ")", u.toExponential(2)], ["expected rel. error ≈ u·√layers", rel.toExponential(2)],
              ["noise floor 1 − cos ≈ ½·rel²", floor.toExponential(1) + " (cos " + (1 - floor).toFixed(Math.min(12, Math.ceil(nines(floor)) + 1)) + ")"],
              ["measured / floor", V.f(ratio, ratio < 10 ? 2 : 0) + "×"]]);
            V.bars(out, [{ l: "noise floor", v: nines(floor), c: C.gray }, { l: "your gate (10× floor)", v: nines(10 * floor), c: C.blue }, { l: "measured", v: nines(obs), c: ratio <= 3 ? C.green : ratio <= 30 ? C.yellow : C.red }],
              { unit: "nines", digits: 1, max: 15 });
            V.callout(out, verdict[0] + ". (Rule of thumb only — calibrate the gate on your model by comparing a known-good build.)", verdict[1]);
          });
        }
      },
      {
        t: "Symptom → suspect: the bug catalogue",
        say: "Where the divergence appears tells you which code path to read first.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Garbage from token 1", c: C.red, items: ["Weight layout [out, in] / missing transpose", "RoPE pairing (interleaved vs half-split)", "Wrong GQA head → KV-head mapping", "Missing causal mask"], foot: "prefill already wrong" },
            { h: "Prefill OK, decode wrong", c: C.orange, items: ["KV written to the wrong slot", "Position id of the new token", "Length mask over cached span", "Decode attention kernel"], foot: "bisect the decode path only" },
            { h: "Only wrong at batch > 1", c: C.purple, items: ["Padding leaking across sequences", "Per-sequence offsets in packed batches", "Block-table indexing (paged KV)"], foot: "compare batch 1 vs 8, same prompt" },
            { h: "Only long prompts", c: C.blue, items: ["rope_scaling (YaRN / Llama-3.1 factors)", "Sliding-window boundary", "Overflow in FP16 accumulators"], foot: "sweep prompt length" }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Prefill logits match HF, but generation diverges at the first decode step. Where do you look first?", opts: ["Weight loading", "The tokenizer", "Decode path: KV slot index, new token's position id, length mask, decode kernel", "The sampler's temperature"], a: 2,
        why: "Prefill proves the weights and prefill math. Only code used exclusively in decode can explain it." },
      { q: "BF16 keeps 8 significant bits; max relative rounding error is 2⁻⁸. In percent?", num: 0.39, tol: 0.02, unit: "%",
        why: "2⁻⁸ = 0.00390625 = 0.39%. That's why BF16 tolerances are ~1e-2 relative, not 1e-5." },
      { q: "Two engines give identical text for 40 tokens, then differ. Best next step?", opts: ["Declare a bug in the newer engine", "Check the top-2 logit margin at the divergence step", "Increase temperature", "Switch to FP32 everywhere and stop"], a: 1,
        why: "A near-tie (margin below dtype noise) flips under different rounding. That's benign. Compare logits, not text." },
      { q: "Same prompt gives slightly different logits at batch 1 vs batch 8. Most likely cause?", opts: ["A KV-cache bug", "Batch-size-dependent kernel choice changes reduction order", "Random weights", "Tokenizer nondeterminism"], a: 1,
        why: "Different tile/split-K choices per batch size change summation order. Batch-invariant kernels remove this." }
    ],
    build: {
      task: "Build a per-layer diff harness: an FP64 reference vs an FP16/FP32 'engine', with an optional injected bug, reporting per-layer cosine, first divergence and top-1/top-5 agreement. Then show reduction-order nondeterminism.",
      steps: [
        "Make a tiny residual 'model' (6 layers, tanh MLP) and a forward() that returns every layer's hidden state and the logits.",
        "Run the reference in float64 and the test in float32/float16; optionally permute a weight in one layer to simulate a RoPE/layout bug.",
        "Compute cosine per layer, the first layer below the gate, and top-1 / top-5 agreement on logits.",
        "Sum the same float32 vector sequentially vs split into 8 chunks and print the difference."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
D, NL, VOC = 64, 6, 100
Ws = [rng.standard_normal((D, D)) / np.sqrt(D) for _ in range(NL)]
Wout = rng.standard_normal((D, VOC))

def forward(x, dtype, bug_layer=None):
    hs, h = [], x.astype(dtype)
    for i, W in enumerate(Ws):
        W = W.astype(dtype)
        if i == bug_layer:                                   # simulate a pairing/layout bug
            W = np.concatenate([W[:, D // 2:], W[:, :D // 2]], 1)
        h = (h + np.tanh(h @ W)).astype(dtype)
        hs.append(h.astype(np.float64))
    return hs, hs[-1] @ Wout

def cos(a, b):
    return float((a * b).sum() / (np.linalg.norm(a) * np.linalg.norm(b)))

def compare(name, dtype, bug=None, gate=0.999):
    x = rng.standard_normal((8, D))
    ref_h, ref_l = forward(x, np.float64)
    tst_h, tst_l = forward(x, dtype, bug)
    cs = [cos(a, b) for a, b in zip(ref_h, tst_h)]
    first = next((i for i, c in enumerate(cs) if c < gate), None)
    top1 = np.mean(ref_l.argmax(1) == tst_l.argmax(1))
    top5 = np.mean([len(set(np.argsort(-r)[:5]) & set(np.argsort(-t)[:5])) / 5 for r, t in zip(ref_l, tst_l)])
    print(f"{name:14} 1-cos/layer {np.array2string(1 - np.array(cs), precision=1)} first bad: {first} top1 {top1:.2f} top5 {top5:.2f}")

compare("fp32", np.float32)
compare("fp16", np.float16)
compare("fp16 + bug@L3", np.float16, bug=3)

a = rng.standard_normal(4096).astype(np.float32)
seq = np.float32(0)
for v in a:
    seq = np.float32(seq + v)
split = np.float32(sum(np.sum(c, dtype=np.float32) for c in np.split(a, 8)))
print("sequential", seq, "| split-K x8", split, "| diff", float(seq) - float(split))`,
      check: "fp32 and fp16 report first bad: None with tiny 1 − cos; the bug run reports first bad: 3 and lower top-1/top-5; the two float32 sums differ in the last digits."
    },
    misc: [
      "Choose the reference carefully. FP32 HF is the gold standard for 'is my math right'. Same-dtype HF (BF16) tells you whether your differences are larger than another BF16 implementation's. Compare your engine to both: if FP32-vs-BF16-HF shows 4.5 nines and you show 4.4, you're fine.",
      "Metric choice: cosine is blind to a global scale error (e.g. a wrong softmax scale shows up as cos ≈ 1 on some tensors), so pair it with a relative-norm check ‖a − b‖ / ‖a‖. Max-abs diff is dominated by outlier channels (LLMs have massive activations in a few dims), so report it per tensor with the max value for context. For logits, KL(p_ref‖p_test) per position and top-1 agreement over many positions are the gating metrics.",
      "Benign nondeterminism sources: atomicAdd in split-K or attention backward-style reductions; different kernels chosen per batch size or sequence length (cuBLAS heuristics, FlashAttention split-KV in decode); multi-GPU all-reduce order; prefix-cache hits that change the prefill chunking. Batch-invariant modes (fixed tile sizes, no split-K, deterministic all-reduce) give bit-identical outputs for the same request regardless of co-batched traffic. That matters for RL rollouts and reproducible evals.",
      "Make it CI: 20 fixed prompts × batch 1 and 8 × prefill and 16 decode steps. Gate on per-layer cosine, top-5 overlap and KL, with thresholds calibrated per dtype. Store the reference activations as safetensors (topic F11) so CI doesn't need to rerun HF."
    ]
  };
})();
