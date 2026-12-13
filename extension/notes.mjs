export const MAX_NOTE_CHARS = 3000;
const MAX_NOTES = 50;

export function pageIdentity(input) {
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

export async function pageStorageKey(identity) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return 'backwall:local:v1:' + Array.from(new Uint8Array(hash), x=>x.toString(16).padStart(2,'0')).join('');
}
function validId(id) { return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id); }
function noteText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Write something before saving.');
  if (text.length > MAX_NOTE_CHARS) throw new Error('That note is too long.');
  return text;
}

export function readNotes(record) {
  if (record === undefined) return [];
  if (record?.schema !== 1 || !Array.isArray(record.notes) || record.notes.length > MAX_NOTES) {
    throw new Error('The saved notes could not be read.');
  }
  const seen = new Set();
  for (const n of record.notes) {
    if (!n || !validId(n.id) || seen.has(n.id) || typeof n.text !== 'string' ||
        n.text.length > MAX_NOTE_CHARS || !Number.isFinite(n.createdAt) || !Number.isFinite(n.updatedAt)) {
      throw new Error('The saved notes could not be read.');
    }
    seen.add(n.id);
  }
  return record.notes;
}

export function mutate(record, {op,id,text}, now=Date.now(), newId=()=>crypto.randomUUID()) {
  const notes = readNotes(record).map(n=>({...n}));
  if (op==='create') {
    if (notes.length>=MAX_NOTES) throw new Error('This page already has 50 notes.');
    notes.unshift({id:newId(),text:noteText(text),createdAt:now,updatedAt:now});
  } else {
    const i=notes.findIndex(n=>n.id===id);
    if (i<0) throw new Error('That note is no longer on this page.');
    if (op==='update') notes[i]={...notes[i],text:noteText(text),updatedAt:now};
    else if (op==='delete') notes.splice(i,1);
    else throw new Error('Unknown note action.');
  }
  return {schema:1,notes};
}
