// Visual lessons — pillar A (Adjacent workloads: A1, A2) and pillar X (C++ / Python craft: X1, X2, X6, X7).
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // Shared reference numbers (agree with topics.js / NUMBERS).
  const PF8 = 989e12 * 0.5 / (2 * 8e9);      // Llama-3-8B prefill on one H100 at ~50% MFU ≈ 30,900 tok/s
  const PF70 = 4 * 989e12 * 0.5 / (2 * 70e9); // Llama-3-70B prefill on 4×H100 (TP4) ≈ 14,100 tok/s
  const KV8 = 131072, KV70 = 327680;         // bytes per token, BF16 (128 KiB / 320 KiB)
  const TPOT8 = 6;                            // ms/token, 8B under light batching (floor 16 GB ÷ 3.35 TB/s ≈ 4.8 ms)

  // Draws a few lines of code into an SVG, highlighting one line.
  function codeLines(V, sv, x, y, lines, active, o) {
    o = o || {};
    lines.forEach((ln, i) => {
      const yy = y + i * 24;
      if (i === active) {
        const r = V.s(sv, "rect", { x: x - 6, y: yy - 11, width: o.w || 400, height: 22, rx: 4 });
        r.style.cssText = "fill:" + (o.c || C.yellow) + ";fill-opacity:.25";
      }
      const t = V.text(sv, x, yy, ln, { anchor: "start", size: 12.5, opacity: o.dimAfter != null && i > o.dimAfter ? 0.35 : 1 });
      t.style.fontFamily = "ui-monospace,monospace";
    });
  }

  // ═══════════════════════════ A1 · Agents & tool calling ═══════════════════════════
  // Prefill tokens for an agent trace: prefix P, n new tokens per turn, T turns, cache hit fraction h.
  function agentPrefill(P, n, T, h) {
    let no = 0, yes = 0;
    for (let i = 1; i <= T; i++) {
      no += P + n * (i - 1);
      yes += i === 1 ? P : n + (1 - h) * (P + n * (i - 2));
    }
    return { no, yes, last: P + n * (T - 1) };
  }

  L.A1 = {
    min: 45,
    goals: [
      "Draw the agent loop and say what the GPU does in each phase",
      "Compute prefill tokens for a multi-turn agent with and without prefix caching",
      "Decide what to do with an agent's KV cache while a tool runs",
      "List the serving features that matter most for agent traffic"
    ],
    frames: [
      {
        t: "The agent loop",
        say: "An agent is a loop: the LLM asks for a tool, the tool runs, its result is appended, and the LLM is called again. Press ▶.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Task", s: "system + user goal", c: C.gray },
            { l: "LLM turn", s: "prefill + decode", c: C.purple },
            { l: "Tool call", s: "JSON {name, args}", c: C.orange },
            { l: "Tool runs", s: "search, code, API…", c: C.yellow },
            { l: "Append result", s: "context grows", c: C.teal },
            { l: "LLM turn again", s: "…until final answer", c: C.purple }
          ], s);
          const notes = [
            "The prompt starts with a long, stable part: system prompt, tool schemas, the task.",
            "The GPU works: prefill the prompt, then decode a short reply.",
            "The reply is structured output: a tool name and JSON arguments (constrained decoding, topic F7).",
            "The GPU has nothing to do for this agent now. A tool can take 100 ms to many seconds.",
            "The tool's output is appended to the conversation. The prompt only ever grows.",
            "The next call re-sends the WHOLE conversation. Everything before the new part is a shared prefix."
          ];
          V.callout(box, "<b>Step " + (s + 1) + "/6.</b> " + notes[s]);
        }
      },
      {
        t: "Every turn re-sends a growing prompt",
        say: "Each row is one turn's prompt. Without a cache the GPU prefills every cell again. With a prefix cache (M3) only new cells cost work.",
        steps: 5,
        v: (box, s, V) => {
          const rows = Math.min(s + 1, 4), cached = s === 4;
          V.grid(box, 4, 12, (r, c) => {
            if (r >= rows || c >= 6 + 2 * r) return null;
            const isNew = r === 0 || c >= 6 + 2 * (r - 1);
            const col = c < 6 ? C.blue : C.teal;
            if (cached) return isNew ? { c: C.orange, t: "new" } : { c: C.green, o: 0.55 };
            return { c: col, t: c < 6 ? "" : "res" };
          }, { rowLabels: ["turn 1", "turn 2", "turn 3", "turn 4"], cell: 30,
            caption: "each cell ≈ 500 tokens · blue = system + task · teal = tool calls + results" });
          if (!cached) V.callout(box, "Prefilled so far: <b>" + [6, 14, 24, 36][rows - 1] + " cells</b>. Work grows like turns² because each turn repeats all earlier ones.");
          else V.callout(box, "With prefix caching: green = KV reused, orange = new prefill. Total <b>6 + 2 + 2 + 2 = 12 cells</b> instead of 36 → 3× less prefill.", "ok");
        }
      },
      {
        t: "The timeline: the GPU waits on tools",
        say: "A 20K-token coding agent, 2-second tools. Watch what the KV cache does during each pause.",
        steps: 3,
        v: (box, s, V) => {
          const items = [];
          let t = 0;
          for (let i = 0; i < 3; i++) {
            const re = s === 2 && i > 0;
            if (re) { items.push({ lane: "LLM (GPU)", x: t, w: 0.65, l: "re-prefill 20K", c: C.red }); t += 0.65; }
            items.push({ lane: "LLM (GPU)", x: t, w: 0.6, l: "turn " + (i + 1), c: C.purple });
            if (s >= 1) items.push({ lane: "KV in HBM", x: t, w: 0.6, l: "used", c: C.green });
            t += 0.6;
            if (i < 2) {
              items.push({ lane: "Tool", x: t, w: 2, l: "tool running 2 s", c: C.yellow });
              if (s === 1) items.push({ lane: "KV in HBM", x: t, w: 2, l: "held, idle", c: C.gray, o: 0.5 });
              if (s === 2) items.push({ lane: "KV in HBM", x: t, w: 2, l: "evicted", c: C.red, o: 0.25 });
              t += 2;
            }
          }
          V.gantt(box, ["LLM (GPU)", "Tool", "KV in HBM"], items, { T: 8, unit: "s", tick: 1 });
          V.callout(box, [
            "Turn = prefill the new part + decode ~100 tokens (~0.6 s). Between turns the agent waits for the tool.",
            "If we keep the KV: ~2.5 GB (20K × 128 KiB, 8B model) sits idle about <b>70%</b> of the time (4 s of 5.8 s) — memory other users can't use.",
            "If we evict it: memory is free during the pause, but every turn first re-prefills 20K tokens (~0.65 s of GPU). That's the trade-off."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Worked example: 10 turns, 3K shared prefix",
        say: "System + task = 3,000 tokens. Each turn adds 300 tokens (tool call + result). Llama-3-8B on one H100.",
        steps: 3,
        v: (box, s, V) => {
          const r = agentPrefill(3000, 300, 10, 1);
          V.kv(box, [
            ["Turn i prompt", "3,000 + 300 × (i − 1) tokens"],
            ["No cache: Σ prompts", s >= 1 ? "10 × 3,000 + 300 × 45 = <b>" + V.f(r.no) + "</b> tokens" : "?"],
            ["Prefix cache: first prompt + new parts", s >= 1 ? "3,000 + 9 × 300 = <b>" + V.f(r.yes) + "</b> tokens" : "?"],
            ["Prefill time (≈ 30.9K tok/s at 50% MFU)", s >= 2 ? V.f(r.no / PF8, 2) + " s vs " + V.f(r.yes / PF8, 2) + " s" : "?"],
            ["KV held at the last pause", s >= 2 ? V.f(r.last) + " tok × 128 KiB = " + V.f(r.last * KV8 / 1e9, 2) + " GB" : "?"]
          ]);
          if (s >= 1) V.bars(box, [
            { l: "No prefix cache", v: r.no, c: C.red },
            { l: "Prefix cache", v: r.yes, c: C.green, note: V.f(r.no / r.yes, 1) + "× less" }
          ], { unit: "tokens prefilled" });
          if (s >= 2) V.callout(box, "With 0 new tokens per turn this is the card's rule: ~30K vs ~3K. Saved prefill per turn ≈ the previous context length.", "ok");
        }
      },
      {
        t: "During the pause: keep, offload, or drop?",
        say: "50 agents are all waiting on tools. Their KV is ~0.75 GB each. Three choices, three costs.",
        steps: 3,
        v: (box, s, V) => {
          const each = 5700 * KV8 / 1e9, n = 50;
          V.cmp(box, [
            { h: "Keep in HBM", c: C.green, items: ["0 ms to resume", "Blocks " + V.f(each * n, 0) + " GB of HBM while idle", "Fine for short tools"], foot: "Default when memory is free" },
            { h: "Offload to CPU RAM", c: C.blue, items: ["Copy over PCIe (~50 GB/s real)", "0.75 GB ≈ 15 ms each way", "HBM free during the pause"], foot: "Best for long pauses (LMCache, M5)" },
            { h: "Drop & re-prefill", c: C.red, items: ["Frees memory instantly", "Pay 5.7K tokens ≈ 0.18 s of GPU again", "Worst for long contexts"], foot: "Last resort under pressure" }
          ]);
          const segs = [{ l: "weights", v: 16, c: C.blue }];
          if (s === 0) segs.push({ l: "50 paused agents' KV", v: each * n, c: C.gray });
          if (s >= 1) segs.push({ l: "active users' KV", v: s === 1 ? 20 : 50, c: C.green });
          if (s === 1) segs.push({ l: "paused KV", v: each * n, c: C.gray });
          V.mem(box, segs, 72, { title: "H100: 90% of 80 GB usable" });
          V.callout(box, ["Idle KV alone takes " + V.f(each * n, 0) + " GB.", "Add active users and we're over: the engine must preempt someone.",
            "Offload the paused KV to CPU and active users get the whole GPU; resume costs ~15 ms of PCIe."][s], s === 1 ? "warn" : "key");
        }
      },
      {
        t: "Lab: agent prefill and KV budget",
        say: "Shape an agent workload. Compare prefill tokens with and without caching, see its timeline, and check KV for many paused agents.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "t", l: "Turns", min: 1, max: 30, step: 1, v: 10 },
            { id: "p", l: "Shared prefix (system + task) tokens", min: 500, max: 32000, step: 500, v: 3000 },
            { id: "n", l: "New tokens per turn (call + result)", min: 0, max: 4000, step: 50, v: 300 },
            { id: "L", l: "Tool latency", min: 0, max: 10, step: 0.1, v: 2, unit: "s" },
            { id: "h", l: "Prefix-cache hit on old context", min: 0, max: 100, step: 5, v: 100, unit: "%" },
            { id: "a", l: "Agents paused at once", min: 1, max: 200, step: 1, v: 50 }
          ], (x, out) => {
            const r = agentPrefill(x.p, x.n, x.t, x.h / 100);
            const dec = 100 * TPOT8 / 1000;
            let gpu = 0;
            const items = [];
            let t = 0;
            for (let i = 1; i <= x.t; i++) {
              const pre = (i === 1 ? x.p : x.n + (1 - x.h / 100) * (x.p + x.n * (i - 2))) / PF8;
              items.push({ lane: "LLM (GPU)", x: t, w: pre + dec, c: C.purple });
              gpu += pre + dec; t += pre + dec;
              if (i < x.t && x.L > 0) { items.push({ lane: "Tool", x: t, w: x.L, c: C.yellow }); t += x.L; }
            }
            const kvEach = r.last * KV8 / 1e9, kvAll = kvEach * x.a;
            V.kv(out, [
              ["Prefill tokens: no cache → with cache", V.f(r.no) + " → <b>" + V.f(r.yes) + "</b> (" + V.f(r.no / r.yes, 1) + "× less)"],
              ["GPU prefill time saved", V.f((r.no - r.yes) / PF8, 2) + " s per agent session"],
              ["Session wall time", V.f(t, 1) + " s · GPU busy " + V.f(100 * gpu / t, 0) + "% · KV idle " + V.f(100 - 100 * gpu / t, 0) + "%"],
              ["KV per agent at last pause (8B, BF16)", V.f(kvEach, 2) + " GB (" + V.f(r.last) + " tokens)"]
            ]);
            V.bars(out, [{ l: "No cache", v: r.no, c: C.red }, { l: "Prefix cache", v: r.yes, c: C.green }], { unit: "tokens" });
            V.gantt(out, ["LLM (GPU)", "Tool"], items, { T: Math.max(t, 0.1), unit: "s" });
            V.mem(out, [{ l: "weights", v: 16, c: C.blue }, { l: x.a + " paused agents' KV", v: kvAll, c: C.gray }], 72, { title: "H100 80 GB, 90% usable" });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Agent traffic rewards four serving features. Miss one and you pay in prefill or memory.",
        steps: 4,
        v: (box, s, V) => {
          V.steps(box, [
            "<b>Prefix caching</b> (M3): reuse KV for the shared conversation. Biggest single win.",
            "<b>Session-affinity routing</b> (D5): send every turn of an agent to the replica that holds its KV — otherwise the cache is on the wrong GPU.",
            "<b>KV retention / offload</b> across tool pauses: never evict an agent's KV during a 2-second tool call by accident (the pitfall).",
            "<b>Fast structured output</b> (F7, S11): tool calls must be valid JSON; grammar-constrained decoding must not slow TPOT."
          ], s);
          V.flow(box, [
            { l: "Router", s: "hash(session) → replica", c: C.blue },
            { l: "Replica 2", s: "holds agent's KV", c: C.green },
            { l: "Tool pause", s: "keep / offload", c: C.yellow },
            { l: "Next turn", s: "cache hit ✓", c: C.green }
          ], s);
        }
      }
    ],
    quiz: [
      { q: "An agent has a 2,000-token shared prefix, runs 5 turns, and adds 400 new tokens per turn. Without prefix caching, how many tokens are prefilled in total?", num: 14000, tol: 0.01, unit: "tokens",
        why: "Prompts are 2,000, 2,400, 2,800, 3,200, 3,600 → 5 × 2,000 + 400 × (0+1+2+3+4) = 10,000 + 4,000 = 14,000. With caching: 2,000 + 4 × 400 = 3,600." },
      { q: "Llama-3-8B (128 KiB/token). An agent paused at 8,192 tokens of context holds how many MiB of KV?", num: 1024, tol: 0.01, unit: "MiB",
        why: "8,192 × 128 KiB = 1,048,576 KiB = 1,024 MiB = 1 GiB." },
      { q: "Which is the classic agent-serving mistake?", opts: ["Using JSON for tool calls", "Evicting an agent's KV during a 2-second tool call", "Putting the system prompt first", "Batching decode steps"], a: 1,
        why: "Eviction forces a full re-prefill of the whole context on the next turn. Keep it or offload it to CPU." },
      { q: "Prefix caching is on, but a load balancer sends each turn to a random replica. What happens?", opts: ["Nothing changes", "Hit rate falls: the KV usually lives on another replica", "TPOT doubles", "JSON output breaks"], a: 1,
        why: "The cache is per replica. Session-affinity (or cache-aware) routing is needed so turns land where their prefix lives." }
    ],
    build: {
      task: "Replay an agent trace against a toy block-hash prefix cache and count prefilled tokens.",
      steps: [
        "Build a 3,000-token random 'system + task' prefix.",
        "Each turn: send the whole context, then append 300 new tokens (tool call + result).",
        "PrefixCache.prefill() hashes 16-token blocks chained by prefix and counts the leading hits.",
        "Print total prefilled tokens with the cache off and on, and the KV held at the last pause."
      ],
      code: `import random
BLOCK = 16                                   # tokens per KV block (M2/M3)

class PrefixCache:
    def __init__(self): self.blocks = set()
    def prefill(self, toks):
        """Return tokens that must really be prefilled; remember full blocks."""
        h, hit = 0, 0
        for i in range(0, len(toks) - len(toks) % BLOCK, BLOCK):
            h = hash((h, tuple(toks[i:i + BLOCK])))   # chained: a block's key includes its prefix
            if hit == i and h in self.blocks:
                hit += BLOCK
            self.blocks.add(h)
        return len(toks) - hit

random.seed(0)
system = [random.randrange(50000) for _ in range(3000)]

def agent_trace(turns=10, new_per_turn=300):
    ctx = list(system)
    for _ in range(turns):
        yield list(ctx)                               # prompt re-sent this turn
        ctx += [random.randrange(50000) for _ in range(new_per_turn)]

for cached in (False, True):
    random.seed(1)
    cache, total, last = PrefixCache(), 0, 0
    for prompt in agent_trace():
        total += cache.prefill(prompt) if cached else len(prompt)
        last = len(prompt)
    print(f"prefix cache {'on ' if cached else 'off'}: prefilled {total:,} tokens")
print(f"KV held at last pause (Llama-3-8B): {last * 128 / 1024:.0f} MiB")`,
      check: "Cache off prints 43,500 tokens. Cache on prints about 5,700 (a few more because partial 16-token blocks are not cached). KV ≈ 712 MiB."
    },
    misc: [
      "Why the saving is quadratic: without caching, total prefill = T·P + n·T(T−1)/2, which grows with T². With caching it is P + n·(T−1), linear in T. Long agent runs (50+ turns) are where this matters most.",
      "KV retention policy is a scheduling decision. Some engines pin a session's blocks for a TTL after a turn ends; others rely on LRU eviction and hope the next turn comes back fast. Offload tiers (CPU RAM, local SSD, LMCache, topic M5) make 'keep' cheap: 0.75 GB over ~50 GB/s PCIe is ~15 ms.",
      "Tool-call output is short but must be valid JSON. Grammar-constrained decoding (F7) masks invalid tokens each step; a slow grammar engine adds CPU time per token and can hurt TPOT for the whole batch.",
      "Interview nuance: agent traffic looks like many medium prompts with very high prefix overlap and bursty arrivals after tool returns. Size your prefix cache and routing for that, and measure with a replayed trace, not with random prompts."
    ]
  };

  // ═══════════════════════════ A2 · RAG workloads ═══════════════════════════
  const RAG_MODELS = {
    "8b": { n: "Llama-3-8B · 1×H100", pf: PF8, kv: KV8, free: 72 - 16, tpot: TPOT8 },
    "70b": { n: "Llama-3-70B · 4×H100 TP4", pf: PF70, kv: KV70, free: 288 - 140, tpot: 13 }
  };

  L.A2 = {
    min: 45,
    goals: [
      "Draw the RAG request path and say which stage dominates TTFT",
      "Compute prompt length, prefill share and KV per request from k chunks × chunk size",
      "Order the prompt so prefix caching works, and know when reranking pays off"
    ],
    frames: [
      {
        t: "The RAG request path",
        say: "Retrieval-augmented generation: find relevant text first, paste it into the prompt, then let the LLM answer. Press ▶.",
        steps: 7,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Query", s: "\"how do I rotate keys?\"", c: C.gray },
            { l: "Embed", s: "small model → vector", c: C.teal },
            { l: "Vector search", s: "ANN index, top-50", c: C.blue },
            { l: "Rerank", s: "cross-encoder → top-5", c: C.sky },
            { l: "Build prompt", s: "[system | docs | question]", c: C.orange },
            { l: "LLM prefill", s: "~6K tokens", c: C.purple },
            { l: "Short answer", s: "~150 tokens", c: C.green }
          ], s);
          V.callout(box, "<b>Step " + (s + 1) + "/7.</b> " + [
            "A user question arrives.",
            "An embedding model (another model you must serve!) turns it into a vector, e.g. 384–1024 numbers.",
            "A vector database finds the chunks whose vectors are closest (cosine). Approximate search: ~5–20 ms.",
            "Optional: a slower, more accurate model re-scores the candidates and keeps the best few.",
            "The chunks are pasted into the prompt. This is where the prompt becomes long.",
            "The LLM prefills thousands of tokens in one pass. This is most of the TTFT (F6).",
            "The answer is short. So RAG is <b>prefill-heavy</b>: long in, short out."][s]);
        }
      },
      {
        t: "Prompt anatomy: long in, short out",
        say: "A typical RAG request: 800 system + 5 chunks × 1,000 + 200 question = 6,000 prompt tokens. The answer is 150.",
        v: (box, s, V) => {
          V.tokens(box, [{ t: "system 800", c: C.blue }].concat([1, 2, 3, 4, 5].map(i => ({ t: "doc" + i + " 1000", c: C.orange })),
            [{ t: "question 200", c: C.pink }, { t: "→ answer 150", c: C.green, on: true }]));
          V.mem(box, [
            { l: "system", v: 800, c: C.blue }, { l: "retrieved docs", v: 5000, c: C.orange },
            { l: "question", v: 200, c: C.pink }, { l: "answer", v: 150, c: C.green }
          ], 0, { unit: "tokens", title: "tokens per request" });
          V.callout(box, "Prefill share = 6,000 ÷ 6,150 = <b>97.6%</b> of all tokens. Docs alone are 81% of the prompt — the knob you control most.", "ok");
        }
      },
      {
        t: "Where the time goes",
        say: "One request on Llama-3-8B / H100. TTFT = retrieval + prefill. Then decode streams the answer.",
        steps: 2,
        v: (box, s, V) => {
          const pre = 6000 / PF8 * 1000, t0 = 65, ttft = t0 + pre, dec = 150 * TPOT8;
          const items = [
            { lane: "embed", x: 0, w: 10, l: "10", c: C.teal },
            { lane: "vector DB", x: 10, w: 15, l: "15", c: C.blue },
            { lane: "rerank", x: 25, w: 40, l: "40 ms", c: C.sky },
            { lane: "LLM prefill", x: t0, w: pre, l: "prefill 6K · " + V.f(pre, 0) + " ms", c: C.purple }
          ];
          if (s >= 1) items.push({ lane: "LLM decode", x: ttft, w: dec, l: "150 tokens × " + TPOT8 + " ms = " + V.f(dec, 0) + " ms", c: C.green });
          V.gantt(box, ["embed", "vector DB", "rerank", "LLM prefill", "LLM decode"], items,
            { T: 1200, unit: "ms", tick: 100, marks: [{ x: ttft, l: "TTFT ≈ " + V.f(ttft, 0) + " ms", c: C.red }] });
          V.callout(box, s === 0
            ? "Prefill is <b>" + V.f(100 * pre / ttft, 0) + "%</b> of TTFT (6,000 tok ÷ ~30.9K tok/s at 50% MFU). Retrieval is small if the index is in memory."
            : "Decode takes longer in wall time, but it streams and shares the GPU with the batch. Users feel TTFT first; GPUs spend FLOPs on prefill.");
        }
      },
      {
        t: "Order the prompt for prefix caching",
        say: "The prefix cache (M3) matches from the FIRST token. One different token early on and nothing after it can be reused.",
        steps: 2,
        v: (box, s, V) => {
          const good = s === 1;
          const seg = good ? ["system", "docA", "docB", "docC", "Q"] : ["Q", "system", "docA", "docB", "docC"];
          V.grid(box, 2, 5, (r, c) => {
            const isQ = seg[c] === "Q";
            const hit = r === 1 && (good ? c < 4 : false);
            return { t: isQ ? "Q" + (r + 1) : seg[c], c: isQ ? C.pink : hit ? C.green : C.orange, o: r === 1 && !hit ? 1 : 0.9, b: hit ? C.green : null };
          }, { rowLabels: ["request 1", "request 2"], colLabels: ["seg 1", "seg 2", "seg 3", "seg 4", "seg 5"], cell: 70,
            caption: "system 800 · each doc 1,000 · question 200 tokens · green = KV reused from request 1" });
          V.callout(box, good
            ? "Stable content first: request 2 reuses 3,800 of 4,000 tokens (<b>95%</b>) and prefills only its question."
            : "Question first: the very first segment differs, so request 2 reuses <b>0</b> tokens. This is the #1 RAG pitfall.", good ? "ok" : "warn");
        }
      },
      {
        t: "Worked numbers: k chunks × chunk size → TTFT",
        say: "System + question = 1,000 tokens. Chunks of 512 tokens. Llama-3-8B on one H100, ~25 ms retrieval.",
        v: (box, s, V) => {
          const rows = [3, 5, 10, 20].map(k => {
            const p = 1000 + 512 * k;
            return { l: "k = " + k, v: 25 + p / PF8 * 1000, c: k > 10 ? C.red : k > 5 ? C.orange : C.green,
              note: V.f(p) + " tok · KV " + V.f(p * KV8 / 2 ** 20, 0) + " MiB" };
          });
          V.bars(box, rows, { unit: "ms TTFT", digits: 0 });
          V.callout(box, "TTFT grows linearly with k × chunk size (attention adds a bit more at long context). Going from 5 to 20 chunks costs ~3× TTFT and ~3× KV per request. Retrieve fewer, better chunks.");
        }
      },
      {
        t: "Reranking: retrieve wide, keep few",
        say: "Vector search is fast but rough. A reranker reads query + chunk together and re-scores. Keep the top 5 instead of stuffing 12.",
        steps: 2,
        v: (box, s, V) => {
          const vecS = [0.82, 0.81, 0.80, 0.79, 0.78, 0.77, 0.76, 0.75, 0.74, 0.73, 0.72, 0.71];
          const rer = [0.31, 0.92, 0.12, 0.88, 0.45, 0.09, 0.95, 0.22, 0.81, 0.15, 0.78, 0.05];
          const order = s === 0 ? vecS.map((_, i) => i) : rer.map((v, i) => i).sort((a, b) => rer[b] - rer[a]);
          V.bars(box, order.map((i, j) => ({ l: "chunk " + (i + 1), v: s === 0 ? vecS[i] : rer[i],
            c: s === 1 && j < 5 ? C.green : s === 1 ? C.gray : C.blue, note: s === 1 && j < 5 ? "keep" : "" })), { max: 1, digits: 2 });
          V.callout(box, s === 0
            ? "Vector scores are all close (0.71–0.82): hard to tell which chunks really answer the question."
            : "Reranker scores separate clearly. Keeping 5 instead of 12 cuts ~7K prompt tokens → ~230 ms less prefill, for ~40 ms of reranking.", s === 1 ? "ok" : "key");
        }
      },
      {
        t: "Lab: size a RAG request",
        say: "Pick model, chunks and cache policy. Watch the prompt, TTFT and how many requests' KV fit.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model / GPUs", v: "8b", opts: [["8b", "Llama-3-8B · 1×H100"], ["70b", "Llama-3-70B · 4×H100 TP4"]] },
            { id: "k", l: "Chunks retrieved (k)", min: 1, max: 30, step: 1, v: 5 },
            { id: "c", l: "Tokens per chunk", min: 128, max: 2048, step: 64, v: 1024 },
            { id: "sys", l: "System prompt tokens", min: 100, max: 4000, step: 50, v: 800 },
            { id: "ans", l: "Answer tokens", min: 10, max: 1000, step: 10, v: 150 },
            { id: "pc", l: "Prefix cache hits on", v: "none", opts: [["none", "nothing"], ["sys", "system prompt"], ["all", "system + docs (stable docs)"]] }
          ], (x, out) => {
            const m = RAG_MODELS[x.m], q = 200, docs = x.k * x.c, prompt = x.sys + docs + q;
            const cached = x.pc === "sys" ? x.sys : x.pc === "all" ? x.sys + docs : 0;
            const pre = (prompt - cached) / m.pf * 1000, ttft = 25 + pre, dec = (x.ans - 1) * m.tpot;
            const kvGB = (prompt + x.ans) * m.kv / 1e9;
            V.kv(out, [
              ["Prompt tokens", V.f(prompt) + " (docs " + V.f(100 * docs / prompt, 0) + "%)"],
              ["Prefill share of all tokens", V.f(100 * prompt / (prompt + x.ans), 1) + "%"],
              ["Tokens actually prefilled", V.f(prompt - cached)],
              ["TTFT ≈ 25 ms retrieval + prefill", "<b>" + V.f(ttft, 0) + " ms</b>"],
              ["End-to-end ≈ TTFT + TPOT × (n_out − 1)", V.f((ttft + dec) / 1000, 2) + " s"],
              ["KV per request", V.f(kvGB * 1000, 0) + " MB → " + V.f(Math.floor(m.free / kvGB)) + " requests fit in " + m.free + " GB"]
            ]);
            V.mem(out, [{ l: "system", v: x.sys, c: C.blue }, { l: "docs", v: docs, c: C.orange }, { l: "Q", v: q, c: C.pink }, { l: "answer", v: x.ans, c: C.green }], 0, { unit: "tokens", title: "tokens per request" });
            V.bars(out, [
              { l: "retrieval", v: 25, c: C.teal },
              { l: "prefill", v: pre, c: C.purple },
              { l: "decode (streamed)", v: dec, c: C.green }
            ], { unit: "ms", digits: 0 });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "RAG tuning is mostly prompt engineering for the GPU: fewer prefill tokens, more cache hits, and a second model to serve.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Cut prefill tokens", c: C.purple, items: ["Fewer, better chunks (rerank)", "Smaller chunk size", "FP8 weights → faster prefill (Q1)"], foot: "TTFT ∝ prefilled tokens" },
            { h: "Raise cache hits", c: C.green, items: ["Stable content first, question last", "Same doc order every time", "Cache-aware routing (D5)"], foot: "Cached tokens cost ~0" },
            { h: "Serve the extras", c: C.teal, items: ["Embedding model latency + batching", "Vector DB p99", "Long prompts can stall decode → chunked prefill (S3)"], foot: "Watch p99 TTFT, not mean" }
          ]);
          V.bars(box, [
            { l: "k=12 chunks, no cache", v: 25 + (1000 + 12 * 1024) / PF8 * 1000, c: C.red },
            { l: "rerank → k=5", v: 65 + (1000 + 5 * 1024) / PF8 * 1000, c: C.orange },
            { l: "k=5 + system cached", v: 65 + (200 + 5 * 1024) / PF8 * 1000, c: C.green }
          ], { unit: "ms TTFT", digits: 0 });
        }
      }
    ],
    quiz: [
      { q: "A RAG request has a 6,000-token prompt and a 150-token answer. What percent of tokens are prefill?", num: 97.56, tol: 0.01, unit: "%",
        why: "6,000 ÷ (6,000 + 150) = 0.9756 → ~97.6%." },
      { q: "k = 8 chunks × 512 tokens plus 1,000 tokens of system + question, on Llama-3-8B (128 KiB/token). KV for the prompt in MiB?", num: 637, tol: 0.01, unit: "MiB",
        why: "8 × 512 + 1,000 = 5,096 tokens × 128 KiB = 652,288 KiB ÷ 1,024 = 637 MiB." },
      { q: "Which prompt order lets two different questions over the same documents share the most KV?", opts: ["[question | system | docs]", "[system | docs | question]", "[docs | question | system]", "Order doesn't matter for prefix caching"], a: 1,
        why: "Prefix caching matches from the first token. Stable content first; the varying question last." },
      { q: "How do you cut RAG TTFT without new hardware?", opts: ["Raise max output tokens", "Retrieve fewer/shorter chunks, rerank, and order for prefix-cache hits", "Use a bigger embedding model", "Disable batching"], a: 1,
        why: "TTFT ≈ queue + prefill(prompt − cached). Fewer prefilled tokens and more cached tokens are the levers (plus FP8)." }
    ],
    build: {
      task: "A toy RAG pipeline: brute-force cosine search over random chunk vectors, then a TTFT / KV estimate for k chunks.",
      steps: [
        "Make 10,000 unit-length chunk vectors (dimension 384) with NumPy.",
        "Fake embed(): a deterministic unit vector from crc32(text).",
        "retrieve(): dot product with all chunks, argpartition for the top k, then sort.",
        "For k = 3, 5, 10, 20, print prompt tokens, prefill share, TTFT and KV per request on Llama-3-8B / H100."
      ],
      code: `import numpy as np, zlib, time
rng = np.random.default_rng(0)
D, N_CHUNKS, CHUNK_TOK = 384, 10_000, 512
docs = rng.standard_normal((N_CHUNKS, D)).astype(np.float32)
docs /= np.linalg.norm(docs, axis=1, keepdims=True)     # unit vectors: dot = cosine

def embed(text):                                         # stand-in for an embedding model
    v = np.random.default_rng(zlib.crc32(text.encode())).standard_normal(D).astype(np.float32)
    return v / np.linalg.norm(v)

def retrieve(q, k):
    scores = docs @ q                                    # brute-force vector search
    top = np.argpartition(-scores, k)[:k]
    return top[np.argsort(-scores[top])]

PREFILL_TOK_S = 989e12 * 0.5 / (2 * 8e9)                 # H100, 8B, ~50% MFU ≈ 30.9K tok/s
KV_PER_TOK = 128 * 1024                                  # Llama-3-8B, BF16
SYSTEM, QUESTION, ANSWER = 800, 200, 150

q = embed("how do I rotate my API key?")
for k in (3, 5, 10, 20):
    t = time.perf_counter(); ids = retrieve(q, k); search_ms = (time.perf_counter() - t) * 1e3
    prompt = SYSTEM + k * CHUNK_TOK + QUESTION
    ttft_ms = 10 + search_ms + prompt / PREFILL_TOK_S * 1e3     # 10 ms embed budget
    print(f"k={k:2}  prompt={prompt:6,}  prefill share={prompt / (prompt + ANSWER):.1%}  "
          f"TTFT~{ttft_ms:4.0f} ms  KV={prompt * KV_PER_TOK / 2**20:4.0f} MiB  top3={ids[:3].tolist()}")`,
      check: "k=5 prints prompt 3,560, prefill share ~96%, TTFT ~125 ms, KV 445 MiB. TTFT and KV grow linearly with k."
    },
    misc: [
      "RAG has two models to serve. The embedding model is small but sits on the critical path of every request; batch it, and keep it on a GPU or a fast CPU. Its p99 adds directly to TTFT.",
      "Chunk size is a quality–cost trade-off: small chunks retrieve precisely but lose context; large chunks carry more context but bloat the prompt. Many systems retrieve small chunks and then expand to their neighbours, which keeps k small.",
      "Long RAG prompts can hurt other users: a 12K-token prefill blocks decode steps for everyone in the batch unless the engine uses chunked prefill (S3) or prefill/decode disaggregation (D4). Watch TPOT p99 when RAG traffic grows.",
      "Prefix caching only helps content that repeats in the same position and order: the system prompt always, documents only when they are shared (FAQ, the same files across a multi-turn chat). Some systems also cache per-document KV and fuse it (CacheBlend-style), trading a little accuracy for big TTFT gains."
    ]
  };

  // ═══════════════════════════ X1 · RAII for GPU resources ═══════════════════════════
  L.X1 = {
    min: 40,
    goals: [
      "Show exactly what leaks when an exception escapes code that uses raw cudaMalloc/cudaFree",
      "Write a move-only DeviceBuffer<T> and unique_ptr deleters for streams, events and graphs",
      "Free device memory safely while kernels are still running on other streams",
      "Explain with numbers why engines use pools and caching allocators (X3, X7)"
    ],
    frames: [
      {
        t: "Raw handles leak on the error path",
        say: "Classic C-style CUDA code. Press ▶ and watch what happens when the kernel launch throws.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 220);
          codeLines(V, sv, 20, 30, ["void step() {", "  float* a; cudaMalloc(&a, 64 MB);", "  float* b; cudaMalloc(&b, 64 MB);",
            "  launch(a, b);          // throws!", "  cudaFree(b); cudaFree(a);", "}"], [1, 2, 3, 5][s],
          { w: 400, c: s >= 2 ? C.red : C.yellow, dimAfter: s === 3 ? 3 : null });
          if (s === 3) V.text(sv, 300, 126, "← skipped by the exception", { anchor: "start", size: 11, color: C.red });
          V.text(sv, 590, 20, "device memory", { size: 12, opacity: 0.8 });
          V.rbox(sv, 480, 40, 100, 56, "a", { c: s === 3 ? C.red : C.blue, sub: s === 3 ? "LEAKED" : "64 MB", on: s === 3 });
          if (s >= 1) V.rbox(sv, 600, 40, 100, 56, "b", { c: s === 3 ? C.red : C.blue, sub: s === 3 ? "LEAKED" : "64 MB", on: s === 3 });
          if (s >= 2) V.text(sv, 590, 130, s === 2 ? "exception propagates…" : "nobody owns a or b any more", { size: 12, color: C.red });
          if (s === 3) V.text(sv, 590, 160, "× 100 failed steps = 12.8 GB gone", { size: 13, weight: 700, color: C.red });
        }
      },
      {
        t: "RAII: the destructor is the cleanup",
        say: "Give every allocation an owner object. When the scope ends — normally or by exception — destructors run in reverse order.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 180);
          codeLines(V, sv, 20, 30, ["void step() {", "  DeviceBuffer<float> a(16M);   // 64 MB", "  DeviceBuffer<float> b(16M);   // 64 MB",
            "  launch(a, b);                 // throws!", "}   // unwinding: ~b() then ~a()"], [1, 2, 3, 4][s], { w: 420, c: s === 2 ? C.red : C.yellow });
          V.text(sv, 590, 20, "device memory", { size: 12, opacity: 0.8 });
          V.rbox(sv, 480, 40, 100, 56, "a", { c: s === 3 ? C.green : C.blue, sub: s === 3 ? "② freed" : "owned by a" });
          if (s >= 1) V.rbox(sv, 600, 40, 100, 56, "b", { c: s === 3 ? C.green : C.blue, sub: s === 3 ? "① freed" : "owned by b" });
          if (s === 3) V.text(sv, 590, 130, "0 bytes leaked ✓", { size: 13, weight: 700, color: C.green });
          if (s === 3) V.gantt(box, ["a lifetime", "b lifetime"], [
            { lane: 0, x: 1, w: 2.6, l: "a owns 64 MB", c: C.blue },
            { lane: 1, x: 2, w: 1.3, l: "b owns", c: C.purple }
          ], { T: 5, tick: 1, unit: "t", marks: [{ x: 3, l: "throw" }, { x: 3.6, l: "~a", c: C.green }] });
        }
      },
      {
        t: "Move-only: exactly one owner",
        say: "A copy would create two owners of one pointer → double cudaFree. So delete copy, and implement move (the old owner becomes empty).",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 210);
          V.rbox(sv, 40, 30, 200, 60, "DeviceBuffer A", { c: C.blue, sub: s === 2 ? "p_ = nullptr (empty)" : "p_ → 0x7f00…", dim: s === 2 });
          if (s >= 1) V.rbox(sv, 40, 130, 200, 60, "DeviceBuffer B", { c: s === 1 ? C.red : C.green, sub: s === 1 ? "B = A  (copy)" : "B = std::move(A)" });
          V.rbox(sv, 470, 80, 200, 60, "64 MB on GPU", { c: C.orange });
          if (s !== 2) V.arrow(sv, 240, 60, 468, 100, { c: C.blue });
          if (s >= 1) V.arrow(sv, 240, 160, 468, 120, { c: s === 1 ? C.red : C.green });
          V.text(sv, 360, 200, ["One owner → one cudaFree in ~A().",
            "Two owners → two cudaFree calls → crash or corrupt allocator. '= delete' makes this a compile error.",
            "Move steals the pointer and nulls the source. ~A() sees nullptr and does nothing."][s], { size: 12, color: s === 1 ? C.red : null });
        }
      },
      {
        t: "One pattern for every CUDA handle",
        say: "Memory, streams, events, graphs: each has a create and a destroy call. unique_ptr + a tiny deleter gives you RAII for all of them.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Device memory", c: C.blue, items: ["cudaMalloc / cudaFree", "cudaMallocAsync / cudaFreeAsync (stream-ordered)"], foot: "DeviceBuffer&lt;T&gt;" },
            { h: "Stream", c: C.green, items: ["cudaStreamCreate", "cudaStreamDestroy"], foot: "unique_ptr&lt;CUstream_st, StreamDel&gt;" },
            { h: "Event", c: C.orange, items: ["cudaEventCreate", "cudaEventDestroy"], foot: "unique_ptr&lt;CUevent_st, EventDel&gt;" },
            { h: "CUDA graph exec", c: C.purple, items: ["cudaGraphInstantiate", "cudaGraphExecDestroy"], foot: "unique_ptr&lt;CUgraphExec_st, …&gt;" }
          ]);
          V.code(box, "struct StreamDel { void operator()(cudaStream_t s) const noexcept { cudaStreamDestroy(s); } };\n" +
            "using Stream = std::unique_ptr<std::remove_pointer_t<cudaStream_t>, StreamDel>;\n\n" +
            "Stream make_stream() { cudaStream_t s; CUDA_CHECK(cudaStreamCreate(&s)); return Stream(s); }");
        }
      },
      {
        t: "Async trap: freeing while a kernel still runs",
        say: "Kernels run later than the host line that launched them. Freeing 'after' the launch in program order can be BEFORE the kernel in GPU time.",
        steps: 3,
        v: (box, s, V) => {
          const lanes = ["host", "stream A", "stream B"];
          const it = [{ lane: "host", x: 0, w: 0.4, l: "launch K", c: C.blue }, { lane: "stream B", x: 0.4, w: 5.6, l: "kernel K reads buf", c: C.blue }];
          let marks = [];
          if (s === 0) {
            it.push({ lane: "host", x: 0.5, w: 0.8, l: "freeAsync(A)", c: C.red },
              { lane: "stream A", x: 1.3, w: 0.4, c: C.red }, { lane: "stream A", x: 1.8, w: 2.2, l: "new tensor overwrites buf", c: C.red });
            marks = [{ x: 1.8, l: "K still reading → corrupt" }];
          } else if (s === 1) {
            it.push({ lane: "host", x: 0.5, w: 0.7, l: "record E", c: C.green }, { lane: "host", x: 1.3, w: 1.3, l: "wait(A, E) + free", c: C.green },
              { lane: "stream A", x: 2.6, w: 3.4, l: "waits for event E", c: C.gray, o: 0.4 }, { lane: "stream A", x: 6, w: 0.6, l: "free", c: C.green });
            marks = [{ x: 6, l: "E fires: safe", c: C.green }];
          } else {
            it.push({ lane: "host", x: 0.5, w: 5.5, l: "cudaFree(buf): host blocked, device synced", c: C.orange });
            marks = [{ x: 6, l: "returns", c: C.orange }];
          }
          V.gantt(box, lanes, it, { T: 8, tick: 1, unit: "ms", marks });
          V.callout(box, ["<b>Bug:</b> cudaFreeAsync on stream A doesn't know K on stream B still uses buf. The allocator hands it to the next tensor.",
            "<b>Fix:</b> record event E on B after K, make A wait on E, then free on A. Stream-ordered and safe.",
            "<b>Plain cudaFree</b> is safe here but synchronizes the device and blocks the host for the whole kernel. Never in the hot loop."][s], s === 0 ? "warn" : s === 1 ? "ok" : "key");
        }
      },
      {
        t: "Worked numbers: allocation churn",
        say: "A decode step that allocates 200 temporaries with raw cudaMalloc/cudaFree (~50 µs per pair) vs a caching allocator (~1 µs).",
        v: (box, s, V) => {
          V.bars(box, [
            { l: "GPU work per step", v: 10, c: C.blue },
            { l: "raw cudaMalloc+Free", v: 200 * 50 / 1000, c: C.red, note: "200 × 50 µs" },
            { l: "caching allocator", v: 200 * 1 / 1000, c: C.green, note: "200 × 1 µs" },
            { l: "fixed-size pool (X3)", v: 200 * 0.1 / 1000, c: C.teal, note: "200 × 0.1 µs" }
          ], { unit: "ms", digits: 2 });
          V.callout(box, "Raw: 10 ms of allocation per 10 ms step → step time doubles, throughput halves (and cudaFree may sync). This is why PyTorch has a caching allocator (X7) and engines pre-allocate KV pools (X3, M2).");
        }
      },
      {
        t: "Lab: what allocation churn costs",
        say: "Set allocations per step and their cost. Compare raw cudaMalloc/cudaFree against a caching allocator on one step's timeline.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "a", l: "Allocations per step", min: 0, max: 2000, step: 10, v: 200 },
            { id: "c", l: "cudaMalloc + cudaFree cost per pair", min: 5, max: 500, step: 5, v: 50, unit: "µs" },
            { id: "p", l: "Caching allocator cost per alloc", min: 0.1, max: 5, step: 0.1, v: 1, unit: "µs" },
            { id: "g", l: "GPU work per step", min: 1, max: 50, step: 1, v: 10, unit: "ms" }
          ], (x, out) => {
            const raw = x.a * x.c / 1000, pool = x.a * x.p / 1000;
            V.kv(out, [
              ["Raw allocation time per step", V.f(raw, 2) + " ms (" + V.f(100 * raw / (raw + x.g), 0) + "% of the step)"],
              ["Caching allocator time per step", V.f(pool, 2) + " ms"],
              ["Throughput raw vs cached", "<b>" + V.f(100 * x.g / (x.g + raw), 0) + "%</b> vs " + V.f(100 * x.g / (x.g + pool), 0) + "% of ideal"]
            ]);
            V.gantt(out, ["raw: CPU", "raw: GPU", "pool: CPU", "pool: GPU"], [
              { lane: 0, x: 0, w: raw, l: "malloc/free", c: C.red },
              { lane: 1, x: raw, w: x.g, l: "kernels", c: C.blue },
              { lane: 2, x: 0, w: pool, l: "pool", c: C.green },
              { lane: 3, x: pool, w: x.g, l: "kernels", c: C.blue }
            ], { T: x.g + Math.max(raw, pool), unit: "ms" });
            V.callout(out, "Worst case shown: allocation isn't overlapped with GPU work (cudaFree can synchronize). A pool turns per-step allocation into near-zero cost.", raw > x.g * 0.1 ? "warn" : "ok");
          });
        }
      },
      {
        t: "What engineers watch",
        say: "RAII is half the story. The other half: check every CUDA call, and never let a C++ exception cross a C boundary.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "cudaX(...)", s: "returns cudaError_t", c: C.blue },
            { l: "CUDA_CHECK", s: "error → string + file:line", c: C.orange },
            { l: "throw", s: "in normal C++ code", c: C.red },
            { l: "catch at boundary", s: "Python binding / C callback", c: C.green }
          ], s);
          V.steps(box, [
            "Check every call; async errors surface at the next sync, so also check after sync points.",
            "Error text first: cudaGetErrorString(e) plus #call, __FILE__, __LINE__.",
            "Destructors are noexcept: log a failed cudaFree, never throw from ~DeviceBuffer().",
            "Catch at the edge: an exception crossing a C API or a CUDA host callback is UB (or std::terminate)."
          ], s);
        }
      }
    ],
    quiz: [
      { q: "A step allocates 300 temporaries with cudaMalloc/cudaFree at ~40 µs per pair. CPU time spent on allocation per step, in ms?", num: 12, tol: 0.01, unit: "ms",
        why: "300 × 40 µs = 12,000 µs = 12 ms — more than a whole 10 ms decode step. Use a caching allocator or pool." },
      { q: "Why does DeviceBuffer delete its copy constructor?", opts: ["Copying GPU memory is slow", "Two objects would own one pointer and both would cudaFree it", "unique_ptr requires it", "To make it trivially copyable"], a: 1,
        why: "Ownership must be unique. Move transfers it and nulls the source; copy would double-free." },
      { q: "A kernel on stream B still reads buf. How do you free buf safely from stream A?", opts: ["cudaFreeAsync(buf, A) right away", "Record an event on B after the kernel, cudaStreamWaitEvent(A, E), then cudaFreeAsync on A", "delete[] buf", "Free it in another thread"], a: 1,
        why: "Stream-ordered free must be ordered after the last use. An event dependency (or freeing on stream B itself) does that without a device-wide sync." },
      { q: "DeviceBuffer a; then DeviceBuffer b; then an exception. Destructor order?", opts: ["~a then ~b", "~b then ~a", "Undefined", "Neither runs"], a: 1,
        why: "Stack unwinding destroys locals in reverse order of construction." }
    ],
    build: {
      task: "Write a move-only DeviceBuffer<T> in C++20 and prove it never leaks — on a CPU, using a fake cudaMalloc shim.",
      steps: [
        "Shim: cudaMalloc/cudaFree on top of malloc/free that count live allocations (g_live).",
        "DeviceBuffer<T>: ctor allocates (CUDA_CHECK), dtor frees, copy = delete, noexcept move ctor/assign with std::exchange.",
        "Tests: move ctor, move assign (old buffer freed), exception unwinding, std::vector growth.",
        "Build: g++ -std=c++20 -O1 x1.cpp && ./a.out. On a GPU box, delete the shim and #include <cuda_runtime.h>."
      ],
      code: `#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <stdexcept>
#include <type_traits>
#include <utility>
#include <vector>
// ---- fake CUDA shim (CPU only). On a GPU: #include <cuda_runtime.h> and delete these 4 lines.
using cudaError_t = int; constexpr cudaError_t cudaSuccess = 0; inline int g_live = 0;
cudaError_t cudaMalloc(void** p, size_t n) { *p = std::malloc(n); if (!*p) return 2; ++g_live; return cudaSuccess; }
cudaError_t cudaFree(void* p) { if (p) { std::free(p); --g_live; } return cudaSuccess; }
#define CUDA_CHECK(x) do { if (cudaError_t e_ = (x); e_ != cudaSuccess) throw std::runtime_error(#x); } while (0)

template <class T>
class DeviceBuffer {                                   // the single owner of n elements on the device
 public:
  DeviceBuffer() = default;
  explicit DeviceBuffer(size_t n) : n_(n) { CUDA_CHECK(cudaMalloc(reinterpret_cast<void**>(&p_), n * sizeof(T))); }
  ~DeviceBuffer() { reset(); }
  DeviceBuffer(const DeviceBuffer&) = delete;             // two owners would double-free
  DeviceBuffer& operator=(const DeviceBuffer&) = delete;
  DeviceBuffer(DeviceBuffer&& o) noexcept : p_(std::exchange(o.p_, nullptr)), n_(std::exchange(o.n_, 0)) {}
  DeviceBuffer& operator=(DeviceBuffer&& o) noexcept {
    if (this != &o) { reset(); p_ = std::exchange(o.p_, nullptr); n_ = std::exchange(o.n_, 0); }
    return *this;
  }
  void reset() noexcept { if (p_) (void)cudaFree(p_); p_ = nullptr; n_ = 0; }  // never throw here
  T* get() const noexcept { return p_; }
  size_t size() const noexcept { return n_; }
 private:
  T* p_ = nullptr; size_t n_ = 0;
};
static_assert(!std::is_copy_constructible_v<DeviceBuffer<float>>);
static_assert(std::is_nothrow_move_constructible_v<DeviceBuffer<float>>);

int main() {
  {
    DeviceBuffer<float> a(1024);           assert(g_live == 1);
    DeviceBuffer<float> b = std::move(a);  assert(!a.get() && b.size() == 1024 && g_live == 1);
    a = DeviceBuffer<float>(16);           assert(g_live == 2);
    b = std::move(a);                      assert(g_live == 1 && b.size() == 16);  // old b freed
  }
  assert(g_live == 0);
  try { DeviceBuffer<int> x(8), y(8); throw std::runtime_error("kernel launch failed"); } catch (const std::exception&) {}
  assert(g_live == 0);                     // both freed during unwinding
  std::vector<DeviceBuffer<float>> v;
  for (int i = 0; i < 100; ++i) v.emplace_back(64);   // growth uses the noexcept move
  assert(g_live == 100); v.clear(); assert(g_live == 0);
  std::puts("all RAII checks passed");
}`,
      check: "Prints 'all RAII checks passed' (compile without -DNDEBUG so asserts run). Try removing '= delete' and copying: the test or ASan (X4) catches the double free."
    },
    misc: [
      "cudaFree is not free: it may implicitly synchronize the device, which serializes every stream and blocks the host. That alone is a reason to never allocate/free in a decode loop. Stream-ordered allocation (cudaMallocAsync/cudaFreeAsync with a memory pool) avoids the sync and lets the driver reuse memory in stream order.",
      "Cross-stream lifetime is the hard part. A buffer used by several streams is only safe to free after an event recorded on every user stream. PyTorch solves this with tensor.record_stream(s): the caching allocator won't reuse the block until work queued on s completes.",
      "Exceptions vs error codes: inside your C++ engine, throwing from CUDA_CHECK is fine. At boundaries (pybind11 bindings, C callbacks like cudaLaunchHostFunc, NCCL callbacks) catch everything and convert to an error code or Python exception; an exception escaping a C frame is undefined behaviour.",
      "Sticky errors: after an illegal memory access the CUDA context is corrupted and every later call fails. RAII destructors will then see errors from cudaFree; log them, don't throw, and let the process restart (D8 covers failure handling)."
    ]
  };

  // ═══════════════════════════ X2 · Concurrency ═══════════════════════════
  // Simulates n threads each running k tasks: `w` units of private work, then `l` units holding one shared lock.
  function simLock(n, k, w, l) {
    const th = Array.from({ length: n }, () => ({ t: 0, left: k }));
    const items = [];
    let lockFree = 0, end = 0;
    for (;;) {
      let best = -1;
      th.forEach((x, i) => { if (x.left > 0 && (best < 0 || x.t + w < th[best].t + w)) best = i; });
      if (best < 0) break;
      const x = th[best], ready = x.t + w, start = l > 0 ? Math.max(ready, lockFree) : ready;
      if (w > 0) items.push({ lane: best, x: x.t, w, c: C.blue });
      if (start > ready) items.push({ lane: best, x: ready, w: start - ready, c: C.red, o: 0.45 });
      if (l > 0) items.push({ lane: best, x: start, w: l, c: C.orange });
      lockFree = start + l; x.t = start + l; x.left--; end = Math.max(end, x.t);
    }
    return { items, end };
  }

  L.X2 = {
    min: 50,
    goals: [
      "Draw how API threads, queues and a single-threaded engine loop fit together",
      "Implement a bounded MPMC queue with a mutex and two condition variables",
      "Predict when a lock caps throughput (Amdahl) and spot false sharing",
      "Explain release/acquire ordering with a picture"
    ],
    frames: [
      {
        t: "The shape of a serving process",
        say: "Concurrency lives at the edges. The core loop that drives the GPU is one thread with no locks on its hot state.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Clients", s: "HTTP / gRPC", c: C.gray },
            { l: "API threads ×N", s: "parse, tokenize", c: C.blue },
            { l: "Input queue", s: "MPMC, bounded", c: C.orange },
            { l: "Engine loop ×1", s: "schedule → GPU step", c: C.purple },
            { l: "Output queue", s: "tokens per request", c: C.orange },
            { l: "Streamers", s: "SSE back to clients", c: C.green }
          ], s);
          V.callout(box, "<b>" + (s + 1) + "/6.</b> " + [
            "Thousands of connections arrive concurrently.",
            "A pool of threads (or async tasks, X6) handles I/O. They never touch scheduler state directly.",
            "They hand requests over through a queue: many producers, one or more consumers.",
            "One thread owns batches, KV blocks and the GPU. Deterministic, lock-free by construction.",
            "Results go back through another queue, so the loop never blocks on a slow client.",
            "Streamer threads push tokens out. A slow client fills its own buffer, not the loop's."][s]);
        }
      },
      {
        t: "Bounded queue: block when full, wake when ready",
        say: "A mutex protects the deque. Two condition variables: producers wait on not_full, consumers wait on not_empty.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 200);
          const fill = [3, 8, 0][s];
          ["P1", "P2", "P3"].forEach((p, i) => {
            V.rbox(sv, 20, 20 + i * 58, 90, 44, p, { c: C.blue, sub: s === 1 ? "waits: not_full" : "push()" });
            V.arrow(sv, 112, 42 + i * 58, 196, 100, { c: s === 1 ? C.red : C.blue, dash: s === 1 });
          });
          for (let i = 0; i < 8; i++) {
            const r = V.s(sv, "rect", { x: 200 + i * 42, y: 78, width: 38, height: 44, rx: 4 });
            r.style.cssText = "fill:" + (i < fill ? C.orange : "currentColor") + ";fill-opacity:" + (i < fill ? 0.7 : 0.06) + ";stroke:" + C.orange;
          }
          V.text(sv, 368, 140, "capacity 8 · size " + fill, { size: 12 });
          V.arrow(sv, 540, 100, 588, 100, { c: s === 2 ? C.red : C.purple, dash: s === 2 });
          V.rbox(sv, 590, 72, 120, 56, "Engine loop", { c: C.purple, sub: s === 2 ? "waits: not_empty" : "pop()" });
          V.text(sv, 360, 180, ["Normal: push wakes one consumer (notify_one on not_empty).",
            "Full: producers sleep. This is backpressure (S4) — memory can't grow without bound.",
            "Empty: the consumer sleeps instead of spinning. A push wakes it."][s], { size: 12, color: s ? C.red : null });
        }
      },
      {
        t: "A thread pool, and what a shared lock does to it",
        say: "4 threads × 4 tasks. Blue = private work, orange = holding the shared lock, red = waiting for it.",
        steps: 2,
        v: (box, s, V) => {
          const r = s === 0 ? simLock(4, 4, 3, 0) : simLock(4, 4, 2, 1);
          V.gantt(box, ["T1", "T2", "T3", "T4"], r.items, { T: 20, tick: 2, unit: "µs" });
          V.callout(box, s === 0
            ? "No shared state: 16 tasks finish in <b>" + V.f(r.end) + " µs</b>. 4 threads ≈ 4× one thread."
            : "Each task holds the lock 1 of 3 µs. Only one thread can be orange at a time, so the lock runs ~100% busy: 16 tasks take <b>" + V.f(r.end) + " µs</b>. Adding threads won't help.", s ? "warn" : "ok");
        }
      },
      {
        t: "Amdahl's wall: the lock is the serial part",
        say: "Task = 100 µs, of which 10 µs holds a lock. Throughput ≤ threads ÷ 100 µs AND ≤ 1 ÷ 10 µs.",
        v: (box, s, V) => {
          V.bars(box, [1, 2, 4, 8, 16, 32].map(n => {
            const thr = Math.min(n / 100e-6, 1 / 10e-6);
            return { l: n + " threads", v: thr / 1000, c: n / 100e-6 > 1 / 10e-6 ? C.red : C.green, note: n >= 10 ? "lock-bound" : "" };
          }), { unit: "K tasks/s", digits: 0 });
          V.callout(box, "Beyond 10 threads the lock is 100% busy: <b>100K tasks/s</b> max. Fix the serial part (shorter critical section, sharding, per-thread queues), not the thread count.");
        }
      },
      {
        t: "Memory ordering: release → acquire",
        say: "Thread A writes data, then sets a flag with release. Thread B reads the flag with acquire. If B sees the flag, it sees the data.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 210);
          V.text(sv, 60, 50, "Thread A", { size: 13, weight: 700 });
          V.text(sv, 60, 150, "Thread B", { size: 13, weight: 700 });
          V.rbox(sv, 120, 25, 170, 50, "data = 42", { c: C.blue, on: s === 0 });
          V.rbox(sv, 320, 25, 260, 50, "ready.store(true, release)", { c: C.green, dim: s < 1, fs: 12 });
          V.rbox(sv, 320, 125, 260, 50, "while (!ready.load(acquire))", { c: C.green, dim: s < 1, fs: 12 });
          V.rbox(sv, 600, 125, 110, 50, "use(data)", { c: C.blue, dim: s < 2, sub: s >= 2 ? "sees 42 ✓" : "" });
          V.arrow(sv, 290, 50, 318, 50, { c: C.gray });
          if (s >= 1) V.arrow(sv, 450, 77, 450, 122, { c: C.green, label: "synchronizes-with" });
          if (s >= 2) V.arrow(sv, 580, 150, 598, 150, { c: C.gray });
          V.text(sv, 360, 198, ["Writes before the release store…", "…become visible to whoever reads that store with acquire…",
            "…so 'happens-before' carries data = 42 to B. With relaxed, B could see ready but old data."][s], { size: 12 });
        }
      },
      {
        t: "False sharing: two atomics, one cache line",
        say: "Cores move memory in 64-byte lines. Two counters in one line, written by two cores, bounce the line back and forth.",
        steps: 2,
        v: (box, s, V) => {
          const pos = s === 0 ? { "0,0": "A", "0,1": "B" } : { "0,0": "A", "1,0": "B" };
          V.grid(box, 2, 8, (r, c) => {
            const k = pos[r + "," + c];
            if (k) return { t: k, c: k === "A" ? C.blue : C.purple, b: s === 0 ? C.red : C.green };
            return s === 1 && c > 0 ? { t: "pad", c: C.gray, o: 0.3 } : { o: 0.5 };
          }, { rowLabels: ["cache line 0", "cache line 1"], colLabels: ["+0", "+8", "+16", "+24", "+32", "+40", "+48", "+56"], cell: 46,
            caption: "each cell = 8 bytes · core 0 increments A, core 1 increments B" });
          V.callout(box, s === 0
            ? "Same line: every write invalidates the other core's copy. Throughput can drop several-fold though the threads share nothing logically."
            : "<code>struct alignas(64) Counter { std::atomic&lt;long&gt; v; };</code> — each counter owns its line. No ping-pong.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: threads, task time and lock hold time",
        say: "Throughput bound = min(threads you can run ÷ task time, 1 ÷ lock time). The gantt simulates 5 tasks per thread.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "w", l: "Worker threads", min: 1, max: 32, step: 1, v: 8 },
            { id: "t", l: "Task time (total)", min: 1, max: 1000, step: 1, v: 100, unit: "µs" },
            { id: "l", l: "Lock held per task", min: 0, max: 200, step: 1, v: 10, unit: "µs" },
            { id: "c", l: "CPU cores", min: 1, max: 64, step: 1, v: 16 }
          ], (x, out) => {
            const lk = Math.min(x.l, x.t);
            const thrOf = n => { const par = Math.min(n, x.c) / x.t; return lk > 0 ? Math.min(par, 1 / lk) : par; };
            const thr = thrOf(x.w) * 1e6, one = thrOf(1) * 1e6;
            const lockBound = lk > 0 && Math.min(x.w, x.c) / x.t >= 1 / lk;
            V.kv(out, [
              ["Throughput bound", "<b>" + V.f(thr / 1000, 1) + "K tasks/s</b> (" + V.f(thr / one, 1) + "× one thread)"],
              ["Lock utilization", V.f(100 * thr * lk / 1e6, 0) + "%"],
              ["Bottleneck", lockBound ? "the lock (serial section)" : x.w > x.c ? "CPU cores" : "worker count"],
              ["Max useful threads", lk > 0 ? V.f(Math.min(x.c, x.t / lk), 1) : V.f(x.c) + " (cores)"]
            ]);
            V.bars(out, [1, 2, 4, 8, 16, 32].map(n => ({ l: n + " threads", v: thrOf(n) * 1e6 / 1000, c: n === x.w ? C.yellow : C.blue })), { unit: "K/s", digits: 1 });
            const n = Math.min(x.w, x.c, 6), r = simLock(n, 5, x.t - lk, lk);
            V.gantt(out, Array.from({ length: n }, (_, i) => "T" + (i + 1)), r.items, { T: r.end, unit: "µs" });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Rules that keep a serving engine fast and correct under load.",
        v: (box, s, V) => {
          V.cmp(box, [
            { h: "Hot path", c: C.purple, items: ["One owner thread for scheduler state", "No locks, no allocation, no syscalls per token", "Batch queue drains: pop all, not one"], foot: "Message passing > shared state" },
            { h: "Queues", c: C.orange, items: ["Bounded → backpressure (S4)", "Export queue depth + wait time (P3)", "Lock-free SPSC/MPMC rings when the mutex shows up in profiles"], foot: "Depth is your earliest alarm" },
            { h: "Correctness", c: C.green, items: ["TSan in CI (X4)", "Default to seq_cst; use acquire/release only with a reason", "alignas(64) hot atomics"], foot: "Prove races absent, don't hope" }
          ]);
          V.gantt(box, ["API threads", "engine loop", "GPU"], [
            { lane: 0, x: 0, w: 3, l: "parse+tokenize", c: C.blue }, { lane: 0, x: 3.5, w: 3, l: "parse+tokenize", c: C.blue },
            { lane: 1, x: 0, w: 0.6, l: "sched", c: C.purple }, { lane: 1, x: 2.6, w: 0.6, l: "sched", c: C.purple }, { lane: 1, x: 5.2, w: 0.6, l: "sched", c: C.purple },
            { lane: 2, x: 0.6, w: 2, l: "step", c: C.green }, { lane: 2, x: 3.2, w: 2, l: "step", c: C.green }, { lane: 2, x: 5.8, w: 2, l: "step", c: C.green }
          ], { T: 8, unit: "ms", tick: 1 });
        }
      }
    ],
    quiz: [
      { q: "Each task holds a global mutex for 5 µs. What is the maximum task throughput, no matter how many threads (tasks/s)?", num: 200000, tol: 0.01, unit: "tasks/s",
        why: "Only one thread can hold the lock at a time: 1 ÷ 5 µs = 200,000 tasks/s." },
      { q: "Thread A: data = 42; flag.store(1, release). Thread B: if (flag.load(acquire) == 1) read data. What does B read?", opts: ["Maybe 0 or 42", "Always 42", "Undefined: needs a mutex", "Always 0"], a: 1,
        why: "Release/acquire on the same atomic makes A's earlier writes happen-before B's later reads." },
      { q: "Two threads increment two different std::atomic<long> that sit next to each other in a struct. It's slow. Why?", opts: ["Atomics are always slow", "False sharing: same 64-byte cache line", "The GIL", "Memory leak"], a: 1,
        why: "The line ping-pongs between cores. Pad/align each to 64 bytes." },
      { q: "Why do serving engines keep the core scheduling loop single-threaded?", opts: ["Python can't use threads", "Deterministic scheduling with no locks on hot state; concurrency at the edges via queues", "GPUs accept only one thread", "To save memory"], a: 1,
        why: "One owner of batch/KV state means no lock contention or races on the hot path." }
    ],
    build: {
      task: "Write a bounded MPMC queue in C++20 (mutex + two condition variables) and test it with 4 producers and 4 consumers.",
      steps: [
        "push(): wait on not_full until size < cap or closed; push; unlock; notify_one(not_empty).",
        "pop(): wait on not_empty until non-empty or closed; return std::nullopt when closed and drained.",
        "close(): set flag under the lock, then notify_all on both condition variables.",
        "Test: 4 producers push 0…399,999 (disjoint ranges); 4 consumers sum. Check count and sum = n(n−1)/2."
      ],
      code: `#include <atomic>
#include <cassert>
#include <condition_variable>
#include <cstdio>
#include <deque>
#include <mutex>
#include <optional>
#include <thread>
#include <vector>
template <class T>
class BoundedQueue {
 public:
  explicit BoundedQueue(size_t cap) : cap_(cap) {}
  bool push(T v) {                                   // blocks while full; false if closed
    std::unique_lock lk(m_);
    not_full_.wait(lk, [&] { return q_.size() < cap_ || closed_; });
    if (closed_) return false;
    q_.push_back(std::move(v));
    lk.unlock(); not_empty_.notify_one();             // notify after unlock: shorter hold
    return true;
  }
  std::optional<T> pop() {                           // nullopt once closed AND drained
    std::unique_lock lk(m_);
    not_empty_.wait(lk, [&] { return !q_.empty() || closed_; });
    if (q_.empty()) return std::nullopt;
    T v = std::move(q_.front()); q_.pop_front();
    lk.unlock(); not_full_.notify_one();
    return v;
  }
  void close() { { std::lock_guard lk(m_); closed_ = true; } not_full_.notify_all(); not_empty_.notify_all(); }
 private:
  std::mutex m_; std::condition_variable not_full_, not_empty_;
  std::deque<T> q_; size_t cap_; bool closed_ = false;
};

int main() {
  constexpr long long P = 4, C = 4, N = 100000;      // N items per producer
  BoundedQueue<long long> q(64);
  std::atomic<long long> sum{0}, count{0};
  {
    std::vector<std::jthread> cons, prods;
    for (int c = 0; c < C; ++c) cons.emplace_back([&] { while (auto v = q.pop()) { sum += *v; ++count; } });
    for (int p = 0; p < P; ++p) prods.emplace_back([&, p] { for (long long i = 0; i < N; ++i) q.push(p * N + i); });
    for (auto& t : prods) t.join();
    q.close();                                       // consumers drain, then exit; jthreads join here
  }
  const long long n = P * N, expect = n * (n - 1) / 2;
  std::printf("items %lld  sum %lld  expected %lld\\n", count.load(), sum.load(), expect);
  assert(count == n && sum == expect); std::puts("MPMC queue OK");
}`,
      check: "Prints items 400000, sum 79999800000 = expected, then 'MPMC queue OK'. Build with -fsanitize=thread (X4): no reports."
    },
    misc: [
      "Why notify after unlocking: if you notify while holding the mutex, the woken thread runs, immediately blocks on the mutex you still hold, and sleeps again ('hurry up and wait'). Unlock first, then notify. Always wait with a predicate: condition variables can wake spuriously.",
      "Lock-free is not automatically faster. A well-designed mutex queue does ~10–50 M ops/s uncontended. Go lock-free (SPSC ring with acquire/release head/tail indices, or a bounded MPMC like Vyukov's) only when a profile shows the mutex as the bottleneck. SPSC rings are simple and are exactly what engines use between one producer thread and the loop.",
      "Memory orders in one line each: relaxed = atomicity only; release (store) = earlier writes can't move after it; acquire (load) = later reads can't move before it; seq_cst = acquire/release plus one global order of all seq_cst ops. x86 is strongly ordered in hardware, so missing acquire/release often 'works' there and breaks on ARM (Grace, Graviton) — or when the compiler reorders.",
      "Amdahl in one formula: speedup(N) = 1 ÷ (s + (1 − s)/N), where s is the serial fraction. With s = 10% the limit is 10× no matter how many threads. The lab's lock bound is the throughput form of the same idea."
    ]
  };

  // ═══════════════════════════ X6 · Production Python ═══════════════════════════
  function flame(V, box, rows, title) {
    const sv = V.svg(box, 720, 40 + rows.length * 30);
    V.text(sv, 360, 14, title, { size: 12, opacity: 0.8 });
    rows.forEach((row, d) => {
      const y = 20 + (rows.length - 1 - d) * 30;
      row.forEach(f => V.rbox(sv, 10 + f[1] * 7, y, Math.max(4, f[2] * 7 - 2), 26, f[2] >= 9 ? f[0] : "", { c: f[3] || C.orange, r: 3, fs: 11, on: f[3] === C.red }));
    });
    return sv;
  }

  L.X6 = {
    min: 45,
    goals: [
      "Explain why one blocking call in asyncio delays every stream",
      "Know when threads help under the GIL and when you need processes",
      "Estimate event-loop utilization and lag from request rate × CPU ms per request",
      "Find the blocker with py-spy and move it off the loop"
    ],
    frames: [
      {
        t: "Where Python sits in an engine",
        say: "The API server and scheduler are Python around C++/CUDA. vLLM V1 splits them into two processes so Python work never starves the GPU loop.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Client", s: "HTTP / SSE", c: C.gray },
            { l: "API process", s: "asyncio: tokenize, stream", c: C.blue },
            { l: "ZMQ / shm", s: "message passing", c: C.orange },
            { l: "Engine-core process", s: "scheduler loop", c: C.purple },
            { l: "GPU", s: "CUDA kernels", c: C.green }
          ], s);
          V.callout(box, "<b>" + (s + 1) + "/5.</b> " + [
            "Thousands of open streaming connections.",
            "One event loop handles all of them: parse, tokenize, detokenize, send SSE chunks (S8).",
            "Requests and outputs cross a process boundary: no shared GIL, no shared event loop.",
            "A tight Python loop: schedule → launch step → collect tokens. Any stall here idles the GPU.",
            "The GPU only stays busy if both Python processes keep up."][s]);
        }
      },
      {
        t: "The event loop: one thread taking turns",
        say: "asyncio is cooperative. A task runs until it hits await; then the loop runs the next ready task. Nothing runs in parallel.",
        steps: 2,
        v: (box, s, V) => {
          const items = [], lanes = s ? ["loop thread", "stream A", "stream B", "stream C"] : ["loop thread"];
          const col = [C.blue, C.purple, C.green];
          [0, 10, 20].forEach(t0 => ["A", "B", "C"].forEach((n, i) => {
            const x = t0 + i * 0.8;
            items.push({ lane: 0, x, w: 0.7, l: n, c: col[i] });
            if (s) items.push({ lane: i + 1, x: x + 0.7, w: 10 - 0.7, l: "await next token", c: C.gray, o: 0.3 });
          }));
          V.gantt(box, lanes, items, { T: 30, tick: 5, unit: "ms" });
          V.callout(box, s ? "Each stream spends ~93% of its time awaiting. The loop is idle most of the time — plenty of headroom, as long as every slice stays short."
            : "Every 10 ms a token arrives for each stream; the loop sends it in a ~0.7 ms slice. Slices are sequential on ONE thread.");
        }
      },
      {
        t: "One blocking call stalls every stream",
        say: "At 12 ms a handler tokenizes a huge prompt synchronously (25 ms). Press ▶ to see the damage, then the fix.",
        steps: 3,
        v: (box, s, V) => {
          const items = [], col = [C.blue, C.purple, C.green];
          const slice = (t0, late) => ["A", "B", "C"].forEach((n, i) => items.push({ lane: 0, x: t0 + i * 0.8, w: 0.7, l: n, c: col[i], o: late ? 1 : 0.75 }));
          slice(0); slice(10);
          let marks = [];
          if (s === 0) { slice(20); slice(30); slice(40); }
          if (s === 1) {
            items.push({ lane: 0, x: 12, w: 25, l: "tokenizer.encode(huge) — blocking", c: C.red });
            slice(37, true); slice(40);
            marks = [{ x: 20, l: "tokens due" }, { x: 37, l: "sent 17 ms late" }];
          }
          if (s === 2) {
            items.push({ lane: 0, x: 12, w: 0.4, c: C.orange }, { lane: 1, x: 12.4, w: 25, l: "tokenize in executor (process pool)", c: C.orange });
            slice(20); slice(30); slice(40);
            marks = [{ x: 12, l: "await run_in_executor", c: C.orange }];
          }
          V.gantt(box, ["loop thread", "executor"], items, { T: 50, tick: 5, unit: "ms", marks });
          V.callout(box, ["Normal: every stream gets its token on time.",
            "One synchronous 25 ms call: <b>every</b> stream freezes. Other culprits: requests.get, time.sleep, big json.dumps, a sync DB driver.",
            "<code>await loop.run_in_executor(pool, encode, text)</code>: the loop keeps serving while a worker does the CPU work."][s], s === 1 ? "warn" : s === 2 ? "ok" : "key");
        }
      },
      {
        t: "The GIL: threads don't add CPU for Python code",
        say: "4 threads each need 10 ms of pure-Python CPU. Only the thread holding the GIL runs bytecode. 4 processes really run in parallel.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          if (s === 0) for (let k = 0; k < 8; k++) items.push({ lane: k % 4, x: k * 5, w: 5, l: "runs", c: C.blue });
          else for (let i = 0; i < 4; i++) items.push({ lane: i, x: 0, w: 10, l: "runs", c: C.green });
          V.gantt(box, s ? ["process 1", "process 2", "process 3", "process 4"] : ["thread 1", "thread 2", "thread 3", "thread 4"], items,
            { T: 45, tick: 5, unit: "ms", marks: [{ x: s ? 10 : 40, l: s ? "done: 10 ms" : "done: 40 ms", c: s ? C.green : C.red }] });
          V.callout(box, s ? "Processes: separate interpreters, separate GILs → 4× faster. Cost: pickling data across, more memory."
            : "Threads take turns (switch interval 5 ms). Total = 40 ms, same as one thread. Threads DO help when the work releases the GIL: I/O, NumPy, Rust tokenizers, CUDA calls.", s ? "ok" : "warn");
        }
      },
      {
        t: "Worked example: detokenizing 256 streams",
        say: "256 streams × 50 µs detokenize = 12.8 ms of Python per step. The decode step on the GPU is 10 ms.",
        steps: 2,
        v: (box, s, V) => {
          const items = [];
          if (s === 0) {
            for (let k = 0; k < 2; k++) {
              const t = k * 23.8;
              items.push({ lane: 0, x: t, w: 12.8, l: "detok 256 × 50 µs", c: C.red }, { lane: 0, x: t + 12.8, w: 1, c: C.purple },
                { lane: 1, x: t + 13.8, w: 10, l: "decode step", c: C.green });
            }
          } else {
            for (let k = 0; k < 4; k++) {
              items.push({ lane: 0, x: k * 11, w: 1, c: C.purple }, { lane: 1, x: k * 11 + 1, w: 10, l: "decode step", c: C.green });
              if (k < 3) [2, 3].forEach(ln => items.push({ lane: ln, x: k * 11 + 11, w: 6.4, l: "detok 128", c: C.orange }));
            }
          }
          V.gantt(box, s ? ["engine loop", "GPU", "API proc 1", "API proc 2"] : ["engine loop", "GPU"], items, { T: 48, tick: 4, unit: "ms" });
          V.bars(box, [
            { l: "one loop does it all", v: 23.8, c: C.red, note: "GPU busy " + V.f(1000 / 23.8, 0) + "%" },
            { l: "detok in 2 API processes", v: 11, c: C.green, note: "GPU busy " + V.f(1000 / 11, 0) + "%" }
          ], { unit: "ms per step", digits: 1 });
          V.callout(box, s ? "Split processes: the engine loop only schedules (~1 ms); 2 API processes detokenize 128 streams each (6.4 ms) while the GPU runs → 2.2× more tokens/s."
            : "Same loop: the GPU waits 13.8 ms for Python every step. 10 ms of work per 23.8 ms → <b>42% busy</b>.", s ? "ok" : "warn");
        }
      },
      {
        t: "Lab: event-loop utilization and lag",
        say: "Requests per second × CPU ms each on the loop = utilization. As it nears 100%, every stream's lag explodes. Try offloading.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "r", l: "Request rate", min: 1, max: 2000, step: 1, v: 200, unit: "req/s" },
            { id: "c", l: "CPU per request (tokenize + detok + JSON)", min: 0.05, max: 20, step: 0.05, v: 2, unit: "ms" },
            { id: "m", l: "Where the CPU work runs", v: "loop", opts: [["loop", "on the event loop"], ["exec", "process-pool executor"]] },
            { id: "w", l: "Executor processes", min: 1, max: 32, step: 1, v: 4 }
          ], (x, out) => {
            const S = x.m === "loop" ? x.c : 0.05;
            const rho = x.r * S / 1000, rhoW = x.r * x.c / 1000 / x.w;
            const lag = rho < 1 ? S * rho / (1 - rho) : null;
            const reqLat = x.m === "loop" ? (lag == null ? null : S + lag) : (rhoW < 1 ? x.c + x.c * rhoW / (1 - rhoW) : null);
            const show = v => v == null ? "<b style='color:#eb5757'>overloaded — backlog grows forever</b>" : V.f(v, 2) + " ms";
            V.kv(out, [
              ["Loop utilization", V.f(100 * rho, 0) + "%"],
              ["Extra lag every stream sees (M/M/1 wait)", show(lag)],
              ["Executor utilization (per process)", x.m === "exec" ? V.f(100 * rhoW, 0) + "%" : "not used"],
              ["CPU latency per request", show(reqLat)]
            ]);
            V.mem(out, [{ l: "loop busy", v: 100 * rho, c: rho < 0.7 ? C.green : rho < 1 ? C.orange : C.red }], 100, { unit: "%", title: "event loop (one thread)" });
            if (x.m === "exec") V.mem(out, [{ l: "pool busy", v: 100 * rhoW, c: rhoW < 0.7 ? C.green : rhoW < 1 ? C.orange : C.red }], 100, { unit: "%", title: x.w + " executor processes (average)" });
            V.bars(out, [
              { l: "stream lag", v: lag == null ? 1000 : Math.min(lag, 1000), c: lag == null ? C.red : C.blue, note: lag == null ? "overloaded" : "" },
              { l: "request CPU latency", v: reqLat == null ? 1000 : Math.min(reqLat, 1000), c: reqLat == null ? C.red : C.purple, note: reqLat == null ? "overloaded" : "" }
            ], { unit: "ms", digits: 2, max: Math.max(5, Math.min(1000, Math.max(lag || 1000, reqLat || 1000))) });
          });
        }
      },
      {
        t: "Find the blocker: py-spy flame graph",
        say: "py-spy samples a live process without code changes. Width = share of time. Look for wide CPU frames under the event loop.",
        steps: 2,
        v: (box, s, V) => {
          const rows = s === 0
            ? [[["asyncio run_forever", 0, 100, C.gray]], [["_run_once", 0, 100, C.gray]],
              [["handle_request", 0, 72, C.blue], ["stream_tokens", 72, 18, C.green], ["select (idle)", 90, 10, C.gray]],
              [["tokenizer.encode", 0, 62, C.red], ["json", 62, 10], ["detokenize", 72, 15]]]
            : [[["asyncio run_forever", 0, 100, C.gray]], [["_run_once", 0, 100, C.gray]],
              [["handle", 0, 6, C.blue], ["stream_tokens", 6, 34, C.green], ["select (idle)", 40, 60, C.gray]],
              [["detokenize", 6, 28]]];
          flame(V, box, rows, s === 0 ? "API process — before (loop 90% busy)" : "API process — after: encode moved to a process pool (loop 40% busy)");
          V.code(box, "py-spy top --pid 4242                # live view\npy-spy record -o flame.svg --pid 4242\nPYTHONASYNCIODEBUG=1  →  'Executing <Task …> took 0.025 seconds'");
        }
      },
      {
        t: "What engineers watch: cancellation and backpressure",
        say: "When a client disconnects, the server must stop generating and free its KV. Otherwise the GPU keeps working for nobody.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Client disconnects", s: "TCP closed", c: C.gray },
            { l: "task.cancel()", s: "CancelledError at await", c: C.orange },
            { l: "engine.abort(id)", s: "in finally:", c: C.red },
            { l: "KV blocks freed", s: "slot for the next request", c: C.green }
          ], s);
          V.code(box, "async def stream(req):\n    q = asyncio.Queue(maxsize=64)          # per-stream backpressure\n    rid = engine.add(req, q)\n" +
            "    try:\n        while (tok := await q.get()) is not None:\n            yield tok\n    finally:                                # runs on disconnect too\n        engine.abort(rid)");
        }
      }
    ],
    quiz: [
      { q: "The scheduler loop detokenizes 256 streams at 50 µs each, every step. How many ms of Python is that per step?", num: 12.8, tol: 0.01, unit: "ms",
        why: "256 × 50 µs = 12,800 µs = 12.8 ms — longer than a 10 ms decode step, so the GPU idles." },
      { q: "400 requests/s, each costing 2 ms of CPU on the event loop. Loop utilization in %?", num: 80, tol: 0.01, unit: "%",
        why: "400 × 2 ms = 800 ms of work per second = 80%. Queueing lag ≈ 2 × 0.8/0.2 = 8 ms extra on every stream." },
      { q: "You run pure-Python CPU work in 8 threads on 8 cores. Speedup?", opts: ["~8×", "~1×", "~4×", "Negative always"], a: 1,
        why: "The GIL lets one thread run bytecode at a time. Use processes, or code that releases the GIL." },
      { q: "Why does vLLM V1 run the API server and engine core as separate processes?", opts: ["To use less memory", "So API-side Python (HTTP, tokenize, detokenize) never blocks the loop feeding the GPU", "Because asyncio can't do HTTP", "For security isolation only"], a: 1,
        why: "Separate processes don't share a GIL or an event loop, so CPU work overlaps GPU steps." }
    ],
    build: {
      task: "Measure what a blocking call does to 8 streaming tasks, then fix it with run_in_executor (stdlib only).",
      steps: [
        "Start 8 'streamer' tasks that wake every 10 ms and record how late each wake-up is.",
        "Handler A calls a blocking 200 ms function directly on the loop.",
        "Handler B awaits loop.run_in_executor(None, fn) instead.",
        "Print the handler time and the worst/mean lag of the streams for both."
      ],
      code: `import asyncio, time

def tokenize_huge_prompt():
    time.sleep(0.2)          # stands in for 200 ms of blocking work (sync I/O, big tokenize)

async def streamer(lags, stop):
    while not stop.is_set():
        t = time.perf_counter()
        await asyncio.sleep(0.010)                      # "next token every 10 ms"
        lags.append(time.perf_counter() - t - 0.010)    # how late did we wake up?

async def handler(mode):
    if mode == "blocking":
        tokenize_huge_prompt()                          # runs ON the loop: everyone stalls
    else:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(None, tokenize_huge_prompt)   # loop stays free

async def run(mode):
    lags, stop = [], asyncio.Event()
    tasks = [asyncio.create_task(streamer(lags, stop)) for _ in range(8)]
    await asyncio.sleep(0.05)
    t = time.perf_counter()
    await handler(mode)
    took = time.perf_counter() - t
    await asyncio.sleep(0.05)
    stop.set()
    await asyncio.gather(*tasks)
    print(f"{mode:9}: handler {took * 1e3:4.0f} ms | worst lag {max(lags) * 1e3:6.1f} ms"
          f" | mean lag {sum(lags) / len(lags) * 1e3:5.1f} ms")

asyncio.run(run("blocking"))
asyncio.run(run("executor"))`,
      check: "'blocking' shows a worst lag of ~200 ms; 'executor' shows only timer jitter (a few ms; up to ~20 ms on Windows). time.sleep releases the GIL, so a thread pool works here; for pure-Python CPU work use a ProcessPoolExecutor."
    },
    misc: [
      "Event-loop lag is the key metric: schedule a callback every 100 ms and record how late it fires. Export p99 lag as a metric (P3). If it exceeds a few ms, something is blocking. asyncio debug mode (PYTHONASYNCIODEBUG=1 or loop.slow_callback_duration) logs every callback slower than the threshold.",
      "The GIL is released by C code that opts in: NumPy kernels, HF tokenizers (Rust), most I/O, and CUDA launches inside PyTorch. So thread pools are fine for those. Pure-Python loops (custom detokenization, JSON building, logits processors written in Python) need processes. Free-threaded CPython (3.13t+) removes the GIL, but many C extensions aren't ready yet.",
      "uvloop is a drop-in event loop (libuv-based) that makes asyncio's own overhead 2–4× lower; it does not fix your blocking calls. orjson/msgspec make JSON cheaper. Neither replaces moving CPU work off the loop.",
      "Backpressure: a per-stream asyncio.Queue(maxsize) stops a slow client from buffering unbounded tokens in memory. Cancellation must propagate to the engine so KV blocks are freed (S1, S4); a leaked request keeps decoding for nobody and holds memory."
    ]
  };

  // ═══════════════════════════ X7 · PyTorch internals for inference ═══════════════════════════
  // One decode step timeline: p = CPU prep, Lt = CPU launch time, G = GPU time (ms). sync = per-step .item().
  function stepItems(p, Lt, G, sync, n) {
    const step = sync ? p + Math.max(Lt, G) : Math.max(p + Lt, G);
    const items = [];
    for (let i = 0; i < n; i++) {
      const t = i * step;
      if (p > 0) items.push({ lane: 0, x: t, w: p, l: "prep", c: C.gray });
      items.push({ lane: 0, x: t + p, w: Lt, l: "launch", c: C.blue });
      if (sync && G > Lt) items.push({ lane: 0, x: t + p + Lt, w: G - Lt, l: "wait (.item)", c: C.red });
      const e = t + p + Math.max(Lt, G);
      items.push({ lane: 1, x: e - G, w: G, l: "kernels", c: C.green });
    }
    return { items, step, T: (n - 1) * step + p + Math.max(Lt, G) };
  }
  // Kernel queue sim: launch costs `lc` µs each on CPU; kernels run in order on one stream.
  function launchSim(kernels, lc, cpuLane, gpuLane, startCost) {
    const items = [];
    let cpu = 0, gpu = 0;
    if (startCost != null) { items.push({ lane: cpuLane, x: 0, w: startCost, l: "graph", c: C.purple }); cpu = startCost; gpu = startCost; }
    kernels.forEach(k => {
      if (startCost == null) { items.push({ lane: cpuLane, x: cpu, w: lc - 0.6, c: C.blue }); cpu += lc; }
      const st = Math.max(gpu, cpu);
      items.push({ lane: gpuLane, x: st, w: k, c: k >= 8 ? C.orange : C.green });
      gpu = st + k;
    });
    return { items, end: gpu };
  }

  L.X7 = {
    min: 55,
    goals: [
      "Say what one line of eager PyTorch costs on the CPU and the GPU",
      "Spot hidden syncs (.item(), .cpu(), print, if tensor) and time GPU code correctly",
      "Read reserved vs allocated memory and explain nvidia-smi's number",
      "Estimate launch overhead and know when torch.compile / CUDA graphs fix it"
    ],
    frames: [
      {
        t: "What one line of PyTorch does",
        say: "y = x @ W looks like math. Underneath, it's a C++ call chain that ends with a kernel queued on the GPU — and returns before the GPU runs it.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Python", s: "y = x @ W", c: C.gray },
            { l: "Dispatcher", s: "keys: CUDA, BF16, autograd?", c: C.blue },
            { l: "ATen op", s: "picks cuBLAS GEMM", c: C.teal },
            { l: "Allocator", s: "output from cache", c: C.orange },
            { l: "cudaLaunchKernel", s: "queue on stream", c: C.purple },
            { l: "Return", s: "y = 'future' tensor", c: C.green }
          ], s);
          V.callout(box, "<b>" + (s + 1) + "/6.</b> " + [
            "Python-level overhead: argument parsing, Tensor objects. ~1–2 µs.",
            "The dispatcher routes by device, dtype and mode. Under inference_mode() autograd bookkeeping is skipped.",
            "The CUDA implementation chooses a kernel (cuBLAS / custom) for these shapes.",
            "The caching allocator hands out memory without calling cudaMalloc (most of the time).",
            "The kernel is queued. Total CPU cost of the line: <b>~5–10 µs</b>, no matter how small the work.",
            "Python moves on immediately. The GPU runs the kernel later. CUDA is <b>asynchronous</b>."][s]);
        }
      },
      {
        t: "CPU runs ahead — unless kernels are tiny",
        say: "The CPU queues kernels; the GPU drains the queue. Big kernels hide launch cost. Tiny kernels leave the GPU waiting for the CPU.",
        steps: 2,
        v: (box, s, V) => {
          const k = s === 0 ? [20, 20, 20, 20, 20] : [2, 2, 2, 2, 2, 2, 2, 2, 2, 2];
          const r = launchSim(k, 8, 0, 1);
          V.gantt(box, ["CPU launches", "GPU"], r.items, { T: 110, tick: 10, unit: "µs" });
          const busy = k.reduce((a, b) => a + b, 0);
          V.callout(box, s === 0
            ? "5 kernels × 20 µs, 8 µs to launch each: the CPU finishes early and the GPU is busy back-to-back (" + V.f(100 * busy / (r.end - 8), 0) + "%)."
            : "10 kernels × 2 µs: each launch (8 µs) takes longer than the kernel. GPU busy only <b>" + V.f(100 * busy / (r.end - 8), 0) + "%</b>. This is <b>launch-bound</b> (H6).", s ? "warn" : "ok");
        }
      },
      {
        t: "Hidden sync: .item() stalls the pipeline",
        say: "Three decode steps. .item() makes the CPU wait for every queued kernel, then the GPU waits while Python prepares the next step.",
        steps: 2,
        v: (box, s, V) => {
          const r = stepItems(1, 2, 4, s === 1, 3);
          V.gantt(box, ["CPU", "GPU"], r.items, { T: 16, tick: 1, unit: "ms" });
          V.callout(box, s === 0
            ? "No sync: CPU prepares step n+1 while the GPU runs step n. Step = max(1 + 2, 4) = <b>4 ms</b>, GPU ~100% busy."
            : "With <code>tok = logits.argmax().item()</code>: step = 1 + max(2, 4) = <b>5 ms</b> (−20% tokens/s). Also syncs: .cpu(), .tolist(), print(t), <code>if t.any():</code>, torch.nonzero, boolean-mask indexing.", s ? "warn" : "ok");
        }
      },
      {
        t: "Worked numbers: eager launch overhead",
        say: "Card formula: ops/layer × layers × µs per op. Compare with the GPU time of one decode step at batch 1.",
        steps: 2,
        v: (box, s, V) => {
          const big = 15 * 32 * 8 / 1000, small = 15 * 16 * 8 / 1000;
          V.kv(box, [
            ["8B eager CPU", "15 × 32 × 8 µs = <b>" + V.f(big, 2) + " ms</b>"],
            ["8B GPU (16 GB ÷ 3.35 TB/s)", "<b>4.8 ms</b>"],
            ["1B eager CPU (16 layers)", s ? "15 × 16 × 8 µs = <b>" + V.f(small, 2) + " ms</b>" : "?"],
            ["1B GPU (2.5 GB ÷ 3.35 TB/s)", s ? "<b>0.74 ms</b>" : "?"]
          ]);
          const it = [{ l: "8B CPU launches", v: big, c: C.blue }, { l: "8B GPU work", v: 4.8, c: C.green }];
          if (s) it.push({ l: "1B CPU launches", v: small, c: C.red }, { l: "1B GPU work", v: 0.74, c: C.green }, { l: "1B with CUDA graph", v: 0.02, c: C.purple, note: "one launch" });
          V.bars(box, it, { unit: "ms", digits: 2 });
          V.callout(box, s ? "1B: CPU 1.92 ms vs GPU 0.74 ms → GPU idle ~60%. A CUDA graph replays all kernels with one launch: CPU cost ≈ 10–20 µs."
            : "8B: 3.84 ms of launches barely hides under 4.8 ms of GPU. Add any Python (sampling, scheduling) and you're CPU-bound.", s ? "warn" : "key");
        }
      },
      {
        t: "Caching allocator: reserved vs allocated",
        say: "PyTorch keeps freed blocks to avoid slow cudaMalloc. So three tools report three different numbers. Press ▶.",
        steps: 4,
        v: (box, s, V) => {
          if (s < 3) {
            const segs = [{ l: "allocated (live tensors)", v: 40, c: C.green }];
            if (s >= 1) segs.push({ l: "cached free blocks", v: 25, c: C.yellow });
            if (s >= 2) segs.push({ l: "CUDA context + libs", v: 5, c: C.gray });
            V.mem(box, segs, 80, { title: ["torch.cuda.memory_allocated() → 40 GB", "torch.cuda.memory_reserved() → 65 GB", "nvidia-smi → 70 GB"][s] });
          } else {
            const used = [[1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1], [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0]];
            V.grid(box, 2, 12, (r, c) => used[r][c] ? { c: C.green, t: "T" } : { c: C.yellow, o: 0.5, t: "·" },
              { rowLabels: ["segment 1", "segment 2"], cell: 34, caption: "11 free blocks in total, but no 2 free blocks are adjacent" });
          }
          V.callout(box, [
            "Live tensors: what your model actually uses right now.",
            "Freed tensors go back to PyTorch's cache, not to CUDA. Reused instantly for the next same-size request.",
            "nvidia-smi also counts the CUDA context, cuBLAS workspaces, NCCL buffers. Use memory_summary() to see the breakdown.",
            "<b>Fragmentation:</b> a 2-block tensor can OOM with 11 blocks free. Fixes: PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True, fixed shapes. empty_cache() returns cache to CUDA but the next alloc pays cudaMalloc again."][s], s === 3 ? "warn" : "key");
        }
      },
      {
        t: "torch.compile and CUDA graphs cut launches",
        say: "One layer of a small model: 3 GEMMs + 12 tiny ops. Compile fuses tiny ops; a CUDA graph replays everything with one launch.",
        v: (box, s, V) => {
          const eagerK = [], fusedK = [];
          for (let g = 0; g < 3; g++) { eagerK.push(10, 2, 2, 2, 2); fusedK.push(10, 3); }
          const a = launchSim(eagerK, 8, 0, 1), b = launchSim(fusedK, 8, 2, 3), c = launchSim(fusedK, 8, 4, 5, 10);
          V.gantt(box, ["eager CPU", "eager GPU", "compile CPU", "compile GPU", "compile+graph CPU", "compile+graph GPU"],
            a.items.concat(b.items, c.items), { T: 130, tick: 10, unit: "µs" });
          V.bars(box, [
            { l: "eager (15 launches)", v: a.end, c: C.red },
            { l: "torch.compile (6)", v: b.end, c: C.orange },
            { l: "compile + CUDA graph (1)", v: c.end, c: C.green }
          ], { unit: "µs per layer", digits: 0 });
        }
      },
      {
        t: "Lab: launch overhead vs GPU time",
        say: "Set ops, layers and µs per op. Choose eager / compile / CUDA graph and whether each step syncs. Watch GPU busy %.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "o", l: "Ops per layer", min: 1, max: 60, step: 1, v: 15 },
            { id: "n", l: "Layers", min: 1, max: 128, step: 1, v: 32 },
            { id: "u", l: "CPU overhead per op", min: 1, max: 30, step: 1, v: 8, unit: "µs" },
            { id: "g", l: "GPU time per step", min: 0.5, max: 50, step: 0.1, v: 4.8, unit: "ms" },
            { id: "p", l: "Python prep per step (schedule, sample)", min: 0, max: 10, step: 0.1, v: 1, unit: "ms" },
            { id: "m", l: "Execution mode", v: "eager", opts: [["eager", "eager"], ["compile", "torch.compile (≈3 ops fused into 1)"], ["graph", "CUDA graph (one replay)"]] },
            { id: "sy", l: "Sync every step?", v: "yes", opts: [["yes", "yes: .item() for the next token"], ["no", "no: CPU runs ahead"]] }
          ], (x, out) => {
            const Lt = x.m === "graph" ? 0.02 : (x.m === "compile" ? Math.ceil(x.o / 3) : x.o) * x.n * x.u / 1000;
            const r = stepItems(x.p, Lt, x.g, x.sy === "yes", 3);
            V.kv(out, [
              ["CPU launch time per step", V.f(Lt, 2) + " ms"],
              ["Step time", "<b>" + V.f(r.step, 2) + " ms</b> → " + V.f(1000 / r.step, 0) + " tok/s per sequence"],
              ["GPU busy", V.f(100 * x.g / r.step, 0) + "% · overhead " + V.f(100 - 100 * x.g / r.step, 0) + "%"],
              ["Bound", Lt + (x.sy === "yes" ? 0 : x.p) > x.g ? "<b>CPU / launch-bound</b>" : x.sy === "yes" && x.p > 0 ? "GPU-bound + sync gap" : "GPU-bound"]
            ]);
            V.gantt(out, ["CPU", "GPU"], r.items, { T: r.T, unit: "ms" });
            V.bars(out, [{ l: "GPU work", v: x.g, c: C.green }, { l: "CPU launches", v: Lt, c: C.blue }, { l: "Python prep", v: x.p, c: C.gray }], { unit: "ms", digits: 2 });
          });
        }
      },
      {
        t: "Profile it: what engineers watch",
        say: "torch.profiler records CPU ops, launches and GPU kernels on one timeline. Look for GPU gaps and the sync that causes them.",
        steps: 2,
        v: (box, s, V) => {
          const it = [
            { lane: 0, x: 0, w: 4.6, l: "record_function('decode_step')", c: C.gray },
            { lane: 1, x: 0.2, w: 2.2, l: "aten::linear/mul/add…", c: C.blue },
            { lane: 1, x: 2.5, w: 1.9, l: "aten::item", c: C.red },
            { lane: 2, x: 0.3, w: 2, l: "cudaLaunchKernel ×480", c: C.purple },
            { lane: 2, x: 2.6, w: 1.8, l: "cudaStreamSynchronize", c: C.red },
            { lane: 3, x: 0.4, w: 4, l: "kernels", c: C.green }
          ];
          V.gantt(box, ["python", "aten ops", "CUDA API", "GPU stream"], it,
            { T: 6, tick: 1, unit: "ms", marks: s ? [{ x: 4.4, l: "GPU idle from here until the next launch" }] : [] });
          if (s) V.code(box, "with torch.profiler.profile(activities=[CPU, CUDA]) as prof:\n    with torch.profiler.record_function(\"decode_step\"):\n        step()\nprof.export_chrome_trace(\"trace.json\")   # open in ui.perfetto.dev");
          V.callout(box, s ? "Timing rule: time.time() without torch.cuda.synchronize() (or CUDA events) measures <b>launch</b> time, not execution time."
            : "aten::item → cudaStreamSynchronize: the CPU waits for the GPU. Long cudaLaunchKernel rows with short kernels = launch-bound.", s ? "warn" : "key");
        }
      }
    ],
    quiz: [
      { q: "Eager decode: 20 ops per layer, 40 layers, 6 µs CPU per op. CPU launch time per step in ms?", num: 4.8, tol: 0.01, unit: "ms",
        why: "20 × 40 × 6 µs = 4,800 µs = 4.8 ms. If the GPU step is shorter than that, you're launch-bound." },
      { q: "nvidia-smi shows 70 GB used, torch.cuda.memory_allocated() says 40 GB. Most likely?", opts: ["A memory leak in CUDA", "Caching allocator reserved blocks + fragmentation, plus CUDA context and libraries", "nvidia-smi is wrong", "Weights are counted twice"], a: 1,
        why: "Reserved ≥ allocated by design; nvidia-smi also counts the context and library workspaces. Check memory_reserved() and memory_summary()." },
      { q: "Which line forces a CPU–GPU sync?", opts: ["y = a @ b", "z = torch.relu(y)", "if z.sum() > 0:", "w = z.view(-1)"], a: 2,
        why: "Python's if needs a real bool, so the tensor is copied to the CPU, which waits for all queued kernels." },
      { q: "You time a GPU function with t0 = time.time(); f(); time.time() − t0 and get 0.3 ms. What did you measure?", opts: ["Kernel execution time", "Mostly launch time — kernels may still be running", "Memory bandwidth", "Compile time"], a: 1,
        why: "CUDA is async. Call torch.cuda.synchronize() before reading the clock, or use CUDA events." }
    ],
    build: {
      task: "On a GPU box: measure launch vs real time, a hidden .item() sync, allocator numbers, and capture a profiler trace. (Needs PyTorch + an NVIDIA GPU.)",
      steps: [
        "Run a 20-matmul 'step' once without synchronize (wrong timing) and once with torch.cuda.synchronize().",
        "Time the same step with .item() at the end, and with CUDA events.",
        "Print memory_allocated() vs memory_reserved().",
        "Profile one step under inference_mode with torch.profiler; print the table and export a Chrome trace."
      ],
      code: `import time, torch
from torch.profiler import profile, ProfilerActivity, record_function
assert torch.cuda.is_available(), "needs an NVIDIA GPU"
x = torch.randn(4096, 4096, device="cuda", dtype=torch.bfloat16)
w = torch.randn(4096, 4096, device="cuda", dtype=torch.bfloat16) * 0.01

def step(sync):
    y = x
    for _ in range(20):
        y = torch.relu(y @ w)
    return y.sum().item() if sync else y     # .item() = hidden sync

for _ in range(3): step(False)               # warm-up: cuBLAS init, allocator
torch.cuda.synchronize()

t = time.perf_counter(); step(False); t_launch = time.perf_counter() - t   # WRONG: launch only
torch.cuda.synchronize()
t = time.perf_counter(); step(False); torch.cuda.synchronize(); t_real = time.perf_counter() - t
t = time.perf_counter(); step(True); t_item = time.perf_counter() - t      # .item() waits too
s, e = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
s.record(); step(False); e.record(); e.synchronize()
print(f"no sync {t_launch*1e3:.2f} ms | synchronize {t_real*1e3:.2f} ms | "
      f".item() {t_item*1e3:.2f} ms | CUDA events {s.elapsed_time(e):.2f} ms")
print(f"allocated {torch.cuda.memory_allocated()/2**20:.0f} MiB, "
      f"reserved {torch.cuda.memory_reserved()/2**20:.0f} MiB")

with torch.inference_mode(), profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA]) as prof:
    with record_function("decode_step"):
        step(True)
print(prof.key_averages().table(sort_by="cpu_time_total", row_limit=10))
prof.export_chrome_trace("trace.json")       # open in ui.perfetto.dev`,
      check: "'no sync' is far smaller (≈0.2–0.5 ms of launches) than 'synchronize', '.item()' and 'CUDA events', which agree (~3–5 ms on an H100). In the table, aten::item / aten::_local_scalar_dense shows large CPU time: that's the wait."
    },
    misc: [
      "Tensors are storage + sizes + strides + offset. view/transpose/slicing make new metadata over the same storage (free); .contiguous(), .reshape() on non-contiguous input, and many fused ops copy. A surprise .contiguous() in the decode loop is a hidden memcpy kernel per call.",
      "inference_mode() is stronger than no_grad(): it also skips version counters and view tracking, saving CPU per op. Use it for every serving path.",
      "torch.compile (Dynamo captures Python bytecode into an FX graph; Inductor generates Triton kernels) recompiles when guards fail, e.g. a new sequence length. Use dynamic=True / mark_dynamic, or pad to buckets. mode='reduce-overhead' adds CUDA graphs, which need static shapes and static memory addresses — engines capture one graph per batch-size bucket (H6, K7).",
      "Caching allocator details: blocks are split/merged within segments; small (<1 MB) and large pools are separate; tensors used on another stream need tensor.record_stream(s) so the block isn't reused too early (X1). expandable_segments maps more memory into one virtual range to fight fragmentation. torch.cuda.memory._record_memory_history() + the snapshot viewer show who allocated what.",
      "Async scheduling: engines hide the per-step sync by overlapping — they sample on the GPU and prepare step n+1's inputs while step n runs, only reading token IDs back one step late. That's how they approach the 'no sync' line in the lab."
    ]
  };
})();
