import type {AttireState,AttireSlot,AttireStateV} from "./attire";

export type FashionStates=Partial<Record<AttireSlot,AttireStateV>>;
// 从预设重建外观，保留已脱槽位。空 worn 且没有 off 在旧档代表默认着装。
export function fittingAttire(fitting:Fitting,states:FashionStates={}):AttireState {
  const result:AttireState={worn:{},off:{},insertables:[]};
  for (const [key,name] of Object.entries(fitting.pieces)) {
    const slot=key as AttireSlot;
    const state=states[slot]??"worn";
    if (state==="off") result.off[slot]=name;
    else result.worn[slot]={name,slot,state};
  }
  return result;
}

// 从 V4.7 角色工坊 collection.ts 生成。按槽位试穿，关闭预览恢复实装。
export type Fitting = {name:string; pieces:Record<string,string>; colors:Record<string,string>};
export const fittings:Record<"male"|"female",Fitting[]> = {
  female: [
    {"name":"知夏","pieces":{"top":"海盐条纹衫","bottom":"深灰短褶裙","outer":"雪见短褂","underwear":"奶白棉质","shoes":"黑漆便鞋","accessory":"颈饰","hosiery":"白针织短袜"},"colors":{}},
    {"name":"青禾","pieces":{"top":"月白圆领衫","bottom":"苔青中裙","outer":"松风背心","underwear":"青瓷细边","shoes":"青缎绣鞋","accessory":"玉镯"},"colors":{}},
    {"name":"丹宁","pieces":{"top":"炭灰高领衫","bottom":"劲装长裤","outer":"麦色工装","underwear":"墨灰素面","shoes":"棕色搭扣鞋","accessory":"护腕"},"colors":{}},
    {"name":"绛梨","pieces":{"top":"浅杏短袖","bottom":"茶色长裙","outer":"莓红小袄","underwear":"莓果小花","shoes":"绛红小皮鞋"},"colors":{}},
    {"name":"霜月","pieces":{"top":"暮蓝背心","bottom":"灰蓝伞裙","outer":"墨紫坎肩","underwear":"浅紫缎边","shoes":"奶油平底鞋","accessory":"颈饰"},"colors":{}},
    {"name":"凌风","pieces":{"top":"月白圆领衫","bottom":"同色长裤","outer":"烟蓝长外套","underwear":"蓝白细条","shoes":"灰蓝布鞋"},"colors":{}},
    {"name":"朱砂","pieces":{"top":"海盐条纹衫","outer":"麦色工装","bottom":"同色长裤","shoes":"奶油平底鞋","underwear":"奶白棉质"},"colors":{"coat":"#bf3040","lining":"#f7dcc2","trousers":"#492939","boots":"#43232e"}},
    {"name":"琥珀","pieces":{"top":"浅杏短袖","outer":"松风背心","bottom":"劲装长裤","shoes":"黑漆便鞋","underwear":"蓝白细条"},"colors":{"coat":"#e67227","lining":"#ffebce","trousers":"#443345","boots":"#643927"}},
    {"name":"金盏","pieces":{"top":"暮蓝背心","outer":"烟蓝长外套","bottom":"同色长裤","shoes":"黑漆便鞋","underwear":"青瓷细边"},"colors":{"coat":"#efbf2c","lining":"#564425","trousers":"#314351","boots":"#5e402c"}},
    {"name":"嫩竹","pieces":{"top":"炭灰高领衫","bottom":"茶色长裙","shoes":"绛红小皮鞋","underwear":"莓果小花"},"colors":{"coat":"#91b633","lining":"#eff4d1","trousers":"#314832","boots":"#544933"}},
    {"name":"松绿","pieces":{"top":"月白圆领衫","bottom":"劲装长裤","shoes":"绛红小皮鞋","underwear":"青瓷细边"},"colors":{"coat":"#247448","lining":"#f8e8c4","trousers":"#173e38","boots":"#423331"}},
    {"name":"青瓷","pieces":{"top":"暮蓝背心","outer":"松风背心","bottom":"劲装长裤","shoes":"奶油平底鞋","underwear":"浅紫缎边"},"colors":{"coat":"#21b7b1","lining":"#f4f4e4","trousers":"#164759","boots":"#244150"}},
    {"name":"晴空","pieces":{"top":"月白圆领衫","outer":"莓红小袄","bottom":"茶色长裙","shoes":"棕色搭扣鞋","underwear":"浅紫缎边"},"colors":{"coat":"#75bdf0","lining":"#fff5e6","trousers":"#364772","boots":"#47647e"}},
    {"name":"群青","pieces":{"top":"炭灰高领衫","bottom":"深灰短褶裙","shoes":"黑漆便鞋","underwear":"奶白棉质"},"colors":{"coat":"#3459b3","lining":"#e3eff5","trousers":"#202c51","boots":"#283144"}},
    {"name":"紫罗兰","pieces":{"top":"浅杏短袖","outer":"莓红小袄","bottom":"劲装长裤","shoes":"棕色搭扣鞋","underwear":"蓝白细条"},"colors":{"coat":"#8650ad","lining":"#eadbf8","trousers":"#38294c","boots":"#3d2440"}},
    {"name":"桃花","pieces":{"top":"暮蓝背心","outer":"麦色工装","bottom":"苔青中裙","shoes":"灰蓝布鞋","underwear":"青瓷细边"},"colors":{"coat":"#ee8ba0","lining":"#fff2dc","trousers":"#6e3549","boots":"#794344"}},
    {"name":"酒红","pieces":{"top":"海盐条纹衫","outer":"竹青半袖","bottom":"茶色长裙","shoes":"棕色搭扣鞋","underwear":"墨灰素面"},"colors":{"coat":"#70263b","lining":"#edc3a6","trousers":"#322433","boots":"#302025"}},
    {"name":"栗棕","pieces":{"top":"月白圆领衫","outer":"烟蓝长外套","bottom":"苔青中裙","shoes":"奶油平底鞋","underwear":"莓果小花"},"colors":{"coat":"#925532","lining":"#ffe6b9","trousers":"#493125","boots":"#332422"}},
    {"name":"燕麦","pieces":{"top":"浅杏短袖","outer":"竹青半袖","bottom":"灰蓝伞裙","shoes":"绛红小皮鞋","underwear":"青瓷细边"},"colors":{"coat":"#dbba8c","lining":"#fff5df","trousers":"#5b504b","boots":"#63412e"}},
    {"name":"墨夜","pieces":{"top":"月白圆领衫","bottom":"劲装长裤","shoes":"绛红小皮鞋","underwear":"莓果小花"},"colors":{"coat":"#1c1e28","lining":"#cbc7c1","trousers":"#363c4c","boots":"#1e1923"}},
    {"name":"岩灰","pieces":{"top":"炭灰高领衫","outer":"雪见短褂","bottom":"深灰短褶裙","shoes":"黑漆便鞋","underwear":"浅紫缎边"},"colors":{"coat":"#848795","lining":"#e2e5e8","trousers":"#35384b","boots":"#2f333c"}},
    {"name":"月白","pieces":{"top":"栗色针织衫","outer":"麦色工装","bottom":"劲装长裤","shoes":"绛红小皮鞋","underwear":"莓果小花"},"colors":{"coat":"#f9f4e9","lining":"#8cabc2","trousers":"#516477","boots":"#c0a484"}},
  ],
  male: [
    {"name":"松柏","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"胡桃骑靴"},"colors":{"coat":"#446451","trousers":"#40382d","boots":"#583e2b"}},
    {"name":"赤岩","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"铜扣军靴","outer":"披风"},"colors":{"coat":"#914335","trousers":"#362a32","boots":"#322327"}},
    {"name":"霁川","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"墨蓝翘头靴"},"colors":{"coat":"#375583","trousers":"#333646","boots":"#59382a"}},
    {"name":"朔雪","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"黑革便靴","outer":"披风"},"colors":{"coat":"#827a70","trousers":"#3d484c","boots":"#342932"}},
    {"name":"墨衡","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"长靴"},"colors":{"coat":"#302e40","trousers":"#484353","boots":"#191e2c"}},
    {"name":"南星","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"胡桃骑靴"},"colors":{"coat":"#c69767","trousers":"#4c5549","boots":"#5d382a"}},
    {"name":"朱砂","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"铜扣军靴"},"colors":{"coat":"#bf3040","lining":"#f7dcc2","trousers":"#492939","boots":"#43232e"}},
    {"name":"琥珀","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"墨蓝翘头靴"},"colors":{"coat":"#e67227","lining":"#ffebce","trousers":"#443345","boots":"#643927"}},
    {"name":"金盏","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"黑革便靴"},"colors":{"coat":"#efbf2c","lining":"#564425","trousers":"#314351","boots":"#5e402c"}},
    {"name":"嫩竹","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"胡桃骑靴"},"colors":{"coat":"#91b633","lining":"#eff4d1","trousers":"#314832","boots":"#544933"}},
    {"name":"松绿","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"长靴"},"colors":{"coat":"#247448","lining":"#f8e8c4","trousers":"#173e38","boots":"#423331"}},
    {"name":"青瓷","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"胡桃骑靴"},"colors":{"coat":"#21b7b1","lining":"#f4f4e4","trousers":"#164759","boots":"#244150"}},
    {"name":"晴空","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"黑革便靴"},"colors":{"coat":"#75bdf0","lining":"#fff5e6","trousers":"#364772","boots":"#47647e"}},
    {"name":"群青","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"长靴"},"colors":{"coat":"#3459b3","lining":"#e3eff5","trousers":"#202c51","boots":"#283144"}},
    {"name":"紫罗兰","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"黑革便靴"},"colors":{"coat":"#8650ad","lining":"#eadbf8","trousers":"#38294c","boots":"#3d2440"}},
    {"name":"桃花","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"黑革便靴"},"colors":{"coat":"#ee8ba0","lining":"#fff2dc","trousers":"#6e3549","boots":"#794344"}},
    {"name":"酒红","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"胡桃骑靴"},"colors":{"coat":"#70263b","lining":"#edc3a6","trousers":"#322433","boots":"#302025"}},
    {"name":"栗棕","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"墨蓝翘头靴"},"colors":{"coat":"#925532","lining":"#ffe6b9","trousers":"#493125","boots":"#332422"}},
    {"name":"燕麦","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"黑革便靴"},"colors":{"coat":"#dbba8c","lining":"#fff5df","trousers":"#5b504b","boots":"#63412e"}},
    {"name":"墨夜","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"铜扣军靴"},"colors":{"coat":"#1c1e28","lining":"#cbc7c1","trousers":"#363c4c","boots":"#1e1923"}},
    {"name":"岩灰","pieces":{"underwear":"棉质平角裤","top":"猎装","bottom":"长裤","shoes":"铜扣军靴"},"colors":{"coat":"#848795","lining":"#e2e5e8","trousers":"#35384b","boots":"#2f333c"}},
    {"name":"月白","pieces":{"underwear":"棉质平角裤","top":"猎装","outer":"披风","bottom":"长裤","shoes":"墨蓝翘头靴"},"colors":{"coat":"#f9f4e9","lining":"#8cabc2","trousers":"#516477","boots":"#c0a484"}},
  ],
};

// 只记预设名和部件开关。数值从本地衣柜推导，客户端不能指定加成。
export function fittedLook(raw:unknown){
  const row=raw as {gender?:string;name?:string;states?:Record<string,unknown>}|null;
  if(!row||(row.gender!=="male"&&row.gender!=="female"))return;
  const preset=fittings[row.gender].find(p=>p.name===row.name);
  if(!preset)return;
  const states:FashionStates={};
  for(const slot of Object.keys(preset.pieces) as AttireSlot[]){
    const value=row.states?.[slot]??"worn";
    if(value!=="worn"&&value!=="loose"&&value!=="half"&&value!=="off")return;
    states[slot]=value;
  }
  const worn=Object.entries(states).filter(([,state])=>state!=="off").map(([slot])=>slot);
  if(!worn.length)return;
  return {preset,saved:{name:preset.name,gender:row.gender,states},hp:Math.min(12,2*worn.length),
    guard:worn.includes("outer")?1:0,speed:worn.includes("shoes")?1:0};
}
