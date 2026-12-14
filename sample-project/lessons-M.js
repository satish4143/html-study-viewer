// Visual lessons — pillar M (Memory & KV Cache).
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  const MODELS = {
    "8b": { n: "Llama-3-8B", L: 32, kv: 8, hd: 128, q: 32, wGB: 16 },
    "70b": { n: "Llama-3-70B", L: 80, kv: 8, hd: 128, q: 64, wGB: 140 },
    "7b": { n: "Llama-2-7B (MHA)", L: 32, kv: 32, hd: 128, q: 32, wGB: 13.5 }
  };

  L.M1 = {
    min: 45,
    goals: [
      "Explain why decode keeps K and V for every past token",
      "Compute KV bytes per token from the model config in under a minute",
      "Predict how many sessions fit next to the weights on a GPU"
    ],
    frames: [
      {
        t: "Why a KV cache exists",
        say: "In this full-attention decoder, earlier positions already have K/V in each layer. Reuse them while the processed prefix and model stay unchanged.",
        steps: 4,
        v: (box, s, V) => {
          const T = 4 + s;
          const rw = V.row(box);
          const left = V.col(rw), right = V.col(rw);
          V.html(left, "<b>Without cache</b>: recompute K,V for all tokens every step");
          V.grid(left, T, T, (r, c) => c <= r ? { c: r === T - 1 ? C.red : "rgba(235,87,87,.35)", t: r === T - 1 ? "↻" : "" } : null,
            { cell: 22, caption: "work this step: " + T + " tokens' K,V (grows every step)" });
          V.html(right, "<b>With cache</b>: compute K,V for the new token only, read the rest");
          V.grid(right, 1, T, (r, c) => ({ c: c === T - 1 ? C.green : "rgba(39,174,96,.35)", t: c === T - 1 ? "new" : "" }),
            { cell: 22, caption: "work this step: 1 token; " + (T - 1) + " cached entries are READ" });
          V.callout(box, "Step " + (s + 1) + ": sequence length " + T + ". The cache trades <b>memory</b> for <b>compute</b> — and that memory is what limits how many users a GPU can serve.");
        }
      },
      {
        t: "What one token stores",
        say: "For every layer, the token keeps one K vector and one V vector per KV head. Build the formula piece by piece.",
        steps: 5,
        v: (box, s, V) => {
          const parts = [
            ["2", "K and V", C.purple],
            ["× n_layers", "every layer has its own cache", C.blue],
            ["× n_kv_heads", "heads that store K/V (GQA: fewer than query heads)", C.teal],
            ["× head_dim", "numbers per head vector", C.orange],
            ["× bytes", "2 for FP16/BF16, 1 for FP8", C.green]
          ];
          V.flow(box, parts.map(p => ({ l: p[0], s: p[1], c: p[2] })), s);
          V.callout(box, "<b>KV bytes per token = 2 × n_layers × n_kv_heads × head_dim × bytes_per_element</b>", s === 4 ? "ok" : "key");
          const sv = V.svg(box, 700, 120);
          for (let l = 0; l < 6; l++) {
            const show = s >= 1 || l === 0;
            for (let k = 0; k < 2; k++) {
              const heads = s >= 2 ? 4 : 1;
              for (let hh = 0; hh < heads; hh++) {
                const r = V.s(sv, "rect", { x: 20 + l * 110 + hh * 22, y: 20 + k * 45, width: 18, height: s >= 3 ? 38 : 16, rx: 3 });
                r.style.cssText = "fill:" + (k ? C.orange : C.purple) + ";fill-opacity:" + (show ? 0.7 : 0.1);
              }
            }
            V.text(sv, 60 + l * 110, 112, l === 5 ? "… layer N" : "layer " + (l + 1), { size: 11, opacity: show ? 1 : 0.3 });
          }
        }
      },
      {
        t: "Worked example: Llama-3-8B",
        say: "Plug in the config. Memorise the answer — 128 KiB per token — it anchors every other estimate.",
        steps: 3,
        v: (box, s, V) => {
          V.kv(box, [
            ["n_layers", "32"], ["n_kv_heads (GQA)", "8 (query heads: 32)"], ["head_dim", "128"], ["dtype", "BF16 → 2 bytes"],
            ["per token", s >= 1 ? "2 × 32 × 8 × 128 × 2 = <b>131,072 B = 128 KiB</b>" : "?"],
            ["8,192-token session", s >= 2 ? "128 KiB × 8192 = <b>1 GiB</b>" : "?"],
            ["32 such sessions", s >= 2 ? "<b>32 GiB</b> — twice the model's own weights (16 GB)!" : "?"]
          ]);
          if (s >= 2) V.mem(box, [{ l: "weights", v: 16, c: C.blue }, { l: "KV: 32 × 8K sessions", v: 34.4, c: C.green }], 80, { title: "H100 80 GB (GB = 10⁹ bytes; 32 GiB ≈ 34.4 GB)" });
        }
      },
      {
        t: "GQA and MQA shrink the cache",
        say: "Same model shape, fewer KV heads → proportionally less KV memory. This is why every modern model uses GQA.",
        steps: 1,
        v: (box, s, V) => {
          const per = kv => 2 * 32 * kv * 128 * 2 / 1024;
          V.bars(box, [
            { l: "MHA (32 KV heads)", v: per(32), c: C.red, note: "Llama-2-7B style" },
            { l: "GQA (8 KV heads)", v: per(8), c: C.green, note: "Llama-3-8B" },
            { l: "MQA (1 KV head)", v: per(1), c: C.teal, note: "max saving, some quality loss" }
          ], { unit: "KiB/token", digits: 0 });
          V.callout(box, "4× fewer KV heads = 4× more tokens in the same memory = up to 4× more concurrent users. (Topic F4 covers the attention side.)", "ok");
        }
      },
      {
        t: "It grows with every token of every session",
        say: "Watch sessions generate. Each new token adds one row of KV. Memory fills from the bottom until there is no room.",
        steps: 1,
        v: (box, s, V) => {
          const hold = V.col(box);
          const lens = [6, 3, 9, 2, 5, 7];
          const cap = 40;
          const draw = n => {
            hold.innerHTML = "";
            const cur = lens.map((l, i) => l + Math.max(0, n - i));
            const used = cur.reduce((a, b) => a + b, 0);
            V.grid(hold, 6, 16, (r, c) => c < cur[r] ? { c: [C.blue, C.purple, C.green, C.orange, C.teal, C.pink][r], o: used > cap ? 0.5 : 1 } : null,
              { rowLabels: lens.map((_, i) => "session " + (i + 1)), cell: 18, caption: "each cell = one token's KV (all layers)" });
            V.mem(hold, [{ l: "KV used", v: Math.min(used, 70), c: C.green }], cap, { unit: "blocks", title: "KV budget" });
            if (used > cap) V.callout(hold, "Out of KV memory → the scheduler must stop admitting, or preempt a session (topic M4).", "warn");
          };
          draw(0);
          V.tick(box, 700, n => draw((n + 1) % 12));
        }
      },
      {
        t: "Lab: how many sessions fit?",
        say: "Pick a model, context length and dtype. The bar shows weights + KV against an 80 GB GPU at 90% usable.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: [["8b", "Llama-3-8B"], ["70b", "Llama-3-70B"], ["7b", "Llama-2-7B (MHA)"]] },
            { id: "ctx", l: "Tokens per session", min: 1024, max: 131072, step: 1024, v: 8192 },
            { id: "b", l: "KV dtype bytes (2 = BF16, 1 = FP8)", min: 1, max: 2, step: 1, v: 2 },
            { id: "g", l: "GPUs (80 GB each)", min: 1, max: 8, step: 1, v: 1 }
          ], (x, out) => {
            const m = MODELS[x.m];
            const perTok = 2 * m.L * m.kv * m.hd * x.b;
            const perSess = perTok * x.ctx / 1e9;
            const cap = 80 * x.g * 0.9;
            const free = cap - m.wGB;
            const n = free > 0 ? Math.floor(free / perSess) : 0;
            V.kv(out, [
              ["KV per token", V.f(perTok / 1024, 0) + " KiB"],
              ["KV per session", V.f(perSess, 2) + " GB"],
              ["Free for KV", free > 0 ? V.f(free, 1) + " GB" : "<b style='color:#eb5757'>weights don't fit</b>"],
              ["Sessions that fit", "<b>" + n + "</b>"]
            ]);
            V.mem(out, [{ l: "weights", v: m.wGB, c: C.blue }, { l: n + " sessions KV", v: n * perSess, c: C.green }], cap, { title: "usable memory (90% of " + 80 * x.g + " GB)" });
          });
        }
      }
    ],
    quiz: [
      { q: "Llama-3-70B: 80 layers, 8 KV heads, head_dim 128, BF16. KV per token in KiB?", num: 320, tol: 0.02, unit: "KiB",
        why: "2 × 80 × 8 × 128 × 2 = 327,680 B = 320 KiB." },
      { q: "Switching the KV cache from BF16 to FP8 (same model) changes concurrent sessions by about…", opts: ["No change", "2× more", "4× more", "Half as many"], a: 1,
        why: "Bytes per element halve, so KV per session halves → about twice as many sessions fit in the same free memory." },
      { q: "Which value does NOT appear in the KV-per-token formula?", opts: ["n_layers", "n_kv_heads", "number of query heads", "head_dim"], a: 2,
        why: "Only KV heads store cache. With GQA, query heads > KV heads, and the query heads don't add memory." }
    ],
    build: {
      task: "Write kv_calc.py: a KV-cache calculator you'll reuse all course.",
      steps: [
        "Function kv_bytes_per_token(layers, kv_heads, head_dim, dtype_bytes).",
        "Function sessions_that_fit(gpu_gb, n_gpus, weights_gb, ctx, per_token, util=0.9).",
        "Print a table for Llama-3-8B and 70B at 4K / 32K / 128K context, BF16 and FP8.",
        "Check: 8B → 128 KiB/token; 70B → 320 KiB/token."
      ],
      code: `def kv_bytes_per_token(layers, kv_heads, head_dim, dtype_bytes=2):
    return 2 * layers * kv_heads * head_dim * dtype_bytes

def sessions_that_fit(gpu_gb, n_gpus, weights_gb, ctx, per_token, util=0.9):
    free = gpu_gb * n_gpus * util - weights_gb
    return max(0, int(free * 1e9 // (per_token * ctx)))

MODELS = {"llama3-8b": (32, 8, 128, 16), "llama3-70b": (80, 8, 128, 140)}
for name, (L, kv, hd, w) in MODELS.items():
    for b in (2, 1):
        per = kv_bytes_per_token(L, kv, hd, b)
        row = [sessions_that_fit(80, 2, w, ctx, per) for ctx in (4096, 32768, 131072)]
        print(f"{name:11} {('BF16','FP8')[b==1]}: {per/1024:.0f} KiB/token, sessions@2xH100 4K/32K/128K = {row}")`,
      check: "8B BF16 prints 128 KiB/token; 70B BF16 prints 320 KiB/token."
    },
    misc: [
      "Real engines also reserve memory for activations, CUDA graphs and fragmentation, so practical KV space is lower than 'capacity − weights'. Topic M7 is the full budget.",
      "MLA (DeepSeek) stores a compressed latent instead of full K and V per head, so its per-token size doesn't follow this formula — read F4's MLA section.",
      "Sliding-window layers cap their KV at the window size (F12); state-space layers keep a fixed-size state instead (F13)."
    ]
  };
  // ── helpers shared by M2–M7 ─────────────────────────────
  const VK = window.V;
  const KVB = (m, b) => 2 * m.L * m.kv * m.hd * (b == null ? 2 : b);          // KV bytes per token
  const PARAMS = { "8b": 8.0e9, "70b": 70.6e9, "7b": 6.7e9 };
  const DMODEL = { "8b": 4096, "70b": 8192, "7b": 4096 };
  const GIB = 1073741824;
  const fmtT = sec => !isFinite(sec) ? "–" : sec >= 1 ? VK.f(sec, 2) + " s" : sec >= 1e-3 ? VK.f(sec * 1e3, 1) + " ms" : VK.f(sec * 1e6, 1) + " µs";
  const MODEL_OPTS = [["8b", "Llama-3-8B (128 KiB/tok)"], ["70b", "Llama-3-70B (320 KiB/tok)"], ["7b", "Llama-2-7B MHA (512 KiB/tok)"]];

  // Small line chart: series [{l, c, pts:[[x,y],…]}], o {xmax, xl, yl, yfmt, marks:[{x, l, c}]}
  function chart(box, series, o) {
    const V = VK, W = 660, H = 250, L0 = 62, B = 38, R = 14, T = 16;
    const xmax = o.xmax > 0 ? o.xmax : 1;
    let ymax = 0;
    series.forEach(sr => sr.pts.forEach(p => { if (isFinite(p[1]) && p[1] > ymax) ymax = p[1]; }));
    ymax = ymax > 0 ? ymax * 1.1 : 1;
    const sv = V.svg(box, W, H);
    const X = x => L0 + (W - L0 - R) * Math.min(Math.max(x, 0), xmax) / xmax;
    const Y = y => H - B - (H - B - T) * Math.min(Math.max(isFinite(y) ? y : ymax, 0), ymax) / ymax;
    const ax = V.s(sv, "path", { d: "M" + L0 + "," + T + " V" + (H - B) + " H" + (W - R) });
    ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
    const yf = o.yfmt || (v => V.f(v));
    for (let i = 0; i <= 4; i++) {
      V.text(sv, X(xmax * i / 4), H - B + 13, V.f(xmax * i / 4, 0), { size: 10, opacity: 0.7 });
      V.text(sv, L0 - 6, Y(ymax * i / 4), yf(ymax * i / 4), { size: 10, opacity: 0.7, anchor: "end" });
    }
    V.text(sv, (L0 + W) / 2, H - 7, o.xl || "", { size: 11, opacity: 0.85 });
    series.forEach((sr, k) => {
      const pl = V.s(sv, "polyline", { points: sr.pts.map(p => X(p[0]) + "," + Y(p[1])).join(" ") });
      pl.style.cssText = "fill:none;stroke-width:3;stroke:" + sr.c;
      V.text(sv, L0 + 10, T + 6 + k * 16, "— " + sr.l, { size: 11, color: sr.c, anchor: "start", weight: 600 });
    });
    (o.marks || []).forEach(m => {
      if (!(m.x >= 0 && m.x <= xmax)) return;
      const ln = V.s(sv, "line", { x1: X(m.x), x2: X(m.x), y1: T, y2: H - B, "stroke-dasharray": "4 3" });
      ln.style.cssText = "stroke:" + (m.c || C.red) + ";stroke-width:1.5";
      V.text(sv, X(m.x) + 4, H - B - 10, m.l, { size: 11, color: m.c || C.red, anchor: "start", weight: 600 });
    });
    return sv;
  }

  // Deterministic paged-pool simulation used by the M2 animation.
  const SIM_SEQS = [
    { id: "A", st: 0, len: 15, c: C.blue }, { id: "B", st: 1, len: 9, c: C.purple }, { id: "C", st: 2, len: 19, c: C.green },
    { id: "D", st: 5, len: 7, c: C.orange }, { id: "E", st: 9, len: 14, c: C.teal }, { id: "F", st: 12, len: 11, c: C.pink }
  ];
  const SIM_ORDER = [5, 12, 0, 19, 7, 22, 3, 14, 9, 17, 1, 20, 11, 6, 23, 15, 2, 18, 8, 13, 4, 21, 10, 16];
  function simPool(tick, bs) {
    const free = SIM_ORDER.slice(), owner = Array(24).fill(null), tab = {}, toks = {}, done = {};
    for (let t = 0; t <= tick; t++) {
      SIM_SEQS.forEach(q => {
        if (done[q.id] || t < q.st) return;
        const n = Math.min(q.len, 3 + (t - q.st));
        if (toks[q.id] === q.len) {                       // finished last tick → free its blocks
          (tab[q.id] || []).forEach(b => { owner[b] = null; free.unshift(b); });
          done[q.id] = true; delete tab[q.id]; return;
        }
        toks[q.id] = n;
        const t2 = tab[q.id] = tab[q.id] || [];
        while (t2.length < Math.ceil(n / bs) && free.length) { const b = free.shift(); owner[b] = { q, i: t2.length }; t2.push(b); }
      });
    }
    return { owner, tab, toks, done, free: free.length };
  }

  L.M2 = {
    min: 45,
    goals: [
      "Explain why contiguous max-length KV reservation wastes most of the memory",
      "Map a token position to a physical address through a block table",
      "Compute blocks needed and the wasted slots for any sequence and block size",
      "Explain how refcounts make prefix sharing and copy-on-write safe"
    ],
    frames: [
      {
        t: "The problem: reserve max length up front",
        say: "Old servers reserved one contiguous slab of max_len tokens per request. Most requests stop early, so most of the slab sits empty.",
        steps: 3,
        v: (box, s, V) => {
          const used = [5, 11, 3], cols = [C.blue, C.purple, C.green];
          const rows = s >= 2 ? 4 : 3;
          V.grid(box, rows, 16, (r, c) => {
            if (r === 3) return { c: C.red, o: 0.55, t: c === 0 ? "✗" : "" };
            if (s === 0) return { c: cols[r], o: 0.35 };
            return c < used[r] ? { c: cols[r] } : { c: cols[r], o: 0.15, t: "·" };
          }, { rowLabels: ["req A", "req B", "req C", "req D?"].slice(0, rows), cell: 26,
            caption: "1 cell = 1 token slot · max_len = 16 · solid = really used" });
          V.callout(box, [
            "Each request gets a contiguous slab sized for the <b>worst case</b> (max_len), because the server can't know how long the answer will be.",
            "Actually used: 5 + 11 + 3 = <b>19 of 48 slots (40%)</b>. 60% of KV memory holds nothing. Real systems measured 60–80% waste.",
            "Request D needs a slab too. 29 slots are idle, but they're locked inside other slabs → D is <b>rejected</b>. Fewer users per GPU."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Fixed-size blocks + a block table",
        say: "Like OS virtual memory: a sequence sees logical blocks 0,1,2…; a per-sequence block table maps each one to any free physical block.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 270);
          V.text(sv, 20, 18, "logical view (per sequence)", { anchor: "start", size: 12, opacity: 0.8 });
          const map = [[0, 7], [1, 2], [2, 9]];
          map.forEach(([lb, pb], i) => {
            const on = s >= (i === 0 ? 1 : 2);
            V.rbox(sv, 30 + i * 80, 34, 70, 40, "A" + lb, { c: C.blue, on, sub: "16 tok" });
          });
          V.rbox(sv, 420, 34, 70, 40, "B0", { c: C.orange, on: s >= 3, sub: "16 tok" });
          V.text(sv, 20, 250, "physical pool (one big preallocated GPU buffer)", { anchor: "start", size: 12, opacity: 0.8 });
          const phys = {}; if (s >= 1) phys[7] = "A0"; if (s >= 2) { phys[2] = "A1"; phys[9] = "A2"; } if (s >= 3) phys[0] = "B0";
          for (let p = 0; p < 10; p++) {
            const lab = phys[p];
            V.rbox(sv, 20 + p * 69, 180, 60, 44, lab || "free", { c: lab ? (lab[0] === "A" ? C.blue : C.orange) : C.gray, on: !!lab, sub: "#" + p, fs: 12 });
          }
          map.forEach(([lb, pb], i) => { if (s >= (i === 0 ? 1 : 2)) V.arrow(sv, 65 + i * 80, 76, 50 + pb * 69, 176, { c: C.blue }); });
          if (s >= 3) V.arrow(sv, 455, 76, 50, 176, { c: C.orange });
          const tA = map.filter((_, i) => s >= (i === 0 ? 1 : 2)).map(([l, p]) => l + "→" + p).join("  ");
          V.text(sv, 30, 118, "block table A: [" + (tA || " ") + "]", { anchor: "start", size: 13, weight: 600, color: C.blue });
          if (s >= 3) V.text(sv, 420, 118, "block table B: [0→0]", { anchor: "start", size: 13, weight: 600, color: C.orange });
          V.callout(box, ["Pool of equal blocks (vLLM default: 16 tokens each). Nothing is reserved yet.",
            "A's first 16 tokens need a block → take any free one (#7).",
            "A grows → blocks #2 and #9. Not contiguous, and that's fine: the table records where each piece lives.",
            "B gets #0. Blocks are allocated <b>on demand</b>, one at a time, and returned to the pool when the request ends."][s]);
        }
      },
      {
        t: "Watch the pool: allocate on demand, free on finish",
        say: "Six requests arrive, grow token by token and finish. Each cell is a physical block (4 tokens here). Freed blocks are reused at once.",
        v: (box, s, V) => {
          const hold = V.col(box);
          const draw = n => {
            hold.innerHTML = "";
            const st = simPool(n, 4);
            V.grid(hold, 3, 8, (r, c) => {
              const o = st.owner[r * 8 + c];
              if (!o) return { t: "", c: "var(--panel2)" };
              const full = Math.min(4, st.toks[o.q.id] - o.i * 4);
              return { c: o.q.c, t: o.q.id + o.i, o: 0.45 + 0.55 * full / 4, title: full + "/4 tokens" };
            }, { cell: 40, caption: "tick " + n + " · physical blocks #0–#23 · faded = partly filled last block · free: " + st.free });
            V.kv(hold, Object.keys(st.tab).map(k => ["block table " + k + " (" + st.toks[k] + " tok)", "[" + st.tab[k].join(", ") + "]"]));
          };
          draw(0);
          V.tick(box, 800, n => draw((n + 1) % 26));
        }
      },
      {
        t: "How the kernel finds token 37",
        say: "The attention kernel never assumes contiguity. For each token it divides by the block size and looks up the block table (topic K3).",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "position 37", s: "token we need", c: C.gray },
            { l: "logical block 2", s: "37 ÷ 16 = 2", c: C.blue },
            { l: "offset 5", s: "37 mod 16 = 5", c: C.teal },
            { l: "table[2] = 9", s: "block table A", c: C.purple },
            { l: "slot 149", s: "9 × 16 + 5", c: C.green }
          ], s);
          V.grid(box, 1, 16, (r, c) => ({ c: c === 5 && s >= 2 ? C.green : C.blue, o: s >= 4 ? (c === 5 ? 1 : 0.3) : 0.3, t: c === 5 && s >= 2 ? "37" : "" }),
            { cell: 26, caption: s >= 3 ? "physical block #9 (holds A's tokens 32–47)" : "logical block 2 = tokens 32–47" });
          V.callout(box, "One extra integer load per 16 tokens. That's the whole cost of paging — tiny next to reading 128 KiB of K/V per token (Llama-3-8B).", s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: a 1,000-token request",
        say: "blocks = ceil(tokens ÷ block_size). Only the last block can be partly empty.",
        steps: 2,
        v: (box, s, V) => {
          V.grid(box, 7, 9, (r, c) => {
            const i = r * 9 + c;
            return i < 62 ? { c: C.blue, o: 0.8 } : { c: C.orange, t: "8/16", b: C.red };
          }, { cell: 30, caption: "63 blocks × 16 = 1,008 slots for 1,000 tokens → 8 wasted (0.8%)" });
          if (s >= 1) {
            V.bars(box, [
              { l: "contiguous, max_len 8,192", v: 7192 * 128 / 1024, c: C.red, note: "7,192 empty slots" },
              { l: "paged, 16-token blocks", v: 8 * 128 / 1024, c: C.green, note: "8 empty slots" }
            ], { unit: "MiB wasted", digits: 1 });
            V.callout(box, "Llama-3-8B, 128 KiB per token slot: contiguous wastes <b>899 MiB</b> for this one request; paging wastes <b>1 MiB</b>. That freed memory becomes more concurrent users.", "ok");
          }
        }
      },
      {
        t: "Lab: block size, sequences, lengths",
        say: "Change the block size and the length mix. Watch internal waste (paged) against contiguous reservation.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "bs", l: "Block size (tokens)", min: 8, max: 128, step: 8, v: 16 },
            { id: "n", l: "Sequences", min: 1, max: 256, step: 1, v: 32 },
            { id: "len", l: "Mean length (tokens)", min: 16, max: 16384, step: 16, v: 1000 },
            { id: "sp", l: "Length spread (± %)", min: 0, max: 90, step: 5, v: 50 },
            { id: "mx", l: "Contiguous reservation max_len", min: 1024, max: 32768, step: 1024, v: 8192 }
          ], (x, out) => {
            const lens = [];
            for (let i = 0; i < x.n; i++) { const u = ((i * 0.6180339) % 1) * 2 - 1; lens.push(Math.max(1, Math.round(x.len * (1 + x.sp / 100 * u)))); }
            const tok = lens.reduce((a, b) => a + b, 0);
            const blocks = lens.reduce((a, l) => a + Math.ceil(l / x.bs), 0);
            const slots = blocks * x.bs, waste = slots - tok;
            const res = lens.reduce((a, l) => a + Math.max(x.mx, l), 0);
            const per = 131072 / 1e9;
            V.kv(out, [
              ["Tokens stored", V.f(tok, 0)], ["Blocks used", "<b>" + V.f(blocks, 0) + "</b>"],
              ["Paged waste", V.f(waste, 0) + " slots = <b>" + V.f(100 * waste / slots, 2) + "%</b> (≤ " + (x.bs - 1) + " per seq)"],
              ["Contiguous waste", V.f(res - tok, 0) + " slots = " + V.f(100 * (res - tok) / res, 1) + "%"],
              ["KV memory (Llama-3-8B)", "paged " + V.f(slots * per, 2) + " GB vs contiguous " + V.f(res * per, 2) + " GB"]
            ]);
            V.bars(out, [
              { l: "paged waste %", v: 100 * waste / slots, c: C.green },
              { l: "contiguous waste %", v: 100 * (res - tok) / res, c: C.red }
            ], { unit: "%", max: 100, digits: 1 });
            const show = Math.min(8, x.n), maxB = Math.max(...lens.slice(0, show).map(l => Math.ceil(l / x.bs)));
            const cols = Math.min(24, maxB);
            V.grid(out, show, cols, (r, c) => {
              const nb = Math.ceil(lens[r] / x.bs);
              if (c >= nb) return null;
              const fill = c < nb - 1 ? 1 : (lens[r] - (nb - 1) * x.bs) / x.bs;
              return { c: fill < 1 ? C.orange : C.blue, o: 0.35 + 0.65 * fill, t: c === cols - 1 && nb > cols ? "+" + (nb - cols) : "" };
            }, { rowLabels: lens.slice(0, show).map((l, i) => "seq " + (i + 1) + " (" + l + ")"), cell: 18,
              caption: "first " + show + " sequences · each cell = 1 block · orange = partly filled last block" });
          });
        }
      },
      {
        t: "Sharing blocks: refcounts and copy-on-write",
        say: "Two block tables may point at the same physical block. A refcount says how many owners it has. Writing into a shared block first copies it.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.text(sv, 20, 24, "table A", { anchor: "start", size: 13, weight: 600, color: C.blue });
          V.text(sv, 20, 226, "table B", { anchor: "start", size: 13, weight: 600, color: C.orange });
          const ref = s === 0 ? [1, 1, 1] : [2, 2, s === 1 ? 2 : 1];
          [0, 1, 2].forEach(i => {
            V.rbox(sv, 120 + i * 150, 100, 120, 50, "#" + [4, 8, 11][i], { c: s >= 1 && ref[i] > 1 ? C.purple : C.blue, on: true, sub: "ref = " + ref[i] });
            V.rbox(sv, 140 + i * 150, 8, 80, 32, "A" + i, { c: C.blue });
            V.arrow(sv, 180 + i * 150, 42, 180 + i * 150, 96, { c: C.blue });
            if (s >= 1 && !(s === 2 && i === 2)) {
              V.rbox(sv, 140 + i * 150, 210, 80, 32, "B" + i, { c: C.orange });
              V.arrow(sv, 180 + i * 150, 208, 180 + i * 150, 154, { c: C.orange });
            }
          });
          if (s === 2) {
            V.rbox(sv, 590, 100, 110, 50, "#15 (copy)", { c: C.orange, on: true, sub: "ref = 1" });
            V.rbox(sv, 610, 210, 80, 32, "B2", { c: C.orange });
            V.arrow(sv, 650, 208, 650, 154, { c: C.orange });
            V.arrow(sv, 422, 125, 586, 125, { c: C.gray, dash: true, label: "copy, then write" });
          }
          V.callout(box, ["A owns three blocks; refcount 1 each.",
            "B forks from A (same prompt, e.g. parallel sampling or a shared prefix — topic M3). No copy: B's table points at the same blocks; refs = 2.",
            "B writes a new token into the shared, partly filled last block → copy-on-write: copy #11 to #15, then write. Free a block only when ref hits 0."][s], s === 2 ? "ok" : "key");
        }
      }
    ],
    quiz: [
      { q: "A 1,000-token request with 16-token blocks: how many blocks?", num: 63, tol: 0.001, unit: "blocks",
        why: "ceil(1000 ÷ 16) = ceil(62.5) = 63. 63 × 16 = 1,008 slots → 8 wasted." },
      { q: "Same 1,000-token request, but 32-token blocks. How many token slots are wasted?", num: 24, tol: 0.001, unit: "slots",
        why: "ceil(1000 ÷ 32) = 32 blocks = 1,024 slots → 1,024 − 1,000 = 24 wasted." },
      { q: "What is the worst-case internal waste per sequence with paged KV?", opts: ["Half the sequence", "Less than one block (block_size − 1 slots)", "One block per layer per request, unbounded", "Zero"], a: 1,
        why: "Only the last block can be partly filled, so waste ≤ block_size − 1 slots (per layer, the same fraction everywhere)." },
      { q: "Request A finishes while request B still shares A's prefix blocks. What must the allocator do?", opts: ["Free all of A's blocks", "Decrement refcounts and free only blocks whose refcount reaches 0", "Copy the blocks to B first", "Preempt B"], a: 1,
        why: "Freeing a block B still references corrupts B's KV. Refcounts track owners; only ref = 0 blocks return to the pool." }
    ],
    build: {
      task: "Write a paged KV block allocator with refcounts and test it.",
      steps: [
        "Class PagedKV(num_blocks, block_size): a free list, a refcount array, and a block table per sequence.",
        "append(seq, n): add n tokens; allocate a new block only when the last one is full.",
        "fork(parent, child): share every block (refcount += 1). free_seq(seq): decrement; return blocks at ref 0.",
        "Assert: 1,000 tokens → 63 blocks and 8 wasted slots; after freeing A, B's shared blocks stay allocated."
      ],
      code: `import math

class PagedKV:
    def __init__(self, num_blocks, block_size=16):
        self.bs = block_size
        self.free = list(range(num_blocks))[::-1]
        self.ref = [0] * num_blocks
        self.tables, self.lens = {}, {}
    def _alloc(self):
        if not self.free:
            raise MemoryError("KV pool exhausted -> preempt (M4)")
        b = self.free.pop()
        self.ref[b] = 1
        return b

    def append(self, seq, n=1):
        t = self.tables.setdefault(seq, [])
        self.lens[seq] = self.lens.get(seq, 0) + n
        while len(t) < math.ceil(self.lens[seq] / self.bs):
            t.append(self._alloc())

    def fork(self, parent, child):            # share blocks, no copy
        self.tables[child] = list(self.tables[parent])
        self.lens[child] = self.lens[parent]
        for b in self.tables[child]:
            self.ref[b] += 1

    def free_seq(self, seq):
        for b in self.tables.pop(seq):
            self.ref[b] -= 1
            if self.ref[b] == 0:
                self.free.append(b)
        del self.lens[seq]

    def waste(self, seq):
        return len(self.tables[seq]) * self.bs - self.lens[seq]
kv = PagedKV(num_blocks=100)
kv.append("A", 1000)
assert len(kv.tables["A"]) == 63 and kv.waste("A") == 8
kv.fork("A", "B")
kv.free_seq("A")
assert len(kv.free) == 100 - 63           # B still holds the shared blocks
kv.free_seq("B")
assert len(kv.free) == 100
print("ok: 63 blocks, 8 wasted slots, refcounts correct")`,
      check: "It prints the ok line with no AssertionError. Bonus: make append() copy-on-write when the last block has ref > 1."
    },
    misc: [
      "Block size is a trade-off. Small blocks waste less memory, but the block table is longer and the attention kernel does more scattered, smaller reads (topic K3). Large blocks read efficiently but waste up to block_size − 1 slots per sequence and make prefix sharing coarser (topic M3). 16 is vLLM's default; some kernels (FlashInfer, FlashMLA) like 64 or even 1-token pages.",
      "The pool is allocated once at startup as one huge tensor per layer (or one for all layers), sized from the memory budget (topic M7). After that there is no cudaMalloc on the hot path — the allocator just moves integers between a free list and block tables (topic X3).",
      "Paging removes external fragmentation completely (any free block fits any request) and bounds internal fragmentation to one partial block per sequence. That is why the PagedAttention paper reported near-zero waste and 2–4× throughput over contiguous systems at the same memory.",
      "Interview nuance: 'blocks per sequence' are per layer in physical terms, but every layer uses the same block table, so you count blocks once and multiply bytes by layers (block bytes = block_size × KV bytes per token, e.g. 16 × 128 KiB = 2 MiB for Llama-3-8B)."
    ]
  };
  // LRU walkthrough states for M3: slot → [name, ref] (ref 0 = cached/evictable), plus LRU queue and note.
  const LRU_STATES = [
    { pool: [["S0", 1], ["S1", 1], ["S2", 1], ["Q1", 1]], lru: [], note: "Req 1 runs: system prompt blocks S0–S2 + its own question block Q1. 4 blocks free." },
    { pool: [["S0", 2], ["S1", 2], ["S2", 2], ["Q1", 1], ["Q2", 1]], lru: [], hit: [0, 1, 2], note: "Req 2 has the same system prompt → hash hit on S0–S2, refcount 2. Only Q2 is new." },
    { pool: [["S0", 1], ["S1", 1], ["S2", 1], ["Q1", 0], ["Q2", 1]], lru: ["Q1"], note: "Req 1 finishes. Q1 drops to ref 0 but is <b>kept</b> as cache, at the back of the LRU list." },
    { pool: [["S0", 0], ["S1", 0], ["S2", 0], ["Q1", 0], ["Q2", 0]], lru: ["Q1", "Q2", "S2", "S1", "S0"], note: "Req 2 finishes. Everything is ref 0 — still cached. Tail blocks are queued for eviction first." },
    { pool: [["S0", 0], ["S1", 0], ["S2", 0], ["R3", 1], ["Q2", 0], ["R0", 1], ["R1", 1], ["R2", 1]], lru: ["Q2", "S2", "S1", "S0"], ev: [3],
      note: "Req 3 (unrelated prompt) needs 4 blocks: 3 free ones + evict the LRU head, Q1." },
    { pool: [["S0", 1], ["S1", 1], ["S2", 1], ["R3", 1], ["Q4", 1], ["R0", 1], ["R1", 1], ["R2", 1]], lru: [], hit: [0, 1, 2], ev: [4],
      note: "Req 4 shares the system prompt → S0–S2 hit again (pulled out of the LRU list). Q4 evicts Q2. Prefill only the question." }
  ];

  L.M3 = {
    min: 45,
    goals: [
      "Explain why identical prefixes produce identical KV and how a hash chain finds them",
      "Walk a lookup: hit, hit, hit, miss → prefill only the rest",
      "Describe refcounts + LRU eviction of cached blocks",
      "Estimate TTFT and memory saved for a shared system prompt"
    ],
    frames: [
      {
        t: "Three requests, one system prompt",
        say: "Chat apps send the same long system prompt with every request. Same tokens at the same positions give the same K and V.",
        steps: 3,
        v: (box, s, V) => {
          const sys = ["You", " are", " a", " bank", " assistant", ".", " Rules", ":", " …"];
          const qs = [[" What", " is", " APR", "?"], [" Close", " my", " card"], [" Rates", " today", "?"]];
          qs.forEach((q, i) => {
            V.html(box, "<b>Req " + (i + 1) + "</b>");
            V.tokens(box, sys.map(t => ({ t, c: C.blue, on: s >= 1 })).concat(q.map(t => ({ t, c: C.orange }))));
          });
          if (s >= 2) {
            V.grid(box, 3, 5, (r, c) => c < 4 ? { c: C.blue, t: "S" + c } : { c: C.orange, t: "Q" + (r + 1) },
              { rowLabels: ["Req 1", "Req 2", "Req 3"], cell: 40, caption: "block tables: S0–S3 point at the SAME physical blocks (refcount 3)" });
            V.bars(box, [{ l: "without sharing", v: 15, c: C.red }, { l: "with prefix cache", v: 7, c: C.green }], { unit: "blocks", digits: 0 });
          }
          V.callout(box, ["Blue = shared system prompt, orange = the user's question.",
            "The blue part is identical in all three. Its KV is identical too → compute it once.",
            "Paged KV (topic M2) makes this cheap: several block tables just point to the same blocks. 15 blocks → 7."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "The hash chain: each block's key includes its parent",
        say: "A block's KV depends on every earlier token, so its cache key must too. Hash the parent's hash together with this block's tokens.",
        steps: 5,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 200);
          const bad = s === 4;
          for (let i = 0; i < 4; i++) {
            const show = s >= i;
            V.rbox(sv, 20 + i * 175, 30, 150, 56, "block " + i, { c: bad ? C.red : C.blue, dim: !show, on: show, sub: "tokens " + 16 * i + "–" + (16 * i + 15) });
            if (show) V.text(sv, 95 + i * 175, 120, (bad ? "h'" : "h") + i + " = H(" + (i ? (bad ? "h'" : "h") + (i - 1) + ", " : "") + "tok " + 16 * i + "–" + (16 * i + 15) + ")",
              { size: 12, weight: 600, color: bad ? C.red : C.teal });
            if (i && show) V.arrow(sv, 20 + i * 175 - 40, 120, 20 + i * 175 - 8, 120, { c: bad ? C.red : C.teal });
          }
          if (bad) V.text(sv, 95, 160, "\"Time: 12:03:07\" in block 0", { size: 12, color: C.red, weight: 600 });
          V.text(sv, 360, 188, bad ? "one changed token early → EVERY later hash differs → 0 hits" : "equal hash ⇒ equal token prefix ⇒ equal KV (reuse it)", { size: 12, opacity: 0.85 });
          V.callout(box, s < 4 ? "Only <b>full</b> blocks get a hash. h" + s + " identifies the whole prefix up to token " + (16 * s + 15) + ", not just this block."
            : "Pitfall: a timestamp or user ID at the start of the prompt breaks the whole chain. Put dynamic text <b>last</b>.", s === 4 ? "warn" : "key");
        }
      },
      {
        t: "Lookup: walk the chain until the first miss",
        say: "A new request hashes its full blocks in order and looks each one up. Stop at the first miss; everything before it is reused.",
        steps: 4,
        v: (box, s, V) => {
          const lab = ["h0", "h1", "h2", "h3", "h4", "partial"];
          const st = i => {
            if (s === 0) return { c: C.gray, t: lab[i] };
            if (i === 5) return { c: C.orange, t: "9 tok", o: s >= 3 ? 1 : 0.5 };
            if (s === 1) return i === 0 ? { c: C.green, t: "hit" } : { c: C.gray, t: lab[i] };
            if (i < 4) return { c: C.green, t: "hit" };
            return { c: C.orange, t: s >= 2 ? "miss" : lab[i], o: s >= 3 ? 1 : 0.7 };
          };
          V.grid(box, 1, 6, (r, c) => st(c), { cell: 64, colLabels: ["0–15", "16–31", "32–47", "48–63", "64–79", "80–88"],
            caption: "new request: 89 tokens = 5 full blocks + 9 tokens" });
          V.flow(box, [{ l: "hash full blocks", c: C.gray }, { l: "look up h0, h1…", c: C.green }, { l: "first miss → stop", c: C.orange }, { l: "prefill the rest only", c: C.purple }], s);
          V.callout(box, ["Hash the 5 full blocks (the partial block is never cached).", "h0 is in the table → reuse that physical block, refcount + 1.",
            "h1–h3 hit too. h4 misses → stop (later blocks can't hit: their hashes depend on h4).",
            "Prefill only tokens 64–88 (25 of 89). The new tokens still <b>attend</b> to the reused KV, so outputs are identical."][s], s === 3 ? "ok" : "key");
        }
      },
      {
        t: "Refcounts and LRU eviction",
        say: "A finished request's blocks are not wiped: at refcount 0 they stay cached and join an LRU list. They are evicted only when the pool needs room.",
        steps: 6,
        v: (box, s, V) => {
          const S = LRU_STATES[s];
          V.grid(box, 1, 8, (r, c) => {
            const p = S.pool[c];
            if (!p) return { t: "free", c: "var(--panel2)" };
            const hit = (S.hit || []).indexOf(c) >= 0, ev = (S.ev || []).indexOf(c) >= 0;
            return { t: p[0] + " ·" + p[1], c: p[1] > 0 ? (p[0][0] === "S" ? C.blue : p[0][0] === "R" ? C.purple : C.green) : C.yellow,
              b: hit ? C.lime : ev ? C.red : null, o: p[1] > 0 ? 1 : 0.7 };
          }, { cell: 66, colLabels: ["#0", "#1", "#2", "#3", "#4", "#5", "#6", "#7"], caption: "label = block · refcount. Yellow = ref 0, cached & evictable. Red outline = just evicted, green outline = cache hit" });
          V.html(box, "<b>LRU list</b> (evict from the left):");
          V.tokens(box, S.lru.length ? S.lru.map(t => ({ t, c: C.yellow })) : [{ t: "(empty)", c: C.gray, dim: true }]);
          V.callout(box, "<b>Step " + (s + 1) + "/6.</b> " + S.note, s === 5 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: 4K system prompt + 200-token question",
        say: "Llama-3-8B on one H100 prefills ≈ 37,500 tok/s (16 GFLOP/token at ~600 TFLOP/s effective).",
        steps: 2,
        v: (box, s, V) => {
          const sp = 37500, t0 = 4296 / sp * 1e3, t1 = 200 / sp * 1e3;
          V.gantt(box, ["no cache", "prefix hit"], [
            { lane: 0, x: 0, w: 4096 / sp * 1e3, l: "prefill 4,096 system", c: C.blue },
            { lane: 0, x: 4096 / sp * 1e3, w: t1, c: C.orange },
            { lane: 1, x: 0, w: t1, l: "", c: C.orange }
          ], { T: 120, unit: "ms", tick: 20, marks: [{ x: t1, l: "TTFT " + V.f(t1, 1) + " ms", c: C.green }, { x: t0, l: "TTFT " + V.f(t0, 0) + " ms" }] });
          V.kv(box, [["prefill skipped", "4,096 ÷ 4,296 = <b>95.3%</b> (4,096 = exactly 256 blocks)"], ["TTFT", V.f(t0, 1) + " ms → <b>" + V.f(t1, 1) + " ms</b>"]]);
          if (s >= 1) {
            V.bars(box, [{ l: "100 chats, no sharing", v: 100 * 0.5, c: C.red, note: "100 × 512 MiB" }, { l: "100 chats, shared", v: 0.5, c: C.green, note: "one copy" }],
              { unit: "GiB of system-prompt KV", digits: 1 });
            V.callout(box, "4,096 tokens × 128 KiB = 512 MiB per copy. Sharing frees ~49.5 GiB on an 80 GB GPU → many more concurrent chats.", "ok");
          }
        }
      },
      {
        t: "Lab: what does the prefix cache buy you?",
        say: "Set the shared prefix, the question length, how often it hits, the prefill speed and how many chats run at once.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "p", l: "Shared prefix (tokens)", min: 0, max: 16384, step: 256, v: 4096 },
            { id: "q", l: "Unique part / question (tokens)", min: 16, max: 4096, step: 16, v: 200 },
            { id: "h", l: "Hit rate", min: 0, max: 100, step: 5, v: 80, unit: "%" },
            { id: "sp", l: "Prefill speed (tok/s)", min: 5000, max: 100000, step: 2500, v: 37500 },
            { id: "n", l: "Concurrent chats sharing it", min: 1, max: 256, step: 1, v: 64 }
          ], (x, out) => {
            const cached = Math.floor(x.p / 16) * 16, h = x.h / 100, tot = x.p + x.q;
            const t0 = tot / x.sp * 1e3, tHit = (tot - cached) / x.sp * 1e3, tAvg = (tot - h * cached) / x.sp * 1e3;
            const per = 131072 / GIB, memNo = x.n * cached * per, memYes = cached * per * (1 + (1 - h) * (x.n - 1));
            V.kv(out, [
              ["Cacheable (full blocks)", V.f(cached, 0) + " tokens"],
              ["Prefill skipped on a hit", V.f(100 * cached / tot, 1) + "%"],
              ["TTFT no cache → hit → average", V.f(t0, 1) + " ms → " + V.f(tHit, 1) + " ms → <b>" + V.f(tAvg, 1) + " ms</b>"],
              ["Average TTFT saved", "<b>" + V.f(t0 - tAvg, 1) + " ms</b> per request"],
              ["Prefix KV memory (8B)", V.f(memNo, 2) + " GiB → <b>" + V.f(memYes, 2) + " GiB</b>"]
            ]);
            V.gantt(out, ["no cache", "average"], [
              { lane: 0, x: 0, w: x.p / x.sp * 1e3, l: "prefix", c: C.blue }, { lane: 0, x: x.p / x.sp * 1e3, w: x.q / x.sp * 1e3, l: "q", c: C.orange },
              { lane: 1, x: 0, w: (x.p - h * cached) / x.sp * 1e3, l: "", c: C.blue }, { lane: 1, x: (x.p - h * cached) / x.sp * 1e3, w: x.q / x.sp * 1e3, l: "q", c: C.orange }
            ], { T: Math.max(t0, 0.01), unit: "ms" });
            V.bars(out, [{ l: "KV without sharing", v: memNo, c: C.red }, { l: "KV with sharing", v: memYes, c: C.green }], { unit: "GiB", digits: 2 });
          });
        }
      },
      {
        t: "What engineers watch",
        say: "Prefix caching only works if prompts are built cache-friendly and the router sends similar requests to the same replica.",
        v: (box, s, V) => {
          V.html(box, "<b>✗ Cache-hostile</b> — dynamic text first");
          V.tokens(box, [{ t: "[12:03:07]", c: C.red }, { t: "[user 4711]", c: C.red }, { t: "system prompt…", c: C.blue, dim: true }, { t: "tools…", c: C.blue, dim: true }, { t: "question", c: C.orange }]);
          V.html(box, "<b>✓ Cache-friendly</b> — static first, dynamic last");
          V.tokens(box, [{ t: "system prompt…", c: C.blue, on: true }, { t: "tools…", c: C.blue, on: true }, { t: "few-shot…", c: C.blue, on: true }, { t: "[user 4711]", c: C.orange }, { t: "question", c: C.orange }]);
          V.cmp(box, [
            { h: "vLLM: hash chain", c: C.blue, items: ["Full blocks keyed by H(parent, tokens)", "Free blocks double as cache (LRU)", "On by default in V1"] },
            { h: "SGLang: radix tree", c: C.purple, items: ["Prefixes stored as a token tree (RadixAttention)", "Any shared prefix length matches", "LRU on leaves"] },
            { h: "Metrics", c: C.green, items: ["Prefix-cache hit rate (tokens hit ÷ queried)", "TTFT p50/p99 with vs without", "Hit rate per replica → cache-aware routing (D5)"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "4,096-token system prompt + 200-token question, full prefix hit. What % of prefill is skipped?", num: 95.3, tol: 0.01, unit: "%",
        why: "4,096 ÷ 4,296 = 0.953. 4,096 is exactly 256 blocks of 16, so every system token is cacheable." },
      { q: "A 1,000-token shared prefix with 16-token blocks: how many tokens can be served from the cache?", num: 992, tol: 0.001, unit: "tokens",
        why: "Only full blocks are hashed: floor(1000 ÷ 16) = 62 blocks = 992 tokens. The last 8 are recomputed." },
      { q: "Why must a block's hash include the parent block's hash?", opts: ["To make hashing faster", "Because a token's KV depends on every earlier token, so equal tokens after a different prefix have different KV", "To support LRU", "Because blocks are 16 tokens"], a: 1,
        why: "Attention mixes in all earlier tokens; the chain makes the key identify the whole prefix." },
      { q: "A request finishes and a block's refcount drops to 0. With prefix caching on, the block is…", opts: ["Zeroed and freed immediately", "Kept as cache and put on an LRU list; evicted only when space is needed", "Swapped to CPU", "Kept forever"], a: 1,
        why: "Free-but-cached blocks are reused on a later hit, or evicted LRU-first when the allocator needs a block." }
    ],
    build: {
      task: "Write a prefix cache with a block hash chain and LRU eviction, then measure the hit rate.",
      steps: [
        "Split a token list into full 16-token blocks; hash each with (parent_hash, tuple(tokens)).",
        "Keep an OrderedDict hash → block id as the LRU cache with a fixed capacity.",
        "For each request: walk the chain, count hits until the first miss, insert the misses, evict LRU when full.",
        "Send 50 requests with one shared 4,096-token system prompt + random questions; print the token hit rate."
      ],
      code: `import random
from collections import OrderedDict
BS = 16

def block_hashes(tokens):
    h, out = None, []
    for i in range(0, len(tokens) - len(tokens) % BS, BS):
        h = hash((h, tuple(tokens[i:i + BS])))
        out.append(h)
    return out

class PrefixCache:
    def __init__(self, capacity):
        self.cap, self.lru = capacity, OrderedDict()

    def lookup_insert(self, tokens):
        hs, hit = block_hashes(tokens), 0
        for h in hs:                       # walk until the first miss
            if h not in self.lru:
                break
            self.lru.move_to_end(h)
            hit += 1
        for h in hs[hit:]:                 # new blocks enter the cache
            if len(self.lru) >= self.cap:
                self.lru.popitem(last=False)   # evict least recently used
            self.lru[h] = True
        return hit * BS

random.seed(0)
system = [random.randrange(128000) for _ in range(4096)]
cache, hit_tok, all_tok = PrefixCache(capacity=2000), 0, 0
for r in range(50):
    q = [random.randrange(128000) for _ in range(random.randint(50, 400))]
    hit_tok += cache.lookup_insert(system + q)
    all_tok += len(system) + len(q)
print(f"token hit rate {hit_tok / all_tok:.1%}")   # ~93%: only request 0 misses the prefix`,
      check: "Hit rate ≈ 93%. Put a random 'timestamp' token at position 0 of every request and watch it fall to 0%."
    },
    misc: [
      "Correctness: a cache hit must give bit-identical KV to a recompute only up to floating-point batch effects (topic F14). Engines also fold the LoRA adapter ID, multimodal inputs (image hashes) and sometimes a cache salt (for tenant isolation) into the hash — otherwise two tenants could share KV, or worse, time a hit to learn another user's prompt.",
      "Prefix caching skips the prefill FLOPs for the hit tokens, but the new tokens still attend over the full prefix, so attention reads the cached KV. TTFT therefore drops to roughly 'prefill of the new tokens + attention over the cache', not to zero.",
      "Cached blocks live in the 'free' part of the pool, so caching costs no capacity: an evictable block is handed out as soon as a running request needs it. Hit rate falls under memory pressure — the cache competes with live sequences. Offloading cached prefixes to CPU/NVMe extends it (topic M5).",
      "Across replicas, a hit only happens if the request lands where the prefix lives. Cache-aware/KV-aware routing (topic D5) hashes the prefix to pick a replica; random load balancing quietly divides your hit rate by the number of replicas."
    ]
  };
  L.M4 = {
    min: 45,
    goals: [
      "Describe what the scheduler does when the KV pool runs out mid-decode",
      "Compute recompute cost (FLOPs ÷ FLOP/s) and swap cost (bytes ÷ PCIe) for a victim",
      "Find the crossover where one beats the other, and say why vLLM V1 defaults to recompute",
      "Recognise a preemption storm and its fix"
    ],
    frames: [
      {
        t: "The pool runs dry mid-decode",
        say: "Running requests grow by one token per step. When one needs a new block and none is free, someone must give memory back.",
        steps: 3,
        v: (box, s, V) => {
          const own = ["A", "A", "A", "A", "B", "B", "B", "C", "C", "C", "C", "C", "D", "D", "D", "D"];
          const col = { A: C.blue, B: C.purple, C: C.green, D: C.orange };
          V.grid(box, 2, 8, (r, c) => {
            const o = own[r * 8 + c];
            if (s === 2 && o === "D") return r * 8 + c === 12 ? { c: C.blue, t: "A4", b: C.lime } : { c: "var(--panel2)", t: "free" };
            return { c: col[o], t: o, b: s >= 1 && o === "D" ? C.red : null };
          }, { cell: 48, caption: "16-block pool · arrival order A → B → C → D" });
          V.tokens(box, [{ t: "A needs block #5", c: C.blue, on: true }, { t: s === 0 ? "free blocks: 0" : s === 1 ? "✗ allocation fails" : "✓ A continues", c: s === 1 ? C.red : s === 2 ? C.green : C.gray, on: s > 0 }]);
          V.callout(box, ["All 16 blocks are in use. Request A just filled its last block.",
            "No free block. The scheduler picks a <b>victim</b> — in vLLM, the most recently arrived running request (D), so older requests finish first.",
            "D's blocks are released (recompute) or copied out (swap). A gets a block. D waits and resumes later."][s], s === 1 ? "warn" : "key");
        }
      },
      {
        t: "Two ways to evict a victim",
        say: "Recompute throws D's KV away and re-prefills later. Swap copies D's KV to CPU memory and copies it back later.",
        steps: 4,
        v: (box, s, V) => {
          V.html(box, "<b>Recompute</b> — costs GPU compute later");
          V.flow(box, [{ l: "drop D's KV", s: "blocks → free list", c: C.red }, { l: "D → waiting queue", s: "keeps its tokens", c: C.gray },
            { l: "re-prefill", s: "prompt + generated so far", c: C.purple }, { l: "resume decode", c: C.green }], s);
          V.html(box, "<b>Swap</b> — costs PCIe bandwidth twice + host RAM");
          V.flow(box, [{ l: "copy GPU → CPU", s: "KV bytes over PCIe", c: C.orange }, { l: "D waits", s: "CPU RAM holds KV", c: C.gray },
            { l: "copy CPU → GPU", s: "same bytes back", c: C.orange }, { l: "resume decode", c: C.green }], s);
          V.callout(box, ["Both free the GPU blocks right away.", "The victim keeps its token IDs either way, so nothing user-visible is lost.",
            "Recompute = 2 × params × tokens FLOPs. Swap = 2 × KV bytes over the PCIe link.",
            "Recompute needs no host memory and no copy engine bookkeeping. That simplicity is why vLLM V1 defaults to it."][s]);
        }
      },
      {
        t: "On the timeline",
        say: "Llama-3-8B, victim with 4,096 tokens, H100 at ~600 TFLOP/s effective, PCIe5 at ~50 GB/s effective.",
        steps: 3,
        v: (box, s, V) => {
          const rec = 2 * 8e9 * 4096 / 6e14 * 1e3, sw = 4096 * 131072 / 50e9 * 1e3;
          const it = [];
          if (s !== 1) {
            it.push({ lane: 0, x: 0, w: 40, l: "others decode", c: C.green }, { lane: 0, x: 40, w: rec, l: "re-prefill D " + V.f(rec, 0) + " ms", c: C.purple },
              { lane: 0, x: 40 + rec, w: 20, l: "D decodes", c: C.blue });
          }
          if (s >= 1) {
            it.push({ lane: 2, x: 0, w: 170, l: "others decode (GPU never stalls for D)", c: C.green },
              { lane: 3, x: 0, w: sw, l: "out", c: C.orange }, { lane: 3, x: 40, w: sw, l: "in", c: C.orange },
              { lane: 2, x: 40 + sw, w: 20, l: "D", c: C.blue });
          }
          V.gantt(box, ["recompute: GPU", "recompute: PCIe", "swap: GPU", "swap: PCIe"], it, { T: 180, unit: "ms", tick: 20,
            marks: [{ x: 40, l: "room for D again", c: C.gray }] });
          V.callout(box, ["Recompute: " + V.f(rec, 0) + " ms of GPU work (2 × 8e9 × 4,096 = 65.5 TFLOP) that other requests must share.",
            "Swap: 512 MiB out (" + V.f(sw, 1) + " ms) and later 512 MiB back in (" + V.f(sw, 1) + " ms) on the copy engine, overlapping with compute.",
            "Here swap is ~5× cheaper (21 ms vs 109 ms). But it needs 512 MiB of pinned host RAM per victim and a free PCIe link."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Worked numbers: KV size decides",
        say: "Per token, recompute costs 2 × params FLOPs and swap costs 2 × KV bytes. Big KV per token (MHA) makes swap lose its edge.",
        steps: 2,
        v: (box, s, V) => {
          const T = 4096, eff = 6e14, bw = 50e9;
          const r8 = 2 * 8e9 * T / eff * 1e3, s8 = 2 * T * 131072 / bw * 1e3;
          const r7 = 2 * 6.7e9 * T / eff * 1e3, s7 = 2 * T * 524288 / bw * 1e3;
          V.bars(box, [
            { l: "8B (GQA) recompute", v: r8, c: C.purple }, { l: "8B (GQA) swap", v: s8, c: C.orange },
            { l: "7B (MHA) recompute", v: r7, c: C.purple, dim: s < 1 }, { l: "7B (MHA) swap", v: s7, c: C.orange }
          ].filter((_, i) => s >= 1 || i < 2), { unit: "ms", digits: 1, max: 120 });
          V.kv(box, [
            ["8B, 4,096 tokens", "recompute 2·8e9·4096 ÷ 600 TF = <b>" + V.f(r8, 0) + " ms</b> · swap 2 × 512 MiB ÷ 50 GB/s = <b>" + V.f(s8, 1) + " ms</b>"],
            ["7B MHA, 4,096 tokens", s >= 1 ? "recompute " + V.f(r7, 1) + " ms · swap 2 × 2 GiB ÷ 50 GB/s = " + V.f(s7, 1) + " ms → <b>nearly a tie</b>" : "?"]
          ]);
        }
      },
      {
        t: "Lab: find the crossover",
        say: "Real swaps also pay a fixed cost (many small block copies, sync, scheduling). That makes recompute win for short victims.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: MODEL_OPTS },
            { id: "t", l: "Victim tokens (prompt + generated)", min: 128, max: 32768, step: 128, v: 4096 },
            { id: "b", l: "KV dtype bytes (2 = BF16, 1 = FP8)", min: 1, max: 2, step: 1, v: 2 },
            { id: "bw", l: "PCIe bandwidth available (GB/s)", min: 5, max: 64, step: 1, v: 50 },
            { id: "tf", l: "Effective prefill TFLOP/s", min: 50, max: 2000, step: 50, v: 600 },
            { id: "ov", l: "Swap fixed overhead (ms)", min: 0, max: 20, step: 0.5, v: 2 }
          ], (x, out) => {
            const m = MODELS[x.m], kv = KVB(m, x.b), P = PARAMS[x.m];
            const r = 2 * P / (x.tf * 1e12) * 1e3, w = 2 * kv / (x.bw * 1e9) * 1e3;   // ms per token
            const rec = r * x.t, sw = x.ov + w * x.t;
            const cross = r > w ? x.ov / (r - w) : null;
            V.kv(out, [
              ["Recompute", V.f(r * 1e3, 1) + " µs/token × " + V.f(x.t, 0) + " = <b>" + fmtT(rec / 1e3) + "</b>"],
              ["Swap (out + in)", V.f(x.ov, 1) + " ms + " + V.f(w * 1e3, 1) + " µs/token × " + V.f(x.t, 0) + " = <b>" + fmtT(sw / 1e3) + "</b>"],
              ["Cheaper now", rec <= sw ? "<b style='color:" + C.purple + "'>recompute</b> (" + V.f(sw / Math.max(rec, 1e-9), 1) + "× cheaper)" : "<b style='color:" + C.orange + "'>swap</b> (" + V.f(rec / Math.max(sw, 1e-9), 1) + "× cheaper)"],
              ["Crossover", cross == null ? "none — per-token swap is slower than recompute: <b>always recompute</b>" : "swap wins above <b>" + V.f(cross, 0) + " tokens</b>"],
              ["Host RAM for this victim", V.f(kv * x.t / GIB, 2) + " GiB pinned"]
            ]);
            const pts = k => { const a = []; for (let i = 0; i <= 32; i++) { const T = 32768 * i / 32; a.push([T, k(T)]); } return a; };
            const marks = [{ x: x.t, l: "victim", c: C.gray }];
            if (cross != null && cross <= 32768) marks.push({ x: cross, l: "crossover", c: C.red });
            chart(out, [{ l: "recompute", c: C.purple, pts: pts(T => r * T) }, { l: "swap", c: C.orange, pts: pts(T => x.ov + w * T) }],
              { xmax: 32768, xl: "victim length (tokens)", yfmt: v => V.f(v, 0) + " ms", marks });
          });
        }
      },
      {
        t: "Preemption storms",
        say: "Admit too many requests and they keep evicting each other: every preemption repeats work, so throughput collapses while the GPU looks busy.",
        steps: 2,
        v: (box, s, V) => {
          const it = s === 0 ? [
            { lane: 0, x: 0, w: 3, l: "run", c: C.blue }, { lane: 0, x: 3, w: 2, l: "evicted", c: C.red, o: 0.3 }, { lane: 0, x: 5, w: 2, l: "re-prefill", c: C.purple }, { lane: 0, x: 7, w: 2, l: "run", c: C.blue }, { lane: 0, x: 9, w: 2, l: "evicted", c: C.red, o: 0.3 }, { lane: 0, x: 11, w: 2, l: "re-prefill", c: C.purple },
            { lane: 1, x: 0, w: 1, l: "", c: C.blue }, { lane: 1, x: 1, w: 2, l: "evicted", c: C.red, o: 0.3 }, { lane: 1, x: 3, w: 2, l: "re-prefill", c: C.purple }, { lane: 1, x: 5, w: 2, l: "run", c: C.blue }, { lane: 1, x: 7, w: 2, l: "evicted", c: C.red, o: 0.3 }, { lane: 1, x: 9, w: 2, l: "re-prefill", c: C.purple }, { lane: 1, x: 11, w: 2, l: "run", c: C.blue }
          ] : [
            { lane: 0, x: 0, w: 6, l: "run to completion ✓", c: C.blue }, { lane: 1, x: 0, w: 6, l: "waits in queue", c: C.gray, o: 0.3 }, { lane: 1, x: 6, w: 6, l: "run to completion ✓", c: C.blue }
          ];
          V.gantt(box, ["request A", "request B"], it, { T: 13, unit: "steps", tick: 1 });
          V.callout(box, s === 0
            ? "Thrashing: A and B take turns evicting each other. Purple = repeated work. Watch the <b>num_preemptions</b> counter and the vLLM warning about preempted sequences."
            : "Fix: admission control (topic S4) — admit only what the KV pool can carry to completion, cap max_num_seqs, keep some headroom, or add memory (FP8 KV, topic M6).", s === 0 ? "warn" : "ok");
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B victim with 4,096 tokens (BF16 KV, 128 KiB/token). Swap out + in over 50 GB/s takes how many ms?", num: 21.5, tol: 0.03, unit: "ms",
        why: "4,096 × 128 KiB = 512 MiB = 0.537 GB each way → 1.074 GB ÷ 50 GB/s ≈ 21.5 ms." },
      { q: "Same victim, recompute at 600 TFLOP/s effective. How many ms?", num: 109, tol: 0.03, unit: "ms",
        why: "2 × 8e9 × 4,096 = 6.55e13 FLOP ÷ 6e14 FLOP/s ≈ 0.109 s." },
      { q: "When is recompute the better choice?", opts: ["Long sequences on an idle PCIe link", "Short sequences, a busy PCIe link, spare compute, or little host RAM", "Whenever the model uses GQA", "Never — swap is always cheaper"], a: 1,
        why: "Fixed swap overheads dominate short victims; a busy link or no pinned host memory makes swap slow or impossible." },
      { q: "Throughput collapses and num_preemptions climbs while GPU utilisation stays high. Most likely cause?", opts: ["Too few requests", "A preemption storm from over-admission", "Slow tokenizer", "Low temperature"], a: 1,
        why: "Requests keep evicting each other and redoing prefill. Fix with admission control and headroom." }
    ],
    build: {
      task: "Write a break-even calculator: recompute vs swap by context length.",
      steps: [
        "recompute_ms(params, tokens, tflops) = 2·params·tokens ÷ FLOP/s.",
        "swap_ms(kv_bytes_per_token, tokens, gbps, overhead_ms) = overhead + 2·bytes ÷ bandwidth.",
        "Print a table over 256 … 32K tokens for Llama-3-8B and Llama-2-7B (MHA).",
        "Solve for the crossover length analytically and check it against the table."
      ],
      code: `def recompute_ms(params, tokens, tflops=600):
    return 2 * params * tokens / (tflops * 1e12) * 1e3

def swap_ms(kv_per_tok, tokens, gbps=50, overhead_ms=2.0):
    return overhead_ms + 2 * kv_per_tok * tokens / (gbps * 1e9) * 1e3

def crossover(params, kv_per_tok, tflops=600, gbps=50, overhead_ms=2.0):
    r = 2 * params / (tflops * 1e12) * 1e3          # ms per token
    w = 2 * kv_per_tok / (gbps * 1e9) * 1e3
    return overhead_ms / (r - w) if r > w else float("inf")

MODELS = {"llama3-8b": (8.0e9, 2 * 32 * 8 * 128 * 2),
          "llama2-7b": (6.7e9, 2 * 32 * 32 * 128 * 2)}
for name, (P, kv) in MODELS.items():
    print(f"{name}: crossover ~{crossover(P, kv):.0f} tokens")
    for T in (256, 1024, 4096, 16384, 32768):
        r, s = recompute_ms(P, T), swap_ms(kv, T)
        print(f"  {T:6d} tok  recompute {r:8.1f} ms  swap {s:8.1f} ms  -> {'swap' if s < r else 'recompute'}")`,
      check: "8B: crossover ≈ 93 tokens; at 4,096 tokens recompute ≈ 109 ms and swap ≈ 23.5 ms (21.5 + 2 overhead). 7B MHA: crossover ≈ 1,470 tokens."
    },
    misc: [
      "The linear recompute formula ignores attention FLOPs, which grow with T² (≈ 2 × layers × T² × d_model for causal prefill). For long victims recompute gets even more expensive, so swap — or offload (topic M5) — wins more clearly at 32K+ tokens.",
      "Recompute is not free even when it looks cheap: the re-prefill shares the GPU with everyone else's decode steps, raising their TPOT. With chunked prefill (topic S3) the re-prefill is sliced into the token budget, which smooths the hit but stretches the victim's delay.",
      "Swap needs pinned host memory sized for the worst case and a copy stream that doesn't fight with other traffic (weight loading, KV offload connectors, tensor-parallel traffic over PCIe). vLLM V0 supported swap; V1 removed it and recomputes, relying on prefix caching to make re-prefill partly free (topic M3).",
      "Interview angle: preemption is a symptom. The real fix is admission control (S4) and budgeting the KV pool (M7): a well-tuned server should preempt rarely, and a steady preemption rate means you are over-admitting."
    ]
  };
  const TIERS = {
    cpu: { l: "CPU DRAM (PCIe5)", bw: 50, ov: 0.1, cap: 1000, c: C.green },
    rdma: { l: "Remote node RAM (RDMA 400G)", bw: 45, ov: 0.5, cap: 8000, c: C.teal },
    nvme4: { l: "Local NVMe ×4", bw: 25, ov: 0.3, cap: 30000, c: C.sky },
    nvme: { l: "Local NVMe ×1", bw: 6, ov: 0.2, cap: 7680, c: C.yellow },
    store: { l: "Remote storage (NFS/S3)", bw: 2, ov: 5, cap: 1e6, c: C.red }
  };
  const recomputeFlops = (k, T) => 2 * PARAMS[k] * T + 2 * MODELS[k].L * T * T * DMODEL[k];

  L.M5 = {
    min: 45,
    goals: [
      "Draw the KV storage ladder (HBM → DRAM → NVMe → remote) with capacity and bandwidth",
      "Apply the break-even rule: reload if KV bytes ÷ bandwidth < prefill time",
      "Explain why layer-by-layer transfer overlaps copy with compute",
      "Spot when reloading loses (short prefixes, slow tiers)"
    ],
    frames: [
      {
        t: "The KV cache is a storage hierarchy",
        say: "Each step down is ~10× bigger and much slower. GPU memory holds the live KV; lower tiers keep prefixes alive for reuse.",
        steps: 4,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 280);
          const tiers = [
            ["GPU HBM", "80 GB · 3,350 GB/s", "~0.6M tokens (8B)", C.purple],
            ["CPU DRAM", "0.5–2 TB · ~50 GB/s over PCIe5", "~4–15M tokens", C.green],
            ["Local NVMe", "4–30 TB · ~6 GB/s per drive", "~30–230M tokens", C.yellow],
            ["Remote KV store", "cluster RAM/SSD · RDMA ~50 GB/s, storage ~2 GB/s", "practically unbounded", C.red]
          ];
          tiers.forEach((t, i) => {
            const w = 220 + i * 120, x = 360 - w / 2;
            V.rbox(sv, x, 10 + i * 66, w, 56, t[0], { c: t[3], on: s === i, dim: i > s, sub: t[1] });
            if (i <= s) V.text(sv, 712, 38 + i * 66, t[2], { anchor: "end", size: 11, color: t[3], weight: 600 });
          });
          V.text(sv, 8, 38, "fast", { anchor: "start", size: 11, opacity: 0.7 });
          V.text(sv, 8, 236, "big", { anchor: "start", size: 11, opacity: 0.7 });
          V.callout(box, ["HBM: where attention reads KV every decode step. 80 GB ÷ 128 KiB ≈ 610K Llama-3-8B tokens — before weights.",
            "CPU DRAM: 10–25× more room. The PCIe link (~50 GB/s effective), not DRAM, is the bottleneck.",
            "NVMe: huge and cheap but ~6 GB/s per drive. Stripe several drives (or use GPUDirect Storage) to go faster.",
            "Remote: another node's RAM over RDMA (Mooncake, NIXL) or shared storage. Lets any replica reuse any prefix."][s]);
        }
      },
      {
        t: "Why keep KV at all: the user comes back",
        say: "Multi-turn chat: while the user reads and types, the GPU needs the space. Offload turn 1's KV instead of deleting it.",
        steps: 3,
        v: (box, s, V) => {
          const it = [{ lane: 0, x: 0, w: 3, l: "prefill T1", c: C.purple }, { lane: 0, x: 3, w: 3, l: "decode", c: C.blue }, { lane: 2, x: 6, w: 8, l: "user reads & types…", c: C.gray, o: 0.35 }];
          if (s >= 1) it.push({ lane: 1, x: 6, w: 1.2, l: "out", c: C.green });
          if (s >= 2) it.push({ lane: 1, x: 14, w: 1.2, l: "reload", c: C.green }, { lane: 0, x: 15.2, w: 1, l: "T2", c: C.purple }, { lane: 0, x: 16.2, w: 3, l: "decode", c: C.blue });
          V.gantt(box, ["GPU", "PCIe", "user"], it, { T: 20, unit: "time", tick: 2 });
          V.callout(box, ["Turn 1 builds the KV for system prompt + question + answer.",
            "Idle user → copy the KV to CPU RAM (or NVMe) and free the GPU blocks for other users.",
            "Turn 2: reload the old KV and prefill <b>only</b> the new message. Without offload you'd re-prefill the whole history."][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Break-even per token: load or recompute?",
        say: "Llama-3-8B: one token's KV is 128 KiB; recomputing it costs 2 × 8B = 16 GFLOP. At ~600 TFLOP/s that's 26.7 µs.",
        v: (box, s, V) => {
          const rec = 16e9 / 6e14 * 1e6;
          const items = Object.keys(TIERS).map(k => ({ l: TIERS[k].l, v: 131072 / (TIERS[k].bw * 1e9) * 1e6, c: TIERS[k].c }));
          items.push({ l: "recompute (600 TF)", v: rec, c: C.purple, note: "break-even" });
          V.bars(box, items.map(x => Object.assign(x, { note: x.note || (x.v < rec ? "load wins" : "recompute wins") })), { unit: "µs/token", digits: 1 });
          V.callout(box, "<b>Rule:</b> reload wins if KV bytes ÷ bandwidth &lt; prefill time for the same tokens. At 25 GB/s: 128 KiB → 5.2 µs vs 26.7 µs → loading is ~5× faster. GQA (fewer KV bytes) and bigger models (more FLOPs per token) favour loading even more.", "ok");
        }
      },
      {
        t: "Transfer engineering: overlap copy with compute",
        say: "Don't wait for all 32 layers to arrive. Copy layer i+1 while layer i computes; the copy hides behind the prefill of the new tokens.",
        steps: 2,
        v: (box, s, V) => {
          const it = [];
          for (let i = 0; i < 8; i++) {
            if (s === 0) { it.push({ lane: 0, x: i, w: 1, l: "L" + (4 * i) + "+", c: C.green }); it.push({ lane: 1, x: 8 + i * 0.8, w: 0.8, l: "L" + (4 * i) + "+", c: C.purple }); }
            else { it.push({ lane: 0, x: i, w: 1, l: "L" + (4 * i) + "+", c: C.green }); it.push({ lane: 1, x: i + 1, w: 0.8, l: "L" + (4 * i) + "+", c: C.purple }); }
          }
          V.gantt(box, ["copy (PCIe/RDMA)", "GPU compute"], it, { T: 15, unit: "chunks", tick: 1,
            marks: [{ x: s === 0 ? 14.4 : 8.8, l: "done", c: C.green }] });
          V.flow(box, [{ l: "prefix lookup", s: "block hashes (M3)", c: C.gray }, { l: "allocate GPU blocks", s: "paged pool (M2)", c: C.blue },
            { l: "DMA from pinned host", s: "big contiguous chunks", c: C.green }, { l: "attention uses it", s: "layer by layer", c: C.purple }], s === 0 ? 2 : 3);
          V.callout(box, s === 0 ? "Serial: load everything, then compute → the copy time adds fully to TTFT."
            : "Pipelined per layer: TTFT ≈ max(copy, compute) instead of the sum. Tools: <b>LMCache</b> (vLLM connector), <b>Mooncake</b> (KV store), <b>NIXL</b> (NVIDIA transfer library used by Dynamo).", s === 1 ? "ok" : "key");
        }
      },
      {
        t: "Worked example: a 32K-token conversation",
        say: "Llama-3-8B, 32,768 tokens of history = 4 GiB of BF16 KV. Recompute includes the T² attention term: ≈ 806 TFLOP ≈ 1.34 s at 600 TF.",
        v: (box, s, V) => {
          const T = 32768, bytes = T * 131072, rec = recomputeFlops("8b", T) / 6e14;
          const items = Object.keys(TIERS).map(k => {
            const t = TIERS[k].ov / 1e3 + bytes / (TIERS[k].bw * 1e9);
            return { l: TIERS[k].l, v: t * 1e3, c: TIERS[k].c, note: t < rec ? V.f(rec / t, 1) + "× faster" : "slower ✗" };
          });
          items.push({ l: "recompute", v: rec * 1e3, c: C.purple });
          V.bars(box, items, { unit: "ms", digits: 0 });
          V.kv(box, [["KV bytes", "32,768 × 128 KiB = <b>4 GiB</b> (4.29 GB)"], ["CPU reload", "4.29 GB ÷ 50 GB/s ≈ <b>86 ms</b>"],
            ["Recompute", "2·8e9·32768 + 2·32·32768²·4096 ≈ 8.1e14 FLOP → <b>" + V.f(rec, 2) + " s</b>"]]);
        }
      },
      {
        t: "Lab: reload or recompute?",
        say: "Pick a model, history length and tier. Recompute counts the linear FLOPs plus the attention T² term.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: MODEL_OPTS },
            { id: "t", l: "Session history (tokens)", min: 256, max: 131072, step: 256, v: 32768 },
            { id: "tier", l: "Tier holding the KV", v: "cpu", opts: Object.keys(TIERS).map(k => [k, TIERS[k].l + " (~" + TIERS[k].bw + " GB/s)"]) },
            { id: "tf", l: "Effective prefill TFLOP/s", min: 100, max: 2000, step: 50, v: 600 }
          ], (x, out) => {
            const m = MODELS[x.m], tr = TIERS[x.tier], per = KVB(m, 2), bytes = per * x.t;
            const load = tr.ov / 1e3 + bytes / (tr.bw * 1e9), rec = recomputeFlops(x.m, x.t) / (x.tf * 1e12);
            const win = load < rec;
            V.kv(out, [
              ["KV for this session", V.f(bytes / GIB, 2) + " GiB (" + V.f(per / 1024, 0) + " KiB/token)"],
              ["Reload from " + tr.l, V.f(tr.ov, 1) + " ms setup + " + V.f(bytes / 1e9, 2) + " GB ÷ " + tr.bw + " GB/s = <b>" + fmtT(load) + "</b>"],
              ["Recompute", V.f(recomputeFlops(x.m, x.t) / 1e12, 0) + " TFLOP ÷ " + x.tf + " TF/s = <b>" + fmtT(rec) + "</b>"],
              ["Verdict", win ? "<b style='color:" + C.green + "'>reload</b>, " + V.f(rec / load, 1) + "× faster" : "<b style='color:" + C.red + "'>recompute</b>, " + V.f(load / rec, 1) + "× faster"],
              ["Sessions this tier can hold", "~" + V.f(Math.floor(tr.cap * 1e9 / bytes), 0) + " (≈ " + V.f(tr.cap / 1000, 1) + " TB)"]
            ]);
            V.bars(out, [{ l: "reload: " + tr.l, v: load * 1e3, c: tr.c }, { l: "recompute", v: rec * 1e3, c: C.purple }], { unit: "ms", digits: 1 });
            const xs = []; for (let i = 0; i <= 32; i++) xs.push(131072 * i / 32);
            chart(out, [{ l: "reload", c: tr.c, pts: xs.map(T => [T, (tr.ov / 1e3 + per * T / (tr.bw * 1e9)) * 1e3]) },
              { l: "recompute", c: C.purple, pts: xs.map(T => [T, recomputeFlops(x.m, T) / (x.tf * 1e12) * 1e3]) }],
              { xmax: 131072, xl: "history length (tokens)", yfmt: v => V.f(v, 0) + " ms", marks: [{ x: x.t, l: "this session", c: C.gray }] });
          });
        }
      },
      {
        t: "Pitfall: short prefixes and fixed costs",
        say: "Every reload pays lookup + setup + many small copies. For short prefixes that fixed cost beats the tiny recompute.",
        v: (box, s, V) => {
          const ov = 2, w = 131072 / 25e9 * 1e3, r = 16e9 / 6e14 * 1e3, cross = ov / (r - w);
          const xs = []; for (let i = 0; i <= 32; i++) xs.push(1024 * i / 32);
          chart(box, [{ l: "reload (2 ms lookup + 25 GB/s)", c: C.green, pts: xs.map(T => [T, ov + w * T]) }, { l: "recompute (linear, 600 TF)", c: C.purple, pts: xs.map(T => [T, r * T]) }],
            { xmax: 1024, xl: "prefix length (tokens), Llama-3-8B", yfmt: v => V.f(v, 1) + " ms", marks: [{ x: cross, l: "≈ " + V.f(cross, 0) + " tokens" }] });
          V.cmp(box, [
            { h: "Engineers watch", c: C.blue, items: ["Offload hit rate and bytes moved per tier", "Reload latency p99 vs prefill p99", "Pinned host memory and PCIe contention"] },
            { h: "Design rules", c: C.green, items: ["Only offload / reload prefixes above a minimum length", "Move big chunks (e.g. 256 tokens), not 16-token blocks", "Pipeline per layer; never block the decode loop"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "Llama-3-8B: time to load one token's KV (128 KiB) at 25 GB/s, in µs?", num: 5.24, tol: 0.03, unit: "µs",
        why: "131,072 B ÷ 25e9 B/s = 5.24 µs — vs ~27 µs to recompute 16 GFLOP at 600 TFLOP/s." },
      { q: "A 32,768-token Llama-3-8B history (BF16 KV) reloaded from CPU over 50 GB/s takes about how many ms (ignore setup)?", num: 85.9, tol: 0.03, unit: "ms",
        why: "32,768 × 131,072 B = 4.29 GB ÷ 50 GB/s ≈ 86 ms. Recompute is ~1.3 s." },
      { q: "What is the break-even rule for loading KV vs recomputing it?", opts: ["Load if KV bytes ÷ link bandwidth < prefill time for the same tokens", "Always recompute; it's simpler", "Load only if the model is MHA", "Load if the prefix is shorter than one block"], a: 0,
        why: "Compare transfer time with prefill time. GQA makes bytes small and big models make FLOPs large, so loading usually wins." },
      { q: "Why does layer-by-layer transfer cut TTFT?", opts: ["It compresses KV", "Copy of layer i+1 overlaps compute of layer i, so TTFT ≈ max(copy, compute) not the sum", "It removes the PCIe link", "It skips attention"], a: 1,
        why: "Pipelining hides the transfer behind the prefill of the new tokens." }
    ],
    build: {
      task: "Write a tier calculator: reload vs recompute for a session, per tier.",
      steps: [
        "Describe tiers as (name, GB/s, setup ms). Model as (params, layers, d_model, KV bytes/token).",
        "reload = setup + bytes ÷ BW. recompute = (2·P·T + 2·L·T²·d) ÷ FLOP/s.",
        "Print a table for 1K, 8K, 32K and 128K histories, marking the winner.",
        "Find the shortest prefix where reload from each tier starts to win."
      ],
      code: `TIERS = [("cpu-dram", 50, 0.1), ("rdma", 45, 0.5), ("nvme-x4", 25, 0.3),
         ("nvme-x1", 6, 0.2), ("remote-storage", 2, 5.0)]
P, LAYERS, D, KV = 8.0e9, 32, 4096, 2 * 32 * 8 * 128 * 2     # Llama-3-8B
TFLOPS = 600e12

def reload_s(tokens, gbps, setup_ms):
    return setup_ms / 1e3 + KV * tokens / (gbps * 1e9)

def recompute_s(tokens):
    return (2 * P * tokens + 2 * LAYERS * tokens**2 * D) / TFLOPS

def min_winning_prefix(gbps, setup_ms):
    for t in range(16, 1 << 20, 16):
        if reload_s(t, gbps, setup_ms) < recompute_s(t):
            return t
    return None

for t in (1024, 8192, 32768, 131072):
    row = [f"{n}:{reload_s(t, bw, ov)*1e3:7.1f}" for n, bw, ov in TIERS]
    print(f"{t:6d} tok  recompute {recompute_s(t)*1e3:8.1f} ms | " + "  ".join(row))
for n, bw, ov in TIERS:
    print(f"{n:15s} reload wins from ~{min_winning_prefix(bw, ov)} tokens")`,
      check: "At 32K tokens: recompute ≈ 1,343 ms, cpu-dram ≈ 86 ms, remote-storage ≈ 2,152 ms (loses). Fast tiers win from a few dozen tokens; remote-storage only wins beyond ~89K tokens, where the T² attention term makes recompute explode."
    },
    misc: [
      "Bandwidth numbers are effective, not peak: PCIe5 x16 is 64 GB/s raw and ~50 GB/s in practice with pinned memory and large copies; pageable memory or 16-token copies can drop it below 10 GB/s. Batching blocks into large contiguous chunks matters as much as the link itself.",
      "The rule flips with model shape. MHA models (512 KiB/token for Llama-2-7B) move 4× more bytes per token, so slow tiers lose; MLA models (DeepSeek) store tiny latents, so even NVMe reloads beat recompute. Bigger models make recompute costlier per token while GQA keeps KV small — that's why offload is now standard for 70B-class serving.",
      "Offload interacts with prefix caching (topic M3): the block hash is the key in every tier, so a lookup walks GPU → CPU → disk → remote until the first miss. It also enables prefill/decode disaggregation (topic D4), where KV computed on a prefill node is shipped to a decode node over RDMA — the same transfer problem at cluster scale.",
      "Don't forget reload consumes the same PCIe link as swap-based preemption (topic M4), weight loading and host↔device traffic; contention shows up as TTFT p99 spikes, not averages."
    ]
  };
  const KV_DT = [["2", "FP16 / BF16"], ["1", "FP8 E4M3 (per-tensor/head scale)"], ["1.015625", "INT8 + FP16 scale per token·head"], ["0.5625", "INT4 + FP16 scale/zero per 64 values"]];
  const quantDemo = (x, bits) => {
    const qmax = Math.pow(2, bits - 1) - 1, sc = Math.max(...x.map(Math.abs)) / qmax;
    const q = x.map(v => Math.max(-qmax, Math.min(qmax, Math.round(v / sc))));
    return { sc, q, dq: q.map(v => v * sc) };
  };

  L.M6 = {
    min: 40,
    goals: [
      "Explain how a KV value is stored as scale × small number, and what the scale granularity means",
      "Compute capacity and decode-bandwidth gains from FP16 → FP8 / INT4 KV",
      "Name the quality risks and the kernel support you need before turning it on"
    ],
    frames: [
      {
        t: "Same tokens, fewer bytes",
        say: "Each element of K and V shrinks from 2 bytes to 1 (FP8/INT8) or ½ (INT4). Fewer bytes per token → more tokens in the same pool.",
        steps: 3,
        v: (box, s, V) => {
          const n = [16, 8, 4];
          V.grid(box, 3, 16, (r, c) => r > s ? null : c < n[r] ? { c: [C.blue, C.green, C.teal][r] } : (r === 2 && c === 4 ? { c: C.yellow, t: "s", o: 0.8 } : null),
            { rowLabels: ["FP16 · 2 B", "FP8 · 1 B", "INT4 · ½ B"], cell: 26, caption: "one KV element drawn as 16 bits; 's' = the small per-group scale overhead" });
          V.bars(box, [{ l: "FP16 / BF16", v: 128, c: C.blue }, { l: "FP8", v: 64, c: C.green }, { l: "INT4 (+ scales)", v: 36, c: C.teal }].slice(0, s + 1),
            { unit: "KiB/token (Llama-3-8B)", digits: 0, max: 128 });
          V.callout(box, ["Baseline: 2 × 32 × 8 × 128 × 2 B = 128 KiB per token.", "FP8: 64 KiB → <b>2×</b> the tokens, and attention reads half the bytes.",
            "INT4 with a scale per 64 values: 36 KiB → ~3.6×. Much riskier for quality."][s], s === 1 ? "ok" : "key");
        }
      },
      {
        t: "How a number is stored: scale × small integer",
        say: "Pick a scale so the largest value maps to the top code. Store integers; multiply back by the scale when attention reads them.",
        steps: 3,
        v: (box, s, V) => {
          const x = [0.12, -1.83, 0.45, 3.9, -0.07, 0.66, -2.4, 1.05];
          V.vec(box, x, { label: "K (FP16)", nums: true, digits: 2, max: 3.9 });
          if (s >= 1) {
            const bits = s === 1 ? 8 : 4, r = quantDemo(x, bits);
            V.vec(box, r.q, { label: "INT" + bits + " codes", nums: true, digits: 0 });
            V.vec(box, r.dq, { label: "dequant", nums: true, digits: 2, max: 3.9 });
            const err = x.map((v, i) => Math.abs(v - r.dq[i]));
            V.vec(box, err, { label: "|error|", nums: true, digits: 3, max: 0.3 });
            V.callout(box, "scale = max|x| ÷ " + (bits === 8 ? 127 : 7) + " = " + V.f(r.sc, 4) + " · worst error " + V.f(Math.max(...err), 3) +
              (bits === 4 ? " — small values like 0.12 and −0.07 collapse to 0." : " — tiny next to the values."), bits === 4 ? "warn" : "ok");
          } else V.callout(box, "8 numbers from one K head vector. Note the outlier 3.9: it sets the scale for everyone in its group.");
        }
      },
      {
        t: "Where the scale lives (granularity)",
        say: "One scale for the whole tensor is cheapest; finer groups track outliers better. Colour = cells that share one scale.",
        steps: 4,
        v: (box, s, V) => {
          const pal = [C.blue, C.green, C.orange, C.purple, C.teal, C.pink, C.yellow, C.sky, C.lime, C.red];
          V.grid(box, 8, 16, (r, c) => {
            const g = [0, Math.floor(c / 4), r * 4 + Math.floor(c / 4), c][s];
            return { c: pal[g % pal.length], o: 0.75, b: s === 3 && c % 4 === 3 ? C.red : null };
          }, { rowLabels: ["tok 0", "tok 1", "tok 2", "tok 3", "tok 4", "tok 5", "tok 6", "tok 7"], colLabels: ["h0", "", "", "", "h1", "", "", "", "h2", "", "", "", "h3", "", "", ""], cell: 22 });
          V.callout(box, ["<b>Per-tensor</b>: one scale per layer's K (and one for V). vLLM's FP8 KV default; FP8's exponent handles the range.",
            "<b>Per-head</b>: one scale per KV head — heads have very different ranges.",
            "<b>Per-token·head</b>: computed on the fly as each token is written. Standard for INT8 KV.",
            "<b>Per-channel (K)</b>: K has a few outlier channels (red outline) across all tokens. 2–4-bit schemes (KIVI) quantize K per channel and V per token."][s]);
        }
      },
      {
        t: "Decode reads fewer bytes too",
        say: "Every decode step reads all weights plus every live token's KV. Llama-3-8B on H100, batch 32 × 8K context.",
        steps: 2,
        v: (box, s, V) => {
          const kv16 = 32 * 8192 * 131072 / 1e9, w = 16, bw = 3.35;
          V.mem(box, [{ l: "weights", v: w, c: C.blue }, { l: "KV FP16", v: kv16, c: C.green }], 0, { title: "bytes read per decode step (GB) — FP16 KV" });
          if (s >= 1) V.mem(box, [{ l: "weights", v: w, c: C.blue }, { l: "KV FP8", v: kv16 / 2, c: C.teal }], 0, { title: "same batch with FP8 KV" });
          V.kv(box, [["FP16 step", V.f(w + kv16, 1) + " GB ÷ 3.35 TB/s ≈ <b>" + V.f((w + kv16) / bw, 1) + " ms</b>"],
            ["FP8 step", s >= 1 ? V.f(w + kv16 / 2, 1) + " GB ÷ 3.35 TB/s ≈ <b>" + V.f((w + kv16 / 2) / bw, 1) + " ms</b> → " + V.f((w + kv16) / (w + kv16 / 2), 2) + "× faster TPOT" : "?"]]);
        }
      },
      {
        t: "Worked example: a 52 GiB KV pool",
        say: "Same pool (H100 after weights and overhead, topic M7). Count tokens and 8K-token sessions per format.",
        v: (box, s, V) => {
          const pool = 52 * GIB, fmts = [["FP16", 2, C.blue], ["FP8", 1, C.green], ["INT4 + scales", 0.5625, C.teal]];
          const rows = fmts.map(f => { const per = KVB(MODELS["8b"], f[1]); const tok = Math.floor(pool / per); return { l: f[0], v: tok / 1000, c: f[2], note: Math.floor(tok / 8192) + " sessions of 8K" }; });
          V.bars(box, rows, { unit: "K tokens", digits: 0 });
          V.kv(box, [["FP16", "52 GiB ÷ 128 KiB = <b>425,984 tokens</b> (~420K)"], ["FP8", "÷ 64 KiB = <b>851,968</b> (2×)"], ["INT4", "÷ 36 KiB ≈ 1.51M (3.6×) — if quality holds"]]);
        }
      },
      {
        t: "Lab: dtype → sessions and decode bytes",
        say: "Choose the KV format, the free KV memory, context length and decode batch. See what fits and what each step reads.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model", v: "8b", opts: MODEL_OPTS },
            { id: "dt", l: "KV format", v: "1", opts: KV_DT },
            { id: "gb", l: "Free memory for KV (GB)", min: 5, max: 150, step: 1, v: 52 },
            { id: "ctx", l: "Tokens per session", min: 1024, max: 131072, step: 1024, v: 8192 },
            { id: "b", l: "Decode batch (sessions running)", min: 1, max: 256, step: 1, v: 32 }
          ], (x, out) => {
            const m = MODELS[x.m], per = KVB(m, x.dt), per16 = KVB(m, 2);
            const tok = Math.floor(x.gb * 1e9 / per), fit = Math.floor(tok / x.ctx), fit16 = Math.floor(x.gb * 1e9 / per16 / x.ctx);
            const kvStep = Math.min(x.b, fit) * x.ctx * per / 1e9, kvStep16 = Math.min(x.b, fit) * x.ctx * per16 / 1e9;
            const wGB = m.wGB;
            V.kv(out, [
              ["KV per token", V.f(per / 1024, 1) + " KiB (FP16: " + V.f(per16 / 1024, 0) + ")"],
              ["Tokens that fit", V.f(tok, 0)],
              ["Sessions that fit", "<b>" + fit + "</b> (FP16: " + fit16 + ")"],
              ["KV read per decode step", V.f(kvStep, 2) + " GB for " + Math.min(x.b, fit) + " sessions" + (x.b > fit ? " <b style='color:" + C.red + "'>(batch capped by memory)</b>" : "")],
              ["Step time at 3.35 TB/s (weights + KV)", "<b>" + V.f((wGB + kvStep) / 3.35, 1) + " ms</b> vs FP16 KV " + V.f((wGB + kvStep16) / 3.35, 1) + " ms"]
            ]);
            V.mem(out, [{ l: fit + " sessions", v: fit * x.ctx * per / 1e9, c: C.green }], x.gb, { title: "KV pool" });
            V.bars(out, [{ l: "KV bytes/step, FP16", v: kvStep16, c: C.blue }, { l: "KV bytes/step, chosen", v: kvStep, c: C.teal }], { unit: "GB", digits: 2 });
          });
        }
      },
      {
        t: "Quality caveats and kernel support",
        say: "The attention kernel must read the low-precision KV and dequantize it in registers. No kernel support → no speedup (or no support at all).",
        v: (box, s, V) => {
          V.flow(box, [{ l: "write", s: "new K,V → scale → FP8/INT", c: C.orange }, { l: "store", s: "paged blocks + scales", c: C.blue },
            { l: "load", s: "half the bytes from HBM", c: C.green }, { l: "dequant in registers", s: "× scale", c: C.teal }, { l: "QKᵀ · softmax · PV", s: "BF16/FP32 math (or FP8 MMA)", c: C.purple }], 2);
          V.cmp(box, [
            { h: "FP8 KV — usually safe", c: C.green, items: ["vLLM <code>--kv-cache-dtype fp8</code>", "FlashInfer / FlashAttention-3 paths", "Scales: 1.0 or calibrated per tensor/head", "Still run your evals"] },
            { h: "INT4 / 2-bit — research-grade", c: C.orange, items: ["KIVI, KVQuant-style schemes", "Errors accumulate over long contexts", "Test needle-in-haystack, RULER, long-form tasks", "Check kernel support first"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "A 52 GiB KV pool holds how many thousand Llama-3-8B tokens with FP8 KV (64 KiB/token)?", num: 852, tol: 0.02, unit: "K tokens",
        why: "52 × 2³⁰ ÷ 65,536 = 851,968 ≈ 852K — twice the FP16 figure (~426K)." },
      { q: "Llama-3-70B (80 layers, 8 KV heads, head_dim 128) with FP8 KV: KiB per token?", num: 160, tol: 0.01, unit: "KiB",
        why: "2 × 80 × 8 × 128 × 1 B = 163,840 B = 160 KiB (half of BF16's 320 KiB)." },
      { q: "Which two benefits does FP8 KV give?", opts: ["Faster prefill GEMMs and smaller weights", "More capacity (batch/context) and faster memory-bound decode attention", "Better accuracy and lower latency", "Smaller vocabulary and fewer layers"], a: 1,
        why: "Half the bytes stored and half the bytes read per decode step." },
      { q: "You enabled INT4 KV and short-prompt evals look fine. What must you test before shipping?", opts: ["Nothing more", "Long-context tasks — quantization error accumulates over thousands of tokens", "Tokenizer speed", "Only throughput"], a: 1,
        why: "Each attention step mixes many slightly wrong values; long-context retrieval is where it breaks first." }
    ],
    build: {
      task: "Measure attention error from quantized KV with numpy (INT8 vs INT4, per-token vs per-channel K).",
      steps: [
        "Make random K, V of shape [T, heads, head_dim] and give K one outlier channel (× 8), like real models.",
        "Write symmetric quant(x, bits, axis): scale = max|x| ÷ qmax along axis; round; clip; multiply back.",
        "Compute single-query attention with exact and quantized K/V; report the relative L2 error of the output.",
        "Compare INT8 per-token, INT4 per-token, INT4 with K per-channel."
      ],
      code: `import numpy as np
rng = np.random.default_rng(0)
T, H, D = 2048, 8, 128
K = rng.standard_normal((T, H, D)).astype(np.float32)
K[..., 7] *= 8                      # outlier channel, common in real K
V = rng.standard_normal((T, H, D)).astype(np.float32)
q = rng.standard_normal((H, D)).astype(np.float32)

def quant(x, bits, axis):
    qmax = 2 ** (bits - 1) - 1
    scale = np.abs(x).max(axis=axis, keepdims=True) / qmax
    scale[scale == 0] = 1
    return np.clip(np.round(x / scale), -qmax, qmax) * scale

def attend(K, V):
    s = np.einsum("hd,thd->ht", q, K) / np.sqrt(D)
    p = np.exp(s - s.max(-1, keepdims=True))
    p /= p.sum(-1, keepdims=True)
    return np.einsum("ht,thd->hd", p, V)

ref = attend(K, V)
for name, bits, k_axis in [("int8 per-token", 8, -1), ("int4 per-token", 4, -1), ("int4 K per-channel", 4, 0)]:
    out = attend(quant(K, bits, k_axis), quant(V, bits, -1))
    err = np.linalg.norm(out - ref) / np.linalg.norm(ref)
    print(f"{name:20s} {bits / 8:.2f} B/elt  rel L2 err {err:.4f}")`,
      check: "Expect roughly INT8 ≈ 3%, INT4 per-token ≈ 50%, INT4 with per-channel K ≈ 22%. Random data is a harsh test, but the ranking (INT8 ≫ INT4; per-channel K helps 2×+) is the lesson."
    },
    misc: [
      "FP8 vs INT8 for KV: FP8 E4M3 has an exponent, so a single per-tensor scale copes with a wide range; INT8 is uniform and needs finer (per-token·head) scales computed at write time. Both are 1 byte; FP8 is the common production choice because Hopper/Blackwell attention kernels can consume it directly (topic Q1).",
      "Scales add bytes: a FP16 scale per 128 values costs 1.6%, a scale+zero per 64 values at 4 bits costs 12.5% on top of 0.5 B. Asymmetric (zero-point) quantization helps V; K's outlier channels are the main obstacle at low bits, which is why KIVI uses per-channel K and per-token V and keeps the most recent tokens in full precision.",
      "Gains are capacity-first. Decode speedup only appears when KV reads are a large share of the step (long contexts, big batches) and the kernel dequantizes efficiently. Prefill is compute-bound and barely changes. With a small batch and short context, weights dominate and FP8 KV changes TPOT very little.",
      "KV quantization stacks with GQA (topic F4), paging (M2) and offload (M5): an FP8 page is half the bytes to move over PCIe too. Always compare quality on your own long-context evals (topic Q4) before and after."
    ]
  };
  const ACT_PER_TOK = 2 * (6 * 4096 + 3 * 14336);   // rough activation bytes per batched token, Llama-3-8B
  const budgetSegs = (w, act, oth, kv, res) => [
    { l: "weights", v: w, c: C.blue }, { l: "activations", v: act, c: C.orange }, { l: "graphs/other", v: oth, c: C.purple },
    { l: "KV pool", v: kv, c: C.green }, { l: "reserved", v: res, c: C.gray }];

  L.M7 = {
    min: 40,
    goals: [
      "List every consumer of GPU memory during serving and size each one",
      "Explain how vLLM turns gpu_memory_utilization into a KV pool",
      "Budget Llama-3-8B on an L4 and Llama-3-70B FP8 on 2×H100 by hand",
      "Know which knobs trade KV capacity for TTFT or safety"
    ],
    frames: [
      {
        t: "What lives in GPU memory",
        say: "Llama-3-8B BF16 on one H100 80 GB. Watch the bar fill: fixed costs first, then the KV pool takes everything that's left.",
        steps: 5,
        v: (box, s, V) => {
          const seg = budgetSegs(16, s >= 1 ? 3 : 0, s >= 2 ? 1 : 0, s >= 4 ? 52 : 0, s >= 3 ? 8 : 0);
          V.mem(box, seg, 80, { title: "H100 80 GB · gpu_memory_utilization = 0.9" });
          V.callout(box, ["<b>Weights</b>: 8B params × 2 B = 16 GB. Fixed, loaded once (topic F11).",
            "<b>Activations</b>: temporary tensors of the biggest forward pass — set by max_num_batched_tokens. ~3 GB here (with margin).",
            "<b>CUDA graphs, cuBLAS/NCCL workspaces, allocator overhead</b>: ~1 GB (topic H6).",
            "<b>Reserved</b>: 1 − 0.9 = 10% = 8 GB left for other processes, fragmentation and spikes.",
            "<b>KV pool</b> = 80 × 0.9 − 16 − 3 − 1 = <b>52 GB</b> ≈ 397K tokens (52e9 ÷ 128 KiB) ≈ 48 sessions of 8K."][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "How vLLM sizes the KV pool at startup",
        say: "The engine doesn't guess. It loads the weights, runs a dummy batch of the worst size, measures the peak, and hands the rest to KV blocks.",
        steps: 6,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "budget", s: "total × util", c: C.gray }, { l: "load weights", s: "16 GB", c: C.blue },
            { l: "profile run", s: "max_num_batched_tokens dummy batch", c: C.orange }, { l: "measure peak", s: "activations + non-torch", c: C.purple },
            { l: "allocate KV", s: "rest → N blocks", c: C.green }, { l: "capture graphs", s: "decode batch sizes", c: C.teal }
          ], s);
          V.callout(box, "<b>KV pool = total × util − weights − activation peak − overhead</b>", s >= 4 ? "ok" : "key");
          V.mem(box, budgetSegs(s >= 1 ? 16 : 0, s >= 3 ? 3 : 0, s >= 3 ? 1 : 0, s >= 4 ? 52 : 0, 8), 80, { title: "what the engine knows so far" });
        }
      },
      {
        t: "Activations scale with batched tokens",
        say: "max_num_batched_tokens sets the biggest forward pass. Bigger = faster prompt processing (better TTFT) but a higher activation peak = less KV.",
        v: (box, s, V) => {
          const rows = [2048, 8192, 16384, 32768].map(t => {
            const gb = t * ACT_PER_TOK / 1e9;
            return { l: V.f(t, 0) + " tokens", v: gb, c: C.orange, note: "−" + V.f(gb * 1e9 / 131072 / 1000, 1) + "K KV tokens" };
          });
          V.bars(box, rows, { unit: "GB", digits: 2 });
          V.callout(box, "Rough model for Llama-3-8B: ≈ 2 B × (6 × d_model + 3 × FFN) ≈ 132 KiB per batched token (buffers are reused layer to layer), plus logits and allocator slack. " +
            "<b>max_num_batched_tokens is the knob that trades TTFT for KV capacity</b> (topic S3).");
        }
      },
      {
        t: "The utilization knob and the startup log",
        say: "Raising gpu_memory_utilization buys KV, but the reserved slack is what absorbs fragmentation and other processes.",
        steps: 3,
        v: (box, s, V) => {
          const u = [0.9, 0.95, 0.99][s], kv = 80 * u - 20;
          V.mem(box, budgetSegs(16, 3, 1, kv, 80 * (1 - u)), 80, { title: "gpu_memory_utilization = " + u });
          const blocks = Math.floor(kv * 1e9 / 2097152), tok = blocks * 16;
          V.code(box, "INFO  Available KV cache memory: " + V.f(kv * 1e9 / GIB, 2) + " GiB\nINFO  # GPU blocks: " + V.f(blocks, 0) + "   (16 tok × 128 KiB = 2 MiB each)\n" +
            "INFO  GPU KV cache size: " + V.f(tok, 0) + " tokens\nINFO  Maximum concurrency for 8,192 tokens per request: " + V.f(tok / 8192, 2) + "x");
          V.callout(box, ["The default. 8 GB of slack.", "+4 GB of KV (+8%). Fine on a dedicated GPU.",
            "Only 0.8 GB slack. A long prefill, a second process or fragmentation → <b>CUDA out of memory</b> mid-traffic."][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Worked: Llama-3-8B on an L4 (24 GB)",
        say: "A small inference GPU. BF16 weights eat most of it; FP8 weights (topic Q2) change the picture.",
        steps: 2,
        v: (box, s, V) => {
          const cap = 24 * 0.9, act = 1.5, oth = 0.5;
          const w = s === 0 ? 16 : 8, kv = cap - w - act - oth, tok = kv * 1e9 / 131072;
          V.mem(box, budgetSegs(w, act, oth, kv, 24 - cap), 24, { title: "L4 24 GB · util 0.9 · weights " + (s === 0 ? "BF16" : "FP8") + " · max_num_batched_tokens ≈ 4K" });
          V.kv(box, [["KV pool", "24 × 0.9 − " + w + " − 1.5 − 0.5 = <b>" + V.f(kv, 1) + " GB</b>"],
            ["KV tokens (BF16 KV)", "<b>" + V.f(tok, 0) + "</b>"], ["8K-token sessions", "<b>" + Math.floor(tok / 8192) + "</b>"]]);
          if (s === 1) V.callout(box, "FP8 weights: 8 GB freed → KV pool 3.2× larger (3.6 → 11.6 GB), 3 → 10 sessions.", "ok");
        }
      },
      {
        t: "Worked: Llama-3-70B FP8 on 2×H100 (TP = 2)",
        say: "Tensor parallel splits weights AND KV heads across GPUs. Budget per GPU, then add up.",
        steps: 2,
        v: (box, s, V) => {
          const rw = V.row(box);
          ["GPU 0", "GPU 1"].forEach(g => V.mem(rw, budgetSegs(35, 2, 1.5, 33.5, 8), 80, { title: g + ": 70 GB FP8 weights ÷ 2 = 35 GB" }));
          const tok = 33.5e9 / 163840;
          V.kv(box, [["KV pool per GPU", "80 × 0.9 − 35 − 2 − 1.5 = <b>33.5 GB</b>"],
            ["KV per token per GPU", "320 KiB ÷ 2 = 160 KiB (4 of 8 KV heads each)"],
            ["KV tokens", "<b>" + V.f(tok, 0) + "</b> → " + Math.floor(tok / 8192) + " sessions of 8K"],
            ["…with FP8 KV too", s >= 1 ? "<b>" + V.f(2 * tok, 0) + "</b> → " + Math.floor(2 * tok / 8192) + " sessions (topic M6)" : "?"]]);
          if (s >= 1) V.callout(box, "Graphs/other is larger here (~1.5 GB) because NCCL buffers for tensor parallelism live on each GPU (topic D2).", "ok");
        }
      },
      {
        t: "Lab: build your own budget",
        say: "Every component is a slider. Watch the per-GPU bar and the KV tokens and sessions that come out.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "gpu", l: "GPU", v: "80", opts: [["24", "L4 24 GB"], ["40", "A100 40 GB"], ["48", "L40S 48 GB"], ["80", "H100 / A100 80 GB"], ["141", "H200 141 GB"]] },
            { id: "g", l: "GPUs (tensor parallel)", min: 1, max: 8, step: 1, v: 1 },
            { id: "m", l: "Model", v: "8b", opts: MODEL_OPTS },
            { id: "wb", l: "Weight dtype", v: "2", opts: [["2", "BF16"], ["1", "FP8"], ["0.5", "INT4"]] },
            { id: "kb", l: "KV dtype bytes (2 = BF16, 1 = FP8)", min: 1, max: 2, step: 1, v: 2 },
            { id: "u", l: "gpu_memory_utilization", min: 0.5, max: 0.98, step: 0.01, v: 0.9 },
            { id: "act", l: "Activation peak per GPU (GB)", min: 0, max: 8, step: 0.5, v: 3 },
            { id: "oth", l: "Graphs / workspaces / NCCL per GPU (GB)", min: 0, max: 4, step: 0.25, v: 1 },
            { id: "ctx", l: "Tokens per session", min: 1024, max: 131072, step: 1024, v: 8192 }
          ], (x, out) => {
            const gpu = Number(x.gpu), g = Number(x.g), m = MODELS[x.m];
            const cap = gpu * x.u, w = m.wGB * Number(x.wb) / 2 / g;
            const kvG = cap - w - x.act - x.oth;
            const per = KVB(m, x.kb), tok = kvG > 0 ? Math.floor(kvG * g * 1e9 / per) : 0, sess = Math.floor(tok / x.ctx);
            V.kv(out, [
              ["Usable per GPU", V.f(gpu, 0) + " × " + V.f(x.u, 2) + " = " + V.f(cap, 1) + " GB"],
              ["Weights per GPU", V.f(w, 1) + " GB"],
              ["KV pool per GPU", kvG > 0 ? "<b>" + V.f(kvG, 1) + " GB</b>" : "<b style='color:" + C.red + "'>nothing left — model doesn't fit</b>"],
              ["KV tokens (all GPUs)", "<b>" + V.f(tok, 0) + "</b> at " + V.f(per / 1024, 0) + " KiB/token"],
              ["Sessions of " + V.f(x.ctx, 0) + " tokens", "<b>" + sess + "</b>"]
            ]);
            V.mem(out, budgetSegs(w, x.act, x.oth, Math.max(0, kvG), gpu - cap), gpu, { title: "one GPU of " + g });
            if (g > m.kv) V.callout(out, "More GPUs than KV heads: KV heads get replicated, so real capacity is lower.", "warn");
          });
        }
      }
    ],
    quiz: [
      { q: "H100 80 GB, util 0.9, Llama-3-8B BF16 (16 GB), ~3 GB activations, ~1 GB other. KV pool in GB?", num: 52, tol: 0.01, unit: "GB",
        why: "80 × 0.9 = 72; 72 − 16 − 3 − 1 = 52 GB." },
      { q: "Llama-3-70B FP8 on 2×H100 (TP 2), util 0.9, 2 GB activations and 1.5 GB other per GPU. KV pool per GPU in GB?", num: 33.5, tol: 0.01, unit: "GB",
        why: "72 − 70/2 − 2 − 1.5 = 33.5 GB per GPU (67 GB total)." },
      { q: "Which knob trades TTFT for KV capacity?", opts: ["temperature", "max_num_batched_tokens", "block_size", "top_p"], a: 1,
        why: "A larger token budget processes prompts faster but raises the activation peak, leaving less memory for KV." },
      { q: "You set gpu_memory_utilization = 0.99 to fit more users. What is the most likely result?", opts: ["Nothing changes", "Occasional CUDA OOM on long prefills or when another process allocates", "Lower TTFT", "Weights load faster"], a: 1,
        why: "The reserved slack absorbs fragmentation, other processes and peaks; removing it trades a few % of KV for crashes." }
    ],
    build: {
      task: "Write budget.py: compute the KV pool, tokens and sessions for any GPU/model, then compare with a real vLLM startup log.",
      steps: [
        "Function kv_pool_gb(gpu_gb, util, weights_gb, n_gpus, act_gb, other_gb) per GPU.",
        "Function kv_tokens(pool_gb, n_gpus, kv_bytes_per_token).",
        "Reproduce the three worked examples: 8B on H100, 8B on L4 (BF16 and FP8 weights), 70B FP8 on 2×H100.",
        "Run vLLM once and compare your number with the 'GPU KV cache size' log line."
      ],
      code: `def kv_bytes_per_token(layers, kv_heads, head_dim=128, b=2):
    return 2 * layers * kv_heads * head_dim * b

def kv_pool_gb(gpu_gb, util, weights_gb, n_gpus=1, act_gb=3.0, other_gb=1.0):
    return gpu_gb * util - weights_gb / n_gpus - act_gb - other_gb

def report(name, gpu_gb, weights_gb, layers, n_gpus=1, act=3.0, other=1.0, util=0.9, ctx=8192, kv_b=2):
    pool = kv_pool_gb(gpu_gb, util, weights_gb, n_gpus, act, other)
    if pool <= 0:
        print(f"{name}: does not fit ({pool:.1f} GB)")
        return
    per = kv_bytes_per_token(layers, 8, b=kv_b)
    tokens = int(pool * n_gpus * 1e9 // per)
    print(f"{name:28s} pool/GPU {pool:5.1f} GB  tokens {tokens:9,d}  sessions@{ctx} {tokens // ctx}")

report("8B BF16 on H100", 80, 16, 32)
report("8B BF16 on L4", 24, 16, 32, act=1.5, other=0.5)
report("8B FP8 on L4", 24, 8, 32, act=1.5, other=0.5)
report("70B FP8 on 2xH100", 80, 70, 80, n_gpus=2, act=2.0, other=1.5)
report("70B FP8 + FP8 KV on 2xH100", 80, 70, 80, n_gpus=2, act=2.0, other=1.5, kv_b=1)`,
      check: "8B on H100: pool 52 GB, ~396K tokens, 48 sessions. L4 BF16: 3.6 GB, ~27K tokens, 3 sessions. 70B FP8: 33.5 GB/GPU, ~409K tokens, 49 sessions (FP8 KV)."
    },
    misc: [
      "GB vs GiB bites here. vLLM logs GiB; datasheets use GB. 52 GB is 48.4 GiB → ~397K tokens of 128 KiB. The '~420K tokens' rule of thumb treats 52 as GiB. Also subtract the CUDA context (a few hundred MB per process) before you start — it exists before the engine allocates anything.",
      "The activation peak is dominated by prefill: max_num_batched_tokens × per-token intermediate size (the FFN up/gate projections are the widest) plus the logits buffer (sampled sequences × vocab × 4 B). Chunked prefill (topic S3) caps it, which is why big prompts no longer need huge activation reserves.",
      "CUDA graphs keep a private memory pool for each captured batch size; capturing many sizes can cost hundreds of MB to over 1 GB (topic H6). NCCL buffers for tensor parallelism and the cuBLAS workspace add more per GPU. The profiling pass catches most of it, but not memory used by other processes on the same GPU.",
      "With TP, every GPU holds weights ÷ TP and 1/TP of the KV heads, so per-GPU KV bytes per token shrink with TP until TP exceeds the KV-head count (8 for Llama-3); beyond that heads are replicated and capacity stops growing (topic D3)."
    ]
  };
})();
