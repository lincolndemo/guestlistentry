// Public pricing display; purchases are deliberately disabled until billing is configured.
const GUEST_PLANS = Object.freeze([
  {name:'Free',id:'free',capacity:25,price:0,description:'Try one real gathering.',features:['First real event','Standard guest passes','One check-in operator']},
  {name:'Essential',id:'essential',capacity:150,price:9,description:'Private parties & workshops.',features:['Your event branding','QR passes & door team','Guest categories and tables']},
  {name:'Plus',id:'plus',capacity:500,price:19,description:'Weddings & celebrations.',features:['All Essential features','Multiple check-in staff','Live attendance and exports']},
  {name:'Pro',id:'pro',capacity:2000,price:39,description:'Conferences & galas.',features:['All Plus features','Larger guest roster','Multiple entrances']},
  {name:'Max',id:'max',capacity:5000,price:79,description:'Large-scale events.',features:['All Pro features','Up to 5,000 guests','Large-event capacity preview']},
  {name:'Enterprise',id:'enterprise',capacity:null,price:null,description:'For the largest gatherings.',features:['Above 5,000 guests','Capacity scoped to the event','Custom quotation']}
]);
function pricingMarkup() {
  return `<section class="gel-pricing" id="pricing" aria-labelledby="pricing-title">
    <div class="price-heading"><div><span class="pill">Transparent pricing · USD</span>
    <h2 id="pricing-title">One event. One price.</h2><p>One-time per event. No monthly subscription. No account or charge for guests.</p></div>
    <p class="price-side">All plans include QR and name check-in, manual entry, pasted lists, Excel/CSV import, attendance tracking and offline check-in when prepared in advance.</p></div>
    <div class="price-grid">${GUEST_PLANS.map(p=>`
    <article class="price-card ${p.id==='plus'?'price-featured':''}">
      <div class="price-head"><h3>${p.name}</h3>${p.id==='plus'?'<span class="price-label">Recommended</span>':''}</div>
      <p>${p.description}</p><div class="price-amount">${p.price===null?'Custom':'$'+p.price}<span>${p.price===null?'':' / event'}</span></div>
      <div class="price-cap">${p.capacity===null?'Above 5,000 guests':'Up to '+p.capacity.toLocaleString('en-US')+' guests'}</div>
      <ul>${p.features.map(f=>'<li>'+f+'</li>').join('')+(p.id==='free'?'<li>Individual WhatsApp &amp; email sharing</li><li>25 bulk email invitations (provider pending)</li>':p.capacity?'<li>Bulk email to guest capacity (planned)</li><li>WhatsApp allowance (planned)</li><li>SMS via prepaid credits (planned)</li>':'')}</ul>
      ${p.id==='free'?'<button class="alt" data-free-event>Start your free event</button>':p.id==='enterprise'?'<button class="alt" disabled>Quotation at launch</button>':`<button class="${p.id==='plus'?'':'alt'}" data-preview-plan="${p.id}">Try ${p.name} demo</button>`}
    </article>`).join('')}</div>
    <div class="price-fine"><strong>Try without commitment.</strong> One free first real event per organizer; unlimited fictional practice events. Upgrade by paying the difference when billing launches. Beta: paid-plan demos use sample data; approved organizers may use complimentary credits. Messaging allowances are planned: free includes individual WhatsApp and email sharing, plus 25 bulk email invitations (provider pending), paid includes email up to capacity and capped WhatsApp, with prepaid SMS credits. No live checkout or automated sending yet. Organizer accounts are invitation-only during beta; real-device Max capacity verification is still pending.</div>
  </section>`;
}
function renderPricing() {
  const root=document.getElementById('app');
  if (!root || root.querySelector('#pricing')) return;
  const footer=root.querySelector('#pricingAnchor')||root.querySelector('.footer');
  if(footer) footer.insertAdjacentHTML('beforebegin',pricingMarkup());
  else root.insertAdjacentHTML('beforeend',pricingMarkup());
  root.querySelector('[data-free-event]').onclick=()=>create(false);
  root.querySelectorAll('[data-preview-plan]').forEach(b=>b.onclick=()=>create(true,b.dataset.previewPlan));
}
if(typeof document!=='undefined') document.getElementById('pricingNav')?.addEventListener('click',()=>{
  const go=()=>document.getElementById('pricing')?.scrollIntoView({behavior:'smooth',block:'start'});
  if(location.hash){location.hash='';setTimeout(go,80)}else go();
});
// A useful event wrap-up, calculated solely from the organizer's existing attendance records.
function showAdvancedReport(){
  if(!data || data.role!=='owner' || data.event.plan==='free') return;
  const approved=data.guests.filter(g=>g.state==='approved');
  const admitted=approved.filter(g=>g.arrived_at);
  const head=g=>g.companions+1;
  const total=approved.reduce((s,g)=>s+head(g),0);
  const arrived=admitted.reduce((s,g)=>s+(g.party_size||1),0);
  const categories=Object.create(null), operators=Object.create(null), times=Object.create(null);
  for(const g of approved){
    const k=g.category||'Regular';
    categories[k]??={expected:0,arrived:0};
    categories[k].expected+=head(g);
    if(g.arrived_at){
      categories[k].arrived+=g.party_size||1;
      const label=g.arrived_by||'Organizer';operators[label]=(operators[label]||0)+(g.party_size||1);
      const t=new Date(g.arrived_at);if(Number.isFinite(t.getTime())){t.setUTCMinutes(Math.floor(t.getUTCMinutes()/15)*15,0,0);const key=t.toISOString();times[key]=(times[key]||0)+(g.party_size||1);}
    }
  }
  const peak=Object.entries(times).sort((a,b)=>b[1]-a[1])[0];
  const renderGroups=(g)=>Object.entries(g).sort((a,b)=>b[1].arrived-a[1].arrived).map(([name,n])=>'<div class="line"><span>'+esc(name)+'</span><strong>'+n.arrived+' / '+n.expected+'</strong></div>').join('')||'<p>No guests yet.</p>';
  showModal('<span class="pill">Organizer report</span><h2 style="margin-top:12px">Attendance overview</h2><div class="stats"><div class="stat"><span>Arrival rate</span><strong>'+Math.round(total?100*arrived/total:0)+'%</strong></div><div class="stat"><span>People arrived</span><strong>'+arrived+'</strong></div><div class="stat"><span>Unarrived seats</span><strong>'+Math.max(0,total-arrived)+'</strong></div></div><h3>By guest category</h3>'+renderGroups(categories)+'<h3 style="margin-top:20px">Check-ins by operator</h3>'+(Object.entries(operators).sort((a,b)=>b[1]-a[1]).map(([label,count])=>'<div class="line"><span>'+esc(label)+'</span><strong>'+count+'</strong></div>').join('')||'<p>No admissions yet.</p>')+'<h3 style="margin-top:20px">Busiest 15-minute window</h3><p>'+(peak?esc(new Date(peak[0]).toLocaleString())+' · '+peak[1]+' people':'No admissions yet.')+'</p><button id="reportcsv" class="alt">Download attendance CSV</button>');
  document.getElementById('reportcsv').onclick=exportCSV;
}
