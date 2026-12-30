import {isSelfOwner} from "./trade-bag";

type Named = {name:string};
type Piece = Named & {owner?:string; studyPiece?:{id:string}};

// 手作的序号按本人行囊中的顺序排。先数齐同名手作，再查这件能否交易，避免跳过禁售品后错押另一件。
export function personalPieces<T extends Piece>(items:T[],me:string) {
  return items.filter(i=>i.studyPiece && isSelfOwner(i.owner,[me]));
}
export function numberedName<T extends Named>(list:T[],item:T,unit:"件"|"张"|"手作",quote=false) {
  const name=quote?"「"+item.name+"」":item.name;
  const same=list.filter(x=>x.name===item.name);
  if(same.length<2)return name;
  const index=same.indexOf(item)+1;
  return name+"〔"+(unit==="手作"?"手作":"")+"第"+index+(unit==="张"?"张":"件")+"〕";
}
export function selectedPiece<T extends Piece>(pieces:T[],name:string,id:string|undefined) {
  if(!id)return;
  const order=id.match(/^(?:手作)?第([1-9]\d*)(件|张)$/u);
  if(!order)return id; // 早期声明用手作编号
  return pieces.filter(i=>i.name===name)[Number(order[1])-1]?.studyPiece?.id ?? id;
}

