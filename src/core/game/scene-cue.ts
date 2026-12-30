import { checkActionInput } from "./action-input";

export type SceneCue = "kiss" | "hug" | "talk" | "wake" | "inspect" | "withdraw" | "slap" | "kneel" | "stand" | "spank";

// 每条规则匹配整段谓语。宾语限当前对话中的单人，不能从姓名或多人里猜一个目标。
const actions: ReadonlyArray<readonly [SceneCue, RegExp]> = [
  ["kiss", /^(?:亲|吻|亲吻|轻吻)(?:上去|过去|一下|一口|了?(?:一下|一口)?(?:她|他|你|对方)(?:的?(?:额头|脸颊|脸|嘴唇|唇|手背))?(?:一下|一口)?)$/],
  ["kiss", /^(?:亲吻|接吻|吻住(?:了?(?:她|他|你|对方))?)$/],
  ["hug", /^(?:抱住|拥抱|搂住|抱紧|搂紧|抱抱)(?:了?(?:她|他|你|对方))?(?:一下)?$/],
  ["hug", /^抱(?:了抱|了)?(?:她|他|你|对方)(?:一下|一把)?$/],
  ["hug", /^(?:把|将)(?:她|他|你|对方)(?:抱|搂|揽)(?:进|入|在)了?怀(?:里|中)$/],
  ["talk", /^(?:(?:和|跟|与|同)(?:她|他|你|对方))?(?:交谈|聊天|说话|谈话|聊聊|对话)$/],
  ["wake", /^(?:叫醒|唤醒|摇醒|喊醒|拍醒|推醒)(?:了?(?:她|他|你|对方))?$/],
  ["wake", /^(?:把|将)(?:她|他|你|对方)(?:叫醒|唤醒|摇醒|喊醒|拍醒|推醒)了?$/],
  ["inspect", /^(?:查看|打量|观察|检查|端详|察看)(?:了?(?:她|他|你|对方))?(?:一下|一番)?$/],
  ["withdraw", /^(?:后退|往后退|向后退|退后|退开|退下|撤退|离开|退回|退走|抽身离开)(?:了?[一两二三几半]步)?$/],
  ["slap", /^(?:扇|打|抽|给)了?(?:她|他|你|对方)?(?:一记|一个|一|个)?(?:巴掌|耳光)$/],
  ["slap", /^(?:掌掴|扇耳光|打耳光)(?:了?(?:她|他|你|对方))?$/],
  ["kneel", /^(?:跪下|跪好|跪了下去|跪下来|跪在地上|双膝跪地)$/],
  ["stand", /^(?:站了?起来|站起身来?|起身|站好|站直|站立)$/],
  ["spank", /^(?:拍|打|抽)了?(?:她|他|你|对方)?(?:的|一下)?(?:屁股|臀部)(?:一下)?$/],
];

function matchAction(phrase: string): SceneCue | null {
  const predicate = phrase
    .replace(/[。.!！]+$/u, "")
    .replace(/^我?(?:(?:低头|俯身|凑上前|上前|伸手|抬手|弯腰|靠近)(?:去)?)?(?:(?:轻轻|轻柔|缓缓|慢慢|用力|重重|紧紧|仔细|认真|温柔)地?)?/u, "");
  return actions.find(([, pattern]) => pattern.test(predicate))?.[0] ?? null;
}

// 括号只划分动作边界，不能证明它真的发生过。外围文字必须能独立成句，
// 不能靠过滤几个否定词来推断其余所有句子都是命令。
const stage = /\([^()]*\)|【[^【】]*】|\[[^[\]]*\]|\*[^*]+\*/gu;
const quotes:Record<string,string>={"“":"”","「":"」","『":"』","‘":"’",'"':'"',"'":"'"};
function standaloneSpeech(fragment:string):boolean {
  if(!fragment)return true;
  let line=fragment.replace(/^[,。!]+|[,。!]+$/gu,"");
  if(!line)return true;
  if(quotes[line[0]]===line.at(-1))line=line.slice(1,-1);
  return /^(?:(?:早安|晚安|你好|谢谢|别怕|别担心|没事|不要怕|不用怕)[。.!]*|(?:怎么了|你还好吗|你没事吧|还好吗)[?。.!]*)$/u.test(line);
}

function extractAction(text:string):string|null {
  // 房间入口会截到 280 字符。沿用动作指令的 240 字符上限，避免截掉条件或疑问后误触。
  if(typeof text!=="string"||text.length>240)return null;
  const input=checkActionInput(text);
  if(!input.ok)return null;
  const line=input.text.normalize("NFKC").replace(/\s+/gu,"");
  const directions=line.match(stage);
  if(!directions)return line;
  if(directions.length!==1)return null;
  const [before,after]=line.split(stage);
  if(!standaloneSpeech(before)||!standaloneSpeech(after))return null;
  return directions[0].slice(1,-1);
}

export function sceneCue(text:string,scope:"scene"|"discipline"="scene"):SceneCue|null {
  const verb=extractAction(text)?.replace(/[。.!]+$/u,"");
  if(!verb)return null;
  // 第一人称“我罚她跪下”指向对方，“我跪下”只改变说话人的姿态。
  if(/^我?罚(?:她|他|你|对方)跪(?:下|好)?$/u.test(verb))return "kneel";
  if(/^我?罚(?:她|他|你|对方)站(?:好|直)?$/u.test(verb))return "stand";
  const order=verb.replace(/^(?:我?(?:命令|让|叫|令)(?:她|他|你|对方)|你)/u,"");
  if(/^(?:罚站|靠墙站好|站起来|站好|站直|站立)$/u.test(order))return "stand";
  if(/^(?:罚跪|跪好|跪下|跪下来|跪在地上|双膝跪地)$/u.test(order))return "kneel";
  if(/^我?掌责(?:了?(?:她|他|你|对方))?$/u.test(verb))return "spank";
  if(verb==="耳光")return "slap";
  const cue=matchAction(verb);
  if(scope==="discipline"&&(cue==="stand"||cue==="kneel"))return null;
  return cue;
}
