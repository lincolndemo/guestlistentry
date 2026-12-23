import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import app from '../worker/index.js';
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;'+readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync('drizzle/'+x,'utf8')).join('\n'));
class DB{
 prepare(s){const result=(...args)=>({first:async()=>sql.prepare(s).get(...args)||null,all:async()=>({results:sql.prepare(s).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(s).run(...args).changes)}})});return {bind:(...args)=>result(...args)}}
 async batch(items){sql.exec('BEGIN');try{let out=[];for(let i of items)out.push(await i.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}
}

const db=new DB();const port=Number(process.env.PORT||3000);
http.createServer(async(req,res)=>{try{if(req.url.startsWith('/api/')&&existsSync('tests/.simulate-outage')){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'Simulated preview outage'}));return;}let chunks=[];for await(const c of req)chunks.push(c);const request=new Request('http://localhost:'+port+req.url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});let r=await app.fetch(request,{DB:db,PASSWORD_PEPPER:'local-test-only-pepper-not-for-production-use-00000000000000000000',ADMIN_SETUP_TOKEN:"local-preview-only-admin-setup-code"});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch(e){res.statusCode=500;res.end('Preview error')}}).listen(port,'0.0.0.0',()=>console.log('Preview listening on',port));
