// Validates the Design tabs' content: schema, rubric/sheet shape, and that every Python skeleton compiles (and the runnable ones pass).
const fs = require("fs"), path = require("path"), vm = require("vm"), os = require("os"), cp = require("child_process");
const dir = path.join(__dirname, "..");
const ctx = { window: {} }; vm.createContext(ctx);
for (const f of ["design-method.js", "design-course-1.js", "design-course-2.js", "design-course-3.js"]) vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f });
const M = ctx.window.DESIGN_METHOD, U = ctx.window.DESIGN_UNITS;
let bad = 0;
const fail = m => { bad++; console.log("FAIL", m); };

if (U.length !== 12) fail("expected 12 units, got " + U.length);
U.forEach((u, i) => {
  if (u.id !== "U" + (i + 1) || u.week !== i + 1) fail(u.id + " id/week order");
  for (const k of ["title", "why", "ideas", "worked", "transfer", "exercise", "mistakes", "link"]) if (!u[k]) fail(u.id + " missing " + k);
  if (!M.skills.some(s => s.n === u.skill)) fail(u.id + " skill not in skills");
  if (!u.ideas.length || u.ideas.some(x => !x.h || !x.p)) fail(u.id + " ideas");
  u.worked.steps.forEach((s, j) => { if (s.length !== 3 || s.some(x => !x)) fail(u.id + " worked step " + j); });
  const e = u.exercise;
  if (!e.id || !e.req || !e.sheet.length || e.rubric.length < 4) fail(u.id + " exercise shape");
  const keys = new Set();
  e.sheet.forEach(s => { if (!s.k || !s.label || !s.prompt || !s.ref) fail(u.id + " sheet field " + s.k); if (keys.has(s.k)) fail(u.id + " dup key " + s.k); keys.add(s.k); });
  if (/\?{2,}/.test(JSON.stringify(u))) fail(u.id + " mangled ??");
});
M.loop.forEach(l => { if (!l.name || !l.do.length) fail("loop " + l.n); });
if (M.lenses.length !== 9) fail("lenses");
if (M.skills.length !== 12) fail("skills");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dz-"));
U.forEach(u => {
  const sk = u.exercise.skeleton; if (!sk) return;
  if (!sk.neutral || !sk.py || !sk.cpp) fail(u.id + " skeleton missing a notation");
  const f = path.join(tmp, u.id + ".py"); fs.writeFileSync(f, sk.py, "utf8");
  const r = cp.spawnSync("python", [f], { encoding: "utf8" });
  if (r.status !== 0) fail(u.id + " python skeleton: " + (r.stderr || "").trim().split("\n").pop());
  else if (/__main__/.test(sk.py)) console.log(u.id, "ran:", r.stdout.trim());
  const bal = (sk.cpp.match(/\{/g) || []).length - (sk.cpp.match(/\}/g) || []).length;
  if (bal !== 0) fail(u.id + " cpp braces unbalanced");
});

// U7 behavioral test of the block manager skeleton
const bm = U.find(u => u.id === "U7").exercise.skeleton.py;
const t = bm + `
m = BlockManager(6, 4)
def inv(m):
    used = sum(1 for r in m.ref if r > 0)
    assert len(m.free_ids) + used == 6
    assert sum(m.ref) == sum(len(v) for v in m.table.values())
    assert all(m.ref[b] == 0 for b in m.free_ids)
assert m.allocate("A", 10) == [0, 1, 2] or len(m.allocate.__self__.table["A"]) == 3; inv(m)
m.append_slot("A"); m.append_slot("A"); inv(m)
assert len(m.table["A"]) == 3
m.append_slot("A"); inv(m); assert len(m.table["A"]) == 4
try:
    m.allocate("B", 12); assert False
except NoCapacity: pass
inv(m)
m.fork("A", "B"); inv(m)
blk, src = m.append_slot("B"); inv(m); assert src is not None
m.free("A"); m.free("A"); m.free("B"); inv(m); assert len(m.free_ids) == 6
print("block manager ok")
`;
const f7 = path.join(tmp, "u7t.py"); fs.writeFileSync(f7, t, "utf8");
const r7 = cp.spawnSync("python", [f7], { encoding: "utf8" });
if (r7.status !== 0) fail("U7 behavior: " + r7.stderr.trim().split("\n").slice(-3).join(" | ")); else console.log(r7.stdout.trim());

// U6 state machine check
const sm = U.find(u => u.id === "U6").exercise.skeleton.py + `
r = Request("x", [1], 3)
assert apply(r, Event.ADMIT) is State.RUNNING
assert apply(r, Event.CANCEL) is State.ABORTED
assert apply(r, Event.STEP_DONE) is State.ABORTED
r2 = Request("y", [1], 3)
try:
    apply(r2, Event.STEP_DONE); assert False
except ValueError: pass
print("state machine ok")
`;
const f6 = path.join(tmp, "u6t.py"); fs.writeFileSync(f6, sm, "utf8");
const r6 = cp.spawnSync("python", [f6], { encoding: "utf8" });
if (r6.status !== 0) fail("U6 behavior: " + r6.stderr.trim().split("\n").slice(-3).join(" | ")); else console.log(r6.stdout.trim());

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? bad + " problem(s)" : "design content OK: " + U.length + " units, " + U.reduce((a, u) => a + u.exercise.sheet.length, 0) + " sheet fields");
process.exit(bad ? 1 : 0);
