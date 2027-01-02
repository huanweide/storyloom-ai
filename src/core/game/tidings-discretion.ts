import {wearingMarketMask} from "./market-mask";
import { canRetell, instant, speech, type Conversation, type Word } from "./tidings-network";

const restricted = /密信|密报|密道|密令|秘藏|秘闻|秘密|暗号|暗线|内应|内鬼|线人|底细|软肋|军饷|军机|兵防|布防|真身|真名|藏身|账本|账簿|暗账|把柄|行踪|刺客|追杀|谋反|禁地|绝学|藏宝图|传家|不传之秘|幕后|灭口|行刺|暗杀|贿赂|不可外传|守口如瓶/;
const significant = /下落|藏在|护卫|通缉|凶手|失踪|遗迹|丢失|宝物|秘境|药方|秘方|剑谱|绑架|悬赏|身世|去向|密室|内情|私事|真相|隐情/;

// 消息能转述和愿意向眼前人转述是两件事。只评估说话人实际听过的版本。
export function sensitivity(words:string) {
  return restricted.test(words) ? 2 : significant.test(words) ? 1 : 0;
}
export function canDisclose(s:Conversation & {relations?:Record<string,unknown>},who:string,word:Word,channel:"talk"|"public"|"broker"|"host"="talk"){
  if (!canRetell(word,who,instant(s)) || word.actor===s.me) return false;
  const rank=sensitivity(speech(word,who,instant(s)));
  if (!rank) return true;
  if (channel==="public") return false;
  const a=s.sheets[who];
  const relation=a?.relations?.[s.me] ?? s.relations?.[who];
  const level=Number(typeof relation==="object" && relation ? relation.level : relation ?? 0);
  const trust=Number(a?.relationState?.axes?.trust ?? 0);
  if (level<0 || trust<0) return false;
  // 专业柜台也只卖知情者同意出售的消息，机密还要有私人把握。
  if (rank===1 && (channel==="broker" || channel==="host")) return true;
  if (wearingMarketMask(s.ext,s.sheets,s.me,s.me)) return false;
  return rank===2 ? level>=4 || trust>=70 : level>=2 || trust>=35;
}

export function matchesQuestion(text:string,word:Word,who:string,at:number) {
  const topic=text.replace(/最近|有什么|有没有|可有|什么|关于|能否|请问|知道|打听|一下|听说过?|听闻过?|听到|消息|线索|传闻|风声|见闻|传言|动静|告诉我|说说|这里|近来|你们|新的|了吗|这边|这儿|这几天|新鲜事|[你您吗么呢的了是呀吧啊可？?，。！\s]/gu,"");
  const said=speech(word,who,at);
  if (!topic) return sensitivity(said)===0;
  if (/^(新货|货物|新东西|新到的货)$/.test(topic)) return word.target?.kind==="shelf" || /上架|新货|货物/.test(said);
  if (/渡口/.test(topic) && /渡口|渡[边头上]|[东西南北]渡|码头|港口/.test(said+" "+word.place) && !sensitivity(text) && !sensitivity(said)) return true;
  const weight=sensitivity(text);
  if (weight>sensitivity(said)) return false;
  const specific=text.match(restricted)?.[0] ?? text.match(significant)?.[0];
  if (specific && !said.includes(specific)) return false;
  if (word.target?.name && topic.includes(word.target.name) && said.includes(word.target.name)) return true;
  const stop=new Set(["哪里","在哪","是谁","何处","什么","怎么","如何","哪儿","近况"]);
  for(let i=0;i<topic.length-1;i++){
    const pair=topic.slice(i,i+2);
    if (!stop.has(pair) && said.includes(pair)) return true;
  }
  return false;
}
