import {readNotes,mutate} from './notes.mjs';

const DRIVE='https://www.googleapis.com';
const FILES='/drive/v3/files';
const UPLOAD='/upload/drive/v3/files';
const FOLDER='application/vnd.google-apps.folder';
const TEXT_TYPE='text/plain';
const JSON_TYPE='application/json';
const FIELDS='id,version,ownedByMe,shared,trashed,mimeType,parents,size';
const MAX_BYTES=1024*1024;

export class GoogleError extends Error {
  constructor(message,status){super(message);this.status=status;}
}

async function googleRequest(url,token,options={},request=fetch){
  let res;
  try{
    res=await request(url,{
      ...options,headers:{...options.headers,Authorization:'Bearer '+token},
      cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000),
    });
  }catch{throw new GoogleError('Could not reach Google. Check your connection and try again.',0);}
  if(!res.ok){
    if(res.status===401)throw new GoogleError('Google access expired. Connect again.',401);
    if(res.status===403)throw new GoogleError('Google denied access. Check Drive consent and that the Drive API is enabled.',403);
    if(res.status===404)throw new GoogleError('The Drive file is unavailable. Reload the notes and try again.',404);
    throw new GoogleError('Google Drive could not complete this request. Try again.',res.status);
  }
  return res;
}

export async function googleIdentity(token,request=fetch) {
  const res=await googleRequest('https://openidconnect.googleapis.com/v1/userinfo',token,{},request);
  const user=await res.json();
  if(typeof user.sub!=='string' || typeof user.email!=='string' || user.email_verified!==true) {
    throw new GoogleError('Google did not return a verified account. Connect again.',401);
  }
  return {sub:user.sub,email:user.email};
}

function safeId(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error('Invalid Drive file identifier.');
  return value;
}
function privateFile(file,mime,parent){
  if(file?.ownedByMe!==true||file.shared!==false||file.trashed!==false||file.mimeType!==mime||
     (parent && (!Array.isArray(file.parents)||!file.parents.includes(parent)))) {
    throw new Error('Backwall only reads and saves notes in your own unshared Drive files.');
  }
  safeId(file.id);
  if(typeof file.version!=='string'||!/^\d+$/.test(file.version))throw new Error('Drive did not report a file version.');
  return file;
}
function marker(kind){return "appProperties has { key='backwall_v1' and value='"+kind+"' }";}
function json(body){return {headers:{'Content-Type':JSON_TYPE},body:JSON.stringify(body)};}

export function createDriveStore(token,request=fetch){
  const call=(path,options)=>googleRequest(DRIVE+path,token,options,request);
  async function single(q){
    const params=new URLSearchParams({q:'trashed = false and '+q,spaces:'drive',corpora:'user',fields:'nextPageToken,files('+FIELDS+')',pageSize:'100'});
    const visible=[];
    for(let n=0;n<20;n++){
      const result=await (await call(FILES+'?'+params)).json();
      if(!Array.isArray(result.files))throw new Error('Drive did not return a file list.');
      visible.push(...result.files);
      if(visible.length>1)throw new Error('Drive has more than one Backwall match. Resolve the duplicate before saving.');
      if(!result.nextPageToken)return visible[0];
      params.set('pageToken',result.nextPageToken);
    }
    throw new Error('Could not finish searching Drive. Try again.');
  }
  async function folder(create){
    const existing=await single("mimeType = '"+FOLDER+"' and "+marker('folder'));
    if(existing)return privateFile(existing,FOLDER);
    if(!create)return null;
    const created=await (await call(FILES+'?fields='+encodeURIComponent(FIELDS),
      {method:'POST',...json({name:'Backwall',mimeType:FOLDER,appProperties:{backwall_v1:'folder'}})})).json();
    return privateFile(created,FOLDER);
  }
  async function findPage(parent,pageKey){
    if(!/^[\da-f]{64}$/.test(pageKey))throw new Error('Invalid page key.');
    const found=await single("'"+safeId(parent)+"' in parents and "+marker(pageKey));
    return found ? privateFile(found,JSON_TYPE,parent) : null;
  }
  async function meta(id,mime,parent){
    return privateFile(await (await call(FILES+'/'+safeId(id)+'?fields='+encodeURIComponent(FIELDS))).json(),mime,parent);
  }
  async function readBody(file,parent,pageKey){
    if(!/^\d+$/.test(file.size ?? '')||Number(file.size)>MAX_BYTES)throw new Error('The notes file is missing a size or is too large.');
    const raw=await (await call(FILES+'/'+safeId(file.id)+'?alt=media')).text();
    if(new TextEncoder().encode(raw).length>MAX_BYTES)throw new Error('The notes file is too large.');
    const after=await meta(file.id,JSON_TYPE,parent);
    if(after.version!==file.version)throw new Error('These notes changed in Drive. Reopen the panel to reload them.');
    let record;
    try{record=JSON.parse(raw);}catch{throw new Error('The notes file is not valid JSON.');}
    if(record?.pageKey!==pageKey)throw new Error('The Drive notes file has an unexpected page key.');
    return record;
  }
  async function createPage(parent,pageKey,record){
    const boundary='backwall_'+crypto.randomUUID();
    const metadata={name:'notes-'+pageKey.slice(0,12)+'.json',mimeType:JSON_TYPE,
      parents:[safeId(parent)],appProperties:{backwall_v1:pageKey}};
    const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+
      JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+
      JSON.stringify(record)+'\r\n--'+boundary+'--\r\n';
    const res=await call(UPLOAD+'?uploadType=multipart&fields='+encodeURIComponent(FIELDS),
      {method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
    return privateFile(await res.json(),JSON_TYPE,parent);
  }
  async function createShareFile(page,text){
    const boundary='backwall_'+crypto.randomUUID();
    const metadata={name:'Backwall shared note.txt',mimeType:TEXT_TYPE,
      appProperties:{backwall_shared:'snapshot-v1'}};
    const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+
      JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n'+
      'Backwall shared note\n\nPage: '+page+'\n\n'+text+'\r\n--'+boundary+'--\r\n';
    const result=await call(UPLOAD+'?uploadType=multipart&fields='+encodeURIComponent(FIELDS),
      {method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
    return privateFile(await result.json(),TEXT_TYPE);
  }
  function revision(file){return file ? file.id+':'+file.version : 'empty';}
  return {
    async share(pageKey,page,id,email,notify,expected,guard=async()=>{}){
      const recipient=typeof email==='string'?email.trim():'';
      if(recipient.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))
        throw new Error('Enter one Google account email address.');
      const {notes,revision:current}=await this.list(pageKey);
      if(expected!==current)throw new Error('This note changed. Reopen Backwall before sharing.');
      const selected=notes.find(note=>note.id===id);
      if(!selected)throw new Error('That note is no longer on this page.');
      await guard();
      const copy=await createShareFile(page,selected.text);
      const shareUrl='https://drive.google.com/file/d/'+safeId(copy.id)+'/view';
      try{
        await guard();
        const result=await (await call(FILES+'/'+safeId(copy.id)+'/permissions?sendNotificationEmail='+String(notify===true)+'&fields=id,type,role',
          {method:'POST',...json({type:'user',role:'reader',emailAddress:recipient})})).json();
        if(result.type!=='user'||result.role!=='reader')throw new Error('Unexpected Drive permission response.');
      }catch{
        throw new Error('Drive did not confirm sharing. Check the new Backwall shared note in Drive before retrying.');
      }
      return {shareUrl,notificationRequested:notify===true};
    },
    async list(pageKey){
      const f=await folder(false), file=f?await findPage(f.id,pageKey):null;
      const record=file?await readBody(file,f.id,pageKey):undefined;
      return {notes:readNotes(record),revision:revision(file)};
    },
    async save(pageKey,action,expected,guard=async()=>{}){
      let f=await folder(false);
      const file=f?await findPage(f.id,pageKey):null;
      if(expected!==revision(file))throw new Error('These notes changed in Drive. Reopen the panel to reload before saving.');
      const previous=file?await readBody(file,f.id,pageKey):undefined;
      const record={...mutate(previous,action),pageKey};
      if(!f){await guard();f=await folder(true);}
      await meta(f.id,FOLDER);
      let saved;
      if(file){
        const current=await meta(file.id,JSON_TYPE,f.id);
        if(current.version!==file.version)throw new Error('These notes changed in Drive. Reopen the panel before saving.');
        await guard();
        const res=await call(UPLOAD+'/'+safeId(file.id)+'?uploadType=media&fields='+encodeURIComponent(FIELDS),
          {method:'PATCH',...json(record)});
        if(action.op==='delete'){
          // Read the final persisted record, not just the array we intended to write.
          const actual=await meta(file.id,JSON_TYPE,f.id);
          const verified=readNotes(await readBody(actual,f.id,pageKey));
          if(verified.some(n=>n.id===action.id))throw new Error('Drive still shows this note. Reopen the panel before retrying.');
          return {notes:verified,revision:revision(actual)};
        }
        saved=privateFile(await res.json(),JSON_TYPE,f.id);
      }else{
        if(await findPage(f.id,pageKey))throw new Error('These notes changed in Drive. Reopen the panel before saving.');
        await guard();
        saved=await createPage(f.id,pageKey,record);
      }
      return {notes:record.notes,revision:revision(saved)};
    },
  };
}
