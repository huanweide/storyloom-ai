// 临时（v3.80 验收用）：本机沙箱里 node 子进程 spawn 报 EPERM，而 vite 初始化时会 exec("net use") 探测网络盘。
// 仅把 child_process.exec 换成「立即回调失败」，让 vite 走默认 realpath；测试本身不依赖子进程。
const cp = require("node:child_process");
cp.exec = function (cmd, opts, cb) {
  if (typeof opts === "function") cb = opts;
  if (typeof cb === "function") queueMicrotask(() => cb(new Error("exec disabled in sandbox preload")));
  return { on() {}, kill() {}, unref() {} };
};
