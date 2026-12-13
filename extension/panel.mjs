const $=id=>document.getElementById(id);
const status=$('status'), noteStatus=$('note-status'), editor=$('editor'), saved=$('saved'), note=$('note'), list=$('notes');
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
    actions.append(edit,remove);list.append(row);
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
  context=next;driveRevision=undefined;busy=false;controls(false);
  editor.hidden=saved.hidden=true;
  list.replaceChildren();resetEditor();deleteStatus();
  $('page').textContent=context?.identity ?? '';
  if(!account){status.textContent='Connect Google to open your private notes.';return;}
  if(!context){status.textContent='Click Backwall on the current page to see its notes.';return;}
  if(!context.identity){status.textContent='Backwall works on ordinary web pages.';return;}
  doAction('list');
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
