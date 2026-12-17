'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parseSequence, StageController, SequenceRegistry } = require('../resources/sequence.js');
const a = parseSequence('sequence\nstage a "A"\n  ---\n  config:\n    pie:\n      legendPosition: bottom\n  ---\n  pie\n    "A":1\nstage b "B"\n  flowchart TD\n    A --> B');
test('complete native payloads, frontmatter and immutable stage manifests', () => {
  assert.equal(a[0].source,'---\nconfig:\n  pie:\n    legendPosition: bottom\n---\npie\n  "A":1');
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a[0]));
});
test('invalid sequences, nested wrappers and oversized sources rejected', () => {
  for (const x of ['sequence','sequence\nstage a ""\n  a','sequence\nstage a "A"\n  a\nstage a "A"\n  b','sequence\nstage a "A"\nx','sequence\nstage a "A"\n  sequence','sequence\nstage a "A"\n  ' + 'x'.repeat(16000)]) assert.throws(() => parseSequence(x));
});
test('synchronization, isolation, lifecycle and manifest validation', () => {
  const r = new SequenceRegistry(), x = r.acquire('one',a), y = r.acquire('one',a), z = r.acquire('two',a), out=[];
  const off=y.controller.subscribe(s=>out.push(s.id));
  x.controller.select('b'); assert.deepEqual(out,['a','b']); assert.equal(z.controller.current.id,'a');
  assert.throws(()=>r.acquire('one',[...a].reverse())); assert.throws(()=>r.acquire('',a));
  assert.throws(()=>r.acquire('one',a.map(s=>({...s,label:'changed'}))));
  off();x.release();y.release();assert.equal(r.acquire('one',a).controller.current.id,'a');
});
test('native demonstration manifests match', () => {
  const text=fs.readFileSync(__dirname+'/sequence.mediawiki','utf8');
  const views=[...text.matchAll(/<mermaid[^>]*>([\s\S]*?)<\/mermaid>/g)].map(m=>parseSequence(m[1]));
  assert.equal(views.length,3);const c=new StageController(views[0]);views.forEach(v=>c.validate(v));assert.equal(c.stages.length,3);
});
