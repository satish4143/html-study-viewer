// Animated "one string through an LLM" walkthrough.
// Runs a genuinely computed toy transformer (d=8, 4 layers, 1 head) so every number shown is consistent,
// and pairs each step with the real-scale shapes of Llama-3-8B.
(function () {
  "use strict";
  const root = document.getElementById("tab-flow");
  if (!root) return;

  // ── toy model ─────────────────────────────────────────
  const D = 8, FF = 16, NL = 4, MAXTOK = 10;
  const SCRIPT = [" mat", ".", "<eos>"];
  const EXTRA = [" mat", " rug", " floor", " sofa", " dog", " bed", ".", ",", "<eos>"];
  const DEFAULT_TEXT = "The cat sat on the";

  function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const mat = (seed, rows, cols, scale) => { const r = rng(seed); return Array.from({ length: rows }, () => Array.from({ length: cols }, () => randn(r) * scale)); };
  const mv = (x, W) => W[0].map((_, j) => x.reduce((s, xi, i) => s + xi * W[i][j], 0));
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const rms = x => { const m = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-6); return x.map(v => v / m); };
  const silu = x => x / (1 + Math.exp(-x));
  const softmax = (x, T = 1) => { const m = Math.max(...x); const e = x.map(v => Math.exp((v - m) / T)); const s = e.reduce((a, b) => a + b, 0); return e.map(v => v / s); };
  function rope(v, pos) {
    const o = v.slice();
    for (let i = 0; i < v.length; i += 2) {
      const th = pos * Math.pow(10000, -i / v.length), c = Math.cos(th), s = Math.sin(th);
      o[i] = v[i] * c - v[i + 1] * s; o[i + 1] = v[i] * s + v[i + 1] * c;
    }
    return o;
  }
  const W = Array.from({ length: NL }, (_, l) => ({
    q: mat(101 + l * 10, D, D, 1.4 / Math.sqrt(D)), k: mat(102 + l * 10, D, D, 1.4 / Math.sqrt(D)),
    v: mat(103 + l * 10, D, D, 1 / Math.sqrt(D)), o: mat(104 + l * 10, D, D, 0.7 / Math.sqrt(D)),
    w1: mat(105 + l * 10, D, FF, 1 / Math.sqrt(D)), w3: mat(106 + l * 10, D, FF, 1 / Math.sqrt(D)),
    w2: mat(107 + l * 10, FF, D, 0.7 / Math.sqrt(FF))
  }));
  const emb = tok => mat(hash("E" + tok), 1, D, 1)[0];
  const tokId = tok => tok === "<eos>" ? 128001 : 1000 + hash(tok) % 120000;
  const tokenize = s => (s.match(/\s*[A-Za-z0-9']+|\s*[^\sA-Za-z0-9']/g) || []).map(t => t.replace(/^\s+/, " "));

  // One token through all layers, reading and appending to the KV cache.
  function step(tok, pos, cache) {
    const x0 = emb(tok); let x = x0; const layers = [];
    W.forEach((w, l) => {
      const n = rms(x);
      const q = rope(mv(n, w.q), pos), k = rope(mv(n, w.k), pos), v = mv(n, w.v);
      cache[l].k.push(k); cache[l].v.push(v);
      const wts = softmax(cache[l].k.map(kk => dot(q, kk) / Math.sqrt(D)));
      const att = Array(D).fill(0);
      cache[l].v.forEach((vv, i) => vv.forEach((val, j) => { att[j] += wts[i] * val; }));
      const ao = mv(att, w.o), h = add(x, ao), n2 = rms(h);
      const a = mv(n2, w.w1), b = mv(n2, w.w3), g = a.map((ai, i) => silu(ai) * b[i]);
      const f = mv(g, w.w2), out = add(h, f);
      layers.push({ input: x, n, q, k, v, wts, ao, h, n2, a, b, g, f, out });
      x = out;
    });
    return { x0, layers, h: x };
  }
  function lmHead(h, vocab, target) {
    const n = rms(h);
    const lg = vocab.map(t => dot(n, emb(t)) / Math.sqrt(D) * 2);
    const ti = vocab.indexOf(target);
    const mx = Math.max(...lg.filter((_, i) => i !== ti));
    if (lg[ti] < mx + 1.5) lg[ti] = mx + 1.5;
    return { norm: n, logits: vocab.map((t, i) => ({ t, v: lg[i] })).sort((a, b) => b.v - a.v) };
  }
  function build(text) {
    let toks = tokenize(text);
    const truncated = toks.length > MAXTOK;
    toks = toks.slice(0, MAXTOK);
    if (!toks.length) toks = tokenize(DEFAULT_TEXT);
    const cache = W.map(() => ({ k: [], v: [] }));
    const pre = toks.map((t, i) => step(t, i, cache));
    const vocab = [...new Set([...toks, ...EXTRA])];
    const first = lmHead(pre[pre.length - 1].h, vocab, SCRIPT[0]);
    const decodes = [];
    let pos = toks.length;
    for (let i = 1; i < SCRIPT.length; i++) {
      const s = step(SCRIPT[i - 1], pos, cache);
      decodes.push({ feed: SCRIPT[i - 1], pos, s, head: lmHead(s.h, vocab, SCRIPT[i]), out: SCRIPT[i] });
      pos++;
    }
    return { text: toks.join(""), toks, truncated, pre, first, decodes, vocab, cache };
  }

  // ── DOM helpers ───────────────────────────────────────
  let SPEED = 1;
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "style") e.style.cssText = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    kids.flat(Infinity).forEach(c => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }
  const A = (node, delay) => { node.classList.add("wt-a"); node.style.animationDelay = (delay / SPEED).toFixed(2) + "s"; return node; };
  const lbl = t => t.replace(/^ /, "␣");
  const heat = (v, max = 2) => { const a = Math.min(1, Math.abs(v) / max) * 0.85 + 0.08; return v >= 0 ? `rgba(79,156,249,${a})` : `rgba(242,153,74,${a})`; };
  const fx = v => (v >= 0 ? "" : "−") + Math.abs(v).toFixed(1);
  const pct = v => Math.round(v * 100) + "%";
  function vec(v, delay = 0, stagger = 0.04) {
    return h("div", { class: "wt-vec" }, v.map((x, i) => A(h("span", { class: "wt-c", style: "background:" + heat(x), title: x.toFixed(4) }, fx(x)), delay + i * stagger)));
  }
  const chip = (t, cls = "") => h("span", { class: "wt-tok " + cls }, lbl(t));
  const arrow = (delay, txt = "→") => A(h("span", { class: "wt-arrow" }, txt), delay);
  const shape = s => h("span", { class: "wt-shape" }, s);
  const sub = (txt, delay) => A(h("div", { class: "wt-sub" }, txt), delay);
  function bars(items, opts = {}) {
    const vals = items.map(i => i.v), min = opts.min != null ? opts.min : Math.min(...vals), max = Math.max(...vals);
    return h("div", { class: "wt-bars" }, items.map((it, i) => {
      const w = max === min ? 1 : (it.v - min) / (max - min);
      const pick = it.t === opts.pick;
      return A(h("div", { class: "wt-barrow" + (pick ? " pick" : "") },
        h("span", { class: "wt-barlbl" }, lbl(it.t)),
        h("span", { class: "wt-bartrack" }, h("span", { class: "wt-bar", style: `width:${Math.max(2, w * 100)}%;animation-delay:${((opts.delay || 0) + i * 0.08) / SPEED}s` })),
        h("span", { class: "wt-barval" }, opts.fmt ? opts.fmt(it.v) : it.v.toFixed(2))), (opts.delay || 0) + i * 0.08);
    }));
  }

  // ── state ─────────────────────────────────────────────
  let T = build(DEFAULT_TEXT), stage = 0, playing = false, timer = null, temp = 1;
  const nT = () => T.toks.length;

  // ── stages ────────────────────────────────────────────
  const STAGES = [
    { id: "input", rail: "Text", phase: "in", ms: 5000 },
    { id: "tok", rail: "Tokens", phase: "pre", ms: 7000 },
    { id: "emb", rail: "Embeddings", phase: "pre", ms: 8000 },
    { id: "attn", rail: "Layer 1 · attention", phase: "pre", ms: 13000 },
    { id: "ffn", rail: "Layer 1 · FFN", phase: "pre", ms: 10000 },
    { id: "layers", rail: "Layers 2 … N", phase: "pre", ms: 9000 },
    { id: "head", rail: "LM head", phase: "pre", ms: 8000 },
    { id: "sample", rail: "Sample", phase: "pre", ms: 8000 },
    { id: "dec0", rail: "Decode 1", phase: "dec", ms: 12000 },
    { id: "dec1", rail: "Decode 2", phase: "dec", ms: 10000 },
    { id: "done", rail: "Output", phase: "out", ms: 12000 }
  ];

  // KV columns filled per layer and the number of generated tokens visible, for each stage.
  function kvState(id) {
    const t = nT(), full = Array(NL).fill(t);
    switch (id) {
      case "input": case "tok": case "emb": return { fill: Array(NL).fill(0), fresh: [] };
      case "attn": case "ffn": return { fill: [t, 0, 0, 0], fresh: id === "attn" ? [[0, -1]] : [] };
      case "layers": return { fill: full, fresh: [[1, -1], [2, -1], [3, -1]] };
      case "head": case "sample": return { fill: full, fresh: [] };
      case "dec0": return { fill: Array(NL).fill(t + 1), fresh: W.map((_, l) => [l, t]) };
      default: return { fill: Array(NL).fill(t + 2), fresh: id === "dec1" ? W.map((_, l) => [l, t + 1]) : [] };
    }
  }
  const genCount = id => ({ sample: 1, dec0: 2, dec1: 3, done: 3 })[id] || 0;

  const R = {
    name: "Llama-3-8B", vocab: "128,256", d: "4,096", L: 32, qh: 32, kvh: 8, hd: 128, ff: "14,336"
  };

  function stageInput() {
    const n = [...T.text].length, bytes = new TextEncoder().encode(T.text).length;
    return {
      title: "1 · The input is just a string",
      viz: h("div", null,
        h("div", { class: "wt-big" }, "“", h("span", { class: "wt-type", style: `--n:${n};animation-duration:${1.6 / SPEED}s` }, T.text), "”"),
        sub(`${n} characters · ${bytes} UTF-8 bytes`, 1.8),
        A(h("div", { class: "wt-callout" }, "A neural network can only multiply numbers. Step 1 is turning this text into numbers the model knows."), 2.3)),
      io: ["text: “" + T.text + "”", "same text (nothing computed yet)"],
      real: ["Prompts are usually chat-templated first: system prompt + special tokens + user text.", "Long system prompts shared by many users are what prefix caching (M3) saves."],
      topics: ["F1", "M3"]
    };
  }
  function stageTok() {
    const row = h("div", { class: "wt-tokrow" }, T.toks.map((t, i) => A(h("div", { class: "wt-tokcol" }, chip(t), h("div", { class: "wt-id" }, "id " + tokId(t))), 0.3 + i * 0.35)));
    return {
      title: "2 · Tokenizer: text → token IDs",
      viz: h("div", null,
        h("div", { class: "wt-big small" }, "“" + T.text + "”"), arrow(0.1, "↓ split into vocabulary pieces"), row,
        sub(shape(`IDs: [${nT()}]  (int32)`), 0.5 + nT() * 0.35),
        A(h("div", { class: "wt-callout" }, "␣ marks a leading space — it is part of the token. “The” and “␣the” are different tokens with different IDs. Toy split is word-level; real BPE also splits rare words into pieces."), 0.9 + nT() * 0.35)),
      io: ["string", `${nT()} token IDs  → shape [${nT()}]`],
      real: [`${R.name}: BPE vocabulary of ${R.vocab} tokens.`, "≈ 0.75 English words per token; code and non-English text use more tokens.", "IDs shown here are illustrative, not real Llama IDs."],
      topics: ["F2"]
    };
  }
  function stageEmb() {
    const head = h("div", { class: "wt-embrow head" }, h("span"), h("span"), h("span"), h("div", { class: "wt-vec" }, Array.from({ length: D }, (_, i) => h("span", { class: "wt-c hd" }, "d" + i))));
    const rows = T.toks.map((t, i) => h("div", { class: "wt-embrow" },
      A(chip(t), 0.2 + i * 0.3), A(h("span", { class: "wt-id" }, "#" + tokId(t)), 0.3 + i * 0.3), arrow(0.4 + i * 0.3, "→ row"), vec(T.pre[i].x0, 0.5 + i * 0.3)));
    return {
      title: "3 · Embedding lookup: each ID picks one row of a table",
      viz: h("div", null, head, rows,
        sub(shape(`X: [${nT()} × ${D}]   (real: [${nT()} × ${R.d}])`), 0.8 + nT() * 0.3),
        A(h("div", { class: "wt-legend" }, h("span", { class: "sw pos" }), "positive ", h("span", { class: "sw neg" }), "negative  — hover a cell for the exact value"), 1 + nT() * 0.3)),
      io: [`IDs [${nT()}]`, `vectors [${nT()} × d]  (d = ${D} toy, ${R.d} real)`],
      real: [`Table: ${R.vocab} × ${R.d} ≈ 525M params ≈ 1.05 GB in BF16.`, "It is a lookup, not a matmul — almost free.", "Position isn't added here; Llama adds it inside attention with RoPE."],
      topics: ["F1", "F5"]
    };
  }
  function grid(rowsArr, labels, delay, title, kvTag) {
    return A(h("div", { class: "wt-mat" },
      h("div", { class: "wt-mattitle" }, title, kvTag ? h("span", { class: "wt-kvtag" }, "→ KV cache L1") : null),
      rowsArr.map((r, i) => h("div", { class: "wt-matrow" }, h("span", { class: "wt-rl" }, lbl(labels[i])), vec(r, delay + i * 0.15, 0.015)))), delay);
  }
  function stageAttn() {
    const L0 = T.pre.map(p => p.layers[0]), t = nT();
    const qkv = h("div", { class: "wt-qkv" },
      grid(L0.map(l => l.q), T.toks, 0.3, "Q = norm(x)·Wq  (+RoPE)"),
      grid(L0.map(l => l.k), T.toks, 0.6, "K = norm(x)·Wk  (+RoPE)", true),
      grid(L0.map(l => l.v), T.toks, 0.9, "V = norm(x)·Wv", true));
    const start = 1.6 + t * 0.15;
    const att = h("table", { class: "wt-att" },
      h("tr", null, h("th", { class: "corner" }, "query ↓ / key →"), T.toks.map(k => h("th", null, lbl(k)))),
      L0.map((l, i) => h("tr", null, h("th", null, lbl(T.toks[i])), T.toks.map((_, j) => j <= i
        ? A(h("td", { style: `background:rgba(39,174,96,${0.1 + l.wts[j] * 0.85})`, title: l.wts[j].toFixed(4) }, pct(l.wts[j])), start + i * 0.35 + j * 0.06)
        : A(h("td", { class: "mask" }, "–"), start + i * 0.35)))));
    const last = L0[t - 1].wts, best = last.indexOf(Math.max(...last));
    return {
      title: "4 · Layer 1, attention: every token looks back at earlier tokens",
      viz: h("div", null,
        A(h("div", { class: "wt-steph" }, "① RMSNorm each row, then three matmuls make Q, K, V"), 0.1), qkv,
        A(h("div", { class: "wt-steph" }, "② weights = softmax(Q·Kᵀ / √d) with a causal mask (no peeking ahead)"), start - 0.2),
        h("div", { class: "wt-attwrap" }, att),
        A(h("div", { class: "wt-steph" }, "③ out = weights · V → ·Wo → add back to x (residual)"), start + t * 0.35 + 0.3),
        A(h("div", { class: "wt-callout" }, `Last row: “${lbl(T.toks[t - 1])}” puts ${pct(last[best])} of its attention on “${lbl(T.toks[best])}”. K and V of every token are saved in the KV cache so later tokens never recompute them.`), start + t * 0.35 + 0.7)),
      io: [`x [${t} × d]`, `x + attention [${t} × d], and K,V [${t} × d] written to cache`],
      real: [`${R.qh} query heads, ${R.kvh} KV heads (GQA), head_dim ${R.hd}.`, "Wq 4096×4096, Wk/Wv 4096×1024 — GQA makes K,V 4× smaller.", "KV written per token per layer: 2 × 8 × 128 × 2 B = 4 KiB.", "Prefill attention is O(T²): long prompts get expensive (FlashAttention, K2)."],
      topics: ["F3", "F4", "M1", "K2"]
    };
  }
  function stageFFN() {
    const t = nT(), l = T.pre[t - 1].layers[0];
    const row = (label, v, d, note) => A(h("div", { class: "wt-flowrow" }, h("span", { class: "wt-fl" }, label), vec(v, d, 0.02), note ? h("span", { class: "wt-fn" }, note) : null), d);
    return {
      title: "5 · Layer 1, feed-forward (FFN): each token is transformed on its own",
      viz: h("div", null,
        sub(`Following the last token “${lbl(T.toks[t - 1])}”; every position does the same in parallel.`, 0),
        row("x (layer input)", l.input, 0.2),
        row("+ attention out", l.h, 0.8, "residual: x + attn"),
        row("RMSNorm", l.n2, 1.4),
        row("a = ·W1", l.a, 2.0, `widen ${D}→${FF}`),
        row("b = ·W3", l.b, 2.6),
        row("SiLU(a) ⊙ b", l.g, 3.2, "gate (SwiGLU)"),
        row("f = ·W2", l.f, 3.8, `shrink ${FF}→${D}`),
        row("layer 1 output", l.out, 4.4, "residual: h + f"),
        A(h("div", { class: "wt-callout" }, "Attention mixes information between tokens; the FFN processes each token alone and holds most of the model's knowledge (and weights)."), 5)),
      io: [`[${t} × d]`, `[${t} × d] — same shape out as in, so layers can stack`],
      real: [`SwiGLU: ${R.d} → ${R.ff} → ${R.d}, three matrices ≈ 176M params per layer.`, "FFN is about 2/3 of all weights — and of the bytes read every decode step.", "MoE models (F9) replace this FFN with many experts and use only a few per token."],
      topics: ["F5", "F9"]
    };
  }
  function stageLayers() {
    const t = nT(), p = T.pre[t - 1];
    const rows = [h("div", { class: "wt-flowrow" }, h("span", { class: "wt-fl" }, "embedding"), vec(p.x0, 0.1, 0.02))];
    p.layers.forEach((l, i) => {
      if (i === NL - 1) rows.push(A(h("div", { class: "wt-dots" }, `⋮   (${R.name} has ${R.L} layers; this toy has ${NL})`), 0.4 + i * 0.6));
      rows.push(A(h("div", { class: "wt-flowrow" },
        h("span", { class: "wt-fl" }, i === NL - 1 ? `Layer ${i + 1} (= N)` : `Layer ${i + 1}`),
        vec(l.out, 0.5 + i * 0.6, 0.02),
        h("span", { class: "wt-fn" }, h("span", { class: "wt-mini" }, "attn"), h("span", { class: "wt-mini" }, "FFN"), h("span", { class: "wt-kvtag" }, `K,V → L${i + 1}`))), 0.5 + i * 0.6));
    });
    return {
      title: "6 · Layers 2 … N: the same block, repeated",
      viz: h("div", null, sub(`Hidden vector of “${lbl(T.toks[t - 1])}” after each layer. All ${t} positions flow through every layer.`, 0), rows,
        A(h("div", { class: "wt-callout" }, "Each layer has its own weights and its own slice of KV cache. Only the last position's final vector is needed to predict the next token — but every position's K,V is kept."), 0.6 + NL * 0.6)),
      io: [`[${t} × d] from layer 1`, `[${t} × d] final hidden states`],
      real: [`${R.L} layers × ≈ 218M params ≈ 7B of the 8B params.`, `KV per token = 32 layers × 4 KiB = 128 KiB → 8K-token context ≈ 1 GiB.`, "In prefill all T tokens go through as one big matmul — that is why prefill is compute-bound."],
      topics: ["F5", "F6", "M1"]
    };
  }
  function stageHead() {
    const t = nT();
    return {
      title: "7 · Final norm + LM head: one score (logit) per vocabulary token",
      viz: h("div", null,
        h("div", { class: "wt-flowrow" }, h("span", { class: "wt-fl" }, `h of “${lbl(T.toks[t - 1])}”`), vec(T.pre[t - 1].h, 0.1, 0.02)),
        A(h("div", { class: "wt-flowrow" }, h("span", { class: "wt-fl" }, "RMSNorm"), vec(T.first.norm, 0.6, 0.02)), 0.6),
        arrow(1.1, `↓ × LM head [${D} × ${T.vocab.length}]  (real [${R.d} × ${R.vocab}])`),
        A(h("div", { class: "wt-steph" }, "logits (raw scores, any real number):"), 1.3),
        bars(T.first.logits.slice(0, 10), { delay: 1.5 })),
      io: ["last hidden vector [d]", `logits [vocab] — ${T.vocab.length} toy, ${R.vocab} real`],
      real: [`LM head ${R.d} × ${R.vocab} ≈ 525M params.`, "Logits per sequence ≈ 0.5 MB in FP32.", "Toy vocab is tiny and the head is nudged so the demo continues “␣mat . <eos>” — weights are random."],
      topics: ["F1", "F7"]
    };
  }
  function probs(logits, T_) { const p = softmax(logits.map(l => l.v), T_); return logits.map((l, i) => ({ t: l.t, v: p[i] })); }
  function stageSample() {
    const holder = h("div");
    const draw = () => {
      holder.innerHTML = "";
      holder.append(bars(probs(T.first.logits, temp).slice(0, 8), { pick: SCRIPT[0], min: 0, fmt: pct, delay: 0.1 }));
    };
    draw();
    const slider = h("input", { type: "range", min: "0.2", max: "2", step: "0.1", value: String(temp) });
    const tv = h("b", null, temp.toFixed(1));
    slider.addEventListener("input", () => { temp = Number(slider.value); tv.textContent = temp.toFixed(1); draw(); });
    return {
      title: "8 · Sample: logits → probabilities → one token",
      viz: h("div", null,
        h("div", { class: "row wt-temp" }, "temperature ", slider, tv, h("span", { class: "muted" }, " (low = confident, high = random)")),
        A(h("div", { class: "wt-steph" }, "p = softmax(logits / temperature)"), 0), holder,
        A(h("div", { class: "wt-out" }, "first output token: ", chip(SCRIPT[0], "gen big"), h("span", { class: "wt-badge" }, "⏱ TTFT — streamed to the user now")), 1.2),
        A(h("div", { class: "wt-callout" }, "Prefill is finished. Everything from here on is decode: one token per step, fed back in."), 1.6)),
      io: [`logits [${T.vocab.length}]`, `1 token ID → “${lbl(SCRIPT[0])}”`],
      real: ["Knobs: temperature, top-k, top-p, min-p, repetition penalty, grammar masks (JSON).", "Greedy = always the argmax; same input → same output.", "TTFT = queueing + prefill + this first sample."],
      topics: ["F7", "F8"]
    };
  }
  function stageDecode(k) {
    const d = T.decodes[k], t = nT(), l0 = d.s.layers[0], ctx = [...T.toks, ...SCRIPT.slice(0, k + 1)];
    const cols = h("div", { class: "wt-kvread" }, ctx.map((tok, i) => {
      const isNew = i === ctx.length - 1;
      return A(h("div", { class: "wt-kvcol" + (isNew ? " new" : "") },
        h("div", { class: "wt-vbar" }, h("span", { style: `height:${Math.max(4, l0.wts[i] * 100)}%;animation-delay:${(1.4 + i * 0.08) / SPEED}s` })),
        h("div", { class: "wt-vpct" }, pct(l0.wts[i])),
        chip(tok, i >= t ? "gen" : ""),
        h("div", { class: "wt-id" }, isNew ? "new K,V" : "cached")), 1.2 + i * 0.08);
    }));
    const eos = d.out === "<eos>";
    return {
      title: `${9 + k} · Decode step ${k + 1}: feed “${lbl(d.feed)}” back in — only ONE token`,
      viz: h("div", null,
        h("div", { class: "wt-embrow" }, A(chip(d.feed, "gen"), 0.1), A(h("span", { class: "wt-id" }, "#" + tokId(d.feed) + " · pos " + d.pos), 0.2), arrow(0.3, "→ embed"), vec(d.s.x0, 0.4)),
        A(h("div", { class: "wt-steph" }, `Layer 1: the new Q is compared with ${ctx.length - 1} cached K's + its own new K`), 1),
        cols,
        A(h("div", { class: "wt-steph" }, `Layers 2 … N do the same, each reading its own cache row. Then norm → LM head:`), 2.2),
        bars(probs(d.head.logits, 1).slice(0, 5), { pick: d.out, min: 0, fmt: pct, delay: 2.4 }),
        A(h("div", { class: "wt-out" }, "next token: ", chip(d.out, "gen big"), eos ? h("span", { class: "wt-badge stop" }, "■ stop token — generation ends") : h("span", { class: "wt-badge" }, "TPOT — one decode step")), 3),
        A(h("table", { class: "wt-cmp" },
          h("tr", null, h("th"), h("th", null, "Prefill"), h("th", null, "Decode (this step)")),
          h("tr", null, h("td", null, "tokens in"), h("td", null, String(t)), h("td", null, "1")),
          h("tr", null, h("td", null, "matmul"), h("td", null, `[${t} × d] · W`), h("td", null, "[1 × d] · W")),
          h("tr", null, h("td", null, "KV cache"), h("td", null, `write ${t}`), h("td", null, `read ${ctx.length - 1}, write 1`)),
          h("tr", null, h("td", null, "bottleneck"), h("td", null, "compute (long prompts)"), h("td", null, "memory bandwidth"))), 3.4)),
      io: [`1 token “${lbl(d.feed)}” + KV cache (${ctx.length - 1} positions)`, `1 token “${lbl(d.out)}”; cache grows to ${ctx.length}`],
      real: ["Each step reads ALL ~16 GB of weights for one token.", "H100 3.35 TB/s ÷ 16 GB ⇒ ≤ ~200 tok/s at batch 1 (H2).", "Batching many users reuses each weight read — continuous batching (S2).", "Without the KV cache every step would redo the whole prefill."],
      topics: ["F6", "H2", "H3", "M2", "S2"]
    };
  }
  function stageDone() {
    const t = nT();
    const seq = h("div", { class: "wt-tokrow" }, T.toks.map((x, i) => A(chip(x), i * 0.05)), SCRIPT.map((x, i) => A(chip(x, x === "<eos>" ? "eos" : "gen"), 0.4 + i * 0.25)));
    const prefMs = Math.max(2 * 8e9 * t / (989e12 * 0.5), 16e9 / 3.35e12) * 1000, decMs = 16e9 / 3.35e12 * 1000;
    const tl = h("div", { class: "wt-tl" },
      A(h("div", { class: "seg pre", style: "flex:2.2" }, `prefill · ${t} token${t > 1 ? "s" : ""} in parallel`), 0.8),
      A(h("div", { class: "seg mark" }, "TTFT"), 1.1),
      A(h("div", { class: "seg dec" }, "decode 1 → “.”"), 1.3),
      A(h("div", { class: "seg dec" }, "decode 2 → <eos>"), 1.5));
    return {
      title: "11 · Output and the whole loop",
      viz: h("div", null, sub("Final sequence (green = generated):", 0), seq,
        A(h("div", { class: "wt-big small" }, "“" + T.text, h("span", { class: "wt-genText" }, SCRIPT.filter(x => x !== "<eos>").join("")), "”"), 1.2),
        A(h("div", { class: "wt-steph" }, "Timeline of one request"), 0.6), tl,
        A(h("div", { class: "wt-loop" }, "text → tokens → embeddings → [ N × (attention + FFN) ] → norm → LM head → logits → sample → token ", h("b", null, "↺ feed back")), 1.9),
        A(h("div", { class: "wt-callout" }, `${R.name} on one H100, batch 1 (rough): prefill of ${t} token${t > 1 ? "s" : ""} ≈ ${prefMs.toFixed(1)} ms (short prompts are still weight-read bound; compute-bound past ~300 tokens). Each decode step ≈ ${decMs.toFixed(1)} ms ⇒ ~200 tok/s ceiling.`), 2.3)),
      io: [`prompt “${T.text}”`, `“${SCRIPT.filter(x => x !== "<eos>").join("")}” streamed token by token`],
      real: ["E2E ≈ TTFT + TPOT · (output tokens − 1).", "Reasoning models emit thousands of output tokens → decode dominates cost.", "The scheduler (S1–S3) runs this loop for hundreds of requests at once."],
      topics: ["F8", "F10", "S1", "S3"]
    };
  }
  const BUILDERS = { input: stageInput, tok: stageTok, emb: stageEmb, attn: stageAttn, ffn: stageFFN, layers: stageLayers, head: stageHead, sample: stageSample, dec0: () => stageDecode(0), dec1: () => stageDecode(1), done: stageDone };

  // ── KV + sequence panel ───────────────────────────────
  function kvPanel(id) {
    const { fill, fresh } = kvState(id), ctx = [...T.toks, ...SCRIPT.slice(0, 2)], cols = Math.max(...fill);
    const isFresh = (l, p) => fresh.some(([fl, fp]) => fl === l && (fp === -1 || fp === p));
    const g = h("div", { class: "wt-kvgrid" },
      h("div", { class: "wt-kvr" }, h("span", { class: "wt-kvl" }), ctx.map((tok, p) => h("span", { class: "wt-kvh" + (p < cols ? "" : " off") }, lbl(tok)))),
      W.map((_, l) => h("div", { class: "wt-kvr" }, h("span", { class: "wt-kvl" }, l === NL - 1 ? `L${l + 1} (N)` : `L${l + 1}`),
        ctx.map((_, p) => {
          if (p >= fill[l]) return h("span", { class: "wt-kvc empty" });
          const c = h("span", { class: "wt-kvc" + (p >= nT() ? " g" : "") + (isFresh(l, p) ? " fresh" : "") }, h("i", { class: "k" }, "K"), h("i", { class: "v" }, "V"));
          if (isFresh(l, p)) A(c, 0.5 + l * 0.15 + (p % 20) * 0.05);
          return c;
        }))));
    const kib = cols * 128;
    return h("div", { class: "wt-kvpanel" },
      h("div", { class: "wt-kvhead" }, h("b", null, "KV cache"), h("span", { class: "muted" }, `  ${cols} positions × ${NL} layers`),
        h("span", { class: "wt-meter" }, `real ${R.name}: ${cols} × 128 KiB = ${kib >= 1024 ? (kib / 1024).toFixed(2) + " MiB" : kib + " KiB"}`)),
      g,
      h("div", { class: "muted wt-kvnote" }, "Rows = layers, columns = token positions. Each cell holds that token's K and V for that layer. Prefill fills whole rows; every decode step adds one column to every row."));
  }
  function seqStrip(id) {
    const n = genCount(id);
    return h("div", { class: "wt-seq" }, h("span", { class: "muted" }, "sequence: "), T.toks.map(t => chip(t)), SCRIPT.slice(0, n).map(t => chip(t, t === "<eos>" ? "eos" : "gen")));
  }

  // ── shell ─────────────────────────────────────────────
  const input = h("input", { type: "text", value: DEFAULT_TEXT, maxlength: "80", class: "wt-input", placeholder: "type a short sentence" });
  const playBtn = h("button", { class: "primary", onclick: () => setPlaying(!playing) }, "▶ Play");
  const speedSel = h("select", { onchange: () => { SPEED = Number(speedSel.value); render(); } },
    [["0.6", "slow"], ["1", "normal"], ["1.6", "fast"]].map(([v, t]) => h("option", { value: v, selected: v === "1" ? "selected" : null }, t)));
  const warn = h("span", { class: "wt-warn" });
  const rail = h("div", { class: "wt-rail" });
  const prog = h("div", { class: "wt-prog" }, h("span"));
  const viz = h("div", { class: "wt-viz panel" }), info = h("div", { class: "wt-info panel" }), bottom = h("div", { class: "wt-bottom" });

  function run() { T = build(input.value.trim() || DEFAULT_TEXT); warn.textContent = T.truncated ? `kept first ${MAXTOK} tokens` : ""; go(0); }
  input.addEventListener("keydown", e => { if (e.key === "Enter") run(); });

  root.append(
    h("h2", null, "One string through an LLM — animated"),
    h("p", { class: "muted" }, "Press Play (or use ← →). Every number is computed live by a tiny real transformer (d = 8, 4 layers, 1 head, random weights); the side panel gives the same step at real scale. Type your own sentence to rerun."),
    h("div", { class: "row wt-ctl" }, input, h("button", { onclick: run }, "Run"), warn,
      h("span", { class: "wt-sp" }),
      h("button", { onclick: () => go(0), title: "restart" }, "⏮"), h("button", { onclick: () => go(stage - 1), title: "previous (←)" }, "◀"),
      playBtn, h("button", { onclick: () => go(stage + 1), title: "next (→)" }, "▶|"), speedSel),
    rail, prog, h("div", { class: "wt-main" }, viz, info), bottom);

  function setPlaying(p) {
    playing = p; playBtn.textContent = p ? "⏸ Pause" : "▶ Play";
    if (p && stage === STAGES.length - 1) { go(0); return; }
    schedule();
  }
  function schedule() {
    clearTimeout(timer);
    const bar = prog.firstChild;
    bar.style.animation = "none"; void bar.offsetWidth;
    if (!playing) { bar.style.width = "0"; return; }
    const ms = STAGES[stage].ms / SPEED;
    bar.style.width = ""; bar.style.animation = `wtProg ${ms}ms linear forwards`;
    timer = setTimeout(() => { if (stage < STAGES.length - 1) go(stage + 1); else setPlaying(false); }, ms);
  }
  function go(i) { stage = Math.max(0, Math.min(STAGES.length - 1, i)); render(); }
  function render() {
    const st = STAGES[stage], s = BUILDERS[st.id]();
    rail.innerHTML = "";
    let lastPhase = null;
    STAGES.forEach((x, i) => {
      if (x.phase !== lastPhase) {
        const name = { in: "input", pre: "PREFILL — whole prompt at once", dec: "DECODE — one token per step", out: "output" }[x.phase];
        rail.append(h("span", { class: "wt-phase " + x.phase }, name)); lastPhase = x.phase;
      }
      rail.append(h("button", { class: "wt-r " + x.phase + (i === stage ? " on" : i < stage ? " done" : ""), onclick: () => go(i) }, x.rail));
    });
    viz.innerHTML = ""; viz.append(h("h3", null, s.title), s.viz);
    info.innerHTML = "";
    info.append(
      h("div", { class: "wt-io" }, h("div", null, h("b", null, "IN  "), s.io[0]), h("div", null, h("b", null, "OUT "), s.io[1])),
      h("div", { class: "lbl" }, `At real scale (${R.name})`), h("ul", null, s.real.map(r => h("li", null, r))),
      h("div", { class: "lbl" }, "Revise these topics"),
      h("div", null, s.topics.map(c => h("button", { class: "linkchip", onclick: () => window.openTopic && window.openTopic(c) }, c))));
    bottom.innerHTML = ""; bottom.append(seqStrip(st.id), kvPanel(st.id));
    schedule();
  }

  document.addEventListener("keydown", e => {
    if (!root.classList.contains("active")) return;
    const ov = document.getElementById("overlay");
    if (ov && ov.classList.contains("open")) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === "ArrowRight") go(stage + 1);
    else if (e.key === "ArrowLeft") go(stage - 1);
    else if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
  });

  document.head.append(h("style", null, `
#tab-flow h3{margin:0 0 10px}
.wt-ctl{flex-wrap:wrap;gap:6px;margin-bottom:10px}.wt-sp{flex:1}
.wt-input{flex:0 1 320px;background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:6px 10px}
.wt-warn{color:var(--warn);font-size:13px}
.wt-rail{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:6px}
.wt-phase{font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin:0 2px 0 8px}
.wt-phase.pre{color:#4f9cf9}.wt-phase.dec{color:#27ae60}
.wt-r{font-size:13px;padding:4px 10px;border-radius:999px}
.wt-r.done{opacity:.75}.wt-r.on{background:var(--accent);border-color:var(--accent);color:#fff}
.wt-r.dec.on{background:#27ae60;border-color:#27ae60}
.wt-prog{height:3px;background:var(--panel2);border-radius:2px;margin-bottom:12px;overflow:hidden}
.wt-prog span{display:block;height:100%;width:0;background:var(--accent)}
@keyframes wtProg{from{width:0}to{width:100%}}
.wt-main{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(240px,1fr);gap:14px;align-items:start}
@media(max-width:900px){.wt-main{grid-template-columns:1fr}}
.wt-viz{min-height:420px;overflow-x:auto}
.wt-info .lbl{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:12px 0 4px}
.wt-info ul{margin:0;padding-left:18px;font-size:14px}.wt-info li{margin-bottom:4px}
.wt-io{font-family:Consolas,monospace;font-size:13px;background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:8px 10px}
.wt-io b{color:var(--accent)}
@keyframes wtIn{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}
@keyframes wtGlow{0%{box-shadow:0 0 0 0 rgba(39,174,96,.8)}100%{box-shadow:0 0 0 9px rgba(39,174,96,0)}}
@keyframes wtBar{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes wtGrowY{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes wtType{from{width:0}to{width:calc(var(--n)*1ch)}}
@keyframes wtBlink{50%{border-color:transparent}}
@keyframes wtPulse{0%,100%{opacity:.55}50%{opacity:1}}
.wt-a{animation:wtIn .45s ease both}
.wt-big{font:600 26px/1.4 Consolas,monospace;margin:18px 0 6px}.wt-big.small{font-size:17px;margin:4px 0}
.wt-type{display:inline-block;overflow:hidden;white-space:pre;vertical-align:bottom;width:0;border-right:2px solid var(--accent);animation:wtType steps(var(--n)) forwards,wtBlink .8s step-end infinite}
.wt-genText{color:#27ae60}
.wt-sub{color:var(--muted);font-size:13px;margin:6px 0}
.wt-callout{margin-top:12px;padding:8px 12px;border-left:3px solid var(--accent);background:var(--panel2);border-radius:6px;font-size:14px}
.wt-arrow{display:inline-block;color:var(--accent);font-size:13px;margin:6px 8px;animation:wtIn .45s both,wtPulse 1.6s ease-in-out infinite}
.wt-tokrow{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.wt-tokcol{display:flex;flex-direction:column;align-items:center;gap:2px}
.wt-tok{display:inline-block;font:13px Consolas,monospace;padding:3px 8px;border-radius:6px;background:var(--panel2);border:1px solid var(--border);white-space:pre}
.wt-tok.gen{background:rgba(39,174,96,.18);border-color:#27ae60}
.wt-tok.eos{background:rgba(139,152,165,.18);border-style:dashed}
.wt-tok.big{font-size:17px;padding:4px 12px;animation:wtGlow 1.2s 3}
.wt-id{font:11px Consolas,monospace;color:var(--muted)}
.wt-shape{font:12px Consolas,monospace;background:var(--panel2);border:1px solid var(--border);border-radius:6px;padding:2px 8px}
.wt-vec{display:inline-flex;gap:2px}
.wt-c{display:inline-block;width:34px;text-align:center;font:11px/20px Consolas,monospace;border-radius:3px;color:var(--text)}
.wt-c.hd{background:none;color:var(--muted)}
.wt-embrow{display:grid;grid-template-columns:72px 112px 64px auto;align-items:center;gap:6px;margin:4px 0}
.wt-embrow .wt-arrow{margin:0}
.wt-legend{font-size:12px;color:var(--muted);margin-top:6px}.wt-legend .sw{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin:0 4px 0 8px}
.wt-legend .pos{background:rgba(79,156,249,.8)}.wt-legend .neg{background:rgba(242,153,74,.8)}
.wt-steph{font-weight:600;font-size:14px;margin:12px 0 6px}
.wt-qkv{display:flex;flex-wrap:wrap;gap:12px}
.wt-mat{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:6px 8px}
.wt-mattitle{font-size:12px;color:var(--muted);margin-bottom:4px;display:flex;gap:6px;align-items:center}
.wt-matrow{display:flex;align-items:center;gap:4px;margin:1px 0}.wt-matrow .wt-c{width:20px;font-size:0;height:14px}
.wt-rl{font:11px Consolas,monospace;width:46px;white-space:pre;overflow:hidden;color:var(--muted)}
.wt-kvtag{font-size:11px;background:rgba(155,89,182,.2);border:1px solid #9b59b6;color:var(--text);border-radius:999px;padding:0 6px;animation:wtPulse 1.6s infinite}
.wt-attwrap{overflow-x:auto}
.wt-att{width:auto;border-collapse:separate;border-spacing:3px;font:12px Consolas,monospace}
.wt-att th,.wt-att td{border:none;padding:0 4px;vertical-align:middle}
.wt-att th{font-weight:400;color:var(--muted);white-space:pre;padding:0 4px}.wt-att th.corner{font-size:10px}
.wt-att td{width:48px;height:26px;text-align:center;border-radius:4px;padding:0}
.wt-att td.mask{color:var(--muted);background:repeating-linear-gradient(45deg,transparent 0 4px,var(--panel2) 4px 8px)}
.wt-flowrow{display:flex;align-items:center;gap:10px;margin:5px 0;flex-wrap:wrap}
.wt-fl{width:128px;font-size:13px;text-align:right;color:var(--muted)}
.wt-fn{font-size:12px;color:var(--muted);display:inline-flex;gap:4px;align-items:center}
.wt-mini{font-size:11px;border:1px solid var(--border);border-radius:4px;padding:0 5px;background:var(--panel2)}
.wt-dots{margin:2px 0 2px 140px;color:var(--muted);font-size:13px}
.wt-bars{display:flex;flex-direction:column;gap:3px;max-width:520px}
.wt-barrow{display:grid;grid-template-columns:70px 1fr 56px;gap:8px;align-items:center;font:12px Consolas,monospace;border-radius:4px;padding:1px 4px}
.wt-barrow.pick{background:rgba(39,174,96,.15);outline:1px solid #27ae60}
.wt-barlbl{white-space:pre}.wt-barval{text-align:right;color:var(--muted)}
.wt-bartrack{background:var(--panel2);border-radius:3px;height:14px;overflow:hidden}
.wt-bar{display:block;height:100%;background:var(--accent);transform-origin:left;animation:wtBar .6s ease both}
.wt-barrow.pick .wt-bar{background:#27ae60}
.wt-temp{gap:8px;font-size:13px;margin-bottom:4px}
.wt-out{margin-top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.wt-badge{font-size:12px;background:rgba(39,174,96,.15);border:1px solid #27ae60;border-radius:999px;padding:2px 10px}
.wt-badge.stop{background:rgba(242,153,74,.15);border-color:var(--warn)}
.wt-kvread{display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end}
.wt-kvcol{display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px;border:1px dashed var(--border);border-radius:6px}
.wt-kvcol.new{border:1px solid #27ae60}
.wt-vbar{height:60px;width:22px;background:var(--panel2);border-radius:3px;display:flex;align-items:flex-end}
.wt-vbar span{display:block;width:100%;background:#27ae60;border-radius:3px;transform-origin:bottom;animation:wtGrowY .6s ease both}
.wt-vpct{font:11px Consolas,monospace}
.wt-cmp{width:auto;margin-top:12px;border-collapse:collapse;font-size:13px}
.wt-cmp td,.wt-cmp th{border:1px solid var(--border);padding:3px 10px;text-align:left}
.wt-cmp th{background:var(--panel2)}
.wt-tl{display:flex;gap:3px;margin:6px 0;font-size:12px}
.wt-tl .seg{padding:8px;border-radius:6px;text-align:center;flex:1}
.wt-tl .pre{background:rgba(79,156,249,.25)}.wt-tl .dec{background:rgba(39,174,96,.25)}
.wt-tl .mark{flex:0 0 auto;background:none;border-left:2px dashed var(--warn);color:var(--warn);font-weight:600}
.wt-loop{margin-top:12px;font:13px Consolas,monospace;padding:8px 10px;border:1px dashed var(--accent);border-radius:8px}
.wt-bottom{margin-top:14px}
.wt-seq{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:8px}
.wt-kvpanel{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:10px 12px;overflow-x:auto}
.wt-kvhead{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;margin-bottom:6px}
.wt-meter{margin-left:auto;font:12px Consolas,monospace;background:rgba(155,89,182,.15);border:1px solid #9b59b6;border-radius:999px;padding:1px 10px}
.wt-kvr{display:flex;gap:3px;margin:2px 0;align-items:center}
.wt-kvl{width:56px;font:12px Consolas,monospace;color:var(--muted)}
.wt-kvh{width:48px;font:11px Consolas,monospace;text-align:center;white-space:pre;overflow:hidden;color:var(--muted)}.wt-kvh.off{opacity:.3}
.wt-kvc{width:48px;height:22px;display:flex;border-radius:4px;overflow:hidden;font:10px/22px Consolas,monospace;text-align:center}
.wt-kvc i{flex:1;font-style:normal}.wt-kvc .k{background:rgba(155,89,182,.45)}.wt-kvc .v{background:rgba(155,89,182,.25)}
.wt-kvc.g .k{background:rgba(39,174,96,.5)}.wt-kvc.g .v{background:rgba(39,174,96,.28)}
.wt-kvc.fresh{animation:wtIn .45s both,wtGlow 1.2s 2}
.wt-kvc.empty{border:1px dashed var(--border)}
.wt-kvnote{font-size:12px;margin-top:6px}
`));

  render();
})();
