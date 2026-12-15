const paths={
  call:"M8 6l-6 6 6 6 M16 6l6 6-6 6",
  script:"M5 18V6h13 M18 6l-6-5 M18 6l-6 6",
  script_response:"M18 5v13H5 M5 18l6-6 M5 18l6 5",
  shell:"M4 6l6 6-6 6 M12 18h8",
  mcp:"M8 3v6 M16 3v6 M6 9h12v3a6 6 0 0 1-12 0z M12 18v4",
  call_output:"M18 5v13H5 M5 18l6-6 M5 18l6 5",
  agent:"M12 3v3 M5 7h14v12H5z M8 12h1 M15 12h1 M9 16h6",
  web:"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M3 12h18 M12 3c-6 6-6 12 0 18 M12 3c6 6 6 12 0 18",
  agent_operation:"M12 3v3 M5 7h14v12H5z M8 12h1 M15 12h1 M9 16h6",
  message:"M4 4h16v13H9l-5 4z",
  file_change:"M5 3h10l4 4v14H5z M8 12h8 M8 16h8"
};
const colors={web:"#60a5fa",agent_operation:"#a78bfa",script:"#a78bfa",script_response:"#60a5fa",call:"#a78bfa",shell:"#60a5fa",mcp:"#0891b2",call_output:"var(--muted)",agent:"#a78bfa",message:"#60a5fa",file_change:"#b7791f"};
export function eventIcon(event){
  if(event.kind==="call"&&["spawn_agent","followup_task","send_message","list_agent_models"].includes(event.toolName?.split(".").at(-1)))event={...event,kind:"agent_operation"};
  if(event.title==="Group output")event={...event,kind:"script_response"};
  if(!Object.hasOwn(paths,event.kind)||!document.createElementNS)return null;
  const span=document.createElement("span");span.className="execution-icon";span.style.color=colors[event.kind];
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(ns,"path");for(const [k,v] of Object.entries({d:paths[event.kind],fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round"}))path.setAttribute(k,v);
  svg.append(path);span.append(svg);return span;
}
export function eventTitle(event){
  if(event.kind==="call"){
    const labels={spawn_agent:"Spawn agent",followup_task:"Follow up agent",send_message:"Send agent message",list_agent_models:"List agent models"};
    const name=event.toolName?.split(".").at(-1);if(Object.hasOwn(labels,name))return labels[name];
  }
  if(event.kind==="agent")return "Subagent "+(event.title==="completed"?"completed":event.title==="spawned"?"spawned":event.title??"activity");
  if(event.kind==="message")return event.title==="user"?"User":event.title==="assistant"?"Assistant":event.title;
  return event.title==="Group output"?"Script response":event.title??"Event";
}
export function eventTime(timestamp){
  const d=new Date(timestamp??NaN);
  if(!Number.isFinite(d.getTime()))return {minute:"Unknown time",second:""};
  return {minute:d.toLocaleDateString("en-GB")+" · "+d.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false}),second:String(d.getSeconds()).padStart(2,"0")+"."+String(d.getMilliseconds()).padStart(3,"0")};
}
export function duration(ms){return ms==null?null:ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";}
function codeBlock(labelText,text,loaded,language,preferences={}){
  const box=document.createElement("div");box.className="execution-code";
  const bar=document.createElement("div");bar.className="row execution-code-bar";
  const label=document.createElement("small");label.textContent=labelText;bar.append(label);
  const pre=document.createElement("pre");pre.textContent=text;
  if(loaded){
    if((language==="json"||language==="js"||language==="diff") && text.length<=32000){
      const toggle=document.createElement("button");toggle.textContent="Formatted";let formatted=preferences.formatted!==false;toggle.textContent=formatted?"Formatted":"Raw";
      const paint=()=>{pre.replaceChildren();if(!formatted){pre.textContent=text;return;}let source=language==="js"?formatScript(text):text;if(language==="json"){try{source=JSON.stringify(JSON.parse(text),null,2);}catch{}}
        let line=document.createElement("span");line.className="syntax-line";pre.append(line);
        for(const token of language==="diff"?diffTokens(source):tokenize(source)){
          const parts=token.text.split("\n");
          for(let i=0;i<parts.length;i++){
            if(i){line=document.createElement("span");line.className="syntax-line";pre.append(line);}
            const span=document.createElement("span");span.className=token.kind?"syntax-"+token.kind:"";span.textContent=parts[i];line.append(span);
          }
        }
      };
      toggle.onclick=()=>{formatted=!formatted;preferences.formatted=formatted;toggle.textContent=formatted?"Formatted":"Raw";paint();};bar.append(toggle);paint();
    }
    const wrap=document.createElement("button");wrap.textContent="Wrap";pre.dataset.wrap=String(preferences.wrap!==false);wrap.setAttribute("aria-pressed",pre.dataset.wrap);wrap.onclick=()=>{const on=pre.dataset.wrap!=="false";preferences.wrap=!on;pre.dataset.wrap=String(!on);wrap.setAttribute("aria-pressed",String(!on));};bar.append(wrap);
    const copy=document.createElement("button");copy.textContent="Copy";copy.onclick=async()=>{try{await navigator.clipboard.writeText(text);copy.textContent="Copied";}catch{copy.textContent="Copy unavailable";}};bar.append(copy);
  }
  box.append(bar,pre);return box;
}

export function diffTokens(source){
  return source.split("\n").map((line,i)=>({text:(i?"\n":"")+line,kind:line.startsWith("+++")||line.startsWith("---")||line.startsWith("@@")?"diff-header":line.startsWith("+")?"diff-add":line.startsWith("-")?"diff-remove":undefined}));
}
export function tokenize(source){
  const pattern=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\b(?:await|async|const|let|var|return|if|else|new|throw|function|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b/g;
  const tokens=[];let offset=0;
  for(const match of source.matchAll(pattern)){
    if(match.index>offset)tokens.push({text:source.slice(offset,match.index)});
    const text=match[0];const kind=/^["'`]/.test(text)?"string":text.startsWith("/")?"comment":/^\d/.test(text)?"number":"keyword";
    tokens.push({text,kind});offset=match.index+text.length;
  }
  if(offset<source.length)tokens.push({text:source.slice(offset)});
  return tokens;
}
export function detailBlock(event,text,loaded,detail,preferences=new Map()){
  const block=(label,content,ready,language)=>{const key=event.id+":"+label;if(!preferences.has(key))preferences.set(key,{});return codeBlock(label,content,ready,language,preferences.get(key));};
  const script=event.title==="Grouped tool call";
  if(!loaded||!Number.isInteger(detail?.argumentLength))return block(script?"Script":event.kind==="call_output"?"Output":event.kind==="message"?"Message":"Details",text,loaded);
  const container=document.createElement("div");
  if(detail.argumentLength>0){
    const args=text.slice(0,detail.argumentLength);
    let shell;
    if(event.kind==="shell" && args.length===detail.argumentLength){try{shell=JSON.parse(args);}catch{}}
    if(typeof shell?.command==="string"){container.append(block("Command · Shell",shell.command,true));if(shell.cwd)container.append(block("Working directory",shell.cwd,true));}
    else {
      container.append(block(script?"Script":event.kind==="file_change"?"Changes":"Arguments",args,true,script?"js":detail.argumentFormat==="json"?"json":null));
      if(event.kind==="file_change"&&args.length===detail.argumentLength){
        let changes;try{changes=JSON.parse(args);}catch{}
        if(Array.isArray(changes))for(const [i,change] of changes.entries()){
          if(typeof change?.diff==="string")container.append(block("Diff · "+(typeof change.path==="string"?change.path:String(i+1)),change.diff,true,"diff"));
        }
      }
    }
  }
  if(detail.hasOutput&&text.length>=detail.outputStart){
    const output=text.slice(detail.outputStart);
    if(event.kind==="file_change"&&(detail.stdoutLength!=null||detail.stderrLength!=null)){
      const boundary=detail.stdoutLength??0;
      if(detail.stdoutLength!=null)container.append(block("Stdout",output.slice(0,boundary),true));
      if(detail.stderrLength!=null&&output.length>=boundary)container.append(block("Stderr",output.slice(boundary),true));
    }else container.append(block(event.kind==="message"?"Message":"Output",output,true,event.outputFormat==="json"?"json":null));
  }
  if(!detail.argumentLength&&!detail.hasOutput)container.append(block("Details","No saved content",false));
  return container;
}

// Display-only layout for a deliberately narrow subset of single-line scripts.
// Leave ambiguous syntax untouched; Copy always uses the saved source.
export function formatScript(source){
  if(source.includes("\n")||source.length>32000||["`","/","\\"].some(ch=>source.includes(ch)))return source;
  let depth=0,quote="",out="";
  for(const ch of source){
    if(quote){out+=ch;if(ch===quote)quote="";continue;}
    if(ch==='"'||ch==="'"){quote=ch;out+=ch;continue;}
    if(ch==="("||ch==="["||ch==="{"){depth++;out+=ch;continue;}
    if(ch===")"||ch==="]"||ch==="}"){depth--;if(depth<0)return source;out+=ch;continue;}
    out+=ch;
    if(ch===";"&&depth===0)out+="\n";
    if(ch===","&&depth>0)out+="\n"+"  ".repeat(Math.min(depth,12));
  }
  return quote||depth!==0?source:out.trimEnd();
}
