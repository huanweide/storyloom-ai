# 布偶素材来源与许可

妆阁的 3D 布偶、服装、发型与动作来自 Quaternius 以 CC0 1.0 公有领域许可发布的素材，可自由使用、修改与再分发。

- **Universal Base Characters (Standard)** — 男女基础人物网格、骨架与皮肤贴图。作者 Quaternius。CC0 1.0。
- **Modular Character Outfits: Fantasy (Standard)** — Ranger 套装（兜帽、护肩、上衣、护腕、腰带、长裤、护膝、长靴）与 Peasant 备选套装。作者 Quaternius。CC0 1.0。
- **Universal Animation Library (Standard)** — 摆动、说话、走动、坐下、起舞等动作，取其中 8 条导出。作者 Quaternius。CC0 1.0。

合成与改动：在本地用 Blender（bpy）把基础人物、Ranger 服装与发型合成一套带 65 骨架的模型，头颈单独取皮肤区避免穿模；女性、男性各导出一个 GLB，贴图降采样到 1024 并内嵌；另外重绘了素体无衣贴图（`doll-female-nude.png`、`doll-male-nude.png`），动作只随 GLB 内嵌导出。

v3.76.0 的「无衣肢体结构图」同样由上述 CC0 基础人物在本地 Blender 渲染：`limbs/{female|male}-{front|back}-{head,torso,arm_l,arm_r,leg_l,leg_r}.png` 是按主要骨骼权重拆出的六张独立透明底肢体图，`limbs/{female|male}-{front|back}-full.png` 是同镜头的完整无衣素体；渲染脚本在 `storyloom-upgrade/asset-pipeline/render_limb_parts.py`（不入运行包）。未引入新的第三方素材或限制。

许可全文见同目录 `licenses/`。
