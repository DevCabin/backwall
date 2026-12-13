import {pageIdentity,pageStorageKey} from './notes.mjs';
import {createDriveStore,googleIdentity} from './drive.mjs';

import {clearShared,connectShared,sharedRequest} from './shared.mjs';

const panelUrl=chrome.runtime.getURL('panel.html');
const accountKey='backwall:google';
const contextKey=win=>'backwall:tab:'+win;
let authEpoch=0;
let connecting=false;
function serial(){
  let tail=Promise.resolve();
  return task=>{
    const result=tail.then(task,task);
    tail=result.catch(()=>{});
    return result;
  };
}
const grants=serial(), notes=serial(), auth=serial();
function quiet(job){job.catch(()=>{});}
async function session(key){return (await chrome.storage.session.get(key))[key];}

async function clearGrant(windowId,tabId){
  const key=contextKey(windowId),old=await session(key);
  if(old&&(tabId===undefined||old.tabId===tabId))await chrome.storage.session.remove(key);
}

chrome.action.onClicked.addListener(tab=>{
  if(tab.id===undefined||tab.windowId===undefined)return;
  quiet(chrome.sidePanel.open({tabId:tab.id}));
  quiet(grants(()=>chrome.storage.session.set({[contextKey(tab.windowId)]:{
    tabId:tab.id,identity:pageIdentity(tab.url),token:crypto.randomUUID(),
  }})));
});
chrome.tabs.onActivated.addListener(({windowId})=>quiet(grants(()=>clearGrant(windowId))));
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(change.status==='loading'||change.url!==undefined)quiet(grants(()=>clearGrant(tab.windowId,id)));
});
chrome.tabs.onRemoved.addListener((id,{windowId})=>quiet(grants(()=>clearGrant(windowId,id))));
chrome.windows.onRemoved.addListener(windowId=>quiet(grants(()=>clearGrant(windowId))));

function invalidate(clearTokens=false){
  authEpoch++;
  return auth(async()=>{
    await chrome.storage.session.remove(accountKey);
    await clearShared();
    if(clearTokens)await chrome.identity.clearAllCachedAuthTokens();
  });
}
chrome.identity.onSignInChanged.addListener((_account,signedIn)=>{
  if(!signedIn)quiet(invalidate());
});

async function token(interactive){
  let response;
  try { response=await chrome.identity.getAuthToken({interactive,enableGranularPermissions:true}); }
  catch {
    throw new Error(interactive
      ? 'Google sign-in did not complete. Check your Chrome account and Backwall OAuth setup.'
      : 'Google access is unavailable. Disconnect and connect again.');
  }
  if(!response?.token)throw new Error('Google did not provide access. Connect again.');
  if(response.grantedScopes?.length &&
      !response.grantedScopes.includes('https://www.googleapis.com/auth/drive.file')){
    await chrome.identity.removeCachedAuthToken({token:response.token});
    throw new Error('Allow Backwall to manage its own Drive files when you connect.');
  }
  return response.token;
}

async function connect(){
  const id=chrome.runtime.getManifest().oauth2?.client_id;
  if(!id||id.startsWith('CONFIGURE_ME'))throw new Error('This build needs its Google OAuth client ID first. See GOOGLE-SETUP.md.');
  if(connecting)throw new Error('Google sign-in is already open.');
  connecting=true;
  const epoch=++authEpoch;
  try{
    await auth(()=>chrome.storage.session.remove(accountKey));
    const access=await token(true);
    const user=await googleIdentity(access);
    if(epoch!==authEpoch)throw new Error('Connection canceled.');
    await auth(async()=>{
      if(epoch!==authEpoch)throw new Error('Connection canceled.');
      await chrome.storage.session.set({[accountKey]:{...user,epochId:crypto.randomUUID()}});
    });
    return {connected:true};
  }finally{connecting=false;}
}

async function validGrant(windowId,grantToken){
  if(!Number.isInteger(windowId))throw new Error('Open Backwall from a webpage.');
  const grant=await session(contextKey(windowId));
  if(!grant||grant.token!==grantToken)throw new Error('Click Backwall on the current page.');
  if(!grant.identity)throw new Error('Backwall works on ordinary web pages.');
  const tab=await chrome.tabs.get(grant.tabId).catch(()=>null);
  if(!tab?.active||tab.windowId!==windowId||pageIdentity(tab.url)!==grant.identity||
      (tab.pendingUrl&&pageIdentity(tab.pendingUrl)!==grant.identity)){
    throw new Error('The page changed. Click Backwall again on this page.');
  }
  return grant.identity;
}

async function handle({op,windowId,token:grantToken,id,text,email,revision,accountEpoch}){
  const epoch=authEpoch;
  const account=await session(accountKey);
  if(!account||accountEpoch!==account.epochId)throw new Error('Connect Google to see your private notes.');
  const identity=await validGrant(windowId,grantToken);
  const guard=async()=>{
    if(epoch!==authEpoch||(await session(accountKey))?.epochId!==account.epochId)
      throw new Error('Your Google account changed. Reconnect before opening notes.');
    await validGrant(windowId,grantToken);
  };
  let access;
  try{
    access=await token(false);
    const verified=await googleIdentity(access);
    if(verified.sub!==account.sub) {
      if(epoch===authEpoch)await invalidate();
      throw new Error('Your Google account changed. Connect again to open its notes.');
    }
    await guard();
    const pageKey=(await pageStorageKey(identity)).split(':').at(-1);
    const store=createDriveStore(access);
    let result;
    if(op==='shared-connect')result=await connectShared(account,guard);
    else if(op==='shared-list')result=await sharedRequest(account,'list',{pageKey});
    else if(op==='shared-revoke')result=await sharedRequest(account,'revoke',{id});
    else if(op==='share'){
      const current=await store.list(pageKey);
      if(current.revision!==revision)throw new Error('This note changed. Reopen Backwall before sharing.');
      const note=current.notes.find(n=>n.id===id);
      if(!note)throw new Error('That note is no longer on this page.');
      await guard();
      result=await sharedRequest(account,'share',{page:identity,text:note.text,email});
    }else result=op==='list'?await store.list(pageKey):await store.save(pageKey,{op,id,text},revision,guard);
    await guard();
    return result;
  }catch(error){
    if(error.status===401&&epoch===authEpoch){
      if(access)await chrome.identity.removeCachedAuthToken({token:access}).catch(()=>{});
      await invalidate();
    }
    throw error;
  }
}

chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id||sender.url!==panelUrl||message?.type!=='backwall:notes')return false;
  const op=message.op;
  let job;
  if(op==='connect')job=connect();
  else if(op==='disconnect')job=invalidate(true);
  else if(['list','create','update','delete','share','shared-list','shared-revoke','shared-connect'].includes(op))job=notes(()=>handle(message));
  else return false;
  job.then(value=>respond({ok:true,...value}),
    error=>respond({ok:false,error:error?.message||'Backwall could not complete the request.'}));
  return true;
});
