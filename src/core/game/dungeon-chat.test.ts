import { describe, expect, it } from "vitest";
import { analyzeChatText, applyFreeChat } from "./dungeon-chat";
import { normalizeTrainingState } from "./training-buttons";

describe("地牢命令和对话", () => {
  it.each(["不要跪下", "要跪下吗"])("%s 不改变命令对应的数值", text => {
    const state = normalizeTrainingState({
      rules: ["hygiene", "no_masturbation", "no_orgasm"],
      taming: 20, fear: 20, resistance: 30, stamina: 80,
    });
    const result = applyFreeChat({ state, text, actor: "甲", target: "乙", round: 1 });
    expect(result.ok).toBe(true);
    expect(result.state).toMatchObject({ taming: 20, fear: 20, resistance: 30 });
    expect(result.spent).toBe(0);
  });

  it.each([
    "她喊道，跪下", "曾有人说过，跪下", "她说了句，跪下", "你愿意的话，跪下", "别，跪下",
    "抬头，好不好", "跪下，行不行", "抬头，可以吗", "她讲，听我的", "命令你跪下了吗",
    "别跪", "不必跪好", "不用你给我跪下", "不许跪下", "不用抬头", "你看着我吗",
    "你能过来一下？", "趴下，好吗", "给我跪下？", "要不要照做", "怎么张嘴", "要跪下么",
    "我没有命令你跪下", "她说，跪下", "“跪下”", "要是你跪下就好了", "我跪下了",
    "我想让她跪下", "（我跪下）", "我在解释规矩", "她给我一本书", "她说：给我跪下！",
  ])("%s 不记命令", text => {
    const result = analyzeChatText(text);
    expect(result.tags).not.toContain("命令");
    expect(result.deltas.taming).toBeUndefined();
  });

  it.each([
    "抬起头来", "把腿分开", "快给我跪下去", "给我老老实实跪好", "现在就过来",
    "跪下", "跪好！", "跪", "请抬头", "看着我", "你过来", "趴下", "趴", "张嘴",
    "腿分开", "不许乱动", "守规矩", "我命令你跪下", "照做", "听我的", "给我跪下！",
    "乖，听话，看着我", "别跪下，抬头", "给我过来", "跪下，听我的", "过来一下",
  ])("%s 保留明确指令", text => {
    expect(analyzeChatText(text).tags).toContain("命令");
  });
});
