import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
const src=readFileSync('worker/api.js','utf8');
const {handleApi}=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {handleApi};').toString('base64'));
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;'+readdirSync('drizzle').filter(p=>p.endsWith('.sql')).sort().map(p=>readFileSync('drizzle/'+p,'utf8')).join('\n'));
class DB{ prepare(s){const result=(...args)=>({first:async()=>sql.prepare(s).get(...args)||null,all:async()=>({results:sql.prepare(s).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(s).run(...args).changes)}})});return {bind:(...args)=>result(...args)}} async batch(items){sql.exec('BEGIN');try{let out=[];for(let i of items)out.push(await i.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
const env={DB:new DB(),ADMIN_SETUP_TOKEN:'local-secret-setup-test',PASSWORD_PEPPER:'test-only-pepper-not-for-production-use-000000000000000000000000'};
async function req(path,body,token,ip){let r=await handleApi(new Request('https://test.local'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{'X-Guest-Session':token,'Authorization':'Bearer '+token}:{}),...(ip?{'CF-Connecting-IP':ip}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);return {code:r.status,...await r.json()}}
// Cloudflare's production WebCrypto rejects >100,000 iterations per deriveBits call.
const nativeDerive=crypto.subtle.deriveBits.bind(crypto.subtle);
crypto.subtle.deriveBits=(algorithm,key,len)=>{if(algorithm.name==='PBKDF2'&&algorithm.iterations>100000)throw new DOMException('PBKDF2 iteration cap','NotSupportedError');return nativeDerive(algorithm,key,len)};
let admin=await req('/api/auth/setup',{name:'Admin',email:'admin@example.test',password:'long-admin-password',setupToken:env.ADMIN_SETUP_TOKEN});assert.equal(admin.code,201);
assert.equal((await req('/api/auth/setup',{name:'Other',email:'bad@example.test',password:'long-admin-password',setupToken:env.ADMIN_SETUP_TOKEN})).code,409);
assert.equal((await req('/api/auth/register',{name:'Uninvited',email:'guest@example.test',password:'long-guest-password',inviteCode:'invalid'})).code,403);
let inv=await req('/api/admin/invites',{email:'a@example.test',plan:'plus'},admin.token);assert.equal(inv.code,201);
assert.equal((await req('/api/auth/register',{name:'Wrong',email:'wrong@example.test',password:'long-guest-password',inviteCode:inv.codeValue??inv.inviteCode??inv.code})).code,403);
let a=await req('/api/auth/register',{name:'Alice',email:'a@example.test',password:'long-guest-password',inviteCode:inv.codeValue??inv.inviteCode});assert.equal(a.code,201);assert.equal(a.user.role,'organizer');
assert.equal((await req('/api/admin/overview',undefined,a.token)).code,403);
let inv2=await req('/api/admin/invites',{email:'b@example.test',plan:'free'},admin.token);let b=await req('/api/auth/register',{name:'Bob',email:'b@example.test',password:'long-guest-password',inviteCode:inv2.codeValue??inv2.inviteCode});assert.equal(b.code,201);
assert.equal((await req('/api/events',{title:'Anonymous'})).code,401);
let free=await req('/api/events',{title:'A free'},a.token);assert.equal(free.code,201);
assert.equal((await req('/api/events',{title:'A second'},a.token)).code,409);
let bf=await req('/api/events',{title:'B free'},b.token);assert.equal(bf.code,201);
assert.equal((await req('/api/account/events',undefined,b.token)).events.length,1);
assert.equal((await req('/api/events/'+free.event.id,undefined,b.token)).code,401);
let bigger=await req('/api/events',{title:'A paid',plan:'plus'},a.token);assert.equal(bigger.code,201);assert.equal(bigger.event.capacity,500);
assert.equal((await req('/api/events',{title:'A second paid',plan:'plus'},a.token)).code,402);
let r=await req('/api/events/'+bigger.event.id+'/import',{rows:[{name:'Example guest',companions:2}]},a.token);assert.equal(r.added,1);
let usher=await req('/api/events/'+bigger.event.id+'/usher',{label:'Door'},a.token);assert.equal(usher.code,200);
assert.equal((await req('/api/events/'+bigger.event.id,undefined,usher.token)).code,200);
assert.equal((await req('/api/feedback',{category:'bug',message:'test feedback'},a.token)).code,201);
let overview=await req('/api/admin/overview',undefined,admin.token);assert.equal(overview.counts.organizers,2);assert.equal(overview.counts.guests,3);assert.equal(overview.counts.checkedIn,0);
const guest=(await req('/api/events/'+bigger.event.id,undefined,a.token)).guests[0];
assert.equal((await req('/api/events/'+bigger.event.id+'/checkin',{guest:guest.id,party:6},usher.token)).code,400);
assert.equal((await req('/api/events/'+bigger.event.id+'/checkin',{guest:guest.id,party:3},usher.token)).code,200);
overview=await req('/api/admin/overview',undefined,admin.token);assert.equal(overview.counts.checkedIn,3);assert.equal(overview.counts.failedCheckIns,1);
assert.equal((await req('/api/admin/organizers/'+a.user.id+'/suspend',{suspended:true},admin.token)).code,200);
assert.equal((await req('/api/events/'+bigger.event.id,undefined,usher.token)).code,401);
assert.equal((await req('/api/auth/me',undefined,a.token)).code,401);
assert.equal((await req('/api/admin/organizers/'+a.user.id+'/suspend',{suspended:false},admin.token)).code,200);
let reset=await req('/api/admin/organizers/'+a.user.id+'/reset',{},admin.token);assert.equal(reset.code,201);
assert.equal((await req('/api/auth/reset',{email:a.user.email,resetCode:reset.resetCode,password:'new-long-password'})).code,200);
assert.equal((await req('/api/auth/reset',{email:a.user.email,resetCode:reset.resetCode,password:'another-long-password'})).code,403);
let login=await req('/api/auth/login',{email:a.user.email,password:'new-long-password'});assert.equal(login.code,200);
assert.equal((await req('/api/events/'+free.event.id+'/delete',{},login.token)).code,200);
assert.equal((await req('/api/events',{title:'A replacement'},login.token)).code,409);
assert.equal((await req('/api/events/'+free.event.id,undefined,login.token)).code,401);
// Scope rate limit to trusted IP + email, and ensure an unknown IP cannot lock out a valid user's separate IP.
for(let i=0;i<10;i++)assert.equal((await req('/api/auth/login',{email:a.user.email,password:'wrong-password-123'},null,'192.0.2.10')).code,401);
assert.equal((await req('/api/auth/login',{email:a.user.email,password:'new-long-password'},null,'192.0.2.10')).code,429);
assert.equal((await req('/api/auth/login',{email:a.user.email,password:'new-long-password'},null,'192.0.2.11')).code,200);
for(let i=0;i<24;i++)await req('/api/auth/register',{name:'Spam',email:'bogus'+i+'@example.test',password:'long-password-123',inviteCode:'invalid'},null,'192.0.2.10');
assert.equal((await req('/api/auth/register',{name:'Spam',email:'more@example.test',password:'long-password-123',inviteCode:'invalid'},null,'192.0.2.10')).code,429);
console.log('PASS invite-only account, owner access, admin isolation, per-account free and paid grants, suspension, reset, delete, feedback');
// Practice is available with no account and returns ready-to-open fictional data.
for (const plan of ['free','essential','plus','pro','max']) {
 const d=await req('/api/demo',{plan}); assert.equal(d.code,201,'demo creation for '+plan);
 assert.equal(d.event.demo,true); assert.equal(d.event.plan,plan); assert.match(d.token,/^[a-f0-9]{64}$/);
 const detail=await req('/api/events/'+d.event.id,undefined,d.token);
 assert.equal(detail.code,200); assert.equal(detail.guests.length,6);
 assert.equal(detail.guests.reduce((n,g)=>n+1+g.companions,0),8);
 assert.equal(detail.role,'owner'); assert.equal(detail.event.organizer,plan==='free'?'':'The Grand Social');
}
console.log('PASS one-request anonymous sample creation, preloaded guest list and branding for all tiers');
