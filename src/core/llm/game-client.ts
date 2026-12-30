import {
  completeText as complete,
  getEffectiveConfig as globalConfig,
} from "./client";
import { townWriter } from "./town-gemini";
export { createLLMClient } from "./client";

// 默认优先使用全局设置页（AppSettings / .env）保存的模型；仅显式 STORYLOOM_TOWN_MODEL=gemini 时切 Gemini。
export async function getEffectiveConfig() {
  const game = townWriter(true);
  if (game) return game;
  return globalConfig();
}

export const completeText: typeof complete = async (system, prompt, opts) => {
  const config = opts?.config ?? (await getEffectiveConfig());
  return complete(system, prompt, { ...opts, config });
};
