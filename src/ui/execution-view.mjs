import { $ } from "./dom.mjs";
import { eventIcon, eventTitle, eventTime, duration, detailBlock } from "./execution-format.mjs";

export function createExecutionView(refresh) {
  let newestFirst=true;
  try { newestFirst=localStorage.getItem("codexUsage.executionOrder")!=="oldest"; } catch {}
  let agentId, generation, lineage, before, request, revision=0;
  const queue=[];
  let rows=[];
  let agents=[];
  const blockPreferences=new Map();
  const renderedDetails=new Map();
  function selectAgent(id){agentId=id;$("executionAgent").value=id;reset();request={kind:"events"};refresh();}
  const pendingDetails=new Set();
  const expanded=new Set();
  const details=new Map();
  const failed=new Map();
  function reset() {
    generation=undefined; lineage=undefined; before=undefined; rows=[]; details.clear(); failed.clear(); blockPreferences.clear(); renderedDetails.clear(); expanded.clear(); pendingDetails.clear();
    queue.length=0; request=undefined; revision++; render();
  }
  function render() {
    const list=$("executionRows");
    const scrollTop=list.scrollTop;
    const anchor=Array.from(list.children).find(el=>el.dataset.eventId && el.getBoundingClientRect?.().bottom>0);
    const anchorTop=anchor?.getBoundingClientRect?.().top;
    const keepAnchor=anchorTop!=null && (window.scrollY??0)>0;
    list.replaceChildren();
    let lastMinute;
    for (const event of newestFirst?[...rows].reverse():rows) {
      const filter=$("executionFilter").value;
      if(filter && filter!=="all" && event.kind!==filter)continue;
      const time=eventTime(event.timestamp);
      if(time.minute!==lastMinute){const divider=document.createElement("div");divider.className="execution-time";divider.textContent=time.minute;list.append(divider);lastMinute=time.minute;}
      const row=document.createElement("details");row.dataset.eventId=event.id;
      const summary=document.createElement("summary");
      const heading=document.createElement("span");heading.className="execution-heading";
      const icon=eventIcon(event);if(icon)heading.append(icon);
      const title=document.createElement("span");title.textContent=eventTitle(event);heading.append(title);
      const meta=document.createElement("span");meta.className="execution-meta";
      meta.textContent=[time.second,duration(event.durationMs),event.outputChars==null?null:event.outputChars.toLocaleString("en-US")+(event.outputFormat==="json"?" JSON chars":" chars"),event.status].filter(Boolean).join(" · ");
      if(event.status==="failed")heading.className+=" execution-failed";
      summary.append(heading,meta);row.append(summary);
      const detail=details.get(event.id);
      const cached=renderedDetails.get(event.id);
      if(detail&&cached?.detail===detail)row.append(cached.node);
      else {
        const node=detailBlock(event,detail ? detail.text : failed.has(event.id)?"Detail unavailable":"Loading…",!!detail,detail,blockPreferences);
        if(detail)renderedDetails.set(event.id,{detail,node});
        row.append(node);
      }
      if(detail?.agentThreadId && agents.some(agent=>agent.id===detail.agentThreadId)){
        const jump=document.createElement("button");jump.textContent="Open "+(detail.agentPath??"subagent");jump.onclick=()=>selectAgent(detail.agentThreadId);row.append(jump);
      }
      if (failed.has(event.id) || detail?.nextOffset!=null) {
        const more=document.createElement("button");
        more.textContent=failed.has(event.id)?"Retry":"Load more output";
        more.onclick=()=>{if(pendingDetails.has(event.id))return;const offset=failed.get(event.id)??detail?.nextOffset??0;failed.delete(event.id);pendingDetails.add(event.id);queue.push({kind:"detail",eventId:event.id,offset});refresh();};
        row.append(more);
      }
      row.open=expanded.has(event.id);
      row.ontoggle=()=>{
        if(row.open)expanded.add(event.id);else expanded.delete(event.id);
        if(row.open&&!details.has(event.id)&&!failed.has(event.id)&&!pendingDetails.has(event.id)) {pendingDetails.add(event.id);queue.push({kind:"detail",eventId:event.id,offset:0});refresh();}
      };
      list.append(row);
    }
    list.scrollTop=scrollTop;
    $("executionOlder").hidden=before==null||newestFirst;
    $("executionOlderBottom").hidden=before==null||!newestFirst;
    $("executionOrder").textContent=newestFirst?"Newest first":"Oldest first";
    if(keepAnchor){const next=Array.from(list.children).find(el=>el.dataset.eventId===anchor.dataset.eventId);if(next)window.scrollBy?.(0,next.getBoundingClientRect().top-anchorTop);}
  }
  $("executionFilter").onchange=render;
  $("executionAgent").onchange=()=>{
    selectAgent($("executionAgent").value);
  };
  $("executionOrder").onclick=()=>{newestFirst=!newestFirst;try{localStorage.setItem("codexUsage.executionOrder",newestFirst?"newest":"oldest");}catch{}render();};
  $("executionOlderBottom").onclick=$("executionOlder").onclick=()=>{request={kind:"events",before};refresh();};
  $("executionRefresh").onclick=()=>{request={kind:"events"};refresh();};
  return {
    activate(){reset();request={kind:"agents"};},
    deactivate(){reset();agentId=undefined;agents=[];$("executionAgent").replaceChildren();},
    snapshot(){
      const next=request??queue.shift()??{kind:"events"};request=undefined;
      const {kind,...args}=next;
      return {execution:true,revision,kind,args:kind==="agents"?{}:{...args,...(agentId?{agentId}:{}),
        ...(generation&&(kind==="detail"||args.before!=null)?{generation}:{})}};
    },
    receive(req,message){
      if(req.revision!==revision)return;
      if(req.kind==="detail")pendingDetails.delete(req.args.eventId);
      const data=message.result?.structuredContent;
      if(!data?.available){
        $("executionStatus").textContent=data?.stale?"History changed · refresh":"Execution unavailable";
        if(data?.stale){reset();request={kind:"events"};refresh();}
        else if(req.kind==="detail"){failed.set(req.args.eventId,req.args.offset??0);render();if(queue.length)refresh();}
        return;
      }
      $("executionStatus").textContent=data.gaps?"Partial history":"Local history";
      if(req.kind==="agents"){
        const select=$("executionAgent");select.replaceChildren();
        agents=data.agents;
        for(const agent of agents){
          const option=document.createElement("option");option.value=agent.id;option.textContent=agent.role+" · "+agent.id.slice(0,8);select.append(option);
        }
        agentId=data.agents[0]?.id;request={kind:"events"};refresh();return;
      }
      if(req.kind==="events"){
        if(generation!==data.generation && (!lineage || lineage!==data.lineage)){details.clear();failed.clear();blockPreferences.clear();renderedDetails.clear();expanded.clear();pendingDetails.clear();queue.length=0;}
        else if(generation===data.generation && req.args.before==null && rows.length && rows.at(-1)?.id===data.events.at(-1)?.id)return;
        const sameLineage=lineage && lineage===data.lineage;
        generation=data.generation;lineage=data.lineage;
        if(req.args.before!=null)rows=[...data.events,...rows];
        else if(sameLineage && rows.length){
          const incoming=new Map(data.events.map(event=>[event.id,event]));
          const overlap=rows.some(event=>incoming.has(event.id));
          const existing=new Set(rows.map(event=>event.id));
          rows=overlap?[...rows.map(event=>incoming.get(event.id)??event),...data.events.filter(event=>!existing.has(event.id))]:data.events;
          if(overlap && rows.every(event=>Number.isFinite(Date.parse(event.timestamp))))rows.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)||Number(a.id)-Number(b.id));
        } else rows=data.events;
        before=req.args.before!=null?data.nextBefore:(sameLineage?Math.max(0,data.total-rows.length)||null:data.nextBefore);
        if(data.total==null)before=data.nextBefore;
        render();return;
      }
      const event=data.event;
      failed.delete(event.id);
      const previous=details.get(event.id);
      const prefix=req.args.offset?previous?.text??"":"";
      details.set(event.id,{...event,text:prefix+(event.text??""),nextOffset:data.nextOffset});
      render();
      if(queue.length)refresh();
    }
  };
}
