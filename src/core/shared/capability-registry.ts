/**
 * capability-registry.ts —— 能力注册表 + 确认闸门（W8，吸收 InkOS harness/contracts.ts 的 ActionRisk 思路）
 *
 * 三类动作：
 *   · read                —— 直接执行，无需确认
 *   · recoverable-write   —— 可回退写入（有撤销/快照），直接执行，但注册表里写明回退方式
 *   · destructive-write   —— 破坏性写入（删全书/覆盖章节/批量重写/清空世界…），必须带确认才能执行
 *
 * 纯函数、零依赖。API 路由调用示例：
 *   assertActionAllowed("chapter.overwrite", { confirmed: body.confirm === true });
 *   // 没有 confirmed → 抛 ActionConfirmationRequiredError（code = "ACTION_CONFIRMATION_REQUIRED"）
 */

export type ActionRisk = "read" | "recoverable-write" | "destructive-write";

export interface CapabilityDefinition {
  readonly id: string;
  readonly title: string;
  readonly risk: ActionRisk;
  readonly description?: string;
  /** recoverable-write：怎么回退（撤销快照 / 版本历史 / 备份文件） */
  readonly undo?: string;
}

export const ACTION_CONFIRMATION_REQUIRED = "ACTION_CONFIRMATION_REQUIRED";

export class ActionConfirmationRequiredError extends Error {
  readonly code = ACTION_CONFIRMATION_REQUIRED;
  readonly capabilityId: string;
  constructor(capabilityId: string, title?: string) {
    super(`「${title || capabilityId}」会覆盖或删除已有内容，需要用户确认后才能执行（confirmed=true）`);
    this.name = "ActionConfirmationRequiredError";
    this.capabilityId = capabilityId;
  }
}

export class UnknownCapabilityError extends Error {
  readonly code = "UNKNOWN_CAPABILITY";
  readonly capabilityId: string;
  constructor(capabilityId: string) {
    super(`未注册的能力：${capabilityId}`);
    this.name = "UnknownCapabilityError";
    this.capabilityId = capabilityId;
  }
}

/** 内置能力表：Storyloom 的高风险动作都登记在这里（新动作先登记再用） */
export const BUILTIN_CAPABILITIES: readonly CapabilityDefinition[] = [
  // ── read ──
  { id: "project.read", title: "读取项目", risk: "read" },
  { id: "chapter.read", title: "读取章节", risk: "read" },
  { id: "tavern.import_preview", title: "预览酒馆卡/预设", risk: "read" },
  { id: "tavern.export", title: "导出角色卡", risk: "read" },
  // ── recoverable-write ──
  { id: "project.update_meta", title: "修改项目资料", risk: "recoverable-write", undo: "写前快照，可恢复旧值" },
  { id: "chapter.save_draft", title: "保存章节草稿", risk: "recoverable-write", undo: "版本历史 / 章节快照" },
  { id: "game.item_edit", title: "修改物品", risk: "recoverable-write", undo: "上一轮 GameState 快照" },
  { id: "tavern.import_character", title: "导入酒馆角色卡", risk: "recoverable-write", undo: "删除导入的角色卡即可（先在预览里确认）" },
  { id: "tavern.import_preset", title: "导入酒馆预设", risk: "recoverable-write", undo: "在创意工坊删除导入的预设" },
  // ── destructive-write ──
  { id: "project.delete_book", title: "删除全书", risk: "destructive-write", description: "删除整个项目及其全部章节/角色/世界书" },
  { id: "chapter.overwrite", title: "覆盖已有章节", risk: "destructive-write", description: "用新正文覆盖已存在的章节正文" },
  { id: "chapter.batch_rewrite", title: "批量重写章节", risk: "destructive-write", description: "一次覆盖多章正文" },
  { id: "world.clear", title: "清空世界", risk: "destructive-write", description: "清空世界书/设定数据" },
];

const builtinById: ReadonlyMap<string, CapabilityDefinition> = new Map(BUILTIN_CAPABILITIES.map((c) => [c.id, c]));

export function getCapability(id: string): CapabilityDefinition | undefined {
  return builtinById.get(id);
}

export function riskOf(id: string): ActionRisk {
  const def = builtinById.get(id);
  if (!def) throw new UnknownCapabilityError(id);
  return def.risk;
}

export function listCapabilities(risk?: ActionRisk): readonly CapabilityDefinition[] {
  return risk ? BUILTIN_CAPABILITIES.filter((c) => c.risk === risk) : BUILTIN_CAPABILITIES;
}

/** 是否需要用户确认才能执行 */
export function requiresConfirmation(id: string): boolean {
  return riskOf(id) === "destructive-write";
}

export interface ActionGateContext {
  /** 用户是否明确确认（destructive-write 必填 true） */
  readonly confirmed?: boolean;
}

/**
 * 闸门：read / recoverable-write 直接放行；destructive-write 未 confirmed 抛 ActionConfirmationRequiredError。
 * 返回原能力定义（方便调用方记录日志）。
 */
export function assertActionAllowed(id: string, ctx?: ActionGateContext): CapabilityDefinition {
  const def = builtinById.get(id);
  if (!def) throw new UnknownCapabilityError(id);
  if (def.risk === "destructive-write" && ctx?.confirmed !== true) {
    throw new ActionConfirmationRequiredError(def.id, def.title);
  }
  return def;
}

/** 便捷包装：通过闸门再执行 */
export async function runGated<T>(id: string, ctx: ActionGateContext | undefined, fn: (def: CapabilityDefinition) => Promise<T> | T): Promise<T> {
  const def = assertActionAllowed(id, ctx);
  return await fn(def);
}
