import {test} from 'node:test';
import assert from 'node:assert/strict';
import {policyWithPendingEmail,saveReplyPermissions} from '../shared/permission-save.mjs';
import {needsFreshLiveDraft,initialReplyDraft} from '../shared/live-draft.mjs';
test('Save includes a typed sender without an Add click and preserves existing permissions',async()=>{
  const old={gmail:{enabled:true,recipients:[{email:'original@example.com',voiceContactId:'friend',addedAt:'2026-12-01'}]},telegram:{enabled:true,mode:'all',people:[]}};
  const next=policyWithPendingEmail(old,' New@Example.com ');
  let body;await saveReplyPermissions(next,{fetcher:async(url,options)=>{body=JSON.parse(options.body);return new Response(JSON.stringify({policy:body}));}});
  assert.equal(old.gmail.recipients.length,1);assert.equal(body.gmail.recipients.length,2);assert.deepEqual(body.gmail.recipients[0],old.gmail.recipients[0]);assert.deepEqual(body.gmail.recipients[1],{email:'new@example.com',voiceContactId:null});
  assert.equal(policyWithPendingEmail(old,'ORIGINAL@example.com','other'),old);
});
test('permissions save retries busy inbox sync but never retries an invalid email',async()=>{
  let calls=0,waits=[];const policy={gmail:{recipients:[]}};
  const result=await saveReplyPermissions(policy,{waiter:async ms=>{waits.push(ms)},fetcher:async()=>++calls<3?new Response(JSON.stringify({error:'Sync busy'}),{status:409}):new Response(JSON.stringify({policy}))});
  assert.deepEqual(result.policy,policy);assert.equal(calls,3);assert.deepEqual(waits,[500,1000]);
  calls=0;await assert.rejects(()=>saveReplyPermissions(policy,{fetcher:async()=>{calls++;return new Response(JSON.stringify({error:'Invalid email'}),{status:400})}}),/Invalid email/);assert.equal(calls,1);
});
test('fresh live drafts replace the old generic promise while keeping manual drafts and delivered history intact',()=>{
  const c={source:'live',status:'pending'};assert(needsFreshLiveDraft(c));assert.equal(initialReplyDraft(c,'generic offline template'),'');
  const old={...c,status:'handled',draft:'Hello Sujal,\n\nThank you for your message. I will get back to you after reviewing it.\n\nThanks,\nVarad'};assert(needsFreshLiveDraft(old));
  for(const preserved of [{...c,draft:'Hey! How have you been?'},{...old,deliveredAt:new Date().toISOString()},{...old,status:'rejected'}]){assert(!needsFreshLiveDraft(preserved));assert.equal(initialReplyDraft(preserved,'fallback'),preserved.draft);}
});
