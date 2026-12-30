import {normalizeReputeBook,reputeOf} from "./reputation";
type Row=Record<string,any>;
export function dueForInspection(ext:Row){
 const v=ext.townVisit,job=v?.palace?.service;
 return !!(v?.palace?.holder&&job?.role==="pending"&&job.due>0&&ext.clock?.day>=job.due);
}
// 每条推进日历的路径在写回同一笔事务之前调用。实名、待验记录和到期日缺一不可。
export function inspectDue(ext:Row,sheets:Row){
 if(!dueForInspection(ext))return "";
 const v=ext.townVisit,job=v.palace.service,me=v.palace.holder;
 const actor=sheets[me];if(!actor)return "";
 const hp=Number(actor.status?.hp??actor.hp??100);
 const next=actor.eunuch?hp:Math.max(0,(Number.isFinite(hp)?hp:100)-10);
 sheets[me]={...actor,eunuch:true,courtPost:"内侍",status:{...actor.status,hp:next},...(actor.hp!=null?{hp:next}:{})};
 const book=normalizeReputeBook(ext.repute),who=reputeOf(book,me);
 book.chars[me]={...who,marks:["阉人",...(who.marks||[]).filter(m=>m!=="阉人")].slice(0,6)};
 ext.repute=book;
 job.due=0;job.role="sworn";
 const note="验身期已到，"+me+"已净身入籍，生命值减 10，名声添「阉人」。";
 job.last=note;v.last=note;return note;
}
