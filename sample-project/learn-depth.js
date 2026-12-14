// Numbered companion traces for the Learn player. The decoder and engine examples
// draw on ai-systems/notes/Mental_model.md, day03–04.md and day08–14.md.
window.LEARN_DEPTH = {
  F1: [
    ["IDs select rows", 'For "The cat sat", use toy IDs [1, 2, 3]. They are addresses, not measurements. Look up [[1,0], [0,1], [1,1]] from the learned table. That gives three rows of width 2: [T=3, d_model=2].'],
    ["Layers change the rows", "Layer 1 reads those embeddings; layer 2 reads layer 1's output. Each block has its own learned matrices and produces new Q/K/V. Attention mixes positions; the FFN transforms each position on its own. The width stays d_model so residual addition fits."],
    ["Project the last row", 'Assume the final hidden row for "sat" is [2,3]. The LM head dots it with every vocabulary row. Rows [1,0], [0,1], [1,1], [2,1], [1,2] give [2,3,5,7,8]. Those are scores for The, cat, sat, on, mat, not attention weights.'],
    ["Feed the selection back", 'Greedy would pick "mat"; sampling could pick "on". Feed only that new ID and its position through the stack on the next decode step. It gets fresh K/V in each layer; the earlier positions already have cached K/V.']
  ],
  F2: [
    ["Split using the tokenizer's rules", "The tokenizer works on normalized text or bytes according to its model, not on English words. BPE replays learned merge ranks; it does not learn new merges on your prompt."],
    ["Keep IDs and positions separate", 'In the toy vocabulary, "cat" has ID 2 wherever it appears. If it is the second token, its zero-based position is 1. ID 2 selects an embedding row; position 1 controls positional information, such as a RoPE rotation.'],
    ["Use the checkpoint's tokenizer", "A token ID is only meaningful for that vocabulary and special-token setup. Apply the chat template before counting tokens and compare the exact IDs, not just visible text, when debugging a mismatch or a cache miss."]
  ],
  F3: [
    ["Project the layer's input", "For a hidden row x, compute q=xW_Q, k=xW_K, v=xW_V (with any architecture-specific position handling). The W matrices are trained parameters. Lowercase q/k/v are input-dependent activations, not values permanently attached to the token ID."],
    ["Match keys, not values", 'Assume one head has q_sat=[2,1] and keys for The, cat, sat of [1,0], [2,3], [1,1]. The dot products are 2, 7, 3. Divide by sqrt(2) before softmax. The row for "sat" sees all three positions; at "cat" the future "sat" is masked.'],
    ["Mix every allowed value", "The scaled scores give weights about [0.0268, 0.9189, 0.0543]. For values [1,0], [0,2], [1,1], the weighted sum is about [0.081, 1.892]. Softmax does not select only the highest-weight value."],
    ["Return to the hidden width", "Concatenate the head outputs and apply W_O before the attention residual. Attention weights index positions; LM-head logits index token IDs. These are different axes, different operations, and different outputs."]
  ],
  F4: [
    ["Choose who shares historical K/V", "MHA gives each query head its own K/V head. GQA groups query heads: with 32 query and 8 KV heads, four query heads each read a common K/V head. MQA makes all query heads share one."],
    ["Queries still score independently", "Two heads reading the same K can produce different scores and mixes because their query vectors differ. Cache sizing counts the stored KV heads, not the 32 query heads."],
    ["MLA changes what gets stored", "A compatible MLA model stores compressed latent state and positional information instead of a full per-head K/V cache. This needs a model and kernel designed for that layout; it is not a drop-in flag for a GQA checkpoint."]
  ],
  F5: [
    ["Attention branch", "In a pre-norm block, n=norm(x), a=attention(n), then h=x+a. The learned output projection W_O returns the concatenated heads to d_model, so row-wise addition is possible."],
    ["Feed-forward branch", "Compute n2=norm(h), then y=h+FFN(n2). A SwiGLU FFN expands the row, multiplies a gated branch by an up branch, then projects back to d_model. The FFN does not directly mix rows from different positions."],
    ["Pass y, not the cache, to the next layer", "The output y is the next block's hidden input. Its Q/K/V projections use different weights. Per-layer K/V are saved for future positions of that same layer; they are not the hidden-state stream. The final norm and LM head sit after the stack."]
  ],
  F6: [
    ["Prefill processes IDs, not text", "Tokenization is already done. Run the prompt positions through the stack with a causal mask, filling K/V for every position at every layer. The last prompt row produces the logits for generated token 1."],
    ["Decode consumes the previous selection", "For output token 2, feed output token 1 at its next position. Each layer computes fresh Q/K/V for that input row, appends its K/V and mixes values using the earlier cache. Old Q is not needed."],
    ["Separate parallelism from cost", "Prefill has many known positions for weight reuse; one request's decode steps depend on one another. Batch multiple requests to add parallelism across sequences. A cached decode still reads weights and past K/V; cached does not mean free."]
  ],
  F7: [
    ["Start with vocabulary scores", "Take logits for one position. A constraint can mask invalid token IDs; temperature rescales scores before computing probabilities. These are vocabulary operations, unrelated to the attention softmax."],
    ["Choose one token", "Top-k limits the candidate count, top-p keeps a cumulative-probability set, then sampling draws from the retained mass. Greedy takes argmax instead. Exact ordering of processors and filters is part of the sampler contract."],
    ["Keep state per request", "Record the selected ID, RNG state where applicable, stop conditions and any grammar state. If generation continues, the selected ID becomes the next model input. Two requests in one GPU batch must not share sampling state."]
  ],
  F8: [
    ["Mark the boundaries", "Timestamp arrival, first emitted token, each later token, and completion. TTFT can include queueing, prefill, sampling and transport; a GPU prefill event alone is not client-observed TTFT."],
    ["Count gaps, not tokens", "First token at 120 ms, last at 240 ms, four tokens total: three gaps average 40 ms. A stalled gap can be hidden by that average, so measure the inter-token latency distribution too."],
    ["Change the denominator explicitly", "Batch throughput counts all output tokens per wall-clock second; a user's rate uses gaps for their request. Report both, and count requests meeting the SLO separately from total completions."]
  ],
  F9: [
    ["Route each row", "The MoE router reads a hidden row and produces expert scores. Select top-k experts and retain their weights. Two rows in the same batch can choose different experts."],
    ["Dispatch, compute, combine", "Pack rows by expert, send them to the expert owners if sharded, run their FFNs, then restore original row order and combine weighted outputs. Attention is not replaced by this routing step."],
    ["Track two budgets", "Active parameters explain which FFNs run for a token. Total parameters still need a placement plan. Small batches can touch many distinct experts, and the busiest expert or slowest link can set batch latency."]
  ],
  F10: [
    ["Track the full generation", "A short prompt can produce a long chain of decode inputs. Even if only a short answer is shown, internal generated tokens may still count toward GPU time and cache occupancy."],
    ["Account for each extra step", "Each processed token extends context and takes another dependent pass. Larger output variance also makes it harder to predict when active requests will return memory."],
    ["Bound admission and test the tail", "Separate reasoning budgets from visible output limits if the API supports them. Replay a mix of short and long requests and compare queue time, active KV, output quality and tail latency."]
  ],
  F11: [
    ["Read config before tensor data", "The config defines layer count, hidden width, head counts, and layout expectations. A shard index maps tensor names to files; a file size alone cannot tell you whether its tensors fit the engine."],
    ["Match layout and dtype", "A linear weight saved as [out,in] multiplies a row as xW^T. Validate names, shapes, offsets and dtypes before casting or packing. Do not assume that a different layout can be fixed by renaming a tensor."],
    ["Place it where the kernel reads it", "File bytes become mapped or buffered host pages, then device weights or another managed layout. Time file I/O, conversion and transfer separately; a warm OS cache can hide a slow cold start."]
  ],
  F12: [
    ["Extend position handling", "RoPE changes Q/K as a function of position. A long-context configuration may change its frequency mapping; increasing the max length without matching model settings does not prove long-context quality."],
    ["Decide what keys remain visible", "A sliding-window layer sees only a recent window, subject to any global tokens or different layers in that model. Position IDs can continue increasing even when old cache entries are dropped."],
    ["Validate the actual contract", "Check runtime window support, memory growth and answers that require long-distance retrieval. Reduced memory does not automatically imply retained access to early information."]
  ],
  F13: [
    ["Replace some history with state", "A state-space layer updates a recurrent state from each input. A compact state can carry history without storing a full K/V vector for every earlier position in that layer."],
    ["Track both layouts in a hybrid", "Attention layers may still need position-indexed KV; state-space layers need their own state buffers and updates. Reset and resume behavior must handle both kinds of state."],
    ["Measure real decode cost", "Fixed-size state does not remove weight reads or prove the model retains arbitrary old detail. Compare memory versus context length, per-step latency and quality on the same tasks."]
  ],
  F14: [
    ["Pin matching inputs first", "Use the same weights, IDs, positions, mask, precision settings and eval mode. Compare the same position's logits, not sampled text. A tokenizer mismatch makes later diffs hard to interpret."],
    ["Use the first bad tensor", "Compare embeddings, block outputs and the final projection; bisect the first layer that diverges. Look at absolute/relative error or top ranks rather than treating exact floating-point equality as the default."],
    ["Test changing a batch", "Put the same request alone and in a batch, with a tolerance appropriate to the kernel. A near-tie can flip a token despite tiny error; a large batch-only error suggests layout, mask, index or cache isolation trouble."]
  ],

  H1: [
    ["Count work and traffic at the same scope", "Count FLOPs and bytes crossing the memory level in question. A multiply-add counts as two FLOPs; tensor capacity in GiB is not traffic in bytes per kernel."],
    ["Compare two time bounds", "Compute time >= FLOPs / peak FLOP/s; transfer time >= bytes / peak bandwidth. The slower bound gives the roofline limit. Reuse that removes HBM traffic moves arithmetic intensity to the right."],
    ["Check what the ceiling missed", "Low performance even relative to the model can come from poor access patterns, occupancy, launch gaps, or the wrong hardware peak. Inspect a trace before concluding the device needs more FLOPs."]
  ],
  H2: [
    ["Identify the per-step bytes", "Batch-1 dense decode may stream most weight bytes once per pass. Add context-dependent reads of K/V and any significant temporary traffic when moving past the simplest estimate."],
    ["Turn rate into a bound", "If a step reads 16 GB at 3.35 TB/s, the ideal read takes about 4.8 ms, or at most about 209 steps/s under that assumption. The bytes that fit in memory and bytes/s the GPU can move are different quantities."],
    ["Explain the gap", "Compare measured step time with the bound. Longer context can make KV traffic more important, and CPU, collectives or kernel inefficiency lower the measured rate. A peak hardware spec is not a service result."]
  ],
  H3: [
    ["Share a weight read, not user state", "A batched matmul applies the same weights to more rows. It does not combine users' token streams or share their KV simply because they execute together."],
    ["Count both rates", "One step returning 8 tokens in 10 ms yields 800 total tokens/s but each continuously scheduled sequence gets about 100 tokens/s. If steps get longer as batch grows, these metrics can move in opposite directions."],
    ["Find the limiting resource", "Sweep batch and context separately; bigger batches add work and KV traffic. Stop raising batch when capacity, throughput gains or user latency no longer meet the objective."]
  ],
  H4: [
    ["Map threads to work", "A CUDA grid is divided into blocks; blocks are assigned to SMs and scheduled in warps. For a tensor op, identify which threads own each tile or row."],
    ["Follow the memory path", "Inputs start in device memory and may hit caches. Threads cooperate via shared memory and keep private temporaries in registers. Synchronize when a tile is written by one set of threads and read by another."],
    ["Check resources per block", "More registers or shared bytes can reduce resident warps. A highly occupied SM is not necessarily efficient; compare achieved bandwidth or compute and inspect the access pattern."]
  ],
  H5: [
    ["Read the address pattern", "List the addresses adjacent lanes access in one instruction. Unit stride over contiguous elements usually needs fewer memory transactions than lanes touching distant rows."],
    ["Stage and reuse tiles", "Lay out global reads for coalescing and arrange the shared-memory tile so lane groups do not serialize on bank conflicts. A transpose can need different layouts for its read and write sides."],
    ["Measure traffic, not array size", "Use bytes moved and useful bytes to explain the gap. Changing alignment, tile layout or vector width can improve efficiency even if the mathematical work is identical."]
  ],
  H6: [
    ["Separate enqueue from completion", "CPU launches enqueue kernels; the device executes asynchronously. Wall time around a launch alone is not kernel latency. Use device events or synchronize at the measurement boundary."],
    ["Express dependencies", "Keep dependent work in stream order or use events across streams. A separate copy stream only helps if the transfer can overlap independent compute and the data is ready before use."],
    ["Replay a stable sequence", "CUDA Graphs capture a compatible launch sequence and reduce Python/CPU submission overhead. Shapes, addresses and control flow may need buckets or stable buffers; replay does not make the GPU math faster."]
  ],
  H7: [
    ["Reproduce one slow case", "Pin input shape, concurrency, device and versions. Warm up before the measured interval and label request phases so the trace can be matched to the workload."],
    ["Locate the gap at the right level", "An end-to-end timeline shows whether the GPU is busy, waiting on the host, transferring data or synchronizing. Zoom into individual kernels only when they are on the critical path."],
    ["Change one thing", "Record a hypothesis and a result you expect, make a change, then rerun the same workload. Include run-to-run variation and a correctness check before claiming a speedup."]
  ],
  H8: [
    ["Trace each host-side handoff", "Follow request parsing, tokenization, scheduling, batch tensor creation, sampling and streaming. Small costs repeated every decode step can matter more than their per-step size suggests."],
    ["Find the synchronization point", "A device-to-host result, scalar read or wait can block submission of later work. Timestamp the wait and check whether the GPU is idle rather than assuming the CPU is compute-bound."],
    ["Move or overlap only the culprit", "Batch the costly work, move it off the loop, or overlap independent work. Re-measure queue time and tail latency to check that a faster kernel did not just move the bottleneck upstream."]
  ],
  H9: [
    ["Find where the data travels", "Identify source and destination GPUs and whether the path uses NVLink, PCIe, the host, or the network. Nominal GPU memory bandwidth is not link bandwidth."],
    ["Compare latency and byte volume", "Many small transfers can pay startup latency repeatedly; large transfers are more sensitive to effective bandwidth. A collective also depends on rank placement, algorithm and topology."],
    ["Verify on the same topology", "Measure transfers or collectives on the devices you will deploy. If communication dominates a tensor-parallel step, compare using fewer shards or independent replicas when the model fits."]
  ],
  H10: [
    ["Start with your workload", "Specify weight dtype and footprint, KV growth, batch, context and required software support. A device that cannot fit or execute the model correctly is not a candidate regardless of its peak throughput."],
    ["Check available data paths", "Compare memory capacity and bandwidth, interconnect and supported kernels at the required precision. Vendor peak FLOPs alone cannot predict performance for a memory-bound decode workload."],
    ["Benchmark the trade-off", "Measure equivalent latency, throughput, cost and quality on each candidate. A faster card may only win at batch sizes outside the workload's latency budget."]
  ],

  M1: [
    ["Count one token in one layer", "For 8 KV heads and head width 128, K holds 8*128 values and V holds the same number. At FP16, each half is 2,048 bytes, together 4 KiB per token per layer."],
    ["Scale to layers, then requests", "32 layers give 128 KiB per cached token. 8,192 cached tokens use 1 GiB; 16 independent sessions of that length use 16 GiB of payload. Request count scales the total, not the per-token formula."],
    ["Separate hidden state from cache", "The hidden row moves to the next layer. The cache keeps this layer's K/V for future positions of this request. Old Q has no role in the next attention row, while old K/V are needed every time it reads that context."],
    ["Budget for what the formula omits", "Also account for page rounding, metadata, temporary buffers, weights, and headroom. Model-produced output only becomes a KV entry when it is fed through the model as input."]
  ],
  M2: [
    ["Allocate a page only as needed", "A request with 4 cached tokens fills one page of size 4. To process position 4, allocate a new physical page rather than extending a contiguous array or reserving its entire maximum output up front."],
    ["Translate logical to physical", "If the request's table is [7,11], logical position 4 gives page index floor(4/4)=1 and offset 0. The attention kernel reads physical page 11 at that offset. Physical pages need not be neighbors."],
    ["Keep lifetime with the request", "The page mapping persists when the request misses a batch. Release pages when execution no longer uses them and ownership ends. Shared prefixes need reference tracking; the last page can still have wasted slots."]
  ],
  M3: [
    ["Key the prefix, not the suffix", "Even identical token blocks can produce different K/V after different earlier tokens. Include the parent block identity and relevant model or adapter context in the key."],
    ["Reuse only matching completed blocks", "Walk the prefix and reuse resident blocks until a miss. Pin or reference the shared blocks, then compute the remaining suffix. Do not allow two requests to mutate a shared tail in place."],
    ["Free a reference, not necessarily the page", "Finishing a request drops its references. The cache may retain unreferenced blocks for reuse and evict them under pressure. A hit saves prefill work, but decode still attends to the cached prefix."]
  ],
  M4: [
    ["Distinguish waiting from eviction", "Skipping an active request for one iteration does not free its pages. To reclaim them you need an explicit policy decision, safe synchronization and a resume plan."],
    ["Keep enough state to resume", "Recompute keeps token IDs and rebuilds their K/V; swap copies the cached bytes out and back. Compare measured transfer startup and bandwidth against the prefill work you would repeat."],
    ["Bound repeated displacement", "Track which requests keep being preempted, memory headroom and the p99 penalty. A policy that reclaims memory every step can waste more work than limiting admission earlier."]
  ],
  M5: [
    ["Assign a home and a lifetime", "Keep active pages on GPU when affordable. A reusable inactive prefix might live in host RAM, storage or remote cache. Record version, format and owner so a hit can safely be loaded."],
    ["Decide preload versus recompute", "Time includes fixed lookup and transfer setup, bytes divided by effective bandwidth, and any layout conversion. Compare that against measured prefill time for the same prefix and available compute."],
    ["Overlap only if ready in time", "Prefetch likely-needed pages into buffers and start asynchronous transfer before attention needs them. Use events before reading. Measure whether the copy actually hid; over-prefetch can compete for memory or link bandwidth."]
  ],
  M6: [
    ["Encode K/V with scales", "Quantize the cache values and store the scales or other metadata needed to reconstruct them. The group size and data layout decide overhead and which kernels can consume the format."],
    ["Read the stored format on decode", "A compatible kernel loads smaller K/V and applies scales while computing attention. Writing a large intermediate dequantized tensor may undo much of the bandwidth benefit."],
    ["Check memory, speed and quality", "Count payload plus scale/padding bytes. Compare the same long-context workloads before and after quantizing: throughput can improve while recall or logits regress."]
  ],
  M7: [
    ["Reserve room before accepting traffic", "Start with allocatable device capacity, subtract weights, buffers and reserve, then divide the remaining pool by page size. Budget per device, not just the sum of all VRAM."],
    ["Model what grows", "Weights are relatively fixed; KV grows with cached positions across requests. Temporary activation peaks depend on the current batch and prompt chunk, not just how many requests are admitted."],
    ["Validate a worst-case step", "Measure high-water memory under long prefill mixed with decode; leave room for workspaces and allocator overhead. A request mix that fits at rest can still fail during a large kernel."]
  ],

  S1: [
    ["Store the long-lived request", "RequestState holds IDs, phase, prompt and output tokens, processed position, page mappings, sampling and stop state, priority and streaming progress. These belong to the request, not to a GPU batch."],
    ["Separate three decisions", "Admission lets a request enter the active system. Scheduling picks which admitted work can run right now. The executor runs that temporary plan. An admitted decode request may skip a tick while retaining its state and KV."],
    ["Commit after execution", "Update processed-token position and append any sampled output after successful execution. The newest sampled output is not yet processed. When done or cancelled, release pages only when in-flight work no longer needs them."]
  ],
  S2: [
    ["Read persistent state", "At iteration start A has 4 cached tokens in page 7 and B has 3 in page 2. Each needs one decode input processed. Pages hold 4 tokens and page 11 is free."],
    ["Plan a temporary batch", "Choose A and B. A needs page 11 to cross a page boundary; B can use the last slot of page 2. No free page remains for a new prompt starting empty, even if there is spare token budget."],
    ["Run, retire, rebuild", "Execute the plan, update both requests, and if B emits EOS retire it and release page 2 safely. The next tick can consider the waiting prompt. Do not deliberately pause a request just to call the batching continuous."]
  ],
  S3: [
    ["Check two budgets", "With budget 4, A and B's next decode input each cost one work token, leaving two prompt tokens worth of budget. A at a page boundary uses the only free page; B fits its current page. The prompt still cannot start."],
    ["Assign a chunk when both fit", "Later, if a page opens, schedule up to the leftover token budget from the prompt's unprocessed range. Advance the prefill cursor only when that chunk completes. Generate its first output only after the final prompt position is processed."],
    ["Treat tokens as a planning unit", "A prompt token and a decode token can cost different time depending on context and kernel shape. Chunk size trades prompt TTFT against decode gaps; measure both under contention."]
  ],
  S4: [
    ["Bound admission separately", "Accepting network traffic does not mean starting model work. Decide if a request can wait, enter or must be rejected based on queue limits, deadline and memory policy."],
    ["Reserve near-term growth", "Estimate whether the request's initial work and expected later growth fit alongside existing sequences. Keep a watermark so one more token from many active requests cannot exhaust the pool at once."],
    ["Observe useful completions", "Under sustained overload, queueing grows even if utilization is high. Bound the queue and return an explicit overload signal. Compare rejection rate and SLO-meeting completions, not just admitted work."]
  ],
  S5: [
    ["List the eligible work first", "A priority policy orders requests that can run; it cannot waive KV or compute limits. Distinguish a request waiting for eligibility from one waiting behind higher-priority work."],
    ["Pick a fairness trade-off", "Ordering by small jobs may reduce mean waiting but starve large jobs. Aging, tenant quotas, or reserved slices prevent one workload from indefinitely blocking another."],
    ["Record who lost", "Compare per-class TTFT, inter-token gaps and completion rate at the same offered load. A better overall mean can hide starvation or badly degraded tail latency for one tenant."]
  ],
  S6: [
    ["Draft several dependent candidates", "A cheap model or prediction head proposes k tokens. The target checks the candidates together along a causal prefix rather than doing k separate target launches."],
    ["Commit only the verified prefix", "Accept a prefix; at the first rejection, correct using the target distribution according to the algorithm. Do not retain K/V for rejected positions. Greedy verification and exact stochastic sampling use different rules."],
    ["Compare tokens per wall second", "Track accepted tokens per target pass, draft time and rollback cost at representative concurrency. A longer draft can lose if acceptance falls or verification competes with regular batches."]
  ],
  S7: [
    ["Read the ownership map", "In the day14 design, InferenceEngine owns the managers and executor. RequestManager owns persistent RequestState. KVCacheManager coordinates page allocation and release; requests hold page IDs, not a copy of the allocator."],
    ["Trace the handoff", "Scheduler checks eligible requests, token budget and KV space, returning a SchedulePlan of IDs, work types and token counts. The executor consumes that temporary plan; the model runner does tensor work, not admission policy."],
    ["Finish the round trip", "ModelRunner outputs logits; sampler selects IDs, request state advances, and OutputProcessor streams. Finish or cancel routes back to resource cleanup. This is the intended component flow, not a claim that every interface in the local engine is implemented."],
    ["Use the boundaries to debug", "Find whether a missing token is stuck in waiting, absent from the plan, not returned by execution, or buffered by streaming. Ownership and use are not inheritance: the concrete scheduler derives from its interface; the engine owns it."]
  ],
  S8: [
    ["Keep the token stream separate", "The engine emits token IDs per request. Incremental detokenization buffers incomplete byte sequences; the outgoing SSE event may contain one token's text, part of a logical phrase, or a group of tokens."],
    ["Bound buffering per client", "Let the response layer handle network writes without holding the GPU loop. A slow socket can inflate end-user gaps even while GPU token times remain normal."],
    ["Wire cancellation to cleanup", "Disconnect should signal the engine to stop scheduling that request. Safely finish or fence in-flight work before releasing its pages. Test this with a client that disconnects during decode."]
  ],
  S9: [
    ["Identify the adapter per request", "Requests can share base weights while selecting different LoRA deltas. Adapter identity affects computed K/V; do not share a cached prefix across incompatible adapters."],
    ["Track residency", "Loading and evicting adapters consumes memory and can add cold-start delay. Batch work with compatible execution layouts while still keeping each request's adapter mapping correct."],
    ["Inspect the real mix", "Compare many small tenants with a hot-adapter workload. A low adapter cache hit rate or small groups can erase the throughput benefit of sharing the base model."]
  ],
  S10: [
    ["Describe requests as a distribution", "Keep prompt size, output size, shared prefix, concurrency and arrival bursts. A mean-length request cannot reproduce a rare huge prompt arriving during a busy decode batch."],
    ["Match the control to the shape", "Long-prompt RAG stresses prefill; reasoning stretches decode and KV lifetime; shared prefixes can save prefill if cache stays warm. Test one change against the mix that causes the problem."],
    ["Replay the traffic", "Use fixed seeds or saved arrivals, include cold and warm runs, and report per-class latency, failures and GPU memory. Reject a tuning change that only wins on the synthetic average."]
  ],
  S11: [
    ["Carry parser state per sequence", "After each accepted token, advance the grammar state. The next state defines valid byte/token continuations; one tokenizer token can span multiple grammar symbols."],
    ["Mask before selecting", "Build or reuse an allowed-token bitset and exclude invalid logits before sampling. Cache masks by compatible grammar state, not by request ID alone."],
    ["Check the critical path", "If mask construction or a host/device copy delays every decode step, overlap independent work or move the operation. Validate both p99 gaps and validity of the generated output."]
  ],

  Q1: [
    ["Identify the format of each tensor", "Weight, activation, accumulator and KV can have different dtypes. An FP16 input matmul can accumulate in FP32; the accumulator precision is not inferred from storage size."],
    ["Separate range from precision", "Exponent bits change the scale of numbers representable; mantissa bits change spacing. Check overflow, underflow and rounding in the operation that actually lowered precision."],
    ["Check supported math", "A smaller format saves bytes only for the tensors stored that way. Compute improves only if the target hardware and kernel use a suitable path without expensive conversions."]
  ],
  Q2: [
    ["Choose which operand shrinks", "Weight-only quantization packs weights while activations remain high precision. W+A quantization also narrows activations, which can enable a low-precision matmul on suitable hardware."],
    ["Follow unpacking and accumulation", "In a weight-only kernel, load packed weights, apply scales and consume them in the matmul. If you first materialize a full dequantized tensor, you may lose the memory-traffic advantage."],
    ["Match the regime", "Weight bytes often dominate single-request decode; large prefill matmuls might benefit more from native low-precision compute. Benchmark both phases and compare outputs using the same inputs."]
  ],
  Q3: [
    ["Divide the tensor into groups", "Estimate a local scale for each block, encode values at low precision relative to it, and pack them alongside scale metadata. Values sharing one scale compete for its available range."],
    ["Use the intended execution layout", "Group shapes, encoded scales and supported kernels vary by format and device. Check that the checkpoint, runtime and hardware agree on the exact format, not just the bit count."],
    ["Count real bytes", "Include scales, padding and any extra tensors when sizing. Smaller groups can reduce outlier-driven error but increase metadata and work; compare measured latency and quality."]
  ],
  Q4: [
    ["Define a reference", "Keep model, prompts, prompt lengths and sampling conditions comparable. Use fixed seeds or deterministic checks where appropriate and record the precision being tested."],
    ["Check more than next-token overlap", "Inspect logit or accuracy shifts, then test tasks that matter such as structured output, retrieval, code or long-context behavior. A small local difference can change many later generated tokens."],
    ["Set a decision threshold first", "Compare accuracy and performance to agreed bounds. Report failures by workload slice and run enough examples to distinguish an apparent improvement from noise."]
  ],
  Q5: [
    ["Start with the constraint", "Are you trying to fit weights, reduce KV size, increase batching headroom or accelerate matmul? Each can need a different dtype choice."],
    ["Pick a supported candidate", "Check model format, scale layout, compatible hardware/kernel and whether conversion costs occur every step. Include a known-correct baseline rather than jumping to the lowest bit count."],
    ["Select on evidence", "Compare speed, capacity and quality on the target distribution. Choose a configuration that meets required output and latency thresholds, even if another has a better single peak number."]
  ],

  K1: [
    ["Partition the output", "A thread block owns a tile of C. For each slice of the shared K dimension, load a tile from A and B, then update the same register accumulators."],
    ["Reuse before evicting", "Stage data so several threads or instructions reuse each global read. Synchronize around shared-memory tiles and handle the partial tiles at matrix edges."],
    ["Store once and profile", "After accumulating over K, write the output tile. Increasing tile size can improve reuse but use more registers or shared memory, so benchmark different shapes."]
  ],
  K2: [
    ["Read K/V in tiles", "For a query row, produce only a tile of scores at a time. Skip masked positions and avoid storing the complete T-by-T score or probability matrix in device memory."],
    ["Update the running normalization", "Keep a row max, a sum of exponentials relative to that max, and a weighted value sum. If a later tile raises the max, rescale the old sum and numerator to the new reference."],
    ["Normalize at the end", "Divide the accumulated value sum by the accumulated denominator. The mathematical attention remains the same up to floating-point error; the savings come from traffic and intermediate storage."]
  ],
  K3: [
    ["Read logical positions through a table", "A request's logical cache is split into pages. Map the token tile to physical pages and mask unused slots in the tail; consecutive logical tokens need not sit in consecutive physical pages."],
    ["Split long rows for parallel work", "When one query has long context, split reading K/V among workers. Each partial softmax sum uses its own reference max, so partial results need a correct max-and-rescale merge."],
    ["Measure useful bandwidth", "Account for page table lookups, scattered reads and the partial reduction. Compare against a contiguous baseline at similar length and batch rather than expecting identical peak bandwidth."]
  ],
  K4: [
    ["Identify the intermediate", "Separate kernels typically materialize one operator's result and reload it in the next. Trace its shape and count the read/write bytes rather than assuming every fusion is useful."],
    ["Pass values directly", "Fuse a compatible sequence so intermediates stay in registers or shared memory. Preserve broadcasting, precision, reduction ordering and masking semantics."],
    ["Check the new resource balance", "Fusion can reduce launches and bytes but raise register pressure or change occupancy. Test correctness first, then compare both kernel time and end-to-end latency."]
  ],
  K5: [
    ["Assign a program's tile", "Use program IDs to compute the row or block offsets this Triton program owns. Read tensors using explicit strides; contiguous and transposed tensors need not have the same addressing."],
    ["Mask before touching the tail", "For sizes not divisible by the tile, exclude out-of-range loads and stores and use neutral values for reductions. Compare edge and odd shapes with a reference implementation."],
    ["Tune after correctness", "Warm up compilation, then time different tile sizes and warp counts on the intended hardware and shape. Speed on one aligned input does not prove the kernel generalizes."]
  ],
  K6: [
    ["Express layout, not just sizes", "CuTe maps logical tensor coordinates to addresses. For a tiled matrix multiply, follow which coordinates each thread copies and which fragments it feeds into the MMA operation."],
    ["Pipeline copies with math", "The main loop overlaps loading the next tile with consuming the current one when dependencies and shared memory allow. Choose a suitable kernel family for the GPU and dtype."],
    ["Handle output deliberately", "The epilogue converts or fuses operations on accumulators before storing. Validate strides and boundary behavior; compare against a vendor baseline for that shape."]
  ],
  K7: [
    ["Capture a stable graph", "A compiler tries to turn a sequence of tensor operations into a graph. Python side effects or unsupported operations can cause graph breaks; dynamic shapes often create guards or alternate variants."],
    ["Fuse and lower", "The backend selects layouts, groups compatible ops and generates kernels or dispatches library calls. This can reduce memory traffic and launches but introduces compile and cache costs."],
    ["Measure the real lifecycle", "Record cold compile time and steady-state execution separately. Vary shapes and inputs to expose recompilation and verify results against eager execution."]
  ],
  K8: [
    ["Cross the boundary with a contract", "Python code passes tensor handles and metadata to a native operator. Validate device, dtype, shape and strides; getting a pointer is not proof that the kernel can read that layout."],
    ["Launch on the right stream", "Use the current device/stream expected by the framework. Preserve buffer lifetime until asynchronous consumers finish, and avoid unnecessary synchronization or host copies."],
    ["Test from the caller", "Compare results with a reference on contiguous and supported noncontiguous shapes. Benchmark after warmup with explicit timing boundaries, then check the timeline for accidental sync."]
  ],

  D1: [
    ["Name what each rank owns", "Data parallel replicas typically own a full model and separate requests. Tensor parallel ranks own shards of the same layer; pipeline ranks own different layers; expert parallel ranks own different experts."],
    ["Trace what crosses the link", "For tensor parallelism, ranks exchange or reduce partial tensors as layers run. Pipeline parallelism sends activations between stages. Expert parallelism sends routed token activations to expert owners and back."],
    ["Choose for the constraint", "If a full replica fits and more request throughput is needed, compare replicas first. If a model must span devices, include communication, per-rank memory, and pipeline gaps when estimating latency."]
  ],
  D2: [
    ["Choose the required final layout", "An all-gather assembles all shards on each rank. A reduce-scatter reduces corresponding values and leaves different result shards on each rank. An all-reduce gives all ranks the reduced result."],
    ["Follow one local contribution", "Suppose two ranks produce [1,2] and [3,4] as partial results for the same output. A sum all-reduce gives [4,6] to both. An all-gather instead produces the concatenation [1,2,3,4]."],
    ["Check the slowest rank and link", "All ranks must participate consistently. Time the collective for the actual size and topology; many small collectives can be latency-limited even with high link bandwidth."]
  ],
  D3: [
    ["Size one replica", "Check weights, KV for target concurrency and context, workspaces and headroom on every rank. If a model needs sharding, estimate communication before assuming the replica meets latency."],
    ["Estimate prefill and decode load", "Translate arrivals and token lengths into separate prompt-token and generated-token rates. Decode-only sizing can be too small when long prompts share devices with decoding."],
    ["Scale measured SLO capacity", "Measure per-replica goodput at a realistic mix, then size for peaks and failures. Increasing replicas cannot fix an individual request's memory limit or a hot shared dependency."]
  ],
  D4: [
    ["Separate the phase owners", "A prefill worker processes prompt positions and creates cache state. A decode worker needs that compatible state, positions and request metadata before it can continue generation."],
    ["Treat handoff as real latency", "Size the per-request KV transfer and time allocation, copies and queueing. A faster prefill pool can still worsen time to the next token when handoff links saturate."],
    ["Compare to serving together", "Independent pools can isolate latency and scale phases separately. Use bursty traffic to test whether the benefits exceed transfer and extra capacity costs."]
  ],
  D5: [
    ["Estimate reuse on each worker", "Compute a compatible prefix identity and look up which workers likely hold its pages. Cache locality is not equivalent to ownership of all the context the next token needs."],
    ["Combine locality and load", "A warm worker saves prefill work, but a long queue or low KV headroom can cost more than a miss elsewhere. Prefer the route that minimizes expected service delay under the workload."],
    ["Handle stale information", "Cache entries can disappear after the routing decision. Keep the miss path correct and measure realized hits, queue time, retries and p99 rather than promised hit rate alone."]
  ],
  D6: [
    ["Group tokens by expert owner", "Router choices determine which token rows each rank receives. Pack and exchange rows, run each locally owned expert, then send results back to their original owners."],
    ["Follow the slowest path", "One hot expert can overload a rank while others are idle. The batch may also pay cross-node traffic twice, once to dispatch and once to return outputs."],
    ["Inspect the imbalance", "Record tokens per expert and communication versus compute times. Compare grouping, placement or replication choices and check that any routing changes preserve model behavior."]
  ],
  D7: [
    ["Observe pressure before it becomes latency", "Queue depth or queued tokens and available KV are often better demand signals than GPU utilization alone. Split prefill and decode indicators when their capacities behave differently."],
    ["Account for capacity arriving late", "A new replica cannot serve until provisioned, loaded and warm. Choose thresholds, windows and headroom that handle bursts during that delay without scaling on every noisy sample."],
    ["Scale down without dropping work", "Drain a replica before shutting it down or moving sessions. Measure p99, time-to-ready and idle cost together to detect oscillation or underprovisioning."]
  ],
  D8: [
    ["Identify what died with the worker", "In-flight GPU work and local KV may be lost even if durable request metadata survives. Decide whether the request can recompute its prefix, resume from compatible stored state or must fail explicitly."],
    ["Preserve what the client saw", "If some tokens were already streamed, avoid duplicating them on a retry. Use request identity, committed output position and boundaries that let the client tell failure from success."],
    ["Test the recovery under load", "Kill a worker in a controlled drill, then inspect queue growth, retry pressure and cleanup. Backoff and bounded retry help keep a partial outage from consuming the whole fleet."]
  ],
  D9: [
    ["Shard along tokens", "Context parallelism distributes sequence positions rather than model weights. Each rank handles some positions and needs remote information for attention over the allowed full context."],
    ["Exchange K/V tiles and combine", "In a ring approach, move blocks of K/V between ranks. Update each local query's running softmax as tiles arrive, with causal masking based on global positions."],
    ["Measure overlap and balance", "Prompt layout affects how much causal work each rank has. Compare useful compute, exposed communication and memory saved, especially when context lengths vary."]
  ],

  P1: [
    ["Turn a user requirement into a test", "Specify the workload, metric and threshold, such as p99 TTFT below a limit at a target offered load. Decide which requests count and what time interval is measured."],
    ["Inspect the tail itself", "A fast median and a slow p99 can coexist. Split client delay into queue, model and streaming time; look at slow requests rather than averaging all requests together."],
    ["Count successes under load", "Report errors and timeouts alongside percentiles. Goodput counts requests that met the defined constraints; discarding failed requests can make reported latency look better while service quality falls."]
  ],
  P2: [
    ["Freeze the comparison", "Pin model and tokenizer revisions, precision, hardware, prompt/output distributions, concurrency and sampling settings. Record warmup and use the same workload for baseline and change."],
    ["Measure at the right boundary", "Capture client TTFT, inter-token gaps, end-to-end latency, throughput, failures and GPU memory. Use GPU events for device timing; never mistake asynchronous launch time for execution."],
    ["Publish what could change the result", "Include commands, sample counts, variation, correctness checks and bottleneck evidence. Compare a fixed-load run as well as saturation; peak throughput alone is not an SLO comparison."]
  ],
  P3: [
    ["Instrument phase boundaries", "Record enqueue, admission, first token and completion using shared request or trace IDs. Separately record device utilization and KV pages so queue growth has a resource explanation."],
    ["Aggregate without losing the tail", "Use histograms with buckets near the SLO and labels for relevant workload classes. Keep unique request IDs in traces, not as metric labels that grow without bound."],
    ["Follow a single slow request", "Use a trace to distinguish queue wait, a large prefill, slow decode or a blocked stream. Pair the trace with counters instead of treating either as a complete explanation."]
  ],
  P4: [
    ["Package a repeatable workload", "Containerize the server and needed userspace libraries, then identify how to mount or fetch weights. The host driver and advertised GPU resources still have to be compatible."],
    ["Schedule only on suitable nodes", "Request the GPU resource and select nodes that satisfy hardware and topology needs. Port reachability is not model readiness; route requests only after load and warmup complete."],
    ["Operate during changes", "Exercise rolling updates and failure cleanup while requests are in flight. Observe queue, readiness state and served latency instead of just confirming pods exist."]
  ],
  P5: [
    ["Measure useful tokens per paid hour", "Use metered cost and useful delivered tokens at the target SLO, including idle or reserved capacity. Counting all theoretical tokens makes underused deployments look cheaper than they are."],
    ["Trace what changes the ratio", "Batching, cache reuse and quantization can change GPU hours per useful token. A lower unit cost can still be a bad choice if tail latency or output quality fails."],
    ["Compare alternatives consistently", "Use the same workload and quality thresholds. State what is included, such as GPU rent, data transfer, replica headroom or managed service charges."]
  ],
  P6: [
    ["Preserve the shape of demand", "Translate arrival rate and prompt/output lengths into work per second. Long requests and arrival bursts matter more for tail capacity than a single mean length."],
    ["Estimate active state", "Under stable conditions, in-flight requests are roughly arrival rate times mean time in system. Track which of those hold GPU pages, and compute their KV footprint separately."],
    ["Size with observed headroom", "Use per-replica measurements at target latency and failure assumptions. Check overload and cold-start scenarios rather than treating fleet capacity as one steady-state number."]
  ],
  P7: [
    ["Bound each tenant's work", "Treat admission, token or request quotas and memory occupancy as separate limits. A tenant sending long prompts can consume more GPU time than its request count suggests."],
    ["Keep one failure from spreading", "Use explicit timeouts, bounded queues and retry policies. Isolate resources or cap work so one tenant, worker or downstream service cannot exhaust capacity for everyone."],
    ["Measure per-tenant outcomes", "Look at latency, failures and goodput by traffic class. Prove policy behavior with an overload drill rather than assuming an overall average demonstrates fairness."]
  ],
  P8: [
    ["Version what can change results", "Track model, tokenizer, runtime, precision and serving configuration. Keep a known-good version and define performance and output checks before exposing real traffic."],
    ["Reveal risk with a small rollout", "Shadow or canary a representative traffic slice, accounting for warmup and cache differences. Compare correctness, tail latency and errors to a control."],
    ["Practice rollback", "Define what triggers rollback, who decides, and how to drain or handle in-flight requests. Test that the rollback path actually restores service under load."]
  ],

  E1: [
    ["Account for shared physical memory", "On unified-memory devices, the CPU, GPU and OS may share DRAM. Allocate room for the application and runtime; peak capacity is not all available for weights and KV."],
    ["Estimate decode from bandwidth", "Start with bytes read per token and effective memory bandwidth. Add context-dependent reads, then see how power mode or other memory users affect the measured rate."],
    ["Test sustained service", "Measure after warmup at the intended power mode. Thermal throttling and competition for memory may appear only once the device has been generating for a while."]
  ],
  E2: [
    ["Check the model and device contract", "Match file format, tokenizer, supported operators and quantization to the runtime and backend. Portability means the model can load and give correct outputs, not just that two runtimes accept an extension."],
    ["Verify execution placement", "Confirm which operations run on the accelerator and which fall back or fail. A slow host conversion or an unsupported op can dominate a nominally accelerated run."],
    ["Compare equivalent workloads", "Hold model and inputs fixed as far as possible and disclose format/precision changes. Compare startup, latency, peak memory and output quality before choosing."]
  ],
  E3: [
    ["Find the peak, not just the weight size", "Budget OS and runtime space, weights, KV, activations and scratch. Some formats map weights from files but still require extra memory during loading or dequantization."],
    ["Reduce the right term", "Smaller weights help the fixed footprint; shorter context or a narrower KV dtype helps growing state; smaller prefill chunks can lower transient peaks. These are not interchangeable fixes."],
    ["Test the longest supported input", "Check peak usage and latency on a full intended request and leave reserve for other processes. If a workload no longer fits, return a clear limit rather than letting the device run out of memory."]
  ],
  E4: [
    ["Draw a measurement boundary", "Measure energy over the same period as useful outputs. Average watts times seconds gives joules; divide useful tokens by joules for efficiency."],
    ["Sweep power and clocks", "Compare device modes at the same requests, concurrency and thermal state. Higher power can speed compute without helping a bandwidth-limited bottleneck."],
    ["Check sustained behavior", "Report warm and sustained rates, temperatures and latency constraints. A short peak result can favor a setting that throttles or wastes energy over time."]
  ],

  A1: [
    ["Model bursts separated by tool waits", "An agent can generate a tool call, pause while external work runs, then continue with tool results appended. Those waits are not GPU decode time, but cached state may still occupy memory."],
    ["Reuse only the unchanged prefix", "Tool results and altered history can change the sequence IDs from a point onward. Reuse compatible completed blocks where available and prefill new context."],
    ["Trade warm state against capacity", "Track paused sessions, resumed cache hits and end-to-end tool latency. Holding every idle session's pages can block active users; compare eviction or offload with recompute."]
  ],
  A2: [
    ["Account for retrieval outside the model", "An application fetches passages and inserts them into the prompt. Measure that retrieval delay separately from server TTFT and count the actual rendered token IDs."],
    ["See what the passages cost", "Extra chunks raise prefill work and KV occupancy even if the answer is short. Static instruction prefixes can be shared; query-specific passages usually cannot be reused as a prefix across unrelated requests."],
    ["Evaluate the quality trade-off", "Vary number and size of passages and measure client latency, GPU cost and answer quality together. Less context only wins if important evidence is still available."]
  ],
  A3: [
    ["Turn inputs into model features", "Image or audio preprocessing and an encoder can produce many features before the language decoder starts. Count encoder cost and resulting decoder context separately."],
    ["Reuse with a compatible key", "If caching features, key them by the input content and preprocessing/model settings. Identical pixels under different resize or encoder settings need not yield matching features."],
    ["Watch input sizes separately", "Two requests with the same text length can have very different image resolution, encoder time and memory. Batch and benchmark representative modal mixes."]
  ],
  A4: [
    ["Give the assistant a testable goal", "For a performance task, specify an observable symptom, a fixed reproduction and an acceptance criterion. Ask for candidate explanations, not an unmeasured optimization claim."],
    ["Verify the assumptions", "Read the changed code, rerun correctness checks and profile the same workload. If results disagree with the explanation, inspect the first diverging measurement."],
    ["Keep a decision record", "Save baseline, method, change and result. Use automation to repeat the experiment while retaining human review of which behavior is correct and whether the trade-off is acceptable."]
  ],
  A5: [
    ["Define a narrow interface", "Expose a precise operation or resource, such as a read-only metrics snapshot, with named fields and units. Discovering a tool is different from invoking it with arguments."],
    ["Validate and bound the request", "Treat tool input and returned text as untrusted data. Check types, timeouts and caller access; don't expose secrets or admin operations just because a client can use them."],
    ["Return data with context", "Include freshness and error information. A model can explain a metrics snapshot, but it may be stale and must not be treated as a substitute for the source of truth."]
  ],

  X1: [
    ["Choose the owner", "Give each device allocation, stream or event a single owner that releases it. A reference can borrow it, but moving ownership must leave the old object safe to destroy."],
    ["Respect asynchronous lifetime", "An object's last host reference may disappear before queued GPU reads finish. Coordinate completion or use a suitable stream-ordered lifetime before memory goes back into the pool."],
    ["Prove cleanup paths", "Test normal completion, early failures and moves. Keep error handling explicit; a successful release test on the happy path does not prove asynchronous reuse is safe."]
  ],
  X2: [
    ["Separate owned data from handoffs", "The request manager owns request lifetime. API, scheduler and executor can exchange IDs or work messages without all writing the same state concurrently."],
    ["Pick the synchronization boundary", "A queue transfers an event or plan, not ownership of unrelated buffers. Match mutex or atomic ordering to the actual happens-before relationship and keep blocking I/O away from the engine loop."],
    ["Test pressure and shutdown", "Exercise concurrent cancellation, completion and bounded-queue pressure. Verify that shutdown drains or rejects remaining work explicitly and no worker can use released request state."]
  ],
  X3: [
    ["Pool storage by lifetime", "Reserve a page or arena pool for objects with similar shape or lifetime. Use a free list or bump allocation rather than asking the general allocator for every hot-path object."],
    ["Track reuse explicitly", "Allocate an ID, record ownership, and free or reset only when no readers remain. Returning a page to the free list does not imply it contains a new request's data yet."],
    ["Compare the right costs", "Measure allocation latency, fragmentation and peak usage at steady load. A fixed pool avoids some allocation overhead but can exhaust under bursts or waste tail slots."]
  ],
  X4: [
    ["Separate contracts and targets", "Give reusable libraries, tests and benchmarks explicit build targets. Lock dependencies and compiler flags so measurements can be reproduced; a debug build is not a release speed baseline."],
    ["Catch the relevant failure mode", "Use sanitizers for CPU memory or race issues and an appropriate GPU checker for device errors. Keep deterministic correctness tests separate from performance pass/fail thresholds."],
    ["Run from a clean environment", "Record toolchain, configs and inputs. Measure performance on comparable builds and devices so a compiler change is not mistaken for an engine change."]
  ],
  X5: [
    ["Translate the requirement", "Consider whether the scheduling operation is insert, pop, update priority or lookup by request ID. For example, eviction by recency needs a fast lookup and a way to update order on each hit."],
    ["Choose structures together", "An LRU can combine a hash map of handles and a doubly linked order list. A scheduler may combine a priority queue with a cancellation map to avoid scanning every request."],
    ["Defend correctness and bounds", "Trace insertion, repeated updates and deletion with a tiny example. Explain time/space complexity and the edge cases that could leave a stale entry in the structure."]
  ],
  X6: [
    ["Separate I/O and compute", "An async handler can await sockets and queues without blocking peers. CPU-heavy tokenization or processing still ties up its event-loop thread unless moved to suitable workers or native code."],
    ["Think about process boundaries", "Threads may help I/O and native operations that release the GIL. Processes can isolate CPU-heavy Python work but charge serialization and data-transfer overhead."],
    ["Trace backpressure end to end", "Limit how much work is buffered and propagate cancellation to the engine. Measure event-loop delay and execution gaps under slow clients, not just requests per second."]
  ],
  X7: [
    ["Follow the operation dispatch", "Tensor metadata selects device and dtype kernels. A high-level call may launch several kernels asynchronously; Python's return time is not generally device completion time."],
    ["Find hidden transfers and sync", "A scalar read, device move or incompatible layout can wait or create a copy. Inspect shapes and the trace before changing GPU arithmetic. The caching allocator's reserved memory is not all live tensors."],
    ["Time eager and compiled paths fairly", "Separate warmup, compile and steady runs. Reuse shapes where appropriate and validate outputs after switching execution modes."]
  ],

  O1: [
    ["Layer the GPU software dependencies", "The host kernel driver exposes devices; CUDA userspace and the framework use that driver. Compiled kernels must support the hardware architecture. A library version alone cannot verify this stack."],
    ["Check a single-GPU operation first", "Record GPU, driver, runtime, framework and build versions and run a small device op. Then test multi-GPU communication so NCCL and topology failures can be isolated."],
    ["Keep the environment fingerprint", "Store the versions and job configuration with benchmarks and crash reports. A container isolates userspace but does not replace a missing or incompatible host driver."]
  ],
  O2: [
    ["Separate image, host and model files", "The image carries app and userspace dependencies; the host provides the driver and runtime access. Weights can be mounted or fetched instead of rebuilding the image for every model."],
    ["Request and validate devices", "Pass only needed devices and confirm the process actually runs on them. Check shared-memory needs if workers communicate locally and keep access narrowly scoped."],
    ["Start and inspect reproducibly", "Run a known request through the packaged server, check readiness and metrics, and record pinned versions and commands. Building an image is not proof that GPU execution works."]
  ],
  O3: [
    ["Request a schedulable GPU", "A device plugin advertises resources; pods request them and placement rules select suitable nodes. Inspect why a pod is pending before blaming the inference server."],
    ["Make readiness match serving", "Load weights and perform warmup before declaring the pod ready. Use the startup probe to allow cold initialization and readiness to control routing."],
    ["Scale and drain", "Drive scaling from a useful workload signal, then account for provisioning and cold start. Test that scale-down stops routing new work and lets active requests finish or fail explicitly."]
  ],
  O4: [
    ["Split time-to-ready into phases", "Timestamp scheduling, image pull, model fetch, deserialization, transfer to device, optional compile/capture and warmup. Compare a cold node to a warm cache to identify the costly phase."],
    ["Optimize the measured bottleneck", "Local weight caches help fetch time, while image trimming helps image pull. Parallelizing two phases only helps if they do not fight for the same disk, link or memory."],
    ["Verify usable readiness", "After optimization, send a real request as soon as the pod is marked ready and record its first-token latency. Reporting a fast health endpoint is not enough."]
  ],
  O5: [
    ["Run correctness before speed", "Verify known inputs and model outputs, including batched and edge cases. A faster build that skips work or changes the answer must not pass the performance gate."],
    ["Calibrate variance", "Compare same hardware, versions and workloads after warmup. Choose a regression threshold outside normal noise and retain artifacts so reviewers can distinguish flaky measurements from changes."],
    ["Gate the right signal", "Check service metrics like p95/p99 or tokens/s alongside targeted kernel benches. Keep failures explicit instead of marking a missing GPU run as a pass."]
  ],
  O6: [
    ["Match capacity to a job", "Choose instance or cluster shape by memory, topology, quota and expected lifetime. Use schedulable resources and the same environment configuration to make runs comparable."],
    ["Track setup and useful time", "An instance can be billable while downloading weights, waiting or warming. Include that time in cost estimates and use interruptible capacity only where work can be safely resumed or rerun."],
    ["Provision, measure, tear down", "Keep infrastructure declarations reproducible. Record device placement and results, then verify the temporary resources were released."]
  ],
};
