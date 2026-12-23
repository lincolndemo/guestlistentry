import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
const source=readFileSync('worker/api.js','utf8');
const {handleApi}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {handleApi};').toString('base64'));
// Use the source for test-first development; rerun through generated worker after composing.
const app=process.env.TEST_WORKER_BUNDLE==='1'?(await import('../worker/index.js')).default:{fetch:handleApi};
const sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON;'+readdirSync('drizzle').filter(p=>p.endsWith('.sql')).sort().map(p=>readFileSync('drizzle/'+p,'utf8')).join('\n'));
class DB{
 prepare(s){const result=(...args)=>({first:async()=>sql.prepare(s).get(...args)||null,all:async()=>({results:sql.prepare(s).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(s).run(...args).changes)}})});return {bind:(...args)=>result(...args)}}
 async batch(items){sql.exec('BEGIN');try{let out=[];for(let i of items)out.push(await i.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}
}
const DBinding=new DB();
async function request(path,body,token){let r=await app.fetch(new Request('https://test.local'+path,{method:body===undefined?'GET':'POST',headers:token?{Authorization:'Bearer '+token,'X-Guest-Session':token}:{},...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB:DBinding,PASSWORD_PEPPER:'local-test-only-pepper-not-for-production-use-00000000000000000000',ADMIN_SETUP_TOKEN:'local-api-test-setup'});let j=await r.json();return {code:r.status,...j}}
let e=await request('/api/events',{title:'Test wedding',date:'2027-01-10',location:'Hall',demo:true,plan:'pro'});assert.equal(e.code,201);assert.equal(e.event.plan,'pro');assert.equal(e.event.demo,true);assert.equal(e.event.capacity,2000);
// Test unrestricted existing-event behavior using a grandfathered internal fixture.
sql.prepare("UPDATE events SET plan='legacy',demo=0 WHERE id=?").run(e.event.id);
let p='/api/events/'+e.event.id,t=e.token;
assert.equal((await request(p,undefined,'bad')).code,401);
let imported=await request(p+'/import',{rows:[{name:'Ada',category:'VIP',companions:1},{name:'ada',category:'VIP'},{name:'Jo'}]},t);assert.equal(imported.added,2);assert.equal(imported.skipped,1);
let d=await request(p,undefined,t);assert.equal(d.guests.length,2);let g=d.guests.find(x=>x.name==='Ada');assert.equal(g.companions,1);
let pass=await request('/api/pass/'+g.pass);assert.equal(pass.name,'Ada');assert.equal((await request(p+'/brand',{organizer:'Grand Social',accent:'#202d49',logo:''},t)).code,200);pass=await request('/api/pass/'+g.pass);assert.equal(pass.organizer,'Grand Social');assert.equal(pass.accent,'#202d49');assert.equal((await request(p+'/brand',{organizer:'test',accent:'invalid',logo:''},t)).code,400);
let u=await request(p+'/usher',{label:'North entrance'},t);let u2=await request(p+'/usher',{label:'South entrance'},t);
assert.equal((await request(p+'/brand',{organizer:'bad',accent:'#202d49'},u.token)).code,403);let ud=await request(p,undefined,u.token);assert.equal(ud.role,'usher');assert.equal(ud.guests[0].pass,undefined);assert.equal((await request(p+'/import',{rows:[{name:'Bad'}]},u.token)).code,403);
assert.equal((await request(p+'/lookup',{code:g.pass},u.token)).id,g.id);
assert.equal((await request(p+'/checkin',{guest:g.id,party:4},u.token)).code,400);
let [r1,r2]=await Promise.all([request(p+'/checkin',{guest:g.id,party:2},u.token),request(p+'/checkin',{guest:g.id,party:2},u2.token)]);assert.deepEqual([r1.code,r2.code].sort(),[200,409]);assert.equal((await request(p,undefined,t)).guests.find(x=>x.id===g.id).party_size,2);
assert.equal((await request(p+'/walkin',{name:'Walkin'},u.token)).code,200);let w=(await request(p,undefined,t)).guests.find(x=>x.name==='Walkin');assert.equal(w.state,'pending');assert.equal((await request(p+'/checkin',{guest:w.id,party:1},u.token)).code,404);
assert.equal((await request(p+'/approve',{guest:w.id,accept:true},u.token)).code,403);assert.equal((await request(p+'/approve',{guest:w.id,accept:true},t)).code,200);
assert.equal((await request(p+'/checkin',{guest:w.id,party:1},u.token)).code,200);
let uid=(await request(p,undefined,t)).ushers.find(x=>x.label==='North entrance').id;
assert.equal((await request(p+'/revoke',{id:uid},t)).code,200);assert.equal((await request(p,undefined,u.token)).code,401);
assert.equal((await request(p+'/close',{},t)).code,200);assert.equal((await request(p+'/checkin',{guest:g.id,party:1},u2.token)).code,409);assert.equal((await request(p+'/reopen',{},t)).code,200);
let e2=await request('/api/events',{title:'Other event',demo:true});assert.equal((await request(p,undefined,e2.token)).code,401);assert.equal((await request('/api/events/'+e2.event.id+'/lookup',{code:g.pass},e2.token)).code,404);
console.log('PASS: event, scoped access, imports, duplicate rows, pass, two-entrance admission, party cap, walk-in approval, revoke, close/reopen, event isolation.');

// One real free event, demo reuse, and no paid activation without billing:
const admin=await request('/api/auth/setup',{name:'Test admin',email:'admin@example.test',password:'long-admin-pass',setupToken:'local-api-test-setup'});
const invite=await request('/api/admin/invites',{email:'organizer@example.test',plan:'free'},admin.token);
const organizer=await request('/api/auth/register',{name:'Test organizer',email:'organizer@example.test',password:'long-user-pass',inviteCode:invite.inviteCode});
const createdFree=await request('/api/events',{title:'Real free event'},organizer.token);
const free={...createdFree,token:organizer.token};
assert.equal(free.code,201);assert.equal(free.event.plan,'free');assert.equal(free.event.capacity,25);
assert.equal((await request('/api/events',{title:'Second free event'},organizer.token)).code,409);
assert.equal((await request('/api/events',{title:'Unpaid',plan:'plus'},organizer.token)).code,402);
assert.equal((await request('/api/events',{title:'Invalid',plan:'legacy'})).code,400);
const max=await request('/api/events',{title:'Max rehearsal',demo:true,plan:'max'});
assert.equal(max.code,201);assert.equal(max.event.capacity,5000);assert.equal(max.event.demo,true);
const fp='/api/events/'+free.event.id;
assert.equal((await request(fp+'/brand',{organizer:'Paid only',accent:'#254128'},free.token)).code,403);
assert.equal((await request(fp+'/usher',{label:'Another staff member'},free.token)).code,403);
const cap=await request(fp+'/import',{rows:[{name:'Large party',companions:20,category:'VIP',table:'12'},{name:'Four people',companions:3},{name:'One too many'}]},free.token);
assert.equal(cap.added,2);assert.equal(cap.skipped,1);
const fg=(await request(fp,undefined,free.token)).guests.find(g=>g.name==='Large party');
assert.equal(fg.category,'Regular');assert.equal(fg.table_no,'');
assert.equal((await request(fp+'/walkin',{name:'Over capacity'},free.token)).code,409);
// Offline roster minimizes data, and only an authorized device obtains a cached roster.
let roster=await request(p+'/offline-roster',undefined,u2.token);
assert.equal(roster.code,200);
const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(g.pass))),x=>x.toString(16).padStart(2,'0')).join('');
let cached=roster.guests.find(x=>x.id===g.id);
assert.equal(cached.pass_hash,sha);assert.equal(cached.pass,undefined);assert.equal(cached.name_key,undefined);
assert.equal(roster.guests.every(x=>x.state==='approved'),true);
assert.ok(Date.parse(roster.expires_at)>Date.now());
assert.equal((await request(p+'/offline-roster',undefined,u.token)).code,401);
// Retry-safe queued operation, duplicates across devices, stale replays after undo.
await request(p+'/undo',{guest:g.id},t);
const operation_id=crypto.randomUUID(),occurred_at=new Date(Date.now()-1000).toISOString();
let first=await request(p+'/checkin',{guest:g.id,party:2,operation_id,occurred_at},u2.token);
assert.equal(first.code,200);assert.equal(first.guest.arrived_at,occurred_at);
let replay=await request(p+'/checkin',{guest:g.id,party:2,operation_id,occurred_at},u2.token);
assert.equal(replay.code,200);assert.equal(replay.status,'replayed');
let duplicate=await request(p+'/checkin',{guest:g.id,party:1,operation_id:crypto.randomUUID(),occurred_at},t);
assert.equal(duplicate.code,409);assert.equal(duplicate.status,'duplicate');
await request(p+'/undo',{guest:g.id},t);
let stale=await request(p+'/checkin',{guest:g.id,party:2,operation_id,occurred_at},u2.token);
assert.equal(stale.code,409);
assert.equal((await request(p,undefined,t)).guests.find(x=>x.id===g.id).arrived_at,null);
console.log('PASS: pricing and capacity (including companions), free feature limits, demo tiers, roster privacy, revoked credentials, offline timestamp and idempotency, duplicate conflicts, stale replay after undo.');
// All plan capacities are available for rehearsal, but no unauthenticated
// request can activate a real paid event.
for(const [plan,capacity] of [['essential',150],['plus',500],['pro',2000],['max',5000]]){
 const rehearsal=await request('/api/events',{title:plan,demo:true,plan});
 assert.equal(rehearsal.event.capacity,capacity);
 assert.equal(rehearsal.event.demo,true);
 assert.equal((await request('/api/events',{title:'Paid attempt',demo:false,plan})).code,401);
}
// A queue receipt cannot be reused for another guest, event or party size.
const op2=crypto.randomUUID(),concurrent=await Promise.all([
 request(p+'/checkin',{guest:g.id,party:1,operation_id:op2},t),
 request(p+'/checkin',{guest:g.id,party:1,operation_id:op2},t)
]);
assert.deepEqual(concurrent.map(x=>x.code),[200,200]);
assert.deepEqual(concurrent.map(x=>x.status).sort(),['admitted','replayed']);
assert.equal((await request(p+'/checkin',{guest:g.id,party:2,operation_id:op2},t)).status,'conflict');
const jo=(await request(p,undefined,t)).guests.find(x=>x.name==='Jo');
assert.equal((await request(p+'/checkin',{guest:jo.id,party:1,operation_id:op2},t)).status,'conflict');
assert.equal((await request(p+'/checkin',{guest:jo.id,party:1,operation_id:crypto.randomUUID(),occurred_at:new Date(Date.now()-9*864e5).toISOString()},t)).code,409);
const pending=await request(p+'/walkin',{name:'Not approved'},u2.token);assert.equal(pending.code,200);
assert.equal((await request(p+'/offline-roster',undefined,t)).guests.some(x=>x.name==='Not approved'),false);
// In-memory capacity simulation: all 5,000 guests imported in ordinary
// 200-row chunks, then one additional admission slot rejected.
const mp='/api/events/'+max.event.id;
// A practice event must not be a free way to operate a real guest list.
assert.ok(max.event.title.startsWith('Demo · '));
const fakeImport=await request(mp+'/import',{rows:[{name:'Actual attendee',companions:20}]},max.token);
assert.equal(fakeImport.added,0);assert.equal(fakeImport.skipped,1);
const demoImport=await request(mp+'/import',{rows:[{name:'Maya Chen',companions:20,category:'Injected',table:'100'}]},max.token);
assert.equal(demoImport.added,1);
const sample=(await request(mp,undefined,max.token)).guests[0];
assert.equal(sample.companions,1);assert.equal(sample.category,'VIP');assert.equal(sample.table_no,'1');
assert.equal((await request(mp+'/walkin',{name:'Another real guest'},max.token)).code,403);
assert.equal((await request(mp+'/walkin',{name:'Alex Morgan'},max.token)).code,200);
// Internal paid fixture only: exercise full cap without enabling any public
// paid activation path. Remove the sample rows before the capacity exercise.
sql.prepare('DELETE FROM guests WHERE event_id=?').run(max.event.id);
sql.prepare('UPDATE events SET demo=0 WHERE id=?').run(max.event.id);
const start=Date.now();
for(let i=0;i<25;i++){
 const batch=await request(mp+'/import',{rows:Array.from({length:200},(_,j)=>({name:'Max Test Guest '+(i*200+j)}))},max.token);
 assert.equal(batch.added,200);
}
const over=await request(mp+'/import',{rows:[{name:'Max overflow guest'}]},max.token);
assert.equal(over.added,0);assert.equal(over.skipped,1);
const mr=await request(mp+'/offline-roster',undefined,max.token);
assert.equal(mr.guests.length,5000);assert.equal(mr.guests.every(x=>x.pass_hash.length===64&&!x.pass),true);
console.log('PASS: 5000-guest in-memory capacity exercise, Max overflow reject and full hashed roster in '+(Date.now()-start)+'ms (not a deployed load test).');
