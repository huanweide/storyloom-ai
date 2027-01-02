/** 给只测单步结算的用例提供解析结果。私念和不认识的格式不交给规则层。 */
export async function singleIntent(system: string, user: string) {
  if (!system.includes("只解析本轮玩家意图")) return "";
  const line = user.split("\n").find(value => value.startsWith("1 · 输入 · "));
  if (!line || line.includes("本人私念")) return "";
  const start = line.indexOf('："');
  if (start < 0) return "";
  const firstSpan: string = JSON.parse(line.slice(start + 1));
  return JSON.stringify({aim:firstSpan,steps:[firstSpan],firstSpan,tags:[]});
}
