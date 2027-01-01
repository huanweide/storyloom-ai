/**
 * 章纲提示卡（2027-01-01）：起承转合 / 线A / 线B / 章末钩子
 *
 * 判据：前端多彩按钮显示的那几个提示，必须和章纲提示词里真正要求模型写的东西
 * 是**同一份来源**（提示词与界面亮通，不各写各的）。
 *
 * 纯函数、零 IO、可单测。
 */

export interface OutlineHintChip {
  key: "beats" | "lineA" | "lineB" | "hook";
  /** 界面按钮上的短标签 */
  label: string;
  /** 鼠标悬停 / 提示词里的说明 */
  hint: string;
  /** 界面配色（tailwind 文本色 token 名，仅作 class 拼装） */
  tone: "amber" | "sky" | "violet" | "rose";
}

export interface OutlineHintInput {
  /** 主线标题（来自项目的剧情线；没有就退「主线」） */
  mainTitle?: string;
  /** 副线标题 */
  subTitle?: string;
}

/** 固定顺序：起承转合 → 线A → 线B → 章末钩子 */
export function buildOutlineHintChips(input: OutlineHintInput = {}): OutlineHintChip[] {
  const lineA = (input.mainTitle || "").trim() || "主线";
  const lineB = (input.subTitle || "").trim() || "副线";
  return [
    {
      key: "beats",
      label: "起承转合",
      hint: "起 20%（开场立事）→ 承 35%（推进堆压）→ 转 30%（反转爆点）→ 合 15%（小结果）",
      tone: "amber",
    },
    {
      key: "lineA",
      label: "线A",
      hint: `主线「${lineA}」：本章主线走到哪一步`,
      tone: "sky",
    },
    {
      key: "lineB",
      label: "线B",
      hint: `副线「${lineB}」：本章副线怎么呼应`,
      tone: "violet",
    },
    {
      key: "hook",
      label: "章末钩子",
      hint: "结尾留一个悬念 / 反转，让读者想看下一章",
      tone: "rose",
    },
  ];
}

/**
 * 章纲提示词里的结构要求块——与界面提示卡同源（同一份 chips 字段）。
 * 返回的多行文本直接拼进 outlineSystem。
 */
export function formatOutlineHintBlock(chips: OutlineHintChip[]): string {
  const lines = chips.map((c) => `- 【${c.label}】${c.hint}`);
  return [
    "【本章章纲必须逐项写清以下结构（一项都不能少）】",
    ...lines,
    "",
    "格式约定（便于确认与阅读）：每一节单独起行，用【起】【承】【转】【合】【线A】【线B】【章末钩子】做小节标题；",
    "每节 1-3 句，写「发生什么」（具体动作 / 信息 / 结果），不写空泛形容；总字数 300-600 字，纯文本输出。",
  ].join("\n");
}
