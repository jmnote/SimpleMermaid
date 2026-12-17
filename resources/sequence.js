// Dependency-free parser and controller for staged Mermaid diagrams.
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
function parseSequence(source) {
  if (typeof source !== 'string' || source.length > 16000) throw new Error('Invalid source or source exceeds 16000 characters');
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  if ((lines.shift() || '').trim() !== 'sequence') throw new Error('Expected sequence header');
  const stages = []; let stage;
  for (const line of lines) {
    if (line.startsWith('stage ')) {
      const m = /^stage ([A-Za-z][A-Za-z0-9_-]{0,63}) ("(?:[^"\\]|\\.)*")\s*$/.exec(line);
      if (!m) throw new Error('Invalid stage header: ' + line);
      if (stages.some(s => s.id === m[1])) throw new Error('Duplicate stage: ' + m[1]);
      stage = {id:m[1], label:JSON.parse(m[2]), lines:[]};
      if (!stage.label.trim()) throw new Error('Empty stage label');
      stages.push(stage);
    } else if (stage) stage.lines.push(line);
    else if (line.trim()) throw new Error('Expected stage header');
  }
  if (stages.length < 1 || stages.length > 12) throw new Error('Expected 1 to 12 stages');
  return Object.freeze(stages.map(({id,label,lines}) => {
    const nonblank = lines.filter(l=>l.trim());
    if (!nonblank.length || nonblank.some(l=>!l.startsWith('  '))) throw new Error('Indent complete stage payload by at least two spaces: '+id);
    const payload = lines.map(l=>l.trim()?l.slice(2):'').join('\n').trim();
    if (/^sequence(?:\s|$)/.test(payload)) throw new Error('Nested sequences unsupported');
    return Object.freeze({id,label,source:payload});
  }));
}
class StageController {

  constructor(stages, onError = console.error) {
    if (!stages.length || stages.some(s=>!ID.test(s.id) || (typeof s.label !== "string" || !s.label.trim())) || new Set(stages.map(s=>s.id)).size!==stages.length) throw new Error('Invalid stage manifest');
    this._listeners = new Set(); this._revision = 0;
    this._stages = Object.freeze(stages.map(({id,label})=>Object.freeze({id,label})));
    this._selected = this._stages[0].id; this.onError=onError;
  }
  get stages(){return this._stages;}
  get current(){return Object.freeze({id:this._selected,revision:this._revision});}
  validate(stages){
    if (stages.length!==this._stages.length || stages.some((s,i)=>s.id!==this._stages[i].id || s.label!==this._stages[i].label)) throw new Error('Group stage IDs, order and labels must match');
  }
  select(id){
    if (!this._stages.some(s=>s.id===id)) throw new Error('Unknown stage: '+id);
    if(id===this._selected)return;
    this._selected=id; this._revision++;
    const state=this.current;
    for(const fn of [...this._listeners]) this._notify(fn,state);
  }
  _notify(fn,state){try{Promise.resolve(fn(state)).catch(this.onError);}catch(e){this.onError(e);}}
  subscribe(fn){this._listeners.add(fn); this._notify(fn,this.current); return ()=>this._listeners.delete(fn);}
  step(delta){const i=this._stages.findIndex(s=>s.id===this._selected);this.select(this._stages[Math.max(0,Math.min(this._stages.length-1,i+delta))].id);}
}
class SequenceRegistry {
  constructor(){this._groups=new Map();}
  acquire(group,stages){
    if (!ID.test(group)) throw new Error('Invalid group ID');
    let entry=this._groups.get(group);
    if(entry)entry.controller.validate(stages);
    else {entry={controller:new StageController(stages),refs:0};this._groups.set(group,entry);}
    entry.refs++;let released=false;
    return {controller:entry.controller,release:()=>{if(released)return;released=true;if(--entry.refs===0)this._groups.delete(group);}};
  }
}

module.exports = {parseSequence, StageController, SequenceRegistry};
