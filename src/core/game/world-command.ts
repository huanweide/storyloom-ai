import {stockShadowPlan} from "./shadow-intent";

export type WorldDeclaration = {type:"shadow"|"market";who:string;me:string;text:string;people:string[]};

// 这里只分派输入。声明预览、物品与在场校验、人物回应仍由各自的服务端负责。
export function routeDeclaration(raw:string,me:string,names:string[],selected?:string):WorldDeclaration|undefined {
  const text=raw.trim();
  if(!text || /^(?:打听|询问|问问)|听说|如果|假如|是否|有没有|取消|收手|不想|不打算|不准备|不要|不去|别去|放弃|[?？]$/.test(text))return;
  const people=[...new Set(names.filter(n=>n && n!==me))];
  const spoken=people.filter(n=>text.includes(n)).filter(n=>!people.some(p=>p!==n && p.includes(n) && text.includes(p)));
  const who=spoken.length===1?spoken[0]:!spoken.length && selected && people.includes(selected)?selected:"";
  const shadow=!/偷听|偷看|偷学|偷笑|偷练|偷偷练|偷偷去|偷偷看|偷偷听/.test(text) && stockShadowPlan(text,who);
  if(shadow){
    const self=shadow.op==="mask"||shadow.op==="unmask";
    return {type:"shadow",who:self?me:who,me,text,people};
  }
  if(/换押|换当物|更换押品|押在|押给|押到|抵押|典当|死当|活当|当掉|当票|赎当|赎回|取回当物|寄拍|送拍|上拍|送去拍卖|提交.*拍卖|拍卖我的|拍卖「|竞卖「|履行契约|兑现承诺|恐吓|要挟|威胁|挑衅|激将|暗中(?:使用|用|施展|发动)|暗用|调包|偷偷使用|磕.*盯|当众笑|激他|趁.*(?:弹进|倒进|调包)/.test(text)) {
    return {type:"market",who,me,text:text.replace(/(?:拍卖|竞卖)「/,"寄拍「"),people};
  }
}

