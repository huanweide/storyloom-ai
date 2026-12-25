#!/usr/bin/env node
/**
 * 并行线 worktree 工具（2026-12-25 · 千惠·衣装线）
 *
 * 为什么要有它：多条 agent 线共用一个工作树 → 同文件互相覆盖（lost update）、
 * 别人的半成品被 `git commit -a` 卷进大杂烩提交（53cc503b 一次 169 文件 8 万行）、
 * 3001 端口被别的会话起 `next start` 顶掉（改码不生效）、better-sqlite3 ABI 被切坏。
 * 改法：每条并行线一个独立目录（git worktree）+ 分支（feat/<name>），互不踩脚。
 *
 * 用法（在 storyloom-ai 目录下跑）：
 *   node scripts/agent-parallel.mjs status              # 主树 + 所有 worktree + 谁 dirty
 *   node scripts/agent-parallel.mjs new <name>          # 建独立 worktree（分支 feat/<name>），自动挂 node_modules / .env / data
 *   node scripts/agent-parallel.mjs list                # 只看列表
 *   node scripts/agent-parallel.mjs merge <name>        # 把该线合回当前分支（要求主树 clean + 该线已 commit）
 *   node scripts/agent-parallel.mjs remove <name>       # 合并后清掉 worktree（dirty 会拒绝；--force 才强删）
 *
 * 纪律（脚本只做能自动化的部分）：
 *  - 一条线只 `git add <自己动过的文件>`，禁止 `git add -A` / `git commit -a`
 *  - 3001 只归主树 dev；并行线验证用 PORT=3110/3111/… 的 devkit，或用 tsc/vitest（不占端口）
 *  - 每次提交前跑 `node scripts/devkit.mjs verify <tsc|files>`
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WT_BASE = process.env.STORYLOOM_WT_BASE || path.join(os.homedir(), "Projects", "storyloom-wt");
const NAME_RE = /^[a-z][a-z0-9-]{1,23}$/;

function git(args, cwd = ROOT, opts = {}) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", ...opts });
  return { ok: r.status === 0, status: r.status, out: (r.stdout || "").trimEnd(), err: (r.stderr || "").trimEnd() };
}

function die(msg) {
  console.error("✗ " + msg);
  process.exit(1);
}

function worktreeList() {
  const r = git(["worktree", "list", "--porcelain"]);
  const list = [];
  let cur = null;
  for (const line of r.out.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) { cur = { path: line.slice(9).trim(), branch: "", head: "" }; list.push(cur); }
    else if (cur && line.startsWith("HEAD ")) cur.head = line.slice(5, 12);
    else if (cur && line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
  }
  return list;
}

function dirtyCount(cwd) {
  const r = git(["status", "--porcelain"], cwd);
  if (!r.ok) return -1;
  return r.out.split(/\r?\n/).filter((l) => l.trim()).length;
}

function branchExists(name) {
  return git(["rev-parse", "--verify", "--quiet", "refs/heads/" + name]).ok;
}

function ensureLink(src, dst, preferJunction = true) {
  if (!fs.existsSync(src) || fs.existsSync(dst)) return false;
  try {
    fs.symlinkSync(src, dst, preferJunction && process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (e) {
    return false;
  }
}

/** 把 srcDir 里「worktree 缺失」的文件逐个 symlink 到 dstDir（处理部分被 ignore、部分被 track 的目录，如 public/dolls） */
function linkMissingFiles(srcDir, dstDir) {
  let n = 0;
  for (const en of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, en.name);
    const d = path.join(dstDir, en.name);
    if (en.isDirectory()) {
      if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
      n += linkMissingFiles(s, d);
    } else if (!fs.existsSync(d)) {
      // Windows 普通进程建不了文件 symlink（要管理员/开发者模式）→ 用同盘硬链接，失败再退回复制
      try { fs.linkSync(s, d); n += 1; }
      catch { try { fs.copyFileSync(s, d); n += 1; } catch { /* 跳过，运行时缺文件再手动补 */ } }
    }
  }
  return n;
}

function prepareWorktree(wtPath, name) {
  // 依赖：junction 到主树 node_modules（不复制 500MB+）
  const linked = [];
  if (ensureLink(path.join(ROOT, "node_modules"), path.join(wtPath, "node_modules"))) linked.push("node_modules");
  // 本地资产（被 .gitignore 的目录不会进 worktree）：junction 共享，只读使用；
  // 像 public/dolls 这种「部分 tracked（CREDITS/licenses）、大部分 ignored（glb/png）」的目录，缺的文件逐个 symlink
  for (const rel of ["public/dolls", "public/pose-ref", "public/audio"]) {
    const src = path.join(ROOT, rel);
    const dst = path.join(wtPath, rel);
    if (!fs.existsSync(src)) continue;
    if (!fs.existsSync(dst)) {
      if (ensureLink(src, dst)) linked.push(rel);
      else { fs.mkdirSync(dst, { recursive: true }); const n = linkMissingFiles(src, dst); if (n) linked.push(`${rel}(+${n} 文件)`); }
    } else {
      const n = linkMissingFiles(src, dst);
      if (n) linked.push(`${rel}(+${n} 文件)`);
    }
  }
  // 环境变量文件：复制
  const copied = [];
  for (const f of [".env", ".env.local"]) {
    const src = path.join(ROOT, f);
    const dst = path.join(wtPath, f);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try { fs.copyFileSync(src, dst); copied.push(f); } catch { /* 忽略 */ }
    }
  }
  // 数据库：复制一份（每条线独立库，测试不污染主库；WAL/SHM 一并复制）
  const dataSrc = path.join(ROOT, "data");
  const dataDst = path.join(wtPath, "data");
  if (fs.existsSync(dataSrc) && !fs.existsSync(dataDst)) {
    try {
      fs.cpSync(dataSrc, dataDst, { recursive: true });
      copied.push("data/");
    } catch (e) {
      console.warn("  ! 复制 data 失败（可手动 cp -r 主树 data 到该 worktree）：" + String(e).slice(0, 80));
    }
  }
  return { linked, copied };
}

function suggestPort() {
  // 并行线数（不含主树）→ 3110 起顺延
  const n = Math.max(0, worktreeList().length - 1);
  return 3110 + n;
}

function cmdStatus() {
  const cur = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  const head = git(["log", "-1", "--format=%h %ad %s", "--date=format:%m-%d %H:%M"]);
  console.log(`主树  ${ROOT}`);
  console.log(`      分支 ${cur.out} · HEAD ${head.out}`);
  const r = git(["status", "--short"]);
  const lines = r.out.split(/\r?\n/).filter((l) => l.trim());
  console.log(`      未提交改动 ${lines.length} 个文件` + (lines.length ? "：" : ""));
  for (const l of lines.slice(0, 12)) console.log("        " + l);
  if (lines.length > 12) console.log(`        …（另 ${lines.length - 12} 个）`);
  console.log("");
  console.log("工作树（git worktree）");
  for (const wt of worktreeList()) {
    const d = dirtyCount(wt.path);
    const isMain = path.resolve(wt.path).toLowerCase() === path.resolve(ROOT).toLowerCase();
    console.log(`  ${isMain ? "[主]" : "[线]"} ${wt.branch || "(detached)"}  ${wt.path}  dirty=${d < 0 ? "?" : d}`);
  }
  console.log("");
  console.log(`worktree 根目录（新线落在）：${WT_BASE}`);
  console.log("规矩：新工作先 new <线名>；一条线只 git add 自己动过的文件；3001 只给主树 dev，验证用 PORT=31xx。");
}

function cmdNew(name) {
  if (!NAME_RE.test(name || "")) die("线名要小写字母/数字/短横（2–24 位），例：audio-line、town-ui");
  const branch = "feat/" + name;
  if (branchExists(branch)) die(`分支 ${branch} 已存在；用别的线名，或先 remove 旧的 worktree`);
  const wtPath = path.join(WT_BASE, name);
  if (fs.existsSync(wtPath)) die(`目录已存在：${wtPath}`);
  fs.mkdirSync(WT_BASE, { recursive: true });
  const add = git(["worktree", "add", "-b", branch, wtPath, "HEAD"]);
  if (!add.ok) die("git worktree add 失败：" + (add.err || add.out));
  const { linked, copied } = prepareWorktree(wtPath, name);
  const port = suggestPort();
  console.log(`✓ 已建并行线 worktree：${wtPath}`);
  console.log(`  分支 ${branch}（基于当前 HEAD ${git(["rev-parse", "--short", "HEAD"]).out}）`);
  if (linked.length) console.log(`  已挂（共享主树）：${linked.join(", ")}`);
  if (copied.length) console.log(`  已复制：${copied.join(", ")}`);
  console.log("");
  console.log("下一步：");
  console.log(`  cd "${wtPath}"`);
  console.log(`  # 干完一块先验证（不占端口）：npx vitest run <你的测试文件> ；npx tsc --noEmit`);
  console.log(`  # 起自己的 dev 看画面：PORT=${port} node scripts/devkit.mjs restart   （别用 3001）`);
  console.log(`  # 只提交自己动过的文件：git add <file1> <file2> && git commit -m "feat(<线名>): ..."`);
  console.log(`  # 交线：回主树跑 node scripts/agent-parallel.mjs merge ${name}`);
}

function cmdList() {
  for (const wt of worktreeList()) {
    const d = dirtyCount(wt.path);
    console.log(`${(wt.branch || "-").padEnd(36)} dirty=${String(d).padStart(2)}  ${wt.path}`);
  }
}

function cmdMerge(name) {
  if (!NAME_RE.test(name || "")) die("用法：merge <name>");
  const wt = worktreeList().find((w) => path.basename(w.path) === name || w.branch === "feat/" + name);
  if (!wt) die(`找不到线 ${name} 的 worktree`);
  const branch = wt.branch || "feat/" + name;
  const mainDirty = git(["status", "--porcelain"]).out.trim();
  if (mainDirty) die("主树有未提交改动，先让主树清干净（提交或让对应线自己提交）再 merge：\n" + mainDirty);
  const wtDirty = git(["status", "--porcelain"], wt.path).out.trim();
  if (wtDirty) die(`线 ${name} 还有未提交改动，先在它的目录里 commit：\n` + wtDirty);
  const ahead = git(["log", "--oneline", "HEAD.." + branch]);
  if (!ahead.out.trim()) {
    console.log(`线 ${name} 没有新提交（HEAD..${branch} 为空），无需合并。`);
    return;
  }
  console.log(`待合并的提交（${branch}）：\n` + ahead.out);
  const m = git(["merge", "--no-ff", branch, "-m", `merge: ${branch}（并行线合入）`]);
  if (!m.ok) {
    console.error(m.err || m.out);
    die("合并有冲突：手工解决冲突后 git commit；或在该线上 rebase 到最新 HEAD 再合。");
  }
  console.log(`✓ 已合入 ${branch} → ${git(["rev-parse", "--abbrev-ref", "HEAD"]).out}`);
  console.log("别忘了：node scripts/devkit.mjs verify  （或 npx tsc --noEmit + vitest）再 push。");
  console.log(`合并确认后可清理：node scripts/agent-parallel.mjs remove ${name}`);
}

function cmdRemove(name, force) {
  if (!NAME_RE.test(name || "")) die("用法：remove <name> [--force]");
  const wt = worktreeList().find((w) => path.basename(w.path) === name || w.branch === "feat/" + name);
  if (!wt) die(`找不到线 ${name} 的 worktree`);
  if (path.resolve(wt.path).toLowerCase() === path.resolve(ROOT).toLowerCase()) die("不能移除主树");
  if (dirtyCount(wt.path) > 0 && !force) die(`线 ${name} 有未提交改动，拒绝移除（确认不要了再加 --force）`);
  const r = git(["worktree", "remove", wt.path, ...(force ? ["--force"] : [])]);
  if (!r.ok) die("worktree remove 失败：" + (r.err || r.out));
  // git worktree remove 只带走它自己管的文件；我们另外挂的 node_modules junction / 复制的 data/、.env 会留下 → 一起清掉
  if (fs.existsSync(wt.path) && path.resolve(wt.path).toLowerCase().startsWith(path.resolve(WT_BASE).toLowerCase() + path.sep)) {
    try { fs.rmSync(wt.path, { recursive: true, force: true }); } catch (e) { console.warn("  ! 清理残留目录失败：" + String(e).slice(0, 80)); }
  }
  const branch = wt.branch;
  if (branch && branch.startsWith("feat/")) {
    const merged = git(["branch", "--merged", "HEAD"]).out.split(/\r?\n/).some((l) => l.trim().replace(/^\* /, "") === branch);
    if (merged) {
      git(["branch", "-d", branch]);
      console.log(`✓ 已移除 ${wt.path}，并删除已合并分支 ${branch}`);
    } else {
      console.log(`✓ 已移除 ${wt.path}；分支 ${branch} 还没合并，保留（要删：git branch -D ${branch}）`);
    }
  } else {
    console.log(`✓ 已移除 ${wt.path}`);
  }
}

// ── main ──────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const cmd = argv[0] || "status";
const force = argv.includes("--force");
const arg = argv[1] && !argv[1].startsWith("--") ? argv[1] : "";

switch (cmd) {
  case "status": cmdStatus(); break;
  case "list": cmdList(); break;
  case "new": cmdNew(arg); break;
  case "merge": cmdMerge(arg); break;
  case "remove": cmdRemove(arg, force); break;
  default:
    console.log("用法：node scripts/agent-parallel.mjs <status|list|new <name>|merge <name>|remove <name> [--force]>");
    process.exitCode = cmd === "help" || cmd === "--help" ? 0 : 2;
}
