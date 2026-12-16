// Lifecycle is separate from the observable execution event stream.
const id = value => typeof value === "string" && value.length && value.trim() === value ? value : null;
const duration = value => Number.isFinite(value) && value >= 0 ? value : null;
const key = (threadId,turnId) => JSON.stringify([threadId,turnId]);
export function parseTurnBoundary(record,ordinal,threadId){
  const p=record?.payload;
  if(record?.type!=="event_msg" || !["task_started","task_complete","turn_aborted"].includes(p?.type))return null;
  return {id:String(ordinal),threadId,turnId:id(p.turn_id),rootTurnId:id(p.root_turn_id),
    type:p.type,timestamp:typeof record.timestamp==="string"?record.timestamp:null,
    durationMs:duration(p.duration_ms)};
}
export function indexTurns(boundaries){
  const index=new Map();
  for(const boundary of boundaries){
    if(!boundary.turnId)continue;
    const k=key(boundary.threadId,boundary.turnId);
    if(!index.has(k))index.set(k,{threadId:boundary.threadId,turnId:boundary.turnId,starts:[],terminals:[]});
    const turn=index.get(k);
    (boundary.type==="task_started"?turn.starts:turn.terminals).push(boundary);
  }
  for(const [k,turn] of index){
    const {starts,terminals}=turn;
    const start=starts.length===1?starts[0]:null;
    const end=terminals.length===1?terminals[0]:null;
    const conflict=starts.length>1||terminals.length>1||(start&&end&&Number(start.id)>=Number(end.id));
    const valid=!conflict;
    index.set(k,{threadId:turn.threadId,turnId:turn.turnId,
      start:valid?start:null,end:valid?end:null,
      status:!valid?"unknown":end?.type==="turn_aborted"?"aborted":end?"completed":start?"running":"unknown",
      durationMs:valid?end?.durationMs??null:null,
      durationSource:valid&&end?.durationMs!=null?"explicit":null,
      conflict:Boolean(conflict)});
  }
  return index;
}
