const reply=(status,ok=false)=>Response.json({ok},{status,headers:{'Cache-Control':'no-store'}});
async function digest(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('')}
export async function contact(request,db){
 if(request.method!=='POST')return reply(405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return reply(403);
 if(Number(request.headers.get('content-length'))>16384)return reply(413);
 let data; try{let bytes=0,text='',reader=request.body.getReader(),decoder=new TextDecoder(); for(;;){let {done,value}=await reader.read();if(done)break;if((bytes+=value.length)>16384){await reader.cancel();return reply(413)}text+=decoder.decode(value,{stream:true})}data=JSON.parse(text+decoder.decode())}catch{return reply(400)}
 if (typeof data?.email !== "string" || typeof data?.message !== "string") return reply(400);
 const email=data.email.trim(),message=data.message.trim(); if(!email||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!message||message.length>4000)return reply(400);
 const visitor=await digest((request.headers.get('CF-Connecting-IP')||'local')+new Date().toISOString().slice(0,10)),key=request.headers.get('Idempotency-Key'),hash=key?await digest(visitor+':'+key):null,body=await digest(JSON.stringify([email,message]));
 try{const cutoff=new Date(Date.now()-3600000).toISOString(); const insert=await db.prepare('INSERT OR IGNORE INTO shipsite_contact_messages(id,email,message,created_at,request_key_hash,request_digest,visitor_hash) SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM shipsite_contact_messages WHERE created_at>? AND visitor_hash=?)<3 AND (SELECT count(*) FROM shipsite_contact_messages WHERE created_at>?)<300').bind(crypto.randomUUID(),email,message,new Date().toISOString(),hash,body,visitor,cutoff,visitor,cutoff).run();if(insert.meta.changes)return reply(200,true);if(hash){let old=await db.prepare('SELECT request_digest FROM shipsite_contact_messages WHERE request_key_hash=?').bind(hash).first();if(old)return old.request_digest===body?reply(200,true):reply(409)}return reply(429)}catch{return reply(503)}
}
