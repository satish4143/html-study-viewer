// Visual lessons — pillar K (Kernels & Compilers): K1, K2, K4, K5, K8.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // ── shared helpers ───────────────────────────────────
  const F = (n, d) => window.V.f(n, d);
  const BW = 3.35e12;                                   // H100 SXM HBM3 bytes/s
  const PEAK = { 4: 494, 2: 989, 1: 1979 };             // dense tensor-core TFLOP/s: TF32, BF16, FP8
  const DT = { 4: "FP32 (TF32 math)", 2: "BF16", 1: "FP8" };
  const tileAI = (bm, bn, bk, b) => 2 * bm * bn * bk / ((bm * bk + bk * bn) * b);
  const bytes = n => n >= 1073741824 ? F(n / 1073741824, 2) + " GiB" : n >= 1048576 ? F(n / 1048576, 1) + " MiB"
    : n >= 1024 ? F(n / 1024, 1) + " KiB" : F(n, 0) + " B";
  const tUs = us => us >= 1000 ? F(us / 1000, 2) + " ms" : F(us, us >= 10 ? 0 : 2) + " µs";

  // ════════════════════════ K1 · GEMM tiling ════════════════════════
  L.K1 = {
    min: 55,
    goals: [
      "Explain why a naive matmul is memory-bound and how tiling fixes it",
      "Compute the arithmetic intensity and shared-memory size of a BM×BN×BK tile",
      "Pick tile sizes for H100 and spot wave-quantization and shared-memory limits"
    ],
    frames: [
      {
        t: "Naive matmul: every output re-reads a row and a column",
        say: "C[i][j] = row i of A · column j of B. Press ▶ and watch the read counters: the same rows and columns come from HBM again and again.",
        steps: 4,
        v: (box, s, V) => {
          const n = 6, outs = [[0, 0], [0, 1], [0, 2], [1, 0]].slice(0, s + 1), cur = outs[s];
          const rowReads = r => outs.filter(o => o[0] === r).length, colReads = c => outs.filter(o => o[1] === c).length;
          const rw = V.row(box);
          const panel = (title, fn) => { const c = V.col(rw); V.html(c, "<b>" + title + "</b>"); V.grid(c, n, n, fn, { cell: 24 }); };
          panel("A (M×K) — reads per row", (r, c) => rowReads(r) ? { c: r === cur[0] ? C.orange : "rgba(242,153,74,.4)", t: c === 0 ? "×" + rowReads(r) : "" } : null);
          panel("B (K×N) — reads per column", (r, c) => colReads(c) ? { c: c === cur[1] ? C.blue : "rgba(79,156,249,.4)", t: r === 0 ? "×" + colReads(c) : "" } : null);
          panel("C (M×N)", (r, c) => outs.some(o => o[0] === r && o[1] === c) ? { c: r === cur[0] && c === cur[1] ? C.green : "rgba(39,174,96,.45)", t: "✓" } : null);
          V.callout(box, "Each output: <b>2K FLOPs</b>, reads <b>2K values</b> (2K × 2 B in BF16) → AI = <b>0.5 FLOP/B</b>. H100's ridge is ≈ 295 FLOP/B, so this is ~590× too little reuse. 4096³ naive ≈ 275 GB of traffic ≈ 82 ms vs 0.14 ms of math.");
        }
      },
      {
        t: "Tile C: a block of outputs shares its rows and columns",
        say: "Compute a BM×BN block of C together. Its BM rows of A and BN columns of B are loaded once and reused by the whole block.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 560, 400);
          const t = s === 0 ? 8 : 80;
          V.rbox(sv, 280, 20, 240, 100, null, { c: C.blue, r: 2 });
          V.rbox(sv, 20, 140, 240, 240, null, { c: C.orange, r: 2 });
          V.rbox(sv, 280, 140, 240, 240, null, { c: C.green, r: 2 });
          V.text(sv, 400, 12, "B: K × N", { size: 12, weight: 600 });
          V.text(sv, 140, 132, "A: M × K", { size: 12, weight: 600 });
          V.text(sv, 400, 392, "C: M × N", { size: 12, weight: 600 });
          V.rbox(sv, 360, 20, t, 100, null, { c: C.blue, on: true, r: 1 });
          V.rbox(sv, 20, 200, 240, t, null, { c: C.orange, on: true, r: 1 });
          V.rbox(sv, 360, 200, t, t, s ? "BM×BN" : null, { c: C.green, on: true, r: 1, fs: 12 });
          V.arrow(sv, 262, 200 + t / 2, 356, 200 + t / 2, { c: C.orange, dash: true });
          V.arrow(sv, 360 + t / 2, 122, 360 + t / 2, 196, { c: C.blue, dash: true });
          V.text(sv, 140, 200 + t + 16, s ? "BM rows of A" : "1 row of A", { size: 12, color: C.orange });
          V.text(sv, 360 + t + 50, 70, s ? "BN cols of B" : "1 col of B", { size: 12, color: C.blue });
          V.callout(box, s === 0
            ? "One output: FLOPs = 2K, values read = 2K → AI = 2K / (2K × bytes) = <b>1 / bytes</b>."
            : "One BM×BN tile: FLOPs = 2·BM·BN·K, values read = (BM + BN)·K → <b>AI = 2·BM·BN / ((BM + BN) · bytes)</b>. 128×128 BF16 → 2·16384 / (256·2) = <b>64 FLOP/B</b>, 128× better.", s ? "ok" : "key");
        }
      },
      {
        t: "Slide K-tiles through shared memory",
        say: "K is too long to hold at once. Walk it in chunks of BK: load an A tile and a B tile to shared memory, multiply-accumulate into registers, repeat.",
        steps: 4,
        v: (box, s, V) => {
          const k = s, n = 8;
          const rw = V.row(box);
          const panel = (title, fn) => { const c = V.col(rw); V.html(c, "<b>" + title + "</b>"); V.grid(c, n, n, fn, { cell: 22 }); };
          panel("A — tile rows 0–3", (r, c) => r >= 4 ? null : (c >> 1) === k ? { c: C.orange, b: C.yellow, t: "k" + k } : (c >> 1) < k ? { c: C.orange, o: 0.3 } : { c: C.orange, o: 0.1 });
          panel("B — tile cols 4–7", (r, c) => c < 4 ? null : (r >> 1) === k ? { c: C.blue, b: C.yellow, t: "k" + k } : (r >> 1) < k ? { c: C.blue, o: 0.3 } : { c: C.blue, o: 0.1 });
          panel("C tile (in registers)", (r, c) => r < 4 && c >= 4 ? { c: C.green, o: 0.2 + 0.8 * (k + 1) / 4, t: (k + 1) + "/4" } : null);
          V.flow(box, [
            { l: "HBM / L2", s: "A[0:4, " + 2 * k + ":" + (2 * k + 2) + "], B[" + 2 * k + ":" + (2 * k + 2) + ", 4:8]", c: C.gray },
            { l: "Shared memory", s: "A tile 4×2 + B tile 2×4", c: C.yellow },
            { l: "Registers", s: "acc += A_tile · B_tile", c: C.green }
          ], null);
          V.callout(box, "K-step " + (k + 1) + " of 4 (BM = BN = 4, BK = 2). Every value in shared memory is used by " + 4 + " outputs. " + (k === 3 ? "<b>Done: C tile is written to HBM once.</b>" : "The accumulator never leaves the chip."), k === 3 ? "ok" : "key");
        }
      },
      {
        t: "Worked numbers: tile size vs the H100 roofline",
        say: "Bigger tiles → more reuse → higher AI. Note that BK cancels out of the AI formula; it only sets shared-memory size.",
        v: (box, s, V) => {
          const pts = [
            { ai: 1 / 2, l: "naive", c: C.red, below: true },
            { ai: tileAI(32, 32, 32, 2), l: "32×32", c: C.orange },
            { ai: tileAI(128, 128, 64, 2), l: "128×128", c: C.blue, below: true },
            { ai: tileAI(128, 256, 64, 2), l: "128×256", c: C.purple },
            { ai: 2 * 4096 / 3 / 2, l: "whole 4096³ (ideal)", c: C.green }
          ];
          V.roof(box, { peak: 989, bw: 3.35, pts, xmin: 0.25, xmax: 4096 });
          V.kv(box, [
            ["128×128×64 BF16 tile", "FLOPs = 2·128·128·64 = 2,097,152 · bytes = (128·64 + 64·128)·2 = 32 KiB → <b>64 FLOP/B</b>"],
            ["shared memory, 4 stages", "4 × 32 KiB = <b>128 KiB</b> ≤ 228 KB per SM ✓"],
            ["whole-matrix ideal", "2·4096³ / (3·4096²·2 B) ≈ <b>1,365 FLOP/B</b> (each element read once)"]
          ]);
          V.callout(box, "64 is still below the ridge (295) <i>if every tile load came from HBM</i>. It doesn't: neighbouring CTAs load the same A rows / B columns, so most loads hit the 50 MB L2. Real HBM traffic is much lower, and cuBLAS reaches ~70–80% of peak.");
        }
      },
      {
        t: "Inside the CTA: the reuse ladder",
        say: "Each level of the memory hierarchy adds reuse. Step through it from HBM down to the tensor cores.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "HBM", s: "80 GB · 3.35 TB/s", c: C.gray },
            { l: "L2", s: "50 MB, shared by all SMs", c: C.sky },
            { l: "Shared memory", s: "≤ 228 KB / SM", c: C.yellow },
            { l: "Registers", s: "256 KB / SM", c: C.green },
            { l: "Tensor cores", s: "MMA: tile × tile", c: C.purple }
          ], s);
          V.callout(box, [
            "Weights and activations live here. Goal: read each byte as few times as possible.",
            "CTAs working on the same row-panel of A share loads through L2 — tile scheduling order (swizzling) matters.",
            "A CTA stages its A and B K-tiles here (TMA / cp.async). Every value is reused BN (A) or BM (B) times.",
            "Each warp owns a sub-tile (e.g. 64×64) of C as FP32 accumulators and loads fragments from shared memory — a second level of tiling.",
            "One warp-group MMA instruction multiplies register/shared-memory fragments. This is where the 989 TFLOP/s comes from."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Double buffering hides the loads",
        say: "With one buffer, tensor cores wait for every load. With 2+ stages, the next K-tile loads while the current one is multiplied.",
        steps: 2,
        v: (box, s, V) => {
          const ld = 1, mm = 1.2, n = 4, items = [];
          if (s === 0) for (let i = 0; i < n; i++) {
            items.push({ lane: "copy engine", x: i * (ld + mm), w: ld, l: "load k" + i, c: C.yellow });
            items.push({ lane: "tensor cores", x: i * (ld + mm) + ld, w: mm, l: "mma k" + i, c: C.purple });
          } else for (let i = 0; i < n; i++) {
            items.push({ lane: "copy engine", x: i * mm, w: ld, l: "load k" + i, c: C.yellow });
            items.push({ lane: "tensor cores", x: ld + i * mm, w: mm, l: "mma k" + i, c: C.purple });
          }
          const T = s === 0 ? n * (ld + mm) : ld + n * mm;
          V.gantt(box, ["copy engine", "tensor cores"], items, { T: 9, tick: 1, unit: "units", marks: [{ x: T, l: "done " + F(T, 1), c: s ? C.green : C.red }] });
          V.callout(box, s === 0
            ? "Single buffer: load → sync → math → load… Tensor cores idle " + F(100 * n * ld / T, 0) + "% of the time."
            : "2+ stages (num_stages): load k+1 while computing k. Same work in " + F(T, 1) + " vs " + F(n * (ld + mm), 1) + " units. Costs one extra tile of shared memory per stage.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: design a tile for H100",
        say: "Pick BM, BN, BK, pipeline stages and dtype. Watch AI on the roofline and whether shared memory and accumulators still fit.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "bm", l: "BM (rows of C per CTA)", min: 16, max: 256, step: 16, v: 128 },
            { id: "bn", l: "BN (cols of C per CTA)", min: 16, max: 256, step: 16, v: 128 },
            { id: "bk", l: "BK (K-tile depth)", min: 16, max: 128, step: 16, v: 64 },
            { id: "st", l: "Pipeline stages", min: 1, max: 6, step: 1, v: 3 },
            { id: "b", l: "Data type", v: 2, opts: [[2, "BF16 (2 B)"], [1, "FP8 (1 B)"], [4, "FP32 / TF32 (4 B)"]] }
          ], (x, out) => {
            const b = Number(x.b), ai = tileAI(x.bm, x.bn, x.bk, b), ridge = PEAK[b] / 3.35;
            const aK = x.bm * x.bk * b * x.st / 1024, bK = x.bk * x.bn * b * x.st / 1024, sm = aK + bK;
            const acc = x.bm * x.bn * 4 / 1024;
            const tiles = Math.ceil(4096 / x.bm) * Math.ceil(4096 / x.bn), waves = Math.ceil(tiles / 132);
            V.kv(out, [
              ["AI per tile", "<b>" + F(ai, 1) + " FLOP/B</b> (ridge for " + DT[b] + " ≈ " + F(ridge, 0) + ")"],
              ["Shared memory", F(sm, 1) + " KiB " + (sm <= 227 ? "✓ fits (up to " + Math.min(32, Math.floor(228 / sm)) + " CTA/SM by smem)" : "<b style='color:#eb5757'>✗ over 227 KiB per CTA</b>")],
              ["FP32 accumulators", F(acc, 0) + " KiB of 256 KiB register file " + (acc <= 128 ? "✓" : "<b style='color:#eb5757'>✗ too many registers → spills</b>")],
              ["4096×4096 output", F(tiles, 0) + " tiles → " + waves + " waves on 132 SMs (" + F(100 * tiles / (waves * 132), 0) + "% busy)"]
            ]);
            V.mem(out, [{ l: "A tiles", v: aK, c: C.orange }, { l: "B tiles", v: bK, c: C.blue }], 228, { unit: "KiB", title: "shared memory per SM (H100: 228 KB)" });
            V.roof(out, { peak: PEAK[b], bw: 3.35, pts: [{ ai, l: "your tile", c: C.blue }], xmin: 1, xmax: 4096 });
          });
        }
      },
      {
        t: "What engineers watch: waves, banks, coalescing",
        say: "A good tile can still lose time. The classic traps: a half-empty last wave, shared-memory bank conflicts and uncoalesced loads.",
        v: (box, s, V) => {
          V.html(box, "<b>1536×1536 output, 128×128 tiles → 144 CTAs on 132 SMs</b>");
          V.bars(box, [{ l: "wave 1", v: 132, c: C.green, note: "full" }, { l: "wave 2", v: 12, c: C.red, note: "120 SMs idle" }], { max: 132, unit: "CTAs" });
          V.callout(box, "2 waves for 1.09 waves of work → only 55% utilization. Fixes: smaller tiles (64×128 → 288 CTAs, 73%), split-K, or stream-K / persistent kernels.", "warn");
          V.cmp(box, [
            { h: "Bank conflicts", c: C.orange, items: ["Shared memory has 32 banks × 4 B", "A warp hitting one bank with different addresses serializes", "Fix: padding (+1 column) or swizzled layouts"] },
            { h: "Coalescing", c: C.blue, items: ["A warp's 32 loads should cover contiguous 128 B segments", "Strided loads waste most of each sector", "Fix: load tiles row-wise, transpose in shared memory"] },
            { h: "Epilogue", c: C.green, items: ["Write C once, already converted", "Fuse bias / activation / quant here (topic K4)"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "BM = BN = 128, BK = 64, BF16. Arithmetic intensity of one tile (FLOP per byte loaded)?", num: 64, tol: 0.02, unit: "FLOP/B",
        why: "2·128·128·64 = 2,097,152 FLOPs; (128·64 + 64·128)·2 B = 32,768 B; ratio = 64. Shortcut: 2·BM·BN / ((BM+BN)·bytes)." },
      { q: "Same tile with 3 pipeline stages. Shared memory needed, in KiB?", num: 96, tol: 0.02, unit: "KiB",
        why: "One stage = (128·64 + 64·128) × 2 B = 32 KiB. Three stages = 96 KiB, well under H100's 228 KB." },
      { q: "You double BK and keep BM, BN fixed. What happens to the tile's arithmetic intensity?", opts: ["Doubles", "Halves", "Unchanged — but shared memory per stage doubles", "Quadruples"], a: 2,
        why: "AI = 2·BM·BN·BK / ((BM+BN)·BK·bytes): BK cancels. Bigger BK means fewer loop iterations and more shared memory, not more reuse." },
      { q: "Why does tiling raise arithmetic intensity?", opts: ["It reduces the number of FLOPs", "Each value loaded into shared memory is used by many multiply-adds instead of one", "It compresses the matrices", "It uses FP8"], a: 1,
        why: "FLOPs are fixed at 2MNK. Tiling cuts bytes moved from HBM, because each loaded element feeds BM or BN outputs." }
    ],
    build: {
      task: "Write a blocked matmul in NumPy that mirrors a GEMM kernel's loop nest, and measure its arithmetic intensity.",
      steps: [
        "Loop over (i, j) output tiles — each is one CTA. Keep a local accumulator (the 'registers').",
        "Inside, loop over K in steps of BK, slicing an A tile and a B tile (the 'shared memory') and counting elements loaded.",
        "Handle ragged edges by slicing (no padding needed in NumPy).",
        "Assert the result matches A @ B, then print AI = 2MNK / (elements loaded × 4 B) for several tile sizes.",
        "Bonus: write the CUDA version from the sketch in the theory section and compare with cuBLAS."
      ],
      code: `import numpy as np

def blocked_matmul(A, B, BM=64, BN=64, BK=32):
    M, K = A.shape
    K2, N = B.shape
    assert K == K2
    C = np.empty((M, N), dtype=np.float32)
    loaded = 0                                   # elements moved "HBM -> shared memory"
    for i in range(0, M, BM):                    # each (i, j) = one CTA
        for j in range(0, N, BN):
            acc = np.zeros((min(BM, M - i), min(BN, N - j)), np.float32)  # "registers"
            for k in range(0, K, BK):            # slide K-tiles
                a = A[i:i + BM, k:k + BK]        # A tile in "shared memory"
                b = B[k:k + BK, j:j + BN]        # B tile in "shared memory"
                loaded += a.size + b.size
                acc += a @ b                     # the MMA
            C[i:i + BM, j:j + BN] = acc          # write C tile once
    return C, loaded

rng = np.random.default_rng(0)
for M, N, K in [(512, 512, 512), (300, 200, 170)]:          # second one has ragged edges
    A = rng.standard_normal((M, K), dtype=np.float32)
    B = rng.standard_normal((K, N), dtype=np.float32)
    C, loaded = blocked_matmul(A, B)
    assert np.allclose(C, A @ B, rtol=1e-4, atol=1e-3)
    print(f"{M}x{N}x{K}: matches np.matmul, AI = {2 * M * N * K / (loaded * 4):.1f} FLOP/B")

A = rng.standard_normal((512, 512), dtype=np.float32)
for T in (8, 16, 32, 64, 128):
    _, loaded = blocked_matmul(A, A, T, T, 32)
    print(f"tile {T:3}x{T:<3}: AI = {2 * 512**3 / (loaded * 4):5.1f}  "
          f"(formula {2 * T * T / (2 * T * 4):.1f})")`,
      check: "Both asserts pass, and the AI column doubles each time the tile doubles: 2, 4, 8, 16, 32 FLOP/B for FP32 — matching 2·BM·BN / ((BM+BN)·4)."
    },
    misc: [
      "CUDA sketch of the same idea (one 32×32 tile per CTA, 32×32 threads, K a multiple of 32): __shared__ float As[32][32], Bs[32][32]; int r = threadIdx.y, c = threadIdx.x; float acc = 0; for (int k0 = 0; k0 != K; k0 += 32) { As[r][c] = A[(blockIdx.y*32 + r)*K + k0 + c]; Bs[r][c] = B[(k0 + r)*N + blockIdx.x*32 + c]; __syncthreads(); for (int k = 0; k != 32; ++k) acc += As[r][k] * Bs[k][c]; __syncthreads(); } C[(blockIdx.y*32 + r)*N + blockIdx.x*32 + c] = acc; — In a warp r is fixed and c varies, so As[r][k] is a broadcast and Bs[k][c] hits 32 different banks: conflict-free. Global loads are coalesced because c is the fastest index.",
      "This simple kernel reaches maybe 10–20% of cuBLAS. The next steps, in order: each thread computes a 4×4 or 8×8 register tile (more reuse per shared-memory load), vectorized 128-bit loads, double buffering with cp.async, then tensor cores (WMMA/mma.sync on Ampere, wgmma + TMA on Hopper). CUTLASS/CuTe (topic K6) packages exactly these layers.",
      "Interview nuance: tile AI measures reuse out of shared memory; HBM traffic also depends on L2 hit rate, which depends on CTA launch order. Kernels 'swizzle' the tile order so CTAs running at the same time share A row-panels and B column-panels.",
      "Decode GEMMs have M = batch (often 1–64), so BM can't be large and AI ≈ batch (topic H4). That is why decode is memory-bound no matter how good the tiling is, and why small-M kernels use split-K to fill 132 SMs."
    ]
  };

  // ════════════════════════ K2 · FlashAttention ════════════════════════
  const onlineState = (sc, vv, nBlocks, bs) => {
    let m = -Infinity, l = 0, O = 0, alpha = null;
    for (let b = 0; b < nBlocks; b++) {
      const blk = sc.slice(b * bs, b * bs + bs), vb = vv.slice(b * bs, b * bs + bs);
      const mn = Math.max(m, ...blk);
      alpha = Math.exp(m - mn);
      const p = blk.map(x => Math.exp(x - mn));
      l = l * alpha + p.reduce((a, c) => a + c, 0);
      O = O * alpha + p.reduce((a, c, i) => a + c * vb[i], 0);
      m = mn;
    }
    return { m, l, O, alpha };
  };

  L.K2 = {
    min: 60,
    goals: [
      "Explain why standard attention is memory-bound: the T×T score matrix goes through HBM",
      "Run the online-softmax update (m, l, O rescale) by hand on real numbers",
      "Estimate HBM bytes and score-matrix memory for standard vs FlashAttention",
      "State clearly that FlashAttention is exact, not an approximation"
    ],
    frames: [
      {
        t: "Standard attention: the T×T matrix makes round trips",
        say: "Three kernels, and two huge T×T tensors written to and read back from HBM. Press ▶.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Q, K", s: "T × d each", c: C.blue },
            { l: "S = QKᵀ", s: "kernel 1", c: C.purple },
            { l: "S in HBM", s: "T × T", c: C.red },
            { l: "softmax", s: "kernel 2", c: C.purple },
            { l: "P in HBM", s: "T × T", c: C.red },
            { l: "O = P·V", s: "kernel 3", c: C.purple },
            { l: "O", s: "T × d", c: C.green }
          ], [0, 2, 4, 6][s]);
          const rw = V.row(box);
          const c1 = V.col(rw), c2 = V.col(rw);
          V.grid(c1, 2, 8, (r, c) => ({ c: r ? C.green : C.blue, o: 0.8 }), { cell: 16, caption: "Q or V: T × d (small)" });
          V.grid(c2, 8, 8, (r, c) => s >= 1 ? { c: C.red, o: s >= 2 ? 0.9 : 0.5 } : null, { cell: 16, caption: "S / P: T × T (huge) — in HBM" });
          V.callout(box, [
            "Read Q and K from HBM (T × d each — small).",
            "Write S (T × T) to HBM. At T = 32K: 32,768² × 2 B = <b>2 GiB per head</b>.",
            "Read S back, softmax, write P (another T × T). Llama-3-8B has 32 heads → 64 GiB per layer. Doesn't even fit.",
            "Read P and V, write O. FLOPs are fine — it's the <b>4 × T² × bytes</b> of traffic that hurts."][s], s >= 2 ? "warn" : "key");
        }
      },
      {
        t: "Flash: score tiles live and die on chip",
        say: "Take one block of queries. Stream K/V blocks past it. Each S tile is computed in SRAM, used, and thrown away. Nothing T×T reaches HBM.",
        steps: 4,
        v: (box, s, V) => {
          V.grid(box, 4, 4, (r, c) => r !== 1 ? { c: C.gray, o: 0.12 } : c === s ? { c: C.yellow, t: "SRAM", b: C.orange } : c < s ? { c: C.green, o: 0.35, t: "used" } : { c: C.gray, o: 0.3 },
            { rowLabels: ["Q₀", "Q₁", "Q₂", "Q₃"], colLabels: ["K₀V₀", "K₁V₁", "K₂V₂", "K₃V₃"], cell: 52, caption: "S = Q·Kᵀ in tiles of Br × Bc. Only the yellow tile exists right now." });
          V.mem(box, [{ l: "Q₁ tile", v: 32, c: C.blue }, { l: "K₁ tile", v: 32, c: C.purple }, { l: "V₁ tile", v: 32, c: C.green }], 228,
            { unit: "KiB", title: "shared memory per SM (128 × 128 BF16 tiles; the S tile sits in registers)" });
          V.callout(box, "Step " + (s + 1) + "/4: load K" + s + ",V" + s + " → S tile = Q₁K" + s + "ᵀ → update running (m, l, O) → discard S. " + (s === 3 ? "<b>Then write O₁ once.</b> Other Q blocks run on other SMs in parallel." : ""), s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Online softmax by hand",
        say: "One query row, 6 scores in 3 blocks. Keep running max m, running sum l and running output O. When m grows, rescale the old l and O by e^(m_old − m_new).",
        steps: 4,
        v: (box, s, V) => {
          const sc = [1, 2, 4, 1, 0, 3], vv = [10, 20, 30, 40, 50, 60];
          const st = onlineState(sc, vv, s, 2);
          V.grid(box, 2, 6, (r, c) => {
            const blk = c >> 1, done = blk < s, cur = blk === s - 1;
            return { c: r ? C.green : C.purple, o: done ? 1 : 0.25, b: cur ? C.yellow : null, t: r ? "v=" + vv[c] : "s=" + sc[c] };
          }, { rowLabels: ["score", "value"], colLabels: ["blk0", "", "blk1", "", "blk2", ""], cell: 46 });
          if (s > 0) V.bars(box, sc.slice(0, 2 * s).map((x, i) => ({ l: "e^(s" + i + " − m) = e^(" + x + " − " + st.m + ")", v: Math.exp(x - st.m), c: (i >> 1) === s - 1 ? C.orange : C.gray })), { max: 1, digits: 3 });
          V.kv(box, [
            ["m (running max)", s ? "<b>" + F(st.m, 0) + "</b>" : "−∞"],
            ["rescale e^(m_old − m_new)", s <= 1 ? "— (first block)" : F(st.alpha, 4) + (st.alpha < 1 ? " ← max grew, old terms shrink" : " (max unchanged)")],
            ["l (running Σ e^(s−m))", s ? F(st.l, 4) : "0"],
            ["O (running Σ e^(s−m)·v)", s ? F(st.O, 4) : "0"],
            ["output O / l", s === 3 ? "<b>" + F(st.O / st.l, 4) + "</b>" : "…"]
          ]);
          if (s === 3) {
            const mx = Math.max(...sc), e = sc.map(x => Math.exp(x - mx)), z = e.reduce((a, b) => a + b, 0);
            V.callout(box, "Naive softmax over all 6 at once gives " + F(e.reduce((a, c, i) => a + c * vv[i], 0) / z, 4) + " — <b>identical</b>. Exact, not approximate.", "ok");
          }
        }
      },
      {
        t: "The whole loop for one query block",
        say: "This is the FlashAttention-2 forward inner loop. Everything inside the loop stays in SRAM and registers.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Load Qᵢ", s: "once, Br × d", c: C.blue },
            { l: "Load Kⱼ, Vⱼ", s: "Bc × d each", c: C.purple },
            { l: "S = QᵢKⱼᵀ", s: "tensor cores, on chip", c: C.yellow },
            { l: "m, l update", s: "row max, rescale", c: C.orange },
            { l: "O = O·α + P·Vⱼ", s: "accumulate in regs", c: C.green },
            { l: "Write Oᵢ / l", s: "once, + logsumexp", c: C.teal }
          ], s);
          V.code(box, [
            "m = -inf; l = 0; O = 0                 # per query row, in registers",
            "for j in K/V blocks:",
            "    S  = Qi @ Kj.T * scale             # Br x Bc tile, never stored",
            "    mn = max(m, rowmax(S));  a = exp(m - mn)",
            "    P  = exp(S - mn);  l = l*a + rowsum(P)",
            "    O  = O*a + P @ Vj;  m = mn",
            "store O / l  (and m + log l for the backward pass)"].join("\n"));
          V.callout(box, ["Q block stays resident for the whole loop.", "K/V blocks stream in (async copies on Hopper, topic K1 double buffering).", "Matmul on tensor cores — the S tile lives in registers.", "New max? Scale factor a = e^(m − m_new) ≤ 1.", "Old partial output is rescaled, then the new block's contribution is added.", "Divide by l once at the end. HBM saw only Q, K, V, O."][s], s === 5 ? "ok" : "key");
        }
      },
      {
        t: "Worked numbers: one Llama-3-8B layer at 8K tokens",
        say: "32 heads, head_dim 128, T = 8,192, BF16, 128-row query blocks. Same FLOPs either way — compare the bytes.",
        v: (box, s, V) => {
          const T = 8192, d = 128, h = 32, b = 2, br = 128;
          const std = h * (4 * T * d * b + 4 * T * T * b), fw = h * (2 * T * d * b + 2 * T * d * b * Math.ceil(T / br)), fi = h * 4 * T * d * b;
          const flops = 4 * T * T * d * h;
          V.bars(box, [
            { l: "standard: HBM time", v: std / BW * 1e3, c: C.red, note: F(std / 1e9, 1) + " GB" },
            { l: "flash, K/V re-read from HBM", v: fw / BW * 1e3, c: C.orange, note: F(fw / 1e9, 1) + " GB" },
            { l: "flash, K/V re-reads hit L2", v: fi / BW * 1e3, c: C.green, note: F(fi / 1e6, 0) + " MB" },
            { l: "math at 989 TFLOP/s", v: flops / 989e12 * 1e3, c: C.purple, note: F(flops / 1e12, 2) + " TFLOP" }
          ], { unit: "ms", digits: 2 });
          V.callout(box, "Standard: ~" + F(std / BW * 1e3, 1) + " ms, <b>memory-bound</b>. Flash: bytes drop below the math time, so it becomes <b>compute-bound at ~" + F(flops / 989e12 * 1e3, 1) + " ms</b>. That flip is the whole speed-up. (Causal masking halves both FLOPs and tiles.)", "ok");
        }
      },
      {
        t: "Lab: standard vs Flash, bytes and memory",
        say: "Slide sequence length and head_dim. The bar shows the score matrix that standard attention would materialize for one layer, against an 80 GB GPU.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "T", l: "Sequence length T", min: 512, max: 131072, step: 512, v: 8192 },
            { id: "d", l: "head_dim", v: 128, opts: [[64, "64"], [128, "128"], [256, "256"]] },
            { id: "h", l: "Query heads", min: 1, max: 64, step: 1, v: 32 },
            { id: "br", l: "Flash query block Br", v: 128, opts: [[64, "64"], [128, "128"], [256, "256"]] }
          ], (x, out) => {
            const T = x.T, d = Number(x.d), h = x.h, br = Number(x.br), b = 2;
            const S1 = T * T * b, std = h * (4 * T * d * b + 4 * S1);
            const fw = h * (2 * T * d * b + 2 * T * d * b * Math.ceil(T / br)), fi = h * 4 * T * d * b;
            const tc = 4 * T * T * d * h / 989e12 * 1e3, ts = std / BW * 1e3, tf = Math.max(tc, fi / BW * 1e3);
            V.kv(out, [
              ["Score matrix, one head", bytes(S1)],
              ["Score matrix, all heads (1 layer)", "<b>" + bytes(S1 * h) + "</b>"],
              ["Flash extra state (m, l in FP32)", bytes(T * h * 8)],
              ["Standard ≈ max(math, HBM)", F(Math.max(tc, ts), 2) + " ms — " + (ts > tc ? "memory-bound" : "compute-bound")],
              ["Flash ≈ max(math, HBM)", F(tf, 2) + " ms → <b>" + F(Math.max(tc, ts) / tf, 1) + "× faster</b>"]
            ]);
            V.mem(out, [{ l: "S, all heads", v: S1 * h / 1e9, c: C.red }], 80, { title: "standard attention's T×T scores for ONE layer vs H100 80 GB" });
            V.bars(out, [
              { l: "standard HBM", v: std / 1e9, c: C.red },
              { l: "flash (no L2 reuse)", v: fw / 1e9, c: C.orange },
              { l: "flash (K/V in L2)", v: fi / 1e9, c: C.green }
            ], { unit: "GB", digits: 2 });
          });
        }
      },
      {
        t: "FA1 → FA2 → FA3, and what engineers watch",
        say: "Same math, better use of the hardware each generation. And the mistakes people make in interviews.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "FA1 (2022)", c: C.blue, items: ["Tiling + online softmax", "O(T) memory, exact", "Parallel over batch × heads"] },
            { h: "FA2 (2023)", c: C.purple, items: ["Also parallel over the sequence (Q blocks)", "Fewer non-matmul FLOPs", "~2× FA1, ~70% of A100 peak"] },
            { h: "FA3 (2024, Hopper)", c: C.green, items: ["TMA async copies + wgmma", "Warp specialization: producer/consumer warps", "Overlaps softmax with matmul; FP8"] }
          ]);
          V.cmp(box, [
            { h: "✗ Common mistakes", c: C.red, items: ["Calling it an approximation — it is exact", "Saying it reduces FLOPs — it doesn't (backward even recomputes S)", "Forgetting the 1/√d scale or the causal mask in a hand-written version"] },
            { h: "✓ What engineers check", c: C.teal, items: ["Achieved TFLOP/s vs peak in Nsight", "Head_dim support (64/128/256) and dtype", "Decode uses a different kernel: split-KV (topic K3)"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "T = 16,384, BF16. How big is one head's full score matrix, in MiB?", num: 512, tol: 0.02, unit: "MiB",
        why: "16,384² × 2 B = 536,870,912 B = 512 MiB — per head, per layer. Flash never stores it." },
      { q: "During online softmax the running max goes from m = 3 to m = 5. By what factor must the old l and O be multiplied?", num: 0.1353, tol: 0.02, unit: "",
        why: "e^(m_old − m_new) = e^(3 − 5) = e^−2 ≈ 0.1353. Old terms were computed relative to max 3; re-express them relative to 5." },
      { q: "Why is FlashAttention faster although it does the same (or more) FLOPs?", opts: ["It approximates softmax", "It skips low-scoring tokens", "It avoids writing/reading the T×T matrix to HBM; attention was memory-bound", "It uses FP8 only"], a: 2,
        why: "Standard attention's cost is dominated by T² bytes of HBM traffic. Keeping tiles on chip removes that traffic, so the kernel becomes compute-bound." },
      { q: "Is FlashAttention's output equal to standard attention (up to float rounding)?", opts: ["Yes, it is exact", "No, it is a low-rank approximation", "Only for causal attention", "Only in FP32"], a: 0,
        why: "Online softmax with rescaling reproduces softmax exactly; only floating-point summation order differs." }
    ],
    build: {
      task: "Implement tiled attention with online softmax in NumPy and prove it equals naive attention.",
      steps: [
        "Write naive_attn(Q, K, V): S = QKᵀ/√d, stable softmax over rows, multiply by V.",
        "Write flash_attn with an outer loop over query blocks (Br rows) and an inner loop over K/V blocks (Bc rows).",
        "Keep per-row m, l and an accumulator; rescale them by exp(m − m_new) each block.",
        "Use T not divisible by the block sizes, and also test with large scores (×30) to check numerical stability.",
        "Bonus: add a causal mask (skip blocks fully above the diagonal; set masked scores to −inf)."
      ],
      code: `import numpy as np

def naive_attn(Q, K, V):
    S = Q @ K.T / np.sqrt(Q.shape[1])              # T x T: the matrix Flash avoids
    P = np.exp(S - S.max(axis=1, keepdims=True))
    return (P / P.sum(axis=1, keepdims=True)) @ V

def flash_attn(Q, K, V, Br=32, Bc=48):
    T, d = Q.shape
    O = np.empty((T, V.shape[1]))
    for i in range(0, T, Br):                       # one query block = one CTA
        q = Q[i:i + Br] / np.sqrt(d)
        m = np.full(len(q), -np.inf)                # running max
        l = np.zeros(len(q))                        # running sum
        acc = np.zeros((len(q), V.shape[1]))        # running output
        for j in range(0, K.shape[0], Bc):          # stream K/V blocks
            s = q @ K[j:j + Bc].T                   # Br x Bc tile ("SRAM")
            m_new = np.maximum(m, s.max(axis=1))
            alpha = np.exp(m - m_new)               # rescale factor <= 1
            p = np.exp(s - m_new[:, None])
            l = l * alpha + p.sum(axis=1)
            acc = acc * alpha[:, None] + p @ V[j:j + Bc]
            m = m_new
        O[i:i + Br] = acc / l[:, None]
    return O

rng = np.random.default_rng(0)
for scale in (1.0, 30.0):                           # 30x: huge scores, tests stability
    T, d = 300, 64
    Q, K, V = (rng.standard_normal((T, d)) * scale for _ in range(3))
    ref, out = naive_attn(Q, K, V), flash_attn(Q, K, V)
    assert np.allclose(ref, out, atol=1e-8), np.abs(ref - out).max()
    print(f"scale {scale}: max |diff| = {np.abs(ref - out).max():.2e}  OK")`,
      check: "Both asserts pass with max |diff| at float64 rounding level (≲ 1e-13). If the ×30 case overflows or fails, your rescale (alpha) is missing or applied in the wrong place."
    },
    misc: [
      "Why the T² traffic matters even though attention FLOPs are also T²: per element of S, standard attention does ~2d FLOPs of QKᵀ but moves ~8 bytes (write S, read S, write P, read P in BF16) plus softmax work. With d = 128 that is AI ≈ 32 FLOP/B on the softmax path — far below H100's 295 ridge. Flash removes those bytes.",
      "IO complexity (from the paper): standard attention needs Θ(Td + T²) HBM accesses; FlashAttention needs Θ(T²d²/M), where M is SRAM size. For d = 128 and M ≈ 100–200 KB, that is several times less — and K/V re-reads mostly hit L2 in practice.",
      "Backward pass: FA stores only O and the log-sum-exp per row (m + log l). The backward recomputes S tile-by-tile from Q and K instead of loading a saved P. It does more FLOPs and still wins, because FLOPs are cheap and HBM bytes are not.",
      "Decode is different: one query row per sequence and a long KV history, so there's little work per head. Flash-decoding splits the KV sequence across CTAs, each producing a partial (m, l, O), and merges them with the same rescale rule (topic K3). Paged attention reads K/V through a block table (topic M2).",
      "Edge cases: fully masked rows (all −inf) make m = −inf and e^(−inf − (−inf)) = NaN, so real kernels guard that case. FP8 attention (FA3) needs per-block scaling and incoherent processing to keep accuracy."
    ]
  };

  // ════════════════════════ K4 · Kernel fusion ════════════════════════
  L.K4 = {
    min: 40,
    goals: [
      "Count the HBM bytes of an unfused vs fused elementwise chain",
      "Explain why fusion wins in prefill (bytes) and in decode (launches)",
      "Know which ops are good fusion candidates and when fusion hurts"
    ],
    frames: [
      {
        t: "Unfused: every op is a round trip to HBM",
        say: "Each small kernel reads the whole tensor from HBM and writes it back. The next kernel reads it again. Press ▶ to see the fused version.",
        steps: 2,
        v: (box, s, V) => {
          V.html(box, "<b>Unfused — 3 kernels</b>");
          V.flow(box, [
            { l: "HBM", s: "x, residual", c: C.gray }, { l: "add", s: "kernel 1", c: C.blue }, { l: "HBM", s: "h", c: C.red },
            { l: "RMSNorm", s: "kernel 2", c: C.purple }, { l: "HBM", s: "y", c: C.red }, { l: "quant FP8", s: "kernel 3", c: C.orange }, { l: "HBM", s: "q", c: C.gray }
          ], s === 0 ? 6 : null);
          if (s === 1) {
            V.html(box, "<b>Fused — 1 kernel</b>");
            V.flow(box, [{ l: "HBM", s: "x, residual", c: C.gray }, { l: "add + RMSNorm + quant", s: "one kernel, values stay in registers", c: C.green }, { l: "HBM", s: "h (residual), q", c: C.gray }], 2);
          }
          V.callout(box, s === 0 ? "Red boxes are intermediates that exist only to be read back by the next kernel. Each one costs a full write + a full read of the tensor."
            : "Intermediates never leave registers. <b>bytes saved ≈ (n_ops − 1) × 2 × tensor bytes</b>, and 2 kernel launches disappear.", s ? "ok" : "warn");
        }
      },
      {
        t: "Count the bytes: Llama-3-8B prefill, 8,192 tokens",
        say: "Hidden state = 8,192 × 4,096 × 2 B = 64 MiB. Count every read and write, in units of that tensor (S).",
        v: (box, s, V) => {
          const S = 8192 * 4096 * 2;
          V.kv(box, [
            ["add", "read x, read r, write h = <b>3 S</b>"],
            ["RMSNorm", "read h, write y = <b>2 S</b> (weight vector: 8 KB, ignore)"],
            ["quant → FP8", "read y, write q (1 B/elem) = <b>1.5 S</b>"],
            ["unfused total", "6.5 S = " + F(6.5 * S / 1e6, 0) + " MB → <b>" + F(6.5 * S / BW * 1e6, 0) + " µs</b> at 3.35 TB/s"],
            ["fused total", "read x, r; write h, q = 3.5 S = " + F(3.5 * S / 1e6, 0) + " MB → <b>" + F(3.5 * S / BW * 1e6, 0) + " µs</b>"]
          ]);
          V.bars(box, [{ l: "unfused (3 kernels)", v: 6.5 * S / 1e6, c: C.red }, { l: "fused (1 kernel)", v: 3.5 * S / 1e6, c: C.green }], { unit: "MB" });
          V.callout(box, "Saved 3 S here (the rule of thumb says 4 S; the fused kernel must still write h, the residual stream for the next layer). × 2 norms per layer × 32 layers ≈ " + F(2 * 32 * 3 * S / 1e9, 1) + " GB less traffic per prefill.", "ok");
        }
      },
      {
        t: "Same work on a timeline",
        say: "Memory-bound kernels take time ∝ bytes. Add a few µs of launch/ramp per kernel and the fused version wins twice.",
        steps: 2,
        v: (box, s, V) => {
          const S = 8192 * 4096 * 2, o = 4, us = k => k * S / BW * 1e6;
          const items = [];
          let x = 0;
          [["add", 3, C.blue], ["norm", 2, C.purple], ["quant", 1.5, C.orange]].forEach(k => {
            items.push({ lane: "unfused", x, w: o, c: C.gray, o: 0.4 }); x += o;
            items.push({ lane: "unfused", x, w: us(k[1]), l: k[0] + " " + F(us(k[1]), 0) + "µs", c: k[2] }); x += us(k[1]);
          });
          const tu = x;
          if (s === 1) { items.push({ lane: "fused", x: 0, w: o, c: C.gray, o: 0.4 }); items.push({ lane: "fused", x: o, w: us(3.5), l: "add+norm+quant " + F(us(3.5), 0) + "µs", c: C.green }); }
          V.gantt(box, ["unfused", "fused"], items, { T: tu * 1.05, unit: "µs", marks: s ? [{ x: o + us(3.5), l: "fused done", c: C.green }, { x: tu, l: "unfused", c: C.red }] : [{ x: tu, l: "unfused done", c: C.red }] });
          V.callout(box, s === 0 ? "Gray = launch + ramp-up (~4 µs each). Colored = HBM-bound work." : "Fused: " + F(o + us(3.5), 0) + " µs vs " + F(tu, 0) + " µs → " + F(tu / (o + us(3.5)), 2) + "× faster on this chain.", s ? "ok" : "key");
        }
      },
      {
        t: "Decode: launches, not bytes, dominate",
        say: "At decode the tensor is tiny (batch × d_model). Moving it takes nanoseconds; launching the kernel takes microseconds (topic H6).",
        v: (box, s, V) => {
          const S = 32 * 4096 * 2;
          V.bars(box, [
            { l: "HBM time of one op (32 tok)", v: 2 * S / BW * 1e6, c: C.green, note: bytes(S) + " tensor" },
            { l: "kernel launch overhead", v: 4, c: C.red }
          ], { unit: "µs", digits: 2 });
          V.bars(box, [
            { l: "unfused: 32 layers × 8 small ops", v: 256 * 4 / 1000, c: C.red, note: "256 launches" },
            { l: "fused: 32 layers × 3", v: 96 * 4 / 1000, c: C.green, note: "96 launches" }
          ], { unit: "ms per token", digits: 2 });
          V.callout(box, "A 32-token decode step moves just " + bytes(S) + " per elementwise op (" + F(2 * S / BW * 1e6, 2) + " µs). Fusion here saves <b>launches</b> — and CUDA Graphs (H6) remove most of what's left.");
        }
      },
      {
        t: "Lab: how much does fusing save?",
        say: "Choose how many elementwise ops to fuse and the tensor size. Small tensors are launch-bound; big ones are bandwidth-bound.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "n", l: "Elementwise ops in the chain", min: 1, max: 8, step: 1, v: 3 },
            { id: "tok", l: "Tokens in the batch", min: 1, max: 16384, step: 1, v: 8192 },
            { id: "d", l: "Hidden size", v: 4096, opts: [[2048, "2048 (1B)"], [4096, "4096 (Llama-3-8B)"], [8192, "8192 (Llama-3-70B)"]] },
            { id: "o", l: "Fixed cost per kernel (µs)", min: 1, max: 10, step: 0.5, v: 4 }
          ], (x, out) => {
            const S = x.tok * Number(x.d) * 2, k = 2 * S / BW * 1e6;
            const bu = x.n * 2 * S, bf = 2 * S, tu = x.n * (k + x.o), tf = k + x.o;
            V.kv(out, [
              ["Tensor size (BF16)", bytes(S)],
              ["HBM bytes unfused / fused", bytes(bu) + " / " + bytes(bf) + " (saved " + bytes(bu - bf) + ")"],
              ["Time unfused / fused", tUs(tu) + " / " + tUs(tf) + " → <b>" + F(tu / tf, 2) + "×</b>"],
              ["Launches saved", String(x.n - 1)],
              ["Regime", k > x.o ? "bandwidth-bound: fusion saves bytes" : "launch-bound: fusion saves launches (and graphs help)"]
            ]);
            const items = [];
            let t = 0;
            for (let i = 0; i < x.n; i++) {
              items.push({ lane: "unfused", x: t, w: x.o, c: C.gray, o: 0.4 }); t += x.o;
              items.push({ lane: "unfused", x: t, w: k, l: "op" + (i + 1), c: [C.blue, C.purple, C.orange, C.teal][i % 4] }); t += k;
            }
            items.push({ lane: "fused", x: 0, w: x.o, c: C.gray, o: 0.4 }, { lane: "fused", x: x.o, w: k, l: "fused", c: C.green });
            V.gantt(out, ["unfused", "fused"], items, { T: tu * 1.02, unit: "µs" });
            V.bars(out, [{ l: "unfused bytes", v: bu / 1e6, c: C.red }, { l: "fused bytes", v: bf / 1e6, c: C.green }], { unit: "MB", digits: 2 });
          });
        }
      },
      {
        t: "What to fuse — and what not to",
        say: "Fuse memory-bound neighbours. Be careful fusing into compute-bound kernels: extra registers can lower occupancy.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "✓ Classic LLM fusions", c: C.green, items: ["residual add + RMSNorm (+ FP8 quant)", "SiLU(gate) × up in the MLP", "RoPE into the QKV projection epilogue", "bias / activation / quant in the GEMM epilogue", "softmax + scale + mask inside attention (K2)"] },
            { h: "✗ Where fusion hurts", c: C.red, items: ["Adding work to a compute-bound GEMM main loop", "More live values → register spills, lower occupancy", "Fusing reductions that need a different parallel layout", "Giant hand-fused kernels nobody can maintain"] },
            { h: "Who does it for you", c: C.blue, items: ["torch.compile / Inductor generates fused Triton (K7)", "vLLM / TRT-LLM ship hand-fused CUDA kernels", "CUTLASS epilogue visitor trees"] }
          ]);
          V.bars(box, [{ l: "elementwise op (AI ≈ 0.25–1)", v: 0.5, c: C.green, note: "memory-bound → fuse" }, { l: "big GEMM (AI ≫ 295)", v: 1000, c: C.purple, note: "compute-bound → epilogue only" }], { unit: "FLOP/B", max: 1000, digits: 1 });
        }
      }
    ],
    quiz: [
      { q: "Four elementwise ops run on a 100 MB tensor; unfused, each reads and writes it once. Fusing them into one kernel (one read, one write) saves how many MB of HBM traffic?", num: 600, tol: 0.01, unit: "MB",
        why: "(n − 1) × 2 × S = 3 × 2 × 100 MB = 600 MB. Unfused = 800 MB, fused = 200 MB." },
      { q: "How long does moving those 600 MB take on an H100 (3.35 TB/s), in µs?", num: 179, tol: 0.03, unit: "µs",
        why: "600e6 / 3.35e12 s ≈ 179 µs — saved on every call of that chain." },
      { q: "Why does fusion help memory-bound operations most?", opts: ["It reduces FLOPs", "Their cost is bytes moved; fusion keeps intermediates in registers so the HBM round trips disappear", "It increases clock speed", "It improves numerical accuracy"], a: 1,
        why: "Memory-bound kernels are paid in bytes. Removing write-then-read of intermediates removes most of the bytes." },
      { q: "In batch-8 decode, fusing add + RMSNorm mainly saves…", opts: ["HBM bandwidth", "Kernel launches / per-kernel fixed overhead", "Tensor-core FLOPs", "KV cache memory"], a: 1,
        why: "8 × 4096 × 2 B = 64 KiB moves in ~0.04 µs; launch overhead is several µs. Fusion (and CUDA Graphs) attack the fixed cost." }
    ],
    build: {
      task: "Write a fused residual-add + RMSNorm kernel in Triton and measure it against the unfused PyTorch chain. Needs an NVIDIA/AMD GPU and `pip install triton` (bundled with recent PyTorch).",
      steps: [
        "One program per row (token). Load x and residual once, add in FP32 registers.",
        "Store h (the new residual) — the next layer needs it.",
        "Compute rms = sqrt(mean(h²) + eps), multiply by the weight, store y.",
        "Check against the unfused PyTorch reference with torch.allclose.",
        "Benchmark both with triton.testing.do_bench and report GB/s = bytes moved / time."
      ],
      code: `import torch, triton, triton.language as tl

@triton.jit
def add_rmsnorm(x_ptr, r_ptr, w_ptr, h_ptr, y_ptr, D, eps, BLOCK: tl.constexpr):
    row = tl.program_id(0)
    offs = tl.arange(0, BLOCK)
    mask = offs < D
    x = tl.load(x_ptr + row * D + offs, mask=mask, other=0.0).to(tl.float32)
    r = tl.load(r_ptr + row * D + offs, mask=mask, other=0.0).to(tl.float32)
    h = x + r                                               # stays in registers
    tl.store(h_ptr + row * D + offs, h.to(h_ptr.dtype.element_ty), mask=mask)
    rms = tl.sqrt(tl.sum(h * h, axis=0) / D + eps)
    w = tl.load(w_ptr + offs, mask=mask, other=0.0).to(tl.float32)
    tl.store(y_ptr + row * D + offs, (h / rms * w).to(y_ptr.dtype.element_ty), mask=mask)

def fused(x, r, w, eps=1e-6):
    T, D = x.shape
    h, y = torch.empty_like(x), torch.empty_like(x)
    add_rmsnorm[(T,)](x, r, w, h, y, D, eps, BLOCK=triton.next_power_of_2(D))
    return h, y

def unfused(x, r, w, eps=1e-6):                             # several kernels
    h = x + r
    hf = h.float()
    y = (hf * torch.rsqrt(hf.pow(2).mean(-1, keepdim=True) + eps) * w.float()).to(x.dtype)
    return h, y

T, D = 8192, 4096
x, r = (torch.randn(T, D, device="cuda", dtype=torch.bfloat16) for _ in range(2))
w = torch.rand(D, device="cuda", dtype=torch.bfloat16)
(h1, y1), (h2, y2) = fused(x, r, w), unfused(x, r, w)
assert torch.equal(h1, h2) and torch.allclose(y1.float(), y2.float(), atol=2e-2, rtol=2e-2)
moved = 4 * T * D * 2                                       # read x, r; write h, y
for name, fn in [("fused", fused), ("unfused", unfused)]:
    ms = triton.testing.do_bench(lambda: fn(x, r, w))
    print(f"{name:8} {ms * 1e3:7.1f} us  effective {moved / ms / 1e6:6.0f} GB/s")`,
      check: "The assert passes. The fused kernel should be clearly faster and reach a large fraction of HBM bandwidth (H100: well above 2,000 GB/s effective); the unfused chain's 'effective' GB/s is much lower because it really moves more bytes."
    },
    misc: [
      "Rule of thumb vs exact count: 'saved ≈ (n − 1) × 2 × S' assumes a pure chain where each op reads one tensor and writes one. Real chains have extra inputs (residual, weights) and some intermediates must still be written (the residual stream), so always do the explicit byte table like frame 2.",
      "Fusion also reduces the memory footprint: intermediates that never exist don't need allocation, which matters for activation memory in prefill (topic M7).",
      "Epilogue fusion: a GEMM's output tile is in registers at the end of the main loop (topic K1). Applying bias, activation, residual add or FP8 quantization there is almost free — the tile is written once in its final form.",
      "Vertical vs horizontal fusion: vertical = a producer-consumer chain (add → norm). Horizontal = independent ops on the same input merged into one launch (e.g., Q, K, V projections as one GEMM with concatenated weights). Both cut launches; vertical also cuts bytes.",
      "Profiling: in Nsight Systems, count kernels per decode step and look for gaps between them; in Nsight Compute, check 'DRAM throughput %' — a memory-bound fused kernel should be near 80–90% of peak bandwidth."
    ]
  };

  // ════════════════════════ K5 · Triton ════════════════════════
  L.K5 = {
    min: 50,
    goals: [
      "Explain Triton's model: one program instance per block of data, not per thread",
      "Read and write a kernel with program_id, tl.arange, masks, tl.load and tl.store",
      "Compute how many programs a launch grid creates and how many lanes are masked",
      "Know what @triton.autotune tunes and why"
    ],
    frames: [
      {
        t: "Think in blocks, not threads",
        say: "In CUDA you write what ONE thread does. In Triton you write what ONE program does to a whole BLOCK of data; the compiler maps it to threads.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "@triton.jit", s: "Python function", c: C.yellow },
            { l: "Triton IR", s: "block-level ops", c: C.orange },
            { l: "TritonGPU IR", s: "layouts, warps, smem", c: C.purple },
            { l: "LLVM IR", s: "", c: C.blue },
            { l: "PTX / AMDGCN", s: "→ cubin / hsaco", c: C.green }
          ], s);
          V.callout(box, ["You write NumPy-like code on blocks (tl.tensor). JIT-compiled on first call for each new set of constexpr values.",
            "The compiler sees whole-block loads, dots and reductions.",
            "It picks thread layouts, coalescing, shared-memory staging and software pipelining (num_stages).",
            "Standard LLVM backend…",
            "…to NVIDIA or AMD machine code. Same source, both vendors."][s]);
          V.cmp(box, [
            { h: "CUDA C++", c: C.blue, items: ["You: threads, warps, shared memory, syncs", "Max control, max effort", "CUTLASS for the hardest cases (K6)"] },
            { h: "Triton", c: C.yellow, items: ["You: programs over blocks, masks", "Compiler: threads, smem, coalescing", "Used by torch.compile and vLLM (K7)"] }
          ]);
        }
      },
      {
        t: "Grid → programs → blocks of the data",
        say: "N = 20 elements, BLOCK = 8 → grid = cdiv(20, 8) = 3 programs. Press ▶ to step through the program IDs.",
        steps: 3,
        v: (box, s, V) => {
          const N = 20, B = 8, cols = [C.blue, C.purple, C.orange];
          V.grid(box, 3, 8, (r, c) => {
            const off = r * B + c, masked = off >= N;
            return { c: masked ? C.red : cols[r], o: r === s ? 1 : 0.25, t: masked ? "✗" : String(off), b: r === s ? C.yellow : null };
          }, { rowLabels: ["pid 0", "pid 1", "pid 2"], cell: 34, caption: "each row = one program instance, each cell = one lane of tl.arange(0, BLOCK)" });
          const active = Math.min(B, N - s * B);
          V.kv(box, [
            ["pid = tl.program_id(0)", String(s)],
            ["offs = pid*BLOCK + tl.arange(0, BLOCK)", "[" + (s * B) + " … " + (s * B + B - 1) + "]"],
            ["mask = offs < N", active + " true, " + (B - active) + " false"]
          ]);
          if (s === 2) V.callout(box, "The last block runs past the end. The mask turns those 4 lanes off: masked loads return <code>other</code>, masked stores do nothing.", "warn");
        }
      },
      {
        t: "Vector add, line by line",
        say: "Six lines of kernel. Every Triton kernel follows the same shape: where am I → which offsets → mask → load → compute → store.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "program_id", s: "which block?", c: C.yellow },
            { l: "offsets", s: "pid·BLOCK + arange", c: C.orange },
            { l: "mask", s: "offs < n", c: C.red },
            { l: "tl.load", s: "x, y (masked)", c: C.blue },
            { l: "compute", s: "x + y", c: C.purple },
            { l: "tl.store", s: "out (masked)", c: C.green }
          ], s);
          V.code(box, [
            "@triton.jit",
            "def add_kernel(x_ptr, y_ptr, out_ptr, n, BLOCK: tl.constexpr):",
            "    pid  = tl.program_id(axis=0)                  # 1",
            "    offs = pid * BLOCK + tl.arange(0, BLOCK)      # 2  (BLOCK: power of 2)",
            "    mask = offs < n                               # 3",
            "    x = tl.load(x_ptr + offs, mask=mask)          # 4  pointer + vector of offsets",
            "    y = tl.load(y_ptr + offs, mask=mask)",
            "    tl.store(out_ptr + offs, x + y, mask=mask)    # 5, 6",
            "",
            "grid = lambda meta: (triton.cdiv(n, meta['BLOCK']),)",
            "add_kernel[grid](x, y, out, n, BLOCK=1024)        # tensors become pointers"].join("\n"));
        }
      },
      {
        t: "Fused softmax: one program per row",
        say: "Row of 5 values, BLOCK = 8 (next power of 2). Masked lanes load −∞ so they vanish after exp. The row never leaves registers.",
        steps: 4,
        v: (box, s, V) => {
          const x = [2, 1, 0.1, 3, -1], B = 8, mx = Math.max(...x), e = x.map(v => Math.exp(v - mx)), z = e.reduce((a, b) => a + b, 0);
          const rows = [x, x.map(v => v - mx), e, e.map(v => v / z)];
          const pad = ["−∞", "−∞", "0", "0"];
          V.grid(box, s + 1, B, (r, c) => c >= x.length ? { c: C.gray, o: 0.4, t: pad[r] } : { c: [C.blue, C.purple, C.orange, C.green][r], o: 0.4 + 0.6 * Math.min(1, Math.abs(rows[r][c]) / (r === 1 ? 4 : r === 0 ? 3 : 1)), t: F(rows[r][c], 2) },
            { rowLabels: ["tl.load(other=−∞)", "x − tl.max(x)", "tl.exp", "÷ tl.sum"].slice(0, s + 1), cell: 46 });
          V.callout(box, ["Load the row; lanes 5–7 are masked and get −∞.", "Subtract the row max (" + mx + ") for stability — −∞ stays −∞.", "exp: masked lanes become exactly 0, so they don't change the sum (" + F(z, 3) + ").",
            "Divide and store with the same mask. 1 read + 1 write of the row — vs 3+ kernels unfused (topic K4)."][s], s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Autotune: let the machine pick the config",
        say: "The best BLOCK sizes, num_warps and num_stages depend on shapes and GPU. @triton.autotune benchmarks a list of configs once per key and caches the winner.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "BM64 BN64 BK32 w4 s3", v: 0.61, c: C.gray },
            { l: "BM128 BN64 BK32 w4 s4", v: 0.42, c: C.blue },
            { l: "BM128 BN128 BK64 w8 s3", v: 0.33, c: C.green, note: "winner" },
            { l: "BM256 BN128 BK64 w8 s4", v: 0.58, c: C.red, note: "smem → low occupancy" }
          ], { unit: "ms", digits: 2 });
          V.html(box, "<small>Illustrative timings for a 4096³ BF16 matmul; your numbers will differ — that's the point of tuning.</small>");
          V.code(box, [
            "@triton.autotune(configs=[",
            "    triton.Config({'BM': 128, 'BN': 128, 'BK': 64}, num_warps=8, num_stages=3),",
            "    triton.Config({'BM': 64,  'BN': 64,  'BK': 32}, num_warps=4, num_stages=3),",
            "], key=['M', 'N', 'K'])          # re-tune when these change",
            "@triton.jit",
            "def matmul_kernel(a_ptr, b_ptr, c_ptr, M, N, K, ..., BM: tl.constexpr, BN: tl.constexpr, BK: tl.constexpr): ..."].join("\n"));
        }
      },
      {
        t: "Lab: programs and masked lanes",
        say: "Pick N and BLOCK. See how many programs launch, how full the last block is, and how many waves that is on 132 SMs.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "N", l: "N (elements)", min: 1, max: 100000, step: 1, v: 10000 },
            { id: "B", l: "BLOCK (power of 2)", v: 1024, opts: [[64, "64"], [128, "128"], [256, "256"], [512, "512"], [1024, "1024"], [2048, "2048"], [4096, "4096"]] }
          ], (x, out) => {
            const B = Number(x.B), P = Math.ceil(x.N / B), last = x.N - (P - 1) * B, masked = P * B - x.N;
            V.kv(out, [
              ["grid = cdiv(N, BLOCK)", "<b>" + F(P, 0) + "</b> programs"],
              ["Last program: active / masked lanes", F(last, 0) + " / <b>" + F(masked, 0) + "</b>"],
              ["Lane efficiency", F(100 * x.N / (P * B), 1) + "%"],
              ["Waves if 1 program per SM", F(Math.ceil(P / 132), 0) + " (" + F(P / 132, 2) + " exact)"]
            ]);
            const show = Math.min(P, 120);
            V.grid(out, Math.ceil(show / 30), 30, (r, c) => {
              const i = r * 30 + c;
              return i >= show ? null : i === P - 1 ? { c: C.orange, t: "L" } : { c: C.blue, o: 0.7 };
            }, { cell: 14, gap: 2, caption: P > 120 ? "first 120 of " + F(P, 0) + " programs" : "all programs (L = last, partially masked)" });
            V.mem(out, [{ l: "active", v: last, c: C.green }, { l: "masked", v: masked, c: C.red }], B, { unit: "lanes", title: "last program's lanes" });
          });
        }
      },
      {
        t: "Common mistakes",
        say: "Most Triton bugs are about masks, offsets and recompiles. These are the ones reviewers catch.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Masks & offsets", c: C.red, items: ["Forgetting mask → out-of-bounds read/write", "tl.arange size must be a power of 2", "Row offset = row × <b>stride</b>, not × n_cols", "int32 offsets overflow past 2³¹ elements"] },
            { h: "Compile & tune", c: C.orange, items: ["Every new constexpr value = new compile", "Autotune key too broad → tuning on every shape", "First call includes compile time — warm up before timing"] },
            { h: "Naming", c: C.purple, items: ["Triton (OpenAI language) ≠ Triton Inference Server (NVIDIA serving product)"] }
          ]);
          V.grid(box, 1, 12, (r, c) => c < 10 ? { c: C.green, t: String(c) } : { c: C.red, t: "OOB" }, { cell: 30, caption: "no mask: lanes 10, 11 read past the end of a 10-element tensor" });
        }
      }
    ],
    quiz: [
      { q: "N = 10,000 and BLOCK = 1,024. How many lanes are masked off in the last program?", num: 240, tol: 0.001, unit: "lanes",
        why: "cdiv(10000, 1024) = 10 programs → 10,240 lanes; 10,240 − 10,000 = 240 masked." },
      { q: "What does tl.program_id(0) give you?", opts: ["The thread index inside a warp", "The index of this program instance along grid axis 0", "The SM number", "The CUDA stream id"], a: 1,
        why: "Each program instance processes one block; program_id tells it which block. Threads are hidden by the compiler." },
      { q: "Why pass other=-float('inf') to tl.load in a softmax kernel?", opts: ["Speed", "So masked lanes don't affect the max, and become 0 after exp", "To avoid compiling twice", "It is required for every load"], a: 1,
        why: "−∞ never wins the max and exp(−∞) = 0, so padding lanes contribute nothing to the sum." },
      { q: "Which statement about Triton is true?", opts: ["It is NVIDIA's model-serving server", "It compiles block-level Python kernels to NVIDIA and AMD GPUs", "It only runs on CPUs", "It replaces cuBLAS for every GEMM"], a: 1,
        why: "The Triton language (OpenAI) targets NVIDIA and AMD; Triton Inference Server is an unrelated NVIDIA product." }
    ],
    build: {
      task: "Write a fused row-softmax in Triton and verify it against a NumPy reference. Needs a GPU and `pip install triton` (ships with recent PyTorch).",
      steps: [
        "One program per row: grid = (n_rows,).",
        "BLOCK = next_power_of_2(n_cols); mask lanes ≥ n_cols and load them as −∞.",
        "Subtract the max, exp, divide by the sum — all in registers — then store with the mask.",
        "Use strides so non-contiguous rows still work; test an odd shape like 1823 × 781.",
        "Compare to NumPy with np.allclose, then time against torch.softmax with triton.testing.do_bench."
      ],
      code: `import numpy as np, torch, triton, triton.language as tl

@triton.jit
def softmax_kernel(out_ptr, in_ptr, in_stride, out_stride, n_cols, BLOCK: tl.constexpr):
    row = tl.program_id(0)                         # one program = one row
    offs = tl.arange(0, BLOCK)
    mask = offs < n_cols
    x = tl.load(in_ptr + row * in_stride + offs, mask=mask, other=-float("inf"))
    x = x.to(tl.float32)
    x = x - tl.max(x, axis=0)                      # numerically stable
    num = tl.exp(x)                                # masked lanes -> 0
    y = num / tl.sum(num, axis=0)
    tl.store(out_ptr + row * out_stride + offs, y.to(out_ptr.dtype.element_ty), mask=mask)

def softmax(x):
    n_rows, n_cols = x.shape
    y = torch.empty_like(x)
    BLOCK = triton.next_power_of_2(n_cols)
    softmax_kernel[(n_rows,)](y, x, x.stride(0), y.stride(0), n_cols, BLOCK=BLOCK,
                              num_warps=8 if BLOCK >= 2048 else 4)
    return y

def softmax_ref(a):                                # NumPy reference
    e = np.exp(a - a.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)

x = torch.randn(1823, 781, device="cuda")
y = softmax(x)
assert np.allclose(y.cpu().numpy(), softmax_ref(x.cpu().numpy()), atol=1e-6)
xs = torch.randn(512, 2000, device="cuda")[:, :1500]   # non-contiguous rows
assert np.allclose(softmax(xs).cpu().numpy(), softmax_ref(xs.cpu().numpy()), atol=1e-6)
for name, fn in [("triton", softmax), ("torch", lambda t: torch.softmax(t, -1))]:
    print(name, f"{triton.testing.do_bench(lambda: fn(x)) * 1e3:.1f} us")`,
      check: "Both asserts pass (including the strided slice), and the Triton kernel's time is in the same ballpark as torch.softmax. Without a GPU, run softmax_ref alone and reason through the kernel with the frame-4 picture."
    },
    misc: [
      "What the compiler does for you: it assigns each block element to threads with a 'blocked layout', vectorizes and coalesces global loads, stages tl.dot operands through shared memory (swizzled to avoid bank conflicts), inserts barriers, and software-pipelines loops (num_stages). On Hopper it can use TMA and wgmma. You still choose the algorithm and the block shapes.",
      "Grids can be 1D, 2D or 3D; tl.program_id(1) gives the second axis. A matmul kernel usually uses a 1D grid and computes (pid_m, pid_n) itself with 'grouped ordering', so programs running together share A/B tiles in L2 — the same swizzling idea as topic K1.",
      "tl.constexpr arguments are baked into the compiled binary (so BLOCK can size tl.arange). Each distinct value compiles a new variant; Triton caches binaries on disk (~/.triton/cache).",
      "Debugging: TRITON_INTERPRET=1 runs kernels on the CPU with NumPy semantics, so you can print and use pdb. Inspect generated code via the compiled kernel's .asm dict ('ttir', 'ttgir', 'llir', 'ptx').",
      "Limits: Triton is excellent for fused elementwise, reductions, attention and GEMM variants. For the last 10–20% on Hopper GEMMs (warp specialization, cluster TMA multicast) hand-written CUTLASS/CuTe (topic K6) or newer DSLs still win."
    ]
  };

  // ════════════════════════ K8 · Python ↔ C++ ↔ CUDA boundary ════════════════════════
  L.K8 = {
    min: 50,
    goals: [
      "Trace a call from Python through the dispatcher to a kernel on the current CUDA stream",
      "Use strides to explain why non-contiguous tensors break naive kernels",
      "List the checks (device, dtype, layout, stream) every custom op must do",
      "Estimate when per-call CPU overhead makes a model CPU-bound"
    ],
    frames: [
      {
        t: "One call crosses four layers",
        say: "torch.ops.myops.scale_add(x, y) looks like one Python call. Press ▶ to follow it down to the GPU, with rough CPU cost per hop.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Python", s: "torch.ops.myops.scale_add", c: C.yellow },
            { l: "Binding", s: "pybind11 / torch.library", c: C.orange },
            { l: "Dispatcher", s: "keys: CUDA, Autograd…", c: C.purple },
            { l: "C++ op", s: "checks, stream, launch", c: C.blue },
            { l: "GPU kernel", s: "runs async on stream", c: C.green }
          ], s);
          V.bars(box, [
            { l: "Python frame + arg parsing", v: 1.5, c: C.yellow },
            { l: "binding / unboxing", v: 0.5, c: C.orange },
            { l: "dispatcher", v: 0.5, c: C.purple },
            { l: "checks + cudaLaunchKernel", v: 3, c: C.blue }
          ].slice(0, Math.min(s + 1, 4)), { unit: "µs (rough)", digits: 1, max: 3.5 });
          V.callout(box, ["Python interpreter: look up the op, parse arguments.", "Python objects → C++ types (at::Tensor, double).", "The dispatcher picks the implementation from the tensors' dispatch keys (device, autograd, …).",
            "Your C++ validates inputs, gets the current stream and launches. Returns immediately.", "The kernel runs later, asynchronously. Total CPU cost ≈ <b>5 µs per call</b>, whatever the kernel size."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "A tensor is pointer + shape + strides",
        say: "The same 12 numbers in memory can be viewed many ways. offset = Σ index × stride. Press ▶ to transpose without copying.",
        steps: 3,
        v: (box, s, V) => {
          const rw = V.row(box);
          const a = V.col(rw), b = V.col(rw);
          V.grid(a, 1, 12, (r, c) => ({ c: C.gray, o: 0.5 + c / 24, t: String(c) }), { cell: 26, caption: "storage (data_ptr): 12 contiguous floats" });
          if (s === 0) {
            V.grid(b, 3, 4, (r, c) => ({ c: C.blue, o: 0.8, t: String(r * 4 + c) }), { cell: 34, caption: "x: shape (3,4), strides (4,1) → contiguous" });
            V.callout(box, "x[1][2] → 1·4 + 2·1 = offset 6. Walking a row = walking memory. is_contiguous() = true.");
          } else if (s === 1) {
            V.grid(b, 4, 3, (r, c) => ({ c: C.orange, o: 0.8, t: String(r + c * 4) }), { cell: 34, caption: "x.t(): shape (4,3), strides (1,4) → same storage, NOT contiguous" });
            V.callout(box, "x.t()[2][1] → 2·1 + 1·4 = offset 6 (same element). Rows now jump by 4 in memory. data_ptr is unchanged.");
          } else {
            V.grid(b, 4, 3, (r, c) => { const ok = r * 3 + c === r + c * 4; return { c: ok ? C.green : C.red, o: 0.85, t: String(r * 3 + c), title: "true offset " + (r + c * 4) }; },
              { cell: 34, caption: "a kernel that assumes row-major reads offset r·3 + c — red = wrong element" });
            V.callout(box, "Passing x.t() to a kernel that assumes contiguous rows silently reads the <b>wrong data</b>. Fix: call .contiguous() (a copy) or use the strides in the kernel.", "warn");
          }
        }
      },
      {
        t: "The checks every custom op does",
        say: "Bad inputs should fail loudly at the boundary, not corrupt memory inside a kernel. Step through the guard chain.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "device", s: "x.is_cuda()", c: C.red },
            { l: "dtype", s: "== kFloat / kBFloat16", c: C.orange },
            { l: "shape", s: "sizes match", c: C.yellow },
            { l: "layout", s: "contiguous or stride-aware", c: C.purple },
            { l: "stream + device guard", s: "then launch", c: C.green }
          ], s);
          V.code(box, [
            "TORCH_CHECK(x.is_cuda(), \"x must be a CUDA tensor\");",
            "TORCH_CHECK(x.scalar_type() == at::kFloat, \"x must be float32\");",
            "TORCH_CHECK(x.sizes() == y.sizes(), \"shape mismatch\");",
            "auto xc = x.contiguous();            // no-op if already contiguous",
            "const c10::cuda::OptionalCUDAGuard guard(x.device());",
            "auto stream = at::cuda::getCurrentCUDAStream();",
            "kernel<<<grid, block, 0, stream>>>(xc.data_ptr<float>(), ...);",
            "C10_CUDA_KERNEL_LAUNCH_CHECK();"].join("\n"));
          V.callout(box, ["A CPU pointer passed to a kernel = illegal memory access, reported later at a random spot.", "data_ptr<float>() on a BF16 tensor reinterprets bits → garbage.", "Mismatched sizes → out-of-bounds reads.",
            ".contiguous() copies only when needed; or pass strides into the kernel.", "Guard makes the tensor's GPU current; launch on PyTorch's current stream, then check for launch errors."][s], s === 4 ? "ok" : "warn");
        }
      },
      {
        t: "Streams: launch where PyTorch is launching",
        say: "PyTorch may be using a non-default stream. Launching on the legacy default stream silently serializes with everything else.",
        steps: 2,
        v: (box, s, V) => {
          const lanes = ["stream A (current)", "stream B (copy)", "legacy default"];
          const items = s === 0
            ? [{ lane: 0, x: 0, w: 3, l: "gemm", c: C.purple }, { lane: 2, x: 3, w: 2, l: "my_op", c: C.red }, { lane: 1, x: 5, w: 4, l: "H2D copy", c: C.teal }]
            : [{ lane: 0, x: 0, w: 3, l: "gemm", c: C.purple }, { lane: 0, x: 3, w: 2, l: "my_op", c: C.green }, { lane: 1, x: 0, w: 4, l: "H2D copy", c: C.teal }];
          V.gantt(box, lanes, items, { T: 10, tick: 1, unit: "ms", marks: [{ x: s ? 5 : 9, l: "done", c: s ? C.green : C.red }] });
          V.callout(box, s === 0
            ? "✗ my_op on the default stream: it waits for ALL other (blocking) streams, and work queued after it waits too. The copy that should overlap now runs last: 9 ms."
            : "✓ at::cuda::getCurrentCUDAStream(): my_op is ordered after gemm on the same stream, and the copy overlaps. 5 ms. Also works inside torch.cuda.stream(...) and CUDA Graph capture.", s ? "ok" : "warn");
        }
      },
      {
        t: "The GIL: release it for long C++ work",
        say: "Only one Python thread runs at a time while holding the GIL. If your C++ does long CPU work without releasing it, every other Python thread stalls.",
        steps: 2,
        v: (box, s, V) => {
          const items = [{ lane: 0, x: 0, w: 6, l: "my_op C++ (CPU work)", c: C.blue }];
          if (s === 0) items.push({ lane: 1, x: 0, w: 6, l: "waiting for GIL", c: C.gray, o: 0.35 }, { lane: 1, x: 6, w: 2, l: "sched", c: C.purple });
          else items.push({ lane: 1, x: 0, w: 2, l: "sched", c: C.purple }, { lane: 1, x: 2, w: 2, l: "tokenize", c: C.teal }, { lane: 1, x: 4, w: 2, l: "sched", c: C.purple });
          V.gantt(box, ["thread 1 (calls op)", "thread 2 (server loop)"], items, { T: 9, tick: 1, unit: "ms" });
          V.callout(box, s === 0 ? "GIL held for 6 ms → the server's scheduler and tokenizer thread are frozen."
            : "<code>py::gil_scoped_release release;</code> around the C++ work (don't touch Python objects inside). Kernel launches are short, so this matters for CPU-heavy ops, blocking syncs and I/O.", s ? "ok" : "warn");
        }
      },
      {
        t: "Worked example: when the CPU becomes the bottleneck",
        say: "Batch-1 decode on H100. GPU time per token ≈ weight bytes ÷ 3.35 TB/s. CPU time ≈ calls × ~5 µs. Whichever is bigger sets the step time.",
        v: (box, s, V) => {
          const rows = [
            ["Llama-3-8B", 16.06e9, 32 * 12],
            ["Llama-3.2-1B", 2.47e9, 16 * 15]
          ];
          rows.forEach(r => {
            const gpu = r[1] / BW * 1e3, cpu = r[2] * 5 / 1000;
            V.html(box, "<b>" + r[0] + "</b> — " + r[2] + " op calls per token");
            V.bars(box, [{ l: "GPU (weights ÷ BW)", v: gpu, c: C.green }, { l: "CPU launches × 5 µs", v: cpu, c: cpu > gpu ? C.red : C.orange }], { unit: "ms", digits: 2, max: 5 });
          });
          V.callout(box, "8B: GPU 4.8 ms > CPU 1.9 ms → launch cost hidden by async queueing. 1B: CPU 1.2 ms > GPU 0.74 ms → <b>CPU-bound</b>, GPU idle ~38%. Fixes: fewer, fused ops (K4) and CUDA Graphs (H6).", "warn");
        }
      },
      {
        t: "Lab: per-call overhead vs kernel time",
        say: "Set overhead per call, calls per step and GPU time per step. Switch between async launches, a sync after every call, and one CUDA Graph replay.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "o", l: "CPU overhead per call (µs)", min: 1, max: 30, step: 0.5, v: 5 },
            { id: "n", l: "Op calls per step", min: 10, max: 2000, step: 10, v: 240 },
            { id: "g", l: "GPU kernel time per step (ms)", min: 0.1, max: 30, step: 0.1, v: 0.7 },
            { id: "mode", l: "Launch mode", v: "async", opts: [["async", "async (normal)"], ["sync", "sync after every call (.item(), .cpu())"], ["graph", "CUDA Graph replay"]] }
          ], (x, out) => {
            const K = 12, cpuMs = x.n * x.o / 1000, items = [];
            let step;
            if (x.mode === "graph") {
              const cg = 0.01 + x.o / 1000;
              items.push({ lane: "CPU", x: 0, w: cg, c: C.yellow, l: "replay" }, { lane: "GPU", x: cg, w: x.g, c: C.green, l: "all kernels" });
              step = cg + x.g;
            } else {
              const c = cpuMs / K, g = x.g / K;
              let tc = 0, tg = 0;
              for (let i = 0; i < K; i++) {
                items.push({ lane: "CPU", x: tc, w: c, c: C.yellow });
                const st = Math.max(tc + c, tg);
                items.push({ lane: "GPU", x: st, w: g, c: C.green });
                tg = st + g;
                tc = x.mode === "sync" ? tg : tc + c;
              }
              step = tg;
            }
            const over = Math.max(0, step - x.g);
            V.kv(out, [
              ["CPU issue time", x.mode === "graph" ? "1 launch ≈ " + F(10 + x.o, 1) + " µs" : F(cpuMs, 2) + " ms (" + x.n + " × " + x.o + " µs)"],
              ["Step time", "<b>" + F(step, 2) + " ms</b> (GPU busy " + F(x.g, 2) + " ms)"],
              ["Overhead share", "<b>" + F(100 * over / step, 1) + "%</b> of the step is not GPU work"],
              ["Verdict", over / step > 0.2 ? "<b style='color:#eb5757'>CPU-bound</b> — fuse ops, use CUDA Graphs, avoid syncs" : "GPU-bound — overhead mostly hidden"]
            ]);
            V.gantt(out, ["CPU", "GPU"], items, { T: step * 1.02, unit: "ms" });
            V.bars(out, [{ l: "GPU work", v: x.g, c: C.green }, { l: "overhead", v: over, c: C.red }], { unit: "ms", digits: 2 });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Two ways to expose an op, and the review checklist for any custom kernel crossing the boundary.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "torch.library / TORCH_LIBRARY", c: C.green, items: ["Op lives in the dispatcher: torch.ops.ns.name", "Works with torch.compile, autograd, CUDA Graphs", "Register a 'fake'/meta impl for shape inference", "Preferred for new ops (vLLM uses it)"] },
            { h: "pybind11 module", c: C.orange, items: ["Plain Python function, fastest to write", "Invisible to the dispatcher → graph breaks in torch.compile", "Fine for tools and prototypes"] },
            { h: "Review checklist", c: C.blue, items: ["device / dtype / shape / contiguity checks", "OptionalCUDAGuard + current stream", "No hidden syncs (.item(), cudaDeviceSynchronize)", "Launch errors checked; empty tensors handled"] }
          ]);
          V.flow(box, [{ l: "TORCH_LIBRARY(myops, m)", s: "m.def(\"scale_add(Tensor x, Tensor y, float a) -> Tensor\")", c: C.purple }, { l: "TORCH_LIBRARY_IMPL(myops, CUDA, m)", s: "m.impl(\"scale_add\", &scale_add_cuda)", c: C.blue }, { l: "Python", s: "torch.ops.myops.scale_add(x, y, 2.0)", c: C.yellow }], null);
        }
      }
    ],
    quiz: [
      { q: "x has shape (4, 6), contiguous (strides (6, 1)). xt = x.t() has shape (6, 4) and strides (1, 6). What storage offset does xt[5][2] read?", num: 17, tol: 0.001, unit: "",
        why: "5 × 1 + 2 × 6 = 17. Check: xt[5][2] = x[2][5] → 2 × 6 + 5 = 17." },
      { q: "A decode step makes 240 op calls at ~5 µs CPU each. How many ms of CPU launch time is that per token?", num: 1.2, tol: 0.02, unit: "ms",
        why: "240 × 5 µs = 1,200 µs = 1.2 ms. If the GPU work is only ~0.74 ms (1B model), the step is CPU-bound." },
      { q: "Which stream should a custom op launch its kernel on?", opts: ["Always stream 0", "A new stream created per call", "at::cuda::getCurrentCUDAStream()", "Whichever stream is least busy"], a: 2,
        why: "The current stream keeps ordering with the surrounding PyTorch work and respects torch.cuda.stream contexts and graph capture." },
      { q: "A kernel assumes row-major input and gets x.t(). What happens?", opts: ["PyTorch copies automatically", "It raises an error", "It silently reads wrong elements unless you check contiguity or use strides", "It runs slower but correctly"], a: 2,
        why: "data_ptr is the same; only strides changed. A raw kernel ignores strides, so it reads the wrong values without any error." }
    ],
    build: {
      task: "Build a minimal CUDA custom op with torch.utils.cpp_extension.load_inline: out = a·x + y, with full input checks, the current stream and tests. Needs a CUDA GPU, PyTorch with CUDA and nvcc.",
      steps: [
        "Write the kernel and a C++ wrapper that checks device, dtype, shape, makes inputs contiguous and guards the device.",
        "Launch on at::cuda::getCurrentCUDAStream() and call C10_CUDA_KERNEL_LAUNCH_CHECK().",
        "Compile with load_inline (pybind11 bindings are generated from functions=[...]).",
        "Test: correct result, a transposed (non-contiguous) input, CPU input rejected, and use inside a side stream.",
        "Bonus: register it with TORCH_LIBRARY so it appears as torch.ops.myops.scale_add."
      ],
      code: `import torch
from torch.utils.cpp_extension import load_inline

cuda_src = r"""
#include <torch/extension.h>
#include <ATen/cuda/CUDAContext.h>
#include <c10/cuda/CUDAGuard.h>

__global__ void scale_add_kernel(const float* x, const float* y, float* out, float a, int64_t n) {
    int64_t i = blockIdx.x * (int64_t)blockDim.x + threadIdx.x;
    if (i < n) out[i] = a * x[i] + y[i];
}

torch::Tensor scale_add(torch::Tensor x, torch::Tensor y, double a) {
    TORCH_CHECK(x.is_cuda() && y.is_cuda(), "inputs must be CUDA tensors");
    TORCH_CHECK(x.device() == y.device(), "inputs must be on the same GPU");
    TORCH_CHECK(x.scalar_type() == at::kFloat && y.scalar_type() == at::kFloat, "float32 only");
    TORCH_CHECK(x.sizes() == y.sizes(), "shape mismatch");
    const c10::cuda::OptionalCUDAGuard guard(x.device());
    auto xc = x.contiguous(), yc = y.contiguous();          // copies only if needed
    auto out = torch::empty_like(xc);
    int64_t n = xc.numel();
    if (n == 0) return out;
    int threads = 256;
    unsigned blocks = (unsigned)((n + threads - 1) / threads);
    auto stream = at::cuda::getCurrentCUDAStream();
    scale_add_kernel<<<blocks, threads, 0, stream>>>(
        xc.data_ptr<float>(), yc.data_ptr<float>(), out.data_ptr<float>(), (float)a, n);
    C10_CUDA_KERNEL_LAUNCH_CHECK();
    return out;
}
"""
cpp_src = "torch::Tensor scale_add(torch::Tensor x, torch::Tensor y, double a);"
ext = load_inline("scale_add_ext", cpp_sources=cpp_src, cuda_sources=cuda_src, functions=["scale_add"])

x = torch.randn(1000, 37, device="cuda"); y = torch.randn_like(x)
assert torch.allclose(ext.scale_add(x, y, 2.0), 2 * x + y)
xt, yt = x.t(), y.t()                                       # non-contiguous views
assert torch.allclose(ext.scale_add(xt, yt, 2.0), 2 * xt + yt)
try:
    ext.scale_add(x.cpu(), y.cpu(), 2.0); raise AssertionError("CPU input accepted")
except RuntimeError as e: print("rejected:", str(e).splitlines()[0])
s = torch.cuda.Stream()
with torch.cuda.stream(s): z = ext.scale_add(x, y, 1.0)   # runs on s
torch.cuda.synchronize(); assert torch.allclose(z, x + y); print("all tests passed")`,
      check: "Prints 'rejected: inputs must be CUDA tensors' and 'all tests passed'. Remove the .contiguous() call and the transposed test should fail — that is the stride bug from frame 2."
    },
    misc: [
      "Dispatcher in one paragraph: every tensor carries a set of dispatch keys (CPU/CUDA, Autograd, Autocast, Functionalize, Python…). Calling an op walks those keys from highest priority down, so autograd wrapping, autocast casting and finally the CUDA kernel each get a turn. Registering with TORCH_LIBRARY puts your op into this system; that's what makes it work with torch.compile (with a fake/meta kernel that only computes output shapes) and CUDA Graph capture.",
      "Ownership: at::Tensor is an intrusive ref-counted handle to a TensorImpl, which points at a ref-counted Storage. Passing by value costs an atomic increment; views (t(), slicing, view) share Storage with new sizes/strides/offset. data_ptr() already includes storage_offset, so a slice's pointer is correct — only its strides may surprise you.",
      "Async errors: a kernel fault is reported at the next synchronizing call, often far away. Debug with CUDA_LAUNCH_BLOCKING=1 (serializes launches) and compute-sanitizer. Hidden syncs to hunt for: .item(), .cpu(), printing a CUDA tensor, torch.nonzero, and pageable host copies.",
      "Overhead budget: eager PyTorch costs a few µs per op on the CPU; vLLM and TensorRT-LLM fight this with CUDA Graphs for decode, fused ops, and moving scheduling logic out of the hot path. Python itself is fine when one call launches milliseconds of GPU work; it hurts when it launches microseconds of it.",
      "GIL nuance: PyTorch's own ops release the GIL while dispatching heavy work; pybind11 functions keep it unless you add py::call_guard of gil_scoped_release (or gil_scoped_release inside). Never touch Python objects while it is released."
    ]
  };
})();
