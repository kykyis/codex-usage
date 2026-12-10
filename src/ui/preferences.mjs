import { $ } from "./dom.mjs";

export function restorePreference(id){const control=$(id);try{const saved=localStorage.getItem("codex-usage."+id);if([...control.options].some(o=>o.value===saved))control.value=saved}catch{}}
export function savePreference(id){try{localStorage.setItem("codex-usage."+id,$(id).value)}catch{}}
