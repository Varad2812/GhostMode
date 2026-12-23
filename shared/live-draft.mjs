export function needsFreshLiveDraft(conversation) {
  return conversation.source === 'live' && !conversation.deliveredAt && conversation.status !== 'rejected' &&
    (!conversation.draft?.trim() || /Thank you for your message\. I will get back to you after reviewing it\./i.test(conversation.draft));
}
export function initialReplyDraft(conversation, fallback) {
  return needsFreshLiveDraft(conversation) ? '' : conversation.draft || fallback;
}
export function draftProviderLabel(provider) {
  if(provider === 'ollama') return 'Local Qwen · your writing style and conversation context';
  if(['situational-voice','personal-pattern','learned-pattern','safe-fallback'].includes(provider)) return 'Conversation patterns · your imported writing style';
  return provider === 'saved' ? 'Saved draft · review before sending' : 'Offline template · review before sending';
}
