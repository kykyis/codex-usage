import { $ } from "./dom.mjs";
import { render, clear } from "./renderer.mjs";
import { restorePreference, savePreference } from "./preferences.mjs";
import { createPolling } from "../server/polling.mjs";
import { createUsageState } from "../server/usage-state.mjs";

let debug=false,forceReload=false,lastDebug=null,filterRevision=0;
const usageState=createUsageState();
function applyState(state){
 const status=$("status");status.textContent=state.message;status.dataset.state=state.kind;
 if(state.data){try{render(state.data)}catch{clear();usageState.reset();applyState(usageState.fail("Invalid usage response"));return}}
 else if(!state.retain)clear();
 if(state.kind==="error"||state.kind==="refreshing")$("warning").hidden=true;
}
const polling=createPolling({
 snapshot(){const args={scope:$("scope").value,period:$("period").value,filterRevision,...(debug?{debug:true}:{}),...(forceReload?{fullReload:true}:{})};forceReload=false;return args},
 send({id,filterRevision,...args}){applyState(usageState.start());window.parent.postMessage({jsonrpc:"2.0",id,method:"tools/call",params:{name:"usage_stats",arguments:args}},"*")},
 onTimeout(){applyState(usageState.fail("Request timed out · reopen panel if needed"))},
 onResult(request,m){if(debug&&m.result?.structuredContent?.debug){lastDebug=m.result.structuredContent.debug;console.log("[Codex Usage]",lastDebug)}if(request.filterRevision===filterRevision)applyState(usageState.receive(m))}
});
function refresh(){polling.refresh()}
window.codexUsage=Object.freeze({debug:Object.freeze({enable(){debug=true;refresh()},disable(){debug=false;lastDebug=null},stats(){return lastDebug?JSON.parse(JSON.stringify(lastDebug)):null},fullReload(){debug=true;forceReload=true;refresh()}})});
restorePreference("scope");restorePreference("period");
$("scope").onchange=$("period").onchange=()=>{savePreference("scope");savePreference("period");filterRevision++;applyState(usageState.reset());refresh()};clear();
window.addEventListener("message",e=>{if(e.source!==window.parent||e.data?.jsonrpc!=="2.0")return;const m=e.data;if(m.id===1){if(m.error||!m.result){applyState(usageState.fail("Host unavailable"));return}window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized"},"*");polling.connect();return}polling.receive(m)});
const rate=$("refreshRate");
try{const saved=localStorage.getItem("codex-usage.refresh");if([...rate.options].some(o=>o.value===saved))rate.value=saved}catch{}
function schedule(){const ms=Number(rate.value);$("refreshLabel").textContent=ms?rate.options[rate.selectedIndex].text+" refresh":"Sleep";polling.setInterval(ms)}
rate.onchange=()=>{try{localStorage.setItem("codex-usage.refresh",rate.value)}catch{}schedule()};
polling.setVisible(!document.hidden);schedule();
document.addEventListener("visibilitychange",()=>polling.setVisible(!document.hidden));
window.addEventListener("pagehide",()=>polling.suspend());
window.addEventListener("pageshow",()=>{polling.setVisible(!document.hidden);polling.resume()});
window.parent.postMessage({jsonrpc:"2.0",id:1,method:"ui/initialize",params:{protocolVersion:"2026-01-26",appInfo:{name:"Codex Usage",version:document.getElementById("version").dataset.version},appCapabilities:{}}},"*");