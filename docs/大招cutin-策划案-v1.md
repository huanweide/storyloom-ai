# 大招 Cut-in 演出策划案 v1 · 主线版（storyloom-ai）

2027-01-02 · 基于主线 v1.0.0（12f10cd0 + b274caf4）实际代码
参考：《火影忍者》手游奥义图——大字书法招式名 + 角色半身立绘 + 全屏底色/光效 + 字幕
定位：只做增量，不改 `battle-exchange` / `battle-ledger` 内核，不改 `FormationStage` 时序。

---

## 0 · 先回答：要不要额度？—— 不用

| 元素 | 做法 | 额度 |
|---|---|---|
| 「豪火球」这种书法大字 | **不是图片**：一份开源书法字体（自托管）+ `<svg><text>` 运行时渲染，字由 CSS/SVG 滤镜出笔锋与金边 | **0**（字体随包走，离线可用） |
| 角色小人（立绘/头像） | **复用已有**：`FieldView.fighters[].portrait` 已是现成头像链（玩家生图 > `PORTRAIT_LIBRARY` 53 张立绘 > 本地绘制） | **0** |
| 没立绘的角色 | 姓氏首字印章（沿用 SagaAvatar 判据「没有立绘就写姓氏首字，绝不编造长相」）或 `public/portraits/silhouettes/` 6 张剪影 | **0** |
| 墨爆/飞白底图 | 5 套 SVG 笔触 path × 8 调色（复用 art-impact 的 `--glow/--flare`） | **0** |
| 「AI 生一张角色大特写」 | 只有这一项要额度：走现有头像生成 `POST /api/game/saga/[id]/characters/avatar {generate:true}`，一张 ≈ 1 次图像调用 | 可选，按需 |

结论：**大字 + 小人 + 光效可以全部零额度批量做**；要用 AI 生图特写时才花额度，且不是必需。

---

## 1 · 演出长什么样（三层，一屏 ~0.7 秒）

```text
┌────────────────────────────────────────────────┐
│ ▬▬▬▬▬▬▬▬ 上墨条（letterbox）▬▬▬▬▬▬▬▬              │
│                                                │
│     ██ 墨爆笔触（tone 色）██         ╭───────╮ │
│       大 字 书 法（2–4 字）         │ 角色   │ │
│         「豪火」「惊蛰」             │ 半身   │ │
│                                     │ 立绘   │ │
│    ─── 角色名 · 招名小标 ───        ╰───────╯ │
│ ▬▬▬▬▬▬▬▬ 下墨条 ▬▬▬▬▬▬▬▬                       │
└────────────────────────────────────────────────┘
```

- 大字：2–4 字（《火影》=「豪火」「究极」「千鸟」式短词，不写长句）。三层字叠：白/金描边 → 渐变填充（tone）→ drop-shadow(tone glow)。
- 小人：头像/立绘裁半身（`object-fit:cover; object-position:50% 18%`），圆形/斜切，金/朱边，tone 光晕。
- 时间轴：挂在 `ArtImpact` 已有的 0→16% 蓄势 → 44% 命中 → 58–70% 爆裂 → 回位之上。**cut-in 只占前 ~55%**，命中前淡出让位给 hit 顿挫，不拖慢节奏。

---

## 2 · 怎么批量生产

### 2.1 大字（招式名）—— 运行时渲染，不预生成图片

- **字体**：自托管 1 个 OFL 开源毛笔字（例：Ma Shan Zheng / Zhi Mang Xing / Long Cang），按常用 ~3500 字子集化成 woff2（约 200–400KB），放 `public/fonts/`，`@font-face` 进 `globals.css`（`font-display: swap`）。不依赖系统字体（华文行楷不是每台机器都有）。
- **渲染**：一个 `<svg viewBox="0 0 640 260"><text textAnchor="middle">词</text></svg>`；字号按字数自适应（2 字 100% / 3 字 70% / 4 字 56%）。
- **批量**：词从现有数据里自动出，不需要人工词表——
  - `BattleMove.move`（现成招名）→ 取前 2–4 字（去「之/·/的」）；
  - 招名缺失或过长（描述句）→ 按 `phase` 兜底：`break→「破」`、`combo→「连」`、`counter→「反」`、`protect→「御」`、重击→「震/轰」。
- **笔锋**：SVG 滤镜（`feTurbulence` 毛边 + `feMorphology` 描边）+ 5 套墨爆 path（`public/svg/ink/slash-01..05.svg`），CSS 变量按 8 调上色 → 1 套资产出 8 种风格。
- **动画**：`scale(2.2)→1` 弹入 + 抖动 2 帧 + 飞白 mask 扫过；`prefers-reduced-motion` 全关。

### 2.2 小人（立绘/头像）—— 复用现成资源池

- `FieldView.fighters: (Seat & { portrait: string })[]` —— **每人已带 portrait 地址**（`battle-formation.ts` L44）。
- 池子：`public/portraits/` 现有 59 张：ancient 38 / modern 7 / fantasy 2 / rain-inner 6 / silhouettes 6；`PORTRAIT_LIBRARY` 里 `npc` 名已绑定（白蘅、九娘、柳眠…）。
- 兜底：无图 → 姓氏首字印章（SagaAvatar 同款）；`masked` 蒙面 → `silhouettes` 剪影 + `field.aliases[name]` 代号，不露真名（尊重信息差规则）。
- **可选加料（要额度）**：给「本局主角 + 主要对手」各生 1 张半身特写，走 `POST /api/game/saga/[id]/characters/avatar {name, generate:true}`（已有 `generateImage` 通道）。**只做特写坑位，不做每招每角色**。

### 2.3 产物清单

| 产物 | 方式 | 数量 | 额度 |
|---|---|---|---|
| 书法字体 | 自托管 OFL woff2 子集 | 1 个文件 | 0 |
| 大字 | 运行时 SVG 按 `move.move` 现算 | 不限 | 0 |
| 墨爆底 | 5 个 SVG path × 8 调变量 | 5 个文件 | 0 |
| 小人 | `fighter.portrait` 现成 | 0 新增 | 0 |
| 剪影 | 已有 silhouettes | 6 张已有 | 0 |
| 可选特写 | avatar generate | 按需 | 有额度才做 |

---

## 3 · 如何与角色产生关联

全部走已有字段，不新增表、不加 LLM 调用：

```text
BattleMove
  ├─ actor ──→ field.fighters.find(name) → { portrait, side, hp/max, qi, momentum, exposed, masked }
  │                                        → 小人头像（现成 URL）+ 血线/濒死态
  ├─ move  ──→ 大字词（前 2–4 字 / phase 兜底）
  ├─ phase / stance / damage / tier ──→ 大招档位（见 §4）
  └─ art（功法名）/ visual ──→ 视觉类 attack/ranged/hidden/guard/light
                               ──→ 归一到 8 调：sun/tide/petal/wind/ink/frost/shadow/ember
```

- **人物 → 大字**：用他这一手真实的招名（`move.move`），不是通用词——「谁的招，写谁的字」。
- **人物 → 小人**：`fighter.portrait`；没有就首字/剪影，不编造长相。
- **人物 → 调色**：`art` 名称/`visual` 归到 8 调（刀剑→sun/ember，身法→wind，暗器→shadow，法术→frost…），沿用 `art-impact.css` 的 `--glow/--flare`，与现有粒子同色不打架。
- **蒙面/代号**：`masked=true` → 剪影 + `aliases[name]`，不露立绘不留真名。
- **濒死/吊血**：`hp/max < 0.25` → 小人加红边（只视觉，不改数值）。
- **玩法联动**：`momentum≥3` 的「势满」正是大招时刻——与 `battle-exchange` 的连势概念同源，不新造进度条。

---

## 4 · 怎么在战斗里用（含战录回看）

### 4.1 触发（tier，克制，不每招出）

| 档 | 条件（任一） | 演出 |
|---|---|---|
| `ult` 极 | `phase==="break"`；或 `stance==="heavy" && momentum≥3`；或 `tier==="critical_success"`；或 `damage≥24` | 全屏：墨条 + 大字 + 弧光 + 小人立绘 |
| `grand` 大 | `phase==="combo"`（整串只出一次）；`phase==="counter"`；或 `damage≥18` | 中幅：大字 + 单侧墨条，无立绘 |
| 普通 hit | 其余 | **不出**（沿用现有斩击/粒子） |

限流：每个 `contact.revision` 只出一次（`useRef` 记 lastRevision）；`data-fx="off"` 或 `prefers-reduced-motion` → 完全跳过（沿 v3130 约定）。

### 4.2 挂载点（不碰时序内核）

- `ArtImpact.tsx`：`contact.fx` 为真且 `plan = cinematicFor(contact, field)` 非空 → 在 `layer` 内渲染 `<BattleCutin plan={plan} />`。时长从 `contact.duration` 里**借用**前 ~55%（`break` 1380ms 内完成，不改 `duration` 本身）。
- `FormationStage.tsx`：**不动**——`contact` 已带 `move/art/visual/stepIndex/totalSteps/duration`，`field` 已带 `fighters[].portrait`。
- 新文件：
  1. `src/core/game/battle-cinematic.ts` + `battle-cinematic.test.ts`（纯函数：`cinematicFor` → `{actor, actorName, word, sub, tone, tier, portrait, initial, durationMs, letterbox}` | `null`）
  2. `src/components/game/saga/BattleCutin.tsx` + `battle-cutin.test.tsx`（展示组件，独立可测）
  3. `src/components/game/saga/art-cutin.css`（8 调 + 动画；`@font-face` 加 globals.css）
  4. `public/fonts/<书法字体>.woff2`、`public/svg/ink/slash-0x.svg`

### 4.3 战录里头的使用（重点）

战录回看链路**已经现成**：`BattleBook → onOpen(id) → BattleStage → FormationStage → 同一套 contact 队列 → ArtImpact`（`BattleStage.tsx` L136 直接 return `<FormationStage … />`）。

- 战录数据 `BattleRecord.rounds[].moves[]` 里 `move/phase/stance/damage/tier/actor/target` 全在 → 回放时走同一个 `cinematicFor` → **战录里自动出同一张大招**，不用另写一套。
- 回看数据只读不改：`cinematicFor` 是纯函数（无副作用、无随机），同一 move 每次回看出同一个字/同一调色（确定性）。
- 可选加料：`BattleBook` 战录列表那一行加「大招」小徽章（`sawUltimate(record)` 纯函数扫 moves）。

### 4.4 与千惠 v3 策划的接口（不重复造）

- 她的 P0-B 白闪/顿帧 → cut-in 在 0–55% 的档位上可叠加；本策划**不改** `bf-flash`/`data-hitstop`，只出 `.bf-cutin` 层。
- 她的 P1-A 终局慢镜 → 独立；本策划可让「终局最后一击的 cut-in 时长 ×1.2」留个 `plan.slow` 布尔接口，先不做。
- 她明确「P2 canvas 粒子不做」→ 大字是 SVG text + CSS，**不是 canvas、不是粒子**，不同层级。

---

## 5 · 验收标准

1. `tsc --noEmit` 0 错；本项新测试 + `ArtImpact`/`FormationStage` 现有测试不回归。
2. `battle-cinematic.test.ts`：普通 hit → `null`；`break` → `ult`；`momentum≥3 && heavy` → `ult`；`critical_success` → `ult`；`combo` → `grand` 且整串只触发一次；词取 `move` 前 2–4 字；无招名→phase 兜底；`masked` → 用 alias 不出立绘；`tone` 必落 8 调之一；同输入同输出（确定性）。
3. `battle-cutin.test.tsx`：`ult` 渲染 `.bf-cutin[data-tier=ult]` + `<text>` 大字 + `img.bf-cutin-actor`（或无图时首字）；`fx=false` 不渲染；`prefers-reduced-motion` 时 `useRef` 判定不渲染（mock matchMedia）。
4. 截图（playwright，3001）：ult 帧（大字+立绘）、grand 帧（仅大字）、战录回看同一招出的 cut-in 帧、`data-fx=off` 下无 cut-in 帧。
5. 零额度验证：cut-in 渲染无任何外部网络请求；字体/图全部本地（Network 面板可见）。

---

## 6 · 分期

| 期 | 内容 | 估时 |
|---|---|---|
| P0 | `battle-cinematic.ts` 纯函数 + 测试；`BattleCutin` 组件 + CSS（8 调）；字体落地；`ArtImpact` 挂载 | 半天 |
| P1 | `ArtImpact` 接入时机 + `combo` 限流 + `data-fx=off`/reduced-motion 豁免 + 战录回看验证 + 截图验收 | 半天 |
| P2（可选） | 角色「大特写」生图（avatar generate 通道，按需 1–2 张）；战录列表「大招」徽章 | 有额度再做 |

---

## 7 · 明确不做

- 不每招都放大字（只有极/大两档出，普通 hit 保持原特效）。
- 不引入任何新依赖（字用 SVG text，无 canvas/无三方库）。
- 不生成任何「公共大字图片」——字是代码算出来的，词表变得再多也是 0 成本。
- 不改 `battle-exchange` / `battle-ledger` / `FormationStage` 的时序与数值。
- 不做移动端适配（沿 tk_80tgwg 桌面端约定）。
- 不动千惠的 `bf-flash` / `data-hitstop`（那是她 P0-B 的活）。
