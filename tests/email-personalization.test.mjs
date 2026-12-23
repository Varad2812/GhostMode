import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {voiceProfile,labConversation} from '../shared/voice.mjs';
import {generate,generationContext} from '../server/model.mjs';
import {autonomousVoice,prepareAutonomousReply,conversationPlan} from '../server/autonomous.mjs';
import {taskProgressQuestion} from '../shared/speech-acts.mjs';
import {historicalContext} from '../shared/context-learning.mjs';

function fixture(){
 const s=createDemoState();s.contacts.push({id:'wp-friend',name:'Writing source',relationship:'Friend'},{id:'email-source',name:'Email source',relationship:'Friend'});
 for(const [id,platform,count,text]of [['wp-friend','WhatsApp',12,'ha bhai, abhi konsa'],['email-source','Gmail',30,'Hello, thank you for your correspondence and the detailed information.']])s.conversations.push({id:`source-${id}`,source:'import',platform,contactId:id,status:'handled',messages:Array.from({length:count},(_,i)=>({id:`${id}-${i}`,direction:'outbound',authorship:'owner',text,at:new Date(Date.UTC(2026,10,1,10,i)).toISOString()}))});
 return s;
}
test('a reconnection email gets a contextual greeting instead of the old review promise',async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Unknown',platform:'Gmail',message:'Hello varad, long time no see\r\n\r\n'});
 const draft=await generate(s,c),automatic=await prepareAutonomousReply(s,c,{kind:'conversation'});
 assert.equal(draft.text,'Hey! How have you been?');assert.equal(draft.provider,'situational-voice');assert(automatic.text.startsWith(draft.text+'\n'));assert(!/get back|reviewing|I will/.test(automatic.text));
});
test('a bhau greeting learns peer tone and uses WhatsApp style even on the greeting-only path',async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Unknown',platform:'Gmail',message:'Hello varad bhau'}),voice=autonomousVoice(s,c,{kind:'greeting'});
 assert.equal(voice.profile.relationship,'Friend');assert.equal(voice.profile.primarySource,'WhatsApp exports');
 const reply=await prepareAutonomousReply(s,c,{kind:'greeting'});assert.match(reply.text,/^Bol\n/);assert(!/how.s (?:it|your day)|reviewing|reaching out/i.test(reply.text));
});
test('casual email updates use the same contextual WhatsApp voice as a peer chat',async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Unknown',platform:'Gmail',message:'bhai assignment pending hai'}),reply=await prepareAutonomousReply(s,c,{kind:'conversation'});assert.match(reply.text,/^(?:Kitna|Kitne|Kitni|kitna|kitne|kitni|Kab|kab)/);assert(!/Thank you for your message|What.s still left/i.test(reply.text));
});
for(const message of ['Hey!!!\r\nHave you completed the assignments??','Have you finished the project?','Are your assignments done?','did you complete the report','assignment done?'])test(`completion questions are not treated as good news: ${message}`,async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Unknown',platform:'Gmail',message}),r=await generate(s,c),auto=await prepareAutonomousReply(s,c,{kind:'conversation'});assert(taskProgressQuestion(message));assert.match(r.text,/^Which (?:assignment|project|report)\?/);assert(!/great|nice|yes|completed|finished/i.test(r.text));assert(auto.text.startsWith(r.text+'\n'));assert.equal(r.provider,'situational-voice');
});
test('genuine completion announcements retain a positive reaction',()=>{for(const text of ['I completed the assignment','I finished the project','We won the event']){assert.equal(taskProgressQuestion(text),null);assert.equal(conversationPlan(text,{relationship:'Unknown',register:'Conversational English'},'Gmail'),'That’s great!');}});
test('WhatsApp owner writing is primary across channels, including an unlinked Gmail sender',()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Unknown',platform:'Gmail',message:'Have you completed the assignments?'});const p=autonomousVoice(s,c,{kind:'conversation'}).profile;
 assert.equal(p.primarySource,'WhatsApp exports');assert.equal(p.whatsappSamples,12);assert.equal(p.samples,12);assert.equal(p.scope,'general');assert.equal(p.relationship,'Unknown');assert.equal(p.register,'Conversational English');assert(!historicalContext(s,c).length);
 const context=generationContext(s,c);assert.equal(context.observedVoice.whatsappSamples,12);assert.equal(context.observedVoice.primarySource,'WhatsApp exports');assert(!JSON.stringify(context).includes('your correspondence and the detailed information'));
});
test('relationship writing uses WhatsApp ahead of a larger email sample without copying another contact’s facts',()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Friend',platform:'Gmail',message:'Hey'}),p=voiceProfile(s,c.contactId);assert.equal(p.samples,12);assert.equal(p.whatsappSamples,12);assert.equal(p.scope,'relationship');assert.equal(generationContext(s,c).examplesOfHowOwnerWrites.length,0);
});
test('a question about a numbered task still needs a current owner fact',async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Friend',platform:'Gmail',message:'Have you completed assignment 3?'});const r=await generate(s,c);assert.equal(r.text,'');assert.equal(r.needsInputKind,'current-fact');
});
