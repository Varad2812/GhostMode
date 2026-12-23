import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {persistWorkspace} from '../shared/workspace-save.mjs';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
test('an emoji-only edit sends a small preference patch without uploading chat text',async()=>{
 const before=createDemoState(),next=structuredClone(before);next.styles.Friend.emoji=80;let request;
 const result=await persistWorkspace(next,before,{fetcher:async(path,options)=>{request={path,method:options.method,payload:JSON.parse(options.body)};return response({styles:next.styles,styleRevision:1});}});
 assert.equal(request.path,'/api/styles');assert.equal(request.method,'PATCH');assert.deepEqual(request.payload,{baseRevision:0,changes:{Friend:{emoji:80}}});assert.equal(result.styleRevision,1);assert.equal(result.styles.Friend.emoji,80);assert(JSON.stringify(request.payload).length<200);
});
test('a style revision conflict retries the same requested field without overwriting other preferences',async()=>{
 const before=createDemoState(),next=structuredClone(before);next.styles.Friend.emoji=80;const current=structuredClone(before.styles);current.Friend.warmth=77;const calls=[];
 const result=await persistWorkspace(next,before,{fetcher:async(path,options)=>{const payload=JSON.parse(options.body);calls.push(payload);return calls.length===1?response({code:'style_conflict',styleRevision:4},409):response({styles:{...current,Friend:{...current.Friend,emoji:80}},styleRevision:5});}});
 assert.equal(calls[1].baseRevision,4);assert.deepEqual(calls[1].changes,{Friend:{emoji:80}});assert.equal(result.styles.Friend.warmth,77);assert.equal(result.styles.Friend.emoji,80);
});
test('a busy full workspace save is retried rather than abandoned after one 409',async()=>{
 const before=createDemoState(),next=structuredClone(before);next.settings.ownerName='New owner';let attempts=0,waits=0;
 const result=await persistWorkspace(next,before,{waiter:async()=>{waits++;},fetcher:async()=>++attempts<3?response({error:'Platform busy'},409):response({styles:next.styles,styleRevision:0})});assert.equal(attempts,3);assert.equal(waits,2);assert.equal(result.settings.ownerName,'New owner');
});
test('a combined edit reapplies only its intended style delta after a newer server revision',async()=>{
 const before=createDemoState(),next=structuredClone(before);next.settings.ownerName='Changed';next.styles.Friend.emoji=83;
 const current=structuredClone(before.styles);current.Friend.greeting='Hey there';const calls=[];
 const result=await persistWorkspace(next,before,{fetcher:async(path,options)=>{calls.push({path,payload:JSON.parse(options.body)});return calls.length===1?response({styles:current,styleRevision:7}):response({styles:{...current,Friend:{...current.Friend,emoji:83}},styleRevision:8});}});
 assert.equal(calls[0].path,'/api/state');assert.equal(calls[1].path,'/api/styles');assert.deepEqual(calls[1].payload.changes,{Friend:{emoji:83}});assert.equal(result.styles.Friend.greeting,'Hey there');assert.equal(result.styles.Friend.emoji,83);
});
test('validation errors are reported and are not retried as transient sync conflicts',async()=>{
 const before=createDemoState(),next=structuredClone(before);next.styles.Friend.emoji=101;let calls=0;
 await assert.rejects(()=>persistWorkspace(next,before,{fetcher:async()=>{calls++;return response({error:'Invalid style preference.'},400);}}),/Invalid style preference/);assert.equal(calls,1);
});
test('a cancelled pending save stops retrying',async()=>{
 const before=createDemoState(),next=structuredClone(before),controller=new AbortController();next.settings.ownerName='Changed';let calls=0;
 await assert.rejects(()=>persistWorkspace(next,before,{signal:controller.signal,waiter:async()=>controller.abort(),fetcher:async()=>{calls++;return response({error:'Busy'},409);}}),{name:'AbortError'});assert.equal(calls,1);
});
