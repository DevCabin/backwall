const $=id=>document.getElementById(id);
const status=$('status'), noteStatus=$('note-status'), editor=$('editor'), saved=$('saved'), note=$('note'), list=$('notes');
let sharing=null, sharedReady=false;
const shareDialog=$('share-dialog');
let session, context, account, driveRevision, generation=0, busy=false, editing=null;

function resetEditor() {
  editing=null;note.value='';$('cancel').hidden=true;
  $('editor-label').textContent='New sticky note';$('save').textContent='Save note';
}
function paint(notes) {
  list.replaceChildren(); $('empty').hidden=notes.length>0;
  for(const n of notes){
    const row=document.createElement('li'), text=document.createElement('p');
    const actions=document.createElement('div');actions.className='actions note-actions';
    text.textContent=n.text;row.append(text,actions);
    const edit=document.createElement('button');edit.className='note-link';edit.type='button';edit.textContent='Edit';
    edit.addEventListener('click',()=>{
      if(busy)return;
      editing=n.id;note.value=n.text;$('cancel').hidden=false;
      $('editor-label').textContent='Edit sticky note';$('save').textContent='Save changes';note.focus();
    });
    const remove=document.createElement('button');remove.className='note-link note-delete';remove.type='button';remove.textContent='Delete';
    remove.addEventListener('click',()=>doAction('delete',n.id));
    const share=document.createElement('button');share.className='note-link';share.type='button';share.textContent='Share';share.hidden=!sharedReady;share.classList.add('shared-control');
    share.addEventListener('click',()=>{if(!busy)openShare(n);});
    actions.append(edit,remove,share);list.append(row);
  }
}
function deleteStatus(text='',error=false) {
  noteStatus.textContent=text;noteStatus.dataset.error=String(error);
}
function controls(disabled) {
  for(const button of document.querySelectorAll('#editor button, #notes button')) button.disabled=disabled;
  note.disabled=disabled;
}
function refresh(next) {
  generation++;
  if(shareDialog.open)shareDialog.close();
  sharing=null;sharedReady=false;
  $('shared-section').hidden=true;
  $('shared-items').replaceChildren();$('sent-items').replaceChildren();
  context=next;driveRevision=undefined;busy=false;controls(false);
  editor.hidden=saved.hidden=true;
  list.replaceChildren();resetEditor();deleteStatus();
  $('page').textContent=context?.identity ?? '';
  if(!account){status.textContent='Connect Google to open your private notes.';return;}
  if(!context){status.textContent='Click Backwall on the current page to see its notes.';return;}
  if(!context.identity){status.textContent='Backwall works on ordinary web pages.';return;}
  doAction('list');
  refreshShared();
}
async function doAction(op,id,text) {
  if(!context?.token || !account || busy) return;
  const stamp=generation, token=context.token;
  busy=true;controls(true);
  deleteStatus(op==='delete'?'Deleting from Google Drive…':'');
  if(op!=='delete')status.textContent=op==='list'?'Opening notes…':'Saving…';
  try{
    const r=await chrome.runtime.sendMessage({type:'backwall:notes',windowId:session,token,op,id,text,revision:driveRevision,accountEpoch:account.epochId});
    if(stamp!==generation)return;
    if(!r?.ok)throw new Error(r?.error || 'Could not read the local note store.');
    driveRevision=r.revision;paint(r.notes);
    editor.hidden=saved.hidden=false;
    if(op!=='list')resetEditor();
    if(op==='delete'){deleteStatus('Note deleted from Google Drive.');noteStatus.scrollIntoView({block:'nearest'});}
    else status.textContent=op==='list'?'Notes are private to this Google account.':'Note saved.';
  }catch(err){
    if(stamp===generation){
      if(op==='delete'){deleteStatus('Could not confirm deletion: '+err.message,true);noteStatus.scrollIntoView({block:'nearest'});}
      else status.textContent=err.message;
    }
  }finally{
    if(stamp===generation){busy=false;controls(false);}
  }
}
function openShare(n){
  sharing=n.id;
  $('share-preview').textContent=n.text;
  $('share-email').value='';
  $('share-status').textContent='';
  $('share-close').textContent='Cancel';
  $('share-submit').hidden=false;
  $('share-email').disabled=false;
  $('share-submit').disabled=false;
  $('share-close').disabled=false;
  shareDialog.showModal();
  $('share-email').focus();
}
$('share-close').addEventListener('click',()=>shareDialog.close());
shareDialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
$('share-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!sharing||!context?.token||!account||busy)return;
  const stamp=generation,email=$('share-email').value;
  busy=true;controls(true);
  const input=$('share-email'),submit=$('share-submit'),close=$('share-close');
  input.disabled=submit.disabled=close.disabled=true;
  $('share-status').textContent='Creating a read-only copy…';
  let success=false;
  try{
    const r=await chrome.runtime.sendMessage({type:'backwall:notes',windowId:session,
      token:context.token,op:'share',id:sharing,email,revision:driveRevision,accountEpoch:account.epochId});
    if(stamp!==generation)return;
    if(!r?.ok)throw new Error(r?.error||'Drive did not confirm sharing.');
    $('share-status').textContent=r.notificationAccepted
      ? 'Shared. Backwall’s mail provider accepted the notice.'
      : 'Shared, but email delivery was not confirmed. You can tell the recipient to open Backwall on this page.';
    close.textContent='Done';submit.hidden=true;
    refreshShared();
    success=true;
  }catch(error){
    if(stamp===generation)$('share-status').textContent=error.message;
  }finally{
    if(stamp===generation){
      busy=false;controls(false);input.disabled=success;submit.disabled=success;close.disabled=false;
      if(success)close.focus();
    }
  }
});
function sharedMessage(op,extra={}){
  return chrome.runtime.sendMessage({type:'backwall:notes',windowId:session,token:context?.token,
    accountEpoch:account?.epochId,op,...extra});
}
async function refreshShared(){
  if(!context?.token||!account)return;
  const stamp=generation;
  try{
    const r=await sharedMessage('shared-list');
    if(stamp!==generation||!r?.ok||!r.configured)return;
    $('shared-section').hidden=false;
    $('shared-connect').hidden=r.connected;
    sharedReady=r.connected;
    for(const btn of list.querySelectorAll('.shared-control'))btn.hidden=!sharedReady;
    const incoming=$('shared-items'),outgoing=$('sent-items');
    incoming.replaceChildren();outgoing.replaceChildren();
    const status=$('shared-status');
    status.textContent=!r.connected?'Connect with your Google account to exchange notes.':
      r.incoming?.length?'':'No shared notes on this page.';
    $('sent-heading').hidden=!r.outgoing?.length;
    for(const [rows,box,own] of [[r.incoming,incoming,false],[r.outgoing,outgoing,true]]){
      for(const n of rows??[]){
        const item=document.createElement('li'),text=document.createElement('p'),person=document.createElement('p');
        text.textContent=n.text;person.textContent=(own?'To: '+n.recipient:'From: '+n.sender);
        person.className='fine';item.append(text,person);
        if(own){
          const revoke=document.createElement('button');revoke.type='button';revoke.className='note-link';revoke.textContent='Revoke access';
          revoke.addEventListener('click',async()=>{
            revoke.disabled=true;
            try{const result=await sharedMessage('shared-revoke',{id:n.id});if(stamp!==generation)return;
              if(!result?.ok)throw Error(result?.error??'Could not revoke access.');
              await refreshShared();
            }catch(error){if(stamp===generation)status.textContent=error.message;}
            finally{revoke.disabled=false;}
          });
          item.append(revoke);
        }
        box.append(item);
      }
    }
  }catch{}
}
$('shared-connect').addEventListener('click',async()=>{
  const stamp=generation,button=$('shared-connect');button.disabled=true;
  try{const r=await sharedMessage('shared-connect');if(!r?.ok)throw Error(r?.error??'Could not connect sharing.');await refreshShared();}
  catch(error){if(stamp===generation)$('shared-status').textContent=error.message;}
  finally{button.disabled=false;}
});
editor.addEventListener('submit',event=>{
  event.preventDefault();
  doAction(editing?'update':'create',editing,note.value);
});
$('cancel').addEventListener('click',resetEditor);

function showAccount(value){
  account=value;
  $('account').textContent=value?'Connected · '+value.email:'Google not connected';
  $('connect').hidden=Boolean(value);
  $('disconnect').hidden=!value;
  refresh(context);
}
$('connect').addEventListener('click',async()=>{
  const button=$('connect');
  button.disabled=true;status.textContent='Connecting to Google…';
  try{
    const r=await chrome.runtime.sendMessage({type:'backwall:notes',op:'connect'});
    if(!r?.ok)throw new Error(r?.error||'Could not connect to Google.');
  }catch(err){if(!account)status.textContent=err.message;}
  finally{button.disabled=false;}
});
$('disconnect').addEventListener('click',async()=>{
  showAccount(undefined);
  try{
    const r=await chrome.runtime.sendMessage({type:'backwall:notes',op:'disconnect'});
    if(!r?.ok)throw new Error(r?.error||'Could not fully disconnect.');
  }catch(err){status.textContent=err.message;}
});
async function boot(){
  session=(await chrome.windows.getCurrent()).id;
  const key='backwall:tab:'+session, accountKey='backwall:google';
  let pageVersion=0, accountVersion=0;
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='session')return;
    if(key in changes){pageVersion++;refresh(changes[key].newValue);}
    if(accountKey in changes){accountVersion++;showAccount(changes[accountKey].newValue);}
  });
  const snapshot=await chrome.storage.session.get([key,accountKey]);
  if(!pageVersion)context=snapshot[key];
  if(!accountVersion)showAccount(snapshot[accountKey]);
  else if(!pageVersion)refresh(context);
}
boot().catch(()=>{status.textContent='Click the Backwall toolbar icon to reopen this panel.';});
