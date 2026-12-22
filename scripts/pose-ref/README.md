# pose-ref · 开源人模姿势参考（不自己画）

## 方案 A · Xbot 机器人（three.js 示例，轻）
- 人模：`assets/Xbot.glb` —— three.js examples 的 Mixamo 绑定示例机器人（2.93MB）。
- 渲染：`.venv-bpy\Scripts\python.exe scripts\pose-ref\render_poses.py [stand|kneel|sit|bend …]` → `data/pose-ref/<pose>.png`。
- 身体无细节（关节球+装甲），只适合看姿态，不像真人。

## 方案 B · MPFB2 / MakeHuman 裸体基础人模（推荐 · CC0 资产）
- 插件：[MPFB2](https://github.com/makehumancommunity/mpfb2) v2.0.18（GPL-3.0-or-later）作为 Blender 扩展装在 `.venv-bpy\buser\extensions\user_default\mpfb`。
- 资产：`makehuman_system_assets`（CC0，来自 files.makehumancommunity.org，280MB）解到 `.venv-bpy\buser\extensions\.user\user_default\mpfb\data`（含 skins / eyes / hair / teeth 等）。
- 人模：`HumanService.create_human()` → 宏参数 female(1.0)+asian(1.0) → `young_asian_female` 皮肤 → `add_builtin_rig(h,"default")`（163 骨）→ 未加任何衣物 = 成年裸体基础人模（artist anatomy base）。
- 运行（**必须 UTF-8 模式**，否则读 .mhmat 报 GBK 解码错；脚本会自设 BLENDER_USER_RESOURCES）：
  `.venv-bpy\Scripts\python.exe -X utf8 scripts\pose-ref\render_mpfb.py [rest|stand|kneel|sit|bend …]`
  → `data/pose-ref/mpfb_<pose>.png`（512×768，Cycles CPU 24spp，Filmic，每张 ~1s）。
- 已出：`mpfb_rest`（A 字站姿）、`mpfb_stand`（垂手站立）、`mpfb_kneel`（双膝跪地、小腿折后）、`mpfb_sit`（屈膝席地坐）、`mpfb_bend`（站立前弯）。正视图为主，跪/坐的脚与腿有透视遮挡。
- 姿势定义在 `render_mpfb.py` 的 `POSES`：`(骨名, 轴, 角度)`，按骨架空间绕骨头 head 旋转，先父后子。骨名：`upperarm01.L/.R`、`lowerarm01.L/.R`、`upperleg01.L/.R`、`lowerleg01.L/.R`、`spine05(髋侧)→spine04→spine03→spine02→spine01→neck01→head`；`+X=角色左，-Y=正面(朝相机)，+Z=上`。手臂下垂：左 upperarm01 绕 Y +22°、右 -22°；屈髋 upperleg01 绕 X 负；屈膝 lowerleg01 绕 X 正；前弯 spine* 绕 X 正。
- 安装坑：PyPI 直连 ~0.07MB/s → 用清华镜像下 wheel；`uv pip install` 装 `bpy==5.0.0`（cp311）；MPFB 必须作为扩展启用（`bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")`）并设 `BLENDER_USER_RESOURCES` 到 `.venv-bpy\buser`。

## 待接
- `attire/shot` 生图时把头像与姿势参考一起交给图生图模型（尚未做）。
- 其余姿势：跪伏、仰躺、双腿大张、抬腿、反剪、侧视/斜视机位；女模可选其它皮肤（young_caucasian_female 等）或调年龄/体型宏参数；男模把 gender 设 0.0。
