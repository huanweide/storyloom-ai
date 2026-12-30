/**
 * 角色性别核对：轻量 LLM 调用（v3.69.0）
 *
 * 只负责「读已有档案 → 问一次模型 → 收回带依据的结论」。
 * 落不落账由 acceptedGender / 调用方决定；这里不写数据库。
 */
import { completeText } from "@/core/llm/game-client";
import {
  buildGenderInferencePrompt,
  buildGenderEvidence,
  parseGenderInference,
  type GenderInference,
} from "./character-gender";

/** 只问一次模型，把原始回话交回去（判断由 gender-check 的 judgeCharacterGender 统一收口）。 */
export async function askCharacterGenderRaw(sheet: Record<string, unknown>): Promise<string> {
  const { system, user } = buildGenderInferencePrompt(sheet);
  return await completeText(system, user, { temperature: 0.1, maxTokens: 180, json: true });
}

export async function inferCharacterGender(sheet: Record<string, unknown>): Promise<GenderInference> {
  try {
    const raw = await askCharacterGenderRaw(sheet);
    // v3.70.0：摘句须真出自这张档案的原文
    return parseGenderInference(raw, buildGenderEvidence(sheet));
  } catch (e) {
    return {
      gender: "",
      confidence: "low",
      evidence: "",
      reason: `llm_error:${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`,
      accepted: false,
    };
  }
}
