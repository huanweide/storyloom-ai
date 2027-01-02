import type { Book } from "./field-district";
import { identity } from "./field-life";

// 此函数只读当前会话校验过的场景。口吻和本人对话给交手模型，不能把愿望、计划或同名角色卡发给前端。
export function fieldBattleWitness(book:Book, actorId:string) {
  const match=/^field:(.+):n(\d+)$/.exec(actorId);
  if(!match)return;
  const index=Number(match[2]);
  for(const area of book.areas){
    const field=area.fields.find(f=>f.id===match[1]);
    if(!field?.actors[index]||identity(field,index)!==actorId)continue;
    const person=field.w.people[index];
    if(!person)return;
    const dialogue=field.log.filter(entry=>entry.actorId===actorId)
      .map(entry=>[entry.who,entry.line]);
    return {口吻:person.voice,近谈:dialogue};
  }
}
