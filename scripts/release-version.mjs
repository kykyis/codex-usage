export function parseVersion(version) {
  const match=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/.exec(version);
  if(!match)throw Error("Expected stable or RC SemVer");
  return {channel:match[4]?"preview":"release",parts:match.slice(1,4).map(BigInt),rc:match[4]?BigInt(match[4]):null};
}
export function assertIncrease(next,old) {
  const a=parseVersion(next),b=parseVersion(old);
  if(a.channel!==b.channel)throw Error("Channel mismatch");
  const i=a.parts.findIndex((x,i)=>x!==b.parts[i]);
  if(i>=0?a.parts[i]<b.parts[i]:a.rc===null||a.rc<=b.rc)throw Error("Version must increase");
}
