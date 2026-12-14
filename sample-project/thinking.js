// "Think like an inference engineer" tab.
// 1) Method & lenses: the reasoning habits, 2) Scenario drills: graded step-by-step reasoning with spaced repetition,
// 3) Estimation gym: endless randomized back-of-envelope questions.
(function () {
  "use strict";
  const root = document.getElementById("tab-think");
  if (!root || !window.hub) return;
  const { el, save, today, addDays } = window.hub;

  function store() {
    const s = window.hub.state();
    s.think = s.think || {};
    s.think.drills = s.think.drills || {};
    s.think.gym = s.think.gym || { n: 0, ok: 0, streak: 0, best: 0, byType: {} };
    return s.think;
  }

  const css = `
  .th-sub{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
  .th-sub button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  .th-intro{border-left:4px solid var(--accent);background:var(--panel2);padding:10px 14px;border-radius:6px;margin-bottom:16px}
  .th-loop{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:10px 0 18px}
  .th-loop .st{background:var(--panel);border:1px solid var(--border);border-radius:10px;padding:8px 10px;min-width:120px;max-width:170px;font-size:13px}
  .th-loop .st b{display:block;font-size:14px}
  .th-loop .ar{color:var(--muted);font-size:18px}
  .th-lenses{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px}
  .th-lens{background:var(--panel);border:1px solid var(--border);border-top:4px solid var(--lc);border-radius:10px;padding:14px}
  .th-lens h3{display:flex;gap:8px;align-items:center}
  .th-lens .ask{font-weight:600;margin:6px 0 8px}
  .th-lens ol,.th-lens ul{margin:4px 0 8px 18px;padding:0}
  .th-lens li{margin:2px 0}
  .th-lens .say{font-style:italic;background:var(--panel2);border-radius:6px;padding:8px 10px;margin:8px 0;font-size:14px}
  .th-lens .lbl,.th-x .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-top:8px}
  .th-red li{color:var(--warn)}
  .th-chip{display:inline-block;margin:2px 4px 2px 0;padding:1px 9px;border-radius:999px;border:1px solid var(--border);font-size:12px;background:none}
  .th-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
  .th-card{background:var(--panel);border:1px solid var(--border);border-left:5px solid var(--lc);border-radius:10px;padding:12px;cursor:pointer}
  .th-card:hover{box-shadow:var(--shadow)}
  .th-card .t{font-weight:600;margin:4px 0}
  .th-card .meta{font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap}
  .th-run{max-width:900px;margin:0 auto}
  .th-sit{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:14px}
  .th-sit pre{background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:10px;overflow:auto;margin:10px 0 0;white-space:pre;line-height:1.35}
  .th-step{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:12px;animation:thIn .3s ease}
  .th-step.done{opacity:.85}
  .th-step .n{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
  .th-step .p{font-weight:600;margin:4px 0 10px}
  .th-step input[type=number]{width:160px}
  .th-opt{display:block;width:100%;text-align:left;margin:6px 0;padding:8px 12px}
  .th-opt.good{border-color:var(--ok);background:rgba(39,174,96,.12)}
  .th-opt.bad{border-color:var(--warn);background:rgba(242,153,74,.10)}
  .th-opt .why{display:block;font-size:13px;color:var(--muted);margin-top:4px}
  .th-res{margin-top:10px;border-radius:8px;padding:10px 12px;background:var(--panel2);white-space:pre-wrap}
  .th-res.ok{border-left:4px solid var(--ok)} .th-res.mid{border-left:4px solid var(--accent)} .th-res.no{border-left:4px solid var(--warn)}
  .th-keys label{display:flex;gap:8px;align-items:flex-start;margin:4px 0;font-size:14px}
  .th-sum{border:2px solid var(--accent);border-radius:12px;padding:16px;background:var(--panel)}
  .th-score{font-size:28px;font-weight:700}
  .th-tl{position:relative;margin-top:12px;font-size:12px}
  .th-tl .lane{display:grid;grid-template-columns:110px 1fr;align-items:center;gap:8px;margin:4px 0}
  .th-tl .track{position:relative;height:26px;background:var(--panel2);border-radius:4px}
  .th-tl .blk{position:absolute;top:2px;bottom:2px;border-radius:3px;color:#111;font-size:11px;overflow:hidden;white-space:nowrap;padding:3px 4px;box-sizing:border-box}
  .th-tl .axis{display:grid;grid-template-columns:110px 1fr;gap:8px;color:var(--muted)}
  .th-gym{max-width:760px;margin:0 auto}
  .th-q{font-size:18px;font-weight:600;margin:10px 0}
  .th-given{font-family:Consolas,monospace;font-size:13px;background:var(--panel2);border-radius:8px;padding:8px 10px;white-space:pre-wrap}
  .th-stats{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 14px}
  .th-tpl{counter-reset:s;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px;margin:8px 0 18px}
  .th-tpl div{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:13px}
  .th-tpl div::before{counter-increment:s;content:counter(s) ". ";font-weight:700;color:var(--accent)}
  @keyframes thIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
  `;
  document.head.append(el("style", null, css));

  // ── content: lenses ───────────────────────────────────
  const LENSES = [
    {
      id: "mem", icon: "🧠", name: "Memory first", color: "#27ae60",
      ask: "Where does every byte live, and which resource runs out first?",
      steps: ["Weights = params × bytes/param (÷ TP per GPU)", "KV = bytes/token × tokens × concurrent sequences", "Activations + workspace + CUDA graphs + context (≈ 2–6 GB)", "Allocator slack / fragmentation (utilization ≈ 0.9)", "What's left decides concurrency — that's usually the real limit"],
      red: ["“It fits” said without a number", "Trusting nvidia-smi as allocated memory", "Mixing GB and GiB, or bits and bytes", "Forgetting that KV scales with concurrency × context, not just context"],
      say: "“Weights take 16 GB, so 56 GB is left for KV at 0.9 utilization. At 128 KiB per token that's ~450K tokens — about 55 sessions at 8K. Memory, not compute, caps us.”",
      topics: ["M7", "M1", "Q5", "X7", "F12"]
    },
    {
      id: "bot", icon: "🔍", name: "Find the bottleneck", color: "#f2994a",
      ask: "Which resource would hit its ceiling first: compute, HBM bandwidth, CPU/launch, network, or the queue?",
      steps: ["Compute the ideal time for each resource: FLOPs ÷ peak, bytes ÷ BW, kernels × launch cost, bytes ÷ link BW", "The largest one is your floor; compare it with the measured time", "If measured ≫ every floor → overhead or idle gaps: look at the timeline, not the kernels", "Fix the biggest term; re-predict; repeat"],
      red: ["Optimizing kernels while the GPU is idle half the time", "Quantizing to speed up a CPU-bound loop", "Reading “GPU util 100%” as “compute-bound” (it only means a kernel was running)"],
      say: "“Batch-1 decode on an 8B model should be ~200 tok/s from bandwidth. We see 40, so we aren't bandwidth-bound — something else is eating 80% of the step. I'd open an Nsight timeline before touching kernels.”",
      topics: ["H1", "H2", "H3", "H7", "H8"]
    },
    {
      id: "pred", icon: "📐", name: "Predict, then measure", color: "#4f9cf9",
      ask: "What number do I expect before I run it — and what would surprise me?",
      steps: ["Write the predicted number (and the formula) first", "Change one variable at a time; keep a fixed environment fingerprint", "Warm up, synchronize, repeat; report median and p90/p99, not a single run", "Big gap between prediction and result = your model of the system is wrong → that's the interesting part"],
      red: ["Benchmarks with no warmup, or no torch.cuda.synchronize", "Single-run comparisons", "Reporting averages for latency", "Changing 3 knobs at once"],
      say: "“I expected 1.8× from FP8 at batch 8 because decode is bandwidth-bound; we got 1.3×. The gap is dequant/scale overhead in the attention path — here's the profile that shows it.”",
      topics: ["P2", "H7", "F8", "O5"]
    },
    {
      id: "trade", icon: "⚖️", name: "Trade-off triangle", color: "#bb6bd9",
      ask: "Which corner — latency, throughput/cost, or quality — is the SLO protecting, and what does each knob cost the others?",
      steps: ["Name the SLO (TTFT p95, TPOT p99, $/M tokens, quality floor)", "Every knob moves along the triangle: batch size, TP degree, quantization, spec decode, chunk size", "State the cost of a knob, not just its benefit", "Pick the cheapest point that meets the SLO; keep headroom"],
      red: ["“Maximize throughput” with no latency bound", "Spec decode for high-batch throughput jobs", "Quantization without a quality check"],
      say: "“Bigger batches give 3× throughput but push TPOT from 20 ms to 45 ms. Our SLO is 50 ms p99, so batch 64 is the limit — beyond that we're trading SLO for cost.”",
      topics: ["F8", "P1", "P5", "S6", "Q5"]
    },
    {
      id: "work", icon: "📊", name: "Workload shape", color: "#2dd4bf",
      ask: "What does the traffic actually look like — lengths, reuse, burstiness, concurrency?",
      steps: ["Input and output length distributions (not averages)", "Prefix reuse: system prompts, multi-turn, agents, RAG docs", "Arrival pattern: bursts, diurnal peaks, batch jobs", "Then pick the design: prefill-heavy vs decode-heavy, caching, routing, P/D split"],
      red: ["Benchmarking with fixed 512-in/128-out when production is 20K-in/200-out", "Ignoring prefix reuse in agent traffic", "Sizing on the daily average instead of the peak"],
      say: "“This agent workload is 90% prefill and 85% of it is a reusable prefix — so cache hit rate and KV-aware routing matter more than decode kernels.”",
      topics: ["S10", "A1", "A2", "M3", "D5"]
    },
    {
      id: "corr", icon: "✅", name: "Correctness before speed", color: "#eb5757",
      ask: "How do I know the fast version computes the same thing?",
      steps: ["Golden reference (HF / FP32) on fixed prompts", "Compare layer by layer; bisect to the first divergence", "Separate numeric noise (tiny, unstructured) from bugs (structured, large)", "Quality evals for any numeric change (quantization, new kernel)"],
      red: ["“The text looks fine”", "Comparing only the final generated strings", "No test that runs batch > 1 (masking/padding bugs hide there)"],
      say: "“Top-1 agreement with HF is 99.7% and the mismatches all have top-2 margins under 0.05 — BF16 noise, not a bug. Batch-8 logits match batch-1 to 1e-3.”",
      topics: ["F14", "Q4", "F11"]
    },
    {
      id: "fail", icon: "🧯", name: "Failure & operations", color: "#e879a6",
      ask: "What happens at 2× load, when a GPU dies, when a pod restarts, or after 6 hours?",
      steps: ["Overload: admission control, backpressure, shed or queue with a bound", "Node loss: what state (KV, prefix cache, sessions) disappears and how fast you recover", "Cold start: time-to-ready vs the burst length", "Slow drift: leaks, fragmentation, cache-hit decay — which metric would show it first?"],
      red: ["Autoscaling that assumes instant replicas", "No metric for queue time, preemptions or KV usage", "Liveness probes that kill pods during weight load"],
      say: "“If a replica dies we lose its prefix cache, so TTFT for those sessions jumps for ~a minute. That's acceptable; what isn't is the 4-minute cold start, so we keep one warm spare.”",
      topics: ["D8", "P7", "S4", "O4", "P3"]
    },
    {
      id: "design", icon: "🏗", name: "Design review", color: "#e2b93b",
      ask: "Can I defend this design with numbers, end to end?",
      steps: ["Requirements & SLOs", "Workload numbers", "Sizing math (memory → concurrency → GPUs)", "Architecture (routing, caching, parallelism, P/D)", "Bottlenecks & trade-offs", "Failure modes & ops (deploy, observe, roll back)", "Cost per M tokens", "What I'd measure first to validate"],
      red: ["Drawing boxes before doing the sizing math", "No failure-mode section", "Not saying what you would measure"],
      say: "“Peak is 10K output tok/s; one H100 sustains ~2.5K at our SLO, so 5 GPUs at peak plus N+1. Before committing I'd load-test with replayed traces to confirm the 2.5K number.”",
      topics: ["D3", "P6", "P5", "D4"]
    }
  ];
  const lensOf = Object.fromEntries(LENSES.map(l => [l.id, l]));

  const LOOP = [
    ["Clarify", "SLO, workload, constraints"], ["Estimate", "back-of-envelope floor for each resource"], ["Measure", "warm, synced, distributions"],
    ["Locate", "timeline → biggest gap"], ["Predict", "“fix X → expect Y”"], ["Change one thing", "keep everything else fixed"],
    ["Verify", "speed AND correctness"], ["Write it up", "numbers, graph, lesson"]
  ];
  const ANSWER_TEMPLATE = ["Restate the goal and SLO", "Ask for / assume workload numbers", "Memory math → concurrency", "Throughput math → GPU count", "Architecture sketch", "Name the bottleneck and the trade-off", "Failure modes & operations", "Cost", "What you would measure first"];

  // ── content: scenario drills ──────────────────────────
  const DRILLS = [
    {
      id: "d70b", title: "Fit Llama-3-70B with 32K context on 2×H100", lenses: ["mem", "trade"], level: "Core",
      situation: "Product wants Llama-3-70B with 32K-token context on one 2×H100-80GB box (TP=2). How many concurrent full-length sessions can you promise?",
      data: "Llama-3-70B: 70B params · 80 layers · 8 KV heads · head_dim 128\nH100: treat as 80 GB each · gpu_memory_utilization 0.9 · ~4 GB/GPU for activations, graphs, context\nWeights BF16 unless you decide otherwise",
      steps: [
        { type: "num", p: "BF16 weights — total GB across both GPUs?", unit: "GB", ans: 140, tol: 0.1, explain: "70e9 params × 2 bytes = 140 GB (70 GB per GPU with TP=2)." },
        { type: "num", p: "GB left for KV across both GPUs (can be negative)?", unit: "GB", ans: -4, abs: 6, explain: "2 × 80 × 0.9 = 144 GB usable − 140 weights − 2 × 4 overhead = −4 GB. It doesn't even fit — before a single token of KV." },
        { type: "mcq", p: "What's the best first move?", opts: [
          { t: "FP8 weights (after a quality check)", ok: true, why: "Halves weights to 70 GB on hardware with native FP8 — frees ~70 GB for KV. Must be validated with evals (Q4)." },
          { t: "Lower gpu_memory_utilization to 0.8", why: "Gives the engine less memory, not more." },
          { t: "Enable prefix caching", why: "Reuses KV between requests; it doesn't create memory for the first one." },
          { t: "Go to TP=4 on 4 GPUs", why: "Works, but doubles cost. Valid if quality can't tolerate FP8 — mention it as the fallback." }
        ] },
        { type: "num", p: "KV bytes per 32K session (BF16 KV) — in GB?", unit: "GB", ans: 10.74, tol: 0.1, explain: "2 (K,V) × 80 layers × 8 heads × 128 dim × 2 B = 327,680 B = 320 KiB/token. × 32,768 tokens = 10 GiB ≈ 10.74 GB." },
        { type: "num", p: "With FP8 weights and BF16 KV, how many concurrent 32K sessions fit?", unit: "sessions", ans: 6, abs: 1, explain: "144 − 70 − 8 = 66 GB for KV → 66 ÷ 10.74 ≈ 6.1 → 6 sessions. FP8 KV would roughly double that to ~12." },
        { type: "think", p: "What do you tell the product owner — beyond the single number?", keys: [
          "6 is the worst case (all sessions at full 32K); real concurrency depends on the length distribution",
          "FP8 KV cache ≈ doubles it, with a quality check",
          "FP8 weights need a quality/eval sign-off",
          "32K prefills hurt everyone's TTFT → chunked prefill / token budget",
          "Shared system prompts → prefix caching increases effective capacity",
          "Fallback: TP=4 or a second box if quality or SLO isn't met"
        ] }
      ],
      chain: ["Weights first: 140 GB BF16 — already over the 144 GB usable minus overhead", "Fix the dominant term (weights) with FP8 — cheapest lever", "KV per token: 2·L·kv·hd·bytes = 320 KiB → 10 GiB per 32K session", "Remaining memory ÷ per-session KV = concurrency (6)", "Translate worst case into realistic capacity using the length distribution"],
      wrong: ["Using 1 byte/param for BF16", "Assuming 160 GB fully usable", "Forgetting TP splits KV heads — the total KV is the same, it's just spread over 2 GPUs", "Promising 32K × N without saying it's the worst case"],
      topics: ["M7", "M1", "Q5", "D3"]
    },
    {
      id: "d40", title: "Decode is 40 tok/s on an H100 — is that OK?", lenses: ["bot", "pred"], level: "Core",
      situation: "A teammate runs Llama-3-8B (BF16) with plain HF transformers generate(), batch 1, on an H100 SXM. They measure 40 tokens/s and conclude “we need a faster GPU”.",
      data: "H100 SXM: 3.35 TB/s HBM · 989 TF BF16\nLlama-3-8B: ~16 GB BF16 weights, short context",
      steps: [
        { type: "num", p: "Bandwidth ceiling for batch-1 decode (tok/s)?", unit: "tok/s", ans: 209, tol: 0.15, explain: "Every token streams all weights once: 3,350 GB/s ÷ 16 GB ≈ 209 tok/s." },
        { type: "num", p: "What % of that ceiling are they getting?", unit: "%", ans: 19, abs: 4, explain: "40 ÷ 209 ≈ 19%. 80% of each step is not spent reading weights." },
        { type: "mcq", p: "Most likely cause?", opts: [
          { t: "Compute-bound matmuls", why: "Batch-1 decode has arithmetic intensity ≈ 1 FLOP/B, far below the ridge (~295). Compute is idle." },
          { t: "CPU/Python launch overhead between hundreds of small kernels", ok: true, why: "Eager HF launches hundreds of kernels per token through Python; the GPU waits between them." },
          { t: "PCIe bandwidth", why: "Weights are already in HBM; PCIe isn't on the per-token path." },
          { t: "KV cache too large", why: "At short context the KV is a few MB — negligible next to 16 GB of weights." }
        ] },
        { type: "num", p: "Say eager mode launches ~600 kernels per token at ~25 µs effective CPU cost each. What tok/s ceiling does the CPU impose?", unit: "tok/s", ans: 67, tol: 0.12, explain: "600 × 25 µs = 15 ms per token → ~67 tok/s, before the GPU does anything. That's the same order as the measured 40 → CPU-bound." },
        { type: "think", p: "How do you prove it — and what do you predict after the fix?", keys: [
          "Nsight Systems / torch.profiler timeline shows gaps between short kernels",
          "Python thread pegged at ~100% while the GPU is mostly idle",
          "Fix: CUDA graphs / torch.compile(mode=\"reduce-overhead\") or a real engine (vLLM)",
          "Predict a number before the fix: ~150–180 tok/s (70–85% of the BW ceiling)",
          "Quantization or a bigger GPU won't help a CPU-bound loop"
        ] }
      ],
      chain: ["Compute the bandwidth floor: 209 tok/s", "Measured is 5× slower → not bandwidth-bound", "Batch 1 → not compute-bound either", "Remaining suspect: host overhead → confirm on a timeline", "Fix launch overhead, predict, re-measure"],
      wrong: ["Buying a bigger GPU", "INT4 quantization (helps bandwidth-bound decode, not a CPU-bound loop)", "Raising batch size to fix single-user latency"],
      topics: ["H2", "H6", "H8", "X7"]
    },
    {
      id: "dttft", title: "p99 TTFT explodes at 70% load", lenses: ["fail", "work", "bot"], level: "Core",
      situation: "A vLLM deployment serves chat. p50 TTFT stays ~180 ms. p99 TTFT is 400 ms at 50% of max request rate but 6 s at 70%. GPU utilization looks “only 70%”.",
      data: "Dashboard at 70% load:\n  kv_cache_usage        95%\n  num_requests_waiting  rising in bursts\n  num_preemptions       climbing\n  prompt lengths        median 800, p99 24K tokens\n  max_num_seqs          256",
      steps: [
        { type: "mcq", p: "Which signal matters most here?", opts: [
          { t: "GPU utilization 70% — there's headroom", why: "Utilization only says a kernel was running; it says nothing about KV or queueing." },
          { t: "KV usage 95% + rising preemptions", ok: true, why: "KV is the binding resource. Preempted requests get recomputed or wait — exactly the tail you see." },
          { t: "p50 TTFT is fine, so it's a client issue", why: "Tails are where the queueing and preemption effects show up first." }
        ] },
        { type: "num", p: "Little's law: 20 req/s arrive, average request lives 8 s in the system. How many requests are in flight?", unit: "requests", ans: 160, tol: 0.05, explain: "L = λ × W = 20 × 8 = 160 concurrent requests. If KV fits ~120 typical sessions, you're over capacity even though GPU util looks moderate." },
        { type: "mcq", p: "Which change would make it WORSE?", opts: [
          { t: "Enable chunked prefill with a smaller token budget", why: "Stops 24K prompts from monopolizing steps → helps tails." },
          { t: "Raise max_num_seqs to 512", ok: true, why: "More admitted sequences → more KV pressure → more preemption and recomputation. Correct pick: this makes it worse." },
          { t: "FP8 KV cache", why: "Doubles KV capacity → fewer preemptions." },
          { t: "Add a replica / route long prompts separately", why: "Adds capacity or isolates the heavy tail." }
        ] },
        { type: "think", p: "What do you measure next to confirm the story?", keys: [
          "Break TTFT into queue time + prefill time per request",
          "Preemptions per request and their length distribution",
          "Load-test at rising QPS to find the knee of the curve",
          "Check whether the 24K-token prompts line up with the spikes (head-of-line blocking)",
          "Tokens per step / batch composition over time"
        ] }
      ],
      chain: ["Tail ≠ average: tails come from queueing and preemption", "KV usage, not GPU util, is the capacity signal", "Little's law turns QPS × latency into concurrency → compare with KV capacity", "Fix by adding KV capacity, bounding admission, and taming long prefills"],
      wrong: ["“GPU is at 70%, so we have 30% headroom”", "Increasing max_num_seqs", "Looking only at p50"],
      topics: ["S4", "M4", "S3", "P1", "F8"]
    },
    {
      id: "dtl", title: "Spot the bottleneck in a decode-step timeline", lenses: ["bot", "pred"], level: "Core",
      situation: "One decode step of your own engine (batch 64), captured with Nsight Systems. Total step: 11.5 ms.",
      timeline: { total: 11.5, lanes: [
        { name: "CPU (Python)", blocks: [[0, 2.1, "schedule", "#bb6bd9"], [2.1, 1.4, "prep inputs", "#94a3b8"], [9.5, 2.0, "sample + detok", "#e879a6"]] },
        { name: "GPU stream", blocks: [[3.5, 6.0, "forward (32 layers)", "#4f9cf9"]] }
      ] },
      steps: [
        { type: "num", p: "What % of the step is the GPU idle?", unit: "%", ans: 48, abs: 4, explain: "(3.5 + 2.0) ÷ 11.5 ≈ 48% idle. Half the GPU time you pay for is wasted." },
        { type: "mcq", p: "Best fix?", opts: [
          { t: "Write faster attention kernels", why: "Even infinitely fast kernels save at most 6 ms of the 11.5 — and the GPU is already idle half the time." },
          { t: "Overlap: prepare step n+1 and sample/detok step n−1 on CPU while the GPU runs step n", ok: true, why: "Async scheduling hides CPU work behind GPU work (what vLLM V1 and SGLang do)." },
          { t: "Increase batch size to 256", why: "May increase GPU time per step, but the serial CPU gaps remain and grow with batch." }
        ] },
        { type: "num", p: "With perfect overlap, what's the new step time?", unit: "ms", ans: 6, abs: 0.6, explain: "Step ≈ max(GPU 6.0, CPU 5.5) = 6 ms → ~1.9× throughput from scheduling alone." },
        { type: "think", p: "After overlapping, CPU (5.5 ms) is almost as long as GPU (6 ms). What next?", keys: [
          "Make CPU work cheaper: incremental/vectorized scheduling, avoid Python per-sequence loops",
          "Move detokenization to a separate process",
          "CUDA graphs to cut launch cost inside the forward",
          "Re-profile: the bottleneck moves — confirm which side is now longer"
        ] }
      ],
      chain: ["Read the timeline before optimizing anything", "Idle GPU % is the first number to compute", "Overlap gives max(CPU, GPU) instead of CPU + GPU", "After every fix the bottleneck moves — re-measure"],
      wrong: ["Starting with kernel optimization", "Judging from “GPU util” sampled by nvidia-smi"],
      topics: ["H7", "H8", "H6", "X6"]
    },
    {
      id: "doom", title: "OOM after 6 hours, traffic unchanged", lenses: ["mem", "fail"], level: "Deep",
      situation: "Your engine (C++ KV block pool + PyTorch model) runs fine for hours, then OOMs. Traffic is flat.",
      data: "Every 30 min:\n  torch.cuda.memory_allocated   60.1 · 60.0 · 60.2 · 60.1 GB\n  torch.cuda.memory_reserved    62   · 67   · 73   · 79   GB\n  KV pool (preallocated)        48 GB constant",
      steps: [
        { type: "mcq", p: "Allocated is flat, reserved keeps growing. What does that mean?", opts: [
          { t: "A tensor leak in Python", why: "A leak would make allocated grow." },
          { t: "Fragmentation in PyTorch's caching allocator", ok: true, why: "Variable-shaped activations leave free blocks that can't be reused for new sizes, so it reserves more." },
          { t: "KV blocks are leaking", why: "The KV pool is preallocated and constant." }
        ] },
        { type: "num", p: "How many GB are reserved but unused at the last sample?", unit: "GB", ans: 19, abs: 1.5, explain: "79 − 60 ≈ 19 GB of fragmentation/slack — a third of a model's worth of memory." },
        { type: "think", p: "Fixes and prevention?", keys: [
          "Bucket shapes (pad batch/token counts to fixed sizes; also enables CUDA graphs)",
          "PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True",
          "Preallocate activation workspaces sized for the max token budget",
          "Cap tokens per step so peak activation size is bounded",
          "Alert on (reserved − allocated) trend, not just total usage",
          "Soak test (hours) in CI/staging before release"
        ] }
      ],
      chain: ["Separate allocated vs reserved", "Flat allocated + growing reserved → fragmentation, not a leak", "Fix by making shapes predictable and memory preallocated", "Add a metric that would have caught it early"],
      wrong: ["Calling torch.cuda.empty_cache() every step (slow, hides the cause)", "Hunting for a Python leak", "Lowering KV pool size blindly"],
      topics: ["X7", "X3", "M7", "P3"]
    },
    {
      id: "dagent", title: "Design serving for a coding-agent product", lenses: ["work", "design", "mem"], level: "Design",
      situation: "A coding agent: each session makes ~30 LLM calls. Every call has a 12K-token system+tools prompt plus the growing history. Outputs are short (~200 tokens). Tool calls take 2–20 s between LLM calls. SLO: TTFT p95 < 1 s. Model: Llama-3-8B-class.",
      data: "Average call: 20K input tokens, of which 17K were already seen in this session (system + earlier turns)\nPeak: 200 sessions idle-waiting on tools at any moment",
      steps: [
        { type: "num", p: "With perfect prefix reuse, what % of prefill compute is avoided per call?", unit: "%", ans: 85, abs: 3, explain: "17K of 20K tokens are cached → 85% of prefill skipped. This workload is all about cache hits." },
        { type: "mcq", p: "Load-balancer policy across replicas?", opts: [
          { t: "Round-robin", why: "Spreads a session's calls across replicas → its prefix is cached on a different GPU each time → hit rate collapses." },
          { t: "Prefix/KV-aware routing with session affinity", ok: true, why: "Sends calls where the prefix already lives (llm-d, Dynamo, SGLang router), balanced against load." },
          { t: "Least connections", why: "Balances load but ignores cache locality." }
        ] },
        { type: "num", p: "KV for 200 idle sessions × 40K tokens each (Llama-3-8B BF16, 128 KiB/token) — in GiB?", unit: "GiB", ans: 977, tol: 0.08, explain: "200 × 40,000 × 128 KiB = 1,024,000,000 KiB ≈ 977 GiB. Far beyond one GPU → idle sessions must be offloaded to CPU/NVMe (LMCache/Mooncake) or recomputed." },
        { type: "think", p: "Sketch the design and its trade-offs.", keys: [
          "Prefix caching + KV-aware routing as the core",
          "Tiered KV offload (GPU → CPU → NVMe) for sessions waiting on tools; TTL eviction",
          "Size capacity on uncached tokens, not raw tokens",
          "Decode is short → P/D disaggregation gives less benefit than for chat",
          "Metrics: cache hit rate, offload/onload latency, TTFT split by hit/miss",
          "Failure: replica loss = lost cache → TTFT spike while re-prefilling"
        ] }
      ],
      chain: ["Characterize the workload: prefill-heavy, highly reusable, bursty with idle gaps", "Cache hit rate is the main metric", "Routing must preserve locality", "Idle KV is too big for HBM → tiered offload", "Capacity planning on uncached tokens"],
      wrong: ["Round-robin load balancing", "Optimizing decode kernels for a 200-token output workload", "Sizing on total tokens instead of uncached tokens"],
      topics: ["M3", "D5", "M5", "A1", "S10"]
    },
    {
      id: "dfp8", title: "FP8 made throughput worse", lenses: ["pred", "bot", "trade"], level: "Deep",
      situation: "On an A100 cluster, someone switches an 8B model to FP8 weights for a batch-256 offline job. Throughput drops 10%. They're confused: “FP8 is half the bytes!”",
      data: "A100 80GB: ~312 TF BF16 dense · ~2.0 TB/s · no FP8 tensor cores\nDecode linear-layer arithmetic intensity ≈ batch size (FLOP/B, BF16 weights)",
      steps: [
        { type: "num", p: "A100 ridge point (FLOP per byte)?", unit: "FLOP/B", ans: 156, tol: 0.1, explain: "312e12 ÷ 2.0e12 ≈ 156 FLOP/B." },
        { type: "mcq", p: "At batch 256, the linear layers are…", opts: [
          { t: "Memory-bound", why: "AI ≈ 256 > 156 → past the ridge." },
          { t: "Compute-bound", ok: true, why: "AI ≈ 256 FLOP/B exceeds the ridge, so bytes no longer limit speed — FLOPs do." }
        ] },
        { type: "mcq", p: "So why did FP8 slow it down?", opts: [
          { t: "FP8 weights must be dequantized to BF16 for A100 tensor cores — extra work on a compute-bound path, and no byte savings that matter", ok: true, why: "Without FP8 tensor cores, FP8 is weight-only compression; it helps memory-bound decode, not compute-bound batches." },
          { t: "FP8 is always slower than BF16", why: "On H100/B200 with FP8 tensor cores, W8A8 FP8 is ~2× peak compute." },
          { t: "Network bottleneck", why: "Single-GPU job; nothing changed in networking." }
        ] },
        { type: "think", p: "What experiment would you have run first?", keys: [
          "Sweep batch size (1 → 256) for BF16 vs FP8 and plot tok/s",
          "Predict: FP8 wins at small batch (bandwidth-bound), ties or loses past the ridge",
          "Check the hardware feature matrix (FP8 tensor cores: Hopper/Ada/Blackwell)",
          "Validate quality alongside speed"
        ] }
      ],
      chain: ["Compute the ridge point for this GPU", "Place the workload: AI ≈ batch → compute-bound at 256", "Fewer bytes only helps memory-bound work", "Check what the hardware natively supports"],
      wrong: ["“Fewer bits is always faster”", "Ignoring which GPU generation you're on"],
      topics: ["H1", "H3", "Q2", "Q5", "H10"]
    },
    {
      id: "dtp", title: "TP=8 is slower than 8 independent replicas", lenses: ["trade", "bot"], level: "Core",
      situation: "On an 8×H100 node serving Llama-3-8B for high-throughput chat, TP=8 gives ~40% less total throughput than 8 separate TP=1 replicas.",
      data: "Llama-3-8B: 32 layers · fits easily on one 80 GB GPU\nTP does 2 all-reduces per layer per forward pass",
      steps: [
        { type: "num", p: "How many all-reduces per forward pass with TP?", unit: "all-reduces", ans: 64, abs: 0.5, explain: "2 per layer (after attention and after FFN) × 32 layers = 64 synchronizations per step." },
        { type: "mcq", p: "Main reason TP=8 loses here?", opts: [
          { t: "The model fits on one GPU, so TP only adds communication and shrinks each GEMM into less efficient pieces", ok: true, why: "Data parallelism (replicas) scales throughput nearly linearly with zero communication." },
          { t: "NVLink is too slow", why: "NVLink is fast; it's the 64 latency-bound syncs per step plus smaller GEMMs that hurt." },
          { t: "KV cache can't be split by TP", why: "KV heads are split across TP ranks fine (8 KV heads / 8 GPUs)." }
        ] },
        { type: "think", p: "When IS higher TP the right call?", keys: [
          "The model (plus enough KV) doesn't fit on one GPU",
          "Per-token latency (TPOT) must be lower than one GPU can deliver",
          "Within an NVLink domain only; across nodes prefer PP/EP",
          "Otherwise: smallest TP that fits + replicas for throughput"
        ] }
      ],
      chain: ["Fits on one GPU? → start with replicas", "TP buys latency and capacity, paid for in communication", "Count syncs per step; small models make them relatively expensive"],
      wrong: ["“More GPUs per model is always faster”", "Using TP across nodes over InfiniBand"],
      topics: ["D1", "D2", "D3", "H9"]
    },
    {
      id: "dcost", title: "Self-host or API? Size and price it", lenses: ["design", "trade"], level: "Design",
      situation: "A team needs 300M output tokens/day from an 8B-class model. Peak hour traffic is 3× the daily average. Your load test: one H100 sustains 2,500 output tok/s while meeting the SLO. H100 costs $2.50/hour.",
      steps: [
        { type: "num", p: "Cost per million output tokens at full utilization ($)?", unit: "$/M", ans: 0.278, tol: 0.1, explain: "$2.50 ÷ (2,500 × 3,600) × 1e6 ≈ $0.28 per M tokens — the best case." },
        { type: "num", p: "GPUs needed at peak (round up)?", unit: "GPUs", ans: 5, abs: 0.5, explain: "300e6 ÷ 86,400 ≈ 3,472 tok/s average → ×3 = 10,417 tok/s peak → ÷ 2,500 = 4.2 → 5 GPUs (then N+1 → 6)." },
        { type: "num", p: "Real cost per M tokens if you run 6 GPUs 24/7?", unit: "$/M", ans: 1.2, tol: 0.1, explain: "6 × $2.50 × 24 = $360/day ÷ 300 M tokens = $1.20 per M — ~4× the “full utilization” number." },
        { type: "think", p: "What else belongs in the decision?", keys: [
          "Utilization: diurnal troughs, autoscaling floor, spot for burst",
          "Input/prefill tokens cost GPU time too",
          "Engineering + on-call time",
          "Compare against API price per M (input and output) at the same quality",
          "Data privacy / latency / customization requirements",
          "Re-check throughput per GPU when the SLO or model changes"
        ] }
      ],
      chain: ["Best-case $/M from throughput", "Size on peak, not average, plus redundancy", "Real $/M = fleet cost ÷ actual tokens", "Compare with non-GPU costs and with API prices"],
      wrong: ["Quoting the full-utilization $/M as the real cost", "Sizing on daily average", "Ignoring prefill tokens"],
      topics: ["P5", "P6", "D3", "F8"]
    },
    {
      id: "dcorr", title: "My engine's output differs from Hugging Face", lenses: ["corr"], level: "Core",
      situation: "Greedy decoding: your engine matches HF exactly for 30 tokens, then differs. At batch 8 (mixed prompts) some outputs differ already at token 5.",
      steps: [
        { type: "mcq", p: "Batch 1 diverging at token 30 is most likely…", opts: [
          { t: "A serious bug in attention", why: "A real bug usually shows up in the first few tokens with large logit differences." },
          { t: "Numeric noise flipping a near-tie (check the top-2 logit margin at that step)", ok: true, why: "BF16 reductions in a different order produce ~1e-3 differences; a near-tie flips and greedy paths split." },
          { t: "Tokenizer mismatch", why: "That would break token 1, not token 30." }
        ] },
        { type: "mcq", p: "Best test to tell benign batch variance from a masking/padding bug at batch 8?", opts: [
          { t: "Compare per-step logits of each sequence at batch 8 vs batch 1: noise is tiny and random; a bug is large and structured", ok: true, why: "Magnitude and structure distinguish the two. Also try batch 8 with 8 identical prompts." },
          { t: "Compare final texts by eye", why: "Text hides the magnitude of the difference." },
          { t: "Re-run batch 8 and see if it's deterministic", why: "Deterministic doesn't mean correct." }
        ] },
        { type: "think", p: "Write your correctness test plan.", keys: [
          "Golden HF reference logits for a fixed prompt set",
          "Per-layer cosine/max-abs diff to localize divergence",
          "Top-1/top-5 agreement + top-2 margin at mismatches",
          "Batch 1 vs batch N, padded vs unpadded, mixed lengths",
          "Decode-path tests: positions, KV slots, cache reuse",
          "Runs in CI on every kernel change"
        ] }
      ],
      chain: ["Compare logits, not text", "Look at the margin where greedy paths diverge", "Use magnitude/structure to separate noise from bugs", "Automate it"],
      wrong: ["Declaring a bug from text differences alone", "Declaring “just numerics” without checking magnitude"],
      topics: ["F14", "F11", "Q4"]
    },
    {
      id: "ddock", title: "Container can't see the GPU, then NCCL hangs", lenses: ["fail"], level: "Ops",
      situation: "You ship your engine as a Docker image. On a fresh cloud VM: torch.cuda.is_available() is False. After you fix that, TP=2 hangs at startup and later dies with a bus error.",
      steps: [
        { type: "mcq", p: "First thing to check for is_available() == False?", opts: [
          { t: "The container was started with --gpus all and the NVIDIA Container Toolkit is installed on the host", ok: true, why: "Without the toolkit/flag, no driver libraries or /dev/nvidia* devices are injected." },
          { t: "Install the NVIDIA driver inside the image", why: "Never — the driver comes from the host." },
          { t: "Reinstall PyTorch", why: "Possible later (wrong CUDA wheel), but check device visibility first." }
        ] },
        { type: "mcq", p: "TP=2 bus error / NCCL hang inside the container?", opts: [
          { t: "/dev/shm is the 64 MB default → --shm-size=16g or --ipc=host", ok: true, why: "NCCL and PyTorch multiprocessing use shared memory; the default is far too small." },
          { t: "NVLink is broken", why: "Check with nvidia-smi topo -m, but shm is the classic container cause." },
          { t: "Not enough GPU memory", why: "That gives a CUDA OOM, not a bus error." }
        ] },
        { type: "num", p: "Your image is 24 GB because the weights are baked in. Pull time at 500 MB/s?", unit: "s", ans: 48, tol: 0.1, explain: "24 ÷ 0.5 = 48 s per node on every scale-up and every deploy — before loading weights to the GPU." },
        { type: "think", p: "What should the container print at startup so this never takes an hour again?", keys: [
          "nvidia-smi output (driver version, GPUs)",
          "torch.version.cuda, NCCL version, compute capability",
          "nvidia-smi topo -m (NVLink/PCIe)",
          "/dev/shm size and ulimits",
          "Relevant env vars (CUDA_VISIBLE_DEVICES, NCCL_*); NCCL_DEBUG=INFO on failure"
        ] }
      ],
      chain: ["Device visibility first (toolkit + --gpus)", "Then version compatibility (driver ≥ toolkit, sm arch)", "Then multi-process plumbing (shm, IPC)", "Make the environment self-describing"],
      wrong: ["Installing drivers in images", "Baking weights into images", "Debugging NCCL without NCCL_DEBUG=INFO"],
      topics: ["O1", "O2", "D2"]
    },
    {
      id: "dcold", title: "Autoscaler fires in 10 s, the spike lasts 4 minutes", lenses: ["fail", "design"], level: "Ops",
      situation: "Kubernetes + KEDA scales your 70B (TP=4) deployment on queue depth. A new pod is scheduled within 10 s, but p99 latency stays bad for ~4 minutes during each burst.",
      data: "Measured time-to-ready of a new pod:\n  image pull         40 s\n  weights from S3   140 s  (140 GB at ~1 GB/s)\n  load to GPUs       20 s\n  CUDA graph capture 30 s",
      steps: [
        { type: "num", p: "Total time-to-ready (s)?", unit: "s", ans: 230, tol: 0.05, explain: "40 + 140 + 20 + 30 = 230 s ≈ 4 min — matches the spike length." },
        { type: "mcq", p: "Biggest single win?", opts: [
          { t: "Node-local NVMe weight cache (or a streaming loader / pre-staged weights)", ok: true, why: "Weight fetch is 61% of the total; local NVMe at ~6 GB/s turns 140 s into ~25 s." },
          { t: "Smaller image", why: "Saves part of 40 s — worth doing, but second." },
          { t: "Skip CUDA graphs", why: "Saves 30 s but makes every decode step slower forever." }
        ] },
        { type: "think", p: "Besides making cold start faster, what else?", keys: [
          "Keep warm headroom (min replicas / standby) sized for typical bursts",
          "Scale on a leading signal (queue growth rate), not only on depth",
          "Admission control / graceful shedding while capacity arrives",
          "Pre-pull images on GPU nodes (DaemonSet)",
          "Cache compile artifacts; measure time-to-ready as an SLO"
        ] }
      ],
      chain: ["Break time-to-ready into stages", "Attack the largest stage", "Accept that scale-up is minutes → keep headroom and shed gracefully"],
      wrong: ["Tuning the autoscaler's reaction time when the delay is storage", "Scaling to zero for latency-critical services"],
      topics: ["O4", "D7", "O3", "S4"]
    }
  ];

  // ── estimation gym generators ─────────────────────────
  const MODELS = [
    { n: "Llama-3.2-1B", P: 1.24, L: 16, kv: 8, hd: 64 },
    { n: "Llama-3-8B", P: 8.0, L: 32, kv: 8, hd: 128 },
    { n: "Qwen2.5-7B", P: 7.6, L: 28, kv: 4, hd: 128 },
    { n: "Mistral-7B", P: 7.2, L: 32, kv: 8, hd: 128 },
    { n: "Llama-3-70B", P: 70, L: 80, kv: 8, hd: 128 }
  ];
  const GPUS = [
    { n: "H100 SXM", mem: 80, bw: 3350, tf: 989 },
    { n: "A100 80GB", mem: 80, bw: 2000, tf: 312 },
    { n: "L40S", mem: 48, bw: 864, tf: 362 },
    { n: "RTX 4090", mem: 24, bw: 1008, tf: 165 }
  ];
  const DT = [["BF16", 2], ["FP8", 1], ["INT4", 0.5]];
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const r3 = x => Number(x.toPrecision(3));
  const kvTok = m => 2 * m.L * m.kv * m.hd * 2; // bytes, BF16
  const GYM = {
    weights: { label: "Weight memory", gen() {
      const m = pick(MODELS), [dn, b] = pick(DT);
      return { q: `How many GB of weights for ${m.n} in ${dn}?`, given: `params ≈ ${m.P}B · ${dn} = ${b} byte/param`, unit: "GB", ans: m.P * b, how: `${m.P}e9 × ${b} B = ${r3(m.P * b)} GB`, topic: "M7" };
    } },
    kvtok: { label: "KV per token", gen() {
      const m = pick(MODELS), v = kvTok(m);
      return { q: `KV cache per token for ${m.n} (BF16), in KiB?`, given: `layers ${m.L} · KV heads ${m.kv} · head_dim ${m.hd}`, unit: "KiB", ans: v / 1024, how: `2 × ${m.L} × ${m.kv} × ${m.hd} × 2 B = ${v.toLocaleString()} B = ${r3(v / 1024)} KiB`, topic: "M1" };
    } },
    kvsess: { label: "KV per session", gen() {
      const m = pick(MODELS), T = pick([4096, 8192, 32768, 131072]), v = kvTok(m) * T;
      return { q: `KV for one ${T.toLocaleString()}-token session of ${m.n} (BF16), in GiB?`, given: `layers ${m.L} · KV heads ${m.kv} · head_dim ${m.hd}`, unit: "GiB", ans: v / 2 ** 30, how: `${r3(kvTok(m) / 1024)} KiB/token × ${T.toLocaleString()} = ${r3(v / 2 ** 30)} GiB`, topic: "M1" };
    } },
    decode: { label: "Decode ceiling", gen() {
      let m, g, dn, b;
      do { m = pick(MODELS); g = pick(GPUS); [dn, b] = pick(DT); } while (m.P * b > g.mem * 0.9);
      const w = m.P * b;
      return { q: `Batch-1 decode ceiling for ${m.n} ${dn} on ${g.n}, in tok/s?`, given: `${g.n}: ${g.bw} GB/s · weights ${r3(w)} GB`, unit: "tok/s", ans: g.bw / w, how: `${g.bw} GB/s ÷ ${r3(w)} GB = ${r3(g.bw / w)} tok/s (upper bound; real ≈ 70–85%)`, topic: "H2" };
    } },
    sessions: { label: "Concurrent sessions", gen() {
      let m, g, T, free;
      do { m = pick(MODELS.slice(0, 4)); g = pick(GPUS); T = pick([4096, 8192, 16384]); free = g.mem * 0.9 - m.P * 2 - 2; } while (free <= 2);
      const per = kvTok(m) * T / 1e9;
      return { q: `How many concurrent ${T.toLocaleString()}-token sessions of ${m.n} (BF16 weights + KV) fit on one ${g.n}?`, given: `${g.mem} GB × 0.9 util · 2 GB overhead · layers ${m.L} · KV heads ${m.kv} · head_dim ${m.hd}`, unit: "sessions", ans: Math.floor(free / per), abs: 1, how: `free = ${g.mem}×0.9 − ${r3(m.P * 2)} − 2 = ${r3(free)} GB; per session = ${r3(kvTok(m) / 1024)} KiB × ${T} = ${r3(per)} GB → ⌊${(free / per).toFixed(1)}⌋ = ${Math.floor(free / per)}`, topic: "M7" };
    } },
    prefill: { label: "Prefill time", gen() {
      const m = pick(MODELS.slice(0, 4)), g = pick(GPUS.slice(0, 2)), T = pick([2048, 4096, 8192, 16384]);
      const s = 2 * m.P * 1e9 * T / (g.tf * 1e12 * 0.5);
      return { q: `Prefill time for one ${T.toLocaleString()}-token prompt, ${m.n} on ${g.n} at 50% MFU, in ms? (ignore attention FLOPs)`, given: `FLOPs ≈ 2 × params × tokens · ${g.n} ${g.tf} TF BF16`, unit: "ms", ans: s * 1000, how: `2 × ${m.P}e9 × ${T} = ${r3(2 * m.P * T / 1e3)}e12 FLOP ÷ (${g.tf} TF × 0.5) = ${r3(s * 1000)} ms`, topic: "F6" };
    } },
    ridge: { label: "Ridge point", gen() {
      const g = pick(GPUS);
      return { q: `Ridge point of ${g.n} (BF16), in FLOP/byte?`, given: `${g.tf} TFLOPS · ${g.bw} GB/s`, unit: "FLOP/B", ans: g.tf * 1000 / g.bw, how: `${g.tf}e12 ÷ ${g.bw}e9 = ${r3(g.tf * 1000 / g.bw)} FLOP/B — kernels below this are memory-bound`, topic: "H1" };
    } },
    cost: { label: "Cost per M tokens", gen() {
      const price = pick([1.2, 2, 2.5, 3.5, 4]), tps = pick([800, 1500, 2500, 4000, 6000]);
      return { q: `GPU at $${price}/h sustaining ${tps.toLocaleString()} tok/s. Cost per million tokens ($)?`, given: "$/M = $/h ÷ (tok/s × 3600) × 1e6", unit: "$", ans: price / (tps * 3600) * 1e6, how: `${price} ÷ (${tps} × 3600) × 1e6 = $${r3(price / (tps * 3600) * 1e6)}`, topic: "P5" };
    } },
    little: { label: "Little's law", gen() {
      const lam = pick([5, 10, 20, 40, 80]), w = pick([2, 4, 6, 10, 15]);
      return { q: `${lam} requests/s arrive and each lasts ${w} s end-to-end. Average concurrent requests?`, given: "L = λ × W", unit: "requests", ans: lam * w, how: `${lam} × ${w} = ${lam * w} in flight → compare with KV capacity`, topic: "P6" };
    } },
    e2e: { label: "End-to-end latency", gen() {
      const ttft = pick([150, 300, 500, 800]), tpot = pick([15, 25, 40, 60]), n = pick([100, 200, 500, 1000]);
      const t = ttft + tpot * (n - 1);
      return { q: `TTFT ${ttft} ms, TPOT ${tpot} ms, ${n} output tokens. End-to-end latency in seconds?`, given: "E2E = TTFT + TPOT × (n − 1)", unit: "s", ans: t / 1000, how: `${ttft} + ${tpot} × ${n - 1} = ${t.toLocaleString()} ms = ${r3(t / 1000)} s`, topic: "F8" };
    } }
  };

  // ── rendering ─────────────────────────────────────────
  let view = "drills", run = null, gymQ = null, gymType = "all", gymRes = null;
  const chip = code => {
    const t = window.hub.topic(code);
    return el("button", { class: "th-chip", title: t ? t.title : "", onclick: () => window.openTopic && window.openTopic(code) }, code + (t ? " · " + t.title : ""));
  };
  const lensChip = id => { const l = lensOf[id]; return el("span", { class: "th-chip", style: "border-color:" + l.color }, l.icon + " " + l.name); };

  function nextDue(score, n) {
    const days = score >= 0.85 ? (n >= 2 ? 45 : 21) : score >= 0.6 ? 7 : 2;
    return addDays(days);
  }
  const isDrillDue = d => { const r = store().drills[d.id]; return !r || r.due <= today(); };

  function render() {
    root.innerHTML = "";
    const due = DRILLS.filter(d => { const r = store().drills[d.id]; return r && r.due <= today(); }).length;
    const fresh = DRILLS.filter(d => !store().drills[d.id]).length;
    const sub = el("div", { class: "th-sub" },
      ...[["method", "🧭 Method & lenses"], ["drills", "🎯 Scenario drills" + (due ? " (" + due + " due)" : "")], ["gym", "🧮 Estimation gym"]]
        .map(([id, label]) => el("button", { class: view === id ? "on" : null, onclick: () => { view = id; run = null; render(); } }, label)));
    root.append(el("h2", null, "Think like an inference engineer"), sub);
    if (view === "method") renderMethod();
    else if (view === "gym") renderGym();
    else if (run) renderRun();
    else renderDrillList(due, fresh);
  }

  function renderMethod() {
    root.append(el("div", { class: "th-intro" },
      el("b", null, "Topics tell you what exists. This tab trains how you reason. "),
      "Interviewers (and production incidents) test one thing: can you go from a vague symptom to a number, a bottleneck, and a defensible decision? Every drill uses the same loop and the same lenses below."));
    root.append(el("h3", null, "The engineer's loop — use it on every problem"));
    const loop = el("div", { class: "th-loop" });
    LOOP.forEach(([b, s], i) => { if (i) loop.append(el("span", { class: "ar" }, "→")); loop.append(el("div", { class: "st" }, el("b", null, b), el("span", { class: "muted" }, s))); });
    root.append(loop);
    root.append(el("h3", null, "Answer template for design / interview questions"), el("div", { class: "th-tpl" }, ANSWER_TEMPLATE.map(s => el("div", null, s))));
    root.append(el("h3", null, "Eight lenses — the questions an inference engineer asks by reflex"));
    const g = el("div", { class: "th-lenses" });
    LENSES.forEach(l => {
      const drills = DRILLS.filter(d => d.lenses.includes(l.id));
      g.append(el("div", { class: "th-lens", style: "--lc:" + l.color },
        el("h3", null, l.icon + " " + l.name),
        el("div", { class: "ask" }, "Ask: " + l.ask),
        el("div", { class: "lbl" }, "Steps"), el("ol", null, l.steps.map(s => el("li", null, s))),
        el("div", { class: "lbl" }, "Red flags"), el("ul", { class: "th-red" }, l.red.map(s => el("li", null, s))),
        el("div", { class: "lbl" }, "Say it like this"), el("div", { class: "say" }, l.say),
        el("div", { class: "lbl" }, "Topics"), el("div", null, l.topics.map(chip)),
        el("div", { class: "lbl" }, "Practice"), el("div", null, drills.map(d => el("button", { class: "th-chip", onclick: () => startDrill(d) }, "🎯 " + d.title)))));
    });
    root.append(g);
  }

  function renderDrillList(due, fresh) {
    const recs = store().drills;
    const done = Object.keys(recs).length;
    const avg = done ? Math.round(100 * Object.values(recs).reduce((s, r) => s + r.score, 0) / done) : 0;
    root.append(el("div", { class: "th-intro" },
      "Each drill is a realistic situation. You commit to a number or a choice ", el("b", null, "before"), " seeing the expert reasoning. ",
      "Scores schedule the next repeat (weak → 2 days, OK → 1 week, strong → 3+ weeks). Free-text steps: write your answer first, then tick only the points you actually covered."),
      el("div", { class: "th-stats" },
        el("span", { class: "stat" }, "Drills ", el("b", null, DRILLS.length)),
        el("span", { class: "stat" }, "Attempted ", el("b", null, done)),
        el("span", { class: "stat" }, "Due ", el("b", null, due)),
        el("span", { class: "stat" }, "New ", el("b", null, fresh)),
        el("span", { class: "stat" }, "Avg last score ", el("b", null, avg + "%"))),
      el("div", { class: "row", style: "margin-bottom:14px" },
        el("button", { class: "primary", onclick: () => { const d = DRILLS.filter(isDrillDue); if (!d.length) { alert("Nothing due — try the estimation gym."); return; } startDrill(pick(d)); } }, "▶ Start a due/new drill")));
    const sorted = DRILLS.slice().sort((a, b) => (isDrillDue(b) - isDrillDue(a)));
    const list = el("div", { class: "th-list" });
    sorted.forEach(d => {
      const r = recs[d.id], l = lensOf[d.lenses[0]];
      const status = !r ? el("span", { class: "badge" }, "new") : r.due <= today() ? el("span", { class: "badge due" }, "due · last " + Math.round(r.score * 100) + "%") : el("span", { class: "badge ok" }, Math.round(r.score * 100) + "% · next " + r.due);
      list.append(el("div", { class: "th-card", style: "--lc:" + l.color, onclick: () => startDrill(d) },
        el("div", { class: "meta" }, el("span", null, d.level + " · " + d.steps.length + " steps"), status),
        el("div", { class: "t" }, d.title),
        el("div", null, d.lenses.map(lensChip))));
    });
    root.append(list);
  }

  function startDrill(d) { view = "drills"; run = { d, i: 0, scores: [], picks: {}, inputs: {}, texts: {}, ticks: {}, revealed: {} }; render(); window.scrollTo(0, 0); }

  function renderTimeline(tl) {
    const box = el("div", { class: "th-tl" });
    tl.lanes.forEach(lane => {
      const track = el("div", { class: "track" });
      lane.blocks.forEach(([s, d, label, c]) => track.append(el("div", { class: "blk", title: label + " · " + d + " ms", style: `left:${100 * s / tl.total}%;width:${100 * d / tl.total}%;background:${c}` }, label + " " + d)));
      box.append(el("div", { class: "lane" }, el("b", null, lane.name), track));
    });
    box.append(el("div", { class: "axis" }, el("span"), el("div", { class: "row", style: "justify-content:space-between" }, el("span", null, "0 ms"), el("span", null, tl.total + " ms"))));
    return box;
  }

  function scoreNum(st, v) {
    const err = Math.abs(v - st.ans);
    const tol = st.abs != null ? st.abs : Math.abs(st.ans) * (st.tol || 0.1);
    return err <= tol ? 1 : err <= tol * 3 ? 0.5 : 0;
  }

  function renderRun() {
    const { d } = run;
    root.append(el("div", { class: "row", style: "margin-bottom:10px" },
      el("button", { onclick: () => { run = null; render(); } }, "← All drills"),
      el("span", { class: "muted" }, d.level + " · "), ...d.lenses.map(lensChip)));
    const wrap = el("div", { class: "th-run" });
    const sit = el("div", { class: "th-sit" }, el("h3", null, "🎯 " + d.title), el("div", null, d.situation));
    if (d.data) sit.append(el("pre", null, d.data));
    if (d.timeline) sit.append(renderTimeline(d.timeline));
    wrap.append(sit);

    d.steps.forEach((st, i) => {
      if (i > run.i) return;
      const finished = run.scores[i] != null;
      const box = el("div", { class: "th-step" + (finished ? " done" : "") }, el("div", { class: "n" }, "Step " + (i + 1) + " of " + d.steps.length + " · " + ({ num: "estimate", mcq: "decide", think: "reason" })[st.type]), el("div", { class: "p" }, st.p));
      if (st.type === "num") {
        const inp = el("input", { type: "number", step: "any", placeholder: "your number" });
        if (run.inputs[i] != null) { inp.value = run.inputs[i]; inp.disabled = true; }
        const go = () => { const v = parseFloat(inp.value); if (isNaN(v)) { inp.focus(); return; } run.inputs[i] = v; run.scores[i] = scoreNum(st, v); advance(); };
        inp.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
        box.append(el("div", { class: "row" }, inp, el("span", { class: "muted" }, st.unit), finished ? null : el("button", { class: "primary", onclick: go }, "Commit")));
        if (finished) {
          const sc = run.scores[i];
          box.append(el("div", { class: "th-res " + (sc === 1 ? "ok" : sc ? "mid" : "no") }, (sc === 1 ? "✅ Within tolerance. " : sc ? "🟡 Right ballpark (within 3× tolerance). " : "❌ Off. ") + "Expected ≈ " + st.ans + " " + st.unit + "\n" + st.explain));
        } else setTimeout(() => inp.focus(), 50);
      } else if (st.type === "mcq") {
        st.opts.forEach((o, k) => {
          const picked = run.picks[i];
          const b = el("button", { class: "th-opt" + (picked != null ? (o.ok ? " good" : k === picked ? " bad" : "") : ""), disabled: picked != null ? "" : null, onclick: () => { run.picks[i] = k; run.scores[i] = o.ok ? 1 : 0; advance(); } },
            (picked === k ? "➤ " : "") + o.t, picked != null ? el("span", { class: "why" }, (o.ok ? "✔ " : "✘ ") + o.why) : null);
          box.append(b);
        });
      } else {
        const ta = el("textarea", { placeholder: "Write your reasoning first (bullets are fine). Be specific: numbers, metrics, tools." });
        ta.value = run.texts[i] || "";
        ta.addEventListener("input", () => { run.texts[i] = ta.value; });
        box.append(ta);
        if (!run.revealed[i]) {
          box.append(el("div", { class: "row", style: "margin-top:8px" }, el("button", { class: "primary", onclick: () => { if (!ta.value.trim() && !confirm("Reveal without writing anything? (It will count as 0.)")) return; run.revealed[i] = true; run.ticks[i] = run.ticks[i] || {}; render(); } }, "Compare with expert points")));
        } else {
          ta.disabled = true;
          const keys = el("div", { class: "th-keys" }, el("div", { class: "muted", style: "margin:8px 0 4px" }, "Tick only what your answer actually covered:"));
          st.keys.forEach((k, j) => {
            const cb = el("input", { type: "checkbox" });
            cb.checked = !!run.ticks[i][j]; cb.disabled = finished;
            cb.addEventListener("change", () => { run.ticks[i][j] = cb.checked; });
            keys.append(el("label", null, cb, el("span", null, k)));
          });
          box.append(keys);
          if (!finished) box.append(el("button", { class: "primary", style: "margin-top:8px", onclick: () => { const n = Object.values(run.ticks[i]).filter(Boolean).length; run.scores[i] = run.texts[i] && run.texts[i].trim() ? n / st.keys.length : 0; advance(); } }, "Score & continue"));
          else box.append(el("div", { class: "th-res mid" }, "Covered " + Math.round(run.scores[i] * 100) + "% of expert points."));
        }
      }
      wrap.append(box);
    });

    if (run.scores.length === d.steps.length && run.scores.every(s => s != null)) wrap.append(renderSummary());
    root.append(wrap);
  }

  function advance() {
    if (run.i < run.d.steps.length - 1) run.i++;
    if (run.scores.length === run.d.steps.length && run.scores.every(s => s != null) && !run.saved) {
      const score = run.scores.reduce((a, b) => a + b, 0) / run.scores.length;
      const recs = store().drills, prev = recs[run.d.id] || { n: 0, hist: [] };
      recs[run.d.id] = { score, last: today(), due: nextDue(score, prev.n), n: prev.n + 1, hist: (prev.hist || []).concat([[today(), Math.round(score * 100)]]).slice(-10) };
      save(); run.saved = true;
    }
    render();
  }

  function renderSummary() {
    const { d } = run, r = store().drills[d.id];
    const pct = Math.round(r.score * 100);
    return el("div", { class: "th-sum" },
      el("div", { class: "row", style: "justify-content:space-between" },
        el("div", null, el("div", { class: "muted" }, "Drill score"), el("div", { class: "th-score", style: "color:" + (pct >= 85 ? "var(--ok)" : pct >= 60 ? "var(--accent)" : "var(--warn)") }, pct + "%")),
        el("div", { class: "muted" }, "Next repeat: " + r.due + (r.hist.length > 1 ? " · history: " + r.hist.map(h => h[1] + "%").join(" → ") : ""))),
      el("div", { class: "th-x" },
        el("div", { class: "lbl" }, "Expert reasoning chain"), el("ol", null, d.chain.map(s => el("li", null, s))),
        el("div", { class: "lbl" }, "Wrong paths people take"), el("ul", { class: "th-red" }, d.wrong.map(s => el("li", null, s))),
        el("div", { class: "lbl" }, "Revise these topics"), el("div", null, d.topics.map(chip))),
      el("div", { class: "row", style: "margin-top:12px" },
        el("button", { onclick: () => startDrill(d) }, "↻ Retry"),
        el("button", { class: "primary", onclick: () => { const rest = DRILLS.filter(x => x !== d && isDrillDue(x)); if (rest.length) startDrill(pick(rest)); else { run = null; render(); } } }, "Next due drill →"),
        el("button", { onclick: () => { run = null; render(); } }, "All drills")));
  }

  function newGymQ() {
    const keys = gymType === "all" ? Object.keys(GYM) : [gymType];
    const k = pick(keys);
    gymQ = Object.assign({ type: k }, GYM[k].gen());
    gymRes = null;
  }

  function renderGym() {
    if (!gymQ) newGymQ();
    const g = store().gym;
    const sel = el("select", null, el("option", { value: "all" }, "All question types"), Object.entries(GYM).map(([k, v]) => el("option", { value: k }, v.label)));
    sel.value = gymType;
    sel.onchange = () => { gymType = sel.value; newGymQ(); render(); };
    const weakest = Object.entries(g.byType || {}).filter(([, v]) => v.n >= 3).map(([k, v]) => [k, v.ok / v.n]).sort((a, b) => a[1] - b[1])[0];
    const box = el("div", { class: "th-gym" },
      el("div", { class: "th-intro" }, "Back-of-envelope speed is the most visible interview signal. Answer within ±10% (rounding is fine). Aim for under 60 seconds each, no calculator for the easy ones."),
      el("div", { class: "row" }, sel,
        el("span", { class: "stat" }, "Answered ", el("b", null, g.n)),
        el("span", { class: "stat" }, "Accuracy ", el("b", null, g.n ? Math.round(100 * g.ok / g.n) + "%" : "—")),
        el("span", { class: "stat" }, "Streak ", el("b", null, g.streak)),
        el("span", { class: "stat" }, "Best ", el("b", null, g.best)),
        weakest ? el("span", { class: "stat", title: "Lowest accuracy type (min 3 tries)" }, "Weakest ", el("b", null, GYM[weakest[0]].label + " " + Math.round(weakest[1] * 100) + "%")) : null));
    const panel = el("div", { class: "panel", style: "margin-top:14px" },
      el("div", { class: "muted" }, GYM[gymQ.type].label),
      el("div", { class: "th-q" }, gymQ.q),
      el("div", { class: "th-given" }, "Given: " + gymQ.given));
    const inp = el("input", { type: "number", step: "any", placeholder: "answer" });
    const check = () => {
      if (gymRes) { newGymQ(); render(); return; }
      const v = parseFloat(inp.value); if (isNaN(v)) return;
      const tol = gymQ.abs != null ? gymQ.abs : Math.abs(gymQ.ans) * 0.1;
      const ok = Math.abs(v - gymQ.ans) <= tol;
      g.n++; if (ok) { g.ok++; g.streak++; g.best = Math.max(g.best, g.streak); } else g.streak = 0;
      g.byType = g.byType || {}; const bt = g.byType[gymQ.type] = g.byType[gymQ.type] || { n: 0, ok: 0 }; bt.n++; if (ok) bt.ok++;
      save();
      gymRes = { ok, v };
      render();
    };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") check(); });
    if (gymRes) { inp.value = gymRes.v; inp.disabled = true; }
    panel.append(el("div", { class: "row", style: "margin-top:10px" }, inp, el("span", { class: "muted" }, gymQ.unit),
      el("button", { class: "primary", onclick: check }, gymRes ? "Next question ↵" : "Check ↵")));
    if (gymRes) {
      panel.append(el("div", { class: "th-res " + (gymRes.ok ? "ok" : "no") }, (gymRes.ok ? "✅ " : "❌ ") + "Answer ≈ " + r3(gymQ.ans) + " " + gymQ.unit + "\n" + gymQ.how),
        el("div", { style: "margin-top:8px" }, el("span", { class: "muted" }, "Topic: "), chip(gymQ.topic)));
      setTimeout(() => { const b = panel.querySelector("button.primary"); if (b) b.focus(); }, 30);
    } else setTimeout(() => inp.focus(), 30);
    box.append(panel);
    root.append(box);
  }

  // Re-render when the tab is opened (state may have changed via restore).
  document.getElementById("tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b && b.dataset.tab === "think") render(); });
  render();
})();
