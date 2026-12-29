/**
 * 栖云酒楼 · 场景逻辑（纯函数）
 *
 * 服务端 innAct / innLife 的规则不变，这里只做「现场怎么摆」这一层的决定：
 *  - 房间编号与标题、简介
 *  - 酒意文字
 *  - 面对某位客人时能办哪些事（与旧 InnMenu 的准入门槛一一对应，条件改这里与测试即可）
 */

export type InnStageRoomId = "lobby" | "plum" | "bamboo" | "rain" | "coffer";

export const INN_STAGE_ROOMS: ReadonlyArray<{
  id: InnStageRoomId;
  name: string;
  hint: string;
}> = [
  { id: "lobby", name: "酒馆大堂", hint: "探听消息 · 购夜行囊" },
  { id: "plum", name: "梅字房", hint: "西廊客房" },
  { id: "bamboo", name: "竹字房", hint: "临窗客房" },
  { id: "rain", name: "听雨间", hint: "楼上客房" },
  { id: "coffer", name: "柜房", hint: "存取灵石 · 定期生息" },
];

export const INN_ROOM_LINES: Record<InnStageRoomId, string> = {
  lobby: "灯影摇在酒坛上，隔桌的人声压得很低。",
  plum: "西廊尽头的客房，窗纸透出一线灯火。",
  bamboo: "临窗一间，竹影扫过案几。",
  rain: "楼上最静的一间，檐角有滴水声。",
  coffer: "铜钱槽、票根、小秤，柜后一扇铁门关着金库。",
};

export const WINE_LEVELS = [
  "清醒",
  "微醺",
  "酒意渐浓",
  "脚步虚浮",
  "醉意深",
  "已停酒",
] as const;

export function wineLabel(wine: number) {
  const i = Math.max(0, Math.min(WINE_LEVELS.length - 1, Math.trunc(Number(wine) || 0)));
  return WINE_LEVELS[i];
}

/** 房间编号归一：空串（刚进楼）按大堂算，未知房间也落回大堂 */
export function stageRoomId(room?: string | null): InnStageRoomId {
  return INN_STAGE_ROOMS.some((r) => r.id === room) ? (room as InnStageRoomId) : "lobby";
}

export function innRoomMeta(room?: string | null) {
  const id = stageRoomId(room);
  return {
    id,
    name: INN_STAGE_ROOMS.find((r) => r.id === id)!.name,
    hint: INN_STAGE_ROOMS.find((r) => r.id === id)!.hint,
    line: INN_ROOM_LINES[id],
  };
}

export type InnGuestCard = {
  name: string;
  role?: string;
  age?: number | string;
  relation?: string;
  activity?: string;
  room?: string;
  sleeping?: boolean;
  offer?: boolean;
  trust?: number;
  served?: number;
  date?: number;
  favor?: number;
  goal?: string;
  work?: string;
  memory?: string[];
  visits?: number;
  speech?: string;
  bio?: string;
};

export type InnGuestAct = {
  op: string;
  label: string;
  hint: string;
};

/**
 * 面对某位在场客人时，这一屏能办的事。
 * 门槛与旧 InnMenu / innAct 对齐：
 *  - canAct：必须是在场可搭话的客人（掌柜不在 guests 里）
 *  - 熟客午后已在别处请过（served === day）就不再重复请席
 *  - 欠着交情（trust < 0）先赔礼，别的先不谈
 */
export function innGuestActs(
  a: InnGuestCard,
  ctx: { hall: boolean; infiltrated: boolean; day: number; canAct: boolean },
): InnGuestAct[] {
  const out: InnGuestAct[] = [];
  if (!ctx.canAct) return out;
  const push = (op: string, label: string, hint: string) => out.push({ op, label, hint });

  if (a.sleeping) push("rouse", "轻声唤醒", "叫醒对方，看她坐起身");
  if (!ctx.hall && !a.sleeping && ctx.infiltrated)
    push("reveal", "主动现身", "从暗处走出来，对方会问你怎么进来的");
  if (!ctx.hall) push("studyRoom", "察看随身物", "耗 1 行动 · 留意屋里的物件");

  if (!a.sleeping) {
    if ((a.trust ?? 0) < 0) {
      push("apologize", "解释与赔礼", "上回的旧账还没说清");
    } else {
      if (ctx.hall) {
        if (a.served !== ctx.day) {
          push("toast", "敬酒 · 8", "请对方喝一杯 · 酒意 +1");
          push("hostTea", "请茶 · 6", "清谈一盏，不易醉");
          push("feast", "请一桌菜 · 18", "整桌席面 · 交情涨得更快");
        }
        if (a.date === ctx.day) push("keepDate", "赴昨日之约", "对方已经在等你了");
        else if ((a.date ?? 0) < ctx.day) push("meet", "约明日再见", "约明日在大堂见面");
        if (a.offer || (a.date ?? 0) >= ctx.day)
          push("decline", "婉拒邀约", "不耗行动 · 把话说明白");
        if (a.favor === 1) push("repay", "接受回请", "对方回请 · 酒意 −1");
      }
      if (a.goal && !a.work)
        push("assist", "陪办 · " + a.goal, "答应陪对方一道办事");
      if (a.work === "help") {
        push("inspectSeal", "亲手查验", "耗 1 行动 · 亲手比对，才算自己的本事");
        push("delegateInn", "请对方代办", "对方自己查，你少学一手");
        push("quitHelp", "退出约定", "把东西还回去 · 交情 −1");
      }
      if (a.work === "sample") {
        push("inspectSeal", "核对样本", "耗 1 行动 · 再核一次留样");
        push("quitHelp", "退出约定", "把东西还回去 · 交情 −1");
      }
    }
  }
  return out;
}

/** 对白/神情：优先桌上招手，其次人物自己的声口，最后才退到背景 */
export function innGuestQuote(a: InnGuestCard) {
  if (a.offer) return "这边还有个位子，要不要坐一会儿？";
  return (a.speech || "").trim();
}

/** 最近的旧事（只取最后一条，供场景里的小字） */
export function innLastMemory(a: InnGuestCard) {
  const m = a.memory || [];
  return m.length ? m[m.length - 1] : "";
}
