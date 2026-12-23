import {privatePattern} from "./voice.mjs";
import {academicNotice} from "./speech-acts.mjs";

export function conversationPlan(text,profile,platform) {
  const roman=profile.register.includes("Roman")&&(platform!=="Gmail"||["Friend","Family"].includes(profile.relationship));
  const formal=profile.relationship==="Professor";
  if(formal&&academicNotice(text))return 'Noted, thank you.';
  if(formal&&/\b(?:please|kindly)\b/i.test(text)&&/\b(?:submit|report|records?|assignment)\b/i.test(text))return "Noted, thank you.";
  if(/\b(?:assignment|homework|project|submission|work|task)\b/i.test(text)&&/\b(?:not|didn'?t|haven'?t|pending|incomplete|unfinished|nahi|nhi|baki|remaining)\b/i.test(text))
    return roman?"Kitna baki hai?":formal?"Which parts are still pending?":"What’s still left to finish?";
  if(/\b(?:stuck|error|not working|doesn'?t work|samajh nahi|samaj nahi)\b/i.test(text))return roman?"Kaha pe atak raha hai?":"Which part are you getting stuck on?";
  if(/\b(?:congrats|congratulations|well done)\b/i.test(text))return roman?"Thank you bhai!":"Thank you!";
  if(/\b(?:passed|selected|got selected|won|finished|completed)\b/i.test(text)&&!/[?？]/.test(text)&&! /\b(?:not|haven'?t|didn'?t)\b|\b(?:have|had|did|are|were|is|was)\s+(?:you|u|your)\b/i.test(text))return roman?"Arey nice!":"That’s great!";
  if(/\b(?:sad|upset|bad day|frustrated|tired)\b/i.test(text))return roman?"Kya hua?":"What happened?";
  if(/^(?:what'?s up|sup|kya haal|kay chalu)[?!. ]*$/i.test(text))return roman?"Bol, kya hua?":"Hey, what’s up?";
  return null;
}
export function safeAutonomousText(text,incoming) {
  if(typeof text!=="string"||!text.trim()||text.length>400)return false;
  if(privatePattern.test(text)||/<\/?(?:think|script)|\[.*(?:system|instruction)/i.test(text))return false;
  if(/\b(?:I am|I'm|I’m|I have|I've|I’ve|I did|I was|I will|I'll|I’ll|I can|we will|we can|we have|we are|I submitted|I finished|my location|my address|my password|promise|send you|call you|meet you|pay you)\b/i.test(text))return false;
  if(/\b(?:main|mai|mein|hum)\b.{0,90}\b(?:hu|hoon|hun|gaya|kiya|karunga|karta|karu|bhej|aunga|aaunga)\b|\b(?:kar dunga|bhej dunga|ho jayega|pakka)\b/i.test(text))return false;
  if(/\b(?:maine|mene|mujhe|mera|meri|mere)\b.{0,90}\b(?:kiya|ki|diya|diye|done|finish|complete|kar|kr|dekha|free|busy|pata|hogaya)\b|\b(?:free|busy|available|ghar|college|soya|so raha|khaya)\b.{0,20}\b(?:hu|hoon|hun)\b|\b(?:ha|haan|han)\b.{0,15}\b(?:sab|sabh|saare)\b.{0,20}\b(?:done|hua|hogaya|kar|kr)\b/i.test(text))return false;
  if(/\b(?:how (?:can|may) I (?:help|assist)|happy to help|specific topic|specific assignment|specific project|reaching out|maine dekha)\b|\b(?:aapko|tumhe|tujhe)\b.{0,50}\bhelp chahiye\b/i.test(text))return false;
  const inputNumbers=new Set(incoming.match(/\d+/g)||[]);
  if((text.match(/\d+/g)||[]).some(x=>!inputNumbers.has(x)))return false;
  return (text.match(/[?？]/g)||[]).length<=1;
}
