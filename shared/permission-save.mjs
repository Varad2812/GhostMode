// Save also commits a sender still in the email field; a separate Add click is optional.
export function policyWithPendingEmail(policy, email = '', voiceContactId = '') {
  const address = email.trim().toLowerCase();
  if (!address || policy.gmail.recipients.some(row => row.email.toLowerCase() === address)) return policy;
  return {...policy, gmail:{...policy.gmail, recipients:[...policy.gmail.recipients, {email:address, voiceContactId:voiceContactId || null}]}};
}

export async function saveReplyPermissions(policy, {fetcher = fetch, waiter = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher('/api/automation', {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(policy)});
    const data = await response.json();
    if (response.ok) return data;
    if (response.status !== 409 || attempt >= 7) throw Error(data.error || 'Could not save reply permissions.');
    await waiter(Math.min(500 * 2 ** attempt, 8000));
  }
}
