// Revision Hub content — the single source of truth. Edit freely.
// Topic fields:
//   code, pillar, title, week (plan week it is first taught)
//   hook     one line to remember
//   model    the mental model in plain words (readable after months away)
//   diagram  optional ASCII picture
//   formula  what you should be able to re-derive
//   example  worked numbers
//   pitfall  the classic mistake
//   q / a    active-recall question and answer
//   prove    artifact that shows mastery
//   prereq   codes to revise first if this feels rusty

window.PLAN = {
  title: "Inference Engineer Plan 2027",
  start: "2026-12-14",
  weeks: 26,
  hoursPerWeek: "18 (W1–8), then 15"
};

window.PILLARS = [
  { id: "F", name: "LLM Inference Core", color: "#4f9cf9", why: "What the model computes for every token" },
  { id: "H", name: "Hardware & Perf First Principles", color: "#f2994a", why: "Why things are fast or slow" },
  { id: "M", name: "Memory & KV Cache", color: "#27ae60", why: "The resource that limits concurrency" },
  { id: "S", name: "Scheduling & Serving Engines", color: "#bb6bd9", why: "How many requests share one GPU" },
  { id: "Q", name: "Numerics & Quantization", color: "#eb5757", why: "Fewer bits, same answers" },
  { id: "K", name: "Kernels & Compilers", color: "#e2b93b", why: "Making the GPU actually do the work" },
  { id: "D", name: "Distributed & Disaggregated", color: "#2dd4bf", why: "Many GPUs, many nodes, one service" },
  { id: "P", name: "Production & Economics", color: "#e879a6", why: "SLOs, cost, reliability" },
  { id: "E", name: "Edge Inference", color: "#a3e635", why: "Small memory, small power budgets" },
  { id: "A", name: "Adjacent Workloads", color: "#94a3b8", why: "Agents, RAG, multimodal — traffic shapes" },
  { id: "X", name: "C++ & Python Craft", color: "#d4a373", why: "Your existing edge, kept sharp — plus the Python every engine is wrapped in" },
  { id: "O", name: "Ops & Platform", color: "#7dd3fc", why: "Drivers, containers, clusters — where inference actually runs" }
];

window.TOPICS = [
  // ───────────────────────── F — LLM Inference Core ─────────────────────────
  {
    code: "F1", pillar: "F", title: "The inference pipeline", week: 1,
    hook: "Tokens in, logits out, one token per step.",
    model: "Text is split into token IDs. Each ID looks up an embedding vector. The vectors pass through N identical transformer blocks (attention + FFN). The final hidden state goes through the LM head, which produces one score (logit) per vocabulary entry. A sampler picks one token, it is appended, and the loop repeats. Prefill runs the whole prompt at once; decode repeats the loop one token at a time.",
    diagram:
`text → tokenizer → ids → embedding
                           │
                   ┌── block × N ──┐
                   │ attn + FFN    │
                   └───────┬───────┘
                 final norm → LM head → logits → sampler → next id
                                                              │
                         append & repeat (decode loop)  ←─────┘`,
    formula: "hidden [T, d_model] → logits [T, vocab]; only the last position's logits are sampled",
    example: "Llama-3-8B: d_model 4096, 32 layers, vocab 128,256 → each step produces 128,256 logits per sequence.",
    pitfall: "Thinking the model outputs words or sentences. It outputs one probability distribution per step.",
    q: "What exactly does the model produce at each step, and how does it become text?",
    a: "A logits vector (one score per vocab token) for the last position. The sampler turns it into probabilities and picks a token ID; the detokenizer turns IDs into text incrementally.",
    prove: "Draw the pipeline from memory in 2 minutes.",
    prereq: []
  },
  {
    code: "F2", pillar: "F", title: "Tokenization", week: 1,
    hook: "The model sees IDs, never text.",
    model: "BPE-style tokenizers merge frequent byte pairs into tokens. Vocabularies are 32K–256K. A bigger vocab means fewer tokens per text (fewer decode steps) but a larger embedding table and LM head. Token count — not characters — drives cost and latency.",
    diagram: "\"Hello world!\" → [\"Hello\", \" world\", \"!\"] → [9906, 1917, 0]",
    formula: "≈ 0.75 English words per token ≈ 4 characters per token",
    example: "A 1,000-word document ≈ 1,300 tokens.",
    pitfall: "When streaming, a single token can be half of a multi-byte UTF-8 character. Detokenize incrementally with a buffer.",
    q: "Why does a larger vocabulary speed up inference, and what does it cost?",
    a: "Fewer tokens per text → fewer decode steps. Cost: larger embedding and LM-head matrices (vocab × d_model), and more work in sampling.",
    prove: "Toy BPE encoder/decoder with round-trip tests.",
    prereq: ["F1"]
  },
  {
    code: "F3", pillar: "F", title: "Attention", week: 1,
    hook: "Q asks, K answers 'how relevant?', V is the content.",
    model: "Each token makes a query, key, and value vector. The new token's query is dot-producted with every earlier key, scaled, softmaxed into weights, and used to take a weighted sum of values. A causal mask stops tokens from seeing the future. In decode only the new token's Q is computed, but it must read all past K and V — that is why we keep a KV cache.",
    diagram:
`q_t ─dot─▶ k_1 … k_t ─▶ /√d ─▶ softmax ─▶ w_1 … w_t
                                            │
                     output = Σ w_i · v_i ◀─┘`,
    formula: "Attention(Q,K,V) = softmax(QKᵀ/√d_k + mask) · V\nPrefill cost O(T²·d); each decode step O(T·d)",
    example: "At token 4,000, one decode step reads 4,000 keys and 4,000 values per head per layer.",
    pitfall: "Forgetting the √d_k scale: logits grow with d and softmax saturates.",
    q: "Why do we cache K and V but never Q?",
    a: "Past K and V are reused by every future query. A past token's Q is only used once, when that token was processed.",
    prove: "NumPy attention with causal mask matching a reference.",
    prereq: ["F1"]
  },
  {
    code: "F4", pillar: "F", title: "MHA / MQA / GQA / MLA", week: 2,
    hook: "Fewer KV heads → smaller KV cache.",
    model: "MHA: every query head has its own K/V head. MQA: all query heads share one K/V head. GQA: groups of query heads share a K/V head (the modern default). MLA (DeepSeek): compress K/V into a small latent vector and cache that. All trade a little quality for much less KV memory and bandwidth.",
    diagram:
`MHA  Q: ■■■■■■■■   KV: ■■■■■■■■
GQA  Q: ■■■■■■■■   KV: ■ ■ (groups of 4)
MQA  Q: ■■■■■■■■   KV: ■`,
    formula: "KV reduction vs MHA = n_q_heads / n_kv_heads",
    example: "Llama-3-8B: 32 query heads, 8 KV heads → 4× smaller KV cache than MHA.",
    pitfall: "Using n_heads instead of n_kv_heads in KV size calculations (4–8× overestimate).",
    q: "Why did GQA become the default for serving?",
    a: "Decode is bound by reading KV. GQA cuts KV bytes 4–8× with little quality loss, allowing larger batches and longer contexts.",
    prove: "Table comparing KV/token for 3 real models from their config.json.",
    prereq: ["F3", "M1"]
  },
  {
    code: "F5", pillar: "F", title: "Transformer block anatomy", week: 1,
    hook: "Norm → attention → add; norm → FFN → add.",
    model: "Modern LLMs use pre-norm residual blocks. RMSNorm rescales the vector. RoPE rotates Q and K by position-dependent angles so dot products encode relative position. The FFN (SwiGLU) expands to ~3.5× d_model and holds most of the parameters. The residual stream carries information through all layers.",
    diagram:
`x ──┬──▶ RMSNorm ─▶ Attention(RoPE) ──▶ (+) ──┬──▶ RMSNorm ─▶ FFN(SwiGLU) ──▶ (+) ─▶ out
    └───────────────────────────────────▶┘    └──────────────────────────────▶┘`,
    formula: "x = x + Attn(RMSNorm(x));  x = x + FFN(RMSNorm(x))\nSwiGLU(x) = W2( silu(W1·x) ⊙ W3·x )",
    example: "Llama-3-8B FFN hidden size 14,336 = 3.5 × 4,096.",
    pitfall: "Assuming attention holds most weights. In dense models the FFN holds roughly two-thirds.",
    q: "Where are most parameters in a dense transformer, and why does that matter for decode?",
    a: "In the FFN matrices (~2/3). Decode reads all of them every step, so FFN weight bytes dominate the batch-1 decode time.",
    prove: "Single-layer forward pass in NumPy matching Hugging Face outputs.",
    prereq: ["F3"]
  },
  {
    code: "F6", pillar: "F", title: "Prefill vs decode", week: 2,
    hook: "Prefill is compute-bound; decode is memory-bound.",
    model: "Prefill processes all prompt tokens in large matrix multiplies, so the GPU's math units are busy — it sets TTFT. Decode makes one token per sequence per step: it reads all weights and KV to do a tiny amount of math, so memory bandwidth limits it — it sets TPOT. They compete for the same GPU, which is why chunked prefill and P/D disaggregation exist.",
    diagram:
`prefill: [t1 t2 t3 … t2000] ─▶ one big step  ─▶ first token   (compute-bound)
decode : [t] ─▶ step ─▶ [t] ─▶ step ─▶ …       ─▶ 1 token/step  (memory-bound)`,
    formula: "Forward FLOPs ≈ 2 × params × tokens",
    example: "8B model, 2,000-token prompt: 2 × 8e9 × 2,000 = 32 TFLOP → ≈ 0.05 s at ~600 TFLOP/s effective.",
    pitfall: "Optimizing the wrong phase: quantizing weights helps decode a lot but prefill only a little.",
    q: "Why does a long prompt mainly hurt TTFT, while a long answer mainly hurts end-to-end latency?",
    a: "The prompt is processed once in prefill (TTFT). Every output token is one more memory-bound decode step (n_out × TPOT).",
    prove: "Measure prefill and decode time separately with llama.cpp or vLLM.",
    prereq: ["F1", "H1"]
  },
  {
    code: "F7", pillar: "F", title: "Sampling & structured output", week: 2,
    hook: "Logits → probabilities → one choice.",
    model: "Temperature divides logits (lower = sharper). Top-k keeps the k best; top-p keeps the smallest set whose probability sums to p; min-p keeps tokens with p ≥ min_p × p_max. Greedy = argmax. Structured output (JSON schema, grammar) masks invalid tokens at each step using a grammar automaton (XGrammar, Outlines).",
    diagram: "logits ─▶ /T ─▶ penalties ─▶ top-k/top-p/min-p filter ─▶ grammar mask ─▶ softmax ─▶ sample",
    formula: "p_i = exp(z_i / T) / Σ_j exp(z_j / T)",
    example: "T = 0.5 doubles every logit gap, making the top token far more likely.",
    pitfall: "Grammar masking on the CPU can become the bottleneck at large batch; it must overlap with GPU work.",
    q: "Is temperature 0 the same as top_k = 1?",
    a: "Effectively yes — both select the argmax token (greedy). Engines special-case T = 0 to avoid dividing by zero.",
    prove: "Sampler with unit tests for each filter.",
    prereq: ["F1"]
  },
  {
    code: "F8", pillar: "F", title: "Latency & throughput metrics", week: 2,
    hook: "Users feel TTFT; streaming feels TPOT.",
    model: "TTFT = queue time + prefill + first token. TPOT (or ITL) = time between output tokens. E2E = whole request. Throughput = tokens/s across all requests. Goodput = requests/s that meet all SLOs. Bigger batches raise throughput but also raise TPOT, so throughput alone is misleading.",
    diagram: "request ─[queue]─[prefill]─▶ tok1 ─TPOT─▶ tok2 ─TPOT─▶ … ─▶ done\n          └──── TTFT ────┘",
    formula: "E2E ≈ TTFT + TPOT × (n_out − 1)\nGoodput = requests meeting SLO per second",
    example: "TTFT 300 ms, TPOT 25 ms, 400 tokens → 0.3 + 0.025 × 399 ≈ 10.3 s.",
    pitfall: "Reporting averages. Users experience p95/p99.",
    q: "Why is maximum throughput a misleading target?",
    a: "You can maximize throughput with huge batches while violating latency SLOs. Goodput counts only work that met the SLO.",
    prove: "Benchmark report with TTFT/TPOT p50/p95/p99 and goodput.",
    prereq: ["F6"]
  },
  {
    code: "F9", pillar: "F", title: "Mixture of Experts (MoE)", week: 14,
    hook: "Huge total parameters, small active parameters.",
    model: "The FFN is replaced by many experts. A router picks the top-k experts for each token (e.g., 8 of 128). Compute per token follows active parameters, but memory must hold all experts. At small batch, decode still touches many experts and reads lots of weights; at large batch, expert matmuls become efficient.",
    diagram:
`token ─▶ router ─▶ top-k ─┬─▶ expert 3  ─┐
                          ├─▶ expert 17 ─┼─▶ weighted sum ─▶ out
                          └─▶ expert 90 ─┘`,
    formula: "FLOPs/token ≈ 2 × active params\nWeight memory ≈ total params × bytes/param",
    example: "Qwen3-30B-A3B: 30B total, ~3B active → computes like a 3B model, needs memory for 30B.",
    pitfall: "Sizing GPUs by active parameters. Memory follows total parameters.",
    q: "Why is MoE cheap to compute but hard to serve?",
    a: "All experts must be resident (memory), routing is uneven (hot experts), expert parallelism needs all-to-all communication, and small batches spread across many experts.",
    prove: "Explain the A-number naming and compute memory vs FLOPs for two MoE models.",
    prereq: ["F5", "H2"]
  },
  {
    code: "F10", pillar: "F", title: "Reasoning workloads", week: 9,
    hook: "Thinking means very long decode.",
    model: "Reasoning models emit thousands of 'thinking' tokens before the answer. Traffic becomes decode-dominated, KV grows during generation, and sessions live a long time. Output length is unpredictable, which makes admission and scheduling harder.",
    diagram: "prompt 500 ─▶ thinking 8,000 ─▶ answer 300   (decode ≫ prefill)",
    formula: "decode time ≈ n_out × TPOT",
    example: "8,000 thinking tokens × 20 ms = 160 s of decode for one request.",
    pitfall: "Planning capacity with chat-style output lengths (~300 tokens).",
    q: "What changes in serving design for reasoning models?",
    a: "Prioritize decode efficiency and KV capacity (FP8 KV, offload), speculative decoding, careful preemption, length-aware scheduling, and thinking-budget limits.",
    prove: "Workload profile chart: prompt vs output length distributions.",
    prereq: ["F6", "M1"]
  },
  {
    code: "F11", pillar: "F", title: "Model formats & weight loading", week: 5,
    hook: "A checkpoint is a dictionary of named tensors plus a config that says how to wire them.",
    model: "A Hugging Face model folder has config.json (architecture, hidden_size, num_hidden_layers, num_key_value_heads, rope_theta, rope_scaling, vocab_size), tokenizer files, generation_config.json, and one or more *.safetensors shards. If there are several shards, model.safetensors.index.json maps each tensor name to its shard. A safetensors file is an 8-byte header length, a JSON header (name → dtype, shape, byte offsets), then raw bytes. That layout allows mmap, zero-copy and partial loading, and it can't execute code, unlike pickle-based .bin files. GGUF (llama.cpp) is a single file holding metadata plus tensors, often in block-quantized formats (Q4_K, Q8_0). Loading means mapping names onto your modules. Along the way you fuse Q/K/V or gate/up projections, handle tied embeddings, and slice each tensor for your tensor-parallel rank.",
    diagram:
`model.safetensors
┌────────┬──────────────────────────────┬──────────────────────┐
│ u64 N  │ JSON header (N bytes)        │ raw tensor bytes …   │
│        │ "layers.0.q_proj.weight":    │ ▲ mmap: zero copy,    │
│        │  {dtype, shape, offsets}     │   read only your slice│
└────────┴──────────────────────────────┴──────────────────────┘`,
    formula: "load time ≈ bytes ÷ min(storage BW, network BW, PCIe BW)  ·  Linear weight stored [out, in] → y = x·Wᵀ",
    example: "Llama-3-8B BF16 ≈ 16 GB in 4 shards. q_proj is [4096, 4096]; k_proj is [1024, 4096] (8 KV heads × 128). From NVMe at 2 GB/s, loading takes about 8 s.",
    pitfall: "Forgetting that HF Linear weights are [out, in], or loading a Meta-format checkpoint whose RoPE pairing (q/k row permutation) differs from the HF layout. Output looks like fluent garbage.",
    q: "Why is safetensors preferred over PyTorch .bin, and what makes it fast to load?",
    a: "No pickle, so loading can't run arbitrary code. The fixed JSON header with byte offsets allows mmap, zero-copy and lazy or partial loads; for example, each TP rank reads only its own slice.",
    prove: "Parse a safetensors header by hand (no library) and print every tensor's name, shape and dtype, then load Llama-3.2-1B into your engine.",
    prereq: ["F5", "F4"]
  },
  {
    code: "F12", pillar: "F", title: "Long context: RoPE scaling & sliding window", week: 11,
    hook: "Long context means positions the model never trained on, plus KV that grows with every token.",
    model: "RoPE rotates each q/k pair by the angle pos·θᵢ. Past the trained length, the angles are unseen and quality collapses. Position interpolation squeezes positions; NTK-aware scaling and YaRN rescale frequencies unevenly (high frequencies kept, low frequencies interpolated) and add an attention temperature. The config.json rope_scaling block tells you which method a model expects. Sliding-window attention keeps only the last W tokens of KV in those layers. Hybrid models interleave local (windowed) and global layers, e.g. Gemma 3 uses 5 local : 1 global. Engine impact: per-layer KV budgets, freeing blocks that fall out of the window, harder prefix caching, and O(T²) prefill cost in the global layers.",
    diagram:
`global layer : [■■■■■■■■■■■■■■■■■■■■■■■■] KV grows with T
local  layer : [            ■■■■■■] only last W kept
hybrid 5:1   : L L L L L G L L L L L G …`,
    formula: "KV ∝ global_layers × T + local_layers × min(T, W)",
    example: "48 layers in a 5:1 hybrid, W = 1,024, T = 128K: 8 × 131,072 + 40 × 1,024 ≈ 1.09M token-layers, vs 48 × 131,072 ≈ 6.29M for full attention. That is about 5.8× less KV.",
    pitfall: "Ignoring rope_scaling in config.json. Short prompts look perfect; anything past the original training length turns to garbage.",
    q: "Why does a sliding-window layer change how a KV manager must work?",
    a: "Its KV can be freed once tokens fall out of the window, so different layers need different amounts of memory. The allocator needs per-layer-group budgets, and prefix-cache hits must account for window blocks that were already evicted.",
    prove: "Add a hybrid / sliding-window mode to your memory calculator. Implement linear and YaRN scaling in your NumPy RoPE and show the difference past the trained length.",
    prereq: ["F3", "M1"]
  },
  {
    code: "F13", pillar: "F", title: "State-space & hybrid models (Mamba-style)", week: 12,
    hook: "A fixed-size state instead of a growing KV cache.",
    model: "SSM / linear-attention layers (Mamba-2, gated DeltaNet, RWKV) summarize history into a fixed-size state per sequence and update it every token. Decode memory and compute per token stay constant as context grows. Pure SSMs are weaker at exact recall, so recent models are hybrids: mostly SSM/linear layers plus a few full-attention layers (e.g. Jamba, Nemotron-H, Granite 4, Qwen3-Next). Engine impact: two cache types (paged KV for attention layers, per-sequence state slots for SSM layers); prefix caching needs state checkpoints; prefill uses chunked scan kernels; speculative decoding needs state rollback.",
    diagram:
`attention: KV  [■■■■■■■■■■■■■■■■…] grows with every token
SSM      : state [■■■■] fixed size, overwritten each token
hybrid   : S S S A S S S A …  (A = attention, S = SSM)`,
    formula: "SSM state bytes/seq ≈ ssm_layers × d_inner × d_state × bytes (independent of T)",
    example: "A 32-layer hybrid with 4 attention layers has 1/8 of the KV of an equivalent full-attention model at any length, plus a constant few MB of SSM state per sequence.",
    pitfall: "Assuming prefix caching and speculative decoding work unchanged. SSM state is overwritten in place, so you can't truncate it back to a block boundary or a rejected draft token without snapshots.",
    q: "Why can't you simply roll back an SSM layer after speculative decoding rejects tokens?",
    a: "The state is updated in place each token and keeps no per-token history. Rolling back needs saved state snapshots, or recomputation from an earlier checkpoint.",
    prove: "Add a hybrid mode to your memory calculator. Read vLLM's hybrid / Mamba cache manager and write a one-page summary.",
    prereq: ["F12", "M2"]
  },
  {
    code: "F14", pillar: "F", title: "Correctness: logit diff, determinism, batch invariance", week: 5,
    hook: "Fast and wrong is worthless — prove you match a reference before optimizing.",
    model: "The golden reference is HF transformers (FP32 or the same dtype) on the same prompt. Compare stage by stage: embeddings, each block's output, final logits. The first divergence localizes the bug. Metrics: max abs diff, cosine similarity, top-1/top-5 agreement, KL per token. Small BF16 noise is normal; structured differences are bugs. Sources of benign nondeterminism: atomics, split-K reductions, and batch-size-dependent kernel choices that change reduction order (not batch-invariant). Typical real bugs: RoPE pairing (interleaved vs half-split), wrong GQA head mapping, missing causal mask, wrong decode position id, KV written to the wrong slot, padding leaking across sequences.",
    diagram:
`emb ✓  L0 ✓  L1 ✓  L2 ✗  L3 ✗ … logits ✗
              ▲ first divergence → bisect inside L2 (attn? norm? FFN?)`,
    formula: "gate e.g.: cosine(h_ref, h_test) ≥ 0.999 per layer · top-1 agree ≥ 99% · KL(p_ref‖p_test) small",
    example: "Prefill logits match HF, but generation diverges at the first decode step. Weights and prefill math are proven, so suspect the decode path: KV slot index, RoPE position of the new token, or the length mask.",
    pitfall: "Comparing only the generated text. Two correct implementations can diverge after many greedy tokens because near-ties flip under different rounding. Compare logits and the top-2 margin at each step.",
    q: "Prefill logits match HF perfectly, but generation diverges at the first decode step. Where do you look?",
    a: "Only the decode path: the KV-cache write/read index, the position id used for RoPE on the new token, the causal/length mask over the cached span, and the decode attention kernel.",
    prove: "A pytest that checks per-layer cosine and top-5 agreement vs HF for 20 prompts at batch 1 and batch 8, running in CI.",
    prereq: ["F11", "F6"]
  },

  // ───────────────────────── H — Hardware & Perf ─────────────────────────
  {
    code: "H1", pillar: "H", title: "Roofline model", week: 1,
    hook: "You are waiting either on math or on memory.",
    model: "Arithmetic intensity (AI) = FLOPs per byte moved from memory. Below the ridge point, performance is limited by memory bandwidth; above it, by compute. Every optimization either raises AI (batching, fusion, tiling), reduces bytes (quantization), or moves to better hardware.",
    diagram:
`perf ▲           ____________ peak compute
     │         /
     │       /   ← slope = memory bandwidth
     │     /
     │   /
     └──────┬──────────────────▶ arithmetic intensity (FLOP/byte)
          ridge`,
    formula: "Attainable FLOP/s = min(Peak, BW × AI)\nRidge AI = Peak / BW",
    example: "H100 SXM: ~989 TFLOP/s BF16 dense ÷ 3.35 TB/s ≈ 295 FLOP/byte.",
    pitfall: "Optimizing math in a kernel that is memory-bound.",
    q: "A kernel has AI = 20 on an H100. What limits it, and what is its ceiling?",
    a: "Memory bandwidth. Ceiling ≈ 3.35 TB/s × 20 ≈ 67 TFLOP/s — far below peak compute.",
    prove: "Plot your own kernels on a roofline.",
    prereq: []
  },
  {
    code: "H2", pillar: "H", title: "Decode speed ceiling", week: 3,
    hook: "Batch-1 decode reads every weight to make one token.",
    model: "At batch size 1, each decode step must stream all weights (plus the KV cache) from memory. So tokens/second cannot exceed bandwidth divided by bytes read per step. Real systems reach about 60–80% of this ceiling.",
    diagram: "HBM ──(all weights, every step)──▶ SMs ─▶ 1 token",
    formula: "tok/s (batch 1) ≤ memory BW ÷ (weight bytes + KV bytes)",
    example: "8B FP16 = 16 GB on H100 (3.35 TB/s) → ≤ ~210 tok/s. INT4 (~4.5 GB) → ≤ ~740 tok/s.",
    pitfall: "Expecting a faster GPU core clock to speed up batch-1 decode. Bandwidth is what matters.",
    q: "Why does 4-bit weight quantization speed up batch-1 decode almost linearly?",
    a: "Because decode is bandwidth-bound: 4× fewer weight bytes per step ≈ up to 4× more steps per second.",
    prove: "Predict tok/s for 3 GPUs, then measure one.",
    prereq: ["H1"]
  },
  {
    code: "H3", pillar: "H", title: "Batching math", week: 3,
    hook: "Batching shares one weight read across many tokens.",
    model: "In decode, a linear layer is [B, d] × [d, d]. Weights are read once and used B times, so arithmetic intensity grows with batch size. But each sequence has its own KV cache, so attention does not benefit from batching and stays memory-bound.",
    diagram: "weights read once ─▶ used by seq1, seq2, … seqB",
    formula: "Linear-layer AI ≈ (2·B·P FLOPs) / (2·P bytes) = B   (FP16 weights)",
    example: "On H100 the ridge is ~295 → linear layers need B ≈ 300 to become compute-bound.",
    pitfall: "Assuming batching speeds up attention too. KV reads grow with batch.",
    q: "Why can't we just batch forever?",
    a: "KV memory caps the batch, attention cost per sequence doesn't shrink, TPOT rises with step time, and latency SLOs are violated.",
    prove: "Throughput-vs-batch curve showing the knee.",
    prereq: ["H1", "H2"]
  },
  {
    code: "H4", pillar: "H", title: "GPU architecture", week: 6,
    hook: "Thousands of threads in warps of 32; tensor cores do the matmuls.",
    model: "A GPU has many streaming multiprocessors (SMs). Each SM runs warps of 32 threads in lockstep and has registers and shared memory/L1. L2 is shared; HBM is off-chip. Tensor cores perform small matrix multiply-accumulates — kernels that don't use them leave most of the FLOPs unused. Occupancy (active warps vs maximum) hides memory latency.",
    diagram:
`registers  (fastest, per thread)
shared/L1  (per SM, ~tens of TB/s)
L2         (shared, tens of MB)
HBM        (~3 TB/s, 80+ GB)
PCIe/NVLink to host and other GPUs`,
    formula: "warp = 32 threads; block → SM; grid → whole GPU",
    example: "H100 SXM: 132 SMs, 50 MB L2, 80 GB HBM3.",
    pitfall: "Warp divergence: threads in a warp taking different branches are serialized.",
    q: "What is occupancy and why does it matter?",
    a: "The ratio of active warps to the SM maximum. More warps let the SM switch to ready work while others wait on memory, hiding latency. Limited by registers and shared memory per block.",
    prove: "Explain an Nsight Compute occupancy section for your kernel.",
    prereq: ["H1"]
  },
  {
    code: "H5", pillar: "H", title: "Memory access patterns", week: 10,
    hook: "Coalesce or die.",
    model: "When the 32 threads of a warp read consecutive addresses, hardware merges them into a few wide transactions. Strided or random access wastes bandwidth. Shared memory has 32 banks; threads hitting the same bank are serialized (bank conflict) — fix with padding. Vectorized loads (float4) reduce instruction count.",
    diagram: "coalesced: t0 t1 t2 … t31 → [addr 0 … 127] one transaction\nstrided  : t0 → 0, t1 → 4096, … → 32 transactions",
    formula: "32 threads × 4 B = 128 B → one transaction when contiguous and aligned",
    example: "A naive transpose is slow because either reads or writes are strided.",
    pitfall: "Indexing with threadIdx.x on the slow (row) dimension.",
    q: "How do you make a matrix transpose fast?",
    a: "Load a tile with coalesced reads into shared memory (padded to avoid bank conflicts), then write it out transposed with coalesced writes.",
    prove: "Coalesced vs strided bandwidth experiment.",
    prereq: ["H4"]
  },
  {
    code: "H6", pillar: "H", title: "Launch overhead, streams, CUDA Graphs", week: 6,
    hook: "Tiny kernels make the CPU the bottleneck.",
    model: "Each kernel launch costs a few microseconds of CPU time. A small-batch decode step can launch hundreds of short kernels, leaving the GPU idle between them. CUDA Graphs record a sequence once and replay it with one launch. Streams let copies and compute overlap; asynchronous copies need pinned host memory.",
    diagram: "no graph: |k1| |k2| |k3| … (gaps)\ngraph   : |k1|k2|k3|…| (one launch)",
    formula: "step time ≥ n_kernels × launch cost when kernels are tiny",
    example: "300 kernels × 4 µs = 1.2 ms per token spent just launching.",
    pitfall: "Graphs require static shapes, so engines pad batches to a set of captured sizes.",
    q: "Why does vLLM capture CUDA graphs only for decode and for specific batch sizes?",
    a: "Decode steps are small and launch-bound, so graphs help most there. Graphs need fixed shapes, so batches are padded to the nearest captured size.",
    prove: "Timing with and without CUDA Graphs.",
    prereq: ["H4"]
  },
  {
    code: "H7", pillar: "H", title: "Profiling workflow", week: 6,
    hook: "Measure before you optimize.",
    model: "Nsight Systems shows a timeline (CPU threads, CUDA calls, kernels, copies, idle gaps) — use it to find system-level bottlenecks. Nsight Compute analyzes one kernel: achieved bandwidth and FLOPs, occupancy, stall reasons, roofline position. Workflow: nsys → find hot kernels or idle gaps → ncu on the top kernel → compare with roofline.",
    diagram: "nsys (where is time?) ─▶ ncu (why is this kernel slow?) ─▶ fix ─▶ re-measure",
    formula: "efficiency = achieved ÷ peak (bandwidth or FLOP/s)",
    example: "A decode GEMV reaching 2.8 TB/s on H100 is at ~84% of bandwidth — near its limit.",
    pitfall: "Trusting nvidia-smi 'utilization': it means 'some kernel was running', not 'the SMs were busy'.",
    q: "nvidia-smi shows 100% utilization but throughput is poor. What next?",
    a: "Profile with Nsight Systems/Compute. Look at SM throughput, achieved bandwidth, and gaps; utilization only reports kernel residency over time.",
    prove: "Annotated Nsight Systems timeline of your engine.",
    prereq: ["H4"]
  },
  {
    code: "H8", pillar: "H", title: "Host (CPU) overhead", week: 11,
    hook: "Python and the scheduler can starve the GPU.",
    model: "Each step the CPU schedules, prepares input tensors, samples, detokenizes, and streams. If that takes longer than the GPU step, the GPU waits. Fixes: overlap CPU work for step N+1 with GPU step N, CUDA Graphs, GPU-side sampling, separate processes for API/tokenization (vLLM V1), and a C++ core.",
    diagram: "CPU: [sched N+1][prep]  [sched N+2][prep]\nGPU:       [step N]         [step N+1]     ← overlap hides CPU time",
    formula: "GPU idle ≈ max(0, CPU time per step − GPU time per step)",
    example: "A 5 ms CPU step with a 3 ms GPU step wastes 40% of the GPU.",
    pitfall: "Optimizing kernels when the timeline shows gaps between them.",
    q: "How can you tell a serving engine is host-bound?",
    a: "Gaps between kernels in the timeline; GPU time per step much less than wall time per step; GPU throughput not improving with faster kernels.",
    prove: "Find and remove one host gap in your engine.",
    prereq: ["H6", "H7"]
  },
  {
    code: "H9", pillar: "H", title: "Interconnects", week: 8,
    hook: "Moving data is the new bottleneck.",
    model: "Bandwidth tiers: HBM (~3 TB/s) ≫ NVLink (~900 GB/s per H100) ≫ PCIe 5 x16 (~64 GB/s per direction) ≈ InfiniBand NDR 400 Gb/s (~50 GB/s per NIC). RDMA/GPUDirect lets the NIC read GPU memory directly. These numbers decide TP size, KV transfer and offload strategies.",
    diagram: "HBM 3,350 ▸ NVLink 900 ▸ PCIe5 64 ▸ IB 50   (GB/s, rough)",
    formula: "transfer time = latency + bytes ÷ bandwidth",
    example: "1 GiB of KV: PCIe 5 ≈ 17 ms; 400 Gb/s InfiniBand ≈ 21 ms; NVLink ≈ 1.2 ms.",
    pitfall: "Running tensor parallelism across PCIe-only GPUs or across nodes.",
    q: "Why keep tensor parallelism inside one node?",
    a: "TP needs all-reduces in every layer; only NVLink-class bandwidth keeps that from dominating step time.",
    prove: "Bandwidth table from memory plus one measured value.",
    prereq: ["H1"]
  },
  {
    code: "H10", pillar: "H", title: "Hardware landscape", week: 15,
    hook: "NVIDIA is not the only target.",
    model: "AMD MI300X/MI325X (ROCm/HIP, 192–256 GB HBM), Google TPU (XLA/JAX), AWS Trainium/Inferentia (Neuron), Intel Gaudi, SRAM-heavy chips (Groq, Cerebras), phone/laptop NPUs, Apple silicon, and Jetson. Portable layers — Triton language, torch.compile, MLIR, multi-backend vLLM — matter more each year.",
    diagram: "Your durable skills (roofline, tiling, KV, batching) ─▶ any accelerator",
    formula: "Compare: HBM capacity, HBM BW, dense FP8/FP4 FLOPs, interconnect, software stack",
    example: "A 192 GB MI300X fits a 70B FP16 model on one GPU, avoiding TP.",
    pitfall: "Tying your identity to one vendor's API instead of to the principles.",
    q: "Which of your skills transfer across hardware?",
    a: "Roofline reasoning, memory hierarchy, tiling, fusion, batching and KV management. CUDA-specific APIs transfer least.",
    prove: "One-page accelerator comparison table.",
    prereq: ["H1", "H9"]
  },

  // ───────────────────────── M — Memory & KV ─────────────────────────
  {
    code: "M1", pillar: "M", title: "KV cache size", week: 2,
    hook: "The KV cache, not the weights, limits concurrency.",
    model: "For every token, every layer stores one K and one V vector per KV head. That memory grows with context length and with the number of concurrent sequences, while weights are a fixed cost.",
    diagram: "per token: 2 (K,V) × layers × kv_heads × head_dim × bytes",
    formula: "KV bytes/token = 2 × L × n_kv_heads × head_dim × dtype_bytes",
    example: "Llama-3-8B FP16: 2×32×8×128×2 = 128 KiB/token → 8K tokens ≈ 1 GiB.\nLlama-3-70B FP16: 2×80×8×128×2 = 320 KiB/token.",
    pitfall: "Forgetting GQA (using query heads) → 4× overestimate.",
    q: "How many 8K-token sessions of Llama-3-8B FP16 fit on one 80 GB GPU?",
    a: "About 72 GB usable − 16 GB weights − ~4 GB activations/overhead ≈ 52 GB of KV ≈ 48 sessions of 8K tokens (1 GiB ≈ 1.07 GB each).",
    prove: "KV calculator CLI (and the calculator in this hub).",
    prereq: ["F3"]
  },
  {
    code: "M2", pillar: "M", title: "Paged KV (PagedAttention)", week: 4,
    hook: "Virtual memory for the KV cache.",
    model: "Instead of reserving contiguous max-length memory per request (60–80% waste), KV is stored in fixed-size blocks (e.g., 16 tokens). Each request has a block table mapping logical blocks to physical blocks. Blocks are allocated on demand and freed at the end. The attention kernel gathers KV through the block table. Waste is at most one partial block per sequence.",
    diagram:
`req A logical : [0][1][2]
block table A : 0→7  1→2  2→9
physical pool : |B0|  |A1|  |  |  |  |  |A0|  |A2|
                 0  1  2  3  4  5  6  7  8  9`,
    formula: "blocks needed = ceil(tokens ÷ block_size)",
    example: "A 1,000-token request with 16-token blocks uses 63 blocks; 8 slots are wasted.",
    pitfall: "Freeing blocks still referenced by another request (prefix sharing). Use reference counts.",
    q: "Why does paging make prefix sharing easy?",
    a: "Several block tables can point at the same physical block. Reference counts track owners; copy-on-write handles divergence.",
    prove: "Paged allocator with unit tests in your engine.",
    prereq: ["M1"]
  },
  {
    code: "M3", pillar: "M", title: "Prefix caching", week: 4,
    hook: "Same prefix → same KV → skip the recompute.",
    model: "Hash each full block using (parent block hash + this block's token IDs), so identical prefixes produce identical hash chains. A lookup hit reuses existing blocks; unreferenced blocks are kept and evicted LRU. SGLang stores prefixes in a radix tree (RadixAttention). Big wins for system prompts, multi-turn chat, agents and few-shot prompts.",
    diagram: "h0 = H(tokens 0–15)\nh1 = H(h0, tokens 16–31)\nh2 = H(h1, tokens 32–47) …",
    formula: "prefill saved ≈ cached tokens ÷ prompt tokens",
    example: "4K-token system prompt + 200-token question → ~95% of prefill skipped.",
    pitfall: "A timestamp or user ID early in the prompt breaks every later block hash.",
    q: "Why must the block hash include the parent hash?",
    a: "A token's KV depends on every earlier token. Equal tokens at the same position after a different prefix have different KV.",
    prove: "Prefix hit-rate experiment with shared system prompts.",
    prereq: ["M2"]
  },
  {
    code: "M4", pillar: "M", title: "Preemption: recompute vs swap", week: 13,
    hook: "Out of KV blocks → recompute or swap.",
    model: "When running requests need new blocks and the pool is empty, the scheduler preempts a low-priority request. Recompute drops its KV and re-prefills later (costs compute). Swap copies KV to CPU memory and back (costs PCIe bandwidth and host memory). vLLM V1 defaults to recompute.",
    diagram: "pool full ─▶ choose victim ─▶ recompute later  |  swap to CPU and back",
    formula: "recompute ≈ 2·P·T ÷ effective FLOP/s\nswap ≈ 2 × KV bytes ÷ PCIe BW",
    example: "8B model, 4K tokens: recompute ≈ 64 TFLOP ≈ 0.1 s; swap 512 MiB out + in ≈ 1 GiB ÷ 50 GB/s ≈ 21 ms.",
    pitfall: "Preemption storms: over-admitting requests so they keep evicting each other.",
    q: "When is recompute the better choice?",
    a: "Short sequences, a busy PCIe link, idle compute, limited host memory, or when simplicity matters.",
    prove: "Break-even benchmark: recompute vs swap by context length.",
    prereq: ["M2", "F6", "H9"]
  },
  {
    code: "M5", pillar: "M", title: "KV offload tiers & transfer", week: 13,
    hook: "The KV cache is now a storage hierarchy.",
    model: "Tiers: GPU HBM → CPU DRAM → local NVMe → remote nodes or storage. Offloading lets prefixes survive beyond GPU memory and be reloaded when reused — worth it when transfer is cheaper than re-prefill. Tools: LMCache (vLLM connector), Mooncake (KV-centric store), NIXL (NVIDIA transfer library used by Dynamo), vLLM KV connector API.",
    diagram: "HBM ⇄ CPU DRAM ⇄ NVMe ⇄ remote KV store",
    formula: "reuse wins if KV bytes ÷ BW < prefill time for the same tokens",
    example: "8B model, per token: load 128 KiB at 25 GB/s ≈ 5 µs vs recompute 16 GFLOP at 600 TF ≈ 27 µs → loading wins.",
    pitfall: "Ignoring lookup and copy latency for short prefixes.",
    q: "What is the break-even rule for loading KV vs recomputing it?",
    a: "Compare per-token KV bytes ÷ link bandwidth against 2 × params ÷ effective FLOP/s. Over PCIe or RDMA, loading usually wins for large models and long prefixes.",
    prove: "CPU offload in your engine with a transfer-vs-recompute benchmark.",
    prereq: ["M3", "H9"]
  },
  {
    code: "M6", pillar: "M", title: "KV cache quantization", week: 13,
    hook: "Half the bytes → double the context.",
    model: "Storing K and V in FP8 halves KV memory and halves the bytes attention reads per decode step. Scales are per tensor or per head. FP8 KV is usually safe; 4-bit and 2-bit KV are research-grade and need evaluation, especially for long context.",
    diagram: "FP16 KV: ████████   FP8 KV: ████",
    formula: "capacity gain = old bytes ÷ new bytes (FP16 → FP8 = 2×)",
    example: "52 GB of KV holds ~397K tokens of Llama-3-8B in FP16 (128 KiB each), ~794K in FP8.",
    pitfall: "Not testing long-context tasks — errors accumulate over thousands of tokens.",
    q: "Which two benefits does FP8 KV give?",
    a: "More capacity (larger batch or longer context) and faster memory-bound attention in decode.",
    prove: "Quality + capacity table for FP16 vs FP8 KV.",
    prereq: ["M1", "Q1"]
  },
  {
    code: "M7", pillar: "M", title: "GPU memory budget", week: 3,
    hook: "Weights + KV + activations + graphs + slack.",
    model: "GPU memory holds the weights, the KV pool, peak activations (largest during prefill, set by max batched tokens), CUDA graph buffers, framework overhead and fragmentation. vLLM takes gpu_memory_utilization × total, runs a profiling pass, and gives everything left to KV blocks.",
    diagram: "| weights | activations | graphs/overhead | ──── KV pool ──── | slack |",
    formula: "KV pool = total × util − weights − activation peak − overhead",
    example: "80 GB × 0.9 = 72 GB − 16 GB weights − ~3 GB activations − ~1 GB other ≈ 52 GB ≈ 397K tokens of Llama-3-8B FP16.",
    pitfall: "Setting utilization to 0.99 and hitting out-of-memory on a long prefill.",
    q: "Which knob trades TTFT for KV capacity?",
    a: "max_num_batched_tokens: a larger value raises activation peak (less KV) but processes prompts faster.",
    prove: "Budget a real deployment on paper, then compare with vLLM's startup log.",
    prereq: ["M1"]
  },

  // ───────────────────────── S — Scheduling & Engines ─────────────────────────
  {
    code: "S1", pillar: "S", title: "Request lifecycle", week: 4,
    hook: "Every request is a state machine.",
    model: "WAITING → RUNNING → (PREEMPTED → WAITING) → FINISHED. Finish reasons: stop token, max_tokens, stop string, abort. Each request tracks prompt and output tokens, num_computed_tokens, sampling parameters and its block table. vLLM V1 treats prefill and decode uniformly as 'how many tokens still need computing'.",
    diagram: "WAITING ─▶ RUNNING ─▶ FINISHED\n   ▲           │\n   └─PREEMPTED─┘",
    formula: "tokens to compute = len(prompt + output) − num_computed_tokens",
    example: "Prompt 1,000, prefix hit 512 → 488 tokens left to compute in prefill.",
    pitfall: "Separate prefill/decode code paths that break with chunking, prefix hits or speculation.",
    q: "Why track progress as num_computed_tokens rather than explicit phases?",
    a: "Chunked prefill, prefix-cache hits and speculative decoding all just change how many tokens to compute, so one scheduler rule handles every case.",
    prove: "State-machine diagram with tests in your engine.",
    prereq: ["F6"]
  },
  {
    code: "S2", pillar: "S", title: "Continuous batching", week: 4,
    hook: "Requests join and leave at every iteration.",
    model: "Static batching waits for the whole batch to finish, so short requests wait behind long ones and the GPU computes padding. Iteration-level scheduling (Orca) re-forms the batch every step: finished requests leave, new ones join. Typically several times higher throughput.",
    diagram:
`static    : [A A A A A A][B B ...]   C waits until A and B finish
continuous: step1 A B   step2 A B C   step3 A C D   …`,
    formula: "batch at step t = running requests that still need tokens + newly admitted ones",
    example: "A 20-token answer leaves after 20 steps instead of waiting for a 2,000-token neighbour.",
    pitfall: "Mixing a big prefill into a step makes all running decodes slow (TPOT spikes).",
    q: "What new problem does continuous batching create, and what fixes it?",
    a: "Prefills inserted into a step stall running decodes. Chunked prefill with a token budget bounds the stall.",
    prove: "Toy engine comparing static and continuous batching.",
    prereq: ["S1"]
  },
  {
    code: "S3", pillar: "S", title: "Token budget & chunked prefill", week: 4,
    hook: "Every step has a fixed token budget.",
    model: "Each step has max_num_batched_tokens and max_num_seqs. Schedule running decodes first (one token each), then fill the remaining budget with prefill chunks. Long prompts are split across steps so TPOT stays stable. A smaller budget gives steadier TPOT but slower TTFT.",
    diagram: "step budget 2048: [100 decodes = 100][prefill chunk = 1948]",
    formula: "Σ decode tokens + Σ prefill chunk tokens ≤ max_num_batched_tokens",
    example: "Budget 2,048 with 100 decodes → 1,948 prefill tokens per step; a 10K prompt needs 6 steps.",
    pitfall: "Very small budgets: TTFT grows and per-step overhead dominates.",
    q: "Which way do you move the budget to protect TPOT, and what do you pay?",
    a: "Lower it — each step stays short, so decodes stay fast — but long prompts take more steps, increasing TTFT.",
    prove: "Scheduler with a token budget and a TTFT/TPOT sweep.",
    prereq: ["S2"]
  },
  {
    code: "S4", pillar: "S", title: "Admission control & backpressure", week: 9,
    hook: "Saying 'no' early protects p99.",
    model: "Admit a request only if enough free KV blocks exist for its prompt plus headroom; otherwise it waits. Use watermarks to avoid thrashing. Limit queue length; reject early (429/503) when the queue is long or predicted TTFT exceeds the SLO.",
    diagram: "arrivals ─▶ [queue ≤ limit] ─▶ admit if free KV ≥ need + watermark ─▶ running",
    formula: "admit if free_blocks − blocks(prompt) ≥ watermark",
    example: "A 1% block watermark keeps room for running decodes to grow.",
    pitfall: "Accepting everything → preemption storms, recompute loops and collapsing throughput.",
    q: "What happens without admission control under overload?",
    a: "Requests are admitted then repeatedly preempted; recomputation wastes GPU time, throughput falls and latency explodes for everyone.",
    prove: "Overload test with and without admission control.",
    prereq: ["S2", "M2"]
  },
  {
    code: "S5", pillar: "S", title: "Scheduling policies", week: 9,
    hook: "Fairness vs throughput vs deadlines.",
    model: "FCFS is simple and fair but suffers head-of-line blocking. Priority classes protect interactive traffic. SLO/deadline-aware scheduling orders by urgency. Shortest-predicted-first lowers mean latency but can starve long jobs (add aging). Per-tenant fairness (e.g., virtual token counters) stops noisy neighbours.",
    diagram: "FCFS │ priority │ deadline │ shortest-first + aging │ fair-share",
    formula: "Little's law: concurrency = arrival rate × time in system",
    example: "Interactive chat at high priority; batch summarization fills idle capacity.",
    pitfall: "Shortest-first without aging → long requests never run.",
    q: "How do you prevent starvation in shortest-job-first?",
    a: "Aging: raise priority with waiting time, or cap how long any request may wait.",
    prove: "Policy comparison on a mixed workload.",
    prereq: ["S3"]
  },
  {
    code: "S6", pillar: "S", title: "Speculative decoding", week: 7,
    hook: "Guess cheaply, verify in parallel.",
    model: "A draft (small model, n-gram lookup, EAGLE head or MTP head) proposes k tokens. The target model verifies all k in one forward pass, accepts the longest matching prefix plus one bonus token. Rejection sampling keeps the output distribution identical. It works because decode is memory-bound, so verifying k tokens costs about as much as generating one.",
    diagram: "draft: t1 t2 t3 t4 ─▶ target verifies in one pass ─▶ accept t1 t2 ✓ t3 ✗ → keep t1 t2 + bonus",
    formula: "expected tokens per step = (1 − α^(k+1)) ÷ (1 − α)",
    example: "α = 0.8, k = 4 → (1 − 0.33) ÷ 0.2 ≈ 3.4 tokens per target step.",
    pitfall: "Expecting gains at large batch: the GPU is already compute-busy, so extra verify tokens are not free.",
    q: "Why does the speedup shrink at high batch sizes?",
    a: "At high batch, decode approaches compute-bound, so verifying k extra tokens per sequence costs real compute, and rejected tokens are wasted work.",
    prove: "Acceptance-rate vs speedup chart in vLLM.",
    prereq: ["F6", "H3"]
  },
  {
    code: "S7", pillar: "S", title: "Engine architectures", week: 5,
    hook: "API → engine core → scheduler → workers → model runner.",
    model: "vLLM V1: an API server process (HTTP, tokenization) talks over ZMQ to an EngineCore busy loop (schedule → execute on workers → process outputs); separate processes sidestep the GIL. SGLang: radix prefix cache, overlap scheduler, fast structured output. TensorRT-LLM: compiled NVIDIA-optimized engines with in-flight batching. llama.cpp: C/C++, GGUF, CPU/Metal/CUDA, edge-first.",
    diagram:
`HTTP ─▶ API server (tokenize) ─ZMQ─▶ EngineCore loop
                                     ├─ scheduler (KV manager)
                                     ├─ executor ─▶ GPU workers ─▶ model runner
                                     └─ output processor ─▶ detokenize ─▶ stream`,
    formula: "one EngineCore iteration = schedule + execute + update",
    example: "Your vLLM-mapped study engine mirrors this split in C++.",
    pitfall: "Memorizing flags instead of the request path.",
    q: "Why did vLLM V1 move tokenization and the API into a separate process?",
    a: "To keep the GPU loop free of Python/GIL contention and HTTP work, so CPU overhead doesn't delay GPU steps.",
    prove: "Traced call graph of one request through vLLM.",
    prereq: ["S1", "S3"]
  },
  {
    code: "S8", pillar: "S", title: "Streaming APIs", week: 5,
    hook: "OpenAI-compatible SSE is the de-facto contract.",
    model: "POST /v1/chat/completions with stream=true returns Server-Sent Events: 'data: {chunk}' lines, ending with 'data: [DONE]'. Return usage statistics. When a client disconnects, abort the request and free its KV. Handle slow clients so they can't block the engine.",
    diagram: "client ◀─ data:{delta:'Hel'} ◀─ data:{delta:'lo'} ◀─ data:[DONE]",
    formula: "one SSE chunk per detokenized text delta",
    example: "curl -N with stream=true prints tokens as they arrive.",
    pitfall: "Not cancelling on disconnect: abandoned requests keep consuming GPU time and KV.",
    q: "What must the server do when a streaming client disconnects?",
    a: "Detect it, abort the request in the engine, free its KV blocks and stop generating.",
    prove: "OpenAI-compatible streaming endpoint on your engine.",
    prereq: ["S1"]
  },
  {
    code: "S9", pillar: "S", title: "Multi-LoRA serving", week: 14,
    hook: "One base model, many adapters.",
    model: "LoRA adds a low-rank update (B·A) to weight matrices. Serving many adapters on one base model batches requests with different adapters together using gather-style kernels (Punica/S-LoRA, SGMV/BGMV). Adapters live in a GPU/CPU cache with LRU eviction.",
    diagram: "y = W·x + B_i·(A_i·x)   (i = adapter for this request)",
    formula: "LoRA params per matrix = r × (d_in + d_out)",
    example: "r = 16 on 4096×4096 → 131K params vs 16.8M (0.8%).",
    pitfall: "One replica per adapter — wastes GPUs on idle copies of the base model.",
    q: "Why can many LoRA adapters share one batch?",
    a: "The base matmul is shared; only the small per-request low-rank update differs, computed with batched gather kernels.",
    prove: "Serve two adapters in one vLLM instance and benchmark.",
    prereq: ["S2"]
  },
  {
    code: "S10", pillar: "S", title: "Workload-aware serving", week: 9,
    hook: "Agents, RAG and chat stress different things.",
    model: "Chat: moderate prompts and outputs with multi-turn prefix reuse. RAG: long prompts, short answers → prefill-heavy, TTFT-sensitive. Agents: many calls with a growing shared context and tool pauses → prefix caching, session affinity, KV retention. Reasoning: decode-heavy. Offline batch: throughput only.",
    diagram: "RAG   : prompt ████████  output █\nreason: prompt █        output ████████\nagent : turn1 ██▸turn2 ███▸turn3 ████ (shared prefix)",
    formula: "classify by (prompt length, output length, prefix reuse, latency SLO)",
    example: "Agent traffic with 90% prefix reuse benefits hugely from KV-aware routing.",
    pitfall: "Benchmarking with one synthetic distribution and tuning for it.",
    q: "How should serving differ for RAG versus reasoning traffic?",
    a: "RAG: optimize prefill/TTFT (larger budget, prefill capacity, prefix caching of stable docs). Reasoning: optimize decode/KV (FP8 KV, speculation, more decode capacity).",
    prove: "Workload-shape report from three traces.",
    prereq: ["F8", "F10", "M3"]
  },
  {
    code: "S11", pillar: "S", title: "Structured output at speed (grammar masks)", week: 12,
    hook: "Constrained decoding is CPU work racing the GPU every step.",
    model: "A JSON schema, regex or grammar compiles into an automaton. At each step you compute which vocab tokens are allowed in the current state, build a bitmask over the whole vocabulary, and apply it to the logits before sampling. Checking all 128K tokens per step is far too slow. Fast engines (XGrammar, llguidance, Outlines) precompute context-independent masks per state, check only the context-dependent tokens at runtime, cache masks, and compute the next mask on CPU while the GPU runs the forward pass. Jump-forward appends text the grammar forces without sampling. Complications: one token can span several grammar symbols, and speculative decoding needs masks for every draft position.",
    diagram:
`GPU: [ forward step n ][ forward n+1 ]
CPU:   [ mask n+1 ]      [ mask n+2 ]   ← must finish before logits are ready
logits ─▶ apply bitmask (−∞ on banned) ─▶ sample`,
    formula: "bitmask bytes = vocab ÷ 8 per sequence per step  ·  need mask time < GPU step time (hidden by overlap)",
    example: "Vocab 128,256 → about 16 KB of mask per sequence. Batch 256 → about 4 MB of masks to build and upload every step, on the CPU.",
    pitfall: "Benchmarking structured output at batch 1 only. Mask cost scales with batch size and becomes the bottleneck at high concurrency.",
    q: "Why can structured output reduce throughput, and how do modern engines hide the cost?",
    a: "Per-sequence mask computation is CPU work on the critical path. Engines precompile grammars, cache context-independent masks, compute masks in parallel with the GPU forward, and jump-forward over forced tokens.",
    prove: "Benchmark vLLM with and without a JSON schema at batch 1/32/128; plot TPOT and CPU utilization.",
    prereq: ["F7", "H8"]
  },

  // ───────────────────────── Q — Numerics ─────────────────────────
  {
    code: "Q1", pillar: "Q", title: "Number formats", week: 8,
    hook: "Fewer bits = fewer bytes to move.",
    model: "FP32 (1-8-23). BF16 (1-8-7): FP32's range, less precision. FP16 (1-5-10): more precision, less range. FP8 E4M3 (max 448) for inference weights/activations; E5M2 has more range. INT8, INT4. FP4 E2M1 can only represent ±{0, 0.5, 1, 1.5, 2, 3, 4, 6}, so it needs scaling.",
    diagram: "sign │ exponent │ mantissa\nBF16: 1 │ 8 │ 7     FP16: 1 │ 5 │ 10     E4M3: 1 │ 4 │ 3",
    formula: "bytes/param: FP32 4 · BF16/FP16 2 · FP8/INT8 1 · INT4/FP4 0.5",
    example: "70B model: 140 GB in BF16, 70 GB in FP8, ~35–40 GB in 4-bit.",
    pitfall: "Using FP16 where activations exceed 65,504 → overflow; BF16 avoids that.",
    q: "Why do LLMs prefer BF16 over FP16?",
    a: "BF16 keeps FP32's exponent range, so large activations don't overflow; the lost mantissa precision rarely matters.",
    prove: "Bit-layout sketch and FP4 value table from memory.",
    prereq: []
  },
  {
    code: "Q2", pillar: "Q", title: "Weight-only vs weight + activation", week: 8,
    hook: "Weight-only speeds decode; W8A8 also speeds prefill.",
    model: "Weight-only quantization (W4A16: GPTQ, AWQ) stores low-bit weights and dequantizes inside the kernel → fewer bytes → faster memory-bound decode, but math stays FP16 so prefill barely improves. W8A8 (FP8 or INT8 SmoothQuant) uses low-precision tensor cores → faster compute-bound prefill too. Activation outliers make activation quantization hard; SmoothQuant moves the scale into the weights.",
    diagram: "W4A16: low-bit weights ─dequant─▶ FP16 math\nW8A8 : FP8 weights × FP8 activations ─▶ FP8 tensor cores",
    formula: "decode speedup ≈ bytes ratio; prefill speedup ≈ FLOPs ratio",
    example: "FP8 on H100 has ~2× the dense FLOPs of BF16.",
    pitfall: "Expecting AWQ INT4 to speed up a prefill-heavy RAG workload.",
    q: "Your traffic is RAG (long prompts). Which quantization helps TTFT?",
    a: "W8A8 / FP8 (activation quantization) because prefill is compute-bound; weight-only mostly helps decode.",
    prove: "Comparison table: FP16 vs AWQ vs FP8 on prefill and decode.",
    prereq: ["Q1", "F6"]
  },
  {
    code: "Q3", pillar: "Q", title: "Block / micro scaling (MXFP4, NVFP4)", week: 13,
    hook: "One scale per small block keeps 4-bit usable.",
    model: "One scale for a whole tensor fails at 4 bits because outliers stretch the range. Give each small block its own scale. MXFP4 (OCP standard): blocks of 32 FP4 values sharing a power-of-two E8M0 scale. NVFP4: blocks of 16 with an FP8 E4M3 scale plus a per-tensor FP32 scale — more accurate. Native on Blackwell.",
    diagram: "[ s₀ | 16 × FP4 ][ s₁ | 16 × FP4 ][ s₂ | 16 × FP4 ] …",
    formula: "x ≈ q × s_block (× s_tensor)\nbits/value: MXFP4 = 4 + 8/32 = 4.25; NVFP4 = 4 + 8/16 = 4.5",
    example: "A 70B model in NVFP4 ≈ 70e9 × 4.5 / 8 ≈ 39 GB.",
    pitfall: "Forgetting the scale overhead when estimating memory.",
    q: "Why does NVFP4 use smaller blocks and FP8 scales?",
    a: "Smaller blocks adapt to local outliers, and FP8 scales are finer-grained than power-of-two scales, so quantization error is lower.",
    prove: "Quantize/dequantize code with error measurement.",
    prereq: ["Q1"]
  },
  {
    code: "Q4", pillar: "Q", title: "Quality validation", week: 14,
    hook: "Speed without accuracy is a bug.",
    model: "Layers of evidence: perplexity on held-out text (fast, sensitive), task evals (MMLU, GSM8K, HumanEval, long-context) via lm-evaluation-harness, diff tests against the FP16 reference (top-1 agreement, KL divergence of logits), then A/B on real traffic. Check long-context and reasoning separately — they degrade first.",
    diagram: "perplexity ─▶ task evals ─▶ logit diff vs FP16 ─▶ canary on real traffic",
    formula: "Δ = metric_quant − metric_FP16 (report with confidence intervals)",
    example: "Accept FP8 if accuracy drop < 0.5 points on your task suite.",
    pitfall: "Testing only short prompts and perplexity.",
    q: "Why can perplexity look fine while the quantized model fails users?",
    a: "Perplexity averages over easy tokens; reasoning chains, long contexts and rare tokens degrade first. Use task evals and real-traffic checks.",
    prove: "Eval harness comparing three precisions.",
    prereq: ["Q2"]
  },
  {
    code: "Q5", pillar: "Q", title: "Choosing a precision", week: 14,
    hook: "Choose the format by the bottleneck.",
    model: "Low-batch, decode-bound → weight-only 4-bit. High-throughput, compute-bound → FP8 W8A8 (Hopper) or FP4 (Blackwell). KV-capacity-bound → FP8 KV. Quality-critical → FP8 is the safest step down. Always confirm with Q4.",
    diagram:
`bottleneck?
 ├─ weight bandwidth (small batch) → W4A16 (AWQ/GPTQ)
 ├─ compute (large batch / prefill) → FP8 W8A8 / NVFP4
 └─ KV capacity                     → FP8 KV cache`,
    formula: "pick the format that shrinks the dominant cost: bytes or FLOPs",
    example: "Edge chatbot, batch 1 → INT4 weights. Cloud RAG service → FP8.",
    pitfall: "Applying one precision everywhere without checking the bottleneck.",
    q: "A batch-1 edge assistant and a high-throughput cloud API — which formats?",
    a: "Edge: 4-bit weight-only (bandwidth-bound). Cloud: FP8 weights + activations (compute-bound), plus FP8 KV if capacity-limited.",
    prove: "Decision flowchart backed by your benchmark numbers.",
    prereq: ["Q2", "Q4", "H3"]
  },

  // ───────────────────────── K — Kernels & Compilers ─────────────────────────
  {
    code: "K1", pillar: "K", title: "GEMM tiling", week: 11,
    hook: "Reuse data from shared memory and registers.",
    model: "A naive matmul makes every output element read a full row and column from HBM — very low arithmetic intensity. Tiling loads a tile of A and a tile of B into shared memory once, then every thread reuses them many times; register tiles add more reuse; tensor-core MMA instructions do the math; double buffering overlaps the next load with current math.",
    diagram:
`for each K-tile:
   load A-tile, B-tile → shared memory   (overlap with previous math)
   each warp: MMA on its sub-tile → accumulate in registers
store C-tile`,
    formula: "GEMM FLOPs = 2·M·N·K; a T×T tile reuses each loaded element ~T times",
    example: "A good tiled CUDA GEMM reaches 50–80% of cuBLAS; cuBLAS itself ~70–80% of peak.",
    pitfall: "Bank conflicts and uncoalesced loads when filling shared memory.",
    q: "Why does tiling increase arithmetic intensity?",
    a: "Each element loaded from HBM into shared memory is used by many multiply-adds instead of one, so FLOPs per HBM byte rise.",
    prove: "Tiled GEMM in CUDA compared with cuBLAS.",
    prereq: ["H1", "H4", "H5"]
  },
  {
    code: "K2", pillar: "K", title: "FlashAttention", week: 12,
    hook: "Never write the T×T score matrix to HBM.",
    model: "Standard attention writes the full score matrix and its softmax to HBM: O(T²) memory and very memory-bound. FlashAttention tiles Q, K and V into on-chip memory and uses online softmax — a running max and running sum that rescale the partial output when a new max appears. Results are exact, memory is O(T). FA2 improved parallelism; FA3 uses Hopper async copies, warp specialization and FP8.",
    diagram:
`for each K/V block:
   s = q·kᵀ                     (on chip)
   m' = max(m, max(s))
   l  = l·e^(m−m') + Σ e^(s−m')
   O  = O·e^(m−m') + Σ e^(s−m')·v
   m  = m'
output = O / l`,
    formula: "online softmax: rescale old sums by e^(m_old − m_new)",
    example: "At T = 32K, the score matrix per head would be 32K × 32K × 2 B = 2 GiB.",
    pitfall: "Thinking it's an approximation — it computes exact attention.",
    q: "Why is FlashAttention faster even though it does the same FLOPs?",
    a: "It avoids reading and writing the T×T matrix to HBM; attention was memory-bound, so cutting bytes moved is what speeds it up.",
    prove: "Explain and implement online softmax; compare naive vs tiled attention.",
    prereq: ["F3", "K1"]
  },
  {
    code: "K3", pillar: "K", title: "Decode & paged attention kernels", week: 13,
    hook: "Gather KV blocks through the block table.",
    model: "In decode each sequence has one query token but a long KV history, so the kernel is memory-bound and one query per head doesn't fill the GPU. Split the KV sequence across thread blocks (flash-decoding / split-K), compute partial softmax results, then reduce. Paged kernels read KV through the block table. FlashInfer adds ragged/paged layouts and cascade attention for shared prefixes.",
    diagram: "q ─▶ [KV blocks 0–31] [32–63] [64–95] … (parallel) ─▶ reduce partial (m, l, O)",
    formula: "bytes per decode step (attention) ≈ batch × context × KV bytes/token",
    example: "64 sequences × 4K tokens × 128 KiB = 32 GiB read per step → ~10 ms at 3.35 TB/s.",
    pitfall: "Parallelizing only over batch × heads — too few thread blocks for long contexts.",
    q: "Why split the KV sequence across thread blocks in decode?",
    a: "With one query token there's too little parallel work per head; splitting the sequence uses all SMs, and partial results are merged with the online-softmax rule.",
    prove: "Simple paged decode-attention kernel with a correctness test.",
    prereq: ["K2", "M2"]
  },
  {
    code: "K4", pillar: "K", title: "Kernel fusion", week: 12,
    hook: "Fewer launches, fewer round trips to memory.",
    model: "Every unfused elementwise operation reads and writes the whole tensor to HBM. Fusing residual add + RMSNorm, SiLU × multiply, bias, and quantize/dequantize into neighbouring kernels saves bandwidth and launch overhead.",
    diagram: "unfused: HBM→add→HBM→norm→HBM→quant→HBM\nfused  : HBM→[add+norm+quant]→HBM",
    formula: "bytes saved ≈ (n_ops − 1) × 2 × tensor bytes",
    example: "Fusing add + RMSNorm removes one full write and one full read of the hidden state per layer.",
    pitfall: "Fusing compute-bound ops where it adds register pressure and lowers occupancy.",
    q: "Why does fusion help memory-bound operations most?",
    a: "Their cost is bytes moved; fusion keeps intermediates in registers/shared memory, removing HBM traffic.",
    prove: "Before/after profile of a fused kernel.",
    prereq: ["H1", "H6"]
  },
  {
    code: "K5", pillar: "K", title: "Triton language", week: 11,
    hook: "Write block-level kernels in Python; the compiler does the threads.",
    model: "OpenAI Triton lets you program at the level of blocks of data. The compiler handles thread mapping, shared memory, coalescing and some pipelining. Autotune explores block sizes. It runs on NVIDIA and AMD, and PyTorch Inductor and vLLM generate or use Triton kernels heavily.",
    diagram: "@triton.jit → block program → Triton IR → LLVM/PTX (or AMDGPU)",
    formula: "program_id → block offsets → tl.load / compute / tl.store with masks",
    example: "A fused softmax in ~30 lines that matches PyTorch speed.",
    pitfall: "Confusing it with Triton Inference Server — a completely different product.",
    q: "Why is the Triton language strategically valuable?",
    a: "It's productive and portable across GPU vendors, and it's what compilers and serving engines increasingly generate and use.",
    prove: "Fused softmax and RMSNorm in Triton with benchmarks.",
    prereq: ["K1"]
  },
  {
    code: "K6", pillar: "K", title: "CUTLASS & CuTe", week: 18,
    hook: "NVIDIA's C++ template building blocks for fast kernels.",
    model: "CUTLASS is a C++ template library for GEMMs and convolutions. CuTe describes data and thread layouts as (shape, stride) algebra so tiling and partitioning compose cleanly. FlashAttention-3 and many production kernels are built with it — your C++ template skills apply directly.",
    diagram: "Layout = Shape : Stride   e.g. (4,8):(8,1) = row-major 4×8",
    formula: "index = Σ coord_i × stride_i",
    example: "Read and run one CUTLASS Hopper GEMM example.",
    pitfall: "Starting here before understanding plain tiled GEMM (K1).",
    q: "What problem does CuTe's layout algebra solve?",
    a: "It describes how data tiles map to threads and memory in a composable way, avoiding hand-written index arithmetic for complex tilings.",
    prove: "Annotated walk-through of one CUTLASS example.",
    prereq: ["K1", "X1"]
  },
  {
    code: "K7", pillar: "K", title: "Graph compilers", week: 17,
    hook: "Capture → optimize → generate code.",
    model: "torch.compile: Dynamo captures Python into a graph; Inductor fuses ops and generates Triton/C++. Others: TensorRT, XLA, TVM, and MLIR (infrastructure for building compilers with dialects). They automate fusion, layout choice and scheduling.",
    diagram: "PyTorch code ─▶ graph capture ─▶ fusion/layout passes ─▶ codegen ─▶ kernels",
    formula: "speedup comes mainly from fusion + fewer launches + better layouts",
    example: "torch.compile on a small model reduces kernel count noticeably.",
    pitfall: "Graph breaks and recompilation on dynamic shapes erase the gains.",
    q: "What are graph breaks and why do they matter?",
    a: "Points where the compiler can't capture code (e.g., data-dependent Python), splitting the graph and limiting fusion; dynamic shapes can trigger recompiles.",
    prove: "Compile a model and compare profiles.",
    prereq: ["K4"]
  },
  {
    code: "K8", pillar: "K", title: "Python ↔ C++ ↔ CUDA boundary", week: 12,
    hook: "Custom ops are where C++ engineers add value.",
    model: "PyTorch custom ops (TORCH_LIBRARY) or pybind11 expose C++/CUDA to Python. A tensor has dtype, device, shape and strides — check contiguity. Launch on the current CUDA stream and avoid implicit synchronization. at::Tensor reference counting manages ownership.",
    diagram: "Python ─▶ torch.ops.my.op ─▶ C++ dispatcher ─▶ CUDA kernel (current stream)",
    formula: "element offset = Σ index_i × stride_i",
    example: "A non-contiguous transposed view passed to a kernel that assumes row-major → wrong results.",
    pitfall: "Launching on the default stream and silently serializing with other work.",
    q: "Name three checks every custom CUDA op should perform.",
    a: "Device (on CUDA), dtype (expected type), and layout (contiguous or stride-aware) — plus using the current stream.",
    prove: "PyTorch custom op wrapping your kernel, with tests.",
    prereq: ["X1"]
  },

  // ───────────────────────── D — Distributed ─────────────────────────
  {
    code: "D1", pillar: "D", title: "Parallelism types", week: 8,
    hook: "Split data, tensors, layers, experts, or the sequence.",
    model: "DP: full replicas, each handling different requests. TP: split each weight matrix across GPUs (all-reduce every layer). PP: split layers into stages (adds latency, bubbles). EP: different experts on different GPUs (all-to-all). CP/SP: split a long sequence across GPUs for long-context prefill.",
    diagram:
`DP : [model][model][model]
TP : [W₀|W₁|W₂|W₃] per layer
PP : [L1–20]─▶[L21–40]─▶[L41–60]
EP : [E0–31][E32–63][E64–95][E96–127]`,
    formula: "GPUs = TP × PP × DP (EP usually reuses the DP×TP ranks for experts)",
    example: "TP=4 × DP=2 = 8 GPUs serving two replicas.",
    pitfall: "Using PP for latency-sensitive serving when TP fits inside a node.",
    q: "Which parallelism adds latency and which adds communication per layer?",
    a: "PP adds pipeline latency; TP adds all-reduces every layer; EP adds all-to-all per MoE layer.",
    prove: "Diagram all five from memory.",
    prereq: ["H9"]
  },
  {
    code: "D2", pillar: "D", title: "Collectives", week: 14,
    hook: "All-reduce for TP, all-to-all for EP.",
    model: "All-reduce sums tensors across GPUs (TP uses two per transformer layer). All-gather and reduce-scatter are its halves. All-to-all exchanges different data with every peer (MoE dispatch/combine). NCCL implements ring and tree algorithms.",
    diagram: "ring all-reduce: GPU0 → GPU1 → GPU2 → GPU3 → GPU0 (reduce-scatter, then all-gather)",
    formula: "ring all-reduce bytes sent per GPU ≈ 2 × (N−1)/N × message size",
    example: "TP=8, hidden 8,192, 64 tokens, BF16 → 1 MiB per all-reduce × 2 × 80 layers per step.",
    pitfall: "Ignoring latency: small all-reduces in decode are latency-bound, not bandwidth-bound.",
    q: "Why can TP hurt decode latency more than prefill?",
    a: "Decode all-reduces are small and latency-dominated, repeated every layer every step; prefill messages are large and amortize latency.",
    prove: "Measure all-reduce time vs message size.",
    prereq: ["D1"]
  },
  {
    code: "D3", pillar: "D", title: "Sizing a deployment", week: 8,
    hook: "Smallest TP that fits plus KV headroom, then scale with DP.",
    model: "Pick the smallest TP whose GPUs hold weights plus enough KV for the target concurrency. Keep TP inside the NVLink domain. Scale out with DP replicas. Use PP only when the model can't fit in one node. For MoE: TP/DP for attention, EP for experts.",
    diagram: "fit weights + KV? ─no─▶ TP×2 ─▶ … ─yes─▶ add DP replicas for throughput",
    formula: "KV room = TP × GPU mem × util − weights − overhead",
    example: "70B FP16 (140 GB): TP=2 leaves ~4 GB for KV (unusable); TP=4 leaves ~148 GB. In FP8 (70 GB), TP=2 leaves ~74 GB.",
    pitfall: "Maximizing TP: more communication, less throughput per GPU.",
    q: "Why is TP=8 for a 70B model often worse than 2 × (TP=4)?",
    a: "TP=8 adds communication and lowers per-GPU efficiency; two TP=4 replicas both fit with KV room and double independent throughput.",
    prove: "Sizing exercise for three models on H100s.",
    prereq: ["D1", "M7"]
  },
  {
    code: "D4", pillar: "D", title: "Prefill/decode disaggregation", week: 15,
    hook: "Separate GPU pools for prefill and decode.",
    model: "Prefill workers compute the prompt's KV and ship it (via NIXL/RDMA) to decode workers. Prefill bursts no longer stall running decodes, and each pool is tuned separately (TP size, batch). Costs: KV transfer bandwidth and system complexity. Best for long prompts with strict TPOT SLOs.",
    diagram: "request ─▶ prefill pool ─(KV via RDMA)─▶ decode pool ─▶ stream tokens",
    formula: "worth it if interference cost > KV transfer cost + extra complexity",
    example: "Reported: DistServe up to 7.4× goodput; Red Hat 25–40% cost reduction on chat/RAG; typical ratio 1:3–1:5 prefill:decode.",
    pitfall: "Disaggregating small models, short prompts or low-load services where it only adds overhead.",
    q: "When is P/D disaggregation not worth it?",
    a: "Short prompts, low load, small models, or no fast interconnect — transfer and complexity cost more than the interference saved.",
    prove: "Simulator comparing co-located vs disaggregated goodput.",
    prereq: ["F6", "M5", "H9"]
  },
  {
    code: "D5", pillar: "D", title: "KV-aware routing", week: 15,
    hook: "Send each request to the warmest cache.",
    model: "A router scores replicas by expected prefix-cache hit and current load (queue length, KV usage), and keeps session affinity for multi-turn chats and agents. Examples: llm-d inference scheduler (Kubernetes Gateway API Inference Extension), NVIDIA Dynamo KV router.",
    diagram: "request ─▶ router: score = w₁·prefix_hit − w₂·load ─▶ best replica",
    formula: "score = α × expected cached tokens − β × queue/KV load",
    example: "Reported up to 57× faster TTFT under heavy prefix reuse (llm-d).",
    pitfall: "Hot-spotting: everyone routed to one warm replica. Balance hit rate against load.",
    q: "Why is round-robin bad for agent traffic?",
    a: "It scatters each session's turns across replicas, so prefixes are recomputed everywhere instead of reused on one.",
    prove: "Router simulation measuring hit rate and TTFT.",
    prereq: ["M3", "S10"]
  },
  {
    code: "D6", pillar: "D", title: "MoE serving & expert parallelism", week: 15,
    hook: "Hot experts set the tail latency.",
    model: "EP places experts on different GPUs. Each token is dispatched via all-to-all to its experts and combined back. Routing is uneven, so the GPU with the most popular experts sets the step time. Fixes: replicate hot experts (EPLB), capacity limits, optimized all-to-all (DeepEP), wide EP with data-parallel attention.",
    diagram: "tokens ─all-to-all─▶ [E0][E1 🔥][E2][E3] ─all-to-all─▶ combine",
    formula: "step time ≈ max over GPUs (expert compute + communication)",
    example: "One expert getting 3× the average load makes its GPU 3× slower — everyone waits.",
    pitfall: "Assuming balanced routing because training used a balancing loss.",
    q: "How do you mitigate hot experts?",
    a: "Replicate hot experts across GPUs (EPLB), cap capacity per expert, rebalance placement from routing statistics.",
    prove: "Imbalance simulation with and without replication.",
    prereq: ["F9", "D2"]
  },
  {
    code: "D7", pillar: "D", title: "Autoscaling", week: 16,
    hook: "Scale on queue and KV usage, not CPU.",
    model: "Scale on signals that predict SLO violations: queue length, KV utilization, TTFT/TPOT p95, tokens/s. Cold starts are slow (tens of GB of weights), so keep warm pools and use fast loading (safetensors, mmap, streaming loaders). Scale prefill and decode pools separately in disaggregated setups.",
    diagram: "metrics ─▶ autoscaler ─▶ +/- replicas (warm pool absorbs spikes)",
    formula: "replicas needed = demand tokens/s ÷ tokens/s per replica at SLO",
    example: "Prefill pool scales with arrival rate; decode pool with active sessions.",
    pitfall: "Scaling on GPU utilization — it's near 100% whether you meet SLO or not.",
    q: "Why is GPU utilization a poor autoscaling signal?",
    a: "Busy GPUs can be meeting or missing SLOs; queue length, KV pressure and latency percentiles show when users suffer.",
    prove: "Autoscaling policy simulated on a bursty trace.",
    prereq: ["P1", "P6"]
  },
  {
    code: "D8", pillar: "D", title: "Failure handling", week: 15,
    hook: "Lose a worker → lose its KV.",
    model: "A GPU or node failure kills in-flight requests and their in-memory KV. Retry on another replica (re-prefill); resuming a stream mid-way is hard. Detect failures with health checks, Xid error monitoring and NCCL watchdog timeouts. A TP group fails as a unit. Drain before maintenance.",
    diagram: "worker fails ─▶ detect ─▶ mark unhealthy ─▶ retry requests elsewhere ─▶ replace",
    formula: "blast radius = requests on the failed TP group",
    example: "An NCCL hang freezes all 8 TP ranks until a watchdog kills them.",
    pitfall: "No timeouts on collectives → silent hangs.",
    q: "What happens to a TP=8 replica when one GPU dies?",
    a: "The whole replica stops (collectives can't complete); its requests are retried elsewhere and the group is restarted.",
    prove: "Failure drill: kill a worker and measure recovery.",
    prereq: ["D1"]
  },
  {
    code: "D9", pillar: "D", title: "Context parallelism (very long prompts)", week: 14,
    hook: "Split the sequence, not the weights.",
    model: "With 128K–1M-token prompts, prefill attention is O(T²) and the KV may not fit on one GPU. Context (sequence) parallelism splits the tokens across GPUs. In ring attention, each GPU keeps its queries while K/V blocks circulate around the ring, merged with online softmax (the same math as FlashAttention), with communication overlapped with compute. Because of the causal mask, later chunks do more work, so use zig-zag assignment (each GPU gets one early and one late chunk). In decode, KV is sharded by position: each GPU computes a partial attention, and the partials are combined with a log-sum-exp reduction. CP combines with TP and with P/D disaggregation (long prefills on a CP group).",
    diagram:
`GPU0 Q0 ◀─ K/V blocks rotate ─▶ GPU1 Q1
  ▲                               │
GPU3 Q3 ◀────────────────────── GPU2 Q2
zig-zag: GPU0 gets chunks {0, 7}, GPU1 {1, 6}, …`,
    formula: "per-GPU attention FLOPs ≈ total ÷ CP (if balanced)  ·  KV per GPU ≈ KV_total ÷ CP",
    example: "A 1M-token prompt on Llama-3-8B needs 128 KiB × 1M ≈ 122 GiB of KV, which doesn't fit on one 80 GB GPU. With CP = 4, it's about 31 GiB per GPU.",
    pitfall: "Contiguous chunks under a causal mask. The GPU holding the last chunk does far more work than the first, so everyone waits for it.",
    q: "Why do ring-attention implementations use zig-zag chunk assignment?",
    a: "Under a causal mask, later tokens attend to more keys, so contiguous chunks leave the last rank with most of the work. Pairing an early and a late chunk on each rank balances compute.",
    prove: "A NumPy ring-attention simulation that matches full attention within 1e-5 and prints per-rank FLOPs for contiguous vs zig-zag chunking.",
    prereq: ["K2", "D1", "F12"]
  },

  // ───────────────────────── P — Production ─────────────────────────
  {
    code: "P1", pillar: "P", title: "SLOs & percentiles", week: 7,
    hook: "Users live in the p99.",
    model: "Define SLOs per traffic class (e.g., p95 TTFT < 500 ms, p95 TPOT < 50 ms). Use percentiles, not averages. Goodput = rate of requests that meet all SLOs. Error budgets decide how much risk you can take.",
    diagram: "latency distribution: p50 ▏ p95 ▏ p99 ▏ ← long tail",
    formula: "goodput = Σ requests meeting SLO ÷ time",
    example: "Average TTFT 200 ms can hide a p99 of 4 s.",
    pitfall: "One SLO for all traffic classes.",
    q: "Why use goodput instead of throughput when tuning?",
    a: "It only counts requests that met the SLO, so it penalizes configurations that look fast on average but fail users.",
    prove: "SLO dashboard for your benchmark runs.",
    prereq: ["F8"]
  },
  {
    code: "P2", pillar: "P", title: "Benchmark methodology", week: 7,
    hook: "Unreproducible numbers are opinions.",
    model: "Use a realistic fixed dataset (production length distributions), warm up, sweep concurrency or request rate (Poisson arrivals), report TTFT/TPOT/E2E p50/p95/p99, throughput and goodput, and record hardware, versions and flags. Repeat runs. Tools: vllm bench serve, GenAI-Perf, GuideLLM.",
    diagram: "dataset ─▶ warmup ─▶ sweep rate/concurrency ─▶ percentiles + goodput ─▶ report with versions",
    formula: "plot latency vs throughput; the knee is your operating point",
    example: "Compare your engine and vLLM on the same prompts, GPU and SLO.",
    pitfall: "Testing only concurrency 1, or fixed-length outputs that ignore EOS.",
    q: "Name four things every benchmark report must state.",
    a: "Hardware, software versions and flags, workload (length distributions, arrival pattern), and latency percentiles with throughput/goodput.",
    prove: "Benchmark harness with a reproducible report.",
    prereq: ["F8"]
  },
  {
    code: "P3", pillar: "P", title: "Observability", week: 16,
    hook: "Metrics, traces and logs for every request.",
    model: "Per-request traces (queue, prefill, decode time). Prometheus metrics: running/waiting requests, KV usage, TTFT and TPOT histograms, prefix hit rate, preemptions. GPU metrics via DCGM (SM activity, memory bandwidth, power). Logs with request IDs. Grafana dashboards and SLO-burn alerts.",
    diagram: "engine ─▶ Prometheus ─▶ Grafana  |  traces ─▶ OpenTelemetry  |  DCGM ─▶ GPU health",
    formula: "alert when SLO burn rate > threshold",
    example: "A rising preemption count predicts a TPOT regression.",
    pitfall: "Only GPU metrics, no per-request latency breakdown.",
    q: "Which three engine metrics would you watch first?",
    a: "Waiting-queue length, KV cache usage, and TTFT/TPOT p95 (plus preemptions).",
    prove: "Dashboard for your engine.",
    prereq: ["P1"]
  },
  {
    code: "P4", pillar: "P", title: "Containers & Kubernetes for GPUs", week: 15,
    hook: "Package once, schedule on GPUs.",
    model: "Containers need a CUDA runtime compatible with the host driver. The NVIDIA GPU Operator/device plugin exposes nvidia.com/gpu to Kubernetes. MIG splits A100/H100 into isolated slices. Cache weights on nodes (PVC or object store). Readiness probes must wait until weights load. Serving stacks: KServe, llm-d, Dynamo.",
    diagram: "image(CUDA + engine) ─▶ pod (nvidia.com/gpu: 1) ─▶ readiness after weights load",
    formula: "startup time ≈ image pull + weight load + graph capture",
    example: "Loading 140 GB at 2 GB/s takes 70 s — warm pools matter.",
    pitfall: "Liveness probes that kill pods while weights are still loading.",
    q: "Why do LLM pods need careful readiness probes?",
    a: "Startup includes loading tens of GB and capturing graphs; routing traffic early fails requests, and liveness probes may kill the pod mid-load.",
    prove: "Containerized engine deployed with metrics.",
    prereq: []
  },
  {
    code: "P5", pillar: "P", title: "Cost engineering", week: 16,
    hook: "Cost per token is the product.",
    model: "Track $/million tokens, tokens/s per GPU at SLO, and tokens per joule. Levers: larger batches, quantization, speculative decoding, prefix caching, right-sized GPUs, disaggregation, spot capacity for offline work.",
    diagram: "$/GPU-hour ─▶ ÷ tokens/hour at SLO ─▶ $/M tokens",
    formula: "$/M tokens = $/GPU-hour ÷ (tokens/s × 3,600) × 1,000,000",
    example: "$3/hour at 2,500 tok/s → 3 ÷ 9,000,000 × 1e6 ≈ $0.33 per M tokens.",
    pitfall: "Using peak throughput instead of throughput at your SLO.",
    q: "Your output throughput doubles at the same SLO. What happens to cost?",
    a: "Cost per token halves — throughput at SLO is the denominator.",
    prove: "Cost model sheet for a realistic workload.",
    prereq: ["F8", "P1"]
  },
  {
    code: "P6", pillar: "P", title: "Capacity planning", week: 16,
    hook: "Plan from the workload's shape.",
    model: "Measure sustainable tokens/s per GPU at your SLO with your length distribution. Demand = arrivals × output tokens (and prompt tokens for prefill). GPUs = demand ÷ per-GPU rate × headroom. Little's law gives concurrency, which must fit in KV memory.",
    diagram: "arrivals × lengths ─▶ demand ─▶ ÷ per-GPU rate at SLO ─▶ × headroom ─▶ GPUs",
    formula: "concurrency = arrival rate × E2E latency (Little's law)\nGPUs = demand ÷ rate per GPU × 1.3",
    example: "20 req/s × 10 s = 200 concurrent sessions; check they fit in KV.",
    pitfall: "Planning for the average hour instead of the peak.",
    q: "How do you check that a plan fits in memory?",
    a: "Use Little's law to get concurrent sessions, multiply by average context × KV bytes/token, and compare with the KV pool per replica.",
    prove: "Capacity calculator for a peak-hour scenario.",
    prereq: ["P5", "M1"]
  },
  {
    code: "P7", pillar: "P", title: "Reliability & multi-tenancy", week: 16,
    hook: "Isolate noisy neighbours.",
    model: "Rate limits on requests and tokens per minute per tenant, quotas, priority classes, fair scheduling, max_tokens caps, timeouts, circuit breakers, and load shedding (drop low priority first). Strong isolation with separate pools or MIG.",
    diagram: "tenant ─▶ rate limit ─▶ priority queue ─▶ fair scheduler ─▶ engine",
    formula: "token-bucket: refill r tokens/s, burst b",
    example: "One tenant's 100K-token batch jobs shouldn't raise everyone's TTFT.",
    pitfall: "Limiting only requests/s while one request can ask for 100K tokens.",
    q: "Why rate-limit tokens rather than requests?",
    a: "Request cost varies hugely with prompt and output length; tokens measure actual GPU work.",
    prove: "Overload drill with two tenants.",
    prereq: ["S5"]
  },
  {
    code: "P8", pillar: "P", title: "Safe rollout", week: 15,
    hook: "Change models and engines without breaking users.",
    model: "Every new model, engine, kernel or quantization goes through: offline eval gate (quality + performance) → shadow traffic → canary (1–5%) comparing SLOs and quality → progressive rollout → tested rollback. Pin versions of engine, CUDA, driver and kernels.",
    diagram: "eval gate ─▶ shadow ─▶ canary 1% ─▶ 25% ─▶ 100%   (rollback at every step)",
    formula: "promote only if Δquality ≥ −ε and SLOs hold",
    example: "An FP8 kernel upgrade passes perplexity but fails a JSON-format eval — caught at the gate.",
    pitfall: "Upgrading engine and model together, so you can't tell which caused a regression.",
    q: "Why change one thing per rollout?",
    a: "So any regression has one cause and rollback is clean.",
    prove: "Rollout checklist used on your own upgrade.",
    prereq: ["Q4", "P1"]
  },

  // ───────────────────────── E — Edge ─────────────────────────
  {
    code: "E1", pillar: "E", title: "Edge SoCs", week: 11,
    hook: "Unified memory, tight power budget.",
    model: "CPU and GPU share one memory pool. Power is limited (7–25 W), so thermals and power modes change performance. Jetson Orin Nano 8 GB: Ampere GPU, ~68 GB/s (102 GB/s in Super mode). The decode ceiling rule still applies.",
    diagram: "[CPU] ─┐\n       ├─ shared LPDDR5 (~68–102 GB/s)\n[GPU] ─┘",
    formula: "tok/s ≤ memory BW ÷ model bytes",
    example: "1B FP16 (2 GB) on 68 GB/s → ≤ 34 tok/s. 3B INT4 (~1.8 GB) → ≤ ~38 tok/s.",
    pitfall: "Forgetting the OS and other processes share the same memory.",
    q: "Predict the max batch-1 decode speed for a 1B FP16 model on Orin Nano Super.",
    a: "≈ 102 GB/s ÷ 2 GB ≈ 50 tok/s upper bound; expect ~60–80% of that.",
    prove: "Measured vs predicted tok/s on your Orin.",
    prereq: ["H2"]
  },
  {
    code: "E2", pillar: "E", title: "Edge runtimes", week: 18,
    hook: "Pick the runtime by hardware and model support.",
    model: "TensorRT / TensorRT-LLM for NVIDIA; llama.cpp (GGUF, CUDA backend works on Jetson); ONNX Runtime with CUDA/TensorRT execution providers; ExecuTorch for mobile; MLC-LLM (TVM-based). Compare by model support, quantization formats, speed and integration effort.",
    diagram: "model ─▶ convert (GGUF / ONNX / TRT engine) ─▶ runtime ─▶ device",
    formula: "decision = f(hardware, model architecture, quant format, latency target)",
    example: "Same 1B model in llama.cpp Q4_K_M and TensorRT FP16 on Orin.",
    pitfall: "Choosing a runtime that lacks support for your model's architecture.",
    q: "Why is llama.cpp popular on the edge?",
    a: "Pure C/C++, many backends, efficient 4-bit GGUF formats, mmap loading and broad model support.",
    prove: "Same model benchmarked in two runtimes.",
    prereq: ["E1"]
  },
  {
    code: "E3", pillar: "E", title: "Memory-constrained serving", week: 13,
    hook: "Every megabyte counts.",
    model: "Use 4-bit weights (e.g., Q4_K_M), smaller contexts, quantized KV, mmap'd weights, batch 1 or tiny batches, and avoid swapping. Budget for the OS, camera pipelines and other apps sharing memory.",
    diagram: "8 GB = OS + apps + weights + KV + runtime buffers",
    formula: "fits if weights + KV(context) + runtime < free memory",
    example: "3B Q4 (~1.8 GB) + 4K KV comfortably fits in 8 GB; 8B Q4 (~4.7 GB) is tight.",
    pitfall: "Testing with nothing else running, then crashing in the real product.",
    q: "List three ways to fit a model into 8 GB.",
    a: "4-bit weights, shorter context / quantized KV, and mmap loading with a minimal runtime footprint.",
    prove: "Fit and run a model on the 8 GB Orin with headroom measured.",
    prereq: ["E1", "M1"]
  },
  {
    code: "E4", pillar: "E", title: "Power & performance", week: 18,
    hook: "Tokens per joule is the edge metric.",
    model: "Measure power with tegrastats; set power modes with nvpmodel and clocks with jetson_clocks. Sustained performance under thermal limits can be lower than burst performance.",
    diagram: "power mode ↑ → tok/s ↑, but tokens/joule may ↓",
    formula: "tokens per joule = tokens/s ÷ watts",
    example: "20 tok/s at 10 W = 2 tokens/J.",
    pitfall: "Reporting the first 10 seconds before thermal throttling.",
    q: "Why measure sustained instead of peak edge performance?",
    a: "Devices throttle under heat; users experience sustained performance.",
    prove: "Power-vs-speed chart across power modes.",
    prereq: ["E1"]
  },

  // ───────────────────────── A — Adjacent Workloads ─────────────────────────
  {
    code: "A1", pillar: "A", title: "Agents & tool calling", week: 10,
    hook: "Multi-turn plus tool pauses is a prefix-reuse problem.",
    model: "An agent loops: LLM → tool call → tool result → LLM. Context grows every turn, and turns share a prefix. During tool pauses the KV sits idle (keep, offload or drop?). Tool calls need fast structured JSON output.",
    diagram: "turn1 [sys+task] ─▶ tool ─▶ turn2 [sys+task+result1] ─▶ tool ─▶ turn3 …",
    formula: "prefill saved per turn ≈ previous context length (if cached)",
    example: "10 turns with 3K shared tokens: without caching you prefill ~30K tokens; with caching ~3K plus the new parts.",
    pitfall: "Evicting an agent's KV during a 2-second tool call.",
    q: "Which serving features matter most for agent traffic?",
    a: "Prefix caching, session-affinity routing, KV retention/offload across tool pauses, and fast structured output.",
    prove: "Replay an agent trace against your engine.",
    prereq: ["M3", "F7"]
  },
  {
    code: "A2", pillar: "A", title: "RAG workloads", week: 10,
    hook: "Long prompts, short answers — prefill-heavy.",
    model: "Retrieval inserts 2–8K tokens of documents into the prompt, and answers are short. TTFT dominates. Put stable content (system prompt, common documents) first so prefix caching works. An embedding model must also be served.",
    diagram: "query ─▶ retrieve chunks ─▶ [system | docs | question] ─▶ short answer",
    formula: "TTFT ≈ queue + prefill(prompt tokens − cached tokens)",
    example: "6K-token prompts with 150-token answers: ~97% of tokens are prefill.",
    pitfall: "Putting the user question before the documents, breaking prefix reuse.",
    q: "How do you speed up RAG TTFT without new hardware?",
    a: "Prefix caching with stable ordering, FP8 for faster prefill, a tuned token budget, and fewer/shorter retrieved chunks.",
    prove: "RAG workload profile and TTFT experiment.",
    prereq: ["F6", "M3"]
  },
  {
    code: "A3", pillar: "A", title: "Multimodal serving", week: 12,
    hook: "Vision encoder + LLM; cache the encoder outputs.",
    model: "An image passes through a vision encoder (ViT) producing hundreds to thousands of tokens for the LLM. The encoder is compute-heavy. Cache encoder outputs by image hash. Image tokens inflate KV. Some systems disaggregate the encoder too (encode/prefill/decode).",
    diagram: "image ─▶ vision encoder ─▶ image tokens ─┐\ntext  ─▶ tokenizer ──────────────────────┴─▶ LLM",
    formula: "prompt tokens = text tokens + image tokens",
    example: "One high-resolution image can add 1,000–2,500 tokens.",
    pitfall: "Re-encoding the same image every turn.",
    q: "What extra cache does a multimodal server need?",
    a: "An encoder-output cache keyed by image hash, in addition to the KV prefix cache.",
    prove: "Serve one VLM and measure the encoder vs LLM split.",
    prereq: ["F6"]
  },
  {
    code: "A4", pillar: "A", title: "AI-assisted engineering", week: 1,
    hook: "Agents write code; you own measurement and correctness.",
    model: "Use coding agents for boilerplate, tests and reading unfamiliar code. Your value is hypotheses, measurements, correctness review and honest benchmarks. Never accept a performance claim without a measurement.",
    diagram: "hypothesis ─▶ agent drafts ─▶ you review ─▶ measure ─▶ accept or reject",
    formula: "trust = measured evidence, not generated text",
    example: "An agent 'optimizes' a kernel that turns out slower under Nsight — caught by measuring.",
    pitfall: "Letting the agent design the experiment and grade it.",
    q: "What stays your job when agents write the code?",
    a: "Defining what to measure, judging correctness, reading profiles, and making design trade-offs.",
    prove: "A short written workflow you actually follow.",
    prereq: []
  },
  {
    code: "A5", pillar: "A", title: "MCP (Model Context Protocol)", week: 10,
    hook: "A standard way for agents to call tools.",
    model: "MCP is a JSON-RPC protocol for exposing tools, resources and prompts to LLM applications. For an inference engineer it's useful for exposing engine metrics and benchmarks to agents, and for understanding tool-call traffic.",
    diagram: "LLM app (client) ─JSON-RPC─▶ MCP server ─▶ your tools/metrics",
    formula: "tools = name + JSON schema + handler",
    example: "An MCP tool 'get_engine_metrics' returning KV usage and queue depth.",
    pitfall: "Spending weeks on agent frameworks instead of serving.",
    q: "Why does an inference engineer need only light MCP knowledge?",
    a: "MCP shapes traffic (tool calls, multi-turn) that you serve; building agent apps is a separate role.",
    prove: "Tiny MCP server exposing your engine's metrics (optional).",
    prereq: ["A1"]
  },

  // ───────────────────────── X — C++ Craft ─────────────────────────
  {
    code: "X1", pillar: "X", title: "RAII for GPU resources", week: 10,
    hook: "Every cudaMalloc gets an owner.",
    model: "Wrap device memory, streams, events and graphs in move-only handles (unique_ptr with custom deleters). Check every CUDA call. Don't let exceptions cross C API boundaries.",
    diagram: "DeviceBuffer { ptr, size }  ~DeviceBuffer() → cudaFree(ptr)",
    formula: "move-only: delete copy constructor/assignment, implement move",
    example: "using DevPtr = std::unique_ptr<float, CudaFree>;",
    pitfall: "Freeing memory still used by an in-flight kernel on another stream.",
    q: "How do you free device memory safely with asynchronous kernels?",
    a: "Use stream-ordered allocation (cudaFreeAsync) or synchronize/record an event before freeing.",
    prove: "RAII wrappers used across your engine.",
    prereq: []
  },
  {
    code: "X2", pillar: "X", title: "Concurrency", week: 4,
    hook: "No locks on the hot path.",
    model: "Thread pools, MPMC queues, condition variables, std::atomic with acquire/release ordering. Avoid false sharing (64-byte cache lines). Keep the engine loop single-threaded with message passing where possible.",
    diagram: "API threads ─▶ lock-free queue ─▶ engine loop ─▶ output queue ─▶ streamers",
    formula: "release store → acquire load establishes happens-before",
    example: "The engine loop polls an input queue and never blocks on HTTP threads.",
    pitfall: "Two atomics on the same cache line updated by different threads.",
    q: "Why do serving engines often use a single-threaded core loop?",
    a: "Deterministic scheduling with no locks on hot state; concurrency happens at the edges via queues.",
    prove: "Async request queue between API and engine core.",
    prereq: []
  },
  {
    code: "X3", pillar: "X", title: "Allocators & pools", week: 10,
    hook: "A KV block pool is a fixed-size allocator.",
    model: "Arena/bump allocators for per-step scratch; free lists for fixed-size blocks; pinned host memory pools for fast transfers. The KV block manager is exactly a free-list allocator with reference counts.",
    diagram: "free list: [3]→[7]→[12]→…   allocate = pop, free = push",
    formula: "O(1) alloc/free for fixed-size blocks",
    example: "Per-step arena reset avoids thousands of small mallocs per second.",
    pitfall: "Allocating pinned memory per request — it is expensive.",
    q: "Why is a free list ideal for KV blocks?",
    a: "Blocks are the same size, so allocation and freeing are O(1) with no fragmentation.",
    prove: "Block pool with refcounts in your engine.",
    prereq: ["M2"]
  },
  {
    code: "X4", pillar: "X", title: "Build, test, sanitize", week: 9,
    hook: "Fast feedback keeps you fast.",
    model: "CMake targets, CTest, GoogleTest; sanitizers (ASan, UBSan, TSan) and compute-sanitizer for CUDA; Google Benchmark for microbenchmarks; clang-tidy.",
    diagram: "edit ─▶ build ─▶ unit tests ─▶ sanitizers ─▶ benchmarks",
    formula: "every bug fix gets a test",
    example: "compute-sanitizer catches an out-of-bounds read in a paged kernel.",
    pitfall: "Benchmarking debug builds.",
    q: "Which tool finds GPU out-of-bounds accesses?",
    a: "compute-sanitizer (memcheck).",
    prove: "CI-style script running tests and sanitizers.",
    prereq: []
  },
  {
    code: "X5", pillar: "X", title: "DSA for interviews", week: 9,
    hook: "The serving engine is full of classic structures.",
    model: "Heaps (priority scheduling), LRU (hash map + list; prefix-cache eviction), tries/radix trees (RadixAttention), intervals, graphs, two pointers, sliding windows. Practice medium problems with clear explanations.",
    diagram: "LRU: hash map ─▶ node in doubly-linked list (move to front on hit)",
    formula: "LRU get/put O(1)",
    example: "Implement an LRU cache for KV blocks.",
    pitfall: "Grinding hard puzzles instead of explaining trade-offs.",
    q: "Which data structure underlies SGLang's prefix cache?",
    a: "A radix tree (compressed trie) over token sequences.",
    prove: "30 medium problems with written explanations.",
    prereq: []
  },
  {
    code: "X6", pillar: "X", title: "Production Python: asyncio, GIL, processes", week: 5,
    hook: "Every engine's front door is Python — know where it blocks.",
    model: "Engines are Python (API server, scheduler) wrapped around C++/CUDA. asyncio is a single-threaded event loop, so any blocking call stalls every stream: tokenizing a huge prompt, sync HTTP, time.sleep, heavy JSON. The GIL means one thread runs Python bytecode at a time; C extensions and CUDA calls release it. Free-threaded Python (3.13t+) exists but the ecosystem is still catching up. Patterns: run_in_executor for blocking work; split API server and engine core into processes connected by ZeroMQ or shared memory (the vLLM V1 design); asyncio.Queue per stream for backpressure; client disconnect → task.cancel() → free its KV. Tools: py-spy (attach, no code change), cProfile, and asyncio debug mode (warns on slow callbacks).",
    diagram:
`client ─HTTP/SSE─▶ API process (asyncio: tokenize, detokenize, stream)
                         ▲ ZMQ / shm ▼
                  engine-core process (scheduler loop → GPU)`,
    formula: "event-loop lag = actual − scheduled callback time; keep it < ~1–5 ms",
    example: "Detokenizing 256 streams in the scheduler's loop at 50 µs each adds 12.8 ms per step, longer than a 10 ms decode step, so the GPU idles.",
    pitfall: "Using threads to parallelize pure-Python CPU work and expecting a speedup under the GIL.",
    q: "Why does vLLM V1 run the API server and the engine core as separate processes?",
    a: "So Python CPU work (HTTP, tokenization, detokenization, streaming) never blocks the scheduler loop that feeds the GPU. Separate processes don't share one GIL or event loop.",
    prove: "An async streaming server with a fake engine. Show py-spy flame graphs before and after moving detokenization off the loop.",
    prereq: ["X2", "S8"]
  },
  {
    code: "X7", pillar: "X", title: "PyTorch internals for inference", week: 6,
    hook: "Know what each line launches on the GPU.",
    model: "In eager mode every op goes through the dispatcher and launches a kernel, costing several µs of CPU each. A tensor is storage + shape + strides; views are free, and .contiguous() copies. CUDA is asynchronous: Python returns before the kernel finishes, and .item(), .cpu() or print force a sync. The caching allocator keeps freed blocks, so nvidia-smi shows reserved memory, not allocated. Useful tools: memory_summary, expandable_segments, inference_mode(). torch.compile (Dynamo → Inductor) fuses ops but recompiles on new shapes (handle with mark_dynamic or bucketing). CUDA graphs via torch.cuda.graph or mode=\"reduce-overhead\". torch.profiler with record_function exports a Chrome/Perfetto trace.",
    diagram:
`python op ─▶ dispatcher ─▶ kernel launch (~µs CPU) ─▶ GPU queue
.item() / .cpu() ─▶ ⏸ wait for GPU → CPU and GPU serialize`,
    formula: "eager decode CPU time ≈ ops/layer × layers × per-op overhead (e.g. 15 × 32 × 8 µs ≈ 3.8 ms)",
    example: "A hidden .item() in the decode loop syncs every step. The profiler shows the GPU idle while Python prepares the next step.",
    pitfall: "Timing GPU code with time.time() and no torch.cuda.synchronize() (or CUDA events) measures launch time, not execution time.",
    q: "nvidia-smi shows 70 GB used but torch.cuda.memory_allocated() says 40 GB. Why?",
    a: "The caching allocator has reserved extra memory (freed blocks kept for reuse, plus fragmentation), and nvidia-smi also counts the CUDA context and other libraries. Check memory_reserved() and memory_summary().",
    prove: "Profile an HF model's decode loop with torch.profiler. Find one sync and one launch-bound region, fix them with inference_mode + CUDA graphs, and report the speedup.",
    prereq: ["H6", "H7"]
  },

  // ───────────────────────── O — Ops & Platform ─────────────────────────
  {
    code: "O1", pillar: "O", title: "GPU software stack: driver, CUDA, NCCL", week: 6,
    hook: "The driver lives on the host; the toolkit ships with your app. Version mismatches are the #1 setup bug.",
    model: "The layers, bottom to top: the GPU itself; the kernel driver (nvidia.ko, host only); libcuda.so (ships with the driver); the CUDA runtime and libraries — cudart, cuBLAS, cuDNN, NCCL (ship inside your wheel or container); PyTorch or your engine. Rule: the host driver must be new enough for the CUDA version your app was built with; data-center GPUs also have forward-compat packages. Kernels must also be compiled for your GPU arch (sm_80 A100, sm_90 H100, sm_100 B200), otherwise you get 'no kernel image is available'. Day-one checks: nvidia-smi, nvidia-smi topo -m (NVLink/PCIe/NUMA), persistence mode, CPU/NUMA affinity, Fabric Manager on NVSwitch systems, DCGM for health.",
    diagram:
`your app / engine
torch (wheels bundle cudart, cuBLAS, NCCL)   ← in the image
──────────────────────────────────────────────
libcuda.so  (comes with driver)              ← mounted from host
nvidia.ko   (kernel driver)                  ← host only
GPU`,
    formula: "works if driver ≥ min_driver(CUDA toolkit) AND binary contains your sm_XX (or PTX to JIT)",
    example: "An image built on CUDA 12.8, run on a host with a CUDA-12.2-era driver, fails with 'CUDA driver version is insufficient'. Fix the host driver; don't add a driver to the image.",
    pitfall: "Reading 'CUDA Version: 12.4' in nvidia-smi as the installed toolkit. It is the newest CUDA the driver supports.",
    q: "nvidia-smi says 'CUDA Version 12.4'. Does that mean CUDA 12.4 is installed?",
    a: "No. It's the highest CUDA version the installed driver supports. The toolkit actually used is whatever your app, container or pip wheels ship (torch.version.cuda).",
    prove: "An 'environment fingerprint' script (driver, torch.version.cuda, NCCL version, GPU, clocks, topo -m, shm size) that every benchmark prints first.",
    prereq: ["H4"]
  },
  {
    code: "O2", pillar: "O", title: "Docker for GPU inference", week: 7,
    hook: "Image = code + CUDA userspace; weights and the driver stay outside.",
    model: "Containers are Linux namespaces (pid, net, mount) plus cgroups (CPU/memory limits), not VMs. The NVIDIA Container Toolkit injects driver libraries and device nodes at run time (--gpus all, or CDI). Base images: nvidia/cuda:*-runtime is small; -devel adds nvcc for building. A multi-stage build compiles in devel and ships runtime. Keep weights out of the image: mount a volume or download into a cache (HF_HOME) at start, so images stay small and models change without rebuilds. PyTorch/NCCL multi-process needs shared memory: --ipc=host or --shm-size=16g (the default 64 MB causes bus errors and hangs). Pin the base image digest and Python deps, run as non-root, add a health endpoint and a metrics port. Use docker compose for local stacks (engine + Prometheus + Grafana + load generator).",
    diagram:
`FROM nvidia/cuda:12.x-devel  AS build   # compile kernels / wheels
FROM nvidia/cuda:12.x-runtime           # copy artifacts only
docker run --gpus all --shm-size 16g \\
  -v /models:/models -p 8000:8000 my-engine`,
    formula: "cold start = image pull + container start + weight load + warmup / graph capture",
    example: "Baking a 16 GB model into a 9 GB engine image means every node pulls 25 GB on each scale-up and on every code change.",
    pitfall: "Leaving /dev/shm at its 64 MB default. TP > 1 or multi-process workers then crash with bus errors or hang in NCCL.",
    q: "Why shouldn't model weights be baked into the inference image?",
    a: "Huge images slow pulls and scale-up, every model change forces a rebuild and redeploy, and registries struggle with huge layers. Mount weights from a node cache or volume, or stream them from object storage, and keep images code-only.",
    prove: "A multi-stage Dockerfile for your engine (under half the naive size), a compose file with engine + Prometheus + Grafana + load generator, and a one-command README.",
    prereq: ["O1"]
  },
  {
    code: "O3", pillar: "O", title: "Kubernetes GPU scheduling (hands-on)", week: 17,
    hook: "K8s counts GPUs; you supply the topology sense.",
    model: "The NVIDIA GPU Operator installs the driver, container toolkit, device plugin, GPU feature discovery and DCGM exporter. Pods request nvidia.com/gpu: N (whole GPUs). Sharing options: MIG (hardware slices with isolated memory), time-slicing (no isolation), MPS. Use node labels and affinity to pick GPU types, and taints to keep CPU pods off GPU nodes. TP groups must fit in one pod on one NVLink node; multi-node serving uses LeaderWorkerSet or Ray. Add a startupProbe for long loads and gate readiness on warmup. Serving layers: KServe, llm-d (vLLM + Gateway API Inference Extension with KV-aware routing), NVIDIA Dynamo. Autoscale on queue depth or KV usage (KEDA / custom metrics), not CPU.",
    diagram:
`Gateway (KV-aware) ─▶ Service ─▶ Pod [nvidia.com/gpu: 2, /dev/shm emptyDir(Memory)]
                                  └ node: label gpu=H100, taint gpu:NoSchedule
KEDA ◀─ vllm:num_requests_waiting (Prometheus) ─▶ replicas`,
    formula: "pods/node = ⌊GPUs per node ÷ GPUs per pod⌋  ·  MIG 1g.10gb → up to 7 per H100 80 GB",
    example: "An HPA on CPU% never scales because the engine is GPU-bound and CPU stays at 15%. Scaling on waiting requests reacts within seconds.",
    pitfall: "Using time-slicing between tenants and expecting isolation. One tenant can OOM the GPU for everyone.",
    q: "Why does an LLM pod need a startupProbe, not just liveness and readiness?",
    a: "Model load plus compile/graph capture can take minutes. The startupProbe holds off liveness checks so Kubernetes doesn't kill the pod mid-load; readiness then gates traffic until warmup is done.",
    prove: "On kind/k3s or a cloud cluster, deploy your engine with the GPU operator, startupProbe, Prometheus scraping and KEDA scaling on queue length. Record a scale-up timeline.",
    prereq: ["O2", "P4"]
  },
  {
    code: "O4", pillar: "O", title: "Model delivery & cold start", week: 17,
    hook: "Scale-up speed is a storage problem.",
    model: "Time to ready = schedule pod → pull image → fetch weights → load to GPU → compile/graph capture → warmup. Weight sources: object store (S3/GCS), shared filesystem (NFS/Lustre), node-local NVMe cache, peer-to-peer. Speedups: pre-pulled images (DaemonSet), node-local weight caches, parallel/streaming loaders (e.g. Run:ai Model Streamer, fastsafetensors), GPUDirect Storage, pre-sharded TP checkpoints, cached torch.compile/engine artifacts, and keeping a warm minimum instead of scaling to zero. Treat models as release artifacts: registry, immutable IDs and checksums, and the same artifact in eval and prod.",
    diagram:
`[pull image 40s][download weights 140s][load 25s][capture 30s] → ready
          ▲ pre-pull          ▲ node cache / streamer   ▲ cache artifacts`,
    formula: "time-to-ready ≈ image/BW + weights/BW_storage + weights/BW_PCIe + compile + warmup",
    example: "70B BF16 is 140 GB: about 140 s from S3 at 1 GB/s, or about 23 s from local NVMe at 6 GB/s. A 5-minute burst served by 4-minute cold starts is mostly missed.",
    pitfall: "An autoscaling policy that assumes new replicas are ready in seconds.",
    q: "The autoscaler adds replicas within 10 s, yet the p99 spike lasts 4 minutes. What do you check?",
    a: "The time-to-ready breakdown: image pull, weight download, GPU load, compile/graph capture. Fix the dominant term (pre-pull, node cache, streaming loader, cached artifacts) or keep warm headroom.",
    prove: "Chart the cold-start breakdown of your engine and cut it 2× with one change.",
    prereq: ["F11", "O2", "D7"]
  },
  {
    code: "O5", pillar: "O", title: "CI/CD with performance & quality gates", week: 17,
    hook: "Every merge must prove it isn't slower or dumber.",
    model: "A typical pipeline: unit tests (CPU) → kernel tests vs reference (GPU runner) → golden logit tests (F14) → small eval set (Q4) → fixed-config benchmark → compare to baseline with a noise-aware threshold → build/push image → canary (P8). Controlling perf noise: same GPU SKU, warmup, several runs, median + p90, locked clocks if possible. Keep a history to catch slow drift. GPU runners are expensive, so run smoke perf on PRs and the full matrix nightly.",
    diagram:
`PR ─▶ unit ─▶ kernel ✓ ─▶ logits ✓ ─▶ eval ✓ ─▶ perf Δ ≤ 5% ✓ ─▶ image ─▶ canary
                                          ✗ any → block merge`,
    formula: "regression if (new − base) ÷ base > threshold, where threshold ≳ 2–3 × run-to-run noise",
    example: "Run-to-run noise is ±2%, so gate at 5%. Three 3% regressions slip through as 9%, so also compare against the last release.",
    pitfall: "Single-run perf comparisons. Noise triggers false alarms and people learn to ignore the gate.",
    q: "How do you choose a perf-regression threshold?",
    a: "Measure run-to-run variance on the CI hardware first. Set the threshold a few times above that noise, use multiple runs and the median, and compare against long-term baselines to catch slow drift.",
    prove: "A GitHub Actions workflow (CPU tests + a manually triggered GPU benchmark job) that fails on >5% TPOT regression and appends to a results history.",
    prereq: ["P2", "F14", "O2"]
  },
  {
    code: "O6", pillar: "O", title: "Cloud GPUs, Slurm & infrastructure as code", week: 16,
    hook: "GPUs are scarce — capacity, quota and price are design inputs.",
    model: "Where GPUs come from: hyperscalers (AWS, GCP, Azure) and GPU clouds (CoreWeave, Lambda, Nebius, RunPod, Vast…). Pricing models: on-demand, reserved, and spot (cheap but reclaimable, so you need drain/retry). Quotas and regional stock often block launches, so plan them. Multi-node serving needs a real fabric (InfiniBand, RoCE, EFA), not just '8 GPUs'. Infrastructure as code (Terraform) plus config (cloud-init / Ansible) makes setups reproducible. Slurm is common on research/HPC clusters (sbatch, srun, --gres=gpu:N). Cost hygiene: idle auto-shutdown, tags, budget alerts, and watch egress fees when moving weights.",
    diagram:
`terraform apply ─▶ GPU VM ─▶ cloud-init: driver ✓ docker ✓ ─▶ run bench container
                 ─▶ upload results ─▶ terraform destroy`,
    formula: "$ per useful hour = price per hour ÷ utilization  ·  spot effective = spot price ÷ (1 − lost-work fraction)",
    example: "An H100 at $2.50/h that is busy 40% of the time costs $6.25 per useful hour. A forgotten 8×H100 node over a weekend is about $1,000.",
    pitfall: "Putting the only replica of a latency-SLO service on spot capacity.",
    q: "When is spot capacity a good fit for inference?",
    a: "For batch/offline inference, or surplus replicas behind a router that can drain and retry. Not for the only replica of a latency-critical service, because reclaim notices are short.",
    prove: "A Terraform (or scripted CLI) flow that creates a GPU VM, runs your benchmark container, uploads results and destroys the VM, plus an idle auto-shutdown.",
    prereq: ["P5", "O2"]
  }
];

// Skill levels: 0 = minimum to be hireable, 1 = strong / competitive candidate, 2 = complete + specialist depth.
window.LEVELS = [
  { id: 0, name: "Core minimum", color: "#4ade80",
    desc: "The non-negotiable base: you can explain a request end-to-end, size memory, predict speed, run and benchmark an engine in a container.",
    codes: ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8",
            "H1", "H2", "H3", "H4", "H6", "H7", "H9",
            "M1", "M2", "M3", "M7",
            "S1", "S2", "S3", "S6", "S7", "S8",
            "Q1", "Q2", "D1", "D3",
            "P1", "P2", "X2", "X6", "X7", "O1", "O2"] },
  { id: 1, name: "Strong candidate", color: "#fbbf24",
    desc: "What separates you in interviews: scheduling and memory trade-offs, kernels you can reason about, multi-GPU serving, production ops and cost.",
    codes: ["F9", "F10", "F11", "F14",
            "H5", "H8",
            "M4", "M5", "M6",
            "S4", "S5", "S10", "S11",
            "Q3", "Q4", "Q5", "K1", "K2", "K4", "K5", "K8",
            "D2", "D4", "D5", "D6", "D7",
            "P3", "P4", "P5", "P6",
            "A1", "A2", "X1", "O3", "O4"] },
  { id: 2, name: "Complete + specialist", color: "#c084fc",
    desc: "Depth for your specialization (D / K / E) and senior-level breadth: new architectures, compilers, edge, reliability, rollout, platform.",
    codes: [] }
];
(() => {
  const lv = {};
  window.LEVELS.forEach(l => l.codes.forEach(c => { lv[c] = l.id; }));
  window.TOPICS.forEach(t => { t.level = t.code in lv ? lv[t.code] : 2; });
  window.LEVELS[2].codes = window.TOPICS.filter(t => t.level === 2).map(t => t.code);
})();

window.SCHEDULE = [
  {w: 1, stage: "Stage 1 · L0 sprint — foundations", topics: ["F1", "F2", "F3", "F5", "H1", "A4"], build: "NumPy single-layer transformer forward pass; roofline sketch for your GPU"},
  {w: 2, stage: "Stage 1 · L0 sprint — foundations", topics: ["M1", "F4", "F6", "F7", "F8"], build: "Sampler + prefill/decode cost calculator + KV calculator (MHA vs GQA)"},
  {w: 3, stage: "Stage 1 · L0 sprint — foundations", topics: ["H2", "H3", "M7"], build: "Holiday-light (~10 h): predict decode tok/s for 3 GPUs + memory budget; verify one with llama.cpp"},
  {w: 4, stage: "Stage 2 · L0 sprint — engine, GPU & ops", topics: ["S1", "S2", "S3", "X2", "M2", "M3"], build: "Flagship engine v0: lifecycle + continuous batching + token budget + paged KV + prefix cache", checkpoint: "C1"},
  {w: 5, stage: "Stage 2 · L0 sprint — engine, GPU & ops", topics: ["S7", "S8", "X6", "F11", "F14"], build: "Load a real small model (safetensors) and match HF logits (pytest); asyncio streaming endpoint; trace one request through vLLM"},
  {w: 6, stage: "Stage 2 · L0 sprint — engine, GPU & ops", topics: ["H4", "H6", "H7", "X7", "O1"], build: "First rented GPU: environment fingerprint; CUDA basics; Nsight + torch.profiler timeline; CUDA Graphs timing"},
  {w: 7, stage: "Stage 2 · L0 sprint — engine, GPU & ops", topics: ["O2", "P1", "P2", "S6"], build: "Docker lab: multi-stage GPU image + compose with Prometheus/Grafana; benchmark vs vLLM on a fixed workload; report TTFT/TPOT, throughput, p95/p99, GPU memory, and output correctness; spec-decode experiment"},
  {w: 8, stage: "Stage 2 · L0 sprint — engine, GPU & ops", topics: ["H9", "D1", "D3", "Q1", "Q2"], build: "TP=2 vLLM run + sizing exercise; weight-only INT8/FP8 in your engine; reproducible README + benchmark report; L0 Think drills ≥ 80% → GATE: start applying", checkpoint: "C2 · L0 gate"},
  {w: 9, stage: "Stage 3 · L1 + L2 in parallel — engine depth & kernels", topics: ["S4", "S5", "F10", "S10", "X5", "X4"], build: "L1: admission control + policy experiments with chat/RAG/agent traces · L2: sanitizers + benchmarks in CI; 3 DSA problems/week now that interviews start · applications running"},
  {w: 10, stage: "Stage 3 · L1 + L2 in parallel — engine depth & kernels", topics: ["A1", "A2", "H5", "X1", "A5", "X3"], build: "L1: coalescing experiment; RAII CUDA wrappers; agent/RAG traces · L2: MCP tool server against your engine; KV block pool allocator"},
  {w: 11, stage: "Stage 3 · L1 + L2 in parallel — engine depth & kernels", topics: ["H8", "K1", "K5", "F12", "E1"], build: "L1: CPU-overhead profile; tiled GEMM vs cuBLAS; first Triton kernel · L2: RoPE-scaling + sliding-window memory calc; Orin bandwidth/power baseline"},
  {w: 12, stage: "Stage 3 · L1 + L2 in parallel — engine depth & kernels", topics: ["K2", "K4", "S11", "K8", "F13", "A3"], build: "L1: online softmax; Triton fused softmax/RMSNorm; grammar-mask benchmark; engine v1 on CUDA · L2: hybrid/SSM cache-type notes; multimodal encoder-cost estimate · blog post #1; identify and reproduce an upstream inference-engine issue", checkpoint: "C3"},
  {w: 13, stage: "Stage 4 · L1 + L2 in parallel — memory, numerics, distributed, production", topics: ["M4", "M5", "M6", "Q3", "K3", "E3"], build: "L1: CPU KV offload + recompute-vs-swap benchmark; FP8 KV; block-scaled FP4 quantize · L2: paged decode-attention kernel as a PyTorch custom op; 8 GB Orin memory plan · prepare a focused upstream fix/test if justified"},
  {w: 14, stage: "Stage 4 · L1 + L2 in parallel — memory, numerics, distributed, production", topics: ["Q4", "Q5", "F9", "D2", "S9", "D9"], build: "L1: quantization report (blog post #2); MoE basics; all-reduce measurements · L2: multi-LoRA batching notes; ring-attention NumPy sim · submit or revise the focused upstream PR", checkpoint: "C4"},
  {w: 15, stage: "Stage 4 · L1 + L2 in parallel — memory, numerics, distributed, production", topics: ["D4", "D5", "D6", "P4", "D8", "P8", "H10"], build: "L1: P/D + KV-aware routing + MoE imbalance simulator · L2: failure drill (kill a decode worker); canary plan; hardware landscape table"},
  {w: 16, stage: "Stage 4 · L1 + L2 in parallel — memory, numerics, distributed, production", topics: ["P3", "P5", "P6", "D7", "P7", "O6"], build: "L1: dashboard; cost + capacity model; autoscaling policy · L2: per-tenant fairness experiment; Terraform create → bench → destroy"},
  {w: 17, stage: "Stage 4 · L1 + L2 in parallel — memory, numerics, distributed, production", topics: ["O3", "O4", "O5", "K7"], build: "L1: K8s lab (GPU operator, startupProbe, KEDA on queue depth); cold-start breakdown · L2: CI perf + quality gate; torch.compile vs eager · résumé v2 → apply to senior / top-team roles", checkpoint: "C5 · L1 gate"},
  {w: 18, stage: "Stage 5 · Finish L2 & choose specialization", topics: ["K6", "E2", "E4"], build: "Last L2 topics (CUTLASS/CuTe tour; Orin runtimes + power modes); pick D, K or E from what interviews asked for; blog post #3"},
  {w: 19, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Specialization deep-dive 1 (D: llm-d/Dynamo/LMCache · K: CUTLASS/CuTe GEMM · E: TensorRT on Orin)"},
  {w: 20, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Specialization deep-dive 2 + specialization artifact (benchmark or kernel)"},
  {w: 21, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Continue the focused OSS contribution: respond to review, validate across configurations, or choose a smaller follow-up if the original issue was closed"},
  {w: 22, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Close the OSS loop (merged PR is a bonus, not a gate); flagship v2"},
  {w: 23, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Benchmark report vs vLLM + blog post #4"},
  {w: 24, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Weakest-10 sweep across all 94 topics; redo every Think drill below 70%"},
  {w: 25, stage: "Stage 6 · Specialize & get hired", topics: [], build: "System-design interview practice (\"serve a 400B MoE at 10K sessions\")"},
  {w: 26, stage: "Stage 6 · Specialize & get hired", topics: [], build: "Perf-debugging + C++/CUDA mock interviews; portfolio final", checkpoint: "Final"}
];

window.NUMBERS = [
  ["Forward FLOPs", "≈ 2 × params × tokens"],
  ["Decode tok/s ceiling (batch 1)", "≤ memory BW ÷ weight bytes"],
  ["KV bytes per token", "2 × layers × kv_heads × head_dim × dtype bytes"],
  ["Llama-3-8B FP16 KV", "128 KiB/token ≈ 1 GiB per 8K tokens"],
  ["H100 SXM", "~989 TF BF16 dense · 3.35 TB/s · ridge ≈ 295 FLOP/B"],
  ["Decode linear-layer AI", "≈ batch size (FP16 weights)"],
  ["Bytes per parameter", "FP16 2 · FP8 1 · INT4/FP4 0.5"],
  ["8B model weights", "~16 GB FP16 · ~8 GB FP8 · ~4–5 GB INT4"],
  ["End-to-end latency", "TTFT + TPOT × (n_out − 1)"],
  ["Cost per M tokens", "$/GPU-hour ÷ (tok/s × 3,600) × 1e6"],
  ["Chat P/D ratio", "≈ 1:3 to 1:5 prefill:decode workers"],
  ["Warp size", "32 threads"],
  ["Bandwidth ladder (GB/s)", "HBM ~3,350 ▸ NVLink ~900 ▸ PCIe5 ~64 ▸ IB 400G ~50"],
  ["Tokens vs words", "≈ 0.75 English words per token"],
  ["GQA KV saving", "q_heads ÷ kv_heads"],
  ["Spec decode tokens/step", "(1 − α^(k+1)) ÷ (1 − α)"],
  ["Little's law", "concurrency = arrival rate × latency"]
];
