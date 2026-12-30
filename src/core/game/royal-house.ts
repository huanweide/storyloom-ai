// 席位决定哪扇门能通往谁，姓名、性情、派系和旧怨由本书的作者模型决定。
import {uniformAttire} from "./palace-uniform";
type Row=Record<string,any>;
const rooms=[
  ["eastPalace","东宫","太子","男","young-swordsman","窗下压着奉旨监国的旧诏。"],
  ["pine","松风阁","二皇子","男","cold-swordsman","墙上钉着西征舆图，边角已起毛。"],
  ["swan","鸣鸿馆","三皇子","男","taoist","架上供着一张断了弦的古琴。"],
  ["moon","照月台","长公主","女","peizhiwei","一局残棋停在长案上，黑子正围着白龙。"],
  ["orchid","兰昭宫","皇后","女","shenzhaotang","两扇绢屏掩住了写到一半的家书。"],
  ["lotus","芙蓉殿","贵妃","女","jiangxiu","水晶帘边有几瓣新落的芙蓉。"],
  ["jade","含章殿","淑妃","女","chilu","砚旁摊着一幅未署名的山水。"],
  ["cloud","栖云阁","贤妃","女","wenzhaoying","窗下的竹笼里，画眉叫了两声。"],
  ["pearl","凝香榭","昭仪","女","songqiyun","夜灯罩着薄纱，案上浮着一缕沉香。"],
  ["rain","听雨轩","婕妤","女","tangbi","檐水打在铜盂里，半开的箱笼中露出旧戏本。"],
] as const;
export const royalRooms=rooms.map(([id,name,role,gender,face,hint],i)=>({id:String(id),name,role,gender,face,hint,wing:i<4?"west":"harem",index:i}));
export const royalWings=[
  {id:"west",name:"西殿",hint:"东宫的车才到，两位皇子已经各自遣人来请。"},
  {id:"harem",name:"后宫",hint:"六宫各守一道门。值事内侍正在廊下交接钥匙。"},
];
const maidFaces=["xiaoman","jiuniang","liumian","sangxing","wenlan","xiezhezhi"];
const maids=royalRooms.filter(r=>r.wing==="harem").map((r,i)=>({
  ...r,id:"maid_"+r.id,role:r.name+"宫女",face:maidFaces[i],gender:"女" as const,
}));
export const royalSeats=[...royalRooms,...royalRooms.filter(r=>r.wing==="harem").map(r=>({
  ...r,id:"aid_"+r.id,gender:"男" as const,role:r.name+"内侍",face:"luqing" as const
})),...maids];
export const royalRoom=(id:string)=>royalRooms.find(r=>r.id===id);
export const hasHousehold=(sheets:Row)=>Object.values(sheets).some(s=>s?.royalSeat==="eastPalace");
const words=(v:unknown,max:number)=>typeof v==="string"?v.trim().replace(/[\r\n|<>]/gu," ").slice(0,max):"";
export function makeHousehold(data:unknown,sheets:Row,me:string){
  if(hasHousehold(sheets))throw Error("本朝宫籍已经入册。");
  if(!Array.isArray(data)||data.length!==royalSeats.length)throw Error("宫籍席位不全，未登记，稍后可重试。");
  const out:Row={};
  for(const seat of royalSeats){
    const p=data.find(r=>r?.seat===seat.id);
    const name=words(p?.name,16),age=p?.age,profile=words(p?.profile,130),goal=words(p?.goal,90);
    const aid=seat.id.startsWith("aid_"),maid=seat.id.startsWith("maid_");
    if(!/^[\p{Script=Han}]{2,6}$/u.test(name)||name===me||Object.hasOwn(sheets,name)||Object.hasOwn(out,name)
       ||!Number.isSafeInteger(age)||age<18||age>90||!profile||!goal)
      throw Error(seat.role+"的宫籍有误或重名，未登记，请重试。");
    const price=aid?Math.max(0,Math.min(100,Number.isSafeInteger(p.price)?p.price:0)):0;
    const portrait="/portraits/ancient/"+(seat.index<3?"spare-":"")+seat.face+".webp";
    out[name]={name,age,gender:seat.gender,role:seat.role,title:seat.role,occupation:seat.role,
      origin:"palace",isTownNpc:true,faction:aid||maid?"内廷":"皇室",palaceSeat:seat.id,royalSeat:seat.id,
      palaceStation:aid||maid?"harem":seat.id,portrait,avatarUrl:portrait,profile,background:profile,
      royalGoal:goal,royalPrice:price,royalDisposition:p.disposition==="open"?"open":"reserved",
      ...(maid?{maidRoom:seat.id.slice(5)}:{}),
      ...(aid?{eunuch:true,servesRoom:seat.id.slice(4),courtUniform:"eunuch",attire:uniformAttire("eunuch","男")}:{})};
  }
  return out;
}

// 旧宫籍已经有宗亲和六名内侍。只补缺席位，不重写旧人物，不因进城重发生成请求。
export function palaceMaids(sheets:Row,me:string){
  if(!hasHousehold(sheets))return {};
  const result:Row={};
  const names=["阿蘅","小满","照水","清和","芸香","霜序"];
  const jobs=["掌管钥匙，每把匙柄都缠了不同颜色的线。","最会看茶色，能从脚步声分清巡夜的班次。","常替主子把残稿烧掉，手边总备着一盆水。","从前照料画眉，隔着窗也能学得一声好鸟鸣。","跟尚衣局学过两年针线，认得各宫的暗纹。","收戏本时爱折书角，知道谁常从角门来。"];
  maids.forEach((seat,i)=>{
    if(Object.values(sheets).some(s=>s?.royalSeat===seat.id||s?.maidRoom===seat.id.slice(5)))return;
    let name=names[i];
    for(let k=2;name===me||Object.hasOwn(sheets,name)||Object.hasOwn(result,name);k++)name=names[i]+"·"+k;
    result[name]={name,gender:"女",age:21+i,role:seat.role,title:seat.role,occupation:seat.role,
      origin:"palace",isTownNpc:true,faction:"内廷",royalSeat:seat.id,palaceSeat:seat.id,maidRoom:seat.id.slice(5),
      palaceStation:"harem",portrait:"/portraits/ancient/"+seat.face+".webp",profile:jobs[i],background:jobs[i],
      royalDisposition:i%3===2?"reserved":"open"};
  });
  return result;
}
export function royalDirectory(sheets:Row,wing:string,present:string[],available:(name:string)=>boolean){
  const cards=Object.entries(sheets);
  return royalRooms.filter(r=>r.wing===wing||r.id===wing).map(r=>{
    const person=cards.find(([,s])=>s?.royalSeat===r.id);
    const servant=cards.find(([n,s])=>s?.servesRoom===r.id&&present.includes(n));
    const maid=cards.find(([n,s])=>s?.maidRoom===r.id&&available(n));
    const active=!!person&&available(person[0])&&person[1].palaceStation===r.id;
    return {id:r.id,room:r.name,role:r.role,name:person?.[0]||"",active,
      portrait:person?.[1].portrait||"",profile:words(person?.[1].profile,72),
      servant:servant?.[0]||"",maid:maid?.[0]||"",index:r.index,wing:r.wing};
  });
}
export function royalPrompt(sheets:Row,room:string){
  if(!royalRoom(room)&&room!=="west"&&room!=="harem"&&room!=="throne")return "";
  const kin=Object.entries(sheets).filter(([,p])=>p?.royalSeat&&!p.maidRoom&&!p.eunuch&&!p.dead&&p.alive!==false)
    .map(([name,p])=>[p.role,name,p.palaceStation===room?words(p.royalGoal,90):""]);
  if(!kin.length)return "";
  return "宗室人物（仅作小说资料，末项为在场者私愿，不直接说破）："+JSON.stringify(kin)+
    "。太子与诸皇子可因储位各自拉拢人手，公主与六宫各有利益。随玩家言行推进，也可置身事外。未经册立不得改储，传闻不能证明血统。潜入与买通内侍只改变位置，不能代替当事人选择。";
}
