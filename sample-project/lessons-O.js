// Visual lessons — pillar O (Ops: GPU stack, Docker, Kubernetes, cold start). Schema: see learn-kit.js header.
(function () {
  "use strict";
  const L = window.LESSONS, C = window.V.C;

  // ── shared data ─────────────────────────────────────
  // Linux driver branch → newest CUDA it supports (what nvidia-smi prints as "CUDA Version").
  const DRV_MAX = { 470: "11.4", 525: "12.0", 535: "12.2", 550: "12.4", 570: "12.8", 580: "13.0" };
  // CUDA toolkit → minimum Linux driver branch, minor-version-compat floor for that major, newest sm it can target.
  const CUDA = {
    c118: { n: "11.8", min: 520, floor: 450, maxSm: 90 },
    c122: { n: "12.2", min: 535, floor: 525, maxSm: 90 },
    c124: { n: "12.4", min: 550, floor: 525, maxSm: 90 },
    c128: { n: "12.8", min: 570, floor: 525, maxSm: 120 },
    c130: { n: "13.0", min: 580, floor: 580, maxSm: 120 }
  };
  const GPUS = {
    a100: { n: "A100", sm: 80, minDrv: 450, dc: true },
    h100: { n: "H100", sm: 90, minDrv: 525, dc: true },
    l4: { n: "L4", sm: 89, minDrv: 525, dc: true },
    b200: { n: "B200", sm: 100, minDrv: 570, dc: true },
    r5090: { n: "RTX 5090", sm: 120, minDrv: 570, dc: false },
    orin: { n: "Jetson Orin", sm: 87, minDrv: 0, dc: false, jetson: true }
  };
  const POD_COLORS = [C.blue, C.green, C.orange, C.teal, C.pink, C.sky, C.lime, C.yellow];

  // Place pods (in order) on nodes × gpn GPUs. policy "spread" = least-allocated, "pack" = most-allocated.
  function place(nodes, gpn, pods, policy) {
    const cells = Array.from({ length: nodes }, () => Array(gpn).fill(-1));
    const free = Array(nodes).fill(gpn);
    const pending = [];
    pods.forEach((p, i) => {
      let best = -1;
      for (let n = 0; n < nodes; n++) {
        if (free[n] < p.size) continue;
        if (best < 0 || (policy === "pack" ? free[n] < free[best] : free[n] > free[best])) best = n;
      }
      if (best < 0) { pending.push(i); return; }
      let k = p.size;
      for (let g = 0; g < gpn && k > 0; g++) if (cells[best][g] < 0) { cells[best][g] = i; k--; }
      free[best] -= p.size;
    });
    return { cells, free, pending };
  }

  // ═════════════════════════════════════════════════════
  L.O1 = {
    min: 45,
    goals: [
      "Draw the GPU software stack and say which layer lives in the container and which on the host",
      "Predict whether an image will run on a host from the driver branch, CUDA version and GPU arch",
      "Read nvidia-smi correctly (its 'CUDA Version' is a ceiling, not what you run)",
      "Print an environment fingerprint before every benchmark"
    ],
    frames: [
      {
        t: "The stack, bottom to top",
        say: "Six layers between your Python and the silicon. Press ▶ to climb them. The dashed line is the container boundary.",
        steps: 6,
        v: (box, s, V) => {
          const layers = [
            ["GPU", "the silicon, e.g. H100 = sm_90", C.green, "hardware"],
            ["nvidia.ko", "kernel driver module", C.red, "host only"],
            ["libcuda.so", "user-mode driver, same version as nvidia.ko", C.orange, "host → mounted in"],
            ["CUDA runtime + libs", "cudart · cuBLAS · cuDNN · NCCL", C.purple, "in image / wheel"],
            ["PyTorch", "torch wheel bundles the layer below it", C.blue, "in image / wheel"],
            ["Your engine", "vLLM · SGLang · TRT-LLM", C.teal, "in image"]
          ];
          const sv = V.svg(box, 720, 330);
          layers.forEach((ly, i) => {
            const y = 270 - i * 50;
            V.rbox(sv, 30, y, 450, 42, ly[0], { c: ly[2], sub: ly[1], on: i === s, dim: i > s });
            V.text(sv, 500, y + 21, ly[3], { anchor: "start", size: 12, color: ly[2], opacity: i > s ? 0.3 : 1 });
          });
          const line = V.s(sv, "line", { x1: 20, x2: 700, y1: 214, y2: 214, "stroke-dasharray": "6 4" });
          line.style.cssText = "stroke:currentColor;stroke-opacity:.6;stroke-width:1.5";
          V.text(sv, 640, 204, "▲ container", { size: 11, opacity: 0.8 });
          V.text(sv, 640, 226, "▼ host", { size: 11, opacity: 0.8 });
          const notes = [
            "The GPU only runs machine code (SASS) built for its architecture, called its compute capability.",
            "nvidia.ko runs in the host kernel. A container shares the host kernel, so it can never bring its own.",
            "libcuda.so must match nvidia.ko exactly. The NVIDIA Container Toolkit mounts it in from the host at start.",
            "The CUDA runtime and libraries are plain user-space .so files. They ship with your app: this is 'the CUDA version you use'.",
            "pip torch wheels carry their own cudart, cuBLAS, cuDNN and NCCL (torch.version.cuda tells you which).",
            "Your engine sits on top. Rule: everything above the line is yours; everything below belongs to the host."
          ];
          V.callout(box, "<b>Layer " + (s + 1) + "/6.</b> " + notes[s], s === 5 ? "ok" : "key");
        }
      },
      {
        t: "Two version numbers that must agree",
        say: "The host driver has a ceiling. Your image has a floor. It runs when the ceiling is at least the floor.",
        steps: 3,
        v: (box, s, V) => {
          const branches = [470, 525, 535, 550, 570, 580];
          const sv = V.svg(box, 720, 200);
          const X = b => 50 + (b - 460) / (590 - 460) * 620;
          const ax = V.s(sv, "line", { x1: 40, x2: 690, y1: 110, y2: 110 });
          ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;stroke-width:2";
          branches.forEach(b => {
            V.s(sv, "circle", { cx: X(b), cy: 110, r: 4 }).style.cssText = "fill:currentColor;opacity:.5";
            V.text(sv, X(b), 130, "R" + b, { size: 11 });
            V.text(sv, X(b), 146, "≤ CUDA " + DRV_MAX[b], { size: 10, opacity: 0.7 });
          });
          V.text(sv, 360, 180, "host driver branch (and the newest CUDA it supports)", { size: 11, opacity: 0.8 });
          // host driver 550
          V.rbox(sv, X(550) - 60, 20, 120, 40, "host: R550", { c: C.blue, sub: "ceiling CUDA 12.4", on: s === 0 });
          V.arrow(sv, X(550), 60, X(550), 104, { c: C.blue });
          if (s >= 1) {
            V.rbox(sv, X(550) - 210, 20, 130, 40, "image: CUDA 12.4", { c: C.green, sub: "needs ≥ R550", on: s === 1, fs: 12 });
            V.arrow(sv, X(550) - 145, 60, X(550) - 4, 104, { c: C.green, dash: true });
            V.rbox(sv, X(570) - 10, 20, 130, 40, "image: CUDA 12.8", { c: C.red, sub: "needs ≥ R570", on: s === 2, fs: 12 });
            V.arrow(sv, X(570) + 55, 60, X(570), 104, { c: C.red, dash: true });
          }
          V.callout(box, [
            "nvidia-smi on this host prints <b>CUDA Version: 12.4</b>. That is the newest CUDA this driver can serve, not what is installed.",
            "Image built with CUDA 12.4 needs driver ≥ R550. Host has R550 → <b>✓ runs</b>.",
            "Image built with CUDA 12.8 needs ≥ R570. Host has R550 → <b>✗ 'CUDA driver version is insufficient for CUDA runtime version'</b>. Fix the host driver. Never add a driver to the image."
          ][s], s === 2 ? "warn" : s === 1 ? "ok" : "key");
        }
      },
      {
        t: "The compatibility matrix",
        say: "Rows: host driver. Columns: CUDA your image was built with. Step 2 adds the two escape hatches.",
        steps: 2,
        v: (box, s, V) => {
          const drv = [470, 525, 535, 550, 570, 580];
          const cs = Object.keys(CUDA);
          V.grid(box, drv.length, cs.length, (r, c) => {
            const d = drv[r], k = CUDA[cs[c]];
            if (d >= k.min) return { t: "✓", c: C.green };
            if (s >= 1 && d >= k.floor) return { t: "~", c: C.yellow, title: "minor-version compatibility" };
            return { t: "✗", c: C.red, o: 0.8 };
          }, { rowLabels: drv.map(d => "R" + d), colLabels: cs.map(k => "CUDA " + CUDA[k].n), cell: 34,
            caption: "Linux driver minimums: 11.8→R520 · 12.2→R535 · 12.4→R550 · 12.8→R570 · 13.0→R580" });
          if (s === 0) V.callout(box, "Rule of thumb: <b>driver ≥ the minimum for your CUDA toolkit</b>. Newer drivers always run older CUDA (backward compatible).");
          else V.cmp(box, [
            { h: "~ Minor-version compatibility", c: C.yellow, items: ["CUDA 12.x apps can start on any R525+ driver", "But PTX JIT and newer APIs fail", "Fine for a test, risky for prod"] },
            { h: "Forward-compat package", c: C.teal, items: ["cuda-compat-12-x: a newer libcuda for an older driver", "Data-center GPUs only (A100/H100/L4…)", "Not for GeForce / RTX"] }
          ]);
        }
      },
      {
        t: "Compute capability: is there a kernel for my chip?",
        say: "Each GPU has an arch number sm_XX. The binary must contain machine code (SASS) for it, or PTX the driver can JIT.",
        steps: 3,
        v: (box, s, V) => {
          const g = ["a100", "l4", "orin", "h100", "b200", "r5090"];
          const wheels = [["cu118 wheel", "c118"], ["cu124 wheel", "c124"], ["cu128 wheel", "c128"]];
          const cols = s === 0 ? 1 : 1 + wheels.length;
          V.grid(box, g.length, cols, (r, c) => {
            const G = GPUS[g[r]];
            if (c === 0) return { t: "sm_" + G.sm, c: C.purple };
            if (G.jetson) return { t: "arm", c: C.gray, title: "needs a JetPack/L4T build" };
            const ok = G.sm <= CUDA[wheels[c - 1][1]].maxSm;
            return { t: ok ? "✓" : "✗", c: ok ? C.green : C.red, b: s === 2 && !ok ? C.yellow : null };
          }, { rowLabels: g.map(k => GPUS[k].n), colLabels: ["arch"].concat(s === 0 ? [] : wheels.map(w => w[0])), cell: 54 });
          V.callout(box, [
            "A100 = sm_80 · L4 = sm_89 · Orin = sm_87 · H100 = sm_90 · B200 = sm_100 · RTX 5090 = sm_120. Read it with nvidia-smi --query-gpu=compute_cap.",
            "CUDA 11.8 and 12.4 cannot emit code for Blackwell (sm_100/sm_120); 12.8 can. Orin is arm64: it needs JetPack images, not x86 wheels.",
            "✗ = 'no kernel image is available for execution on the device'. SASS runs only on the same major arch; PTX can JIT forward but costs minutes at first start."
          ][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Reading nvidia-smi without being fooled",
        say: "Step through the fields engineers actually read. Two of them are classic traps.",
        steps: 5,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 200);
          const bg = V.s(sv, "rect", { x: 10, y: 10, width: 700, height: 180, rx: 8 });
          bg.style.cssText = "fill:currentColor;fill-opacity:.04;stroke:currentColor;stroke-opacity:.25";
          V.text(sv, 30, 30, "$ nvidia-smi", { anchor: "start", size: 12, opacity: 0.7 }).setAttribute("font-family", "monospace");
          const f = [
            [30, 45, 210, 40, "Driver Version", "550.54.15", 0, C.blue],
            [255, 45, 200, 40, "CUDA Version", "12.4", 1, C.red],
            [480, 45, 210, 40, "Persistence-M · ECC", "On · 0", 4, C.gray],
            [30, 105, 210, 40, "GPU 0 name", "NVIDIA H100 80GB HBM3", 0, C.blue],
            [255, 105, 200, 40, "Memory-Usage", "71234 / 81559 MiB", 2, C.orange],
            [480, 105, 210, 40, "GPU-Util · Pwr", "97% · 410 W / 700 W", 3, C.purple]
          ];
          f.forEach(x => V.rbox(sv, x[0], x[1], x[2], x[3], x[4], { c: x[7], sub: x[5], on: x[6] === s, dim: x[6] !== s, fs: 12 }));
          V.text(sv, 360, 170, "also: nvidia-smi topo -m (NVLink/PCIe/NUMA map) · nvidia-smi -q -d CLOCK", { size: 11, opacity: 0.7 });
          V.callout(box, [
            "Driver Version = the host driver branch (R550). It also tells you which libcuda the container will get.",
            "<b>Trap 1:</b> 'CUDA Version 12.4' is the newest CUDA this driver supports. The CUDA actually used is torch.version.cuda or your image's toolkit.",
            "<b>Trap 2:</b> ~87% memory used while idle is normal. Engines pre-allocate weights + a KV pool up front (topic M7).",
            "GPU-Util = % of time any kernel ran. 97% does not mean the SMs are busy. Use DCGM SM-active / tensor-active for that.",
            "Persistence mode On keeps the driver loaded (faster first CUDA call). ECC errors > 0 = hardware health issue; check DCGM."
          ][s], s === 1 || s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Lab: will this image run on this host?",
        say: "Pick a host driver, the CUDA your image was built with, and the GPU. Each check turns green, yellow or red.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "d", l: "Host driver branch", v: 550, opts: [470, 525, 535, 550, 570, 580].map(b => [b, "R" + b + " (≤ CUDA " + DRV_MAX[b] + ")"]) },
            { id: "c", l: "Image built with CUDA", v: "c124", opts: Object.keys(CUDA).map(k => [k, "CUDA " + CUDA[k].n]) },
            { id: "g", l: "GPU", v: "h100", opts: Object.keys(GPUS).map(k => [k, GPUS[k].n + " (sm_" + GPUS[k].sm + ")"]) },
            { id: "fc", l: "cuda-compat forward-compat package", v: "no", opts: [["no", "not installed"], ["yes", "installed in image"]] }
          ], (x, out) => {
            const d = Number(x.d), K = CUDA[x.c], G = GPUS[x.g];
            const chk = [];
            if (G.jetson) chk.push(["Platform", "bad", "Orin is an arm64 Jetson: use a JetPack/L4T image; the driver comes with JetPack"]);
            else chk.push(["Platform", "ok", "x86_64 data-center or desktop GPU"]);
            const seen = G.jetson || d >= G.minDrv;
            chk.push(["Driver knows this GPU", seen ? "ok" : "bad", seen ? "R" + d + " supports " + G.n : G.n + " needs ≥ R" + G.minDrv + " ('No devices were found')"]);
            let ver;
            if (d >= K.min) ver = ["ok", "R" + d + " ≥ R" + K.min + " required by CUDA " + K.n];
            else if (x.fc === "yes" && G.dc) ver = ["ok", "below R" + K.min + ", but cuda-compat supplies a newer libcuda (data-center GPU)"];
            else if (d >= K.floor) ver = ["mid", "below R" + K.min + ": may start via minor-version compat; PTX JIT / new APIs fail"];
            else ver = ["bad", "'CUDA driver version is insufficient for CUDA runtime version' (needs ≥ R" + K.min + ")"];
            if (x.fc === "yes" && !G.dc && d < K.min) ver[1] += " · cuda-compat is not supported on this GPU";
            chk.push(["Driver ≥ CUDA minimum", ver[0], ver[1]]);
            const arch = G.jetson || G.sm <= K.maxSm;
            chk.push(["Kernels for sm_" + G.sm, arch ? "ok" : "bad", arch ? "CUDA " + K.n + " can target sm_" + G.sm : "'no kernel image is available' — needs CUDA ≥ 12.8"]);
            const col = { ok: C.green, mid: C.yellow, bad: C.red };
            const sv = V.svg(out, 720, 4 * 46 + 10);
            chk.forEach((c, i) => {
              V.rbox(sv, 10, 8 + i * 46, 200, 38, (c[1] === "ok" ? "✓ " : c[1] === "mid" ? "~ " : "✗ ") + c[0], { c: col[c[1]], on: c[1] !== "ok", fs: 12 });
              V.text(sv, 222, 27 + i * 46, c[2], { anchor: "start", size: 11 });
            });
            const worst = chk.some(c => c[1] === "bad") ? "bad" : chk.some(c => c[1] === "mid") ? "mid" : "ok";
            V.kv(out, [["nvidia-smi shows", "Driver R" + d + " · 'CUDA Version: " + DRV_MAX[d] + "'"], ["image uses", "CUDA " + K.n + " (torch.version.cuda)"],
              ["verdict", worst === "ok" ? "<b style='color:#27ae60'>✓ runs</b>" : worst === "mid" ? "<b style='color:#e2b93b'>~ might run — upgrade the driver</b>" : "<b style='color:#eb5757'>✗ fails</b>"]]);
          });
        }
      },
      {
        t: "Day-one checks engineers run",
        say: "Before any benchmark or bug hunt, walk the stack bottom-up and print it. Most 'mystery' slowdowns show up here.",
        steps: 1,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "nvidia-smi", s: "driver, GPUs, ECC, persistence", c: C.red },
            { l: "topo -m", s: "NVLink vs PCIe, NUMA", c: C.orange },
            { l: "torch.version.cuda", s: "+ NCCL version", c: C.purple },
            { l: "compute cap", s: "sm_XX in arch list?", c: C.blue },
            { l: "/dev/shm, ulimits", s: "multi-process plumbing (O2)", c: C.teal },
            { l: "DCGM / Fabric Mgr", s: "health, NVSwitch", c: C.green }
          ], null);
          V.cmp(box, [
            { h: "Wrong", c: C.red, items: ["Install a driver inside the image", "Read 'CUDA Version' as the installed toolkit", "Upgrade torch to fix a driver error", "Benchmark without printing versions"] },
            { h: "Right", c: C.green, items: ["Upgrade the host driver (or use cuda-compat)", "Trust torch.version.cuda", "Check sm_XX is in torch.cuda.get_arch_list()", "Fingerprint first, then measure"] }
          ]);
        }
      }
    ],
    quiz: [
      { q: "nvidia-smi prints 'CUDA Version: 12.4'. What does that number mean?", opts: ["CUDA 12.4 toolkit is installed on the host", "The newest CUDA version this driver supports", "The CUDA version PyTorch is using", "The GPU's compute capability"], a: 1,
        why: "It is the driver's ceiling. The CUDA actually used ships with your app or wheel — check torch.version.cuda." },
      { q: "Inside a GPU container, where does libcuda.so come from?", opts: ["The CUDA base image", "The torch wheel", "The host driver, mounted in by the NVIDIA Container Toolkit", "It is compiled at container start"], a: 2,
        why: "libcuda.so must match the host's nvidia.ko exactly, so the toolkit injects it from the host at run time." },
      { q: "An NVIDIA L4 has compute capability 8.9. What is the number XX in the sm_XX target you need?", num: 89, tol: 0.001, unit: "",
        why: "Compute capability major.minor 8.9 → sm_89 (A100 = sm_80, H100 = sm_90, Orin = sm_87)." },
      { q: "A CUDA 12.8 image fails on a host with driver R550. Best fix?", opts: ["Add the R570 driver to the Dockerfile", "Upgrade the host driver to R570+ (or use cuda-compat on a data-center GPU)", "Downgrade PyTorch only", "Set CUDA_VISIBLE_DEVICES"], a: 1,
        why: "The driver is a host component. Raise it to the CUDA 12.8 minimum, or use the forward-compat package on supported GPUs." }
    ],
    build: {
      task: "Write fingerprint.sh: an environment fingerprint every benchmark and bug report prints first.",
      steps: [
        "Print host kernel, driver version, GPU names, compute capability and the driver's CUDA ceiling with nvidia-smi.",
        "Print the interconnect map (nvidia-smi topo -m) and /dev/shm size.",
        "From Python print torch, torch.version.cuda, cuDNN, NCCL and the compiled arch list.",
        "For each GPU, check that its sm_XX is in the arch list.",
        "Run it on the host and inside your container; compare the two outputs."
      ],
      code: `#!/usr/bin/env bash
# fingerprint.sh — print this at the top of every benchmark log
echo "== host";  uname -r; grep PRETTY_NAME /etc/os-release
nvidia-smi --query-gpu=index,name,driver_version,compute_cap,memory.total,persistence_mode,clocks.max.sm --format=csv
nvidia-smi | grep -o "CUDA Version: [0-9.]*"      # driver CEILING, not the toolkit in use
echo "== topology"; nvidia-smi topo -m
echo "== shm";  df -h /dev/shm | tail -1
python3 - <<'EOF'
import platform, torch
print("python", platform.python_version(), "| torch", torch.__version__)
print("toolkit in use (torch.version.cuda):", torch.version.cuda, "| cuDNN:", torch.backends.cudnn.version())
ok = torch.cuda.is_available()
print("cuda available:", ok, "| NCCL:", torch.cuda.nccl.version() if ok else "n/a")
archs = torch.cuda.get_arch_list()
print("compiled archs:", archs)
for i in range(torch.cuda.device_count()):
    p = torch.cuda.get_device_properties(i)
    sm = f"sm_{p.major}{p.minor}"
    print(f"GPU{i}: {p.name} {p.total_memory/2**30:.0f} GiB cc={p.major}.{p.minor} {sm} "
          f"native_kernels={'yes' if sm in archs else 'NO (PTX JIT or failure)'}")
EOF`,
      check: "On an H100 host it prints sm_90 with native_kernels=yes, and 'CUDA Version' from nvidia-smi is ≥ torch.version.cuda. In a container started without --gpus, 'cuda available: False' — that's the first thing to fix (topic O2)."
    },
    misc: [
      "Backward compatibility is the strong promise: a newer driver runs binaries built with any older CUDA. Forward compatibility (old driver, new CUDA) only exists via the cuda-compat package on data-center GPUs, or the weaker 'minor-version compatibility' inside one CUDA major (12.x on R525+), which breaks as soon as code needs PTX JIT or a newer driver API.",
      "SASS (machine code) is binary-compatible only within one major arch and to equal-or-higher minors: sm_86 code runs on sm_89, never on sm_90. PTX is a virtual ISA the driver can JIT for newer GPUs; that's why fat binaries ship 'SASS for known archs + PTX for the newest'. Arch-specific features (sm_90a wgmma/TMA, sm_100a) have no forward PTX path — FlashAttention-3 builds for sm_90a only.",
      "NCCL ships inside the torch wheel (nvidia-nccl-cu12). Mixing a system NCCL via LD_LIBRARY_PATH with torch's own is a classic source of hangs; print NCCL's version with NCCL_DEBUG=INFO at startup (topic D2).",
      "On NVSwitch systems (HGX H100/B200) the Fabric Manager service must be running and match the driver version, or multi-GPU jobs fail to start. On any multi-socket host, check NUMA affinity in topo -m: a GPU fed by the far CPU socket loses host-to-device bandwidth.",
      "Interview line: 'Driver on the host, toolkit in the image; driver ≥ toolkit minimum; binary must contain my sm_XX or PTX. And nvidia-smi's CUDA Version is a ceiling.'"
    ]
  };

  // ═════════════════════════════════════════════════════
  // Image layer sizes in GB (uncompressed, illustrative but realistic).
  const IMG = {
    devel: { n: "devel, single-stage", layers: [["Ubuntu", 0.08, C.gray], ["CUDA devel toolkit", 6.0, C.red], ["build tools + caches", 1.5, C.orange], ["torch + engine", 6.0, C.blue], ["code", 0.05, C.green]] },
    runtime: { n: "multi-stage → runtime", layers: [["Ubuntu", 0.08, C.gray], ["CUDA runtime libs", 2.6, C.purple], ["torch + engine", 6.0, C.blue], ["code", 0.05, C.green]] },
    slim: { n: "python-slim + wheels", layers: [["Debian + Python", 0.15, C.gray], ["torch + engine (bundle CUDA libs)", 6.0, C.blue], ["code", 0.05, C.green]] }
  };
  const imgSize = k => IMG[k].layers.reduce((a, l) => a + l[1], 0);

  L.O2 = {
    min: 50,
    goals: [
      "Explain what the NVIDIA Container Toolkit injects and why the driver is never in the image",
      "Write a multi-stage Dockerfile that ships the runtime image, not the devel one",
      "Avoid the two classic failures: 64 MB /dev/shm and weights baked into the image",
      "Estimate image pull time and its effect on scale-up"
    ],
    frames: [
      {
        t: "A container is not a VM",
        say: "Containers share the host kernel. They are just isolated processes: namespaces for what they see, cgroups for what they use.",
        steps: 2,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 240);
          if (s === 0) {
            ["Container A", "Container B", "Container C"].forEach((n, i) =>
              V.rbox(sv, 30 + i * 230, 20, 200, 110, n, { c: [C.blue, C.teal, C.purple][i], sub: "own pid · net · mount view" }));
            V.rbox(sv, 30, 150, 660, 70, "ONE host Linux kernel (+ nvidia.ko)", { c: C.red, sub: "cgroups cap CPU and RAM per container", on: true });
            [130, 360, 590].forEach(x => V.arrow(sv, x, 130, x, 148, { c: C.gray }));
          } else {
            ["VM 1", "VM 2"].forEach((n, i) => {
              V.rbox(sv, 30 + i * 340, 20, 310, 60, n + ": app", { c: C.blue });
              V.rbox(sv, 30 + i * 340, 85, 310, 45, "its own guest kernel + driver", { c: C.orange, fs: 12 });
            });
            V.rbox(sv, 30, 150, 660, 70, "hypervisor (GPU passthrough / vGPU)", { c: C.gray, sub: "VMs need a driver INSIDE; containers must NOT have one" });
          }
          V.callout(box, s === 0
            ? "So the GPU kernel driver is the host's. A container only needs the <b>user-space</b> CUDA libraries (topic O1)."
            : "Contrast: a VM boots its own kernel and needs its own driver. That is why 'install the driver in the image' is VM thinking.", s === 0 ? "ok" : "key");
        }
      },
      {
        t: "An image is a stack of layers",
        say: "Each Dockerfile step adds a read-only layer. Watch the naive devel image grow to ~13.6 GB.",
        steps: 5,
        v: (box, s, V) => {
          const ly = IMG.devel.layers;
          const sv = V.svg(box, 720, 260);
          let tot = 0;
          ly.forEach((l, i) => {
            if (i > s) return;
            tot += l[1];
            const y = 215 - i * 45;
            V.rbox(sv, 40, y, 380, 38, l[0], { c: l[2], sub: V.f(l[1]) + " GB", on: i === s, fs: 12 });
          });
          V.text(sv, 560, 100, V.f(tot, 1) + " GB", { size: 34, weight: 700, color: s === 4 ? C.red : "currentColor" });
          V.text(sv, 560, 135, "image so far", { size: 12, opacity: 0.7 });
          V.text(sv, 560, 230, "↑ later layers sit on top", { size: 11, opacity: 0.7 });
          V.callout(box, [
            "FROM ubuntu: the root filesystem.",
            "FROM nvidia/cuda:*-devel adds nvcc, headers and static libs. You need them to <b>build</b>, not to <b>run</b>.",
            "apt build-essential, git, pip caches… also only needed at build time.",
            "pip install torch + engine: ~6 GB (the wheels bring their own CUDA libs).",
            "COPY your code: tiny, so put it LAST — a code change then rebuilds and re-pushes only this layer."
          ][s], s === 4 ? "ok" : "key");
        }
      },
      {
        t: "Multi-stage: build in devel, ship runtime",
        say: "Stage 1 compiles. Stage 2 starts from the small runtime image and COPYs only the results.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 220);
          V.rbox(sv, 20, 20, 280, 170, "", { c: C.red, dim: s === 2 });
          V.text(sv, 160, 38, "stage 1: build (thrown away)", { size: 12, weight: 600 });
          ["cuda:12.4-devel", "build tools", "pip install → /opt/venv", "compile custom kernels"].forEach((t, i) =>
            V.rbox(sv, 35, 55 + i * 32, 250, 26, t, { c: C.red, fs: 11, dim: s === 2 }));
          V.rbox(sv, 420, 20, 280, 170, "", { c: C.green, on: s >= 1 });
          V.text(sv, 560, 38, "stage 2: final image", { size: 12, weight: 600 });
          ["cuda:12.4-runtime", "python3 (no compilers)", "/opt/venv + .so files", "code · non-root user"].forEach((t, i) =>
            V.rbox(sv, 435, 55 + i * 32, 250, 26, t, { c: C.green, fs: 11, dim: s === 0 && i > 0 }));
          if (s >= 1) V.arrow(sv, 300, 135, 432, 135, { c: C.blue, label: "COPY --from=build" });
          if (s >= 2) V.bars(box, [
            { l: "devel single-stage", v: imgSize("devel"), c: C.red },
            { l: "multi-stage → runtime", v: imgSize("runtime"), c: C.green, note: "−" + V.f(100 * (1 - imgSize("runtime") / imgSize("devel")), 0) + "%" }
          ], { unit: "GB", digits: 1 });
          else V.callout(box, s === 0 ? "Everything needed to compile lives here: nvcc, headers, gcc, caches." : "Only the built artifacts cross over. Same CUDA minor in both stages, so the .so files link correctly.");
        }
      },
      {
        t: "At run time: the toolkit injects the driver",
        say: "--gpus all tells the NVIDIA runtime hook to mount the host's driver libraries and GPU device files into the container.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 20, 20, 260, 210, "", { c: C.red });
          V.text(sv, 150, 38, "HOST", { size: 13, weight: 700 });
          const host = ["nvidia.ko (R550)", "libcuda.so.550.54", "libnvidia-ml.so · nvidia-smi", "/dev/nvidia0…7, nvidiactl, nvidia-uvm"];
          host.forEach((t, i) => V.rbox(sv, 35, 55 + i * 42, 230, 34, t, { c: C.red, fs: 11, on: s >= 1 && i > 0 }));
          V.rbox(sv, 440, 20, 260, 210, "", { c: C.blue });
          V.text(sv, 570, 38, "CONTAINER", { size: 13, weight: 700 });
          const ctr = ["engine + torch", "cudart · cuBLAS · NCCL"].concat(s >= 1 ? ["libcuda.so (mounted)", "/dev/nvidia* (mounted)"] : []);
          ctr.forEach((t, i) => V.rbox(sv, 455, 55 + i * 42, 230, 34, t, { c: i >= 2 ? C.orange : C.blue, fs: 11, on: i >= 2 }));
          if (s >= 1) {
            V.arrow(sv, 266, 114, 452, 156, { c: C.orange });
            V.arrow(sv, 266, 198, 452, 198, { c: C.orange, dash: true });
          }
          if (s >= 1) V.text(sv, 360, 105, "nvidia-container-toolkit", { size: 11, color: C.orange, weight: 600 });
          V.callout(box, [
            "<code>docker run my-engine</code> without --gpus: no device files, no libcuda → <b>torch.cuda.is_available() == False</b>.",
            "<code>docker run --gpus all</code> (or CDI): a prestart hook bind-mounts the host's libcuda, NVML, nvidia-smi and /dev/nvidia* devices.",
            "Result: the container always gets the driver that matches the host kernel. <code>--gpus '\"device=0,1\"'</code> exposes only GPUs 0 and 1."
          ][s], s === 0 ? "warn" : s === 2 ? "ok" : "key");
        }
      },
      {
        t: "The 64 MB /dev/shm trap",
        say: "NCCL and PyTorch worker processes pass data through shared memory. Docker gives a container only 64 MB of it by default.",
        steps: 2,
        v: (box, s, V) => {
          const need = [{ l: "NCCL SHM transport (TP=4)", v: 192, c: C.purple }, { l: "PyTorch multiprocessing", v: 96, c: C.blue }];
          if (s === 0) {
            V.mem(box, need, 64, { unit: "MB", title: "default --shm-size = 64 MB (illustrative demand)" });
            V.code(box, "Bus error (core dumped)\nNCCL WARN Error while creating shared memory segment /dev/shm/nccl-… (size 9637888)\n…or TP=4 simply hangs at startup");
          } else {
            V.mem(box, need, 16384, { unit: "MB", title: "--shm-size=16g (or --ipc=host to share the host's /dev/shm)" });
            V.flow(box, [{ l: "docker run", s: "--shm-size=16g or --ipc=host", c: C.green }, { l: "compose", s: "shm_size: 16gb", c: C.green }, { l: "Kubernetes", s: "emptyDir medium: Memory → /dev/shm (O3)", c: C.green }], null);
          }
          V.callout(box, s === 0 ? "Not a GPU OOM — a <b>bus error</b> or a silent hang. Classic first-day failure with TP > 1." : "Fix once in every launcher. With --ipc=host the container shares the host's IPC namespace (less isolation, simplest).", s === 0 ? "warn" : "ok");
        }
      },
      {
        t: "Weights: a volume, not a layer",
        say: "Topic example: 9 GB engine image + 16 GB model. Baked in, every node pulls 25 GB on every scale-up and every code change.",
        steps: 2,
        v: (box, s, V) => {
          const bw = 0.5;
          V.bars(box, [
            { l: "baked: image 25 GB", v: 25 / bw, c: C.red, note: "pulled on each new node + each deploy" },
            { l: "mounted: image 9 GB", v: 9 / bw, c: C.green, note: "weights already in node cache" }
          ], { unit: "s pull @ 500 MB/s", digits: 0 });
          if (s >= 1) V.cmp(box, [
            { h: "Baked in", c: C.red, items: ["Model change = rebuild + push 25 GB", "Code change can re-push weights if layer order is wrong", "Registry chokes on 16 GB layers"] },
            { h: "Mounted", c: C.green, items: ["-v /models:/models:ro, or download to HF_HOME at start", "Same image serves many models", "Node-local NVMe cache shared by pods (O4)"] }
          ]);
          else V.callout(box, "25 ÷ 0.5 = 50 s vs 9 ÷ 0.5 = 18 s per node — before a single weight reaches the GPU.");
        }
      },
      {
        t: "Lab: image choices → size and pull time",
        say: "Choose a base strategy, bake weights or not, and see the image size, the pull per node and the registry traffic for a scale-up.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "b", l: "Build strategy", v: "devel", opts: Object.keys(IMG).map(k => [k, IMG[k].n]) },
            { id: "w", l: "Weights", v: "mount", opts: [["mount", "mounted volume"], ["bake", "baked into image"]] },
            { id: "m", l: "Model weights", min: 1, max: 200, step: 1, v: 16, unit: "GB" },
            { id: "bw", l: "Registry → node bandwidth", min: 100, max: 2000, step: 50, v: 500, unit: "MB/s" },
            { id: "n", l: "Nodes scaling up at once", min: 1, max: 16, step: 1, v: 4 }
          ], (x, out) => {
            const ly = IMG[x.b].layers.map(l => ({ l: l[0], v: l[1], c: l[2] }));
            if (x.w === "bake") ly.splice(ly.length - 1, 0, { l: "weights", v: x.m, c: C.pink });
            const size = ly.reduce((a, l) => a + l.v, 0);
            const pull = size / (x.bw / 1000);
            V.mem(out, ly, 0, { title: "image layers (GB)" });
            V.bars(out, [
              { l: "pull per node", v: pull, c: pull > 60 ? C.red : pull > 25 ? C.yellow : C.green },
              { l: "naive devel + baked", v: (imgSize("devel") + x.m) / (x.bw / 1000), c: C.gray }
            ], { unit: "s", digits: 0 });
            V.kv(out, [
              ["Image size", V.f(size, 1) + " GB"],
              ["Pull time per node", "<b>" + V.f(pull, 0) + " s</b>"],
              ["Registry egress for " + x.n + " node(s)", V.f(size * x.n, 0) + " GB"],
              ["New model version means", x.w === "bake" ? "rebuild + push " + V.f(size, 0) + " GB image" : "copy weights to the volume; image unchanged"]
            ]);
          });
        }
      },
      {
        t: "What a production run command looks like",
        say: "Each flag answers one failure from this lesson. Healthcheck tells the orchestrator when the engine is truly up.",
        steps: 3,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "starting", s: "load weights + warm-up (minutes)", c: C.yellow },
            { l: "healthy", s: "/health → 200", c: C.green },
            { l: "unhealthy", s: "3 failed checks → restart", c: C.red }
          ], s);
          V.cmp(box, [
            { h: "Flag", c: C.blue, items: ["--gpus all", "--shm-size=16g", "-v /models:/models:ro", "-p 8000:8000", "--user 1000", "image@sha256:…"] },
            { h: "Prevents", c: C.green, items: ["is_available() == False", "bus error / NCCL hang", "25 GB images, rebuilds per model", "(the API port; add a metrics port)", "running the engine as root", "'latest' silently changing under you"] }
          ]);
          V.callout(box, ["HEALTHCHECK --start-period must cover the slow load, or Docker marks it unhealthy mid-load.",
            "Healthy = engine answers. Wire Prometheus to /metrics too (topic O3 scales on it).",
            "Unhealthy → restart policy kicks in. Kubernetes uses probes instead (O3)."][s], s === 2 ? "warn" : "key");
        }
      }
    ],
    quiz: [
      { q: "Your image is 24 GB because the weights are baked in. Pull time per node at 500 MB/s?", num: 48, tol: 0.05, unit: "s",
        why: "24 GB ÷ 0.5 GB/s = 48 s — on every scale-up and deploy, before loading weights to the GPU." },
      { q: "TP=2 inside Docker dies with 'Bus error' at startup. Most likely cause?", opts: ["GPU out of memory", "/dev/shm left at the 64 MB default", "Wrong compute capability", "Missing nvcc in the image"], a: 1,
        why: "NCCL and PyTorch multiprocessing use shared memory. Fix with --shm-size=16g or --ipc=host." },
      { q: "Why ship the final image FROM nvidia/cuda:*-runtime instead of *-devel?", opts: ["runtime has a newer driver", "devel adds compilers and headers needed only to build — gigabytes you'd pull on every node", "devel images can't use GPUs", "runtime includes the model weights"], a: 1,
        why: "Build in devel, COPY the artifacts into runtime. Neither image contains the driver." },
      { q: "torch.cuda.is_available() is False in a fresh container. First check?", opts: ["Install the NVIDIA driver in the image", "The container was started with --gpus all and the host has the NVIDIA Container Toolkit", "Reinstall PyTorch", "Increase --shm-size"], a: 1,
        why: "Without the toolkit + flag, no /dev/nvidia* devices or libcuda are injected." }
    ],
    build: {
      task: "Write a multi-stage Dockerfile for a vLLM-style engine plus a compose file that reserves the GPUs.",
      steps: [
        "Stage 1 FROM cuda devel: create a venv and pip install pinned requirements.",
        "Stage 2 FROM the same CUDA version's runtime: copy the venv and code, add a non-root user.",
        "HEALTHCHECK with a long --start-period; weights come from a read-only volume.",
        "compose: GPU reservation, shm_size 16gb, port 8000, /models volume.",
        "Compare docker image ls sizes for the naive devel build and this one."
      ],
      code: `# ---------- Dockerfile ----------
FROM nvidia/cuda:12.4.1-devel-ubuntu22.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv python3-pip git \\
 && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt        # pinned: vllm==..., torch==...
COPY src/ /app/src/

FROM nvidia/cuda:12.4.1-runtime-ubuntu22.04
RUN apt-get update && apt-get install -y --no-install-recommends python3 curl \\
 && rm -rf /var/lib/apt/lists/* && useradd -m -u 1000 app
COPY --from=build /opt/venv /opt/venv
COPY --from=build /app /app
ENV PATH=/opt/venv/bin:$PATH
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --start-period=600s --retries=3 CMD curl -fs http://localhost:8000/health || exit 1
ENTRYPOINT ["python3", "-m", "vllm.entrypoints.openai.api_server", "--port", "8000"]
CMD ["--model", "/models/llama-3-8b"]

# ---------- docker-compose.yml ----------
services:
  engine:
    image: my-engine:0.1
    ports: ["8000:8000"]
    volumes: ["/data/models:/models:ro"]
    shm_size: "16gb"
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]

# one-off equivalent:
# docker run --gpus all --shm-size=16g -v /data/models:/models:ro -p 8000:8000 my-engine:0.1`,
      check: "docker compose up → docker ps shows (healthy) after the model loads; curl localhost:8000/v1/models lists the model; nvidia-smi inside the container shows the host driver; the image is several GB smaller than a single-stage devel build."
    },
    misc: [
      "Layer order is a cache strategy: OS → CUDA → Python deps → code. A changed layer invalidates every layer above it, so put the most frequently changed thing (your code) last and copy requirements.txt before the source.",
      "pip torch wheels already bundle cudart, cuBLAS, cuDNN and NCCL as nvidia-* packages. On a CUDA runtime base you carry two copies of those libraries. A slim Python base with wheels is smaller; a CUDA base is still needed when the engine links the system CUDA (TensorRT-LLM, custom kernels compiled with nvcc).",
      "CDI (Container Device Interface) is the newer, runtime-neutral way to describe GPU injection (podman, containerd, Docker 25+): --device nvidia.com/gpu=all. Same idea: the host provides driver files and device nodes.",
      "Pin by digest (image@sha256:…), not by tag. Tags move; a silent base-image update can change the CUDA minor and break a driver that used to work (topic O1).",
      "--ipc=host is the simplest shm fix but shares the host IPC namespace; --shm-size keeps isolation. Also raise ulimits (memlock, stack) when using RDMA/NCCL over InfiniBand."
    ]
  };

  // ═════════════════════════════════════════════════════
  L.O3 = {
    min: 55,
    goals: [
      "Name what the GPU Operator installs and what each piece does",
      "Predict when GPU pods schedule, stay Pending, or fragment a cluster",
      "Choose between MIG and time-slicing, and use taints, selectors and a startupProbe",
      "Autoscale an LLM Deployment on queue depth with KEDA"
    ],
    frames: [
      {
        t: "What the GPU Operator puts on each node",
        say: "One Helm chart turns a plain node into a GPU node. It runs a DaemonSet per job. Step through them bottom-up.",
        steps: 6,
        v: (box, s, V) => {
          const comps = [
            ["driver container", "builds/loads nvidia.ko (O1)", C.red],
            ["container toolkit", "lets containerd inject GPUs (O2)", C.orange],
            ["device plugin", "advertises nvidia.com/gpu: 8", C.purple],
            ["GPU feature discovery", "labels: gpu.product=H100…", C.blue],
            ["DCGM exporter", "metrics on :9400 for Prometheus", C.green],
            ["MIG manager", "splits GPUs into slices on demand", C.teal]
          ];
          const sv = V.svg(box, 720, 330);
          V.rbox(sv, 10, 10, 700, 310, "", { c: C.gray });
          V.text(sv, 360, 26, "GPU node (kubelet + containerd)", { size: 12, weight: 600 });
          comps.forEach((c, i) => {
            const y = 230 - i * 38;
            V.rbox(sv, 30, y, 330, 32, c[0], { c: c[2], on: i === s, dim: i > s, fs: 12 });
            V.text(sv, 375, y + 16, c[1], { anchor: "start", size: 11, opacity: i > s ? 0.3 : 1 });
          });
          for (let g = 0; g < 8; g++) V.rbox(sv, 30 + g * 84, 274, 76, 34, "GPU " + g, { c: C.green, fs: 11, on: s === 2 });
          V.callout(box, [
            "Driver as a container: no hand-installed drivers on nodes; the operator matches the kernel version.",
            "Configures containerd's NVIDIA runtime, the Kubernetes version of 'docker run --gpus'.",
            "The device plugin tells the kubelet 'this node has 8 nvidia.com/gpu' and hands specific GPUs to pods.",
            "Feature discovery labels the node with GPU model, memory and MIG capability → use them in nodeSelector.",
            "DCGM exporter = per-GPU utilisation, memory, temperature, XID errors. Your dashboards and alerts read this.",
            "MIG manager reconfigures A100/H100 into isolated slices from a node label. Operator done."
          ][s], s === 5 ? "ok" : "key");
        }
      },
      {
        t: "How a pod gets a GPU",
        say: "Kubernetes treats GPUs as an integer resource. No fractions, no topology awareness unless you add it.",
        steps: 5,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Pod spec", s: "limits: nvidia.com/gpu: 2", c: C.blue },
            { l: "Scheduler", s: "filter: free GPUs ≥ 2, taints, labels", c: C.purple },
            { l: "Bind", s: "node gpu-node-3", c: C.purple },
            { l: "Device plugin", s: "Allocate → GPUs 4,5", c: C.orange },
            { l: "Container", s: "sees 2 GPUs as cuda:0, cuda:1", c: C.green }
          ], s);
          V.grid(box, 1, 8, (r, c) => ({ t: c, c: s >= 3 && (c === 4 || c === 5) ? C.green : c < 4 ? C.gray : "var(--panel2)", o: c < 4 ? 0.6 : 1 }),
            { cell: 34, caption: "gpu-node-3: GPUs 0–3 already used by another pod (gray), 4–5 go to ours" });
          V.callout(box, [
            "GPUs go under <b>limits</b> (requests default to the same). Whole GPUs only: nvidia.com/gpu: 0.5 is rejected.",
            "The scheduler only counts. It doesn't know NVLink pairs or NUMA — TP groups must fit in ONE pod on ONE node.",
            "Bound to a node with ≥ 2 free GPUs. If none exists the pod stays <b>Pending</b> ('Insufficient nvidia.com/gpu').",
            "The device plugin picks the physical GPUs and passes their device files to the runtime.",
            "Inside, numbering restarts at 0. nvidia-smi in the pod shows only its 2 GPUs."
          ][s], s === 2 ? "warn" : "key");
        }
      },
      {
        t: "Scheduling animation: free GPUs that nobody can use",
        say: "Six 2-GPU pods arrive, then a 70B TP=8 pod. The default scheduler spreads pods across nodes. Watch what that costs.",
        steps: 9,
        v: (box, s, V) => {
          const pods = Array.from({ length: 6 }, (_, i) => ({ size: 2, n: "p" + (i + 1) })).concat([{ size: 8, n: "70B" }]);
          const n = s === 0 ? 0 : Math.min(s, 7);
          const pol = s === 8 ? "pack" : "spread";
          const r = place(3, 8, pods.slice(0, s === 8 ? 7 : n), pol);
          V.grid(box, 3, 8, (row, c) => {
            const p = r.cells[row][c];
            return p < 0 ? null : { t: pods[p].n, c: p === 6 ? C.purple : POD_COLORS[p % POD_COLORS.length] };
          }, { rowLabels: ["node 1", "node 2", "node 3"], colLabels: [0, 1, 2, 3, 4, 5, 6, 7].map(x => "g" + x), cell: 40,
            caption: "policy: " + (pol === "pack" ? "bin-pack (MostAllocated)" : "spread (default LeastAllocated)") });
          const freeTot = r.free.reduce((a, b) => a + b, 0);
          V.tokens(box, r.pending.length ? [{ t: "Pending: 70B TP=8 (needs 8 on one node)", c: C.red, on: true }] : [{ t: s >= 7 ? "all pods scheduled" : "queue: " + (7 - n) + " pod(s) waiting to arrive", c: s >= 7 ? C.green : C.gray }]);
          V.callout(box, s < 7 ? "Pod " + (n || "—") + " placed. Free GPUs per node: " + r.free.join(" · ") + "."
            : s === 7 ? "<b>" + freeTot + " GPUs free</b>, but no node has 8. The 70B pod is Pending forever: that's <b>fragmentation</b>."
              : "Same pods, bin-packing scoring: nodes 1–2 fill first, node 3 stays whole → the TP=8 pod lands.", s === 7 ? "warn" : s === 8 ? "ok" : "key");
        }
      },
      {
        t: "Sharing one GPU: MIG vs time-slicing",
        say: "Small models waste a whole H100. Two ways to share it — only one of them isolates tenants.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.grid(box, 2, 7, (r, c) => ({ t: r === 0 ? "1g" : "10GB", c: POD_COLORS[c % POD_COLORS.length] }),
              { rowLabels: ["SMs", "memory"], cell: 60, caption: "H100 80 GB as 7 × MIG 1g.10gb — each slice has its own SMs, memory and L2 (pods request nvidia.com/mig-1g.10gb: 1)" });
            V.callout(box, "<b>MIG</b>: hardware partitions. A tenant that OOMs or hogs compute only hurts its own slice. 7 slices per H100/A100.", "ok");
          } else {
            V.gantt(box, ["SMs"], [0, 1, 2, 3, 4, 5].map(i => ({ lane: "SMs", x: i * 2, w: 1.9, l: "tenant " + "ABC"[i % 3], c: [C.blue, C.green, C.orange][i % 3] })), { T: 12, unit: "ms", tick: 2 });
            V.mem(box, [{ l: "A", v: 30, c: C.blue }, { l: "B", v: 30, c: C.green }, { l: "C grows", v: 28, c: C.orange }], 80, { title: "one shared 80 GB pool — no limits" });
            V.callout(box, "<b>Time-slicing</b>: the device plugin advertises 1 GPU as N; kernels just take turns. No memory isolation: C's growth OOMs A and B too.", "warn");
          }
        }
      },
      {
        t: "Right pods on the right nodes: taints, tolerations, selectors",
        say: "A taint repels pods. A toleration lets a pod ignore it. A nodeSelector pulls a pod toward a GPU model.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 250);
          V.rbox(sv, 20, 150, 300, 80, "cpu-node", { c: C.gray, sub: "no taint" });
          V.rbox(sv, 400, 150, 300, 80, "gpu-node (8× H100)", { c: C.green, sub: "taint nvidia.com/gpu:NoSchedule · label gpu.product=H100", on: s === 0 });
          if (s >= 1) {
            V.rbox(sv, 20, 20, 220, 50, "web pod", { c: C.blue, sub: "no toleration", on: s === 1 });
            V.arrow(sv, 200, 70, 470, 145, { c: C.red, dash: true, label: "✗ repelled" });
            V.arrow(sv, 130, 70, 150, 145, { c: C.blue });
          }
          if (s >= 2) {
            V.rbox(sv, 460, 20, 240, 50, "llm pod", { c: C.purple, sub: "toleration + nodeSelector H100", on: true });
            V.arrow(sv, 580, 70, 560, 145, { c: C.purple, label: "✓" });
          }
          V.callout(box, [
            "Taint the GPU nodes so ordinary pods can't fill their CPU and RAM.",
            "The web pod has no toleration → the scheduler sends it to the CPU node. GPUs stay free for GPU work.",
            "The LLM pod tolerates the taint and selects gpu.product=H100 (a GPU-feature-discovery label), so an 80 GB model never lands on an L4."
          ][s], s === 2 ? "ok" : "key");
        }
      },
      {
        t: "Probes for a 4-minute model load",
        say: "Loading 70B takes ~230 s (O4). A liveness probe that starts checking at 30 s kills the pod mid-load, forever.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.gantt(box, ["pod", "liveness"], [
              { lane: "pod", x: 0, w: 60, l: "loading…", c: C.orange },
              { lane: "pod", x: 62, w: 60, l: "restart, loading…", c: C.orange },
              { lane: "pod", x: 124, w: 60, l: "restart…", c: C.orange },
              { lane: "pod", x: 186, w: 60, l: "CrashLoop", c: C.red },
              { lane: "liveness", x: 30, w: 30, l: "✗✗✗ kill", c: C.red },
              { lane: "liveness", x: 92, w: 30, l: "✗✗✗ kill", c: C.red },
              { lane: "liveness", x: 154, w: 30, l: "✗✗✗ kill", c: C.red }
            ], { T: 250, unit: "s", marks: [{ x: 230, l: "would be ready", c: C.green }] });
            V.callout(box, "initialDelay 30 s, period 10 s, 3 failures → killed at ~60 s, every time. The model never finishes loading.", "warn");
          } else {
            V.gantt(box, ["pod", "startupProbe", "readiness", "liveness"], [
              { lane: "pod", x: 0, w: 230, l: "load weights · capture graphs · warm-up", c: C.orange },
              { lane: "pod", x: 230, w: 70, l: "serving", c: C.green },
              { lane: "startupProbe", x: 0, w: 230, l: "allowed 60 × 10 s = 600 s", c: C.yellow },
              { lane: "readiness", x: 230, w: 70, l: "in Service", c: C.green },
              { lane: "liveness", x: 230, w: 70, l: "now active", c: C.blue }
            ], { T: 300, unit: "s", marks: [{ x: 230, l: "ready", c: C.green }] });
            V.callout(box, "startupProbe (failureThreshold 60 × periodSeconds 10) holds liveness off until the first success. Readiness gates traffic until warm-up is done.", "ok");
          }
        }
      },
      {
        t: "Autoscale on queue depth, not CPU",
        say: "An LLM engine is GPU-bound: CPU sits at ~15% under any load. Scale on waiting requests instead (KEDA + Prometheus).",
        steps: 2,
        v: (box, s, V) => {
          const q = s === 0 ? [0, 5, 15, 30, 45, 60, 75, 90, 105, 120, 135] : [0, 5, 15, 30, 40, 45, 30, 15, 5, 2, 0];
          const rep = s === 0 ? [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] : [1, 1, 1, 1, 1, 4, 4, 4, 4, 4, 4];
          const sv = V.svg(box, 720, 250);
          const X = i => 60 + i * 60, Yq = v => 210 - v / 140 * 180, Yr = v => 210 - v / 5 * 180;
          const ax = V.s(sv, "path", { d: "M60,25 V210 H660" });
          ax.style.cssText = "stroke:currentColor;stroke-opacity:.4;fill:none";
          q.forEach((_, i) => V.text(sv, X(i), 225, i + "m", { size: 10, opacity: 0.7 }));
          const cpu = V.s(sv, "line", { x1: 60, x2: 660, y1: Yq(140 * 0.15), y2: Yq(140 * 0.15), "stroke-dasharray": "5 4" });
          cpu.style.cssText = "stroke:" + C.gray + ";stroke-width:2";
          V.text(sv, 662, Yq(21) - 10, "CPU 15%", { anchor: "end", size: 11, color: C.gray });
          const pl = V.s(sv, "polyline", { points: q.map((v, i) => X(i) + "," + Yq(v)).join(" ") });
          pl.style.cssText = "fill:none;stroke:" + C.red + ";stroke-width:3";
          const st = V.s(sv, "polyline", { points: rep.map((v, i) => (i ? X(i) + "," + Yr(rep[i - 1]) + " " : "") + X(i) + "," + Yr(v)).join(" ") });
          st.style.cssText = "fill:none;stroke:" + C.green + ";stroke-width:3";
          V.text(sv, 70, 40, "■ waiting requests", { anchor: "start", size: 11, color: C.red });
          V.text(sv, 220, 40, "■ ready replicas (0–5 scale)", { anchor: "start", size: 11, color: C.green });
          if (s === 1) { V.arrow(sv, X(1), 120, X(1), 195, { c: C.purple, label: "KEDA fires" }); V.text(sv, X(3), 110, "← cold start ~4 min (O4) →", { size: 11, color: C.purple }); }
          V.callout(box, s === 0 ? "HPA on CPU at 70% target: CPU never moves, so replicas stay at 1 while the queue grows without limit."
            : "KEDA on <code>vllm:num_requests_waiting</code>, threshold 5 per replica: scales at minute 1, capacity arrives at minute 5. Cold start is the next bottleneck (O4).", s === 0 ? "warn" : "ok");
        }
      },
      {
        t: "Lab: will my pods schedule?",
        say: "Small pods arrive first, then big TP pods. Change the cluster shape and the placement policy. Watch for Pending and fragmentation.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "nodes", l: "Nodes", min: 1, max: 8, step: 1, v: 3 },
            { id: "gpn", l: "GPUs per node", v: 8, opts: [[1, "1"], [2, "2"], [4, "4"], [8, "8"]] },
            { id: "ns", l: "Small pods", min: 0, max: 24, step: 1, v: 6 },
            { id: "ss", l: "GPUs per small pod", v: 2, opts: [[1, "1"], [2, "2"], [4, "4"]] },
            { id: "nb", l: "Big pods (arrive last)", min: 0, max: 6, step: 1, v: 1 },
            { id: "bs", l: "GPUs per big pod (TP)", v: 8, opts: [[2, "2"], [4, "4"], [8, "8"]] },
            { id: "pol", l: "Scheduler scoring", v: "spread", opts: [["spread", "spread (LeastAllocated)"], ["pack", "bin-pack (MostAllocated)"]] }
          ], (x, out) => {
            const gpn = Number(x.gpn), ss = Number(x.ss), bs = Number(x.bs);
            const pods = [];
            for (let i = 0; i < x.ns; i++) pods.push({ size: ss, big: false });
            for (let i = 0; i < x.nb; i++) pods.push({ size: bs, big: true });
            const r = place(x.nodes, gpn, pods, x.pol);
            const total = x.nodes * gpn, freeTot = r.free.reduce((a, b) => a + b, 0), maxFree = Math.max(0, ...r.free);
            V.grid(out, x.nodes, gpn, (row, c) => {
              const p = r.cells[row][c];
              if (p < 0) return null;
              return pods[p].big ? { t: "B" + (p - x.ns + 1), c: C.purple, o: 0.6 + 0.4 * ((p % 2)) } : { t: "s" + (p + 1), c: POD_COLORS[p % POD_COLORS.length] };
            }, { rowLabels: Array.from({ length: x.nodes }, (_, i) => "node " + (i + 1)), cell: 30, caption: "empty cell = free GPU" });
            const pend = r.pending.map(i => pods[i]);
            const pendBig = pend.filter(p => p.big).length, pendSmall = pend.length - pendBig;
            V.kv(out, [
              ["Scheduled / pending", (pods.length - pend.length) + " / <b>" + pend.length + "</b>" + (pend.length ? " (" + pendSmall + " small, " + pendBig + " big)" : "")],
              ["GPU utilisation", V.f(100 * (total - freeTot) / total, 0) + "% of " + total + " GPUs"],
              ["Free GPUs / largest free block on one node", freeTot + " / " + maxFree]
            ]);
            if (pendBig && bs > gpn) V.callout(out, "A big pod needs " + bs + " GPUs but nodes have " + gpn + ". A TP group must live on one node → it can <b>never</b> schedule.", "warn");
            else if (pend.length && freeTot >= Math.min(...pend.map(p => p.size))) V.callout(out, "<b>Fragmentation:</b> " + freeTot + " GPUs are free, yet a pending pod can't fit on any single node. Try bin-pack.", "warn");
            else if (pend.length) V.callout(out, "Pending: the cluster is simply full. Add nodes (cluster autoscaler) or shrink pods.", "warn");
            else V.callout(out, "Everything fits. Free GPUs: " + freeTot + ".", "ok");
          });
        }
      }
    ],
    quiz: [
      { q: "With MIG 1g.10gb, how many isolated GPU instances can a node with 4 × H100 80 GB offer?", num: 28, tol: 0.001, unit: "instances",
        why: "7 × 1g.10gb slices per H100 × 4 GPUs = 28." },
      { q: "Why does an LLM pod need a startupProbe?", opts: ["To speed up model loading", "So liveness checks don't kill the pod during a multi-minute model load", "To pick the right GPU type", "To enable autoscaling"], a: 1,
        why: "The startupProbe suspends liveness until the first success. Readiness then gates traffic until warm-up is done." },
      { q: "Two tenants share an H100 via time-slicing. Tenant A's batch grows and OOMs. What happens to tenant B?", opts: ["Nothing — slices are isolated", "B can also hit OOM, because memory is one shared pool", "B gets A's slice", "Kubernetes moves B to MIG"], a: 1,
        why: "Time-slicing only interleaves execution. MIG is the option with hardware memory isolation." },
      { q: "An HPA on CPU% never scales your vLLM Deployment under load. Best signal to scale on?", opts: ["Memory %", "GPU temperature", "Waiting requests (queue depth) via KEDA / custom metrics", "Pod restarts"], a: 2,
        why: "The engine is GPU-bound and CPU stays low. Queue depth (or KV usage) reflects actual demand." }
    ],
    build: {
      task: "Deploy an LLM engine on a GPU node pool with probes, shm, a Service, and KEDA scaling on queue depth.",
      steps: [
        "Install the GPU Operator (helm install gpu-operator nvidia/gpu-operator) and KEDA; check nodes show nvidia.com/gpu allocatable.",
        "Deployment: nvidia.com/gpu limit, toleration + nodeSelector, /dev/shm emptyDir (Memory), weights from node NVMe.",
        "Add startupProbe (long), readinessProbe and livenessProbe on /health.",
        "Service on port 80 → 8000, and a KEDA ScaledObject reading vllm:num_requests_waiting from Prometheus.",
        "Send a burst of requests; record when KEDA scales and when the new pod turns Ready."
      ],
      code: `apiVersion: apps/v1
kind: Deployment
metadata: {name: llm, labels: {app: llm}}
spec:
  replicas: 1
  selector: {matchLabels: {app: llm}}
  template:
    metadata: {labels: {app: llm}}
    spec:
      nodeSelector: {nvidia.com/gpu.product: NVIDIA-H100-80GB-HBM3}
      tolerations: [{key: nvidia.com/gpu, operator: Exists, effect: NoSchedule}]
      containers:
      - name: vllm
        image: vllm/vllm-openai:v0.6.3
        args: ["--model", "/models/llama-3-8b", "--tensor-parallel-size", "2"]
        ports: [{name: http, containerPort: 8000}]
        resources: {limits: {nvidia.com/gpu: 2}}
        volumeMounts: [{name: shm, mountPath: /dev/shm}, {name: models, mountPath: /models, readOnly: true}]
        startupProbe:   {httpGet: {path: /health, port: http}, periodSeconds: 10, failureThreshold: 60}
        readinessProbe: {httpGet: {path: /health, port: http}, periodSeconds: 5}
        livenessProbe:  {httpGet: {path: /health, port: http}, periodSeconds: 15, failureThreshold: 3}
      volumes:
      - {name: shm, emptyDir: {medium: Memory, sizeLimit: 16Gi}}
      - {name: models, hostPath: {path: /mnt/nvme/models, type: Directory}}
---
apiVersion: v1
kind: Service
metadata: {name: llm}
spec:
  selector: {app: llm}
  ports: [{port: 80, targetPort: http}]
---
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata: {name: llm}
spec:
  scaleTargetRef: {name: llm}
  minReplicaCount: 1          # keep one warm: cold start is minutes (O4)
  maxReplicaCount: 8
  cooldownPeriod: 300
  triggers:
  - type: prometheus
    metadata:
      serverAddress: http://prometheus.monitoring:9090
      query: sum(vllm:num_requests_waiting{namespace="default"})
      threshold: "5"`,
      check: "kubectl get pods shows the pod Running → Ready only after the model loads (no restarts); kubectl describe node shows nvidia.com/gpu allocated 2; under a burst, kubectl get hpa (created by KEDA) shows replicas rising as waiting requests exceed 5 per pod."
    },
    misc: [
      "The default scheduler only counts GPUs. For TP > 1 you want the GPUs in one pod on one NVLink island; for multi-node TP/PP use LeaderWorkerSet or Ray so a whole group is scheduled together (gang scheduling), otherwise half a group can hold GPUs while the other half is Pending (deadlock).",
      "Fragmentation fixes: bin-pack scoring (NodeResourcesFit with MostAllocated), separate node pools for big and small pods, descheduler, or schedulers built for GPUs (Kueue, Volcano, Run:ai). Topology-aware placement within a node needs the NVIDIA DRA driver or topology hints.",
      "MIG profiles on H100 80 GB: 1g.10gb ×7, 2g.20gb ×3, 3g.40gb ×2, 4g.40gb ×1, 7g.80gb ×1 (mixable within limits). MPS shares SMs between processes with optional limits but weaker fault isolation than MIG; time-slicing gives none.",
      "Scaling signals in order of usefulness: waiting requests, KV-cache usage (vllm:gpu_cache_usage_perc), TTFT p95. Pair it with minReplicaCount > 0 because scale-from-zero means paying the full cold start (O4) on the first request. llm-d / Gateway API Inference Extension add KV-aware routing on top.",
      "/dev/shm in Kubernetes: an emptyDir with medium: Memory mounted at /dev/shm. Its size counts against the pod's memory limit, so budget it."
    ]
  };

  // ═════════════════════════════════════════════════════
  const STAGE_C = { pull: C.purple, wt: C.red, load: C.orange, cap: C.blue };
  const chain = (lane, parts) => {
    let x = 0;
    return parts.map(p => { const it = { lane, x, w: p[1], l: p[0], c: p[2] }; x += p[1]; return it; });
  };

  L.O4 = {
    min: 45,
    goals: [
      "Break time-to-ready into stages and compute each from size ÷ bandwidth",
      "Pick the fix for the dominant stage (pre-pull, NVMe cache, mmap/parallel loads, fewer graphs)",
      "Explain why fast autoscaling still misses short bursts",
      "Measure your own engine's cold-start breakdown"
    ],
    frames: [
      {
        t: "Time-to-ready, stage by stage",
        say: "A new 70B (TP=4) pod is scheduled in 10 s. Then four stages run one after another. Press ▶ to add them.",
        steps: 5,
        v: (box, s, V) => {
          const st = [["image pull", 40, STAGE_C.pull], ["weights from S3", 140, STAGE_C.wt], ["load to GPUs", 20, STAGE_C.load], ["graph capture", 30, STAGE_C.cap]];
          const lanes = ["image", "weights", "GPU load", "graphs"];
          let x = 0;
          const items = [];
          st.forEach((p, i) => { if (i < s) items.push({ lane: lanes[i], x, w: p[1], l: p[0] + " " + p[1] + " s", c: p[2] }); x += p[1]; });
          V.gantt(box, lanes, items, { T: 240, unit: "s", tick: 40, marks: s === 4 ? [{ x: 230, l: "ready 230 s", c: C.green }] : [] });
          V.callout(box, [
            "Pod scheduled. GPUs are reserved and idle from now until ready.",
            "Pull a ~10 GB engine image at ~250 MB/s → 40 s.",
            "Download 140 GB of BF16 weights from S3 at ~1 GB/s → 140 s. The giant.",
            "Deserialize and copy 35 GB to each of 4 GPUs over PCIe → 20 s.",
            "Capture CUDA graphs for many batch sizes + warm-up → 30 s. <b>Total 230 s ≈ 4 minutes.</b>"
          ][s], s === 4 ? "warn" : "key");
        }
      },
      {
        t: "Where the bytes travel",
        say: "Every stage is bytes moving through a pipe. The slowest pipe on the path sets the time.",
        steps: 3,
        v: (box, s, V) => {
          const sv = V.svg(box, 720, 230);
          const nodes = [
            [10, 30, "registry", "image", C.purple], [10, 140, "S3 / GCS", "weights", C.red],
            [270, 85, "node disk / RAM", "NVMe ~6 GB/s", C.orange], [530, 85, "GPU HBM ×4", "35 GB each", C.green]
          ];
          nodes.forEach(n => V.rbox(sv, n[0], n[1], 170, 60, n[2], { c: n[4], sub: n[3] }));
          V.arrow(sv, 182, 60, 268, 105, { c: C.purple, label: "~0.25 GB/s", w: s === 0 ? 4 : 2 });
          V.arrow(sv, 182, 170, 268, 125, { c: C.red, label: "~1 GB/s", w: s === 1 ? 5 : 2 });
          V.arrow(sv, 442, 115, 528, 115, { c: C.green, label: "PCIe ~7 GB/s eff.", w: s === 2 ? 4 : 2 });
          V.callout(box, [
            "Image: 10 GB ÷ 0.25 GB/s = 40 s. Network to the registry, then layer extraction.",
            "Weights: 140 GB ÷ 1 GB/s = <b>140 s</b>. Object storage per-stream bandwidth is the bottleneck — 61% of the total.",
            "Load: 140 GB ÷ ~7 GB/s effective (CPU deserialize + copies) = 20 s. Raw PCIe Gen5 is faster; naive loaders don't reach it."
          ][s], s === 1 ? "warn" : "key");
        }
      },
      {
        t: "Worked example: the 230 s budget",
        say: "Write each stage as size ÷ bandwidth. Then rank them. Fix the biggest first.",
        steps: 2,
        v: (box, s, V) => {
          const rows = [["weights from S3", 140, STAGE_C.wt, "140 GB ÷ 1 GB/s"], ["image pull", 40, STAGE_C.pull, "10 GB ÷ 0.25 GB/s"],
            ["graph capture", 30, STAGE_C.cap, "many batch sizes"], ["load to GPUs", 20, STAGE_C.load, "140 GB ÷ 7 GB/s"]];
          V.bars(box, rows.map(r => ({ l: r[0], v: r[1], c: r[2], note: s >= 1 ? V.f(100 * r[1] / 230, 0) + "% · " + r[3] : r[3] })), { unit: "s", max: 140 });
          V.kv(box, [["time-to-ready", "40 + 140 + 20 + 30 = <b>230 s</b>"], ["same weights from local NVMe", s >= 1 ? "140 ÷ 6 ≈ <b>23 s</b> (saves ~117 s)" : "?"]]);
          if (s >= 1) V.callout(box, "Weights are 61% of the budget. A node-local NVMe cache is the single biggest win — not tuning the autoscaler.", "ok");
        }
      },
      {
        t: "The fixes, one per stage",
        say: "Apply one fix at a time and watch the bar shrink. Each attacks a different stage.",
        steps: 5,
        v: (box, s, V) => {
          const base = [["pull", 40], ["weights", 140], ["load", 20], ["graphs", 30]];
          const fixed = [["pull", 2], ["weights", 23], ["load", 7], ["graphs", 10]];
          const cur = base.map((b, i) => (i < s ? fixed[i] : b));
          const cols = [STAGE_C.pull, STAGE_C.wt, STAGE_C.load, STAGE_C.cap];
          const tot = cur.reduce((a, b) => a + b[1], 0);
          V.gantt(box, ["before", "now"], chain("before", base.map((b, i) => [b[0], b[1], cols[i]])).concat(chain("now", cur.map((b, i) => [b[0], b[1], cols[i]]))),
            { T: 240, unit: "s", tick: 40, marks: [{ x: tot, l: V.f(tot, 0) + " s", c: C.green }] });
          V.steps(box, [
            "Pre-pull the image on every GPU node (DaemonSet) → 40 s → ~2 s",
            "Node-local NVMe weight cache (or streaming loader) → 140 s → 23 s",
            "safetensors mmap + parallel shard loading → 20 s → 7 s",
            "Fewer CUDA graph sizes + cached compile artifacts → 30 s → 10 s"
          ], s);
          if (s === 4) V.callout(box, "230 s → <b>42 s</b>: 5.5× faster. Same hardware, no autoscaler change.", "ok");
        }
      },
      {
        t: "safetensors mmap and parallel shards",
        say: "Old .bin checkpoints are Python pickles: read, unpickle, copy. safetensors is a flat file you can mmap and stream shard by shard.",
        steps: 2,
        v: (box, s, V) => {
          if (s === 0) {
            V.gantt(box, ["CPU", "PCIe"], [
              { lane: "CPU", x: 0, w: 5, l: "read+unpickle 1", c: C.red }, { lane: "PCIe", x: 5, w: 2, l: "copy", c: C.orange },
              { lane: "CPU", x: 7, w: 5, l: "read+unpickle 2", c: C.red }, { lane: "PCIe", x: 12, w: 2, l: "copy", c: C.orange },
              { lane: "CPU", x: 14, w: 5, l: "read+unpickle 3", c: C.red }, { lane: "PCIe", x: 19, w: 2, l: "copy", c: C.orange },
              { lane: "CPU", x: 21, w: 5, l: "read+unpickle 4", c: C.red }, { lane: "PCIe", x: 26, w: 2, l: "copy", c: C.orange }
            ], { T: 28, unit: "s", tick: 4 });
            V.callout(box, "pickle .bin: one shard at a time, full CPU deserialize, extra copies. 4 shards → 28 s (illustrative).", "warn");
          } else {
            V.gantt(box, ["GPU 0", "GPU 1", "GPU 2", "GPU 3"], [0, 1, 2, 3].map(g => ({ lane: g, x: 0, w: 7, l: "mmap → copy shard " + (g + 1), c: C.green })), { T: 28, unit: "s", tick: 4 });
            V.callout(box, "safetensors: JSON header + raw tensors at known offsets. mmap = no unpickle, page cache does the I/O; each TP rank loads its own pre-sharded file in parallel → 7 s.", "ok");
          }
        }
      },
      {
        t: "Why fast autoscaling still misses the burst",
        say: "KEDA fires 10 s after a 5-minute burst starts. The new replica is ready 230 s later. Most of the burst is already over.",
        steps: 2,
        v: (box, s, V) => {
          const ttr = s === 0 ? 230 : 42;
          V.gantt(box, ["burst", "replica 2"], [
            { lane: "burst", x: 0, w: 300, l: "5-minute traffic burst", c: C.red, o: 0.5 },
            { lane: "replica 2", x: 10, w: ttr, l: "cold start " + ttr + " s", c: C.gray },
            { lane: "replica 2", x: 10 + ttr, w: 300 - 10 - ttr, l: "serving", c: C.green }
          ], { T: 300, unit: "s", tick: 60, marks: [{ x: 10, l: "scale", c: C.purple }] });
          const cov = 100 * (300 - 10 - ttr) / 300;
          V.bars(box, [{ l: "burst covered by new replica", v: cov, c: cov < 50 ? C.red : C.green }], { unit: "%", max: 100, digits: 0 });
          V.callout(box, s === 0 ? "Only the last 60 s get extra capacity: 80% of the burst is served by the old replica alone. Keep warm headroom (minReplicas) for bursts like this."
            : "After the fixes: ready at 52 s, ~83% of the burst covered. Faster cold start makes autoscaling actually useful.", s === 0 ? "warn" : "ok");
        }
      },
      {
        t: "Lab: time-to-ready before and after",
        say: "Set the model size, storage bandwidth, image size and capture time. 'After' applies all four fixes from this lesson.",
        v: (box, s, V) => {
          V.lab(box, [
            { id: "m", l: "Model weights", min: 1, max: 800, step: 1, v: 140, unit: "GB" },
            { id: "bw", l: "Remote storage bandwidth", min: 0.1, max: 10, step: 0.1, v: 1, unit: "GB/s" },
            { id: "img", l: "Engine image", min: 1, max: 30, step: 1, v: 10, unit: "GB" },
            { id: "cap", l: "Graph capture + warm-up", min: 0, max: 120, step: 5, v: 30, unit: "s" },
            { id: "burst", l: "Burst length", min: 1, max: 30, step: 1, v: 5, unit: "min" }
          ], (x, out) => {
            const b = [["pull", x.img / 0.25], ["weights", x.m / x.bw], ["load", x.m / 7], ["graphs", x.cap]];
            const a = [["pull", 2], ["weights", x.m / Math.max(x.bw, 6)], ["load", x.m / 20], ["graphs", x.cap / 3]];
            const cols = [STAGE_C.pull, STAGE_C.wt, STAGE_C.load, STAGE_C.cap];
            const tb = b.reduce((s2, p) => s2 + p[1], 0), ta = a.reduce((s2, p) => s2 + p[1], 0);
            V.gantt(out, ["before", "after"], chain("before", b.map((p, i) => [p[0], p[1], cols[i]])).concat(chain("after", a.map((p, i) => [p[0], p[1], cols[i]]))),
              { T: tb, unit: "s", marks: [{ x: ta, l: "after " + V.f(ta, 0) + " s", c: C.green }] });
            const big = b.reduce((m, p) => (p[1] > m[1] ? p : m), b[0]);
            const B = x.burst * 60;
            const cov = t => Math.max(0, 100 * (B - 10 - t) / B);
            V.bars(out, [{ l: "burst covered (before)", v: cov(tb), c: C.red }, { l: "burst covered (after)", v: cov(ta), c: C.green }], { unit: "%", max: 100, digits: 0 });
            V.kv(out, [
              ["Time-to-ready before", "<b>" + V.f(tb, 0) + " s</b> (" + V.f(tb / 60, 1) + " min)"],
              ["Time-to-ready after", "<b>" + V.f(ta, 0) + " s</b> → " + V.f(tb / ta, 1) + "× faster"],
              ["Dominant stage before", big[0] + " (" + V.f(100 * big[1] / tb, 0) + "%)"]
            ]);
          });
        }
      },
      {
        t: "What engineers watch: models as release artifacts",
        say: "Cold start is fixed by treating the model like a binary: versioned, checksummed, pre-staged, measured.",
        steps: 4,
        v: (box, s, V) => {
          V.flow(box, [
            { l: "Model registry", s: "immutable ID + sha256", c: C.purple },
            { l: "Pre-stage", s: "copy to node NVMe before scale-up", c: C.orange },
            { l: "Same artifact", s: "in eval and in prod", c: C.blue },
            { l: "Time-to-ready SLO", s: "dashboard per stage", c: C.green }
          ], s);
          V.callout(box, [
            "A floating 'latest' model path means eval and prod can silently differ. Pin an ID and verify checksums on load.",
            "Warm the node cache when a new version is released, not when traffic spikes.",
            "Quality gates (Q4) only mean something if prod loads exactly the bytes you evaluated.",
            "Track time-to-ready per stage like latency. Alert when it regresses — and never scale latency-critical services to zero."
          ][s], s === 3 ? "warn" : "key");
        }
      }
    ],
    quiz: [
      { q: "Image pull 40 s, weights from S3 140 s, load to GPUs 20 s, CUDA graph capture 30 s. Time-to-ready?", num: 230, tol: 0.02, unit: "s",
        why: "Stages run sequentially: 40 + 140 + 20 + 30 = 230 s ≈ 4 minutes." },
      { q: "How long does it take to read 140 GB of weights from local NVMe at 6 GB/s?", num: 23.3, tol: 0.05, unit: "s",
        why: "140 ÷ 6 ≈ 23.3 s, versus 140 s from S3 at 1 GB/s." },
      { q: "Given that breakdown, the single biggest win is…", opts: ["A smaller image", "Node-local NVMe weight cache / streaming loader", "Skip CUDA graphs", "Make the autoscaler react in 1 s"], a: 1,
        why: "Weights are 61% of time-to-ready. Skipping graphs saves 30 s but slows every decode step forever." },
      { q: "Why is scale-to-zero a bad fit for a latency-critical 70B service?", opts: ["Kubernetes can't scale to zero", "The first request pays the full multi-minute cold start", "GPUs wear out when restarted", "KEDA doesn't support it"], a: 1,
        why: "Time-to-ready is minutes, so keep a warm minimum and headroom for typical bursts." }
    ],
    build: {
      task: "Write coldstart.sh: measure your engine's time-to-ready breakdown, then cut it 2× with one change.",
      steps: [
        "Remove the cached image and weights; time docker pull and the weight download separately.",
        "Drop the page cache, start the engine with the weights mounted, poll /health until 200.",
        "Print the stage table and grep the engine log for load and graph-capture times.",
        "Re-run with KEEP=1 (image pre-pulled, weights already on NVMe) and compare.",
        "Bonus: try fewer graph sizes (e.g. vLLM --max-num-seqs lower or --enforce-eager for a test) and note the decode-speed cost."
      ],
      code: `#!/usr/bin/env bash
# coldstart.sh — time-to-ready breakdown on one GPU node.  KEEP=1 reuses image + weights.
set -euo pipefail
IMG=\${IMG:-vllm/vllm-openai:v0.6.3}
SRC=\${SRC:-s3://my-bucket/llama-3-8b}
DIR=\${DIR:-/mnt/nvme/models/llama-3-8b}
ts() { date +%s.%N; }
if [ "\${KEEP:-0}" != 1 ]; then docker rmi -f "$IMG" >/dev/null 2>&1 || true; rm -rf "$DIR"; fi
t0=$(ts); docker pull -q "$IMG" >/dev/null;                      t1=$(ts)
[ -d "$DIR" ] || aws s3 sync --only-show-errors "$SRC" "$DIR";   t2=$(ts)
sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null      # honest cold read from disk
cid=$(docker run -d --gpus all --ipc=host -p 8000:8000 -v "$DIR":/model:ro "$IMG" --model /model)
until curl -fs localhost:8000/health >/dev/null; do sleep 1; done; t3=$(ts)
docker logs "$cid" 2>&1 | grep -iE "loading|weights|graph|captur" | tail -n 5 || true
python3 - "$t0" "$t1" "$t2" "$t3" <<'EOF'
import sys
t = [float(v) for v in sys.argv[1:]]
names = ["image pull", "weight download", "start -> /health (load+graphs)"]
for n, a, b in zip(names, t, t[1:]):
    print(f"{n:32s}{b - a:8.1f} s")
print(f"{'TIME-TO-READY':32s}{t[-1] - t[0]:8.1f} s")
EOF
docker rm -f "$cid" >/dev/null`,
      check: "The first run prints a non-trivial pull and download time; KEEP=1 ./coldstart.sh shows both near 0 and a total at least 2× lower. The engine log lines show how the remaining time splits between weight loading and graph capture."
    },
    misc: [
      "The formula: time-to-ready ≈ image ÷ BW_registry + weights ÷ BW_storage + weights ÷ BW_host→GPU + compile + warm-up. Stages can overlap (streaming loaders read from S3 straight into GPU memory while downloading), so the best loaders approach max(stage) instead of sum(stage).",
      "Weight sources ranked by speed: GPU peer-to-peer from a running replica, node-local NVMe (≈ 6–7 GB/s per drive, RAID more), shared parallel FS (Lustre/Weka), object storage (≈ 0.1–2 GB/s per stream unless you parallelize ranged GETs). Run:ai Model Streamer, fastsafetensors and GPUDirect Storage cut the CPU out of the path.",
      "Pre-shard TP checkpoints: if each rank reads the whole 140 GB and keeps a quarter, you move 4× the bytes. Save per-rank shards once (vLLM/TRT-LLM can export them) so each GPU reads only its 35 GB.",
      "CUDA graph capture time grows with the number of captured batch sizes (F11). Capture fewer sizes, or cache torch.compile / TensorRT engine artifacts on the node, keyed by model + engine version + GPU arch (O1) so a mismatched cache is never reused.",
      "Interview answer for 'autoscaler fires in 10 s, spike lasts 4 minutes': break down time-to-ready, attack the dominant stage, then accept that scale-up is minutes — keep warm headroom, scale on a leading signal, and shed load gracefully meanwhile (D7, S4)."
    ]
  };
})();
