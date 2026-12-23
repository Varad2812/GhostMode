import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openapi} from './openapi.mjs';

// Resolve files without importing Swagger's browser bundles into the Node process.
const assetRoot=dirname(fileURLToPath(import.meta.resolve('swagger-ui-dist/package.json')));
const assets=new Map([
  ['/api/docs/swagger-ui.css',['swagger-ui.css','text/css; charset=utf-8']],
  ['/api/docs/swagger-ui-bundle.js',['swagger-ui-bundle.js','text/javascript; charset=utf-8']],
]);
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ghost Mode · API documentation</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/api/docs/swagger-ui.css"><style>body{margin:0;background:#fafbf8}.docs-header{padding:18px 28px;background:#23342d;color:#f4f7ee;font:15px system-ui;display:flex;gap:24px;align-items:center;flex-wrap:wrap}.docs-header strong{font-size:19px}.docs-header a{color:#d4ecb9;text-decoration:none}.swagger-ui .info .title{color:#23342d}.swagger-ui .wrapper{max-width:1280px}</style></head><body><header class="docs-header"><strong>ghost mode. / API</strong><a href="/">Back to workspace</a><a href="/api/openapi.json" download="ghost-mode-openapi.json">Download OpenAPI JSON</a></header><main id="swagger-ui"></main><script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/config.js"></script></body></html>`;
const config=`window.ui=SwaggerUIBundle({url:'/api/openapi.json',dom_id:'#swagger-ui',deepLinking:true,filter:true,displayRequestDuration:true,docExpansion:'list',defaultModelsExpandDepth:0,persistAuthorization:false,tryItOutEnabled:false,queryConfigEnabled:false,validatorUrl:null,layout:'BaseLayout'});`;
const uiPaths=new Set(['/api/docs','/api/docs/','/swagger','/swagger/']);

export async function serveApiDocs(req,res,url){
  const known=url.pathname==='/api/openapi.json'||uiPaths.has(url.pathname)||url.pathname==='/api/docs/config.js'||assets.has(url.pathname);
  if(!known)return false;
  if(!['GET','HEAD'].includes(req.method)){
    res.writeHead(405,{'Allow':'GET, HEAD','Content-Type':'application/json'});res.end(JSON.stringify({error:'API documentation is read-only.'}));return true;
  }
  let content,type;
  if(url.pathname==='/api/openapi.json'){content=JSON.stringify(openapi);type='application/json; charset=utf-8';}
  else if(uiPaths.has(url.pathname)){content=html;type='text/html; charset=utf-8';}
  else if(url.pathname==='/api/docs/config.js'){content=config;type='text/javascript; charset=utf-8';}
  else{const [name,mime]=assets.get(url.pathname);content=await readFile(join(assetRoot,name));type=mime;}
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
  res.end(req.method==='HEAD'?undefined:content);return true;
}
