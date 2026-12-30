export const verbs = ["intercept","feint","swap","intimidate","provoke","covert_use","pawn","redeem","accept","haggle","submit",
  "bid","open","pass","call","inspect","praise","disparage","whisper","mask","fulfil","leave","speak"] as const;
export type Verb = typeof verbs[number];

export function numberIn(text:string): number | undefined {
  const match=text.match(/-?\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+/u);
  if(!match)return;
  if (/^-?\d/.test(match[0])) return Number(match[0]);
  const digits:Record<string,number>={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  const units:Record<string,number>={十:10,百:100,千:1000,万:10000};
  let value=0, digit=0;
  for(const ch of match[0]){
    if(ch in digits) digit=10*digit+digits[ch];
    else {value+=(digit||1)*units[ch];digit=0}
  }
  return value+digit;
}

export function intent(text:string): Verb {
  if (/^(退场|离场|离席|告辞)$/.test(text)) return "leave";
  if (/^(蒙面|遮面|戴上面具|摘面|摘下面具)$/.test(text)) return "mask";
  if (/假标|虚标|伪标/.test(text)) return "feint";
  if (/截标|拦标/.test(text)) return "intercept";
  if (/换押|换当物|更换押品/.test(text)) return "swap";
  if (/赎回|赎当|赎出|取回当物/.test(text)) return "redeem";
  if (/还价|再加一点|太低|抬一抬|多给|拉.+担保|作保/.test(text)) return "haggle";
  if (/^(成交|同意|就这么定|收下当票|确认典当|就按这个价)[。！!]*$/.test(text)) return "accept";
  if (/抵押|典当|死当|活当|押在|押给|当掉|押上柜|押到/.test(text)) return "pawn";
  if (/寄拍|送拍|下次.*拍|提交.*拍|拍卖我的|拍卖承诺|上拍|暗拍承诺/.test(text)) return "submit";
  if (/兑现|履约|履行|行使契约|执行契约|凭契/.test(text)) return "fulfil";
  if (/暗中|偷偷|悄悄用|趁.*(?:用|撒|弹|倒进|塞|调包)|加料|调包|递暗号|暗用|开锁|下药/.test(text)) return "covert_use";
  if (/挑衅|讥讽|嘲|买不起|笑他|笑她|胆小鬼|激将|没胆|不敢跟/.test(text)) return "provoke";
  if (/威胁|恐吓|施压|把柄|密信|磕.*盯|刀.*横|横.*刀|逼他|逼她|门闩|要挟/.test(text)) return "intimidate";
  if (/验货|鉴定|看清|查验|看一眼|问底细|问来路|察看/.test(text)) return "inspect";
  if (/唱衰|贬低|不值|赝品/.test(text)) return "disparage";
  if (/捧价|抬价|吹捧|叫好/.test(text)) return "praise";
  if (/耳语|递眼色|低声|悄声/.test(text)) return "whisper";
  if (/放弃|弃拍|让拍|不跟/.test(text)) return "pass";
  if (/落槌|落锤|请槌|敲锤|揭标/.test(text)) return "call";
  if (/开拍|开场|上台|开始竞拍/.test(text)) return "open";
  if (/举牌|截胡|跟价|跟一口|加价|跳价|出价|递价|暗标|密封报价|我出|跟到|^\d+$/.test(text)) return "bid";
  return "speak";
}

export function bidAmount(text:string,next:number,price:number) {
  if (/跟一口|举牌$|跟价$/.test(text)) return next;
  const amount=numberIn(text.replace(/^.*(?:出价|截胡|暗标|我出|加价|跳价|举牌|跟到|递价)/,""));
  if (amount==null) return next;
  return /加价/.test(text) ? price+amount : amount;
}
export function terms(text:string) {
  const reserve = numberIn(text.split(/底价|起价/)[1] || "") ?? 10;
  const pledge = text.match(/(?:承诺|许诺|契书|卖契)[：:「\s]*(.+?)(?:」|[，,。]?底价|[，,。]?起价|$)/)?.[1]?.trim();
  return {reserve,pledge};
}
