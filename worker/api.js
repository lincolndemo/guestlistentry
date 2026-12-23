const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const error=(message,status=400)=>json({error:message},status);
const rand=()=>crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
const hash=async(t)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))),x=>x.toString(16).padStart(2,'0')).join('');
const txt=(x,n=150)=>String(x??'').trim().slice(0,n);
const norm=x=>x.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
const time=()=>new Date().toISOString();
const PLANS=Object.freeze({free:{capacity:25,price:0},essential:{capacity:150,price:9},plus:{capacity:500,price:19},pro:{capacity:2000,price:39},max:{capacity:5000,price:79},legacy:{capacity:2000,price:null}});
const planFor=ev=>ev.plan&&Object.hasOwn(PLANS,ev.plan)?ev.plan:'legacy';
const capacityFor=ev=>PLANS[planFor(ev)].capacity;
const WA_INCLUDED_CENTS=Object.freeze({free:0,essential:100,plus:200,pro:400,max:800,legacy:0});
const messagingGrantTotal=async(db,id)=>(await get(db,"SELECT COALESCE(SUM(cents),0) AS cents FROM beta_messaging_credits WHERE event_id=?",id)).cents;
const emailReady=env=>env.BREVO_ENABLED==='true'&&typeof env.BREVO_API_KEY==='string'&&env.BREVO_API_KEY.length>10&&validEmail(String(env.BREVO_SENDER_EMAIL||''))&&/^https:\/\/[a-zA-Z0-9.-]+$/.test(String(env.PUBLIC_APP_ORIGIN||''));
const emailUsed=async(db,id)=>(await get(db,"SELECT COALESCE(SUM(count),0) n FROM email_batches WHERE event_id=?",id)).n;
async function messagingSummary(db,ev,env){
 const plan=planFor(ev),paid=!['legacy','free'].includes(plan),demo=!!ev.demo,ready=!demo&&plan!=='legacy'&&emailReady(env),used=demo?0:await emailUsed(db,ev.id);
 return {plan,demo,liveSending:ready,checkoutEnabled:false,manualBulk:plan!=='free',manualWhatsApp:true,email:{limit:plan==='legacy'?0:capacityFor(ev),sent:used,available:ready,bulk:true},whatsapp:{includedCents:WA_INCLUDED_CENTS[plan],enabled:paid,available:false},sms:{enabled:paid,requiresCredits:true,available:false},addonCents:demo?0:await messagingGrantTotal(db,ev.id),currency:'USD',creditType:'complimentary_beta'};
}
const htmlEscape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function emailPreview(db,ev,b,env){
 if(!Array.isArray(b.guests)||b.guests.length<1||b.guests.length>5000||b.guests.some(id=>typeof id!=='string'||!isUuid(id)))return {error:'Select valid guests first'};
 const ids=new Set(b.guests),plan=planFor(ev),used=ev.demo?0:await emailUsed(db,ev.id),remaining=plan==='legacy'?0:Math.max(0,capacityFor(ev)-used);
 const guests=await all(db,"SELECT g.id,g.name,g.email,g.pass,EXISTS(SELECT 1 FROM email_batch_items m WHERE m.event_id=g.event_id AND m.guest_id=g.id) attempted FROM guests g WHERE g.event_id=? AND g.state='approved'",ev.id);
 const selected=guests.filter(g=>ids.has(g.id)),eligible=selected.filter(g=>validEmail(g.email)&&!g.attempted&&!ev.demo);
 return {eligible,remaining,selected:selected.length,missing:selected.filter(g=>!validEmail(g.email)).length,alreadyAttempted:selected.filter(g=>g.attempted).length,ready:!!(!ev.demo&&plan!=='legacy'&&emailReady(env)),demo:!!ev.demo};
}
async function sendEmailBatch(db,ev,b,env){
 if(ev.demo||planFor(ev)==='legacy'||!emailReady(env))return error('Live email sending is disabled until provider verification',503);
 if(b.consent!==true||!isUuid(b.requestId))return error('Confirm recipient permission and a unique batch reference');
 const old=await get(db,'SELECT event_id,count,status FROM email_batches WHERE id=?',b.requestId);
 if(old)return old.event_id===ev.id?json({ok:true,count:old.count,status:old.status,replayed:true}):error('Batch reference already used',409);
 const v=await emailPreview(db,ev,b,env);if(v.error)return error(v.error);
 if(v.selected!==v.eligible.length||!v.eligible.length||v.eligible.length>25||v.eligible.length>v.remaining)return error('Select up to 25 approved guests with email addresses and no previous automated invitation; check remaining allowance',409);
 const now=time(),id=b.requestId,n=v.eligible.length;
 try{await db.batch([db.prepare("INSERT INTO email_batches VALUES(?,?,?,'reserved',?,?)").bind(id,ev.id,n,now,now),...v.eligible.map(g=>db.prepare("INSERT INTO email_batch_items VALUES(?,?,?)").bind(ev.id,g.id,id))]);}catch{return error('Email allowance or invitation already reserved; refresh before retrying',409);}
 // Never retry an ambiguous provider response automatically. Bound batches and reserve quota before calling.
 const subject='Your guest pass for '+ev.title, note=txt(b.note,300), origin=env.PUBLIC_APP_ORIGIN;
 const payload={sender:{name:'GuestEntryList',email:env.BREVO_SENDER_EMAIL},subject,htmlContent:'<p>Your guest pass</p>',headers:{idempotencyKey:id},messageVersions:v.eligible.map(g=>({to:[{email:g.email,name:g.name}],subject,htmlContent:'<p>Hi '+htmlEscape(g.name)+',</p><p>You are invited to '+htmlEscape(ev.title)+'.</p><p>'+htmlEscape([ev.event_date,ev.location].filter(Boolean).join(' · '))+'</p><p><a href="'+origin+'/#pass='+encodeURIComponent(g.pass)+'">Open your personal entry pass</a></p><p>Show your pass at the entrance. No account or app is required.</p>'+(note?'<p>'+htmlEscape(note)+'</p>':'')}))};
 let status='needs_review';
 try{const res=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_API_KEY,'content-type':'application/json',accept:'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});if(res.status===201)status='accepted';}catch{}
 await run(db,'UPDATE email_batches SET status=?, updated=? WHERE id=?',status,time(),id);
 return json({ok:status==='accepted',count:n,status},status==='accepted'?200:202);
}
const occupiedSeatsSql="(SELECT COALESCE(SUM(1+companions),0) FROM guests WHERE event_id=? AND state!='declined')";
const DEMO_ROWS=[
 {name:'Maya Chen',category:'VIP',table:'1',companions:1},
 {name:'Daniel Rivera',category:'Regular',table:'2',companions:0},
 {name:'Priya Shah',category:'Speaker',table:'1',companions:0},
 {name:'Amara Williams',category:'Regular',table:'3',companions:1},
 {name:'Emmanuel Okafor',category:'Regular',table:'3',companions:0},
 {name:'Sofia Laurent',category:'Staff',table:'',companions:0},
 {name:'Noah Müller',category:'Regular',table:'2',companions:0},
 {name:'Leila Haddad',category:'Regular',table:'3',companions:0}
];
const DEMO_WALKIN='Alex Morgan';
const demoRows=new Map(DEMO_ROWS.map(row=>[norm(row.name),row]));
const isUuid=s=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);

const accountHeader=req=>req.headers.get('X-Guest-Session')||'';
const validToken=t=>/^[a-f0-9]{64}$/.test(t);
const validEmail=e=>/^\S+@\S+\.\S+$/.test(e)&&e.length<=250;
const validPassword=p=>typeof p==='string'&&p.length>=12&&p.length<=128;
const safeEqual=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0};
// Cloudflare production enforces a 100,000-iteration PBKDF2 call cap.
// HMAC pre-hash with a separately stored secret protects against database-only theft.
const passwordHash=async(p,s,env)=>{
 const enc=new TextEncoder();
 if(typeof env.PASSWORD_PEPPER!=='string'||env.PASSWORD_PEPPER.length<32)throw Error('Password hashing secret is not configured');
 const pepper=await crypto.subtle.importKey('raw',enc.encode(env.PASSWORD_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const prehash=await crypto.subtle.sign('HMAC',pepper,enc.encode(p));
 const key=await crypto.subtle.importKey('raw',prehash,'PBKDF2',false,['deriveBits']);
 const bytes=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(s),iterations:100000},key,256);
 return 'pbkdf2-sha256-100k-pepper-v1:'+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
};

const get=(db,s,...a)=>db.prepare(s).bind(...a).first();
const all=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results;
const run=(db,s,...a)=>db.prepare(s).bind(...a).run();
const userPublic=a=>({id:a.id,name:a.name,email:a.email,role:a.role,created:a.created,lastActive:a.last_active,suspended:!!a.suspended,verified:!!a.verified});
const audit=(db,id,action,event=null)=>run(db,'INSERT INTO beta_audit VALUES(?,?,?,?,?)',crypto.randomUUID(),id,action,time(),event);
async function accountActor(req,db,touch=true){
 const token=accountHeader(req);if(!validToken(token))return null;
 const a=await get(db,'SELECT a.* FROM accounts a JOIN account_sessions s ON a.id=s.account_id WHERE s.token_hash=? AND s.expires>? AND a.suspended=0 AND s.version=a.session_version',await hash(token),time());
 if(a&&touch&&Date.now()-Date.parse(a.last_active)>300000)await run(db,'UPDATE accounts SET last_active=? WHERE id=?',time(),a.id);
 return a;
}
async function signAccount(db,a,status=200){
 const token=rand();await run(db,'INSERT INTO account_sessions VALUES(?,?,?,?)',await hash(token),a.id,a.session_version,new Date(Date.now()+7*86400000).toISOString());
 return json({token,user:userPublic(a)},status);
}
async function allowedRate(db,key,max,minutes=15){
 const window=String(Math.floor(Date.now()/(minutes*60000))*minutes*60000),bucket=await hash(key);
 await run(db,'DELETE FROM beta_rates WHERE window<?',String(Date.now()-86400000));
 await run(db,'INSERT INTO beta_rates VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END,window=excluded.window',bucket,window);
 return (await get(db,'SELECT hits FROM beta_rates WHERE bucket=?',bucket)).hits<=max;
}
async function availableCredits(db,id){
 const rows=await all(db,"SELECT c.plan,COUNT(*)- (SELECT COUNT(*) FROM events e WHERE e.account_id=? AND e.plan=c.plan AND e.demo=0) AS available FROM beta_credits c WHERE c.account_id=? GROUP BY c.plan",id,id);
 return Object.fromEntries(['essential','plus','pro','max'].map(p=>[p,Math.max(0,rows.find(x=>x.plan===p)?.available||0)]));
}
async function handleAccount(req,env,p,method){
 const db=env.DB,post=method==='POST',read=method==='GET';
 const ip=req.headers.get('CF-Connecting-IP');if(post&&ip&&['/api/auth/setup','/api/auth/register','/api/auth/login','/api/auth/reset'].includes(p)&&!await allowedRate(db,'auth-ip:'+ip,35))return error('Too many attempts; try later',429);
 if(p==='/api/auth/setup'&&post){
  const b=await body(req),name=txt(b.name,100),email=txt(b.email,250).toLowerCase(),password=b.password;
  if(!env.ADMIN_SETUP_TOKEN||!safeEqual(b.setupToken,env.ADMIN_SETUP_TOKEN))return error('Invalid setup token',403);
  if(!name||!validEmail(email)||!validPassword(password))return error('Name, valid email and password of 12–128 characters required');
  const id=crypto.randomUUID(),salt=rand().slice(0,32),created=time();
  const r=await run(db,"INSERT OR IGNORE INTO accounts(id,email,name,password_hash,salt,role,created,last_active) VALUES(?,?,?,?,?,'admin',?,?)",id,email,name,await passwordHash(password,salt,env),salt,created,created);
  if(!r.meta.changes)return error('Admin account already configured',409);
  await audit(db,id,'admin_setup');return signAccount(db,await get(db,'SELECT * FROM accounts WHERE id=?',id),201);
 }
 if(p==='/api/auth/register'&&post){
  const b=await body(req),name=txt(b.name,100),email=txt(b.email,250).toLowerCase(),password=b.password,code=txt(b.inviteCode,100);
  if(!name||!validEmail(email)||!validPassword(password))return error('Name, valid email and password of 12–128 characters required');
  if(!await allowedRate(db,'register:'+(ip||'preview')+':'+email,8))return error('Too many attempts; try again later',429);
  if(!validToken(code))return error('A valid email-bound beta invite is required',403);
  const id=crypto.randomUUID(),salt=rand().slice(0,32),created=time();
  const r=await run(db,"INSERT OR IGNORE INTO accounts(id,email,name,password_hash,salt,role,created,last_active,invite_id) SELECT ?,email,?,?,?,'organizer',?,?,id FROM beta_invites WHERE token_hash=? AND email=? AND used IS NULL AND expires>?",id,name,await passwordHash(password,salt,env),salt,created,created,await hash(code),email,created);
  if(!r.meta.changes)return error('Invite invalid, expired, already used or organizer already exists',403);
  await audit(db,id,'register');return signAccount(db,await get(db,'SELECT * FROM accounts WHERE id=?',id),201);
 }
 if(p==='/api/auth/login'&&post){
  const b=await body(req),email=txt(b.email,250).toLowerCase();
  if(!validEmail(email)||!validPassword(b.password))return error('Invalid email or password',401);
  if(!await allowedRate(db,'login:'+(ip||'preview')+':'+email,10))return error('Too many attempts; try again later',429);
  const a=await get(db,'SELECT * FROM accounts WHERE email=?',email),h=await passwordHash(b.password,a?.salt||'00000000000000000000000000000000',env);
  if(!a||a.suspended||!safeEqual(h,a.password_hash))return error('Invalid email or password',401);
  await run(db,'UPDATE accounts SET last_active=? WHERE id=?',time(),a.id);await audit(db,a.id,'login');return signAccount(db,a);
 }
 if(p==='/api/auth/reset'&&post){
  const b=await body(req),email=txt(b.email,250).toLowerCase(),code=txt(b.resetCode,100);
  if(!validEmail(email)||!validPassword(b.password)||!validToken(code))return error('Invalid or expired reset code',403);
  if(!await allowedRate(db,'reset:'+(ip||'preview')+':'+email,8))return error('Too many attempts; try again later',429);
  const salt=rand().slice(0,32),created=time();
  const r=await run(db,"UPDATE accounts SET password_hash=?,salt=?,session_version=session_version+1,last_active=? WHERE email=? AND suspended=0 AND EXISTS(SELECT 1 FROM account_resets WHERE account_id=accounts.id AND token_hash=? AND expires>? AND used IS NULL)",await passwordHash(b.password,salt,env),salt,created,email,await hash(code),created);
  if(!r.meta.changes)return error('Invalid or expired reset code',403);
  const a=await get(db,'SELECT id FROM accounts WHERE email=?',email);await audit(db,a.id,'password_reset');return json({ok:true});
 }
 const a=await accountActor(req,db);if(!a)return error('Sign in required',401);
 if(p==='/api/auth/me'&&read)return json({user:userPublic(a)});
 if(p==='/api/auth/logout'&&post){await run(db,'DELETE FROM account_sessions WHERE token_hash=?',await hash(accountHeader(req)));return json({ok:true});}
 if(p==='/api/account/events'&&read){
  if(a.role!=='organizer')return error('Organizer access required',403);
  const events=(await all(db,'SELECT * FROM events WHERE account_id=? AND deleted=0 ORDER BY created DESC',a.id)).map(eventPublic),free=await get(db,"SELECT id FROM events WHERE account_id=? AND plan='free' AND demo=0",a.id);
  return json({events,credits:await availableCredits(db,a.id),freeAvailable:!free});
 }
 if(p==='/api/feedback'&&post){
  const b=await body(req),category=txt(b.category,50),message=txt(b.message,2000);if(!category||!message)return error('Enter category and a message');
  if(!await allowedRate(db,'feedback:'+a.id,15,60))return error('Too many messages; try later',429);
  await run(db,'INSERT INTO beta_feedback VALUES(?,?,?,?,?)',crypto.randomUUID(),a.id,category,message,time());await audit(db,a.id,'feedback');return json({ok:true},201);
 }
 if(!p.startsWith('/api/admin/')||a.role!=='admin')return error('Admin access required',403);
 if(p==='/api/admin/invites'&&post){
  const b=await body(req),email=txt(b.email,250).toLowerCase(),plan=b.plan??'free';
  if(!validEmail(email)||!Object.hasOwn(PLANS,plan)||plan==='legacy')return error('Enter valid email and plan');
  if(await get(db,'SELECT id FROM accounts WHERE email=?',email))return error('Email already registered',409);
  const code=rand(),created=time();await db.batch([db.prepare('UPDATE beta_invites SET used=? WHERE email=? AND used IS NULL').bind(created,email),db.prepare('INSERT INTO beta_invites(id,email,token_hash,plan,expires,created) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),email,await hash(code),plan,new Date(Date.now()+14*86400000).toISOString(),created)]);
  await audit(db,a.id,'invite_created');return json({inviteCode:code,email,plan},201);
 }
 if(p==='/api/admin/messaging-credits'&&post){
  const b=await body(req),id=txt(b.eventId,50),requestId=txt(b.requestId,100),cents=b.cents;
  if(!isUuid(id)||!/^[-a-zA-Z0-9_]{16,100}$/.test(requestId)||!Number.isInteger(cents)||cents<1||cents>10000)return error('Provide an event, unique reference and 1–10,000 cents');
  const ev=await get(db,"SELECT * FROM events WHERE id=? AND demo=0 AND deleted=0 AND account_id IS NOT NULL AND plan IN ('essential','plus','pro','max')",id);
  if(!ev)return error('Credits require an active paid-plan real event');
  const r=await run(db,'INSERT OR IGNORE INTO beta_messaging_credits VALUES(?,?,?,?,?)',requestId,id,cents,time(),a.id);
  const saved=await get(db,'SELECT event_id,cents FROM beta_messaging_credits WHERE request_id=?',requestId);
  if(!saved||saved.event_id!==id||saved.cents!==cents)return error('Request reference already used',409);
  if(r.meta.changes)await audit(db,a.id,'messaging_beta_credit_granted',id);
  return json({ok:true,addonCents:await messagingGrantTotal(db,id),creditType:'complimentary_beta'},r.meta.changes?201:200);
 }
 if(p==='/api/admin/overview'&&read){
  const organizersRaw=await all(db,"SELECT * FROM accounts WHERE role='organizer' ORDER BY created DESC");
  const events=await all(db,"SELECT e.id,e.title,e.event_date,e.plan,e.closed,a.name organizerName,e.account_id,(SELECT COALESCE(SUM(1+g.companions),0) FROM guests g WHERE g.event_id=e.id AND g.state='approved') guests,(SELECT COALESCE(SUM(g.party_size),0) FROM guests g WHERE g.event_id=e.id AND g.arrived_at IS NOT NULL) checkedIn FROM events e JOIN accounts a ON a.id=e.account_id WHERE e.deleted=0 AND e.demo=0 ORDER BY e.created DESC");
  for(const e of events)e.messagingAddonCents=await messagingGrantTotal(db,e.id);
  const organizers=await Promise.all(organizersRaw.map(async o=>({...userPublic(o),credits:await availableCredits(db,o.id),events:events.filter(e=>e.account_id===o.id).length})));
  const feedback=await all(db,'SELECT f.id,f.category,f.message,f.created,a.email FROM beta_feedback f JOIN accounts a ON a.id=f.account_id ORDER BY f.created DESC LIMIT 200');
  const logs=await all(db,"SELECT b.id,b.action,b.created,COALESCE(a.name,'Legacy event') actor FROM beta_audit b LEFT JOIN accounts a ON a.id=b.account_id ORDER BY b.created DESC LIMIT 200");
  const failures=await get(db,"SELECT COUNT(*) n FROM beta_audit WHERE action='checkin_failed'");
  const today=time().slice(0,10),week=Date.now()-7*86400000,counts={organizers:organizers.length,newUsers:organizers.filter(o=>Date.parse(o.created)>=week).length,activeUsers:organizers.filter(o=>!o.suspended&&Date.parse(o.lastActive)>=week).length,events:events.length,upcoming:events.filter(e=>!e.closed&&e.event_date>=today).length,completed:events.filter(e=>!!e.closed).length,guests:events.reduce((n,e)=>n+e.guests,0),checkedIn:events.reduce((n,e)=>n+e.checkedIn,0),freeEvents:events.filter(e=>e.plan==='free').length,betaEvents:events.filter(e=>e.plan!=='free').length,failedCheckIns:failures.n,feedback:feedback.length};
  return json({counts,organizers,events,feedback,audit:logs});
 }
 const m=p.match(/^\/api\/admin\/organizers\/([a-f0-9-]+)\/(credit|suspend|reset)$/);
 if(m&&post){
  const [,id,action]=m,b=await body(req),organizer=await get(db,"SELECT * FROM accounts WHERE id=? AND role='organizer'",id);
  if(!organizer)return error('Organizer not found',404);
  if(action==='credit'){
   if(!Object.hasOwn(PLANS,b.plan)||['free','legacy'].includes(b.plan))return error('Choose a paid-plan beta credit');
   await run(db,'INSERT INTO beta_credits VALUES(?,?,?,?)',crypto.randomUUID(),id,b.plan,time());await audit(db,a.id,'credit_granted');return json({ok:true,credits:await availableCredits(db,id)});
  }
  if(action==='suspend'){
   if(typeof b.suspended!=='boolean')return error('Choose suspension state');
   await db.batch([db.prepare('UPDATE accounts SET suspended=?,session_version=session_version+1 WHERE id=?').bind(b.suspended?1:0,id),db.prepare('DELETE FROM account_sessions WHERE account_id=?').bind(id)]);
   await audit(db,a.id,b.suspended?'organizer_suspended':'organizer_restored');return json({ok:true});
  }
  const code=rand(),created=time();await db.batch([db.prepare('UPDATE account_resets SET used=? WHERE account_id=? AND used IS NULL').bind(created,id),db.prepare('INSERT INTO account_resets(id,account_id,token_hash,expires) VALUES(?,?,?,?)').bind(crypto.randomUUID(),id,await hash(code),new Date(Date.now()+86400000).toISOString())]);await audit(db,a.id,'reset_code_created');return json({resetCode:code,email:organizer.email},201);
 }
 return error('Not found',404);
}
async function auth(req,db,id){
 const ev=await get(db,'SELECT * FROM events WHERE id=? AND deleted=0',id);if(!ev)return null;
 if(ev.account_id){const owner=await get(db,'SELECT suspended FROM accounts WHERE id=?',ev.account_id);if(!owner||owner.suspended)return null;
  const a=await accountActor(req,db);if(a?.id===ev.account_id&&a.role==='organizer')return {ev,role:'owner',label:'Organizer',accountId:a.id};
 }
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');if(!validToken(token))return null;const h=await hash(token);
 if(!ev.account_id&&ev.owner_hash===h)return {ev,role:'owner',label:'Organizer'};
 const u=await get(db,'SELECT label FROM ushers WHERE event_id=? AND token_hash=? AND revoked=0',id,h);return u?{ev,role:'usher',label:u.label,accountId:ev.account_id}:null;
}
const eventPublic=e=>({id:e.id,title:e.title,event_date:e.event_date,location:e.location,closed:!!e.closed,organizer:e.organizer||'',accent:e.accent||'#5d4ff0',logo:e.logo||'',plan:planFor(e),demo:!!e.demo,capacity:capacityFor(e)});
const guestContactFields=['phone','email','preferred_channel','invitation_status','invitation_channel','invitation_at'];
const guestPublic=(g,owner)=>{const {name_key,last_operation,...v}=g;if(!owner){delete v.pass;for(const k of guestContactFields)delete v[k];}return v;};
const contactChannels=['whatsapp','sms','email'];
const invitationChannels=[...contactChannels,'copy','native'];
const blankContact={phone:'',email:'',preferred_channel:''};
function cleanContact(input,previous=blankContact){
 const result={};
 for(const k of ['phone','email','preferred_channel']){
  const raw=Object.hasOwn(input,k)?input[k]:previous[k];if(raw===null||raw===undefined||raw===''){result[k]='';continue;}
  if(typeof raw!=='string')return {error:'Use text for '+k.replace('_',' ')};
  const v=raw.trim();if(!v){result[k]='';continue;}
  if(k==='phone'){
   if(v.length>64||/[^+0-9\s().-]/.test(v))return {error:'Phone must include international country code, e.g. +12025550100'};
   const cleaned=v.replace(/[\s().-]/g,'');if(!/^\+[1-9]\d{6,14}$/.test(cleaned))return {error:'Phone must include international country code, e.g. +12025550100'};
   result[k]=cleaned;
  }else if(k==='email'){
   if(v.length>254||!/^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v))return {error:'Enter a valid email address'};
   const [local,domain]=v.split('@');if(local.length>64||local.startsWith('.')||local.endsWith('.')||local.includes('..'))return {error:'Enter a valid email address'};
   result[k]=local+'@'+domain.toLowerCase();
  }else{
   if(!contactChannels.includes(v))return {error:'Choose WhatsApp, SMS, email or no preference'};
   result[k]=v;
  }
 }
 return result;
}
async function body(req){if(Number(req.headers.get('content-length')||0)>1200000)throw Error('Upload too large'); let raw=await req.text();if(raw.length>1200000)throw Error('Upload too large');return JSON.parse(raw||'{}');}
async function handleApi(req,env){
 const db=env.DB, p=new URL(req.url).pathname, method=req.method;
 if(!db)return error('Database not configured',503);
 if(/^\/api\/(auth|admin|account)(\/|$)/.test(p)||p==='/api/feedback')return handleAccount(req,env,p,method);
 if(p==='/api/demo'&&method==='POST'){
 const b=await body(req),plan=b.plan??'pro';
 if(typeof plan!=='string'||!Object.hasOwn(PLANS,plan)||plan==='legacy')return error('Choose a valid plan');
 const ip=req.headers.get('CF-Connecting-IP');if(ip&&!await allowedRate(db,'demo:'+ip,30,60))return error('Too many samples; please try again later',429);
 const id=crypto.randomUUID(),token=rand(),title='Demo · Global welcome reception',event_date=time().slice(0,10),location='The Grand Hall, London (sample)',organizer=plan==='free'?'':'The Grand Social',accent='#5d4ff0';
 const rows=DEMO_ROWS.slice(0,6);
 const statements=[db.prepare('INSERT INTO events(id,title,event_date,location,owner_hash,closed,created,plan,demo,accent,organizer) VALUES (?,?,?,?,?,0,?,?,1,?,?)').bind(id,title,event_date,location,await hash(token),time(),plan,accent,organizer),...rows.map(g=>db.prepare('INSERT INTO guests(id,event_id,name,name_key,category,table_no,companions,pass) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,g.name,norm(g.name),plan==='free'?'Regular':g.category,plan==='free'?'':g.table,g.companions,rand()))];
 await db.batch(statements);
 return json({event:eventPublic({id,title,event_date,location,closed:false,plan,demo:true,organizer,accent}),token},201);
 }
 if(p==='/api/events'&&method==='POST'){
 const b=await body(req),demo=b.demo===true,plan=b.plan??(demo?'pro':'free');
 if(typeof plan!=='string'||!Object.hasOwn(PLANS,plan)||plan==='legacy')return error('Choose a valid plan');
 const account=demo?null:await accountActor(req,db);
 if(!demo&&(!account||account.role!=='organizer'))return error('Organizer sign in required',401);
 let title=demo?'Demo · Global welcome reception':txt(b.title);if(!title)return error('Event name is required');
 const ip=req.headers.get('CF-Connecting-IP');if(ip&&demo&&!await allowedRate(db,'demo:'+ip,30,60))return error('Too many demos; try later',429);
 let id=crypto.randomUUID(),token=rand(),event_date=demo?time().slice(0,10):txt(b.date,40),location=demo?'The Grand Hall, London (sample)':txt(b.location);
 let result;
 if(demo)result=await run(db,'INSERT INTO events(id,title,event_date,location,owner_hash,closed,created,plan,demo,accent) VALUES (?,?,?,?,?,0,?,?,1,?)',id,title,event_date,location,await hash(token),time(),plan,'#5d4ff0');
 else{
  result=await run(db,"INSERT OR IGNORE INTO events(id,title,event_date,location,owner_hash,closed,created,plan,demo,accent,account_id) SELECT ?,?,?,?,?,0,?,?,0,?,? WHERE ?='free' OR (SELECT COUNT(*) FROM beta_credits WHERE account_id=? AND plan=?)>(SELECT COUNT(*) FROM events WHERE account_id=? AND plan=? AND demo=0)",id,title,event_date,location,await hash(token),time(),plan,'#5d4ff0',account.id,plan,account.id,plan,account.id,plan);
  if(!result.meta.changes)return plan==='free'?error('Your complimentary real event has already been claimed.',409):error('An invite-only beta credit is required for this plan.',402);
  await audit(db,account.id,'event_created',id);
 }
 return json({event:eventPublic({id,title,event_date,location,closed:false,plan,demo}),...(demo?{token}:{})},201);}
 const pm=p.match(/^\/api\/pass\/([a-f0-9]{64})$/);
 if(pm&&method==='GET'){const ip=req.headers.get('CF-Connecting-IP');if(ip&&!await allowedRate(db,'pass:'+ip,180))return error('Too many pass lookups; try later',429);let row=await db.prepare("SELECT g.name,g.category,g.table_no,g.companions,g.arrived_at,g.pass,e.title,e.event_date,e.location,e.closed,e.organizer,e.accent,e.logo FROM guests g JOIN events e ON e.id=g.event_id WHERE g.pass=? AND g.state='approved' AND e.deleted=0 AND (e.account_id IS NULL OR EXISTS(SELECT 1 FROM accounts a WHERE a.id=e.account_id AND a.suspended=0))").bind(pm[1]).first();return row?json(row):error('Pass not found',404);}
 const m=p.match(/^\/api\/events\/([0-9a-f-]+)(?:\/(.*))?$/);if(!m)return error('Not found',404);
 let [,id,action='']=m;const a=await auth(req,db,id);if(!a)return error('Invalid or expired access link',401);const owner=a.role==='owner';
 if(method==='GET'&&!action){const rows=(await db.prepare('SELECT * FROM guests WHERE event_id=? ORDER BY name COLLATE NOCASE').bind(id).all()).results;const ushers=owner?(await db.prepare('SELECT id,label,revoked FROM ushers WHERE event_id=? ORDER BY label').bind(id).all()).results:[];
 return json({event:eventPublic(a.ev),role:a.role,usher:a.label,guests:rows.map(g=>guestPublic(g,owner)),ushers});}
 if(action==='messaging'&&method==='GET')return owner?json(await messagingSummary(db,a.ev,env)):error('Organizer access required',403);
 if(action==='email-preview'&&method==='POST'){if(!owner)return error('Organizer access required',403);if(a.ev.closed)return error('Event is closed',409);const v=await emailPreview(db,a.ev,await body(req),env);if(v.error)return error(v.error);return json({...v,eligible:v.eligible.map(({id,name,email})=>({id,name,email}))});}
 if(action==='email-send'&&method==='POST'){if(!owner)return error('Organizer access required',403);if(a.ev.closed)return error('Event is closed',409);return sendEmailBatch(db,a.ev,await body(req),env);}
 if(action==='messaging/send'&&method==='POST')return owner?error('Live invitation sending is disabled until provider verification',503):error('Organizer access required',403);
 if(method==='GET'&&['offline-roster','offline'].includes(action)){
  if(a.ev.closed)return error('Event is closed',409);
  const rows=(await db.prepare("SELECT id,name,category,table_no,companions,state,arrived_at,arrived_by,party_size,pass FROM guests WHERE event_id=? AND state='approved' ORDER BY name COLLATE NOCASE").bind(id).all()).results;
  const guests=await Promise.all(rows.map(async ({pass,...g})=>({...g,pass_hash:await hash(pass)})));
  // Do not disclose logo payloads, owner tokens, raw guest codes, contact
  // details or pending walk-ins in a device's offline copy.
  const {logo,...event}=eventPublic(a.ev);
  return json({event,role:a.role,usher:a.label,guests,expires_at:new Date(Date.now()+24*60*60*1000).toISOString()});
 }
 if(!['POST','DELETE'].includes(method))return error('Method not allowed',405);
 if(a.ev.closed&&!['reopen','delete'].includes(action))return error('Event is closed',409);
 const b=await body(req),free=planFor(a.ev)==='free',capacity=capacityFor(a.ev);
 if(action==='delete'&&owner&&a.ev.account_id){await db.batch([db.prepare('DELETE FROM checkin_operations WHERE event_id=?').bind(id),db.prepare('DELETE FROM email_batch_items WHERE event_id=?').bind(id),db.prepare('DELETE FROM guests WHERE event_id=?').bind(id),db.prepare('DELETE FROM ushers WHERE event_id=?').bind(id),db.prepare("UPDATE events SET deleted=1,closed=1,title='Deleted event',event_date='',location='',organizer='',logo='' WHERE id=?").bind(id)]);await audit(db,a.ev.account_id,'event_deleted',id);return json({ok:true});}
 if(action==='brand'&&owner){
 if(free)return error('Custom event branding is included with paid plans',403);
 let accent=txt(b.accent,7), organizer=txt(b.organizer,100), logo=String(b.logo||'');
 if(!/^#[0-9a-f]{6}$/i.test(accent))return error('Choose a valid brand colour');
 if(logo.length>200000|| (logo&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)))return error('Only small PNG, JPG and WebP logos are accepted');
 await db.prepare('UPDATE events SET organizer=?,accent=?,logo=? WHERE id=?').bind(organizer,accent,logo,id).run();return json({ok:true});
 }
 if(action==='guest-contact'&&owner){
 if(a.ev.demo)return error('Demo guests use fictional contacts only',403);
 const g=await get(db,'SELECT * FROM guests WHERE event_id=? AND id=?',id,txt(b.guest));if(!g)return error('Guest not found',404);
 const c=cleanContact(b,g);if(c.error)return error(c.error);
 const changed=g.phone!==c.phone||g.email!==c.email;
 await run(db,"UPDATE guests SET phone=?,email=?,preferred_channel=?,invitation_status=CASE WHEN ?=1 THEN 'not_shared' ELSE invitation_status END,invitation_channel=CASE WHEN ?=1 THEN '' ELSE invitation_channel END,invitation_at=CASE WHEN ?=1 THEN NULL ELSE invitation_at END WHERE event_id=? AND id=?",c.phone,c.email,c.preferred_channel,changed?1:0,changed?1:0,changed?1:0,id,g.id);
 return json({ok:true,guest:guestPublic(await get(db,'SELECT * FROM guests WHERE event_id=? AND id=?',id,g.id),true)});
 }
 if(action==='invitation'&&owner){
 const status=b.status,channel=status==='not_shared'?'':b.channel;
 if(free&&!['','copy','email','whatsapp'].includes(channel))return error('Free events support individual WhatsApp, email and copy sharing only',403);
 if(!['not_shared','opened','marked_sent'].includes(status)||!((status==='not_shared'&&channel==='')||invitationChannels.includes(channel)))return error('Invalid sharing status or channel');
 const g=await get(db,"SELECT * FROM guests WHERE event_id=? AND id=? AND state='approved'",id,txt(b.guest));if(!g)return error('Approved guest not found',404);
 await run(db,"UPDATE guests SET invitation_status=?,invitation_channel=?,invitation_at=? WHERE event_id=? AND id=? AND (?!='opened' OR invitation_status!='marked_sent')",status,channel,status==='not_shared'?null:time(),id,g.id,status);
 return json({ok:true,guest:guestPublic(await get(db,'SELECT * FROM guests WHERE event_id=? AND id=?',id,g.id),true)});
 }
 if(action==='import'&&owner){
 if(!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>200)return error('Import 1–200 guests at once');
 const requested=b.rows.filter(x=>x&&txt(x.name));
 const source=a.ev.demo?requested.map(x=>demoRows.get(norm(txt(x.name)))).filter(Boolean):requested;
 const rows=[];
 for(let i=0;i<source.length;i++){
  const x=source[i],c=a.ev.demo?blankContact:cleanContact(x);if(c.error)return error('Guest row '+(i+1)+': '+c.error);
  rows.push({name:txt(x.name),category:free?'Regular':txt(x.category,40)||'Regular',table:free?'':txt(x.table,30),companions:Math.max(0,Math.min(20,Math.trunc(Number(x.companions)||0))),...c});
 }
 let newCount=0, skipped=b.rows.length-rows.length;
 for(let from=0;from<rows.length;from+=50){const batch=rows.slice(from,from+50).map(g=>db.prepare('INSERT OR IGNORE INTO guests (id,event_id,name,name_key,category,table_no,companions,pass,phone,email,preferred_channel) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE '+occupiedSeatsSql+'+?<=?').bind(crypto.randomUUID(),id,g.name,norm(g.name),g.category,g.table,g.companions,rand(),g.phone,g.email,g.preferred_channel,id,1+g.companions,capacity));if(batch.length){const results=await db.batch(batch);for(let x of results){newCount+=x.meta.changes;skipped+=1-x.meta.changes;}}}return json({added:newCount,skipped});}
 if(action==='usher'&&owner){if(free)return error('Additional check-in staff are included with paid plans',403);let label=txt(b.label,60);if(!label)return error('Give this usher a name or entrance');let token=rand();await db.prepare('INSERT INTO ushers VALUES (?,?,?,?,0)').bind(crypto.randomUUID(),id,label,await hash(token)).run();return json({token,label});}
 if(action==='revoke'&&owner){await db.prepare('UPDATE ushers SET revoked=1 WHERE event_id=? AND id=?').bind(id,txt(b.id)).run();return json({ok:true});}
 if(action==='lookup'){let key=txt(b.code,300);if(key.includes('#pass='))key=key.split('#pass=')[1];if(!/^[a-f0-9]{64}$/.test(key))return error('Pass not recognized',404);let g=await db.prepare("SELECT * FROM guests WHERE event_id=? AND pass=? AND state='approved'").bind(id,key).first();return g?json(guestPublic(g,owner)):error('Guest not found for this event',404);}
 if(action==='checkin'){
 let g=await db.prepare("SELECT * FROM guests WHERE event_id=? AND id=? AND state='approved'").bind(id,txt(b.guest)).first();if(!g){if(a.ev.account_id)await audit(db,a.ev.account_id,'checkin_failed',id);return error('Guest not found or not approved',404);}
 let party=Number(b.party);if(!Number.isInteger(party)||party<1||party>g.companions+1){if(a.ev.account_id)await audit(db,a.ev.account_id,'checkin_failed',id);return error('Party size exceeds this guest’s allowance');}
 const operation=b.operation_id??null;
 if(operation!==null&&(typeof operation!=='string'||!isUuid(operation)))return error('Invalid offline operation identifier');
 let ts=time();
 const supplied=b.occurred_at??b.client_at;
 if(operation!==null&&supplied!==undefined){
  const parsed=Date.parse(supplied);
  // Client time is informational. Delayed synchronization is permitted for
  // seven days; stale/invalid operation records are retained for review.
  if(typeof supplied!=='string'||!Number.isFinite(parsed)||parsed>Date.now()+5*60*1000||parsed<Date.now()-7*24*60*60*1000)return error('Offline check-in timestamp is invalid or too old',409);
  ts=new Date(parsed).toISOString();
 }
 // The conditional update and its trigger write the check-in and its
 // operation receipt atomically, so a timed-out response can be retried.
 const change=await db.prepare("UPDATE guests SET arrived_at=?,arrived_by=?,party_size=?,last_operation=? WHERE id=? AND event_id=? AND arrived_at IS NULL AND state='approved' AND EXISTS (SELECT 1 FROM events WHERE id=? AND closed=0) AND NOT EXISTS (SELECT 1 FROM checkin_operations WHERE event_id=? AND operation_id=?)").bind(ts,a.label,party,operation,g.id,id,id,id,operation).run();
 const updated=await db.prepare('SELECT * FROM guests WHERE id=?').bind(g.id).first();
 if(change.meta.changes)return json({status:'admitted',guest:guestPublic(updated,owner)});
 if(operation){
  const receipt=await db.prepare('SELECT * FROM checkin_operations WHERE event_id=? AND operation_id=?').bind(id,operation).first();
  if(receipt){
   if(receipt.guest_id===g.id&&receipt.party_size===party&&updated.last_operation===operation&&updated.arrived_at)return json({status:'replayed',guest:guestPublic(updated,owner)});
   return json({status:'conflict',error:'Check-in operation was already processed or subsequently reversed',guest:guestPublic(updated,owner)},409);
  }
 }
 if(a.ev.account_id)await audit(db,a.ev.account_id,'checkin_failed',id);
 if(!updated.arrived_at)return error('Admission no longer allowed',409);
 return json({status:'duplicate',guest:guestPublic(updated,owner)},409);}
 if(action==='walkin'){let n=txt(b.name);if(!n)return error('Enter a name');if(a.ev.demo){if(norm(n)!==norm(DEMO_WALKIN))return error('Practice events use the fictional walk-in Alex Morgan only',403);n=DEMO_WALKIN;}let guest=crypto.randomUUID();let result=await db.prepare('INSERT OR IGNORE INTO guests(id,event_id,name,name_key,category,table_no,companions,pass,state) SELECT ?,?,?,?,?,?,?,?,? WHERE '+occupiedSeatsSql+'+1<=?').bind(guest,id,n,norm(n),'Walk-in','',0,rand(),'pending',id,capacity).run();return result.meta.changes?json({pending:true}):error('Guest already exists or event limit reached',409);}
 if(action==='approve'&&owner){await db.prepare("UPDATE guests SET state=? WHERE event_id=? AND id=? AND state='pending'").bind(b.accept?'approved':'declined',id,txt(b.guest)).run();return json({ok:true});}
 if(action==='undo'&&owner){await db.prepare('UPDATE guests SET arrived_at=NULL,arrived_by=NULL,party_size=NULL,last_operation=NULL WHERE event_id=? AND id=?').bind(id,txt(b.guest)).run();return json({ok:true});}
 if((action==='close'||action==='reopen')&&owner){await db.prepare('UPDATE events SET closed=? WHERE id=?').bind(action==='close'?1:0,id).run();return json({ok:true});}
 return error('Not authorized for this action',403);
}
