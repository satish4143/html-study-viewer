// 🔌 System flow: animated logical walkthrough for every Learn-tab topic, in the style of ai-systems/notes
// (Mental_model.md, day03–day14): follow concrete toy objects step by step, ask the question each step answers,
// and keep "what persists" (request state, KV blocks, weights) separate from "what is temporary" (batch, plan, activations).
//
// Data lives in flow-*.js:  window.SYSFLOW[code] = { scene, pic, steps: [step, …] }
//   scene : "engine" (runtime components), "model" (one forward pass), "cluster", "edge" or "stack"
//   pic   : one-line takeaway ("Q asks; K helps match; V provides the information.")
//   step  : { h: short title, q: question this step answers, s: explanation (HTML ok), t: optional badge,
//             why: { q, a } — optional design question and explanation shown before the step
//             c: ["from>to:label"]  control  (who decides / triggers / waits)       orange dashed
//             d: ["from>to:label"]  data     (tokens, vectors, plans that move)      blue
//             m: ["from>to:label"]  memory   (allocate / free / map / own)           green
//             n: { node: "what it is doing now" }   on: [extra active nodes]
//             w: [nodes waiting/idle]   x: [failed nodes]
//             v: { "Object name": "current value" } — state watch; carried forward, changed values highlighted, "" removes
//             mem: { memKey: "Label=value,…" } — carried forward; "" hides the bar }
//   "a>a:label" (same node) is drawn as work happening inside that node.
(function () {
  "use strict";
  window.SYSFLOW = window.SYSFLOW || {};
  const C = { ctl: "#f2994a", data: "#4f9cf9", mem: "#27ae60", wait: "#eb5757" };
  const PAL = { weights: "#4f9cf9", w: "#4f9cf9", kv: "#bb6bd9", act: "#f2994a", activations: "#f2994a", work: "#94a3b8",
    workspace: "#94a3b8", graph: "#2dd4bf", graphs: "#2dd4bf", prefix: "#e879a6", swap: "#e879a6", draft: "#a3e635", lora: "#e2b93b",
    image: "#7dd3fc", vision: "#7dd3fc", tile: "#7dd3fc", os: "#94a3b8", cache: "#bb6bd9", context: "#94a3b8",
    pinned: "#2dd4bf", queue: "#e2b93b", request: "#e2b93b", state: "#e2b93b", experts: "#4f9cf9", scales: "#e2b93b", logits: "#e879a6", free: "#334155" };
  const CYCLE = ["#4f9cf9", "#bb6bd9", "#f2994a", "#2dd4bf", "#e879a6", "#e2b93b", "#a3e635", "#7dd3fc"];

  // Node: [x, y, w, h, label, sub, color]. Groups: [x, y, w, h, label].
  const SCENES = {
    engine: {
      title: "Inference engine (components from day14)", w: 960, h: 470,
      groups: [[10, 8, 604, 454, "CPU · CONTROL + REQUEST STATE"], [626, 8, 324, 454, "GPU · TENSORS"]],
      nodes: {
        client: [22, 30, 134, 58, "Client / API", "HTTP · stream", "#94a3b8"],
        tok: [168, 30, 134, 58, "Tokenizer", "text ↔ token IDs", "#94a3b8"],
        out: [314, 30, 288, 58, "OutputProcessor", "detokenize · stream · finish reason", "#a3e635"],
        rm: [22, 112, 280, 98, "RequestManager", "RequestState per request — persists", "#e2b93b"],
        sched: [314, 112, 288, 98, "Scheduler", "admission · token budget · KV check", "#f2994a"],
        kvm: [22, 234, 280, 98, "KVCacheManager", "block allocator · block tables", "#27ae60"],
        plan: [314, 234, 288, 98, "SchedulePlan", "this iteration only — temporary", "#f2994a"],
        exec: [22, 356, 280, 94, "Executor / ModelRunner", "build input tensors · run model", "#4f9cf9"],
        samp: [314, 356, 288, 94, "Sampler", "logits → next TokenId", "#e879a6"],
        kv: [638, 30, 300, 120, "KV block pool", "physical blocks, every layer", "#bb6bd9"],
        model: [638, 178, 300, 140, "Model forward", "embed → N layers → LM head", "#4f9cf9"],
        wts: [638, 346, 300, 104, "Weights + activations", "weights fixed · activations temporary", "#94a3b8"]
      },
      mem: { gpu: ["GPU memory", 80, "GB"], cpu: ["CPU memory", 64, "GB"] }
    },
    model: {
      title: "One forward pass (Mental_model)", w: 960, h: 470,
      groups: [[10, 8, 940, 334, "ONE FORWARD PASS"], [10, 352, 940, 110, "WHERE TENSORS SIT (only as much hardware as you need)"]],
      nodes: {
        ids: [22, 30, 128, 64, "Token IDs", "e.g. [1, 2, 3]", "#94a3b8"],
        emb: [164, 30, 150, 64, "Embedding", "ID → row of table", "#4f9cf9"],
        norm: [328, 30, 124, 64, "Norm", "rescale rows", "#7dd3fc"],
        qkv: [466, 30, 186, 64, "Q/K/V projections", "X·W_Q · X·W_K · X·W_V", "#bb6bd9"],
        kvc: [666, 30, 272, 64, "KV cache (this layer)", "past K,V reused", "#bb6bd9"],
        attn: [666, 124, 272, 84, "Attention", "Q·Kᵀ → mask → softmax → Σ V", "#f2994a"],
        res1: [466, 124, 186, 84, "+ residual · norm", "after W_O", "#7dd3fc"],
        ffn: [328, 124, 124, 84, "FFN / MLP", "per position", "#2dd4bf"],
        res2: [164, 124, 150, 84, "+ residual", "layer output", "#7dd3fc"],
        layers: [22, 124, 128, 84, "× N layers", "own W, own KV", "#94a3b8"],
        hid: [22, 240, 150, 76, "Final hidden H", "width d_model", "#4f9cf9"],
        head: [186, 240, 150, 76, "LM head", "H · W_vocabᵀ", "#4f9cf9"],
        logits: [350, 240, 150, 76, "Logits", "one per vocab token", "#e879a6"],
        samp: [514, 240, 150, 76, "Sampler", "greedy / top-p", "#e879a6"],
        next: [678, 240, 260, 76, "Next token", "fed back next step", "#a3e635"],
        hbm: [22, 378, 560, 72, "GPU memory (HBM)", "big: weights · KV blocks · activations", "#e879a6"],
        sram: [596, 378, 342, 72, "On-chip scratch", "tiny & fast: tiles live here briefly", "#7dd3fc"]
      },
      mem: { gpu: ["GPU memory", 80, "GB"] }
    },
    cluster: {
      title: "Fleet: router + replicas (logical view)", w: 960, h: 440,
      groups: [[10, 96, 460, 254, "REPLICA A (one engine)"], [490, 96, 460, 254, "REPLICA B (one engine)"]],
      nodes: {
        user: [10, 18, 130, 56, "Clients", "requests in", "#94a3b8"],
        lb: [152, 18, 180, 56, "Router", "picks a replica", "#f2994a"],
        ctrl: [344, 18, 220, 56, "Control plane", "scale · restart · roll out", "#f2994a"],
        reg: [576, 18, 172, 56, "Image registry", "engine container", "#94a3b8"],
        store: [760, 18, 190, 56, "Model store", "weights files", "#94a3b8"],
        cpuA: [24, 124, 130, 110, "Engine A", "scheduler · request state", "#f2994a"],
        g0A: [170, 124, 140, 110, "Worker A0", "model shard · KV blocks", "#4f9cf9"],
        g1A: [318, 124, 140, 110, "Worker A1", "model shard · KV blocks", "#4f9cf9"],
        nicA: [24, 270, 434, 56, "A's transfer path", "KV / activations out of A", "#2dd4bf"],
        cpuB: [504, 124, 130, 110, "Engine B", "scheduler · request state", "#f2994a"],
        g0B: [650, 124, 140, 110, "Worker B0", "model shard · KV blocks", "#4f9cf9"],
        g1B: [798, 124, 140, 110, "Worker B1", "model shard · KV blocks", "#4f9cf9"],
        nicB: [504, 270, 434, 56, "B's transfer path", "KV / activations into B", "#2dd4bf"],
        mon: [10, 372, 220, 56, "Metrics / traces", "TTFT · ITL · queue depth", "#a3e635"],
        net: [244, 372, 706, 56, "Network between replicas", "slow compared with inside one worker", "#94a3b8"]
      },
      mem: { g0A: ["Worker A0 memory", 80, "GB"], g1A: ["Worker A1 memory", 80, "GB"], g0B: ["Worker B0 memory", 80, "GB"], g1B: ["Worker B1 memory", 80, "GB"] }
    },
    edge: {
      title: "Edge SoC (Jetson-class)", w: 960, h: 440,
      groups: [[10, 96, 720, 250, "ONE CHIP + ONE MEMORY"]],
      nodes: {
        app: [22, 20, 220, 56, "App / camera input", "", "#94a3b8"],
        nvme: [262, 20, 240, 56, "eMMC / NVMe", "model file", "#94a3b8"],
        out: [740, 20, 210, 56, "Output / display", "", "#94a3b8"],
        cpu: [22, 120, 220, 90, "ARM CPU cores", "runtime · pre/post", "#f2994a"],
        gpu: [262, 120, 240, 90, "Integrated GPU", "SMs · tensor cores", "#4f9cf9"],
        dla: [522, 120, 196, 90, "DLA / NPU", "fixed-function", "#bb6bd9"],
        pmic: [750, 120, 200, 90, "Power / thermal", "nvpmodel · clocks", "#eb5757"],
        dram: [22, 240, 696, 90, "Unified LPDDR", "one pool for CPU + GPU · ~100–200 GB/s", "#e879a6"]
      },
      mem: { dram: ["Unified LPDDR", 16, "GB"] }
    },
    stack: {
      title: "Software stack & container", w: 960, h: 440,
      groups: [[10, 8, 460, 424, "INSIDE THE PROCESS → DOWN TO HARDWARE"], [490, 8, 460, 424, "AROUND IT"]],
      nodes: {
        app: [24, 32, 432, 48, "Your engine (Python)", "", "#f2994a"],
        fw: [24, 92, 432, 48, "PyTorch / Triton", "dispatcher · ops", "#bb6bd9"],
        rt: [24, 152, 432, 48, "CUDA runtime + libs", "cudart · cuBLAS · NCCL", "#4f9cf9"],
        drvu: [24, 212, 432, 48, "libcuda.so (user-mode driver)", "", "#2dd4bf"],
        kern: [24, 284, 432, 48, "nvidia.ko (kernel driver, host)", "", "#e2b93b"],
        gpu: [24, 352, 432, 66, "GPU hardware", "", "#e879a6"],
        img: [504, 32, 210, 56, "Container image", "userspace libs", "#94a3b8"],
        tk: [726, 32, 210, 56, "Container toolkit", "injects GPU", "#2dd4bf"],
        dev: [504, 108, 210, 56, "/dev/nvidia*", "device nodes", "#e2b93b"],
        cg: [726, 108, 210, 56, "Namespaces + cgroups", "isolation · limits", "#94a3b8"],
        comp: [504, 188, 432, 56, "Compiler", "Dynamo → Inductor → Triton", "#bb6bd9"],
        ptx: [504, 260, 432, 56, "PTX → SASS", "JIT or prebuilt cubin", "#4f9cf9"],
        host: [504, 340, 432, 78, "Host OS / kubelet", "device plugin · scheduler", "#94a3b8"]
      },
      mem: { gpu: ["GPU HBM", 80, "GB"] }
    }
  };
  window.SYSFLOW_SCENES = SCENES;

  const NS = "http://www.w3.org/2000/svg";
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    if (props) for (const k of Object.keys(props)) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") e.className = v; else if (k === "html") e.innerHTML = v; else if (k === "style") e.style.cssText = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    kids.flat().forEach(k => { if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k))); });
    return e;
  };
  const s = (p, tag, a, txt) => {
    const e = document.createElementNS(NS, tag);
    if (a) for (const k of Object.keys(a)) if (a[k] != null) e.setAttribute(k, a[k]);
    if (txt != null) e.textContent = String(txt);
    p.appendChild(e);
    return e;
  };
  const parseArrow = str => {
    const i = str.indexOf(":"), ends = (i < 0 ? str : str.slice(0, i)).split(">");
    return { a: ends[0].trim(), b: (ends[1] || ends[0]).trim(), l: i < 0 ? "" : str.slice(i + 1).trim() };
  };
  const parseMem = str => String(str || "").split(",").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.lastIndexOf("="), l = x.slice(0, i).trim();
    return { l, v: Number(x.slice(i + 1)) };
  });
  const colorOf = (l, i) => PAL[l.toLowerCase().split(/[\s(]/)[0]] || CYCLE[i % CYCLE.length];
  const reduce = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function edge(r, tx, ty) {
    const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const k = Math.min(Math.abs((r[2] / 2) / (dx || 1e-9)), Math.abs((r[3] / 2) / (dy || 1e-9)));
    return [cx + dx * k, cy + dy * k];
  }

  function drawScene(stage, sc, st) {
    const sv = document.createElementNS(NS, "svg");
    sv.setAttribute("viewBox", "0 0 " + sc.w + " " + sc.h);
    sv.setAttribute("class", "sf-svg");
    sv.setAttribute("role", "img");
    sv.setAttribute("aria-label", sc.title + ": " + (st.h || ""));
    stage.appendChild(sv);
    const defs = s(sv, "defs");
    [["c", C.ctl], ["d", C.data], ["m", C.mem]].forEach(([k, col]) => {
      const mk = s(defs, "marker", { id: "sfm-" + k, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" });
      s(mk, "path", { d: "M0,0 L10,5 L0,10 z", fill: col });
    });
    sc.groups.forEach(g => {
      s(sv, "rect", { x: g[0], y: g[1], width: g[2], height: g[3], rx: 12, class: "sf-grp" });
      s(sv, "text", { x: g[0] + 10, y: g[1] + 13, class: "sf-grpl" }, g[4]);
    });
    const arrows = [];
    ["c", "d", "m"].forEach(k => (st[k] || []).forEach(str => arrows.push(Object.assign(parseArrow(str), { k }))));
    const active = new Set([].concat(st.on || [], Object.keys(st.n || {}), st.w || [], st.x || []));
    arrows.forEach(a => { active.add(a.a); active.add(a.b); });
    const wait = new Set(st.w || []), fail = new Set(st.x || []);
    const selfNotes = {};
    arrows.filter(a => a.a === a.b).forEach(a => { (selfNotes[a.a] = selfNotes[a.a] || []).push(a); });

    Object.entries(sc.nodes).forEach(([id, r]) => {
      const on = active.has(id), col = fail.has(id) || wait.has(id) ? C.wait : r[6];
      const g = s(sv, "g", { class: "sf-node" + (on ? " on" : " off") + (wait.has(id) ? " wait" : "") });
      s(g, "rect", { x: r[0], y: r[1], width: r[2], height: r[3], rx: 9, fill: col, "fill-opacity": on ? 0.3 : 0.08, stroke: col,
        "stroke-width": on ? 2.6 : 1.2, "stroke-dasharray": wait.has(id) ? "6 4" : null });
      const note = (st.n || {})[id], self = selfNotes[id];
      const sub = fail.has(id) ? "✗ failed" : wait.has(id) ? "⏳ waiting / idle" : note || (self ? "⚙ " + self.map(a => a.l).join(" · ") : r[5]);
      const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, small = r[3] < 50;
      s(g, "text", { x: cx, y: sub && !small ? cy - 9 : cy, class: "sf-l" }, r[4]);
      if (sub && !small) wrapText(g, cx, cy + 10, sub, r[2] - 12, note || self || wait.has(id) || fail.has(id) ? "sf-note" : "sf-sub");
    });

    const pairs = {};
    arrows.filter(a => a.a !== a.b).forEach(a => {
      const ra = sc.nodes[a.a], rb = sc.nodes[a.b];
      if (!ra || !rb) return;
      const key = [a.a, a.b].sort().join("|");
      const k = pairs[key] = (pairs[key] || 0) + 1;
      const ca = [ra[0] + ra[2] / 2, ra[1] + ra[3] / 2], cb = [rb[0] + rb[2] / 2, rb[1] + rb[3] / 2];
      let p1 = edge(ra, cb[0], cb[1]), p2 = edge(rb, ca[0], ca[1]);
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1, nx = -(p2[1] - p1[1]) / len, ny = (p2[0] - p1[0]) / len;
      const off = (k - 1) * 13 * (a.a < a.b ? 1 : -1) + (a.a < a.b ? 0 : 6);
      p1 = [p1[0] + nx * off, p1[1] + ny * off]; p2 = [p2[0] + nx * off, p2[1] + ny * off];
      const col = a.k === "c" ? C.ctl : a.k === "d" ? C.data : C.mem;
      const d = "M" + p1[0].toFixed(1) + "," + p1[1].toFixed(1) + " L" + p2[0].toFixed(1) + "," + p2[1].toFixed(1);
      s(sv, "path", { d, class: "sf-ar sf-" + a.k, stroke: col, "marker-end": "url(#sfm-" + a.k + ")" });
      if (!reduce()) {
        const n = a.k === "d" ? 3 : 1, dur = a.k === "c" ? 1.1 : a.k === "d" ? 1.5 : 1.9;
        for (let i = 0; i < n; i++) {
          const dot = a.k === "m" ? s(sv, "rect", { x: -5, y: -5, width: 10, height: 10, fill: col }) :
            a.k === "c" ? s(sv, "path", { d: "M0,-6 L6,0 L0,6 L-6,0 z", fill: col }) : s(sv, "circle", { r: 5, fill: col });
          s(dot, "animateMotion", { dur: dur + "s", repeatCount: "indefinite", path: d, begin: (i * dur / n).toFixed(2) + "s" });
        }
      }
      if (a.l) {
        const mx = (p1[0] + p2[0]) / 2 + nx * 11, my = (p1[1] + p2[1]) / 2 + ny * 11, w = Math.min(230, a.l.length * 6.4 + 10);
        s(sv, "rect", { x: mx - w / 2, y: my - 9, width: w, height: 18, rx: 5, class: "sf-lb", stroke: col });
        s(sv, "text", { x: mx, y: my + 0.5, class: "sf-lt", fill: col }, a.l.length > 36 ? a.l.slice(0, 35) + "…" : a.l);
      }
    });
    return sv;
  }

  function wrapText(g, cx, y, str, maxW, cls) {
    const words = String(str).split(" "), per = Math.max(8, Math.floor(maxW / 6.3)), lines = [];
    let cur = "";
    words.forEach(w => { if ((cur + " " + w).trim().length > per && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); });
    if (cur) lines.push(cur);
    lines.slice(0, 3).forEach((ln, i) => s(g, "text", { x: cx, y: y + i * 13, class: cls }, i === 2 && lines.length > 3 ? ln + "…" : ln));
  }

  let current = null;
  function render(code, options) {
    options = options || {};
    const F = options.flow || window.SYSFLOW[code];
    if (!F) return null;
    const sc = SCENES[F.scene];
    const mems = [], acc = {}, vals = [], vacc = {};
    F.steps.forEach(st => {
      Object.assign(acc, st.mem || {}); mems.push(Object.assign({}, acc));
      const prev = Object.assign({}, vacc);
      Object.keys(st.v || {}).forEach(k => { if (st.v[k] === "") delete vacc[k]; else vacc[k] = st.v[k]; });
      vals.push({ cur: Object.assign({}, vacc), prev });
    });
    const headingId = "ln-flow-heading-" + code + (options.flow ? "-model" : "");
    const sec = h("section", { class: "ln-sec ln-flow", "aria-labelledby": headingId });
    const capt = h("div", { class: "sf-say" }), think = h("div", { class: "ln-think-first" }), refs = h("div", { class: "sf-refs" }), ask = h("div", { class: "sf-q" }), watch = h("div", { class: "sf-watch" }), badge = h("span", { class: "sf-badge" }), title = h("b", null);
    const stage = h("div", { class: "sf-stage" }), memBox = h("div", { class: "sf-mem" }), moves = h("ul", { class: "sf-moves" });
    const list = h("ol", { class: "sf-list" });
    const prevB = h("button", null, "◀ Back"), playB = h("button", null, "▶ Play"), mid = h("span", { class: "ln-meta" });
    const nextB = h("button", { class: "primary" }, "Next ▶");
    sec.append(
      h("h3", { id: headingId }, options.heading || "🔌 System flow — follow one example through the engine"),
      h("div", { class: "ln-meta" }, "Map: " + sc.title + ". Each step: the question it answers → who acts → what changes in state. Replay it with the screen off."),
      F.pic ? h("div", { class: "sf-pic" }, h("b", null, "Picture to hold: "), F.pic) : null,
      h("div", { class: "sf-legend" },
        h("span", null, h("i", { class: "c" }), "Control: who decides, triggers or waits"),
        h("span", null, h("i", { class: "d" }), "Data: tokens · vectors · plans passed"),
        h("span", null, h("i", { class: "m" }), "Memory: allocate · free · map · own"),
        h("span", null, h("i", { class: "w" }), "Waiting / idle")),
      h("div", { class: "sf-head" }, title, badge), ask, think, capt, refs, h("div", { class: "sf-grid" }, stage, watch), moves, memBox,
      h("div", { class: "ln-ctl" }, prevB, h("span", null, playB, " ", mid), nextB), list);
    const self = { i: 0, auto: null, sec, onEnd: null };
    const stopAuto = () => { clearInterval(self.auto); self.auto = null; playB.textContent = "▶ Play"; };
    self.stop = stopAuto;
    const draw = () => {
      const st = F.steps[self.i];
      title.textContent = (self.i + 1) + ". " + st.h;
      badge.textContent = st.t || ""; badge.style.display = st.t ? "" : "none";
      capt.innerHTML = st.s;
      ask.textContent = st.q ? "❓ " + st.q : ""; ask.style.display = st.q ? "" : "none";
      think.innerHTML = "";
      think.style.display = st.why ? "" : "none";
      if (st.why) think.append(h("b", null, "Think first: " + st.why.q), h("div", null, st.why.a));
      refs.innerHTML = "";
      if (options.related) {
        const links = options.related(self.i);
        if (links) refs.append(links);
      }
      watch.innerHTML = "";
      const V0 = vals[self.i], keys = Object.keys(V0.cur);
      watch.style.display = keys.length ? "" : "none";
      if (keys.length) {
        watch.append(h("div", { class: "sf-wt" }, "🔎 State watch", h("small", null, " (yellow = changed this step)")));
        keys.forEach(k => watch.append(h("div", { class: "sf-wr" + (V0.prev[k] !== V0.cur[k] ? " chg" : "") },
          h("span", { class: "k" }, k), h("code", { class: "v" }, V0.cur[k]))));
      }
      stage.innerHTML = "";
      drawScene(stage, sc, st);
      moves.innerHTML = "";
      ["c", "d", "m"].forEach(k => (st[k] || []).forEach(str => {
        const a = parseArrow(str), na = (sc.nodes[a.a] || [])[4] || a.a, nb = (sc.nodes[a.b] || [])[4] || a.b;
        moves.append(h("li", { class: "sf-mv " + k }, h("b", null, k === "c" ? "control" : k === "d" ? "data" : "memory"),
          a.a === a.b ? "⚙ " + na + (a.l ? ": " + a.l : "") : na + " → " + nb + (a.l ? ": " + a.l : "")));
      }));
      (st.w || []).forEach(id => moves.append(h("li", { class: "sf-mv w" }, h("b", null, "waiting"), ((sc.nodes[id] || [])[4] || id) + " sits idle")));
      (st.x || []).forEach(id => moves.append(h("li", { class: "sf-mv w" }, h("b", null, "failed"), ((sc.nodes[id] || [])[4] || id) + " is lost")));
      memBox.innerHTML = "";
      const M = mems[self.i];
      Object.keys(M).forEach(k => {
        const segs = parseMem(M[k]);
        if (!segs.length) return;
        const def = sc.mem[k] || [k, 0, "GB"];
        let cap = def[1];
        const out = segs.filter(x => { if (x.l.toLowerCase() === "cap") { cap = x.v; return false; } return true; })
          .map((x, i) => ({ l: x.l, v: x.v, c: colorOf(x.l, i) }));
        const box = h("div", { class: "sf-m1" });
        memBox.append(box);
        window.V.mem(box, out, cap, { title: def[0], unit: def[2] });
      });
      mid.textContent = "step " + (self.i + 1) + "/" + F.steps.length;
      prevB.disabled = self.i === 0;
      nextB.textContent = self.i < F.steps.length - 1 ? "Next ▶" : (options.endLabel || "Under the hood ↓");
      [...list.children].forEach((li, j) => { li.className = j === self.i ? "on" : j < self.i ? "seen" : ""; });
    };
    F.steps.forEach((st, j) => list.append(h("li", { onclick: () => { stopAuto(); self.i = j; draw(); } }, st.h)));
    prevB.onclick = () => { stopAuto(); if (self.i > 0) { self.i--; draw(); } };
    nextB.onclick = () => { stopAuto(); if (self.i < F.steps.length - 1) { self.i++; draw(); } else if (self.onEnd) self.onEnd(); };
    playB.onclick = () => {
      if (self.auto) { stopAuto(); return; }
      if (current && current !== self) current.stop();
      current = self;
      if (self.i >= F.steps.length - 1) { self.i = 0; draw(); }
      playB.textContent = "⏸ Pause";
      self.auto = setInterval(() => {
        if (!document.body.contains(sec)) { stopAuto(); return; }
        if (self.i < F.steps.length - 1) { self.i++; draw(); } else { stopAuto(); playB.textContent = "↻ Replay"; }
      }, 4200);
    };
    if (current && current.auto) clearInterval(current.auto);
    current = self;
    draw();
    return self;
  }
  window.renderSysFlow = render;

  const css = `
  .ln-flow .sf-pic{background:var(--panel2);border-left:4px solid var(--accent);border-radius:8px;padding:8px 12px;margin:8px 0;font-size:14px}
  .sf-legend{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:12.5px;color:var(--muted);margin:6px 0}
  .sf-legend i{display:inline-block;width:22px;height:0;vertical-align:middle;margin-right:6px;border-top:3px solid}
  .sf-legend i.c{border-color:${C.ctl};border-top-style:dashed}.sf-legend i.d{border-color:${C.data}}.sf-legend i.m{border-color:${C.mem}}
  .sf-legend i.w{border-color:${C.wait};border-top-style:dotted}
  .sf-head{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:16px}
  .sf-badge{background:color-mix(in srgb,var(--accent) 22%,transparent);border:1px solid var(--accent);border-radius:999px;padding:1px 10px;font-size:12.5px}
  .sf-say{min-height:44px;margin:6px 0;font-size:14.5px}
  .sf-q{margin:6px 0 0;font-size:14px;font-weight:600;color:var(--accent)}
  .sf-grid{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:10px;align-items:start}
  .sf-grid>.sf-stage{min-width:0}
  .sf-watch{background:var(--panel2);border:1px solid var(--line,#334155);border-radius:10px;padding:8px;font-size:12.5px;max-height:520px;overflow:auto}
  .sf-wt{font-weight:700;margin-bottom:6px}.sf-wt small{font-weight:400;color:var(--muted)}
  .sf-wr{display:flex;flex-direction:column;gap:2px;padding:4px 6px;border-radius:6px;margin-bottom:4px;transition:background .3s}
  .sf-wr .k{color:var(--muted);font-size:11.5px}.sf-wr .v{white-space:pre-wrap!important;word-break:break-word;overflow-wrap:anywhere;font-size:12px;background:none;padding:0;max-width:100%}
  .sf-wr.chg{background:color-mix(in srgb,#e2b93b 24%,transparent);outline:1px solid #e2b93b}
  @media (max-width:820px){.sf-grid{grid-template-columns:1fr}}
  .sf-stage{overflow-x:auto}
  .sf-svg{display:block;width:100%;min-width:620px;max-width:960px;height:auto;margin:4px auto;color:var(--text)}
  .sf-grp{fill:none;stroke:var(--border);stroke-width:1.5;stroke-dasharray:4 4}
  .sf-grpl{fill:var(--muted);font-size:11px;font-weight:700;letter-spacing:.06em}
  .sf-node text{text-anchor:middle;dominant-baseline:middle}
  .sf-l{fill:var(--text);font-size:13.5px;font-weight:700}
  .sf-sub{fill:var(--muted);font-size:11px}
  .sf-note{fill:var(--text);font-size:11px;font-weight:600}
  .sf-node.off{opacity:.42}
  .sf-node.wait rect{animation:sfblink 1.2s ease-in-out infinite}
  @keyframes sfblink{50%{fill-opacity:.05}}
  .sf-ar{fill:none;stroke-width:2.6}.sf-c{stroke-dasharray:7 5}
  .sf-lb{fill:var(--panel);stroke-width:1}
  .sf-lt{font-size:11px;font-weight:700;text-anchor:middle;dominant-baseline:middle}
  .sf-moves{list-style:none;padding:0;margin:4px 0;display:flex;flex-direction:column;gap:3px;font-size:13.5px}
  .sf-mv b{display:inline-block;min-width:64px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-right:8px}
  .sf-mv.c b{color:${C.ctl}}.sf-mv.d b{color:${C.data}}.sf-mv.m b{color:${C.mem}}.sf-mv.w b{color:${C.wait}}
  .sf-mem{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:0 18px}
  .sf-list{display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:10px 0 0;list-style:none;counter-reset:sf}
  .sf-list li{counter-increment:sf;border:1px solid var(--border);border-radius:999px;padding:3px 11px;font-size:12.5px;cursor:pointer;background:var(--panel2)}
  .sf-list li::before{content:counter(sf) ". ";font-weight:700}
  .sf-list li.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 25%,transparent)}
  .sf-list li.seen{opacity:.7}
  @media (prefers-reduced-motion: reduce){.sf-node.wait rect{animation:none}}`;
  const st = document.createElement("style");
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);
})();
