import { spawn } from "node:child_process";

const periods = new Set(["1 hour","3 hours","12 hours","24 hours","7 days"]);
export const eligible = ({scope,period}) => scope === "Session" && periods.has(period);

// Compare only explicit upgrades between recognizable versions of the same class.
function family(name) {
  const m = /^(?:gpt[- ]?)?(\d+)\.(\d+)[- ](sol|luna|astra(?: pro)?|codex)$/i.exec(name);
  return m && {major:Number(m[1]),minor:Number(m[2]),kind:m[3].toLowerCase()};
}
export function outdatedModels(models, catalog, filters) {
  if (!eligible(filters) || !Array.isArray(catalog)) return [];
  const find = name => {
    const matches=catalog.filter(m=>m.model===name||m.id===name);
    return matches.length===1?matches[0]:null;
  };
  return models.filter(entry=>{
    const old=find(entry.name);
    if (!old || typeof old.upgrade!=="string") return false;
    const next=find(old.upgrade);
    if (!next || next.hidden!==false) return false;
    const a=family(old.displayName)||family(old.model), b=family(next.displayName)||family(next.model);
    return a&&b&&a.kind===b.kind&&(b.major>a.major||b.major===a.major&&b.minor>a.minor);
  }).map(entry=>entry.name);
}

export function readCatalog() {
  return new Promise(resolve=>{
    let child, done=false, timer, buffer="", bytes=0, cursor=null, pages=0, id=2;
    const models=[];
    function finish(value) {
      if(done)return;done=true;clearTimeout(timer);
      if(child){child.stdin.destroy();child.kill("SIGKILL");}
      resolve(value);
    }
    function send(value){if(!done)child.stdin.write(JSON.stringify(value)+"\n")}
    function list(){send({id:id++,method:"model/list",params:{includeHidden:true,limit:100,...(cursor?{cursor}:{})}})}
    try {
      child=spawn("codex",["app-server","--listen","stdio://"],{stdio:["pipe","pipe","ignore"],shell:false,windowsHide:true});
      timer=setTimeout(()=>finish(null),5000);
      child.on("error",()=>finish(null));child.on("exit",()=>finish(null));child.stdin.on("error",()=>finish(null));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data",chunk=>{
        if(done)return;
        bytes+=Buffer.byteLength(chunk);if(bytes>2_000_000){finish(null);return}
        buffer+=chunk;
        let pos;
        while(!done&&(pos=buffer.indexOf("\n"))>=0){
          const line=buffer.slice(0,pos);buffer=buffer.slice(pos+1);
          let msg;try{msg=JSON.parse(line)}catch{finish(null);return}
          if(msg.id===1){
            if(msg.error||!msg.result){finish(null);return}
            send({method:"initialized"});list();
          }else if(msg.id===id-1&&msg.id>=2){
            const result=msg.result;
            if(msg.error||!Array.isArray(result?.data)||++pages>20){finish(null);return}
            for(const m of result.data){
              if(!m||typeof m.id!=="string"||typeof m.model!=="string"||typeof m.displayName!=="string"||typeof m.hidden!=="boolean"){finish(null);return}
              models.push({id:m.id,model:m.model,displayName:m.displayName,hidden:m.hidden,upgrade:typeof m.upgrade==="string"?m.upgrade:null});
            }
            if(result.nextCursor===null){finish(models);return}
            if(typeof result.nextCursor!=="string"||!result.nextCursor||result.nextCursor===cursor){finish(null);return}
            cursor=result.nextCursor;list();
          }
        }
      });
      send({id:1,method:"initialize",params:{clientInfo:{name:"codex-usage",title:"Codex Usage",version:"1.0.0"}}});
    }catch{finish(null)}
  });
}

export function createModelAwareness(load=readCatalog, now=Date.now) {
  let catalog=null, expires=0, retryAt=0, pending;
  return {async warnings(models,filters){
    if(!eligible(filters)||!models.length)return [];
    if(now()>=expires&&now()>=retryAt){
      if(!pending)pending=Promise.resolve().then(load).catch(()=>null).then(value=>{
        catalog=Array.isArray(value)?value:null;
        expires=now()+(catalog?3600000:0);retryAt=now()+60000;
      }).finally(()=>{pending=undefined});
      await pending;
    }
    return now()<expires?outdatedModels(models,catalog,filters):[];
  }};
}
