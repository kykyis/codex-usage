import {indexTurns,turnOwnership} from "./execution-turns.mjs";

const turnKey=(threadId,turnId)=>"turn:"+JSON.stringify([threadId,turnId]);

// Input relations are the existing Code Cell projection, not a new inference.
export function projectTurns(events,boundaries,cellRelations){
  const index=indexTurns(boundaries);
  const owners=turnOwnership(events,index);
  const turns=new Map(),children=new Map(),parents=new Map(),cellReferences=new Map();
  const byId=new Map(events.map(event=>[event.id,event]));
  const roots=[];
  for(const turn of index.values()){
    if(turn.conflict)continue;
    const id=turnKey(turn.threadId,turn.turnId);
    const node={id,kind:"turn",threadId:turn.threadId,turnId:turn.turnId,
      timestamp:turn.start?.timestamp??null,status:turn.status,durationMs:turn.durationMs,
      durationSource:turn.durationSource};
    turns.set(id,node);
    roots.push(node);
  }
  for(const event of events){
    const owner=owners.get(event.id);
    const cellId=cellRelations.get(event.id)?.parentId;
    const cell=byId.get(cellId);
    const sameOwner=cell&&cell.threadId===event.threadId&&owners.get(cell.id)===owner;
    const parent=sameOwner?cell.id:owner?turnKey(event.threadId,owner):null;
    if(cell&& !sameOwner)cellReferences.set(event.id,cell.id);
    if(parent){
      parents.set(event.id,parent);
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent).push(event);
    }else roots.push(event);
  }
  return {roots,turns,children,parents,cellReferences};
}
