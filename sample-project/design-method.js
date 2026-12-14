// Design skills — reference content (language-neutral): the loop, the lenses, decision guides, patterns, smells, skills, interview protocol.
window.DESIGN_METHOD = {
  intro: "Coding skill = turning a decision into lines. Design skill = making the decisions. You already have the first one. This track trains the second one: a repeatable way to go from a requirement to units (functions, classes, modules), state, contracts and flows — before any line is written. Nothing here depends on a language.",

  loop: [
    { n: 1, name: "Clarify", ask: "What is being asked, by whom, with what inputs and outputs, and what is NOT asked?",
      do: ["Underline the Nouns (data), Verbs (operations), Rules (always-true constraints) and Numbers (sizes, rates, limits).", "Write each verb as a signature: inputs → outputs. No bodies.", "List what the text does not say: empty input, errors, scale, who calls it, how often, one thread or many.", "Ask the interviewer/stakeholder, or write your assumption down loudly."],
      out: "Four lists + a list of assumptions", red: "Starting to code the clever part (the algorithm) before you can say what the caller will type.", mins: "3–5 of 45" },
    { n: 2, name: "Data", ask: "What must be remembered between calls, how long does it live, and who owns it?",
      do: ["List every piece of state. Give each a lifetime: per call, per request, per object, per process, persisted.", "Mark one source of truth; mark everything else as derived (a cache you could rebuild).", "Write the invariants: statements that are true between any two calls.", "Separate configuration (fixed after creation) from runtime state (mutates)."],
      out: "State table: name · lifetime · owner · mutated by · invariant", red: "State that is secretly passed around as globals or parameters of ten functions.", mins: "5 of 45" },
    { n: 3, name: "Split", ask: "Which unit is responsible for each piece of work and each piece of state?",
      do: ["Give every unit a one-sentence responsibility without the word 'and'.", "Put each verb with the state it needs. A method that touches none of the object's state does not belong in it.", "Make one orchestrator that reads like the requirement bullet list; push focused jobs into helpers.", "Split into a new class only when lifetime, reason-to-change, invariant or swappability differs."],
      out: "Boxes with one-line responsibilities + which state each owns", red: "One giant function; or ten classes that each have a single method and no state.", mins: "5–8" },
    { n: 4, name: "Contract", ask: "From the caller's side, what is the smallest, hardest-to-misuse interface?",
      do: ["Write the caller's code first (usage sketch), then the signatures.", "State preconditions, postconditions and the error contract (what fails, how it is reported).", "Hide anything the caller should not rely on (order of calls, internal layout).", "Decide ownership of arguments and results: copy, move, borrow, share."],
      out: "Usage sketch + signatures + error table", red: "'Call A, then B, then C or it breaks' (temporal coupling).", mins: "5" },
    { n: 5, name: "Trace", ask: "If I run three scenarios through the boxes, do control, data and memory flow make sense?",
      do: ["Happy path, edge case, failure case — step by step through the units.", "Control flow: who calls whom, who owns the loop. Data flow: what is copied or moved at each arrow. Ownership flow: who allocates and who frees/cleans up.", "Check every invariant after every step. Check every resource is released on every path."],
      out: "Three short sequence traces", red: "Design looks fine as boxes but you cannot say who frees the thing at the end.", mins: "5–8" },
    { n: 6, name: "Stress", ask: "Which likely change or load breaks this design, and is the break cheap to fix?",
      do: ["Ask: 2 instances? 10× scale? concurrent callers? new algorithm? persist/reload? cancel mid-way?", "Add an extension seam only where change is likely or stated. Do not generalize blindly.", "Find the hot path versus the cold path; keep the hot path simple."],
      out: "A short list: 'if X changes, I touch only Y'", red: "Abstraction for a variation nobody asked for (speculative generality).", mins: "3–5" },
    { n: 7, name: "Decide", ask: "Which alternative did I choose, why, and what would change my mind?",
      do: ["Name at least two alternatives for the biggest decision.", "Compare on the driving requirement (not on everything).", "Write the test list: unit, property, integration; the three failure tests.", "Say the risks out loud. Decisions you can defend beat designs that look clever."],
      out: "Decision note + test list", red: "Never saying why; presenting one option as the only possibility.", mins: "3–5" }
  ],

  lensesIntro: "Requirements rarely say these things out loud, but each one changes the design. Run through the nine lenses on every requirement. A lens that finds nothing takes ten seconds; a lens that finds something saves a rewrite.",
  lenses: [
    { id: "behavior", icon: "🎯", name: "Behavior", q: "What operations exist, with what inputs/outputs, in what order?",
      changes: "Becomes the public methods and the order constraints (lifecycle).",
      probe: ["Which verbs are public and which are internal?", "Which must happen before which?", "What is the output when input is empty or huge?"],
      ex: "Tokenizer: train → encode → decode. 'train' must finish before 'encode' makes sense, so state must survive between calls." },
    { id: "data", icon: "🧱", name: "Data & lifetime", q: "What is the state, how big, how long does it live, who owns it?",
      changes: "Decides which things are fields, which are locals, which become their own class.",
      probe: ["Per call, per request, per object, per process, persisted?", "Source of truth vs derived/cached?", "Mutable or fixed after creation?"],
      ex: "Pair counts live only during train (local). Merge rules live as long as the tokenizer (field)." },
    { id: "change", icon: "🔀", name: "Change", q: "What is most likely to vary or be replaced?",
      changes: "Puts an interface (a seam) exactly there; everything else stays concrete.",
      probe: ["Algorithm replaceable? (BPE vs WordPiece)", "Backend replaceable? (PyTorch / TRT / llama.cpp)", "Policy replaceable? (FCFS vs priority scheduling)"],
      ex: "Scheduler policy and sampler strategy are real variation points in inference. Tokenizer file format may also change." },
    { id: "speed", icon: "⚡", name: "Speed", q: "Which path is hot (called per token / per step) and which is cold (setup)?",
      changes: "Hot path: no allocation, no copying, simple data. Cold path: clarity wins.",
      probe: ["Called per request? per step? per token?", "Complexity of the hot operation?", "What is precomputed once?"],
      ex: "Block-table lookup runs every decode step — keep it an array index. Building the vocabulary runs once — keep it readable." },
    { id: "concurrency", icon: "🧵", name: "Concurrency", q: "Who calls this, from which threads/processes, and who owns the loop?",
      changes: "Decides single-writer ownership, queues, and where locks (if any) live.",
      probe: ["Is state mutated from more than one thread?", "Is there a bounded queue between producer and consumer?", "How does a caller cancel?"],
      ex: "API threads only enqueue; the engine loop is the single owner of scheduler state — no locks inside the scheduler." },
    { id: "failure", icon: "🧯", name: "Failure", q: "What can go wrong, and for each: prevent, handle, propagate or crash?",
      changes: "Adds error contracts, rollback, cleanup on every path.",
      probe: ["Invalid input? Out of memory/blocks? Timeout? Dependency died?", "Partial failure halfway — what state is left?", "Is everything released on every exit?"],
      ex: "Allocating 5 blocks fails at block 4: roll back 3 blocks, return 'no capacity', leave invariants intact." },
    { id: "scale", icon: "📈", name: "Scale & resources", q: "How many of these exist, how big, and what is the limiting resource?",
      changes: "One vs many instances, pooling, limits, eviction.",
      probe: ["1 instance or 10,000?", "Which resource runs out first: memory, blocks, connections, queue slots?", "What happens at the limit?"],
      ex: "KV blocks are the scarce resource: admission control and preemption exist because blocks run out." },
    { id: "test", icon: "🔬", name: "Testability & observability", q: "Can I test each piece alone, and can I see what happened in production?",
      changes: "Inject time/randomness/dependencies; expose counters and state transitions.",
      probe: ["Can I run this unit with a fake neighbor?", "Are time and randomness injectable?", "What metric tells me it is unhealthy?"],
      ex: "Scheduler takes a KV-manager interface so tests can use a fake with 3 blocks. Metrics: queue depth, running count, preemptions." },
    { id: "evolve", icon: "🧬", name: "Users & evolution", q: "Who depends on this interface, and how will it change over a year?",
      changes: "API stability, versioning, serialization, deprecation.",
      probe: ["Is this interface public or internal?", "Do saved files need backward compatibility?", "What is cheap to change later and what is not?"],
      ex: "Saved tokenizer file needs a version field on day one; adding it later breaks every old file." }
  ],

  skills: [
    { n: 1, name: "Requirement analysis", what: "Extract nouns, verbs, rules, numbers, hidden questions.", test: "Given a 5-line spec, list 5 hidden requirements in 5 minutes.", units: "U1" },
    { n: 2, name: "State & lifetime modeling", what: "Place every piece of data: owner, lifetime, source of truth, invariant.", test: "Explain why each field is a field and not a local.", units: "U2" },
    { n: 3, name: "Decomposition", what: "Assign work to functions/methods/classes by cohesion and reason-to-change.", test: "For any line of logic, say in 10 seconds where it lives and why.", units: "U3" },
    { n: 4, name: "Interface design", what: "Design the caller's view; contracts; error model; ownership of arguments.", test: "Write usage code before the implementation; no required call-order hidden.", units: "U4" },
    { n: 5, name: "Composition of many parts", what: "Relationships (owns/uses/borrows), dependency direction, seams, pipelines.", test: "Draw boxes + arrows with ownership; justify each class's existence.", units: "U5" },
    { n: 6, name: "Lifecycle & state machines", what: "Phases, legal transitions, resources tied to states.", test: "Produce a transition table; show every resource released on each exit.", units: "U6" },
    { n: 7, name: "Flow tracing", what: "Trace control, data and ownership flow through a design; conservation invariants.", test: "Find a design bug by tracing before coding.", units: "U7" },
    { n: 8, name: "Concurrency & backpressure design", what: "Single-owner loops, bounded queues, cancellation, ordering.", test: "State who owns each piece of mutable state and how others reach it.", units: "U8" },
    { n: 9, name: "Failure, tests & observability", what: "Failure matrix, rollback, injectable seams, property tests, metrics.", test: "List 10 tests and 5 metrics for a design in 10 minutes.", units: "U9" },
    { n: 10, name: "Patterns & extension", what: "Strategy, state machine, pipeline, registry, adapter — used only at real seams.", test: "Name the variation point before naming the pattern.", units: "U10" },
    { n: 11, name: "Trade-off reasoning & communication", what: "Alternatives matrix, decision notes, three diagrams, speaking in order.", test: "Present a 1-page design doc in 5 minutes.", units: "U11" },
    { n: 12, name: "Whole-system design", what: "Combine all above for an end-to-end inference engine.", test: "Capstone design doc + skeleton + test list.", units: "U12" }
  ],

  decide: {
    whereTitle: "Where does this piece of logic go?",
    whereIntro: "Ask the questions top to bottom. Stop at the first 'yes'.",
    where: [
      ["Uses no object state and has no side effect?", "Pure function (free/static). Easiest to test and reuse.", "count_pairs(seq), replace_pair(seq, pair, id)"],
      ["Reads/changes state that belongs to ONE object and keeps its invariant?", "Method on that object.", "tokenizer.encode(), cache.get()"],
      ["Coordinates several units but owns no data of its own?", "Orchestrator function/method. It should read like the requirement.", "train(): loop of count → choose → merge → record"],
      ["Has its own state with a different lifetime, or its own invariant?", "New class.", "BlockAllocator (lives for process) vs Request (lives per request)"],
      ["Must be swappable at configuration/run time?", "Interface (abstract type/protocol/callable) + implementations.", "SamplingStrategy, SchedulerPolicy"],
      ["Crosses a thread/process boundary or has its own loop?", "Own module with a message/queue contract.", "Engine loop ↔ API server"]
    ],
    splitTitle: "One class or several?",
    split: [
      ["Different lifetimes", "Request (short) vs KV pool (long)", "Split"],
      ["Different reasons to change", "Tokenizer algorithm vs file format", "Split"],
      ["Own invariant to protect", "free + used = total blocks", "Split (the owner of the invariant)"],
      ["Needs swapping or faking", "Scheduler policy, model backend", "Split behind an interface"],
      ["Just a step with no state", "'normalize text' used once", "Keep as a function"],
      ["Only one method and no state", "Class with a lone run()", "Probably a function"],
      ["Would need to pass 6 params to every method", "Hidden shared state", "Group them: a class or a config object"]
    ],
    verbTitle: "Translate the requirement text",
    verbs: [
      ["Noun (thing it remembers)", "Field / data type", "'merge rules', 'vocab'"],
      ["Verb (thing it does)", "Method or function", "'train', 'encode'"],
      ["Rule ('always', 'never', 'must')", "Invariant / validation / assertion / test", "'round-trip must hold'"],
      ["Number ('1M requests', '<50 ms')", "Constraint on structure & complexity", "'per-token path must be O(1)'"],
      ["'If … then …' phrase", "State machine or policy", "'if no blocks free, preempt'"],
      ["'Any of …' / 'configurable'", "Seam: strategy / registry", "'any sampling method'"]
    ],
    lifeTitle: "Lifetime ladder (shortest to longest)",
    life: [
      ["Per call", "local variable / parameter", "pair counts during one training iteration"],
      ["Per request / session", "request object, context", "tokens generated so far"],
      ["Per object", "field of the owner", "learned merge rules"],
      ["Per process", "singleton-like manager created once and passed in", "KV block pool"],
      ["Persisted", "file / DB with a version", "saved tokenizer file"]
    ],
    extractTitle: "When to extract a helper (and when not)",
    extractYes: ["It names a meaningful job ('count pairs').", "It is used in two places.", "It hides a decision you may change.", "It needs a separate test.", "The parent no longer fits on a screen / in your head."],
    extractNo: ["It is a one-liner used once and the name adds nothing.", "It forces you to pass 7 parameters (the state belongs together somewhere).", "It exists only to make the file look layered."]
  },

  patterns: [
    { name: "Strategy", problem: "Several interchangeable ways of doing one step.", shape: "interface Step { run(input) } + implementations; owner holds a Step.", inf: "Sampler: greedy / top-k / top-p; scheduler policy: FCFS / priority.", not: "Only one implementation and no stated variation." },
    { name: "State machine", problem: "An object whose legal operations depend on its phase.", shape: "enum State + transition table (state, event) → (new state, action).", inf: "Request: WAITING → RUNNING → FINISHED / PREEMPTED / ABORTED.", not: "Two states that a bool expresses honestly." },
    { name: "Pipeline / chain", problem: "Data goes through ordered stages, each with a narrow contract.", shape: "stage[i].run(x) → stage[i+1].run(...)", inf: "Tokenizer: normalize → pre-tokenize → model → post-process; logits processors → sample.", not: "Stages need to share a lot of hidden state." },
    { name: "Registry / factory", problem: "Create an implementation from a name or config.", shape: "map name → constructor; create(name, config).", inf: "Pick attention backend or quantization scheme from a config string.", not: "One fixed implementation." },
    { name: "Adapter", problem: "Third-party/legacy API does not match the interface you want.", shape: "Your interface; a thin class translating to the foreign API.", inf: "ModelBackend interface with PyTorch / TensorRT / llama.cpp adapters.", not: "You own both sides — just change one." },
    { name: "Observer / callback", problem: "Something happens; others want to know without being coupled.", shape: "owner keeps list of listeners; calls them on events.", inf: "Token-streamed callback, metrics hooks on state transitions.", not: "One listener that is always the same — call it directly." },
    { name: "Builder / config object", problem: "Construction needs many parameters, some optional.", shape: "immutable Config struct + validate() + constructor takes Config.", inf: "EngineConfig: max_batch_tokens, block_size, dtype, policy.", not: "Two parameters." },
    { name: "Object pool / arena", problem: "Allocation on the hot path is too slow or fragmenting.", shape: "pre-create N objects; acquire()/release().", inf: "KV block pool, pinned host buffers, request slots.", not: "Allocation is not a measured bottleneck." },
    { name: "Command / work item", problem: "Decouple 'ask for work' from 'do the work'.", shape: "immutable message object placed on a queue.", inf: "SubmitRequest / CancelRequest messages from API thread to engine loop.", not: "Direct synchronous call is enough." },
    { name: "Facade", problem: "Callers should see one simple door to a complex subsystem.", shape: "one class forwards to several internal units.", inf: "LLMEngine.generate() hides scheduler, KV, runner, sampler.", not: "It only forwards one call (an extra layer)." },
    { name: "Iterator / generator", problem: "Results arrive over time or are too large at once.", shape: "next() / yield / async stream.", inf: "Streaming tokens to the client.", not: "A small finished list." },
    { name: "Decorator / wrapper", problem: "Add behavior around an existing unit without editing it.", shape: "wrapper implements same interface and delegates.", inf: "Metrics-recording KVManager wrapper; retry wrapper around a client.", not: "You can change the original safely." }
  ],

  smells: [
    ["God function / god class", "One unit does parsing, state, algorithm, formatting.", "Name the responsibilities; split by lifetime and reason-to-change."],
    ["Helper soup", "20 tiny functions passing 6 parameters each.", "The shared parameters are hidden state: make them a class."],
    ["Anemic wrapper", "Class with one method and no state.", "Make it a function."],
    ["Temporal coupling", "Must call init() then load() then run().", "Do it in the constructor/factory so invalid states cannot exist."],
    ["Leaky abstraction", "Caller must know the internal layout.", "Hide it; expose behavior, not storage."],
    ["Boolean flag sprawl", "if (mode == X) scattered across methods.", "Strategy or separate classes."],
    ["Speculative generality", "Interfaces with one implementation 'for later'.", "Delete until the second implementation exists."],
    ["Hidden global state", "Module-level mutable variable.", "Pass the owner in (dependency injection)."],
    ["Primitive obsession", "Ints and strings meaning 'block id', 'request id', 'token'.", "Name types, even thin ones."],
    ["Shotgun change", "A small change touches ten files.", "Responsibilities are scattered: gather them."],
    ["IO mixed with logic", "Algorithm reads files and prints.", "Separate pure core from the edges."],
    ["Inheritance for reuse", "Subclass only to borrow code.", "Prefer composition; inherit only for 'is-a' behavior."]
  ],

  protocol: {
    title: "45–60 minute 'implement X' round: the script",
    steps: [
      ["0–5", "Clarify", "Restate in your words. List nouns/verbs/rules/numbers. State 2–3 assumptions out loud."],
      ["5–10", "Contract", "Write usage code and signatures on the board. Confirm with the interviewer."],
      ["10–15", "Data & split", "Name state with lifetimes, then boxes with one-line responsibilities."],
      ["15–40", "Code", "Orchestrator first (reads like the spec), then helpers. Keep running the usage sketch in your head."],
      ["40–50", "Prove", "Trace the happy path and one edge. State invariants. Write 3–5 tests (empty, unseen, round-trip)."],
      ["50–60", "Extend", "Offer: thread-safety, scale, persistence, one alternative you rejected and why."]
    ],
    say: ["\"Let me restate the requirement and list what it remembers versus what it does.\"", "\"Before I code, here is how a caller would use it.\"", "\"This state lives for the object's lifetime, this one only during train.\"", "\"I will keep train as the orchestrator and make counting and replacing small pure functions.\"", "\"Here is how I would show round-trip is preserved.\""]
  },

  real: [
    { name: "Hugging Face tokenizers", look: "Normalizer → PreTokenizer → Model (BPE/WordPiece) → PostProcessor → Decoder", learn: "Pipeline with narrow contracts; swap the model without touching the rest; save/load as one versioned file.", week: "U5" },
    { name: "tiktoken-style encoders", look: "A mapping from token bytes to rank; encode merges by lowest rank", learn: "Data-driven design: the algorithm is tiny because the state is well chosen.", week: "U3" },
    { name: "vLLM", look: "Engine → Scheduler → KV cache manager/block allocator → Worker/Model runner → Sampler", learn: "Single engine loop owns scheduling; request state machine; block tables as the contract between scheduler and kernels. Verify current file names in the version you read.", week: "U6–U8" },
    { name: "llama.cpp", look: "context, KV cache, batch, sampler chain", learn: "C-style ownership: who allocates, who frees; composable sampler chain.", week: "U7, U10" },
    { name: "Any web framework router/middleware", look: "request → middleware chain → handler", learn: "Pipeline + facade; how cross-cutting concerns attach without editing handlers.", week: "U10" }
  ],
  realHow: ["Do NOT read all code. Draw the boxes first from the README.", "Pick one request and trace control, data and ownership flow through the real code.", "For each class ask: its one-sentence responsibility, its state, its lifetime, who owns it.", "Write what you would have done differently, and what the authors' choice buys them."]
};
