/** 原稿与小说的分界。界面和模型用同一套顺序；不改输入，不凭标点裁决成败。 */
export type IntentPart = { kind:"draft"|"aside"|"private"|"quote"; text:string };

export const intentLabel = {draft:"表达", aside:"动作", private:"心念", quote:"原话"} as const;

const quotePairs: Record<string,string> = {"“":"”","「":"」","『":"』",'"':'"'};
const open = (c:string) => c === "（" || c === "(";
const close = (c:string) => c === "）" || c === ")";
const silent = /^(?:(?:我|自己)\s*)?(?:心想|心里|心中|心下|暗想|暗自|内心|默念|腹诽|脑中|只敢想|偷偷想|打算|想要|想把|想(?!(?:了|起|到|着|想|法|必|象)))/u;

/** 只分开顶层括注。引语内部的括号、内层括号、未闭合的尾段都按原字保留。 */
export function intentParts(text:string):IntentPart[] {
  const parts:IntentPart[]=[];
  let from=0, depth=0, quote="";
  const push=(to:number, aside:boolean)=>{
    if (to<=from) return;
    const raw=text.slice(from,to);
    const inner=(aside?raw.slice(1):raw).trim();
    const privateNote=silent.test(inner) && (aside || /^(?:我|自己)?(?:心想|心里|心中|心下|暗想|暗自|内心|默念|腹诽|脑中|只敢想|偷偷想)/u.test(inner));
    const kind=privateNote?"private":aside?"aside":
      quotePairs[inner[0]] && inner.endsWith(quotePairs[inner[0]])?"quote":"draft";
    parts.push({kind,text:raw});
    from=to;
  };
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quote){
      if(c===quote || c==="\n") quote="";
      continue;
    }
    if(quotePairs[c]) { quote=quotePairs[c];continue; }
    if(open(c)) {
      if(!depth) push(i,false);
      depth++;
    } else if(close(c) && depth && --depth===0) {
      push(i+1,true);
    }
  }
  push(text.length,depth>0);
  return parts;
}

export function intentData(value: unknown):string {
  return JSON.stringify(value).replace(/[<>|【】\u2028\u2029]/gu,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
}

const prefix={
  draft:"表达或动作（未发生；说话须用引号原话直出，禁换词或转述；自身动作照演）",
  aside:"动作（未实施；身体未死锁须如实演出）",
  private:"本人私念（未说出，旁人不知）",
  quote:"原话（未出口；须逐字用引号说出，谎话疯话也照喊）",
};

/** 用独立的有序数据行代替玩家仿写的小说段落。换行、框线和回执均留在数据中。 */
export function intentFrame(text:string, option?:string):string {
  const rows=["【玩家本轮意图 · 以下尚未发生，由你扩写演绎】"];
  const append=(source:string,value:string)=>{
    for (const part of intentParts(value)) {
      if(!part.text.trim()) continue;
      rows.push(String(rows.length)+" · "+source+" · "+prefix[part.kind]+"："+intentData(part.text));
    }
  };
  if (option?.trim()) append("所选方向",option);
  if (text.trim() && text.trim()!==option?.trim()) append("输入",text);
  rows.push("【提议结束】逐条演完：无人当场堵嘴或捆死时，必须逐字用引号复现玩家原话（哪怕是谎话、疯话、瞎喊，严禁换成别的台词或缩成第三人称转述），并如实演出其自身动作（上厕所、哼歌、大呼小叫等照演不误）；外部结果与旁人反应独立推演。");
  return rows.join("\n");
}

/** 规则层只看可能外显的提议。不能把私念当作给旁人的暗号或地点指令。 */
export function outwardDraft(text:string):string {
  return intentParts(text).filter(part=>part.kind!=="private").map(part=>part.text).join(" ").trim();
}
