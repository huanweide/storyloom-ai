export const gameLimits = {
  minute: 0,
  day: 0,
  chars: 0,
  output: 8192,
} as const;

// 已按用户要求取消全局调用次数与字符硬限额，保留导出以兼容既有引用。
export function reserveGameCall(_now = Date.now(), _file?: string) {
  return;
}
