import test from "node:test";
import assert from "node:assert/strict";
import {outdatedModels,createModelAwareness} from "../src/server/model-awareness.mjs";
const old={id:"old",model:"old",displayName:"GPT-6.1 Sol",hidden:true,upgrade:"new"};
const next={id:"new",model:"new",displayName:"GPT-6.2 Sol",hidden:false};
const models=[{name:"old"},{name:"Unknown"},{name:"new"}], filters={scope:"Session",period:"7 days"};
test("explicit same-class upgrade only",()=>{
 assert.deepEqual(outdatedModels(models,[old,next],filters),["old"]);
 for(const catalog of [[old],[old,{...next,hidden:true}],[old,{...next,displayName:"GPT-6.2 Luna"}],[old,{...next,displayName:"GPT-6.0 Sol"}],[old,next,next]])assert.deepEqual(outdatedModels(models,catalog,filters),[]);
 for(const f of [{scope:"Global",period:"1 hour"},{scope:"Session",period:"All time"},{scope:"Project",period:"7 days"}])assert.deepEqual(outdatedModels(models,[old,next],f),[]);
});
test("catalog cache, expiry and failed refresh",async()=>{
 let time=100,calls=0;
 const a=createModelAwareness(async()=>++calls===1?[old,next]:null,()=>time);
 assert.deepEqual(await a.warnings(models,filters),["old"]);
 assert.deepEqual(await a.warnings(models,filters),["old"]);assert.equal(calls,1);
 time+=3600001;assert.deepEqual(await a.warnings(models,filters),[]);
 assert.deepEqual(await a.warnings(models,filters),[]);assert.equal(calls,2);
});
