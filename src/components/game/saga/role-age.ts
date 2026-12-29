/** 只展示已有档案，不从外貌、职业、立绘倒推年龄。 */
export function ageMark(value:unknown):string {
  const s=typeof value==="number"&&Number.isFinite(value)&&value>=0?String(Math.floor(value)):typeof value==="string"?value.trim():"";
  if(!s||/^(?:未知|不详|无|未知年龄|保密|\?)$/.test(s))return "年岁不详";
  if(/^[0-9零〇一二两三四五六七八九十百千万]+$/.test(s))return s+"岁";
  return s.slice(0,20);
}
