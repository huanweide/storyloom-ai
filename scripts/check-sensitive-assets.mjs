#!/usr/bin/env node
// GitHub 脱敏守门（2026-12-25）
// 确保裸模 / 换装贴图 / 姿势参考 / 露骨演示截图 / 过程产物不会被再次提交。
// 用法：node scripts/check-sensitive-assets.mjs   （package.json: npm run check:assets）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const tracked = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

const SAFE_SHOTS = new Set([
  'home.png',
  'home-tilt.png',
  'workspace.png',
  'explore.png',
  'settings.png',
  'changelog.png',
  'town.png',
  'character.png',
  'desktop-scene.png',
  'world-arcs.png',
  'world-items.png',
  'map-interior.png',
  'game-scene.png',
  'game-lore.png',
  'game-map.png',
  'game-battle.png',
  'game-person.png',
  'game-mode-select.png',
  'game-home.png',
  'town-gate.png',
  'town-hall.png',
  'town-room.png',
  'town-street.png',
  'game-turn.png',
  'game-bag.png',
]);
const ALLOWED_DOLLS = [/^public\/dolls\/CREDITS\.md$/, /^public\/dolls\/licenses\//];
const problems = [];

for (const f of tracked) {
  if (f.startsWith('public/dolls/') && !ALLOWED_DOLLS.some((re) => re.test(f))) {
    problems.push(`敏感资产目录禁止入库: ${f}`);
  }
  if (f.startsWith('public/pose-ref/')) problems.push(`姿势参考图禁止入库: ${f}`);
  if (f.startsWith('docs/screenshots/')) problems.push(`露骨演示截图目录禁止入库: ${f}`);
  if (f.startsWith('docs/site/screenshots/') && !SAFE_SHOTS.has(f.replace('docs/site/screenshots/', ''))) {
    problems.push(`官网只允许已审核的安全截图: ${f}`);
  }
  if (/^(storyloom-upgrade\/_dl|_work|\.tdd-plus)\//.test(f)) problems.push(`过程产物/下载目录禁止入库: ${f}`);
  // 唯一例外：three.js 示例的中性工具人模 Xbot（姿势参考渲染脚本用），不是自定义人偶资产
  const TOOL_MODEL = 'scripts/pose-ref/assets/Xbot.glb';
  if (/\.(glb|gltf|fbx|blend|vrm|obj)$/i.test(f) && f !== TOOL_MODEL) {
    problems.push(`3D 模型不入库（本地自备资产）: ${f}`);
  }
  try {
    if (fs.statSync(f).size > 50 * 1024 * 1024) problems.push(`单文件超过 50MB: ${f}`);
  } catch {
    /* 删除中的文件忽略 */
  }
}

// 对外门面文案只做中性游戏机制表述（词表用转义写，避免脚本自身出现敏感词面）
const FACADE = ['README.md', 'README_EN.md', 'docs/site/index.html'];
const words = [
  '\u8c03\u6559', '\u88f8\u4f53', '\u88f8', '\u53e3\u7403', '\u5206\u817f\u5668', '\u6bcd\u72d7',
  '\u6697\u7262', '\u675f\u7f1a', '\u60c5\u8272', '\u6210\u4eba\u5411', 'N\u0053FW',
  'e\u0072otic', 'n\u0075de', 'b\u006fndage',
];
for (const f of FACADE) {
  if (!fs.existsSync(f)) continue;
  const txt = fs.readFileSync(f, 'utf8').toLowerCase();
  for (const w of words) {
    if (txt.includes(w.toLowerCase())) {
      problems.push(`对外文案 ${f} 出现敏感词（码点 ${[...w].map((c) => c.codePointAt(0).toString(16)).join(' ')}）`);
    }
  }
}

if (problems.length) {
  console.error('敏感资产检查未通过：');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(`敏感资产检查通过：已追踪 ${tracked.length} 个文件，无裸模/敏感贴图/未审核截图。`);
