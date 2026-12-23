import {test} from 'node:test';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';
import {openapi} from '../server/openapi.mjs';

test('the documented API is a valid OpenAPI document with resolvable schemas',async()=>{
 const validated=await SwaggerParser.validate(structuredClone(openapi));assert.equal(validated.openapi,'3.0.3');
 const ids=Object.values(openapi.paths).flatMap(path=>Object.values(path).map(op=>op.operationId));assert.equal(new Set(ids).size,ids.length);
 for(const path of ['/api/state','/api/styles','/api/status','/api/automation','/api/learning','/api/learning/rebuild','/api/setup/telegram','/api/setup/gmail','/api/generate','/api/lab','/api/sync/{platform}','/api/conversations/{id}/send','/auth/google','/auth/google/callback','/webhooks/meta'])assert(openapi.paths[path]);
});
test('live delivery and historical records have an explicit API contract',()=>{
 const send=openapi.paths['/api/conversations/{id}/send'].post;
 assert.match(send.description,/REAL message/);assert.deepEqual(send.requestBody.content['application/json'].schema.properties.reviewed.enum,[true]);assert(send.responses[409]);
 const conversation=openapi.components.schemas.Conversation;assert(conversation.properties.external.readOnly);assert(conversation.properties.deliveredAt.readOnly);assert(conversation.properties.status.enum.includes('draft'));
 assert.equal(openapi.components.schemas.StylePatch.properties.changes.additionalProperties,false);
});
