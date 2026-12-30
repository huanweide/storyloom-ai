/**
 * 角色卡 PATCH 的白名单合并（v3.69.0 修补）
 *
 * 白名单只决定「这次前端允许改哪些字段」，不是整张卡的全部。
 * 引擎写在卡上的其它字段——witnessed、experiences、biography/biographyMeta、
 * mood、attire、wardrobeOwned、weapons、moves、createdAt……——必须从 prev 原样带过去。
 * 否则只改一个性别、一个头衔，就会悄悄丢掉这个人的旁白、经历与小传。
 */
export function buildCharacterSheetWrite(
  prev: Record<string, unknown> | null | undefined,
  resolvedNext: Record<string, unknown>,
  nextName: string,
  allowed: readonly string[],
  now: string = new Date().toISOString(),
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {
    ...(prev && typeof prev === "object" ? prev : {}),
    name: nextName,
    updatedAt: now,
  };
  for (const k of allowed) {
    if (resolvedNext[k] !== undefined) cleaned[k] = resolvedNext[k];
  }
  return cleaned;
}
