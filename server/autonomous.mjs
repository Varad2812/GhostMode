import {voiceProfile} from "../shared/voice.mjs";
import {inferRelationship} from "../shared/relationship-learning.mjs";
import {dialogueState} from "../shared/dialogue-learning.mjs";
import {messageText} from "../shared/live-context.mjs";
import {replyMatchesRegister} from "../shared/speech-acts.mjs";
import {safeAutonomousText} from "../shared/reply-policy.mjs";
import {generate} from "./model.mjs";
export {conversationPlan,safeAutonomousText} from "../shared/reply-policy.mjs";

export function autonomousVoice(state,c,candidate) {
  const copy=structuredClone(state),contact=copy.contacts.find(x=>x.id===c.contactId);
  if(contact){
    if(candidate.voiceContactId){contact.voiceContactId=candidate.voiceContactId;const linked=copy.contacts.find(x=>x.id===candidate.voiceContactId);if(linked)contact.relationship=linked.relationship;}
    else if(contact.relationshipOrigin!=="manual"){
      const estimate=inferRelationship(state,c);contact.relationship=estimate.relationship;contact.relationshipEstimate=estimate;contact.relationshipOrigin="learned";
    }
  }
  const profile=voiceProfile(copy,c.contactId);
  if(profile.relationship==="Unknown"&&profile.scope!=='contact'){const neutral=profile.samples?profile:voiceProfile(copy,null,c.platform==="Gmail"?"Work":"Friend");return {state:copy,profile:{...neutral,relationship:"Unknown",register:c.platform!=='Gmail'&&dialogueState(state,c).romanSpeech?neutral.register:'Conversational English',label:"General conversational voice",scope:"general"}};}
  return {state:copy,profile};
}
// Live delivery uses exactly the same generator, context builder, prompt and
// model settings as Meet your twin. Only permissions and delivery differ.
export async function prepareAutonomousReply(state,c,candidate) {
  const voice=autonomousVoice(state,c,candidate);
  let result;
  try{result=await generate(voice.state,c);}
  catch(error){return {text:'',requiresReview:true,provider:'generation-error',relationship:voice.profile.relationship,needsInput:error instanceof Error?error.message:'Reply generation failed. Regenerate this draft before delivery.'};}
  if(result.needsInput||result.requiresReview||result.warning||!result.text?.trim())return {
    ...result,text:"",requiresReview:true,relationship:voice.profile.relationship,
    needsInput:result.needsInput||result.warning||"This reply needs your review before delivery.",
  };
  const incoming=messageText(c.messages.filter(m=>m.direction==='inbound').at(-1)?.text,c.platform);
  if(!safeAutonomousText(result.text,incoming)||!replyMatchesRegister(result.text,incoming,voice.profile.relationship))return {
    ...result,text:"",requiresReview:true,relationship:voice.profile.relationship,
    needsInput:"This draft needs review before automatic delivery.",needsInputKind:'delivery-review',
  };
  const disclosure=c.platform==='Gmail'?`\n\n—\nAutomatic reply from ${state.settings.ownerName}’s Ghost Mode`:'\n\n[Automatic reply · Ghost Mode]';
  return {...result,text:result.text+disclosure,relationship:voice.profile.relationship};
}
