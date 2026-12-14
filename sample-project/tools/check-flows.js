// Flow checker: node tools/check-flows.js [flow-*.js ...]
// Loads learn-flow.js + flow scripts in a minimal fake DOM, validates the SYSFLOW schema against the scene maps,
// renders every step, and (when run without arguments) requires a flow for every topic.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const dir = path.join(__dirname, "..");

class Node_ {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this._text = ""; this.style = { cssText: "" };
    this.listeners = {}; this.nodeType = 1; }
  append(...ks) { for (const k of ks) { if (k == null) continue; this.children.push(typeof k === "object" ? k : new Text_(String(k))); } }
  appendChild(k) { this.append(k); return k; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  fire(t) { (this.listeners[t] || []).forEach(fn => fn({ target: this, preventDefault() {} })); }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(""); }
  set innerHTML(v) { this.children = []; this._text = String(v).replace(/<[^>]*>/g, ""); }
  get innerHTML() { return this._text; }
  set className(v) { this.attrs.class = v; } get className() { return this.attrs.class || ""; }
  all() { return [this].concat(...this.children.filter(c => c.all).map(c => c.all())); }
}
class Text_ { constructor(t) { this.textContent = t; this.nodeType = 3; } }

const document = { createElement: t => new Node_(t), createElementNS: (ns, t) => new Node_(t), createTextNode: t => new Text_(t),
  head: new Node_("head"), body: new Node_("body"), getElementById: () => null };
const window = {};
const ctx = vm.createContext({ window, document, console, Math, Number, String, Array, Object, JSON, Set, isNaN, isFinite,
  setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {} });
const load = f => vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f });
load("topics.js");
load("learn-kit.js");
load("learn-flow.js");
load("lessons-F.js");

const args = process.argv.slice(2).map(f => path.basename(f));
const files = args.length ? args : fs.readdirSync(dir).filter(f => /^flow-.*\.js$/.test(f)).sort();
const owner = {};
for (const f of files) {
  const before = new Set(Object.keys(window.SYSFLOW));
  try { load(f); } catch (e) { console.log("x " + f + " failed to load: " + e.message); process.exitCode = 1; continue; }
  Object.keys(window.SYSFLOW).filter(k => !before.has(k)).forEach(k => { owner[k] = f; });
}

const S = window.SYSFLOW_SCENES, T = new Set(window.TOPICS.map(t => t.code));
let bad = 0, steps = 0;
const err = (code, msg) => { bad++; console.log("x " + code + " (" + (owner[code] || "?") + "): " + msg); };
const textBad = s => /NaN|undefined|Infinity|\[object Object\]|\uFFFD|\w \? \w/.test(String(s));

const flows = Object.entries(window.SYSFLOW).map(([code, flow]) => ({ code, flow, extra: false }));
if (window.SYSFLOW.F1) flows.push({ code: "F1", flow: window.LESSONS.F1.modelFlow, extra: true });
for (const { code, flow: F, extra } of flows) {
  if (!T.has(code)) err(code, "no such topic code");
  if (!F) { err(code, "missing model flow"); continue; }
  const sc = S[F.scene];
  if (!sc) { err(code, "unknown scene " + F.scene); continue; }
  if (!F.pic || textBad(F.pic)) err(code, "pic missing or bad text");
  if (!Array.isArray(F.steps) || F.steps.length < 5 || F.steps.length > (extra ? 20 : 12)) { err(code, extra ? "model flow needs 5–20 steps" : "needs 5–12 steps"); continue; }
  if (extra && window.LESSONS.F1.frames[0].steps !== F.steps.length) err(code, "model flow and first frame have different step counts");
  const node = (id, where) => { if (!sc.nodes[id]) err(code, where + ": unknown node '" + id + "' in scene " + F.scene); };
  F.steps.forEach((st, i) => {
    const w = "step " + (i + 1);
    steps++;
    if (!st.h || !st.s || !st.q) err(code, w + " needs h, q and s");
    [st.h, st.s, st.q, st.t].forEach(x => { if (x != null && textBad(x)) err(code, w + " bad text: " + String(x).slice(0, 60)); });
    let arrows = 0;
    ["c", "d", "m"].forEach(k => (st[k] || []).forEach(str => {
      arrows++;
      if (typeof str !== "string") return err(code, w + " arrow must be a string");
      const i2 = str.indexOf(":"), ends = (i2 < 0 ? str : str.slice(0, i2)).split(">");
      if (ends.length !== 2) err(code, w + " arrow needs from>to: " + str);
      ends.forEach(e => node(e.trim(), w));
      if (textBad(str)) err(code, w + " bad arrow text: " + str);
    }));
    Object.keys(st).forEach(k => { if (!"h q s t why c d m n on w x v mem".split(" ").includes(k)) err(code, w + " unknown key " + k); });
    if (st.why && (!st.why.q || !st.why.a || textBad(st.why.q) || textBad(st.why.a))) err(code, w + " why needs a question and answer");
    if (!arrows && !Object.keys(st.n || {}).length) err(code, w + " shows no movement or work");
    Object.keys(st.n || {}).forEach(id => node(id, w + " n"));
    [].concat(st.on || [], st.w || [], st.x || []).forEach(id => node(id, w + " on/w/x"));
    Object.entries(st.v || {}).forEach(([k, val]) => { if (typeof val !== "string" || textBad(k + val)) err(code, w + " v." + k + " must be clean string"); });
    Object.entries(st.mem || {}).forEach(([k, val]) => {
      if (!sc.mem[k]) err(code, w + " mem key '" + k + "' not in scene " + F.scene);
      String(val).split(",").filter(x => x.trim()).forEach(x => {
        const j = x.lastIndexOf("=");
        if (j < 1 || !isFinite(Number(x.slice(j + 1)))) err(code, w + " mem segment '" + x + "' must be Label=number");
      });
    });
  });
  try {
    const R = window.renderSysFlow(code, extra ? { flow: F } : undefined);
    const list = R.sec.all().find(n => n.tagName === "OL");
    list.children.forEach(li => li.fire("click"));
    const txt = R.sec.textContent;
    if (textBad(txt)) err(code, "rendered text contains NaN/undefined");
  } catch (e) { err(code, "render failed: " + e.message); }
}
if (!args.length) for (const code of T) if (!window.SYSFLOW[code]) err(code, "no flow");
if (window.SYSFLOW.F1) {
  const steps = window.SYSFLOW.F1.steps;
  const compare = steps.findIndex(st => st.h === "Why group KV into blocks?");
  const allocate = steps.findIndex(st => st.h === "Scheduler: admit, then check fit");
  if (compare < 0 || allocate < 0 || compare >= allocate) err("F1", "explain the block trade-off before allocation");
  if (!window.LESSONS.F1.modelFlow.steps.some(st => st.why)) err("F1", "model flow needs a design question");
}
for (const code of ["F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "F13", "F14", "M1", "M2"]) {
  if (window.SYSFLOW[code] && !window.SYSFLOW[code].steps.some(st => st.why)) err(code, "needs a design question in the flow");
}
console.log((bad ? "FAIL " : "OK ") + Object.keys(window.SYSFLOW).length + " topic flows" + (window.SYSFLOW.F1 ? " + F1 model flow" : "") + ", " + steps + " steps, " + bad + " problems");
if (bad) process.exitCode = 1;
