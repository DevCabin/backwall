import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveStore,googleIdentity} from '../extension/drive.mjs';
import {fakeGoogle} from './google-fixture.mjs';

const key='0'.repeat(64), other='a'.repeat(64);
test('persists in private Drive, isolates page and account, and detects a stale edit',async()=>{
  const cloud=fakeGoogle(), drive=createDriveStore('a',cloud.request);
  assert.equal((await googleIdentity('a',cloud.request)).sub,'sub-a');
  const empty=await drive.list(key);
  assert.equal(empty.revision,'empty');assert.equal(cloud.files.length,0);
  const added=await drive.save(key,{op:'create',text:'sticky note'},empty.revision);
  assert.equal(added.notes[0].text,'sticky note');
  assert.equal(cloud.files.length,2);
  assert.ok(cloud.files.every(f=>!('permissions' in f)&&f.shared===false));
  const reopened=createDriveStore('a',cloud.request),{revision,notes}=await reopened.list(key);
  assert.equal(notes[0].text,'sticky note');
  assert.deepEqual((await reopened.list(other)).notes,[]);
  assert.deepEqual((await createDriveStore('b',cloud.request).list(key)).notes,[]);
  const edited=await reopened.save(key,{op:'update',id:notes[0].id,text:'update'},revision);
  await assert.rejects(drive.save(key,{op:'delete',id:notes[0].id},revision),/changed/);
  assert.equal((await drive.list(key)).notes[0].text,'update');
  await drive.save(key,{op:'delete',id:notes[0].id},edited.revision);
  assert.deepEqual((await reopened.list(key)).notes,[]);
});
test('refuses shared files or folders and honors the write guard',async()=>{
  const cloud=fakeGoogle(),drive=createDriveStore('a',cloud.request);
  await assert.rejects(drive.save(key,{op:'create',text:'draft'},'empty',async()=>{throw new Error('disconnected');}),/disconnected/);
  assert.equal(cloud.files.length,0);
  await drive.save(key,{op:'create',text:'draft'},'empty');
  cloud.files[1].shared=true;
  await assert.rejects(drive.list(key),/unshared/);
  cloud.files[1].shared=false;
  cloud.files[0].shared=true;
  await assert.rejects(drive.list(key),/unshared/);
  await assert.rejects(drive.save(other,{op:'create',text:'new'},'empty'),/unshared/);
});
test('does not report a deletion until the updated note file can be read back',async()=>{
  const cloud=fakeGoogle();
  const normal=createDriveStore('a',cloud.request);
  const n=await normal.save(key,{op:'create',text:'keep me if the write did not land'},'empty');
  const testDrive=createDriveStore('a',(url,options)=>{
    if(options.method==='PATCH')return new Response('{}',{status:200});
    return cloud.request(url,options);
  });
  await assert.rejects(testDrive.save(key,{op:'delete',id:n.notes[0].id},n.revision),/still shows this note/);
  assert.equal((await normal.list(key)).notes.length,1);
  const confirmed=await normal.save(key,{op:'delete',id:n.notes[0].id},n.revision);
  assert.deepEqual(confirmed.notes,[]);
  assert.deepEqual(await normal.list(key),confirmed);
});
