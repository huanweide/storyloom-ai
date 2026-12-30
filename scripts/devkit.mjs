#!/usr/bin/env node
// Storyloom 开发小工具（2026-12-20 复盘固化：把每次临时手写的探针/重启/跑测脚本收进一个入口）
// 用法（必须在 storyloom-ai 目录下跑）：
//   node scripts/devkit.mjs status                 健康 + 版本对齐 + 日志尾行 + 端口占用
//   node scripts/devkit.mjs restart [--clean]      杀掉 3001 监听 → （可选清 .next）→ 后台起 next dev → 等 health 200
//   node scripts/devkit.mjs probe <sessionId> [--save=file] [--restore=file] [--json]
//                                                  看/存/还原试玩本会话（人物卡衣着、藏衣名单、本性、最近事件）
//   node scripts/devkit.mjs verify [--full] [文件...]   tsc 0 + vitest（给文件只跑这些；--full 或不给跑全量）
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const UPGRADE = path.resolve(ROOT, "..", "storyloom-upgrade");
const PORT = Number(process.env.PORT || 3001);
const BASE = `http://127.0.0.1:${PORT}`;
const argv = process.argv.slice(2);
const cmd = argv[0] || "status";
const flags = {};
const pos = [];
for (const a of argv.slice(1)) {
  if (a.startsWith("--")) { const i = a.indexOf("="); if (i > 0) flags[a.slice(2, i)] = a.slice(i + 1); else flags[a.slice(2)] = true; }
  else pos.push(a);
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.setTimeout(800);
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("timeout", () => { s.destroy(); resolve(false); });
    s.once("error", () => resolve(false));
  });
}
async function health() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(`${BASE}/api/health`, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}
function listenerPids(port) {
  if (process.platform === "win32") {
    const r = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
    const pids = new Set();
    for (const line of String(r.stdout || "").split(/\r?\n/)) {
      if (!line.includes("LISTENING")) continue;
      const cols = line.trim().split(/\s+/);
      if (cols[1] && cols[1].endsWith(":" + port)) pids.add(cols[cols.length - 1]);
    }
    return [...pids].filter((x) => /^\d+$/.test(x));
  }
  const r = spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
  return String(r.stdout || "").split(/\s+/).filter((x) => /^\d+$/.test(x));
}
function latestLog() {
  try {
    const logs = fs.readdirSync(UPGRADE).filter((f) => /^dev.*\.log$/i.test(f)).map((f) => path.join(UPGRADE, f));
    logs.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return logs[0] || null;
  } catch { return null; }
}

async function cmdStatus() {
  const open = await portOpen(PORT);
  const h = await health();
  const pids = listenerPids(PORT);
  const ver = "v" + pkg.version;
  console.log(`[status] package.json ${ver} · 端口 ${PORT} ${open ? `监听中 pid=${pids.join(",") || "?"}` : "无人监听"}`);
  if (!h) { console.log(`[status] ✗ ${BASE}/api/health 不通`); process.exitCode = 1; return; }
  const okVer = h.version === ver;
  console.log(`[status] health version=${h.version} db=${h.db?.ok} llm=${h.llm?.ok} ${okVer ? "✓ 版本对齐" : `✗ 版本不一致（期望 ${ver}；dev 是旧进程或没热更）→ node scripts/devkit.mjs restart`}`);
  if (!okVer) process.exitCode = 1;
  try {
    const r = await fetch(`${BASE}/changelog`);
    const html = await r.text();
    console.log(`[status] /changelog HTTP ${r.status} 含 ${ver}: ${html.includes(ver) ? "是" : "否"}`);
  } catch { /* ignore */ }
  const log = latestLog();
  if (log) {
    const tail = fs.readFileSync(log, "utf8").split(/\r?\n/).filter((l) => l.trim()).slice(-4);
    console.log(`[status] 最新日志 ${path.basename(log)} 尾行：`);
    for (const l of tail) console.log("   " + l.slice(0, 180));
  }
}

async function cmdRestart() {
  for (const pid of listenerPids(PORT)) {
    console.log(`[restart] 结束旧监听 pid=${pid}`);
    spawnSync("taskkill", ["/PID", pid, "/T", "/F"], { stdio: "ignore" });
  }
  await new Promise((r) => setTimeout(r, 1200));
  if (flags.clean) {
    console.log("[restart] 清理 .next");
    fs.rmSync(path.join(ROOT, ".next"), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  fs.mkdirSync(UPGRADE, { recursive: true });
  const log = path.join(UPGRADE, "dev.log");
  const out = fs.openSync(log, "w");
  // 仅给本项目的 Gemini 客户端复用当前 Windows 回环代理，其他服务仍走原网络。
  const env = { ...process.env };
  // 编辑器可能早于用户配置启动。只往本次服务进程注入，不持久化或记录。
  if(process.platform==="win32"&&!env.GEMINI_API_KEY&&env.STORYLOOM_TOWN_MODEL!=="default"){
    const fromUser=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
      "[Console]::Write([Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User'))"],
      {encoding:"utf8",windowsHide:true,timeout:4000});
    if(fromUser.status===0&&fromUser.stdout?.trim())env.GEMINI_API_KEY=fromUser.stdout.trim();
  }
  if (process.platform === "win32" && env.GEMINI_API_KEY && !env.STORYLOOM_GEMINI_PROXY) {
    const local = spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
      "$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy([uri]'https://generativelanguage.googleapis.com'); if($p.IsLoopback -and $p.Scheme -eq 'http'){$p.GetLeftPart([UriPartial]::Authority)}"],
      { encoding:"utf8", windowsHide:true, timeout:4000 });
    const proxy = local.stdout?.trim();
    if (proxy && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(proxy)) env.STORYLOOM_GEMINI_PROXY=proxy;
  }
  const child = spawn("cmd.exe", ["/c", "npx", "next", "dev", "-p", String(PORT)], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out], windowsHide: true });
  child.unref();
  fs.closeSync(out);
  console.log(`[restart] 已后台启动（日志 ${log}），等 health…`);
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const h = await health();
    if (h && h.db && h.llm) {
      const pids = listenerPids(PORT);
      console.log(`[restart] ✓ ${h.version} pid=${pids.join(",") || "?"} db=${h.db.ok} llm=${h.llm.ok} ${h.version === "v" + pkg.version ? "版本对齐" : `⚠ health ${h.version} ≠ package v${pkg.version}`}`);
      return;
    }
  }
  console.error("[restart] ✗ 150s 内 health 未就绪，看日志 " + log);
  process.exitCode = 1;
}

function loadDb() {
  const Database = require(path.join(ROOT, "node_modules", "better-sqlite3"));
  return new Database(path.join(ROOT, "data", "novelforge.db"));
}
const j = (s, fb) => { try { return typeof s === "string" ? JSON.parse(s) : (s ?? fb); } catch { return fb; } };
function cmdProbe() {
  const sid = pos[0];
  const db = loadDb();
  if (!sid) {
    // 不填 sessionId：列出最近活跃的会话（省得每次翻库找 id）
    const rows = db.prepare("SELECT s.id, s.sagaId, s.status, s.currentRound, s.updatedAt, g.title FROM GameSession s LEFT JOIN GameSaga g ON g.id = s.sagaId ORDER BY s.status = 'active' DESC, s.updatedAt DESC LIMIT 8").all();
    for (const r of rows) console.log(`- ${r.id} · ${r.status} round ${r.currentRound} · ${String(r.title || "").slice(0, 26)} · ${String(r.updatedAt).slice(0, 19)}`);
    console.log("用法：node scripts/devkit.mjs probe <sessionId> [--save=file] [--restore=file] [--json]");
    db.close();
    return;
  }
  try {
    const s = db.prepare("SELECT * FROM GameSession WHERE id = ?").get(sid);
    if (!s) { console.error("找不到会话 " + sid); process.exitCode = 1; return; }
    const saga = db.prepare("SELECT * FROM GameSaga WHERE id = ?").get(s.sagaId);
    if (flags.save) {
      const snap = { sessionId: sid, savedAt: new Date().toISOString(), extensions: s.extensions, sagaId: s.sagaId, characterSheets: saga?.characterSheets };
      fs.writeFileSync(path.resolve(String(flags.save)), JSON.stringify(snap));
      console.log(`[probe] 已存快照 ${flags.save}（extensions + characterSheets）`);
      return;
    }
    if (flags.restore) {
      const snap = JSON.parse(fs.readFileSync(path.resolve(String(flags.restore)), "utf8"));
      if (snap.sessionId !== sid) { console.error("快照属于另一个会话 " + snap.sessionId); process.exitCode = 1; return; }
      db.prepare("UPDATE GameSession SET extensions = ? WHERE id = ?").run(snap.extensions, sid);
      db.prepare("UPDATE GameSaga SET characterSheets = ? WHERE id = ?").run(snap.characterSheets, snap.sagaId || s.sagaId);
      console.log(`[probe] 已还原会话 ${sid} 的 extensions 与人物卡（从 ${flags.restore}）`);
      return;
    }
    const ext = j(s.extensions, {}) || {};
    const sheets = j(saga?.characterSheets, {}) || {};
    if (flags.json) {
      const chars = {};
      for (const [n, sh] of Object.entries(sheets)) chars[n] = { gender: sh?.gender, attire: sh?.attire, wardrobeOwned: sh?.wardrobeOwned };
      const payload = { session: { id: s.id, sagaId: s.sagaId, status: s.status, round: s.currentRound, maxWords: s.maxWords }, extKeys: Object.keys(ext), chars, repute: ext.repute };
      console.log(JSON.stringify(payload, null, 1));
      return;
    }
    console.log(`会话 ${s.id} · saga ${s.sagaId} · round ${s.currentRound} · ${s.status} · maxWords ${s.maxWords}`);
    const extKeys = Object.keys(ext);
    console.log(`extensions 键：${extKeys.slice(0, 24).join(", ")}${extKeys.length > 24 ? " …" : ""}`);
    for (const [name, sh0] of Object.entries(sheets)) {
      const sh = sh0 || {};
      const at = sh.attire || {};
      const worn = Object.entries(at.worn || {}).map(([k, v]) => `${k}:${v?.name || "?"}${v?.state && v.state !== "worn" ? "(" + v.state + ")" : ""}`);
      if (!worn.length && !sh.wardrobeOwned && !(ext.repute?.chars || {})[name]) continue;
      console.log(`- ${name}${sh.gender ? "·" + sh.gender : ""}｜穿 ${worn.join(" ") || "（空）"}${at.pose && at.pose !== "stand" ? "｜姿态 " + at.pose : ""}${(at.restraints || []).length ? "｜束 " + at.restraints.join(",") : ""}${(at.marks || []).length ? "｜痕 " + at.marks.map((m) => m.label).join(",") : ""}${Array.isArray(sh.wardrobeOwned) ? `｜藏衣${sh.wardrobeOwned.length}` : ""}`);
    }
    const rep = ext.repute?.chars || {};
    const repLine = Object.entries(rep).slice(0, 8).map(([n, r]) => `${n}:fame${r.fame || 0}/tend${JSON.stringify(r.tend || r.corruption || {})}${(r.marks || []).length ? "/称" + r.marks.join("、") : ""}`);
    if (repLine.length) console.log("声望/本性：" + repLine.join("  "));
    const evs = ext.npcEvents || [];
    if (evs.length) { console.log(`最近事件（共 ${evs.length}）：`); for (const e of evs.slice(-4)) console.log("   · " + String(e.line || "").slice(0, 110)); }
  } finally { db.close(); }
}

function cmdVerify() {
  const full = !!flags.full || pos.length === 0;
  const t0 = Date.now();
  console.log("[verify] tsc --noEmit …");
  const tsc = spawnSync(process.platform === "win32" ? "cmd.exe" : "npx", process.platform === "win32" ? ["/c", "npx", "tsc", "--noEmit", "--incremental", "false"] : ["tsc", "--noEmit", "--incremental", "false"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (tsc.status !== 0) { console.log((tsc.stdout || "").split(/\r?\n/).filter((l) => /error TS/.test(l)).slice(0, 12).join("\n") || (tsc.stdout || "").slice(-1200)); console.error("[verify] ✗ tsc 失败"); process.exitCode = 1; return; }
  console.log(`[verify] ✓ tsc 0（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
  const args = ["vitest", "run", ...(full ? [] : pos)];
  console.log(`[verify] ${full ? "全量 vitest（450+ 文件，约 35s）" : "定向 vitest " + pos.join(" ")} …`);
  const t1 = Date.now();
  const r = spawnSync("cmd.exe", ["/c", "npx", ...args], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || "") + "\n" + (r.stderr || "");
  const fails = out.split(/\r?\n/).filter((l) => /FAIL|✗|Error:/.test(l) && !/^\s*$/.test(l)).slice(0, 12);
  const sum = out.split(/\r?\n/).filter((l) => /Test Files|Tests\s+\d|Duration/.test(l)).slice(-4);
  for (const l of sum) console.log("   " + l.replace(/\x1b\[[0-9;]*m/g, "").trim());
  if (r.status !== 0) { for (const l of fails) console.log("   " + l.replace(/\x1b\[[0-9;]*m/g, "").slice(0, 160)); console.error(`[verify] ✗ vitest 失败（${((Date.now() - t1) / 1000).toFixed(1)}s）—— 只把上面 FAIL 的文件贴出来修`); process.exitCode = 1; return; }
  console.log(`[verify] ✓ vitest 全绿（${((Date.now() - t1) / 1000).toFixed(1)}s）`);
}

if (cmd === "status") await cmdStatus();
else if (cmd === "restart") await cmdRestart();
else if (cmd === "probe") cmdProbe();
else if (cmd === "verify") cmdVerify();
else { console.error("未知命令；可用：status | restart [--clean] | probe <sessionId> [--save=|--restore=] | verify [--full] [文件...]"); process.exitCode = 1; }
