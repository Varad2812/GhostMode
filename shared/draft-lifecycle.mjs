// A local review is not a platform delivery. Only the connector may add sent turns.
export function saveLocalReply(conversation, text) {
  conversation.draft = text;
  if (conversation.source === 'live' && !conversation.deliveredAt && !conversation.supersededBy) {
    conversation.status = 'draft';
    conversation.messages = conversation.messages.filter(message => message.direction === 'inbound');
  }
  return conversation;
}
export function normalizeLiveDrafts(state) {
  for (const c of state.conversations) {
    if (c.source !== 'live' || c.deliveredAt || c.supersededBy) continue;
    const unsent = c.messages.filter(m => m.direction === 'outbound');
    if (unsent.length && !c.draft) c.draft = unsent.at(-1).text;
    c.messages = c.messages.filter(m => m.direction === 'inbound');
    if (c.status === 'handled' && c.draft) c.status = 'draft';
  }
  return state;
}
export function deliveryLabel(c) {
  if(c.source !== 'live') return c.status === 'handled' ? 'Handled' : '';
  if(c.deliveredAt) return 'Delivered';
  if(c.supersededBy) return 'Superseded';
  if(c.status === 'draft' || (c.status === 'handled' && c.draft)) return 'Draft saved · not sent';
  return '';
}
