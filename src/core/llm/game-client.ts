import {
  completeText as complete,
  getEffectiveConfig as globalConfig,
} from "./client";
import { townWriter } from "./town-gemini";
export { createLLMClient } from "./client";

// 游戏本与小说写作分开选模型，密钥只随请求取自环境。
export async function getEffectiveConfig() {
  if (process.env.STORYLOOM_TOWN_MODEL === "default") return globalConfig();
  const game = townWriter(true);
  if (!game) throw Error("游戏本未读取到 Gemini 环境配置，未调用其他模型。");
  return game;
}

export const completeText: typeof complete = async (system, prompt, opts) => {
  const config = opts?.config ?? (await getEffectiveConfig());
  return complete(system, prompt, { ...opts, config });
};
