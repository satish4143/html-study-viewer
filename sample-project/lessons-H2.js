// Visual lessons — pillar H, part 2 (H6 launch overhead & CUDA Graphs, H7 profiling, H8 host overhead, H9 interconnects).
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // ── shared helpers ────────────────────────────────────
  // Eager launches: the CPU issues one launch every `lc` µs; kernel i starts when its launch is done AND the GPU is free.
  function launchSim(n, lc, k, cpuLane, gpuLane) {
    const items = [];
    let gEnd = 0;
    for (let i = 0; i < n; i++) {
      items.push({ lane: cpuLane, x: i * lc, w: lc * 0.9, l: "launch", c: C.orange });
      const st = Math.max((i + 1) * lc, gEnd);
      items.push({ lane: gpuLane, x: st, w: k, l: "k" + (i + 1), c: i % 2 ? C.purple : C.blue });
      gEnd = st + k;
    }
    return { items, end: gEnd };
  }
  // CUDA Graph: one launch of cost g, then the kernels run back to back.
  function graphSim(n, g, k, cpuLane, gpuLane) {
    const items = [{ lane: cpuLane, x: 0, w: g, l: "graph launch", c: C.orange }];
    let t = g;
    for (let i = 0; i < n; i++) { items.push({ lane: gpuLane, x: t, w: k, l: "k" + (i + 1), c: i % 2 ? C.purple : C.blue }); t += k; }
    return { items, end: t };
  }
  // Host loop: CPU work c, GPU step g. Serialized: CPU waits for GPU. Overlapped: CPU prepares step N+1 while GPU runs N.
  function hostSim(c, g, ov, n) {
    const items = [];
    let cEnd = 0, gEnd = 0, gPrev = 0;
    for (let i = 0; i < n; i++) {
      const cs = ov ? Math.max(cEnd, i ? gPrev : 0) : gEnd;
      items.push({ lane: "CPU", x: cs, w: c, l: "CPU " + (i + 1), c: C.orange });
      cEnd = cs + c;
      const gs = Math.max(cEnd, gEnd);
      items.push({ lane: "GPU", x: gs, w: g, l: "step " + (i + 1), c: C.green });
      gPrev = gs; gEnd = gs + g;
    }
    return { items, end: gEnd };
  }
  // Interconnect ladder (GB/s, latency µs — rough NCCL-level numbers).
  const LINKS = [
    { l: "HBM3 (GPU's own memory)", s: "HBM", bw: 3350, lat: 0, c: C.green },
    { l: "NVLink 4 via NVSwitch", s: "NVLink", bw: 900, lat: 3, c: C.teal },
    { l: "PCIe 5 x16", s: "PCIe5", bw: 64, lat: 5, c: C.orange },
    { l: "InfiniBand NDR 400 Gb/s", s: "IB 400G", bw: 50, lat: 5, c: C.red }
  ];
  const xferMs = (bytes, k, n) => LINKS[k].lat / 1000 + bytes / (LINKS[k].bw * 1e9 * (n || 1)) * 1000;
  // Llama-3-70B TP8: 80 layers × 2 all-reduces, each T × 8192 × 2 B; ring sends 2(N−1)/N = 1.75 × message per GPU.
  const tpMs = (T, k) => 160 * (LINKS[k].lat / 1000 + 1.75 * T * 16384 / (LINKS[k].bw * 1e9) * 1000);

  // ═════════════════════════════════════════════════════
  L.H6 = {
    min: 50,
    goals: [
      "Explain why tiny decode kernels leave the GPU idle between launches",
      "Estimate a launch-bound step: n_kernels × launch cost vs total kernel time",
      "Explain how CUDA Graphs and streams fix it, and why graphs force bucketed batch sizes"
    ],
    frames: [
      {
        t: "Every kernel costs a CPU launch",
        say: "The CPU must issue each kernel (~4 µs of driver work). If the kernel itself runs for only 2 µs, the GPU finishes early and waits for the next launch.",
        steps: 4,
        v: (box, s, V) => {
          const n = 2 * (s + 1), r = launchSim(n, 4, 2, "CPU launches", "GPU kernels");
          V.gantt(box, ["CPU launches", "GPU kernels"], r.items, { T: 34, unit: "µs", tick: 4 });
          const notes = [
            "Kernel 1 can't start until the CPU has finished launching it.",
            "Decode kernels are tiny (RMSNorm, RoPE, small GEMV slices): ~2 µs of GPU work each.",
            "The GPU finishes each kernel before the next launch arrives → empty gaps.",
            "Steady state: the GPU idles ~half the time. The <b>CPU</b> sets the step time, not the GPU."
          ];
          V.callout(box, notes[s] + " GPU busy " + n * 2 + " of " + r.end + " µs (<b>" + V.f(100 * n * 2 / r.end, 0) + "%</b>).", s === 3 ? "warn" : "key");
        }
      },
      {
        t: "Big kernels hide the launch cost; tiny ones expose it",
        say: "Launches are asynchronous: the CPU queues work and moves on. With long kernels the queue stays full. With tiny kernels it runs dry.",
        steps: 2,
        v: (box, s, V) => {
          const big = launchSim(5, 4, 20, "CPU", "GPU");
          V.html(box, "<b>Prefill-like</b>: 5 kernels × 20 µs, launch 4 µs");
          V.gantt(box, ["CPU", "GPU"], big.items, { T: big.end, unit: "µs" });
          if (s >= 1) {
            const tiny = launchSim(5, 4, 1, "CPU", "GPU");
            V.html(box, "<b>Decode-like</b>: 5 kernels × 1 µs, launch 4 µs (same scale shown shorter)");
            V.gantt(box, ["CPU", "GPU"], tiny.items, { T: tiny.end, unit: "µs" });
            V.callout(box, "Prefill: GPU busy " + V.f(100 * 100 / big.end, 0) + "%. Decode: GPU busy " + V.f(100 * 5 / tiny.end, 0) +
              "%. Same launch cost — only the kernel size changed. Rule: <b>step ≥ n_kernels × launch cost</b> when kernels are tiny.", "warn");
          } else V.callout(box, "The CPU finished launching at 20 µs, but the GPU is busy until " + big.end + " µs. The launches are hidden behind the work.", "ok");
        }
      },
      {
        t: "CUDA Graph: record once, replay with one launch",
        say: "Capture the step's kernels into a graph once. Each later step is one cudaGraphLaunch; the GPU runs the kernels back to back.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Capture", s: "run the step once on a stream, recording kernels", c: C.purple },
            { l: "Instantiate", s: "build an executable graph", c: C.blue },
            { l: "Replay × N", s: "1 launch per decode step", c: C.green }
          ], s);
          if (s < 2) {
            const e = launchSim(8, 4, 2, "CPU eager", "GPU eager"), g = graphSim(8, 6, 2, "CPU graph", "GPU graph");
            const items = s === 0 ? e.items : e.items.concat(g.items);
            V.gantt(box, s === 0 ? ["CPU eager", "GPU eager"] : ["CPU eager", "GPU eager", "CPU graph", "GPU graph"], items, { T: 34, unit: "µs", tick: 4 });
            V.callout(box, s === 0 ? "Eager: 8 launches → 34 µs for 16 µs of real work." : "Graph: one ~6 µs launch, then 8 kernels back to back → 22 µs. The gaps are gone.", s === 0 ? "warn" : "ok");
          } else {
            V.bars(box, [
              { l: "Eager, 300 kernels", v: 300 * 4 + 2, c: C.red, note: "300 × 4 µs launches" },
              { l: "Graph, 300 kernels", v: 6 + 300 * 2, c: C.green, note: "6 µs + 300 × 2 µs work" }
            ], { unit: "µs" });
            V.callout(box, "A full decode step with 300 kernels: ~1.2 ms → ~0.6 ms. <b>2× faster without touching a single kernel.</b>", "ok");
          }
        }
      },
      {
        t: "Streams: overlap copies with compute",
        say: "A stream is an in-order queue. Work on different streams may run at the same time — e.g. the copy engine moves the next chunk while SMs compute.",
        steps: 2,
        v: (box, s, V) => {
          const cp = 3, ck = 4, n = 4, items = [];
          let cEnd = 0, kEnd = 0;
          for (let i = 0; i < n; i++) {
            const cs = s === 0 ? kEnd : cEnd;
            items.push({ lane: "copy engine", x: cs, w: cp, l: "H2D " + (i + 1), c: C.orange });
            cEnd = cs + cp;
            const ks = Math.max(cEnd, kEnd);
            items.push({ lane: "SMs (compute)", x: ks, w: ck, l: "compute " + (i + 1), c: C.blue });
            kEnd = ks + ck;
          }
          V.gantt(box, ["copy engine", "SMs (compute)"], items, { T: 28, unit: "ms", tick: 4 });
          V.callout(box, s === 0
            ? "One stream: copy, compute, copy, compute… everything waits in line → <b>" + kEnd + " ms</b>."
            : "Two streams (+ an event so compute i waits for copy i): copies hide under compute → <b>" + kEnd + " ms</b>. Needs <b>pinned</b> host memory — a copy from pageable memory is staged by the driver and won't overlap.",
          s === 0 ? "warn" : "ok");
        }
      },
      {
        t: "Worked numbers: when do launches matter?",
        say: "Compare total kernel work against total launch time for real Llama-3-8B setups. The bigger one sets the step.",
        steps: 3,
        v: (box, s, V) => {
          V.kv(box, [
            ["Kernels per decode step", "~300 (32 layers × ~9 + head, sampling)"],
            ["Launch cost", "~4 µs (cudaLaunchKernel) · ~15 µs per op in eager PyTorch"],
            ["Launch time per step", "300 × 4 µs = <b>1.2 ms</b>"],
            ["GPU work, 8B BF16 on 1×H100", s >= 1 ? "16 GB ÷ 3.35 TB/s ≈ <b>4.8 ms</b> (topic H2)" : "?"],
            ["GPU work, 8B with TP=8", s >= 1 ? "2 GB per GPU ÷ 3.35 TB/s ≈ <b>0.6 ms</b>" : "?"]
          ]);
          if (s >= 1) V.bars(box, [
            { l: "1×H100: GPU work", v: 4.8, c: C.green },
            { l: "1×H100: launches", v: 1.2, c: C.orange, note: "hidden" },
            { l: "TP8: GPU work", v: 0.6, c: C.green },
            { l: "TP8: launches", v: 1.2, c: C.red, note: "dominates!" },
            { l: "1×H100 eager PyTorch", v: 4.5, c: C.red, note: "300 × 15 µs ≈ GPU work" }
          ], { unit: "ms", digits: 1 });
          if (s >= 2) V.callout(box, "1×H100: launches hide → graphs add little. TP8: step ≈ 1.2 ms of launching for 0.6 ms of work → graph gives <b>~2×</b>. Eager PyTorch is on the edge of host-bound (topic H8).", "ok");
        }
      },
      {
        t: "Lab: launch-bound or GPU-bound?",
        say: "Set kernels per step, launch cost and average kernel time. Watch the first 8 kernels and the whole-step totals, eager vs CUDA Graph.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "n", l: "Kernels per step", min: 20, max: 1000, step: 10, v: 300 },
            { id: "lc", l: "Launch cost per kernel (µs)", min: 1, max: 20, step: 1, v: 4 },
            { id: "k", l: "Average kernel time (µs)", min: 0.5, max: 50, step: 0.5, v: 2 }
          ], (x, out) => {
            const G = 10;
            const eager = x.k <= x.lc ? x.n * x.lc + x.k : x.lc + x.n * x.k;
            const graph = G + x.n * x.k, work = x.n * x.k;
            const e8 = launchSim(8, x.lc, x.k, "CPU eager", "GPU eager"), g8 = graphSim(8, G, x.k, "CPU graph", "GPU graph");
            V.gantt(out, ["CPU eager", "GPU eager", "CPU graph", "GPU graph"], e8.items.concat(g8.items), { T: Math.max(e8.end, g8.end), unit: "µs" });
            V.kv(out, [
              ["GPU work per step", V.f(work / 1000, 3) + " ms"],
              ["Eager step", V.f(eager / 1000, 3) + " ms · GPU idle <b>" + V.f(100 * (1 - work / eager), 0) + "%</b>"],
              ["Graph step (10 µs launch)", V.f(graph / 1000, 3) + " ms · GPU idle " + V.f(100 * (1 - work / graph), 0) + "%"],
              ["Graph speedup", "<b>" + V.f(eager / graph, 2) + "×</b> · batch-1 tok/s " + V.f(1e6 / eager, 0) + " → " + V.f(1e6 / graph, 0)]
            ]);
            V.bars(out, [{ l: "eager step", v: eager / 1000, c: C.red }, { l: "graph step", v: graph / 1000, c: C.green }], { unit: "ms", digits: 3 });
            V.callout(out, x.k < x.lc ? "<b>Launch-bound</b>: kernels are shorter than launches. Graphs (or fusing kernels, K4) are the fix." :
              "<b>GPU-bound</b>: kernels outlast launches, the CPU stays ahead. Graphs save little — make the kernels faster.", x.k < x.lc ? "warn" : "ok");
          });
        }
      },
      {
        t: "Graph rules → bucketed batch sizes",
        say: "A graph replays the exact kernels, shapes and memory addresses it recorded. So engines capture a few batch sizes and pad up to the nearest one.",
        steps: 2,
        v: (box, s, V) => {
          const sizes = [1, 2, 4, 8, 16, 24, 32, 40, 48, 56, 64, "…", 512];
          V.tokens(box, sizes.map(z => ({ t: String(z), c: z === 16 ? C.green : C.gray, on: z === 16, dim: z !== 16 })));
          V.grid(box, 1, 16, (r, c) => c < 13 ? { c: C.green, t: "r" + (c + 1) } : { c: C.gray, o: 0.5, t: "pad" },
            { cell: 34, caption: "13 live requests → replay the batch-16 graph; 3 padded rows do wasted (cheap) work" });
          if (s >= 1) V.cmp(box, [
            { h: "A graph needs", c: C.purple, items: ["Fixed tensor shapes", "Fixed buffer addresses — copy new inputs INTO static tensors", "No CPU sync, no Python branches, no allocations inside"] },
            { h: "So engines…", c: C.green, items: ["Capture decode only, at bucket sizes (vLLM: 1, 2, 4, 8, then steps of 8)", "Run prefill eagerly or as piecewise graphs (attention left outside)", "Pay startup time + some memory per captured size"] },
            { h: "Engineers watch", c: C.orange, items: ["Gaps between kernels in nsys (H7)", "Step time vs batch: jumps at bucket edges", "Batches above the largest bucket fall back to eager"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "A decode step launches 300 kernels at 4 µs each. How many ms per step go to launching alone?", num: 1.2, tol: 0.02, unit: "ms",
        why: "300 × 4 µs = 1,200 µs = 1.2 ms. If the GPU work is shorter than that, the step is launch-bound." },
      { q: "400 kernels per step, each runs 3 µs on the GPU, launch cost 5 µs. Without graphs, what % of the step is the GPU idle?", num: 40, tol: 0.05, unit: "%",
        why: "Step ≈ 400 × 5 µs = 2.0 ms (launch-bound). GPU work = 400 × 3 µs = 1.2 ms. Idle = 1 − 1.2/2.0 = 40%." },
      { q: "Why does vLLM capture CUDA graphs only for decode, at specific batch sizes?", opts: ["Graphs only work with BF16", "Decode is launch-bound and graphs need fixed shapes, so batches are padded to captured sizes", "Prefill kernels can't be launched from Python", "Graphs make kernels themselves faster"], a: 1,
        why: "Decode steps are many tiny kernels → launch-bound → graphs help most. A graph replays fixed shapes/addresses, so each batch is padded up to the nearest captured size." },
      { q: "cudaMemcpyAsync from a normal (pageable) std::vector buffer to the GPU on a side stream. What happens?", opts: ["Full overlap with compute", "The driver stages it through a pinned buffer and it largely won't overlap", "It fails to compile", "It runs on the SMs"], a: 1,
        why: "True async DMA needs page-locked (pinned) host memory: cudaHostAlloc / tensor.pin_memory()." }
    ],
    build: {
      task: "Measure eager vs CUDA Graph time for a decode-like step made of many tiny kernels (PyTorch, needs a CUDA GPU).",
      steps: [
        "Build a fake 'step': 64 layers of x = silu(x @ W) + x at batch 1 (3 tiny kernels per layer).",
        "Time it eagerly (warm up, then torch.cuda.synchronize around the timer).",
        "Warm up on a side stream, then capture one step with torch.cuda.graph into static tensors.",
        "Time g.replay(); copy a new input INTO the static tensor and check the graph output matches eager."
      ],
      code: `import torch, time
D, N_LAYERS = 1024, 64
Ws = [torch.randn(D, D, device="cuda", dtype=torch.float16) / D**0.5 for _ in range(N_LAYERS)]
static_x = torch.randn(1, D, device="cuda", dtype=torch.float16)

def step(x):
    for W in Ws:                                  # matmul + silu + add = 3 tiny kernels
        x = torch.nn.functional.silu(x @ W) + x
    return x

def bench(fn, iters=200):
    for _ in range(10): fn()
    torch.cuda.synchronize(); t = time.perf_counter()
    for _ in range(iters): fn()
    torch.cuda.synchronize()
    return (time.perf_counter() - t) / iters * 1e6

eager_us = bench(lambda: step(static_x))

s = torch.cuda.Stream()                            # warm up on a side stream before capture
s.wait_stream(torch.cuda.current_stream())
with torch.cuda.stream(s):
    for _ in range(3): step(static_x)
torch.cuda.current_stream().wait_stream(s)

g = torch.cuda.CUDAGraph()
with torch.cuda.graph(g):
    static_out = step(static_x)                    # recorded, not just run
graph_us = bench(g.replay)

static_x.copy_(torch.randn_like(static_x))         # new input: copy INTO the captured buffer
g.replay()
ref = step(static_x)
print(f"~{3*N_LAYERS} kernels: eager {eager_us:.0f} us, graph {graph_us:.0f} us, "
      f"speedup {eager_us/graph_us:.1f}x, max diff {(static_out-ref).abs().max().item():.2e}")`,
      check: "Graph time is several times lower than eager (eager ≈ 192 × launch+dispatch cost); max diff is 0 or ~1e-3. Then view both in nsys (H7) and see the gaps vanish."
    },
    misc: [
      "Launch cost has two parts: CPU-side (driver/runtime, ~2–5 µs per cudaLaunchKernel; PyTorch eager adds dispatcher + Python, ~10–20 µs per op) and GPU-side (a few µs from 'launch' to 'kernel starts'). A graph removes most of both: the whole DAG is uploaded once and the GPU front-end walks it.",
      "Graph capture records kernels into a private memory pool, so every captured batch size costs some memory (part of the GPU budget, M7). Anything that changes per step — sequence lengths, block tables, sampled token IDs — must live in static device buffers updated before replay. Data-dependent control flow on the CPU breaks capture; newer CUDA has conditional graph nodes for simple cases.",
      "torch.compile(mode=\"reduce-overhead\") captures graphs for you (K7). vLLM uses piecewise graphs: torch.compile splits the model at attention so attention can handle variable shapes while the rest is graphed. Fusion (K4) attacks the same problem from the other side — fewer kernels to launch at all.",
      "Streams: the legacy default stream synchronizes with all other streams; use explicit streams (or per-thread default streams) to get overlap. Cross-stream ordering uses events (cudaEventRecord + cudaStreamWaitEvent). Copy engines are separate hardware from SMs, which is why H2D/D2H can truly overlap with compute — e.g. KV offload/swap (M4, M5) while decoding.",
      "Interview line: 'Graphs don't make kernels faster; they remove the gaps between kernels. If the timeline has no gaps, graphs won't help.'"
    ]
  };

  // ═════════════════════════════════════════════════════
  const TL = [
    { lane: "CPU thread", x: 0, w: 1.6, l: "schedule+prep", c: C.orange },
    { lane: "CPU thread", x: 1.6, w: 2.4, l: "python ops", c: C.yellow },
    { lane: "CPU thread", x: 4.0, w: 3.6, l: "wait (.item())", c: C.gray, o: 0.4 },
    { lane: "CPU thread", x: 7.6, w: 1.6, l: "sample+detok", c: C.orange },
    { lane: "CUDA API", x: 1.6, w: 2.4, l: "launch ×300", c: C.blue },
    { lane: "CUDA API", x: 4.0, w: 3.6, l: "cudaStreamSynchronize", c: C.gray, o: 0.4 },
    { lane: "GPU kernels", x: 1.9, w: 1.2, l: "GEMM", c: C.purple },
    { lane: "GPU kernels", x: 3.15, w: 0.5, l: "attn", c: C.teal },
    { lane: "GPU kernels", x: 3.7, w: 1.4, l: "GEMM", c: C.purple },
    { lane: "GPU kernels", x: 5.15, w: 0.35, l: "", c: C.pink },
    { lane: "GPU kernels", x: 5.55, w: 1.75, l: "GEMM", c: C.purple },
    { lane: "memcpy", x: 1.6, w: 0.25, l: "", c: C.green },
    { lane: "memcpy", x: 7.35, w: 0.2, l: "", c: C.green }
  ];

  L.H7 = {
    min: 50,
    goals: [
      "Run the loop: measure → locate → hypothesize → change one thing → verify",
      "Read an Nsight Systems timeline: hot kernels, idle gaps, syncs and copies",
      "Turn Nsight Compute numbers into efficiency vs the roofline",
      "Bound the payoff of a fix with Amdahl's law before you write code"
    ],
    frames: [
      {
        t: "The profiling loop",
        say: "Never optimize from a guess. Go round this loop, one change per lap. Story: Llama-3-8B, batch 1, H100, decoding at 90 tok/s.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Measure", s: "baseline number", c: C.blue },
            { l: "Locate", s: "where does time go?", c: C.teal },
            { l: "Hypothesize", s: "predict the gain", c: C.purple },
            { l: "Change ONE thing", s: "nothing else", c: C.orange },
            { l: "Verify", s: "re-measure, re-profile", c: C.green }
          ], s);
          const notes = [
            "Baseline: <b>90 tok/s</b> (TPOT 11 ms). Ceiling = 3.35 TB/s ÷ 16 GB ≈ 209 tok/s (H2). Record the exact config.",
            "nsys timeline: GPU kernels add up to only ~4.8 ms of each 11 ms step. Big gaps between kernels.",
            "Gaps = launch + Python overhead (H6, H8). Prediction: CUDA Graphs → TPOT ≈ 5 ms ≈ 200 tok/s.",
            "Turn on CUDA graphs. Don't also change dtype, batch or kernels — you'd never know what helped.",
            "TPOT 5.3 ms → <b>189 tok/s</b>. Prediction held. Re-profile: now the GEMVs dominate → next lap."
          ];
          V.callout(box, "<b>" + (s + 1) + "/5.</b> " + notes[s], s === 4 ? "ok" : "key");
          V.bars(box, [{ l: "TPOT before", v: 11, c: C.red }, { l: "GPU work (floor)", v: 4.8, c: C.green }].concat(s >= 4 ? [{ l: "TPOT after", v: 5.3, c: C.blue }] : []), { unit: "ms", max: 11 });
        }
      },
      {
        t: "Three tools, three zoom levels",
        say: "nsys answers 'where does the time go?'. torch.profiler maps it to PyTorch ops. ncu answers 'why is THIS kernel slow?'.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 240);
          const tools = [
            ["Nsight Systems (nsys)", "whole timeline: CPU threads, CUDA API, kernels, copies, NCCL", C.blue],
            ["torch.profiler", "PyTorch ops → kernels, shapes, call stacks", C.purple],
            ["Nsight Compute (ncu)", "ONE kernel: bytes, FLOPs, occupancy, stalls", C.orange]
          ];
          tools.forEach((t, i) => {
            const pad = i * 60;
            V.rbox(sv, 10 + pad, 10 + i * 45, 700 - 2 * pad, 220 - i * 90, null, { c: t[2], on: s === i, dim: s < i });
            V.text(sv, 360, 30 + i * 45, t[0], { size: 14, weight: 700, opacity: s < i ? 0.3 : 1 });
            V.text(sv, 360, 48 + i * 45, t[1], { size: 11, opacity: s < i ? 0.3 : 0.85 });
          });
          V.code(box, [
            "nsys profile -t cuda,nvtx,osrt -o run python serve.py      # open run.nsys-rep in the GUI",
            "with torch.profiler.profile(...) as p: ...; p.key_averages().table(...)",
            "ncu --set full -k regex:gemv -c 3 -o kern python serve.py   # 1 kernel, many metrics"
          ][s]);
        }
      },
      {
        t: "torch.profiler: which ops cost GPU time",
        say: "Wrap a few steps, sort by CUDA time. You get a table of ops with call counts and time — the quickest first look.",
        v: (box, s, V) => {
          V.code(box, `from torch.profiler import profile, ProfilerActivity
with profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA]) as p:
    for _ in range(10): step()
    torch.cuda.synchronize()
print(p.key_averages().table(sort_by="cuda_time_total", row_limit=5))
p.export_chrome_trace("trace.json")      # timeline view in Perfetto / chrome://tracing`);
          V.bars(box, [
            { l: "aten::mm (GEMV)", v: 4.1, c: C.purple, note: "224 calls" },
            { l: "flash_attn decode", v: 0.5, c: C.teal, note: "32 calls" },
            { l: "elementwise add/mul", v: 0.45, c: C.pink, note: "128 calls" },
            { l: "rms_norm", v: 0.3, c: C.yellow, note: "65 calls" },
            { l: "aten::copy_", v: 0.15, c: C.gray }
          ], { unit: "ms/step", digits: 2 });
          V.callout(box, "GEMVs = 75% of GPU time → memory-bound weight reads (H2). Many small calls → launch overhead (H6). But this table hides <b>gaps</b> — for those you need the timeline.");
        }
      },
      {
        t: "Reading an Nsight Systems timeline",
        say: "Four lanes per step: CPU thread, CUDA API, GPU kernels, memcpy. Look for gaps in the GPU lane first.",
        steps: 4,
        v: (box, s, V) => {
          const lanes = ["CPU thread", "CUDA API", "GPU kernels", "memcpy"];
          const items = TL.map(it => Object.assign({}, it, {
            o: s === 2 && it.c === C.gray ? 0.95 : s === 3 && it.lane !== "GPU kernels" ? 0.2 : it.o
          }));
          const busy = TL.filter(it => it.lane === "GPU kernels").reduce((a, it) => a + it.w, 0), step = 9.2;
          V.gantt(box, lanes, items, { T: step, unit: "ms", tick: 1, marks: s >= 1 ? [{ x: 0.95, l: "GPU idle" }, { x: 8.25, l: "GPU idle" }] : null });
          if (s === 3) {
            V.bars(box, [
              { l: "GEMM kernels", v: 4.35, c: C.purple },
              { l: "attention", v: 0.5, c: C.teal },
              { l: "norm etc.", v: 0.35, c: C.pink },
              { l: "GPU idle (gaps)", v: step - busy, c: C.red }
            ], { unit: "ms", digits: 2 });
          }
          V.callout(box, [
            "One decode step = 9.2 ms. Top: what Python does. Middle: CUDA calls. Then kernels and copies.",
            "GPU busy " + V.f(busy, 1) + " of " + step + " ms = <b>" + V.f(100 * busy / step, 0) + "%</b>. 1.9 ms idle before the first kernel, 1.9 ms after the last.",
            "Gray = <b>sync</b>: .item() / cudaStreamSynchronize blocks the CPU, so it can't prepare the next step during GPU work (fix: H8 overlap).",
            "Total by category. The gaps (" + V.f(step - busy, 1) + " ms) are almost as big as all GEMMs: fix the host first, kernels later."
          ][s], s >= 1 ? "warn" : "key");
        }
      },
      {
        t: "Nsight Compute: is this kernel good?",
        say: "For one kernel, ncu reports bytes moved, FLOPs and duration. Divide by peak to get efficiency, and place it on the roofline (H1).",
        steps: 2,
        v: (box, s, V) => {
          V.kv(box, [
            ["Kernel", "Llama-3-8B FFN gate+up GEMV, batch 1"],
            ["Bytes / time", "4096 × 28672 × 2 B = 235 MB in 84 µs"],
            ["Achieved", "<b>2.80 TB/s = 84%</b> of 3.35 TB/s · 2.8 TFLOP/s = 0.3% of 989"],
            ["Verdict", "AI ≈ 1 FLOP/B: memory-bound and near its limit. Only fewer bytes (FP8/INT4, Q2) or more batch (H3) help."]
          ].concat(s >= 1 ? [["Kernel 2", "Same GEMM in prefill, 4096 tokens: 9.6e11 FLOP in 1.55 ms → <b>620 TFLOP/s = 63%</b>. Compute-bound; check stalls/tiling (K1)."]] : []));
          V.roof(box, { peak: 989, bw: 3.35, xmin: 0.5, xmax: 4096, pts: [{ ai: 1, l: "GEMV b=1", c: C.green }].concat(s >= 1 ? [{ ai: 1909, l: "prefill GEMM", c: C.purple, below: true }] : []) });
          V.bars(box, [{ l: "GEMV: DRAM BW", v: 84, c: C.green }, { l: "GEMV: compute", v: 0.3, c: C.gray }]
            .concat(s >= 1 ? [{ l: "GEMM: compute", v: 63, c: C.purple }, { l: "GEMM: DRAM BW", v: 9.7, c: C.gray }] : []), { unit: "% of peak", max: 100, digits: 1 });
        }
      },
      {
        t: "Lab: where does the step go, and what's a fix worth?",
        say: "Enter a timeline breakdown, pick the part you'll fix and how much faster you'll make it. Amdahl's law caps the payoff.",
        v: (box, s, V) => {
          const parts = [["gemm", "GEMM/GEMV", C.purple], ["attn", "attention", C.teal], ["oth", "other kernels", C.pink], ["gap", "idle gaps (host)", C.red], ["cpy", "memcpy", C.green]];
          V.lab(box, [
            { id: "gemm", l: "GEMM/GEMV time (ms)", min: 0.5, max: 20, step: 0.5, v: 8 },
            { id: "attn", l: "Attention time (ms)", min: 0.5, max: 20, step: 0.5, v: 3 },
            { id: "oth", l: "Other kernels (ms)", min: 0.5, max: 10, step: 0.5, v: 2 },
            { id: "gap", l: "Idle gaps (ms)", min: 0.5, max: 20, step: 0.5, v: 4 },
            { id: "cpy", l: "memcpy (ms)", min: 0.5, max: 10, step: 0.5, v: 1 },
            { id: "fix", l: "Part you fix", v: "gemm", opts: parts.map(p => [p[0], p[1]]) },
            { id: "sp", l: "Speedup of that part (×)", min: 1, max: 20, step: 0.5, v: 2 }
          ], (x, out) => {
            const tot = parts.reduce((a, p) => a + x[p[0]], 0);
            const p = x[x.fix] / tot, newTot = tot - x[x.fix] + x[x.fix] / x.sp;
            const lane = (name, scale) => { let t = 0; return parts.map(q => { const w = q[0] === x.fix ? x[q[0]] / scale : x[q[0]]; const it = { lane: name, x: t, w, l: q[1].split(" ")[0], c: q[2] }; t += w; return it; }); };
            V.gantt(out, ["before", "after"], lane("before", 1).concat(lane("after", x.sp)), { T: tot, unit: "ms" });
            V.kv(out, [
              ["Step before", V.f(tot, 1) + " ms"],
              ["Share of fixed part (p)", V.f(100 * p, 0) + "%"],
              ["Step after", V.f(newTot, 2) + " ms"],
              ["Overall speedup", "<b>" + V.f(tot / newTot, 2) + "×</b>  = 1 ÷ ((1 − p) + p ÷ s)"],
              ["Ceiling if that part → 0", V.f(1 / (1 - p), 2) + "×"]
            ]);
            V.callout(out, p < 0.2 ? "This part is under 20% of the step — even an infinite speedup barely moves the total. Pick a bigger target." :
              "Good target: it's " + V.f(100 * p, 0) + "% of the step. Predict the gain, make the change, then verify on a new profile.", p < 0.2 ? "warn" : "ok");
          });
        }
      },
      {
        t: "Traps engineers watch for",
        say: "Two classic lies: nvidia-smi 'utilization' and timing async GPU work without a sync.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.grid(box, 11, 12, (r, c) => (r * 12 + c) < 4 ? { c: C.green, t: "busy" } : { c: C.gray, o: 0.25 },
              { cell: 26, caption: "H100 SXM: 132 SMs. A small kernel with 4 thread blocks occupies 4 of them." });
            V.callout(box, "nvidia-smi shows <b>100% utilization</b> — it only means 'a kernel was resident' during the sample. Actual SM activity: 4/132 = <b>3%</b>. Use nsys/ncu SM-throughput metrics instead.", "warn");
          } else {
            V.gantt(box, ["CPU", "GPU"], [
              { lane: "CPU", x: 0, w: 0.2, l: "", c: C.orange },
              { lane: "CPU", x: 0.25, w: 2.85, l: "torch.cuda.synchronize()", c: C.gray, o: 0.4 },
              { lane: "GPU", x: 0.1, w: 3.0, l: "kernel (3 ms)", c: C.purple }
            ], { T: 3.5, unit: "ms", tick: 0.5, marks: [{ x: 0.22, l: "t1 no sync", c: C.red }, { x: 3.12, l: "t1 with sync", c: C.green }] });
            V.cmp(box, [
              { h: "Measurement traps", c: C.red, items: ["Timer without synchronize → measures the launch (µs), not the kernel (ms)", "Timing the 1st iteration (JIT, autotune, allocator warm-up)", "Profiler overhead: profile a few steps, not the whole run"] },
              { h: "Process traps", c: C.orange, items: ["Changing two things per lap", "Optimizing kernels while the timeline shows gaps (H8)", "No written baseline + config to compare against"] }
            ]);
          }
        }
      }
    ],
    quiz: [
      { q: "nvidia-smi shows 100% GPU utilization but throughput is poor. Best next step?", opts: ["Buy a faster GPU", "Trust it: the GPU is saturated", "Profile with nsys/ncu: check SM throughput, achieved bandwidth and gaps", "Increase the clock"], a: 2,
        why: "nvidia-smi 'utilization' = fraction of time any kernel was resident, not how busy the SMs are." },
      { q: "A GEMV moves 235 MB in 84 µs on an H100 (3.35 TB/s). What % of peak bandwidth does it achieve?", num: 83.5, tol: 0.03, unit: "%",
        why: "235e6 B ÷ 84e-6 s = 2.80 TB/s; 2.80 ÷ 3.35 ≈ 83.5%. Near the practical limit for a memory-bound kernel." },
      { q: "Attention is 30% of the step. You make it 3× faster. Overall speedup?", num: 1.25, tol: 0.02, unit: "×",
        why: "Amdahl: 1 ÷ (0.7 + 0.3/3) = 1 ÷ 0.8 = 1.25×. Even infinitely fast attention caps at 1/0.7 ≈ 1.43×." },
      { q: "Which tool do you run FIRST on a slow serving engine?", opts: ["ncu on a random kernel", "nsys for the whole-system timeline", "Rewrite the GEMM in CUDA", "nvidia-smi"], a: 1,
        why: "nsys shows where time goes (kernels vs gaps vs copies). Only then zoom into the top kernel with ncu." }
    ],
    build: {
      task: "Profile a decode-like step three ways: torch.profiler table, an nsys timeline with NVTX ranges, and ncu on the top kernel.",
      steps: [
        "Build a 4-layer fake MLP at batch 1 (Llama-3-8B FFN sizes) and warm it up.",
        "Wrap 10 steps in torch.profiler with NVTX ranges; print the top ops by CUDA time and export a trace.",
        "Run under nsys (commands at the top) and find the gaps; run ncu on the GEMV.",
        "Compute achieved bandwidth for one GEMV with CUDA events and compare with 3.35 TB/s."
      ],
      code: `# profile_step.py — needs PyTorch + CUDA. Then:
#   nsys profile -t cuda,nvtx,osrt --capture-range=cudaProfilerApi -o step python profile_step.py
#   ncu --set full -k "regex:gemv|gemm" -c 3 -o kern python profile_step.py
import torch
from torch.profiler import profile, ProfilerActivity, record_function
D, F, NL = 4096, 14336, 4
Ws = [(torch.randn(D, F, device="cuda", dtype=torch.bfloat16) * 0.01,
       torch.randn(F, D, device="cuda", dtype=torch.bfloat16) * 0.01) for _ in range(NL)]
x = torch.randn(1, D, device="cuda", dtype=torch.bfloat16)

def step(x):
    for up, down in Ws:
        x = x + torch.nn.functional.silu(x @ up) @ down
    return x

for _ in range(5): step(x)                       # warm-up: never profile iteration 1
torch.cuda.synchronize()
torch.cuda.cudart().cudaProfilerStart()
with profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA]) as prof:
    for i in range(10):
        torch.cuda.nvtx.range_push(f"step{i}")
        with record_function("decode_step"):
            step(x)
        torch.cuda.nvtx.range_pop()
    torch.cuda.synchronize()
torch.cuda.cudart().cudaProfilerStop()
print(prof.key_averages().table(sort_by="cuda_time_total", row_limit=8))
prof.export_chrome_trace("trace.json")

up = Ws[0][0]                                    # one GEMV: bandwidth check
a, b = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
a.record()
for _ in range(100): y = x @ up
b.record(); torch.cuda.synchronize()
sec = a.elapsed_time(b) / 1e3 / 100
print(f"GEMV {up.numel()*2/1e6:.0f} MB in {sec*1e6:.0f} us -> {up.numel()*2/sec/1e12:.2f} TB/s "
      f"({up.numel()*2/sec/3.35e12:.0%} of H100 peak)")`,
      check: "The table is dominated by mm/gemv kernels; the nsys report shows 10 NVTX 'step' ranges; the GEMV reaches roughly 70–90% of peak bandwidth on an H100 (scale 3.35e12 to your GPU)."
    },
    misc: [
      "Nsight Systems lanes to learn: OS runtime + Python threads (what the host is doing), CUDA API (launches, syncs, mallocs — a cudaMalloc in steady state is a red flag), CUDA HW (kernels and memcpy per stream), NCCL (collectives, D2), NVTX (your own named ranges). Add NVTX ranges around scheduler, prepare, forward and sample — then gaps get names.",
      "Nsight Compute sections that matter most: Speed of Light (SM % and memory % of peak — instant roofline verdict), Memory Workload Analysis (DRAM vs L2 bytes, coalescing, H5), Occupancy (H4), Warp State Statistics (stall reasons: long scoreboard = waiting on memory, math pipe throttle = compute-bound). ncu replays a kernel many times, so its durations are for that kernel in isolation with locked clocks — don't add them up to get step time.",
      "Efficiency = achieved ÷ peak. Memory-bound kernels reaching 80–90% of HBM bandwidth are near done; compute-bound GEMMs at 60–80% of dense peak are typical. Low efficiency on BOTH axes usually means latency-bound (too little parallelism: small grid, low occupancy) — common for decode at batch 1 with tiny kernels.",
      "Amdahl in practice: list the step's parts, estimate each fix's best case, and work on the biggest p first. After each fix the profile changes — the old #2 becomes #1 — so always re-profile instead of following an old plan."
    ]
  };

  // ═════════════════════════════════════════════════════
  L.H8 = {
    min: 45,
    goals: [
      "List the CPU work in every decode step and where its time goes",
      "Tell from a timeline whether an engine is host-bound",
      "Compute GPU idle % and tok/s for serialized vs overlapped scheduling",
      "Name the fixes in order: graphs, GPU sampling, separate processes, persistent batch, async scheduling"
    ],
    frames: [
      {
        t: "What the CPU does every decode step",
        say: "Between two GPU forward passes, the host runs a whole pipeline — in a naive engine, all of it in Python on one thread.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Schedule", s: "pick requests, alloc KV blocks", c: C.orange },
            { l: "Prepare", s: "build input tensors, H2D", c: C.orange },
            { l: "Launch", s: "forward: ~300 kernels or 1 graph", c: C.blue },
            { l: "GPU forward", s: "CPU waits", c: C.green },
            { l: "Sample", s: "logits → token IDs", c: C.orange },
            { l: "Detok + stream", s: "IDs → text → HTTP", c: C.orange }
          ], s);
          const notes = [
            "Scheduler: walk the waiting/running lists, check KV space (M2), decide the batch. Python loops over requests: ~0.5–1 ms at batch 64.",
            "Build position IDs, block tables, slot mappings; copy to GPU. Per-request Python work again: ~0.5–1 ms.",
            "Eager: ~300 launches ≈ 1.2 ms (H6). With a CUDA graph: ~0.05 ms.",
            "The only part that is GPU time. Llama-3-8B decode on an H100: a few ms.",
            "Temperature, top-p, penalties. In Python/CPU: ~0.2–1 ms. On GPU: a few kernels.",
            "Incremental detokenize + stream each request's text (S8). Per-request work: ~0.2–1 ms."
          ];
          V.callout(box, notes[s], s === 3 ? "ok" : "key");
          V.bars(box, [{ l: "CPU (orange steps)", v: 5.0, c: C.orange, note: "naive engine, batch 64" }, { l: "GPU step", v: 3.0, c: C.green }], { unit: "ms", max: 5 });
        }
      },
      {
        t: "Serialized vs overlapped",
        say: "If the CPU waits for each GPU step, CPU and GPU times add. If it prepares step N+1 while the GPU runs step N, only the larger one counts.",
        steps: 3,
        v: (box, s, V) => {
          const cfg = [[5, 3, false], [5, 3, true], [2, 3, true]][s];
          const r = hostSim(cfg[0], cfg[1], cfg[2], 4);
          V.gantt(box, ["CPU", "GPU"], r.items, { T: 32, unit: "ms", tick: 2 });
          const per = cfg[2] ? Math.max(cfg[0], cfg[1]) : cfg[0] + cfg[1];
          V.kv(box, [["CPU per step", cfg[0] + " ms"], ["GPU per step", cfg[1] + " ms"], ["Step period", "<b>" + per + " ms</b>"], ["GPU busy", "<b>" + V.f(100 * cfg[1] / per, 1) + "%</b>"]]);
          V.callout(box, [
            "Serialized: period = CPU + GPU = 8 ms. GPU busy only 37.5%.",
            "Overlapped: period = max(CPU, GPU) = 5 ms. Still host-bound: GPU idle = 5 − 3 = 2 ms per step (40%).",
            "Overlapped AND CPU cut to 2 ms: now CPU < GPU, the GPU never waits. This is the goal."
          ][s], s === 2 ? "ok" : "warn");
        }
      },
      {
        t: "When does the CPU dominate?",
        say: "Host time is roughly fixed per step (plus per request). GPU decode time shrinks with smaller models, quantization and more GPUs.",
        v: (box, s, V) => {
          const cpu = 2;
          const rows = [["Llama-3-70B TP8 (17.5 GB/GPU)", 17.5 / 3.35], ["Llama-3-8B BF16, 1×H100", 16 / 3.35], ["Llama-3-8B FP8", 8 / 3.35], ["Llama-3.2-1B BF16 (2.5 GB)", 2.5 / 3.35], ["Llama-3-8B TP8", 2 / 3.35]];
          V.bars(box, rows.map(r => ({ l: r[0], v: r[1], c: r[1] > cpu ? C.green : C.red, note: r[1] > cpu ? "GPU-bound" : "host-bound" }))
            .concat([{ l: "CPU per step (Python engine)", v: cpu, c: C.orange, note: "reference" }]), { unit: "ms", digits: 2 });
          V.callout(box, "GPU time = weight bytes ÷ 3.35 TB/s (H2). Any GPU step shorter than ~2 ms of CPU work leaves the GPU waiting. And GPU decode time barely grows with batch (memory-bound), while CPU work grows <b>per request</b> → big batches on small models become host-bound.", "warn");
        }
      },
      {
        t: "Worked example: 5 ms CPU, 3 ms GPU, batch 32",
        say: "Same model, same kernels. Only the host loop changes. Count tokens per second for each version.",
        steps: 3,
        v: (box, s, V) => {
          const rows = [["Serialized", 5 + 3, 3], ["Overlapped", 5, 3], ["Overlapped + CPU cut to 2 ms", 3, 3]];
          V.kv(box, rows.slice(0, s + 1).map(r => [r[0], "period " + r[1] + " ms → " + V.f(1000 / r[1], 0) + " steps/s × 32 = <b>" + V.f(32000 / r[1], 0) + " tok/s</b> · GPU busy " + V.f(100 * r[2] / r[1], 1) + "%"]));
          V.bars(box, rows.slice(0, s + 1).map((r, i) => ({ l: r[0], v: 32000 / r[1], c: [C.red, C.orange, C.green][i] })), { unit: "tok/s", max: 32000 / 3 });
          if (s === 2) V.callout(box, "2.7× more throughput from the same GPU kernels. A faster GEMM would have changed <b>nothing</b> in the first two rows.", "ok");
        }
      },
      {
        t: "Lab: who is the bottleneck, CPU or GPU?",
        say: "Set GPU step time, the CPU's fixed cost and per-request cost, and the batch. Compare serialized vs overlapped loops.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "g", l: "GPU step time (ms)", min: 0.5, max: 20, step: 0.1, v: 3 },
            { id: "c0", l: "CPU fixed cost per step (ms)", min: 0.2, max: 10, step: 0.1, v: 2 },
            { id: "pr", l: "CPU cost per request (µs)", min: 0, max: 100, step: 1, v: 20 },
            { id: "b", l: "Batch (requests)", min: 1, max: 256, step: 1, v: 32 },
            { id: "m", l: "Timeline shows", v: "ov", opts: [["ov", "overlapped (async scheduling)"], ["ser", "serialized"]] }
          ], (x, out) => {
            const c = x.c0 + x.b * x.pr / 1000, ser = c + x.g, ov = Math.max(c, x.g);
            const r = hostSim(c, x.g, x.m === "ov", 4);
            V.gantt(out, ["CPU", "GPU"], r.items, { T: r.end, unit: "ms" });
            V.kv(out, [
              ["CPU per step", V.f(c, 2) + " ms = " + V.f(x.c0, 1) + " + " + x.b + " × " + x.pr + " µs"],
              ["Serialized", V.f(ser, 2) + " ms/step · GPU busy " + V.f(100 * x.g / ser, 0) + "% · <b>" + V.f(1000 * x.b / ser, 0) + " tok/s</b>"],
              ["Overlapped", V.f(ov, 2) + " ms/step · GPU busy " + V.f(100 * x.g / ov, 0) + "% · <b>" + V.f(1000 * x.b / ov, 0) + " tok/s</b>"],
              ["GPU idle per step (overlapped)", V.f(Math.max(0, c - x.g), 2) + " ms"]
            ]);
            V.bars(out, [{ l: "serialized tok/s", v: 1000 * x.b / ser, c: C.red }, { l: "overlapped tok/s", v: 1000 * x.b / ov, c: C.green }, { l: "GPU-only ceiling", v: 1000 * x.b / x.g, c: C.gray }], { digits: 0 });
            V.callout(out, c > x.g ? "<b>Host-bound</b>: CPU " + V.f(c, 2) + " ms > GPU " + V.f(x.g, 2) + " ms. Faster kernels won't help — cut CPU work." :
              "<b>GPU-bound</b> once overlapped. Serialized still wastes " + V.f(100 * c / ser, 0) + "% of the GPU.", c > x.g ? "warn" : "ok");
          });
        }
      },
      {
        t: "The fixes, biggest first",
        say: "Each fix removes or hides a slice of CPU time. Watch the CPU total fall below the 3 ms GPU step.",
        steps: 6,
        v: (box, s, V) => {
          const parts = [
            ["schedule", 1.2, 1.2], ["prepare inputs", 1.0, s >= 4 ? 0.3 : 1.0], ["launch", 1.2, s >= 1 ? 0.05 : 1.2],
            ["sample", 1.0, s >= 2 ? 0.15 : 1.0], ["detok + stream", 0.6, s >= 3 ? 0 : 0.6]
          ];
          const cpu = parts.reduce((a, p) => a + p[2], 0), gpu = 3, per = s >= 5 ? Math.max(cpu, gpu) : cpu + gpu;
          V.bars(box, parts.map(p => ({ l: p[0], v: p[2], c: p[2] < p[1] ? C.green : C.orange, note: p[2] < p[1] ? "was " + p[1] : "" })), { unit: "ms", max: 1.2, digits: 2 });
          V.gantt(box, ["CPU", "GPU"], hostSim(cpu, gpu, s >= 5, 3).items, { T: 24, unit: "ms", tick: 2 });
          V.callout(box, [
            "Baseline: CPU 5.0 ms + GPU 3 ms, serialized → 8 ms/step.",
            "<b>CUDA Graphs</b> (H6): 300 launches → 1 replay.",
            "<b>GPU-side sampling</b>: top-p/temperature as kernels, not Python loops.",
            "<b>Separate processes</b>: API server + detokenizer off the engine loop (vLLM V1). No GIL contention.",
            "<b>Persistent batch</b>: keep input tensors on the GPU, update only what changed.",
            "<b>Async scheduling</b>: CPU prepares step N+1 during step N → period = max(CPU, GPU)."
          ][s] + " CPU " + V.f(cpu, 2) + " ms → period <b>" + V.f(per, 2) + " ms</b>, GPU busy " + V.f(100 * gpu / per, 0) + "%.", s === 5 ? "ok" : "key");
        }
      },
      {
        t: "Spot it in a timeline",
        say: "Host-bound engines have a signature: a CPU lane that never rests and a GPU lane full of holes.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          [0, 5].forEach(o => {
            [["sched", 0, 1.2], ["prep", 1.2, 1.0], ["launch", 2.2, 1.2], ["sample", 3.4, 1.0], ["detok", 4.4, 0.6]].forEach(p =>
              items.push({ lane: "CPU (python)", x: o + p[1], w: p[2], l: p[0], c: p[0] === "launch" ? C.blue : C.orange }));
            [[2.3, 0.45], [2.85, 0.4], [3.3, 0.5]].forEach(k => items.push({ lane: "GPU", x: o + k[0], w: k[1], l: "", c: C.green }));
          });
          V.gantt(box, ["CPU (python)", "GPU"], items, { T: 10, unit: "ms", tick: 1, marks: [{ x: 1.1, l: "idle" }, { x: 4.4, l: "idle" }, { x: 6.1, l: "idle" }, { x: 9.4, l: "idle" }] });
          V.callout(box, "GPU busy 1.35 of 5 ms per step = <b>27%</b>. A 2× faster GEMM would save ~0.7 ms of 5 → 13%. Removing host work could give ~3×.", "warn");
          if (s >= 1) V.cmp(box, [
            { h: "Signals of host-bound", c: C.red, items: ["Gaps between kernels / steps in nsys (H7)", "GPU time per step ≪ wall time per step", "Faster kernels or a faster GPU don't raise tok/s", "One CPU core pinned at 100% (py-spy shows Python hot spots)"] },
            { h: "Don't", c: C.orange, items: ["Tune kernels while the gaps are bigger than the kernels", "Add per-request Python logits processors in the hot loop", "Call .item() / .cpu() inside the step (forces a sync)"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "CPU work 5 ms per step, GPU step 3 ms, with CPU/GPU overlap. What % of the time is the GPU idle?", num: 40, tol: 0.03, unit: "%",
        why: "Overlapped period = max(5, 3) = 5 ms. GPU busy 3 ms → idle 2/5 = 40%." },
      { q: "Serialized loop: CPU 2 ms, GPU 6 ms per step, batch 64. Throughput in tok/s?", num: 8000, tol: 0.02, unit: "tok/s",
        why: "Period = 2 + 6 = 8 ms → 125 steps/s × 64 tokens = 8,000 tok/s. Overlap would give 64/6 ms ≈ 10,667." },
      { q: "Which observation best shows an engine is host-bound?", opts: ["High GPU temperature", "Gaps between kernels; GPU time per step much less than wall time per step", "nvidia-smi shows 100% utilization", "High HBM usage"], a: 1,
        why: "Host-bound means the GPU waits on the CPU — visible as idle gaps and GPU time ≪ step time." },
      { q: "Engine is host-bound (CPU 4 ms > GPU 2 ms). Which change does NOT raise tok/s?", opts: ["CUDA Graphs", "Moving sampling to the GPU", "A 2× faster attention kernel", "Overlapping scheduling with the GPU step"], a: 2,
        why: "The step is set by CPU time. Faster kernels only make the GPU wait longer." }
    ],
    build: {
      task: "Simulate a serving loop to see serialized vs overlapped host work (pure Python: threads + sleep stand in for CPU work and the GPU).",
      steps: [
        "cpu_work() and gpu_step() sleep for CPU_MS and GPU_MS (scaled ×10 so Windows timers are accurate).",
        "Serialized: for each step, cpu_work() then gpu_step().",
        "Overlapped: a 'GPU' thread consumes steps from a queue while the main thread prepares the next one.",
        "Print ms/step, GPU busy % and tok/s; compare with CPU+GPU and max(CPU, GPU)."
      ],
      code: `import time, threading, queue
CPU_MS, GPU_MS, STEPS, BATCH, SCALE = 5.0, 3.0, 30, 32, 10   # SCALE: sleep 10x longer for timer accuracy

def cpu_work(): time.sleep(CPU_MS * SCALE / 1e3)   # schedule + prepare + sample + detok
def gpu_step(): time.sleep(GPU_MS * SCALE / 1e3)   # the forward pass (sleep releases the GIL, like a GPU)

def serialized():
    for _ in range(STEPS):
        cpu_work(); gpu_step()

def overlapped():                                    # CPU prepares step N+1 while the "GPU" runs step N
    q = queue.Queue(maxsize=1)
    def gpu_loop():
        for _ in range(STEPS):
            q.get(); gpu_step()
    th = threading.Thread(target=gpu_loop); th.start()
    for _ in range(STEPS):
        cpu_work(); q.put(1)
    th.join()

for name, fn in (("serialized", serialized), ("overlapped", overlapped)):
    t = time.perf_counter(); fn(); wall = (time.perf_counter() - t) / SCALE
    per = wall / STEPS * 1e3
    print(f"{name:10}: {per:.2f} ms/step, GPU busy {GPU_MS/per:.0%}, {BATCH*STEPS/wall:,.0f} tok/s")
print(f"predicted : {CPU_MS+GPU_MS:.1f} ms serialized, {max(CPU_MS, GPU_MS):.1f} ms overlapped")`,
      check: "Serialized ≈ 8 ms/step (37–38% busy, ~4,000 tok/s); overlapped ≈ 5–5.5 ms/step (55–60% busy, ~6,000 tok/s; sleep jitter adds a little). Set CPU_MS = 2 and overlapped drops to ≈ 3 ms/step at ~100% busy."
    },
    misc: [
      "Why Python hurts: the GIL means the scheduler, input prep, sampling, detokenization and HTTP handling all compete for one core. vLLM V1 splits the API server/tokenizer into its own process (talking to the EngineCore over ZeroMQ), keeps a persistent batch on the GPU, and offers async scheduling; SGLang's overlap scheduler runs the CPU for batch N+1 while the GPU runs batch N; TensorRT-LLM keeps the loop in C++ (S7).",
      "Overlap has a dependency problem: step N+1's inputs include the token sampled at step N. Engines solve it by keeping sampled IDs on the GPU and letting the next step read them there, so the CPU only needs the token later for detokenization/streaming — which can lag one step behind.",
      "Hidden host costs: tokenizing a 100K-token prompt (tens of ms → TTFT), structured-output grammar masks computed per token on the CPU (S11), per-request Python logits processors, building large block tables for long contexts, and garbage-collector pauses that show up as random long steps in P99 TPOT (P1).",
      "Rule of thumb from the formula: GPU idle ≈ max(0, CPU − GPU) per step with overlap. As kernels get faster (FP8, better attention), the same CPU code becomes the bottleneck — host overhead is a moving target that every engine rewrite chases."
    ]
  };

  // ═════════════════════════════════════════════════════
  L.H9 = {
    min: 50,
    goals: [
      "Recite the bandwidth ladder: HBM ~3,350 ▸ NVLink ~900 ▸ PCIe5 ~64 ▸ IB 400G ~50 GB/s",
      "Compute transfer time = latency + bytes ÷ bandwidth for KV, activations and weights",
      "Explain why tensor parallelism stays inside an NVLink node and what crosses nodes instead"
    ],
    frames: [
      {
        t: "The bandwidth ladder",
        say: "Every step down the ladder costs you roughly an order of magnitude. These four numbers decide TP size, KV transfer and offload plans.",
        steps: 4,
        v: (box, s, V) => {
          V.bars(box, LINKS.slice(0, s + 1).map(k => ({ l: k.l, v: k.bw, c: k.c })), { unit: "GB/s", max: 3350, digits: 0 });
          V.callout(box, [
            "<b>HBM</b>: an H100 reading its own memory, ~3,350 GB/s. The decode speed limit (H2).",
            "<b>NVLink</b>: GPU ↔ GPU inside one node, ~900 GB/s per H100 — 3.7× below HBM.",
            "<b>PCIe 5 x16</b>: GPU ↔ CPU / NIC / SSD, ~64 GB/s per direction — 14× below NVLink.",
            "<b>InfiniBand NDR</b>: node ↔ node, 400 Gb/s ÷ 8 = <b>50 GB/s</b> per NIC — 18× below NVLink, 67× below HBM."
          ][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "Inside an 8-GPU H100 node (HGX)",
        say: "Above: NVSwitch chips connect every GPU to every other at full NVLink speed. Below: PCIe switches link GPUs to CPUs and to one 400G NIC each.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 400);
          const gx = i => 20 + i * 88, GY = 150, GW = 72, GH = 44;
          V.text(sv, 360, 12, "NVSwitch fabric: any GPU ↔ any GPU at ~900 GB/s, one hop", { size: 12, color: C.teal, weight: 600 });
          for (let j = 0; j < 4; j++) {
            const nx = 30 + j * 172;
            for (let i = 0; i < 8; i++) {
              const l = V.s(sv, "line", { x1: gx(i) + GW / 2, y1: GY, x2: nx + 70, y2: 66 });
              l.style.cssText = "stroke:" + C.teal + ";stroke-opacity:.3;stroke-width:1.2";
            }
            V.rbox(sv, nx, 30, 140, 36, "NVSwitch " + (j + 1), { c: C.teal, fs: 12 });
          }
          if (s >= 1) for (let j = 0; j < 4; j++) {
            const px = 25 + j * 176;
            [0, 1].forEach(k => {
              const l = V.s(sv, "line", { x1: gx(2 * j + k) + GW / 2, y1: GY + GH, x2: px + 75, y2: 250 });
              l.style.cssText = "stroke:" + C.orange + ";stroke-width:1.5";
              const n = V.s(sv, "line", { x1: px + 75, y1: 280, x2: px + 33 + k * 84, y2: 310 });
              n.style.cssText = "stroke:" + C.orange + ";stroke-width:1.5";
              V.rbox(sv, px + k * 84, 310, 66, 28, "NIC", { c: C.red, fs: 11, on: s === 2 && j === 0 && k === 0 });
            });
            V.rbox(sv, px, 250, 150, 30, "PCIe switch", { c: C.orange, fs: 11 });
          }
          for (let i = 0; i < 8; i++) V.rbox(sv, gx(i), GY, GW, GH, "GPU " + i, { c: C.green, sub: "80 GB", on: s === 2 && (i === 0 || i === 5) });
          if (s >= 1) V.text(sv, 360, 360, "PCIe5 ~64 GB/s to CPU & NIC · each NIC: InfiniBand 400 Gb/s ≈ 50 GB/s to other nodes", { size: 12, color: C.orange });
          if (s === 2) {
            V.arrow(sv, gx(0) + 36, GY, 100, 66, { c: C.green, w: 4 });
            V.arrow(sv, 100, 66, gx(5) + 36, GY, { c: C.green, w: 4 });
            V.arrow(sv, gx(0) + 30, GY + GH, 95, 250, { c: C.red, w: 4 });
            V.arrow(sv, 95, 280, 58, 310, { c: C.red, w: 4 });
            V.arrow(sv, 58, 338, 58, 385, { c: C.red, w: 4 });
            V.text(sv, 70, 390, "→ node 2", { size: 12, color: C.red, anchor: "start", weight: 700 });
          }
          if (s === 2) V.callout(box, "<span style='color:" + C.green + "'>Green</span>: GPU 0 → GPU 5 over NVSwitch, ~900 GB/s. <span style='color:" + C.red + "'>Red</span>: GPU 0 → another node via PCIe → NIC → IB, ~50 GB/s. <b>18× slower.</b>", "warn");
        }
      },
      {
        t: "PCIe-only boxes: no fast GPU ↔ GPU path",
        say: "Many servers (L40S, consumer cards) have no NVLink. GPU ↔ GPU traffic rides PCIe and may cross the CPU — slow and shared.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 260, 10, 200, 40, "CPU (root complex)", { c: C.gray, on: s === 1 });
          [0, 1].forEach(j => {
            const px = 70 + j * 380;
            V.arrow(sv, 360, 50, px + 100, 100, { c: s === 1 ? C.red : C.orange, w: s === 1 ? 4 : 2 });
            V.rbox(sv, px, 100, 200, 34, "PCIe switch", { c: C.orange, fs: 12 });
            for (let k = 0; k < 4; k++) {
              const x = px - 50 + k * 75, id = j * 4 + k;
              const hot = s === 1 && (id === 1 || id === 6);
              const l = V.s(sv, "line", { x1: px + 100, y1: 134, x2: x + 32, y2: 180 });
              l.style.cssText = "stroke:" + (hot ? C.red : C.orange) + ";stroke-width:" + (hot ? 4 : 1.5);
              V.rbox(sv, x, 180, 64, 40, "GPU " + id, { c: C.green, on: hot, fs: 12 });
            }
          });
          V.text(sv, 360, 240, "every GPU link ≤ ~64 GB/s, and each switch uplink is shared by 4 GPUs", { size: 11, opacity: 0.8 });
          if (s >= 1) {
            const msg = 4096 * 8192 * 2, per = 1.75 * msg;
            V.bars(box, [
              { l: "NVSwitch node", v: per / 900e9 * 1000, c: C.teal },
              { l: "PCIe-only box", v: per / 64e9 * 1000, c: C.red, note: "best case" }
            ], { unit: "ms per all-reduce", digits: 2 });
            V.callout(box, "One TP8 all-reduce of a 4,096-token × 8192 BF16 activation (64 MiB): each GPU sends 1.75 × 64 MiB = 117 MB. Llama-3-70B does <b>160</b> of these per forward pass.", "warn");
          }
        }
      },
      {
        t: "Transfer time = latency + bytes ÷ bandwidth",
        say: "Big transfers are bandwidth-bound; small messages are latency-bound. Check which regime you're in before choosing a link.",
        steps: 2,
        v: (box, s, V) => {
          const big = 1073741824, small = 16384;
          if (s === 0) {
            V.bars(box, LINKS.map((k, i) => ({ l: k.s, v: xferMs(big, i), c: k.c })), { unit: "ms", digits: 2 });
            V.callout(box, "<b>1 GiB of KV</b> (one 8K-token Llama-3-8B session, M1): NVLink ≈ 1.2 ms, PCIe5 ≈ 17 ms, IB ≈ 21 ms. Bandwidth dominates; latency (µs) is noise.");
          } else {
            V.bars(box, LINKS.map((k, i) => ({ l: k.s, v: xferMs(small, i) * 1000, c: k.c, note: "latency " + k.lat + " µs" })), { unit: "µs", digits: 2 });
            V.callout(box, "<b>16 KiB</b> (one token's 70B activation, 8192 × 2 B): the bytes take ~0.02–0.3 µs, latency takes 3–5 µs. Small messages → <b>latency-bound</b>; batch them or fuse collectives.", "warn");
          }
        }
      },
      {
        t: "Why tensor parallelism stays inside a node",
        say: "TP splits every layer across GPUs, so every layer ends in an all-reduce. Llama-3-70B on 8 GPUs: 80 layers × 2 = 160 all-reduces per forward.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Attention", s: "8 q heads per GPU", c: C.purple },
            { l: "All-reduce", s: "T × 8192 × 2 B", c: C.red },
            { l: "MLP", s: "1/8 of FFN columns", c: C.blue },
            { l: "All-reduce", s: "T × 8192 × 2 B", c: C.red },
            { l: "× 80 layers", s: "= 160 all-reduces", c: C.gray }
          ], s === 0 ? 4 : null);
          if (s === 1) {
            V.bars(box, [
              { l: "compute @ peak", v: 2 * 70e9 * 4096 / (8 * 989e12) * 1000, c: C.green, note: "2 × 70B × 4096 ÷ 8 GPUs" },
              { l: "comm: NVLink", v: tpMs(4096, 1), c: C.teal },
              { l: "comm: PCIe5", v: tpMs(4096, 2), c: C.orange },
              { l: "comm: IB 400G", v: tpMs(4096, 3), c: C.red }
            ], { unit: "ms", digits: 0 });
            V.callout(box, "<b>Prefill, 4,096 tokens</b>: each GPU sends 160 × 1.75 × 64 MiB ≈ 18.8 GB. NVLink: ~21 ms, can hide under ~72 ms of compute. IB: ~376 ms — 5× the compute.", "warn");
          } else if (s === 2) {
            V.bars(box, [
              { l: "decode compute (memory)", v: 17.5 / 3.35, c: C.green, note: "17.5 GB/GPU ÷ 3.35 TB/s" },
              { l: "comm: NVLink", v: tpMs(64, 1), c: C.teal },
              { l: "comm: PCIe5", v: tpMs(64, 2), c: C.orange },
              { l: "comm: IB 400G", v: tpMs(64, 3), c: C.red }
            ], { unit: "ms", digits: 2 });
            V.callout(box, "<b>Decode, batch 64</b>: 1 MiB per all-reduce, latency matters too. NVLink adds ~0.8 ms to a 5.2 ms step; IB adds ~6.7 ms → step time more than doubles. <b>TP inside the node, PP/DP across nodes (D1).</b>", "ok");
          } else V.callout(box, "Each all-reduce must finish before the next layer starts — it sits on the critical path of every layer.");
        }
      },
      {
        t: "Lab: move bytes over each link",
        say: "Pick what you're moving and how many tokens. Bars show the time on each link (latency + bytes ÷ bandwidth × links used in parallel).",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "w", l: "Payload", v: "kv8", opts: [["kv8", "KV of one Llama-3-8B session"], ["kv70", "KV of one Llama-3-70B session"], ["tp70", "TP8 all-reduce traffic per GPU, 70B prefill"], ["w8", "Weights: Llama-3-8B BF16 (16 GB)"], ["w70", "Weights: Llama-3-70B BF16 (140 GB)"]] },
            { id: "t", l: "Tokens (KV / prefill payloads)", min: 256, max: 131072, step: 256, v: 8192 },
            { id: "n", l: "Links used in parallel", min: 1, max: 8, step: 1, v: 1 }
          ], (x, out) => {
            const bytes = { kv8: 131072 * x.t, kv70: 327680 * x.t, tp70: 160 * 1.75 * 16384 * x.t, w8: 16e9, w70: 140e9 }[x.w];
            const ms = LINKS.map((k, i) => xferMs(bytes, i, x.n));
            V.kv(out, [
              ["Bytes to move", "<b>" + V.f(bytes / 1e9, 2) + " GB</b>" + (x.w[0] === "w" ? " (token slider not used)" : "")],
              ["Fastest network option (IB × " + x.n + ")", V.f(ms[3], 1) + " ms"],
              ["NVLink vs IB", V.f(ms[3] / ms[1], 1) + "× faster"]
            ]);
            V.bars(out, LINKS.map((k, i) => ({ l: k.s, v: ms[i], c: k.c, note: ms[i] >= 1000 ? V.f(ms[i] / 1000, 2) + " s" : "" })), { unit: "ms", digits: 1 });
            const hint = { kv8: "P→D disaggregation (D4) ships this per request: NVLink in-node is ~free; over IB keep it under your TTFT budget.",
              kv70: "70B KV is 2.5× the 8B per token (320 vs 128 KiB) — long sessions over IB cost real TTFT.",
              tp70: "Compare with ~18 ms of compute per 1K tokens at peak: only NVLink keeps TP comm smaller than compute.",
              w8: "Cold start: weights usually come over PCIe from host RAM/SSD — each GPU loading its own shard in parallel helps.",
              w70: "140 GB over one PCIe5 link ≈ 2.2 s; 8 GPUs each loading 17.5 GB in parallel ≈ 0.27 s (if storage keeps up)." }[x.w];
            V.callout(out, hint);
          });
        }
      },
      {
        t: "What travels on which link",
        say: "Match each traffic type to the link that can afford it. Per token, TP traffic is ~280× pipeline-parallel traffic.",
        steps: 2,
        v: (box, s, V) => {
          V.bars(box, [
            { l: "TP8 all-reduces (per GPU)", v: 160 * 1.75 * 16384 / 1000, c: C.red, note: "every layer" },
            { l: "KV for P→D transfer", v: 327680 / 1000, c: C.purple, note: "once per prompt token" },
            { l: "PP stage boundary", v: 16384 / 1000, c: C.green, note: "8192 × 2 B, once per stage" }
          ], { unit: "KB per token (Llama-3-70B)", digits: 1 });
          if (s >= 1) V.cmp(box, [
            { h: "NVLink (inside node)", c: C.teal, items: ["Tensor-parallel all-reduces", "Expert-parallel all-to-all for MoE (D6)", "KV hand-off between GPUs in the same box"] },
            { h: "InfiniBand / RDMA (across nodes)", c: C.red, items: ["Pipeline-parallel activations (tiny)", "Prefill → decode KV transfer (D4), GPUDirect RDMA", "Data-parallel replicas: no per-token traffic at all"] },
            { h: "PCIe (host side)", c: C.orange, items: ["Weight loading at startup (F11)", "KV offload to CPU RAM / SSD (M5)", "Inputs and sampled tokens each step"] }
          ]);
          if (s >= 1) V.callout(box, "Classic mistake: TP across PCIe-only GPUs or across nodes. Use TP ≤ GPUs per NVLink domain, then PP or DP beyond it.", "warn");
        }
      }
    ],
    quiz: [
      { q: "1 GiB of KV (an 8K-token Llama-3-8B session) over PCIe 5 x16 at 64 GB/s takes about how many ms?", num: 16.8, tol: 0.05, unit: "ms",
        why: "1,073,741,824 B ÷ 64e9 B/s ≈ 16.8 ms. Over NVLink (900 GB/s) ≈ 1.2 ms; over 400G IB (50 GB/s) ≈ 21 ms." },
      { q: "Loading Llama-3-70B BF16 weights (140 GB) through ONE PCIe 5 x16 link (64 GB/s). Seconds?", num: 2.19, tol: 0.05, unit: "s",
        why: "140 ÷ 64 ≈ 2.19 s — a lower bound; storage is often slower. Loading 8 shards in parallel on 8 links ≈ 0.27 s." },
      { q: "Why keep tensor parallelism inside one node?", opts: ["TP needs more memory than PP", "TP does all-reduces in every layer; only NVLink-class bandwidth keeps them from dominating step time", "InfiniBand doesn't support all-reduce", "TP only works with 8 GPUs"], a: 1,
        why: "160 all-reduces per forward for 70B; at 50 GB/s IB they cost more than the compute itself." },
      { q: "400 Gb/s InfiniBand is how many GB/s?", opts: ["400", "100", "50", "3.2"], a: 2,
        why: "Network speeds are in bits: 400 ÷ 8 = 50 GB/s (before protocol overhead)." }
    ],
    build: {
      task: "Write link_calc.py: a transfer-time calculator for the bandwidth ladder, plus one measured number from your own machine.",
      steps: [
        "Table of links: bandwidth (GB/s) and latency (s).",
        "xfer(bytes, link) = latency + bytes ÷ bandwidth; ring all-reduce bytes = 2(N−1)/N × message.",
        "Print times for: 1 GiB KV session, 140 GB of 70B weights, TP8 all-reduces of a 4K-token 70B prefill.",
        "Measure host memcpy bandwidth with NumPy as your 'one measured value'."
      ],
      code: `import time
import numpy as np
LINKS = {"HBM3": (3350, 0.0), "NVLink4": (900, 3e-6), "PCIe5x16": (64, 5e-6), "IB-400G": (50, 5e-6)}  # GB/s, s

def xfer(nbytes, link, n_links=1):
    bw, lat = LINKS[link]
    return lat + nbytes / (bw * 1e9 * n_links)

def ring_allreduce_bytes(msg, n_gpus):              # bytes each GPU sends
    return 2 * (n_gpus - 1) / n_gpus * msg

kv_8k = 2 * 32 * 8 * 128 * 2 * 8192                 # Llama-3-8B, 8K tokens = 1 GiB
w_70b = 140e9
tp_prefill = 160 * ring_allreduce_bytes(4096 * 8192 * 2, 8)    # 70B TP8, 4K-token prefill
for name, b in (("KV 8K session", kv_8k), ("70B weights", w_70b), ("TP8 prefill comm", tp_prefill)):
    row = "  ".join(f"{l} {xfer(b, l) * 1e3:9.1f} ms" for l in LINKS)
    print(f"{name:17} {b / 1e9:7.2f} GB | {row}")

a = np.ones(256 * 2**20, dtype=np.uint8)            # one real measurement: host memcpy
b = np.empty_like(a)
np.copyto(b, a)
t = time.perf_counter()
for _ in range(10):
    np.copyto(b, a)
dt = (time.perf_counter() - t) / 10
print(f"measured host memcpy: {2 * a.nbytes / dt / 1e9:.1f} GB/s (read + write)")`,
      check: "KV 8K session: 1.07 GB → NVLink ≈ 1.2 ms, PCIe ≈ 16.8 ms, IB ≈ 21.5 ms. 70B weights over PCIe ≈ 2,188 ms. Host memcpy prints a few to a few tens of GB/s — far below HBM."
    },
    misc: [
      "Read datasheet numbers carefully. H100 NVLink '900 GB/s' is the total of 18 links counting both directions (~450 GB/s each way). PCIe 5 x16 is ~64 GB/s per direction (~50–55 achieved). 400 Gb/s IB is 50 GB/s per direction per NIC; an HGX node has 8 such NICs (one per GPU) for 400 GB/s aggregate. The ladder uses round numbers — good for estimates, not for SLAs.",
      "A ring all-reduce sends 2(N−1)/N × message per GPU and needs 2(N−1) sequential steps, so latency also grows with N. NCCL picks ring or tree algorithms and LL/LL128/Simple protocols by message size; NVSwitch also supports in-switch reduction (NVLS/SHARP). Collectives are covered in D2.",
      "GPUDirect RDMA lets the NIC read/write GPU memory directly, skipping a bounce through host RAM; GPUDirect Storage does the same for NVMe. Without them every transfer pays an extra PCIe hop and a CPU copy. Disaggregated serving (D4) depends on this for fast KV hand-off (libraries like NIXL / Mooncake).",
      "Bigger NVLink domains change the rules: GB200 NVL72 connects 72 GPUs in one NVLink domain, so 'inside a node' becomes 'inside the rack' and TP/EP can span far more GPUs. AMD MI300X uses Infinity Fabric (~900 GB/s class) in a similar 8-GPU layout (H10)."
    ]
  };
})();
