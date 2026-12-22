# vendor/inkos —— 从 huanweide/inkos 直接复用的内核文件

- 来源：`https://github.com/huanweide/inkos`（fork of `Narcooo/inkos`），commit `9a46f83a14d9b1e18dfa88ad578b26a6f395241`，`packages/core/src/...`
- 许可：InkOS 为 **AGPL-3.0**。许可全文见 `docs/specs/inkos-licenses/AGPL-3.0.txt`。每个文件头部保留了 `vendored from ...` 标注。

| 本目录文件 | InkOS 源路径 | 改写（STORYLOOM-ADAPT） |
|---|---|---|
| `runtime-state.ts` | `models/runtime-state.ts` | 无（只加文件头） |
| `state-validator.ts` | `state/state-validator.ts` | 去掉 `.js` 后缀，指向本站 `./runtime-state` |
| `state-reducer.ts` | `state/state-reducer.ts` | 同上 + `./state-validator` |
| `hook-arbiter.ts` | `utils/hook-arbiter.ts` | 同上 |
| `context-compiler.ts` | `harness/context-compiler.ts` | `estimateTextTokens` → 项目自己的 `@/core/assembly/tokenizer#countTokens`；`contracts.js` → 本地 `contracts-lite` |
| `truth-authority.ts` | `interaction/truth-authority.ts` | 无 |
| `local-search.ts` | `retrieval/local-search.ts` | 无（用 Node 24 内置 `node:sqlite`，FTS5/BM25） |
| `contracts-lite.ts` | —（自写） | `WorkManifest` / `WorkProfile` 最小占位接口 |

依赖：`zod`（运行环境已有 4.4.3，已在 `package.json` 显式登记）。`local-search.ts` 需要 `node:sqlite`（本机 Node 24.15.0 可用）。

重新生成：工作区 `storyloom-upgrade/vendor-inkos.mjs`。
