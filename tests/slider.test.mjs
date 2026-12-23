import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import app from '../worker/index.js';
const ctx=vm.createContext({});
vm.runInContext(readFileSync('worker/slider.js','utf8'),ctx);
const html=vm.runInContext('heroSliderMarkup()',ctx);
assert.match(html,/entrance-campaign-v2\.webp/);
assert.match(html,/organizer-campaign-v2\.webp/);
assert.match(html,/gala-campaign-v2\.webp/);
assert.match(html,/Guest checked in/);
assert.match(html,/Live attendance/);
assert.match(html,/Welcome every guest/);
assert.match(html,/Pause slideshow/);
assert.match(html,/Previous scene/);
assert.match(html,/Next scene/);
assert.equal((html.match(/data-scene-button=/g)||[]).length,3);
for(const file of ['entrance','organizer','gala']){
 const r=await app.fetch(new Request('https://test.local/assets/'+file+'-campaign-v2.webp'),{});
 assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/webp');
 const b=new Uint8Array(await r.arrayBuffer());assert.equal(new TextDecoder().decode(b.slice(8,12)),'WEBP');assert.ok(b.length>20000&&b.length<450000);
}
assert.match(readFileSync('worker/page.html','utf8'),/app-v18\.js/);
assert.match(readFileSync('worker/sw.js','utf8'),/app-v18\.js/);
assert.match(readFileSync('worker/sw.js','utf8'),/assets\/slider-v9\.js/);
console.log('PASS: three distinct hero scenes, accessible controls and optimized image routes.');
