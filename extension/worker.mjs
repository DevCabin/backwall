import {pageIdentity,pageStorageKey,readNotes,mutate} from './notes.mjs';

const panelUrl = chrome.runtime.getURL('panel.html');
const contextKey = win => 'backwall:tab:' + win;
let operations = Promise.resolve();
// Serialize grant changes and local writes, including writes from different windows.
function queue(task) {
  const result=operations.then(task,task);
  operations=result.catch(()=>{});
  return result;
}
function quiet(job) { job.catch(()=>{}); }
async function getGrant(windowId) {
  const key=contextKey(windowId);
  return (await chrome.storage.session.get(key))[key];
}
async function clearGrant(windowId, tabId) {
  const old=await getGrant(windowId);
  if (old && (tabId===undefined || old.tabId===tabId)) {
    await chrome.storage.session.remove(contextKey(windowId));
  }
}
chrome.action.onClicked.addListener(tab=>{
  if (tab.id===undefined || tab.windowId===undefined) return;
  // Call while the toolbar gesture is still active.
  quiet(chrome.sidePanel.open({tabId:tab.id}));
  quiet(queue(async ()=>{
    const identity=pageIdentity(tab.url);
    const grant={tabId:tab.id,identity,token:crypto.randomUUID()};
    await chrome.storage.session.set({[contextKey(tab.windowId)]:grant});
  }));
});
chrome.tabs.onActivated.addListener(({windowId})=>quiet(queue(()=>clearGrant(windowId))));
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if (change.status==='loading' || change.url!==undefined) {
    quiet(queue(()=>clearGrant(tab.windowId,id)));
  }
});
chrome.tabs.onRemoved.addListener((id,{windowId})=>quiet(queue(()=>clearGrant(windowId,id))));
chrome.windows.onRemoved.addListener(windowId=>quiet(queue(()=>clearGrant(windowId))));

async function handle({op,windowId,token,id,text}) {
  if (!Number.isInteger(windowId)) throw new Error('Open Backwall from a webpage.');
  const grant=await getGrant(windowId);
  if (!grant || grant.token!==token) throw new Error('Click Backwall on the current page.');
  if (!grant.identity) throw new Error('Backwall works on ordinary web pages.');
  const tab=await chrome.tabs.get(grant.tabId).catch(()=>null);
  if (!tab?.active || tab.windowId!==windowId || pageIdentity(tab.url)!==grant.identity ||
      (tab.pendingUrl && pageIdentity(tab.pendingUrl)!==grant.identity)) {
    throw new Error('Click Backwall again to use this page.');
  }
  const key=await pageStorageKey(grant.identity);
  const saved=(await chrome.storage.local.get(key))[key];
  if (op==='list') return readNotes(saved);
  const updated=mutate(saved,{op,id,text});
  if (updated.notes.length) await chrome.storage.local.set({[key]:updated});
  else await chrome.storage.local.remove(key);
  return updated.notes;
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if (sender.id!==chrome.runtime.id || sender.url!==panelUrl || message?.type!=='backwall:notes') return false;
  queue(()=>handle(message)).then(
    notes=>respond({ok:true,notes}),
    err=>respond({ok:false,error:err?.message || 'Backwall could not save the note.'}),
  );
  return true;
});
