const paths={
  call:"M8 6l-6 6 6 6 M16 6l6 6-6 6",
  shell:"M4 6l6 6-6 6 M12 18h8",
  mcp:"M8 3v6 M16 3v6 M6 9h12v3a6 6 0 0 1-12 0z M12 18v4",
  call_output:"M18 5v13H5 M5 18l6-6 M5 18l6 5",
  agent:"M12 3v3 M5 7h14v12H5z M8 12h1 M15 12h1 M9 16h6",
  message:"M4 4h16v13H9l-5 4z",
  file_change:"M5 3h10l4 4v14H5z M8 12h8 M8 16h8"
};
const colors={call:"#a78bfa",shell:"#60a5fa",mcp:"#0891b2",call_output:"var(--muted)",agent:"#a78bfa",message:"#60a5fa",file_change:"#b7791f"};
export function eventIcon(event){
  if(!Object.hasOwn(paths,event.kind)||!document.createElementNS)return null;
  const span=document.createElement("span");span.className="execution-icon";span.style.color=colors[event.kind];
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(ns,"path");for(const [k,v] of Object.entries({d:paths[event.kind],fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round"}))path.setAttribute(k,v);
  svg.append(path);span.append(svg);return span;
}
export function eventTitle(event){
  if(event.kind==="agent")return "Subagent "+(event.title==="completed"?"completed":event.title==="spawned"?"spawned":event.title??"activity");
  if(event.kind==="message")return event.title==="user"?"User":event.title==="assistant"?"Assistant":event.title;
  return event.title??"Event";
}
export function eventTime(timestamp){
  const d=new Date(timestamp??NaN);
  if(!Number.isFinite(d.getTime()))return {minute:"Unknown time",second:""};
  return {minute:d.toLocaleDateString("en-GB")+" · "+d.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false}),second:String(d.getSeconds()).padStart(2,"0")+"."+String(d.getMilliseconds()).padStart(3,"0")};
}
export function duration(ms){return ms==null?null:ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";}
export function detailBlock(event,text,loaded){
  const box=document.createElement("div");box.className="execution-code";
  const bar=document.createElement("div");bar.className="row";
  const label=document.createElement("small");label.textContent=event.title==="Grouped tool call"?"Script · JavaScript":event.kind==="call_output"?"Output":event.kind==="message"?"Message":"Details";bar.append(label);
  const pre=document.createElement("pre");pre.textContent=text;
  if(loaded){
    const wrap=document.createElement("button");wrap.textContent="Wrap";wrap.setAttribute("aria-pressed","true");wrap.onclick=()=>{const on=pre.dataset.wrap!=="false";pre.dataset.wrap=String(!on);wrap.setAttribute("aria-pressed",String(!on));};bar.append(wrap);
    const copy=document.createElement("button");copy.textContent="Copy loaded";copy.onclick=async()=>{try{await navigator.clipboard.writeText(text);copy.textContent="Copied";}catch{copy.textContent="Copy unavailable";}};bar.append(copy);
  }
  box.append(bar,pre);return box;
}
