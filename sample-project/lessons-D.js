// Visual lessons — pillar D (Distributed serving): D1–D7. Schema: see learn-kit.js header, lessons-F.js (F1), lessons-M.js (M1).
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // ── shared facts (agree with topics.js / window.NUMBERS) ──
  const GC = [C.blue, C.orange, C.green, C.purple, C.teal, C.pink, C.yellow, C.sky];
  const MODELS = {
    "8b": { n: "Llama-3-8B", L: 32, d: 4096, kvKiB: 128, wGB: 16, P: 8e9 },
    "70b": { n: "Llama-3-70B", L: 80, d: 8192, kvKiB: 320, wGB: 140, P: 70e9 },
    "405b": { n: "Llama-3.1-405B", L: 126, d: 16384, kvKiB: 504, wGB: 810, P: 405e9 }
  };
  const USABLE = 72;          // GB usable per 80 GB H100 (90%)
  const HBM = 3.35e12;        // B/s
  const PEAK = 989e12;        // dense BF16 FLOP/s
  const NVL_DIR = 450e9;      // NVLink ~900 GB/s total = ~450 GB/s each direction
  const heat = r => r <= 1.05 ? C.green : r <= 1.3 ? C.yellow : r <= 1.7 ? C.orange : C.red;

  // ═════════════════════════════════════════════════════════════════════════
  L.D1 = {
    min: 50,
    goals: [
      "Draw how DP, TP, PP, EP and CP each cut a model across GPUs",
      "Say what each one communicates, and how often",
      "Compute weights per GPU and all-reduce traffic for a TP × PP layout",
      "Explain why PP is a poor latency choice when TP fits inside one node"
    ],
    frames: [
      {
        t: "Why split a model at all?",
        say: "Llama-3-70B in BF16 is 140 GB. One H100 has 80 GB (≈72 GB usable). Something has to give.",
        steps: 3,
        v: (box, s, V) => {
          const tp = [1, 2, 4][s], w = 140 / tp;
          V.mem(box, [{ l: "weights", v: w, c: C.blue }, { l: "KV room", v: Math.max(0, USABLE - w), c: C.green }], USABLE,
            { title: (tp === 1 ? "1 GPU" : "each of " + tp + " GPUs") + " · usable 72 GB (90% of 80 GB)" });
          const sv = V.svg(box, 720, 90);
          for (let i = 0; i < 4; i++) V.rbox(sv, 10 + i * 178, 15, 165, 60, "GPU " + i, { c: GC[i], sub: i < tp ? V.f(w) + " GB of weights" : "unused", dim: i >= tp, on: i < tp });
          V.callout(box, [
            "140 GB on one GPU: over by 68 GB. It won't even load.",
            "Split over 2 GPUs: 70 GB each. Fits — but only 2 GB per GPU (4 GB total) is left for KV cache. Barely usable.",
            "4 GPUs: 35 GB each, 37 GB per GPU (148 GB total) for KV. Now it can serve real traffic. <b>How</b> to split is the question: five ways follow."][s], s === 2 ? "ok" : "warn");
        }
      },
      {
        t: "DP: full copies (replicas)",
        say: "Data parallel = N independent copies. A router spreads requests. No GPU-to-GPU traffic at all.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 10, 95, 120, 60, "Router", { c: C.gray, sub: "load balancer" });
          for (let r = 0; r < 3; r++) {
            const y = 12 + r * 80, on = s > 0 && (s - 1) % 3 === r;
            V.rbox(sv, 340, y, 370, 62, "Replica " + r + " — full Llama-3-8B", { c: GC[r], sub: "1 GPU · 16 GB weights · its own KV cache", on });
            V.arrow(sv, 132, 125, 336, y + 31, { c: on ? GC[r] : C.gray, dash: !on, label: on ? "request " + s : null });
          }
          V.callout(box, s === 0 ? "Each replica holds the whole model and its own KV cache."
            : "Request " + s + " → replica " + ((s - 1) % 3) + ". Replicas never talk to each other. Throughput ×3; latency per request unchanged. Requirement: the model must fit in one replica.");
        }
      },
      {
        t: "TP: split every matrix",
        say: "Tensor parallel cuts each weight matrix across GPUs. Step through one MLP block on 4 GPUs.",
        steps: 5,
        v: (box, s, V) => {
          const sv = V.svg(box, 760, 290);
          const strips = (x, y, w, h, n, vert, on) => {
            for (let i = 0; i < n; i++) {
              const a = vert ? { x: x + i * w / n, y, width: w / n - 2, height: h, rx: 3 } : { x, y: y + i * h / n, width: w, height: h / n - 2, rx: 3 };
              const r = V.s(sv, "rect", a);
              const c = on && n > 1 ? GC[i] : C.gray;
              r.style.cssText = "fill:" + c + ";fill-opacity:" + (on ? 0.55 : 0.18) + ";stroke:" + c;
            }
          };
          const y = 40, h = 120;
          strips(10, y, 50, h, 1, true, false); V.text(sv, 35, 28, "X [T, d]", { size: 12 });
          V.text(sv, 75, 100, "×", { size: 20 });
          strips(90, y, 160, h, 4, true, s >= 1); V.text(sv, 170, 28, "W1 [d, ffn]", { size: 12 });
          V.text(sv, 265, 100, "=", { size: 20 });
          strips(280, y, 80, h, 4, true, s >= 2); V.text(sv, 320, 28, "Y = GELU(X·W1)", { size: 12 });
          V.text(sv, 375, 100, "×", { size: 20 });
          strips(390, y, 80, h, 4, false, s >= 3); V.text(sv, 430, 28, "W2 [ffn, d]", { size: 12 });
          V.text(sv, 485, 100, "=", { size: 20 });
          strips(500, y, 50, h, 1, true, false); V.text(sv, 525, 28, "Z [T, d]", { size: 12 });
          if (s >= 1) for (let i = 0; i < 4; i++) V.text(sv, 110 + i * 40, 172, "GPU" + i, { size: 10, color: GC[i] });
          if (s >= 3) {
            for (let i = 0; i < 4; i++) {
              V.rbox(sv, 10 + i * 120, 200, 105, 44, "Z" + i, { c: GC[i], sub: "partial sum", fs: 12 });
              V.arrow(sv, 62 + i * 120, 246, 560, 266, { c: s >= 4 ? GC[i] : C.gray, dash: s < 4 });
            }
            V.rbox(sv, 565, 200, 185, 80, s >= 4 ? "Z = Z0+Z1+Z2+Z3" : "need a sum…", { c: s >= 4 ? C.red : C.gray, sub: s >= 4 ? "all-reduce → on every GPU" : "", on: s >= 4, fs: 12 });
          }
          V.callout(box, [
            "One MLP block on one GPU: Z = GELU(X·W1)·W2. Llama-3-70B: d = 8,192, ffn = 28,672.",
            "<b>Column-parallel</b>: cut W1 by columns. GPU i keeps column block i. X is copied to every GPU.",
            "Each GPU computes its own slice of Y (and GELU on it). No communication: columns are independent.",
            "<b>Row-parallel</b>: cut W2 by rows to match. GPU i multiplies its Y slice by its rows → a full-size Z, but only a partial sum.",
            "<b>All-reduce</b> adds the 4 partials → every GPU has the true Z. Attention does the same (heads split) → 2 all-reduces per layer (topic D2)."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "PP: split layers into stages",
        say: "Pipeline parallel gives each GPU a slice of the layers. Data flows stage to stage. Idle slots are 'bubbles'.",
        steps: 2,
        v: (box, s, V) => {
          const lanes = ["GPU0 L1–20", "GPU1 L21–40", "GPU2 L41–60", "GPU3 L61–80"];
          const m = s === 0 ? 1 : 4, items = [];
          for (let i = 0; i < m; i++) for (let j = 0; j < 4; j++) items.push({ lane: j, x: i + j, w: 0.95, l: "mb" + (i + 1), c: GC[i] });
          V.gantt(box, lanes, items, { T: 7, tick: 1, unit: "slots" });
          const busy = m * 4, total = 4 * (m + 3);
          V.bars(box, [{ l: "busy", v: 100 * busy / total, c: C.green }, { l: "bubble (idle)", v: 100 - 100 * busy / total, c: C.red }], { unit: "%", max: 100, digits: 0 });
          V.callout(box, s === 0
            ? "One batch: each GPU works 1 slot of 4 → 75% idle (the bubble). And one token still visits all 4 stages in order."
            : "4 micro-batches: total 4 + 3 = 7 slots, each GPU busy 4 → bubble = (PP−1)/(m+PP−1) = 3/7 ≈ 43%. Only activations [T, d] cross stages — cheap, so PP works across nodes.");
        }
      },
      {
        t: "EP and CP: split experts, split the sequence",
        say: "Expert parallel spreads MoE experts over GPUs. Context parallel spreads the tokens of one long prompt.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            const pick = [[0, 5], [2, 3], [5, 7], [1, 5], [4, 6], [5, 0]];
            V.flow(box, [{ l: "tokens", c: C.gray }, { l: "router", s: "top-2", c: C.blue }, { l: "all-to-all", s: "dispatch", c: C.red },
              { l: "experts", s: "on 4 GPUs", c: C.purple }, { l: "all-to-all", s: "combine", c: C.red }]);
            V.grid(box, 6, 8, (r, c) => pick[r].includes(c) ? { c: GC[c >> 1], t: "✓" } : { c: "var(--panel2)" },
              { rowLabels: ["tok 1", "tok 2", "tok 3", "tok 4", "tok 5", "tok 6"], colLabels: ["E0", "E1", "E2", "E3", "E4", "E5", "E6", "E7"], cell: 34,
                caption: "colour = GPU holding the expert: E0–1 GPU0 · E2–3 GPU1 · E4–5 GPU2 · E6–7 GPU3" });
            V.callout(box, "Each token travels to the GPUs that hold its 2 experts (dispatch), and results travel back (combine). E5 is popular → GPU2 does the most work (topic D6).");
          } else {
            V.tokens(box, Array.from({ length: 16 }, (_, i) => ({ t: "t" + i, c: GC[i >> 2], on: true })));
            V.grid(box, 16, 16, (r, c) => c <= r ? { c: GC[r >> 2], o: 0.75 } : null,
              { cell: 13, gap: 1, caption: "causal attention: row = query token, column = key token. GPU3's rows hold 58 cells, GPU0's only 10." });
            V.callout(box, "Context parallel splits a long prompt by position. Each GPU holds ¼ of the tokens and their KV; K/V blocks circulate in a ring (ring attention). Later chunks do more work → zig-zag assignment (topic D9).");
          }
        }
      },
      {
        t: "The five side by side",
        say: "Know for each: what is split, what crosses the wire, and when you'd use it. Real deployments combine them.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "DP", c: C.blue, items: ["Splits: nothing (copies)", "Comm: none", "Use: more throughput"], foot: "Scale-out knob" },
            { h: "TP", c: C.red, items: ["Splits: every matrix", "Comm: 2 all-reduces / layer", "Use: fit + lower latency, inside NVLink"], foot: "Usually TP ≤ 8" },
            { h: "PP", c: C.orange, items: ["Splits: layers into stages", "Comm: activations per stage", "Use: model > one node"], foot: "Adds latency + bubbles" },
            { h: "EP", c: C.purple, items: ["Splits: MoE experts", "Comm: all-to-all / MoE layer", "Use: DeepSeek, Mixtral"], foot: "Hot experts → imbalance" },
            { h: "CP", c: C.teal, items: ["Splits: the sequence", "Comm: K/V ring passes", "Use: 128K–1M prefill"], foot: "Zig-zag for balance" }
          ]);
          V.grid(box, 2, 8, (r, c) => ({ c: GC[c >> 2], t: "s" + r + "·t" + (c % 4), o: 0.85 }),
            { rowLabels: ["stage 0", "stage 1"], colLabels: ["", "replica 0", "", "", "", "replica 1", "", ""], cell: 44,
              caption: "TP=4 × PP=2 × DP=2 = 16 GPUs. GPUs = TP × PP × DP (EP usually reuses the DP×TP ranks)." });
        }
      },
      {
        t: "Lab: memory and traffic per GPU",
        say: "Pick a model, dtype and layout. See weights per GPU, KV room, all-reduce traffic and a rough decode step time.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "70b", opts: [["8b", "Llama-3-8B (16 GB)"], ["70b", "Llama-3-70B (140 GB)"], ["405b", "Llama-3.1-405B (810 GB)"]] },
            { id: "b", l: "Weight dtype", v: 2, opts: [[2, "BF16 (2 B)"], [1, "FP8 (1 B)"]] },
            { id: "tp", l: "TP (GPUs per stage)", v: 4, opts: [[1, "TP=1"], [2, "TP=2"], [4, "TP=4"], [8, "TP=8"]] },
            { id: "pp", l: "PP (stages)", v: 1, opts: [[1, "PP=1"], [2, "PP=2"], [4, "PP=4"]] },
            { id: "bt", l: "Decode batch (tokens per step)", min: 1, max: 256, step: 1, v: 64 }
          ], (x, out) => {
            const m = MODELS[x.m], tp = x.tp, pp = x.pp, n = tp * pp;
            const wG = m.wGB * x.b / 2 / n, room = USABLE - wG;
            const msg = x.bt * m.d * 2;
            const nAR = tp > 1 ? 2 * m.L : 0;
            const arGPU = tp > 1 ? 2 * (m.L / pp) * 2 * (tp - 1) / tp * msg : 0;
            const tRead = wG * 1e9 / HBM * pp;
            const tAR = tp > 1 ? nAR * (10e-6 + 2 * (tp - 1) / tp * msg / NVL_DIR) : 0;
            const tPP = (pp - 1) * (5e-6 + msg / 50e9);
            const step = tRead + tAR + tPP;
            const per = Math.ceil(m.L / pp);
            V.grid(out, pp, tp, (r, c) => ({ c: GC[r], t: "L" + (r * per + 1) + "–" + Math.min(m.L, (r + 1) * per), o: 0.85 }),
              { rowLabels: Array.from({ length: pp }, (_, i) => "stage " + i), cell: 64, caption: n + " GPUs: each column is a TP shard, each row a PP stage" });
            V.mem(out, [{ l: "weights", v: wG, c: C.blue }, { l: "KV room", v: Math.max(0, room), c: C.green }], USABLE, { title: "one GPU (72 GB usable)" });
            V.kv(out, [
              ["Weights per GPU", V.f(wG, 1) + " GB"],
              ["KV room (all GPUs)", room > 0 ? V.f(room * n, 0) + " GB" : "<b style='color:#eb5757'>doesn't fit</b>"],
              ["All-reduces per decode step", nAR + (tp > 1 ? " (2 × " + m.L + " layers)" : " (TP=1)")],
              ["All-reduce bytes sent per GPU / step", V.f(arGPU / 1048576, 1) + " MiB"],
              ["Rough decode step (one token's path)", "<b>" + V.f(step * 1e3, 1) + " ms</b> → " + V.f(1 / step, 0) + " tok/s per sequence"]
            ]);
            V.bars(out, [{ l: "weight reads", v: tRead * 1e3, c: C.blue }, { l: "TP all-reduces", v: tAR * 1e3, c: C.red }, { l: "PP hops", v: tPP * 1e3, c: C.orange }], { unit: "ms", digits: 2 });
            if (room <= 0) V.callout(out, "Weights per GPU exceed 72 GB. Raise TP/PP or use FP8.", "warn");
            else if (room < 8) V.callout(out, "Fits, but almost no KV room per GPU → very few concurrent users.", "warn");
            else if (pp > 1) V.callout(out, "PP multiplies weight-read time on one token's path: stages run one after another. Use it only when TP inside a node can't fit the model.", "warn");
            else V.callout(out, "TP: all shards read at once, then sync. Comm grows with TP and batch; it's paid 2 × layers times per step.", "ok");
          });
        }
      },
      {
        t: "Common mistake: PP for latency",
        say: "Same 4 GPUs, Llama-3-70B BF16, one token of decode. TP reads in parallel; PP reads in sequence.",
        steps: 2,
        v: (box, s, V) => {
          const rd = 35e9 / HBM * 1e3;
          if (s === 0) {
            const items = [];
            for (let i = 0; i < 4; i++) { items.push({ lane: i, x: 0, w: rd, l: "read 35 GB", c: GC[i] }); items.push({ lane: i, x: rd, w: 1.6, l: "AR", c: C.red }); }
            V.gantt(box, ["TP GPU0", "TP GPU1", "TP GPU2", "TP GPU3"], items, { T: 45, tick: 5, unit: "ms", marks: [{ x: rd + 1.6, l: "token ≈ 12 ms", c: C.green }] });
            V.callout(box, "TP=4: all 4 GPUs read their 35 GB quarter at once: 35 GB ÷ 3.35 TB/s ≈ 10.4 ms, plus ~1.6 ms of all-reduces (160 × ~10 µs) ≈ <b>12 ms/token</b>.", "ok");
          } else {
            const items = [0, 1, 2, 3].map(i => ({ lane: i, x: i * rd, w: rd, l: "L" + (20 * i + 1) + "–" + (20 * i + 20), c: GC[i] }));
            V.gantt(box, ["PP GPU0", "PP GPU1", "PP GPU2", "PP GPU3"], items, { T: 45, tick: 5, unit: "ms", marks: [{ x: 4 * rd, l: "token ≈ 42 ms", c: C.red }] });
            V.callout(box, "PP=4: the token visits stage 1, then 2, 3, 4. Each reads 35 GB → 4 × 10.4 ≈ <b>42 ms/token</b>, 3.5× slower. PP raises throughput (other requests fill the stages), never one request's latency.", "warn");
          }
        }
      }
    ],
    quiz: [
      { q: "Which parallelism adds an all-reduce inside every transformer layer?", opts: ["Data parallel", "Tensor parallel", "Pipeline parallel", "Context parallel"], a: 1,
        why: "TP splits each matrix, so partial results must be summed: 2 all-reduces per layer (attention + MLP)." },
      { q: "Llama-3-70B in BF16 (140 GB) on TP=4 × PP=2. Weights per GPU in GB?", num: 17.5, tol: 0.02, unit: "GB",
        why: "140 GB ÷ (4 × 2) = 17.5 GB per GPU." },
      { q: "You serve Llama-3-70B on one 8×H100 node and care about per-token latency. Best layout?", opts: ["PP=8", "TP inside the node (TP=4 ×2 replicas, or TP=8)", "PP=2 across two nodes", "DP=8 with one full copy per GPU"], a: 1,
        why: "TP splits the per-token work across GPUs over fast NVLink. PP adds sequential stages. DP=8 doesn't fit (140 GB > 80 GB)." },
      { q: "TP=4, PP=2, DP=3. How many GPUs?", num: 24, tol: 0.001, unit: "GPUs",
        why: "GPUs = TP × PP × DP = 4 × 2 × 3 = 24." }
    ],
    build: {
      task: "Prove that column-parallel + row-parallel TP gives the same result as one GPU, then tabulate layouts for 70B.",
      steps: [
        "Build a tiny MLP: Z = GELU(X·W1)·W2 with NumPy.",
        "Split W1 by columns and W2 by rows into TP shards; compute each shard's partial Z without communication.",
        "Sum the partials (that's the all-reduce) and compare with the single-GPU result.",
        "Write plan() that returns weights per GPU and all-reduce MiB per GPU per decode step for TP/PP choices."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
T, d, TP = 4, 64, 4
X = rng.standard_normal((T, d))
W1 = rng.standard_normal((d, 4 * d)) / np.sqrt(d)
W2 = rng.standard_normal((4 * d, d)) / np.sqrt(4 * d)
gelu = lambda x: 0.5 * x * (1 + np.tanh(0.7978845608 * (x + 0.044715 * x**3)))

ref = gelu(X @ W1) @ W2                                    # one GPU
W1s = np.split(W1, TP, axis=1)                             # column parallel
W2s = np.split(W2, TP, axis=0)                             # row parallel
partials = [gelu(X @ W1s[r]) @ W2s[r] for r in range(TP)]  # no comm needed
Z = sum(partials)                                          # the all-reduce
print("max |Z - ref| =", np.abs(Z - ref).max())

def plan(params_b, layers, d_model, tp, pp, batch, bytes_w=2):
    w_gpu = params_b * bytes_w / (tp * pp)                 # GB
    msg = batch * d_model * 2                              # BF16 activations
    ar = 2 * (layers / pp) * 2 * (tp - 1) / tp * msg       # ring bytes / GPU / step
    return w_gpu, ar / 2**20

for tp, pp in [(1, 1), (2, 1), (4, 1), (8, 1), (4, 2)]:
    w, mib = plan(70, 80, 8192, tp, pp, batch=64)
    print(f"TP={tp} PP={pp}: {w:6.1f} GB/GPU, all-reduce {mib:6.1f} MiB/GPU/step, fits 72 GB: {w < 72}")`,
      check: "Max error is ~1e-15. TP=8 PP=1 prints 17.5 GB/GPU and 280 MiB/GPU/step; TP=1 doesn't fit."
    },
    misc: [
      "Megatron-style TP pairs a column-parallel matmul with a row-parallel one so only one all-reduce is needed per pair: attention (QKV split by heads, output projection split by rows) and MLP (up/gate by columns, down by rows) → 2 all-reduces per layer. 'Sequence parallel' variants replace each all-reduce with reduce-scatter + all-gather so norms/activations are sharded too.",
      "TP is bounded by heads and by the NVLink domain. With 8 KV heads, TP > 8 forces KV-head replication. TP should divide the query and KV head counts. Crossing nodes means InfiniBand (~50 GB/s vs ~900 GB/s NVLink), which makes per-layer all-reduces painful (topic H9).",
      "PP is the tool when a model doesn't fit in one node: Llama-3.1-405B BF16 = 810 GB > 8 × 80 GB, so TP=8 inside each node and PP=2 across nodes. Only one activation tensor crosses each stage boundary. In serving, continuous batching fills the stages with different requests, so throughput is fine; per-token latency is not reduced.",
      "Wide-EP MoE serving (DeepSeek style) runs attention data-parallel (no TP all-reduce, each GPU serves its own requests) and the MoE layers expert-parallel across all GPUs, connected by all-to-all (topic D6).",
      "Interview frame: GPUs = TP × PP × DP. Ask in order: does it fit (TP, then PP)? Is latency OK (prefer TP, avoid PP)? Is throughput enough (add DP replicas)? (topic D3)"
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  const LET = ["A", "B", "C", "D"];
  function ringStates(N) {
    let st = Array.from({ length: N }, (_, g) => Array.from({ length: N }, () => 1 << g));
    const cp = a => a.map(r => r.slice());
    const out = [{ st: cp(st), recv: [], ph: "start" }];
    for (let ph = 0; ph < 2; ph++) for (let k = 0; k < N - 1; k++) {
      const nx = cp(st), recv = [];
      for (let i = 0; i < N; i++) {
        const c = ph === 0 ? (i - k + 4 * N) % N : (i + 1 - k + 4 * N) % N, d = (i + 1) % N;
        nx[d][c] = ph === 0 ? nx[d][c] | st[i][c] : st[i][c];
        recv.push([d, c, i]);
      }
      st = nx;
      out.push({ st: cp(st), recv, ph: ph ? "ag" : "rs", k });
    }
    return out;
  }
  const bits = m => LET.filter((_, i) => m & (1 << i)).join("");
  const arTime = (M, N, bw, a) => ({ lat: 2 * (N - 1) * a, bwT: 2 * (N - 1) / N * M / bw });

  L.D2 = {
    min: 50,
    goals: [
      "Explain all-reduce, reduce-scatter, all-gather and all-to-all with a 4-GPU picture",
      "Walk the ring all-reduce step by step and derive 2(N−1)/N × message",
      "Estimate all-reduce time from size, GPU count, bandwidth and latency",
      "Compute the per-step all-reduce cost of Llama-3-70B at TP=8"
    ],
    frames: [
      {
        t: "Four collectives on 4 GPUs",
        say: "Rows are GPUs, columns are chunks of a message. Letters show whose data a cell holds. Σ = summed over all GPUs.",
        steps: 4,
        v: (box, s, V) => {
          const OPS = [
            { n: "All-reduce", use: "TP: sum the partial outputs, every layer", b: (g, c) => [LET[g] + c, GC[g]], a: (g, c) => ["Σ" + c, C.green] },
            { n: "Reduce-scatter", use: "first half of all-reduce: each GPU ends with ONE summed chunk", b: (g, c) => [LET[g] + c, GC[g]], a: (g, c) => c === g ? ["Σ" + c, C.green] : null },
            { n: "All-gather", use: "second half: everyone collects every chunk", b: (g, c) => c === g ? [LET[g] + c, GC[g]] : null, a: (g, c) => [LET[c] + c, GC[c]] },
            { n: "All-to-all", use: "MoE: GPU g sends chunk c to GPU c (dispatch / combine)", b: (g, c) => [LET[g] + c, GC[g]], a: (g, c) => [LET[c] + g, GC[c]] }
          ];
          const op = OPS[s], rw = V.row(box);
          [["before", op.b], ["after", op.a]].forEach(([h, fn]) => {
            const col = V.col(rw);
            V.html(col, "<b>" + op.n + "</b> — " + h);
            V.grid(col, 4, 4, (g, c) => { const v = fn(g, c); return v ? { t: v[0], c: v[1] } : null; },
              { rowLabels: ["GPU0", "GPU1", "GPU2", "GPU3"], colLabels: ["c0", "c1", "c2", "c3"], cell: 40 });
          });
          V.callout(box, "<b>" + op.n + ":</b> " + op.use + (s === 0 ? ". All-reduce = reduce-scatter + all-gather (next two)." : "."));
        }
      },
      {
        t: "Why a ring? No single hot link",
        say: "Naive: everybody sends to one GPU. Ring: everybody sends a small piece to a neighbour, all at once.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          const P = [[80, 30], [500, 30], [500, 180], [80, 180]];
          P.forEach((p, i) => V.rbox(sv, p[0], p[1], 140, 44, "GPU" + i, { c: GC[i], on: s === 1 || i === 0 }));
          const ctr = i => [P[i][0] + 70, P[i][1] + 22];
          if (s === 0) {
            [1, 2, 3].forEach(i => { const a = ctr(i), b = ctr(0); V.arrow(sv, a[0] - 70 * Math.sign(a[0] - b[0]), a[1] - 22 * Math.sign(a[1] - b[1]), b[0] + 75 * Math.sign(a[0] - b[0]), b[1] + 26 * Math.sign(a[1] - b[1]), { c: C.red, label: "M" }); });
            V.text(sv, 150, 120, "GPU0 receives 3M, sends 3M back", { size: 13, color: C.red, weight: 600 });
          } else {
            [[220, 52, 496, 52], [570, 78, 570, 176], [496, 202, 224, 202], [150, 176, 150, 78]].forEach(a => V.arrow(sv, a[0], a[1], a[2], a[3], { c: C.green, label: "M/4 per step" }));
            V.text(sv, 360, 125, "every link busy, none overloaded", { size: 13, color: C.green, weight: 600 });
          }
          V.callout(box, s === 0
            ? "Naive: GPU0's link carries 3 × M each way while the other links idle. Time grows with N."
            : "Ring: each step, every GPU sends ¼ of the message to its right neighbour. 2 × 3 steps → each GPU sends 2 × ¾ × M = 1.5 M in total.", s ? "ok" : "warn");
        }
      },
      {
        t: "Ring all-reduce, step by step",
        say: "Press ▶. Steps 1–3 reduce-scatter (add as you pass), steps 4–6 all-gather (copy the finished sums).",
        steps: 7,
        v: (box, s, V) => {
          const S = ringStates(4)[s];
          const rw = V.row(box);
          const sv = V.svg(V.col(rw), 300, 260);
          const pos = i => { const a = (-90 + 90 * i) * Math.PI / 180; return [150 + 95 * Math.cos(a), 130 + 95 * Math.sin(a)]; };
          for (let i = 0; i < 4; i++) {
            const p = pos(i), q = pos((i + 1) % 4);
            const r = S.recv.find(x => x[2] === i);
            V.arrow(sv, p[0] + (q[0] - p[0]) * 0.3, p[1] + (q[1] - p[1]) * 0.3, p[0] + (q[0] - p[0]) * 0.7, p[1] + (q[1] - p[1]) * 0.7,
              { c: r ? (S.ph === "rs" ? C.purple : C.green) : C.gray, dash: !r, label: r ? "c" + r[1] : null });
          }
          for (let i = 0; i < 4; i++) { const p = pos(i); V.rbox(sv, p[0] - 34, p[1] - 17, 68, 34, "GPU" + i, { c: GC[i], on: true }); }
          const col = V.col(rw);
          V.grid(col, 4, 4, (g, c) => {
            const m = S.st[g][c], n = bits(m).length, got = S.recv.some(x => x[0] === g && x[1] === c);
            return { t: bits(m), c: n === 4 ? C.green : n === 1 ? GC[g] : C.purple, o: n === 4 ? 1 : 0.45 + 0.15 * n, b: got ? C.yellow : null };
          }, { rowLabels: ["GPU0", "GPU1", "GPU2", "GPU3"], colLabels: ["c0", "c1", "c2", "c3"], cell: 50, caption: "cell = which GPUs' data is summed in it · yellow = just received" });
          V.callout(box, s === 0 ? "Start: each GPU has its own full message (A, B, C, D), cut into 4 chunks."
            : S.ph === "rs" ? "Reduce-scatter " + (S.k + 1) + "/3: each GPU sends one chunk (¼ of M) right; the receiver <b>adds</b> it." + (S.k === 2 ? " Now each GPU owns one fully summed chunk (ABCD)." : "")
            : "All-gather " + (S.k + 1) + "/3: each GPU forwards a finished chunk; the receiver <b>copies</b> it." + (S.k === 2 ? " Done: every GPU has every sum. Sent per GPU: 6 × M/4 = 1.5 M." : ""), s === 6 ? "ok" : "key");
        }
      },
      {
        t: "Bytes per GPU: 2(N−1)/N × message",
        say: "Each GPU sends (N−1) chunks in each half, each chunk M/N. Total 2(N−1)/N × M — almost 2M, whatever N is.",
        v: (box, s, V) => {
          V.bars(box, [2, 4, 8, 16, 64].map((N, i) => ({ l: "N = " + N, v: 2 * (N - 1) / N, c: GC[i], note: 2 * (N - 1) + " sequential steps" })), { unit: "× M sent per GPU", max: 2, digits: 3 });
          V.callout(box, "Bandwidth cost is nearly flat in N (ring is bandwidth-optimal). But the number of sequential steps, 2(N−1), grows → the <b>latency</b> term grows with N.");
        }
      },
      {
        t: "Worked: Llama-3-70B decode at TP=8",
        say: "Batch of 64 tokens per decode step, BF16 activations, 8 GPUs on NVLink (~450 GB/s each way).",
        steps: 4,
        v: (box, s, V) => {
          const M = 64 * 8192 * 2, sent = 1.75 * M, t = 10e-6 + sent / NVL_DIR;
          V.kv(box, [
            ["Message per all-reduce", "64 × 8,192 × 2 B = <b>1 MiB</b>"],
            ["All-reduces per step", s >= 1 ? "2 per layer × 80 layers = <b>160</b>" : "?"],
            ["Sent per GPU", s >= 2 ? "2 × 7/8 × 1 MiB = 1.75 MiB each → <b>280 MiB per step</b>" : "?"],
            ["Time per all-reduce", s >= 3 ? "~10 µs latency + 1.84 MB ÷ 450 GB/s (" + V.f(sent / NVL_DIR * 1e6, 1) + " µs) ≈ " + V.f(t * 1e6, 0) + " µs" : "?"],
            ["Per decode step", s >= 3 ? "160 × " + V.f(t * 1e6, 0) + " µs ≈ <b>" + V.f(160 * t * 1e3, 1) + " ms</b>" : "?"]
          ]);
          if (s >= 3) {
            V.bars(box, [{ l: "weight read (17.5 GB/GPU)", v: 17.5e9 / HBM * 1e3, c: C.blue }, { l: "160 all-reduces", v: 160 * t * 1e3, c: C.red }], { unit: "ms", digits: 1 });
            V.callout(box, "All-reduce is ~30% of the decode step here. Note the latency term (10 µs) is bigger than the bandwidth term (4 µs).", "warn");
          }
        }
      },
      {
        t: "Lab: all-reduce time",
        say: "time ≈ 2(N−1) × latency per hop + 2(N−1)/N × message ÷ bandwidth. Find where latency or bandwidth dominates.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "M", l: "Message size", v: 1024, opts: [[16, "16 KiB (decode, batch 1)"], [128, "128 KiB (batch 8)"], [1024, "1 MiB (batch 64)"], [16384, "16 MiB (prefill 1K tok)"], [131072, "128 MiB (prefill 8K tok)"]] },
            { id: "N", l: "GPUs in the ring (N)", min: 2, max: 16, step: 1, v: 8 },
            { id: "bw", l: "Link bandwidth per GPU, one way (GB/s)", min: 25, max: 900, step: 25, v: 450 },
            { id: "a", l: "Latency per hop (µs)", min: 0.1, max: 10, step: 0.1, v: 0.7 }
          ], (x, out) => {
            const M = x.M * 1024, r = arTime(M, x.N, x.bw * 1e9, x.a * 1e-6), t = r.lat + r.bwT;
            const sv = V.svg(out, 300, 170);
            for (let i = 0; i < x.N; i++) {
              const a = 2 * Math.PI * i / x.N - Math.PI / 2, b = 2 * Math.PI * (i + 1) / x.N - Math.PI / 2;
              V.arrow(sv, 150 + 65 * Math.cos(a + 0.12), 85 + 65 * Math.sin(a + 0.12), 150 + 65 * Math.cos(b - 0.12), 85 + 65 * Math.sin(b - 0.12), { c: C.green, w: 1.5 });
              const c = V.s(sv, "circle", { cx: 150 + 65 * Math.cos(a), cy: 85 + 65 * Math.sin(a), r: 8 });
              c.style.cssText = "fill:" + GC[i % 8];
            }
            V.text(sv, 150, 85, x.N + " GPUs", { size: 13, weight: 600 });
            V.bars(out, [{ l: "latency term", v: r.lat * 1e6, c: C.orange }, { l: "bandwidth term", v: r.bwT * 1e6, c: C.blue }], { unit: "µs", digits: 1 });
            V.kv(out, [
              ["Sent per GPU", V.f(2 * (x.N - 1) / x.N * M / 1048576, 3) + " MiB (" + V.f(2 * (x.N - 1) / x.N, 3) + " × M)"],
              ["All-reduce time", "<b>" + V.f(t * 1e6, 1) + " µs</b>"],
              ["Bus bandwidth achieved", V.f(2 * (x.N - 1) / x.N * M / t / 1e9, 1) + " GB/s (" + V.f(100 * (2 * (x.N - 1) / x.N * M / t) / (x.bw * 1e9), 0) + "% of link)"],
              ["× 160 (one 70B decode step)", V.f(160 * t * 1e3, 2) + " ms"]
            ]);
            V.callout(out, r.lat > r.bwT ? "<b>Latency-bound</b>: more bandwidth won't help. Fewer hops (smaller TP), fused/one-shot kernels, or bigger batches will." : "<b>Bandwidth-bound</b>: a faster link (NVLink vs IB) or fewer bytes (FP8 comm) helps.", r.lat > r.bwT ? "warn" : "ok");
          });
        }
      },
      {
        t: "All-to-all: the MoE collective",
        say: "Each GPU sends a DIFFERENT slice to each peer: tokens go to the GPU that hosts their expert, then come back.",
        steps: 2,
        v: (box, s, V) => {
          const Mx = [[220, 220, 364, 220], [220, 220, 364, 220], [220, 220, 364, 220], [220, 220, 364, 220]];
          V.grid(box, 4, 4, (r, c) => {
            const v = s === 0 ? Mx[r][c] : Mx[c][r];
            return { t: v, c: r === c ? C.gray : GC[s === 0 ? c : r], o: r === c ? 0.4 : 0.85 };
          }, { rowLabels: ["from GPU0", "from GPU1", "from GPU2", "from GPU3"], colLabels: ["→GPU0", "→GPU1", "→GPU2", "→GPU3"], cell: 58,
            caption: (s === 0 ? "dispatch" : "combine") + ": token copies sent (512 tokens/GPU × top-2 = 1,024). Diagonal stays local (grey)." });
          V.bars(box, [0, 1, 2, 3].map(g => ({ l: "GPU" + g + " receives", v: (s === 0 ? Mx.reduce((a, r) => a + r[g], 0) : 1024) - (s === 0 ? Mx[g][g] : Mx[g][g]), c: GC[g] })), { unit: "remote token copies", digits: 0 });
          V.callout(box, s === 0 ? "GPU2 hosts a popular expert: it receives 3 × 364 = 1,092 remote copies vs 660 for the others. The slowest receiver sets the time (topic D6)."
            : "Combine reverses it: results return to the token's home GPU. 804 copies × 4,096 × 2 B ≈ 6.6 MB per GPU each way for a Mixtral-size hidden.");
        }
      },
      {
        t: "What engineers watch: latency vs bandwidth regime",
        say: "Same 8-GPU NVLink ring, message sizes from decode to prefill. Small messages use a tiny fraction of the link.",
        v: (box, s, V) => {
          const sizes = [[16, "16 KiB · decode b=1"], [128, "128 KiB · b=8"], [1024, "1 MiB · b=64"], [16384, "16 MiB · prefill 1K"], [131072, "128 MiB · prefill 8K"]];
          V.bars(box, sizes.map(([k, l], i) => {
            const M = k * 1024, r = arTime(M, 8, NVL_DIR, 0.7e-6), t = r.lat + r.bwT;
            return { l, v: 100 * 1.75 * M / t / NVL_DIR, c: GC[i], note: V.f(t * 1e6, 0) + " µs" };
          }), { unit: "% of link used", max: 100, digits: 1 });
          V.callout(box, "Decode all-reduces are small and <b>latency-bound</b> (~10 µs floor), repeated 160× per step. Prefill messages are big and amortize latency. That's why TP hurts decode more than prefill. Measure with <code>nccl-tests</code> (all_reduce_perf).", "warn");
        }
      }
    ],
    quiz: [
      { q: "Ring all-reduce over N = 4 GPUs, message 100 MB. Bytes each GPU sends, in MB?", num: 150, tol: 0.01, unit: "MB",
        why: "2 × (N−1)/N × M = 2 × 3/4 × 100 = 150 MB." },
      { q: "Llama-3-70B TP=8, decode batch 64, BF16. All-reduce bytes sent per GPU per decode step, in MiB?", num: 280, tol: 0.02, unit: "MiB",
        why: "Message = 64 × 8192 × 2 B = 1 MiB. Per all-reduce: 2 × 7/8 × 1 MiB = 1.75 MiB. 2 × 80 = 160 all-reduces → 280 MiB." },
      { q: "Which collective does MoE expert parallelism use to send tokens to their experts?", opts: ["All-reduce", "All-gather", "All-to-all", "Broadcast"], a: 2,
        why: "Each GPU sends a different subset of tokens to each peer — that's all-to-all (dispatch), and again to return results (combine)." },
      { q: "Why does TP hurt decode latency more than prefill?", opts: ["Decode sends more bytes per all-reduce", "Decode all-reduces are small and latency-bound, repeated every layer every step", "Prefill doesn't use all-reduce", "NVLink is slower during decode"], a: 1,
        why: "A decode message is ≤ 1 MiB, so the fixed ~10 µs latency dominates, paid 160 times per token. Prefill messages are large and amortize it." }
    ],
    build: {
      task: "Simulate ring all-reduce on N fake GPUs, check correctness, and count bytes sent per GPU.",
      steps: [
        "Give each 'GPU' a NumPy array; split it into N chunks.",
        "Reduce-scatter: N−1 steps; GPU i sends chunk (i−k) mod N to i+1, which adds it.",
        "All-gather: N−1 steps; GPU i sends chunk (i+1−k) mod N to i+1, which copies it.",
        "Check every GPU holds the full sum; compare bytes per GPU with 2(N−1)/N × M; print a time model."
      ],
      code: `import numpy as np

def ring_allreduce(bufs):
    N = len(bufs)
    ch = [np.array_split(b.astype(float), N) for b in bufs]
    sent = 0
    for phase in ("reduce-scatter", "all-gather"):
        for k in range(N - 1):
            msgs = []
            for i in range(N):
                c = (i - k) % N if phase == "reduce-scatter" else (i + 1 - k) % N
                msgs.append(((i + 1) % N, c, ch[i][c].copy()))
            for dst, c, data in msgs:          # all sends in a step happen "at once"
                if phase == "reduce-scatter":
                    ch[dst][c] = ch[dst][c] + data
                else:
                    ch[dst][c] = data
                sent += data.nbytes
    return [np.concatenate(c) for c in ch], sent / N

rng = np.random.default_rng(0)
for N in (2, 4, 8):
    bufs = [rng.standard_normal(1 << 16) for _ in range(N)]
    out, per_gpu = ring_allreduce(bufs)
    ok = all(np.allclose(o, sum(bufs)) for o in out)
    M = bufs[0].nbytes
    print(f"N={N}: correct={ok}  sent/GPU = {per_gpu / M:.3f} x M  (2(N-1)/N = {2 * (N - 1) / N:.3f})")

for kib in (16, 1024, 131072):                 # time model, N=8, 0.7 us/hop, 450 GB/s
    M = kib * 1024
    lat, bw = 14 * 0.7e-6, 1.75 * M / 450e9
    print(f"{kib:>7} KiB: latency {lat*1e6:6.1f} us + bandwidth {bw*1e6:8.1f} us")`,
      check: "correct=True for every N, and sent/GPU matches 2(N−1)/N exactly (1.000, 1.500, 1.750). Small messages are latency-dominated."
    },
    misc: [
      "Ring vs tree: ring is bandwidth-optimal (2(N−1)/N × M per GPU) but takes 2(N−1) sequential steps, so latency grows linearly with N. Tree algorithms have ~log N latency. NCCL picks per message size. On H100 NVSwitch systems NVLS (NVLink SHARP) performs the reduction inside the switch, cutting per-GPU traffic further.",
      "nccl-tests reports algbw = M ÷ t and busbw = algbw × 2(N−1)/N. busbw is comparable with the link speed for any N, so it's the number to compare against hardware. NVLink 4 on H100 is ~900 GB/s total (both directions) per GPU, i.e. ~450 GB/s each way — use the one-way number for 'bytes sent ÷ bandwidth'.",
      "Small-message tricks used by engines: one-shot / two-shot custom all-reduce kernels over NVLink peer memory (vLLM, TensorRT-LLM), CUDA graphs to remove launch overhead, fusing all-reduce with the next RMSNorm, and overlapping communication with the next GEMM.",
      "All-to-all bytes per GPU ≈ (N−1)/N × local tokens × top-k × hidden × bytes. Its time is set by the most-loaded receiver, so routing skew hurts it directly. DeepEP offers high-throughput kernels (prefill) and low-latency RDMA kernels (decode)."
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  // Sizing model shared by D3's frames and lab. TTFT budget 1 s; 80% headroom; decode at 80% of HBM BW;
  // ~12 µs per TP all-reduce; prefill at 50% MFU (FP8 doubles peak).
  function sizeIt(o) {
    const m = MODELS[o.m];
    const lat = 1 + o.tpot / 1000 * (o.out - 1);
    const conc = o.qps * lat;
    const kvTok = m.kvKiB * 1024 * o.b / 2;
    const sessFull = (o.inp + o.out) * kvTok / 1e9, sessAvg = (o.inp + o.out / 2) * kvTok / 1e9;
    const W = m.wGB * o.b / 2, room = o.tp * USABLE - W;
    const kvLim = room > 0 ? Math.floor(room / sessFull) : 0;
    const budget = o.tpot / 1000 - (o.tp > 1 ? 2 * m.L * 12e-6 : 0);
    const allow = budget * HBM * 0.8 / 1e9;
    const tpotLim = Math.max(0, Math.floor((allow - W / o.tp) / (sessAvg / o.tp)));
    const per = Math.min(kvLim, tpotLim), use = Math.floor(per * 0.8);
    const tpf = 2 * m.P * o.inp / (o.tp * PEAK * (o.b === 1 ? 2 : 1) * 0.5);
    const pre = o.qps * tpf;
    const repsF = use >= 1 ? conc / use + pre : 0;
    const reps = Math.ceil(repsF);
    return { m, lat, conc, sessFull, sessAvg, W, room, kvLim, tpotLim, per, use, tpf, pre, repsF, reps, gpus: reps * o.tp };
  }
  const BASE = { m: "70b", b: 2, qps: 10, inp: 2000, out: 400, tpot: 50, tp: 4 };

  L.D3 = {
    min: 55,
    goals: [
      "Turn requirements (model, QPS, lengths, SLOs) into a GPU count step by step",
      "Pick the smallest TP that fits weights plus real KV room",
      "Use Little's law to get concurrency, then KV and TPOT limits per replica",
      "Add prefill load and headroom, and explain why max TP is usually wrong"
    ],
    frames: [
      {
        t: "The sizing funnel",
        say: "Every sizing answer follows the same six steps. Press ▶ to walk them.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Requirements", s: "model, QPS, in/out, SLO", c: C.gray },
            { l: "Fit → TP", s: "weights + KV room", c: C.blue },
            { l: "Concurrency", s: "Little's law", c: C.purple },
            { l: "Per replica", s: "KV & TPOT limits", c: C.green },
            { l: "+ prefill load", s: "compute for prompts", c: C.orange },
            { l: "Replicas → GPUs", s: "with headroom", c: C.red }
          ], s);
          V.callout(box, [
            "Write down: model + dtype, requests/s, input and output tokens, TTFT and TPOT targets.",
            "Smallest TP whose GPUs hold the weights AND leave real KV room. Keep TP inside the NVLink node.",
            "In-flight requests = arrival rate × time each request lives (Little's law).",
            "A replica holds as many sessions as KV memory allows AND as TPOT allows (more sessions = slower steps).",
            "Every new request also needs a prefill: 2 × params × prompt tokens FLOPs.",
            "Replicas = concurrency ÷ (sessions per replica at ~80%) + prefill share. GPUs = replicas × TP."][s]);
        }
      },
      {
        t: "Step 1 — smallest TP that fits",
        say: "Llama-3-70B BF16 = 140 GB. KV room = TP × 72 GB usable − 140 GB. Watch it appear as TP grows.",
        steps: 4,
        v: (box, s, V) => {
          for (let i = 0; i <= s; i++) {
            const tp = [1, 2, 4, 8][i], room = tp * USABLE - 140;
            V.mem(box, [{ l: "weights", v: 140, c: C.blue }, { l: "KV room", v: Math.max(0, room), c: C.green }], tp * USABLE, { title: "TP=" + tp + " → " + tp + " × 72 = " + tp * USABLE + " GB usable" });
          }
          V.callout(box, [
            "TP=1: doesn't fit (140 > 72).",
            "TP=2: fits with 4 GB of KV — a handful of sessions. Unusable.",
            "TP=4: 148 GB of KV room. The usual answer for 70B BF16 on H100.",
            "TP=8: 436 GB of KV room, but more all-reduce per step and one big failure domain (last frame). In FP8 (70 GB), TP=2 already leaves 74 GB."][s], s === 2 ? "ok" : s === 3 ? "key" : "warn");
        }
      },
      {
        t: "Step 2 — Little's law gives concurrency",
        say: "10 requests/s, each lives TTFT + TPOT × (out − 1) seconds. In flight = rate × time.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 110);
          V.arrow(sv, 20, 55, 160, 55, { c: C.blue, label: "λ = 10 req/s in" });
          V.rbox(sv, 170, 15, 380, 80, s >= 2 ? "≈ 210 requests in flight" : "in flight = λ × W", { c: C.purple, sub: s >= 1 ? "each lives W = 1 + 0.05 × 399 = 20.95 s" : "W = time each request lives", on: s >= 2 });
          V.arrow(sv, 560, 55, 700, 55, { c: C.green, label: "10 req/s out" });
          const n = s >= 2 ? 210 : s === 1 ? 21 : 0;
          V.grid(box, 14, 15, (r, c) => (r * 15 + c) < n ? { c: GC[(r * 15 + c) % 8], o: 0.8 } : { c: "var(--panel2)" },
            { cell: 14, gap: 2, caption: "each cell = one active session (KV held for its whole life)" });
          V.callout(box, ["Requirements: Llama-3-70B · 10 req/s · 2,000 input / 400 output tokens · TTFT ≤ 1 s · TPOT ≤ 50 ms.",
            "Plan for the worst allowed latency: W = 1 s + 50 ms × 399 = 20.95 s. In 1 s only 10 arrive, but they pile up…",
            "L = λ × W = 10 × 20.95 ≈ <b>210 concurrent sessions</b>. Output length drives this far more than input."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Step 3 — sessions per replica",
        say: "One TP=4 replica: how many sessions fit in KV memory, and how many before steps get slower than 50 ms?",
        steps: 3,
        v: (box, s, V) => {
          const r = sizeIt(BASE);
          V.kv(box, [
            ["KV per session", "2,400 tokens × 320 KiB = <b>" + V.f(r.sessFull, 2) + " GB</b>"],
            ["KV limit", s >= 1 ? "148 GB ÷ " + V.f(r.sessFull, 2) + " = <b>" + r.kvLim + " sessions</b>" : "?"],
            ["TPOT limit", s >= 2 ? "per step each GPU reads 35 GB weights + its ¼ of every session's KV at ~2.7 TB/s → <b>~" + r.tpotLim + " sessions</b> in 50 ms" : "?"]
          ]);
          if (s >= 1) V.mem(box, [{ l: "weights", v: 140, c: C.blue }, { l: r.kvLim + " sessions", v: r.kvLim * r.sessFull, c: C.green }], 288, { title: "one TP=4 replica (4 × 72 GB)" });
          if (s >= 2) {
            V.bars(box, [{ l: "KV limit", v: r.kvLim, c: C.green }, { l: "TPOT limit", v: r.tpotLim, c: C.orange }, { l: "use (80% of min)", v: r.use, c: C.purple }], { unit: "sessions", digits: 0 });
            V.callout(box, "Memory binds first: <b>" + r.kvLim + "</b> per replica. Run at 80% → " + r.use + " sessions, so bursts don't trigger preemption (topic M4).", "ok");
          }
        }
      },
      {
        t: "Step 4 — full walkthrough to GPUs",
        say: "Add prefill compute and headroom, then count. Press ▶ through the six lines.",
        steps: 6,
        v: (box, s, V) => {
          const r = sizeIt(BASE), f8 = sizeIt(Object.assign({}, BASE, { b: 1, tp: 2 }));
          V.steps(box, [
            "Requirements: Llama-3-70B BF16 · 10 req/s · 2,000 in / 400 out · TPOT ≤ 50 ms · TTFT ≤ 1 s",
            "Fit: TP=4 (148 GB KV room). TP=2 leaves only 4 GB.",
            "Concurrency: 10 × 20.95 s ≈ <b>210</b> sessions",
            "Per replica: KV limit " + r.kvLim + ", TPOT limit ~" + r.tpotLim + " → use 80% = <b>" + r.use + "</b> → decode needs " + V.f(r.conc / r.use, 2) + " replicas",
            "Prefill: 2 × 70e9 × 2,000 = 2.8e14 FLOP ÷ (4 × 989 TF × 50%) = " + V.f(r.tpf * 1e3, 0) + " ms per request × 10/s = <b>" + V.f(r.pre, 2) + " replicas busy</b>",
            "Total: ⌈" + V.f(r.repsF, 2) + "⌉ = <b>" + r.reps + " replicas × TP4 = " + r.gpus + " H100</b>. FP8 option: " + f8.reps + " × TP2 = " + f8.gpus + " H100."
          ], s);
          V.grid(box, r.reps, 4, (row, c) => ({ c: GC[row], t: "R" + row + "·" + c, o: s >= 5 ? 0.9 : 0.15 }),
            { rowLabels: Array.from({ length: r.reps }, (_, i) => "replica " + i), cell: 52, caption: s >= 5 ? r.gpus + " GPUs" : "GPU plan appears at the last step" });
        }
      },
      {
        t: "Lab: size your own service",
        say: "Change load, lengths and SLO. Watch which limit binds and how many GPUs you need.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "70b", opts: [["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"], ["405b", "Llama-3.1-405B"]] },
            { id: "b", l: "Weights + KV dtype", v: 2, opts: [[2, "BF16"], [1, "FP8"]] },
            { id: "tp", l: "TP per replica", v: 4, opts: [[1, "TP=1"], [2, "TP=2"], [4, "TP=4"], [8, "TP=8"]] },
            { id: "qps", l: "Requests per second", min: 0.5, max: 50, step: 0.5, v: 10 },
            { id: "inp", l: "Input tokens", min: 100, max: 32000, step: 100, v: 2000 },
            { id: "out", l: "Output tokens", min: 10, max: 4000, step: 10, v: 400 },
            { id: "tpot", l: "TPOT target (ms)", min: 10, max: 200, step: 5, v: 50 }
          ], (x, out) => {
            const r = sizeIt(x);
            V.kv(out, [
              ["Concurrency (Little)", V.f(x.qps, 1) + " × " + V.f(r.lat, 1) + " s = <b>" + V.f(r.conc, 0) + "</b>"],
              ["KV room per replica", r.room > 0 ? V.f(r.room, 0) + " GB" : "<b style='color:#eb5757'>weights don't fit</b>"],
              ["Sessions: KV limit / TPOT limit", r.kvLim + " / " + r.tpotLim],
              ["Prefill per request", V.f(r.tpf * 1e3, 0) + " ms → " + V.f(r.pre, 2) + " replicas busy"],
              ["Replicas × TP = GPUs", r.reps ? "<b>" + r.reps + " × " + x.tp + " = " + r.gpus + " H100</b>" : "<b style='color:#eb5757'>no valid replica</b>"]
            ]);
            V.mem(out, [{ l: "weights", v: r.W, c: C.blue }, { l: "KV (" + r.use + " sessions)", v: r.use * r.sessFull, c: C.green }], x.tp * USABLE, { title: "one replica (" + x.tp + " × 72 GB usable)" });
            V.bars(out, [{ l: "KV limit", v: r.kvLim, c: C.green }, { l: "TPOT limit", v: r.tpotLim, c: C.orange }], { unit: "sessions/replica", digits: 0 });
            if (r.reps) {
              const show = Math.min(r.gpus, 64);
              V.grid(out, Math.ceil(show / 16), Math.min(16, show), (row, c) => { const i = row * 16 + c; return i < show ? { c: GC[Math.floor(i / x.tp) % 8], o: 0.85 } : null; },
                { cell: 20, caption: r.gpus > 64 ? "first 64 of " + r.gpus + " GPUs (colour = replica)" : r.gpus + " GPUs (colour = replica)" });
            }
            if (r.room <= 0) V.callout(out, "Weights alone exceed this TP. Raise TP or use FP8 (405B BF16 needs PP across nodes).", "warn");
            else if (!r.reps) V.callout(out, "Not even one session meets the TPOT target at this TP: the weight read alone is too slow. Raise TP or relax TPOT.", "warn");
            else if (r.tpf > 1) V.callout(out, "Prefill alone takes " + V.f(r.tpf, 1) + " s > 1 s TTFT budget. Raise TP, use chunked prefill/CP, or disaggregate (D4).", "warn");
            else V.callout(out, (r.kvLim <= r.tpotLim ? "KV memory" : "TPOT") + " is the binding limit. Prefill is " + V.f(100 * r.pre / r.repsF, 0) + "% of the fleet's work.", "ok");
          });
        }
      },
      {
        t: "Mistake: maxing out TP",
        say: "Same 8 GPUs: one TP=8 replica or two TP=4 replicas? More TP is not free.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "1 × TP=8", c: C.red, items: ["KV room 436 GB (most)", "160 all-reduces × 1.75 MiB per step", "Comm ≈ 30% of each decode step", "One GPU fails → 100% of capacity lost"], foot: "Bigger, but less efficient per GPU" },
            { h: "2 × TP=4", c: C.green, items: ["KV room 2 × 148 GB", "160 all-reduces × 1.5 MiB per step", "Comm ≈ 17% of each decode step", "One GPU fails → 50% lost (topic D8)"], foot: "Independent scheduling, smaller blast radius" }
          ]);
          const t4 = 160 * (10e-6 + 1.5 * 1048576 / NVL_DIR), t8 = 160 * (10e-6 + 1.75 * 1048576 / NVL_DIR);
          const r4 = 35e9 / HBM, r8 = 17.5e9 / HBM;
          V.bars(box, [{ l: "TP=4 all-reduce share", v: 100 * t4 / (t4 + r4), c: C.green }, { l: "TP=8 all-reduce share", v: 100 * t8 / (t8 + r8), c: C.red }], { unit: "% of decode step (batch 64)", max: 100, digits: 0 });
          V.callout(box, "Rule: the <b>smallest TP that fits with KV headroom and meets TPOT</b>, then add DP replicas. Use TP=8 when latency needs it or KV per replica must be huge.", "warn");
        }
      }
    ],
    quiz: [
      { q: "Llama-3-70B BF16 (140 GB) on TP=4 H100s with 90% usable memory. KV room in GB?", num: 148, tol: 0.01, unit: "GB",
        why: "4 × 80 × 0.9 = 288 GB usable − 140 GB weights = 148 GB." },
      { q: "A service gets 5 requests/s and each request lives 12 s. How many are in flight on average?", num: 60, tol: 0.01, unit: "requests",
        why: "Little's law: L = λ × W = 5 × 12 = 60." },
      { q: "Llama-3-70B BF16, a 3,000-token session (prompt + output). KV size in GB (10⁹ B)?", num: 0.983, tol: 0.03, unit: "GB",
        why: "3,000 × 327,680 B (320 KiB) = 983,040,000 B ≈ 0.98 GB." },
      { q: "The model fits with KV headroom and meets TPOT. You need 3× the throughput. What do you add?", opts: ["Higher TP", "Pipeline stages", "DP replicas", "A bigger context window"], a: 2,
        why: "Once a replica works, scale out with independent DP replicas. Higher TP adds communication and lowers per-GPU efficiency." }
    ],
    build: {
      task: "Write size.py: a sizing calculator that turns requirements into replicas and GPUs.",
      steps: [
        "Compute concurrency with Little's law: qps × (TTFT + TPOT × (out − 1)).",
        "KV room = TP × 72 GB − weights; KV limit = room ÷ KV per session.",
        "TPOT limit: sessions whose per-step reads fit in TPOT at 80% of 3.35 TB/s.",
        "Replicas = concurrency ÷ (0.8 × min limit) + qps × prefill time; print GPUs for several TP choices."
      ],
      code: `import math
M = {"8b": (32, 128, 16, 8e9), "70b": (80, 320, 140, 70e9)}   # layers, KV KiB/tok, GB, params

def size(model, qps, inp, out, tpot_ms, tp, b=2):
    L, kv_kib, w_bf16, P = M[model]
    lat = 1 + tpot_ms / 1000 * (out - 1)                # TTFT budget 1 s
    conc = qps * lat                                     # Little's law
    kv_tok = kv_kib * 1024 * b / 2
    full, avg = (inp + out) * kv_tok / 1e9, (inp + out / 2) * kv_tok / 1e9
    W = w_bf16 * b / 2
    room = tp * 72 - W
    if room <= 0:
        return None
    kv_lim = math.floor(room / full)
    budget = tpot_ms / 1000 - (2 * L * 12e-6 if tp > 1 else 0)
    allow = budget * 3.35e12 * 0.8 / 1e9                 # GB each GPU may read per step
    tpot_lim = max(0, math.floor((allow - W / tp) / (avg / tp)))
    use = math.floor(0.8 * min(kv_lim, tpot_lim))
    if use < 1:
        return None
    t_pre = 2 * P * inp / (tp * 989e12 * (2 if b == 1 else 1) * 0.5)
    reps = math.ceil(conc / use + qps * t_pre)
    return round(conc), kv_lim, tpot_lim, reps, reps * tp

for model, tp, b in [("70b", 2, 2), ("70b", 4, 2), ("70b", 8, 2), ("70b", 2, 1), ("8b", 1, 2)]:
    r = size(model, qps=10, inp=2000, out=400, tpot_ms=50, tp=tp, b=b)
    tag = f"{model} TP={tp} {'FP8' if b == 1 else 'BF16'}"
    print(tag, "-> doesn't fit / no valid replica" if r is None else
          f"-> conc {r[0]}, KV lim {r[1]}, TPOT lim {r[2]}, replicas {r[3]}, GPUs {r[4]}")`,
      check: "70B TP=4 BF16 prints conc 210, KV lim 188, replicas 3, GPUs 12. TP=2 BF16 has KV room for only 5 sessions → 112 GPUs; TP=8 → 16 GPUs; FP8 TP=2 → 6 GPUs."
    },
    misc: [
      "Prefill is easy to forget and often large: 10 req/s × 2,000 tokens × 2 × 70e9 FLOP = 2.8 PFLOP/s, about 2.8 H100s at 100% of peak or ~5.7 at 50% MFU. Long-prompt RAG services are often prefill-bound; chat with long answers is decode-bound. Disaggregation (topic D4) sizes these two pools separately.",
      "Plan with percentiles, not averages. Little's law gives mean concurrency; bursts and long-tail output lengths push the peak higher, so keep ~20% headroom and use p95 lengths for KV reservation. Engines also reserve memory for activations and CUDA graphs (topic M7), so 90% usable is optimistic for small GPUs.",
      "Throughput per replica also depends on the engine: prefix caching (topic M3) cuts prefill work, speculative decoding cuts TPOT, FP8 halves weights and KV. Re-run the sizing after each optimisation — FP8 alone halved the GPU count here.",
      "Validate a sizing with a load test at the target QPS and length distribution (e.g. a benchmark client replaying real traces), checking p95 TTFT/TPOT and KV usage, then set the autoscaler bounds from it (topic D7, P6)."
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  const PD = {
    "8b": { n: "Llama-3-8B on 1 GPU", P: 8e9, L: 32, d: 4096, kv: 131072, g: 1 },
    "70b": { n: "Llama-3-70B on TP=4", P: 70e9, L: 80, d: 8192, kv: 327680, g: 4 }
  };
  const prefillT = (m, n, mfu) => (2 * m.P * n + 2 * m.L * m.d * n * n) / (m.g * PEAK * (mfu || 0.5));

  L.D4 = {
    min: 50,
    goals: [
      "Show why a long prefill stalls decode on a shared GPU",
      "Compute the KV hand-off size and its transfer time on NVLink / PCIe / InfiniBand",
      "Estimate a prefill:decode worker ratio from workload numbers",
      "Say when disaggregation is not worth it"
    ],
    frames: [
      {
        t: "The problem: prefill stalls decode",
        say: "One GPU runs everyone's decode steps (30 ms). A 4K-token prompt arrives and its 400 ms prefill blocks them all.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          if (s === 0) {
            for (let t = 0; t < 90; t += 30) items.push({ lane: 0, x: t, w: 27, l: "d", c: C.green });
            items.push({ lane: 0, x: 90, w: 400, l: "prefill 4K-token prompt", c: C.purple });
            for (let t = 490; t < 700; t += 30) items.push({ lane: 0, x: t, w: 27, l: "d", c: C.green });
            V.gantt(box, ["shared GPU"], items, { T: 700, unit: "ms", marks: [{ x: 490, l: "next token 430 ms late", c: C.red }] });
            V.callout(box, "Every running user sees a <b>430 ms</b> gap instead of 30 ms. TPOT p99 explodes whenever long prompts arrive.", "warn");
          } else {
            items.push({ lane: 0, x: 90, w: 400, l: "prefill 4K-token prompt", c: C.purple });
            items.push({ lane: 1, x: 490, w: 26, l: "KV", c: C.orange });
            for (let t = 0; t < 700; t += 30) items.push({ lane: 2, x: t, w: 27, l: "d", c: t > 516 ? C.teal : C.green });
            V.gantt(box, ["prefill GPU", "network", "decode GPU"], items, { T: 700, unit: "ms", marks: [{ x: 516, l: "new user joins decode", c: C.teal }] });
            V.callout(box, "Disaggregated: the prefill runs on its own pool, ships the KV (~26 ms on IB), and decode never pauses. TPOT stays flat.", "ok");
          }
        }
      },
      {
        t: "Two pools, one KV hand-off",
        say: "Follow a request through a disaggregated deployment.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Request", s: "prompt", c: C.gray },
            { l: "Router", s: "picks P and D", c: C.blue },
            { l: "Prefill pool", s: "compute K,V + 1st token", c: C.purple },
            { l: "KV transfer", s: "NIXL / RDMA", c: C.orange },
            { l: "Decode pool", s: "batch of many users", c: C.green },
            { l: "Stream", s: "tokens to user", c: C.teal }
          ], s);
          V.callout(box, [
            "A request arrives with its prompt.",
            "The router chooses a prefill worker and a decode worker (often by load and prefix cache, topic D5).",
            "Prefill workers are compute-bound: big matmuls over the whole prompt. Tuned for TTFT.",
            "The prompt's KV (prompt tokens × KV/token) is copied GPU→GPU over RDMA, ideally layer by layer.",
            "Decode workers are memory-bound: they batch many sessions. Tuned for TPOT and concurrency.",
            "Tokens stream back. Each pool scales on its own signal (topic D7)."][s]);
        }
      },
      {
        t: "How big is the hand-off?",
        say: "KV bytes = prompt tokens × KV per token. Llama-3-70B, 4,000-token prompt, BF16.",
        steps: 3,
        v: (box, s, V) => {
          const m = PD["70b"], bytes = 4000 * m.kv, tp = prefillT(m, 4000);
          V.kv(box, [
            ["KV to move", "4,000 × 320 KiB = <b>" + V.f(bytes / 1e9, 2) + " GB</b>"],
            ["Prefill time (TP=4, 50% MFU)", s >= 1 ? "(2 × 70e9 × 4,000 + attention) ÷ (4 × 989 TF × 0.5) ≈ <b>" + V.f(tp * 1e3, 0) + " ms</b>" : "?"],
            ["Transfer times", s >= 2 ? "see bars" : "?"]
          ]);
          if (s >= 2) {
            V.bars(box, [
              { l: "prefill compute", v: tp * 1e3, c: C.purple },
              { l: "NVLink 900 GB/s", v: bytes / 900e9 * 1e3, c: C.green },
              { l: "PCIe 5 64 GB/s", v: bytes / 64e9 * 1e3, c: C.yellow },
              { l: "IB 400G 50 GB/s", v: bytes / 50e9 * 1e3, c: C.orange }
            ], { unit: "ms", digits: 1 });
            V.callout(box, "Even over InfiniBand the transfer (~26 ms) is <10% of the prefill (~294 ms). Long prompts make disaggregation cheap relative to their compute.", "ok");
          }
        }
      },
      {
        t: "Hide it: stream KV layer by layer",
        say: "Layer 1's KV is final as soon as layer 1 finishes. Send it while layers 2…80 compute.",
        steps: 2,
        v: (box, s, V) => {
          const tp = prefillT(PD["70b"], 4000) * 1e3, tx = 4000 * 327680 / 50e9 * 1e3, items = [];
          if (s === 0) {
            items.push({ lane: 0, x: 0, w: tp, l: "prefill 80 layers", c: C.purple }, { lane: 1, x: tp, w: tx, l: "KV", c: C.orange }, { lane: 2, x: tp + tx, w: 8, c: C.green });
            V.gantt(box, ["prefill GPU", "IB link", "decode GPU"], items, { T: 340, unit: "ms", marks: [{ x: tp + tx, l: "1st decode @ " + V.f(tp + tx, 0) + " ms", c: C.red }] });
            V.callout(box, "Naive: wait for the whole prefill, then copy everything → +" + V.f(tx, 0) + " ms on TTFT.");
          } else {
            for (let i = 0; i < 8; i++) { items.push({ lane: 0, x: i * tp / 8, w: tp / 8 - 1, l: "L" + (i * 10 + 1) + "–" + (i * 10 + 10), c: C.purple }); items.push({ lane: 1, x: (i + 1) * tp / 8, w: tx / 8, c: C.orange }); }
            items.push({ lane: 2, x: tp + tx / 8, w: 8, c: C.green });
            V.gantt(box, ["prefill GPU", "IB link", "decode GPU"], items, { T: 340, unit: "ms", marks: [{ x: tp + tx / 8, l: "1st decode @ " + V.f(tp + tx / 8, 0) + " ms", c: C.green }] });
            V.callout(box, "Streamed: only the last chunk's copy is exposed (here 1/8 → ~" + V.f(tx / 8, 1) + " ms; per-layer → ~" + V.f(tx / 80, 2) + " ms).", "ok");
          }
        }
      },
      {
        t: "Tune each pool separately",
        say: "The two phases want opposite things. Separate pools let each get its own TP, batch and scaling rule.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Prefill pool", c: C.purple, items: ["Compute-bound (AI ≫ 295 FLOP/B)", "Goal: TTFT", "Small batches of long prompts, chunked", "Higher TP cuts TTFT", "Scales with arrival rate × prompt length"], foot: "Busy ≈ λ × prefill time" },
            { h: "Decode pool", c: C.green, items: ["Memory-bound (AI ≈ batch)", "Goal: TPOT and concurrency", "Big batches, lots of KV", "TP just big enough for KV room", "Scales with active sessions (Little)"], foot: "Busy ≈ λ × out × TPOT ÷ batch" }
          ]);
          V.roof(box, { peak: 989, bw: 3.35, xmin: 1, xmax: 4096, pts: [{ ai: 64, l: "decode b=64", c: C.green, below: true }, { ai: 2048, l: "prefill 2K", c: C.purple }] });
        }
      },
      {
        t: "The P:D ratio",
        say: "How many prefill vs decode workers? Compare the worker-time each request costs in each pool.",
        steps: 2,
        v: (box, s, V) => {
          const m = PD["70b"], tp = prefillT(m, 1000, 0.6), td = 300 * 0.040 / 64, r = td / tp;
          V.kv(box, [
            ["Workload", "70B on TP=4 instances · 1,000-token prompt · 300 output tokens"],
            ["Prefill worker time / request", "≈ " + V.f(tp * 1e3, 0) + " ms (60% MFU)"],
            ["Decode worker time / request", "300 tokens × 40 ms ÷ 64 sessions per batch = " + V.f(td * 1e3, 1) + " ms"],
            ["Ratio P : D", s >= 1 ? "<b>1 : " + V.f(r, 1) + "</b>" : "?"]
          ]);
          V.bars(box, [{ l: "prefill", v: tp * 1e3, c: C.purple }, { l: "decode", v: td * 1e3, c: C.green }], { unit: "ms of worker time per request", digits: 0 });
          if (s >= 1) {
            const nP = Math.round(16 / (1 + r));
            V.grid(box, 1, 16, (row, c) => c < nP ? { c: C.purple, t: "P" } : { c: C.green, t: "D" }, { cell: 32, caption: "16 instances → " + nP + " prefill : " + (16 - nP) + " decode. Typical chat: 1:3 to 1:5." });
          }
        }
      },
      {
        t: "Lab: transfer vs prefill, and the ratio",
        say: "Change prompt length, model and link. Is the KV hand-off small next to prefill? What P:D split follows?",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model / instance", v: "70b", opts: [["8b", "Llama-3-8B (128 KiB/token, 1 GPU)"], ["70b", "Llama-3-70B (320 KiB/token, TP=4)"]] },
            { id: "n", l: "Prompt tokens", min: 256, max: 131072, step: 256, v: 4096 },
            { id: "bw", l: "Link", v: 50, opts: [[900, "NVLink 900 GB/s"], [64, "PCIe 5 64 GB/s"], [50, "IB 400G 50 GB/s"], [25, "IB 200G 25 GB/s"]] },
            { id: "o", l: "Output tokens", min: 50, max: 2000, step: 50, v: 300 },
            { id: "tpot", l: "TPOT (ms)", min: 20, max: 100, step: 5, v: 40 },
            { id: "bd", l: "Decode batch (sessions)", min: 8, max: 256, step: 8, v: 64 }
          ], (x, out) => {
            const m = PD[x.m], bytes = x.n * m.kv, tx = bytes / (x.bw * 1e9), tp = prefillT(m, x.n), td = x.o * x.tpot / 1000 / x.bd, r = td / tp;
            V.gantt(out, ["prefill", "KV transfer", "decode"], [
              { lane: 0, x: 0, w: tp * 1e3, l: "prefill", c: C.purple },
              { lane: 1, x: tp * 1e3, w: tx * 1e3, l: "KV", c: C.orange },
              { lane: 2, x: (tp + tx) * 1e3, w: Math.max(x.tpot, (tp + tx) * 30), l: "decode…", c: C.green }
            ], { T: (tp + tx) * 1e3 * 1.15 + x.tpot, unit: "ms" });
            V.kv(out, [
              ["KV to move", V.f(bytes / 1e9, 2) + " GB"],
              ["Prefill time", V.f(tp * 1e3, 0) + " ms"],
              ["Transfer (naive / layer-streamed)", V.f(tx * 1e3, 1) + " ms / " + V.f(tx / m.L * 1e3, 2) + " ms exposed"],
              ["Transfer ÷ prefill", "<b>" + V.f(100 * tx / tp, 1) + "%</b>"],
              ["P : D ratio", r >= 1 ? "<b>1 : " + V.f(r, 1) + "</b>" : "<b>" + V.f(1 / r, 1) + " : 1</b> (prefill-heavy)"]
            ]);
            const nP = Math.min(19, Math.max(1, Math.round(20 / (1 + r))));
            V.grid(out, 1, 20, (row, c) => c < nP ? { c: C.purple, t: "P" } : { c: C.green, t: "D" }, { cell: 26, caption: "20 instances split by worker-time" });
            V.callout(out, tx / tp > 0.2 ? "Transfer is a big share of prefill: you need a faster link or layer streaming, or keep this traffic co-located." : "Transfer is small next to prefill: disaggregation costs little here.", tx / tp > 0.2 ? "warn" : "ok");
          });
        }
      },
      {
        t: "When it's not worth it",
        say: "Disaggregation removes interference but adds transfer, routing and two pools to operate.",
        v: (box, s, V) => {
          const m8 = PD["8b"], st = prefillT(m8, 200) * 1e3;
          V.bars(box, [
            { l: "70B, 4K prompt: stall removed", v: prefillT(PD["70b"], 4000) * 1e3, c: C.green },
            { l: "70B, 4K prompt: IB transfer", v: 4000 * 327680 / 50e9 * 1e3, c: C.orange },
            { l: "8B, 200-token prompt: stall removed", v: st, c: C.green },
            { l: "8B, 200 tokens: transfer + ~2 ms hop", v: 200 * 131072 / 50e9 * 1e3 + 2, c: C.orange }
          ], { unit: "ms", digits: 1 });
          V.cmp(box, [
            { h: "Worth it", c: C.green, items: ["Long prompts (RAG, agents, code)", "Strict TPOT SLO at high load", "Large models, RDMA available"], foot: "Reported up to 7.4× goodput (DistServe)" },
            { h: "Not worth it", c: C.red, items: ["Short prompts / small models", "Low load (little interference)", "No fast interconnect"], foot: "Chunked prefill is simpler" }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Llama-3-70B (320 KiB/token BF16), 8,000-token prompt, sent over IB at 50 GB/s. Naive transfer time in ms?", num: 52.4, tol: 0.05, unit: "ms",
        why: "8,000 × 327,680 B = 2.62 GB; ÷ 50 GB/s = 52.4 ms." },
      { q: "Main benefit of separating prefill and decode pools?", opts: ["Fewer total FLOPs", "Prefill bursts no longer stall running decodes, and each pool is tuned separately", "KV cache gets smaller", "No network needed"], a: 1,
        why: "Disaggregation removes interference (stable TPOT) and lets each pool pick its own TP, batch and scaling." },
      { q: "Each request costs 80 ms of prefill-worker time and 320 ms of decode-worker time. Decode workers per prefill worker?", num: 4, tol: 0.01, unit: "D per P",
        why: "320 ÷ 80 = 4 → P:D = 1:4, inside the typical 1:3–1:5 chat range." },
      { q: "When is P/D disaggregation least worth it?", opts: ["128K-token RAG prompts", "Short prompts, small model, low load", "Strict TPOT at high load", "70B model with RDMA"], a: 1,
        why: "With short prompts and low load there is little interference to remove, so the transfer and complexity are pure overhead." }
    ],
    build: {
      task: "Simulate co-located vs disaggregated serving and compare TPOT tails.",
      steps: [
        "Generate Poisson arrivals of prompts; each prefill costs 300 ms, each decode step 30 ms.",
        "Co-located: one GPU alternates; a waiting prefill runs before the next decode step.",
        "Record the gap between decode steps (that's what users feel as TPOT).",
        "Disaggregated: decode gaps stay 30 ms; TTFT adds the KV transfer. Print p50/p99."
      ],
      code: `import numpy as np
rng = np.random.default_rng(1)
SIM, DEC, PRE = 60.0, 0.030, 0.300          # seconds
KV_BYTES, BW = 4000 * 327680, 50e9          # 70B, 4K prompt, IB 400G
XFER = KV_BYTES / BW
arr = list(np.cumsum(rng.exponential(1.0, 200)))
arr = [a for a in arr if a < SIM]

def colocated():
    t, last, gaps, ttft, q = 0.0, 0.0, [], [], list(arr)
    while t < SIM:
        if q and q[0] <= t:                  # prefill blocks the GPU
            a = q.pop(0); t += PRE; ttft.append(t - a)
        else:
            t += DEC; gaps.append(t - last); last = t
    return np.array(gaps), np.array(ttft)

g, ttft = colocated()
print(f"co-located   TPOT p50 {np.percentile(g,50)*1e3:5.0f} ms  p99 {np.percentile(g,99)*1e3:5.0f} ms"
      f"  TTFT mean {ttft.mean()*1e3:4.0f} ms")
print(f"disaggregated TPOT p50 {DEC*1e3:5.0f} ms  p99 {DEC*1e3:5.0f} ms"
      f"  TTFT ~ {(PRE+XFER)*1e3:4.0f} ms (prefill + {XFER*1e3:.0f} ms KV)")`,
      check: "Co-located p99 TPOT is ~330 ms (a prefill landed between steps); disaggregated stays 30 ms, paying ~26 ms more TTFT."
    },
    misc: [
      "Chunked prefill is the co-located alternative: split long prompts into chunks (e.g. 512–2,048 tokens) mixed into decode batches. It bounds the stall per step, but every step that carries a chunk is slower. Disaggregation removes the interference entirely at the price of KV transfer (topic F6).",
      "KV transfer: libraries such as NIXL (used by NVIDIA Dynamo and vLLM/llm-d), UCX or Mooncake move KV blocks GPU→GPU via RDMA (GPUDirect), ideally per layer while prefill continues. Both sides must agree on KV layout (block size, dtype, TP sharding): a TP=8 prefill feeding a TP=4 decode has to re-shard (topic M5).",
      "Sizing: prefill workers scale with arrival rate × prompt length (compute-bound); decode workers with concurrent sessions (memory-bound, Little's law). Reported chat ratios are ~1:3 to 1:5; long-prompt RAG shifts toward more prefill. Re-balance by moving instances between pools as the mix changes.",
      "Reported results: DistServe up to 7.4× goodput at the same SLOs; production reports of 25–40% cost reduction for chat/RAG. Gains vanish for short prompts, low load, small models or no RDMA network."
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  const SEQ5 = ["A", "B", "A", "C", "A", "B", "A", "C"];
  function route5(policy) {
    const caches = [[], [], []], load = [0, 0, 0], res = [];
    SEQ5.forEach((sid, i) => {
      let r;
      if (policy === "rr") r = i % 3;
      else { r = caches.findIndex(c => c.includes(sid)); if (r < 0) r = load.indexOf(Math.min(...load)); }
      const hit = caches[r].includes(sid);
      if (!hit) caches[r].push(sid);
      load[r]++;
      res.push({ sid, r, hit, caches: caches.map(c => c.slice()), load: load.slice() });
    });
    return res;
  }
  const SC = { A: C.blue, B: C.orange, C: C.purple };
  function drawRoute(box, s, V, policy) {
    const res = route5(policy), cur = res[s];
    V.tokens(box, SEQ5.map((sid, i) => ({ t: sid + (SEQ5.slice(0, i + 1).filter(x => x === sid).length), c: SC[sid], on: i === s, dim: i > s })));
    const sv = V.svg(box, 740, 270);
    V.rbox(sv, 10, 105, 130, 60, "Router", { c: C.gray, sub: policy === "rr" ? "round-robin" : "prefix-aware" });
    for (let r = 0; r < 3; r++) {
      const y = 10 + r * 88, on = cur.r === r;
      V.rbox(sv, 400, y, 330, 72, "Replica " + r, { c: C.teal, on, sub: "served " + cur.load[r] });
      cur.caches[r].forEach((sid, j) => {
        const c = V.s(sv, "rect", { x: 560 + j * 52, y: y + 8, width: 44, height: 24, rx: 5 });
        c.style.cssText = "fill:" + SC[sid] + ";fill-opacity:.6";
        V.text(sv, 582 + j * 52, y + 20, sid + " ctx", { size: 11, weight: 600 });
      });
      if (on) V.arrow(sv, 142, 135, 396, y + 36, { c: cur.hit ? C.green : C.red, label: SEQ5[s] + " → " + (cur.hit ? "HIT ✓" : "miss ✗") });
    }
    const hits = res.slice(0, s + 1).filter(x => x.hit).length;
    V.bars(box, [{ l: "cache hits so far", v: hits, c: C.green }, { l: "misses (full re-prefill)", v: s + 1 - hits, c: C.red }], { max: 8, digits: 0 });
  }
  const PTOK = 2 * 70e9 / (4 * PEAK * 0.5);   // s per prefill token, 70B on TP=4 at 50% MFU ≈ 70.8 µs

  L.D5 = {
    min: 45,
    goals: [
      "Show why round-robin wastes prefix caches on multi-turn and agent traffic",
      "Score replicas by expected cached tokens minus load",
      "Compute the TTFT saved by a prefix hit with real numbers",
      "Spot and fix hot-spotting caused by pure cache affinity"
    ],
    frames: [
      {
        t: "Round-robin scatters a conversation",
        say: "Three chat sessions (A, B, C) send turns. Round-robin ignores where each conversation's KV already lives.",
        steps: 8,
        v: (box, s, V) => {
          drawRoute(box, s, V, "rr");
          if (s === 7) V.callout(box, "Only 1 hit in 8. Each later turn re-prefills the whole history on a cold replica, and every replica ends up caching every session.", "warn");
        }
      },
      {
        t: "Prefix-aware: follow the cache",
        say: "Same turns. The router sends each turn to the replica that already holds that session's prefix.",
        steps: 8,
        v: (box, s, V) => {
          drawRoute(box, s, V, "aware");
          if (s === 7) V.callout(box, "5 hits in 8: only first turns miss. But replica 0 served 4 of 8 requests — affinity can create a hot spot (frame 5).", "ok");
        }
      },
      {
        t: "What one hit is worth",
        say: "Turn 6 of an agent: 6,000 tokens of system prompt + history already cached, 200 new tokens. Llama-3-70B on TP=4.",
        steps: 2,
        v: (box, s, V) => {
          V.tokens(box, [{ t: "system prompt 2,000", c: C.green, on: true }, { t: "history 4,000", c: C.green, on: true }, { t: "new 200", c: C.orange, on: true }]);
          const miss = 6200 * PTOK, hit = 200 * PTOK;
          V.bars(box, [{ l: "miss: prefill 6,200 tokens", v: miss * 1e3, c: C.red }].concat(s >= 1 ? [{ l: "hit: prefill 200 tokens", v: hit * 1e3, c: C.green }] : []), { unit: "ms", digits: 0, max: miss * 1e3 });
          V.callout(box, s === 0 ? "Prefill cost ≈ 2 × 70e9 FLOP per token ÷ (4 × 989 TF × 50%) ≈ " + V.f(PTOK * 1e6, 1) + " µs/token. A miss costs " + V.f(miss * 1e3, 0) + " ms."
            : "A hit skips " + V.f((miss - hit) * 1e3, 0) + " ms of TTFT <b>and</b> frees that GPU time for others. Agent traffic with long shared prefixes gains the most (llm-d reports up to 57× faster TTFT).", s ? "ok" : "key");
        }
      },
      {
        t: "Score = locality − load",
        say: "The router scores every replica: α × expected cached tokens − β × load. Watch the winner change when load counts.",
        steps: 2,
        v: (box, s, V) => {
          const cached = [6000, 0, 2000, 0], queue = [12, 2, 3, 1], beta = s === 0 ? 0 : 0.6;
          const score = cached.map((c, i) => c / 1000 - beta * queue[i]);
          const win = score.indexOf(Math.max(...score));
          const sv = V.svg(box, 720, 90);
          score.forEach((sc, i) => V.rbox(sv, 10 + i * 178, 10, 165, 70, "R" + i + (i === win ? " ✓" : ""), { c: i === win ? C.green : C.gray, on: i === win, sub: "score " + V.f(sc, 1) }));
          const rw = V.row(box);
          V.bars(V.col(rw), cached.map((c, i) => ({ l: "R" + i + " cached", v: c, c: C.green })), { unit: "tokens", digits: 0 });
          V.bars(V.col(rw), queue.map((q, i) => ({ l: "R" + i + " queue", v: q, c: C.orange })), { unit: "waiting", digits: 0 });
          V.callout(box, s === 0 ? "α = 1 per 1K tokens, β = 0: pure locality picks R0 (6K cached) even though 12 requests wait there."
            : "β = 0.6 per queued request: R0 → 6 − 7.2 = −1.2. R2 (2K cached, short queue) wins with 0.2. A partial hit on an idle replica beats a full hit behind a long queue.", s ? "ok" : "warn");
        }
      },
      {
        t: "Hot-spotting",
        say: "Many sessions share one popular system prompt. Pure affinity sends all of them to the one replica that cached it.",
        steps: 2,
        v: (box, s, V) => {
          const L0 = s === 0 ? [70, 10, 10, 10] : [28, 24, 24, 24];
          V.bars(box, L0.map((v, i) => ({ l: "replica " + i, v, c: heat(v / 25) })), { unit: "% of traffic", max: 100, digits: 0 });
          V.grid(box, 1, 4, (r, c) => ({ c: heat(L0[c] / 25), t: V.f(L0[c] / 25, 2) + "×" }), { cell: 70, caption: "load ÷ fair share (25%)" });
          V.callout(box, s === 0 ? "Replica 0 is at 2.8× its fair share: its queue explodes and TTFT gets worse than with no cache at all."
            : "With a load term (and the hot prefix replicated to a second replica), the hit rate drops a little but every replica stays near its fair share.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: hit rate vs load balance",
        say: "Affinity = how strongly the router follows the cache. Find the setting that cuts TTFT without overloading one replica.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "R", l: "Replicas", min: 2, max: 16, step: 1, v: 4 },
            { id: "P", l: "Cached prefix length (tokens)", min: 0, max: 32000, step: 500, v: 6000 },
            { id: "n", l: "New tokens per request", min: 50, max: 2000, step: 50, v: 200 },
            { id: "a", l: "Affinity (% routed to the cached replica)", min: 0, max: 100, step: 5, v: 70 },
            { id: "hs", l: "Traffic sharing ONE hot prefix (%)", min: 0, max: 90, step: 5, v: 30 },
            { id: "u", l: "Cluster load (%)", min: 10, max: 90, step: 5, v: 60 }
          ], (x, out) => {
            const a = x.a / 100, hs = x.hs / 100, u = x.u / 100, R = x.R;
            const hitRR = 1 / R, hitA = a + (1 - a) / R;
            const svc = h => (x.n + (1 - h) * x.P) * PTOK;
            const fHot = a * hs + (1 - a * hs) / R, imb = R * fHot, rhoHot = u * imb;
            const wait = (sv, rho) => rho < 1 ? sv * rho / (1 - rho) : null;
            const rrT = svc(hitRR) + wait(svc(hitRR), u);
            const hotW = wait(svc(hitA), rhoHot);
            const others = (1 - fHot) / Math.max(1, R - 1) * R, rhoO = u * others;
            const coolT = svc(hitA) + wait(svc(hitA), Math.min(0.99, rhoO));
            V.bars(out, [{ l: "hit rate: round-robin", v: 100 * hitRR, c: C.gray }, { l: "hit rate: aware", v: 100 * hitA, c: C.green }], { unit: "%", max: 100, digits: 0 });
            V.grid(out, 1, R, (r, c) => { const v = c === 0 ? imb : others; return { c: heat(v), t: V.f(v, 1) + "×" }; }, { cell: 40, caption: "replica load ÷ fair share (replica 0 holds the hot prefix)" });
            V.kv(out, [
              ["Prefill per request (miss / hit)", V.f(svc(0) * 1e3, 0) + " ms / " + V.f(svc(1) * 1e3, 0) + " ms"],
              ["Mean TTFT, round-robin", V.f(rrT * 1e3, 0) + " ms"],
              ["Mean TTFT, aware (normal replica)", V.f(coolT * 1e3, 0) + " ms"],
              ["Hot replica utilisation", "<b>" + V.f(100 * rhoHot, 0) + "%</b> (max/mean " + V.f(imb, 2) + "×)"],
              ["TTFT on hot replica", hotW == null ? "<b style='color:#eb5757'>unbounded — queue grows forever</b>" : V.f((svc(hitA) + hotW) * 1e3, 0) + " ms"]
            ]);
            V.callout(out, hotW == null ? "Overloaded hot spot: lower affinity, add a load term, or replicate the hot prefix to more replicas." :
              "Locality saves " + V.f((rrT - coolT) * 1e3, 0) + " ms per request on normal replicas. Keep the hot replica well under 100%.", hotW == null ? "warn" : "ok");
          });
        }
      },
      {
        t: "What it looks like in production",
        say: "Routers keep an index of which KV blocks each replica holds, fed by events from the engines.",
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Client", c: C.gray },
            { l: "Gateway", s: "Envoy / Gateway API", c: C.blue },
            { l: "Scorer", s: "prefix hit, queue, KV %", c: C.purple },
            { l: "Replica pods", s: "vLLM / SGLang / TRT-LLM", c: C.green }
          ]);
          V.flow(box, [{ l: "Engines", s: "emit KV block stored/evicted", c: C.green }, { l: "Prefix index", s: "block hash → replicas", c: C.orange }, { l: "Scorer", s: "expected cached tokens", c: C.purple }]);
          V.cmp(box, [
            { h: "Examples", c: C.blue, items: ["llm-d inference scheduler (Gateway API Inference Extension)", "NVIDIA Dynamo KV router", "SGLang router (cache-aware)"] },
            { h: "Watch", c: C.orange, items: ["prefix-cache hit rate per replica", "queue depth max/mean", "KV usage %, evictions/s", "p95 TTFT by replica"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Why is round-robin bad for agent traffic?", opts: ["It's slower to compute", "It scatters a session's turns across replicas, so prefixes are recomputed instead of reused", "It overloads one replica", "It breaks streaming"], a: 1,
        why: "Each turn shares a long prefix with the previous one, but round-robin rarely lands it on the replica holding that KV." },
      { q: "4 replicas, round-robin, a session's history is cached on one of them. Chance the next turn hits it, in %?", num: 25, tol: 0.01, unit: "%",
        why: "1 / R = 1/4 = 25%." },
      { q: "Prefill costs ~70 µs per token. A hit avoids recomputing a 5,000-token cached prefix. TTFT saved, in ms?", num: 350, tol: 0.02, unit: "ms",
        why: "5,000 × 70 µs = 350 ms." },
      { q: "Pure cache affinity sends 70% of traffic to one replica. Best fix?", opts: ["Switch to round-robin", "Add a load term to the score and replicate the hot prefix", "Make the cache bigger", "Lower TP"], a: 1,
        why: "score = α × cached − β × load balances locality against queueing; replicating the hot prefix spreads its traffic." }
    ],
    build: {
      task: "Simulate a router: round-robin vs prefix-aware, with and without a load term.",
      steps: [
        "Make 100 sessions with skewed popularity and 4 replicas, each with an LRU cache of 30 sessions.",
        "Round-robin: replica = i mod 4.",
        "Prefix-aware: score = cache_hit − β × (recent load ÷ mean); pick the max.",
        "Print hit rate, max/mean load and mean prefill time (4,000-token prefix, 100 new tokens, 70 µs/token)."
      ],
      code: `import random
from collections import OrderedDict
R, CAP, N_SESS, REQS, PREFIX, NEW, US = 4, 30, 100, 5000, 4000, 100, 70e-6
W = [1 / (i + 1) ** 0.8 for i in range(N_SESS)]           # some sessions far busier

def run(policy, beta=0.0):
    random.seed(0)
    cache = [OrderedDict() for _ in range(R)]
    recent, served, hits, t_pre = [0.0] * R, [0] * R, 0, 0.0
    for i in range(REQS):
        s = random.choices(range(N_SESS), W)[0]
        if policy == "round-robin":
            r = i % R
        else:
            mean = sum(recent) / R or 1.0
            r = max(range(R), key=lambda j: (s in cache[j]) - beta * recent[j] / mean)
        hit = s in cache[r]
        hits += hit
        t_pre += (NEW + (0 if hit else PREFIX)) * US
        cache[r][s] = True
        cache[r].move_to_end(s)
        if len(cache[r]) > CAP:
            cache[r].popitem(last=False)
        recent = [x * 0.98 for x in recent]
        recent[r] += 1
        served[r] += 1
    return hits / REQS, max(served) / (REQS / R), t_pre / REQS

for name, pol, beta in [("round-robin", "round-robin", 0), ("aware, tiny load term", "aware", 0.01),
                        ("aware, beta=0.5", "aware", 0.5), ("aware, beta=3", "aware", 3)]:
    h, imb, t = run(pol, beta)
    print(f"{name:22} hit {h:5.1%}  max/mean load {imb:4.2f}  mean prefill {t*1e3:5.0f} ms")`,
      check: "Round-robin hits far less than prefix-aware; a larger β lowers max/mean load toward 1.0 at some cost in hit rate."
    },
    misc: [
      "Expected cached tokens is computed from block hashes: engines hash KV blocks of the prompt chain (e.g. 16 tokens per block), and the router keeps an approximate index of which replica holds which hashes, updated by KV events or inferred from its own routing history (topic M3).",
      "Load signals should be leading, not lagging: queue length, running batch size, KV usage %. A replica with a perfect hit but a 10-deep queue may give worse TTFT than a cold idle one. Most routers normalise both terms and tune α/β on traces.",
      "Session affinity (sticky routing by session ID) is the cheap version: good for multi-turn chat, but blind to shared prefixes across sessions and to load. Consistent hashing on the prefix spreads distinct prefixes evenly but still hot-spots a very popular one — replicate it.",
      "With P/D disaggregation (topic D4), routing happens twice: prefill placement cares about prefix hits; decode placement cares about KV capacity and batch size. With failures (topic D8), affinity must fall back gracefully when the warm replica dies."
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  function lcg(seed) { let x = seed >>> 0 || 1; return () => { x = (1664525 * x + 1013904223) >>> 0; return x / 4294967296; }; }
  const POP8 = [0.30, 0.18, 0.12, 0.10, 0.09, 0.08, 0.07, 0.06];
  function pickTop2(rnd, p) {
    const draw = ex => { let r = rnd() * p.reduce((a, v, i) => a + (i === ex ? 0 : v), 0); for (let i = 0; i < p.length; i++) { if (i === ex) continue; r -= p[i]; if (r <= 0) return i; } return p.length - 1 === ex ? 0 : p.length - 1; };
    const a = draw(-1); return [a, draw(a)];
  }
  function moe(E, G, k, skew, T, red) {
    const rank = e => (e * 37 + 11) % E;
    const w = Array.from({ length: E }, (_, e) => 1 / Math.pow(rank(e) + 1, skew));
    const Z = w.reduce((a, b) => a + b, 0);
    const le = w.map(v => T * k * v / Z);
    const copies = Array.from({ length: E }, (_, e) => [G <= E ? Math.floor(e * G / E) : e]);
    const gl = () => { const g = new Array(G).fill(0); copies.forEach((cs, e) => cs.forEach(x => { g[x] += le[e] / cs.length; })); return g; };
    let used = 0;
    for (let j = 0; j < red; j++) {
      let e = 0; for (let i = 1; i < E; i++) if (le[i] / copies[i].length > le[e] / copies[e].length) e = i;
      const g = gl(); let best = -1;
      for (let x = 0; x < G; x++) if (!copies[e].includes(x) && (best < 0 || g[x] < g[best])) best = x;
      if (best < 0) break;
      copies[e].push(best); used++;
    }
    const g = gl(), mean = T * k / G, max = Math.max(...g);
    return { g, mean, max, imb: max / mean, le, used };
  }

  L.D6 = {
    min: 55,
    goals: [
      "Draw how experts are placed on GPUs and how tokens reach them (dispatch / combine)",
      "Explain why the GPU with the hottest experts sets the step time",
      "Use capacity factor and redundant experts (EPLB) to cut imbalance",
      "Estimate all-to-all bytes per token for a real MoE (DeepSeek-V3, Mixtral)"
    ],
    frames: [
      {
        t: "Experts live on different GPUs",
        say: "An MoE layer has many expert FFNs; each token uses only top-k of them. Expert parallel puts different experts on different GPUs.",
        v: (box, s, V) => {
          const sv = V.svg(box, 740, 230);
          for (let g = 0; g < 4; g++) {
            V.rbox(sv, 10 + g * 182, 70, 170, 150, "GPU" + g, { c: GC[g] });
            for (let j = 0; j < 2; j++) V.rbox(sv, 22 + g * 182 + j * 78, 140, 70, 50, "E" + (g * 2 + j), { c: GC[g], on: true, sub: "FFN" });
          }
          V.rbox(sv, 10, 5, 720, 50, "Attention + router on every GPU (DP or TP)", { c: C.gray, sub: "each GPU's tokens pick top-2 of 8 experts" });
          V.callout(box, "Mixtral 8x7B: 8 experts, top-2. DeepSeek-V3: 256 routed experts (top-8) + 1 shared, over 58 MoE layers. Weights per GPU shrink with EP; compute per token stays ~k experts.");
        }
      },
      {
        t: "One MoE layer: dispatch → experts → combine",
        say: "Press ▶. Two all-to-alls per MoE layer, every step.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Attention", s: "local tokens", c: C.blue },
            { l: "Router", s: "top-k experts per token", c: C.purple },
            { l: "All-to-all", s: "dispatch", c: C.red },
            { l: "Expert FFNs", s: "per GPU", c: C.green },
            { l: "All-to-all", s: "combine (weighted sum)", c: C.red }
          ], s);
          const pick = [[0, 5], [2, 3], [5, 7], [1, 5], [4, 6], [5, 0]];
          V.grid(box, 6, 8, (r, c) => pick[r].includes(c) && s >= 1 ? { c: GC[c >> 1], t: s >= 2 ? "→G" + (c >> 1) : "✓", o: s >= 3 ? 1 : 0.7 } : { c: "var(--panel2)" },
            { rowLabels: ["tok 1", "tok 2", "tok 3", "tok 4", "tok 5", "tok 6"], colLabels: ["E0", "E1", "E2", "E3", "E4", "E5", "E6", "E7"], cell: 38 });
          V.callout(box, ["Each GPU runs attention for its own tokens.",
            "A small router (gating) layer scores experts; each token keeps its top-2.",
            "Dispatch: each token's hidden vector is sent to the GPU of each chosen expert.",
            "Each GPU runs its experts on whatever tokens arrived — a variable-size batch.",
            "Combine: outputs go back to the token's home GPU and are summed with the router weights."][s]);
        }
      },
      {
        t: "Live routing: skew is the norm",
        say: "Each tick is a new batch of 12 tokens routed top-2 with realistic skew. Watch the per-GPU load bars.",
        v: (box, s, V) => {
          const hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            const rnd = lcg(7 + n * 101), pick = Array.from({ length: 12 }, () => pickTop2(rnd, POP8));
            V.grid(hold, 12, 8, (r, c) => pick[r].includes(c) ? { c: GC[c >> 1], t: "●" } : { c: "var(--panel2)" },
              { colLabels: ["E0", "E1", "E2", "E3", "E4", "E5", "E6", "E7"], cell: 22, gap: 2, caption: "batch " + (n + 1) + " · expert popularity ≈ 30/18/12/10/9/8/7/6 %" });
            const gl = [0, 0, 0, 0]; pick.forEach(p => p.forEach(e => { gl[e >> 1]++; }));
            V.bars(hold, gl.map((v, g) => ({ l: "GPU" + g + " (E" + 2 * g + ",E" + (2 * g + 1) + ")", v, c: heat(v / 6) })), { unit: "token-expert pairs", max: 14, digits: 0 });
          };
          draw(0);
          V.tick(box, 1200, n => draw((n + 1) % 20));
        }
      },
      {
        t: "Hot experts set the step time",
        say: "Expected loads with that popularity: GPU0 gets 48% of the work. Everyone waits for it before the combine.",
        v: (box, s, V) => {
          const gl = [0.48, 0.22, 0.17, 0.13], scale = 100, mx = Math.max(...gl);
          const items = [];
          gl.forEach((v, g) => {
            items.push({ lane: g, x: 0, w: 8, l: "a2a", c: C.red });
            items.push({ lane: g, x: 8, w: v * scale, l: V.f(v * 100, 0) + "%", c: GC[g] });
            if (v < mx) items.push({ lane: g, x: 8 + v * scale, w: (mx - v) * scale, l: "idle", c: C.gray, o: 0.25 });
            items.push({ lane: g, x: 8 + mx * scale, w: 8, l: "a2a", c: C.red });
          });
          V.gantt(box, ["GPU0", "GPU1", "GPU2", "GPU3"], items, { T: 70, unit: "time", marks: [{ x: 8 + 25, l: "balanced", c: C.green }, { x: 8 + mx * scale, l: "actual", c: C.red }] });
          V.bars(box, [{ l: "max / mean load", v: mx / 0.25, c: C.red }], { unit: "×", max: 4, digits: 2 });
          V.callout(box, "step time ≈ max over GPUs (expert compute + communication). Imbalance 1.92× = the layer runs at ~half speed. One expert at 3× average makes its GPU 3× slower.", "warn");
        }
      },
      {
        t: "Fixes: capacity factor and redundant experts",
        say: "Two classic tools: cap how many tokens an expert takes, or copy hot experts onto other GPUs (EPLB).",
        steps: 3,
        v: (box, s, V) => {
          if (s < 2) {
            const cap = 1.25 / 8;
            V.bars(box, POP8.map((p, e) => ({ l: "E" + e, v: 100 * (s === 1 ? Math.min(p, cap) : p), c: s === 1 && p > cap ? C.red : GC[e >> 1], note: s === 1 && p > cap ? "drops " + V.f(100 * (p - cap) / p, 0) + "% of its tokens" : "" })), { unit: "% of assignments", max: 32, digits: 1 });
            V.callout(box, s === 0 ? "Per-expert share. Fair share is 12.5%." :
              "Capacity factor 1.25 → each expert takes ≤ 1.25 × 12.5% = 15.6%. Overflow tokens are dropped (skip the expert) or re-routed. Caps the tail, but hurts quality. Rare in inference today.", s ? "warn" : "key");
          } else {
            V.bars(box, [
              { l: "GPU0 before (E0,E1)", v: 48, c: C.red }, { l: "GPU0 after (½E0,½E1)", v: 24, c: C.green },
              { l: "GPU1 (E2,E3)", v: 22, c: C.green }, { l: "GPU2 (E4,E5,½E1)", v: 26, c: C.green }, { l: "GPU3 (E6,E7,½E0)", v: 28, c: C.green }
            ], { unit: "% of work", max: 50, digits: 0 });
            V.callout(box, "Redundant experts: copy E0 onto GPU3 and E1 onto GPU2, split their tokens. Max/mean drops from 1.92× to 1.12×. EPLB recomputes placement from routing statistics.", "ok");
          }
        }
      },
      {
        t: "Worked: all-to-all bytes for real models",
        say: "Bytes per token per MoE layer = top-k × hidden × bytes, for dispatch and again for combine.",
        steps: 2,
        v: (box, s, V) => {
          const ds = 8 * 7168 * 1 + 8 * 7168 * 2, mx = 2 * 4096 * 2 * 2;
          V.kv(box, [
            ["Mixtral 8x7B", "top-2 × 4,096 × 2 B × 2 directions = " + V.f(mx / 1024, 0) + " KiB/token/layer × 32 layers ≈ <b>" + V.f(mx * 32 / 1e6, 2) + " MB/token</b>"],
            ["DeepSeek-V3", "top-8 × 7,168 × (1 B FP8 dispatch + 2 B BF16 combine) = " + V.f(ds / 1000, 0) + " KB/token/layer × 58 ≈ <b>" + V.f(ds * 58 / 1e6, 1) + " MB/token</b>"],
            ["DeepSeek decode step", s >= 1 ? "128 tokens/GPU × " + V.f(ds * 58 / 1e6, 1) + " MB ≈ <b>" + V.f(128 * ds * 58 / 1e9, 2) + " GB/GPU</b> (upper bound: nothing local, no dedup)" : "?"]
          ]);
          V.bars(box, [{ l: "Mixtral MB/token", v: mx * 32 / 1e6, c: C.blue }, { l: "DeepSeek-V3 MB/token", v: ds * 58 / 1e6, c: C.purple }], { unit: "MB", digits: 2 });
          if (s >= 1) V.callout(box, "≈ " + V.f(128 * ds * 58 / 50e9 * 1e3, 0) + " ms per step on 50 GB/s IB if exposed. Hence node-limited routing, NVLink-first, DeepEP kernels and overlapping two micro-batches.", "warn");
        }
      },
      {
        t: "Lab: experts, GPUs, skew → imbalance",
        say: "Set the expert count, GPUs, top-k and skew. Add redundant expert slots and watch max/mean fall.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "E", l: "Routed experts", v: 64, opts: [[8, "8 (Mixtral)"], [16, "16"], [32, "32"], [64, "64"], [128, "128"], [256, "256 (DeepSeek-V3)"]] },
            { id: "G", l: "EP GPUs", v: 8, opts: [[2, "2"], [4, "4"], [8, "8"], [16, "16"], [32, "32"], [64, "64"]] },
            { id: "k", l: "top-k", min: 1, max: 8, step: 1, v: 2 },
            { id: "sk", l: "Routing skew (Zipf exponent)", min: 0, max: 1.5, step: 0.1, v: 0.8 },
            { id: "T", l: "Tokens per step (whole group)", min: 256, max: 16384, step: 256, v: 4096 },
            { id: "r", l: "Redundant expert slots (EPLB)", min: 0, max: 32, step: 1, v: 0 }
          ], (x, out) => {
            const m = moe(x.E, x.G, x.k, x.sk, x.T, x.r);
            const cols = Math.min(16, x.G), rows = Math.ceil(x.G / cols);
            V.grid(out, rows, cols, (r, c) => { const i = r * cols + c; if (i >= x.G) return null; const v = m.g[i] / m.mean; return { c: heat(v), t: V.f(v, 1), title: "GPU" + i }; },
              { cell: 34, caption: "per-GPU load ÷ mean (" + (x.G <= x.E ? x.E / x.G + " experts per GPU" : (x.G - x.E) + " GPUs start with no expert") + ")" });
            V.bars(out, [{ l: "mean load / GPU", v: m.mean, c: C.green }, { l: "max load / GPU", v: m.max, c: heat(m.imb) }], { unit: "token-expert pairs", digits: 0 });
            const a2a = x.T / x.G * x.k * (x.G - 1) / x.G * 7168 * 3;
            V.kv(out, [
              ["Imbalance max/mean", "<b>" + V.f(m.imb, 2) + "×</b> → MoE layer ≈ " + V.f(m.imb, 2) + "× slower than balanced"],
              ["Redundant copies placed", m.used + " of " + x.r],
              ["All-to-all per GPU per MoE layer", V.f(a2a / 1e6, 1) + " MB (hidden 7,168; FP8 out, BF16 back)"]
            ]);
            V.callout(out, m.imb > 1.5 ? "Hot GPU dominates the step. Add redundant slots, or spread hot experts across GPUs." : "Reasonably balanced: step time is close to the mean.", m.imb > 1.5 ? "warn" : "ok");
          });
        }
      }
    ],
    quiz: [
      { q: "64 experts on 8 GPUs, uniform routing, 4,096 tokens, top-2. Token-expert assignments per GPU?", num: 1024, tol: 0.01, unit: "assignments",
        why: "4,096 × 2 = 8,192 assignments ÷ 8 GPUs = 1,024." },
      { q: "One expert per GPU. One expert gets 3× the average load, the rest are even. Step time vs balanced, roughly?", num: 3, tol: 0.05, unit: "×",
        why: "step time ≈ max over GPUs; that GPU does 3× the mean work and everyone waits at the combine." },
      { q: "Best production fix for persistently hot experts?", opts: ["Increase top-k", "Replicate hot experts on other GPUs (EPLB) and rebalance from routing stats", "Use pipeline parallel", "Lower the batch size"], a: 1,
        why: "Replicas split a hot expert's tokens; placement is recomputed from observed routing." },
      { q: "Capacity factor 1.25 with 8 experts and top-2 means…", opts: ["Each token uses 1.25 experts", "Each expert accepts at most 1.25 × its fair share of assignments; overflow is dropped or re-routed", "25% more GPUs", "Experts are 25% larger"], a: 1,
        why: "Cap = 1.25 × (tokens × k ÷ E). Tokens beyond it skip that expert (or go elsewhere)." }
    ],
    build: {
      task: "Simulate skewed MoE routing, measure imbalance, and fix it with greedy expert replication.",
      steps: [
        "Give 64 experts Zipf popularity (shuffled) and route 8,192 tokens top-2.",
        "Place experts contiguously on 8 GPUs; compute per-GPU load and max/mean.",
        "Greedy EPLB: repeatedly copy the expert with the highest load-per-copy onto the least-loaded GPU.",
        "Also count tokens a capacity factor of 1.25 would drop."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
E, G, K, T, SKEW, SLOTS = 64, 8, 2, 8192, 1.0, 8

pop = 1 / np.arange(1, E + 1) ** SKEW
pop = rng.permutation(pop / pop.sum())
choice = np.array([rng.choice(E, K, replace=False, p=pop) for _ in range(T)])
counts = np.bincount(choice.ravel(), minlength=E).astype(float)
copies = [[e * G // E] for e in range(E)]

def gpu_load():
    load = np.zeros(G)
    for e, gs in enumerate(copies):
        for g in gs:
            load[g] += counts[e] / len(gs)
    return load

def report(tag):
    l = gpu_load()
    print(f"{tag:16} max/mean = {l.max() / l.mean():.2f}  loads = {np.round(l).astype(int)}")

report("contiguous")
for _ in range(SLOTS):
    e = int(np.argmax([counts[i] / len(copies[i]) for i in range(E)]))
    load = gpu_load()
    g = min((x for x in range(G) if x not in copies[e]), key=lambda x: load[x])
    copies[e].append(g)
report(f"+{SLOTS} replicas")

cap = 1.25 * T * K / E
print(f"capacity 1.25 -> cap {cap:.0f}/expert, dropped {np.maximum(0, counts - cap).sum():.0f} "
      f"of {T * K} assignments")`,
      check: "Imbalance drops sharply after replication (≈2.1× → ≈1.2× with the default seed) and the capacity line reports many dropped assignments at skew 1.0."
    },
    misc: [
      "Why routing is skewed at inference even though training used a load-balancing loss: the loss balances over the training mix and large batches; real traffic (one language, one domain, code) concentrates on fewer experts, and small decode batches are noisy. Measure per-expert counts in production.",
      "Wide EP (DeepSeek-style): attention runs data-parallel on every GPU, MoE layers run expert-parallel across e.g. 32–320 GPUs so each GPU holds only a few experts and batches more tokens per expert. Cost: two all-to-alls per MoE layer, so DeepEP low-latency kernels and two-micro-batch overlap (compute one while the other communicates) matter.",
      "Capacity factor comes from training (Switch/GShard); inference engines mostly avoid dropping tokens because it changes outputs. Redundant experts (EPLB) and placement that spreads hot experts are the usual serving fixes. Shared experts (DeepSeek) run on every GPU and need no all-to-all.",
      "Memory: EP divides expert weights across GPUs, but each GPU still needs attention weights and KV for its own requests. For MoE sizing, use TP/DP for attention and EP for experts (topic D3)."
    ]
  };

  // ═════════════════════════════════════════════════════════════════════════
  // Autoscaling sim: demand in "replica units" (1 replica = 100% of its SLO capacity). Evaluate every 30 s.
  function scaleSim(o) {
    const base = 4, dt = 0.25, T = 60, pk = base * o.peak;
    const dem = t => t < 10 ? base : t < 10 + o.ramp ? base + (pk - base) * (t - 10) / o.ramp : t < 40 ? pk
      : t < 40 + o.ramp ? pk - (pk - base) * (t - 40) / o.ramp : base;
    let ready = Math.ceil(base / o.target - 1e-9), pend = [], last = -99, warm = o.warm || 0, viol = 0, rmin = 0, maxR = ready;
    const pts = [];
    for (let i = 0; i <= T / dt; i++) {
      const t = i * dt;
      pend = pend.filter(p => { if (p <= t + 1e-9) { ready++; return false; } return true; });
      const d = dem(t);
      if (i % 2 === 0) {
        const want = Math.max(1, Math.ceil(d / o.target - 1e-9));
        if (want > ready + pend.length) {
          for (let j = ready + pend.length; j < want; j++) { const w = warm > 0; if (w) warm--; pend.push(t + (w ? 0.5 : o.cold)); }
          last = t;
        } else if (want < ready && !pend.length && t - last >= 5) { ready--; last = t; }
      }
      const bad = d > ready + 1e-9;
      if (bad && i < T / dt) viol += dt;
      if (i < T / dt) rmin += ready * dt;
      maxR = Math.max(maxR, ready);
      pts.push({ t, d, r: ready, bad });
    }
    return { pts, viol, rmin, maxR, pk };
  }
  function plotScale(box, V, r, title) {
    const W = 720, H = 250, x = t => 50 + 650 * t / 60, ym = Math.max(r.pk, r.maxR) * 1.15, y = v => 215 - 190 * v / ym;
    const sv = V.svg(box, W, H);
    r.pts.forEach((p, i) => { if (p.bad && i < r.pts.length - 1) { const q = V.s(sv, "rect", { x: x(p.t), y: 20, width: x(r.pts[i + 1].t) - x(p.t) + 0.5, height: 195 }); q.style.cssText = "fill:" + C.red + ";fill-opacity:.22"; } });
    const ax = V.s(sv, "path", { d: "M50,20 V215 H700" }); ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    for (let t = 0; t <= 60; t += 10) V.text(sv, x(t), 230, t + (t ? "" : " min"), { size: 10, opacity: 0.7 });
    const line = (pts, c, w) => { const pl = V.s(sv, "polyline", { points: pts.map(p => p[0] + "," + p[1]).join(" ") }); pl.style.cssText = "fill:none;stroke:" + c + ";stroke-width:" + w; };
    line(r.pts.map(p => [x(p.t), y(p.d)]), C.orange, 3);
    const st = []; r.pts.forEach((p, i) => { if (i) st.push([x(p.t), y(r.pts[i - 1].r)]); st.push([x(p.t), y(p.r)]); });
    line(st, C.blue, 2.5);
    V.text(sv, 60, 12, "— demand", { size: 12, color: C.orange, anchor: "start", weight: 600 });
    V.text(sv, 160, 12, "— ready capacity (replicas)", { size: 12, color: C.blue, anchor: "start", weight: 600 });
    V.text(sv, 360, 12, "▮ SLO violated", { size: 12, color: C.red, anchor: "start", weight: 600 });
    if (title) V.text(sv, 700, 12, title, { size: 11, anchor: "end", opacity: 0.8 });
    V.text(sv, 18, 117, "replica units", { size: 10, opacity: 0.7 }).setAttribute("transform", "rotate(-90 18 117)");
  }

  L.D7 = {
    min: 50,
    goals: [
      "Choose autoscaling signals that predict SLO violations (not CPU/GPU utilization)",
      "Explain how cold-start time turns a traffic ramp into an SLO violation window",
      "Use target utilization headroom, warm pools and hysteresis to avoid both misses and flapping",
      "Scale prefill and decode pools on different signals"
    ],
    frames: [
      {
        t: "GPU utilization lies",
        say: "Two moments on the same replica: one healthy, one failing its SLO. GPU utilization barely changes.",
        steps: 2,
        v: (box, s, V) => {
          const st = [{ n: "healthy (20 req/s)", g: 97, q: 2, kv: 60, t: 0.4 }, { n: "overloaded (35 req/s)", g: 99, q: 140, kv: 98, t: 9 }];
          const sh = st.slice(0, s + 1), rw = V.row(box);
          V.bars(V.col(rw), sh.map((x, i) => ({ l: "GPU util · " + x.n, v: x.g, c: i ? C.red : C.green })), { unit: "%", max: 100, digits: 0 });
          V.bars(V.col(rw), sh.map((x, i) => ({ l: "queue · " + x.n, v: x.q, c: i ? C.red : C.green })), { unit: "waiting", max: 150, digits: 0 });
          V.bars(box, sh.map((x, i) => ({ l: "p95 TTFT · " + x.n, v: x.t, c: i ? C.red : C.green, note: x.t > 2 ? "SLO 2 s ✗" : "SLO 2 s ✓" })), { unit: "s", max: 10, digits: 1 });
          V.callout(box, s === 0 ? "Healthy: GPU is busy (that's good — batching keeps it busy)." :
            "Overloaded: GPU util only moved 97 → 99%, but the queue is 70× longer, KV is at 98% and p95 TTFT is 9 s. Scale on <b>queue, KV usage and latency</b>.", s ? "warn" : "ok");
        }
      },
      {
        t: "Signals that predict SLO pain",
        say: "Good signals move before users suffer and are tied to capacity at the SLO.",
        v: (box, s, V) => {
          V.flow(box, [{ l: "Engine metrics", s: "queue, KV %, tok/s, p95", c: C.blue }, { l: "Autoscaler", s: "HPA / KEDA / custom", c: C.purple }, { l: "± replicas", s: "warm pool first", c: C.green }]);
          V.cmp(box, [
            { h: "Queue depth", c: C.green, items: ["requests waiting to start", "leads TTFT", "best scale-up trigger"] },
            { h: "KV utilization", c: C.teal, items: ["% of KV blocks used", "> ~90% → preemptions (M4)", "decode-pool signal"] },
            { h: "Tokens/s vs capacity", c: C.blue, items: ["demand ÷ tok/s per replica at SLO", "replicas = demand ÷ capacity", "proactive sizing"] },
            { h: "p95 TTFT / TPOT", c: C.orange, items: ["what users feel", "lags a bit", "guard-rail / alert"] },
            { h: "GPU / CPU util", c: C.red, items: ["~100% healthy or not", "don't scale on it"] }
          ]);
        }
      },
      {
        t: "Cold start: minutes, not seconds",
        say: "A new Llama-3-70B replica must pull an image, fetch 140 GB of weights, load to GPU and capture graphs (topic O4).",
        steps: 2,
        v: (box, s, V) => {
          const base = [["pull image", 40, C.gray], ["download 140 GB @ 1 GB/s", 140, C.red], ["load to GPU", 25, C.orange], ["graphs", 30, C.purple]];
          const fast = [["pre-pulled", 2, C.gray], ["NVMe 6 GB/s", 23, C.green], ["load to GPU", 25, C.orange], ["cached", 10, C.purple]];
          const lanes = ["default"].concat(s ? ["optimized"] : []);
          const items = [];
          [base, fast].slice(0, s + 1).forEach((seq, li) => { let x = 0; seq.forEach(([l, w, c]) => { items.push({ lane: li, x, w, l, c }); x += w; }); });
          const tb = base.reduce((a, b) => a + b[1], 0), tf = fast.reduce((a, b) => a + b[1], 0);
          V.gantt(box, lanes, items, { T: 250, unit: "s", marks: [{ x: tb, l: "ready " + tb + " s", c: C.red }].concat(s ? [{ x: tf, l: tf + " s", c: C.green }] : []) });
          V.callout(box, s === 0 ? "≈ " + V.f(tb / 60, 1) + " minutes before the new replica serves anything. A 5-minute burst is mostly over by then."
            : "Pre-pulled images, node-local NVMe cache, streaming loaders and cached compile artifacts: ~" + tf + " s. Still not instant → keep headroom.", s ? "ok" : "warn");
        }
      },
      {
        t: "Reactive scaling lags the ramp",
        say: "Demand ramps 4 → 10 units in 5 min. The autoscaler reacts fast, but capacity arrives a cold start later.",
        steps: 3,
        v: (box, s, V) => {
          const P = [{ peak: 2.5, ramp: 5, cold: 4, target: 0.8, warm: 0, n: "cold start 4 min, target 80%" },
            { peak: 2.5, ramp: 5, cold: 1, target: 0.8, warm: 0, n: "cold start 1 min, target 80%" },
            { peak: 2.5, ramp: 5, cold: 4, target: 0.6, warm: 2, n: "cold 4 min, target 60%, 2 warm" }][s];
          const r = scaleSim(P);
          plotScale(box, V, r, P.n);
          V.bars(box, [{ l: "SLO violated", v: r.viol, c: C.red, note: "cost " + V.f(r.rmin, 0) + " replica-min" }], { unit: "min", max: 8, digits: 2 });
          V.callout(box, ["Each launch takes 4 min; demand keeps climbing past the running capacity → " + V.f(r.viol, 1) + " min of violations.",
            "Faster cold start (topic O4) shrinks the window to " + V.f(r.viol, 1) + " min.",
            "Lower target utilization (more headroom) + 2 warm replicas cut it to " + V.f(r.viol, 1) + " min, at higher cost (more replica-minutes)."][s], r.viol > 2 ? "warn" : "ok");
        }
      },
      {
        t: "Hysteresis: don't flap",
        say: "Noisy demand around a threshold. Scaling on every crossing adds and removes replicas constantly — each add costs a cold start.",
        steps: 2,
        v: (box, s, V) => {
          const D = t => 2.8 + 0.3 * Math.sin(t * 1.3) + 0.15 * Math.sin(t * 0.37 + 1);
          let n = 4, last = -99, changes = 0;
          const pts = [];
          for (let t = 0; t <= 60; t += 0.5) {
            const d = D(t);
            if (s === 0) { const w = Math.ceil(d / 0.7); if (w !== n) { n = w; changes++; } }
            else if (t - last >= 5) {
              if (d / n > 0.8) { n++; changes++; last = t; } else if (n > 1 && d / (n - 1) < 0.6) { n--; changes++; last = t; }
            }
            pts.push([t, d, n]);
          }
          const sv = V.svg(box, 720, 220), x = t => 50 + 650 * t / 60, y = v => 200 - 170 * v / 6;
          const pl = (arr, c) => { const p = V.s(sv, "polyline", { points: arr.map(a => a[0] + "," + a[1]).join(" ") }); p.style.cssText = "fill:none;stroke:" + c + ";stroke-width:2.5"; };
          pl(pts.map(p => [x(p[0]), y(p[1])]), C.orange);
          const st = []; pts.forEach((p, i) => { if (i) st.push([x(p[0]), y(pts[i - 1][2])]); st.push([x(p[0]), y(p[2])]); });
          pl(st, C.blue);
          const ax = V.s(sv, "path", { d: "M50,30 V200 H700" }); ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
          for (let t = 0; t <= 60; t += 10) V.text(sv, x(t), 212, t + (t ? "" : " min"), { size: 10, opacity: 0.7 });
          V.text(sv, 60, 14, "— demand (units)", { size: 12, color: C.orange, anchor: "start", weight: 600 });
          V.text(sv, 220, 14, "— replicas", { size: 12, color: C.blue, anchor: "start", weight: 600 });
          V.bars(box, [{ l: "scaling actions in 60 min", v: changes, c: s ? C.green : C.red }], { max: 40, digits: 0 });
          V.callout(box, s === 0 ? "Single target (70%): " + changes + " actions in an hour. Each scale-up pays minutes of cold start; each scale-down drops warm KV caches."
            : "Up at > 80%, down only if the remaining replicas would stay < 60%, plus a 5-min cooldown: " + changes + " actions. Scale up fast, scale down slowly.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: ramp, cold start, headroom",
        say: "Shape the traffic ramp and your scaling knobs. The red band is time users miss the SLO.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "peak", l: "Peak demand (× baseline)", min: 1, max: 5, step: 0.25, v: 2.5 },
            { id: "ramp", l: "Ramp duration (min)", min: 1, max: 30, step: 1, v: 5 },
            { id: "cold", l: "Cold start (min)", min: 0.5, max: 10, step: 0.5, v: 4 },
            { id: "tu", l: "Target utilization (%)", min: 40, max: 95, step: 5, v: 80 },
            { id: "warm", l: "Warm pool (replicas ready in 30 s)", min: 0, max: 6, step: 1, v: 0 }
          ], (x, out) => {
            const r = scaleSim({ peak: x.peak, ramp: x.ramp, cold: x.cold, target: x.tu / 100, warm: x.warm });
            plotScale(out, V, r, "");
            const growth = (x.peak - 1) * 4 / x.ramp;
            V.kv(out, [
              ["SLO violation window", "<b>" + V.f(r.viol, 2) + " min</b>"],
              ["Peak replicas", r.maxR],
              ["Replica-minutes (cost)", V.f(r.rmin, 0)],
              ["Headroom vs demand growth during one cold start", V.f(100 / x.tu - 100, 0) + "% headroom vs +" + V.f(100 * Math.min(growth * x.cold, (x.peak - 1) * 4) / 4, 0) + "% growth"]
            ]);
            V.bars(out, [{ l: "violation", v: r.viol, c: C.red }, { l: "cold start", v: x.cold, c: C.orange }], { unit: "min", digits: 1 });
            V.callout(out, r.viol > 0 ? "Demand outgrew the headroom before new replicas were ready. Lower target utilization, add warm replicas, or cut cold start (O4)." : "No violations: headroom + warm pool cover growth during the cold start. Check the cost.", r.viol > 0 ? "warn" : "ok");
          });
        }
      },
      {
        t: "What engineers do: separate pools, warm pools",
        say: "Prefill and decode load grow differently, so they scale on different signals. A warm pool hides cold start.",
        v: (box, s, V) => {
          V.flow(box, [{ l: "Arrivals λ", s: "req/s × prompt tokens", c: C.purple }, { l: "Prefill pool", s: "scale on queue / TTFT", c: C.purple }, { l: "Decode pool", s: "scale on KV % / sessions", c: C.green }]);
          V.cmp(box, [
            { h: "Prefill pool", c: C.purple, items: ["demand ∝ λ × prompt length", "signal: queue depth, p95 TTFT", "fast to drain"] },
            { h: "Decode pool", c: C.green, items: ["demand ∝ active sessions (Little)", "signal: KV utilization, TPOT", "drain slowly: sessions are long"] },
            { h: "Warm pool", c: C.orange, items: ["N replicas loaded, not serving", "join in seconds", "refill in background"] }
          ]);
          V.bars(box, [{ l: "replicas needed = 120K tok/s ÷ 9K tok/s", v: Math.ceil(120000 / 9000), c: C.blue }], { max: 20, digits: 0, unit: "replicas" });
        }
      }
    ],
    quiz: [
      { q: "Why is GPU utilization a poor autoscaling signal for LLM serving?", opts: ["It's not exported by drivers", "It's near 100% both when meeting and when missing SLOs", "It's too noisy to read", "It only measures memory"], a: 1,
        why: "Continuous batching keeps GPUs busy either way; queue depth, KV pressure and latency percentiles show when users suffer." },
      { q: "Demand is 120,000 output tokens/s; one replica sustains 9,000 tok/s at SLO. Replicas needed (round up)?", num: 14, tol: 0.001, unit: "replicas",
        why: "120,000 ÷ 9,000 = 13.3 → 14 replicas." },
      { q: "At 80% target utilization, by what % can demand grow before running replicas saturate?", num: 25, tol: 0.02, unit: "%",
        why: "Capacity = demand ÷ 0.8 = 1.25 × demand → 25% growth absorbed while new replicas cold-start." },
      { q: "What does scale-up/scale-down hysteresis (different thresholds + cooldown) prevent?", opts: ["Cold starts entirely", "Flapping: repeatedly adding and removing replicas around one threshold", "KV cache misses", "GPU failures"], a: 1,
        why: "Each scale-up costs a cold start and each scale-down discards warm caches; hysteresis keeps replica count stable under noise." }
    ],
    build: {
      task: "Simulate an autoscaler on a traffic ramp and measure the SLO violation window.",
      steps: [
        "Demand (replica units): 4 → peak over a ramp, hold, ramp down.",
        "Every 30 s: desired = ceil(demand ÷ target); launch missing replicas, ready after cold start.",
        "Scale down one replica at a time after a 5-min cooldown.",
        "Print violation minutes and replica-minutes for several cold-start / target settings."
      ],
      code: `import math

def simulate(peak=2.5, ramp=5, cold=4.0, target=0.8, base=4, dt=0.25, T=60):
    pk = base * peak
    def demand(t):
        if t < 10: return base
        if t < 10 + ramp: return base + (pk - base) * (t - 10) / ramp
        if t < 40: return pk
        if t < 40 + ramp: return pk - (pk - base) * (t - 40) / ramp
        return base
    ready, pending, last, viol, cost = math.ceil(base / target), [], -99.0, 0.0, 0.0
    for i in range(int(T / dt)):
        t = i * dt
        ready += sum(1 for p in pending if p <= t + 1e-9)
        pending = [p for p in pending if p > t + 1e-9]
        d = demand(t)
        if i % 2 == 0:                                   # evaluate every 30 s
            want = max(1, math.ceil(d / target - 1e-9))
            if want > ready + len(pending):
                pending += [t + cold] * (want - ready - len(pending)); last = t
            elif want < ready and not pending and t - last >= 5:
                ready -= 1; last = t                     # scale down slowly
        viol += dt if d > ready + 1e-9 else 0
        cost += ready * dt
    return viol, cost

for cold in (4, 1):
    for target in (0.8, 0.6):
        v, c = simulate(cold=cold, target=target)
        print(f"cold {cold} min, target {target:.0%}: SLO violated {v:5.2f} min, replica-min {c:5.0f}")`,
      check: "Violation minutes fall as cold start shrinks or target utilization drops; replica-minutes (cost) rise as target drops."
    },
    misc: [
      "Headroom math: with target utilization u, running capacity is demand ÷ u, so demand can grow by (1/u − 1) before saturating. If demand grows g% per minute and cold start is c minutes, you need 1/u − 1 ≥ g × c (as fractions) — or a warm pool sized for the gap.",
      "Kubernetes HPA scales on custom metrics (via Prometheus adapter or KEDA) such as vllm:num_requests_waiting or KV cache usage. Set scale-up stabilization short and scale-down stabilization long (minutes). Scale-to-zero saves money but guarantees a full cold start on the first request.",
      "Disaggregated setups (topic D4) scale the prefill pool on arrival rate × prompt length / TTFT and the decode pool on active sessions / KV utilization. Scale-down must drain: stop routing new sessions to a replica and wait for its in-flight sessions (or migrate their KV) before removing it.",
      "Capacity per replica at SLO comes from load tests, not spec sheets: measure tokens/s at the point where p95 TTFT/TPOT hit the SLO (topic P6), then replicas = demand tok/s ÷ that number."
    ]
  };
})();
