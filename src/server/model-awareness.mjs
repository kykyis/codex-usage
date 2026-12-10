import { periods as periodConfig } from "../shared/usage-config.mjs";
import { lstat, realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { resolve, join } from "node:path";

const periods = new Set(periodConfig.filter(p => p.duration !== null && p.duration <= 604800000).map(p => p.label));
export const eligible = ({scope,period}) => scope === "Session" && periods.has(period);
const maxAge=3600000, maxBytes=2_000_000;
function family(name) {
  const m = /^gpt-(\d+)(?:\.(\d+))?-(sol|luna|astra|terra|codex)$/.exec(name);
  return m && {major:Number(m[1]),minor:Number(m[2]??0),kind:m[3]};
}
function newer(a,b) {
  return a.major>b.major||a.major===b.major&&a.minor>b.minor;
}
export function outdatedModels(models, catalog, filters) {
  if (!eligible(filters) || !Array.isArray(catalog)) return [];
  const latestByClass=new Map();
  for(const entry of catalog){
    if(entry.visibility!=="list")continue;
    const version=family(entry.slug);
    if(!version)continue;
    const latest=latestByClass.get(version.kind);
    if(!latest||newer(version,latest))latestByClass.set(version.kind,version);
  }
  return models.filter(entry=>{
    const current=family(entry.name);
    if(!current)return false;
    const latest=latestByClass.get(current.kind);
    return latest&&newer(latest,current);
  }).map(entry=>entry.name);
}
export function parseCatalog(raw,now=Date.now()){
  const fetched=Date.parse(raw?.fetched_at);
  if(!Number.isFinite(fetched)||fetched>now||now-fetched>=maxAge||!Array.isArray(raw?.models))return null;
  const seen=new Set(),models=[];
  for(const m of raw.models){
    if(!m||typeof m.slug!=="string"||typeof m.visibility!=="string"||seen.has(m.slug))return null;
    seen.add(m.slug);models.push({slug:m.slug,visibility:m.visibility});
  }
  return {models,expires:fetched+maxAge};
}
export async function readCatalog(home=process.env.CODEX_HOME||join(homedir(),".codex"),now=Date.now()){
  let h;
  try{
    const root=await realpath(resolve(home)),path=join(root,"models_cache.json");
    const st=await lstat(path);
    if(!st.isFile()||st.size>maxBytes||await realpath(path)!==path)return null;
    h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const actual=await h.stat();
    if(!actual.isFile()||actual.size>maxBytes)return null;
    const buffer=Buffer.alloc(actual.size+1);
    let offset=0;
    while(offset<buffer.length){const {bytesRead}=await h.read(buffer,offset,buffer.length-offset,offset);if(!bytesRead)break;offset+=bytesRead}
    if(offset!==actual.size)return null;
    return parseCatalog(JSON.parse(buffer.subarray(0,offset).toString("utf8")),now);
  }catch{return null}finally{await h?.close().catch(()=>{})}
}
export function createModelAwareness(load=readCatalog,now=Date.now){
  let catalog=null,retryAt=0,pending,status="not-requested";
  return {diagnostics(){return {status,models:catalog?.models.length??0,expiresAt:catalog?.expires??null}},async warnings(models,filters){
    if(!eligible(filters)||!models.length)return [];
    if(now()>=retryAt){
      if(!pending)pending=Promise.resolve().then(()=>load()).catch(()=>null).then(value=>{
        catalog=value;status=catalog?"available":"unavailable-or-stale";retryAt=now()+60000;
      }).finally(()=>{pending=undefined});
      await pending;
    }
    if(!catalog||now()>=catalog.expires){if(catalog)status="stale";return []}
    return outdatedModels(models,catalog.models,filters);
  }};
}
