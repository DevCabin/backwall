import test from 'node:test';
import assert from 'node:assert/strict';
import {pageStorageKey} from '../extension/notes.mjs';

function makeEvent(){return{fn:null,addListener(fn){this.fn=fn;}}}
function store(){
  const items={};
  return {
    items,
    async get(key){return {[key]:structuredClone(items[key])};},
    async set(values){Object.assign(items,structuredClone(values));},
    async remove(key){delete items[key];},
  };
}
test('worker grants, stores per page, rejects stale navigation, and only accepts the panel',async()=>{
  const url='chrome-extension://backwall/panel.html', session=store(), local=store();
  const tab={id:1,windowId:2,active:true,url:'https://example.test/a?private=1'};
  const chrome={
    action:{onClicked:makeEvent()},sidePanel:{async open(){}},storage:{session,local},
    tabs:{onActivated:makeEvent(),onUpdated:makeEvent(),onRemoved:makeEvent(),get:async()=>({...tab})},
    windows:{onRemoved:makeEvent()},runtime:{id:'backwall',getURL:()=>url,onMessage:makeEvent()},
  };
  globalThis.chrome=chrome;
  await import('../extension/worker.mjs');
  const from={id:'backwall',url};
  function call(op,fields={},sender=from){
    return new Promise(resolve=>{
      const token=session.items['backwall:tab:2']?.token;
      const accepted=chrome.runtime.onMessage.fn({type:'backwall:notes',windowId:2,token,op,...fields},sender,resolve);
      if(!accepted)resolve(null);
    });
  }
  async function activate(){
    chrome.action.onClicked.fn(tab);
    await new Promise(setImmediate);
    return session.items['backwall:tab:2']?.token;
  }
  assert.equal(await call('list',{}, {id:'backwall',url:'https://example.test/'}),null);
  const t=await activate();
  assert.deepEqual(await call('list'),{ok:true,notes:[]});
  const saved=await call('create',{text:'first note'});
  assert.equal(saved.notes[0].text,'first note');
  assert.deepEqual(Object.keys(local.items),[await pageStorageKey('https://example.test/a')]);
  tab.url='https://example.test/b';
  assert.equal((await call('create',{text:'wrong page',token:t})).ok,false);
  chrome.tabs.onUpdated.fn(1,{status:'loading'},tab);
  await activate();
  assert.deepEqual(await call('list'),{ok:true,notes:[]});
  tab.url='https://example.test/a';
  await activate();
  assert.equal((await call('list')).notes[0].text,'first note');
  await call('delete',{id:saved.notes[0].id});
  assert.deepEqual(await call('list'),{ok:true,notes:[]});
  assert.deepEqual(local.items,{});
});
