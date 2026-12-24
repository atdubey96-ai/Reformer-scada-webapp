/* Single writer for the shared ledger. Never enqueue this key in the generic upsert queue. */
(function(H){
  "use strict";
  var retries=4, wait=5000, url="/api/sb/rest/v1/app_settings", rpc="/api/sb/rest/v1/rpc/append_advisor_shifts", key="kv:auraLedgerV2";
  function ver(m){var v=/-v(\d+)$/.exec(m || "");return v ? +v[1] : 0;}
  function json(r){if(!r.ok) throw new Error("Ledger HTTP "+r.status);return r.json();}
  function headers(){return {"Content-Type":"application/json","Prefer":"return=representation"};}
  function merge(db,add){
    if(!db || !db.rows || Array.isArray(db.rows) || typeof db.rows!=="object" || ver(db.model)>ver(H.model)) throw new Error("Check ledger version");
    var changed=false;
    Object.keys(add).forEach(function(dt){
      if(Object.prototype.hasOwnProperty.call(db.rows,dt)) return;
      if(!isFinite(H.time(dt)) || add[dt].model!==H.model) throw new Error("Invalid shift");
      db.rows[dt]=add[dt]; changed=true;
    });
    if(!changed) return null;
    db.ver=2;db.model=H.model;db.revision=(+db.revision || 0)+1;
    return db;
  }
  /* Send only the new shifts; the server appends them under a row lock. Sending the whole
     ledger made each save slower than the database time limit once it passed ~2 MB. */
  function append(add,transport){
    var send=transport || fetch, head="/api/sb/rest/v1/rpc/advisor_ledger_head";
    /* Read only the ledger index (row dates and receipt times, ~10 KB). The whole ledger is
       several MB and a full read can exceed the database time limit. */
    function read(){
      return send(head,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",cache:"no-store"}).then(json).then(function(h){
        if(!h || typeof h!=="object" || !h.index || typeof h.index!=="object") throw new Error("Shared ledger unavailable");
        var db={};
        Object.keys(h).forEach(function(k){ if(k!=="index") db[k]=h[k]; });
        db.rows={};
        Object.keys(h.index).forEach(function(k){ db.rows[k]={receivedAt:h.index[k]}; });
        return db;
      });
    }
    return read().then(function(db){
      var before=Object.assign({},db.rows), result=merge(db,add), fresh={};
      if(!result) return db;
      Object.keys(add).forEach(function(dt){ if(!Object.prototype.hasOwnProperty.call(before,dt)) fresh[dt]=add[dt]; });
      // The append is idempotent (existing shifts are skipped), so a slow or failed save is retried.
      function save(tries){
        return send(rpc,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({add:fresh})}).then(json).then(function(saved){
          if(!saved || typeof saved.added!=="number") throw new Error("Ledger save unconfirmed");
          return read();
        },function(err){
          if(tries>=retries) throw err;
          return new Promise(function(ok){setTimeout(ok,wait*(tries+1));}).then(function(){return save(tries+1);});
        });
      }
      return save(0);
    });
  }
  /* Store revisions and operational evidence separately. INSERT only, no upsert.
     A revision is visible only once every chunk is present and the index is inserted. */
  function insert(id,value){
    return fetch(url+"?select=key",{method:"POST",headers:headers(),body:JSON.stringify({key:id,value:value})}).then(json).then(function(rows){
      if(!rows[0] || rows[0].key!==id) throw new Error("Record unconfirmed");
    });
  }
  function revision(rows,author){
    var id="kv:auraRevision:"+Date.now()+"-"+Math.random().toString(36).slice(2,10), dates=Object.keys(rows).sort(),i=0,parts=[];
    function next(){
      if(i>=dates.length) return insert(id,{model:H.model,at:new Date().toISOString(),author:author,parts:parts,count:dates.length,dates:dates});
      var o={}, k=id+":part"+i;
      dates.slice(i,i+30).forEach(function(dt){o[dt]=rows[dt];});
      parts.push(k);i+=30;
      return insert(k,o).then(next);
    }
    return next();
  }
  function event(dt,kind,info){
    return insert("kv:auraEvent:"+dt+":"+Date.now()+"-"+Math.random().toString(36).slice(2,10),
      {dt:dt,at:new Date().toISOString(),kind:kind,model:H.model,info:info});
  }
  function revisions(){
    return fetch(url+"?key=like.kv:auraRevision:*&key=not.like.*:part*&select=key,value&order=updated_at.desc&limit=50",
      {cache:"no-store"}).then(json);
  }
  function revisionRow(index,dt){
    var parts=index.parts.slice();
    if(index.dates){var i=index.dates.indexOf(dt);if(i<0) return Promise.resolve(null); parts=[parts[Math.floor(i/30)]];}
    function find(){
      if(!parts.length) return null;
      var k=String(parts.shift());
      if(!/^kv:auraRevision:[0-9]+-[a-z0-9]+:part[0-9]+$/.test(k)) throw Error("Invalid revision");
      return fetch(url+"?key=eq."+encodeURIComponent(k)+"&select=value",{cache:"no-store"}).then(json).then(function(rows){
        if(!rows.length) throw Error("Missing revision component");
        return rows[0].value[dt] || find();
      });
    }
    return find();
  }
  H.store={merge:merge,append:append,retry:function(n,ms){retries=n;wait=ms;},revision:revision,event:event,revisions:revisions,revisionRow:revisionRow};
})(typeof window!=="undefined" ? window.HGU : require("./advisor-core.js").HGU);
