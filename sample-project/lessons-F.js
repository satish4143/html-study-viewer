// Visual lessons — pillar F (LLM Inference Core). Schema: see learn-kit.js header and lessons-M.js / F1 below.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  const modelFlow = {
    scene: "model",
    pic: "One row per position is refined through the layers; the last row predicts one token, which is processed on the next pass.",
    steps: [
      { h: "Start with text", q: "What enters the system?",
        s: 'A client sends <b>"The cat sat on"</b>. This is text, not yet a tensor the transformer can process. The tokenizer runs before the model.',
        n: { ids: "text arrives at tokenizer (CPU)" },
        v: { "text": '"The cat sat on"' } },
      { h: "Split into tokens", q: "What pieces does the tokenizer see?",
        s: 'For this toy tokenizer the pieces are <b>The | ␣cat | ␣sat | ␣on</b>. Spaces belong to the following token here; real tokenizers may split text differently.',
        n: { ids: "The | ␣cat | ␣sat | ␣on" },
        v: { "tokens": "The | ␣cat | ␣sat | ␣on" } },
      { h: "Look up token IDs", q: "How do pieces become model inputs?",
        s: 'The tokenizer looks up each piece in its vocabulary: <b>The=1, cat=2, sat=3, on=4</b>. These are toy IDs, not measurements. The CPU sends IDs and positions to the GPU.',
        d: ["ids>emb:IDs [1,2,3,4], positions 0..3"],
        v: { "IDs": "[1, 2, 3, 4]", "positions": "[0, 1, 2, 3]" } },
      { h: "IDs select embedding rows", q: "Where do the first vectors come from?",
        s: 'On the GPU, each ID selects its learned embedding-table row: <b>1→[1,0], 2→[0,1], 3→[1,1], 4→[0.5,0.5]</b>. Four positions form X of shape [4,2]. The same ID selects the same input row.',
        d: ["ids>emb:[1,2,3,4]", "hbm>emb:learned embedding table"],
        v: { "X: input rows": "[1,0] | [0,1] | [1,1] | [0.5,0.5]", "shape": "[4 positions × 2]" } },
      { h: "Keep positions as well", q: "How does the model know the order?",
        s: 'IDs alone do not tell the model where a token occurs. This example uses RoPE: positions 0–3 modify Q and K inside attention, not the embedding rows. Other architectures encode position differently.',
        d: ["ids>qkv:positions 0..3", "emb>norm:X [4 × 2]"],
        v: { "position": "RoPE acts on Q and K in each layer", "text": "" } },
      { h: "Layer 1 makes Q, K and V", q: "What happens to every embedding row?",
        why: { q: "Why create Q, K and V instead of leaving each embedding alone?", a: "An isolated embedding cannot use the other words in this request. Q and K determine how this position attends to allowed context; V carries the information to mix. The resulting hidden row becomes contextual." },
        s: 'Layer 1 normalizes each row and projects it with its own learned matrices: <b>Q=Xnorm·WQ, K=Xnorm·WK, V=Xnorm·WV</b>. This toy uses one head. These are input-dependent vectors, not permanent token properties.',
        d: ["norm>qkv:four normalized rows", "hbm>qkv:layer 1 projection weights"],
        v: { "layer": "1", "Q, K, V": "4 rows each (toy one-head model)", "position": "" } },
      { h: "A projection, one row at a time", q: "How is a Q vector calculated?",
        s: 'For a separate arithmetic example, suppose a normalized row x=[1,1] and WQ=[[1,0],[1,1]]. Then <b>x·WQ=[2,1]</b>. Different WK and WV matrices produce K and V from the same x. This is before any RoPE rotation; the example row is assumed.',
        d: ["norm>qkv:example row [1,1]", "hbm>qkv:example WQ"],
        v: { "projection example": "[1,1] × WQ → Q [2,1] (before RoPE)" } },
      { h: "Save K and V, not Q", q: "Which vectors survive for later tokens?",
        s: 'Layer 1 writes each position’s K and V to its own KV cache; with RoPE the stored K is rotated. Q is used for its position’s attention and then discarded. The cache is separate from the hidden-state stream.',
        m: ["qkv>kvc:store 4 K,V rows for layer 1"],
        v: { "layer 1 KV": "4 positions saved", "Q": "temporary; discarded after attention" } },
      { h: "Queries compare with keys", q: "Which earlier positions can 'on' use?",
        s: 'The query for “on” scores the keys of The, cat, sat and on. Each query may see only itself and earlier positions: the causal mask blocks future positions. Real scores are divided by √d_k.',
        d: ["qkv>attn:Q for each position", "kvc>attn:allowed K rows"],
        v: { "on can see": "positions 0, 1, 2, 3", "Q, K, V": "", "projection example": "" } },
      { h: "Work through attention scores", q: "What are Q and K multiplied to produce?",
        s: 'For an independent toy attention calculation, assume the post-position Q_on=[2,1] and keys [1,0], [2,3], [1,1], [0,1]. Four dot products give <b>[2,7,3,1]</b>; divide each by √2 before softmax. The keys are assumed, not calculated from the embedding table here.',
        d: ["qkv>attn:Q_on [2,1]", "kvc>attn:4 assumed K rows"],
        v: { "attention scores": "[2,7,3,1] / √2" } },
      { h: "Mix the values", q: "Does attention choose just one word?",
        s: 'Softmax of those scaled scores gives about <b>[0.0264, 0.9069, 0.0536, 0.0130]</b>. With assumed V rows [1,0], [0,2], [1,1], [1,2], their weighted sum is ≈[0.093,1.894]. All allowed V rows contribute. Heads are combined and projected back to width 2.',
        d: ["kvc>attn:V rows", "attn>res1:attention output via W_O"],
        v: { "attention": "on: weighted V ≈ [0.093,1.894]", "on can see": "", "attention scores": "" } },
      { h: "Residual and FFN update each row", q: "Is the attention output the final hidden state?",
        s: 'No. Add the attention output to the original row (residual), normalize, run the FFN independently for each position, then add another residual. These changed vectors are <b>layer 1 hidden states</b>; shape remains [4,2].',
        d: ["res1>ffn:normalized residual rows", "ffn>res2:FFN output + residual"],
        v: { "hidden state": "the current vector for each position", "layer 1 output": "[4 × 2] contextual rows", "attention": "" } },
      { h: "Layer 2 repeats with new weights", q: "Does every layer reuse layer 1's Q/K/V?",
        s: 'Layer 2 receives layer 1’s hidden rows, not the original embeddings. It makes <b>new Q, K and V using its own weights</b>, attends, and applies its residual and FFN. Its K/V are stored separately from layer 1’s.',
        d: ["res2>layers:layer 1 hidden rows", "layers>qkv:layer 2 projections"],
        m: ["qkv>kvc:save layer 2 K,V separately"],
        v: { "layer": "2", "layer 2 KV": "4 positions saved", "layer 1 output": "" } },
      { h: "Take the final hidden row", q: "What exactly reaches the LM head?",
        s: 'After all layers and any final normalization, each position has a contextual hidden vector. For next-token prediction, an inference engine usually sends only the <b>last position’s</b> row to the head. Assume H_on = [2,3]; this value is illustrative, not calculated above.',
        d: ["layers>hid:final hidden rows", "hid>head:H_on [2,3]"],
        v: { "final H_on": "[2,3] (assumed example)", "shape": "[4 × 2] → last row [2]" } },
      { h: "LM head produces vocabulary logits", q: "What is multiplied, and what comes out?",
        s: 'The LM head is a learned matrix with one row per vocabulary token. Dot H_on=[2,3] with rows [1,0], [0,1], [1,1], [2,1], [1,2]: logits <b>[2,3,5,7,8]</b> for The, cat, sat, on, mat. Logits are scores, not words or attention weights.',
        d: ["hid>head:[2,3]", "hbm>head:5 learned vocabulary rows", "head>logits:[2,3,5,7,8]"],
        v: { "LM head": "[5 vocab × 2 hidden]", "logits": "The 2 | cat 3 | sat 5 | on 7 | mat 8" } },
      { h: "See every vocabulary dot product", q: "Why are there five different scores?",
        s: 'Each vocabulary row has different learned weights: The 2×1+3×0=<b>2</b>; cat 2×0+3×1=<b>3</b>; sat 2×1+3×1=<b>5</b>; on 2×2+3×1=<b>7</b>; mat 2×1+3×2=<b>8</b>. The output is a length-5 logits vector, not five generated tokens.',
        d: ["hid>head:one hidden row", "head>logits:five dot products → five scores"],
        v: { "head calculation": "[2,3] · each of 5 learned rows" } },
      { h: "Select one token ID", q: "How do scores become the next token?",
        s: 'Greedy decoding picks the largest logit: <b>mat = ID 5</b>. Alternatively, a sampler can apply temperature and filters, then softmax and draw an ID; it need not choose the highest score. Selection returns an ID, not Q/K/V.',
        d: ["logits>samp:five vocabulary scores", "samp>next:greedy → mat, ID 5"],
        v: { "selected": "mat = 5 (greedy)", "LM head": "", "logits": "", "head calculation": "" } },
      { h: "Feed mat back for decode", q: "What happens to Q/K/V after selection?",
        s: 'The ID can be detokenized and streamed. If generation continues, mat at position 4 selects its input embedding [0.2,0.8], then goes through every layer. Each layer makes <b>fresh Q, K and V for mat</b>; no mat K/V existed at selection time.',
        d: ["next>emb:ID 5 at position 4", "emb>qkv:new hidden row → new Q,K,V"],
        v: { "decode input": "mat = 5, position 4", "mat Q/K/V": "computed fresh in each layer" } },
      { h: "Reuse past KV and predict again", q: "How does the loop continue?",
        s: 'In each layer, mat’s new Q attends to that layer’s four cached K/V pairs plus its own new K/V. Append mat’s K/V: five positions per layer. Its final hidden row goes through the head and sampler to predict the <b>next</b> token; repeat until a stop condition.',
        d: ["kvc>attn:4 past K,V + mat K,V", "attn>layers:updated mat row", "hid>head:mat final hidden row"],
        m: ["qkv>kvc:append mat K,V per layer"],
        v: { "layer 1 KV": "5 positions saved", "layer 2 KV": "5 positions saved", "selected": "next ID not computed in this example", "Q": "mat Q discarded after use" } }
    ]
  };

  L.F1 = {
    min: 45,
    modelFlow,
    goals: [
      "Trace one request from text to the next token, naming every stage",
      "Say what the model outputs each step (logits, not words)",
      "Explain why generation is a loop and what prefill vs decode means"
    ],
    frames: [
      {
        t: "One request, end to end",
        say: "Press ▶ or use Next step. Follow the same four-token example through the model, then replay it in the model animation below.",
        steps: modelFlow.steps.length,
        v: (box, s, V) => {
          const st = modelFlow.steps[s];
          const stages = [0, 1, 1, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 5, 6, 6, 7, 2, 3];
          V.flow(box, [
            { l: "Text", s: "The cat sat on", c: C.gray },
            { l: "Tokenizer", s: "pieces → IDs", c: C.blue },
            { l: "Embedding", s: "one row per ID", c: C.teal },
            { l: "Attention", s: "Q / K / V → mix", c: C.purple },
            { l: "Layers", s: "residual + FFN", c: C.purple },
            { l: "Hidden row", s: "last position", c: C.blue },
            { l: "LM head", s: "one score per token", c: C.orange },
            { l: "Selection", s: "one ID → repeat", c: C.green }
          ], stages[s]);
          if (st.why) V.callout(box, "<b>Think first: " + st.why.q + "</b> " + st.why.a);
          V.callout(box, "<b>Step " + (s + 1) + "/" + modelFlow.steps.length + ": " + st.h + ".</b> " + st.s);
          const state = {};
          modelFlow.steps.slice(0, s + 1).forEach(step => Object.entries(step.v || {}).forEach(([k, v]) => {
            if (v === "") delete state[k]; else state[k] = v;
          }));
          V.kv(box, Object.entries(state));
        }
      },
      {
        t: "Text becomes token IDs",
        say: "The model never sees letters. It sees integers from a fixed vocabulary.",
        steps: 3,
        v: (box, s, V) => {
          V.tokens(box, [{ t: "The cat sat on the mat", c: C.gray }]);
          if (s >= 1) V.tokens(box, ["The", " cat", " sat", " on", " the", " mat"].map(t => ({ t, c: C.blue })));
          if (s >= 2) V.tokens(box, [["The", 791], [" cat", 8415], [" sat", 7731], [" on", 389], [" the", 279], [" mat", 5634]].map(x => ({ t: x[0], id: x[1], c: C.blue, on: true })));
          V.callout(box, ["One string of text…", "…is split into tokens (note the leading space belongs to the token)…",
            "…and each token maps to an integer ID (illustrative IDs). 6 tokens = 6 positions the model will process."][s]);
        }
      },
      {
        t: "Each ID picks one row of the embedding table",
        say: "Embedding is a table lookup: token ID picks a learned row. Position is separate from the ID.",
        steps: 2,
        v: (box, s, V) => {
          const ids = [791, 8415, 7731];
          const rows = ["0", "1", "…", "791", "…", "7731", "…", "8415", "…", "vocab-1"];
          const pick = { 3: 0, 5: 2, 7: 1 };
          const vals = r => Array.from({ length: 8 }, (_, c) => Math.sin(r * 1.7 + c * 0.9));
          V.grid(box, rows.length, 8, (r, c) => {
            const hit = s >= 1 && pick[r] != null;
            const v = rows[r] === "…" ? 0 : vals(r)[c];
            return { c: rows[r] === "…" ? "transparent" : (v >= 0 ? "rgba(235,87,87," : "rgba(79,156,249,") + (0.2 + 0.7 * Math.abs(v)) + ")", o: s >= 1 && !hit ? 0.25 : 1, b: hit ? C.yellow : null };
          }, { rowLabels: rows, colLabels: ["d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"], cell: 26, caption: "Embedding table: vocab rows × d_model columns (only 8 of 4096 columns drawn)" });
          if (s >= 1) V.callout(box, "IDs " + ids.join(", ") + " → copy rows in prompt order → <b>[T=3, d_model]</b> into block 1. With RoPE, position is applied to Q and K inside attention, not by changing the token ID.", "ok");
        }
      },
      {
        t: "N blocks refine the hidden rows",
        say: "Attention mixes information across allowed positions. The FFN transforms each row independently. Both return to the hidden width for residual addition.",
        steps: 5,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          const layers = ["Block 1", "Block 2", "Block 3", "…", "Block N"];
          layers.forEach((l, i) => {
            const x = 20 + i * 140;
            V.rbox(sv, x, 40, 120, 80, l, { c: C.purple, sub: i === 3 ? "" : "attn + FFN", on: i === s, dim: i > s });
            if (i) V.arrow(sv, x - 18, 80, x - 2, 80, { c: i > s ? C.gray : C.purple });
          });
          V.text(sv, 360, 20, "shape stays [T, d_model] through every block", { size: 12, opacity: 0.8 });
          for (let i = 0; i <= Math.min(s, 4); i++) {
            const x = 20 + i * 140;
            for (let c = 0; c < 8; c++) {
              const v = Math.sin(c * 1.3 + i * 0.8) * (0.4 + i * 0.15);
              const r = V.s(sv, "rect", { x: x + c * 15, y: 140, width: 13, height: 26, rx: 2 });
              r.style.cssText = "fill:" + (v >= 0 ? C.red : C.blue) + ";fill-opacity:" + (0.2 + 0.7 * Math.min(1, Math.abs(v)));
            }
            V.text(sv, x + 60, 185, i === 3 ? "" : "vector after " + layers[i].toLowerCase(), { size: 10, opacity: 0.7 });
          }
          V.text(sv, 360, 225, "Same weights shape per block, different values. Llama-3-8B: N = 32, d_model = 4096.", { size: 12 });
        }
      },
      {
        t: "LM head → logits → probabilities → one token",
        say: "The next-token prediction comes from the last position's final hidden row. Follow the dot products for a five-token toy vocabulary.",
        steps: 3,
        v: (box, s, V) => {
          const words = ["The", " cat", " sat", " on", " mat"];
          const h = [2, 3], head = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]];
          const logits = head.map(([w0, w1]) => h[0] * w0 + h[1] * w1);
          const ex = logits.map(Math.exp), Z = ex.reduce((a, b) => a + b, 0);
          if (s === 0) V.bars(box, words.map((w, i) => ({ l: "\"" + w + "\"", v: logits[i], c: C.orange })), { digits: 1, unit: "logit" });
          else V.bars(box, words.map((w, i) => ({ l: "\"" + w + "\"", v: 100 * ex[i] / Z, c: s === 2 && i === 3 ? C.green : C.blue })), { unit: "%", digits: 1, max: 100 });
          V.callout(box, [
            "Assume <b>H_sat = [2, 3]</b>. The learned row for \" on\" is [2, 1], so its logit is (2×2) + (3×1) = <b>7</b>. Repeat for every vocabulary row.",
            "Softmax normalizes these five toy logits to probabilities. A real head produces one logit per vocabulary entry (128,256 for Llama-3).",
            "Greedy would choose \" mat\" (logit 8). Here sampling selected \" on\". The output of selection is one ID, not a hidden vector or a cached K/V pair."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "The loop: prefill once, then decode token by token",
        say: "In this unchunked example, prefill processes three prompt IDs and predicts output #1. Each later pass consumes the last output ID to predict one more.",
        steps: 4,
        v: (box, s, V) => {
          const items = [{ lane: "GPU", x: 0, w: 4, l: "prefill 3 tokens", c: C.purple }];
          const out = [" on", " the", " mat", "."];
          for (let i = 0; i < Math.min(s, 3); i++) items.push({ lane: "GPU", x: 4.4 + i * 1.6, w: 1.2, l: "dec " + (i + 1), c: C.green });
          V.gantt(box, ["GPU"], items, { T: 10, unit: "time", tick: 2 });
          V.tokens(box, ["The", " cat", " sat"].map(t => ({ t, c: C.gray }))
            .concat(out.slice(0, s + 1).map(t => ({ t, c: C.green, on: true }))));
          V.callout(box, s === 0
            ? "Prefill stores per-layer K/V for the three prompt positions. The last hidden row predicts output #1 (\" on\"). That ID is emitted; its K/V does not exist yet."
            : "Decode step " + s + ": feed <b>\"" + out[s - 1] + "\"</b>, append its K/V at each layer, reuse the earlier cache, and predict <b>\"" + out[s] + "\"</b>.");
        }
      },
      {
        t: "Lab: how many forward passes does a request cost?",
        say: "Move the sliders. Notice that output length, not prompt length, sets the number of passes.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "p", l: "Prompt tokens", min: 10, max: 4000, step: 10, v: 500 },
            { id: "o", l: "Output tokens", min: 1, max: 1000, step: 1, v: 200 }
          ], (x, out) => {
            V.kv(out, [
              ["Prefill passes", "1 (processes " + V.f(x.p) + " tokens at once)"],
              ["Decode passes", V.f(x.o - 1) + " (one token each)"],
              ["Total forward passes", "<b>" + V.f(x.o) + "</b>"],
              ["Tokens through the model", V.f(x.p + x.o - 1)]
            ]);
            V.bars(out, [{ l: "Prefill work (tokens)", v: x.p, c: C.purple }, { l: "Decode work (tokens)", v: x.o - 1, c: C.green }], {});
            V.callout(out, "Decode passes are small but <b>sequential</b> — they can't run in parallel for one request. That's why long answers feel slow even when prompts are short.");
          });
        }
      }
    ],
    quiz: [
      { q: "What does the model produce at each step?", opts: ["The next word as text", "One logit per vocabulary entry for the last position", "A full sentence", "Probabilities for every position, all used"], a: 1,
        why: "The LM head outputs a logits vector (size = vocab). The sampler turns it into one token ID." },
      { q: "A request has a 1,000-token prompt and generates 50 tokens. How many forward passes (prefill counts as 1)?", num: 50, tol: 0.001, unit: "passes",
        why: "1 prefill pass (produces token 1) + 49 decode passes = 50." },
      { q: "Where is almost all of the compute in the pipeline?", opts: ["Tokenizer", "Embedding lookup", "The N transformer blocks", "Sampler"], a: 2,
        why: "Embedding is a lookup and sampling is cheap; the blocks hold the big matmuls (plus the LM head)." }
    ],
    build: {
      task: "Write the generation loop around a fake model so the control flow is in your fingers.",
      steps: [
        "Make a fake model: given a list of token IDs, return a NumPy logits vector of size VOCAB (any deterministic function).",
        "Prefill: call the model once on the whole prompt, take argmax → first new token.",
        "Decode: loop, appending the token and calling the model again, until max_new or EOS.",
        "Time prefill vs each decode step with time.perf_counter() and print TTFT and average TPOT."
      ],
      code: `import numpy as np, time
VOCAB, EOS = 50, 0
rng = np.random.default_rng(0)
W = rng.standard_normal((VOCAB, VOCAB))

def model(ids):                       # fake LM: logits for the LAST position only
    return W[ids[-1]] + 0.1 * len(ids)

def generate(prompt, max_new=10):
    t0 = time.perf_counter()
    ids = list(prompt)
    nxt = int(np.argmax(model(ids)))  # prefill
    ttft = time.perf_counter() - t0
    out, steps = [nxt], []
    while len(out) < max_new and nxt != EOS:
        ids.append(nxt)
        t = time.perf_counter()
        nxt = int(np.argmax(model(ids)))   # decode step
        steps.append(time.perf_counter() - t)
        out.append(nxt)
    print(f"TTFT {ttft*1e6:.0f} us, TPOT {np.mean(steps or [0])*1e6:.0f} us")
    return out

print(generate([5, 17, 3]))`,
      check: "It prints a list of ≤ 10 IDs and two timings. Bonus: replace argmax with sampling (F7)."
    },
    misc: [
      "Why 'last position only'? During prefill the model computes hidden states for all T prompt positions (they're needed to fill the KV cache), but only position T-1's logits predict the next token. Engines skip the LM head for the other positions to save work.",
      "The detokenizer is incremental: a token can be part of a multi-byte UTF-8 character, so streaming servers buffer bytes until they form valid text."
    ]
  };
  // ── shared helpers for F2–F6 ─────────────────────────
  const PAL = [C.blue, C.orange, C.green, C.purple, C.teal, C.pink, C.yellow, C.red, C.sky, C.lime];
  const H100 = { tf: 989e12, bw: 3.35e12, gb: 80 };
  const LLAMA = {
    "8b": { n: "Llama-3-8B", P: 8.03e9, L: 32, d: 4096, q: 32, kv: 8, hd: 128, ffn: 14336 },
    "70b": { n: "Llama-3-70B", P: 70.6e9, L: 80, d: 8192, q: 64, kv: 8, hd: 128, ffn: 28672 }
  };
  const kvTok = m => 2 * m.L * m.kv * m.hd * 2;
  const softmax = a => { const mx = Math.max(...a.filter(isFinite)); const e = a.map(x => isFinite(x) ? Math.exp(x - mx) : 0); const z = e.reduce((p, q) => p + q, 0); return e.map(x => x / z); };
  const heat = (v, max) => (v >= 0 ? "rgba(235,87,87," : "rgba(79,156,249,") + (0.18 + 0.8 * Math.min(1, Math.abs(v) / (max || 1))) + ")";
  const fmtT = sec => sec >= 1 ? V2(sec, 2) + " s" : sec >= 1e-3 ? V2(sec * 1e3, 1) + " ms" : V2(sec * 1e6, 0) + " µs";
  const V2 = (n, d) => window.V.f(n, d);
  const big = n => n >= 1e12 ? V2(n / 1e12, 2) + " T" : n >= 1e9 ? V2(n / 1e9, 2) + " G" : n >= 1e6 ? V2(n / 1e6, 1) + " M" : n >= 1e3 ? V2(n / 1e3, 1) + " K" : V2(n, 0) + " ";

  // Toy BPE trainer on a tiny weighted corpus; returns one snapshot per merge.
  function bpeTrain(corpus, nMerges) {
    let words = corpus.map(x => ({ sym: x[0].split(""), n: x[1] }));
    const snaps = [{ words: words.map(w => ({ sym: w.sym.slice(), n: w.n })), merge: null, count: 0 }];
    const merges = [];
    for (let k = 0; k < nMerges; k++) {
      const cnt = new Map();
      words.forEach(w => { for (let i = 0; i + 1 < w.sym.length; i++) { const p = w.sym[i] + "\u0001" + w.sym[i + 1]; cnt.set(p, (cnt.get(p) || 0) + w.n); } });
      let best = null, bc = 0;
      cnt.forEach((c, p) => { if (c > bc) { bc = c; best = p; } });
      if (!best) break;
      const [a, b] = best.split("\u0001");
      merges.push([a, b]);
      words = words.map(w => { const o = []; for (let i = 0; i < w.sym.length; i++) { if (i + 1 < w.sym.length && w.sym[i] === a && w.sym[i + 1] === b) { o.push(a + b); i++; } else o.push(w.sym[i]); } return { sym: o, n: w.n }; });
      snaps.push({ words: words.map(w => ({ sym: w.sym.slice(), n: w.n })), merge: [a, b], count: bc });
    }
    return { snaps, merges };
  }
  function bpeEncode(word, merges, upto) {
    let sym = word.split("");
    for (let k = 0; k < upto && k < merges.length; k++) {
      const [a, b] = merges[k], o = [];
      for (let i = 0; i < sym.length; i++) { if (i + 1 < sym.length && sym[i] === a && sym[i + 1] === b) { o.push(a + b); i++; } else o.push(sym[i]); }
      sym = o;
    }
    return sym;
  }
  const CORPUS = [["low", 5], ["lower", 2], ["newest", 6], ["widest", 3]];
  const BPE = bpeTrain(CORPUS, 6);

  // ════════════════════════════════════════════════════
  L.F2 = {
    min: 40,
    goals: [
      "Run BPE merges by hand on a tiny corpus and encode an unseen word",
      "Estimate token count from characters/words and say why tokens, not characters, drive cost",
      "Explain the vocab-size trade-off: shorter sequences vs bigger embedding and LM head",
      "Stream text safely when a token ends in the middle of a UTF-8 character"
    ],
    frames: [
      {
        t: "The model sees IDs, never text",
        say: "A tokenizer is a fixed dictionary: text pieces ↔ integers. Everything downstream (cost, latency, KV size) counts these pieces.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "\"Hello world!\"", s: "12 characters", c: C.gray },
            { l: "split", s: "into known pieces", c: C.blue },
            { l: "[9906, 1917, 0]", s: "3 token IDs", c: C.teal }
          ], s);
          V.tokens(box, [{ t: "Hello world!", c: C.gray }]);
          if (s >= 1) V.tokens(box, ["Hello", " world", "!"].map(t => ({ t, c: C.blue, on: s === 1 })));
          if (s >= 2) V.tokens(box, [["Hello", 9906], [" world", 1917], ["!", 0]].map(x => ({ t: x[0], id: x[1], c: C.teal, on: true })));
          V.callout(box, ["12 characters of text arrive.", "Pieces come from the vocabulary. The leading space is part of \" world\" (shown as ·).",
            "3 IDs (Llama-3 vocabulary). The model will do 3 positions of work, not 12."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "BPE: merge the most frequent pair, repeat",
        say: "Start from single characters. Count every adjacent pair (weighted by word count). Merge the winner into a new token. Repeat.",
        steps: BPE.snaps.length,
        v: (box, s, V) => {
          const sn = BPE.snaps[s];
          const m = sn.merge ? sn.merge[0] + sn.merge[1] : null;
          sn.words.forEach((w, i) => {
            const rw = V.row(box);
            V.html(rw, "<b>" + CORPUS[i][0] + "</b> × " + w.n).style.cssText = "flex:0 0 110px;margin-top:14px";
            V.tokens(rw, w.sym.map(t => ({ t, c: t === m ? C.green : C.blue, on: t === m })));
          });
          const total = sn.words.reduce((a, w) => a + w.sym.length * w.n, 0);
          V.bars(box, BPE.snaps.slice(0, s + 1).map((x, k) => ({ l: k ? "after merge " + k : "characters", v: x.words.reduce((a, w) => a + w.sym.length * w.n, 0), c: k === s ? C.green : C.gray })),
            { unit: "tokens in corpus", digits: 0, max: BPE.snaps[0].words.reduce((a, w) => a + w.sym.length * w.n, 0) });
          V.callout(box, s === 0 ? "Start: every character is its own token. Corpus = <b>" + total + "</b> tokens."
            : "Merge " + s + ": <b>\"" + sn.merge[0] + "\" + \"" + sn.merge[1] + "\" → \"" + m + "\"</b> (pair seen " + sn.count + " times). Vocab +1, corpus now <b>" + total + "</b> tokens.", s ? "ok" : "key");
        }
      },
      {
        t: "Encoding a new word replays the merges in order",
        say: "\"lowest\" never appeared in training. The encoder applies the learned merge list, in order, and still finds good pieces.",
        steps: 5,
        v: (box, s, V) => {
          const upto = [0, 1, 2, 3, 4][s];
          V.kv(box, BPE.merges.slice(0, 4).map((mg, k) => ["merge " + (k + 1), (k < upto ? "✓ " : "") + mg[0] + " + " + mg[1] + " → <b>" + mg[0] + mg[1] + "</b>"]));
          const sym = bpeEncode("lowest", BPE.merges, upto);
          V.tokens(box, sym.map((t, i) => ({ t, id: i, c: t.length > 1 ? C.green : C.blue, on: t.length > 1 })));
          V.callout(box, s < 4 ? "After " + upto + " merge(s): " + sym.length + " tokens." : "Done: <b>\"low\" + \"est\"</b> — 2 tokens instead of 6 characters. Rare words split into reusable parts; nothing is ever 'unknown' because bytes are the fallback.", s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Tokens, not characters, set the bill",
        say: "Rule of thumb for English: ≈ 4 characters ≈ 0.75 words per token. Code, numbers and non-Latin scripts cost more tokens per character.",
        steps: 2,
        v: (box, s, V) => {
          V.bars(box, [
            { l: "English prose", v: 250, c: C.green, note: "≈ 4 chars/token" },
            { l: "Python code", v: 330, c: C.blue, note: "≈ 3 chars/token" },
            { l: "Digits / UUIDs", v: 450, c: C.orange, note: "short pieces" },
            { l: "Hindi / Telugu", v: 600, c: C.red, note: "multi-byte, fewer merges" }
          ], { unit: "tokens / 1,000 chars", digits: 0, max: 700 });
          if (s >= 1) V.kv(box, [
            ["1,000 English words", "≈ 1,000 ÷ 0.75 ≈ <b>1,333 tokens</b>"],
            ["Prefill cost", "∝ prompt tokens (F6)"],
            ["Decode steps", "= output tokens — each one is a full forward pass"],
            ["KV memory", "128 KiB per token on Llama-3-8B (M1)"]
          ]);
          V.callout(box, s ? "Every budget you will compute — latency, KV, price per million — is in tokens." : "Typical ratios for a 100K+ vocabulary (approximate; measure on your own data).", s ? "ok" : "key");
        }
      },
      {
        t: "The vocab trade-off with real numbers",
        say: "Llama-2 used 32K tokens; Llama-3 uses 128,256. ~15% fewer tokens per text, but the embedding and LM head grow 4×.",
        steps: 2,
        v: (box, s, V) => {
          const d = 4096, rows = [["Llama-2 (32,000)", 32000, C.blue], ["Llama-3 (128,256)", 128256, C.orange]];
          V.html(box, "<b>Embedding + LM head parameters</b> (d_model 4096, untied: 2 × vocab × d)");
          V.bars(box, rows.map(r => ({ l: r[0], v: 2 * r[1] * d / 1e6, c: r[2], note: V.f(2 * r[1] * d * 2 / 1e9, 2) + " GB BF16" })), { unit: "M params", digits: 0 });
          if (s >= 1) {
            V.html(box, "<b>Tokens for the same 1,000-word text</b> (illustrative)");
            V.bars(box, [{ l: "32K vocab", v: 1530, c: C.blue }, { l: "128K vocab", v: 1333, c: C.orange, note: "≈ 13% fewer decode steps" }], { unit: "tokens", digits: 0 });
            V.callout(box, "LM head per token: 2 × 128,256 × 4,096 ≈ <b>1.05 GFLOP</b> and 1.05 GB of weights read each decode step — ~7% of an 8B model's bytes, spent only on scoring the vocabulary.", "ok");
          }
        }
      },
      {
        t: "Lab: pick a vocabulary size",
        say: "Bigger vocab → fewer tokens (fewer steps, less KV) but bigger tables and a wider logits vector. Find the knee.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "vk", l: "Vocabulary size", min: 8, max: 256, step: 8, v: 128, unit: "K" },
            { id: "d", l: "d_model", min: 1024, max: 8192, step: 512, v: 4096 },
            { id: "ch", l: "Text length", min: 1000, max: 100000, step: 1000, v: 6000, unit: "chars" }
          ], (x, out) => {
            const vocab = x.vk * 1000;
            const cpt = 4.0 + 0.3 * Math.log2(vocab / 128000);
            const toks = Math.ceil(x.ch / cpt);
            const tabP = 2 * vocab * x.d;
            V.kv(out, [
              ["chars per token (English heuristic)", V.f(cpt, 2)],
              ["tokens for this text", "<b>" + V.f(toks) + "</b>"],
              ["embedding + LM head", V.f(tabP / 1e6, 0) + " M params = " + V.f(tabP * 2 / 1e9, 2) + " GB BF16"],
              ["LM-head FLOPs per token", V.f(2 * vocab * x.d / 1e9, 2) + " GFLOP"],
              ["logits buffer, batch 256, FP32", V.f(vocab * 4 * 256 / 1e6, 0) + " MB per step"]
            ]);
            V.bars(out, [
              { l: "tokens (sequence cost)", v: toks, c: C.green },
              { l: "tokens at 32K vocab", v: Math.ceil(x.ch / (4.0 + 0.3 * Math.log2(32000 / 128000))), c: C.gray }
            ], { digits: 0 });
            V.bars(out, [{ l: "table params (M)", v: tabP / 1e6, c: C.orange }], { digits: 0, max: 2 * 256000 * 8192 / 1e6 });
          });
        }
      },
      {
        t: "Pitfall: a token can end mid-character",
        say: "Byte-level tokenizers can split one UTF-8 character across tokens. Decode each token alone and you stream garbage (�).",
        steps: 3,
        v: (box, s, V) => {
          const bytes = [["h", "68", 0], ["i", "69", 0], ["·", "20", 1], ["", "F0", 1], ["", "9F", 1], ["", "99", 2], ["", "82", 2]];
          V.grid(box, 1, 7, (r, c) => ({ t: bytes[c][1], c: PAL[bytes[c][2]] }), {
            colLabels: bytes.map(b => b[0] || "🙂"), cell: 44,
            caption: "\"hi 🙂\" = 7 bytes. 🙂 alone is 4 bytes (F0 9F 99 82). Colour = token: [hi] [ ␣ F0 9F] [99 82]" });
          if (s >= 1) { V.html(box, "<b>Naive:</b> decode each token on its own"); V.tokens(box, [{ t: "hi", c: C.blue }, { t: " �", c: C.red, on: true }, { t: "�", c: C.red, on: true }]); }
          if (s >= 2) { V.html(box, "<b>Buffered:</b> hold incomplete bytes until the character is whole"); V.tokens(box, [{ t: "hi", c: C.green }, { t: " ", c: C.green }, { t: "🙂", c: C.green, on: true }]); }
          V.callout(box, ["The middle token ends after 2 of the emoji's 4 bytes.", "Each half is invalid UTF-8 → replacement characters reach the user.",
            "Fix: incremental detokenizer — emit only the longest valid UTF-8 prefix, keep the rest for the next token."][s], s === 1 ? "warn" : s === 2 ? "ok" : "key");
        }
      }
    ],
    quiz: [
      { q: "About how many tokens is a 1,000-word English document?", num: 1333, tol: 0.08, unit: "tokens",
        why: "≈ 0.75 words per token → 1,000 ÷ 0.75 ≈ 1,333." },
      { q: "Llama-3-8B: vocab 128,256, d_model 4,096. Parameters in the embedding table alone, in millions?", num: 525.3, tol: 0.02, unit: "M",
        why: "128,256 × 4,096 = 525,336,576 ≈ 525 M (the untied LM head is another 525 M)." },
      { q: "Doubling vocabulary size mainly…", opts: ["Doubles KV cache per token", "Shortens sequences somewhat and doubles embedding/LM-head size", "Has no effect on decode", "Halves the number of layers"], a: 1,
        why: "Tokens per text drop a bit (fewer steps, less KV), while the vocab × d_model matrices double. KV per token doesn't depend on vocab." },
      { q: "A streamed reply shows \"�\" in the middle of an emoji. Most likely cause?", opts: ["Wrong sampler temperature", "Each token decoded independently, splitting a multi-byte UTF-8 character", "KV cache corruption", "The model can't produce emoji"], a: 1,
        why: "Byte-level BPE can cut inside a character; buffer bytes until they form valid UTF-8." }
    ],
    build: {
      task: "Write a toy byte-level BPE: train merges, encode, decode, and prove round-trip on any text including emoji.",
      steps: [
        "Start from UTF-8 bytes (IDs 0–255) so nothing is ever unknown.",
        "Train: count adjacent pairs, merge the most frequent into a new ID, repeat N times.",
        "Encode: apply merges in the order they were learned.",
        "Decode: expand IDs back to bytes, then bytes.decode('utf-8'). Assert decode(encode(s)) == s."
      ],
      code: `from collections import Counter

def merge(ids, pair, new):
    out, i = [], 0
    while i < len(ids):
        if i + 1 < len(ids) and (ids[i], ids[i + 1]) == pair:
            out.append(new); i += 2
        else:
            out.append(ids[i]); i += 1
    return out

def train(text, n_merges):
    ids, merges = list(text.encode("utf-8")), {}
    for k in range(n_merges):
        pairs = Counter(zip(ids, ids[1:]))
        if not pairs: break
        best = max(pairs, key=pairs.get)
        merges[best] = 256 + k
        ids = merge(ids, best, 256 + k)
    return merges

def encode(text, merges):
    ids = list(text.encode("utf-8"))
    for pair, new in merges.items():      # dicts keep insertion (= learned) order
        ids = merge(ids, pair, new)
    return ids

def decode(ids, merges):
    vocab = {i: bytes([i]) for i in range(256)}
    for (a, b), new in merges.items():
        vocab[new] = vocab[a] + vocab[b]
    return b"".join(vocab[i] for i in ids).decode("utf-8")

corpus = "low lower lowest newer newest widest wider " * 20
merges = train(corpus, 30)
for s in ["lowest newest", "hello wide world", "hi 🙂 नमस्ते"]:
    ids = encode(s, merges)
    assert decode(ids, merges) == s
    print(f"{len(s):3} chars -> {len(s.encode('utf-8')):3} bytes -> {len(ids):3} tokens  {ascii(s)}")`,
      check: "All three asserts pass; in-domain text (\"lowest newest\") compresses to far fewer tokens than bytes, while unseen emoji/Devanagari stay near byte count."
    },
    misc: [
      "Byte-level BPE (GPT-2, Llama-3/tiktoken) starts from 256 byte tokens, so any string is encodable. SentencePiece (Llama-2) works on Unicode characters with a byte fallback. Pre-tokenization (a regex splitting words, digits, punctuation) runs before merges — that's why ' world' keeps its leading space and why digits are often split into groups of ≤ 3.",
      "Vocab size trade-off in serving terms: the LM head is a [d_model × vocab] matmul every decode step, plus softmax/top-k/top-p over the whole vocab in the sampler (F7). At 128K–256K vocab, sampling and logits memory (batch × vocab × 4 B) become visible in profiles; engines fuse or approximate them.",
      "Token count is not portable across models: the same prompt can be 10–30% longer on another tokenizer, and much longer for non-Latin scripts. Pricing, context limits and rate limits are all per-token, so benchmark with the target model's tokenizer.",
      "Interview nuance: special tokens (BOS, EOS, chat-template markers like <|eot_id|>) are added by the chat template, not by BPE. Getting the template wrong is a classic cause of 'the model never stops' or degraded quality. Tokenization runs on CPU; at high QPS it can become a front-end bottleneck, so servers run it in a separate process/thread pool."
    ]
  };

  // ════════════════════════════════════════════════════
  const ATT = (() => {
    const tok = ["The", "cat", "sat", "on"];
    const Q = [[1, 0], [0, 2], [2, 1], [1, 1]];
    const K = [[1, 0], [2, 3], [1, 1], [0.5, -1]];
    const Vm = [[1, 0], [0, 2], [1, 1], [0, 0.5]];
    const dk = 2, sc = 1 / Math.sqrt(dk);
    const raw = Q.map(q => K.map(k => q[0] * k[0] + q[1] * k[1]));
    const scaled = raw.map(r => r.map(x => x * sc));
    const masked = scaled.map((r, i) => r.map((x, j) => j <= i ? x : -Infinity));
    const W = masked.map(softmax);
    const O = W.map(w => [0, 1].map(c => w.reduce((a, wi, j) => a + wi * Vm[j][c], 0)));
    return { tok, Q, K, Vm, raw, scaled, masked, W, O };
  })();

  L.F3 = {
    min: 50,
    goals: [
      "Compute attention by hand: scores → scale → causal mask → softmax → weighted sum of V",
      "Explain why decode is one query row against all cached K and V (and why Q isn't cached)",
      "Estimate attention FLOPs in prefill and KV bytes read per decode step for a real model"
    ],
    frames: [
      {
        t: "Q asks, K answers, V is the content",
        say: "Project each layer's hidden rows through learned W_Q, W_K, W_V. The resulting Q, K, V are activations, not model weights.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 230);
          const w = ATT.W[3];
          ATT.tok.forEach((t, j) => {
            const x = 40 + j * 160;
            V.rbox(sv, x, 20, 120, 44, "\"" + t + "\"", { c: C.gray, on: j === 3 });
            V.rbox(sv, x, 150, 55, 40, "K" + (j + 1), { c: C.purple, dim: s < 1, fs: 12 });
            V.rbox(sv, x + 65, 150, 55, 40, "V" + (j + 1), { c: C.green, dim: s < 2, fs: 12 });
            if (s >= 1) {
              const l = V.s(sv, "line", { x1: 550, y1: 114, x2: x + 27, y2: 150 });
              l.style.cssText = "stroke:" + C.orange + ";stroke-width:" + (1 + 14 * w[j]) + ";stroke-opacity:.75";
              V.text(sv, x + 27, 210, "w = " + V.f(w[j], 2), { size: 12, color: C.orange, weight: 600 });
            }
          });
          V.rbox(sv, 520, 80, 60, 34, "Q4", { c: C.orange, on: true, fs: 12 });
          V.callout(box, ["The newest token \"on\" makes a query Q4: \"what am I looking for?\"",
            "Q4 · K_j gives a relevance score for each allowed key (earlier positions and itself). Line width is the final weight, after scaling and softmax.",
            "Output = Σ w_j · V_j — a blend of the values, mostly from the best-matching tokens."][s]);
        }
      },
      {
        t: "Scores grid: QKᵀ → scale → mask → softmax",
        say: "Worked with 4 tokens and d_k = 2 so you can check every number. Row = query token, column = key token.",
        steps: 4,
        v: (box, s, V) => {
          const M = [ATT.raw, ATT.scaled, ATT.masked, ATT.W][s];
          V.steps(box, ["score = q · k (raw dot product)", "÷ √d_k = ÷ 1.414 (keeps scores in a sane range)", "causal mask: future keys → −∞", "softmax each row → weights that sum to 1"], s);
          V.grid(box, 4, 4, (r, c) => {
            const v = M[r][c];
            if (!isFinite(v)) return { t: "−∞", c: "rgba(148,163,184,.25)" };
            return { t: V.f(v, 2), c: s === 3 ? "rgba(242,153,74," + (0.15 + 0.85 * v) + ")" : heat(v, 7), b: r === 2 ? C.yellow : null };
          }, { rowLabels: ATT.tok.map((t, i) => "Q" + (i + 1) + " " + t), colLabels: ATT.tok.map((t, i) => "K" + (i + 1)), cell: 56 });
          V.kv(box, [["Q", ATT.Q.map(q => "[" + q + "]").join(" ")], ["K", ATT.K.map(k => "[" + k + "]").join(" ")]]);
          V.callout(box, [
            "Follow the highlighted \"sat\" row. For \"cat\", [2,1]·[2,3] = <b>7</b>.",
            "Scale all scores by 1/√2, so the \"cat\" score becomes about 4.95.",
            "The key at \"on\" is to the right of \"sat\", so the causal mask excludes it.",
            "Softmax of the scaled, masked row: \"cat\" contributes most, but \"The\" and \"sat\" still have nonzero weights."
          ][s]);
        }
      },
      {
        t: "Weighted sum of V",
        say: "A row is the weighted sum of the allowed V vectors. Follow row 3 (\"sat\"); the masked \"on\" position contributes zero.",
        steps: 2,
        v: (box, s, V) => {
          const r = s === 0 ? 0 : 2;
          ATT.Vm.forEach((v, j) => {
            const rw = V.row(box);
            V.html(rw, "w=" + V.f(ATT.W[r][j], 2) + " × V" + (j + 1)).style.cssText = "flex:0 0 130px;opacity:" + (j <= r ? 1 : 0.3);
            V.vec(rw, v, { nums: true, max: 2 });
          });
          const rw = V.row(box);
          V.html(rw, "<b>= out" + (r + 1) + "</b>").style.cssText = "flex:0 0 130px";
          V.vec(rw, ATT.O[r], { nums: true, digits: 3, max: 2 });
          V.callout(box, r === 0 ? "Token 1 sees only itself: weight 1.00 → out1 = V1 exactly." :
            "out3 ≈ " + ATT.W[r].map((w, j) => V.f(w, 4) + "·V" + (j + 1)).join(" + ") + " = [" + ATT.O[r].map(x => V.f(x, 3)).join(", ") + "]", "ok");
        }
      },
      {
        t: "Decode = one query row against the whole cache",
        say: "In decode only the newest token has a new Q. Its K and V are appended to the cache; every old K and V is read again (topic M1).",
        steps: 4,
        v: (box, s, V) => {
          const T = 4 + s;
          V.grid(box, T, T, (r, c) => {
            if (c > r) return null;
            if (r === T - 1) return { c: c === T - 1 ? C.green : C.orange, t: c === T - 1 ? "new" : "" };
            return { c: "rgba(148,163,184,.22)" };
          }, { rowLabels: Array.from({ length: T }, (_, i) => i === T - 1 ? "new Q" : "q" + (i + 1)), colLabels: Array.from({ length: T }, (_, i) => "k" + (i + 1)), cell: 28,
            caption: "grey = computed in earlier steps (never needed again) · orange = cached K/V read now · green = appended now" });
          V.kv(box, [["this step", "1 × " + T + " scores (a vector, not a matrix)"], ["K,V read from cache", (T - 1) + " entries per KV head per layer"], ["Q cached?", "No — old queries are never reused"]]);
        }
      },
      {
        t: "Worked numbers: Llama-3-8B decode at long context",
        say: "Each decode step reads every weight once AND the whole KV cache of the sequence. At long context the KV read rivals the weights.",
        v: (box, s, V) => {
          const m = LLAMA["8b"];
          const items = [4096, 32768, 131072].map(T => ({ l: "KV read @ " + V.f(T) + " tokens", v: T * kvTok(m) / 1e9, c: C.orange, note: V.f(T * kvTok(m) / 2 ** 30, 1) + " GiB" }));
          V.bars(box, [{ l: "weights (BF16)", v: m.P * 2 / 1e9, c: C.blue }].concat(items), { unit: "GB / step", digits: 1 });
          V.kv(box, [
            ["KV per token", "2 × 32 × 8 × 128 × 2 B = 128 KiB"],
            ["at token 4,096", "4,096 × 128 KiB = <b>512 MiB</b> read per step (per sequence)"],
            ["attention FLOPs per step", "4 × T × 4096 × 32 ≈ " + V.f(4 * 4096 * 4096 * 32 / 1e9, 1) + " GFLOP at T = 4K — tiny"],
            ["time floor @ 3.35 TB/s", V.f((m.P * 2 + 4096 * kvTok(m)) / 3.35e12 * 1e3, 2) + " ms (weights + 4K KV)"]
          ]);
        }
      },
      {
        t: "Lab: sequence length vs attention cost",
        say: "Prefill attention grows as T²; linear layers grow as T. Decode attention reads KV that grows as T. Slide T and watch who dominates.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: [["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"]] },
            { id: "T", l: "Sequence length T", min: 256, max: 131072, step: 256, v: 8192, unit: "tokens" },
            { id: "b", l: "Batch (sequences)", min: 1, max: 64, step: 1, v: 1 }
          ], (x, out) => {
            const m = LLAMA[x.m], dq = m.q * m.hd;
            const lin = 2 * m.P * x.T * x.b;
            const att = 2 * x.T * x.T * dq * m.L * x.b;      // causal ≈ half of 4·T²·d·L
            const wB = 2 * m.P, kvB = x.T * kvTok(m) * x.b;
            const cross = m.P / (dq * m.L);
            V.html(out, "<b>Prefill FLOPs</b> (whole prompt, causal)");
            V.bars(out, [{ l: "linear layers 2·P·T", v: lin / 1e12, c: C.blue }, { l: "attention ≈ 2·T²·d·L", v: att / 1e12, c: C.purple, note: V.f(100 * att / (att + lin), 0) + "%" }], { unit: "TFLOP", digits: 2 });
            V.html(out, "<b>Bytes read per decode step</b> at position T");
            V.bars(out, [{ l: "weights", v: wB / 1e9, c: C.blue }, { l: "KV cache (all seqs)", v: kvB / 1e9, c: C.orange, note: V.f(100 * kvB / (kvB + wB), 0) + "%" }], { unit: "GB", digits: 2 });
            V.kv(out, [["prefill time @ 60% of 989 TF", fmtT((lin + att) / (0.6 * H100.tf))], ["decode step floor @ 3.35 TB/s", fmtT((wB + kvB) / H100.bw)],
              ["attention = linear FLOPs at T ≈", V.f(cross, 0) + " tokens"]]);
          });
        }
      },
      {
        t: "Pitfall: forgetting the √d_k scale",
        say: "With d_k = 128, raw dot products have spread ≈ √128 ≈ 11. Softmax of big numbers is nearly one-hot, and gradients/quality collapse.",
        steps: 2,
        v: (box, s, V) => {
          const raw = [11.3, 5.7, -2.8, 0.0], sc = raw.map(x => x / Math.sqrt(128));
          const p = softmax(s ? sc : raw);
          V.vec(box, s ? sc : raw, { label: s ? "scores ÷ √128" : "raw scores", nums: true, digits: 2, max: s ? 1.2 : 12 });
          V.bars(box, p.map((v, i) => ({ l: "key " + (i + 1), v: 100 * v, c: s ? C.green : C.red })), { unit: "%", digits: 1, max: 100 });
          V.callout(box, s ? "Scaled: weights spread over several keys — attention can blend information." :
            "Unscaled: one key takes " + V.f(100 * p[0], 1) + "% — softmax is saturated.", s ? "ok" : "warn");
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B (128 KiB KV per token). At position 4,096, how many MiB of KV does ONE decode step read for one sequence?", num: 512, tol: 0.02, unit: "MiB",
        why: "4,096 × 128 KiB = 524,288 KiB = 512 MiB, on top of the 16 GB of weights." },
      { q: "Why do we cache K and V but not Q?", opts: ["Q is too large", "Past K and V are reused by every future query; a past Q is used only once", "Q depends on the sampler", "Q is recomputed from V"], a: 1,
        why: "Each new token's query attends to all old keys/values. Old queries are never needed again." },
      { q: "What does the causal mask do?", opts: ["Hides padding tokens only", "Sets scores for future keys to −∞ so their softmax weight is 0", "Drops half the heads", "Scales scores by √d"], a: 1,
        why: "Token i may only attend to keys j ≤ i; −∞ becomes weight 0 after softmax." },
      { q: "Prefill attention FLOPs grow with prompt length T as…", opts: ["O(T)", "O(T²)", "O(log T)", "constant"], a: 1,
        why: "Every query compares with every earlier key: T × T scores (× d). Each decode step is O(T)." }
    ],
    build: {
      task: "Implement causal attention in NumPy, then prove that incremental decode with a KV cache gives the same output as full recompute.",
      steps: [
        "attention(Q, K, V): scores = Q Kᵀ / √d, add a causal mask of −inf above the diagonal, softmax rows, multiply by V.",
        "Make random X [T, d] and weight matrices Wq, Wk, Wv.",
        "Full: run attention on all T rows at once.",
        "Incremental: for t in range(T), append k_t, v_t to a cache and compute only row t with q_t. Compare with np.allclose."
      ],
      code: `import numpy as np

def softmax(x):
    x = x - x.max(axis=-1, keepdims=True)
    e = np.exp(x)
    return e / e.sum(axis=-1, keepdims=True)

def attention(Q, K, V, causal=True):
    d = Q.shape[-1]
    s = Q @ K.T / np.sqrt(d)
    if causal:
        T, S = s.shape
        mask = np.triu(np.ones((T, S), bool), k=S - T + 1)
        s = np.where(mask, -np.inf, s)
    return softmax(s) @ V

rng = np.random.default_rng(0)
T, d = 6, 8
X = rng.standard_normal((T, d))
Wq, Wk, Wv = (rng.standard_normal((d, d)) for _ in range(3))
full = attention(X @ Wq, X @ Wk, X @ Wv)

K_cache, V_cache, rows = [], [], []
for t in range(T):                       # decode one token at a time
    x = X[t:t + 1]
    K_cache.append(x @ Wk); V_cache.append(x @ Wv)
    rows.append(attention(x @ Wq, np.vstack(K_cache), np.vstack(V_cache), causal=False))
inc = np.vstack(rows)
print("max abs diff:", np.abs(full - inc).max())
assert np.allclose(full, inc)`,
      check: "Prints a max abs diff ≈ 1e-15 and the assert passes: caching K and V changes the cost, not the answer."
    },
    misc: [
      "Multi-head: d_model is split into n_heads slices of head_dim (128 on Llama-3). Each head runs the same recipe independently, then outputs are concatenated and projected by o_proj (F5). Heads let different 'questions' be asked in parallel; GQA lets several query heads share one K/V head (F4).",
      "Softmax is computed stably by subtracting the row max. FlashAttention (K-pillar) never materialises the T×T score matrix: it streams K/V tiles through on-chip SRAM with an 'online softmax' that keeps a running max and sum — same math, far fewer HBM bytes. That's why prefill attention is usually compute-bound while naïve attention would be memory-bound.",
      "FLOP accounting: per layer, QKᵀ is 2·T²·d and P·V another 2·T²·d (d = n_heads × head_dim). The causal mask halves useful work, so ≈ 2·T²·d·L for a prompt. Linear layers cost 2·params·T, so attention overtakes them only around T ≈ params / (d·L) ≈ 61K tokens for Llama-3-8B.",
      "Decode attention is memory-bound: per KV head it does ~4·head_dim FLOPs per cached token per query head while reading 2·head_dim·2 bytes. With GQA (4 query heads per KV head) that's ≈ 4 FLOP/byte — far below the H100 ridge (~295). Batching does not help attention the way it helps weights, because each sequence has its own KV (F6, M-pillar).",
      "Position: RoPE rotates Q and K by position-dependent angles before the dot product (F5), so the score depends on relative distance. The cache stores K after RoPE, so cached keys never need re-rotation."
    ]
  };

  // ════════════════════════════════════════════════════
  function headMap(box, V, q, kv, o) {
    o = o || {};
    const W = 720, H = 170, sv = V.svg(box, W, H);
    const qw = (W - 40) / q, kw = (W - 40) / kv, g = q / kv;
    for (let i = 0; i < q; i++) {
      const grp = Math.floor(i / g), x = 20 + i * qw;
      const r = V.s(sv, "rect", { x: x + 1, y: 20, width: Math.max(2, qw - 2), height: 30, rx: 3 });
      r.style.cssText = "fill:" + PAL[grp % PAL.length] + ";fill-opacity:.75";
      const l = V.s(sv, "line", { x1: x + qw / 2, y1: 50, x2: 20 + (grp + 0.5) * kw, y2: 110 });
      l.style.cssText = "stroke:" + PAL[grp % PAL.length] + ";stroke-opacity:.5;stroke-width:1.5";
    }
    for (let j = 0; j < kv; j++) {
      const x = 20 + j * kw;
      const r = V.s(sv, "rect", { x: x + 2, y: 110, width: Math.max(2, kw - 4), height: 34, rx: 4 });
      r.style.cssText = "fill:" + PAL[j % PAL.length] + ";fill-opacity:.4;stroke:" + PAL[j % PAL.length] + ";stroke-width:2";
      if (kw > 30) V.text(sv, x + kw / 2, 127, "KV" + (j + 1), { size: 11, weight: 600 });
    }
    V.text(sv, 20, 10, (o.title || "") + q + " query heads", { anchor: "start", size: 12, weight: 600 });
    V.text(sv, 20, 160, kv + " KV head" + (kv > 1 ? "s" : "") + " (group size " + V.f(g, 2) + ")", { anchor: "start", size: 12, weight: 600 });
    return sv;
  }

  L.F4 = {
    min: 45,
    goals: [
      "Draw how query heads map to KV heads in MHA, GQA and MQA",
      "Compute KV bytes per token and the saving factor q_heads ÷ kv_heads for any config",
      "Explain why fewer KV heads speeds up decode and how MLA goes further with a compressed latent"
    ],
    frames: [
      {
        t: "Who shares K and V?",
        say: "Same 8 query heads in all three. Only the number of K/V heads changes — and K/V heads are what the cache stores.",
        steps: 3,
        v: (box, s, V) => {
          const cfg = [[8, "MHA: every query head has its own K/V"], [2, "GQA: groups of 4 query heads share one K/V"], [1, "MQA: all query heads share one K/V"]][s];
          headMap(box, V, 8, cfg[0], { title: ["MHA", "GQA", "MQA"][s] + " · " });
          V.callout(box, "<b>" + cfg[1] + ".</b> KV stored per token per layer: " + cfg[0] + " × (K + V) × head_dim → " + (8 / cfg[0]) + "× smaller than MHA.", s ? "ok" : "key");
        }
      },
      {
        t: "Llama-3-8B: 32 query heads → 8 KV heads",
        say: "Query head i reads KV head ⌊i / 4⌋. The kernel loads each K/V tile once and reuses it for 4 queries.",
        steps: 2,
        v: (box, s, V) => {
          headMap(box, V, 32, s ? 8 : 32, { title: s ? "GQA (real config) · " : "if it were MHA · " });
          V.kv(box, [["k_proj / v_proj output", s ? "8 × 128 = <b>1,024</b> (vs 4,096 for q_proj)" : "32 × 128 = 4,096"], ["KV per token", s ? "2 × 32 × 8 × 128 × 2 B = <b>128 KiB</b>" : "2 × 32 × 32 × 128 × 2 B = 512 KiB"], ["saving vs MHA", s ? "32 ÷ 8 = <b>4×</b>" : "—"]]);
        }
      },
      {
        t: "KV memory per token, real models",
        say: "Bars in KiB per token (BF16). Llama-3-70B has 64 query heads but only 8 KV heads: an 8× saving.",
        v: (box, s, V) => {
          const per = (L_, kv) => 2 * L_ * kv * 128 * 2 / 1024;
          V.bars(box, [
            { l: "Llama-2-7B MHA (32 KV)", v: per(32, 32), c: C.red },
            { l: "Llama-3-8B GQA (8 KV)", v: per(32, 8), c: C.green, note: "4× less" },
            { l: "8B shape, MQA (1 KV)", v: per(32, 1), c: C.teal, note: "32× less" },
            { l: "70B if MHA (64 KV)", v: per(80, 64), c: C.red },
            { l: "Llama-3-70B GQA (8 KV)", v: per(80, 8), c: C.green, note: "8× less" }
          ], { unit: "KiB/token", digits: 0 });
          V.callout(box, "Formula: <b>KV bytes/token = 2 × layers × kv_heads × head_dim × bytes</b> (M1). Saving vs MHA = q_heads ÷ kv_heads.", "ok");
        }
      },
      {
        t: "Why it makes decode faster, not just smaller",
        say: "Each decode step reads weights + every sequence's KV. Fewer KV heads → fewer bytes → shorter step. 8B shape, batch 8 × 8K tokens, H100.",
        steps: 3,
        v: (box, s, V) => {
          const wGB = 16.06, rows = [["MHA (32 KV)", 32, C.red], ["GQA (8 KV)", 8, C.green], ["MQA (1 KV)", 1, C.teal]];
          const kvGB = kv => 2 * 32 * kv * 128 * 2 * 8192 * 8 / 1e9;
          const r = rows.slice(0, s + 1);
          V.bars(box, r.map(x => ({ l: x[0], v: (wGB + kvGB(x[1])) / 3.35, c: x[2], note: "weights 16 GB + KV " + V.f(kvGB(x[1]), 1) + " GB" })), { unit: "ms/step", digits: 1, max: 16 });
          V.mem(box, [{ l: "weights", v: wGB, c: C.blue }, { l: "KV " + r[s][0], v: kvGB(r[s][1]), c: r[s][2] }], 80, { title: "H100 80 GB" });
        }
      },
      {
        t: "MLA: cache a small latent instead of K and V",
        say: "DeepSeek's Multi-head Latent Attention down-projects each token to one small latent vector, caches it, and rebuilds per-head K and V from it when needed.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "hidden h", s: "d_model 7168", c: C.gray },
            { l: "down-proj", s: "→ latent c (512)", c: C.purple },
            { l: "CACHE c", s: "+ 64-d RoPE key", c: C.green },
            { l: "up-proj", s: "c → K, V for 128 heads", c: C.orange },
            { l: "attention", s: "as usual", c: C.blue }
          ], [1, 2, 4][s]);
          const per = e => e * 61 * 2 / 1024;
          V.bars(box, [
            { l: "MHA equivalent (128 × (192+128))", v: per(128 * 320), c: C.red },
            { l: "GQA-8 equivalent", v: per(8 * 320), c: C.orange },
            { l: "MLA (512 + 64)", v: per(576), c: C.green, note: "≈ 71× less than MHA" }
          ], { unit: "KiB/token (61 layers, BF16)", digits: 0 });
          V.callout(box, ["Shapes from DeepSeek-V3: 61 layers, 128 heads.", "Only 576 numbers per token per layer are stored.",
            "The up-projection can be folded into the query and output matrices (\"absorption\"), so decode attends directly in the latent space."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Lab: heads → KV per token → sessions",
        say: "Set query heads and KV heads. The diagram, KV size, saving and how many sessions fit next to 16 GB of weights all update.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "q", l: "Query heads", min: 8, max: 128, step: 8, v: 32 },
            { id: "kv", l: "KV heads", v: 8, opts: [[1, "1 (MQA)"], [2, "2"], [4, "4"], [8, "8"], [16, "16"], [32, "32"], [64, "64"], [128, "128"]] },
            { id: "L", l: "Layers", min: 8, max: 128, step: 8, v: 32 },
            { id: "hd", l: "head_dim", v: 128, opts: [[64, "64"], [128, "128"], [256, "256"]] },
            { id: "b", l: "KV dtype", v: 2, opts: [[2, "BF16 (2 B)"], [1, "FP8 (1 B)"]] },
            { id: "ctx", l: "Tokens per session", min: 1024, max: 131072, step: 1024, v: 8192 }
          ], (x, out) => {
            const kv = Math.min(x.kv, x.q);
            const per = 2 * x.L * kv * x.hd * x.b, mha = 2 * x.L * x.q * x.hd * x.b;
            const sess = per * x.ctx / 1e9, free = 80 * 0.9 - 16;
            const n = Math.floor(free / sess), nM = Math.floor(free / (mha * x.ctx / 1e9));
            headMap(out, V, x.q, kv);
            if (x.kv > x.q) V.callout(out, "KV heads can't exceed query heads — clamped to " + x.q + ".", "warn");
            else if (x.q % kv) V.callout(out, "Invalid: " + x.q + " query heads don't split evenly into " + kv + " groups.", "warn");
            V.kv(out, [["KV per token", "<b>" + V.f(per / 1024, 1) + " KiB</b> (MHA would be " + V.f(mha / 1024, 0) + " KiB)"], ["saving vs MHA", "<b>" + V.f(x.q / kv, 1) + "×</b>"],
              ["per session", V.f(sess, 2) + " GB"], ["sessions in 56 GB free (H100, 90%, minus 16 GB weights)", "<b>" + n + "</b> (MHA: " + nM + ")"]]);
            V.mem(out, [{ l: "weights", v: 16, c: C.blue }, { l: n + " sessions KV", v: n * sess, c: C.green }], 72, { title: "usable 72 GB" });
          });
        }
      },
      {
        t: "Common mistake & what engineers watch",
        say: "The #1 sizing bug: using n_heads (query heads) in the KV formula. Read num_key_value_heads from config.json.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "✗ Wrong (query heads)", c: C.red, items: ["2 × 32 × <b>32</b> × 128 × 2 = 512 KiB/token", "8K session → 4 GiB", "\"only 13 sessions fit\""], foot: "4× too pessimistic for Llama-3-8B, 8× for 70B" },
            { h: "✓ Right (KV heads)", c: C.green, items: ["2 × 32 × <b>8</b> × 128 × 2 = 128 KiB/token", "8K session → 1 GiB", "≈ 52 sessions fit"], foot: "config.json: num_key_value_heads = 8" }
          ]);
          V.bars(box, [{ l: "wrong estimate", v: 512, c: C.red }, { l: "real", v: 128, c: C.green }], { unit: "KiB/token", digits: 0 });
          V.callout(box, "Also watch: tensor parallelism splits KV heads across GPUs. 8 KV heads with TP = 8 → 1 per GPU; TP = 16 → KV heads must be <b>replicated</b>, so the cache saving per GPU stops.", "warn");
        }
      }
    ],
    quiz: [
      { q: "Llama-3-70B has 64 query heads and 8 KV heads. How many times smaller is its KV cache than an MHA model of the same shape?", num: 8, tol: 0.01, unit: "×",
        why: "Saving = q_heads ÷ kv_heads = 64 ÷ 8 = 8." },
      { q: "Llama-2-7B (MHA): 32 layers, 32 KV heads, head_dim 128, BF16. KV per token in KiB?", num: 512, tol: 0.02, unit: "KiB",
        why: "2 × 32 × 32 × 128 × 2 = 524,288 B = 512 KiB — 4× Llama-3-8B." },
      { q: "In GQA with 32 query heads and 8 KV heads, query head 13 uses which KV head (0-indexed)?", opts: ["13", "3", "1", "5"], a: 1,
        why: "Group size 4 → ⌊13 / 4⌋ = 3." },
      { q: "What does MLA cache per token per layer?", opts: ["Full K and V for every head", "Only Q", "A small compressed latent (plus a small RoPE key) from which K/V are reconstructed", "Nothing — it recomputes"], a: 2,
        why: "MLA stores the down-projected latent (512 + 64 numbers in DeepSeek-V3), ~70× smaller than MHA." }
    ],
    build: {
      task: "Implement GQA in NumPy and verify it equals MHA with duplicated K/V heads; then print a KV-per-token table for real configs.",
      steps: [
        "Shapes: q [Hq, T, d], k and v [Hkv, T, d], group = Hq // Hkv.",
        "GQA: for query head h use kv head h // group.",
        "Reference: np.repeat K and V along the head axis by `group` and run plain MHA; compare.",
        "Print KV KiB/token and saving for Llama-2-7B, Llama-3-8B, Llama-3-70B."
      ],
      code: `import numpy as np

def softmax(x):
    e = np.exp(x - x.max(-1, keepdims=True)); return e / e.sum(-1, keepdims=True)

def mha(q, k, v):                      # q,k,v: [H, T, d]
    s = q @ k.transpose(0, 2, 1) / np.sqrt(q.shape[-1])
    T = s.shape[-1]
    s = np.where(np.triu(np.ones((T, T), bool), 1), -np.inf, s)
    return softmax(s) @ v

def gqa(q, k, v):                      # k,v: [Hkv, T, d]
    g = q.shape[0] // k.shape[0]
    return np.stack([mha(q[h:h+1], k[h//g:h//g+1], v[h//g:h//g+1])[0] for h in range(q.shape[0])])

rng = np.random.default_rng(1)
Hq, Hkv, T, d = 8, 2, 5, 16
q = rng.standard_normal((Hq, T, d))
k, v = rng.standard_normal((2, Hkv, T, d))
ref = mha(q, np.repeat(k, Hq // Hkv, 0), np.repeat(v, Hq // Hkv, 0))
assert np.allclose(gqa(q, k, v), ref); print("GQA == MHA with repeated KV")

for name, L, hq, hkv in [("Llama-2-7B", 32, 32, 32), ("Llama-3-8B", 32, 32, 8), ("Llama-3-70B", 80, 64, 8)]:
    kib = 2 * L * hkv * 128 * 2 / 1024
    print(f"{name:12} KV {kib:5.0f} KiB/token   saving vs MHA {hq // hkv}x")`,
      check: "Assert passes; table prints 512 / 128 / 320 KiB per token and savings 1× / 4× / 8×."
    },
    misc: [
      "Quality: MQA (PaLM, Falcon) saves the most but can hurt quality and training stability; GQA with 8 KV heads recovers near-MHA quality, which is why Llama-2-70B onward, Llama-3, Mistral and Qwen use it. Existing MHA checkpoints can be 'uptrained' to GQA by mean-pooling K/V heads within each group and training briefly.",
      "Compute vs memory: GQA does not reduce attention FLOPs (every query head still scores every key); it reduces KV bytes. Because decode attention is memory-bound, fewer bytes means faster steps, and a smaller cache means larger batches — the real throughput win. Kernels exploit the group by loading a K/V tile once into shared memory and reusing it for all query heads in the group.",
      "Tensor parallelism: heads are sharded across GPUs. With 8 KV heads, TP ≤ 8 splits them cleanly; beyond that each KV head is replicated on several GPUs, so per-GPU KV no longer shrinks. This is one reason 70B-class models are commonly served at TP 4–8.",
      "MLA details (DeepSeek-V2/V3): K and V are reconstructed from a shared latent c (rank 512) via up-projections; RoPE can't be absorbed into those matrices, so a separate small 64-d 'decoupled' RoPE key is cached too. At decode, the up-projections are absorbed into W_q and W_o so attention runs against the latent directly — compute per token rises, bytes fall ~70×. Engines need MLA-specific kernels (e.g. FlashMLA); KV formulas from M1 don't apply."
    ]
  };

  // ════════════════════════════════════════════════════
  function countParams(c) {
    const hd = c.d / c.q, kvd = c.kv * hd;
    const attn = c.d * c.d + 2 * c.d * kvd + c.d * c.d;
    const ffn = 3 * c.d * c.ffn, norms = 2 * c.d;
    const block = attn + ffn + norms;
    const emb = c.vocab * c.d, head = c.tied ? 0 : c.vocab * c.d;
    return { hd, kvd, attn, ffn, norms, block, emb, head, total: block * c.L + emb + head + c.d };
  }
  const P8 = countParams({ d: 4096, q: 32, kv: 8, ffn: 14336, L: 32, vocab: 128256, tied: false });

  L.F5 = {
    min: 50,
    goals: [
      "Draw a pre-norm Llama block from memory: RMSNorm → attention → add → RMSNorm → SwiGLU → add",
      "Name every weight matrix in a block and its shape for Llama-3-8B",
      "Count parameters from config.json and land on ≈ 8.0 B for Llama-3-8B",
      "Explain why the FFN dominates weight bytes and therefore batch-1 decode time"
    ],
    frames: [
      {
        t: "The block in one picture",
        say: "A residual stream x flows left to right. Two sublayers read a normalised copy of it and ADD their result back. Press ▶.",
        steps: 7,
        v: (box, s, V) => {
          const sv = V.svg(box, 760, 200);
          const nodes = [["RMSNorm", 70, C.sky], ["Attention", 180, C.purple], ["+", 300, C.gray], ["RMSNorm", 390, C.sky], ["SwiGLU FFN", 505, C.orange], ["+", 625, C.gray]];
          const ln = V.s(sv, "line", { x1: 10, y1: 150, x2: 750, y2: 150 });
          ln.style.cssText = "stroke:" + C.teal + ";stroke-width:6;stroke-opacity:.35";
          V.text(sv, 20, 172, "residual stream x  [T, 4096]", { anchor: "start", size: 12, color: C.teal, weight: 600 });
          nodes.forEach((n, i) => {
            const plus = n[0] === "+", w = plus ? 36 : 100, x = n[1];
            if (plus) {
              const c = V.s(sv, "circle", { cx: x + 18, cy: 150, r: 18 });
              c.style.cssText = "fill:" + (i <= s ? C.green : "transparent") + ";fill-opacity:.5;stroke:currentColor;stroke-opacity:" + (i <= s ? 1 : 0.3);
              V.text(sv, x + 18, 150, "+", { size: 20, weight: 700 });
            } else {
              V.rbox(sv, x, 40, w, 50, n[0], { c: n[2], on: i === s, dim: i > s });
              V.arrow(sv, x + w / 2, 150, x + w / 2, 92, { c: i > s ? C.gray : n[2] });
            }
            if (i && !plus && nodes[i - 1][0] !== "+") V.arrow(sv, nodes[i - 1][1] + 100, 65, x - 2, 65, { c: i > s ? C.gray : n[2] });
            if (plus) V.arrow(sv, nodes[i - 1][1] + 100, 65, x + 18, 130, { c: i > s ? C.gray : C.green });
          });
          V.callout(box, [
            "RMSNorm rescales a copy of x so its size is ~1 (x itself is untouched).",
            "Attention: QKV projections + RoPE + attention + o_proj. Mixes information ACROSS tokens.",
            "Residual add: x = x + Attn(RMSNorm(x)).",
            "Second RMSNorm on the updated stream.",
            "SwiGLU FFN: works on each token independently. Holds most parameters.",
            "Residual add: x = x + FFN(RMSNorm(x)).",
            "Output has the same shape [T, 4096] → next block. Repeat 32× for Llama-3-8B."][s], s === 6 ? "ok" : "key");
        }
      },
      {
        t: "RMSNorm: divide by the root-mean-square",
        say: "y = x ÷ √(mean(x²) + ε) × g. No mean subtraction (unlike LayerNorm) — cheaper, and works as well. g is a learned 4096-vector.",
        steps: 2,
        v: (box, s, V) => {
          const x = [2, -1, 0.5, 3, -2, 1, 0, -0.5];
          const rms = Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length + 1e-6);
          V.vec(box, x, { label: "x", nums: true, digits: 1, max: 3 });
          if (s >= 1) V.vec(box, x.map(v => v / rms), { label: "x ÷ rms", nums: true, digits: 2, max: 3 });
          V.kv(box, [["mean(x²)", V.f(rms * rms, 4)], ["rms", s ? "<b>" + V.f(rms, 3) + "</b>" : "?"], ["params", "only g: 4,096 per norm, 2 norms per block"]]);
        }
      },
      {
        t: "Attention sublayer: four matrices",
        say: "q_proj is 4096×4096. k_proj and v_proj are only 4096×1024 because of GQA (8 KV heads × 128). o_proj maps back to 4096.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "RMSNorm(x)", s: "[T, 4096]", c: C.sky },
            { l: "q / k / v_proj", s: "4096→4096 / 1024 / 1024", c: C.purple },
            { l: "RoPE", s: "rotate Q, K by position", c: C.teal },
            { l: "attention", s: "32 q heads, 8 KV heads (F3, F4)", c: C.purple },
            { l: "o_proj", s: "4096 → 4096", c: C.purple }
          ], [0, 1, 3, 4][s]);
          V.bars(box, [
            { l: "q_proj 4096×4096", v: 4096 * 4096 / 1e6, c: C.purple },
            { l: "k_proj 4096×1024", v: 4096 * 1024 / 1e6, c: C.purple },
            { l: "v_proj 4096×1024", v: 4096 * 1024 / 1e6, c: C.purple },
            { l: "o_proj 4096×4096", v: 4096 * 4096 / 1e6, c: C.purple }
          ].slice(0, s >= 3 ? 4 : s >= 1 ? 3 : 0).concat(s ? [] : [{ l: "(no weights yet)", v: 0, c: C.gray }]), { unit: "M params", digits: 1, max: 17 });
          if (s === 3) V.callout(box, "Attention weights per block = 16.8 + 4.2 + 4.2 + 16.8 = <b>41.9 M</b>.", "ok");
        }
      },
      {
        t: "SwiGLU FFN: gate × up, then down",
        say: "Two 4096→14336 projections (gate and up), a SiLU on the gate, element-wise multiply, and 14336→4096 down. 14336 = 3.5 × 4096.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "gate_proj", s: "4096 → 14336", c: C.orange },
            { l: "SiLU", s: "z·σ(z)", c: C.yellow },
            { l: "⊙ up_proj", s: "4096 → 14336", c: C.orange },
            { l: "down_proj", s: "14336 → 4096", c: C.orange }
          ], s);
          const g = [-3, -1, -0.3, 0, 0.5, 1, 2, 3], u = [1, -2, 1.5, 2, -1, 0.5, 1, -0.5];
          const silu = z => z / (1 + Math.exp(-z));
          V.vec(box, g, { label: "gate z", nums: true, digits: 1, max: 3 });
          if (s >= 1) V.vec(box, g.map(silu), { label: "SiLU(z)", nums: true, digits: 2, max: 3 });
          if (s >= 2) { V.vec(box, u, { label: "up", nums: true, digits: 1, max: 3 }); V.vec(box, g.map((z, i) => silu(z) * u[i]), { label: "product", nums: true, digits: 2, max: 3 }); }
          V.callout(box, s < 3 ? "The gate decides, per hidden unit, how much of 'up' passes through (negative z ≈ closed)." :
            "FFN weights per block = 3 × 4096 × 14336 = <b>176.2 M</b> — 4.2× the attention weights.", s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Count it: Llama-3-8B parameters",
        say: "Per block ≈ 218 M. × 32 blocks + embedding + untied LM head ≈ 8.03 B. The FFN is ~81% of each block.",
        steps: 2,
        v: (box, s, V) => {
          if (!s) {
            V.bars(box, [
              { l: "attention (q,k,v,o)", v: P8.attn / 1e6, c: C.purple },
              { l: "FFN (gate, up, down)", v: P8.ffn / 1e6, c: C.orange, note: V.f(100 * P8.ffn / P8.block, 0) + "% of block" },
              { l: "2 × RMSNorm", v: P8.norms / 1e6, c: C.sky, note: "8,192 params" },
              { l: "= one block", v: P8.block / 1e6, c: C.gray }
            ], { unit: "M", digits: 1 });
          } else {
            V.bars(box, [
              { l: "32 blocks", v: 32 * P8.block / 1e9, c: C.purple },
              { l: "embedding 128,256 × 4096", v: P8.emb / 1e9, c: C.teal },
              { l: "LM head (untied)", v: P8.head / 1e9, c: C.green },
              { l: "TOTAL", v: P8.total / 1e9, c: C.gray, note: V.f(P8.total, 0) + " params" }
            ], { unit: "B", digits: 3 });
            V.callout(box, "Check: " + V.f(P8.total / 1e9, 2) + " B ✓ — matches the published 8.0 B. BF16 → " + V.f(P8.total * 2 / 1e9, 1) + " GB of weights.", "ok");
          }
        }
      },
      {
        t: "Lab: parameter counter from config.json",
        say: "Set the config. Defaults = Llama-3-8B. Try 70B: d 8192, q 64, KV 8, FFN 28672, layers 80 → ≈ 70.6 B.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "d", l: "hidden_size (d_model)", min: 1024, max: 8192, step: 256, v: 4096 },
            { id: "q", l: "num_attention_heads", min: 8, max: 64, step: 8, v: 32 },
            { id: "kv", l: "num_key_value_heads", v: 8, opts: [[1, "1"], [2, "2"], [4, "4"], [8, "8"], [16, "16"], [32, "32"], [64, "64"]] },
            { id: "ffn", l: "intermediate_size (FFN)", min: 1024, max: 32768, step: 256, v: 14336 },
            { id: "L", l: "num_hidden_layers", min: 1, max: 96, step: 1, v: 32 },
            { id: "vocab", l: "vocab_size", min: 32000, max: 256000, step: 256, v: 128256 },
            { id: "tied", l: "tie_word_embeddings", v: 0, opts: [[0, "false (separate LM head)"], [1, "true (shared)"]] }
          ], (x, out) => {
            const c = { d: x.d, q: x.q, kv: Math.min(x.kv, x.q), ffn: x.ffn, L: x.L, vocab: x.vocab, tied: x.tied === 1 };
            const p = countParams(c);
            V.bars(out, [
              { l: "attention × layers", v: p.attn * c.L / 1e9, c: C.purple },
              { l: "FFN × layers", v: p.ffn * c.L / 1e9, c: C.orange },
              { l: "embedding + LM head", v: (p.emb + p.head) / 1e9, c: C.teal },
              { l: "norms", v: (p.norms * c.L + c.d) / 1e9, c: C.sky }
            ], { unit: "B", digits: 3 });
            V.kv(out, [["head_dim", V.f(p.hd, 1) + (Number.isInteger(p.hd) ? "" : " ⚠ not an integer")], ["per block", V.f(p.block / 1e6, 1) + " M (FFN " + V.f(100 * p.ffn / p.block, 0) + "%)"],
              ["<b>total</b>", "<b>" + V.f(p.total / 1e9, 2) + " B</b>"], ["weights BF16 / FP8", V.f(p.total * 2 / 1e9, 1) + " GB / " + V.f(p.total / 1e9, 1) + " GB"],
              ["batch-1 decode floor on H100", V.f(p.total * 2 / 3.35e12 * 1e3, 2) + " ms/token (BF16)"]]);
          });
        }
      },
      {
        t: "What engineers watch: decode reads the FFN",
        say: "Every decode step streams ALL block weights from HBM. ~70% of those bytes are FFN — so FFN bytes set batch-1 speed.",
        v: (box, s, V) => {
          const GB = n => n * 2 / 1e9;
          V.mem(box, [
            { l: "FFN", v: GB(32 * P8.ffn), c: C.orange },
            { l: "attention", v: GB(32 * P8.attn), c: C.purple },
            { l: "LM head", v: GB(P8.head), c: C.green },
            { l: "embedding", v: GB(P8.emb), c: C.teal }
          ], 0, { title: "Llama-3-8B BF16 weights (" + V.f(GB(P8.total), 1) + " GB)" });
          V.bars(box, [
            { l: "FFN read per step", v: GB(32 * P8.ffn) / 3.35, c: C.orange },
            { l: "attention weights", v: GB(32 * P8.attn) / 3.35, c: C.purple },
            { l: "LM head", v: GB(P8.head) / 3.35, c: C.green },
            { l: "embedding (1 row lookup)", v: 0.001, c: C.teal, note: "≈ 0" }
          ], { unit: "ms @ 3.35 TB/s", digits: 2 });
          V.callout(box, "Pitfall: 'attention is the big part'. Not in weights — the FFN is. Quantising FFN weights (Q-pillar) or MoE (only some experts read) is where decode bytes are won.", "warn");
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B: how many parameters in ONE block's FFN (d 4096, FFN 14336, SwiGLU), in millions?", num: 176.2, tol: 0.01, unit: "M",
        why: "3 matrices × 4,096 × 14,336 = 176,160,768 ≈ 176.2 M." },
      { q: "Why are k_proj and v_proj 4096 × 1024 in Llama-3-8B instead of 4096 × 4096?", opts: ["Smaller head_dim", "GQA: 8 KV heads × 128 = 1,024 outputs", "They are low-rank adapters", "The FFN is wider"], a: 1,
        why: "Only 8 KV heads exist; 8 × 128 = 1,024." },
      { q: "Pre-norm block order is…", opts: ["x → Attn → Norm → +", "x + Attn(Norm(x)), then x + FFN(Norm(x))", "Norm(x + Attn(x)) then Norm(x + FFN(x))", "FFN first, then attention"], a: 1,
        why: "Modern LLMs normalise the sublayer INPUT and add the result to the untouched residual stream." },
      { q: "Total parameters for Llama-3-8B (32 layers, untied embeddings), in billions?", num: 8.03, tol: 0.02, unit: "B",
        why: "32 × 218.1 M + 2 × 525.3 M + 4,096 ≈ 8.03 B." }
    ],
    build: {
      task: "Write a parameter counter that reads a config dict, plus one Llama block forward pass in NumPy (tiny dims).",
      steps: [
        "count(cfg): attention = d² · 2 + 2 · d · kv_heads · head_dim; FFN = 3 · d · ffn; norms 2d; add embeddings/LM head.",
        "Check Llama-3-8B → ≈ 8.03 B and Llama-3-70B → ≈ 70.6 B.",
        "Forward a block: x += attn(rmsnorm(x)); x += ffn(rmsnorm(x)). Assert output shape == input shape."
      ],
      code: `import numpy as np

def count(c):
    d, hd = c["hidden_size"], c["hidden_size"] // c["num_attention_heads"]
    attn = 2 * d * d + 2 * d * c["num_key_value_heads"] * hd
    block = attn + 3 * d * c["intermediate_size"] + 2 * d
    emb = c["vocab_size"] * d * (1 if c.get("tie_word_embeddings") else 2)
    return block * c["num_hidden_layers"] + emb + d

l8 = dict(hidden_size=4096, num_attention_heads=32, num_key_value_heads=8, intermediate_size=14336, num_hidden_layers=32, vocab_size=128256)
l70 = dict(l8, hidden_size=8192, num_attention_heads=64, intermediate_size=28672, num_hidden_layers=80)
print(f"8B: {count(l8)/1e9:.3f} B   70B: {count(l70)/1e9:.2f} B")

rms = lambda x, g: x / np.sqrt((x * x).mean(-1, keepdims=True) + 1e-6) * g
silu = lambda z: z / (1 + np.exp(-z))

def block(x, w, hq=4, hkv=2):
    T, d = x.shape; hd = d // hq
    h = rms(x, w["g1"])
    q = (h @ w["q"]).reshape(T, hq, hd).transpose(1, 0, 2)
    k = (h @ w["k"]).reshape(T, hkv, hd).transpose(1, 0, 2).repeat(hq // hkv, 0)
    v = (h @ w["v"]).reshape(T, hkv, hd).transpose(1, 0, 2).repeat(hq // hkv, 0)
    s = q @ k.transpose(0, 2, 1) / np.sqrt(hd) + np.triu(np.full((T, T), -1e9), 1)
    p = np.exp(s - s.max(-1, keepdims=True)); p /= p.sum(-1, keepdims=True)
    x = x + (p @ v).transpose(1, 0, 2).reshape(T, d) @ w["o"]
    h = rms(x, w["g2"])
    return x + (silu(h @ w["gate"]) * (h @ w["up"])) @ w["down"]

rng = np.random.default_rng(0); d, f = 16, 56
w = {n: rng.standard_normal(s) * 0.1 for n, s in dict(q=(d, d), k=(d, 8), v=(d, 8), o=(d, d), gate=(d, f), up=(d, f), down=(f, d)).items()}
w["g1"] = w["g2"] = np.ones(d)
x = rng.standard_normal((5, d))
y = block(x, w)
assert y.shape == x.shape; print("block OK", y.shape)`,
      check: "Prints '8B: 8.030 B   70B: 70.55 B' and 'block OK (5, 16)'."
    },
    misc: [
      "Pre-norm vs post-norm: the original Transformer normalised after the residual add (post-norm), which is unstable for deep stacks. Pre-norm keeps a clean identity path through all layers, so gradients flow and very deep models train. A final RMSNorm is applied after the last block, before the LM head.",
      "RoPE has no parameters: it rotates pairs of Q/K dimensions by angles θ_i·position, so q·k depends on the relative offset. Long-context extensions (NTK/YaRN scaling, Llama-3.1's rope_scaling) only change those angles — which is why context can be extended without new weights (F12).",
      "Rule of thumb: params ≈ 12 · L · d² for classic MHA with a 4× GELU FFN. For Llama-style GQA + SwiGLU, attention ≈ (2 + 2·kv/q)·d² and FFN ≈ 3·d·ffn per layer. Per token, forward FLOPs ≈ 2 × params (F6) — the norms, RoPE, softmax and residual adds are tiny in FLOPs but are separate memory-bound kernels, which is why engines fuse them (RMSNorm + residual add, SiLU ⊙ up).",
      "Tied embeddings (small models like Llama-3.2-1B/3B) share one vocab × d matrix for input lookup and LM head, saving hundreds of millions of params. The LM head is read every decode step; the embedding only reads T rows."
    ]
  };

  // ════════════════════════════════════════════════════
  // Simple H100 phase model for Llama-3-8B (MFU 60% for compute, ideal HBM bandwidth).
  function phase(o) {
    const m = LLAMA["8b"], P = m.P, eff = 0.6 * H100.tf, kv = kvTok(m), dq = m.q * m.hd;
    const wB = P * (o.wbytes || 2);
    const preF = (2 * P * o.prompt + 2 * o.prompt * o.prompt * dq * m.L) * o.batch;
    const ttft = preF / eff;
    const ctx = o.prompt + (o.out || 1) / 2;
    const decB = wB + o.batch * ctx * kv;
    const decF = (2 * P + 4 * ctx * dq * m.L) * o.batch;
    const tMem = decB / H100.bw, tCmp = decF / eff;
    return { ttft, preF, tpot: Math.max(tMem, tCmp), tMem, tCmp, decB, decF, wB, ai: decF / decB, kvGB: o.batch * (o.prompt + (o.out || 1)) * kv / 1e9 };
  }

  L.F6 = {
    min: 50,
    goals: [
      "Explain why prefill is compute-bound and decode is memory-bound, using arithmetic intensity",
      "Estimate TTFT, TPOT and end-to-end latency for Llama-3-8B on an H100 from first principles",
      "Predict what batching and weight quantisation do to each phase"
    ],
    frames: [
      {
        t: "Same weights, two very different shapes",
        say: "Prefill multiplies a tall [T × d] block of tokens by each weight matrix. Decode multiplies ONE row. Same weight bytes, very different math.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          const X = s ? 1 : 2000, h = s ? 6 : 150;
          V.rbox(sv, 30, 40, 90, h, null, { c: s ? C.green : C.purple, on: true, r: 3 });
          V.text(sv, 75, 30, s ? "x: [1 × 4096]" : "X: [2000 × 4096]", { size: 12, weight: 600 });
          V.text(sv, 160, 100, "×", { size: 28 });
          V.rbox(sv, 200, 40, 150, 150, "W", { c: C.blue, sub: "[4096 × 14336] · 117 MB", r: 3 });
          V.text(sv, 385, 100, "=", { size: 28 });
          V.rbox(sv, 420, 40, 260, h, null, { c: s ? C.green : C.purple, on: true, r: 3 });
          V.text(sv, 550, 30, s ? "[1 × 14336]" : "[2000 × 14336]", { size: 12, weight: 600 });
          V.text(sv, 360, 228, s ? "decode: 2 × 4096 × 14336 ≈ 0.12 GFLOP for 117 MB read → 1 FLOP/byte"
            : "prefill: 2 × 2000 × 4096 × 14336 ≈ 235 GFLOP for the same 117 MB → 2000 FLOP/byte", { size: 12, color: s ? C.green : C.purple, weight: 600 });
        }
      },
      {
        t: "Arithmetic intensity ≈ tokens per weight read",
        say: "Each weight (2 bytes) is used for 2 FLOPs per token. So FLOP/byte ≈ tokens processed together. The H100 ridge is ~295.",
        steps: 3,
        v: (box, s, V) => {
          const pts = [{ ai: 1, l: "decode, batch 1", c: C.green }, { ai: 64, l: "decode, batch 64", c: C.teal }, { ai: 2000, l: "prefill 2K", c: C.purple, below: true }].slice(0, s + 1);
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 4096, pts });
          V.callout(box, ["Batch-1 decode: AI ≈ 1 → GPU runs at ~3.35 TFLOP/s, <b>0.3%</b> of peak. Memory-bound.",
            "64 sequences share one weight read: AI ≈ 64 → 64× the useful work for almost the same step time.",
            "Prefill of 2,000 tokens: AI ≈ 2,000 ≫ 295 → compute-bound. Tensor cores are the limit."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "The timeline: TTFT, then TPOT per token",
        say: "Llama-3-8B BF16 on one H100, 2,000-token prompt. One prefill pass, then one decode step per output token.",
        steps: 4,
        v: (box, s, V) => {
          const p = phase({ prompt: 2000, batch: 1, out: 200 });
          const ttft = p.ttft * 1e3, tp = p.tpot * 1e3, n = [0, 1, 4, 10][s];
          const items = [{ lane: "GPU", x: 0, w: ttft, l: "prefill 2,000 tokens", c: C.purple }];
          for (let i = 0; i < n; i++) items.push({ lane: "GPU", x: ttft + i * tp, w: tp * 0.92, c: C.green });
          V.gantt(box, ["GPU"], items, { T: ttft + 10 * tp, unit: "ms", marks: [{ x: ttft, l: "TTFT " + V.f(ttft, 0) + " ms", c: C.purple }] });
          V.tokens(box, Array.from({ length: n }, (_, i) => ({ t: "tok" + (i + 2), c: C.green, on: i === n - 1 })).concat(s ? [] : [{ t: "waiting for first token…", c: C.gray, dim: true }]));
          V.callout(box, s ? "Each green step ≈ <b>" + V.f(tp, 1) + " ms</b> (TPOT) = 16 GB of weights ÷ 3.35 TB/s. End-to-end = TTFT + TPOT × (n_out − 1)."
            : "Prefill ≈ 2 × 8.03 B × 2,000 = 32 TFLOP (+1 attention) ÷ (60% × 989 TF/s) ≈ <b>" + V.f(ttft, 0) + " ms</b>.", s ? "ok" : "key");
        }
      },
      {
        t: "Worked example: 2,000 in, 200 out",
        say: "Plug the numbers in. Even with a long prompt, the 199 decode steps dominate the end-to-end time.",
        steps: 2,
        v: (box, s, V) => {
          const p = phase({ prompt: 2000, batch: 1, out: 200 });
          V.kv(box, [
            ["prefill FLOPs", "2 × 8.03e9 × 2,000 ≈ <b>32 TFLOP</b> (+1 TFLOP attention)"],
            ["TTFT @ ~600 TF/s effective", "<b>" + V.f(p.ttft * 1e3, 0) + " ms</b>"],
            ["TPOT floor (16.06 GB + KV) ÷ 3.35 TB/s", "<b>" + V.f(p.tpot * 1e3, 2) + " ms</b> → ≤ " + V.f(1 / p.tpot, 0) + " tok/s"],
            ["end-to-end", s ? "<b>" + V.f((p.ttft + 199 * p.tpot) * 1e3, 0) + " ms</b>" : "?"]
          ]);
          if (s) V.bars(box, [{ l: "prefill (TTFT)", v: p.ttft * 1e3, c: C.purple }, { l: "199 decode steps", v: 199 * p.tpot * 1e3, c: C.green }], { unit: "ms", digits: 0 });
        }
      },
      {
        t: "Batching: decode tokens are nearly free… up to a point",
        say: "Batch B decode reads the weights once for B tokens. Step time barely grows, so throughput rises ~B× until KV reads and compute catch up.",
        v: (box, s, V) => {
          const Bs = [1, 8, 32, 128, 256];
          const ps = Bs.map(b => phase({ prompt: 1024, batch: b, out: 2 }));
          V.html(box, "<b>Step time</b> (8B BF16, 1K-token contexts)");
          V.bars(box, ps.map((p, i) => ({ l: "batch " + Bs[i], v: p.tpot * 1e3, c: p.tCmp > p.tMem ? C.purple : C.green, note: p.tCmp > p.tMem ? "compute-bound" : "memory-bound" })), { unit: "ms", digits: 1 });
          V.html(box, "<b>Throughput</b> = batch ÷ step time");
          V.bars(box, ps.map((p, i) => ({ l: "batch " + Bs[i], v: Bs[i] / p.tpot, c: C.teal })), { unit: "tok/s", digits: 0 });
        }
      },
      {
        t: "Lab: prompt length + batch → prefill vs decode on H100",
        say: "Llama-3-8B on one H100 (60% MFU, full HBM bandwidth). Watch which phase is bound by what, and when KV no longer fits.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "p", l: "Prompt length", min: 100, max: 32000, step: 100, v: 2000, unit: "tokens" },
            { id: "b", l: "Batch (concurrent sequences)", min: 1, max: 256, step: 1, v: 1 },
            { id: "o", l: "Output length", min: 1, max: 2000, step: 1, v: 200, unit: "tokens" },
            { id: "w", l: "Weights", v: 2, opts: [[2, "BF16 (16 GB)"], [1, "FP8 weight-only (8 GB)"]] }
          ], (x, out) => {
            const p = phase({ prompt: x.p, batch: x.b, out: x.o, wbytes: x.w });
            const e2e = p.ttft + p.tpot * (x.o - 1);
            V.kv(out, [
              ["prefill (all " + x.b + " prompts)", "<b>" + fmtT(p.ttft) + "</b> · " + V.f(p.preF / 1e12, 1) + " TFLOP · compute-bound"],
              ["decode step (TPOT)", "<b>" + fmtT(p.tpot) + "</b> · " + (p.tCmp > p.tMem ? "compute-bound" : "memory-bound") + " · AI ≈ " + V.f(p.ai, 1) + " FLOP/B"],
              ["throughput while decoding", V.f(x.b / p.tpot, 0) + " tok/s"],
              ["end-to-end per request", fmtT(e2e)]
            ]);
            V.gantt(out, ["prefill", "decode"], [{ lane: "prefill", x: 0, w: p.ttft * 1e3, l: "TTFT", c: C.purple },
              { lane: "decode", x: p.ttft * 1e3, w: p.tpot * (x.o - 1) * 1e3, l: (x.o - 1) + " × TPOT", c: C.green }], { T: e2e * 1e3, unit: "ms" });
            V.roof(out, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 4096, pts: [
              { ai: Math.min(4096, x.p * x.b), l: "prefill", c: C.purple, below: true }, { ai: Math.max(0.5, Math.min(4096, p.ai)), l: "decode", c: C.green }] });
            V.mem(out, [{ l: "weights", v: p.wB / 1e9, c: C.blue }, { l: "KV", v: p.kvGB, c: C.orange }], 80, { title: "H100 80 GB at the end of generation" });
          });
        }
      },
      {
        t: "Pitfall: the phases fight for one GPU",
        say: "A long prefill arriving mid-stream freezes everyone's decode. And speeding up one phase does little for the other.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          const lanes = ["user A decode", "user B prefill"];
          if (!s) {
            for (let i = 0; i < 4; i++) items.push({ lane: lanes[0], x: i * 6, w: 5, c: C.green });
            items.push({ lane: lanes[1], x: 24, w: 54, l: "8K-token prefill ≈ 250 ms", c: C.purple });
            for (let i = 0; i < 4; i++) items.push({ lane: lanes[0], x: 79 + i * 6, w: 5, c: C.green });
          } else {
            for (let i = 0; i < 14; i++) {
              items.push({ lane: lanes[0], x: i * 7.5, w: 2.5, c: C.green });
              if (i < 12) items.push({ lane: lanes[1], x: i * 7.5 + 2.5, w: 4.5, c: C.purple });
            }
          }
          V.gantt(box, lanes, items, { T: 105, unit: "time", marks: s ? [] : [{ x: 24, l: "A's TPOT spikes", c: C.red }] });
          V.cmp(box, [
            { h: s ? "Chunked prefill" : "Problem: head-of-line blocking", c: s ? C.green : C.red, items: s ? ["Split prefill into chunks", "Mix each chunk with decode tokens in one step", "Smooth TPOT, slightly later TTFT"] : ["Decode waits for the whole prefill", "User A sees a long pause mid-answer"] },
            { h: "Optimise the right phase", c: C.blue, items: ["Weight quantisation (INT4/FP8): decode bytes ↓ → TPOT ↓ a lot", "Prefill: needs more FLOP/s (FP8 tensor cores, more GPUs)", "P/D disaggregation: separate prefill and decode GPUs"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B, 2,000-token prompt, ~600 TFLOP/s effective. Prefill time in ms (ignore attention)?", num: 53.3, tol: 0.05, unit: "ms",
        why: "2 × 8e9 × 2,000 = 3.2e13 FLOP ÷ 6e14 FLOP/s ≈ 0.053 s." },
      { q: "Batch-1 decode ceiling for 16 GB of BF16 weights on 3.35 TB/s HBM, in tokens/s?", num: 209, tol: 0.05, unit: "tok/s",
        why: "Each token reads all weights: 3.35e12 ÷ 16e9 ≈ 209 tok/s (KV reads lower it further)." },
      { q: "Decode arithmetic intensity on the linear layers is approximately…", opts: ["the prompt length", "the batch size", "always ~295", "the vocabulary size"], a: 1,
        why: "One weight read is shared by B tokens (2 FLOPs per weight per token, 2 bytes per weight) → AI ≈ B." },
      { q: "You quantise weights from BF16 to INT4 (weight-only). What happens?", opts: ["TTFT and TPOT both drop ~4×", "TPOT drops a lot; TTFT barely changes", "TTFT drops a lot; TPOT unchanged", "Neither changes"], a: 1,
        why: "Decode is bound by weight bytes (4× fewer). Prefill is bound by FLOPs, which weight-only quantisation doesn't reduce." }
    ],
    build: {
      task: "Build a prefill/decode latency estimator and confirm the matmul-vs-matvec effect on your own CPU with NumPy.",
      steps: [
        "estimate(params, prompt, out, batch): TTFT = 2·P·prompt·batch / (MFU·peak); TPOT = max(bytes/BW, 2·P·batch/(MFU·peak)).",
        "Print TTFT, TPOT and E2E for Llama-3-8B on H100 at batch 1, 16, 256.",
        "Measure: time W @ x for x with 1 column vs 512 columns; compute achieved GFLOP/s for each."
      ],
      code: `import numpy as np, time

PEAK, BW, MFU = 989e12, 3.35e12, 0.6           # H100 SXM, BF16 dense

def estimate(P, prompt, out, batch=1, wbytes=2, kv_tok=131072):
    ttft = 2 * P * prompt * batch / (MFU * PEAK)
    ctx = prompt + out / 2
    t_mem = (P * wbytes + batch * ctx * kv_tok) / BW
    t_cmp = 2 * P * batch / (MFU * PEAK)
    tpot = max(t_mem, t_cmp)
    return ttft, tpot, ttft + tpot * (out - 1), "mem" if t_mem >= t_cmp else "compute"

for b in (1, 16, 256):
    ttft, tpot, e2e, bound = estimate(8.03e9, 2000, 200, b)
    print(f"batch {b:3}: TTFT {ttft*1e3:7.1f} ms  TPOT {tpot*1e3:5.2f} ms ({bound})  "
          f"E2E {e2e:5.2f} s  {b/tpot:7.0f} tok/s")

W = np.random.rand(4096, 4096).astype(np.float32)
for cols in (1, 512):
    x = np.random.rand(4096, cols).astype(np.float32)
    W @ x
    t = time.perf_counter(); reps = 20
    for _ in range(reps): W @ x
    dt = (time.perf_counter() - t) / reps
    print(f"{cols:4} cols: {2 * 4096 * 4096 * cols / dt / 1e9:8.1f} GFLOP/s  (AI ~ {cols} FLOP per weight read)")`,
      check: "Batch-1 TPOT ≈ 4.9 ms (mem); batch 256 gives ~50× the tok/s of batch 1. On CPU the 512-column matmul achieves far more GFLOP/s than the 1-column matvec — same effect as the GPU."
    },
    misc: [
      "Why ~60% MFU for prefill? Real kernels lose time to attention, norms, launch gaps and imperfect tiling. 40–70% of peak is typical for large prefills; short prompts (< ~300 tokens on H100) fall below the ridge and become memory-bound too, so TTFT has a floor of roughly one full weight read.",
      "Decode at batch B: linear-layer AI ≈ B (BF16 weights) and ≈ 2B for FP8 weights, but attention AI stays ~constant (each sequence reads its own KV), so at large batch and long context the KV read — not the weights — dominates step time. That's why KV quantisation, GQA (F4) and paged/prefix caching (M-pillar) matter for throughput.",
      "TTFT also includes queueing time and tokenization; under load the scheduler decides how many prefills to admit per step. Chunked prefill (vLLM, SGLang) caps tokens per step (e.g. 512–2048) so TPOT stays smooth. P/D disaggregation runs prefill and decode on separate GPU pools and ships the KV cache between them over NVLink/RDMA (chat ratio ~1:3–1:5 prefill:decode workers).",
      "Interview framing: 'Long prompts hurt TTFT; long answers hurt end-to-end latency. Prefill is FLOP-bound, decode is byte-bound. To speed decode: fewer bytes (quantise weights/KV, GQA, MoE) or more tokens per byte (batching, speculative decoding). To speed prefill: more FLOP/s (FP8, TP) or less work (prefix caching).'"
    ]
  };
})();
