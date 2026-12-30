# 本地资产说明（GitHub 脱敏后）

公开仓库只保留代码、许可文本与已审核的中性界面截图。3D 模型、换装贴图与姿势参考由使用者在本机自备，不随仓库分发。

## 本地目录

| 目录 | 放什么 | 是否入库 |
|---|---|---|
| `public/dolls/` | 本机自备的人偶模型（GLB）、换装贴图与肢体切片；`CREDITS.md`、`licenses/` 保留在仓库 | 否，已进 `.gitignore` |
| `public/pose-ref/` | 本机渲染的姿势参考图 | 否，已进 `.gitignore` |
| `data/pose-ref/` | 姿势参考图（运行时读取的副本；`/data/` 整目录已被 `.gitignore` 忽略） | 否，已进 `.gitignore` |
| `storyloom-upgrade/_dl/` | 本地下载缓存 | 否，已进 `.gitignore` |
| `_work/`、`.tdd-plus/` | 本地过程产物、测试与截图 | 否，已进 `.gitignore` |

缺少这些资产时，程序照常启动与运行，3D 人偶回退为占位或 2D 表现；把资产放回上述目录后刷新页面即可。

## 提交前自检

```bash
npm run check:assets      # = node scripts/check-sensitive-assets.mjs
```

脚本只读 `git ls-files`：一旦追踪清单里出现自备模型/贴图、姿势参考、未审核截图或过程产物，或者对外文案（README、README_EN、官网首页）出现露骨宣传词，就以非 0 退出码拦下。

## 历史

2026-12-25 已用 `git filter-repo` 从全部历史移除：`public/dolls/` 下的自备资产、`public/pose-ref/`、`data/pose-ref/`、`docs/screenshots/` 与旧版 `docs/site/screenshots/`。本地 `.git` 从 221MB 降到约 85MB。安装包（`electron-builder.yml`）同样排除 `public/dolls/**` 与 `public/pose-ref/**`；CI 里依赖这些真文件的测试会自动跳过，本地放回资产后照常校验。
