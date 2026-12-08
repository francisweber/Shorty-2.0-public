const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// The production helper is a browser ES module, independent of DOM APIs.
const stateModule = import('data:text/javascript;base64,' + fs.readFileSync(path.resolve(__dirname,'../../src/core/inspector/state.js')).toString('base64'));
function memory() { const values = new Map(); return { values, getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k) }; }
const a='a'.repeat(64), b='b'.repeat(64);

test('Inspector restores actual preferences and ignores unknown persisted fields',async()=>{
    const {createStore,defaults}=await stateModule;const storage=memory(),store=createStore(a,()=>storage);
    const state={...defaults(),hidden:['button','image'],collapsed:['category'],width:'390',outlines:true,grid:true,pinned:true,unknown:'ignored'};
    store.save(state);assert.deepEqual(store.read(),{version:1,hidden:['button','image'],collapsed:['category'],width:'390',outlines:true,grid:true,pinned:true});
});
test('Inspector keeps project preferences separate on the same origin and reset affects one project',async()=>{
    const {createStore,defaults}=await stateModule;const storage=memory(),first=createStore(a,()=>storage),second=createStore(b,()=>storage);
    first.save({...defaults(),hidden:['alpha'],grid:true});second.save({...defaults(),width:'768'});
    assert.deepEqual(first.read().hidden,['alpha']);assert.equal(second.read().grid,false);second.clear();assert.deepEqual(second.read(),defaults());assert.equal(first.read().grid,true);
});
test('Inspector tolerates unavailable storage, quota errors and missing project identity',async()=>{
    const {createStore,defaults}=await stateModule;
    for(const access of [()=>{throw new Error('SecurityError');},()=>undefined,()=>({getItem(){throw Error('blocked');},setItem(){throw Error('quota');},removeItem(){throw Error('blocked');}})]){
        const store=createStore(a,access);assert.deepEqual(store.read(),defaults());assert.doesNotThrow(()=>store.save({...defaults(),grid:true}));assert.doesNotThrow(()=>store.clear());
    }
    let accessed=false;const store=createStore(null,()=>{accessed=true;return memory();});store.save(defaults());store.clear();assert.deepEqual(store.read(),defaults());assert.equal(accessed,false);
});
test('Inspector rejects corrupt or future storage and validates each supported field',async()=>{
    const {createStore,defaults,normalize}=await stateModule;
    for(const raw of ['{broken','null','[]',JSON.stringify({version:2,grid:true}),'x'.repeat(131073)])assert.deepEqual(createStore(a,()=>({getItem:()=>raw})).read(),defaults());
    assert.deepEqual(normalize({version:1,hidden:['alpha','alpha',null,4,''],width:'999',grid:'false',outlines:true,pinned:{}}),{...defaults(),hidden:['alpha'],outlines:true});
});
test('Inspector prunes removed areas/groups while newly added areas retain visible defaults',async()=>{
    const {defaults,prune}=await stateModule;const state=prune({...defaults(),hidden:['alpha','removed'],collapsed:['existing','old'],grid:true},new Set(['alpha','new']),new Set(['existing']));
    assert.deepEqual(state.hidden,['alpha']);assert.ok(!state.hidden.includes('new'));assert.deepEqual(state.collapsed,['existing']);assert.equal(state.grid,true);
});
test('Inspector defaults are fresh per session and persistence is versioned',async()=>{
    const {defaults,createStore}=await stateModule;const first=defaults();first.hidden.push('alpha');assert.deepEqual(defaults().hidden,[]);
    const storage=memory();createStore(a,()=>storage).save(defaults());assert.equal([...storage.values.keys()][0],`shorty:inspector:v1:${a}`);
});
