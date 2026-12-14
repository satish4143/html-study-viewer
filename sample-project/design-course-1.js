// Design course, units 1–4: requirement reading, state & lifetime, decomposition, interfaces.
window.DESIGN_UNITS = window.DESIGN_UNITS || [];
window.DESIGN_UNITS.push(
{
  id: "U1", week: 1, title: "Read the requirement", skill: 1, color: "#4f9cf9",
  why: "Most freezing happens before design starts: you see a paragraph and jump to the clever part. The cure is a mechanical first pass that turns prose into four lists — nouns, verbs, rules, numbers — plus the questions the text did not answer.",
  ideas: [
    { h: "A requirement is not a design", p: "It says WHAT is wanted. Some lines (e.g. 'count adjacent pairs') already leak HOW. Separate them: 'learn merge rules from text' is the what; 'count pairs and merge the most frequent' is the how and goes in the algorithm, not in the structure." },
    { h: "Four lists", p: "Nouns = data it remembers or passes. Verbs = operations someone calls. Rules = words like always / never / must / prove (these become invariants and tests). Numbers = sizes, rates, limits (these decide structure and complexity)." },
    { h: "Signature before body", p: "For every verb, write name(inputs) → outputs. If you cannot fill the inputs or outputs, you are missing information — that is a question to ask, not a thing to guess." },
    { h: "Hidden requirements", p: "Run seven standard probes on every verb: empty input? huge input? invalid input? called twice? called concurrently? must it persist? who calls it and how often?" },
    { h: "Lifecycle line", p: "Write the order of events as one line: train → encode → decode. Whenever something must happen BEFORE something else, some state survives between them. That is how you find state." },
    { h: "Assumptions: say them loudly", p: "Assumptions are fine. Silent assumptions are the bug. 'I assume text is valid Unicode; I assume one tokenizer per process.'" }
  ],
  worked: {
    title: "Analyze the BPE requirement (no design yet)",
    req: "Write a toy byte-level BPE: train merges, encode, decode, and prove round-trip on any text including emoji. 1) Start from UTF-8 bytes (IDs 0–255). 2) Train: count adjacent pairs, merge the most frequent into a new ID, repeat N times. 3) Encode: apply merges in the order learned. 4) Decode: expand IDs back to bytes, then bytes.decode('utf-8'). Assert decode(encode(s)) == s.",
    steps: [
      ["Underline the nouns", "text, UTF-8 bytes, IDs (0–255 then new ones), adjacent pair, merge rule, new ID, N (merge count), the sequence being merged.", "Nouns: text · byte-ID sequence · pair · merge rule (pair → new id) · vocab (id → bytes) · N."],
      ["Underline the verbs", "train, count pairs, merge, encode, decode, assert round-trip.", "Public verbs: train, encode, decode. Internal verbs: count pairs, replace pair. 'Assert' is a test, not a feature."],
      ["Write signatures", "train(text, N) → nothing visible (it learns). encode(text) → list of IDs. decode(IDs) → text.", "train(text:str, N:int) · encode(text)→ids · decode(ids)→text"],
      ["Find the rules", "'nothing is ever unknown' · 'in the order learned' · 'round-trip on any text'.", "R1 every byte has an ID. R2 merge order is part of the model. R3 decode(encode(s)) == s for any valid text."],
      ["Find the numbers", "IDs 0–255 base; N merges → vocab = 256 + N. Text length n.", "vocab size = 256 + merges. Training cost ≈ N × n (toy-level, fine)."],
      ["Lifecycle line", "train must happen before encode; decode needs the same model.", "train → encode → decode. So: merge rules and id→bytes must survive between calls (state)."],
      ["Hidden questions", "Empty text? Text with fewer than 2 bytes? N bigger than possible merges? Ties between equally frequent pairs? Train twice?", "Assume: empty → empty ids; stop early when no pair repeats; ties broken by smallest pair (deterministic); train() starts fresh."]
    ]
  },
  transfer: { req: "Analysis only, 10 minutes: 'Split a long document into chunks of at most N tokens with an overlap of M tokens, never cutting through a sentence.'", hint: "Look for: what is a 'token' here (given tokenizer?), what if one sentence is longer than N, what is the overlap measured in, last chunk shorter, M ≥ N invalid, order guaranteed, streaming input?" },
  exercise: {
    id: "U1-ex", title: "Streaming stop-string checker — analysis",
    req: "While a model streams tokens, the server must stop generation as soon as the output contains any user-supplied stop string (for example \"\\n\\nUser:\"). The text sent to the client must never contain any part of a stop string. Tokens arrive one piece at a time; a stop string may span several pieces.",
    intro: "Do NOT design classes yet. Fill only the analysis. Time-box: 20 minutes.",
    sheet: [
      { k: "nouns", label: "Nouns (data)", prompt: "What data exists in this problem?", ref: "• stream of text pieces (one per token)\n• set of stop strings\n• emitted text (already sent to the client — cannot be taken back)\n• held-back buffer: text that might be the beginning of a stop string\n• 'finished' status" },
      { k: "verbs", label: "Verbs with signatures", prompt: "Which operations would a caller use? Write name(inputs) → outputs.", ref: "• feed(piece) → (text safe to send, finished?)\n• flush() → remaining held-back text (called at natural end of stream)\nInternal: find earliest stop occurrence; compute the longest suffix that is still a prefix of some stop string." },
      { k: "rules", label: "Rules (invariants)", prompt: "Write every always/never/must as a testable sentence.", ref: "R1 Never emit any character that belongs to a stop string.\nR2 Text before the first stop occurrence is emitted exactly, in order.\nR3 After finished, nothing more is emitted.\nR4 Concatenation of everything emitted == full output truncated at the first stop.\nR5 Hold back as little as needed (do not delay text that cannot be part of a stop)." },
      { k: "numbers", label: "Numbers & limits", prompt: "What sizes or limits govern the structure?", ref: "• held-back length ≤ (longest stop length − 1) — bounds latency and memory\n• feed is on the per-token path: work per call should depend on piece length and number of stops, not on total output length\n• assumption: a handful of stop strings (APIs commonly allow ~4)" },
      { k: "hidden", label: "Hidden requirements", prompt: "List at least five things the text does not say.", ref: "• overlapping stops, or two stops in one piece → earliest position wins\n• case sensitivity (assume exact match)\n• piece that is a partial UTF-8 sequence (assume pieces are already valid text; decode before feeding)\n• end of stream with a held-back partial prefix → it was not a complete stop, so flush emits it\n• empty stop string → reject\n• reuse across requests → one checker per request\n• threading → one request is driven by one loop; no locking inside" },
      { k: "life", label: "Lifecycle line", prompt: "Write the order of events and what survives between them.", ref: "create(stops) → feed × n → (stopped OR end of stream) → flush.\nSurvives between feeds: the held-back buffer and the finished flag. One instance per request." }
    ],
    rubric: ["Verbs have inputs AND outputs written, not just names", "Held-back buffer found as a noun (the hardest hidden piece)", "At least one rule would become a test as written", "A numeric bound (longest stop − 1) identified", "At least five hidden requirements, including end-of-stream flush", "Lifecycle line shows what state survives between calls"]
  },
  mistakes: ["Starting with string-matching code instead of lists.", "Writing verbs without outputs.", "Treating 'assert round-trip' as a feature rather than a test.", "Assuming silently that all inputs are small and valid."],
  link: "Every inference component starts the same way: 'Scheduler: nouns = requests, budget, blocks; verbs = admit, step, preempt; rules = never exceed budget; numbers = max batch tokens'."
},

{
  id: "U2", week: 2, title: "State, lifetime & ownership", skill: 2, color: "#27ae60",
  why: "If you cannot say what an object remembers, how long, and who owns it, you cannot decide what is a field, a local or a separate class. Most 'which method does this go in?' confusion is really 'where does this data live?'.",
  ideas: [
    { h: "State = what must survive between calls", p: "If call 2 depends on something call 1 produced, that thing is state. Everything else is a local variable. Pair counts in BPE are needed only inside one training iteration → local. The learned merges are needed by encode later → state." },
    { h: "Lifetime ladder", p: "per call → per request/session → per object → per process → persisted. Put data at the SHORTEST lifetime that still works. Longer lifetimes mean more places where it can go stale." },
    { h: "One source of truth", p: "If two things describe the same fact (e.g. an ordered list and a lookup map), declare one the truth and the other an index derived from it. Every mutation must update both — that is an invariant you must protect inside one owner." },
    { h: "Invariants", p: "Statements true whenever no method is running: 'vocab size == 256 + merges count', 'free blocks + used blocks == total'. Write them down; each public method must preserve them; each is a test." },
    { h: "Config vs runtime state", p: "Config is fixed at creation (block size, capacity). Runtime state mutates (free list). Make config immutable; it removes a whole class of bugs." },
    { h: "Ownership", p: "Who creates it, who may change it, who destroys it. If the answer is 'everyone', the design is not finished. In C++ this is RAII/unique_ptr thinking; in Python it is 'who holds the reference and who is allowed to mutate'. Same question, any language." }
  ],
  worked: {
    title: "State sheet for the BPE tokenizer",
    req: "Same BPE requirement as U1. Now decide where each noun lives.",
    steps: [
      ["List candidate data", "byte sequence, pair counts, merge rules, id→bytes, N, input text.", "6 candidates."],
      ["Ask: needed after this call returns?", "Byte sequence of the training text — no. Pair counts — no. N — no. Input text — no. Merge rules — yes (encode). id→bytes — yes (decode).", "Fields: merge rules, vocab. Everything else: local to train."],
      ["Assign lifetimes", "Merge rules/vocab live as long as the tokenizer. Pair counts live one training iteration. Byte sequence lives one train() call.", "per object: merges, vocab · per call: ids, counts"],
      ["Source of truth", "vocab can be derived from merges (id→bytes by concatenating parts). Keep both? Decode needs it fast.", "Truth = ordered merges. vocab = derived index kept in sync. Invariant: len(vocab) == 256 + len(merges)."],
      ["Invariants", "Think: what must always hold?", "I1 vocab has ids 0..255+len(merges)-1. I2 every merge refers only to ids smaller than its new id. I3 merge order never changes after creation."],
      ["Config vs runtime", "N is a parameter of train, not stored. Base vocab is fixed.", "No config needed at all for the toy. (Later: special tokens, max vocab size.)"],
      ["Ownership", "Only the tokenizer mutates merges/vocab. encode/decode only read.", "Single owner; encode/decode are const/read-only → trivially safe to share between threads after training."]
    ]
  },
  transfer: { req: "10 minutes: list the state, lifetimes and invariants of a 'rate limiter that allows at most R requests per second per user'.", hint: "Per-user counters live per object; timestamps; who injects 'now' (testability); source of truth; what happens to idle users (memory growth)." },
  exercise: {
    id: "U2-ex", title: "LRU cache — state sheet",
    req: "Implement a cache with capacity C. get(key) returns the value or nothing; put(key, value) stores it. When full, put evicts the least recently used key. Both operations must be O(1).",
    intro: "Do not write code. Fill the state sheet. This is the structure behind prefix caches and KV eviction later.",
    sheet: [
      { k: "state", label: "State table", prompt: "List each piece of state: name · lifetime · who mutates it.", ref: "• capacity C — per object, fixed at creation (config)\n• key → value lookup — per object, mutated by put/get/evict\n• recency order of keys (most → least recent) — per object, mutated by every get and put\nNothing needs to be per-call except local pointers." },
      { k: "truth", label: "Source of truth vs derived", prompt: "Do any two pieces describe the same fact? Which one is the truth?", ref: "The recency order and the lookup describe the same key set. Truth: the ordered list (it defines what to evict). Lookup: an index from key → position in the list so that moving a key to 'most recent' is O(1). Therefore the order structure must be a doubly linked list (O(1) unlink) and the index must point into it." },
      { k: "inv", label: "Invariants", prompt: "What is true between any two calls?", ref: "I1 size ≤ C.\nI2 set(keys in lookup) == set(keys in order list), each exactly once.\nI3 list order is exactly recency order.\nI4 after put on a full cache, the evicted key is the tail." },
      { k: "ops", label: "Effect of each operation", prompt: "For get, put-existing, put-new, put-new-when-full: which state changes?", ref: "get hit: order changes (move to front); lookup unchanged.\nget miss: nothing.\nput existing: value changes; order changes (move to front).\nput new: insert front + lookup entry; size+1.\nput new when full: first remove tail from list AND lookup, then insert." },
      { k: "hidden", label: "Hidden requirements", prompt: "What did the text not say?", ref: "• does get count as a 'use'? (yes, assume)\n• capacity 0 or negative → reject at creation\n• what is returned on a miss (None / optional / exception)\n• values that are large: does the cache own them (copy) or hold references?\n• thread safety (assume single-owner; wrap if shared)\n• hash/equality of keys" },
      { k: "own", label: "Ownership", prompt: "Who owns each piece, and who is allowed to mutate?", ref: "The cache owns the list and the lookup; callers never see nodes (hide them). Values: decide — here the cache holds the caller's value reference; the caller must not assume the cache copies it. Only get/put mutate state." }
    ],
    rubric: ["Config (capacity) separated from runtime state", "Order list and lookup identified as two views of one fact", "Chose which is truth and why the structure must be a linked list for O(1)", "At least three invariants, including set equality of the two structures", "Every operation's state effect listed (not just put)", "Ownership of values stated"]
  },
  mistakes: ["Making everything a field 'just in case'.", "Storing derived data without naming the invariant that keeps it in sync.", "Hidden global caches.", "Forgetting that get also mutates (recency)."],
  link: "KV block manager: free list + block tables + refcounts are three views that must satisfy 'free + used == total'. Same skill."
},

{
  id: "U3", week: 3, title: "Decomposition: which logic goes where", skill: 3, color: "#f2994a",
  why: "This is the exact thing you said blocks you: 'which logic should fall into which method'. There is a procedure. You do not feel your way; you ask six questions per piece of logic.",
  ideas: [
    { h: "The six-question placement test", p: "For any piece of logic: (1) no state, no side effect → pure function. (2) uses one object's state → method. (3) coordinates others, owns no data → orchestrator. (4) own state/lifetime/invariant → new class. (5) must be swappable → interface. (6) crosses a thread/process → own module with a message contract." },
    { h: "Orchestrator + workers", p: "The public method that realizes a requirement ('train') should read like the bullet list in the spec: convert, repeat { count, choose, merge, record }. The details live in small helpers. If your orchestrator has nested loops over bit-twiddling, you skipped this." },
    { h: "A helper must name a job", p: "Extract when it names a job, is reused (replace_pair serves train AND encode), hides a decision, or deserves its own test. Do not extract one-liners just to look layered." },
    { h: "Cohesion check", p: "Do all methods of this class touch the same state? If a method uses none of the fields, it is a free function pretending to be a method. If two groups of methods use two disjoint groups of fields, you have two classes." },
    { h: "One reason to change", p: "'count pairs' changes if the algorithm changes; 'save to file' changes if the format changes. Different reasons to change → different units." },
    { h: "Order from the outside in", p: "Write the public API, then the orchestrator in pseudocode using helpers that do not exist yet, then the helpers. You will always know what to write next." }
  ],
  worked: {
    title: "Place every piece of BPE logic",
    req: "From the U1/U2 analysis: verbs train, encode, decode; helpers counting pairs and replacing pairs; state merges and vocab.",
    steps: [
      ["Count adjacent pairs", "Takes a sequence, returns counts. No object state, no side effects.", "Test 1 → pure function: count_pairs(seq) → map pair→count"],
      ["Replace a pair with a new id", "Takes sequence, pair, new id; returns new sequence. Also pure. Needed by train AND encode.", "Test 1 → pure function, shared: replace_pair(seq, pair, new_id) → seq"],
      ["Choose the most frequent pair", "Depends only on counts. One line with a tie-break rule; but the tie-break is a decision you may change.", "Small pure helper OR inline with a comment. Name it if you want to test tie-breaks: most_frequent(counts) → pair"],
      ["Record the merge + new vocab entry", "Mutates the tokenizer's own state.", "Test 2 → inside the class (a private method or inline in train)"],
      ["The loop 'repeat N times'", "Coordinates helpers and mutates state.", "Test 3 → orchestrator: train()"],
      ["Apply merges in learned order", "Uses stored merges + replace_pair.", "Test 2 → method encode(); calls replace_pair for each merge"],
      ["Expand ids to bytes and decode", "Uses vocab only.", "Test 2 → method decode()"],
      ["Does anything need its own class?", "Same lifetime for everything, one invariant set, no swap requirement.", "No. One class + two pure helper functions. Do not split further."]
    ]
  },
  transfer: { req: "10 minutes: you must implement 'word frequency counter that ignores stop words and returns top-K words'. Place each piece with the six-question test: function, method, orchestrator, class?", hint: "normalize/tokenize = pure functions; stop-word set = config; counter state = if streaming then object, else local; top-K selection = pure helper; orchestrator ties it together." },
  exercise: {
    id: "U3-ex", title: "Byte-level BPE — full design (your original problem)",
    req: "Write a toy byte-level BPE: train merges, encode, decode, and prove round-trip on any text including emoji. 1) UTF-8 bytes, IDs 0–255. 2) Train: count adjacent pairs, merge the most frequent into a new ID, repeat N times. 3) Encode: apply merges in learned order. 4) Decode: expand IDs back to bytes, then bytes.decode('utf-8'). Assert decode(encode(s)) == s.",
    intro: "Produce the design on paper first (20–30 minutes). Only afterwards open the reference. Translate to code only when the sheet is complete — translation is mechanical.",
    sheet: [
      { k: "usage", label: "Usage sketch", prompt: "Write how a caller would use it (3–6 lines).", ref: "tok = ByteBPETokenizer()\ntok.train(corpus_text, num_merges=50)\nids  = tok.encode(\"The cat 🐱\")\ntext = tok.decode(ids)\nassert text == \"The cat 🐱\"" },
      { k: "state", label: "State", prompt: "Fields of your class with lifetimes. What is intentionally NOT a field?", ref: "Fields (per object): merges = ordered list of (pair → new_id); vocab = id → bytes.\nNot fields (per call): the training byte-ID sequence, pair counts, N." },
      { k: "units", label: "Units & responsibilities", prompt: "Each class/function with a one-sentence responsibility (no 'and').", ref: "class ByteBPETokenizer — owns the learned model and offers train/encode/decode.\ncount_pairs(seq) — counts adjacent pairs (pure).\nreplace_pair(seq, pair, new_id) — rewrites a sequence with one merge applied (pure, shared by train and encode).\nNo further class: same lifetime, same state, no swap requirement." },
      { k: "sigs", label: "Signatures", prompt: "Inputs and outputs of every unit.", ref: "train(text: str, num_merges: int) → None\nencode(text: str) → list[int]\ndecode(ids: list[int]) → str\ncount_pairs(seq: list[int]) → dict[(int,int) → int]\nreplace_pair(seq: list[int], pair: (int,int), new_id: int) → list[int]" },
      { k: "orch", label: "Orchestrators in pseudocode", prompt: "Write train, encode and decode using only your helpers (no bit-level details).", ref: "train(text, N):\n  reset merges and vocab to the 256 byte entries\n  seq = bytes of text\n  repeat N times:\n    counts = count_pairs(seq); stop if none repeat\n    pair   = most frequent (ties → smallest pair)\n    new_id = 256 + len(merges)\n    seq    = replace_pair(seq, pair, new_id)\n    record merge; vocab[new_id] = vocab[a] + vocab[b]\n\nencode(text):\n  seq = bytes of text\n  for each (pair, new_id) in merges, in order: seq = replace_pair(seq, pair, new_id)\n  return seq\n\ndecode(ids):\n  return join(vocab[i] for i in ids) decoded as UTF-8   # decode AFTER joining: a token may hold half a character" },
      { k: "flow", label: "Three traces", prompt: "Trace 'aaab' through train(1 merge), encode('aaab'), and decode.", ref: "train: bytes [97,97,97,98] → counts {(97,97):2,(97,98):1} → pair (97,97) → new id 256 → [256,97,98]; merges=[((97,97),256)]; vocab[256]=b'aa'.\nencode('aaab'): [97,97,97,98] → apply merge → [256,97,98].\ndecode([256,97,98]): b'aa' + b'a' + b'b' = b'aaab' → 'aaab'.\nEdge: emoji is 4 bytes; with no merges it is 4 ids and round-trips; decode only after joining all bytes." },
      { k: "inv", label: "Invariants & tests", prompt: "Which invariants and which tests?", ref: "I1 len(vocab) == 256 + len(merges). I2 merges reference only smaller ids. I3 each merge preserves the byte string it represents.\nTests: empty string; 1 byte; emoji; unseen text; text with no repeats; train on the same text then round-trip; property test: random Unicode strings round-trip; determinism: same corpus → same merges." },
      { k: "stress", label: "Stress", prompt: "What if: 10× corpus? special tokens? save/load? two algorithms?", ref: "10× corpus: counting is the hot part → only count_pairs/replace_pair change (incremental counts); API unchanged.\nSpecial tokens: new state (special map) → still the same class, or a Pipeline step (U5).\nSave/load: serialize merges only (vocab is derived) + version field.\nTwo algorithms: only then introduce an interface (Tokenizer) — not before." }
    ],
    skeleton: {
      neutral: "function count_pairs(seq) -> map<pair,int>            # pure\nfunction replace_pair(seq, pair, new_id) -> seq        # pure, shared\n\nclass ByteBPETokenizer\n  state:  merges : ordered list of (pair, new_id)\n          vocab  : map id -> bytes\n  train(text, num_merges)          # orchestrator\n  encode(text) -> list[id]\n  decode(ids)  -> text",
      py: "from collections import Counter\n\n\ndef count_pairs(seq):\n    return Counter(zip(seq, seq[1:]))\n\n\ndef replace_pair(seq, pair, new_id):\n    out, i = [], 0\n    while i < len(seq):\n        if i + 1 < len(seq) and (seq[i], seq[i + 1]) == pair:\n            out.append(new_id)\n            i += 2\n        else:\n            out.append(seq[i])\n            i += 1\n    return out\n\n\nclass ByteBPETokenizer:\n    def __init__(self):\n        self._reset()\n\n    def _reset(self):\n        self.merges = []  # [(pair, new_id)] in learning order\n        self.vocab = {i: bytes([i]) for i in range(256)}\n\n    def train(self, text, num_merges):\n        self._reset()\n        seq = list(text.encode(\"utf-8\"))\n        for _ in range(num_merges):\n            counts = count_pairs(seq)\n            if not counts:\n                break\n            pair = min(counts, key=lambda p: (-counts[p], p))\n            if counts[pair] < 2:\n                break\n            new_id = 256 + len(self.merges)\n            seq = replace_pair(seq, pair, new_id)\n            self.merges.append((pair, new_id))\n            self.vocab[new_id] = self.vocab[pair[0]] + self.vocab[pair[1]]\n\n    def encode(self, text):\n        seq = list(text.encode(\"utf-8\"))\n        for pair, new_id in self.merges:\n            seq = replace_pair(seq, pair, new_id)\n        return seq\n\n    def decode(self, ids):\n        return b\"\".join(self.vocab[i] for i in ids).decode(\"utf-8\")\n\n\nif __name__ == \"__main__\":\n    tok = ByteBPETokenizer()\n    tok.train(\"the cat sat on the mat \" * 20, 20)\n    for s in [\"\", \"a\", \"the cat\", \"unseen text \\U0001F431\", \"\\u00e9\\u4e2d\\u6587\"]:\n        assert tok.decode(tok.encode(s)) == s\n    print(\"ok\", len(tok.merges), \"merges\")",
      cpp: "using Id = int;\nusing Pair = std::pair<Id, Id>;\n\nstd::map<Pair, int> count_pairs(const std::vector<Id>& seq);                    // pure\nstd::vector<Id> replace_pair(const std::vector<Id>& seq, Pair pair, Id new_id);  // pure\n\nclass ByteBPETokenizer {\npublic:\n    ByteBPETokenizer();\n    void train(const std::string& text, int num_merges);\n    std::vector<Id> encode(const std::string& text) const;\n    std::string decode(const std::vector<Id>& ids) const;\n\nprivate:\n    std::vector<std::pair<Pair, Id>> merges_;  // learning order\n    std::vector<std::string> vocab_;           // id -> bytes (index == id)\n};"
    },
    rubric: ["Usage sketch written BEFORE signatures", "State has exactly merges + vocab; pair counts and sequence are NOT fields", "count_pairs and replace_pair are pure functions, replace_pair reused by encode", "train reads like the spec as an orchestrator", "decode joins bytes before UTF-8 decoding (and you can say why)", "You argued why there is NO second class", "Tests include empty, emoji, unseen text, and a round-trip property"]
  },
  mistakes: ["Putting count_pairs as a method that ignores self.", "Storing pair counts as a field.", "Decoding each token's bytes separately (breaks multi-byte characters).", "Creating a Tokenizer interface with one implementation."],
  link: "Same procedure for scheduler.step(): orchestrator reads 'admit → select → run → update'; each is a helper or collaborator chosen by the six questions."
},

{
  id: "U4", week: 4, title: "Interfaces & contracts", skill: 4, color: "#9b59b6",
  why: "Boundaries are where designs live or die. A good interface makes the right use easy and the wrong use impossible, and lets you change the inside without touching callers. You design it from the caller's side first.",
  ideas: [
    { h: "Write the caller's code first", p: "Before any signature, write 5 lines of usage. Awkward usage code means an awkward interface — fix it while it is still cheap." },
    { h: "Minimal surface", p: "Every public method is a promise you must keep. Expose behavior (encode), not storage (merges list). If a caller can reach in and break an invariant, the invariant is not protected." },
    { h: "Make invalid states hard to create", p: "Replace 'construct, then set_vocab(), then set_special(), then ready' with one step that returns a ready object. This removes temporal coupling — the most common interface smell." },
    { h: "Contract = pre + post + errors", p: "Preconditions (what the caller must guarantee), postconditions (what you guarantee), and the error model: invalid input → exception/error value; resource exhaustion → distinct, recoverable error; programmer bug → assertion/crash. Choose per layer, document once." },
    { h: "Ownership at the boundary", p: "For every argument and result: copied, moved, borrowed (valid only during the call), or shared? Returning an internal list that the caller may modify hands out your state." },
    { h: "Evolution", p: "Anything saved or sent across a boundary needs a version. Config objects (named fields) evolve better than long positional parameter lists." }
  ],
  worked: {
    title: "Tokenizer API: v1 → v2",
    req: "Public use of a tokenizer inside an inference server: load a trained tokenizer, encode prompts, decode streamed ids.",
    steps: [
      ["Write v1 usage first", "t = Tokenizer(); t.load_vocab('v.json'); t.load_merges('m.txt'); t.set_special(['<eos>']); ids = t.encode(s)", "Smell: 3 setup calls required in a hidden order (temporal coupling)."],
      ["Ask: what states can v1 be in?", "Constructed-but-empty, vocab-only, vocab+merges, fully ready. encode in the first three silently gives garbage.", "3 invalid states are reachable."],
      ["v2 usage", "t = Tokenizer.load('tok_dir'); ids = t.encode(s); text = t.decode(ids)", "One factory; the result is always ready; immutable after load."],
      ["Contracts", "encode: any str; returns ids; never fails on valid Unicode. decode: ids must be valid for this tokenizer, else a clear error; never returns partial characters for a complete sequence.", "pre/post/errors table written."],
      ["Ownership", "encode returns a new list the caller owns. The tokenizer keeps no reference to the input.", "Copy out, borrow in."],
      ["Evolution", "File has format_version; load() rejects unknown major versions with a clear message.", "Version field on day one."]
    ]
  },
  transfer: { req: "10 minutes: rewrite this interface so it cannot be misused — 'engine = Engine(); engine.set_model(m); engine.set_max_batch(64); engine.init(); engine.submit(req)'.", hint: "Config object + Engine.create(config) returning a started engine; submit before init becomes impossible; validate config once." },
  exercise: {
    id: "U4-ex", title: "Streaming generate API for an inference server",
    req: "Design the client-facing API of an LLM inference service: submit a prompt with sampling parameters, receive tokens as they are produced, be able to cancel, and deal sensibly with timeouts and a server that is full.",
    intro: "Interface-only exercise: no internals. Spend 25 minutes. Write caller code first.",
    sheet: [
      { k: "usage", label: "Caller's code first", prompt: "Write the happy path AND the cancel path as the client would write them.", ref: "client = InferenceClient(endpoint, config)\nstream = client.generate(prompt, params)      # returns immediately\nfor chunk in stream:                           # blocks per token\n    print(chunk.text, end='')\nresult = stream.result()                       # finish reason, usage counts\n\n# cancel path\nstream = client.generate(prompt, params)\nfor chunk in stream:\n    if user_pressed_stop: stream.cancel(); break" },
      { k: "types", label: "Types & signatures", prompt: "Name the data types and the methods with inputs/outputs.", ref: "SamplingParams (immutable): temperature, top_p, max_new_tokens, stop, seed. Validated at construction.\nStream: iterator of Chunk; cancel(); result() → Result.\nChunk: text, token_ids, index.\nResult: finish_reason (stop | length | cancelled | error), prompt_tokens, generated_tokens.\nInferenceClient.generate(prompt: str, params: SamplingParams) → Stream" },
      { k: "errors", label: "Error contract", prompt: "Which failures exist, and how does each reach the caller?", ref: "• invalid parameters → raised immediately at SamplingParams construction (programmer/input error)\n• server full → generate() raises/returns a distinct 'overloaded, retry-after' error before any tokens (recoverable, not a crash)\n• timeout/disconnect mid-stream → iteration ends with finish_reason=error and a cause; partial text already delivered stays valid\n• cancel → finish_reason=cancelled; idempotent (second cancel is a no-op)" },
      { k: "own", label: "Ownership & lifetime", prompt: "Who owns the stream, the buffers, and what if the client stops reading?", ref: "The client owns the Stream object; the server owns the generation until the stream is closed. If the client stops reading: bounded buffer → backpressure; if the buffer stays full or the Stream is dropped/closed, the client library cancels the server-side request so GPU work and KV blocks are released. Closing is idempotent and also done via context manager / destructor." },
      { k: "hide", label: "What stays hidden", prompt: "What must a caller never need to know?", ref: "Scheduling, batching, KV cache, token ids' internal layout, which GPU, retries inside the transport (unless exposed in config)." },
      { k: "evolve", label: "Evolution", prompt: "How can this API grow without breaking callers?", ref: "Params are a struct with named, defaulted fields; new fields default to old behavior. Result/Chunk are extensible records. Wire protocol carries a version. Streaming remains an iterator so adding fields like logprobs does not change the loop." }
    ],
    rubric: ["Usage code written before types", "Cancel path exists and is idempotent", "Overload and timeout are distinct, recoverable errors (not one generic exception)", "Backpressure and 'client stopped reading' answered", "No internals leak into the interface", "Params immutable + validated once; room to evolve"]
  },
  mistakes: ["Long positional parameter lists.", "One generic Exception for everything.", "Exposing internal containers.", "Forgetting how the caller says 'stop' and what happens to resources."],
  link: "Interfaces between scheduler and KV manager (allocate / free / can_allocate) are exactly this skill at internal scale."
}
);
