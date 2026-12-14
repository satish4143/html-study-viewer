// Design course, units 9–12: failure & tests, patterns, trade-offs & communication, capstone.
window.DESIGN_UNITS = window.DESIGN_UNITS || [];
window.DESIGN_UNITS.push(
{
  id: "U9", week: 9, title: "Failure, testing & observability", skill: 9, color: "#c0392b",
  why: "A design is only finished when you know how it fails, how you will test it, and how you will see it misbehave in production. These are design inputs (seams, state, messages), not afterthoughts.",
  ideas: [
    { h: "Failure taxonomy", p: "Invalid input; resource exhaustion; dependency failure (runner, disk, network); timeout; cancellation; partial failure; programmer bug. Each gets a decision: PREVENT (validate/admission), HANDLE (retry/degrade), PROPAGATE (typed error to the caller), or CRASH (invariant violated)." },
    { h: "Partial failure & cleanup", p: "Ask for every operation: if it fails halfway, what state remains? Make the answer 'unchanged' (check-then-act, or rollback) or 'a known intermediate state with a cleanup path'. Release resources on every exit path (RAII, finally, context manager)." },
    { h: "Seams for testing", p: "Inject what you cannot control: time (clock), randomness (seeded RNG), neighbors (fake KV manager, fake runner). If a unit cannot be tested without the GPU, you drew the boundary in the wrong place." },
    { h: "Test pyramid for designs", p: "Unit tests per pure function and per state machine table; property tests for invariants and round-trips; integration test with fakes for the full loop; a few end-to-end tests with the real model." },
    { h: "Property tests", p: "State an always-true sentence and let a generator try to break it: decode(encode(s)) == s; free + used == total after any random operation sequence; terminal states absorb all events." },
    { h: "Observability by design", p: "Counters (events), gauges (queue depth, blocks in use), histograms (latency). Emit on state transitions and at limits. Add a request id to every log line. Ask: what number would tell me this component is unhealthy?" }
  ],
  worked: {
    title: "Harden the block manager",
    req: "Take the KV block manager from U7 and add failure handling, tests and metrics.",
    steps: [
      ["Failure list by operation", "allocate: no capacity, unknown id, duplicate id. append_slot: no capacity, unknown id. free: unknown id, double free.", "9 failure cases."],
      ["Decide per failure", "no capacity → PROPAGATE typed NoCapacity (scheduler decides). Duplicate id → CRASH-level programmer error (assert). Unknown id on free → HANDLE (no-op, idempotent).", "Table: failure → decision."],
      ["Partial failure", "allocate needs N blocks: check first, then take. State unchanged on failure.", "Postcondition: failed call has no effect."],
      ["Seams", "Manager is pure in-memory with injected sizes; no clock, no GPU.", "Fully unit-testable."],
      ["Property test", "Random sequence of allocate/append/fork/free; after each: I1–I5 hold.", "One test covers hundreds of interleavings."],
      ["Metrics", "free_blocks gauge, allocation_failures counter, cow_copies counter, fragmentation = blocks held but unused slots / total.", "4 numbers to alert on."]
    ]
  },
  transfer: { req: "10 minutes: list 8 tests and 4 metrics for a function that splits documents into token chunks with overlap.", hint: "Boundary tests (empty, exact multiple), property: concatenation minus overlap equals the original; a metric: chunk count histogram." },
  exercise: {
    id: "U9-ex", title: "Admission controller with token buckets",
    req: "Design an admission controller in front of an inference engine: each tenant has a rate limit (requests per second with a burst allowance) and the system has a global limit on concurrent in-flight requests. Rejected requests must tell the client when to retry. Time-based logic must be testable.",
    intro: "Focus on failure, testing and metrics. 30 minutes.",
    sheet: [
      { k: "analysis", label: "Requirement analysis", prompt: "Nouns, verbs, rules, numbers, hidden questions (short).", ref: "Nouns: tenant, bucket (tokens, capacity, refill rate, last_refill), in-flight count, decision.\nVerbs: try_acquire(tenant) → Admit | Reject(retry_after); release(tenant) when the request ends.\nRules: tenant never exceeds rate+burst; global in-flight ≤ limit; every admit is matched by exactly one release.\nHidden: unknown tenant (default bucket?), clock jumps, many tenants (memory growth: evict idle buckets), release lost on crash (leak) → lease timeout, thread safety." },
      { k: "design", label: "Units & state", prompt: "Classes/functions, state, owners.", ref: "Clock (interface, injected): now().\nTokenBucket — state: tokens, capacity, rate, last_refill; refill(now) pure from elapsed time; try_take() → ok | wait_time. Lives per tenant.\nAdmissionController — owns: map tenant → TokenBucket, in-flight counter; try_acquire(tenant), release(ticket). Returns a Ticket (RAII/context) that releases on close.\nAll mutations behind one lock or one owner thread (it is tiny and hot)." },
      { k: "fail", label: "Failure matrix", prompt: "For each failure: prevent / handle / propagate / crash.", ref: "Over rate → PROPAGATE Reject(retry_after = time until 1 token).\nGlobal limit → PROPAGATE Reject(overloaded).\nClient crashes without release → HANDLE: Ticket has a lease deadline; reaper releases expired tickets.\nClock goes backwards → HANDLE: clamp elapsed to ≥ 0.\nRelease twice → HANDLE: idempotent ticket.\nNegative rate/capacity → PREVENT in constructor." },
      { k: "tests", label: "Ten tests", prompt: "Include a property test and fake-clock tests.", ref: "1 empty bucket rejects; 2 refill after fake clock advance; 3 burst up to capacity then reject; 4 never exceeds capacity after long idle; 5 retry_after is exact; 6 global limit; 7 ticket release is idempotent; 8 lease expiry frees capacity; 9 clock moving backwards; 10 property: over any random sequence of try/advance, admitted ≤ capacity + rate × elapsed." },
      { k: "metrics", label: "Metrics", prompt: "Five numbers you would alert on.", ref: "admitted_total, rejected_total{reason}, in_flight gauge, tenants_tracked gauge, retry_after histogram, lease_expirations_total (should be ~0)." },
      { k: "seam", label: "Seams & extensions", prompt: "What do you inject; what changes if you scale to many replicas?", ref: "Inject Clock and config. Many replicas: per-replica buckets give an approximate global limit; exact limits need a shared store (adds latency/failure modes) — decide by how strict the product must be." }
    ],
    rubric: ["Clock injected (no hidden time source)", "Release modeled as a ticket/RAII with idempotence and lease", "Each failure mapped to prevent/handle/propagate/crash", "A property test stated as an invariant over random sequences", "Metrics include rejects by reason", "Distributed trade-off acknowledged"]
  },
  mistakes: ["Tests that need the real GPU/clock.", "Catch-all exception handlers that hide invariant violations.", "No cleanup path when the client disappears.", "Metrics only for success."],
  link: "Production-readiness for serving (SLOs, rate limits, admission) is mostly this skill: failure policy + injectable seams + the right numbers."
},

{
  id: "U10", week: 10, title: "Change & extension: patterns at real seams", skill: 10, color: "#8e44ad",
  why: "Patterns are names for solutions to recurring forces. Use them in this order: find the variation point, state the force, then pick the pattern. Never the other way round.",
  ideas: [
    { h: "Variation point first", p: "Ask: 'what exactly will change, and who changes it?' Sampling method (user per request), scheduling policy (operator via config), backend (deployment). Different changers → different mechanisms (parameter, config, plug-in)." },
    { h: "Strategy for algorithm choice", p: "An interface with one method and several implementations, chosen at construction. Replaces if/else chains on a mode flag." },
    { h: "Chain/pipeline for composable steps", p: "Logits processors (temperature, top-k, top-p, grammar mask) compose in order; each takes and returns logits. Order is part of the contract." },
    { h: "Registry + factory", p: "Create implementations from a name in config. New implementation = register one constructor; nothing else edited." },
    { h: "Adapter for foreign APIs", p: "Define the interface you WANT (ModelBackend) and wrap each library behind it. Your code never mentions the library." },
    { h: "Rule of three-ish / YAGNI", p: "Do not add an interface for hypothetical variation. The second implementation (or a stated requirement) justifies it; refactoring to an interface then is cheap." },
    { h: "Observers/hooks for cross-cutting concerns", p: "Metrics and logging subscribe to events instead of being threaded through every method." }
  ],
  worked: {
    title: "Sampler as a chain of logits processors",
    req: "Support greedy, temperature, top-k, top-p, and later grammar-constrained decoding, chosen per request.",
    steps: [
      ["Find the variation", "Per-request combination of steps; new steps appear over time (grammar).", "Variation = which processors, in what order."],
      ["Pick the mechanism", "Per-request data → build a pipeline from request params, not global config.", "Pipeline built by a factory from SamplingParams."],
      ["Define the contract", "Processor: logits → logits (may mask). Selector: logits → token id.", "Two tiny interfaces; processors compose, one selector at the end."],
      ["Order matters", "Temperature before top-p; masks before selection.", "Order specified in the factory, documented, tested."],
      ["State?", "Grammar processor has per-request state (parser position); others stateless.", "Processors that need state are created per request; stateless ones are shared."],
      ["Extension test", "Add 'repetition penalty': one class + one factory line. No other edits.", "The seam is correct."]
    ]
  },
  transfer: { req: "10 minutes: a service must export metrics to Prometheus today and maybe StatsD later. Pick the mechanism and sketch the interface.", hint: "Variation changer = deployment config → interface MetricsSink + registry by name; instrumentation code depends only on the interface; adapter per backend." },
  exercise: {
    id: "U10-ex", title: "Pluggable sampling pipeline + model backend adapter",
    req: "Design (1) a sampling pipeline: temperature, top-k, top-p, repetition penalty, optional grammar mask, then a selector (greedy or random); built per request from parameters; and (2) a ModelBackend abstraction so the engine can run on PyTorch, TensorRT-style engines or llama.cpp chosen by configuration.",
    intro: "State the variation point and its changer before choosing a pattern. 30 minutes.",
    sheet: [
      { k: "vary", label: "Variation points & changers", prompt: "What varies, who decides it, when?", ref: "Sampling steps: user, per request.\nSelector (greedy/random): user, per request.\nBackend: operator, at deployment/startup.\nNot varying (stay concrete): the engine loop, KV manager API, request lifecycle." },
      { k: "ifaces", label: "Interfaces & contracts", prompt: "Write the small interfaces.", ref: "LogitsProcessor: process(logits, context) → logits   (context: generated ids so far; processors may keep per-request state)\nSelector: select(logits, rng) → token_id\nSamplerPipeline: [processors…] + selector; run(logits, context) → token_id\nModelBackend: load(config) ; prefill/decode(batch) → logits ; kv_layout() ; close()" },
      { k: "build", label: "Construction", prompt: "How is each pipeline/backends created?", ref: "SamplerFactory.from_params(SamplingParams) → pipeline: always appends in the documented order: repetition penalty → temperature → top-k → top-p → grammar mask → selector.\nBackendRegistry: map name → constructor; engine config says backend: 'torch' | 'trt' | 'llamacpp'. Adapters translate the library's API to ModelBackend; engine code never imports a library." },
      { k: "state", label: "State & lifetimes", prompt: "Which pieces are shared, which per request?", ref: "Stateless processors (temperature, top-k, top-p): can be shared singletons.\nStateful (grammar mask position, repetition history): created per request and released with the request.\nBackend: one per process; owns device memory; created at startup, closed at shutdown." },
      { k: "ext", label: "Extension proof", prompt: "Show the edit list for a new processor and a new backend.", ref: "New processor: one class + one line in the factory ordering. New backend: one adapter + registry entry. Zero edits in scheduler, KV manager, engine loop. If your list is longer, the seam is in the wrong place." },
      { k: "notdo", label: "What you refused to abstract", prompt: "Name two things you did not turn into interfaces and why.", ref: "SamplingParams (plain immutable data). The engine loop (single implementation, changing it is a rewrite not a plug-in). Premature interfaces for the KV manager are only justified once a second allocator exists." }
    ],
    skeleton: {
      neutral: "interface LogitsProcessor { process(logits, ctx) -> logits }\ninterface Selector        { select(logits, rng) -> token }\nclass SamplerPipeline     { processors: list<LogitsProcessor>, selector ; sample(logits, ctx) -> token }\nfunction build_sampler(params) -> SamplerPipeline\ninterface ModelBackend    { load(cfg) ; forward(batch) -> logits ; close() }\nclass BackendRegistry     { register(name, ctor) ; create(name, cfg) -> ModelBackend }",
      py: "import math\nimport random\n\n\nclass Temperature:\n    def __init__(self, t):\n        self.t = t\n\n    def process(self, logits, ctx):\n        return [x / self.t for x in logits]\n\n\nclass TopK:\n    def __init__(self, k):\n        self.k = k\n\n    def process(self, logits, ctx):\n        cutoff = sorted(logits, reverse=True)[min(self.k, len(logits)) - 1]\n        return [x if x >= cutoff else -math.inf for x in logits]\n\n\nclass Greedy:\n    def select(self, logits, rng):\n        return max(range(len(logits)), key=lambda i: logits[i])\n\n\nclass Sampled:\n    def select(self, logits, rng):\n        m = max(logits)\n        weights = [math.exp(x - m) for x in logits]\n        return rng.choices(range(len(logits)), weights)[0]\n\n\nclass SamplerPipeline:\n    def __init__(self, processors, selector):\n        self.processors = processors\n        self.selector = selector\n\n    def sample(self, logits, ctx, rng):\n        for p in self.processors:\n            logits = p.process(logits, ctx)\n        return self.selector.select(logits, rng)\n\n\ndef build_sampler(temperature=1.0, top_k=None, greedy=False):\n    processors = []\n    if not greedy:\n        processors.append(Temperature(temperature))\n        if top_k:\n            processors.append(TopK(top_k))\n    return SamplerPipeline(processors, Greedy() if greedy else Sampled())\n\n\nclass BackendRegistry:\n    def __init__(self):\n        self._ctors = {}\n\n    def register(self, name, ctor):\n        self._ctors[name] = ctor\n\n    def create(self, name, cfg):\n        if name not in self._ctors:\n            raise KeyError(f\"unknown backend {name!r}; known: {sorted(self._ctors)}\")\n        return self._ctors[name](cfg)\n\n\nif __name__ == \"__main__\":\n    logits = [1.0, 3.0, 2.0, 0.5]\n    assert build_sampler(greedy=True).sample(logits, [], random.Random(0)) == 1\n    assert build_sampler(top_k=1).sample(logits, [], random.Random(0)) == 1\n    print(\"ok\")",
      cpp: "class LogitsProcessor {\npublic:\n    virtual ~LogitsProcessor() = default;\n    virtual void process(std::vector<float>& logits, const std::vector<int>& ctx) = 0;\n};\n\nclass Selector {\npublic:\n    virtual ~Selector() = default;\n    virtual int select(const std::vector<float>& logits, std::mt19937& rng) const = 0;\n};\n\nclass SamplerPipeline {\npublic:\n    SamplerPipeline(std::vector<std::unique_ptr<LogitsProcessor>> procs, std::unique_ptr<Selector> sel);\n    int sample(std::vector<float> logits, const std::vector<int>& ctx, std::mt19937& rng);\n};\n\nclass ModelBackend {\npublic:\n    virtual ~ModelBackend() = default;\n    virtual std::vector<float> forward(const BatchPlan& plan) = 0;\n};"
    },
    rubric: ["Variation point AND its changer named before any pattern", "Per-request vs per-deployment mechanisms differ", "Stateful processors are per request; stateless are shared", "Extension edit lists are one class + one registration", "At least two things deliberately NOT abstracted", "Order of processors is part of the documented contract"]
  },
  mistakes: ["Pattern names before forces.", "One interface per class.", "Global registry mutated at import time without documentation.", "Sharing stateful processors across requests."],
  link: "Sampler chains, attention-backend selection, quantization schemes, schedulers — real engines are mostly these four patterns."
},

{
  id: "U11", week: 11, title: "Trade-offs & communicating a design", skill: 11, color: "#2c3e50",
  why: "A design you cannot explain does not exist in an interview or a review. This unit trains the fixed order of speaking and the trade-off matrix that makes decisions defensible.",
  ideas: [
    { h: "Decide on the driving requirement", p: "Every design has one or two requirements that dominate (latency, memory, simplicity, correctness under sharing). Compare options on THOSE, not on every criterion." },
    { h: "Alternatives matrix", p: "Rows = options (at least two real ones). Columns = 4–6 criteria. Mark each cell with a short fact, not an adjective. End with the choice and the condition under which you would switch." },
    { h: "Say what you reject and why", p: "'I rejected a per-token allocation because…' shows judgment. Interviewers listen for the alternatives you considered." },
    { h: "Three diagrams", p: "Components (boxes + ownership words), sequence (one scenario with payloads), state machine (if any). Draw in this order." },
    { h: "Numbers anchor arguments", p: "Block size 16 tokens → waste ≤ 15 tokens per sequence; at 1000 sequences that is bounded and small. Any number beats 'faster' or 'bigger'." },
    { h: "Decision note (ADR)", p: "Context → Options → Decision → Consequences → Revisit-when. Five short paragraphs; they survive after the meeting." },
    { h: "Speaking order", p: "Frame the problem → state assumptions and numbers → options → choice → data/flow walk-through → failure & tests → extensions. Same order every time." }
  ],
  worked: {
    title: "Prefix cache: hashing blocks vs radix tree",
    req: "Many requests share long prefixes (system prompt). Avoid recomputing KV for shared prefixes.",
    steps: [
      ["Driving requirement", "Correctness with sharing (never serve wrong KV) and hit rate at acceptable lookup cost.", "Criteria: correctness risk, hit granularity, lookup cost, eviction simplicity, memory overhead."],
      ["Option A: hash chain of full blocks", "Block key = hash(parent block key, block tokens). Map key → block id. Lookup walks the prompt block by block.", "Simple map; block-aligned hits only; hash collisions need strong hash or token verification."],
      ["Option B: radix tree on tokens", "Tree of token runs; node holds KV blocks; longest-prefix match.", "Finer granularity; supports splitting nodes; more code; eviction by leaves is natural."],
      ["Compare on the driver", "Both can be correct. A is simpler to reason about with paged blocks. B gives partial-block hits but needs node splitting and locking while in use.", "Choose A for first version."],
      ["Switch condition", "Measured hit rate loss from block alignment is significant, or many branching conversations.", "Written in the note."],
      ["Say risks", "Eviction while a request still uses a cached block → refcount pins it. Cross-tenant sharing leaks via timing → tenant salt in the key.", "Two risks named with mitigations."]
    ]
  },
  transfer: { req: "10 minutes, out loud: explain choosing between a single global queue and per-tenant queues for admission.", hint: "Driver = fairness vs simplicity; state numbers (tenant count); name when you would switch." },
  exercise: {
    id: "U11-ex", title: "One-page design doc: prefix caching on top of the block manager",
    req: "Using your U7 block manager, write a one-page design for prefix caching: cached prefixes survive request completion, are shared by later requests, and are evicted under memory pressure without ever corrupting a running request.",
    intro: "Write it as you would present it in 5 minutes. 35 minutes.",
    sheet: [
      { k: "frame", label: "Problem, assumptions, numbers", prompt: "Frame it in 4–5 lines.", ref: "System prompt ≈ 1,500 tokens shared by 90% of requests; block size 16 → ~94 blocks reused per request. Recompute cost of prefill dominates TTFT, so hits matter. Assume exact-prefix matching; model weights fixed; tenants isolated." },
      { k: "options", label: "Alternatives matrix", prompt: "Two options, 4–5 criteria with facts.", ref: "A hash-chain of full blocks vs B radix tree.\nCorrectness: A simple (key = hash(parent, tokens)); B needs node split logic.\nGranularity: A block-aligned (loses < 1 block); B exact.\nLookup: A O(prompt/blocksize) map hits; B O(prompt) tree walk.\nEviction: A LRU over refcount-0 cached blocks; B LRU over leaves.\nMemory overhead: A map entry per block; B per node." },
      { k: "decision", label: "Decision & revisit-when", prompt: "Pick, justify on the driver, name the switch condition.", ref: "Choose A: fits paged blocks, least code, easy invariants. Revisit when measured hit loss from block alignment > ~10% or workloads branch heavily." },
      { k: "design", label: "Data & flow", prompt: "State added to the manager; flow for admit, finish, evict.", ref: "State: cache_map: key → block id; per-block: key, refcount, last_used. Cached blocks with refcount 0 live in an evictable LRU.\nAdmit: walk prompt blocks, look up keys; pin hits (refcount+1); allocate only the rest. Finish: for full blocks insert keys (if absent); decrement refs; blocks with ref 0 and a key move to the evictable LRU; others go to free list.\nEvict: when free list is empty take LRU evictable block, remove its key, reuse." },
      { k: "invs", label: "Invariants & risks", prompt: "What could corrupt a running request; how do you prevent it?", ref: "Never evict a block with refcount>0 (pin on hit). Never write into a shared block (copy-on-write from U7). Key must include everything that affects KV values: tokens, parent chain, adapter/LoRA id, tenant salt. Hash collisions: verify token ids on hit or use 128-bit hash." },
      { k: "tests", label: "Tests & metrics", prompt: "5 tests and 3 metrics.", ref: "Tests: same prefix twice hits; different tenant never hits; eviction never frees pinned block; property: free+cached+used == total; partial last block never cached.\nMetrics: block hit rate, evictions/s, cached blocks gauge." }
    ],
    rubric: ["Driving requirement named before comparing", "Options compared with facts/numbers, not adjectives", "A clear decision plus the condition to switch", "Data and flow for admit, finish and evict", "Correctness risks (pinning, CoW, key contents, tenant isolation) named", "Could be delivered in 5 minutes in the speaking order"]
  },
  mistakes: ["Listing pros/cons of everything.", "Choosing the clever option by default.", "No switch condition.", "Diagrams without ownership words."],
  link: "Design reviews at inference teams are literally this document: 'We chose block-hash prefix caching; here is when we would move to a radix tree.'"
},

{
  id: "U12", week: 12, title: "Capstone: design a mini inference engine", skill: 12, color: "#d35400",
  why: "Combine every skill on one whole system. The output is a design document, a skeleton, a test list — and then a thin working slice with a fake model so you prove the design runs.",
  ideas: [
    { h: "Use the loop, in order", p: "Clarify → Data → Split → Contract → Trace → Stress → Decide. Time-box each; the capstone is practice for both interviews and real design reviews." },
    { h: "Vertical slice first", p: "Implement the thinnest end-to-end path (submit → schedule → fake model → stream → finish) before any component is deep. It exposes wrong interfaces quickly." },
    { h: "Fakes are a design tool", p: "A fake runner returning scripted tokens forces the ModelRunner interface to be small and the engine to be testable without a GPU." },
    { h: "Count the decisions", p: "A good capstone doc contains 5–8 explicit decisions with alternatives. If you cannot list them, you did not decide — you drifted." },
    { h: "Teach it back", p: "Explain the design to someone (or record yourself) in 8 minutes. Where you stumble is where the design is vague." }
  ],
  worked: {
    title: "How to approach the capstone (outline)",
    req: "Design a mini engine: HTTP-like API → engine loop → scheduler → KV block manager → model runner (fake first) → sampler → detokenizer → streaming back.",
    steps: [
      ["Clarify", "Targets: 100 concurrent streams, TTFT < 1 s, 50 tok/s per stream on one GPU; text in, text out; cancel; overload behavior.", "Nouns/verbs/rules/numbers + assumptions list."],
      ["Data", "Request, SamplingParams, BatchPlan, block tables, tokenizer, per-request output queues.", "State table with lifetimes."],
      ["Split", "Tokenizer, Engine facade, EngineLoop, Scheduler(+Policy), BlockManager, ModelRunner(+Backend), Sampler pipeline, OutputRouter, Metrics.", "One-sentence responsibility each."],
      ["Contract", "generate()/stream/cancel API; schedule(); allocate/append/free; execute(plan).", "Signatures + error table."],
      ["Trace", "Submit→finish; cancel mid-flight; out-of-blocks preemption.", "Three traces with control/data/ownership."],
      ["Stress", "New sampler; new backend; 10× traffic; prefix caching; multi-GPU later.", "Which units change in each case."],
      ["Decide", "Single loop vs per-request tasks; block size; recompute vs swap on preemption; FCFS vs priority.", "5–8 decision notes."]
    ]
  },
  transfer: { req: "Teach-back: 8 minutes out loud with no notes using only your three diagrams.", hint: "Record yourself; check against the speaking order from U11." },
  exercise: {
    id: "U12-ex", title: "Capstone design document + vertical slice",
    req: "Produce the complete design for the mini inference engine described above, then implement a vertical slice with a fake model in the language of your choice: request lifecycle (U6), scheduler with token budget (U8), block manager (U7) and an output stream, plus tests from U9.",
    intro: "Spread across the week: Day 1 clarify/data, Day 2 split/contract, Day 3 traces/decisions, Day 4 vertical slice, Day 5 tests + teach-back. Use the sheet as the document outline.",
    sheet: [
      { k: "clarify", label: "1 · Clarify", prompt: "Four lists, numbers, hidden requirements, assumptions.", ref: "Include: concurrent streams, TTFT/ITL targets, max prompt and output lengths, cancel, overload response, one model/one GPU, no persistence. Assumptions explicit." },
      { k: "data", label: "2 · Data", prompt: "State table with lifetime, owner, invariants.", ref: "Per request: Request (state machine), output queue. Per step: BatchPlan. Per process: BlockManager, Tokenizer, Backend. Invariants: free+used=total; blocks held ⇔ RUNNING; one final result." },
      { k: "split", label: "3 · Split", prompt: "Boxes, responsibilities, relationships (owns/uses/creates).", ref: "Engine (facade) OWNS EngineLoop; EngineLoop OWNS Scheduler, OutputRouter, Metrics and USES ModelRunner; Scheduler USES BlockManager and SchedulingPolicy; ModelRunner OWNS Sampler pipeline; Tokenizer is USED by Engine at the edges." },
      { k: "contract", label: "4 · Contracts", prompt: "Public API and internal interfaces, errors.", ref: "Client: generate(prompt, params) → Stream; cancel; typed errors (Overloaded, Timeout, Invalid). Internal: schedule() → BatchPlan; BlockManager API; ModelRunner.execute(plan) → tokens; Sampler.sample." },
      { k: "trace", label: "5 · Traces", prompt: "Happy, cancel, out-of-blocks — with control/data/ownership.", ref: "Write each as numbered steps naming the unit, the payload on each arrow, and the resource that changes owner." },
      { k: "stress", label: "6 · Stress", prompt: "Five changes and the units each touches.", ref: "New sampler → factory only. New backend → adapter + registry. Prefix cache → BlockManager + Scheduler lookup. 10× traffic → admission + multiple engine replicas behind a router. Tensor parallel → ModelRunner internals, unchanged outward contract." },
      { k: "decide", label: "7 · Decisions", prompt: "5–8 decisions each with an alternative and switch condition.", ref: "Single owner loop vs async tasks · block size · recompute vs swap on preemption · FCFS vs priority · bounded output queue policy · where tokenization runs (edge vs loop) · fake runner contract." },
      { k: "tests", label: "8 · Tests & metrics", prompt: "Test list by level; the metrics list.", ref: "Unit: state-machine table, block manager invariants, sampler processors. Property: round-trip, conservation, fuzz of submit/cancel. Integration: fake runner end to end. Metrics: queue depth, running, tokens/step, block utilization, TTFT/ITL histograms, rejects." }
    ],
    rubric: ["Document follows the 7-step loop in order", "5–8 explicit decisions with alternatives and switch conditions", "Every arrow has a relationship word and a payload", "Vertical slice runs with a fake model", "Tests include an invariant fuzz", "You can present it in 8 minutes without notes"]
  },
  mistakes: ["Deep-diving one box (e.g. the scheduler) and leaving others undefined.", "Real model before the fake works.", "No written decisions.", "Skipping teach-back."],
  link: "After this unit you can read any inference engine's source by asking: units, owners, state machine, seams, loop. That is the skill that made it easy to see through the architecture."
}
);
