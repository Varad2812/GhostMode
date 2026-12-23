import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveLocalReply,normalizeLiveDrafts,deliveryLabel} from '../shared/draft-lifecycle.mjs';
test('saving a live draft does not create a sent message or claim delivery',()=>{
 const c={source:'live',status:'pending',messages:[{direction:'inbound',text:'Hello varad bhau'}]};saveLocalReply(c,'Bol');
 assert.equal(c.status,'draft');assert.equal(c.draft,'Bol');assert.equal(c.messages.length,1);assert.equal(deliveryLabel(c),'Draft saved · not sent');assert(!c.deliveredAt);
});
test('legacy local approvals move out of sent history while actual deliveries remain untouched',()=>{
 const live={source:'live',status:'handled',draft:'Hi!',messages:[{direction:'inbound',text:'Hello'},{direction:'outbound',text:'Hi!'}]};
 const delivered={...structuredClone(live),deliveredAt:'2026-12-05T08:00:00Z'},imported={...structuredClone(live),source:'import'},superseded={...structuredClone(live),draft:undefined,supersededBy:'newer'};
 normalizeLiveDrafts({conversations:[live,delivered,imported,superseded]});assert.equal(live.status,'draft');assert.equal(live.messages.length,1);assert.equal(deliveryLabel(delivered),'Delivered');assert.equal(delivered.messages.length,2);assert.equal(imported.messages.length,2);assert.equal(deliveryLabel(superseded),'Superseded');
});
