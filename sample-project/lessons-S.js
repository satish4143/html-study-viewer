// Visual lessons — pillar S (Scheduling & Engines), topics S1–S5. Schema: see learn-kit.js header and lessons-M.js.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // Shared step-time model for Llama-3-8B on one H100 (BF16):
  // ~5 ms fixed per step (16 GB of weights ÷ 3.35 TB/s ≈ 4.8 ms) + 0.0324 ms per token (2 × 8e9 FLOP at ~50% of 989 TFLOP/s).
  const BASE_MS = 5, PER_TOK_MS = 0.0324;
  const stepMs = tokens => BASE_MS + PER_TOK_MS * tokens;
  const PAL = [C.blue, C.purple, C.green, C.orange, C.teal, C.pink, C.yellow, C.sky, C.lime, C.red];

  // Deterministic RNG (mulberry32) so labs give the same picture every time.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const expo = (r, rate) => -Math.log(1 - r()) / rate;
  const pct = (arr, p) => {
    if (!arr.length) return 0;
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(p * a.length))];
  };
  const mean = arr => arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : 0;

  // Small line plot: o = {W, H, xmax, ymax, xl, yl, lines:[{pts:[[x,y]], c, w}], dots:[{x,y,c,l}], hlines:[{y,c,l}]}
  function plot(box, o) {
    const W = o.W || 640, H = o.H || 240, Lm = 56, B = 34, R = 16, T = 14;
    const sv = V().svg(box, W, H);
    const X = x => Lm + (W - Lm - R) * Math.min(1, Math.max(0, x / o.xmax));
    const Y = y => H - B - (H - B - T) * Math.min(1, Math.max(0, y / o.ymax));
    const ax = V().s(sv, "path", { d: "M" + Lm + "," + T + " V" + (H - B) + " H" + (W - R) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    for (let i = 0; i <= 4; i++) {
      V().text(sv, X(o.xmax * i / 4), H - B + 13, V().f(o.xmax * i / 4), { size: 10, opacity: 0.7 });
      V().text(sv, Lm - 6, Y(o.ymax * i / 4), V().f(o.ymax * i / 4), { size: 10, opacity: 0.7, anchor: "end" });
    }
    if (o.xl) V().text(sv, (Lm + W) / 2, H - 6, o.xl, { size: 11, opacity: 0.85 });
    if (o.yl) V().text(sv, 12, (T + H - B) / 2, o.yl, { size: 11, opacity: 0.85 }).setAttribute("transform", "rotate(-90 12 " + (T + H - B) / 2 + ")");
    (o.hlines || []).forEach(hl => {
      const l = V().s(sv, "line", { x1: Lm, x2: W - R, y1: Y(hl.y), y2: Y(hl.y), "stroke-dasharray": "5 4" });
      l.style.cssText = "stroke:" + (hl.c || C.red) + ";stroke-width:1.5";
      if (hl.l) V().text(sv, W - R - 4, Y(hl.y) - 8, hl.l, { size: 11, color: hl.c || C.red, anchor: "end" });
    });
    (o.lines || []).forEach(ln => {
      if (!ln.pts.length) return;
      const p = V().s(sv, "polyline", { points: ln.pts.map(q => X(q[0]) + "," + Y(q[1])).join(" ") });
      p.style.cssText = "fill:none;stroke:" + (ln.c || C.blue) + ";stroke-width:" + (ln.w || 2.5);
    });
    (o.dots || []).forEach(d => {
      const c = V().s(sv, "circle", { cx: X(d.x), cy: Y(d.y), r: 6 });
      c.style.cssText = "fill:" + (d.c || C.orange) + ";stroke:#fff;stroke-width:1.5";
      if (d.l) V().text(sv, X(d.x) + (d.left ? -8 : 8), Y(d.y) - 12, d.l, { size: 11, color: d.c || C.orange, weight: 600, anchor: d.left ? "end" : "start" });
    });
    return sv;
  }
  const V = () => window.V;

  // ═════════════════════════════════════════════ S1 ═════════════════════════════════════════════
  L.S1 = {
    min: 40,
    goals: [
      "Trace a request from HTTP arrival to freed KV blocks, naming every stage",
      "Draw the WAITING / RUNNING / PREEMPTED / FINISHED state machine and its transitions",
      "Use num_computed_tokens to say how much work a request still needs",
      "Split end-to-end latency into queue + prefill + decode with real numbers"
    ],
    frames: [
      {
        t: "One request, from socket to free memory",
        say: "Press ▶ and follow the highlight. Every serving engine (vLLM, SGLang, TensorRT-LLM) runs this chain for every request.",
        steps: 8,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "HTTP arrive", s: "POST /v1/chat", c: C.gray },
            { l: "Tokenize", s: "text → IDs", c: C.blue },
            { l: "WAITING queue", s: "no KV yet", c: C.yellow },
            { l: "Schedule + prefill", s: "KV blocks given", c: C.purple },
            { l: "Decode steps", s: "1 token / step", c: C.green },
            { l: "Stream", s: "detokenize → SSE", c: C.teal },
            { l: "Finish / abort", s: "stop · max · disconnect", c: C.orange },
            { l: "Free KV", s: "blocks → pool", c: C.red }
          ], s);
          const notes = [
            "The API server receives JSON text. Network + parsing: a few ms.",
            "The tokenizer turns text into IDs (topic F2). Runs on CPU; usually ~1 ms, but huge prompts can cost more.",
            "The request waits until the scheduler has room (KV blocks, token budget, max_num_seqs). This is <b>queue time</b>.",
            "Scheduler admits it, allocates KV blocks (topic M2) and runs prefill over the prompt. Ends with token #1 → <b>TTFT</b>.",
            "Each engine step adds one token per running request. Gap between tokens = <b>TPOT</b>.",
            "Each new token is detokenized incrementally and pushed to the client over SSE / gRPC streaming.",
            "Stops on EOS token, max_tokens, a stop string — or the client disconnects (abort).",
            "Its KV blocks return to the free pool so a waiting request can be admitted. Forgetting this on abort = memory leak."
          ];
          V.callout(box, "<b>Stage " + (s + 1) + "/8.</b> " + notes[s], s === 7 ? "warn" : "key");
        }
      },
      {
        t: "A request is a state machine",
        say: "Four states. The scheduler moves requests between them once per engine step.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 250);
          const on = [["W"], ["W", "R"], ["R", "P", "W"], ["R", "F"]][s];
          const B = { W: [40, 60, "WAITING", "in queue, no KV", C.yellow], R: [280, 60, "RUNNING", "has KV blocks", C.green],
            F: [520, 60, "FINISHED", "KV freed", C.blue], P: [280, 170, "PREEMPTED", "KV taken back", C.red] };
          Object.keys(B).forEach(k => {
            const b = B[k];
            V.rbox(sv, b[0], b[1], 140, 56, b[2], { c: b[4], sub: b[3], on: on.indexOf(k) >= 0, dim: on.indexOf(k) < 0 && s > 0 });
          });
          const hot = (a, b) => on.indexOf(a) >= 0 && on.indexOf(b) >= 0;
          V.arrow(sv, 0, 88, 38, 88, { c: s === 0 ? C.yellow : C.gray, label: "arrive" });
          V.arrow(sv, 182, 88, 278, 88, { c: hot("W", "R") && s === 1 ? C.green : C.gray, label: "scheduled" });
          V.arrow(sv, 422, 88, 518, 88, { c: s === 3 ? C.blue : C.gray, label: "stop / abort" });
          V.arrow(sv, 350, 118, 350, 168, { c: s === 2 ? C.red : C.gray });
          V.text(sv, 395, 143, "KV full", { size: 11, color: s === 2 ? C.red : C.gray });
          V.arrow(sv, 278, 198, 110, 120, { c: s === 2 ? C.red : C.gray, dash: true });
          V.text(sv, 150, 180, "back to queue", { size: 11, color: s === 2 ? C.red : C.gray });
          V.callout(box, [
            "New request → <b>WAITING</b>. It owns no GPU memory yet, so waiting is cheap.",
            "Scheduler finds room → <b>RUNNING</b>. KV blocks are allocated; prefill, then one decode token per step.",
            "KV pool full and a running request needs a new block → the newest one is <b>PREEMPTED</b>: blocks freed, sent back to WAITING, recomputed later (topic M4).",
            "EOS, max_tokens, stop string or client abort → <b>FINISHED</b>. Blocks go back to the pool."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "One counter drives it: num_computed_tokens",
        say: "Engines don't need a 'phase' flag. Work left = all tokens known − tokens already in the KV cache.",
        steps: 4,
        v: (box, s, V) => {
          const st = [
            { cached: 0, comp: 0, out: 0, note: "Prompt of 1,000 tokens arrives. Nothing computed." },
            { cached: 512, comp: 0, out: 0, note: "Prefix-cache hit on 512 tokens (topic M3): those KV blocks already exist." },
            { cached: 512, comp: 488, out: 1, note: "Prefill computes the other 488 and samples token #1. Now 1 token (the new one) is left to compute." },
            { cached: 512, comp: 488, out: 6, note: "Each decode step computes 1 token and samples 1 more. Same rule, no special case." }
          ][s];
          const sv = V.svg(box, 700, 120);
          const sc = 600 / 1020, x0 = 40;
          const seg = (x, w, c, lab, op) => {
            if (w <= 0) return;
            const r = V.s(sv, "rect", { x: x0 + x * sc, y: 30, width: Math.max(2, w * sc), height: 40, rx: 4 });
            r.style.cssText = "fill:" + c + ";fill-opacity:" + (op || 0.7);
            if (lab && w * sc > 60) V.text(sv, x0 + (x + w / 2) * sc, 50, lab, { size: 12, color: "#fff", weight: 600 });
          };
          seg(0, 1000, C.gray, "", 0.25);
          seg(0, st.cached, C.teal, "cached 512");
          seg(st.cached, st.comp, C.purple, "computed " + st.comp);
          seg(1000, st.out, C.green, "");
          V.text(sv, x0 + 500 * sc, 18, "prompt (1,000 tokens)", { size: 11, opacity: 0.8 });
          if (st.out) V.text(sv, x0 + 1003 * sc, 86, "out " + st.out, { size: 11, color: C.green, anchor: "end" });
          const total = 1000 + st.out, done = s < 2 ? st.cached : 1000 + st.out - 1;
          V.text(sv, 350, 104, "num_computed_tokens = " + V.f(done) + "   ·   to compute = " + V.f(total - done), { size: 13, weight: 600 });
          V.kv(box, [["len(prompt + output)", V.f(total)], ["num_computed_tokens", V.f(done)], ["<b>tokens to compute</b>", "<b>" + V.f(total - done) + "</b>"]]);
          V.callout(box, st.note + " Chunked prefill (S3) and speculative decoding (S6) just change this number too.", s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: where the 2.5 seconds go",
        say: "Llama-3-8B on one H100. Prompt 2,000 tokens, answer 200 tokens, 40 ms in the queue, 12 ms per decode step.",
        steps: 3,
        v: (box, s, V) => {
          const pre = 2000 * 2 * 8e9 / (989e12 * 0.5) * 1000;
          const net = 5, q = 40, dec = 12 * 199, ttft = net + q + pre;
          if (s < 2) {
            const T = s === 0 ? 120 : ttft + dec;
            V.gantt(box, ["net + tokenize", "queue", "prefill", "decode"], [
              { lane: 0, x: 0, w: net, l: "5", c: C.gray },
              { lane: 1, x: net, w: q, l: "40 ms", c: C.yellow },
              { lane: 2, x: net + q, w: pre, l: V.f(pre, 0) + " ms", c: C.purple },
              { lane: 3, x: ttft, w: Math.min(dec, T - ttft), l: s ? "199 steps × 12 ms" : "", c: C.green }
            ], { T, unit: "ms", marks: [{ x: ttft, l: "TTFT " + V.f(ttft, 0) + " ms", c: C.orange }] });
          } else {
            V.bars(box, [
              { l: "network + tokenize", v: net, c: C.gray },
              { l: "queue wait", v: q, c: C.yellow },
              { l: "prefill", v: pre, c: C.purple, note: "2·8e9·2000 FLOP @ 50% of 989 TF" },
              { l: "decode", v: dec, c: C.green, note: "TPOT × (200 − 1)" }
            ], { unit: "ms", digits: 0 });
          }
          V.callout(box, [
            "Zoomed in: TTFT = 5 + 40 + " + V.f(pre, 0) + " ≈ <b>" + V.f(ttft, 0) + " ms</b>. Prefill = 2 × 8e9 × 2,000 = 32 TFLOP at ~495 TFLOP/s.",
            "Full view: E2E = TTFT + TPOT × (n_out − 1) = " + V.f(ttft, 0) + " + 12 × 199 ≈ <b>" + V.f(ttft + dec, 0) + " ms</b>.",
            "Decode is ~95% of the time. Long answers are slow because of TPOT, not the prompt."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Finish or abort: give the KV back",
        say: "A finished request is only 'done' for the GPU when its blocks are back in the free pool.",
        steps: 3,
        v: (box, s, V) => {
          const segs = [
            { l: "A (32K tok)", v: 2000, c: C.blue },
            { l: "B (100K tok)", v: s >= 2 ? 0 : 6250, c: C.purple },
            { l: "C (8K tok)", v: s >= 1 ? 0 : 500, c: C.green },
            { l: "others", v: 15000, c: C.gray }
          ];
          V.mem(box, segs, 26702, { unit: "blocks", title: "KV pool: Llama-3-8B, H100, 56 GB free for KV → 26,702 blocks of 16 tokens" });
          V.callout(box, [
            "Three requests hold blocks. Free pool is small, so new requests are WAITING.",
            "C hits its EOS token → FINISHED → 500 blocks return. The scheduler can admit someone on the next step.",
            "B's client disconnects mid-stream. The server must <b>abort</b> it and free 6,250 blocks. Miss this and you leak 13 GB until restart."][s], s === 2 ? "warn" : s === 1 ? "ok" : "key");
        }
      },
      {
        t: "Lab: build the end-to-end latency",
        say: "Llama-3-8B on H100. Move queue wait, prompt, output and TPOT. Watch which bar dominates.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "q", l: "Queue wait (ms)", min: 0, max: 3000, step: 10, v: 40 },
            { id: "p", l: "Prompt tokens", min: 100, max: 32000, step: 100, v: 2000 },
            { id: "o", l: "Output tokens", min: 1, max: 2000, step: 1, v: 200 },
            { id: "tp", l: "TPOT (ms per decode step)", min: 5, max: 60, step: 1, v: 12 },
            { id: "mfu", l: "Prefill efficiency (% of 989 TFLOP/s)", min: 20, max: 80, step: 5, v: 50 }
          ], (x, out) => {
            const net = 5;
            const pre = x.p * 2 * 8e9 / (989e12 * x.mfu / 100) * 1000;
            const ttft = net + x.q + pre, dec = x.tp * (x.o - 1), e2e = ttft + dec;
            V.kv(out, [
              ["Prefill time", V.f(pre, 1) + " ms (" + V.f(x.p * 16e9 / 1e12, 1) + " TFLOP)"],
              ["TTFT = net + queue + prefill", "<b>" + V.f(ttft, 0) + " ms</b>"],
              ["Decode = TPOT × (n_out − 1)", V.f(dec, 0) + " ms"],
              ["E2E", "<b>" + V.f(e2e, 0) + " ms</b>"]
            ]);
            V.gantt(out, ["request"], [
              { lane: 0, x: 0, w: net, c: C.gray },
              { lane: 0, x: net, w: x.q, l: "queue", c: C.yellow },
              { lane: 0, x: net + x.q, w: pre, l: "prefill", c: C.purple },
              { lane: 0, x: ttft, w: dec, l: "decode", c: C.green }
            ], { T: Math.max(e2e, 1), unit: "ms", marks: [{ x: ttft, l: "TTFT", c: C.orange }] });
            const parts = [["queue", x.q], ["prefill", pre], ["decode", dec]];
            const big = parts.reduce((a, b) => b[1] > a[1] ? b : a);
            V.bars(out, [
              { l: "queue", v: x.q, c: C.yellow }, { l: "prefill", v: pre, c: C.purple }, { l: "decode", v: dec, c: C.green }
            ], { unit: "ms", digits: 0 });
            V.callout(out, "Biggest piece: <b>" + big[0] + "</b> (" + V.f(100 * big[1] / e2e, 0) + "% of E2E). " +
              (big[0] === "queue" ? "Fix with more capacity or admission control (S4)." : big[0] === "prefill" ? "Fix with prefix caching (M5) or chunking/disaggregation (S3)." : "Fix TPOT: quantize weights, speculative decoding (S6), smaller batch."));
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Each state and each latency piece has a metric. If you can't see it, you can't tune it.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "State gauges", c: C.yellow, items: ["<b>num_waiting</b> — rising = overload", "<b>num_running</b> — batch size", "<b>num_preempted</b> — KV too tight (M4)", "KV usage % — near 100% = trouble"] },
            { h: "Latency split", c: C.purple, items: ["queue time (arrive → scheduled)", "TTFT (arrive → token 1)", "TPOT / ITL (gap between tokens)", "E2E = TTFT + TPOT × (n − 1)"] },
            { h: "Classic bugs", c: C.red, items: ["Separate prefill/decode code paths that break with chunking or prefix hits", "Abort not freeing KV → slow leak", "Measuring TTFT after tokenize, hiding CPU time"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Prompt of 1,000 tokens, prefix-cache hit on 512. How many tokens does prefill still compute?", num: 488, tol: 0.001, unit: "tokens",
        why: "tokens to compute = len(prompt + output) − num_computed_tokens = 1,000 − 512 = 488." },
      { q: "TTFT is 200 ms, TPOT is 20 ms, the answer has 101 tokens. End-to-end latency in ms?", num: 2200, tol: 0.01, unit: "ms",
        why: "E2E = TTFT + TPOT × (n_out − 1) = 200 + 20 × 100 = 2,200 ms." },
      { q: "Why do modern engines track num_computed_tokens instead of an explicit prefill/decode phase?", opts: [
        "It uses less CPU memory", "Chunked prefill, prefix hits and speculation all just change how many tokens to compute, so one rule covers all",
        "GPUs cannot run prefill and decode in the same kernel", "It makes sampling deterministic"], a: 1,
        why: "One counter means one scheduler rule. A phase flag needs special cases for half-done prefills, cached prefixes and multi-token speculative steps." },
      { q: "A RUNNING request is preempted under vLLM's default recompute policy. What happens?", opts: [
        "It is cancelled and the client gets an error", "It keeps its KV but skips steps", "Its KV blocks are freed and it goes back to WAITING; its tokens are recomputed later",
        "It is moved to another GPU"], a: 2,
        why: "Preemption returns blocks to the pool and re-queues the request. When rescheduled, prompt + generated tokens are recomputed (or swapped back in, M4)." }
    ],
    build: {
      task: "Write a tiny request state machine plus a scheduler loop that admits, preempts and finishes requests against a KV block pool.",
      steps: [
        "Class Request with prompt_len, max_out, state, num_computed, out_len.",
        "Each step: admit WAITING requests while free blocks allow; prefill computes the whole remainder, decode computes 1.",
        "If a running request needs a new block and none is free, preempt the newest RUNNING one (free its blocks, state WAITING, num_computed = 0).",
        "Finish at max_out, free its blocks, and log every state transition."
      ],
      code: `import math
BLOCK, POOL = 16, 40
class Req:
    def __init__(s, rid, prompt, max_out):
        s.id, s.prompt, s.max_out = rid, prompt, max_out
        s.state, s.done, s.out, s.blocks = "WAITING", 0, 0, 0
    def need(s):  # blocks for all tokens known so far + 1 new one
        return math.ceil((s.prompt + s.out + 1) / BLOCK)

def move(r, st, log):
    log.append((r.id, r.state, st)); r.state = st

reqs = [Req(i, p, o) for i, (p, o) in enumerate([(200, 60), (150, 120), (300, 40), (100, 80)])]
free, log, step = POOL, [], 0
while any(r.state != "FINISHED" for r in reqs):
    step += 1
    for r in [r for r in reqs if r.state == "WAITING"]:
        if r.need() <= free:
            free -= r.need(); r.blocks = r.need(); move(r, "RUNNING", log)
    for r in [r for r in reqs if r.state == "RUNNING"]:
        while r.state == "RUNNING" and r.need() > r.blocks:
            if free: free -= 1; r.blocks += 1; continue
            victim = max((x for x in reqs if x.state == "RUNNING"), key=lambda x: x.id)
            free += victim.blocks; victim.blocks = victim.done = 0
            move(victim, "PREEMPTED", log); move(victim, "WAITING", log)
        if r.state != "RUNNING": continue
        r.done = r.prompt + r.out            # tokens to compute = len - num_computed
        r.out += 1
        if r.out >= r.max_out:
            free += r.blocks; r.blocks = 0; move(r, "FINISHED", log)
print("steps", step, "free blocks", free)
for e in log: print(e)
assert free == POOL and all(r.out == r.max_out for r in reqs)`,
      check: "It ends with free blocks == 40 (nothing leaked), every request reaches FINISHED, and the log shows at least one RUNNING → PREEMPTED → WAITING cycle."
    },
    misc: [
      "<b>Where time hides.</b> TTFT as the user sees it includes network, TLS, JSON parsing, chat-template rendering and tokenization on the CPU. For 100K-token prompts, tokenization alone can take tens of ms; engines run it in a separate process (vLLM's API server) so it doesn't stall the GPU loop.",
      "<b>Preemption modes.</b> vLLM V1 uses recompute: free the blocks and later rerun prefill over prompt + generated tokens (prefix caching often makes this cheap). The older swap mode copied blocks to CPU memory over PCIe instead (topic M4). Either way the request stays alive and the client just sees a pause.",
      "<b>Abort paths.</b> A client disconnect must propagate from the HTTP layer to the engine core within one step. Tests should cover: abort while WAITING (no KV to free), while RUNNING (free blocks), and while PREEMPTED (nothing allocated, but remove from the queue).",
      "<b>Interview nuance.</b> 'Prefill vs decode' is a property of a step's tokens, not of the request. A step can mix 1 decode token from 200 requests with a 1,500-token chunk of another prompt (S3). Speculative decoding (S6) makes a 'decode' step compute k+1 tokens for one request."
    ]
  };

  // ═════════════════════════════════════════════ S2 ═════════════════════════════════════════════
  const DEMO_LENS = [12, 3, 5, 8, 4, 9, 2, 6];
  const NAMES = "ABCDEFGH";
  function staticGrid(lens, B) {
    const cols = [];
    for (let b = 0; b < lens.length; b += B) {
      const batch = lens.slice(b, b + B), T = Math.max(...batch);
      for (let k = 0; k < T; k++) cols.push(batch.map((l, j) => k < l ? { id: b + j, k } : { id: b + j, pad: true }));
    }
    return cols;
  }
  function contGrid(lens, B) {
    const slots = new Array(B).fill(null), cols = [];
    let next = 0;
    while (next < lens.length || slots.some(x => x)) {
      for (let j = 0; j < B; j++) if (!slots[j] && next < lens.length) { slots[j] = { id: next, k: 0 }; next++; }
      cols.push(slots.map(x => x ? { id: x.id, k: x.k } : null));
      for (let j = 0; j < B; j++) if (slots[j]) { slots[j].k++; if (slots[j].k >= lens[slots[j].id]) slots[j] = null; }
    }
    return cols;
  }
  function drawSlots(V, hold, cols, n, total, caption) {
    V.grid(hold, 4, total, (r, c) => {
      if (c >= cols.length || c > n) return null;
      const x = cols[c][r];
      if (!x) return { c: "transparent" };
      if (x.pad) return { c: "rgba(235,87,87,.25)", t: "·", title: NAMES[x.id] + " finished, slot idle" };
      return { c: PAL[x.id], t: x.k === 0 ? NAMES[x.id] : "" };
    }, { rowLabels: ["slot 1", "slot 2", "slot 3", "slot 4"], colLabels: Array.from({ length: total }, (_, i) => i % 5 === 0 ? i : ""), cell: 22, caption });
  }

  L.S2 = {
    min: 40,
    goals: [
      "Explain why static batching wastes slots when output lengths differ",
      "Describe iteration-level (continuous) batching: join and leave every step",
      "Compute slot utilization and throughput gain for a given length mix",
      "Name the new problem continuous batching creates (prefill stalls)"
    ],
    frames: [
      {
        t: "Static batching: everyone waits for the longest",
        say: "4 slots, 8 requests (A–H). The batch only ends when its longest request ends. Red dots = slot held but idle.",
        v: (box, s, V) => {
          const cols = staticGrid(DEMO_LENS, 4), total = cols.length;
          const hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            drawSlots(V, hold, cols, n, total, "rows = batch slots · columns = engine steps · letter marks a request's first token");
            const shown = cols.slice(0, n + 1);
            const pad = shown.reduce((a, c) => a + c.filter(x => x && x.pad).length, 0);
            V.callout(hold, "Step " + Math.min(n + 1, total) + "/" + total + ". Idle slot-steps so far: <b>" + pad + "</b>. E–H can't start until A (12 tokens) is done.", pad ? "warn" : "key");
          };
          draw(0);
          V.tick(box, 450, n => draw(n % (total + 4)));
        }
      },
      {
        t: "Continuous batching: join and leave every step",
        say: "Same 8 requests. When a request finishes, the next one takes its slot on the very next step (Orca, 2022).",
        v: (box, s, V) => {
          const cols = contGrid(DEMO_LENS, 4), total = staticGrid(DEMO_LENS, 4).length;
          const hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            drawSlots(V, hold, cols, n, total, "same grid width as static, so you can compare the finish line");
            V.callout(hold, n + 1 >= cols.length ? "All 8 done in <b>" + cols.length + "</b> steps (static needed " + total + ")." :
              "Step " + (n + 1) + ". Batch is re-formed every step: finished requests leave, waiting ones join.", n + 1 >= cols.length ? "ok" : "key");
          };
          draw(0);
          V.tick(box, 450, n => draw(n % (total + 4)));
        }
      },
      {
        t: "What changes inside one engine step",
        say: "The scheduler builds a temporary plan from persistent request state. Follow two decodes with a 4-token budget, 4 tokens per page, and only one free page.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Read state", s: "positions + page tables", c: C.blue },
            { l: "Check growth", s: "budget AND free pages", c: C.yellow },
            { l: "Build plan", s: "A: decode 1 · B: decode 1", c: C.blue },
            { l: "Execute", s: "write fresh K/V", c: C.purple },
            { l: "Retire B", s: "release page 2", c: C.green }
          ], s);
          V.kv(box, [
            ["A: decode", s === 0 ? "4 cached · page [7] is full" : s < 3 ? "4 cached · page 11 reserved for the next token" : "5 cached · pages [7, 11]"],
            ["B: decode", s < 3 ? "3 cached · page [2] has room for one token" : s === 3 ? "4 cached · page [2] · sampled EOS" : "Done · page 2 released"],
            ["C: waiting", "6 prompt tokens unprocessed · no pages yet"],
            ["Free pages", s === 0 ? "[11]" : s < 4 ? "none" : "[2] · available to the next plan"]
          ]);
          V.callout(box, [
            "A and B each have a next decode input, but their page tables persist whether or not they run in this iteration.",
            "A crosses a page boundary and needs page 11. B can use its tail slot, so both fit.",
            "A and B use 2 of 4 work tokens. C cannot start, even with 2 budget tokens left, because its first chunk needs a page.",
            "One batched forward pass writes each input's K/V to its own cache, then sampling selects the next IDs. B samples EOS; it will not be fed back.",
            "Once the GPU no longer needs B's state, return page 2. C can be considered in the next iteration, subject to both budgets."][s]);
        }
      },
      {
        t: "Worked example: 7 short + 1 long",
        say: "8 slots. Seven requests want 20 tokens, one wants 2,000. TPOT 15 ms.",
        steps: 2,
        v: (box, s, V) => {
          const lanes = ["long", "s1", "s2", "s3", "s4", "s5", "s6", "s7"];
          const items = [{ lane: 0, x: 0, w: 2000, l: "2,000-token answer", c: C.orange }];
          for (let i = 1; i < 8; i++) {
            if (s === 0) {
              items.push({ lane: i, x: 0, w: 20, c: C.green });
              items.push({ lane: i, x: 20, w: 1980, l: "slot held idle (padding)", c: C.red, o: 0.2 });
            } else for (let k = 0; k < 100; k++) items.push({ lane: i, x: k * 20, w: 19, c: PAL[(k + i) % PAL.length], o: 0.7 });
          }
          V.gantt(box, lanes, items, { T: 2000, unit: "steps" });
          const useful = s === 0 ? 7 * 20 + 2000 : 7 * 2000 + 2000;
          V.bars(box, [{ l: "slot utilization", v: 100 * useful / 16000, c: s ? C.green : C.red }], { unit: "%", max: 100, digits: 1 });
          V.callout(box, s === 0
            ? "Static: useful 7×20 + 2,000 = 2,140 of 8×2,000 = 16,000 slot-steps → <b>13.4%</b>. Each short answer is held for 2,000 × 15 ms = <b>30 s</b>."
            : "Continuous: 7 slots serve 100 short requests each (700 total) in the same 2,000 steps → <b>100%</b>. Each short answer returns in 20 × 15 ms = <b>0.3 s</b>.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: output-length spread vs wasted slots",
        say: "256 requests, lengths uniform around the mean. Same step time assumed for both. More spread → static wastes more.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "B", l: "Batch slots", min: 4, max: 64, step: 4, v: 16 },
            { id: "m", l: "Mean output tokens", min: 20, max: 1000, step: 10, v: 200 },
            { id: "sp", l: "Length spread (± % of mean)", min: 0, max: 100, step: 5, v: 80 }
          ], (x, out) => {
            const r = rng(7), N = 256, lens = [];
            for (let i = 0; i < N; i++) lens.push(Math.max(1, Math.round(x.m * (1 + x.sp / 100 * (2 * r() - 1)))));
            const sum = lens.reduce((a, b) => a + b, 0);
            let stT = 0, stDone = 0;
            for (let b = 0; b < N; b += x.B) { const mx = Math.max(...lens.slice(b, b + x.B)); stT += mx; stDone += stT * Math.min(x.B, N - b); }
            const free = new Array(x.B).fill(0);
            let ctDone = 0;
            lens.forEach(l => { let j = 0; for (let k = 1; k < x.B; k++) if (free[k] < free[j]) j = k; free[j] += l; ctDone += free[j]; });
            const ctT = Math.max(...free);
            const uS = 100 * sum / (x.B * stT), uC = 100 * sum / (x.B * ctT);
            V.kv(out, [
              ["Useful tokens", V.f(sum)],
              ["Static: steps / wasted slot-steps", V.f(stT) + " / " + V.f(x.B * stT - sum)],
              ["Continuous: steps / wasted slot-steps", V.f(ctT) + " / " + V.f(x.B * ctT - sum) + " (only the tail)"],
              ["Throughput gain", "<b>" + V.f(stT / ctT, 2) + "×</b>"]
            ]);
            V.bars(out, [
              { l: "static utilization", v: uS, c: C.red }, { l: "continuous utilization", v: uC, c: C.green }
            ], { unit: "%", max: 100, digits: 0 });
            V.bars(out, [
              { l: "static: mean finish step", v: stDone / N, c: C.red }, { l: "continuous: mean finish step", v: ctDone / N, c: C.green }
            ], { unit: "steps", digits: 0 });
            V.callout(out, x.sp === 0 ? "Zero spread: every request is equally long, so static batching wastes nothing. Real chat traffic is very spread out."
              : "Static throughput is set by each batch's <b>longest</b> request. Continuous only wastes the final tail.", x.sp === 0 ? "key" : "ok");
          });
        }
      },
      {
        t: "The new problem: a prefill joins the batch",
        say: "64 decodes run at ~7 ms per step. An 8,000-token prompt joins. That one step takes ~266 ms — every user's stream freezes.",
        steps: 2,
        v: (box, s, V) => {
          const d = stepMs(64), p = stepMs(8064), items = [];
          let t = 0;
          for (let i = 0; i < 4; i++) { items.push({ lane: 0, x: t, w: d * 0.92, c: C.green }); t += d; }
          if (s >= 1) { items.push({ lane: 0, x: t, w: p, l: "8K prefill + 64 decodes: " + V.f(p, 0) + " ms", c: C.red }); t += p; }
          for (let i = 0; i < 4; i++) { items.push({ lane: 0, x: t, w: d * 0.92, c: C.green }); t += d; }
          V.gantt(box, ["GPU steps"], items, { T: 4 * d + p + 4 * d, unit: "ms" });
          V.bars(box, [{ l: "normal decode step", v: d, c: C.green }, { l: "step with the prefill", v: s ? p : d, c: s ? C.red : C.green }], { unit: "ms", digits: 1 });
          V.callout(box, s === 0 ? "Steady state: each step = 5 ms weight read + 64 × 0.032 ms ≈ " + V.f(d, 1) + " ms. Smooth streaming."
            : "TPOT spike of ~" + V.f(p / d, 0) + "×. Fix: split the prompt into chunks under a per-step token budget (topic S3).", s ? "warn" : "key");
        }
      }
    ],
    quiz: [
      { q: "Static batch of 4 with output lengths 10, 20, 30 and 100 tokens. What % of slot-steps do useful work?", num: 40, tol: 0.01, unit: "%",
        why: "The batch runs 100 steps × 4 slots = 400 slot-steps. Useful = 10 + 20 + 30 + 100 = 160. 160 / 400 = 40%." },
      { q: "Under static batching, a 20-token answer shares a batch with a 2,000-token answer. How many times longer does the short request wait for its result than under continuous batching?", num: 100, tol: 0.01, unit: "×",
        why: "Static returns results when the batch ends (2,000 steps); continuous returns it after its own 20 steps. 2,000 / 20 = 100×." },
      { q: "What makes per-step join/leave possible without padding every sequence to the same length?", opts: [
        "Larger GPUs", "Attention kernels that read each sequence's own KV blocks from a flat, ragged batch (PagedAttention)", "Greedy sampling", "FP8 weights"], a: 1,
        why: "Each sequence carries its own block table and length; the kernel handles a ragged batch, so sequences can be added or removed any step." },
      { q: "Which new problem does continuous batching introduce?", opts: [
        "KV cache becomes larger per token", "A big prefill inserted into a step stalls all running decodes (TPOT spike)", "Tokenizer becomes slower", "Weights must be reloaded each step"], a: 1,
        why: "A step's time scales with its token count. Chunked prefill with a token budget (S3) bounds the spike." }
    ],
    build: {
      task: "Toy engine: compare static vs continuous batching on random output lengths.",
      steps: [
        "Draw N output lengths from a wide distribution (e.g., lognormal) with numpy.",
        "Static: split into batches of B; each batch costs max(len) steps.",
        "Continuous: B slots; each step every busy slot makes 1 token; a free slot takes the next request immediately.",
        "Print steps, utilization and the speed-up."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
N, B = 512, 32
lens = np.clip(rng.lognormal(mean=5, sigma=1, size=N).astype(int), 1, 4000)

def static(lens, B):
    return sum(int(lens[i:i + B].max()) for i in range(0, len(lens), B))

def continuous(lens, B):
    queue, slots, steps = list(lens), [0] * B, 0
    while queue or any(slots):
        for j in range(B):                      # join: fill free slots
            if slots[j] == 0 and queue:
                slots[j] = int(queue.pop(0))
        slots = [max(0, x - 1) for x in slots]  # one decode step
        steps += 1                              # leave: slots hitting 0 are free
    return steps

st, ct = static(lens, B), continuous(lens, B)
for name, T in (("static", st), ("continuous", ct)):
    print(f"{name:10}: {T:6d} steps, utilization {lens.sum() / (B * T):.0%}")
print(f"speed-up {st / ct:.2f}x")`,
      check: "Continuous needs fewer steps and has higher utilization; set sigma=0 (equal lengths) and the speed-up drops to ~1.0×."
    },
    misc: [
      "<b>Is step time really constant?</b> In decode, a step is mostly a weight read (memory-bound, topic H1), so adding sequences barely changes step time until batch ≈ ridge AI (~295 on H100). That's why filling idle slots is nearly free throughput. At large batch, attention's KV reads grow and step time rises.",
      "<b>Static batching is not dead.</b> Offline jobs with similar lengths, or embedding/classifier models with one forward pass per request, batch statically just fine. The win from continuous batching comes from <i>variance</i> in output length.",
      "<b>Orca vs vLLM.</b> Orca (OSDI '22) introduced iteration-level scheduling and selective batching (batch the linear layers across sequences, run attention per sequence). vLLM added PagedAttention so KV memory can be allocated per block as sequences grow, making join/leave cheap (topic M2).",
      "<b>Interview nuance.</b> 'Continuous batching gives N× throughput' depends on the length distribution and on memory: more concurrent sequences need more KV. The real limiter after you adopt it is usually KV capacity (M1) and the prefill-stall problem (S3)."
    ]
  };

  // ═════════════════════════════════════════════ S3 ═════════════════════════════════════════════
  // Prefill a P-token prompt under a per-step budget while D decodes run. Returns null if decodes fill the budget.
  function chunkPlan(budget, P, D) {
    const chunk = budget - D;
    if (chunk <= 0) return null;
    const steps = Math.ceil(P / chunk), last = P - (steps - 1) * chunk;
    const ttft = (steps - 1) * stepMs(budget) + stepMs(D + last);
    return { chunk, steps, last, ttft, worst: stepMs(D + Math.min(P, chunk)), base: stepMs(D) };
  }
  function stepBar(V, sv, y, parts, budget, label) {
    const x0 = 120, W = 540, sc = W / budget;
    V.text(sv, x0 - 8, y + 16, label, { anchor: "end", size: 12, weight: 600 });
    const bg = V.s(sv, "rect", { x: x0, y, width: W, height: 32, rx: 5 });
    bg.style.cssText = "fill:none;stroke:currentColor;stroke-opacity:.4;stroke-dasharray:4 3";
    let x = 0;
    parts.forEach(p => {
      if (p.v <= 0) return;
      const r = V.s(sv, "rect", { x: x0 + x * sc, y: y + 2, width: Math.max(2, p.v * sc - 2), height: 28, rx: 4 });
      r.style.cssText = "fill:" + p.c + ";fill-opacity:.75";
      if (p.v * sc > 70) V.text(sv, x0 + (x + p.v / 2) * sc, y + 16, p.l, { size: 11, color: "#fff", weight: 600 });
      x += p.v;
    });
    if (budget - x > 0) V.text(sv, x0 + (x + (budget - x) / 2) * sc, y + 16, (budget - x) + " unused", { size: 10, opacity: 0.6 });
  }

  L.S3 = {
    min: 45,
    goals: [
      "Pack an engine step under a token budget: decodes first, then prefill chunks",
      "Compute how many steps a long prompt needs to finish prefill",
      "Predict how the budget trades TPOT stability against TTFT",
      "Spot the failure modes of too-small and too-large budgets"
    ],
    frames: [
      {
        t: "Every step has a token budget",
        say: "max_num_batched_tokens caps how many tokens one forward pass may process. Think of each step as a box of fixed size.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 90);
          const parts = [];
          if (s >= 1) parts.push({ v: 100, l: "100 decodes", c: C.green });
          if (s >= 2) parts.push({ v: 1948, l: "prefill chunk: 1,948 tokens", c: C.purple });
          stepBar(V, sv, 20, parts, 2048, "budget 2,048");
          V.text(sv, 390, 72, "Σ decode tokens + Σ prefill chunk tokens ≤ max_num_batched_tokens", { size: 12, weight: 600 });
          V.callout(box, [
            "An empty step: 2,048 token slots. A second cap, <b>max_num_seqs</b>, limits how many sequences can be in it.",
            "<b>Decodes go in first.</b> Each running request needs exactly 1 token per step to keep streaming.",
            "Then fill the rest with prefill work. A 10K-token prompt doesn't fit, so it is <b>chunked</b>: 1,948 tokens now, more next step."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Packing steps, one at a time",
        say: "Budget 2,048. 100 running decodes. Prompt A (3,000 tokens) and prompt B (500) are waiting.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 170);
          const rows = [
            [{ v: 100, l: "100 dec", c: C.green }, { v: 1948, l: "A chunk 1: 1,948", c: C.purple }],
            [{ v: 100, l: "100 dec", c: C.green }, { v: 1052, l: "A rest: 1,052", c: C.purple }, { v: 500, l: "B: 500", c: C.orange }],
            [{ v: 102, l: "102 dec", c: C.green }]
          ];
          for (let i = 0; i < 3; i++) stepBar(V, sv, 12 + i * 52, i < s ? rows[i] : [], 2048, "step " + (i + 1));
          V.callout(box, [
            "Three empty steps. The scheduler fills each from left to right.",
            "Step 1: 100 decodes, then as much of A as fits → A has 1,052 left. A is RUNNING but produces no token yet.",
            "Step 2: decodes, then A's remainder (A samples its first token), then all of B (B samples too). 396 slots unused — nothing else waits.",
            "Step 3: A and B are now decoders: 102 tokens. The step is short again. Order rule: <b>decodes → unfinished chunks → new prompts</b>."][s], s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Why chunk? The TPOT spike disappears",
        say: "100 decoders, a 10,000-token prompt arrives. Top: whole prompt in one step. Bottom: chunks under a 2,048 budget.",
        steps: 2,
        v: (box, s, V) => {
          const d = stepMs(100), big = stepMs(10100), pl = chunkPlan(2048, 10000, 100);
          const a = [], b = [];
          let t = 0;
          for (let i = 0; i < 2; i++) { a.push({ lane: 0, x: t, w: d * 0.9, c: C.green }); t += d; }
          a.push({ lane: 0, x: t, w: big, l: "10K prefill: " + V.f(big, 0) + " ms stall", c: C.red }); t += big;
          for (let i = 0; i < 6; i++) { a.push({ lane: 0, x: t, w: d * 0.9, c: C.green }); t += d; }
          const T = Math.max(t, 2 * d + pl.ttft + 6 * d);
          t = 0;
          for (let i = 0; i < 2; i++) { b.push({ lane: 1, x: t, w: d * 0.9, c: C.green }); t += d; }
          for (let i = 0; i < pl.steps; i++) {
            const w = i < pl.steps - 1 ? stepMs(2048) : stepMs(100 + pl.last);
            b.push({ lane: 1, x: t, w: w * 0.95, l: V.f(w, 0), c: C.purple }); t += w;
          }
          for (let i = 0; i < 6 && t + d <= T + 1e-9; i++) { b.push({ lane: 1, x: t, w: d * 0.9, c: C.green }); t += d; }
          V.gantt(box, ["no chunking", "budget 2,048"], s ? a.concat(b) : a, { T, unit: "ms" });
          V.kv(box, [["", "<b>worst gap between tokens</b> · <b>TTFT of new prompt</b>"],
            ["no chunking", V.f(big, 0) + " ms · " + V.f(big, 0) + " ms"],
            ["budget 2,048", s ? V.f(pl.worst, 0) + " ms · " + V.f(pl.ttft, 0) + " ms" : "?"]]);
          if (s) V.callout(box, "Decoders now see " + V.f(pl.worst, 0) + " ms gaps instead of " + V.f(big, 0) + " ms. The new prompt pays ~" + V.f(pl.ttft - big, 0) + " ms extra TTFT (more steps, more fixed overhead).", "ok");
        }
      },
      {
        t: "Worked example: 10K prompt, budget 2,048",
        say: "Budget 2,048 with 100 decodes leaves 1,948 tokens per step for prefill. ceil(10,000 / 1,948) = 6 steps.",
        v: (box, s, V) => {
          const pl = chunkPlan(2048, 10000, 100);
          V.grid(box, 2, pl.steps, (r, c) => r === 0 ? { c: C.green, t: "100" }
            : { c: C.purple, t: V.f(c < pl.steps - 1 ? pl.chunk : pl.last, 0) },
          { rowLabels: ["decodes", "prefill chunk"], colLabels: Array.from({ length: pl.steps }, (_, i) => "step " + (i + 1)), cell: 34, caption: "each column = one forward pass of ≤ 2,048 tokens" });
          V.kv(box, [
            ["Prefill tokens per step", "2,048 − 100 = <b>1,948</b>"],
            ["Steps to finish prefill", "⌈10,000 / 1,948⌉ = <b>" + pl.steps + "</b> (last chunk " + pl.last + ")"],
            ["Full step time", "5 + 0.0324 × 2,048 ≈ <b>" + V.f(stepMs(2048), 1) + " ms</b> (Llama-3-8B, H100)"],
            ["Prefill part of TTFT", "5 × " + V.f(stepMs(2048), 1) + " + " + V.f(stepMs(100 + pl.last), 1) + " ≈ <b>" + V.f(pl.ttft, 0) + " ms</b>"],
            ["Decoders' TPOT during it", V.f(stepMs(2048), 1) + " ms (vs " + V.f(stepMs(100), 1) + " ms when idle)"]
          ]);
        }
      },
      {
        t: "The dial: budget size",
        say: "Same case (100 decodes, 10K prompt). Smaller budget → smaller TPOT spike but slower TTFT. Bigger → the reverse.",
        steps: 2,
        v: (box, s, V) => {
          const Bs = [512, 1024, 2048, 4096, 8192, 16384];
          const plans = Bs.map(b => chunkPlan(b, 10000, 100));
          if (s === 0) V.bars(box, Bs.map((b, i) => ({ l: "budget " + V.f(b), v: plans[i].worst, c: C.green, note: plans[i].steps + " steps" })), { unit: "ms worst TPOT", digits: 0 });
          else V.bars(box, Bs.map((b, i) => ({ l: "budget " + V.f(b), v: plans[i].ttft, c: C.purple })), { unit: "ms prefill TTFT", digits: 0 });
          V.callout(box, s === 0
            ? "<b>Worst TPOT</b> for the 100 running streams: grows almost linearly with the budget."
            : "<b>TTFT</b> for the 10K prompt: tiny budgets pay 5 ms fixed overhead on many steps. Common defaults: 2,048 (latency) to 8,192+ (throughput).", s ? "warn" : "key");
        }
      },
      {
        t: "Lab: budget, prompt and decoders",
        say: "Llama-3-8B on H100 step model (5 ms + 0.0324 ms/token). Find a budget that keeps TPOT under 50 ms without wrecking TTFT.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "b", l: "Token budget (max_num_batched_tokens)", min: 256, max: 16384, step: 256, v: 2048 },
            { id: "p", l: "Prompt length (tokens)", min: 500, max: 64000, step: 500, v: 10000 },
            { id: "d", l: "Running decoders", min: 0, max: 512, step: 4, v: 100 }
          ], (x, out) => {
            const pl = chunkPlan(x.b, x.p, x.d);
            if (!pl) {
              V.bars(out, [{ l: "decode tokens", v: x.d, c: C.green }, { l: "budget", v: x.b, c: C.gray }], { unit: "tokens" });
              V.callout(out, "Decodes alone fill the budget → prefill gets <b>0</b> tokens per step and the new prompt never starts. Raise the budget or cap decoders with max_num_seqs.", "warn");
              return;
            }
            V.kv(out, [
              ["Prefill tokens per step", V.f(pl.chunk)],
              ["Steps to finish prefill", "<b>" + V.f(pl.steps) + "</b>"],
              ["Prefill part of TTFT", "<b>" + V.f(pl.ttft, 0) + " ms</b>"],
              ["TPOT: idle → during prefill", V.f(pl.base, 1) + " → <b>" + V.f(pl.worst, 1) + " ms</b> (" + V.f(pl.worst / pl.base, 1) + "×)"]
            ]);
            const items = [], show = Math.min(pl.steps, 30);
            let t = 0;
            for (let i = 0; i < show; i++) {
              const w = i < pl.steps - 1 ? stepMs(x.b) : stepMs(x.d + pl.last);
              items.push({ lane: 0, x: t, w: w * 0.95, c: C.purple });
              items.push({ lane: 1, x: t, w: stepMs(x.d) - BASE_MS + 0.5, c: C.green });
              t += w;
            }
            V.gantt(out, ["step", "decode share"], items, { T: Math.max(t, 1), unit: "ms" });
            if (pl.steps > show) V.html(out, "<small>showing first " + show + " of " + V.f(pl.steps) + " steps</small>");
            V.bars(out, [
              { l: "TPOT idle", v: pl.base, c: C.green }, { l: "TPOT during prefill", v: pl.worst, c: pl.worst > 50 ? C.red : C.orange },
              { l: "prefill TTFT", v: pl.ttft, c: C.purple }
            ], { unit: "ms", digits: 0 });
            V.callout(out, pl.worst > 50 ? "TPOT during prefill exceeds a 50 ms SLO — lower the budget." :
              pl.steps > 40 ? "TPOT is safe, but " + pl.steps + " steps of fixed overhead inflate TTFT — consider a larger budget." : "Balanced: TPOT under 50 ms and prefill finishes in " + pl.steps + " step(s).", pl.worst > 50 ? "warn" : "ok");
          });
        }
      },
      {
        t: "What engineers watch",
        say: "The scheduler's order and the budget are the two knobs. These are the traps.",
        v: (box, s, V) => {
          V.flow(box, [
            { l: "1. Running decodes", s: "1 token each", c: C.green },
            { l: "2. Partial prefills", s: "continue chunks", c: C.purple },
            { l: "3. New prompts", s: "if budget + KV left", c: C.orange }
          ], null);
          V.cmp(box, [
            { h: "Budget too small", c: C.yellow, items: ["many steps per prompt → TTFT grows", "5 ms fixed cost per step dominates", "GPU under-utilized in prefill"] },
            { h: "Budget too large", c: C.red, items: ["one step can hold a huge chunk", "TPOT p99 spikes for every stream", "activation memory grows with budget"] },
            { h: "Watch", c: C.teal, items: ["TPOT p99 vs TTFT p99 together", "tokens per step histogram", "KV usage: chunks still allocate KV for the whole prompt"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Budget 8,192, 192 running decodes, a 32,000-token prompt arrives. How many steps until its prefill finishes?", num: 4, tol: 0.001, unit: "steps",
        why: "Chunk = 8,192 − 192 = 8,000 tokens per step. 32,000 / 8,000 = 4 steps." },
      { q: "Budget 2,048 with 100 decodes. How many prefill tokens fit per step?", num: 1948, tol: 0.001, unit: "tokens",
        why: "Σ decode + Σ prefill ≤ budget → 2,048 − 100 = 1,948." },
      { q: "Your TPOT p99 is spiking whenever long prompts arrive. Which way do you move the budget and what do you pay?", opts: [
        "Raise it; you pay more KV memory", "Lower it; long prompts take more steps so TTFT rises", "Lower it; you pay lower throughput for decodes only", "Raise it; you pay higher TPOT"], a: 1,
        why: "A smaller budget bounds each step's duration, so decodes stay smooth. Prompts need more steps, each with fixed overhead → higher TTFT." },
      { q: "In what order does a decode-first scheduler fill a step?", opts: [
        "New prompts → partial prefills → decodes", "Decodes → partial prefills → new prompts", "Longest prompt first", "Random"], a: 1,
        why: "Running decodes get their 1 token each first (protect TPOT), then unfinished chunks, then new prompts if budget and KV remain." }
    ],
    build: {
      task: "Write a token-budget scheduler and sweep the budget to see the TTFT / TPOT trade-off.",
      steps: [
        "Step-time model: t = 5 ms + 0.0324 ms × tokens_in_step (Llama-3-8B on H100).",
        "schedule(budget, decoders, prompts): decodes first, then chunks of waiting prompts in FIFO order.",
        "Run until all prompts are prefilled; record TTFT per prompt and the max step time (worst TPOT).",
        "Sweep budget in [512, 1024, 2048, 4096, 8192]."
      ],
      code: `import math
def step_ms(tokens): return 5 + 0.0324 * tokens

def run(budget, decoders, prompts):
    left = list(prompts); t = 0.0; ttft = [None] * len(prompts); worst = 0.0
    running = decoders
    while any(x > 0 for x in left):
        room = budget - running
        if room <= 0:
            raise ValueError("decodes fill the budget; prefill starves")
        used = running
        for i, x in enumerate(left):
            if x <= 0 or room <= 0: continue
            take = min(x, room); left[i] -= take; room -= take; used += take
        dt = step_ms(used); t += dt; worst = max(worst, dt)
        for i, x in enumerate(left):
            if x == 0 and ttft[i] is None:
                ttft[i] = t; running += 1          # prompt done -> now a decoder
    return ttft, worst

for b in (512, 1024, 2048, 4096, 8192):
    ttft, worst = run(b, 100, [10000, 3000, 500])
    print(f"budget {b:5}: TTFT ms {[round(x) for x in ttft]}  worst TPOT {worst:.0f} ms")
steps = math.ceil(10000 / (2048 - 100))
assert steps == 6, steps
print("10K prompt @2048 with 100 decodes ->", steps, "steps")`,
      check: "Worst TPOT rises with the budget; TTFT of the 10K prompt falls as the budget grows; the assert confirms 6 steps."
    },
    misc: [
      "<b>Why the step-time model is linear.</b> A forward pass has a fixed part (read all 16 GB of weights ≈ 4.8 ms on H100) and a part that grows with tokens (2 × params FLOP per token). With few tokens the step is memory-bound; past ~300 tokens per step it becomes compute-bound (ridge ≈ 295 FLOP/B, topic H1). Attention over long contexts adds a further per-token cost not modelled here.",
      "<b>Chunked prefill is not free.</b> Each later chunk must attend to all earlier chunks' KV, so total attention work is the same but split into more kernel launches; very small chunks lose GPU efficiency. KV for the whole prompt is still allocated as chunks progress, so admission control (S4) must count the full prompt.",
      "<b>Defaults move.</b> vLLM V1 enables chunked prefill by default; max_num_batched_tokens defaults depend on version and usage context (often 2,048 for online serving, 8,192+ for offline/throughput). Always read the value in your engine logs rather than assuming.",
      "<b>The alternative.</b> Prefill/decode disaggregation (topic D-series) moves prefill to separate GPUs so decodes are never stalled — at the cost of shipping KV between machines. Chunked prefill is the single-GPU answer to the same problem."
    ]
  };

  // ═════════════════════════════════════════════ S4 ═════════════════════════════════════════════
  // Single-server FCFS queue (M/M/1 with a cap on requests in the system). Rates in req/s.
  function simQueue(lam, mu, limit, seed) {
    const r = rng(seed), N = 8000, deps = [], waits = [], pts = [];
    let t = 0, head = 0, last = 0, rej = 0;
    for (let i = 0; i < N; i++) {
      t += expo(r, lam);
      while (head < deps.length && deps[head] <= t) head++;
      const inSys = deps.length - head;
      if (i % 25 === 0) pts.push([t, inSys]);
      if (inSys >= limit) { rej++; continue; }
      const start = Math.max(t, last);
      last = start + expo(r, mu);
      deps.push(last);
      waits.push(start - t);
    }
    return { waits, rej, pts, T: t, N };
  }

  L.S4 = {
    min: 45,
    goals: [
      "Write the admission rule: free KV blocks vs prompt need + watermark",
      "Use Little's law to turn arrival rate and latency into concurrency and KV demand",
      "Explain why queueing delay explodes near 100% utilization",
      "Choose between queueing and rejecting (429/503) under overload"
    ],
    frames: [
      {
        t: "Two gates before the GPU",
        say: "Gate 1: is the queue short enough? Gate 2: is there KV memory for this prompt plus headroom? Fail gate 1 → reject fast.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 230);
          V.rbox(sv, 10, 50, 110, 60, "Arrivals", { c: C.gray, sub: "λ req/s", on: s === 0, dim: s > 0 && s !== 0 });
          V.rbox(sv, 160, 50, 140, 60, "Queue", { c: C.yellow, sub: "length ≤ limit", on: s === 1, dim: s > 1 });
          V.rbox(sv, 340, 50, 200, 60, "Admit?", { c: C.purple, sub: "free KV ≥ need + watermark", on: s === 2, dim: s === 3 });
          V.rbox(sv, 580, 50, 120, 60, "RUNNING", { c: C.green, sub: "decoding", on: s === 2, dim: s === 3 });
          V.rbox(sv, 160, 160, 140, 54, "429 / 503", { c: C.red, sub: "retry-after", on: s === 3, dim: s !== 3 });
          V.arrow(sv, 122, 80, 158, 80, { c: s >= 1 ? C.yellow : C.gray });
          V.arrow(sv, 302, 80, 338, 80, { c: s >= 2 && s !== 3 ? C.purple : C.gray });
          V.arrow(sv, 542, 80, 578, 80, { c: s === 2 ? C.green : C.gray });
          V.arrow(sv, 230, 112, 230, 158, { c: s === 3 ? C.red : C.gray });
          V.text(sv, 290, 136, "queue full or predicted TTFT > SLO", { size: 11, color: s === 3 ? C.red : C.gray, anchor: "start" });
          V.arrow(sv, 440, 112, 300, 106, { c: s === 2 ? C.yellow : C.gray, dash: true });
          V.text(sv, 460, 130, "not enough KV → keep waiting", { size: 11, color: s === 2 ? C.yellow : C.gray, anchor: "start" });
          V.callout(box, [
            "Requests arrive at rate λ. You don't control λ — users do.",
            "The queue is cheap (no GPU memory) but every queued request adds TTFT for those behind it.",
            "Admission: only start a request if its prompt's KV blocks fit <b>and</b> a watermark of free blocks remains for running decodes to grow.",
            "Under overload, rejecting early is kinder than accepting: the client can retry elsewhere instead of timing out after 60 s."][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "The KV check with real numbers",
        say: "Llama-3-8B on H100: 56 GB free for KV ÷ 128 KiB/token ≈ 427K tokens = 26,702 blocks of 16. Watermark 1% ≈ 267 blocks.",
        steps: 3,
        v: (box, s, V) => {
          const segs = [{ l: "watermark", v: 267, c: C.gray }];
          if (s >= 1) segs.push({ l: "A: 8K prompt", v: 500, c: C.green });
          if (s >= 2) segs.push({ l: "B: 12K prompt", v: 750, c: C.orange });
          V.mem(box, segs, 900, { unit: "blocks", title: "free blocks right now: 900 (of 26,702)" });
          V.kv(box, [
            ["rule", "admit if free_blocks − blocks(prompt) ≥ watermark"],
            ["A: 8,000 tokens", s >= 1 ? "500 blocks → 900 − 500 = 400 ≥ 267 → <b style='color:#27ae60'>admit</b>" : "?"],
            ["B: 12,000 tokens", s >= 2 ? "750 blocks → 400 − 750 < 267 → <b style='color:#eb5757'>wait</b>" : "?"]
          ]);
        }
      },
      {
        t: "Why keep a watermark?",
        say: "Running decodes grow: every 16 tokens each one needs a new block. Admit into the last free block and someone gets preempted.",
        steps: 3,
        v: (box, s, V) => {
          const used = [185, 199, 185][s], grow = s === 0 ? 0 : 6, preempt = s === 1;
          V.grid(box, 10, 20, (r, c) => {
            const i = r * 20 + c;
            if (i < 171) return { c: C.blue, o: 0.75 };
            if (i < 185) return { c: C.green, o: 0.8, title: "running decodes" };
            if (i < used) return { c: C.orange, title: "new request" };
            if (i < used + grow) return preempt ? { c: C.red, t: "✗" } : { c: C.green, t: "+" };
            if (i >= 190) return { c: "transparent", b: C.gray, title: "watermark" };
            return null;
          }, { cell: 20, gap: 2, caption: "200 KV blocks · dashed = watermark (10 blocks) · each step running decodes need new blocks" });
          V.callout(box, [
            "185 blocks used, 15 free, 10 of them reserved as watermark. A new request needs 14 blocks.",
            "<b>No watermark:</b> admit it → 199 used. Next step 6 decodes cross a block boundary → no room → <b>preemption</b>, recompute, wasted GPU time.",
            "<b>With watermark:</b> 15 − 14 = 1 < 10 → it waits. The decodes grow into free blocks; as requests finish, it gets in safely."][s], s === 1 ? "warn" : s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Little's law: how many are in flight?",
        say: "Requests in the system = arrival rate × time each one stays. It holds for any queue, any policy.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 700, 130);
          V.arrow(sv, 10, 65, 120, 65, { c: C.yellow, label: "λ = " + (s === 2 ? 30 : 20) + " req/s" });
          const bx = V.rbox(sv, 125, 15, 440, 100, "", { c: C.purple });
          const n = s === 2 ? 150 : 100, r = rng(3);
          for (let i = 0; i < Math.min(n, 150); i++) {
            const c = V.s(bx, "circle", { cx: 135 + r() * 420, cy: 25 + r() * 80, r: 3.5 });
            c.style.cssText = "fill:" + C.purple;
          }
          V.arrow(sv, 568, 65, 690, 65, { c: C.green, label: "W = 5 s each" });
          V.text(sv, 345, 125, "L = λ × W = " + (s === 2 ? 30 : 20) + " × 5 = " + n + " requests in flight", { size: 13, weight: 600 });
          if (s >= 1) {
            const gb = n * 3000 * 131072 / 1e9;
            V.mem(box, [{ l: n + " req × 3,000 tok × 128 KiB", v: gb, c: gb > 56 ? C.red : C.green }], 56, { title: "KV needed vs 56 GB free on one H100 (Llama-3-8B)" });
          }
          V.callout(box, [
            "Example: 20 req/s, each spends 5 s in the system → <b>100 concurrent requests</b>.",
            "Each holds ~3,000 tokens of context: 100 × 3,000 × 128 KiB ≈ <b>39 GB</b> KV. Fits in 56 GB.",
            "Traffic grows to 30 req/s → 150 in flight → ≈ <b>59 GB</b>. Doesn't fit: preemptions start, W grows, so L grows further. A feedback loop."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "The knee: waiting explodes near 100%",
        say: "For a simple queue (M/M/1), average wait ÷ service time = ρ / (1 − ρ), where ρ = utilization. Watch the last 10%.",
        steps: 4,
        v: (box, s, V) => {
          const pts = [];
          for (let i = 0; i <= 98; i++) { const p = i / 100; pts.push([p * 100, p / (1 - p)]); }
          const marks = [[0.5, 1], [0.8, 4], [0.9, 9], [0.95, 19]].slice(0, s + 1);
          plot(box, { W: 640, H: 260, xmax: 100, ymax: 20, xl: "utilization ρ (%)", yl: "wait ÷ service time",
            lines: [{ pts: pts.filter(q => q[1] <= 20.5), c: C.orange }],
            dots: marks.map(m => ({ x: m[0] * 100, y: m[1], l: V.f(m[0] * 100) + "% → " + m[1] + "×", c: m[1] >= 9 ? C.red : C.green, left: m[0] > 0.9 })) });
          V.callout(box, [
            "At 50% busy, a request waits on average 1 service time.",
            "At 80%: 4×. Still OK for many services.",
            "At 90%: 9×. Small traffic bursts now cause big TTFT spikes.",
            "At 95%: 19×. This is why you plan capacity for ~70–80% and shed load beyond that."][s], s >= 2 ? "warn" : "key");
        }
      },
      {
        t: "Lab: arrival rate vs capacity",
        say: "Simulated queue, 8,000 random arrivals. Push λ toward μ and watch the knee. Then lower the queue limit to trade rejects for latency.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "lam", l: "Arrival rate λ (req/s)", min: 1, max: 60, step: 1, v: 18 },
            { id: "mu", l: "Capacity μ (req/s the engine completes)", min: 5, max: 60, step: 1, v: 20 },
            { id: "lim", l: "Queue limit (requests in system)", min: 5, max: 1000, step: 5, v: 1000 }
          ], (x, out) => {
            const rho = x.lam / x.mu, sim = simQueue(x.lam, x.mu, x.lim, 5);
            const mw = mean(sim.waits) * 1000, p99 = pct(sim.waits, 0.99) * 1000;
            const theo = rho < 1 ? rho / (x.mu - x.lam) * 1000 : null;
            V.kv(out, [
              ["Utilization ρ = λ / μ", "<b>" + V.f(100 * rho, 0) + "%</b>"],
              ["Theory mean wait (M/M/1, no limit)", theo == null ? "<b style='color:#eb5757'>∞ — queue grows by ~" + V.f(x.lam - x.mu) + " req every second</b>" : V.f(theo, 0) + " ms"],
              ["Simulated mean / p99 wait (one random run)", V.f(mw, 0) + " ms / <b>" + V.f(p99, 0) + " ms</b>"],
              ["Rejected (429)", V.f(100 * sim.rej / sim.N, 1) + "%"],
              ["Little's law: avg in system", V.f((x.lam * (1 - sim.rej / sim.N)) * (mw / 1000 + 1 / x.mu), 1)]
            ]);
            const ymax = Math.max(5, ...sim.pts.map(q => q[1]));
            plot(out, { W: 640, H: 200, xmax: Math.max(sim.T, 1e-3), ymax, xl: "time (s)", yl: "requests in system",
              lines: [{ pts: sim.pts, c: rho >= 1 ? C.red : rho > 0.85 ? C.orange : C.green }],
              hlines: x.lim < ymax * 1.05 ? [{ y: x.lim, l: "limit " + x.lim }] : [] });
            V.bars(out, [{ l: "mean wait", v: mw, c: C.blue }, { l: "p99 wait", v: p99, c: rho > 0.85 ? C.red : C.orange }], { unit: "ms", digits: 0 });
            V.callout(out, rho >= 1 ? "Overloaded: without a limit the queue grows forever. With a limit, latency is capped and the excess is rejected fast."
              : rho > 0.85 ? "Past the knee: p99 is many times the mean. A small burst will blow the TTFT SLO." : "Comfortable: queueing adds little. Try λ = 19, then 20.", rho >= 1 || rho > 0.85 ? "warn" : "ok");
          });
        }
      },
      {
        t: "Overload without admission control",
        say: "Accept everything and the engine thrashes: admit, run out of KV, preempt, recompute. Goodput collapses for everyone.",
        steps: 2,
        v: (box, s, V) => {
          const a = [], b = [];
          for (let i = 0; i < 6; i++) {
            a.push({ lane: 0, x: i * 16, w: 6, l: "work", c: C.green });
            a.push({ lane: 0, x: i * 16 + 6, w: 4, l: "pre", c: C.red });
            a.push({ lane: 0, x: i * 16 + 10, w: 6, l: "redo", c: C.orange });
            b.push({ lane: 1, x: i * 16, w: 15.5, l: "useful decode", c: C.green });
          }
          V.gantt(box, ["accept all", "admission ctrl"], s ? a.concat(b) : a, { T: 96, unit: "time (illustrative)" });
          V.cmp(box, [
            { h: "Accept everything", c: C.red, items: ["KV at 100% → preemption storm", "recompute burns GPU time", "every request's latency explodes"] },
            { h: "Admission + backpressure", c: C.green, items: ["admit only with KV + watermark", "bounded queue, 429 + Retry-After", "load balancer routes to a healthier replica"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "A service receives 12 req/s and each request spends 4 s in the system. How many requests are in flight on average?", num: 48, tol: 0.001, unit: "requests",
        why: "Little's law: L = λ × W = 12 × 4 = 48." },
      { q: "In an M/M/1 queue at 90% utilization, the average queueing wait is how many times the service time?", num: 9, tol: 0.01, unit: "×",
        why: "Wq / S = ρ / (1 − ρ) = 0.9 / 0.1 = 9." },
      { q: "What is the KV watermark for?", opts: [
        "Limits the number of queued requests", "Keeps free blocks so running decodes can grow without preempting each other", "Reserves memory for model weights", "Marks blocks for prefix caching"], a: 1,
        why: "Every running request needs a new block each 16 tokens. Admitting into the last free blocks guarantees preemptions on the next steps." },
      { q: "What happens under overload if the engine admits every request?", opts: [
        "Throughput rises linearly", "Requests are admitted then preempted repeatedly; recompute wastes GPU time and latency explodes for everyone",
        "The GPU automatically sheds load", "Only the newest request is slow"], a: 1,
        why: "This is the classic thrash: KV runs out, preemption + recompute consume capacity, so effective throughput falls exactly when demand is highest." }
    ],
    build: {
      task: "Simulate a bounded queue and find the knee: mean and p99 wait and reject rate vs arrival rate.",
      steps: [
        "Single FCFS server with exponential service (rate mu) and Poisson arrivals (rate lam).",
        "Track departures; reject an arrival if requests in system ≥ limit.",
        "Sweep lam from 50% to 120% of mu; print mean wait, p99 wait and reject %.",
        "Compare mean wait with theory ρ/(μ−λ) when ρ < 1."
      ],
      code: `import random
from collections import deque

def simulate(lam, mu, limit, n=100_000, seed=1):
    rnd = random.Random(seed)
    t, last, deps, waits, rej = 0.0, 0.0, deque(), [], 0
    for _ in range(n):
        t += rnd.expovariate(lam)
        while deps and deps[0] <= t:
            deps.popleft()
        if len(deps) >= limit:
            rej += 1
            continue
        start = max(t, last)
        last = start + rnd.expovariate(mu)
        deps.append(last)
        waits.append(start - t)
    waits.sort()
    return sum(waits) / len(waits), waits[int(0.99 * len(waits))], rej / n

mu = 20.0
for rho in (0.5, 0.8, 0.9, 0.95, 1.1, 1.2):
    lam = rho * mu
    for limit in (10**9, 50):
        m, p99, rj = simulate(lam, mu, limit)
        theory = f"{rho / (mu - lam) * 1000:7.0f}" if rho < 1 else "    inf"
        print(f"rho {rho:.2f} limit {limit:>10}: mean {m*1000:7.0f} ms (theory {theory})"
              f"  p99 {p99*1000:7.0f} ms  reject {rj:5.1%}")`,
      check: "With no limit, mean wait matches theory (≈ 50, 200, 450, 950 ms at ρ = .5/.8/.9/.95) and blows up past ρ = 1; with limit 50 the wait stays bounded and reject % rises instead."
    },
    misc: [
      "<b>Real engines are many-server queues.</b> A batch of 256 slots behaves more like M/M/c: at the same ρ, waits are much smaller than M/M/1, but the knee is <i>sharper</i> — fine at 85%, terrible at 97%. The lesson is the same: never plan to run at 100%.",
      "<b>Watermarks and hysteresis.</b> vLLM keeps a small free-block watermark (≈1%) when admitting. Pair it with hysteresis in autoscaling and rejection (e.g., start rejecting at queue 200, stop at 100) so the system doesn't flap.",
      "<b>Reject on predicted latency, not just queue length.</b> A queue of 10 × 100K-token prompts is worse than 100 × 1K. Estimate queued prefill tokens ÷ prefill throughput to predict TTFT, and return 429 when it exceeds the SLO. Clients should honor Retry-After with jittered backoff to avoid retry storms.",
      "<b>Little's law in sizing.</b> Target 50 req/s with 8 s average latency → 400 concurrent sequences. Multiply by average context × KV/token (M1) to get the KV memory you need, then divide by per-GPU free KV to get the replica count (topic K-series)."
    ]
  };

  // ═════════════════════════════════════════════ S5 ═════════════════════════════════════════════
  // Non-preemptive single server. jobs sorted by arrival: {a, s, long}. policy: fcfs | sjf | aging
  function simPolicy(jobs, policy) {
    const n = jobs.length, q = [], res = [];
    let t = 0, i = 0;
    while (res.length < n) {
      if (!q.length && i < n) t = Math.max(t, jobs[i].a);
      while (i < n && jobs[i].a <= t) q.push(jobs[i++]);
      let k = 0;
      if (policy === "sjf") { for (let j = 1; j < q.length; j++) if (q[j].s < q[k].s) k = j; }
      else if (policy === "aging") {
        const sc = j => q[j].s - (t - q[j].a) / 4;
        for (let j = 1; j < q.length; j++) if (sc(j) < sc(k)) k = j;
      }
      const jb = q.splice(k, 1)[0];
      res.push({ w: t - jb.a, long: jb.long });
      t += jb.s;
    }
    return res;
  }

  const JOBS = [
    { n: "J1", ten: "A", len: 800, cls: "batch", dl: 60 },
    { n: "J2", ten: "A", len: 40, cls: "chat", dl: 2 },
    { n: "J3", ten: "A", len: 300, cls: "chat", dl: 5 },
    { n: "J4", ten: "B", len: 60, cls: "batch", dl: 30 },
    { n: "J5", ten: "A", len: 20, cls: "batch", dl: 20 },
    { n: "J6", ten: "B", len: 500, cls: "chat", dl: 3 }
  ];

  L.S5 = {
    min: 45,
    goals: [
      "Show head-of-line blocking and why FCFS hurts short requests",
      "Order the same queue under FCFS, priority, deadline, shortest-first and fair-share",
      "Prevent starvation with aging and noisy neighbours with per-tenant fairness",
      "Compare mean and p99 wait of FCFS vs SJF on a mixed workload"
    ],
    frames: [
      {
        t: "Head-of-line blocking",
        say: "One 1,000 ms job arrives just before four 100 ms jobs. Under first-come-first-served, the short ones wait behind it.",
        steps: 3,
        v: (box, s, V) => {
          V.tokens(box, [{ t: "LONG 1000ms", c: C.red, on: s >= 1 }, { t: "S1 100", c: C.green }, { t: "S2 100", c: C.green }, { t: "S3 100", c: C.green }, { t: "S4 100", c: C.green }]);
          const end = s === 0 ? 0 : s === 1 ? 1000 : 1400, items = [];
          const jobs = [["LONG", 0, 1000, C.red], ["S1", 1000, 100, C.green], ["S2", 1100, 100, C.green], ["S3", 1200, 100, C.green], ["S4", 1300, 100, C.green]];
          jobs.forEach(j => { if (j[1] < end) items.push({ lane: 0, x: j[1], w: Math.min(j[2], end - j[1]), l: j[0], c: j[3] }); });
          jobs.slice(1).forEach((j, i) => items.push({ lane: i + 1, x: 0, w: Math.min(j[1], Math.max(end, 1)), l: "waiting", c: C.yellow, o: 0.35 }));
          V.gantt(box, ["server", "S1", "S2", "S3", "S4"], items, { T: 1400, unit: "ms" });
          V.callout(box, [
            "Queue in arrival order. The server (think: the prefill slot, or a full batch) takes one at a time.",
            "The long job holds the server for 1 s. Four short jobs that need 0.1 s each just wait.",
            "Short jobs wait 1,000 – 1,300 ms for 100 ms of work. That's <b>head-of-line blocking</b>."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Five policies, one queue",
        say: "Same six jobs, five orders. Each policy optimises something different.",
        steps: 5,
        v: (box, s, V) => {
          const pol = [
            ["FCFS", [0, 1, 2, 3, 4, 5], "Simple and fair in arrival order. Suffers head-of-line blocking."],
            ["Priority (chat > batch)", [1, 2, 5, 0, 3, 4], "Protects interactive traffic. Batch can starve without limits."],
            ["Deadline (EDF)", [1, 5, 2, 4, 3, 0], "Earliest SLO deadline first. Best for meeting TTFT targets."],
            ["Shortest first (SJF)", [4, 1, 3, 2, 5, 0], "Minimises mean wait. Needs a length guess; long jobs can starve."],
            ["Fair share (tenant)", [0, 3, 5, 1, 2, 4], "Serve the tenant with fewest tokens served so far. Stops one tenant hogging."]
          ];
          V.kv(box, [["job", JOBS.map(j => j.n + " " + j.ten + " · " + j.len + " tok · " + j.cls + " · " + j.dl + "s").join("<br>")]]);
          pol.forEach((p, i) => {
            if (i > s) return;
            V.html(box, "<b>" + p[0] + "</b>");
            V.tokens(box, p[1].map(k => ({ t: JOBS[k].n + " " + JOBS[k].ten, id: JOBS[k].len + " tok", c: JOBS[k].ten === "A" ? C.blue : C.orange, on: i === s, dim: i !== s })));
          });
          V.callout(box, pol[s][2]);
        }
      },
      {
        t: "Worked example: FCFS vs shortest-first",
        say: "The same 5 jobs from frame 1. Count each job's wait before it starts.",
        steps: 2,
        v: (box, s, V) => {
          const fc = [0, 1000, 1100, 1200, 1300], sj = [400, 0, 100, 200, 300], nm = ["LONG", "S1", "S2", "S3", "S4"];
          V.bars(box, nm.map((n, i) => ({ l: n + (s ? " (SJF)" : " (FCFS)"), v: s ? sj[i] : fc[i], c: i === 0 ? C.red : C.green })), { unit: "ms wait", max: 1300, digits: 0 });
          V.kv(box, [
            ["FCFS mean wait", "(0 + 1000 + 1100 + 1200 + 1300) / 5 = <b>920 ms</b>"],
            ["SJF mean wait", s ? "(0 + 100 + 200 + 300 + 400) / 5 = <b>200 ms</b>" : "?"],
            ["Long job's wait", s ? "0 → 400 ms (it pays a little, everyone else gains a lot)" : "0 ms"]
          ]);
          if (s) V.callout(box, "Mean wait drops 4.6×. In LLM serving the 'job size' is prompt tokens (known) plus output tokens (must be predicted).", "ok");
        }
      },
      {
        t: "Starvation and aging",
        say: "Short jobs keep arriving. Pure SJF always finds a shorter one, so the long job never runs. Aging fixes it.",
        steps: 2,
        v: (box, s, V) => {
          const row = (r, c) => {
            if (r === 0) return { c: C.green, t: "s" };
            if (r === 1 && s >= 1) return c >= 8 && c < 12 ? { c: C.red, t: c === 8 ? "L" : "" } : { c: C.green, t: "s" };
            return null;
          };
          V.grid(box, 2, 24, row, { rowLabels: ["SJF", "SJF + aging"], colLabels: Array.from({ length: 24 }, (_, i) => i % 4 === 0 ? i : ""), cell: 22,
            caption: "each cell = one service slot · s = short job · L = the long job (waiting since slot 0)" });
          const sv = V.svg(box, 640, 120);
          const pts = [];
          for (let t = 0; t <= 24; t++) pts.push((60 + t * 22) + "," + (100 - Math.min(90, (t + 4) / 4 * 10)));
          const pl = V.s(sv, "polyline", { points: pts.join(" ") });
          pl.style.cssText = "fill:none;stroke:" + C.red + ";stroke-width:2.5;opacity:" + (s ? 1 : 0.25);
          const ln = V.s(sv, "line", { x1: 60, x2: 588, y1: 55, y2: 55, "stroke-dasharray": "5 4" });
          ln.style.cssText = "stroke:" + C.green;
          V.text(sv, 590, 45, "short job's score", { size: 11, color: C.green, anchor: "end" });
          V.text(sv, 240, 108, "long job's priority: size − wait ÷ 4 keeps improving", { size: 11, color: C.red });
          V.callout(box, s === 0 ? "Without aging the red job waits forever — a real bug report: 'long documents never get summarized under load'."
            : "Aging (here: effective size = size − wait ÷ 4, smallest runs first) lets the long job's priority overtake. It runs at slot 8, then shorts continue.", s ? "ok" : "warn");
        }
      },
      {
        t: "Fair share across tenants",
        say: "Tenant A dumps 18 requests, then tenant B sends 2. FCFS makes B wait for all of A. Fair share interleaves.",
        steps: 2,
        v: (box, s, V) => {
          const fcfs = Array.from({ length: 20 }, (_, i) => i < 18 ? "A" : "B");
          const fair = Array.from({ length: 20 }, (_, i) => i === 1 || i === 3 ? "B" : "A");
          V.grid(box, s ? 2 : 1, 20, (r, c) => {
            const x = (r === 0 ? fcfs : fair)[c];
            return { c: x === "A" ? C.blue : C.orange, t: x };
          }, { rowLabels: ["FCFS", "fair share"], colLabels: Array.from({ length: 20 }, (_, i) => i + 1), cell: 24, caption: "service order (slot 1 = first)" });
          V.bars(box, [{ l: "B's avg position (FCFS)", v: 19.5, c: C.red }].concat(s ? [{ l: "B's avg position (fair)", v: 3, c: C.green }] : []), { max: 20, digits: 1 });
          V.callout(box, s ? "Virtual token counter: each tenant has 'tokens served'; always pick the waiting tenant with the lowest count. B gets slots 2 and 4. A barely notices."
            : "One noisy neighbour (A) delays every other tenant. Per-tenant queues + a fair picker stop this.", s ? "ok" : "warn");
        }
      },
      {
        t: "Prefill-first vs decode-first",
        say: "Inside the engine there is a second policy: who gets the step. 64 decoders running; an 8K prompt arrives.",
        steps: 2,
        v: (box, s, V) => {
          const d = stepMs(64), pf = stepMs(8000), pl = chunkPlan(2048, 8000, 64), a = [], b = [];
          let t = 0;
          for (let i = 0; i < 2; i++) { a.push({ lane: 0, x: t, w: d * 0.9, c: C.green }); t += d; }
          a.push({ lane: 0, x: t, w: pf, l: "prefill only: " + V.f(pf, 0) + " ms, decodes paused", c: C.red }); t += pf;
          for (let i = 0; i < 4; i++) { a.push({ lane: 0, x: t, w: d * 0.9, c: C.green }); t += d; }
          let u = 0;
          for (let i = 0; i < 2; i++) { b.push({ lane: 1, x: u, w: d * 0.9, c: C.green }); u += d; }
          for (let i = 0; i < pl.steps; i++) { const w = i < pl.steps - 1 ? stepMs(2048) : stepMs(64 + pl.last); b.push({ lane: 1, x: u, w: w * 0.95, l: V.f(w, 0), c: C.purple }); u += w; }
          for (let i = 0; i < 4; i++) { b.push({ lane: 1, x: u, w: d * 0.9, c: C.green }); u += d; }
          V.gantt(box, ["prefill-first", "decode-first"], s ? a.concat(b) : a, { T: Math.max(t, u), unit: "ms" });
          V.kv(box, [["", "new prompt TTFT · worst decode gap"],
            ["prefill-first", V.f(pf, 0) + " ms · " + V.f(pf, 0) + " ms"],
            ["decode-first + chunks (2,048)", s ? V.f(pl.ttft, 0) + " ms · " + V.f(pl.worst, 0) + " ms" : "?"]]);
          V.callout(box, s ? "Decode-first (vLLM V1 default with chunked prefill, S3) keeps streams smooth; TTFT rises ~" + V.f(pl.ttft - pf, 0) + " ms. Prefill-first is better for TTFT-only batch jobs."
            : "Prefill-first gives the newcomer the fastest TTFT but freezes all 64 streams for one long step.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: FCFS vs SJF vs aging on a mixed workload",
        say: "2,000 jobs, Poisson arrivals. Short job = 100 ms. Move the mix, the size ratio and the load. Watch the mean and the long jobs' p99.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "pl", l: "Long jobs (% of all)", min: 0, max: 50, step: 5, v: 10 },
            { id: "ratio", l: "Long job size (× short)", min: 2, max: 50, step: 1, v: 20 },
            { id: "rho", l: "Load ρ (server busy %)", min: 30, max: 95, step: 5, v: 80 }
          ], (x, out) => {
            const r = rng(5), N = 2000, short = 100, p = x.pl / 100;
            const ms = short * ((1 - p) + p * x.ratio), lam = (x.rho / 100) / ms;
            const jobs = [];
            let t = 0;
            for (let i = 0; i < N; i++) { t += expo(r, lam); const lg = r() < p; jobs.push({ a: t, s: lg ? short * x.ratio : short, long: lg }); }
            const pols = [["FCFS", "fcfs", C.gray], ["SJF", "sjf", C.green], ["SJF + aging", "aging", C.teal]];
            const st = pols.map(pp => {
              const res = simPolicy(jobs, pp[1]), w = res.map(q => q.w), lw = res.filter(q => q.long).map(q => q.w);
              return { n: pp[0], c: pp[2], mean: mean(w), p99: pct(w, 0.99), lp99: lw.length ? pct(lw, 0.99) : null };
            });
            V.html(out, "<b>Mean wait</b> (all jobs)");
            V.bars(out, st.map(q => ({ l: q.n, v: q.mean, c: q.c })), { unit: "ms", digits: 0 });
            V.html(out, "<b>p99 wait</b> (all jobs)");
            V.bars(out, st.map(q => ({ l: q.n, v: q.p99, c: q.c })), { unit: "ms", digits: 0 });
            if (st[0].lp99 != null) {
              V.html(out, "<b>p99 wait of LONG jobs</b> (starvation check)");
              V.bars(out, st.map(q => ({ l: q.n, v: q.lp99, c: q.n === "SJF" ? C.red : q.c })), { unit: "ms", digits: 0 });
            }
            V.callout(out, st[0].lp99 == null ? "No long jobs: all policies are the same. Add some long jobs."
              : "SJF cuts the mean " + V.f(st[0].mean / Math.max(st[1].mean, 1e-9), 1) + "× vs FCFS, but long jobs' p99 goes " + V.f(st[0].lp99, 0) + " → " + V.f(st[1].lp99, 0) + " ms. Aging lands in between: " + V.f(st[2].lp99, 0) + " ms.",
            st[0].lp99 != null && st[1].lp99 > 2 * st[0].lp99 ? "warn" : "ok");
          });
        }
      }
    ],
    quiz: [
      { q: "Three jobs arrive together in order: 600 ms, 100 ms, 100 ms. Mean wait under FCFS, in ms?", num: 433.3, tol: 0.01, unit: "ms",
        why: "Waits are 0, 600 and 700 ms → 1,300 / 3 ≈ 433.3 ms. (SJF would give 0, 100, 200 → 100 ms.)" },
      { q: "How do you prevent starvation in shortest-job-first?", opts: [
        "Use a bigger GPU", "Aging: raise priority with waiting time, or cap the maximum wait", "Run long jobs first", "Randomize the order"], a: 1,
        why: "Aging makes a waiting job's effective priority grow, so it eventually beats newly arriving short jobs." },
      { q: "One tenant floods the server and other tenants' latency explodes. Best fix?", opts: [
        "FCFS with a bigger queue", "Per-tenant fair share (e.g., virtual token counters) plus per-tenant rate limits", "Shortest-first", "Prefill-first"], a: 1,
        why: "Fair share picks the tenant with the fewest served tokens, so a flood only delays the flooding tenant." },
      { q: "Compared with prefill-first, a decode-first scheduler with chunked prefill…", opts: [
        "Lowers both TTFT and TPOT", "Keeps TPOT stable but raises new prompts' TTFT a little", "Raises TPOT but lowers TTFT", "Changes nothing"], a: 1,
        why: "Decodes always get their token each step; prefill uses the leftover budget, so it takes more steps (higher TTFT) without freezing streams." }
    ],
    build: {
      task: "Compare FCFS, SJF and SJF + aging on a mixed short/long workload.",
      steps: [
        "Generate Poisson arrivals; 10% of jobs are 20× longer than the rest; target 80% load.",
        "Single non-preemptive server: when free, pick from the waiting jobs by policy.",
        "Aging: effective size = size − wait / 4; pick the smallest (every 4 s waited counts as 1 s shorter).",
        "Print mean wait, overall p99 and long-job p99 for each policy."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
N, short, ratio, p_long, rho = 20_000, 0.1, 20, 0.10, 0.8
size = np.where(rng.random(N) < p_long, short * ratio, short)
lam = rho / size.mean()
arr = np.cumsum(rng.exponential(1 / lam, N))

def run(policy):
    t, i, q, wait = 0.0, 0, [], np.zeros(N)
    for _ in range(N):
        if not q:
            t = max(t, arr[i])
        while i < N and arr[i] <= t:
            q.append(i); i += 1
        if policy == "fcfs":
            k = 0
        elif policy == "sjf":
            k = min(range(len(q)), key=lambda j: size[q[j]])
        else:  # aging: waiting makes a job look shorter
            k = min(range(len(q)), key=lambda j: size[q[j]] - (t - arr[q[j]]) / 4)
        job = q.pop(k); wait[job] = t - arr[job]; t += size[job]
    return wait

for pol in ("fcfs", "sjf", "aging"):
    w = run(pol); lw = w[size > short]
    print(f"{pol:5}: mean {w.mean()*1e3:6.0f} ms  p99 {np.percentile(w, 99)*1e3:6.0f} ms"
          f"  long-job p99 {np.percentile(lw, 99)*1e3:6.0f} ms")`,
      check: "SJF has the lowest mean wait, FCFS the highest; SJF's long-job p99 is the worst; aging sits between on both (≈ 1.6 s mean, ≈ 20.8 s long-job p99 with seed 0)."
    },
    misc: [
      "<b>Job size is unknown in LLM serving.</b> Prompt length is known at arrival, output length is not. Engines approximate SJF with max_tokens, a learned length predictor, or by ranking on prompt length for prefill scheduling. Mispredictions turn SJF back into something close to FCFS — that's fine as long as aging is in place.",
      "<b>Preemptive policies.</b> With continuous batching (S2) a running request can be preempted between steps, so 'shortest remaining time first' is possible — but each preemption costs KV recompute or swap (M4). Most production engines preempt only for memory or strict priority, not for SJF.",
      "<b>Priority without starvation.</b> Give batch traffic a guaranteed minimum share (weighted fair queueing) instead of strict lowest priority. Interactive gets low latency; batch still makes progress and soaks up idle capacity at night.",
      "<b>Little's law ties it together.</b> Policies reorder waits but don't change the average number in the system for a fixed throughput — except SJF lowers mean time in system, so by L = λW it also lowers average concurrency and KV usage. That's a hidden memory win of shortest-first."
    ]
  };
})();
