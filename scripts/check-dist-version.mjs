// Windows 安装版和自动更新文件必须属于同一版本。
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const cwd = process.cwd();
let version;
try {
  version = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).version;
} catch (e) {
  console.error("[check-dist-version] 无法读取 package.json version：", e.message);
  process.exit(1);
}

const releaseDir = join(cwd, "release");
if (!existsSync(releaseDir)) {
  console.error(`[check-dist-version] release/ 目录不存在，dist 似乎未产出任何包（version=${version}）`);
  process.exit(1);
}

const installer = `Storyloom-${version}-setup.exe`;
for (const name of [installer, installer + ".blockmap", "latest.yml"]) {
  const path = join(releaseDir, name);
  if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) {
    console.error("[check-dist-version] 发布文件缺失或为空", name);
    process.exit(1);
  }
}

const manifest = readFileSync(join(releaseDir, "latest.yml"), "utf8");
const value = key => manifest.split(/\r?\n/)
  .find(line => line.startsWith(key + ":"))?.slice(key.length + 1).trim().replace(/^['"]|['"]$/g, "");
if (value("path") !== installer || value("version") !== version) {
  console.error("[check-dist-version] 更新清单与安装包版本不一致", installer);
  process.exit(1);
}
console.log("[check-dist-version] 安装包、差分文件和更新清单已核对", version);
