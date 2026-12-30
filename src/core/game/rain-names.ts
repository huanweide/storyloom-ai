// 固定角色与居民共用名字索引。姓名先留出，人物卡仍到获准见面后才建立。
export const RAIN_NAMES = ["沈照微","林照雪","裴砚","温芷","燕拾"] as const;
export const TOWER_OWNER = RAIN_NAMES[0];
export const isRainName = (name:string) => RAIN_NAMES.some(n=>n===name);

