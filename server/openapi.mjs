const ref = name => ({$ref:`#/components/schemas/${name}`});
const string = (description, extra = {}) => ({type:'string', description, ...extra});
const object = (properties, required = []) => ({type:'object', properties, ...(required.length ? {required} : {})});
const array = (items, extra = {}) => ({type:'array', items, ...extra});
const integer = {type:'integer', minimum:0};
const boolean = {type:'boolean'};
const timestamp = {type:'string', format:'date-time'};
const relationship = {type:'string', enum:['Friend','Family','Professor','Work','Unknown']};
const channel = {type:'string', enum:['WhatsApp','Telegram','Gmail']};
const score = {type:'number', minimum:0, maximum:100};
const nullableId = {type:'string', nullable:true};
const jsonResponse = (description, schema) => ({description, content:{'application/json':{schema}}});
const requestBody = (schema, example, required = true) => ({required, content:{'application/json':{schema, ...(example ? {example} : {})}}});
const errors = {
  400:jsonResponse('Invalid request, missing configuration, or connector/model error.',ref('Error')),
  401:jsonResponse('Private cloud mode requires an owner session.',ref('Error')),
  403:jsonResponse('Host, origin, permission or authentication check failed.',ref('Error')),
};
const operation = (operationId, tag, summary, schema, description, extra = {}) => ({
  operationId, tags:[tag], summary, ...(description ? {description} : {}),
  responses:{200:jsonResponse('Successful response.',schema), ...errors}, ...extra,
});
const mutation = (operationId, tag, summary, input, output, description, example) => ({
  ...operation(operationId,tag,summary,output,description),
  requestBody:requestBody(input,example),
  responses:{200:jsonResponse('Successful response.',output), ...errors,
    409:jsonResponse('A connector operation is running, the revision changed, or a delivery attempt already exists.',ref('Error')),
    415:jsonResponse('Use Content-Type: application/json.',ref('Error'))},
});
const empty = {type:'object', maxProperties:0};

export const openapi = {
  openapi:'3.0.3',
  info:{title:'Ghost Mode API', version:'1.0.0', description:'Local communication twin API. Explore workspace data, WhatsApp-based learning, reply previews, account setup and permitted live delivery. Preview endpoints do not send messages. A live send operation delivers a real message. Local mode uses loopback access; configured private cloud mode requires the existing owner login session.'},
  servers:[{url:'/', description:'Current Ghost Mode server (including the development proxy)'}],
  tags:[
    {name:'Workspace',description:'Workspace state and atomic writing preferences.'},
    {name:'Connections',description:'Connector configuration and inbox synchronisation.'},
    {name:'Learning',description:'Imported writing evidence and relationship/context analysis.'},
    {name:'Replies',description:'No-send previews and explicitly reviewed live delivery.'},
    {name:'Automation',description:'Exact sender permissions and worker status.'},
    {name:'Google OAuth',description:'Interactive Google account authorisation.'},
    {name:'Meta webhooks',description:'Optional signed WhatsApp/Instagram ingress; live Meta outbound delivery is not implemented.'},
  ],
  // No authentication is needed on loopback. Private cloud requests reuse the owner cookie.
  security:[{}, {OwnerSession:[]}],
  paths:{
    '/api/health':{get:operation('getHealth','Workspace','Check server health',object({ok:boolean,storage:string('Persistence engine.'),mode:string('Runtime mode.'),liveSending:boolean},['ok']),'Private cloud mode returns only {ok:true} before authentication.',{security:[]})},
    '/api/state':{
      get:operation('getWorkspace','Workspace','Read the workspace',ref('Workspace')),
      put:mutation('saveWorkspace','Workspace','Save workspace changes',ref('Workspace'),ref('WorkspaceSaved'),'Validates the full workspace. Connector routing, incoming live text and delivery receipts stay server-controlled; newly ingested live messages are preserved. Prefer PATCH /api/styles for writing preferences.'),
    },
    '/api/styles':{patch:mutation('patchStyles','Workspace','Update selected writing preferences',ref('StylePatch'),ref('WorkspaceSaved'),'Use the current styleRevision as baseRevision. A 409 with code style_conflict includes the current styleRevision. Only the supplied relationship fields change.',{baseRevision:0,changes:{Friend:{emoji:10}}})},
    '/api/status':{get:operation('getConnectionStatus','Connections','Read connector and model status',ref('ConnectionStatus'),'Returns configuration flags, authorised account identity and the saved reply policy. Does not return credentials or tokens.')},
    '/api/automation':{
      get:operation('getAutomation','Automation','Read saved permissions and worker status',ref('AutomationStatus')),
      put:mutation('saveAutomation','Automation','Save sender permissions and channel modes',ref('AutomationPolicy'),ref('AutomationStatus'),'Persists exact Gmail sender addresses and Telegram rules. Enabling a channel requires its configured connection. New senders and mode changes apply to subsequent incoming messages; historical messages are not replayed.'),
    },
    '/api/learning':{get:operation('getLearning','Learning','Inspect writing and context evidence',object({learning:{type:'object',nullable:true},analysis:{type:'object'},personalChats:integer,referenceChats:integer,trainingChats:integer,trainingWindows:integer,passages:integer,topicCards:integer,replyPatterns:integer,relationships:array(ref('RelationshipEstimate'))}),'Measures imported writing, tone cues and scoped context. Relationship scores are evidence estimates, not verified identities or calibrated accuracy.')},
    '/api/learning/rebuild':{post:{...mutation('rebuildLearning','Learning','Refresh imported context and relationship estimates',empty,object({learned:boolean,passages:integer,topics:integer,relationshipsUpdated:integer,analysis:object({chats:integer,analyzedMessages:integer,pairedReplies:integer})}),'Recomputes learning from stored history without changing sender permissions or sending messages.'),requestBody:requestBody(empty,undefined,false)}},
    '/api/setup/telegram':{post:mutation('configureTelegram','Connections','Configure the Telegram bot',object({token:string('BotFather bot token.',{writeOnly:true,minLength:1})},['token']),object({configured:boolean,verified:boolean,username:{type:'string'},name:{type:'string'}}),'Checks the bot token with Telegram and saves it in the private server environment. Local setup only; disabled in private cloud mode.')},
    '/api/setup/gmail':{post:mutation('configureGmail','Connections','Configure Google OAuth credentials',object({credentials:{description:'Downloaded Google OAuth client JSON, as a JSON object or JSON string.',writeOnly:true,oneOf:[{type:'object',additionalProperties:true},{type:'string'}]}},['credentials']),object({configured:boolean,authorized:boolean,email:{type:'string'},projectId:{type:'string'},authorizationUrl:{type:'string'}}),'Saves the OAuth client locally. Authorise the account by opening /auth/google in the browser afterward. This operation does not authorise Gmail by itself. Disabled in private cloud mode.')},
    '/api/generate':{post:mutation('generateReply','Replies','Generate an unsent draft for a stored conversation',object({conversation:object({id:{type:'string'}},['id']),variant:{type:'number',default:0}},['conversation']),ref('GenerationResult'),'Uses the server-stored conversation identified by id. Supplied message text or routing metadata cannot override the stored record. Returns needsInput when current owner facts or review are required.')},
    '/api/lab':{post:mutation('previewTwin','Replies','Try a fictional conversation without sending',ref('LabInput'),ref('GenerationResult'),'Runs in a cloned workspace. Test messages do not create contacts, train the owner voice or enter the live delivery queue.',{relationship:'Unknown',autoRelationship:true,platform:'Gmail',message:'Hello, long time no see'})},
    '/api/sync/{platform}':{post:{...mutation('syncInbox','Connections','Fetch new Telegram or Gmail messages',empty,object({count:integer},['count']),'Imports eligible incoming messages using the configured account. This call performs ingestion only; the separate enabled worker considers automatic replies.'),parameters:[{name:'platform',in:'path',required:true,schema:{type:'string',enum:['telegram','gmail']}}],requestBody:requestBody(empty,undefined,false)}},
    '/api/conversations/{id}/send':{post:{...mutation('sendReviewedReply','Replies','Send a reviewed reply through the live connector',object({text:{type:'string',minLength:1,maxLength:4000},reviewed:{type:'boolean',enum:[true]}},['text','reviewed']),object({sent:boolean,receipt:{oneOf:[{type:'string'},{type:'integer'}]}},['sent','receipt']),'Sends a REAL message to the exact server-ingested recipient. Requires reviewed:true, live sending enabled, saved recipient permission, a connected account and a verified live incoming message. An outbox claim prevents repeated attempts. A failed/ambiguous attempt requires checking the platform before retrying.'),parameters:[{name:'id',in:'path',required:true,description:'ID of an existing live incoming conversation.',schema:{type:'string'}}]}},
    '/auth/google':{get:{operationId:'startGoogleOAuth',tags:['Google OAuth'],summary:'Start browser-based Google authorisation',description:'Open this URL in a browser tab to complete Google login and consent. Swagger request execution cannot complete the interactive redirect flow. Uses state, PKCE and a temporary HttpOnly cookie.',responses:{302:{description:'Redirect to Google consent and set the OAuth state cookie.'},...errors}}},
    '/auth/google/callback':{get:{operationId:'completeGoogleOAuth',tags:['Google OAuth'],summary:'Complete the Google OAuth callback',description:'Google calls this route after consent. Requires the matching OAuth cookie and unexpired server-side state. Refresh token material is encrypted before storage.',parameters:[{name:'state',in:'query',required:true,schema:{type:'string'}},{name:'code',in:'query',required:true,schema:{type:'string'}}],responses:{302:{description:'Redirect to the dashboard after successful authorisation.'},...errors}}},
    '/webhooks/meta':{
      get:{operationId:'verifyMetaWebhook',tags:['Meta webhooks'],summary:'Verify a Meta webhook subscription',security:[],parameters:[{name:'hub.mode',in:'query',required:true,schema:{type:'string',enum:['subscribe']}},{name:'hub.verify_token',in:'query',required:true,schema:{type:'string'}},{name:'hub.challenge',in:'query',required:true,schema:{type:'string'}}],responses:{200:{description:'Echoes the verification challenge.',content:{'text/plain':{schema:{type:'string'}}}},...errors}},
      post:{...mutation('receiveMetaWebhook','Meta webhooks','Receive a signed Meta event',{type:'object',additionalProperties:true},object({received:boolean,count:integer}),'Requires the exact configured destination and a valid HMAC-SHA256 signature over the raw request body. Ingests supported text events; it does not send replies.'),security:[],parameters:[{name:'X-Hub-Signature-256',in:'header',required:true,schema:{type:'string'},description:'sha256= followed by the HMAC of the exact raw body.'}]},
    },
  },
  components:{
    securitySchemes:{OwnerSession:{type:'apiKey',in:'cookie',name:'ghost_session',description:'Existing HttpOnly owner login cookie in private cloud mode. Sign in through /login; Swagger reuses the same-origin browser session. Loopback mode does not require this cookie.'}},
    schemas:{
      Error:object({error:{type:'string'},code:{type:'string'},styleRevision:integer},['error']),
      Message:object({id:{type:'string'},direction:{type:'string',enum:['inbound','outbound']},text:{type:'string',maxLength:20000},at:timestamp,authorship:{type:'string'}},['direction','text','at']),
      Contact:object({id:{type:'string'},name:{type:'string',maxLength:200},relationship,initials:{type:'string'},color:{type:'string'},note:{type:'string'},voiceContactId:{type:'string'},relationshipOrigin:{type:'string',enum:['manual','learned','linked']},relationshipEstimate:ref('RelationshipEstimate')},['id','name','relationship']),
      RelationshipEstimate:object({relationship,score,source:{type:'string'},reasons:array({type:'string'}),messages:integer,scoreLabel:{type:'string'}}),
      Conversation:object({id:{type:'string'},contactId:{type:'string'},platform:{type:'string',enum:['WhatsApp','Telegram','Gmail','Instagram']},source:{type:'string',enum:['demo','import','live']},status:{type:'string',enum:['pending','draft','handled','rejected']},subject:{type:'string'},createdAt:timestamp,messages:array(ref('Message'),{maxItems:20000}),draft:{type:'string'},external:{type:'object',readOnly:true,additionalProperties:{type:'string'}},deliveredAt:{...timestamp,readOnly:true},supersededBy:{type:'string',readOnly:true},evidenceRole:{type:'string',enum:['reference']},referenceAuthor:{type:'string'}},['id','contactId','source','status','messages']),
      Style:object({formality:score,warmth:score,brevity:score,emoji:score,greeting:{type:'string',maxLength:100},closing:{type:'string',maxLength:100},phrases:array({type:'string',maxLength:120},{maxItems:50})}),
      StyleMap:object(Object.fromEntries(['Friend','Family','Professor','Work','Unknown'].map(r=>[r,ref('Style')]))),
      StylePatch:object({baseRevision:integer,changes:{...object(Object.fromEntries(['Friend','Family','Professor','Work','Unknown'].map(r=>[r,ref('Style')]))),minProperties:1,additionalProperties:false}},['baseRevision','changes']),
      Settings:object({ownerName:{type:'string',maxLength:100},enabled:boolean,threshold:{type:'integer',minimum:70,maximum:98},allowedRelationships:array(relationship),quietStart:{type:'string',pattern:'^([01]\\d|2[0-3]):[0-5]\\d$'},quietEnd:{type:'string',pattern:'^([01]\\d|2[0-3]):[0-5]\\d$'},quietEnabled:boolean,disclosure:boolean},['ownerName','enabled','threshold','allowedRelationships','quietStart','quietEnd']),
      Memory:object({id:{type:'string'},text:{type:'string',maxLength:2000},contactId:nullableId,kind:{type:'string'},source:{type:'string'},createdAt:timestamp},['id','text']),
      Workspace:object({version:{type:'integer',enum:[1]},owner:{type:'string'},styleRevision:integer,contacts:array(ref('Contact'),{maxItems:3000}),conversations:array(ref('Conversation'),{maxItems:3000}),styles:ref('StyleMap'),settings:ref('Settings'),memories:array(ref('Memory'),{maxItems:1000}),events:array({type:'object'},{maxItems:5000}),feedback:array({type:'object'},{maxItems:5000}),learning:{type:'object'}},['version','contacts','conversations','styles','settings','memories','events','feedback']),
      WorkspaceSaved:object({saved:boolean,styles:ref('StyleMap'),styleRevision:integer},['saved','styles','styleRevision']),
      GmailRecipient:object({email:{type:'string',format:'email',maxLength:254},voiceContactId:nullableId,addedAt:{...timestamp,readOnly:true}},['email']),
      TelegramPerson:object({chatId:{type:'string',pattern:'^-?\\d{1,20}$'},voiceContactId:nullableId,addedAt:{...timestamp,readOnly:true}},['chatId']),
      AutomationPolicy:object({version:{type:'integer',enum:[1]},gmail:object({enabled:boolean,replyMode:{type:'string',enum:['simple','conversational']},dailyLimit:{type:'integer',minimum:1,maximum:5000,default:50},recipients:array(ref('GmailRecipient'),{maxItems:100}),activatedAt:{...timestamp,nullable:true,readOnly:true}},['enabled','recipients']),telegram:object({enabled:boolean,mode:{type:'string',enum:['all','selected']},replyMode:{type:'string',enum:['simple','conversational']},dailyLimit:{type:'integer',minimum:1,maximum:5000,default:500},people:array(ref('TelegramPerson'),{maxItems:100}),activatedAt:{...timestamp,nullable:true,readOnly:true}},['enabled','mode','people']),updatedAt:{...timestamp,readOnly:true}},['gmail','telegram']),
      ConnectionStatus:object({telegram:object({configured:boolean,verified:boolean,username:{type:'string'}}),gmail:object({configured:boolean,authorized:boolean,email:{type:'string'}}),whatsapp:object({configured:boolean}),instagram:object({configured:boolean}),model:object({configured:boolean,provider:{type:'string'}}),liveSending:boolean,liveAutopilot:boolean,policy:ref('AutomationPolicy')}),
      ReplyUsage:object({used:integer,limit:{type:'integer',minimum:1,maximum:5000},remaining:integer,limited:boolean}),
      AutomationStatus:object({policy:ref('AutomationPolicy'),usage:object({telegram:ref('ReplyUsage'),gmail:ref('ReplyUsage')}),enabled:boolean,status:ref('ConnectionStatus'),lastCycle:{...object({at:timestamp,delivered:integer,failures:integer}),nullable:true}}),
      LabInput:object({relationship,autoRelationship:boolean,contactId:string('Optional existing contact ID for that person’s evidence.'),platform:channel,message:{type:'string',maxLength:3000},ownerContext:string('Current facts or decision supplied by the owner.',{maxLength:600}),history:array(object({direction:{type:'string',enum:['inbound','outbound']},text:{type:'string',maxLength:1500}},['direction','text']),{maxItems:8}),variant:{type:'number',default:0}},['relationship','message']),
      GenerationResult:object({text:string('Accepted unsent reply; may be empty when input or review is needed.'),provider:{type:'string'},needsInput:{type:'string'},needsInputKind:{type:'string'},reviewDraft:string('Editable proposal when a non-private model claim needs review.'),requiresReview:boolean,basis:object({scope:{type:'string'},label:{type:'string'},samples:integer,contactSamples:integer,register:{type:'string'},averageWords:{type:'number'},expressions:array({type:'string'})}),decision:object({action:{type:'string'},risk:{type:'string'},intent:{type:'string'},confidence:score,factors:array({type:'string'})}),dialogue:{type:'object'},responseStyle:{type:'object'},relationshipEstimate:{...ref('RelationshipEstimate'),nullable:true},contextLearning:{type:'object'}},['text','provider']),
    },
  },
};
