export const GENERIC_NAME_RE =
  /^(他|她|那人|此人|有人|众人|旁人|路人|一名|一个|老者|老人|少年|少女|汉子|妇人|寡妇|鳏夫|老头|老妇|婢女|小厮|丫鬟|店小二|小二|掌柜|掌柜的|伙计|船夫|车夫|更夫|少年人|青年人|中年人|年轻人)$/;

export function isGenericName(name: string): boolean {
  return GENERIC_NAME_RE.test(String(name || "").trim());
}
