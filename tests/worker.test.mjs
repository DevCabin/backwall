import test from 'node:test';
import assert from 'node:assert/strict';
import {fakeGoogle} from './google-fixture.mjs';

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
test('worker connects explicitly, revalidates the Google account and page, and never migrates local notes',async()=>{
  const url='chrome-extension://backwall/panel.html', session=store(), cloud=fakeGoogle();
  const tab={id:1,windowId:2,active:true,url:'https://example.test/a?private=1'};
  let current='a',notGranted=false,notConfigured=false,interactiveCalls=0;
  const chrome={
    action:{onClicked:makeEvent()},sidePanel:{async open(){}},storage:{session},
    tabs:{onActivated:makeEvent(),onUpdated:makeEvent(),onRemoved:makeEvent(),get:async()=>({...tab})},
    windows:{onRemoved:makeEvent()},
    runtime:{id:'backwall',getURL:()=>url,onMessage:makeEvent(),getManifest:()=>({oauth2:{client_id:notConfigured?'CONFIGURE_ME.apps.googleusercontent.com':'123-fake.apps.googleusercontent.com'}})},
    identity:{onSignInChanged:makeEvent(),async getAuthToken({interactive}){
      if(interactive)interactiveCalls++;
      return {token:current,grantedScopes:notGranted?['openid']:['https://www.googleapis.com/auth/drive.file']};
    },async removeCachedAuthToken(){},async clearAllCachedAuthTokens(){}},
  };
  globalThis.chrome=chrome;
  globalThis.fetch=cloud.request;
  await import('../extension/worker.mjs');
  const from={id:'backwall',url};
  function call(op,fields={},sender=from){
    return new Promise(resolve=>{
      const token=session.items['backwall:tab:2']?.token;
      const accountEpoch=session.items['backwall:google']?.epochId;
      const accepted=chrome.runtime.onMessage.fn({type:'backwall:notes',windowId:2,token,accountEpoch,op,...fields},sender,resolve);
      if(!accepted)resolve(null);
    });
  }
  async function activate(){chrome.action.onClicked.fn(tab);await new Promise(setImmediate);}
  await activate();
  assert.equal(await call('list',{}, {id:'backwall',url:'https://example.test/'}),null);
  assert.equal((await call('list')).ok,false);assert.equal(cloud.calls.length,0);
  notConfigured=true;
  assert.match((await call('connect')).error,/client ID/);
  assert.equal(interactiveCalls,0);
  notConfigured=false;notGranted=true;
  assert.match((await call('connect')).error,/Allow/);
  notGranted=false;
  assert.equal((await call('connect')).ok,true);
  assert.equal(session.items['backwall:google'].sub,'sub-a');
  const empty=await call('list');
  const added=await call('create',{text:'private note',revision:empty.revision});
  assert.equal(added.notes[0].text,'private note');
  assert.ok(!cloud.calls.some(x=>x.url.includes('private=1')));
  tab.url='https://example.test/b';
  assert.match((await call('list')).error,/page changed/);
  await activate();
  assert.deepEqual((await call('list')).notes,[]);
  current='b';
  assert.match((await call('list')).error,/account changed/);
  assert.equal(session.items['backwall:google'],undefined);
  assert.equal((await call('connect')).ok,true);
  tab.url='https://example.test/a';
  await activate();
  assert.deepEqual((await call('list')).notes,[]);
  await call('disconnect');
  assert.equal((await call('list')).ok,false);
});
