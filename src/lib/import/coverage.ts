/** 按原顺序均匀取点，保留首尾，不重编号。 */
export function spread<T>(rows: readonly T[], count: number): T[] {
  if (rows.length <= count) return rows.slice();
  if (count <= 1) return rows.slice(0, Math.max(0,count));
  return Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]!);
}

/** 独立段落分隔，避免把截断处拼成人名或同一句证据。 */
export function excerpt(text:string, budget:number):string {
  if(text.length<=budget) return text;
  if(budget<15) return text.slice(0,budget);
  const gap="\n…\n";
  const size=Math.floor((budget-2*gap.length)/3);
  const mid=Math.floor((text.length-size)/2);
  return [text.slice(0,size),text.slice(mid,mid+size),text.slice(-size)].join(gap);
}
