// Local, event-specific scanner state. Never cache authentication tokens or raw pass codes.
(() => {
  const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const key = async (eventId,token) => eventId+':'+await hash(token);
  const valid = s => !!s?.roster && Date.parse(s.roster.expires_at)>Date.now() && !s.roster.event.closed;
  const blank = () => ({roster:null,pending:[],conflicts:[]});
  function clean(s) {
    if(!s) return blank();
    if(s.roster && !valid(s)) return {...s,roster:null};
    return s;
  }
  function withRoster(s,roster) {
    if(!roster || typeof roster.expires_at!=='string' || !Array.isArray(roster.guests)) throw Error('The server did not return a valid offline roster.');
    const {id,title,event_date,location,closed,plan,demo,capacity}=roster.event;
    const safe={event:{id,title,event_date,location,closed,plan,demo,capacity},role:roster.role,usher:roster.usher,expires_at:roster.expires_at,guests:roster.guests.map(({id,name,category,table_no,companions,arrived_at,arrived_by,party_size,pass_hash})=>({id,name,category,table_no,companions,arrived_at,arrived_by,party_size,pass_hash,state:'approved'}))};
    return clean({...clean(s),roster:safe});
  }
  function project(s) {
    if (!valid(s)) return null;
    const pending=new Map(s.pending.map(op=>[op.guest,op]));
    return {...s.roster,ushers:[],guests:s.roster.guests.map(g=>{
      const op=pending.get(g.id);
      if(!op || g.arrived_at) return g;
      return {...g,arrived_at:op.occurred_at,arrived_by:'This device (pending sync)',party_size:op.party,local_pending:true};
    })};
  }
  async function lookup(s,code) {
    let p=String(code||'').trim(); if(p.includes('#pass=')) p=p.split('#pass=')[1];
    if(!/^[a-f0-9]{64}$/.test(p)||!valid(s)) return null;
    const target=await hash(p);
    return project(s).guests.find(g=>g.pass_hash===target)||null;
  }
  function addAdmission(s,id,party,operation_id,occurred_at) {
    if(!valid(s)) throw Error('Offline guest list has expired or has not been prepared. Reconnect to continue.');
    const g=project(s).guests.find(x=>x.id===id);
    if(!g) throw Error('Guest not found in the downloaded list. Reconnect for updates.');
    if(s.conflicts.some(x=>x.guest===id))throw Error('This guest has a check-in conflict. Review with the organizer before attempting admission.');
    if(g.arrived_at) throw Error('Already checked in on this device or in the downloaded list.');
    if(!Number.isInteger(party)||party<1||party>g.companions+1) throw Error('Party size exceeds the guest’s allowance.');
    const op={guest:id,party,operation_id,occurred_at};
    return {state:{...s,pending:[...s.pending,op]},op};
  }
  function settle(s,id,result) {
    const op=s.pending.find(x=>x.operation_id===id);
    if(!op) return s;
    if(!['admitted','replayed','duplicate','conflict'].includes(result.status)) throw Error('The server has not accepted this operation.');
    const conflict=['duplicate','conflict'].includes(result.status);
    const guests=s.roster?.guests.map(g=>g.id===op.guest?(result.status==='conflict'?(result.guest?{...g,arrived_at:result.guest.arrived_at,arrived_by:result.guest.arrived_by,party_size:result.guest.party_size}:g):{...g,arrived_at:result.guest?.arrived_at||op.occurred_at,arrived_by:result.guest?.arrived_by||'Synced',party_size:result.guest?.party_size||op.party}):g);
    return {...s,roster:s.roster?{...s.roster,guests}:null,pending:s.pending.filter(x=>x.operation_id!==id),conflicts:conflict?[...s.conflicts,{guest:op.guest,operation_id:id,occurred_at:op.occurred_at,reason:result.error||'Another device admitted the guest first'}]:s.conflicts};
  }
  let openPromise;
  const db = () => openPromise ||= new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('Offline storage is unavailable on this device.'));return;}
    const req=indexedDB.open('gel-offline-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('events');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{openPromise=null;reject(req.error||Error('Offline storage unavailable'));};
    req.onblocked=()=>{openPromise=null;reject(Error('Close other event tabs and try again.'));};
  });
  async function mutate(k,fn) {
    let storeDB=await db();
    return new Promise((resolve,reject)=>{
      const tx=storeDB.transaction('events','readwrite'), table=tx.objectStore('events'), req=table.get(k);
      let result;
      req.onsuccess=()=>{
        try{result=fn(clean(req.result));if(result===null)table.delete(k);else table.put(result,k);}
        catch(e){tx.abort();reject(e);}
      };
      tx.oncomplete=()=>resolve(result);
      tx.onerror=()=>reject(tx.error||Error('Could not save offline check-in.'));
      tx.onabort=()=>reject(tx.error||Error('Offline operation canceled.'));
    });
  }
  async function purgeExpired(){
    let storeDB=await db();
    return new Promise((resolve,reject)=>{
      const tx=storeDB.transaction('events','readwrite'), table=tx.objectStore('events'), req=table.openCursor();
      req.onsuccess=()=>{let c=req.result;if(!c)return;let s=clean(c.value);if(!s.roster&&!s.pending.length&&!s.conflicts.length)c.delete();else if(c.value.roster&&!s.roster)c.update(s);c.continue();};
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
    });
  }
  globalThis.GELoffline={hash,key,withRoster,valid,project,lookup,addAdmission,settle,clean,mutate,read:k=>mutate(k,s=>s),purgeExpired};
})();
