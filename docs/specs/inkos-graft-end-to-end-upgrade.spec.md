---
title: "SPEC · InkOS 嫁接与 Storyloom 端到端升级（小说 + 游戏）"
date: 2026-12-19
status: draft-spec
owner: 斯瑞（决策）/ 千惠（撰写）
sources:
  - huanweide/inkos（fork of Narcooo/inkos，master 9a46f83，AGPL-3.0，TS pnpm monorepo）
  - BiranSama/ReNovel-AI（GPL-3.0，Python/NiceGUI，仅参考酒馆卡格式）
---

# SPEC · InkOS 嫁接与 Storyloom 端到端升级（小说 + 游戏）

> 这份文件是 `/to-spec` 的产物：给实现者直接照做的规格。所有路径要么是 InkOS 源（`packages/core/src/...`），要么是 Storyloom 本仓库（`src/...`）。「直接复制」= vendor 进本仓库使用（斯瑞已明确同意直接使用开源资源）。

## 0. 目标与边界

**端到端目标**：把 `huanweide/inkos` 的后端内核（统一 Harness、上下文编译、不可变状态结算、回执式变更、带有效期事实、伏笔仲裁、记忆检索投影、互动世界 reducer）嫁接进 Storyloom，让**小说**与**游戏**两条工作流共享同一套「上下文编译 → 写作/生成 → 观察审计 → 状态结算 → 原子提交 → 可重建检索」内核；并把酒馆卡兼容补到可用（导入已做，预设/导出待做）。

**可量化目标（验收口径）**
1. 小说：一章的生成有可查 `trace`（选了哪些上下文片段、各花多少 token、是否触发压缩）与可回放的 `state delta`；重放同一章 delta 幂等。
2. 游戏：一回合的尾账不再全部阻塞 `game_done`（提交项先行、补账项 outbox）；状态变更走带有效期的 fact ledger 与修订回执。
3. 酒馆：PNG/JSON 角色卡 + 卡内世界书 + 独立 World Info + Chat Completion 预设 JSON 都能导入；角色卡能导出 PNG。
4. 两条流程共用 `src/core/shared/` 下的内核模块（context-compiler、fact-ledger、runtime-state、hook-arbiter、tavern），禁止各自复制一份。
5. 回归：`npx tsc --noEmit --incremental false` = 0；`npx vitest run` 全绿。

**非目标（本轮 spec 不做）**
- 不改前端视觉体系（只在必要 API/入口处加按钮）。
- 不迁移到 InkOS 的 pi-agent / TypeBox 依赖体系（用我们自己的轻量 typed-tool 接口，vendor 时改写 import）。
- 不引入新数据库引擎（继续 Prisma + SQLite；FTS5 用现有 better-sqlite3 或 SQLite 能力）。

**许可与隔离（一行）**：InkOS 为 AGPL-3.0。直接复制的文件统一放 `src/core/vendor/inkos/`，保留原文件头与 LICENSE 副本；对外分发本仓库前由斯瑞决定许可合规方式。内部使用不受阻。

---

## 1. InkOS 源码架构标注（文件夹 → 内容 → 我们的用法）

仓库形态：pnpm workspace，三个包 + assets/scripts/docs：

| 包 | 规模 | 内容 | 用途 |
|---|---|---|---|
| `packages/core` | 513 文件 / 3.8MB | 全部后端：harness、agents、pipeline、state、play、interaction、models、llm、skills、utils | **嫁接主体** |
| `packages/studio` | 213 文件 | React + Vite 前端：components 58 / pages 33 / store 24 / hooks 13 / api 11 | 只参考交互（不直接搬，我们是 Next.js） |
| `packages/cli` | 83 文件 | 命令 28（book/chapter/write/revise/export/play/…）+ TUI 20 | 只参考命令语义 |
| `assets/` | 23 文件 | 三张架构 SVG + 截图演示 | 已读文字层 |

### 1.1 `packages/core/src` 目录注释

| 目录 | 文件数 | 内容（关键文件 → 导出/职责） | 嫁接判断 |
|---|---|---|---|
| `(root) index.ts` | 1 | 对外总出口（22KB） | 参考，不复制 |
| `harness/` | 36 + tools 15 | **统一执行内核**。`contracts.ts`：`WorkManifest / WorkProfile / Capability / ActionRisk(read·recoverable-write·destructive-write) / ConfirmationPolicy / ArtifactRevision / OperationReceipt`（Zod）；`capability-registry.ts`：`CapabilityRegistry.register/resolve/invoke`（TypeBox 入参 Decode + ActionResult 校验）；`runtime.ts`：`CreativeHarnessRuntime.startEpisode`、`ActionConfirmationRequiredError`、`withWorkMutationScope`、`withExecutionEvidence`；`context-compiler.ts`：`compileContext`、`ContextFragment{protection:protected|compressible,priority,relevance}`、`CompiledContextTrace`、`ProtectedContextOverflowError`；`work-store.ts`：工作清单读写；`agent-context.ts`：`createHarnessContextTransform` 对话压缩；`author-text-permission.ts`：`resolveAuthorTextPermission` 不改作者原文；`tools/longform-production.ts`：`createWriteChaptersTool / createReviewChapterTool / createReviseChapterTool / createFoundationRevisionTool / createGenerateStyleGuideTool / createBookFoundationTool`；`tools/play-state.ts`：`createInspectPlayStateTool` | **W2 复制 context-compiler；W3 复制 contracts 子集；W8 复制 capability-registry + runtime 的确认闸门** |
| `agents/` | 47 | 岗位实现：`architect.ts`(ArchitectAgent 建书基础设定)、`planner.ts`(PlannerAgent 本章意图 must-keep/must-avoid)、`composer.ts`(ComposerAgent：`composeChapter / selectTaskContext / selectMemoryCandidates / selectOutlineSections / compileCompressibleContext`)、`writer.ts`(WriterAgent：`writeChapter / settleChapterState`)、`continuity.ts`(ContinuityAuditor)、`reviser.ts`(ReviserAgent)、`detector.ts`(detectAIContent)、`radar.ts`、`researcher.ts`、`semantic-context-compiler.ts`(语义压缩器)、`settler-tool.ts`(typed 回执工具，见 §2.3)、`settler-prompts.ts`、`style-guide.ts`、`story-schedule.ts` 等 | **W6 参考提示词结构与流程；settler-tool 适配进我们的 typed-tool**（不直接依赖 pi-agent-core / TypeBox） |
| `state/` | 9 | `manager.ts`(StateManager：`ensureControlDocuments / loadControlDocuments / acquireBookLock` 等)、`state-reducer.ts`(`applyRuntimeStateDelta`)、`state-validator.ts`、`state-projections.ts`、`chapter-workspace.ts`、`runtime-state-store.ts`、`state-bootstrap.ts`、`chapter-delete.ts`、`chapter-word-sync.ts` | **W3 直接复制 state-reducer + models/runtime-state 的 Zod schema；projection/validator 一起搬** |
| `pipeline/` | 15 | `runner.ts`(PipelineRunner，99KB：`runRadar / writeChapter / reviseChapter / importChapters / initBook …`)、`scheduler.ts`(Scheduler 定时写章/雷达/探测)、`chapter-persistence.ts`(`persistChapterArtifacts`)、`chapter-truth-validation.ts`(`validateChapterTruthPersistence / preserveCanonicalRuntimeState`)、`chapter-review.ts`、`chapter-revision-candidate.ts`、`chapter-state-recovery.ts`、`detection-runner.ts`、`persisted-governed-plan.ts`、`short-fiction-runner.ts`、`script-storyboard-runner.ts` | 参考编排；**W6 只借「阶段顺序 + 原子落盘 + truth 校验」** |
| `play/` | 9 | `play-runner.ts`(PlayRunner：`seedOpening / step / executeStep / regenerateLastTurn / restoreVariant / buildContextBrief`)、`play-reducer.ts`(`applyPlayMutation / seedPlayGraph / validatePlayMutation`)、`play-store.ts`(`PlayStore`、`PlayTranscriptTurnSchema`、`PlayWorldSchema`)、`play-agents.ts`(`PlayOpeningStateAgent / PlayTurnAgent`)、`play-presentation.ts`、`play-db.ts`(PlayDB)、`play-image.ts`、`play-agents.ts` | **W7 直接搬 reducer + store 的 schema；runner 借结构** |
| `interaction/` | 12 | `session.ts`(InteractionSession/BookSession：`createBookSession / appendBookSessionMessage / PendingProposedAction`)、`action-envelope.ts`(ActionPayload union：WriteNext / ShortRun / PlayStart / Cover / Script…、`ActionSource`)、`truth-authority.ts`(五类权威)、`book-session-store.ts`、`edit-controller.ts`、`read-observation.ts`、`export-artifact.ts`、`session-transcript*.ts` | **W8 参考 ActionEnvelope + truth-authority** |
| `models/` | 11 | `runtime-state.ts`(StateFactOps/HookOps/StateManifest Zod)、`book-rules.ts`、`chapter.ts`、`play.ts`、`detection.ts`、`input-governance.ts`、`length-governance.ts`、`obs ervation.ts`、`project.ts`、`runtime-state.ts`、`context-compression.ts` | **W3 直接复制 runtime-state.ts** |
| `llm/` | 12 + providers/endpoints 44 | `provider.ts`(64KB：流式监控、超时、重试、token 估算 `estimateTextTokens`、上下文窗口守卫)、`agent-trajectory.ts`(模型调用轨迹)、`model-request-capabilities.ts`、`service-resolver.ts`、`secrets.ts`、providers/endpoints（44 个服务商端点） | 参考 `estimateTextTokens` 口径；不替换我们的 LLM 客户端（已有 44 provider? 我们有自己的） |
| `utils/` | 30 | `governed-context.ts`(`buildGovernedMemoryEvidenceBlocks`)、`governed-working-set.ts`、`memory-retrieval.ts`(`retrieveMemorySelection`：SQLite FTS5/BM25 候选 + 语义选择 + `MemoryRetrievalTrace`)、`hook-arbiter.ts`(`arbitrateRuntimeStateDeltaHooks`)、`context-assembly.ts`(`buildGovernedTrace / isProtectedContextSource`)、`narrative-control.ts`、`hook-arbiter.ts`、`length-metrics.ts`、`chapter-splitter.ts`、`atomic-file-set.ts`、`runtime-writer.ts`、`work-mutation-scope.ts`、`text-range-edits.ts` | **W3 复制 hook-arbiter；W5 复制 memory-retrieval；context-assembly 参考** |
| `skills/` | 6 | `registry.ts / builtin-loader.ts / external-loader.ts / activations.ts / types.ts / index.ts` | 参考：SKILL.md 载入 → 我们 `Preset`/创意工坊已有类似能力 |
| `retrieval/` | 1 | `local-search.ts`（FTS5/BM25 本地索引） | **W5 复制** |
| `translation/` | 12 | EPUB 翻译流水线 | 无关，跳过 |
| `materials/` `references/` `prompts/` `notify/` | 2/2/2/6 | 素材入库/检索、参考上下文、内置提示词、飞书/企微/Telegram 通知 | 可选参考 |
| `skills/`（core 下 41 文件） | — | 21 个 SKILL.md + references：`inkos-long-writing`(含 foundation-design / reader-contract / scene-dialogue-length-budget / state-projection)、`inkos-play-world`(world-turn-continuity)、`inkos-story-review`、`inkos-story-import`、`inkos-continuation-writing`、`inkos-story-deslop`、`inkos-fanfic-writing`、`inkos-imitation-writing`、`inkos-translation` 等 | **W6 可直接把我们游戏的写作/审稿提示词对照这些 SKILL.md 合并** |

### 1.2 三张架构图（assets/*.svg 文字层）已核对

- `arch-system.svg`：「以 pi-agent harness 作为统一认知与工具调用内核 … 宿主执行确定性工具、确认权限、管理状态并以真实文件和 tool result 判定完成」；长篇/短篇/剧本/分镜/互动影游/Play/翻译共用同一 Harness；三条运行线共用「模型配置 · 多模型路由 · 封面/图片服务」；底部记忆层：权威 `story/state`、可读投影 `story/*.md`、时序检索 `story/memory.db`。
- `arch-pipeline.svg`：建筑师 → 雷达(可跳) → 规划师 → 编排师 → 写手(字数治理) → 审计员(37 维连续性) → 修订者(未过·至多一轮) → 观察者(九类事实) → 反射器(结构化增量) → 状态结算(校验后写回权威状态)。
- `arch-memory.svg`：写手正文 → 提取九类事实 → 结构化增量 → 不可变写入 → 结构校验 → 权威 JSON → 渲染 md 投影 + 索引 memory.db → 下章按相关性检索。

### 1.3 可直接复制的文件（Vendor Map）

| InkOS 文件 | → Storyloom 目标 | 依赖改写 | 风险 |
|---|---|---|---|
| `harness/context-compiler.ts` | `src/core/vendor/inkos/context-compiler.ts` | 去掉 `../llm/provider.js` 的 `estimateTextTokens` → 注入 `estimateTokens` 参数 | 低 |
| `models/runtime-state.ts` | `src/core/vendor/inkos/runtime-state.ts` | 依赖 zod（我们已有） | 低 |
| `state/state-reducer.ts` + `state/state-validator.ts` | `src/core/vendor/inkos/` | 无 | 低 |
| `utils/hook-arbiter.ts` | `src/core/vendor/inkos/hook-arbiter.ts` | 无 | 低 |
| `agents/settler-tool.ts` | `src/core/game/settlement-receipts.ts` | 把 `@mariozechner/pi-agent-core` 的 AgentTool 与 TypeBox 换成我们自己的 `{name, schema, record→fn}` 接口（自己写 40 行 RecordedInputs 等价物） | 中 |
| `harness/contracts.ts`（子集） | `src/core/shared/harness-contracts.ts` | 只取 WorkProfile / ActionRisk / ConfirmationPolicy / OperationReceipt / ArtifactFieldScope | 低 |
| `harness/capability-registry.ts` | `src/core/shared/capability-registry.ts` | TypeBox → zod（或直接加 typebox 依赖） | 低 |
| `retrieval/local-search.ts` + `utils/memory-retrieval.ts` | `src/core/shared/memory-retrieval.ts` | `node:fs/promises` → Prisma 查询或 better-sqlite3 | 中 |
| `play/play-reducer.ts` | `src/core/game/play-reducer.ts` | 依赖 PlayDB 接口；改成接受 `GameExtensions` 纯对象版本 | 中 |
| `interaction/truth-authority.ts` | `src/core/shared/truth-authority.ts` | 把我们已有文件类型映射到五类权威 | 低 |
| `skills/inkos-*/SKILL.md` 参考 | 合并进 `docs/internal/` 或 Preset | 只借文字 | 低 |

---

## 2. 关键机制 × Storyloom 现状 × 规格任务

### W1 · Vendor 基础设施（先做，0.5 天）
- 建 `src/core/vendor/inkos/`，复制 §1.3 中「直接复制」文件，文件头加 `// vendored from huanweide/inkos@9a46f83 (AGPL-3.0)`，根目录加 `docs/specs/inkos-licenses/AGPL-3.0.txt`。
- 删 import 里的 `.js` 后缀、替换 `estimateTextTokens`。
- 验收：`npx tsc --noEmit` 0；`npx vitest run` 全绿；新增 `src/core/vendor/inkos/context-compiler.test.ts`（保护层溢出抛错 / 超预算才压缩 / 压缩超预算抛错 / trace 字段）≥6 条。

### W2 · 共享上下文编译 + trace（小说 + 游戏共用）
- **现状**：`src/lib/memory-injector.ts`（`compileWithinBudget` 已硬预算 + S/A/B + 回收）、`src/lib/memory-relevance.ts`、`src/core/agents/style-injection.ts`（酒馆 depth 四档）、游戏 `game-prompts.ts` 的 `worldNowSection / itemsSection / worldFactsSection`。
- **做法**：新文件 `src/core/shared/context-trace.ts`：`buildInjectionTrace()`——把 memory-injector 的层预算结果转成 InkOS `CompiledContextTrace` 形状（budgetTokens/protectedTokens/compressibleTokens/finalTokens/sourceIds/compressionTriggered）；`src/core/agents/orchestrator/prompt-context.ts` 与 `src/core/game/game-engine.ts` 拼 prompt 时把 trace 写进 `GenerationTask`（或 `LlmCallLog` 新列 trace Json）。
- **验收**：给定同一输入，trace 的 finalTokens ≤ budgetTokens；单测断言无信号时与旧输出逐字一致（保持相关性默认行为）；游戏回合 trace 可查。

### W3 · Runtime State（Zod 快照 + 不可变 delta + hook arbiter）
- **现状**：游戏世界状态在 `GameSaga.causality` 信封（`src/core/game/narrative/ledger.ts` 的 `readNarrative / writeEnvelope`）与 `extensions`；小说 `ConsistencyFact(subject, attribute, value)`、`PendingCommitment` 五态。
- **做法**：
  1. 新 `src/core/shared/runtime-state-bridge.ts`：把 `ConsistencyFact[]` ↔ `CurrentStateState.facts`（subject, predicate=attribute, object=value, validFromChapter=0, validUntil=null, sourceChapter=0）互转；把 `PendingCommitment` ↔ `HookRecord`（status 映射：pending→open, detected→open, partially_fulfilled→progressing, fulfilled→resolved, voided→superseded notes=voidReason）。
  2. 新 Prisma 列/表（见 §3）：`ConsistencyFact.validFromChapter Int @default(0)`、`validUntilChapter Int?`、`sourceChapter Int @default(0)`（`prisma migrate` 或 `prisma db push`）。
  3. 小说章节结算走 `applyRuntimeStateDelta`，带 `STATE_PROJECTION_GAP` 检查（第 N 章必须在 N-1 之后）；游戏按 `newRound` 当 chapter 用同一 reducer。
  4. 已完成：`src/core/shared/fact-ledger.ts`（纯函数 `applyFactDelta`）——W3 直接复用它作为底层，不必重复造。
- **验收**：`applyFactDelta` 现有 7 条测试 + 新增桥接测试 ≥8 条（Fact↔三元组往返、Hook 状态映射、projection gap 抛错、重放幂等）；未接引擎前不改变任何现有回合输出。

### W4 · 回执式结算（typed receipts）
- **现状**：游戏「尝试律」`attempt`（settled/cost/fail/blocked）在 `game-engine.ts` 内直接结算；关系账本 `applyRelations`；物品 `applyItemChanges`。
- **做法**：`src/core/game/settlement-receipts.ts`：把本轮可应用变更先记成回执（编号、类型、载荷），回合末尾由模型/代码选择应用哪些；未知编号整单拒绝；坏数据整单拒绝。小说侧把章节结算（事实、伏笔状态）同样走回执。
- **验收**：单测：未知回执号抛 `STATE_CHANGE_RECEIPT_UNKNOWN`；选择子集只应用子集；同一回执重放幂等；现有 `game-engine.test.ts` 不改一行仍全过。

### W5 · 检索投影（FTS5 + 语义选择，可重建）
- **现状**：`memory-relevance.ts` 线性打分；`LorebookEntry.embedding` 已有向量列。
- **做法**：`src/core/shared/memory-retrieval.ts`：从权威 JSON 构建 SQLite FTS5 索引（`story/memory.db` 或 `data/game-memory.db`），BM25 召回顶层 K → 可选 LLM 语义选择 → `MemoryRetrievalTrace`。索引可随时从权威重建；**索引永不作为事实来源**。
- **验收**：删除索引文件后能从权威 JSON 重建且召回结果一致；单测覆盖空库/中文分词回退/重建。

### W6 · 小说流水线改写（对照 arch-pipeline）
- **现状**：`src/core/agents/orchestrator/agent.ts`（多 agent 调度）、`prompt-context.ts`、`src/core/assembly/engine.ts`（组装分层）、`src/core/agents/style-injection.ts`、`src/core/post-process/regex.ts`。
- **目标流程**（每章）：语义工作集 → 规划（本章意图 must-keep/must-avoid）→ 编写（字数治理）→ 连续性审计（observation，不改正文完成态）→ 修订（显式动作，仅未过，至多一轮）→ 九类事实提取 → delta → 状态结算（校验后写回）。
- **落地**：把现有 orchestrator 的 step 顺序对齐到上表；新增 `Observation` 对象（审稿意见只落 observation 表/字段，不改正文）；修订作为独立 API/action。
- **验收**：一章可产出：intent / context trace / observation / revision / settled delta 五份记录；`game-engine` 不动；现有小说测试全绿。

### W7 · 游戏流水线改写（对照 Play + arch-pipeline）
- **现状**：`processGameTurn` 是 `async function*`：前置判定 → 组 prompt → 流式 token → 尾账（relay → 语义抽取 → 同步 → 物品词条判定 → 家谱 → narrative sync → 关系/身体 → 词条 upsert → `game_done`）。本会话已并行化 relay/语义抽取/物品词条判定、合并一次账本读取、轻判定只留高风险族。
- **目标**：
  1. **提交项 / 补账项分离（outbox）**：`game_done` 前只等提交项（正文、选项、时钟、地点、背包、关系、身体）；补账项入同库 outbox 表 `(sagaId, round, kind)` 幂等，流结束后 `void runOutbox()`；读侧合并未完成 outbox。
  2. **Play reducer 嫁接**：把 `play-reducer.ts` 的 `applyPlayMutation` 模式迁到游戏（世界契约 + 面板状态 + 证据 + 配图字段）；保留我们独有的双修/身体触摸/物品修改器。
  3. **presentation schema**：`play-presentation.ts` 的 `PlayPresentation` 作为 UI 状态协议参考。
- **验收**：同一测试回合下，`game_done` 之前只发生提交项写库（可用 mock 断言调用顺序）；outbox 表幂等（同 sagaId+round+kind 重放不重复）；现有 `game-engine.test.ts` 全绿。

### W8 · 能力注册表 + 确认闸门 + 权限
- **做法**：`src/core/shared/capability-registry.ts` + `src/core/shared/harness-contracts.ts`；API 侧把高风险动作（删除全书、覆盖章节、批量重写、清空世界）接入 `ActionRisk=destructive-write → 必须 confirm`；`author-text-permission.ts` 的思路用于「不改作者原文」。
- **验收**：单测覆盖 read 直接执行 / recoverable-write 可回退 / destructive-write 未确认抛 `ActionConfirmationRequiredError`。

### W9 · 酒馆兼容二阶段
- 已做（v3.8.0）：`src/core/tavern/tavern-card.ts` + 两个导入 API（PNG/JSON 角色卡 V1/V2/V3、character_book、World Info）。
- **待做**：
  1. `st-preset.ts`：SillyTavern Chat Completion 预设 JSON（`prompts[]`、`temperature / top_p / max_tokens / 正则脚本`）→ 我们 `Preset` 的确定性映射（不调 LLM）。
  2. 导出 PNG：`encodeCardPng(card)` 写 tEXt `chara`/`ccv3`（base64）。
  3. 支持 `zTXt` 压缩块（zlib inflate）。
  4. UI 导入按钮（目前只有 API）。
- **验收**：拿 ReNovel-AI / SillyTavern 真实卡各 1 张，导入后角色/世界书字段齐全；导出 PNG 再导入往返一致。

### W10 · 遥测与度量
- `LlmCallLog` / `GenerationTask` 记录：首字延迟、尾账时长、token 用量、trace id、outbox 延迟。为「速度/质量」讨论提供数据。
- **验收**：一回合可查出上述五个数字。

---

## 3. 数据模型变更（Prisma schema，草案）

```prisma
// 给 ConsistencyFact 增加有效期三元组（W3）
model ConsistencyFact {
  // ...existing...
  validFromChapter  Int  @default(0)
  validUntilChapter Int?
  sourceChapter     Int  @default(0)
}

// 游戏 outbox（W7）
model GameOutbox {
  id        String   @id @default(cuid())
  sagaId    String
  sessionId String
  round     Int
  kind      String   // semantic | relay | npc-witness | family | lorebook ...
  payload   Json
  status    String   @default("pending") // pending | done | failed
  attempts  Int      @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([sagaId, round, kind])
}

// 运行时状态快照（W3，如不想塞 JSON 到现有表）
model RuntimeStateSnapshot {
  id        String   @id @default(cuid())
  projectId String
  sagaId    String?
  chapter   Int
  snapshot  Json     // { manifest, currentState, hooks, chapterSummaries }
  createdAt DateTime @default(now())
  @@index([projectId])
  @@index([sagaId, chapter])
}
```

> 迁移走现有流程：`npx prisma db push`（开发）或 `npx prisma migrate dev`；迁移前 `git tag` 快照。

---

## 4. 里程碑（建议顺序）

| 里程碑 | 内容 | 产出验收 | 规模 |
|---|---|---|---|
| M0 已完成 | 记忆硬预算 + 相关度、动作族、双修/身体流、轻判定过滤、并行 LLM、酒馆卡/世界书导入、fact-ledger 纯模块、inkos 架构对比文档 | 5303 测试通过，tsc 0 | — |
| M1 | W1 vendor + W2 trace + W3 桥接（纯函数 + 单测，不接引擎） | 新增 ≥25 条测试；全量绿 | 1–2 天 |
| M2 | W4 回执 + W3 接引擎（游戏先） | 回合写库走 reducer；现有测试全绿 | 2–3 天 |
| M3 | W7 outbox + Play reducer 嫁接 | game_done 提前；outbox 幂等测试 | 2–3 天 |
| M4 | W6 小说流水线对齐（intent → trace → observation → revision → delta） | 五份记录可查；现有小说测试全绿 | 3–5 天 |
| M5 | W5 检索投影 + W8 确认闸门 + W9 酒馆二阶段 + W10 遥测 | 各包验收 | 3–5 天 |

---

## 5. 风险与缓解

1. **两个流程的存储形态不同**（Prisma JSON vs 文件）→ 先桥接纯函数、后接引擎；先影子写（shadow write）比对输出，再切换。
2. **Vendor 的 AGPL 代码与 MIT 仓库混用** → 隔离目录 + 许可说明；若最终不同意 AGPL，改为 clean-room 重写（行为用测试锁定）。
3. **接引擎后破坏现有回执/测试** → 每个 W 单测先行；`game-engine.test.ts` / 小说测试作回归门；保留 `feature flag`（env `INKOS_KERNEL=1`）。
4. **zod 版本 / TypeBox 依赖** → vendor 时统一用我们已有 zod，去掉 TypeBox。
5. **FTS5 在 Windows/Node 版本可用性** → W5 先探测 `better-sqlite3` 编译选项；不可用则回退现有线性评分 + 向量。

## 6. 开放问题（需斯瑞拍板）

1. W1 直接用 AGPL 源码（保留许可）还是 clean-room 重写？——你说「直接用即可」，默认按 vendor 做。
2. 游戏 `game_done` 提前后，前端对 `discoveries`（伏笔/世界卡提示）晚到是否接受？（可先做 outbox 回推 SSE）
3. 小说流水线是否要保留当前 orchestrator 的全部 agent，还是只替换结算与审稿两段？

---
*本 spec 由 2026-12-19 对 huanweide/inkos@9a46f83 的 README、三张 SVGs、tree、30+ 核心源码文件实测整理；源文件摘录在 `storyloom-upgrade/research/`（仓库外）。*
