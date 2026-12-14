// Visual lessons — pillar S (Serving), part 2: S6 speculative decoding, S7 engine architectures, S8 streaming,
// S10 workload-aware serving, S11 structured output. Schema: see learn-kit.js header and lessons-M.js.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // Reference numbers: Llama-3-8B BF16 on one H100 SXM (989 TFLOP/s, 3.35 TB/s).
  const H100 = { flops: 989e12, bw: 3.35e12 };
  const W8B = 16e9;                                   // weight bytes (8B × 2)
  const MEM_MS = W8B / H100.bw * 1e3;                 // ≈ 4.78 ms to stream the weights once
  const TOK_MS = 2 * 8e9 / H100.flops * 1e3;          // ≈ 0.0162 ms of peak compute per token
  const KV_TOK = 131072;                              // 128 KiB per token (topic M1)
  const PRE_MS = 2 * 8e9 / (H100.flops * 0.5) * 1e3;  // ≈ 0.0324 ms per prompt token at 50% MFU

  const specE = (a, k) => (1 - Math.pow(a, k + 1)) / (1 - a);
  // Step time ≈ max(read weights once, compute for all tokens in the pass) — roofline (H3).
  const stepMs = tokens => Math.max(MEM_MS, TOK_MS * tokens);
  const specSpeedup = (a, k, c, B) => {
    const tn = stepMs(B), tv = stepMs(B * (k + 1));
    return specE(a, k) * tn / (k * c * tn + tv);
  };

  // ───────────────────────────── S6 ─────────────────────────────
  L.S6 = {
    min: 50,
    goals: [
      "Explain why verifying k guessed tokens costs about the same as generating one",
      "Walk through draft → verify → accept prefix + bonus token",
      "Compute expected tokens per step from α and k, and predict when speculation stops paying off"
    ],
    frames: [
      {
        t: "Why guessing is cheap",
        say: "At batch 1, a decode step spends its time reading 16 GB of weights. Pushing 5 tokens through instead of 1 barely changes the time.",
        steps: 2,
        v: (box, s, V) => {
          const items = [
            { l: "1 token (normal decode)", v: stepMs(1), c: C.blue, note: "memory-bound" },
            { l: "5 tokens (verify k = 4)", v: stepMs(5), c: C.green, note: "still memory-bound" }
          ];
          if (s >= 1) items.push(
            { l: "batch 256 × 1 token", v: stepMs(256), c: C.orange, note: "near the ridge" },
            { l: "batch 256 × 5 tokens", v: stepMs(1280), c: C.red, note: "compute-bound: 4.3× slower" });
          V.bars(box, items, { unit: "ms", digits: 2 });
          V.callout(box, s === 0
            ? "Llama-3-8B on H100: weights 16 GB ÷ 3.35 TB/s ≈ <b>4.78 ms</b>. Compute for 5 tokens = 5 × 16 GFLOP ÷ 989 TFLOP/s ≈ <b>0.08 ms</b>. The GPU is idle on math → spare FLOPs to verify guesses."
            : "At batch 256 the spare FLOPs are gone: 1,280 tokens per pass cross the ridge (≈ 295 tokens) and time grows linearly. Speculation is a <b>low-batch</b> trick.", s === 0 ? "ok" : "warn");
        }
      },
      {
        t: "Draft → verify → accept",
        say: "Press ▶. A cheap draft guesses 4 tokens. The target checks all of them in ONE pass and keeps the longest correct prefix plus one token of its own.",
        steps: 5,
        v: (box, s, V) => {
          const ctx = ["The", " cat", " sat"];
          const draft = [" on", " the", " red", " mat"];
          const target = [" on", " the", " soft", " rug", " ."];
          const ok = [true, true, false, false];
          const sv = V.svg(box, 720, 190);
          ctx.forEach((t, i) => V.rbox(sv, 10 + i * 70, 20, 62, 34, t, { c: C.gray, fs: 12 }));
          V.text(sv, 115, 70, "context", { size: 11, opacity: 0.7 });
          V.text(sv, 260, 37, "draft:", { size: 12, anchor: "end", weight: 600 });
          draft.forEach((t, i) => {
            const st = s >= 3 ? (ok[i] ? C.green : C.red) : C.orange;
            const dim = s < 1 || (s >= 3 && i > 2);
            V.rbox(sv, 270 + i * 90, 20, 80, 34, t + (s >= 3 && i <= 2 ? (ok[i] ? " ✓" : " ✗") : ""), { c: st, dim, on: s === 1, fs: 12 });
          });
          if (s >= 2) {
            V.text(sv, 260, 107, "target:", { size: 12, anchor: "end", weight: 600 });
            target.forEach((t, i) => V.rbox(sv, 270 + i * 90, 90, 80, 34, t, { c: C.purple, fs: 12, on: s === 2, dim: s >= 3 && i > 2 }));
            for (let i = 0; i < 4; i++) V.arrow(sv, 310 + i * 90, 88, 310 + i * 90, 58, { c: s >= 3 && i <= 2 ? (ok[i] ? C.green : C.red) : C.gray, dash: true });
          }
          if (s >= 4) {
            V.text(sv, 260, 165, "output:", { size: 12, anchor: "end", weight: 600 });
            [" on", " the", " soft"].forEach((t, i) => V.rbox(sv, 270 + i * 90, 148, 80, 34, t, { c: i < 2 ? C.green : C.purple, on: true, fs: 12 }));
            V.text(sv, 600, 165, "3 tokens, 1 target pass", { size: 12, weight: 700, color: C.green });
          }
          V.callout(box, [
            "Context so far. A normal decoder would now run the 8B model once per token.",
            "The draft (tiny model / EAGLE head / n-gram lookup) proposes k = 4 tokens, one after another. Cheap.",
            "The target runs ONE forward pass over the 4 draft tokens. It yields its own prediction at all 5 positions.",
            "Compare left to right: ' on' ✓, ' the' ✓, ' red' ✗ (target wanted ' soft'). Everything after the first miss is thrown away.",
            "Keep the 2 accepted tokens + the target's own token at the miss (the <b>bonus</b>). If all 4 had matched, the bonus would be the 5th prediction."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Timeline: normal vs speculative",
        say: "Same 3 tokens. Normal decode pays 3 full target passes. Speculation pays 4 tiny draft steps + 1 target pass.",
        steps: 2,
        v: (box, s, V) => {
          const items = [0, 1, 2].map(i => ({ lane: "normal", x: i * 4.8, w: 4.7, l: "target tok " + (i + 1), c: C.blue }));
          if (s >= 1) {
            for (let i = 0; i < 4; i++) items.push({ lane: "speculative", x: i * 0.25, w: 0.22, c: C.orange });
            items.push({ lane: "speculative", x: 1.0, w: 4.8, l: "verify 4 → keep 3", c: C.green });
          }
          V.gantt(box, ["normal", "speculative"], items, { T: 15, tick: 1, unit: "ms",
            marks: s >= 1 ? [{ x: 5.8, l: "3 tokens", c: C.green }, { x: 14.4, l: "3 tokens", c: C.blue }] : [{ x: 14.4, l: "3 tokens", c: C.blue }] });
          V.callout(box, s === 0 ? "Llama-3-8B, batch 1, H100: ≈ 4.8 ms per target pass → 3 tokens ≈ 14.4 ms."
            : "Draft steps (orange, ≈ 5% of a target pass each) + one verify ≈ 5.8 ms → <b>≈ 2.5× faster</b> for this round. Output distribution is identical: rejection sampling guarantees it.", s ? "ok" : "key");
        }
      },
      {
        t: "Expected tokens per target pass",
        say: "If each draft token is accepted with probability α, the chance of reaching position i is α^i. Sum them: (1 − α^(k+1)) ÷ (1 − α).",
        steps: 2,
        v: (box, s, V) => {
          const a = 0.8, k = 4;
          if (s === 0) {
            const items = [];
            for (let n = 1; n <= k + 1; n++) {
              const p = n <= k ? Math.pow(a, n - 1) * (1 - a) : Math.pow(a, k);
              items.push({ l: n + " token" + (n > 1 ? "s" : "") + " out", v: 100 * p, c: n === k + 1 ? C.green : C.blue, note: n === k + 1 ? "all 4 accepted + bonus" : (n - 1) + " accepted + 1" });
            }
            V.bars(box, items, { unit: "%", digits: 1, max: 50 });
            V.callout(box, "α = 0.8, k = 4: distribution of tokens produced by one target pass. Note the big spike at 5: long accepted runs happen often.");
          } else {
            V.bars(box, [0, 1, 2, 3, 4].map(i => ({ l: i === 0 ? "bonus (always)" : "reach draft " + i + " = α^" + i, v: Math.pow(a, i), c: i ? C.orange : C.purple })), { digits: 3, max: 1 });
            V.kv(box, [["Sum", "1 + 0.8 + 0.64 + 0.512 + 0.41 = <b>3.36 tokens per pass</b>"],
              ["Formula", "(1 − 0.8⁵) ÷ (1 − 0.8) = 0.672 ÷ 0.2 = <b>3.36</b>"],
              ["Max possible", "k + 1 = 5 (needs α → 1)"]]);
          }
        }
      },
      {
        t: "Lab: when does speculation pay off?",
        say: "Move α, k, draft cost and batch. Bars show speedup for every k; the highlighted bar is yours. Below 1× = slower than plain decode.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "a", l: "Acceptance rate α", min: 0.1, max: 0.95, step: 0.05, v: 0.8 },
            { id: "k", l: "Draft length k", min: 1, max: 10, step: 1, v: 4 },
            { id: "c", l: "Draft cost per token (× target step)", min: 0, max: 0.5, step: 0.01, v: 0.05 },
            { id: "B", l: "Batch size (sequences)", min: 1, max: 512, step: 1, v: 1 }
          ], (x, out) => {
            const E = specE(x.a, x.k), sp = specSpeedup(x.a, x.k, x.c, x.B);
            const tn = stepMs(x.B), tv = stepMs(x.B * (x.k + 1));
            V.kv(out, [
              ["Tokens per target pass", "<b>" + V.f(E, 2) + "</b> (max " + (x.k + 1) + ")"],
              ["Normal step (batch " + x.B + ")", V.f(tn, 2) + " ms → 1 token/seq"],
              ["Spec round", V.f(x.k * x.c * tn, 2) + " ms draft + " + V.f(tv, 2) + " ms verify"],
              ["Speedup", "<b style='color:" + (sp >= 1 ? C.green : C.red) + "'>" + V.f(sp, 2) + "×</b>"]
            ]);
            const items = [];
            for (let k = 1; k <= 10; k++) items.push({ l: "k = " + k, v: specSpeedup(x.a, k, x.c, x.B), c: k === x.k ? C.green : C.gray, note: k === x.k ? "yours" : "" });
            V.bars(out, items, { unit: "×", digits: 2 });
            V.callout(out, sp < 1 ? "Slower than no speculation: the verify pass is compute-bound or the draft is too often wrong. Turn it off at this batch."
              : "Pays off. Notice the best k: too long wastes draft time on tokens that will probably be rejected.", sp < 1 ? "warn" : "ok");
          });
        }
      },
      {
        t: "Where the draft comes from",
        say: "Any cheap guesser works, as long as the target verifies. The trade-off is acceptance rate vs draft cost vs memory.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Draft model", c: C.blue, items: ["Small model, same tokenizer (e.g. 1B for 70B)", "α ≈ 0.6–0.8", "Costs its own weights + KV"], foot: "Simple, general" },
            { h: "n-gram / prompt lookup", c: C.green, items: ["Copy continuations from the prompt", "Free to run, no weights", "Great for code edits, RAG quoting"], foot: "Zero cost, spiky α" },
            { h: "EAGLE", c: C.purple, items: ["1 small layer on the target's hidden states", "Predicts features, then tokens; tree drafts", "α high, draft ≈ 2–5% of a step"], foot: "Common default today" },
            { h: "Medusa / MTP heads", c: C.orange, items: ["Extra heads predict t+1, t+2, … in parallel", "MTP: trained into the model (DeepSeek-V3)", "No separate draft loop"], foot: "Needs training" }
          ]);
        }
      },
      {
        t: "What engineers watch",
        say: "Production dashboards track acceptance per position and speedup per batch size. Here: 6 verify rounds with k = 5.",
        v: (box, s, V) => {
          const acc = [5, 2, 3, 0, 5, 4];
          V.grid(box, 6, 6, (r, c) => c < acc[r] ? { c: C.green, t: "✓" } : c === acc[r] ? { c: C.purple, t: "+1" } : { c: C.red, o: 0.3, t: "✗" },
            { rowLabels: acc.map((_, i) => "round " + (i + 1)), colLabels: ["d1", "d2", "d3", "d4", "d5", "bonus"], cell: 34, caption: "green = accepted draft, purple = target's token, faded red = wasted draft work" });
          const tot = acc.reduce((p, q) => p + q + 1, 0);
          V.kv(box, [["Tokens / round", V.f(tot / 6, 2) + " (" + tot + " tokens in 6 passes)"], ["Draft acceptance", V.f(100 * acc.reduce((p, q) => p + q, 0) / 30, 0) + "% of drafted tokens"],
            ["Turn off when", "batch is high, α drops (creative sampling, high temperature), or TPOT SLO is already met"]]);
        }
      }
    ],
    quiz: [
      { q: "α = 0.8, k = 4. Expected tokens produced per target forward pass?", num: 3.36, tol: 0.02, unit: "tokens",
        why: "(1 − 0.8⁵) ÷ (1 − 0.8) = (1 − 0.32768) ÷ 0.2 = 3.36." },
      { q: "α = 0.6, k = 3. Expected tokens per target pass?", num: 2.176, tol: 0.02, unit: "tokens",
        why: "(1 − 0.6⁴) ÷ 0.4 = (1 − 0.1296) ÷ 0.4 = 2.176." },
      { q: "Why does speculative decoding help less at batch 256 than at batch 1?", opts: ["The draft model gets less accurate", "Decode is already near compute-bound, so verifying k extra tokens per sequence costs real time", "The KV cache is disabled at high batch", "Rejection sampling changes the output"], a: 1,
        why: "At batch 1 the GPU has idle FLOPs; at high batch, (k+1)× more tokens per pass push past the ridge and rejected tokens are wasted compute." },
      { q: "Does speculative decoding (with proper rejection sampling) change the output distribution?", opts: ["Yes, it is an approximation", "No, outputs follow the target model's distribution exactly", "Only for greedy decoding", "Only when α < 0.5"], a: 1,
        why: "Accept with probability min(1, p_target/p_draft), otherwise resample from the residual; this provably reproduces the target distribution." }
    ],
    build: {
      task: "Simulate speculative decoding to verify the formula and see the batch-size cliff.",
      steps: [
        "Simulate one round: accept each draft token with probability α until the first reject; add 1 bonus token.",
        "Average 20,000 rounds and compare with (1 − α^(k+1)) ÷ (1 − α).",
        "Model step time = max(weights ÷ BW, tokens × FLOPs ÷ peak) for Llama-3-8B on H100.",
        "Print speedup at batch 1 and batch 256 for several α and k."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
MEM_MS, TOK_MS = 16e9 / 3.35e12 * 1e3, 16e9 / 989e12 * 1e3   # Llama-3-8B on H100

def spec_round(alpha, k):
    n = 0
    while n < k and rng.random() < alpha:
        n += 1
    return n + 1                       # accepted prefix + 1 bonus/correction token

def expected(alpha, k):
    return (1 - alpha ** (k + 1)) / (1 - alpha)

def step_ms(tokens):
    return max(MEM_MS, TOK_MS * tokens)

def speedup(alpha, k, draft_cost, batch):
    tn, tv = step_ms(batch), step_ms(batch * (k + 1))
    return expected(alpha, k) * tn / (k * draft_cost * tn + tv)

for alpha in (0.5, 0.7, 0.9):
    for k in (2, 4, 8):
        sim = np.mean([spec_round(alpha, k) for _ in range(20000)])
        print(f"a={alpha} k={k}: sim {sim:.2f} formula {expected(alpha, k):.2f} "
              f"speedup b1 {speedup(alpha, k, 0.05, 1):.2f}x  b256 {speedup(alpha, k, 0.05, 256):.2f}x")`,
      check: "Simulated and formula values agree to ~0.02. Batch-1 speedups are > 1×; most batch-256 speedups are < 1×."
    },
    misc: [
      "Lossless acceptance: for sampled decoding, accept draft token x with probability min(1, p(x)/q(x)) where p is the target and q the draft distribution. On reject, sample from normalize(max(0, p − q)). This makes the output distribution exactly p. Greedy is the special case: accept iff the draft equals the target's argmax.",
      "The formula assumes every position is accepted independently with the same α. Real acceptance falls with position and varies by prompt (code and quoting score high, creative writing low), so measure 'mean accepted length' per workload rather than trusting one α.",
      "Tree drafts (EAGLE, Medusa) verify several candidate branches in one pass with a tree attention mask, raising expected accepted length for the same k. The verify pass then contains more tokens, so it costs more at high batch.",
      "Cost accounting at scale: the draft needs its own KV (a draft model) or uses the target's hidden states (EAGLE/MTP). Rejected tokens still occupied KV slots and FLOPs. Engines like vLLM disable or shorten speculation dynamically as batch grows (topic H3 roofline, F6 decode).",
      "Interview line: 'Speculation converts idle FLOPs into fewer sequential steps. It reduces TPOT when decode is memory-bound and becomes a net loss once the batch is near the ridge or α is low.'"
    ]
  };

  // ───────────────────────────── S7 ─────────────────────────────
  const ENGINE_PATH = [
    { l: "HTTP client", s: "POST /v1/chat/completions", c: C.gray },
    { l: "API server", s: "FastAPI · tokenize", c: C.blue },
    { l: "ZMQ", s: "IPC to engine", c: C.sky },
    { l: "Scheduler", s: "pick batch, budget", c: C.purple },
    { l: "KV cache manager", s: "allocate blocks", c: C.teal },
    { l: "Executor → workers", s: "1 per GPU", c: C.orange },
    { l: "Model runner", s: "inputs, CUDA graph, kernels", c: C.red },
    { l: "Output processor", s: "detokenize, stop checks", c: C.green },
    { l: "Stream", s: "SSE back to client", c: C.gray }
  ];
  const ENGINE_NOTES = [
    "A request arrives over HTTP (OpenAI-compatible API, topic S8).",
    "The API server process parses JSON, applies the chat template and tokenizes. Pure CPU work.",
    "It sends the token IDs to the EngineCore process over ZMQ sockets (no shared GIL).",
    "The EngineCore busy loop asks the scheduler: which requests run this step, how many tokens each (topic S3)?",
    "The KV cache manager hands out fixed-size blocks; if none are free, the scheduler preempts (topic M4).",
    "The executor broadcasts the batch to one worker process per GPU (tensor parallel ranks).",
    "Each worker's model runner builds input tensors, replays a CUDA graph, runs attention/GEMM kernels, samples.",
    "Sampled token IDs return to the engine core; the output processor detokenizes and checks stop strings.",
    "Text deltas flow back to the API process and out as SSE chunks."
  ];

  L.S7 = {
    min: 45,
    goals: [
      "Trace a request through API server → engine core → scheduler → workers → kernels",
      "Explain why vLLM V1 splits the API and the engine loop into separate processes",
      "Pick vLLM, SGLang, TensorRT-LLM or llama.cpp for a scenario and justify it"
    ],
    frames: [
      {
        t: "The request path through an engine",
        say: "Press ▶ and follow the highlight. Every serious engine has these layers, whatever the names.",
        steps: 9,
        v: (box, s, V) => {
          V.flow(box, ENGINE_PATH, s);
          V.callout(box, "<b>Step " + (s + 1) + "/9.</b> " + ENGINE_NOTES[s]);
        }
      },
      {
        t: "Two processes, not one",
        say: "Python HTTP handling and tokenization steal CPU from the loop that feeds the GPU. vLLM V1 puts them in different processes.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 170);
          V.rbox(sv, 10, 20, 250, 130, "API server process", { c: C.blue, sub: "HTTP · JSON · tokenize · detokenize · SSE", on: s === 1 });
          V.rbox(sv, 420, 20, 290, 130, "EngineCore process", { c: C.purple, sub: "schedule → execute → update (busy loop)", on: s === 1 });
          V.arrow(sv, 262, 65, 418, 65, { c: C.sky, label: "token IDs (ZMQ)" });
          V.arrow(sv, 418, 110, 262, 110, { c: C.green, label: "new token IDs" });
          const lanes = ["CPU", "GPU"];
          const items = [];
          if (s === 0) {
            [0, 1, 2].forEach(i => {
              const x = i * 14;
              items.push({ lane: "CPU", x, w: 2, l: "sched", c: C.purple }, { lane: "CPU", x: x + 10, w: 4, l: "HTTP+tok", c: C.blue },
                { lane: "GPU", x: x + 2, w: 8, l: "forward", c: C.red });
            });
          } else {
            [0, 1, 2, 3].forEach(i => items.push({ lane: "CPU", x: i * 10, w: 2, l: "sched", c: C.purple }, { lane: "GPU", x: i * 10 + 2, w: 8, l: "forward", c: C.red }));
            items.push({ lane: "API proc", x: 0, w: 42, l: "HTTP · tokenize · detokenize in parallel", c: C.blue, o: 0.45 });
            lanes.unshift("API proc");
          }
          V.gantt(box, lanes, items, { T: 42, tick: 6, unit: "ms" });
          V.callout(box, s === 0 ? "One process: every 4 ms of HTTP/tokenizer work is 4 ms the GPU sits idle → 3 steps in 42 ms."
            : "Split: the engine loop only schedules and launches → <b>4 steps in 42 ms</b>, GPU gaps shrink. The GIL can't block it.", s ? "ok" : "warn");
        }
      },
      {
        t: "One EngineCore iteration",
        say: "The loop is: schedule, execute, update. CPU overhead between GPU steps is pure loss, so engines overlap it.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [{ l: "schedule", s: "who runs, how many tokens", c: C.purple }, { l: "execute", s: "workers run forward + sample", c: C.red },
            { l: "update", s: "append tokens, free finished KV", c: C.green }], s === 2 ? null : s);
          const it = [];
          if (s < 2) {
            [0, 1, 2].forEach(i => { const x = i * 12; it.push({ lane: "CPU", x, w: 2, l: "sched", c: C.purple }, { lane: "GPU", x: x + 2, w: 8, l: "step " + (i + 1), c: C.red }, { lane: "CPU", x: x + 10, w: 2, l: "upd", c: C.green }); });
          } else {
            [0, 1, 2, 3].forEach(i => { it.push({ lane: "GPU", x: 2 + i * 8.3, w: 8, l: "step " + (i + 1), c: C.red }, { lane: "CPU", x: i * 8.3, w: 2, l: "sched", c: C.purple }, { lane: "CPU", x: 2.2 + i * 8.3, w: 2, l: "upd", c: C.green }); });
          }
          V.gantt(box, ["CPU", "GPU"], it, { T: 36, tick: 4, unit: "ms" });
          V.callout(box, s < 2 ? "Serialized: 2 ms schedule + 8 ms GPU + 2 ms update → GPU busy only 8 of 12 ms (<b>67%</b>)."
            : "Overlapped (async scheduling / SGLang overlap scheduler): plan step n+1 while the GPU runs step n → GPU busy ≈ <b>96%</b>.", s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Executor, workers and tensor parallel",
        say: "With tensor parallel size 4, the executor sends the same batch to 4 workers. Each owns a weight shard and its own KV slice.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 230);
          V.rbox(sv, 260, 10, 200, 46, "Executor", { c: C.orange, sub: "in EngineCore", on: s === 0 });
          for (let i = 0; i < 4; i++) {
            const x = 20 + i * 178;
            V.arrow(sv, 360, 58, x + 75, 98, { c: C.orange });
            V.rbox(sv, x, 100, 150, 56, "worker " + i + " · GPU " + i, { c: C.red, sub: "model runner · ¼ weights", on: s === 1 });
          }
          if (s >= 1) {
            const l = V.s(sv, "line", { x1: 95, x2: 629, y1: 185, y2: 185, "stroke-dasharray": "6 4" });
            l.style.cssText = "stroke:" + C.teal + ";stroke-width:3";
            V.text(sv, 360, 205, "all-reduce over NVLink after attention and after FFN (2× per layer, topic D1)", { size: 12, color: C.teal });
          }
          V.kv(box, [["Llama-3-70B BF16", "140 GB weights → TP=2 on H100 80 GB is too tight; TP=4 → 35 GB/GPU, ≈ 37 GB left for KV each (at 90% use)"],
            ["KV heads", "8 KV heads ÷ 4 ranks = 2 per GPU (each rank caches only its heads)"]]);
        }
      },
      {
        t: "Four engines, four philosophies",
        say: "Same layers, different priorities. Know one sentence per engine and when you'd reach for it.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "vLLM", c: C.blue, items: ["Python + PyTorch, PagedAttention", "V1: API process + EngineCore over ZMQ", "Huge model/hardware coverage, multi-LoRA", "Prefix caching, chunked prefill, spec decode"], foot: "Default general-purpose server" },
            { h: "SGLang", c: C.purple, items: ["RadixAttention: prefix tree KV cache", "Overlap scheduler hides CPU work", "Fast structured output (XGrammar)", "Strong for agents, multi-turn, DeepSeek"], foot: "Prefix-heavy / agent traffic" },
            { h: "TensorRT-LLM", c: C.green, items: ["Compiled, NVIDIA-tuned kernels", "In-flight batching, FP8/FP4 paths", "Pairs with Triton / Dynamo", "Build step per model + GPU"], foot: "Max throughput on NVIDIA" },
            { h: "llama.cpp", c: C.orange, items: ["Plain C/C++, GGUF quantized files", "CPU, Apple Metal, CUDA, Vulkan", "Tiny deps, runs on laptops/edge", "Limited batching vs server engines"], foot: "Edge / local / CPU" }
          ]);
        }
      },
      {
        t: "Lab: pick an engine",
        say: "Describe the deployment. Scores add up simple rules of thumb; the reasons explain each point.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "hw", l: "Hardware", v: "nv", opts: [["nv", "NVIDIA H100 / A100"], ["amd", "AMD MI300X"], ["mac", "Apple laptop (Metal)"], ["cpu", "Edge CPU, no GPU"]] },
            { id: "size", l: "Model size", v: 8, opts: [[8, "8B"], [70, "70B"], [405, "405B"]] },
            { id: "lora", l: "Many LoRA adapters per GPU?", v: 0, opts: [[0, "No"], [1, "Yes"]] },
            { id: "goal", l: "Main goal", v: "gen", opts: [["gen", "General chat API"], ["prefix", "Agents / shared prefixes / JSON"], ["thru", "Max throughput, fixed model"], ["hack", "Fast iteration / research"]] }
          ], (x, out) => {
            const sc = { vLLM: 3, SGLang: 3, "TensorRT-LLM": 2, "llama.cpp": 1 }, why = { vLLM: [], SGLang: [], "TensorRT-LLM": [], "llama.cpp": [] };
            const add = (e, n, r) => { sc[e] += n; why[e].push((n > 0 ? "+" : "") + n + " " + r); };
            if (x.hw === "cpu" || x.hw === "mac") {
              add("llama.cpp", 6, "runs on CPU/Metal with GGUF"); add("vLLM", -3, "built for datacenter GPUs"); add("SGLang", -3, "built for datacenter GPUs"); add("TensorRT-LLM", -5, "NVIDIA GPUs only");
            } else if (x.hw === "amd") {
              add("TensorRT-LLM", -5, "NVIDIA only"); add("vLLM", 1, "ROCm support"); add("SGLang", 1, "ROCm support");
            } else add("TensorRT-LLM", 1, "best NVIDIA kernels");
            if (x.size >= 70 && x.hw !== "cpu" && x.hw !== "mac") add("llama.cpp", -2, "weak multi-GPU tensor parallel");
            if (x.lora === 1) { add("vLLM", 2, "batched multi-LoRA (mixed adapters in one batch)"); add("SGLang", 1, "multi-LoRA support"); add("TensorRT-LLM", 1, "LoRA support"); }
            if (x.goal === "prefix") { add("SGLang", 3, "radix prefix cache + fast grammar"); add("vLLM", 1, "automatic prefix caching"); }
            if (x.goal === "thru" && x.hw === "nv") { add("TensorRT-LLM", 3, "compiled, tuned engines"); add("vLLM", 1, "mature throughput"); }
            if (x.goal === "hack") { add("vLLM", 2, "Python, huge community"); add("SGLang", 1, "Python, readable"); add("TensorRT-LLM", -1, "compile step per change"); }
            if (x.goal === "gen") { add("vLLM", 1, "broad defaults"); add("SGLang", 1, "strong defaults"); }
            const names = Object.keys(sc), best = names.reduce((a, b) => sc[b] > sc[a] ? b : a);
            const cols = { vLLM: C.blue, SGLang: C.purple, "TensorRT-LLM": C.green, "llama.cpp": C.orange };
            V.bars(out, names.map(n => ({ l: n, v: Math.max(0, sc[n]), c: n === best ? cols[n] : C.gray, note: n === best ? "pick" : "" })), { digits: 0, max: 12 });
            V.callout(out, "<b>Recommended: " + best + "</b> — " + (why[best].length ? why[best].join("; ") : "good baseline"), "ok");
            const memGB = x.size * 2;
            if ((x.hw === "cpu" || x.hw === "mac") && x.size >= 70) V.callout(out, x.size + "B needs ≈ " + memGB + " GB in BF16 (≈ " + x.size / 2 + " GB at 4-bit). Expect a few tokens/s at best on this hardware.", "warn");
          });
        }
      },
      {
        t: "What engineers watch: CPU overhead per step",
        say: "Profile one step. Anything that isn't GPU kernels is overhead to hide or delete. Typical small-model decode step at batch 64:",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "schedule + KV alloc", v: 0.6, c: C.purple },
            { l: "prepare inputs (H2D)", v: 0.5, c: C.orange },
            { l: "GPU forward (CUDA graph)", v: 6.0, c: C.red },
            { l: "sampling", v: 0.3, c: C.yellow },
            { l: "detokenize + stream", v: 0.8, c: C.green, note: "in API process → hidden" }
          ], { unit: "ms", digits: 1 });
          V.kv(box, [["Serialized step", "8.2 ms → GPU busy 73%"], ["With process split + overlap", "≈ 6.1 ms → GPU busy ≈ 98%, <b>+34% tokens/s</b>"],
            ["Look for", "gaps between kernels in Nsight Systems (topic H7), Python time in the engine loop"]]);
        }
      }
    ],
    quiz: [
      { q: "Each iteration: 2 ms schedule + 8 ms GPU forward + 2 ms output processing, fully serialized. What % of time is the GPU busy?", num: 66.7, tol: 0.02, unit: "%",
        why: "8 ÷ (2 + 8 + 2) = 0.667 → 66.7%. Overlapping the CPU parts pushes this toward 100%." },
      { q: "Why did vLLM V1 move HTTP handling and tokenization into a separate process?", opts: ["To use less GPU memory", "So Python/GIL work and HTTP load can't delay the GPU-feeding engine loop", "Because ZMQ is faster than function calls", "To support more models"], a: 1,
        why: "The engine core is a busy loop; any CPU stall there becomes GPU idle time. A separate process sidesteps the GIL." },
      { q: "You must serve a quantized 8B model on an ARM edge box with no GPU. Which engine?", opts: ["TensorRT-LLM", "vLLM", "llama.cpp", "SGLang"], a: 2,
        why: "llama.cpp is C/C++ with GGUF quantization and optimized CPU kernels; the others target datacenter GPUs." },
      { q: "Which feature is SGLang best known for?", opts: ["GGUF files", "RadixAttention prefix-tree KV cache", "Compiled TensorRT engines", "Python-free deployment"], a: 1,
        why: "RadixAttention shares KV across requests with common prefixes in a radix tree, ideal for multi-turn and agent traffic." }
    ],
    build: {
      task: "Build a toy engine with the vLLM split: an API coroutine and an EngineCore schedule → execute → update loop.",
      steps: [
        "EngineCore keeps waiting and running lists and a pool of KV blocks.",
        "schedule(): admit waiting requests while batch slots and KV blocks are free.",
        "execute(): fake a GPU step with asyncio.sleep; update(): append tokens, stream them, free finished requests' blocks.",
        "API side: 'tokenize', submit, and consume the per-request token queue. Run 8 requests concurrently."
      ],
      code: `import asyncio, random

class EngineCore:
    def __init__(self, max_batch=4, kv_blocks=24, block=16):
        self.waiting, self.running, self.max_batch = [], [], max_batch
        self.free, self.block, self.steps = kv_blocks, block, 0
    def schedule(self):
        while self.waiting and len(self.running) < self.max_batch:
            r = self.waiting[0]
            need = -(-(r["prompt"] + r["max"]) // self.block)
            if need > self.free:
                break                              # no KV room: request keeps waiting
            self.free -= need; r["blocks"] = need
            self.running.append(self.waiting.pop(0))
        return list(self.running)
    async def execute(self, batch):
        await asyncio.sleep(0.004 + 0.0005 * len(batch))     # fake GPU forward
        return [random.randint(0, 999) for _ in batch]
    def update(self, batch, toks):
        for r, t in zip(batch, toks):
            r["out"].append(t); r["q"].put_nowait(t)
            if len(r["out"]) >= r["max"]:
                self.running.remove(r); self.free += r["blocks"]; r["q"].put_nowait(None)
    async def loop(self):
        while True:
            batch = self.schedule()
            if batch:
                self.update(batch, await self.execute(batch)); self.steps += 1
            else:
                await asyncio.sleep(0.001)

async def api_request(engine, text, max_tokens):
    r = {"prompt": len(text.split()), "max": max_tokens, "out": [], "q": asyncio.Queue()}
    engine.waiting.append(r)                       # 'tokenize' + send to engine
    n = 0
    while await r["q"].get() is not None:      # stream tokens back to the client
        n += 1
    return n

async def main():
    eng = EngineCore(); core = asyncio.create_task(eng.loop())
    res = await asyncio.gather(*[api_request(eng, "hello " * 20, 10 + 5 * i) for i in range(8)])
    core.cancel(); print("tokens per request:", res, "| engine steps:", eng.steps, "| free blocks:", eng.free)

asyncio.run(main())`,
      check: "Prints tokens per request [10, 15, …, 45], a step count smaller than the sum (batching works) and free blocks back at 24."
    },
    misc: [
      "vLLM V1 EngineCore loop: (1) scheduler.schedule() produces a SchedulerOutput with per-request token counts (prefill chunks and decodes are treated uniformly as 'tokens to compute'); (2) the executor runs the model on workers; (3) update_from_output appends tokens, checks stop conditions and frees KV. The API process handles detokenization so the core loop stays lean.",
      "Multi-process executors: with TP > 1, vLLM launches one worker process per GPU and broadcasts the scheduler output; NCCL all-reduces run inside the model. Pipeline parallel adds microbatches across stages. The KV cache manager lives in the scheduler; workers only see block tables.",
      "SGLang's overlap scheduler runs the CPU scheduling of batch n+1 while the GPU executes batch n, using placeholder tokens until results arrive. vLLM's async scheduling does the same. The catch: anything that needs the sampled token (stop strings, grammar masks, topic S11) must be resolved just in time.",
      "TensorRT-LLM compiles the model into an engine for a specific GPU, dtype and max shapes; that buys tuned fused kernels but costs a build step. llama.cpp trades peak throughput for portability: GGUF quantization (Q4_K etc.), mmap'd weights, CPU SIMD and Metal backends.",
      "Interview framing: 'An engine is a scheduler around a model runner. Whatever the brand, I look for where tokenization happens, what the scheduler's token budget is, how KV blocks are managed, and how much CPU time sits between GPU kernels.'"
    ]
  };

  // ───────────────────────────── S8 ─────────────────────────────
  const SSE_LINES = [
    "HTTP/1.1 200 OK",
    "Content-Type: text/event-stream",
    "Cache-Control: no-cache",
    "",
    "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"\"}}]}",
    "",
    "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Hel\"},\"finish_reason\":null}]}",
    "",
    "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"lo!\"},\"finish_reason\":null}]}",
    "",
    "data: {\"id\":\"chatcmpl-1\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":12,\"completion_tokens\":2}}",
    "",
    "data: [DONE]"
  ];

  L.S8 = {
    min: 40,
    goals: [
      "Read and write an OpenAI-compatible SSE stream byte for byte",
      "Explain incremental detokenization and why some tokens can't be sent yet",
      "Make a client disconnect abort the request and free its KV",
      "Choose tokens-per-chunk from TPOT so the stream feels smooth without wasting bytes"
    ],
    frames: [
      {
        t: "Why stream at all",
        say: "Same 400-token answer, TTFT 300 ms, TPOT 25 ms. Without streaming the user stares at nothing for 10 seconds.",
        steps: 2,
        v: (box, s, V) => {
          const items = [{ lane: "no stream", x: 0, w: 10.3, l: "waiting… whole answer at 10.3 s", c: C.gray, o: 0.4 }];
          items.push({ lane: "no stream", x: 10.3, w: 0.15, c: C.red });
          if (s >= 1) {
            items.push({ lane: "stream", x: 0, w: 0.3, l: "", c: C.purple });
            for (let i = 0; i < 40; i++) items.push({ lane: "stream", x: 0.3 + i * 0.25, w: 0.12, c: C.green });
          }
          V.gantt(box, ["no stream", "stream"], items, { T: 11, tick: 1, unit: "s",
            marks: s >= 1 ? [{ x: 0.3, l: "first text", c: C.green }, { x: 10.3, l: "done", c: C.red }] : [{ x: 10.3, l: "first text = done", c: C.red }] });
          const hold = V.col(box);
          const words = "Streaming lets the reader start while the model is still thinking about the rest of the answer .".split(" ");
          const draw = n => { hold.innerHTML = ""; V.tokens(hold, words.map((w, i) => ({ t: w, c: C.green, dim: s === 0 || i >= n }))); };
          draw(s === 0 ? 0 : 3);
          if (s >= 1) V.tick(box, 250, n => draw(3 + (n % (words.length - 2))));
          V.callout(box, "End-to-end = TTFT + TPOT × (n − 1) = 0.3 + 0.025 × 399 ≈ <b>10.3 s</b> either way. Streaming changes <b>perceived</b> latency to 0.3 s.", s ? "ok" : "key");
        }
      },
      {
        t: "SSE on the wire",
        say: "Press ▶. Server-Sent Events = one long HTTP response. Each event is a 'data: …' line followed by a blank line.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [{ l: "Engine", s: "token IDs", c: C.purple }, { l: "Detokenizer", s: "IDs → text delta", c: C.teal },
            { l: "SSE encoder", s: "data: {json}\\n\\n", c: C.blue }, { l: "Socket", s: "flush", c: C.orange }, { l: "Client", s: "append delta", c: C.green }], Math.min(s, 4));
          const show = [4, 6, 8, 10, 13][s];
          V.code(box, SSE_LINES.slice(0, show).join("\n"));
          V.callout(box, ["Headers: <code>text/event-stream</code>, no caching. Then the first chunk carries the role.",
            "Each content chunk: <code>object: chat.completion.chunk</code>, <code>choices[0].delta.content</code> = the NEW text only.",
            "The client concatenates deltas. It never gets the full text in one piece.",
            "Last content chunk: <code>finish_reason</code> = stop / length. With <code>stream_options.include_usage</code>, token counts arrive here.",
            "<code>data: [DONE]</code> ends the stream. Then the server closes or keeps the connection alive."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Incremental detokenization",
        say: "Tokens are byte pieces. An emoji can be split across two tokens, and you must not send half a UTF-8 character.",
        steps: 3,
        v: (box, s, V) => {
          V.tokens(box, [{ t: "Great", id: 22111, c: C.blue }, { t: " job", id: 2683, c: C.blue }, { t: "<F0 9F>", id: 9468, c: C.orange, on: s >= 1 }, { t: "<8E 89>", id: 231, c: C.orange, on: s >= 2 }, { t: "!", id: 0, c: C.blue, dim: s < 2 }]);
          V.grid(box, 1, 4, (r, c) => ({ t: ["F0", "9F", "8E", "89"][c], c: c < 2 ? (s >= 1 ? C.orange : C.gray) : (s >= 2 ? C.green : C.gray), o: (c < 2 && s >= 1) || s >= 2 ? 1 : 0.3 }),
            { cell: 40, colLabels: ["b1", "b2", "b3", "b4"], caption: "UTF-8 bytes of 🎉 (4 bytes = one character)" });
          V.callout(box, ["\"Great\" and \" job\" decode cleanly → send deltas immediately.",
            "Token 9468 gives bytes F0 9F: an incomplete character. Decoding now would print '�'. <b>Hold it, send nothing.</b>",
            "Token 231 completes F0 9F 8E 89 → send '🎉!' as one delta. Engines keep a (prefix_offset, read_offset) window and only emit new, valid text."][s], s === 1 ? "warn" : "ok");
        }
      },
      {
        t: "Client disconnects → abort → free KV",
        say: "Press ▶. If nobody is listening, every further token is wasted GPU time and KV memory. Detect it and abort.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [{ l: "Client closes tab", s: "TCP FIN / reset", c: C.gray }, { l: "Server notices", s: "read EOF / write fails", c: C.blue },
            { l: "engine.abort(id)", s: "sent to EngineCore", c: C.purple }, { l: "Scheduler drops it", s: "out of running batch", c: C.orange }, { l: "KV blocks freed", s: "back to pool", c: C.green }], s);
          const kvSess = 4000 * 128 / 1024 / 1024;
          const segs = [{ l: "weights", v: 16, c: C.blue }, { l: "other sessions", v: 40, c: C.teal }];
          if (s < 4) segs.push({ l: "abandoned 4K-ctx request", v: 0.49, c: C.red });
          V.mem(box, segs, 72, { title: "H100 usable memory (Llama-3-8B, abandoned request ≈ 4,000 tokens × 128 KiB ≈ " + V.f(kvSess, 2) + " GiB)" });
          V.callout(box, s < 4 ? "Without abort, this request keeps decoding until max_tokens — maybe thousands of steps nobody reads."
            : "Freed. The slot and its KV blocks go to a waiting request. A load test with 10% cancellations should show no leaked blocks.", s < 4 ? "warn" : "ok");
        }
      },
      {
        t: "Tokens vs network flushes",
        say: "The engine makes a token every TPOT. The server may batch several tokens per SSE chunk to cut overhead.",
        steps: 2,
        v: (box, s, V) => {
          const tpot = 20, n = s === 0 ? 1 : 4, items = [];
          for (let i = 0; i < 16; i++) items.push({ lane: "GPU tokens", x: i * tpot, w: tpot * 0.7, c: C.purple });
          for (let i = n - 1; i < 16; i += n) items.push({ lane: "SSE chunks", x: i * tpot + tpot * 0.7, w: 4, c: C.green, l: n > 1 ? n + " tok" : "" });
          V.gantt(box, ["GPU tokens", "SSE chunks"], items, { T: 330, tick: 40, unit: "ms" });
          V.kv(box, [["Tokens per chunk", n], ["Chunk every", (tpot * n) + " ms"], ["Chunks for 16 tokens", Math.ceil(16 / n)]]);
        }
      },
      {
        t: "Lab: smooth vs chunky streams",
        say: "Set TPOT, tokens per chunk and length. The timeline shows the first 24 tokens. Under ~60 ms between chunks reads as smooth typing.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "tpot", l: "TPOT", min: 5, max: 150, step: 1, v: 25, unit: "ms" },
            { id: "n", l: "Tokens per SSE chunk", min: 1, max: 16, step: 1, v: 1 },
            { id: "out", l: "Output tokens", min: 10, max: 4000, step: 10, v: 500 }
          ], (x, out) => {
            const gap = x.tpot * x.n, chunks = Math.ceil(x.out / x.n) + 1, tps = 1000 / x.tpot;
            const verdict = gap <= 60 ? ["smooth, like typing", C.green] : gap <= 200 ? ["OK, slightly bursty", C.yellow] : ["choppy bursts", C.red];
            V.kv(out, [
              ["Chunk interval", "<b>" + V.f(gap, 0) + " ms</b> → <b style='color:" + verdict[1] + "'>" + verdict[0] + "</b>"],
              ["Generation speed", V.f(tps, 1) + " tok/s ≈ " + V.f(tps * 0.75, 1) + " words/s (people read ≈ 4–5)"],
              ["SSE events", V.f(chunks, 0) + " (incl. [DONE]) ≈ " + V.f(chunks * 150 / 1024, 1) + " KiB of JSON envelope"],
              ["Stream duration (after TTFT)", V.f((x.out - 1) * x.tpot / 1000, 1) + " s"]
            ]);
            const items = [], N = 24;
            for (let i = 0; i < N; i++) items.push({ lane: "tokens", x: i * x.tpot, w: x.tpot * 0.7, c: C.purple });
            for (let i = x.n - 1; i < N; i += x.n) items.push({ lane: "chunks", x: i * x.tpot + x.tpot * 0.7, w: Math.max(2, x.tpot * 0.2), c: verdict[1] });
            V.gantt(out, ["tokens", "chunks"], items, { T: N * x.tpot + x.tpot, unit: "ms" });
          });
        }
      },
      {
        t: "Slow clients must not block the engine",
        say: "One client on bad Wi-Fi reads slowly. If the server awaits its socket inside the engine loop, every user stalls.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          if (s === 0) {
            [0, 1, 2].forEach(i => items.push({ lane: "engine loop", x: i * 30, w: 10, l: "step", c: C.red }, { lane: "engine loop", x: i * 30 + 10, w: 20, l: "blocked on send", c: C.gray, o: 0.4 }));
          } else {
            for (let i = 0; i < 9; i++) items.push({ lane: "engine loop", x: i * 10, w: 9.5, l: "step", c: C.red });
            for (let i = 0; i < 3; i++) items.push({ lane: "slow client", x: i * 30, w: 28, l: "drain buffer", c: C.blue, o: 0.5 });
          }
          V.gantt(box, ["engine loop", "slow client"], items, { T: 90, tick: 10, unit: "ms" });
          if (s >= 1) V.mem(box, [{ l: "queued text", v: 18, c: C.blue }], 64, { unit: "KiB", title: "per-request bounded output buffer (cap 64 KiB → then abort or drop the client)" });
          V.callout(box, s === 0 ? "Coupled: the engine waits for the slowest socket → 3 steps in 90 ms for <b>everyone</b>."
            : "Decoupled: the engine pushes deltas into a per-request queue; an async writer drains it. 9 steps in 90 ms.", s ? "ok" : "warn");
        }
      }
    ],
    quiz: [
      { q: "TPOT = 20 ms and the server sends 4 tokens per SSE chunk. How many milliseconds between chunks?", num: 80, tol: 0.01, unit: "ms",
        why: "4 tokens × 20 ms = 80 ms between flushes." },
      { q: "A 500-token answer is streamed 1 token per chunk. How many SSE events including the final [DONE]?", num: 501, tol: 0.005, unit: "events",
        why: "500 content chunks + 1 'data: [DONE]' = 501 (ignoring the optional role-only first chunk)." },
      { q: "What must the server do when a streaming client disconnects?", opts: ["Keep generating so the result can be cached", "Abort the request in the engine and free its KV blocks", "Pause it until the client reconnects", "Nothing; TCP handles it"], a: 1,
        why: "Otherwise the GPU keeps decoding tokens nobody reads, and the KV blocks stay occupied." },
      { q: "Why might the detokenizer emit nothing for a token?", opts: ["The token was EOS", "The token's bytes complete only part of a UTF-8 character", "The token is a space", "Rate limiting"], a: 1,
        why: "Byte-level BPE tokens can split multi-byte characters; emit text only once it decodes to complete characters." }
    ],
    build: {
      task: "Write an asyncio SSE server (standard library only) that streams OpenAI-style chunks and aborts generation when the client disconnects.",
      steps: [
        "Use asyncio.start_server; read the request headers and reply with text/event-stream.",
        "Run generation as a task: every TPOT write 'data: {chunk}\\n\\n', then 'data: [DONE]'.",
        "In parallel, await reader.read() — it returns when the client closes. If that finishes first, cancel generation.",
        "In a finally block 'free KV' (remove the request from a live set). Test with one full client and one that leaves after 3 chunks."
      ],
      code: `import asyncio, json
TPOT, LIVE = 0.02, set()
TOKENS = "Hello there , this answer streams one token at a time .".split()

async def generate(writer, rid):
    LIVE.add(rid)                                   # 'KV allocated'
    try:
        writer.write(b"HTTP/1.1 200 OK\\r\\nContent-Type: text/event-stream\\r\\nCache-Control: no-cache\\r\\n\\r\\n")
        for tok in TOKENS:
            await asyncio.sleep(TPOT)               # one decode step
            chunk = {"id": rid, "object": "chat.completion.chunk",
                     "choices": [{"index": 0, "delta": {"content": tok + " "}, "finish_reason": None}]}
            writer.write(f"data: {json.dumps(chunk)}\\n\\n".encode()); await writer.drain()
        writer.write(b"data: [DONE]\\n\\n"); await writer.drain()
    finally:
        LIVE.discard(rid); print(f"[engine] {rid} ended, KV freed, live={len(LIVE)}")

async def handle(reader, writer):
    await reader.readuntil(b"\\r\\n\\r\\n")
    rid = f"req-{id(writer) % 997}"
    gen, eof = asyncio.create_task(generate(writer, rid)), asyncio.create_task(reader.read())
    done, _ = await asyncio.wait({gen, eof}, return_when=asyncio.FIRST_COMPLETED)
    if eof in done and not gen.done():
        print(f"[server] client left -> abort {rid}"); gen.cancel()
    eof.cancel(); writer.close()

async def client(max_chunks):
    r, w = await asyncio.open_connection("127.0.0.1", 8077)
    w.write(b"POST /v1/chat/completions HTTP/1.1\\r\\nHost: x\\r\\n\\r\\n"); await w.drain()
    await r.readuntil(b"\\r\\n\\r\\n"); text, n = "", 0
    while n < max_chunks and (line := (await r.readline()).decode().strip()) != "data: [DONE]":
        if line.startswith("data: "):
            text += json.loads(line[6:])["choices"][0]["delta"]["content"]; n += 1
    w.close(); print(f"[client] got {n} chunks: {text!r}")

async def main():
    server = await asyncio.start_server(handle, "127.0.0.1", 8077)
    await client(100); await client(3); await asyncio.sleep(0.1)
    print("live requests at end:", len(LIVE)); server.close()

asyncio.run(main())`,
      check: "First client prints the full sentence. Second prints 3 chunks, then '[server] client left -> abort' and 'KV freed'. Final line: live requests at end: 0."
    },
    misc: [
      "SSE format details: each event is one or more 'field: value' lines ended by a blank line; only 'data:' is used by OpenAI-compatible APIs. Proxies (nginx) may buffer responses — set 'X-Accel-Buffering: no' or disable proxy buffering, and send periodic comments (': keep-alive') on long silent phases such as long prefills or reasoning.",
      "OpenAI chunk schema: id, object='chat.completion.chunk', created, model, choices[{index, delta{role?, content?, tool_calls?}, finish_reason, logprobs?}], and optionally usage in a final chunk when stream_options.include_usage=true. For n > 1, chunks for different choices interleave and carry their index.",
      "Stop strings interact with streaming: if the stop string is 'END' and you've produced 'EN', you must hold back 'EN' until you know whether 'D' follows. Engines keep a hold-back buffer of (len(stop) − 1) characters.",
      "Disconnect detection differs per stack: in Starlette/FastAPI check request.is_disconnected() or catch the cancellation of the streaming generator; vLLM's API server then calls engine.abort(request_id). Always test it — leaked requests show up as KV usage that never drops (topic M4) and as phantom load in the scheduler.",
      "Per-chunk overhead: each event is ~150–250 bytes of JSON for a few bytes of text. At thousands of streams, JSON encoding and socket writes in the API process become real CPU cost; coalescing tokens when TPOT is small (e.g. < 15 ms) reduces it with no visible change to users."
    ]
  };

  // ───────────────────────────── S10 ─────────────────────────────
  const WL = [
    { n: "Chat", p: 1500, o: 300, hit: 0.5, c: C.blue },
    { n: "RAG", p: 6000, o: 200, hit: 0.1, c: C.orange },
    { n: "Agent call", p: 20000, o: 150, hit: 0.9, c: C.purple },
    { n: "Reasoning", p: 500, o: 8000, hit: 0.0, c: C.green }
  ];
  // Per-request GPU time (ms) for Llama-3-8B on H100: prefill compute-bound, decode = weight share + own KV reads.
  const wlCost = (p, o, hit, B) => {
    const pre = p * (1 - hit) * PRE_MS;
    const dec = o * (MEM_MS / B + (p + o / 2) * KV_TOK / H100.bw * 1e3);
    return { pre, dec, share: pre / Math.max(1e-9, pre + dec) };
  };

  L.S10 = {
    min: 45,
    goals: [
      "Classify traffic as chat, RAG, agent or reasoning from its length and reuse shape",
      "Estimate the prefill vs decode share of GPU time for a request",
      "Pick the knobs that matter for each workload: prefix caching, chunked prefill, KV retention, FP8 KV, speculation"
    ],
    frames: [
      {
        t: "Four workload shapes",
        say: "Press ▶. Each workload is a pair: prompt length (purple) and output length (green). Same model, very different stress.",
        steps: 4,
        v: (box, s, V) => {
          const items = [];
          WL.slice(0, s + 1).forEach(w => items.push({ l: w.n + " prompt", v: w.p, c: C.purple }, { l: w.n + " output", v: w.o, c: C.green }));
          V.bars(box, items, { unit: "tok", digits: 0, max: 20000 });
          V.callout(box, [
            "<b>Chat</b>: medium prompts (history grows each turn), a few hundred output tokens. Balanced.",
            "<b>RAG</b>: retrieved documents make the prompt long; the answer is short → <b>prefill-heavy</b>, TTFT matters.",
            "<b>Agent</b>: each tool call re-sends a huge shared context (system + tools + history) and outputs a short action. 90% of the prompt is a repeated prefix.",
            "<b>Reasoning</b>: short question, thousands of thinking tokens → <b>decode-heavy</b>, KV grows long."][s]);
        }
      },
      {
        t: "Where the GPU time goes",
        say: "Llama-3-8B on H100, decode batch 64. Prefill ≈ 0.032 ms/token (50% MFU). Decode = share of the weight read + this request's KV reads.",
        steps: 4,
        v: (box, s, V) => {
          WL.slice(0, s + 1).forEach(w => {
            const c = wlCost(w.p, w.o, 0, 64);
            V.mem(box, [{ l: "prefill", v: c.pre, c: C.purple }, { l: "decode", v: c.dec, c: C.green }], 0,
              { unit: "ms", title: w.n + " (" + w.p + " in / " + w.o + " out): prefill " + V.f(100 * c.share, 0) + "% of GPU time" });
          });
          if (s === 3) V.callout(box, "RAG: prefill ≈ 6000 × 0.032 ≈ <b>194 ms</b>, three-quarters of its GPU time. Reasoning: decode ≈ <b>99%</b>. Opposite tuning.", "ok");
        }
      },
      {
        t: "Agents: shared prefixes and tool pauses",
        say: "An agent re-sends the same 8K-token prefix every turn, then pauses for a tool. Keep the KV, and only the new tokens need prefill.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          let x = 0;
          [0, 1, 2].forEach(i => {
            const ctx = 8000 + 1000 * i, pre = (s === 0 ? ctx : (i === 0 ? ctx : 1000)) * PRE_MS;
            items.push({ lane: "GPU", x, w: pre, l: "prefill " + (s === 0 || i === 0 ? ctx : 1000), c: C.purple });
            x += pre;
            items.push({ lane: "GPU", x, w: 30, l: "dec", c: C.green }); x += 30;
            if (i < 2) { items.push({ lane: "tool", x, w: 200, l: "tool call ~200 ms", c: C.gray, o: 0.4 }); items.push({ lane: "KV", x, w: 200, l: s ? "KV kept" : "KV evicted", c: s ? C.teal : C.red, o: 0.5 }); x += 200; }
          });
          V.gantt(box, ["GPU", "tool", "KV"], items, { T: s === 0 ? 1350 : 1100, tick: 100, unit: "ms" });
          V.callout(box, s === 0 ? "No reuse: 8K + 9K + 10K = 27K prompt tokens prefilled ≈ 875 ms of GPU."
            : "Prefix caching + KV retained through the tool pause: 8K + 1K + 1K = 10K tokens ≈ 324 ms. Needs <b>session-affine routing</b> so turn 2 lands on the GPU holding the cache.", s ? "ok" : "warn");
        }
      },
      {
        t: "Which knob for which workload",
        say: "Rows are workloads, columns are knobs. Darker = matters more. This grid is the cheat sheet for tuning a deployment.",
        v: (box, s, V) => {
          const knobs = ["prefix cache", "chunked prefill", "big token budget", "KV retention", "FP8 KV", "spec decode", "P/D split"];
          const m = [[2, 2, 1, 1, 1, 1, 1], [2, 3, 3, 0, 1, 0, 2], [3, 2, 2, 3, 2, 1, 1], [0, 1, 0, 0, 3, 3, 2]];
          const col = [C.gray, "rgba(39,174,96,.35)", "rgba(39,174,96,.65)", C.green];
          V.grid(box, 4, knobs.length, (r, c) => ({ c: col[m[r][c]], t: ["", "·", "★", "★★"][m[r][c]], title: WL[r].n + " · " + knobs[c] }),
            { rowLabels: WL.map(w => w.n), colLabels: knobs, cell: 40, caption: "★★ critical · ★ important · · minor (illustrative ranking)" });
          V.kv(box, [["RAG", "TTFT: chunked prefill + larger max_num_batched_tokens; cache stable documents"], ["Agent", "prefix cache, KV kept across tool pauses, cache-aware routing (topic D5)"],
            ["Reasoning", "decode: FP8 KV (2× sessions), speculation, plenty of KV room for 8K+ contexts"]]);
        }
      },
      {
        t: "Distributions, not averages",
        say: "Average output length hides the tail. Reasoning traffic has a long tail that sets KV memory needs and p99 latency.",
        steps: 2,
        v: (box, s, V) => {
          const buckets = ["<128", "128–512", "512–2K", "2K–8K", "8K–32K"];
          const chat = [30, 45, 20, 5, 0], rsn = [2, 8, 25, 45, 20];
          const d = s === 0 ? chat : rsn;
          V.bars(box, buckets.map((b, i) => ({ l: b + " tokens", v: d[i], c: s ? C.green : C.blue })), { unit: "% of requests", digits: 0, max: 50 });
          V.callout(box, s === 0 ? "Chat output lengths: most under 512 tokens. KV per session stays small."
            : "Reasoning: 20% of requests exceed 8K tokens → each holds ≥ 1 GiB of KV on Llama-3-8B (128 KiB × 8,192). Plan capacity for p99, not the mean.", s ? "warn" : "key");
        }
      },
      {
        t: "Lab: shape → GPU time → settings",
        say: "Describe the request shape. See the prefill/decode split for Llama-3-8B on an H100, KV per request, and suggested settings.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "p", l: "Prompt tokens", min: 100, max: 32000, step: 100, v: 6000 },
            { id: "o", l: "Output tokens", min: 10, max: 16000, step: 10, v: 200 },
            { id: "hit", l: "Prefix reuse (cached share of prompt)", min: 0, max: 95, step: 5, v: 0, unit: "%" },
            { id: "B", l: "Decode batch size", min: 1, max: 256, step: 1, v: 64 }
          ], (x, out) => {
            const c = wlCost(x.p, x.o, x.hit / 100, x.B);
            const kvGB = (x.p + x.o) * KV_TOK / 1e9;
            const fit = Math.floor(56 / kvGB);
            V.mem(out, [{ l: "prefill", v: c.pre, c: C.purple }, { l: "decode", v: c.dec, c: C.green }], 0, { unit: "ms", title: "GPU time for this request" });
            V.kv(out, [
              ["Prefill (uncached tokens)", V.f(x.p * (1 - x.hit / 100), 0) + " tok → " + V.f(c.pre, 0) + " ms (≈ TTFT floor)"],
              ["Decode", V.f(x.o, 0) + " tok → " + V.f(c.dec, 0) + " ms of GPU share"],
              ["Prefill share", "<b>" + V.f(100 * c.share, 1) + "%</b>"],
              ["KV at end of request", V.f(kvGB, 2) + " GB → ≈ " + fit + " such requests in 56 GB free"]
            ]);
            const tips = [];
            if (c.share > 0.6) tips.push("Prefill-heavy: chunked prefill, larger token budget, protect TTFT; consider P/D disaggregation (topic D4).");
            if (x.hit >= 50) tips.push("High reuse: enable prefix caching, route by prefix/session, keep KV through tool pauses.");
            if (c.share < 0.2) tips.push("Decode-heavy: FP8 KV, speculative decoding (S6), maximize decode batch within the TPOT SLO.");
            if (kvGB > 2) tips.push("Long contexts: KV per request > 2 GB — cap concurrency or offload KV (topic M6).");
            if (!tips.length) tips.push("Balanced: defaults with chunked prefill and prefix caching are a good start.");
            V.callout(out, tips.join("<br>"), "ok");
          });
        }
      },
      {
        t: "Pitfall: tuning for one synthetic benchmark",
        say: "Fixed 1024-in/128-out benchmarks look nothing like production. Replay real traces per workload and tune each pool.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Synthetic 1024 / 128", c: C.red, items: ["Every request identical", "No prefix reuse, no tool pauses", "No long tail", "Tunes for a workload nobody has"], foot: "Misleading" },
            { h: "Real trace replay", c: C.green, items: ["Measured prompt/output distributions", "Real reuse ratio and arrival bursts", "SLO per class (TTFT for RAG, TPOT for chat)", "Separate pools or priorities per class"], foot: "What to tune on" }
          ]);
          V.bars(box, WL.map(w => ({ l: w.n, v: 100 * wlCost(w.p, w.o, 0, 64).share, c: w.c, note: "prefill share" })), { unit: "%", digits: 0, max: 100 });
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B (16 GFLOP/token) on an H100 at 50% of 989 TFLOP/s. Prefill time for a 6,000-token RAG prompt, in ms?", num: 194, tol: 0.03, unit: "ms",
        why: "6000 × 2 × 8e9 = 9.6e13 FLOP; ÷ 4.945e14 FLOP/s ≈ 0.194 s = 194 ms." },
      { q: "An agent call has a 9,000-token prompt; 8,000 tokens are a cached prefix. What % of prefill compute does prefix caching save?", num: 88.9, tol: 0.01, unit: "%",
        why: "8000 ÷ 9000 = 88.9%. Only the 1,000 new tokens need prefill." },
      { q: "Which pairing is right?", opts: ["RAG → speculative decoding; reasoning → chunked prefill", "RAG → chunked prefill / prefill capacity; reasoning → FP8 KV + speculation", "Both → only bigger batch", "Agents → disable prefix caching"], a: 1,
        why: "RAG is prefill/TTFT-bound; reasoning is decode/KV-bound." },
      { q: "During an agent's 2-second tool call, what is the best KV policy if the GPU has spare memory?", opts: ["Free it immediately", "Keep (or offload) the KV and route the next turn to the same replica", "Recompute everything next turn", "Convert it to FP32"], a: 1,
        why: "The next turn shares almost the whole prefix; retained KV turns a full prefill into a small incremental one." }
    ],
    build: {
      task: "Write a workload-shape report: generate four synthetic traces, compute prefill share and tails, and print recommended knobs.",
      steps: [
        "Generate lognormal prompt/output lengths for chat, RAG, agent and reasoning (2,000 requests each).",
        "Cost each request with prefill = uncached tokens × 0.032 ms and decode = output × (4.78 ms ÷ batch + KV reads).",
        "Print p50 in/out, p99 out and prefill share per workload.",
        "Map the numbers to knobs with simple thresholds."
      ],
      code: `import numpy as np
rng = np.random.default_rng(1)
PRE_MS = 2 * 8e9 / (989e12 * 0.5) * 1e3        # Llama-3-8B prefill on H100 @ 50% MFU
W_MS, KV_MS = 16e9 / 3.35e12 * 1e3, 131072 / 3.35e12 * 1e3

def cost(p, o, hit, batch=64):
    pre = p * (1 - hit) * PRE_MS
    dec = o * (W_MS / batch + (p + o / 2) * KV_MS)
    return pre, dec

N = 2000
TRACES = {   # (prompt lengths, output lengths, prefix-hit ratio)
    "chat":      (rng.lognormal(7.2, 0.6, N), rng.lognormal(5.6, 0.7, N), 0.5),
    "rag":       (rng.lognormal(8.7, 0.3, N), rng.lognormal(5.2, 0.5, N), 0.1),
    "agent":     (rng.lognormal(9.8, 0.4, N), rng.lognormal(5.0, 0.5, N), 0.9),
    "reasoning": (rng.lognormal(6.2, 0.5, N), rng.lognormal(8.8, 0.6, N), 0.0),
}
for name, (p, o, hit) in TRACES.items():
    pre, dec = cost(p, o, hit)
    share = pre.sum() / (pre.sum() + dec.sum())
    tips = []
    if share > 0.5: tips.append("chunked prefill + TTFT capacity")
    if hit >= 0.5: tips.append("prefix caching + session-affine routing")
    if share < 0.2: tips.append("FP8 KV + spec decode + big decode batch")
    print(f"{name:9} p50 in/out {np.median(p):6.0f}/{np.median(o):5.0f}  p99 out {np.percentile(o, 99):6.0f}"
          f"  prefill {share:6.1%}  -> {', '.join(tips) or 'balanced defaults'}")`,
      check: "RAG shows the highest prefill share (> 50%), reasoning the lowest (a few %) with a p99 output in the tens of thousands, and agent gets the prefix-caching tip."
    },
    misc: [
      "The cost model here is a first-order roofline: prefill is compute-bound (tokens × 2 × params ÷ achieved FLOP/s) and decode is memory-bound (weights shared across the batch + each sequence's own KV read every step). Attention FLOPs grow with context² in prefill and become visible beyond ~8–16K tokens (topic F10).",
      "Classifying traffic needs four numbers per request class: prompt length distribution, output length distribution, prefix-reuse ratio, and the latency SLO (TTFT-bound vs TPOT-bound vs throughput-only). Offline batch jobs ignore latency entirely: run them at maximum batch, possibly on separate replicas or at low priority.",
      "Agent traffic is bursty and stateful: a session sends a call, waits for a tool (100 ms to minutes), then sends a longer prompt that extends the previous one. Engines keep the KV warm (or offload it to CPU, topic M6) and routers pin sessions to replicas; evicting too early turns every turn into a full prefill.",
      "Mixed workloads on one pool hurt each other: a burst of 30K-token RAG prefills inflates TPOT for chat users unless chunked prefill caps the per-step token budget (topic F8/S3). Production stacks often split pools by class or use P/D disaggregation so prefill bursts don't stall decode.",
      "Interview line: 'First I measure the shape — lengths, reuse, SLO class. RAG wants prefill capacity and TTFT protection; reasoning wants KV capacity and faster decode; agents want prefix reuse and session affinity.'"
    ]
  };

  // ───────────────────────────── S11 ─────────────────────────────
  const FSM = [
    { l: "S0", lit: "{", ok: ["{", "{\""], bad: ["Hello", "[", "\"name"] },
    { l: "S1", lit: "\"name\"", ok: ["\"", "\"name", "\"name\""], bad: ["}", "1", "age"] },
    { l: "S2", lit: ":", ok: [":", ": \"", ":\""], bad: [",", "}", "x"] },
    { l: "S3", lit: "string", ok: ["Ada", " Love", "lace", "\""], bad: ["\n", "\\x"] },
    { l: "S4", lit: "}", ok: ["}", "\"}"], bad: [",", "\"age", "]"] }
  ];

  L.S11 = {
    min: 50,
    goals: [
      "Explain how a JSON schema becomes an automaton and a per-step token bitmask",
      "Size the mask: vocab ÷ 8 bytes per sequence per step, and its cost at high batch",
      "Show why mask computation must overlap the GPU forward, and estimate TPOT overhead"
    ],
    frames: [
      {
        t: "Constrained decoding in one picture",
        say: "Press ▶. Before sampling, every token the grammar forbids gets logit −∞. The sampler can only pick legal tokens.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [{ l: "Logits", s: "128,256 scores", c: C.orange }, { l: "Apply bitmask", s: "banned → −∞", c: C.red },
            { l: "Sample", s: "softmax + pick", c: C.green }, { l: "Advance FSM", s: "next state → next mask", c: C.purple }], s === 2 ? 3 : s);
          const toks = ["Hello", "{", "{\"", "[", "Sure", " {"];
          const logit = [5.2, 3.1, 2.8, 2.5, 4.4, 1.9];
          const allowed = [false, true, true, false, false, false];
          V.bars(box, toks.map((t, i) => ({ l: "\"" + t + "\"", v: s === 0 || allowed[i] ? logit[i] : 0, c: s === 0 ? C.orange : allowed[i] ? C.green : C.gray,
            note: s === 0 || allowed[i] ? "" : "−∞ (masked)" })), { digits: 1, unit: "logit", max: 6 });
          V.callout(box, ["Unconstrained, the model's favourite first token is \"Hello\" — invalid JSON.",
            "The schema says output must start with '{'. Mask keeps only tokens that are a valid prefix: '{' and '{\"'.",
            "Sample from the survivors → '{'. The automaton advances, and a new mask is needed for the next step."][s], s ? "ok" : "warn");
        }
      },
      {
        t: "Schema → automaton → allowed tokens",
        say: "Press ▶. Schema {\"name\": string} compiles to states. Each state allows a different set of vocabulary tokens.",
        steps: 5,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 120);
          FSM.forEach((st, i) => {
            V.rbox(sv, 10 + i * 142, 30, 110, 56, st.l, { c: C.purple, sub: "expects " + st.lit, on: i === s, dim: i > s });
            if (i) V.arrow(sv, i * 142 - 20, 58, i * 142 + 8, 58, { c: i > s ? C.gray : C.purple });
          });
          V.text(sv, 360, 108, "token pieces may cross state boundaries: '{\"' moves S0 → S1 in one token", { size: 11, opacity: 0.8 });
          V.tokens(box, FSM[s].ok.map(t => ({ t, c: C.green, on: true })).concat(FSM[s].bad.map(t => ({ t, c: C.red, dim: true }))));
          V.callout(box, "State <b>" + FSM[s].l + "</b>: green = allowed (mask bit 1), faded red = banned (bit 0). The real mask covers all 128,256 tokens.");
        }
      },
      {
        t: "The bitmask: vocab ÷ 8 bytes",
        say: "One bit per vocabulary token, per sequence, per step. Small for one request; it adds up at high batch.",
        steps: 2,
        v: (box, s, V) => {
          V.grid(box, 6, 32, (r, c) => {
            const on = ((r * 32 + c) * 2654435761 % 97) < (s ? 5 : 30);
            return { c: on ? C.green : "rgba(148,163,184,.25)" };
          }, { cell: 14, gap: 2, caption: "192 of 128,256 bits shown · green = allowed. " + (s ? "Inside a JSON string: most tokens allowed except quotes/control chars — here a number field: few allowed." : "Mixed state: some allowed.") });
          V.kv(box, [["Llama-3 vocab", "128,256 tokens → 128,256 ÷ 8 = <b>16,032 B ≈ 16 KB</b> per sequence"],
            ["Batch 256", s ? "16,032 × 256 = <b>4.1 MB</b> built on CPU and copied to GPU <b>every step</b>" : "?"],
            ["Bits stored as", "int32 words (4,008 per sequence); a GPU kernel sets banned logits to −∞"]]);
        }
      },
      {
        t: "Why naive masking is too slow",
        say: "Naive: for each step, test all 128K tokens against the automaton. Fast engines precompute almost everything per state.",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "naive: check 128K tokens", v: 12.8, c: C.red, note: "≈ 0.1 µs × 128,256" },
            { l: "per-state cache + few runtime checks", v: 0.05, c: C.green, note: "XGrammar-style" },
            { l: "GPU decode step (8B, H100)", v: 6, c: C.blue, note: "the budget to hide under" }
          ], { unit: "ms per sequence", digits: 2 });
          V.cmp(box, [
            { h: "Context-independent tokens", c: C.green, items: ["Validity decided by the state alone", "~99% of vocab", "Precomputed once per grammar state"] },
            { h: "Context-dependent tokens", c: C.orange, items: ["Depend on the parser stack (nesting)", "~1% of vocab", "Checked at runtime each step"] }
          ]);
        }
      },
      {
        t: "Serialized vs overlapped",
        say: "The mask for step n+1 depends only on the token sampled at step n. So compute it on CPU while the GPU runs forward n+1.",
        steps: 2,
        v: (box, s, V) => {
          const g = 10, m = 4, it = [];
          if (s === 0) {
            [0, 1, 2].forEach(i => { const x = i * (g + m); it.push({ lane: "GPU", x, w: g, l: "forward " + (i + 1), c: C.blue }, { lane: "CPU mask", x: x + g, w: m, l: "mask", c: C.orange }); });
          } else {
            [0, 1, 2, 3].forEach(i => { it.push({ lane: "GPU", x: i * (g + 0.3), w: g, l: "forward " + (i + 1), c: C.blue }, { lane: "CPU mask", x: i * (g + 0.3) + 0.3, w: m, l: "mask " + (i + 1), c: C.orange }); });
          }
          V.gantt(box, ["GPU", "CPU mask"], it, { T: 42, tick: 5, unit: "ms" });
          V.callout(box, s === 0 ? "Serialized: TPOT = 10 + 4 = <b>14 ms</b> (+40%). The GPU idles while the CPU walks the grammar."
            : "Overlapped: TPOT ≈ max(10, 4) + apply ≈ <b>10.3 ms</b>. Works only while mask time &lt; GPU step time.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: mask overhead on TPOT",
        say: "Change vocab, batch, CPU cost and GPU step time. Watch when masks stop hiding under the forward pass.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "voc", l: "Vocab size", min: 32000, max: 256000, step: 1000, v: 128000 },
            { id: "B", l: "Batch (constrained sequences)", min: 1, max: 512, step: 1, v: 64 },
            { id: "us", l: "CPU mask time per sequence (at 128K vocab)", min: 1, max: 400, step: 1, v: 40, unit: "µs" },
            { id: "th", l: "CPU threads for masks", min: 1, max: 32, step: 1, v: 4 },
            { id: "g", l: "GPU forward step", min: 5, max: 60, step: 1, v: 12, unit: "ms" },
            { id: "mode", l: "Scheduling", v: "ov", opts: [["ov", "Overlapped with GPU"], ["ser", "Serialized"]] }
          ], (x, out) => {
            const bytes = x.B * Math.ceil(x.voc / 8);
            const maskMs = x.B * x.us * (x.voc / 128000) / x.th / 1000;
            const upMs = bytes / 25e9 * 1e3;
            const tpot = x.mode === "ov" ? Math.max(x.g, maskMs + upMs) + 0.05 : x.g + maskMs + upMs + 0.05;
            const over = 100 * (tpot - x.g) / x.g;
            V.kv(out, [
              ["Mask bytes per step", V.f(bytes / 1024, 1) + " KiB (" + V.f(Math.ceil(x.voc / 8), 0) + " B × " + x.B + ")"],
              ["CPU mask time", V.f(maskMs, 2) + " ms + upload " + V.f(upMs, 3) + " ms"],
              ["TPOT", "<b>" + V.f(tpot, 2) + " ms</b> vs " + x.g + " ms unconstrained"],
              ["Overhead", "<b style='color:" + (over < 5 ? C.green : over < 25 ? C.yellow : C.red) + "'>+" + V.f(over, 1) + "%</b>"]
            ]);
            const it = [], step = tpot;
            for (let i = 0; i < 3; i++) {
              const x0 = i * step;
              it.push({ lane: "GPU", x: x0, w: x.g, l: "forward", c: C.blue });
              it.push({ lane: "CPU mask", x: x.mode === "ov" ? x0 : x0 + x.g, w: Math.max(0.01, maskMs + upMs), l: "mask", c: maskMs + upMs > x.g ? C.red : C.orange });
            }
            V.gantt(out, ["GPU", "CPU mask"], it, { T: 3 * step + 1, unit: "ms" });
            if (maskMs + upMs > x.g) V.callout(out, "Mask work exceeds the GPU step: the CPU is now the bottleneck. Add threads, cache masks, or use jump-forward.", "warn");
          });
        }
      },
      {
        t: "Hard cases engineers watch",
        say: "Press ▶. Forced text can skip sampling; speculation and token boundaries make masks harder.",
        steps: 3,
        v: (box, s, V) => {
          if (s === 0) {
            V.tokens(box, [{ t: "{\"name\": \"", c: C.teal, on: true }, { t: "Ada", c: C.green }, { t: "\", \"age\": ", c: C.teal, on: true }, { t: "36", c: C.green }, { t: "}", c: C.teal, on: true }]);
            V.callout(box, "<b>Jump-forward</b>: teal text is fully determined by the schema. Append it without sampling → fewer decode steps (only green tokens are sampled).", "ok");
          } else if (s === 1) {
            V.grid(box, 1, 5, (r, c) => ({ t: ["d1", "d2", "d3", "d4", "bonus"][c], c: C.orange }), { cell: 48, caption: "speculative decoding (S6): the verifier needs a mask at EVERY draft position, each depending on the drafted prefix" });
            V.callout(box, "k = 4 drafts → 5 masks per sequence per verify step, computed along the draft path. Rejected drafts roll the automaton back.");
          } else {
            V.tokens(box, [{ t: "\"", c: C.purple }, { t: "},{\"", c: C.red, on: true }, { t: "id", c: C.purple }]);
            V.callout(box, "One token like '},{\"' closes an object, opens another and starts a key: it crosses several grammar symbols. The checker must walk it character by character.", "warn");
          }
        }
      }
    ],
    quiz: [
      { q: "Vocab 128,256 tokens. Bitmask size per sequence per step, in bytes?", num: 16032, tol: 0.01, unit: "bytes",
        why: "One bit per token: 128,256 ÷ 8 = 16,032 bytes ≈ 16 KB." },
      { q: "GPU step 12 ms, CPU mask 4 ms, fully serialized. TPOT overhead in percent?", num: 33.3, tol: 0.02, unit: "%",
        why: "TPOT = 16 ms vs 12 ms → 4 ÷ 12 = 33.3%. Overlapped, it would be ≈ 0% as long as 4 ms < 12 ms." },
      { q: "Why can the mask for step n+1 be computed while the GPU runs forward n+1?", opts: ["Masks don't depend on tokens", "It depends only on tokens sampled up to step n, which are known when forward n+1 starts", "The GPU computes it", "It is random"], a: 1,
        why: "The automaton state after token n is known before forward n+1 begins; the mask is needed only when its logits arrive." },
      { q: "A structured-output benchmark at batch 1 shows +2% TPOT. What's the risk?", opts: ["None", "Mask cost scales with batch; at 256 concurrent sequences the CPU may exceed the GPU step", "GPU memory will overflow", "The vocab changes with batch"], a: 1,
        why: "Per-sequence CPU work × batch can exceed the GPU step time; test at production concurrency." }
    ],
    build: {
      task: "Implement grammar-constrained decoding for the pattern {\"n\": <digits>} with cached per-state masks and verify every output is valid.",
      steps: [
        "Write a character DFA for {\"n\": [0-9]+}.",
        "A token is allowed in a state if walking all its characters keeps the DFA alive; EOS only in the accept state.",
        "Cache the boolean mask per DFA state (the context-independent trick) and pack it with np.packbits.",
        "Decode with random logits, set banned logits to −inf, argmax, advance; check with re.fullmatch."
      ],
      code: `import numpy as np, re
PREFIX = '{"n": '
VOCAB = ['{', '"', 'n', ':', ' ', '{"', 'n"', '": ', '0', '1', '7', '42', '99', '}', '1}', 'x', 'ab', '<eos>']
EOS = len(VOCAB) - 1

def step(s, ch):                                 # char DFA; states 0..5 = prefix, 6 = first digit, 7 = digits, 8 = done
    if s < len(PREFIX): return s + 1 if ch == PREFIX[s] else None
    if s in (6, 7) and ch.isdigit(): return 7
    return 8 if s == 7 and ch == '}' else None

def walk(s, tok):
    for ch in tok:
        s = step(s, ch)
        if s is None: return None
    return s

CACHE = {}
def mask(s):                                     # computed once per state, then reused every step
    if s not in CACHE:
        CACHE[s] = np.array([walk(s, t) is not None for t in VOCAB[:-1]] + [s == 8])
    return CACHE[s]

rng = np.random.default_rng(3)
for trial in range(5):
    s, out = 0, ""
    for _ in range(60):
        logits = rng.standard_normal(len(VOCAB))
        logits[~mask(s)] = -np.inf
        t = int(np.argmax(logits))
        if t == EOS: break
        out += VOCAB[t]; s = walk(s, VOCAB[t])
    print(repr(out), "valid" if re.fullmatch(r'\\{"n": [0-9]+\\}', out) else "INVALID")
print("cached states:", sorted(CACHE), "| packed mask bytes here:", len(np.packbits(mask(0))),
      "| for 128,256 vocab:", len(np.packbits(np.ones(128256, bool))))`,
      check: "All 5 outputs print 'valid' (e.g. '{\"n\": 7421}'), and the last line reports 16032 bytes for a 128,256-token vocab."
    },
    misc: [
      "Pipeline: JSON schema → grammar (EBNF / regex) → pushdown automaton (JSON nesting needs a stack, so pure finite-state machines only cover regex-like schemas). Outlines popularised FSM-indexed vocabularies for regex; XGrammar splits tokens into context-independent ones (precomputed per automaton position) and context-dependent ones checked against the stack at runtime; llguidance uses a lazy lexer + Earley parser with very fast per-token checks.",
      "Where the time goes: bitmask fill on CPU, host→device copy (≈ 16 KB × batch), and a tiny GPU kernel that applies the mask. The copy and apply are cheap; the CPU fill is what scales with batch × grammar complexity. Engines use thread pools, mask caches and overlap with the forward (topic S7 overlap scheduler).",
      "Jump-forward / fast-forward: when the grammar admits exactly one continuation (keys, punctuation), append those tokens directly. Care is needed with retokenization: the forced string should be tokenized the way the model would have, or quality drops at the boundary.",
      "Interaction with other features: speculative decoding needs a mask per draft position and rollback on rejection; beam/parallel sampling needs one automaton state per branch; prefix caching is unaffected. Constrained decoding can also hurt quality if the schema forces tokens the model finds unlikely — keep schemas natural (field order, descriptive names).",
      "Interview line: 'Structured output is a CPU job on the critical path of every decode step. I size it as batch × per-sequence mask time versus GPU step time, make sure it overlaps, and benchmark at production concurrency, not batch 1.'"
    ]
  };
})();
