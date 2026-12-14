// Visual lessons — pillar H (Hardware & Perf): H1 Roofline, H2 Decode ceiling, H3 Batching math, H4 GPU architecture, H5 Memory access.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // peak = dense TFLOP/s (BF16, and FP8/INT8 rate), bw = TB/s, gb = memory per GPU
  const GPUS = {
    h100: { n: "H100 SXM", bf16: 989, fp8: 1979, bw: 3.35, gb: 80 },
    a100: { n: "A100 80GB", bf16: 312, fp8: 624, bw: 2.0, gb: 80 },
    h200: { n: "H200", bf16: 989, fp8: 1979, bw: 4.8, gb: 141 },
    l4: { n: "L4", bf16: 121, fp8: 242, bw: 0.3, gb: 24 },
    r4090: { n: "RTX 4090", bf16: 165, fp8: 330, bw: 1.0, gb: 24 },
    orin: { n: "Orin Nano 8GB (approx.)", bf16: 10, fp8: 20, bw: 0.068, gb: 8 }
  };
  // params, layers, kv heads, head_dim, q heads × head_dim (= d_model)
  const LLM = {
    "1b": { n: "Llama-3.2-1B", P: 1.24e9, L: 16, kv: 8, hd: 64, d: 2048 },
    "8b": { n: "Llama-3-8B", P: 8.03e9, L: 32, kv: 8, hd: 128, d: 4096 },
    "70b": { n: "Llama-3-70B", P: 70.6e9, L: 80, kv: 8, hd: 128, d: 8192 }
  };
  const kvTok = m => 2 * m.L * m.kv * m.hd * 2; // BF16 KV bytes per token

  // Small line chart: log2 x-axis, linear y-axis.
  // o: {xmin, xmax, ymax, xl, yl, series:[{pts:[[x,y]], c, l, dash}], marks:[{x,y,c,l}], vl:[{x,l,c}], hl:[{y,l,c}]}
  function chart(V, box, o) {
    const W = 660, H = o.h || 250, Lm = 64, B = 40, R = 20, T = 20;
    const sv = V.svg(box, W, H);
    let ymax = o.ymax || 0;
    if (!ymax) o.series.forEach(s => s.pts.forEach(p => { ymax = Math.max(ymax, p[1]); }));
    ymax = (ymax || 1) * 1.12;
    const X = v => Lm + (W - Lm - R) * Math.log2(Math.max(v, o.xmin) / o.xmin) / Math.log2(o.xmax / o.xmin);
    const Y = v => H - B - (H - B - T) * Math.min(v, ymax) / ymax;
    const ax = V.s(sv, "path", { d: "M" + Lm + "," + T + " V" + (H - B) + " H" + (W - R) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    for (let v = o.xmin; v <= o.xmax * 1.0001; v *= 2) V.text(sv, X(v), H - B + 14, V.f(v), { size: 10, opacity: 0.7 });
    for (let i = 1; i <= 4; i++) {
      const v = ymax / 1.12 * i / 4;
      const g = V.s(sv, "line", { x1: Lm, x2: W - R, y1: Y(v), y2: Y(v) });
      g.style.cssText = "stroke:currentColor;stroke-opacity:.08";
      V.text(sv, Lm - 6, Y(v), V.f(v), { size: 10, anchor: "end", opacity: 0.7 });
    }
    V.text(sv, (Lm + W) / 2, H - 8, o.xl || "", { size: 11, opacity: 0.8 });
    V.text(sv, 14, (T + H - B) / 2, o.yl || "", { size: 11, opacity: 0.8 }).setAttribute("transform", "rotate(-90 14 " + (T + H - B) / 2 + ")");
    (o.vl || []).forEach(v => {
      const l = V.s(sv, "line", { x1: X(v.x), x2: X(v.x), y1: T, y2: H - B, "stroke-dasharray": "4 3" });
      l.style.cssText = "stroke:" + (v.c || C.gray) + ";stroke-width:1.5";
      V.text(sv, X(v.x) + 4, T + 8, v.l, { size: 11, color: v.c || C.gray, anchor: "start" });
    });
    (o.hl || []).forEach(v => {
      const l = V.s(sv, "line", { x1: Lm, x2: W - R, y1: Y(v.y), y2: Y(v.y), "stroke-dasharray": "4 3" });
      l.style.cssText = "stroke:" + (v.c || C.red) + ";stroke-width:1.5";
      V.text(sv, W - R - 4, Y(v.y) - 8, v.l, { size: 11, color: v.c || C.red, anchor: "end" });
    });
    o.series.forEach(s => {
      if (!s.pts.length) return;
      const pl = V.s(sv, "polyline", { points: s.pts.map(p => X(p[0]) + "," + Y(p[1])).join(" "), "stroke-dasharray": s.dash ? "6 4" : null });
      pl.style.cssText = "fill:none;stroke:" + s.c + ";stroke-width:3";
      const lp = s.pts[s.pts.length - 1];
      if (s.l) V.text(sv, X(lp[0]) - 4, Y(lp[1]) - 12, s.l, { size: 11, color: s.c, anchor: "end", weight: 600 });
    });
    (o.marks || []).forEach(m => {
      const c = V.s(sv, "circle", { cx: X(m.x), cy: Y(m.y), r: 7 });
      c.style.cssText = "fill:" + (m.c || C.blue) + ";stroke:#fff;stroke-width:1.5";
      if (m.l) V.text(sv, X(m.x), Y(m.y) + (m.below ? 18 : -16), m.l, { size: 11, color: m.c || C.blue, weight: 600 });
    });
    return sv;
  }
  const pow2 = (a, b) => { const r = []; for (let v = a; v <= b; v *= 2) r.push(v); return r; };

  // ───────────────────────────── H1 Roofline ─────────────────────────────
  L.H1 = {
    min: 50,
    goals: [
      "Compute arithmetic intensity (FLOPs ÷ bytes) for a matmul in your head",
      "Draw the roofline for any GPU from two numbers: peak and bandwidth",
      "Say whether a kernel is memory- or compute-bound, and its ceiling",
      "Pick the right lever: raise AI, cut bytes, or change hardware"
    ],
    frames: [
      {
        t: "You are waiting on math or on memory",
        say: "Every kernel does two things: move bytes and do FLOPs. Runtime ≈ the slower of the two. Same GPU, two matmuls, opposite bottlenecks.",
        steps: 2,
        v: (box, s, V) => {
          const cases = [
            { n: "Decode GEMV: [1×4096] · [4096×4096] BF16", mem: 10.0, math: 0.034, T: 12, tick: 2,
              why: "Bytes: 33.6 MB → 10 µs at 3.35 TB/s. FLOPs: 33.6 M → 0.03 µs at 989 TFLOP/s. The tensor cores sit idle ~99.7% of the time. <b>Memory-bound.</b>" },
            { n: "Prefill GEMM: [4096×4096] · [4096×4096] BF16", mem: 30.0, math: 139, T: 150, tick: 25,
              why: "FLOPs: 137 G → 139 µs. Bytes: 101 MB → 30 µs. Memory finishes early and waits for math. <b>Compute-bound.</b>" }
          ];
          const k = cases[s];
          V.html(box, "<b>" + k.n + "</b>");
          V.gantt(box, ["HBM bytes", "Tensor-core math"], [
            { lane: 0, x: 0, w: k.mem, l: "move bytes " + V.f(k.mem) + " µs", c: C.orange },
            { lane: 1, x: 0, w: k.math, l: "math " + V.f(k.math) + " µs", c: C.purple }
          ], { T: k.T, tick: k.tick, unit: "µs", marks: [{ x: Math.max(k.mem, k.math), l: "done", c: C.green }] });
          V.callout(box, k.why, s ? "ok" : "warn");
        }
      },
      {
        t: "Arithmetic intensity = FLOPs ÷ bytes",
        say: "AI counts how much math you get per byte fetched. For a matmul C[M×N] = A[M×K]·B[K×N] it has a closed form.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 190);
          V.rbox(sv, 20, 40, 110, 110, "A", { c: C.blue, sub: "M × K", on: s === 2 });
          V.text(sv, 150, 95, "×", { size: 22 });
          V.rbox(sv, 170, 40, 180, 110, "B (weights)", { c: C.purple, sub: "K × N", on: s === 2 });
          V.text(sv, 370, 95, "=", { size: 22 });
          V.rbox(sv, 390, 40, 180, 110, "C", { c: C.green, sub: "M × N", on: s === 2 || s === 1 });
          if (s >= 1) V.text(sv, 480, 22, "each of M·N outputs = K multiply-adds", { size: 11, color: C.green });
          if (s >= 1) V.text(sv, 640, 70, "FLOPs", { size: 12, weight: 600, color: C.green });
          if (s >= 1) V.text(sv, 640, 90, "= 2·M·N·K", { size: 12, color: C.green });
          if (s >= 2) V.text(sv, 640, 120, "bytes = b·(MK", { size: 12, color: C.orange });
          if (s >= 2) V.text(sv, 640, 138, "+ KN + MN)", { size: 12, color: C.orange });
          V.steps(box, [
            "Picture: two inputs are read, one output is written.",
            "<b>FLOPs = 2·M·N·K</b> (a multiply and an add per term).",
            "<b>Bytes = b·(M·K + K·N + M·N)</b>, b = bytes per element (2 for BF16). Assumes each matrix crosses HBM once.",
            "<b>AI = FLOPs ÷ bytes.</b> M = 1 (decode): ≈ 2·K·N ÷ 2·K·N = <b>1</b>. M = N = K = 4096: 2·4096³ ÷ (2·3·4096²) = <b>1365</b>."
          ], s);
        }
      },
      {
        t: "Draw the roof from two numbers",
        say: "Attainable = min(peak, BW × AI). The slanted part is bandwidth; the flat part is peak compute. They meet at the ridge = peak ÷ BW.",
        steps: 3,
        v: (box, s, V) => {
          const pts = [[], [{ ai: 20, l: "AI = 20", c: C.red }], [{ ai: 20, l: "AI = 20", c: C.red }, { ai: 1000, l: "AI = 1000", c: C.green }]][s];
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 8192, pts });
          V.callout(box, [
            "H100 SXM: peak 989 TFLOP/s (BF16 dense), 3.35 TB/s. <b>Ridge = 989 ÷ 3.35 ≈ 295 FLOP/byte.</b>",
            "Kernel with AI = 20: left of the ridge → memory-bound. Ceiling = 3.35 × 20 = <b>67 TFLOP/s</b> — only 7% of peak, no matter how clever the math.",
            "Kernel with AI = 1000: right of the ridge → compute-bound at 989 TFLOP/s. Now faster math (tensor cores, FP8) is what helps."
          ][s], s === 1 ? "warn" : "key");
        }
      },
      {
        t: "Where real LLM operations land",
        say: "Place the inference ops on the H100 roof. Prefill matmuls sit right of the ridge; decode and element-wise ops sit far left.",
        steps: 4,
        v: (box, s, V) => {
          const all = [
            { ai: 1024, l: "prefill GEMM (2048 tok)", c: C.purple },
            { ai: 1, l: "decode GEMV (B=1)", c: C.red },
            { ai: 1.5, l: "softmax / RMSNorm", c: C.orange, below: true },
            { ai: 64, l: "decode, batch 64", c: C.teal }
          ];
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 8192, pts: all.slice(0, s + 1) });
          V.callout(box, [
            "Prefill, 2048 tokens × [4096×4096] weights: AI = 2·2048·4096² ÷ 2·(2048·4096·2 + 4096²) ≈ <b>1024</b> → compute-bound. TTFT is a FLOPs problem.",
            "Decode at batch 1: every weight byte is used for one multiply-add → AI ≈ <b>1</b> → 3.35 TFLOP/s ceiling. TPOT is a bandwidth problem (topic H2).",
            "Softmax, norms, activations: a few FLOPs per element, read + write each element → AI ≈ 1–2. Always memory-bound. Fix: fuse them into neighbours.",
            "Batch 64 decode: one weight read serves 64 tokens → AI ≈ 64 → ~214 TFLOP/s. Still left of the ridge. Batching is topic H3."
          ][s]);
        }
      },
      {
        t: "Three levers that move a kernel",
        say: "Only three things change the answer: raise AI (batch, fuse, tile), cut bytes (quantize), or change hardware. Watch the decode point move.",
        steps: 4,
        v: (box, s, V) => {
          const pts = [
            { ai: 1, l: "BF16 B=1", c: C.gray, below: true },
            { ai: 2, l: "FP8 weights", c: C.orange },
            { ai: 4, l: "INT4 weights", c: C.green, below: true },
            { ai: 64, l: "+ batch 64", c: C.teal }
          ];
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 8192, pts: pts.slice(0, s + 1) });
          V.flow(box, [
            { l: "Start", s: "AI 1 → 3.35 TF", c: C.gray },
            { l: "Cut bytes", s: "FP8: AI 2 → 6.7 TF", c: C.orange },
            { l: "Cut more", s: "INT4: AI 4 → 13.4 TF", c: C.green },
            { l: "Raise AI", s: "batch: AI 64 → 214 TF", c: C.teal }
          ], s);
        }
      },
      {
        t: "Lab: put any matmul on any GPU",
        say: "Choose a GPU, dtype and matrix sizes. M = tokens in the batch, K×N = the weight. Watch the dot cross the ridge as M grows.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "g", l: "GPU", v: "h100", opts: [["h100", "H100 SXM"], ["a100", "A100 80GB"], ["l4", "L4"], ["orin", "Jetson Orin Nano (approx.)"]] },
            { id: "dt", l: "dtype", v: 2, opts: [[2, "BF16 (2 bytes)"], [1, "FP8 / INT8 (1 byte)"]] },
            { id: "m", l: "M = 2^x (tokens)", min: 0, max: 14, step: 1, v: 0 },
            { id: "n", l: "N = 2^x", min: 8, max: 14, step: 1, v: 12 },
            { id: "k", l: "K = 2^x", min: 8, max: 14, step: 1, v: 12 }
          ], (x, out) => {
            const g = GPUS[x.g], b = Number(x.dt);
            const peak = b === 1 ? g.fp8 : g.bf16;
            const M = Math.pow(2, x.m), N = Math.pow(2, x.n), K = Math.pow(2, x.k);
            const F = 2 * M * N * K, By = b * (M * K + K * N + M * N), ai = F / By;
            const ridge = peak / g.bw, att = Math.min(peak, g.bw * ai);
            const tMem = By / (g.bw * 1e12) * 1e6, tMath = F / (peak * 1e12) * 1e6;
            V.kv(out, [
              ["Shape", "[" + V.f(M) + "×" + V.f(K) + "] · [" + V.f(K) + "×" + V.f(N) + "]" + (M === 1 ? " — a decode GEMV" : "")],
              ["FLOPs · bytes", V.f(F / 1e9, 3) + " GFLOP · " + V.f(By / 1e6, 2) + " MB"],
              ["Arithmetic intensity", "<b>" + V.f(ai, 1) + " FLOP/B</b> (ridge " + V.f(ridge, 0) + ")"],
              ["Bound by", ai < ridge ? "<b style='color:#f2994a'>memory</b>" : "<b style='color:#bb6bd9'>compute</b>"],
              ["Attainable", V.f(att, 1) + " TFLOP/s (" + V.f(100 * att / peak, 1) + "% of peak)"],
              ["Time ≈ max(mem, math)", V.f(Math.max(tMem, tMath), 2) + " µs (mem " + V.f(tMem, 2) + " · math " + V.f(tMath, 2) + ")"]
            ]);
            V.roof(out, { peak, bw: g.bw, xmin: 0.25, xmax: 16384, pts: [{ ai: Math.min(16384, Math.max(0.25, ai)), l: "your op", c: ai < ridge ? C.orange : C.purple }] });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Profilers report % of the roof, not raw FLOPs. A memory-bound kernel at 85% of bandwidth is already good — stop tuning its math.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "decode GEMV · memory", v: 86, c: C.orange, note: "good" },
            { l: "decode GEMV · compute", v: 1, c: C.purple, note: "expected — ignore" },
            { l: "prefill GEMM · compute", v: 72, c: C.purple, note: "good" },
            { l: "naive softmax · memory", v: 30, c: C.red, note: "fix: fuse / vectorize" }
          ], { unit: "% of roof", max: 100, digits: 0 });
          V.cmp(box, [
            { h: "Mistake", c: C.red, items: ["Tuning math in a memory-bound kernel", "Comparing GPUs by TFLOP/s for batch-1 decode", "Forgetting that FP8 also doubles peak (ridge moves)"] },
            { h: "Habit", c: C.green, items: ["Compute AI first, on paper", "Check Nsight Compute 'Speed of Light' memory % vs compute %", "Plot every kernel as a dot on the roof"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "A kernel has AI = 20 FLOP/B on an H100 (989 TFLOP/s, 3.35 TB/s). What is its attainable ceiling in TFLOP/s?", num: 67, tol: 0.03, unit: "TFLOP/s",
        why: "20 < ridge 295 → memory-bound. Ceiling = 3.35 TB/s × 20 = 67 TFLOP/s." },
      { q: "Ridge point of an A100 80GB (312 TFLOP/s BF16, 2.0 TB/s)?", num: 156, tol: 0.05, unit: "FLOP/B",
        why: "Ridge = peak ÷ BW = 312 ÷ 2.0 = 156 FLOP/B. Kernels below it are memory-bound on A100." },
      { q: "Decode GEMV [1×4096]·[4096×4096] in BF16 has AI of about…", opts: ["1", "64", "295", "1365"], a: 0,
        why: "2·K·N FLOPs over ≈2·K·N bytes of weights → ≈ 1 FLOP/B. Each weight is used once." },
      { q: "Your fused-softmax kernel reaches 30% of HBM bandwidth and ~0% of tensor-core peak. Best next step?", opts: ["Use tensor cores", "Raise clocks", "Fix memory access (coalescing, vector loads, fewer passes)", "Switch to FP64"], a: 2,
        why: "It is memory-bound (AI ≈ 1–2). Only moving bytes faster or moving fewer bytes helps (topic H5)." }
    ],
    build: {
      task: "Write roofline.py: place LLM ops on H100/A100/L4 roofs, then measure your own CPU's roofline.",
      steps: [
        "Function gemm(M, N, K, b) → FLOPs, bytes, AI.",
        "For each op and GPU print AI, attainable TFLOP/s, bound and time = max(bytes/BW, FLOPs/peak).",
        "Measure your CPU: GFLOP/s of a 2048² float32 matmul and GB/s of a large copy → its ridge.",
        "Check: decode GEMV AI ≈ 1, prefill 2048 tokens AI ≈ 1024."
      ],
      code: `import time, numpy as np
GPUS = {"H100": (989, 3.35), "A100": (312, 2.0), "L4": (121, 0.3)}   # TFLOP/s, TB/s

def gemm(M, N, K, b=2):
    flops = 2 * M * N * K
    nbytes = b * (M * K + K * N + M * N)
    return flops, nbytes, flops / nbytes

def place(name, flops, nbytes, ai):
    for g, (peak, bw) in GPUS.items():
        att = min(peak, bw * ai)
        bound = "memory" if bw * ai < peak else "compute"
        t_us = max(flops / (peak * 1e12), nbytes / (bw * 1e12)) * 1e6
        print(f"{name:18} {g:5} AI={ai:7.1f} {att:7.1f} TFLOP/s {bound:8} {t_us:9.2f} us")

ops = {"decode GEMV B=1": (1, 4096, 4096), "decode B=64": (64, 4096, 4096),
       "prefill 2048 tok": (2048, 4096, 4096)}
for name, (M, N, K) in ops.items():
    place(name, *gemm(M, N, K))
n = 4096 * 4096
place("softmax BF16", 5 * n, 4 * n, 5 / 4)     # ~5 FLOP/elem, read+write 2 B each

A = np.random.rand(2048, 2048).astype(np.float32)
A @ A                                           # warm-up
t = time.perf_counter(); A @ A; t = time.perf_counter() - t
peak = 2 * 2048 ** 3 / t
src = np.ones(50_000_000, np.float32); dst = np.empty_like(src)
np.copyto(dst, src)
t = time.perf_counter(); np.copyto(dst, src); t = time.perf_counter() - t
bw = 2 * src.nbytes / t                        # read + write
print(f"your CPU: {peak/1e9:.0f} GFLOP/s, {bw/1e9:.1f} GB/s, ridge = {peak/bw:.1f} FLOP/B")`,
      check: "GEMV rows show AI ≈ 1.0 and 'memory'; prefill shows AI ≈ 1024 and 'compute' on every GPU. Your CPU ridge is usually 5–50 FLOP/B."
    },
    misc: [
      "The bytes term assumes each matrix crosses HBM exactly once. Real kernels tile: a tile of A is reused across many columns of B from shared memory. Bad tiling re-reads data and lowers the effective AI — this is why a GEMM can be 'compute-bound on paper' but still slow.",
      "There is not one roof but several: L2 and shared memory have their own (higher) bandwidth slopes, and FP8, BF16, TF32 and FP32 CUDA cores have different flat roofs. Nsight Compute draws a hierarchical roofline. Switching to FP8 doubles the flat roof, so the ridge moves right (≈ 590 on H100).",
      "Attention has its own AI. In prefill, FlashAttention keeps it high by tiling Q·Kᵀ in SRAM. In decode each sequence reads its own KV cache, so attention AI ≈ q_heads ÷ kv_heads (≈ 4 for Llama-3), whatever the batch (topic H3).",
      "Interview nuance: 'Is LLM inference compute- or memory-bound?' The right answer is 'it depends on the phase': prefill is compute-bound, small-batch decode is memory-bound, and batching moves decode toward the ridge. Always name the AI and the ridge."
    ]
  };

  // ───────────────────────────── H2 Decode ceiling ─────────────────────────────
  L.H2 = {
    min: 45,
    goals: [
      "Explain why batch-1 decode must stream every weight for every token",
      "Compute the tok/s ceiling = bandwidth ÷ bytes per step for any model and GPU",
      "Predict the speed-up from FP8 / INT4 and the slow-down from long context",
      "Turn a measured tok/s into bandwidth utilisation (MBU)"
    ],
    frames: [
      {
        t: "Every token reads every weight",
        say: "To produce ONE token, all 32 layers' weights flow from HBM into the SMs. Then the next token needs them all again.",
        v: (box, s, V) => {
          const hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            const layer = n % 32, tok = Math.floor(n / 32);
            const sv = V.svg(hold, 720, 220);
            V.rbox(sv, 10, 20, 300, 180, null, { c: C.blue });
            V.text(sv, 160, 36, "HBM: 16 GB of BF16 weights", { size: 12, weight: 600 });
            for (let i = 0; i < 32; i++) {
              const r = V.s(sv, "rect", { x: 22 + (i % 8) * 36, y: 54 + Math.floor(i / 8) * 34, width: 30, height: 26, rx: 4 });
              r.style.cssText = "fill:" + (i === layer ? C.orange : i < layer ? C.gray : C.blue) + ";fill-opacity:" + (i === layer ? 0.95 : 0.35);
              V.text(sv, 37 + (i % 8) * 36, 67 + Math.floor(i / 8) * 34, "L" + (i + 1), { size: 10 });
            }
            V.arrow(sv, 318, 110, 470, 110, { c: C.orange, label: "3.35 TB/s" });
            const dot = V.s(sv, "circle", { cx: 330 + (n % 8) * 18, cy: 110, r: 6 });
            dot.style.cssText = "fill:" + C.orange;
            V.rbox(sv, 480, 50, 120, 120, "SMs", { c: C.purple, sub: "layer " + (layer + 1) + "/32" });
            V.arrow(sv, 604, 110, 640, 110, { c: C.green });
            V.rbox(sv, 645, 85, 65, 50, "tok " + (tok + 1), { c: C.green, on: layer === 31 });
          };
          draw(0);
          V.tick(box, 110, n => draw(n + 1));
          V.callout(box, "Batch 1: each weight is used for one multiply-add, then evicted. Caches (50 MB L2) are far too small to keep 16 GB. So <b>time per token ≥ weight bytes ÷ bandwidth</b>.");
        }
      },
      {
        t: "The ceiling formula",
        say: "Bytes per step ÷ bandwidth = minimum time per token. Invert it to get the maximum tokens per second.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Weight bytes", s: "8.03 B params × 2 B = 16.06 GB", c: C.blue },
            { l: "÷ bandwidth", s: "÷ 3.35 TB/s (H100)", c: C.orange },
            { l: "= time / token", s: "≥ 4.79 ms", c: C.purple },
            { l: "1 ÷ time", s: "≤ 209 tok/s", c: C.green }
          ], s);
          V.callout(box, "<b>tok/s (batch 1) ≤ memory BW ÷ (weight bytes + KV bytes)</b>. Real engines reach ~60–80% of it → ~125–165 tok/s for 8B BF16 on H100.", s === 3 ? "ok" : "key");
          if (s >= 2) V.gantt(box, ["token 1", "token 2", "token 3"], [0, 1, 2].map(i => ({ lane: i, x: i * 4.79, w: 4.79, l: "stream 16 GB", c: C.blue })), { T: 15, tick: 2.5, unit: "ms" });
        }
      },
      {
        t: "Worked: fewer bytes → more tokens",
        say: "Same Llama-3-8B on H100. Halve the bytes, double the ceiling. This is why weight quantization is the #1 decode-speed lever.",
        steps: 3,
        v: (box, s, V) => {
          const rows = [
            { l: "BF16 · 16.06 GB", v: 3350 / 16.06, c: C.blue },
            { l: "FP8 · 8.03 GB", v: 3350 / 8.03, c: C.orange },
            { l: "INT4 · ~4.5 GB (with scales)", v: 3350 / 4.5, c: C.green }
          ];
          V.bars(box, rows.slice(0, s + 1), { unit: "tok/s ceiling", max: 800, digits: 0 });
          V.mem(box, [{ l: ["BF16", "FP8", "INT4"][s] + " weights", v: [16.06, 8.03, 4.5][s], c: rows[s].c }], 80, { title: "bytes streamed per token vs H100 80 GB" });
          V.callout(box, ["16.06 GB ÷ 3.35 TB/s = 4.79 ms → <b>209 tok/s</b>.", "8.03 GB → 2.40 ms → <b>417 tok/s</b> (2×).",
            "4.5 GB → 1.34 ms → <b>744 tok/s</b> (≈3.6×: scales and BF16 embeddings keep it below 4×)."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Same model, different GPUs",
        say: "Batch-1 decode follows bandwidth, not TFLOP/s. H100 has 3.2× A100's compute but only 1.7× its bandwidth — and that is the decode gap.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "H200 · 4.8 TB/s", v: 4800 / 16.06, c: C.purple },
            { l: "H100 · 3.35 TB/s", v: 3350 / 16.06, c: C.blue },
            { l: "A100 · 2.0 TB/s", v: 2000 / 16.06, c: C.teal },
            { l: "RTX 4090 · 1.0 TB/s", v: 1000 / 16.06, c: C.orange, note: "fits only in 24 GB" },
            { l: "L4 · 0.3 TB/s", v: 300 / 16.06, c: C.yellow },
            { l: "Orin Nano · 68 GB/s", v: 68 / 4.5, c: C.red, note: "INT4 only (8 GB)" }
          ], { unit: "tok/s", digits: 0 });
          V.cmp(box, [
            { h: "H100 vs A100 compute", c: C.gray, items: ["989 ÷ 312 = <b>3.2×</b>"], foot: "doesn't matter at batch 1" },
            { h: "H100 vs A100 bandwidth", c: C.green, items: ["3.35 ÷ 2.0 = <b>1.7×</b>"], foot: "= the decode speed-up" }
          ]);
        }
      },
      {
        t: "Long context: KV reads join the stream",
        say: "Each step also reads the whole KV cache of the sequence. Llama-3-8B: 128 KiB per token. At 128K context that is more than the weights.",
        steps: 3,
        v: (box, s, V) => {
          const ctx = [0, 32768, 131072][s];
          const kv = 131072 * ctx / 1e9;
          V.mem(box, [{ l: "weights", v: 16.06, c: C.blue }, { l: "KV cache", v: kv, c: C.green }], 0, { title: "bytes read per decode step at " + V.f(ctx) + " tokens of context" });
          V.bars(box, [0, 32768, 131072].map((c, i) => ({ l: V.f(c) + " ctx", v: 3350 / (16.06 + 131072 * c / 1e9), c: i === s ? C.orange : C.gray })), { unit: "tok/s ceiling", digits: 0 });
          V.callout(box, ["Short context: weights only → 209 tok/s.", "32K: KV = 128 KiB × 32,768 = 4.29 GB → 20.35 GB/step → <b>165 tok/s</b>.",
            "128K: KV = 17.2 GB > weights → 33.2 GB/step → <b>101 tok/s</b>. KV quantization (FP8 KV) now pays as much as weight quantization."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Lab: decode ceiling calculator",
        say: "Pick model, weight dtype, GPU, number of GPUs (tensor parallel), context and efficiency. The bars show ideal ceiling vs a realistic estimate.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: [["1b", "Llama-3.2-1B"], ["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"]] },
            { id: "dt", l: "Weight dtype", v: 2, opts: [[2, "BF16 (2 B)"], [1, "FP8 (1 B)"], [0.5625, "INT4 + scales (~0.56 B)"]] },
            { id: "g", l: "GPU", v: "h100", opts: [["h100", "H100 SXM 3.35 TB/s"], ["h200", "H200 4.8 TB/s"], ["a100", "A100 2.0 TB/s"], ["r4090", "RTX 4090 1.0 TB/s"], ["l4", "L4 0.3 TB/s"], ["orin", "Orin Nano 68 GB/s"]] },
            { id: "n", l: "GPUs (tensor parallel)", min: 1, max: 8, step: 1, v: 1 },
            { id: "ctx", l: "Context tokens (KV read per step, BF16)", min: 0, max: 131072, step: 1024, v: 0 },
            { id: "e", l: "Efficiency (achieved ÷ peak BW)", min: 40, max: 100, step: 5, v: 70, unit: "%" }
          ], (x, out) => {
            const m = LLM[x.m], g = GPUS[x.g];
            const wGB = m.P * Number(x.dt) / 1e9, kvGB = kvTok(m) * x.ctx / 1e9;
            const bw = g.bw * x.n * 1000; // GB/s
            const ceil = bw / (wGB + kvGB), real = ceil * x.e / 100;
            const fits = wGB + kvGB <= g.gb * x.n * 0.9;
            V.kv(out, [
              ["Bytes per step", V.f(wGB, 2) + " GB weights + " + V.f(kvGB, 2) + " GB KV = <b>" + V.f(wGB + kvGB, 2) + " GB</b>"],
              ["Aggregate bandwidth", V.f(bw / 1000, 2) + " TB/s (" + x.n + " × " + g.n + ")"],
              ["Min time per token", V.f(1000 / ceil, 2) + " ms"],
              ["Ceiling · realistic", "<b>" + V.f(ceil, 0) + " tok/s</b> · " + V.f(real, 0) + " tok/s"]
            ]);
            V.bars(out, [{ l: "ideal ceiling", v: ceil, c: C.blue }, { l: "realistic @ " + x.e + "%", v: real, c: C.green }], { unit: "tok/s", digits: 0 });
            V.mem(out, [{ l: "weights", v: wGB, c: C.blue }, { l: "KV", v: kvGB, c: C.green }], g.gb * x.n * 0.9, { title: "fit check: 90% of " + V.f(g.gb * x.n) + " GB" });
            if (!fits) V.callout(out, "Doesn't fit in memory — add GPUs or quantize. (TP across GPUs also adds all-reduce time per layer, so real scaling is below linear.)", "warn");
          });
        }
      },
      {
        t: "What engineers watch: MBU",
        say: "Model Bandwidth Utilisation = bytes per step × tok/s ÷ peak BW. The gap between ceiling and reality is overhead you can attack.",
        v: (box, s, V) => {
          V.gantt(box, ["HBM stream", "overheads"], [
            { lane: 0, x: 0, w: 4.79, l: "weights 4.79 ms", c: C.blue },
            { lane: 1, x: 4.79, w: 0.6, l: "launch gaps", c: C.red },
            { lane: 1, x: 5.39, w: 0.6, l: "sampling/CPU", c: C.orange },
            { lane: 0, x: 6.67, w: 4.79, l: "next token", c: C.blue, o: 0.4 }
          ], { T: 12, tick: 2, unit: "ms", marks: [{ x: 6.67, l: "6.67 ms → 150 tok/s", c: C.green }] });
          V.kv(box, [["Measured", "150 tok/s (8B BF16, H100, batch 1)"], ["MBU", "16.06 GB × 150 ÷ 3,350 GB/s = <b>72%</b>"],
            ["Attack the gaps", "CUDA Graphs (topic H6), fused kernels, async sampling"], ["Don't", "expect a higher core clock to help — the stream is the limit"]]);
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B in FP8 (8.0 GB of weights) on an A100 (2.0 TB/s), batch 1, short context. Ideal tok/s ceiling?", num: 250, tol: 0.05, unit: "tok/s",
        why: "2,000 GB/s ÷ 8.0 GB = 250 tok/s (ignoring KV at short context)." },
      { q: "You measure 150 tok/s for Llama-3-8B BF16 (16.06 GB) on an H100 (3.35 TB/s) at batch 1. MBU in %?", num: 72, tol: 0.04, unit: "%",
        why: "16.06 × 150 = 2,409 GB/s ÷ 3,350 GB/s ≈ 72%." },
      { q: "Which upgrade speeds up batch-1 decode the most?", opts: ["Higher SM clock", "More tensor cores", "More HBM bandwidth", "Bigger L1"], a: 2,
        why: "Each step streams all weights; time ≈ bytes ÷ bandwidth. Clock and tensor cores are mostly idle." },
      { q: "Llama-3-8B at 128K context: the KV cache read per step (BF16) is…", opts: ["~1 GB, negligible", "~4 GB, a quarter of weights", "~17 GB, more than the weights", "0 — KV is in L2"], a: 2,
        why: "128 KiB × 131,072 = 17.2 GB, more than the 16 GB of weights. Ceiling drops to ~101 tok/s." }
    ],
    build: {
      task: "Write decode_ceiling.py: predict tok/s for models × dtypes × GPUs, then measure a GEMV 'token' on your machine.",
      steps: [
        "ceiling(params, layers, kv_heads, head_dim, weight_bytes, bw, ctx) = bw ÷ (weights + KV bytes).",
        "Print a table for Llama-3-8B and 70B in BF16, FP8 and INT4 on H100, A100, L4, Orin Nano.",
        "Time a 256 MiB float32 GEMV in NumPy: that is one 'decode step' for a 256 MiB model → achieved GB/s.",
        "Use your achieved GB/s to predict 8B BF16 tok/s on your machine."
      ],
      code: `import time, numpy as np
GPU_BW = {"H100": 3.35e12, "A100": 2.0e12, "L4": 0.3e12, "OrinNano": 0.068e12}
MODELS = {"Llama-3-8B": (8.03e9, 32, 8, 128), "Llama-3-70B": (70.6e9, 80, 8, 128)}
DTYPE = {"BF16": 2, "FP8": 1, "INT4": 0.5625}            # INT4 incl. group scales

def ceiling(params, layers, kvh, hd, wbytes, bw, ctx=0):
    kv = 2 * layers * kvh * hd * 2 * ctx                 # BF16 KV read per step
    return bw / (params * wbytes + kv)

for m, cfg in MODELS.items():
    for d, b in DTYPE.items():
        row = "  ".join(f"{g}:{ceiling(*cfg, b, bw):7.1f}" for g, bw in GPU_BW.items())
        print(f"{m:12} {d:5} tok/s <= {row}")
for ctx in (0, 32768, 131072):
    print(f"8B BF16 H100 ctx={ctx:6}: {ceiling(*MODELS['Llama-3-8B'], 2, 3.35e12, ctx):6.1f} tok/s")

W = np.random.rand(8192, 8192).astype(np.float32)        # 256 MiB of 'weights'
x = np.random.rand(8192).astype(np.float32)
W @ x                                                    # warm-up
t = time.perf_counter()
for _ in range(10):
    x = W @ x
    x /= np.linalg.norm(x)
dt = (time.perf_counter() - t) / 10
bw = W.nbytes / dt
print(f"GEMV step {dt*1e3:.1f} ms -> {bw/1e9:.1f} GB/s achieved")
print(f"=> Llama-3-8B BF16 here: <= {bw/16.06e9:.1f} tok/s")`,
      check: "8B BF16 H100 prints ≈ 208.6; FP8 ≈ 417; ctx 32768 ≈ 164.6. Your GEMV GB/s should be close to your RAM bandwidth (tens of GB/s)."
    },
    misc: [
      "Why caches don't save you: H100 L2 is 50 MB; weights are GBs. Each step evicts what the previous one loaded. Only tiny models (or speculative/batched reuse) get cache help.",
      "Tensor parallelism splits weights across GPUs, so each GPU streams 1/n of the bytes: the ceiling scales ~n×. But every layer adds two all-reduces over NVLink, a fixed latency per step, so 8-way TP rarely gives 8× at batch 1 (topic P-pillar on parallelism).",
      "The ceiling is per sequence at batch 1. With batch B the same weight stream serves B tokens, so aggregate tok/s grows ~B× until compute or KV reads take over — that is topic H3. Speculative decoding (several tokens verified per weight read) attacks the same bound from another angle.",
      "INT4 weight-only quantization dequantizes to BF16 inside the kernel. At batch 1 that extra math is free (we are memory-bound); at large batch it costs compute — which is why FP8 (native tensor-core math) is preferred for high-throughput serving."
    ]
  };

  // ───────────────────────────── H3 Batching math ─────────────────────────────
  const H100P = { P: 8.03e9, L: 32, d: 4096, kv: 131072 };
  function stepT(B, ctx, g) {
    g = g || GPUS.h100;
    const bytes = 2 * H100P.P + B * ctx * H100P.kv;
    const flops = 2 * H100P.P * B + 4 * H100P.L * H100P.d * ctx * B;
    const tM = bytes / (g.bw * 1e12), tC = flops / (g.bf16 * 1e12);
    return { t: Math.max(tM, tC), ai: flops / bytes, mem: tM >= tC, bytes, flops };
  }

  L.H3 = {
    min: 50,
    goals: [
      "Show why decode linear-layer AI ≈ batch size",
      "Sketch step time vs batch: flat while memory-bound, rising past the ridge",
      "Compute aggregate and per-user tok/s for Llama-3-8B on H100 at any batch",
      "Explain why attention and KV memory stop you batching forever"
    ],
    frames: [
      {
        t: "One weight read, many users",
        say: "In decode each sequence contributes one token. Stack B tokens into a [B × d] matrix: the weights are read once and used B times.",
        steps: 4,
        v: (box, s, V) => {
          const B = [1, 2, 4, 8][s];
          const sv = V.svg(box, 700, 230);
          V.rbox(sv, 20, 50, 170, 130, "W", { c: C.purple, sub: "4096 × 4096, read once", on: true });
          for (let i = 0; i < 8; i++) {
            const on = i < B, y = 18 + i * 26;
            V.rbox(sv, 470, y, 210, 22, "user " + (i + 1) + " token", { c: C.green, dim: !on, fs: 11, r: 5 });
            if (on) V.arrow(sv, 194, 115, 466, y + 11, { c: C.purple });
          }
          V.text(sv, 330, 220, "FLOPs = 2·B·P  ·  bytes ≈ 2·P  →  AI ≈ " + B, { size: 13, weight: 600, color: C.orange });
          V.callout(box, "Batch " + B + ": same 16 GB streamed per step, " + B + "× the useful work. Step time barely changes → aggregate tokens/s ≈ " + B + "× (" + V.f(209 * B) + " tok/s).", "ok");
        }
      },
      {
        t: "AI ≈ B walks the dot up the roof",
        say: "Each doubling of batch doubles AI and the attainable FLOP/s — until the dot reaches the ridge (≈ 295 on H100).",
        steps: 4,
        v: (box, s, V) => {
          const all = [{ ai: 1, l: "B=1", c: C.red }, { ai: 16, l: "B=16", c: C.orange }, { ai: 128, l: "B=128", c: C.teal }, { ai: 1024, l: "B=1024", c: C.purple }];
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 4096, pts: all.slice(0, s + 1) });
          V.kv(box, [["Linear-layer AI", "(2·B·P FLOPs) ÷ (2·P bytes) = <b>B</b> (BF16 weights)"],
            ["Memory-bound until", "B ≈ ridge = 989 ÷ 3.35 ≈ <b>295</b>"], ["Now", ["B=1: 3.35 TFLOP/s", "B=16: 54 TFLOP/s", "B=128: 429 TFLOP/s", "B=1024: capped at 989 TFLOP/s"][s]]]);
        }
      },
      {
        t: "Step time vs batch: flat, then rising",
        say: "Llama-3-8B on H100. Step time stays at ~4.8 ms (weight stream) until compute takes over near B ≈ 295. Add real context and KV reads bend it earlier.",
        steps: 2,
        v: (box, s, V) => {
          const Bs = pow2(1, 1024);
          const ser = [{ pts: Bs.map(b => [b, stepT(b, 0).t * 1e3]), c: C.blue, l: "weights only" }];
          if (s >= 1) {
            const maxB = Math.floor((80 * 0.9 - 16.06) * 1e9 / (2048 * 131072));
            ser.push({ pts: Bs.filter(b => b <= maxB).map(b => [b, stepT(b, 2048).t * 1e3]), c: C.green, l: "2K context" });
          }
          chart(V, box, { xmin: 1, xmax: 1024, ymax: s ? 0 : 18, series: ser, xl: "batch size B (log scale)", yl: "step time (ms)",
            vl: [{ x: 295, l: "ridge B≈295", c: C.gray }].concat(s ? [{ x: 208, l: "KV full", c: C.red }] : []) });
          V.callout(box, s === 0
            ? "Flat region: free throughput. B=1 → 4.79 ms, B=256 → 4.79 ms, B=1024 → 16.6 ms (compute: 2·8.03 G·1024 ÷ 989 T)."
            : "With 2,048 tokens per sequence, each adds 268 MB of KV reads per step — step time grows linearly with B long before the ridge, and memory runs out at B ≈ 208.", s ? "warn" : "key");
        }
      },
      {
        t: "Throughput vs per-user speed",
        say: "Aggregate tok/s = B ÷ step time. Per-user tok/s = 1 ÷ step time. Batching raises the first for free — until per-user speed starts to drop.",
        steps: 2,
        v: (box, s, V) => {
          const Bs = [1, 8, 32, 128, 512];
          const rows = Bs.map(b => ({ b, r: stepT(b, 0) }));
          V.html(box, "<b>Aggregate tok/s</b> (what the GPU earns)");
          V.bars(box, rows.map(x => ({ l: "B = " + x.b, v: x.b / x.r.t, c: x.r.mem ? C.blue : C.purple })), { digits: 0 });
          if (s >= 1) {
            V.html(box, "<b>Per-user tok/s</b> (what each user feels)");
            V.bars(box, rows.map(x => ({ l: "B = " + x.b, v: 1 / x.r.t, c: x.r.mem ? C.green : C.red, note: x.r.mem ? "" : "compute-bound" })), { digits: 0, max: 220 });
          }
          V.callout(box, s ? "B 1 → 128: users still get 209 tok/s each, GPU earns 128×. B=512: 61,600 tok/s total, but each user drops to 120 tok/s." : "Blue = memory-bound (step time flat). Purple = compute-bound. Weights only, short context.");
        }
      },
      {
        t: "Attention does not batch",
        say: "Weights are shared; KV caches are not. Every sequence brings its own KV bytes, so attention AI stays ≈ q_heads ÷ kv_heads no matter what B is.",
        steps: 2,
        v: (box, s, V) => {
          const rw = V.row(box);
          const a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>Linear layers</b>: one W, B users");
          V.grid(a, 6, 7, (r, c) => c === 0 ? { c: C.purple, t: r === 0 ? "W" : "" } : c === 1 ? null : { c: "rgba(39,174,96,.55)" },
            { cell: 22, rowLabels: ["u1", "u2", "u3", "u4", "u5", "u6"], caption: "W read once → AI ≈ B" });
          V.html(b, "<b>Attention</b>: each user reads its OWN KV");
          V.grid(b, 6, 7, (r, c) => c < 2 + r ? { c: C.orange, o: 0.4 + 0.1 * (c % 3) } : null,
            { cell: 22, rowLabels: ["u1", "u2", "u3", "u4", "u5", "u6"], caption: "KV bytes grow with B → AI ≈ 4 (GQA 32:8)" });
          if (s >= 1) V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 4096, pts: [{ ai: 64, l: "linear, B=64", c: C.purple }, { ai: 4, l: "attention, any B", c: C.orange }] });
        }
      },
      {
        t: "Lab: batch → step time and tok/s",
        say: "Llama-3-8B BF16 on one 80 GB GPU. Move batch and context. Watch the knee, the KV memory wall and per-user speed.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "b", l: "Batch size B", min: 1, max: 1024, step: 1, v: 32 },
            { id: "ctx", l: "Context tokens per sequence", min: 128, max: 32768, step: 128, v: 1024 },
            { id: "g", l: "GPU", v: "h100", opts: [["h100", "H100 SXM"], ["a100", "A100 80GB"]] }
          ], (x, out) => {
            const g = GPUS[x.g], r = stepT(x.b, x.ctx, g);
            const free = (g.gb * 0.9 - 16.06) * 1e9, maxB = Math.floor(free / (x.ctx * 131072));
            const kvGB = x.b * x.ctx * 131072 / 1e9;
            V.kv(out, [
              ["Bytes · FLOPs per step", V.f(r.bytes / 1e9, 1) + " GB · " + V.f(r.flops / 1e12, 1) + " TFLOP"],
              ["AI · regime", V.f(r.ai, 1) + " FLOP/B · <b>" + (r.mem ? "memory-bound" : "compute-bound") + "</b> (ridge " + V.f(g.bf16 / g.bw, 0) + ")"],
              ["Step time (= TPOT)", "<b>" + V.f(r.t * 1e3, 2) + " ms</b>"],
              ["Aggregate · per user", "<b>" + V.f(x.b / r.t, 0) + " tok/s</b> · " + V.f(1 / r.t, 0) + " tok/s"],
              ["KV memory", V.f(kvGB, 1) + " GB of " + V.f(free / 1e9, 1) + " GB free → max B = " + V.f(maxB)]
            ]);
            const Bs = pow2(1, 1024);
            chart(V, out, { xmin: 1, xmax: 1024, series: [{ pts: Bs.map(b => [b, b / stepT(b, x.ctx, g).t]), c: C.blue, l: "aggregate tok/s" }],
              marks: [{ x: x.b, y: x.b / r.t, l: "you", c: x.b > maxB ? C.red : C.green }],
              vl: maxB <= 1024 ? [{ x: Math.max(1, maxB), l: "KV full", c: C.red }] : [], xl: "batch size B (log)", yl: "aggregate tok/s", h: 230 });
            if (x.b > maxB) V.callout(out, "This batch does not fit: KV needs " + V.f(kvGB, 1) + " GB. The scheduler would queue or preempt (topic M4).", "warn");
          });
        }
      },
      {
        t: "Why not batch forever?",
        say: "At 4K context, each extra user adds 537 MB of KV reads per step. Per-user speed falls and the latency SLO breaks before memory runs out.",
        v: (box, s, V) => {
          const Bs = [1, 16, 32, 64, 96];
          V.bars(box, Bs.map(b => { const u = 1 / stepT(b, 4096).t; return { l: "B = " + b, v: u, c: u < 50 ? C.red : C.green, note: u < 50 ? "misses 50 tok/s SLO" : "" }; }), { unit: "tok/s per user", digits: 0 });
          V.cmp(box, [
            { h: "KV memory", c: C.orange, items: ["4K ctx: 512 MiB per user", "56 GB free → max ~104 users"] },
            { h: "Latency SLO", c: C.red, items: ["TPOT = step time", "20 ms TPOT = 50 tok/s per user"] },
            { h: "Attention", c: C.purple, items: ["KV reads grow with B", "AI stays ≈ 4"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Decode with batch 48, BF16 weights, short context. Arithmetic intensity of the linear layers (FLOP/B)?", num: 48, tol: 0.05, unit: "FLOP/B",
        why: "2·B·P FLOPs ÷ 2·P bytes = B = 48." },
      { q: "At about what batch size do Llama-3-8B linear layers become compute-bound on H100 (989 TFLOP/s, 3.35 TB/s)?", num: 295, tol: 0.06, unit: "sequences",
        why: "AI ≈ B must reach the ridge 989 ÷ 3.35 ≈ 295." },
      { q: "8B on H100, short context: going from B = 16 to B = 32 mostly…", opts: ["Halves per-user speed", "Doubles aggregate tok/s, per-user speed unchanged", "Doubles step time", "Has no effect"], a: 1,
        why: "Still memory-bound: step time ≈ 4.8 ms either way, so total tokens per step doubles." },
      { q: "Why doesn't batching raise attention's arithmetic intensity in decode?", opts: ["Attention has no FLOPs", "Each sequence reads its own KV cache, so bytes grow with B", "Softmax is compute-bound", "Weights are not used in attention"], a: 1,
        why: "Linear weights are shared across the batch; KV caches are per sequence. AI stays ≈ q_heads ÷ kv_heads." }
    ],
    build: {
      task: "Write batch_curve.py: model the step-time vs batch curve for 8B on H100, then reproduce the 'flat then rising' shape with NumPy.",
      steps: [
        "step(B, ctx) = max(bytes ÷ BW, FLOPs ÷ peak) with bytes = 2P + B·ctx·128 KiB.",
        "Print B, step ms, aggregate tok/s, per-user tok/s, AI for B = 1…1024.",
        "Time W @ X with W 4096×4096 float32 and X 4096×B: one weight read shared by B columns.",
        "Find the knee where time starts to grow with B."
      ],
      code: `import time, numpy as np
P, L, D, KV_TOK = 8.03e9, 32, 4096, 131072       # Llama-3-8B, BF16
PEAK, BW = 989e12, 3.35e12                         # H100 SXM

def step(B, ctx):
    nbytes = 2 * P + B * ctx * KV_TOK
    flops = 2 * P * B + 4 * L * D * ctx * B
    return max(nbytes / BW, flops / PEAK), flops / nbytes

print("   B   step ms  agg tok/s  user tok/s     AI")
for B in [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]:
    t, ai = step(B, ctx=128)
    print(f"{B:4} {t*1e3:9.2f} {B/t:10.0f} {1/t:11.1f} {ai:6.0f}")
t, _ = step(64, 4096)
print(f"B=64 at 4K ctx: {t*1e3:.2f} ms/step -> {1/t:.0f} tok/s per user")

W = np.random.rand(4096, 4096).astype(np.float32)   # the shared 'weights'
for B in [1, 4, 16, 64, 256, 1024]:
    X = np.random.rand(4096, B).astype(np.float32)
    W @ X                                           # warm-up
    t = time.perf_counter()
    for _ in range(5):
        W @ X
    dt = (time.perf_counter() - t) / 5
    print(f"B={B:5}: {dt*1e3:8.2f} ms   {B/dt:12.0f} columns/s")`,
      check: "Model table (128-token context): step ≈ 4.8 ms for small B, creeping up as KV reads grow, compute-bound from B = 512 where aggregate tok/s plateaus ≈ 61K. NumPy: time is nearly flat for small B, then grows ~linearly once your CPU is compute-bound."
    },
    misc: [
      "The 'AI ≈ B' rule ignores activation bytes (B·d in and out), which are tiny next to P weights until B is in the thousands. With FP8 weights AI ≈ 2B, but FP8 also doubles the flat roof, so the knee batch stays ≈ 295.",
      "Continuous batching (topic S-pillar) is what makes large B real: sequences join and leave the batch every step, so the GPU never waits for the slowest request. Static batching wastes slots on finished sequences.",
      "Prefill tokens also count toward 'B' for linear layers: chunked prefill mixes a few hundred prompt tokens into decode steps to fill the compute that memory-bound decode leaves idle. That is why chunk sizes of 256–2048 are typical.",
      "Interview nuance: the right batch is set by the SLO, not the knee. Pick the largest B whose TPOT still meets the target (e.g. 20–50 ms), within KV memory. Little's law then gives how many concurrent users that supports."
    ]
  };

  // ───────────────────────────── H4 GPU architecture ─────────────────────────────
  L.H4 = {
    min: 55,
    goals: [
      "Draw an H100: 132 SMs, L2, HBM, and what sits inside one SM",
      "Recite the memory ladder with sizes, bandwidths and latencies",
      "Map grid → blocks → warps → threads and spot wave-quantization tails",
      "Estimate occupancy from threads, registers and shared memory per block"
    ],
    frames: [
      {
        t: "The chip: 132 SMs around a shared L2",
        say: "An H100 SXM is 132 streaming multiprocessors (SMs) sharing a 50 MB L2 cache, fed by 80 GB of HBM3 stacked beside the die.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 330);
          for (let i = 0; i < 5; i++) {
            const left = i < 3;
            V.rbox(sv, left ? 8 : 640, 30 + (left ? i : i - 3) * 95, 72, 80, "HBM3", { c: C.blue, sub: "16 GB", on: s === 2, dim: s === 1 });
          }
          for (let i = 0; i < 132; i++) {
            const half = i < 66 ? 0 : 1, j = i % 66, r = Math.floor(j / 11), c = j % 11;
            const y = half ? 186 + r * 22 : 14 + r * 22;
            const rc = V.s(sv, "rect", { x: 100 + c * 48, y, width: 42, height: 18, rx: 3 });
            const hit = s === 1 && i === 0;
            rc.style.cssText = "fill:" + (hit ? C.orange : C.purple) + ";fill-opacity:" + (hit ? 0.9 : s === 2 ? 0.15 : 0.45);
            if (hit) V.text(sv, 121, y + 9, "SM", { size: 10, weight: 600 });
          }
          V.rbox(sv, 100, 150, 522, 28, "L2 cache — 50 MB, shared by all SMs", { c: C.teal, on: s === 2, dim: s === 1, fs: 12 });
          V.callout(box, ["132 SMs (purple). Each SM is an independent processor; a kernel's blocks are spread across them.",
            "Zoom on one SM: it runs up to 64 warps (2,048 threads) at once — next frame shows its insides.",
            "All SMs share the L2. Every HBM byte passes through L2. HBM: 5 active stacks × 16 GB = 80 GB at 3.35 TB/s."][s]);
        }
      },
      {
        t: "Inside one SM",
        say: "Four sub-partitions, each with a warp scheduler, 32 FP32 lanes, a register file and one tensor core. They share 256 KB of L1/shared memory.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 290);
          for (let p = 0; p < 4; p++) {
            const x = 12 + p * 176;
            V.rbox(sv, x, 10, 166, 200, null, { c: C.gray });
            V.rbox(sv, x + 8, 18, 150, 26, "warp scheduler", { c: C.yellow, fs: 11, on: s === 0 });
            V.rbox(sv, x + 8, 52, 150, 30, "registers 64 KB", { c: C.blue, fs: 11, dim: s < 1, on: s === 1 });
            for (let k = 0; k < 32; k++) {
              const r = V.s(sv, "rect", { x: x + 10 + (k % 16) * 9.2, y: 92 + Math.floor(k / 16) * 12, width: 7.5, height: 10, rx: 1 });
              r.style.cssText = "fill:" + C.green + ";fill-opacity:" + (s >= 1 ? 0.7 : 0.15);
            }
            V.text(sv, x + 83, 126, "32 FP32 lanes", { size: 10, opacity: s >= 1 ? 1 : 0.3 });
            V.rbox(sv, x + 8, 140, 150, 60, "tensor core", { c: C.purple, sub: "matrix MMA", dim: s < 1, on: s === 1 });
          }
          V.rbox(sv, 12, 222, 696, 56, "L1 / shared memory — 256 KB per SM (up to 228 KB as shared)", { c: C.teal, on: s === 2, dim: s < 2, sub: "programmer-managed scratchpad · 32 banks" });
          V.callout(box, ["Each scheduler picks a ready warp every cycle and issues one instruction for all 32 of its threads.",
            "Per SM: 65,536 32-bit registers (256 KB) and 4 tensor cores. Tensor cores deliver ~94% of the H100's BF16 FLOPs.",
            "Shared memory is where tiles of A and B are staged for reuse (topic K1). Same SRAM as L1; you choose the split."][s]);
        }
      },
      {
        t: "The memory ladder",
        say: "Each step down is bigger, slower and further away. Fast kernels keep data as high on the ladder as possible.",
        steps: 6,
        v: (box, s, V) => {
          const rungs = [
            ["Registers", "256 KB / SM (33 MB total)", "~1 cycle", 200000, C.green],
            ["Shared / L1", "256 KB / SM", "~30 cycles · ~33 TB/s total", 33000, C.teal],
            ["L2", "50 MB", "~200+ cycles · ~5–7 TB/s", 6000, C.sky],
            ["HBM3", "80 GB", "~600 cycles · 3.35 TB/s", 3350, C.blue],
            ["NVLink 4", "other GPUs", "900 GB/s", 900, C.purple],
            ["PCIe 5 ×16", "host RAM", "~64 GB/s", 64, C.orange]
          ];
          const sv = V.svg(box, 720, 300);
          rungs.forEach((r, i) => {
            const w = 60 + 80 * Math.log10(r[3] / 10), x = 360 - w / 2, y = 12 + i * 47;
            V.rbox(sv, x, y, w, 38, r[0], { c: r[4], on: i === s, dim: i > s, sub: r[1] });
            if (i <= s) V.text(sv, 360 + w / 2 + 10, y + 19, r[2], { size: 11, anchor: "start", color: r[4] });
          });
          V.text(sv, 60, 150, "width ∝ log(bandwidth)", { size: 11, opacity: 0.6 });
        }
      },
      {
        t: "Grid → blocks → warps → threads",
        say: "You launch a grid of blocks. Each block lands on one SM. Each block is cut into warps of 32 threads that execute in lockstep.",
        steps: 4,
        v: (box, s, V) => {
          if (s <= 1) {
            V.grid(box, 16, 16, (r, c) => {
              const i = r * 16 + c;
              return { c: s === 0 ? C.blue : i < 132 ? C.green : C.orange, o: 0.8 };
            }, { cell: 16, gap: 2, caption: s === 0 ? "2048×2048 output, 128×128 tiles → 16 × 16 = 256 blocks" : "1 block per SM: wave 1 = 132 blocks (green), wave 2 = 124 (orange) → 2 waves, second 94% full" });
            V.callout(box, s === 0 ? "<b>Grid</b> = all blocks. The hardware scheduler hands blocks to SMs as they free up; you never pick the SM."
              : "<b>Waves</b>: with 1 block/SM, 133 blocks would need 2 waves and the 2nd wave would use 1 SM — a 50% loss. Size grids to multiples of 132 × blocks/SM.", s ? "warn" : "key");
          } else if (s === 2) {
            V.grid(box, 8, 32, (r, c) => ({ c: [C.blue, C.orange, C.green, C.purple, C.teal, C.pink, C.yellow, C.sky][r], o: 0.75 }),
              { cell: 16, gap: 1, rowLabels: ["warp 0", "warp 1", "warp 2", "warp 3", "warp 4", "warp 5", "warp 6", "warp 7"], caption: "one block of 256 threads = 8 warps × 32 threads" });
            V.callout(box, "<b>Block</b> → one SM, shares that SM's shared memory, can __syncthreads(). threadIdx 0–31 = warp 0, 32–63 = warp 1, …");
          } else {
            V.grid(box, 1, 32, (r, c) => ({ c: C.green, t: c % 4 === 0 ? c : "" }), { cell: 18, gap: 2, caption: "warp: 32 lanes, ONE instruction: c[i] = a[i] + b[i]" });
            V.tokens(box, ["LD a[i]", "LD b[i]", "FADD", "ST c[i]"].map((t, i) => ({ t, c: C.purple, on: i === 2 })));
            V.callout(box, "<b>Warp</b> = 32 threads sharing one program counter (SIMT). One instruction → 32 lanes. This is why warp size 32 shows up in every kernel design.", "ok");
          }
        }
      },
      {
        t: "Occupancy hides memory latency",
        say: "A warp waiting ~600 cycles for HBM can't issue. With many resident warps, the scheduler switches to a ready one, so the SM never idles.",
        steps: 2,
        v: (box, s, V) => {
          const nW = s ? 4 : 1, items = [];
          for (let w = 0; w < nW; w++) for (let k = 0; k < 4; k++) {
            const x = w + k * 4.5;
            if (x + 1 > 18) continue;
            items.push({ lane: w, x, w: 1, l: "math", c: C.green });
            if (x + 4.5 <= 18) items.push({ lane: w, x: x + 1, w: 3.5, l: "wait HBM", c: C.gray, o: 0.35 });
          }
          V.gantt(box, ["warp 0", "warp 1", "warp 2", "warp 3"].slice(0, Math.max(nW, 1)), items, { T: 18, tick: 3, unit: "time" });
          V.bars(box, [{ l: "SM issue slots busy", v: s ? 89 : 22, c: s ? C.green : C.red }], { unit: "%", max: 100, digits: 0 });
          V.callout(box, s ? "4 warps interleave: while one waits, another computes. <b>Occupancy</b> = active warps ÷ 64 max." : "1 warp: compute 1, wait 3.5 → the SM idles ~78% of the time.", s ? "ok" : "warn");
        }
      },
      {
        t: "Warp divergence and tensor cores",
        say: "If lanes of one warp branch differently, both paths run one after the other. And only tensor-core instructions reach the big FLOP numbers.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.gantt(box, ["lanes 0–15", "lanes 16–31"], [
              { lane: 0, x: 0, w: 4, l: "if-branch A", c: C.blue }, { lane: 1, x: 0, w: 4, l: "masked (idle)", c: C.gray, o: 0.25 },
              { lane: 0, x: 4, w: 4, l: "masked (idle)", c: C.gray, o: 0.25 }, { lane: 1, x: 4, w: 4, l: "else-branch B", c: C.orange }
            ], { T: 8, tick: 2, unit: "cycles×k" });
            V.callout(box, "<code>if (threadIdx.x < 16) A(); else B();</code> → time = A + B. Branch on warp-uniform values (e.g. blockIdx, or threadIdx.x / 32).", "warn");
          } else {
            V.bars(box, [
              { l: "FP8 tensor cores", v: 1979, c: C.green },
              { l: "BF16 tensor cores", v: 989, c: C.purple },
              { l: "FP32 CUDA cores", v: 67, c: C.orange, note: "no tensor cores" }
            ], { unit: "TFLOP/s (H100 dense)", digits: 0 });
            V.callout(box, "A matmul kernel that doesn't use tensor-core MMA (wmma / mma.sync / wgmma) caps at ~7% of BF16 peak. That's why you use cuBLAS, CUTLASS or Triton for GEMMs.");
          }
        }
      },
      {
        t: "Lab: occupancy and waves",
        say: "Choose threads per block, registers per thread and shared memory per block. See how many blocks fit on one H100 SM, what limits it, and the wave count.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "tpb", l: "Threads per block", min: 32, max: 1024, step: 32, v: 256 },
            { id: "regs", l: "Registers per thread", min: 16, max: 255, step: 1, v: 64 },
            { id: "sm", l: "Shared memory per block (KB)", min: 0, max: 228, step: 2, v: 0 },
            { id: "grid", l: "Blocks in grid", min: 1, max: 4096, step: 1, v: 1024 }
          ], (x, out) => {
            const warps = Math.ceil(x.tpb / 32);
            const regWarp = Math.ceil(x.regs * 32 / 256) * 256;
            const lim = { threads: Math.floor(64 / warps), registers: Math.floor(65536 / (regWarp * warps)), "shared mem": x.sm > 0 ? Math.floor(228 / x.sm) : 32, "32-block cap": 32 };
            const blocks = Math.min(lim.threads, lim.registers, lim["shared mem"], 32);
            const limiter = Object.keys(lim).filter(k => lim[k] === blocks)[0];
            const aw = blocks * warps, occ = aw / 64;
            const perWave = blocks * 132;
            const waves = perWave > 0 ? Math.ceil(x.grid / perWave) : 0;
            const tail = waves > 0 ? (x.grid - (waves - 1) * perWave) / perWave : 0;
            V.kv(out, [
              ["Warps per block", warps],
              ["Blocks per SM", "<b>" + blocks + "</b> (limited by " + limiter + ")"],
              ["Occupancy", "<b>" + V.f(100 * occ, 1) + "%</b> (" + aw + " of 64 warps)"],
              ["Waves over 132 SMs", waves > 0 ? waves + " (last wave " + V.f(100 * tail, 0) + "% full)" : "kernel can't launch"]
            ]);
            V.grid(out, 4, 16, (r, c) => {
              const i = r * 16 + c, b = Math.floor(i / warps);
              return i < aw ? { c: [C.blue, C.orange, C.green, C.purple, C.teal, C.pink][b % 6], o: 0.85, title: "block " + b } : null;
            }, { cell: 22, gap: 2, caption: "64 warp slots of one SM — coloured = occupied (colour = block)" });
            V.bars(out, [
              { l: "limit: threads", v: lim.threads, c: limiter === "threads" ? C.red : C.gray },
              { l: "limit: registers", v: lim.registers, c: limiter === "registers" ? C.red : C.gray },
              { l: "limit: shared mem", v: lim["shared mem"], c: limiter === "shared mem" ? C.red : C.gray }
            ], { unit: "blocks", max: 32, digits: 0 });
            if (blocks === 0) V.callout(out, "0 blocks fit — the launch fails (too many registers or too much shared memory per block).", "warn");
          });
        }
      }
    ],
    quiz: [
      { q: "A block of 256 threads contains how many warps?", num: 8, tol: 0.001, unit: "warps",
        why: "256 ÷ 32 = 8 warps." },
      { q: "H100 SM: 65,536 registers, 64 warps max. Kernel uses 128 registers/thread, 256 threads/block, no shared memory. Occupancy in %?", num: 25, tol: 0.02, unit: "%",
        why: "Per block 128 × 256 = 32,768 registers → 2 blocks fit → 16 warps of 64 = 25%." },
      { q: "Lanes 0–15 take the if-branch and 16–31 the else-branch. What happens?", opts: ["Both halves run in parallel", "The branches run one after the other with the other half masked", "The warp is split into two SMs", "The compiler removes the branch"], a: 1,
        why: "A warp has one program counter; divergent paths are serialized." },
      { q: "Which memory is per-SM, programmer-managed and used to stage matmul tiles?", opts: ["Registers", "Shared memory", "L2", "HBM"], a: 1,
        why: "Shared memory (up to 228 KB on H100) is the explicit on-chip scratchpad shared by a block." }
    ],
    build: {
      task: "Write occupancy.py: an H100 occupancy + wave calculator you can check against Nsight Compute.",
      steps: [
        "Inputs: threads/block, registers/thread, shared KB/block.",
        "Limits per SM: 64 warps, 65,536 registers (allocated in 256-register chunks per warp), 228 KB shared, 32 blocks.",
        "Blocks/SM = min of limits; occupancy = blocks × warps ÷ 64; report the limiter.",
        "Waves for a 1024-block grid over 132 SMs, and how full the last wave is."
      ],
      code: `import math
SMS, MAX_WARPS, MAX_BLOCKS, REGS, SMEM_KB = 132, 64, 32, 65536, 228   # H100 SXM, per SM

def occupancy(tpb, regs, smem_kb):
    warps = math.ceil(tpb / 32)
    regs_warp = math.ceil(regs * 32 / 256) * 256        # allocation granularity
    limits = {
        "threads": MAX_WARPS // warps,
        "registers": REGS // (regs_warp * warps),
        "shared mem": SMEM_KB // smem_kb if smem_kb else MAX_BLOCKS,
        "block cap": MAX_BLOCKS,
    }
    blocks = min(limits.values())
    limiter = min(limits, key=limits.get)
    return blocks, blocks * warps / MAX_WARPS, limiter

def waves(grid_blocks, blocks_per_sm):
    per_wave = blocks_per_sm * SMS
    n = math.ceil(grid_blocks / per_wave)
    return n, (grid_blocks - (n - 1) * per_wave) / per_wave

for tpb, regs, smem in [(256, 32, 0), (256, 128, 0), (128, 64, 48), (1024, 64, 0), (256, 255, 0)]:
    b, occ, lim = occupancy(tpb, regs, smem)
    msg = f"{tpb:5} thr {regs:3} regs {smem:3} KB -> {b} blocks/SM, occ {occ:6.1%} ({lim})"
    if b:
        n, tail = waves(1024, b)
        msg += f", 1024 blocks = {n} waves, last {tail:.0%} full"
    print(msg)`,
      check: "(256, 128, 0) → 2 blocks/SM, 25.0% (registers). (256, 32, 0) → 8 blocks, 100%. (1024, 64, 0) → 1 block, 50%."
    },
    misc: [
      "Higher occupancy is not always faster. Good GEMM kernels often run at 1–2 blocks per SM with many registers per thread, because register-resident tiles give more reuse (higher AI) than extra warps give latency hiding. Occupancy matters most for memory-bound kernels.",
      "Hopper adds thread-block clusters (blocks on neighbouring SMs that can read each other's shared memory), the TMA engine (async bulk copies HBM → shared) and wgmma (warp-group MMA across 4 warps). FlashAttention-3 and modern CUTLASS kernels are built on these.",
      "Wave quantization is visible in LLM serving: a GEMM whose tile count is just above a multiple of 132 can be ~2× slower per FLOP than one just below. Split-K and stream-K schedules exist to fill the tail wave.",
      "Interview nuance: 'Why are warps 32?' — SIMT amortises one instruction fetch/decode over 32 lanes; memory transactions (128 B = 32 × 4 B) are sized to match (topic H5). Divergence and uncoalesced access are the two ways to waste that design."
    ]
  };

  // ───────────────────────────── H5 Memory access patterns ─────────────────────────────
  // sectors (32 B) and lines (128 B) touched by one warp request
  function warpReq(stride, e, off) {
    const sec = new Set(), lin = new Set();
    for (let i = 0; i < 32; i++) {
      const a = off + i * stride * e;
      for (let b = Math.floor(a / 32); b <= Math.floor((a + e - 1) / 32); b++) { sec.add(b); lin.add(Math.floor(b / 4)); }
    }
    return { sec, lin, eff: 32 * e / (sec.size * 32) };
  }

  L.H5 = {
    min: 50,
    goals: [
      "See how a warp's 32 addresses become memory transactions",
      "Predict bandwidth efficiency for any stride and element size",
      "Choose threadIdx mapping for row-major data and fix a transpose",
      "Spot and fix shared-memory bank conflicts with padding"
    ],
    frames: [
      {
        t: "A warp asks for 32 addresses at once",
        say: "The 32 threads of a warp load together. Hardware groups their addresses into 32-byte sectors of 128-byte lines. Fewer sectors = less waste.",
        steps: 3,
        v: (box, s, V) => {
          const stride = [1, 2, 32][s];
          const sv = V.svg(box, 720, 240);
          const touched = new Set();
          for (let i = 0; i < 32; i++) touched.add(Math.floor(i * stride * 4 / 128));
          for (let j = 0; j < 32; j++) {
            const on = touched.has(j);
            const r = V.s(sv, "rect", { x: 14 + j * 21.9, y: 175, width: 20, height: 36, rx: 3 });
            r.style.cssText = "fill:" + (on ? C.green : C.gray) + ";fill-opacity:" + (on ? 0.75 : 0.15);
          }
          for (let i = 0; i < 32; i++) {
            const a = i * stride * 4, ln = Math.floor(a / 128);
            const tx = 24 + i * 21.5;
            const c = V.s(sv, "circle", { cx: tx, cy: 30, r: 8 });
            c.style.cssText = "fill:" + C.blue;
            if (i % 4 === 0) V.text(sv, tx, 12, "t" + i, { size: 9, opacity: 0.8 });
            V.arrow(sv, tx, 40, 14 + ln * 21.9 + 2 + (a % 128) / 128 * 16, 172, { c: C.blue, w: 1 });
          }
          V.text(sv, 360, 226, "memory: 32 × 128-byte lines (green = fetched)", { size: 11, opacity: 0.8 });
          const r = warpReq(stride, 4, 0);
          V.kv(box, [["Access", "thread i reads float a[" + (stride === 1 ? "i" : stride + "·i") + "]"],
            ["Lines · sectors", r.lin.size + " × 128 B · " + r.sec.size + " × 32 B = " + r.sec.size * 32 + " B moved"],
            ["Useful", "128 B → <b>" + V.f(100 * r.eff, 1) + "% efficiency</b> → H100 effective ≈ " + V.f(3.35 * r.eff, 2) + " TB/s"]]);
        }
      },
      {
        t: "Row-major: threadIdx.x on the fast dimension",
        say: "C/C++ matrices are row-major: a row is contiguous. Threads walking along a row are coalesced; threads walking down a column stride by N.",
        steps: 2,
        v: (box, s, V) => {
          const R = 6, N = 8;
          V.grid(box, R, N, (r, c) => {
            const hit = s === 0 ? r === 1 : c === 2;
            return { c: hit ? C.green : "rgba(148,163,184,.25)", t: r * N + c, b: hit ? C.yellow : null };
          }, { cell: 30, rowLabels: ["row 0", "row 1", "row 2", "row 3", "row 4", "row 5"], caption: "numbers = memory offset (row·N + col)" });
          V.grid(box, 1, R * N, (r, c) => {
            const hit = s === 0 ? Math.floor(c / N) === 1 : c % N === 2;
            return { c: hit ? C.green : "rgba(148,163,184,.25)" };
          }, { cell: 11, gap: 1, caption: "the same 48 elements as linear memory: " + (s === 0 ? "one contiguous run → coalesced" : "one hit every N elements → strided") });
          V.code(box, s === 0
            ? "// GOOD: consecutive threads → consecutive columns\nint col = blockIdx.x * blockDim.x + threadIdx.x;\nout[row * N + col] = in[row * N + col];"
            : "// BAD: consecutive threads → consecutive rows (stride N)\nint row = blockIdx.x * blockDim.x + threadIdx.x;\nout[row * N + col] = in[row * N + col];");
        }
      },
      {
        t: "Naive transpose: one side is always strided",
        say: "out[c][r] = in[r][c]. If reads go along rows, writes go down columns — and vice versa. Half the traffic is wasted either way.",
        steps: 2,
        v: (box, s, V) => {
          const rw = V.row(box);
          const a = V.col(rw), b = V.col(rw);
          V.html(a, "<b>in</b> (read by one warp)");
          V.grid(a, 8, 8, (r, c) => r === 0 ? { c: C.green, t: c } : { c: "rgba(148,163,184,.25)" }, { cell: 24, caption: "reads: a row → coalesced ✓" });
          V.html(b, "<b>out</b> (written by the same warp)");
          V.grid(b, 8, 8, (r, c) => c === 0 ? { c: s ? C.red : "rgba(235,87,87,.35)", t: r } : { c: "rgba(148,163,184,.25)" }, { cell: 24, caption: "writes: a column → strided ✗" });
          V.bars(box, [{ l: "copy (both coalesced)", v: 2.9, c: C.green }].concat(s ? [{ l: "naive transpose", v: 0.9, c: C.red }] : []), { unit: "TB/s on H100 (illustrative)", max: 3.35, digits: 1 });
        }
      },
      {
        t: "Fix: tile through shared memory",
        say: "Read a 32×32 tile with coalesced loads into shared memory, sync, then read it transposed from shared and write coalesced rows.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "HBM in", s: "coalesced row reads", c: C.blue },
            { l: "shared tile", s: "__shared__ float t[32][33]", c: C.teal },
            { l: "__syncthreads()", s: "whole tile loaded", c: C.yellow },
            { l: "HBM out", s: "coalesced row writes of t[c][r]", c: C.green }
          ], s);
          V.grid(box, 8, 8, (r, c) => {
            const on = s === 0 ? r === 0 : s === 1 ? r <= 7 : s === 2 ? true : c === 0;
            return { c: on ? (s === 3 ? C.green : C.teal) : "rgba(148,163,184,.2)", t: s === 3 && c === 0 ? r : "" };
          }, { cell: 24, caption: ["warp 0 loads tile row 0 (contiguous in HBM)", "all warps load all rows", "barrier: tile complete", "warp reads tile COLUMN 0 from shared (cheap) and writes it as a contiguous out row"][s] });
        }
      },
      {
        t: "Shared memory banks",
        say: "Shared memory has 32 banks, 4 bytes wide. A warp is fast if its 32 threads hit 32 different banks. Same bank, different word = serialized.",
        steps: 3,
        v: (box, s, V) => {
          const pitch = s === 2 ? 33 : 32;
          const words = new Set();
          for (let t = 0; t < 32; t++) words.add(s === 0 ? t : t * pitch);
          const per = new Array(32).fill(0);
          words.forEach(w => per[w % 32]++);
          const ways = Math.max(...per);
          V.grid(box, 32, 32, (r, c) => {
            const w = r * 32 + c, hit = words.has(w);
            return { c: hit ? (ways > 1 ? C.red : C.green) : (r % 2 ? "rgba(148,163,184,.12)" : "rgba(148,163,184,.22)") };
          }, { cell: 9, gap: 1, caption: "columns = 32 banks, rows = successive 128-byte rows of shared memory" });
          V.kv(box, [["Access", ["warp reads tile row 0: t[0][lane]", "warp reads tile column 0: t[lane][0], pitch 32", "same column read, tile padded to pitch 33"][s]],
            ["Bank of thread i", ["i", "(i·32) mod 32 = 0 for all", "(i·33) mod 32 = i"][s]],
            ["Result", ways > 1 ? "<b style='color:#eb5757'>" + ways + "-way conflict</b> → " + ways + "× slower" : "<b style='color:#27ae60'>conflict-free</b>, one cycle"]]);
        }
      },
      {
        t: "Lab: stride → transactions → bandwidth",
        say: "One warp of 32 threads. Each thread i reads element i·stride. Change stride, element size and misalignment; see sectors moved and effective bandwidth.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "st", l: "Stride (elements)", min: 1, max: 64, step: 1, v: 1 },
            { id: "e", l: "Element size", v: 4, opts: [[1, "1 B (int8/fp8)"], [2, "2 B (bf16)"], [4, "4 B (float)"], [8, "8 B (double / bf16×4)"], [16, "16 B (float4 vector)"]] },
            { id: "off", l: "Start offset (bytes, misalignment)", min: 0, max: 124, step: 4, v: 0 },
            { id: "bw", l: "GPU", v: 3.35, opts: [[3.35, "H100 3.35 TB/s"], [2.0, "A100 2.0 TB/s"], [0.3, "L4 0.3 TB/s"]] }
          ], (x, out) => {
            const e = Number(x.e), r = warpReq(x.st, e, x.off);
            const minL = Math.min(...r.lin), maxL = Math.max(...r.lin), span = maxL - minL + 1;
            V.kv(out, [
              ["Useful bytes", 32 * e + " B (32 threads × " + e + " B)"],
              ["Lines · sectors touched", r.lin.size + " × 128 B · <b>" + r.sec.size + " sectors</b> (" + r.sec.size * 32 + " B moved)"],
              ["Efficiency", "<b>" + V.f(100 * r.eff, 1) + "%</b>"],
              ["Effective bandwidth", "<b>" + V.f(Number(x.bw) * r.eff, 2) + " TB/s</b> of " + x.bw]
            ]);
            const rows = Math.min(16, span);
            V.grid(out, rows, 4, (rr, c) => {
              const sec = (minL + rr) * 4 + c;
              return r.sec.has(sec) ? { c: C.green, o: 0.9 } : { c: "rgba(148,163,184,.2)" };
            }, { cell: 34, rowLabels: Array.from({ length: rows }, (_, i) => "line " + (minL + i)), colLabels: ["32B", "32B", "32B", "32B"],
              caption: "green = sector fetched · showing " + rows + " of " + span + " lines spanned" });
            V.bars(out, [{ l: "useful", v: 32 * e, c: C.green }, { l: "moved", v: r.sec.size * 32, c: r.eff < 0.99 ? C.red : C.blue }], { unit: "B", digits: 0 });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Nsight Compute tells you directly: sectors per request and shared-memory bank conflicts. Target ~4 sectors per 4-byte warp load.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "coalesced float load", v: 4, c: C.green, note: "ideal" },
            { l: "stride-2 float", v: 8, c: C.yellow },
            { l: "stride ≥ 8 float", v: 32, c: C.red, note: "12.5% efficient" },
            { l: "float4 coalesced", v: 16, c: C.green, note: "ideal for 512 B" }
          ], { unit: "sectors / request", max: 32, digits: 0 });
          V.cmp(box, [
            { h: "Pitfall", c: C.red, items: ["threadIdx.x indexes the row (slow) dimension", "Shared tile [32][32] read by column", "Unaligned base pointer (offset not a multiple of 128 B)"] },
            { h: "Fix", c: C.green, items: ["threadIdx.x → contiguous (last) dimension", "Pad to [32][33] or swizzle", "Vector loads (float4) on 16-B-aligned data: 4× fewer instructions"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "A warp reads floats with stride 32 elements on an H100 (3.35 TB/s). Effective useful bandwidth in TB/s?", num: 0.42, tol: 0.05, unit: "TB/s",
        why: "Each thread pulls its own 32-B sector for 4 useful bytes: 128 ÷ 1024 = 12.5% → 3.35 × 0.125 ≈ 0.42 TB/s." },
      { q: "A warp reads column 0 of a __shared__ float tile[32][32]. How many ways is the bank conflict?", num: 32, tol: 0.001, unit: "-way",
        why: "Word index = lane × 32 → every lane maps to bank 0 → 32 serialized accesses." },
      { q: "Best fix for that conflict?", opts: ["Use float64", "Declare tile[32][33]", "Use fewer threads", "Read through L2"], a: 1,
        why: "Padding shifts each row by one bank: (lane × 33) mod 32 = lane → all 32 banks distinct." },
      { q: "Row-major matrix, kernel copies element [row][col]. Which mapping is coalesced?", opts: ["col = threadIdx.x", "row = threadIdx.x", "Either, the cache fixes it", "Neither"], a: 0,
        why: "Consecutive lanes must touch consecutive addresses; in row-major the column index is the contiguous one." }
    ],
    build: {
      task: "Write access.py: measure stride and transpose effects with NumPy, and model GPU sectors per warp request.",
      steps: [
        "Sum a 256 MiB float32 array with stride 1, 2, 4 … 64; print useful GB/s and ns per element.",
        "Compare A.copy() with np.ascontiguousarray(A.T) on an 8192² float32 matrix.",
        "gpu_model(stride, elem): count distinct 32-B sectors for 32 lanes → efficiency.",
        "Explain the curves: CPU cache lines are 64 B, GPU sectors 32 B."
      ],
      code: `import time, numpy as np
a = np.ones(64 * 1024 * 1024, dtype=np.float32)   # 256 MiB, far bigger than caches

def bench(stride, reps=3):
    v = a[::stride]
    v.sum()                                         # warm-up
    t = time.perf_counter()
    for _ in range(reps):
        v.sum()
    return (time.perf_counter() - t) / reps, v.size

print("stride     elems      ms  useful GB/s  ns/elem")
for s in [1, 2, 4, 8, 16, 32, 64]:
    t, n = bench(s)
    print(f"{s:6} {n:9} {t*1e3:7.1f} {n*4/t/1e9:12.2f} {t/n*1e9:8.2f}")

A = np.random.rand(8192, 8192).astype(np.float32)
tests = [("copy (coalesced)", lambda: A.copy()),
         ("transpose (strided)", lambda: np.ascontiguousarray(A.T))]
for name, f in tests:
    f()
    t = time.perf_counter(); f(); t = time.perf_counter() - t
    print(f"{name:20} {t*1e3:7.1f} ms {2*A.nbytes/t/1e9:6.1f} GB/s")

def gpu_model(stride, elem=4, sector=32):          # one warp request on a GPU
    secs = {(i * stride * elem) // sector for i in range(32)}
    return len(secs), 32 * elem / (len(secs) * sector)

for s in [1, 2, 4, 8, 32]:
    n, eff = gpu_model(s)
    print(f"GPU warp, float stride {s:2}: {n:2} sectors, {eff:.1%} efficient")`,
      check: "Useful GB/s falls and ns/elem rises steeply up to stride ~16 (one 64-B cache line per element), then ns/elem flattens. Transpose is several × slower than copy. GPU model: stride 1 → 4 sectors 100%, stride ≥ 8 → 32 sectors 12.5%."
    },
    misc: [
      "Modern NVIDIA GPUs fetch global memory in 32-byte sectors through L1/L2; '128-byte transaction' is the older wording. A coalesced 4-byte warp load is 4 sectors of one line. Misalignment by 4 bytes adds one extra sector (5 instead of 4) — minor; strides are the real killer.",
      "Bank conflicts only count distinct words in the same bank. If several lanes read the SAME word, it is broadcast for free. 8-byte and 16-byte accesses are processed in phases (half/quarter warps), so the conflict math changes for vector loads.",
      "Swizzling (XOR-ing the column index with the row) removes conflicts without wasting padding space; CUTLASS and the Hopper TMA use swizzled shared-memory layouts for GEMM and attention tiles.",
      "LLM link: KV-cache layout matters for the same reason. PagedAttention blocks (topic M-pillar) are sized and laid out so a warp reads a contiguous chunk of K/V for one head; a layout that interleaves heads per token would make decode attention strided and much slower."
    ]
  };
})();
