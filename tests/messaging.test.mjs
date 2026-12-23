import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
const src=readFileSync('worker/api.js','utf8');
const {handleApi}=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {handleApi};').toString('base64'));
const sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON;'+readdirSync('drizzle').filter(p=>p.endsWith('.sql')).sort().map(p=>readFileSync('drizzle/'+p,'utf8')).join('\n'));
class DB{prepare(s){const result=(...args)=>({first:async()=>sql.prepare(s).get(...args)||null,all:async()=>({results:sql.prepare(s).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(s).run(...args).changes)}})});return {bind:(...args)=>result(...args)}} async batch(items){sql.exec('BEGIN');try{let out=[];for(let i of items)out.push(await i.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
const env={DB:new DB(),PASSWORD_PEPPER:'local-test-only-pepper-not-for-production-use-00000000000000000000',ADMIN_SETUP_TOKEN:'local-secret-setup-test'};
async function req(path,body,token){let r=await handleApi(new Request('https://test.local'+path,{method:body===undefined?'GET':'POST',headers:token?{'X-Guest-Session':token,'Authorization':'Bearer '+token}:{},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);return {code:r.status,...await r.json()}}
const admin=await req('/api/auth/setup',{name:'Admin',email:'admin@example.test',password:'long-admin-password',setupToken:env.ADMIN_SETUP_TOKEN});
async function org(email){const invite=await req('/api/admin/invites',{email,plan:'plus'},admin.token);return req('/api/auth/register',{name:'Organizer',email,password:'long-org-password',inviteCode:invite.inviteCode})}
const a=await org('a@example.test'),b=await org('b@example.test');
const e=await req('/api/events',{title:'Private Event',plan:'plus'},a.token);
const p='/api/events/'+e.event.id;
const summary=await req(p+'/messaging',undefined,a.token);
assert.equal(summary.code,200);
assert.equal(summary.email.limit,500);assert.equal(summary.whatsapp.includedCents,200);assert.equal(summary.sms.requiresCredits,true);assert.equal(summary.liveSending,false);
assert.equal(summary.addonCents,0);
assert.equal((await req(p+'/messaging',undefined,b.token)).code,401);
assert.equal((await req(p+'/messaging',undefined,admin.token)).code,401);
const grant='/api/admin/messaging-credits';
assert.equal((await req(grant,{eventId:e.event.id,cents:500,requestId:'grant-test-1234567890'},a.token)).code,403);
assert.equal((await req(grant,{eventId:e.event.id,cents:-100,requestId:'grant-test-1234567890'},admin.token)).code,400);
assert.equal((await req(grant,{eventId:e.event.id,cents:500,requestId:'grant-test-1234567890'},admin.token)).code,201);
assert.equal((await req(grant,{eventId:e.event.id,cents:500,requestId:'grant-test-1234567890'},admin.token)).code,200);
assert.equal((await req(p+'/messaging',undefined,a.token)).addonCents,500);
const free=await req('/api/events',{title:'Free event',plan:'free'},a.token),fp='/api/events/'+free.event.id;
const fs=await req(fp+'/messaging',undefined,a.token);assert.equal(fs.email.limit,25);assert.equal(fs.whatsapp.includedCents,0);assert.equal(fs.manualBulk,false);assert.equal(fs.sms.enabled,false);
await req(fp+'/import',{rows:[{name:'Free Guest',phone:'+12025550101',email:'free@example.test'}]},a.token);
const freeGuest=(await req(fp,undefined,a.token)).guests[0];
assert.equal((await req(fp+'/invitation',{guest:freeGuest.id,status:'opened',channel:'whatsapp'},a.token)).code,200);
assert.equal((await req(fp+'/invitation',{guest:freeGuest.id,status:'marked_sent',channel:'email'},a.token)).code,200);
assert.equal((await req(fp+'/invitation',{guest:freeGuest.id,status:'opened',channel:'sms'},a.token)).code,403);
assert.equal((await req(fp+'/invitation',{guest:freeGuest.id,status:'opened',channel:'native'},a.token)).code,403);
assert.equal((await req(fp+'/messaging/send',{channel:'whatsapp'},a.token)).code,503);
assert.equal((await req(grant,{eventId:free.event.id,cents:500,requestId:'grant-test-free-123456'},admin.token)).code,400);
const demo=await req('/api/demo',{plan:'plus'}),dp='/api/events/'+demo.event.id;
assert.equal((await req(dp+'/messaging',undefined,demo.token)).demo,true);
assert.equal((await req(grant,{eventId:demo.event.id,cents:500,requestId:'grant-test-demo-123456'},admin.token)).code,400);
assert.equal((await req(p+'/messaging/send',{channel:'email'},a.token)).code,503);
console.log('PASS plan limits, authorization, idempotent beta credits and disabled sending');
const prev=await req(fp+'/email-preview',{guests:[freeGuest.id]},a.token);
assert.equal(prev.code,200);assert.equal(prev.eligible.length,1);assert.equal(prev.eligible[0].email,'free@example.test');assert.equal(prev.remaining,25);assert.equal(prev.ready,false);
assert.equal((await req(fp+'/email-preview',{guests:[freeGuest.id]},b.token)).code,401);
assert.equal((await req(fp+'/email-send',{guests:[freeGuest.id],consent:true,requestId:crypto.randomUUID()},a.token)).code,503);
// Provider contract test: no real network or guest contact.
env.BREVO_ENABLED='true';env.BREVO_API_KEY='local-test-api-key';env.BREVO_SENDER_EMAIL='sender@example.test';env.PUBLIC_APP_ORIGIN='https://guest.example';
const realFetch=globalThis.fetch;let calls=0;
globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'https://api.brevo.com/v3/smtp/email');const m=JSON.parse(options.body);assert.equal(m.messageVersions.length,1);assert.equal(m.messageVersions[0].to[0].email,'free@example.test');assert.match(m.messageVersions[0].htmlContent,/https:\/\/guest.example\/#pass=/);assert.ok(m.headers.idempotencyKey);return new Response(JSON.stringify({messageIds:['fake-id']}),{status:201})};
try{
 const body={guests:[freeGuest.id],consent:true,requestId:crypto.randomUUID()};
 assert.equal((await req(fp+'/email-send',{...body,consent:false},a.token)).code,400);
 assert.equal(calls,0);
 const sent=await req(fp+'/email-send',body,a.token);assert.equal(sent.status,'accepted');assert.equal(sent.count,1);assert.equal(calls,1);
 assert.equal((await req(fp+'/email-send',body,a.token)).replayed,true);assert.equal(calls,1);
 assert.equal((await req(fp+'/email-send',{...body,requestId:crypto.randomUUID()},a.token)).code,409);assert.equal(calls,1);
 const next=await req(fp+'/email-preview',{guests:[freeGuest.id]},a.token);assert.equal(next.remaining,24);assert.equal(next.alreadyAttempted,1);assert.equal(next.eligible.length,0);
 assert.equal((await req(dp+'/email-send',{...body,requestId:crypto.randomUUID()},demo.token)).code,503);assert.equal(calls,1);
}finally{globalThis.fetch=realFetch;}
console.log('PASS Brevo batch contract, explicit consent, allowance reservation, idempotency and demo isolation');
