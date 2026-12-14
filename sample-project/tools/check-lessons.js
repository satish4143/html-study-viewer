// Lesson checker: node tools/check-lessons.js [file ...]
// Loads the topic data, depth traces and visual lessons with a minimal fake DOM, validates their schemas,
// renders every frame at every step (and lab compute at min/default/max), and flags runtime errors and NaN/undefined text.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const dir = path.join(__dirname, "..");

class Node_ {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this._text = ""; this.style = { cssText: "" };
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; this.dataset = {}; this.listeners = {}; this.nodeType = 1; this.value = ""; }
  append(...ks) { for (const k of ks) { if (k == null) continue; this.children.push(typeof k === "object" ? k : new Text_(String(k))); } }
  appendChild(k) { this.append(k); return k; }
  prepend(...ks) { this.children.unshift(...ks); }
  remove() {}
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  fire(t) { (this.listeners[t] || []).forEach(fn => fn({ target: this, preventDefault() {} })); }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
  set innerHTML(v) { this.children = []; this._text = String(v).replace(/<[^>]*>/g, ""); }
  get innerHTML() { return this._text; }
  set className(v) { this.attrs.class = v; } get className() { return this.attrs.class || ""; }
  get lastChild() { return this.children[this.children.length - 1]; }
  get firstChild() { return this.children[0]; }
  querySelector() { return null; } querySelectorAll() { return []; }
  getBoundingClientRect() { return { top: 0, left: 0, width: 600, height: 300 }; }
  focus() {} scrollIntoView() {}
  all() { return [this].concat(...this.children.filter(c => c.all).map(c => c.all())); }
}
class Text_ { constructor(t) { this.textContent = t; this.nodeType = 3; } }

const timers = [];
const document = {
  createElement: t => new Node_(t), createElementNS: (ns, t) => new Node_(t), createTextNode: t => new Text_(t),
  head: new Node_("head"), body: new Node_("body"), getElementById: () => null, documentElement: new Node_("html")
};
const window = {};
const ctx = vm.createContext({ window, document, console, Math, Number, String, Array, Object, JSON, Date, isNaN, isFinite, parseFloat, parseInt,
  setInterval: (fn) => { timers.push(fn); return timers.length; }, clearInterval() {}, setTimeout: () => 0, clearTimeout() {} });

const load = f => vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f });
load("topics.js");
load("learn-kit.js");
load("learn-depth.js");
const files = process.argv.slice(2).length ? process.argv.slice(2).map(f => path.basename(f))
  : fs.readdirSync(dir).filter(f => /^lessons-.*\.js$/.test(f)).sort();
const owner = {};
for (const f of files) {
  const before = new Set(Object.keys(window.LESSONS));
  try { load(f); } catch (e) { console.log("✗ " + f + " failed to load: " + e.message); process.exitCode = 1; continue; }
  Object.keys(window.LESSONS).filter(k => !before.has(k)).forEach(k => { owner[k] = f; });
}

const V = window.V, T = Object.fromEntries(window.TOPICS.map(t => [t.code, t]));
let bad = 0, frames = 0;
const err = (code, msg) => { bad++; console.log("✗ " + code + " (" + (owner[code] || "?") + "): " + msg); };
const textBad = s => /NaN|undefined|Infinity|\[object Object\]/.test(s);

for (const code of Object.keys(T)) {
  const trace = window.LEARN_DEPTH[code];
  if (!Array.isArray(trace) || trace.length < 3) { err(code, "needs at least three depth steps"); continue; }
  trace.forEach((row, i) => {
    if (!Array.isArray(row) || row.length !== 2 || row.some(s => typeof s !== "string" || !s.trim() || textBad(s))) {
      err(code, "depth step " + (i + 1) + " must have a nonempty label and explanation");
    }
  });
}
for (const code of Object.keys(window.LEARN_DEPTH)) {
  if (!Object.hasOwn(T, code)) err(code, "depth trace has no corresponding topic");
}

for (const [code, L] of Object.entries(window.LESSONS)) {
  if (!T[code]) { err(code, "no such topic code"); continue; }
  if (!(L.min > 0)) err(code, "min (minutes) missing");
  if (!Array.isArray(L.goals) || L.goals.length < 2) err(code, "need ≥ 2 goals");
  if (!Array.isArray(L.frames) || L.frames.length < 5) err(code, "need ≥ 5 frames (has " + (L.frames || []).length + ")");
  if (!Array.isArray(L.quiz) || L.quiz.length < 3) err(code, "need ≥ 3 quiz questions");
  (L.quiz || []).forEach((q, i) => {
    if (!q.q || !q.why) err(code, "quiz " + (i + 1) + " needs q and why");
    if (q.opts) { if (!(q.a >= 0 && q.a < q.opts.length)) err(code, "quiz " + (i + 1) + " answer index out of range"); }
    else if (typeof q.num !== "number" || !(q.tol > 0)) err(code, "quiz " + (i + 1) + " needs opts+a or num+tol");
  });
  if (!L.build || !L.build.task || !Array.isArray(L.build.steps) || !L.build.check) err(code, "build needs task, steps[], check");
  if (!Array.isArray(L.misc)) err(code, "misc must be an array (may be empty)");
  (L.frames || []).forEach((fr, i) => {
    if (!fr.t || !fr.say || typeof fr.v !== "function") { err(code, "frame " + (i + 1) + " needs t, say, v()"); return; }
    if (fr.say.length > 260) err(code, "frame " + (i + 1) + " 'say' too long (" + fr.say.length + " chars) — keep captions short, move theory to misc");
    const n = fr.steps || 1;
    for (let st = 0; st < n; st++) {
      frames++;
      const box = new Node_("div");
      timers.length = 0;
      try { fr.v(box, st, V); timers.forEach(fn => { for (let k = 0; k < 15; k++) fn(k); }); }
      catch (e) { err(code, "frame " + (i + 1) + " step " + st + " threw: " + e.message); continue; }
      // exercise labs: every range input at min, default and max
      box.all().filter(x => x.tagName === "INPUT" || x.tagName === "SELECT").forEach(inp => {
        const vals = inp.tagName === "SELECT" ? inp.children.map(o => o.attrs.value) : [inp.attrs.min, inp.attrs.max, inp.value];
        vals.forEach(v => { inp.value = v; try { inp.fire("input"); } catch (e) { err(code, "frame " + (i + 1) + " lab threw at " + v + ": " + e.message); return; }
          const lt = box.textContent; if (textBad(lt)) err(code, "frame " + (i + 1) + " lab shows NaN/undefined/Infinity when an input = " + v); });
      });
      const txt = box.textContent;
      if (!txt.trim() && box.all().length < 3) err(code, "frame " + (i + 1) + " step " + st + " rendered nothing");
      if (textBad(txt)) err(code, "frame " + (i + 1) + " step " + st + " shows NaN/undefined: …" + txt.match(/.{0,40}(NaN|undefined|Infinity|\[object Object\]).{0,20}/)[0] + "…");
    }
  });
}
const lessons = Object.keys(window.LESSONS);

// Curated pointers (learn-refs.js): targets exist, indices are in range, boxes exist when that step renders.
load("learn-flow.js");
fs.readdirSync(dir).filter(f => /^flow-.*\.js$/.test(f)).sort().forEach(load);
load("learn-refs.js");
let nRefs = 0;
const boxesAt = (fr, s) => { const b = new Node_("div"); fr.v(b, s, V); return b.all().filter(x => /\blk-node\b/.test(x.className)).map(x => (x.children[0] || {}).textContent); };
for (const [code, R] of Object.entries(window.LEARN_REFS)) {
  if (!T[code]) { err(code, "refs: no such topic"); continue; }
  const les = window.LESSONS[code];
  const checkRef = (where, r) => {
    nRefs++;
    if (!r || !T[r.to]) return err(code, where + ": unknown target " + (r && r.to));
    if (r.to === code && r.frame == null) err(code, where + ": points to itself without a frame");
    if (r.frame != null) { const tl = window.LESSONS[r.to]; if (!tl || !(r.frame >= 0 && r.frame < tl.frames.length)) err(code, where + ": target frame out of range"); }
    if (typeof r.why !== "string" || r.why.length < 8 || r.why.length > 70 || textBad(r.why) || /\w ?\? ?\w|\uFFFD/.test(r.why)) err(code, where + ": why must be 8–70 clean chars");
  };
  const listOk = (where, list) => Array.isArray(list) ? list.forEach((r, i) => checkRef(where + " #" + (i + 1), r)) : err(code, where + ": must be a list");
  Object.entries(R.frames || {}).forEach(([f, list]) => {
    const fr = les && les.frames[+f];
    if (!fr) return err(code, "refs frame " + f + ": no such frame");
    listOk("refs frame " + f, list);
    (list || []).forEach(r => {
      const n = fr.steps || 1;
      if (r.s != null && !(r.s >= 0 && r.s < n)) return err(code, "refs frame " + f + ": step " + r.s + " out of range");
      if (r.box) {
        const steps = r.s != null ? [r.s] : [...Array(n).keys()];
        if (!steps.some(s => boxesAt(fr, s).includes(r.box))) err(code, "refs frame " + f + ": box '" + r.box + "' is never drawn");
      }
    });
  });
  const flowLen = (window.SYSFLOW[code] || { steps: [] }).steps.length;
  Object.entries(R.flow || {}).forEach(([i, list]) => { if (!(+i < flowLen)) err(code, "refs flow step " + i + " out of range"); listOk("refs flow " + i, list); });
  Object.entries(R.model || {}).forEach(([i, list]) => { if (!les || !les.modelFlow || !(+i < les.modelFlow.steps.length)) err(code, "refs model step " + i + " out of range"); listOk("refs model " + i, list); });
}
console.log((bad ? "✗ " + bad + " problem(s)" : "✓ all good") + " · " + lessons.length + " lessons · " + frames + " frame-steps rendered · " + Object.keys(window.LEARN_DEPTH).length + " depth traces · " + nRefs + " curated pointers in " + Object.keys(window.LEARN_REFS).length + " topics");
console.log("lessons: " + lessons.join(" "));
if (bad) process.exitCode = 1;
