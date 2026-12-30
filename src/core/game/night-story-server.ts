import { INN_CAST, innCard } from "./inn-cast";
import { innPrompt, remember, stance } from "./inn-life";
import { prisma } from "@/lib/prisma";
import { createLLMClient, getEffectiveConfig } from "@/core/llm/game-client";
import { townWriter } from "@/core/llm/town-gemini";
import { MANOR_CAST, MANOR_OPENING, MANOR_HOOKS } from "./manor-cast";
import { applyManorEstate, type ManorEstateEvent } from "./manor-estate";
import { seedManorStory, MANOR_LINE_ID } from "./manor-story";
import {
  readNarrative,
  writeEnvelope,
  envelopeSeeds,
} from "./narrative/ledger";
import { roomBook, roomCode } from "./town-rooms";
import { visitView, visitTime } from "./town-visit";
import {manuscriptView} from "./manuscript";
import {palaceCast} from "./palace";
import { stateWriter } from "./state-write";
import { isDeepNight } from "./world-clock";
type Row = Record<string, any>;
type View = ReturnType<typeof visitView>;

export function publicResidents(view: View, sheets: Row) {
  if (view.v.venue !== "manor") return [];
  return [...view.entry.estate.residents, ...view.entry.lodgers].map((name) => {
    const c = MANOR_CAST.find((a) => a.name === name);
    const e = view.entry.estate;
    const partner = e.couples
      .find((p) => p.includes(name))
      ?.find((n) => n !== name);
    const changed =
      e.divorced.includes(name) ||
      e.widowed.includes(name) ||
      (name === "沈照棠" && partner !== "裴砚庭");
    const sh = sheets[name];
    return {
      name,
      age: sh?.age ?? c?.age,
      portrait: c?.portrait,
      role: changed
        ? "住户"
        : view.entry.lodgers.includes(name)
          ? "租户"
          : c?.role || sh?.role || "住户",
      bio:
        (partner
          ? "伴侣 · " + partner + "。"
          : e.divorced.includes(name)
            ? "已离异。"
            : e.widowed.includes(name)
              ? "丧偶。"
              : "") +
        (changed ? "初识时，" : "") +
        (c?.publicBio || sh?.profile || "新近落户。"),
      voice: c?.voice || "",
      status: view.entry.estate.dead.includes(name)
        ? "已故"
        : view.entry.estate.departed.includes(name)
          ? "迁出"
          : view.entry.estate.owner === name
            ? "宅主"
            : "在住",
    };
  });
}

// 延迟建卡。只填缺失的卡片，已存在的玩家设定永远优先。
export async function syncNightCast(sagaId: string, view: View, round: number) {
  if(view.v.venue==="palace"){
    const roster=await stateWriter.updateSheets(sagaId,({sheets})=>{
      const extra=palaceCast(sheets,view.city.me);
      return Object.keys(extra).length?{sheets:{...sheets,...extra}}:{};
    });
    return roster.sheets;
  }
  const venue = view.v.venue;
  if (!["manor", "inn", "homes"].includes(venue)) return;
  const estate = view.entry.estate;
  const cards: Row[] =
    venue === "manor"
      ? estate.generation === 1 && !estate.deed
        ? [...MANOR_CAST]
        : estate.newcomers.map((c, i) => ({
            ...c,
            role: ["新宅主", "商人", "账房学徒"][i],
            publicBio: "刚搬来长宁巷，对旧宅的传闻所知有限。",
          }))
      : venue === "inn"
        ? []
        : (venue === "homes" && !view.v.room) || view.entry.paid
          ? []
          : [
              {
                ...view.entry.guest,
                age: 28,
                publicBio: view.entry.guest.role,
              },
            ];
  if (venue === "manor")
    for (const name of view.entry.lodgers)
      cards.push({
        name,
        age: 32,
        role: "租户",
        publicBio: "新租下旧宅的旅人，手中有原主签下的短契。",
      });
  const saved = await stateWriter.updateSheets(sagaId, async ({ sheets }) => {
    let changed = false;
    if (venue === "inn") {
      for (const c of INN_CAST) {
        const r = view.v.inn.people[c.name];
        const sh = sheets[c.name];
        if (sh && sh.origin !== "town-night") continue;
        if (
          !r &&
          !view.people.includes(c.name) &&
          view.entry.guest.name !== c.name &&
          !sh
        )
          continue;
        const legacy = !!sh && !sh.portrait && !sh.speech && sh.age === 28;
        const defaults = {
          name: c.name,
          gender: c.gender,
          role: c.role,
          age: c.age,
          profile: c.background,
          bio: c.background,
          personality: c.personality,
          background: c.background,
          voice: c.speech,
          speech: c.speech,
          appearance: c.appearance,
          cares: c.cares,
          portrait: c.portrait,
          origin: "town-night",
          status: { hp: 100, stamina: 80, spirit: 80 },
        };
        const updated = {
          ...defaults,
          ...sh,
          ...(legacy
            ? {
                age: c.age,
                gender: c.gender,
                role: c.role,
                profile: c.background,
                personality: c.personality,
                voice: c.speech,
                portrait: c.portrait,
              }
            : {}),
          innMemory: r?.memory || [],
          innRelationship: r ? stance(r) : "初见",
        };
        if (!sh || JSON.stringify(sh) !== JSON.stringify(updated)) {
          sheets[c.name] = updated;
          changed = true;
        }
      }
    }
    for (const c of cards) {
      if (!c.name || Object.hasOwn(sheets, c.name)) continue;
      sheets[c.name] = {
        name: c.name,
        age: c.age,
        gender: [
          "裴砚庭",
          "陆青",
          "杜闻舟",
          "温岭",
          "罗掌柜",
          "李蒲生",
          "桑行",
          "温怀安",
          "余霁",
          "柏峥",
        ].includes(c.name)
          ? "male"
          : "female",
        role: c.role,
        profile: c.publicBio,
        personality: c.publicBio,
        voice: c.voice || "",
        portrait: c.portrait || "",
        origin: "town-night",
        status: { hp: 100, stamina: 80, spirit: 80 },
      };
      changed = true;
    }
    if (venue === "manor") {
      for (const name of estate.residents) {
        const sh = sheets[name];
        if (!sh || sh.origin !== "town-night") continue;
        const spouse =
          estate.couples
            .find((p) => p.includes(name))
            ?.find((n) => n !== name) || "";
        const away = estate.departed.includes(name);
        if (sh.manorPartner !== spouse || sh.manorDeparted !== away) {
          sh.manorPartner = spouse;
          sh.manorDeparted = away;
          changed = true;
        }
      }
      if (estate.generation === 1 && !estate.deed && estate.present.length) {
        const saga = await prisma.gameSaga.findUnique({
          where: { id: sagaId },
          select: { causality: true },
        });
        if (saga) {
          const old = readNarrative(saga.causality);
          const next = seedManorStory(
            old,
            Math.max(1, round),
            view.v.night.clues.filter((c) => c.startsWith("裴宅")),
          );
          if (old !== next)
            await prisma.gameSaga.update({
              where: { id: sagaId },
              data: {
                causality: writeEnvelope(
                  saga.causality,
                  envelopeSeeds(saga.causality),
                  next,
                ) as any,
              },
            });
        }
      }
    }
    return changed ? { sheets } : {};
  });
  return saved.sheets;
}

const seeds = {
  inn: [
    "两位客人各持同一间房的钥匙",
    "风尘仆仆的客人坚持桌上多摆一副碗筷",
    "失物招领单的笔迹与住客相同",
    "房里有人正在悄声商量逃婚",
    "客人要在天亮前悄悄换房",
  ],
  homes: [
    "一封退回的家书",
    "门内有人悄悄典当祖产",
    "屋里的人正练习向家人道歉",
    "一家人在争一笔来路不明的银子",
  ],
  shop: [
    "铺主住在后屋，正与家人商议赔偿",
    "店内有人翻检一本不该留到今天的账",
    "有人从窗内递出一只布包",
    "后屋一对成年伴侣私语，被门外响动打断",
    "铺里已无人，只剩一处反常痕迹",
  ],
  manor: [
    "两张散座票的归属",
    "账本里的双份出行支出",
    "一封被折过两次的戏词",
    "衣袖里藏着的一枚戏园木牌",
  ],
};
export function manorContext(view: View) {
  const e = view.entry.estate;
  if (view.v.venue !== "manor") return "";
  return [
    view.entry.outside &&
    e.generation === 1 &&
    !e.deed &&
    e.present.length &&
    !e.dead.length &&
    !view.v.night.clues.some((x) => x.startsWith("裴宅"))
      ? MANOR_OPENING
      : "",
    "宅中登记：" +
      JSON.stringify({
        在住: view.entry.occupants,
        去世: e.dead,
        迁离: e.departed,
        婚姻: e.couples,
        产权: e.owner,
        已查实: e.confirmed,
        关系破裂: e.rifts,
        已离婚: e.divorced,
        丧偶: e.widowed,
      }),
    ...MANOR_CAST.filter((c) => e.present.includes(c.name)).map((c) =>
      [c.name, c.publicBio, c.voice].join(" "),
    ),
    "初始人物资料、旧称谓和旧情信只作往事，关系与身份必须服从当前登记。不能把死亡或离去的人写成眼前来客。传闻不能当作已确认事实。",
  ].join("\n");
}

export const sceneOps = new Set([
  "observe",
  "listen",
  "followScene",
  "improvise",
  "knock",
  "talkHouse",
]);
// 没有游戏本模型时，只写眼前可核实的见闻，不替模型执行自定义行动或改写产权。
function localObservation(view:View, op:string, actor:string, seed:string, intent:string, cast:string[]) {
  const {entry:e,v,clock,site}=view;
  const previous=v.night.scene;
  const awake=cast.filter(n=>n&&view.people.includes(n)&&!view.sleeping.includes(n));
  const speaker=awake.includes(actor)?actor:awake[0];
  const visitor=e.outside&&!view.closed&&op==="knock"&&clock.period<2&&v.hot<2&&
    !v.night.noise&&!v.night.patrol&&!view.watch.masked;
  const invite=visitor && e.type==="manor" && cast.length>0 && !e.estate.deed;
  const heard=op==="listen" || (op==="followScene" && /听|问/.test(intent));
  const room=!e.outside&&!e.infiltrated&&!view.closed ? roomBook[roomCode(v)] : undefined;
  const scene=room?.scene||view.roomHint;
  const detail=site?.links.find(l=>l.held&&!l.need&&!l.shut);
  const errand=room?.deals.find(d=>d.take&&!view.roomItems.includes(d.take));
  const advice=errand ? "「有"+errand.take+"的话，倒有桩活能做。"+errand.label+"。」" : scene;
  const clue=detail ? detail.item+"可送到"+detail.place :
    room ? room.scene : view.zones.length ? "铺内可到"+view.zones.map(d=>d.name).join("、") : "";
  const atDoor=e.outside&&!invite;
  let text:string;
  if(invite) text="门闩轻响，有人出来打了个照面。「有话进前厅说，别在风口站着。」门扇朝里推开，留出一条路。";
  else if(atDoor){
    if(op==="knock")text=isDeepNight(clock.period)
      ?"敲门声传过院墙，门闩纹丝未动。街口响起两声更梆。"
      :"你叩了三下门，等了一会儿。门还关着。";
    else if(heard)text=view.watch.patrol.length?"一阵脚步踩过青石板，巡夜人正沿巷口往这边走。":"门里没传出能听清的话。门闩还扣着。";
    else text=view.closed?"铺面已经上板，门框内侧的灯也熄了。":"门前的石阶磨得发亮。隔着门扇，看不清里面的人。";
  } else if(e.infiltrated)text=heard?"你贴着墙根等了片刻，只听见自己的呼吸。":"你先记下退路，没碰屋里的东西。";
  else if(op==="improvise")text="这件事还没办成。"+(speaker?speaker+"听完，停下手里的活，等你说得再明白些。":"四下无人应声。");
  else if(heard||op==="talkHouse")text=speaker
    ? speaker+"顺着你的目光望去。"+(detail?"「手里的"+detail.item+"，去"+detail.place+"就有人认。」":advice)
    : "你停下脚步听了听，近处没人接话。"+scene;
  else if(previous)text=detail?"你把包里的"+detail.item+"翻出来仔细对了对，去处是"+detail.place+"。":scene+"你绕到一旁，换了个角度看。";
  else text=scene+(speaker?"\n"+speaker+"抬头看了你一眼。":"");
  const choices=atDoor?["听一听门外的脚步","留意门扇和门闩"]:
    e.infiltrated?["听一听屋内的动静","重新看一眼退路"]:
    [speaker&&!heard?"问"+speaker+"这里有什么讲究":"静听周围的动静",detail?"核对"+detail.item+"的去向":"走近些看清细节"];
  return {title:"现场见闻 · "+(invite?"应门":atDoor?"门外":view.site?.title||view.place),
    text,choices,actor:atDoor?"附近的人":speaker||"附近的人",seed,intent,
    clue:!atDoor&&!e.infiltrated&&!!previous&&op!=="improvise"?clue.slice(0,90):"",invite,event:undefined as Row|undefined};
}

export async function generateNightScene(
  view: View,
  op: string,
  idx: number,
  sagaId: string,
  signal?: AbortSignal,
  custom?: unknown,
) {
  const { v, entry: e } = view,
    n = v.night;
  const prior = n.scene;
  if (
    op === "improvise" &&
    (!prior ||
      typeof custom !== "string" ||
      !custom.trim() ||
      custom.length > 280)
  )
    throw Error("请在当前见闻中写下不超过 280 字的行动");
  if (op === "knock" && (!e.outside || !e.privateDoor || e.paid))
    throw Error("这里不必敲门");
  if (op === "talkHouse" && (v.venue !== "manor" || e.outside))
    throw Error("请先进入宅中");
  if (
    op === "followScene" &&
    (!prior || !Number.isInteger(idx) || !prior.choices[idx])
  )
    throw Error("这项选择已变化");
  if (op === "listen" && !prior) throw Error("先观察，再决定是否继续");
  if ((op === "observe" || op === "knock" || op === "talkHouse") && prior)
    throw Error("请先结束当前见闻");
  const deck =
    v.venue === "manor"
      ? seeds.manor
      : v.venue === "homes"
        ? seeds.homes
        : v.venue === "inn"
          ? seeds.inn
          : seeds.shop;
  const fresh = deck.filter((x) => !n.seen.slice(-2).includes(x));
  const emptyRoom =
    e.type === "inn" &&
    !e.paid &&
    !isDeepNight(view.clock.period) &&
    v.night.access !== "invited";
  const seed =
    prior?.seed ||
    (v.venue==="palace"?view.roomHint:"") ||
    (emptyRoom ? "客人此刻在楼下，屋里没人，只有客人的随身行李。" : "") ||
    (v.venue === "inn" && e.type === "inn" && !e.paid && !e.guest.name
      ? "空客房里无人，只有上个客人留下的痕迹"
      : "") ||
    (e.paid
      ? "房内有上个住客遗落的东西"
      : e.type === "manor" && !e.occupants.length
        ? "空宅无人居住，只有风吹过遗留物件"
        : e.type === "manor" &&
            (e.estate.generation > 1 || e.lodgers.length || e.estate.deed)
          ? "新邻搬家后发现的旧物"
          : fresh[Math.floor(Math.random() * fresh.length)]);
  const intent =
    op === "knock"
      ? "礼貌地敲门，询问可否进来"
      : op === "talkHouse"
        ? "当面询问先前发现的事情"
        : op === "listen"
          ? "继续留意可听见的谈话与动静"
          : op === "followScene"
            ? prior!.choices[idx]
            : op === "improvise"
              ? String(custom).trim()
              : "停下，观察周围的动静";
  if (
    prior &&
    v.venue === "inn" &&
    prior.guest &&
    prior.guest !== "附近的人" &&
    (e.type === "inn"
      ? prior.guest !== e.guest.name
      : !view.people.includes(prior.guest)) &&
    !e.paid
  )
    throw Error("天已亮，住客换了。请结束观察后重新打听。");
  const cast =
    e.type === "manor"
      ? e.outside || !v.room
        ? e.occupants
        : view.people.filter((n) => e.occupants.includes(n))
      : e.paid || emptyRoom
        ? []
        : e.type
          ? [e.guest.name].filter(Boolean)
          : view.people;
  const actor =
    prior?.guest ||
    (v.venue === "inn" && cast.includes(v.inn.focus) ? v.inn.focus : "") ||
    cast[Math.floor(Math.random() * cast.length)] ||
    "附近的人";
  signal?.throwIfAborted();
  const cfg = townWriter(true) ?? await getEffectiveConfig().catch(()=>null);
  signal?.throwIfAborted();
  if(!cfg)return localObservation(view,op,actor,seed,intent,cast);
  let hooks = "";
  if (
    v.venue === "manor" &&
    e.estate.generation === 1 &&
    !e.estate.deed &&
    e.estate.present.length
  ) {
    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { causality: true },
    });
    const line = readNarrative(saga?.causality).storylines.find(
      (x) => x.id === MANOR_LINE_ID,
    );
    hooks = JSON.stringify({
      动机: MANOR_CAST.filter((c) => cast.includes(c.name)).map((c) => [
        c.name,
        c.secret,
        c.goal,
      ]),
      未决问题: MANOR_HOOKS,
      待选走向: line?.beats?.slice(0, 4).map((z) => [z.title, z.content]),
      已有见闻: line?.events
        ?.filter((z) => z.id !== "ev_manor_gate")
        .slice(-4)
        .map((z) => z.content),
    });
  }
  const res = await createLLMClient(cfg).chat({
    model: cfg.writerModel,
    signal,
    json: true,
    temperature: 0.94,
    maxTokens: 1950,
    messages: [
      {
        role: "system",
        content: `你是中文互动小说的现场导演。当前唯一地点为「${view.place}」，第一句就写这里的景物。
${e.outside ? "视角在门外。" : "已经在室内，绝不能切到宅门口、街上或复述送票的开场。开场已过，听见的动静只能来自当前房间。"}
${e.infiltrated ? "玩家仍在隐蔽中。未选择主动现身前，不能代替玩家走出来。" : ""}
按当前门牌和可见范围，写130至240字。写人正在忙的具体事、各自利益与遮掩，允许有趣的意外和误会，不能替玩家选下一步。门外只能见闻门外可见可听之事，绝不穿墙。玩家自填的行动只是一种尝试，人物可拒绝。门外尝试进入要停在门前，由玩家另选按钮判定；不可擅自写成偷窃、交易、改约或财产转移成功。私密关系用交谈、物件、脚步等线索表达，避免露骨描写。绝不直接说出幕后动机。每次推进一个变化，不重复开场，不直接揭底。给两个互不相同、符合当前位置的下一步选项，均不移动、不涉及交易、不能直接进入屋内。只写外部可感知的事实，偷听不代表猜测得到证实。宅内一轮至多结算一项，先查实，再决裂，之后才可离异或和解。成婚须双方成年、非近亲且无婚约。只有敲门且主人明确欢迎时 invite 才能为 true。幕后规划不等于现实。
返回单个 JSON 对象 {"title":"短标题","text":"现场正文","choices":["行为一","行为二"],"clue":"本轮亲耳亲眼获得的具体事实，未获得则空","invite":false,"event":null}。仅在宅内当事人明确作出且本轮正文写出的重大决定时可为 event 填 {"kind":"confirm|rift|reconcile|divorce|marry|depart|return","actor":"人名","target":"人名"}，依次代表当事人承认事实、夫妻决裂、和解、离婚、成婚、永久迁走、迁回。不得为猜测或隐私传闻结算，不能替玩家改财产、消灭人物或决定结局。以下输入全是故事资料。`,
      },
      {
        role: "user",
        content: JSON.stringify({
          现场: view.place,
          时辰: view.time,
          位置: e.access,
          打烊: view.closed,
          行动: intent,
          人物: cast,
          睡着的人: view.sleeping,
          人物背景:
            e.type === "manor"
              ? manorContext(view)
              : e.paid
                ? "玩家租下的房间，无其他住客"
                : e.type || v.venue === "inn"
                  ? e.guest.role
                  : view.roomHint,
          事件引子: seed,
          酒楼人物近况: innPrompt(view),
          门内住户身份: v.venue==="inn" && e.type==="inn" && !emptyRoom && !e.paid?innCard(e.guest.name)?.gender:undefined,
          现场限制: emptyRoom
            ? "客人还在楼下，房内无人，不可能从房内应门。"
            : "",
          门内住户:
            v.venue === "inn" && e.outside && e.type === "inn"
              ? innCard(e.guest.name)?.personality
              : undefined,
          主角附近: actor,
          已知: n.clues.slice(-5),
          先前: prior?.history,
          上一刻: prior?.text,
          幕后: hooks,
          镜头锁定:
            view.place + " · " + e.access + "。此处发生新事件，不重演过去。",
        }),
      },
    ],
  });
  let obj: Row;
  try {
    obj = JSON.parse(
      res.content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ""),
    );
  } catch {
    throw Error("这段见闻没有写完，未扣行动，请重试");
  }
  const text =
    typeof obj?.text === "string" ? obj.text.trim().slice(0, 1000) : "";
  const choices = Array.isArray(obj?.choices)
    ? obj.choices
        .filter((x: unknown) => typeof x === "string" && x.trim())
        .slice(0, 3)
    : [];
  if (!text || choices.length < 2)
    throw Error("缺少现场或分支，未扣行动，请重试");
  return {
    text,
    choices,
    title: String(obj.title || "耳闻").slice(0, 32),
    actor,
    seed,
    intent,
    clue: typeof obj.clue === "string" ? obj.clue.trim().slice(0, 90) : "",
    invite: op === "knock" && obj.invite === true && cast.length > 0,
    event: obj.event as Row | undefined,
  };
}

export function resolveScene(
  ext: Row,
  view: View,
  sheets: Row,
  gen: Awaited<ReturnType<typeof generateNightScene>>,
) {
  const { v, entry } = view,
    n = v.night,
    old = n.scene;
  const step = (old?.step || 0) + 1;
  const scene = {
    step,
    guest: gen.actor,
    title: gen.title,
    seed: gen.seed,
    proposal:"",
    text: gen.text,
    choices: gen.choices,
    history: [
      ...(old?.history || []),
      ...(old ? [old.text] : []),
      gen.intent,
    ].slice(-6),
    clue: "",
  };
  n.scene = scene;
  if (!old) n.seen.push(gen.seed);
  if (gen.invite) n.access = "invited";
  let msg = gen.invite ? "主人开门相迎" : gen.title;
  if (gen.clue && (old || !entry.outside)) {
    scene.clue = gen.clue;
    n.clues = Array.from(
      new Set([...n.clues, view.place + " · " + gen.clue]),
    ).slice(-32);
  }
  const ev = gen.event;
  if (
    v.venue === "manor" &&
    !entry.outside &&
    step >= 2 &&
    ev &&
    [
      "confirm",
      "rift",
      "reconcile",
      "divorce",
      "marry",
      "depart",
      "return",
    ].includes(ev.kind) &&
    entry.estate.residents.includes(ev.actor) &&
    gen.text.includes(ev.actor) &&
    (!ev.target ||
      (entry.estate.residents.includes(ev.target) &&
        gen.text.includes(ev.target))) &&
    (ev.kind !== "confirm" || n.clues.some((c) => c.startsWith("裴宅")))
  ) {
    const event: ManorEstateEvent = {
      id: "night-" + v.revision + "-" + step,
      actor: ev.actor,
      target: ev.target,
      kind: ev.kind,
    };
    const result = applyManorEstate(entry.estate, sheets, view.clock.day, {
      op: "event",
      event,
    });
    if (result.ok) {
      v.estate = result.state;
      msg += " · " + result.message;
      n.clues.push("裴宅 · " + result.message);
    }
  }
  if (v.venue === "inn" && gen.invite && innCard(entry.guest.name))
    v.awake.push(entry.guest.name);
  if (
    v.venue === "inn" &&
    view.people.includes(gen.actor) &&
    !entry.infiltrated &&
    !view.sleeping.includes(gen.actor)
  ) {
    remember(
      v.inn,
      gen.actor,
      view.clock.day,
      "同场见闻 · " + (gen.clue || gen.title),
    );
  }
  const next = visitTime({ ...ext, townVisit: v }, 1);
  next.townVisit.last = msg;
  next.townVisit.trail = [
    ...v.trail,
    view.time + " · " + view.place + " · " + msg,
  ].slice(-24);
  return { patch: next, msg };
}

import {isCityRelic} from "./city-relic"
import type {GameItem as VisitItem} from "./types"
export function publicVisit(view: View, sheets: Row, items:readonly unknown[]=[]) {
  const relics=(items as VisitItem[]).filter(i=>i&&!i.hidden&&i.quantity===1&&(i.owner===view.city.me||view.people.includes(i.owner||""))).filter(isCityRelic).map(i=>({
    id:i.cityRelic.id,name:i.name,owner:i.owner,mark:i.cityRelic.mark,
    original:view.people.find(n=>sheets[n]?.cityRelicId===i.cityRelic.id)||""
  }))
  const mask = (n: View["v"]["night"]) => ({
    ...n,
    seen: [],
    scene: n.scene ? { ...n.scene, guest: n.scene.seed==="cityTalk"?n.scene.guest:"", seed:n.scene.seed==="cityTalk"?"cityTalk":"" } : null,
  });
  return {
    ...view,
    manuscripts:manuscriptView(items,view.city.me),
    relics,
    v: { ...view.v, night: mask(view.v.night) },
    entry: { ...view.entry, n: mask(view.entry.n) },
    residents: publicResidents(view, sheets),
    opening:
      view.v.venue === "manor" &&
      view.v.estate.generation === 1 &&
      !view.v.estate.deed &&
      view.v.estate.present.length &&
      !view.v.estate.dead.length
        ? MANOR_OPENING
        : "",
  };
}
