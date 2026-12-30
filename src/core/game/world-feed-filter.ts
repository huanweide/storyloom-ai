/**
 * 世界动静 · 旧模板噪声过滤（v3.36.0）
 *
 * 用户原话：「有事情就重复，听说听说，这不是人类自然传音」「世事有些说了跟没说一样的也不要」。
 *
 * 旧引擎按散列派动词、截 16 个字当理由，留下了两类模板产物：
 *   ① 传音/递帖：`…说了一句听说了「花无瑕在藏经阁托人递了句`、`…递了名帖（听说了「…」，想弄明白；还没通传音，先递帖）`；
 *   ② `planWorldTick` 的散列事件：`…四处打听一桩旧事 / 托人递了句话出去 / 连着几夜没露面 / 收拾行李，像是要走`。
 * 新的 NPC 传音由 `world-npc-drama` 现写，不再带这些模板；旧存档里的残留在这里滤掉。
 */

/** 旧 drive/verb 模板拼出来的那一句（传音 / 递帖）。 */
const LEGACY_NOISE: RegExp[] = [
  /说了一句.{0,40}(听说了「|想弄明白|先递帖|还没通传音)/,
  /递了名帖（.{0,80}(听说了「|想弄明白|先递帖|还没通传音)/,
  /^听说了「.{0,40}」，想弄明白$/,
];

export function isLegacyNoise(text: string): boolean {
  const s = String(text || "").trim();
  if (!s) return false;
  return LEGACY_NOISE.some((re) => re.test(s));
}

/**
 * 旧 drive 模板开的线程：它的 topic 就是从截断的打听句里切出来的（「听说了「花无瑕在寝殿托人递了」），
 * 有的是空壳（一条消息都没有）、有的整段都是模型照着模板润色的「你说的我记下了」。
 * 这些都是旧函数推演的产物，新的 NPC 传音线程的 topic 取自传音正文本身，整条不再给人看。
 */
export function isLegacyThreadTopic(topic: unknown): boolean {
  const s = String(topic || "").trim();
  if (!s) return false;
  return /^听说了「/.test(s) || /^想弄明白/.test(s);
}

/** 旧 `planWorldTick` 的散列模板事件。 */
export function isLegacyWorldTickEvent(w: Record<string, unknown> | null | undefined): boolean {
  const src = String(w?.source || "");
  const text = String(w?.text || "");
  if (src.startsWith("intent:")) return true;
  return /四处打听一桩旧事|托人递了句话出去|连着几夜没露面|收拾行李[，,]\s*像是要走/.test(text);
}
