// Marketing examples only. No operational guest data is accessed by the slider.
const HERO_SCENES=[
 {src:'entrance',label:'Guest arrival',alt:'A welcoming host scanning the digital invitation of a guest at an elegant event entrance.',heading:'Guest checked in',detail:'Maya Chen · VIP · Table 1',metric:'214 / 300 arrived',progress:71,caption:'London summer reception',tag:'One smooth entrance',icon:'check',position:'92% 50%'},
 {src:'organizer',label:'Organizer dashboard',alt:'An over-the-shoulder view of an organizer monitoring attendance on her laptop’s interior display at a conference reception.',heading:'Live attendance',detail:'Check-in dashboard · All entrances',metric:'382 / 500 arrived',progress:76,caption:'Toronto business conference',tag:'Stay in control',icon:'chart',position:'66% 50%'},
 {src:'gala',label:'Gala welcome',alt:'Black American and white guests arriving together at a sophisticated gala and greeting a welcoming event host.',heading:'Welcome every guest',detail:'QR pass or name · No guest account',metric:'486 / 650 arrived',progress:75,caption:'New York evening gala',tag:'Make arrivals memorable',icon:'check',position:'94% 50%'}
];
const HERO_ICONS={
 check:'<svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M6 13.5l4.8 4.6L20 8.6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 chart:'<svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M5 20V7M5 20H21M10 16v-5m5 5V7m5 9v-9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
 prev:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m15 6-6 6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 next:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m9 6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
function heroSliderMarkup(){
 return `<figure class="hero-entrance hero-slider" id="heroSlider" aria-label="GuestEntryList in action" aria-roledescription="carousel">
 ${HERO_SCENES.map((s,i)=>`<div class="hero-scene${i===0?' is-current':''}" role="group" aria-roledescription="slide" aria-label="${i+1} of 3: ${s.label}" aria-hidden="${i!==0}"><img class="entrance-photo" src="/assets/${s.src}-campaign-v2.webp" width="1440" height="960" alt="${s.alt}" fetchpriority="${i===0?'high':'low'}" style="object-position:${s.position}"><div class="entrance-shade" aria-hidden="true"></div><div class="entrance-flag"><span></span> SAMPLE EVENT</div><div class="entrance-check" aria-label="Sample event status"><div class="entrance-success">${HERO_ICONS[s.icon]}</div><div class="entrance-check-copy"><strong>${s.heading}</strong><span>${s.detail}</span><div class="entrance-check-meta"><span class="entrance-progress" aria-hidden="true"><i style="width:${s.progress}%"></i></span><span>${s.metric}</span></div></div></div><div class="hero-caption">${s.caption} <span>·</span> ${s.tag}</div></div>`).join('')}
 <div class="slider-tools" role="group" aria-label="Slideshow controls">
 <button type="button" class="slider-arrow" data-prev aria-label="Previous scene">${HERO_ICONS.prev}</button>
 <div class="slider-dots">${HERO_SCENES.map((s,i)=>`<button type="button" class="slider-dot${i===0?' is-current':''}" data-scene-button="${i}" aria-label="Show ${s.label}" aria-pressed="${i===0}"><span></span></button>`).join('')}</div>
 <button type="button" class="slider-arrow" data-next aria-label="Next scene">${HERO_ICONS.next}</button>
 <button type="button" class="slider-pause" data-pause aria-label="Pause slideshow"><span aria-hidden="true">Ⅱ</span></button>
 </div><span class="visually-hidden" data-slide-status aria-live="polite"></span></figure>`;
}
let gelSliderCleanup=null;
function mountHeroSlider(){
 if(gelSliderCleanup)gelSliderCleanup();
 const root=document.getElementById('heroSlider');
 if(!root)return;
 const slides=[...root.querySelectorAll('.hero-scene')], dots=[...root.querySelectorAll('[data-scene-button]')], pause=root.querySelector('[data-pause]'), status=root.querySelector('[data-slide-status]');
 let idx=0,timer,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,hover=false,focused=false,touchX=null;
 function setPause(v){paused=v;pause.setAttribute('aria-label',paused?'Play slideshow':'Pause slideshow');pause.firstElementChild.textContent=paused?'▶':'Ⅱ'}
 function show(n,announce=false){
  idx=(n+slides.length)%slides.length;
  slides.forEach((s,i)=>{s.classList.toggle('is-current',i===idx);s.setAttribute('aria-hidden',String(i!==idx))});
  dots.forEach((s,i)=>{s.classList.toggle('is-current',i===idx);s.setAttribute('aria-pressed',String(i===idx))});
  if(announce)status.textContent='Scene '+(idx+1)+' of '+slides.length+': '+HERO_SCENES[idx].label;
 }
 function manual(n){setPause(true);show(n,true)}
 root.querySelector('[data-prev]').onclick=()=>manual(idx-1);
 root.querySelector('[data-next]').onclick=()=>manual(idx+1);
 dots.forEach((b,i)=>b.onclick=()=>manual(i));
 pause.onclick=()=>setPause(!paused);
 root.addEventListener('mouseenter',()=>{hover=true});root.addEventListener('mouseleave',()=>{hover=false});
 root.addEventListener('focusin',()=>{focused=true});root.addEventListener('focusout',e=>{focused=root.contains(e.relatedTarget)});
 root.addEventListener('touchstart',e=>{touchX=e.changedTouches[0].clientX},{passive:true});
 root.addEventListener('touchend',e=>{if(touchX===null)return;const dx=e.changedTouches[0].clientX-touchX;touchX=null;if(Math.abs(dx)>55)manual(idx+(dx<0?1:-1))},{passive:true});
 setPause(paused);
 timer=setInterval(()=>{if(!root.isConnected){clearInterval(timer);return}if(!paused&&!hover&&!focused&&!document.hidden)show(idx+1);},6500);
 gelSliderCleanup=()=>{clearInterval(timer);gelSliderCleanup=null};
}
