// Reject extra fields, do not log bodies, addresses, headers or raw IDs.
const event = /^\{"id":"([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})"\}$/;
const status = code => new Response(null,{status:code,headers:{'Cache-Control':'no-store'}});
export default {
  async fetch(req,env) {
    const url=new URL(req.url);
    if (url.search) return status(400);
    try {
      if (req.method==='GET' && url.pathname==='/v1/summary') {
        const row=await env.DB.prepare('SELECT total,updated FROM totals WHERE id=1').first();
        return Response.json(row,{headers:{'Cache-Control':'no-store'}});
      }
      if (url.pathname!=='/v1/success') return status(404);
      if (req.method!=='POST') return status(405);
      if (req.headers.get('Content-Type')!=='application/json' || req.headers.has('Origin') ||
          req.headers.has('Content-Encoding')) return status(415);
      if(req.headers.has('Content-Length') && req.headers.get('Content-Length')!=='45')return status(400);
      const reader=req.body?.getReader();
      if(!reader) return status(400);
      const data=new Uint8Array(45);
      let n=0;
      while(true){
        const {done,value}=await reader.read();
        if(done) break;
        if(n+value.length>45){await reader.cancel();return status(413);}
        data.set(value,n); n+=value.length;
      }
      if(n!==45 || !event.test(new TextDecoder().decode(data)))return status(400);
      const hash=await crypto.subtle.digest('SHA-256',data);
      const key=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      // SQLite serializes the insert and its counter trigger. Cap new rows per UTC day.
      const result=await env.DB.prepare(
        'INSERT OR IGNORE INTO events(digest,created) SELECT ?,unixepoch() FROM totals WHERE id=1 AND (daily<3000 OR updated/86400<>unixepoch()/86400)'
      ).bind(key).run();
      if((result.meta?.changes ?? result.changes)===0 &&
        !await env.DB.prepare('SELECT 1 FROM events WHERE digest=?').bind(key).first())return status(429);
      return status(204);
    } catch {return status(503);}
  },
  async scheduled(_,env) {
    await env.DB.prepare('DELETE FROM events WHERE created < unixepoch()-2592000').run();
  }
};
