import test from 'node:test';
import assert from 'node:assert/strict';
import {pageIdentity,pageStorageKey,readNotes,mutate} from '../extension/notes.mjs';

test('uses only each web page origin and pathname',()=>{
  assert.equal(pageIdentity('https://example.test/x?secret=anything#section'),'https://example.test/x');
  assert.notEqual(pageIdentity('https://example.test/x'),pageIdentity('https://example.test/y'));
  for(const value of ['chrome://settings','file:///note','https://user:secret@example.test/','about:blank']){
    assert.equal(pageIdentity(value),null);
  }
});
test('uses stable separate storage keys without storing URL strings as keys',async()=>{
  const first=await pageStorageKey('https://example.test/x');
  assert.equal(first,await pageStorageKey('https://example.test/x'));
  assert.notEqual(first,await pageStorageKey('https://example.test/y'));
  assert.match(first,/^backwall:local:v1:[0-9a-f]{64}$/);
});
test('create, read after serialization, update and delete',()=>{
  const stamp=1730000000000;
  const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const first=mutate(undefined,{op:'create',text:'<em>note</em>'},stamp,()=>id);
  const second=mutate(JSON.parse(JSON.stringify(first)),{op:'update',id,text:'Long note\nline two'},stamp+3);
  assert.equal(readNotes(first)[0].text,'<em>note</em>');
  assert.deepEqual(readNotes(second)[0],{id,text:'Long note\nline two',createdAt:stamp,updatedAt:stamp+3});
  assert.deepEqual(readNotes(mutate(second,{op:'delete',id})),[]);
});
test('bad schema, empty text and unknown note cannot overwrite a record',()=>{
  assert.throws(()=>readNotes({schema:5,notes:[]}),/could not be read/);
  assert.throws(()=>mutate(undefined,{op:'create',text:'   '}),/before saving/);
  assert.throws(()=>mutate(undefined,{op:'create',text:'1'.repeat(3001)}),/too long/);
  assert.throws(()=>mutate(undefined,{op:'delete',id:'missing'}),/no longer/);
});
