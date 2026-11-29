# scene_editor — 项目唯一文档

> 最后更新：2026-11-28  
> 适用对象：本项目维护者与 AI 编码助手  
> **仓库里只维护这一份说明文档。** 不新增 README / PLAN / 其它 `.md`（代码旁注释除外）。

---

## 0. 一句话目标

做一个**浏览器里的、以固定规格零件拼城市地图的编辑器**，以及它产出的**地图格式契约（SceneJSON）**。  
**本项目不是游戏**：地图只存意图（id + 格子 + 朝向 + 白名单 params），几何由代码工厂现场生成；任何游戏（本项目之外）按 §4 的契约加载地图——联网凭 mapId 拉 JSON，或离线直接读 JSON 文件，双支持。  
主生产方式是 **AI 批量出图**（LLM 产格子序列 → `validateMap` 校验 → 编辑器微调），人把控细节。

---

## 1. 产品定论（不要擅自改）

| 项 | 决定 |
| --- | --- |
| 定位 | **地图编辑器 + 地图格式契约**。本项目不是游戏；游戏按 §4 契约加载地图（联网 mapId / 离线 JSON 双支持）。仅自己使用，公开分享非目标 |
| 地图生产 | **AI 批量出图为主**（LLM → 格子序列 → `validateMap` 把关），编辑器人工把控细节为辅 |
| 地图数据 | **只存意图 JSON**（type + 格子坐标 + 朝向 + 白名单 params）。禁止存顶点、贴图二进制、完整 SceneSerializer / .babylon 当关卡 |
| 几何来源 | **代码工厂**按固定规格生成；不依赖大体积 GLB 城市包作为主路径 |
| 规格策略 | **固定规格 + 网格吸附**（见 §5）。不做连续自由缩放的「捏泥巴」建模 |
| 联网 | 编辑器/加载器只持 **mapId** → Supabase → SceneJSON。包内留 1 张兜底图防断网 |
| 后端 | **Supabase**（Postgres `jsonb`）。v1 匿名可读写、无账号系统（RLS 收紧留给以后） |
| 交互数据 | `trigger_box.action`、`prop_streetlight.lit` 等只是**数据**；行为由**消费方游戏**自行解释，本项目不做行为系统 |
| 平台 | PC 浏览器优先；WebGL2；不做原生 App；暂不上线部署 |
| 分支 | 只保留 `main` |

---

## 2. 技术栈选型（调研后结论）

### 2.1 为何选这套

| 层级 | 选择 | 理由 | 明确不选 |
| --- | --- | --- | --- |
| 3D 引擎 | **Babylon.js 9.x**（`@babylonjs/core` ES6 按需导入） | 官方 **GizmoManager + UtilityLayer** 适合嵌入式编辑器；MeshBuilder 程序化几何成熟；与既有技能连续；9.x 持续更新（调研时 npm 已至 9.38） | Three.js / R3F（另一套生态）；完整桌面 **Babylon Editor**（重、不贴「JSON 意图 + 工厂」模型）；把 Inspector 当正式关卡编辑器 |
| 物理（后期） | 需要角色碰撞时再接 **Havok**（`@babylonjs/havok`） | 官方路径清晰 | 第一期不做物理，格子摆放即可 |
| 构建 | **Vite** + **TypeScript strict** | 快、简单、与 Babylon ES6 友好 | Webpack 除非有强理由 |
| 校验 | **Zod** | SceneJSON / params 白名单运行时校验，加载前失败即拒 | 手写 if 校验散落各处 |
| UI 壳 | 第一期 **原生 DOM + CSS**（或极薄一层）；3D 视口全屏，侧栏面板 | 避免过早绑死 React/Solid；编辑器逻辑与渲染分离 | 第一期不上完整设计系统 |
| 后端 | **Supabase** Free | `jsonb` 存整份 SceneJSON；500MB DB / 1GB Storage 对「纯 JSON 地图」足够；匿名读已发布图即可 | 自建后端；把 GLB 当主资产塞 Storage（免费档易爆） |
| 包管理 | pnpm 或 npm 锁定版本 | 锁 `package-lock` / `pnpm-lock` | 随意升级大版本不写进本文 |

### 2.2 库职责边界

- **Babylon**：场景、相机、光、网格、Gizmo、拾取。  
- **自研 Catalog + Factory**：零件真相与生成。  
- **Zod**：契约。  
- **Supabase JS Client**：拉/存地图 JSON。  
- **不引入**：完整 ECS 框架、Node Geometry 作为关卡主格式（可用其思路，但关卡文件仍是我们的 SceneJSON）、桌面编辑器工程格式（`.babylonproj`）。

### 2.3 参考但未照搬的外部实践

- 模块化道路砖：**固定边长网格**（业界常见 10–16m 一格；本项目定 **16m**，见 §5）。  
- 编辑器架构共识：**可序列化数据是真相，网格是派生**（多份 2025–2026 浏览器编辑器文章同一结论）。  
- Babylon 官方 Gizmo / UtilityLayer 文档：嵌入式变换工具的标准做法。

---

## 3. 架构总览（闭环）

```
                    ┌──────────────────────┐
   mapId ──────────►│  Supabase scenes 表   │
                    │  (id, title, json)   │
                    └──────────┬───────────┘
                               │ fetch SceneJSON
                               ▼
┌─────────────┐   validate   ┌─────────────┐   type→factory   ┌─────────────┐
│  SceneJSON  │─────────────►│   Loader    │─────────────────►│  Babylon    │
│  (意图列表)  │◄─────────────│  + Catalog  │   生成 mesh      │  Scene      │
└─────────────┘   export     └─────────────┘                  └─────────────┘
      ▲                            ▲
      │ 编辑只改 JSON               │ Gizmo 拖的是 mesh，
      │                            │ 松手写回 JSON 坐标
┌─────┴──────┐                     │
│  Editor UI │◄────────────────────┘
│  面板/Gizmo│
└────────────┘
```

**闭环定义（必须同时满足才算阶段完成）：**

1. 用编辑器摆若干固定零件 → 导出 SceneJSON。  
2. JSON 经 Zod 校验通过。  
3. Loader 只根据 JSON 生成与编辑器预览一致的场景（允许光照差，几何与位姿一致）。  
4. 将 JSON 以 mapId 存 Supabase，再只凭 mapId 拉回并加载成功。  
5. 断网时能加载包内兜底图。

---

## 4. SceneJSON 契约（v1）

```ts
// 概念类型；实现时用 Zod 写成单一 schema 源

type SceneJSON = {
  schema: 1;
  id: string;              // 与云端 mapId 一致
  title: string;
  grid: 16;                // 固定；写死便于校验
  entities: EntityInstance[];
  spawns?: {
    player?: { gx: number; gz: number; rotY?: 0 | 90 | 180 | 270 };
  };
};

type EntityInstance = {
  id: string;              // 实例唯一 id（uuid 或 nanoid）
  type: CatalogTypeId;     // 必须在注册表内
  gx: number;              // 格子坐标 X（整数）
  gz: number;              // 格子坐标 Z（整数）
  rotY: 0 | 90 | 180 | 270;
  params?: Record<string, unknown>; // 仅白名单字段，见目录
};
```

**硬规则：**

- 位置只用 **整数格** `gx/gz`，世界坐标 = `(gx * 16, 0, gz * 16)`（原点在格中心或角点必须在工厂与文档里统一，**定：格中心**）。  
- `rotY` 只允许四向。  
- 未知 `type` → 加载失败（或可配置为跳过并打日志；默认失败更安全）。  
- `params` 多出来的键：校验剥离或失败（默认 **失败**，逼目录完整）。

---

## 5. 网格与固定规格

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `GRID` | **16**（米） | 与常见模块化城市场砖同量级；一路段 = 一格 |
| 吸附 | 编辑器移动松手后吸附到整数格 | 禁止半格永久存放（预览可 transient） |
| 旋转 | 90° 步进 | 与道路接口对齐 |
| 高度 | 第一期 Y=0 贴地；建筑高度由类型写死 | 不做自由抬高 |

道路类零件在数据上可描述 **四向接口**（N/E/S/W：`road` | `blocked`），便于以后自动吸附与 AI 铺路；v1 可先人工摆，接口字段进目录元数据，不强制进每条实例。

---

## 6. 零件目录 v0（城市优先，固定规格）

只列 **type id**、占格、主要 params。几何尺寸在工厂内写死，与下表一致。

### 6.1 道路（占 1×1 格）

| type | 说明 | params（白名单） |
| --- | --- | --- |
| `road_straight` | 直线（含双侧人行道带） | `marking?: "none" \| "dashed" \| "solid"`（默认 dashed） |
| `road_corner` | 90° 弯 | 无（朝向用 rotY） |
| `road_t` | T 字 | 无 |
| `road_cross` | 十字 | 无 |
| `road_end` | 尽端路 | 无 |

### 6.2 地面

| type | 说明 | params |
| --- | --- | --- |
| `ground_grass` | 草地填充格 | 无 |
| `ground_plaza` | 广场/硬地 | 无 |

### 6.3 建筑（占 1×1，高度分档）

| type | 说明 | params |
| --- | --- | --- |
| `bldg_1f` | 单层盒式（约高 3.5m） | `facade?: "concrete" \| "brick" \| "plaster"` |
| `bldg_2f` | 两层 | 同上 |
| `bldg_3f` | 三层 | 同上 |

> 第一期不做真实门窗模数；用简单挤出 + 材质区分即可。以后可加 `bldg_shop` 等，不改管道。

### 6.4 街道道具（占 1 格内局部偏移：仍一格一实例，位置用格中心）

| type | 说明 | params |
| --- | --- | --- |
| `prop_streetlight` | 路灯 | `lit?: boolean`（默认 true） |
| `prop_bin` | 垃圾桶 | 无 |
| `prop_bench` | 长椅 | 无 |

### 6.5 逻辑

| type | 说明 | params |
| --- | --- | --- |
| `spawn_player` | 出生点（每图建议 1） | 无（朝向用 rotY） |
| `trigger_box` | 触发体积（逻辑后接） | `action?: string`（先存字符串，行为表后挂） |

**扩展规则：** 新零件 = ① 目录登记 ② Zod 白名单 ③ 工厂函数 ④（可选）行为模块。禁止在 Loader 里写死 `if (type === ...)` 长链；统一 `registry.get(type).create(ctx, instance)`。

---

## 7. 目录结构（建议落地）

```
src/
  main.ts                 # 入口：模式 play | edit
  app/
    EditorApp.ts          # 编辑器壳：面板 + 视口
    PlayApp.ts            # 只读加载试玩
  core/
    scene/
      types.ts            # SceneJSON 类型
      schema.ts           # Zod schema（单一真相）
      loadScene.ts        # JSON → 场景
      exportScene.ts      # 场景状态 → JSON
    catalog/
      registry.ts         # type → 定义
      types.ts            # CatalogTypeId 联合类型
      definitions/        # 每个 type 一份元数据
    factory/
      roads.ts
      ground.ts
      buildings.ts
      props.ts
      logic.ts
    net/
      scenesApi.ts        # Supabase：getById / upsert
  editor/
    EditorHost.ts         # GizmoManager、选择、吸附
    Palette.ts            # 零件面板
    Inspector.ts          # params 表单（按白名单生成）
  engine/
    createEngine.ts
    createScene.ts        # 相机/光/地面辅助格
  fixtures/
    demo_block.json       # 包内兜底小街区
public/
  （尽量空；无大地图资产）
```

---

## 8. 编辑器规格（最小可用）

- **相机：** 轨道相机俯视为主，可降至近地；编辑态不强制第一人称。  
- **选择：** 点击 mesh → 高亮 → Gizmo 显示。  
- **变换：** 仅平移（吸附格）+ 旋转（90°）；第一期**关闭缩放 Gizmo**（Y 轴箭头也隐藏，网格编辑纯 2D）。  
- **智能道路工具（✨ 画线）：** 激活后在地面按下拖动，逐格铺路；每格按邻居接口掩码自动选型（`pickRoadType`）并自动换 rotY，**四邻自动重排**以保证接口互接；整条笔画合并为**一步撤销**。  
- **撤销/重做：** 快照式命令栈（上限 100），覆盖放置/删除/移格/旋转/参数/导入/云端替换；`Ctrl+Z` / `Ctrl+Y`（或 `Ctrl+Shift+Z`）。  
- **面板：** 零件列表（按分类）、当前实例 params、导出 JSON、保存到云（mapId）、从云加载。  
- **真相：** 内存中的 `SceneJSON`；mesh 的 `metadata.entityId` 指回实例 id。

---

## 9. Supabase

### 9.1 表（建议）

```sql
create table public.scenes (
  id text primary key,           -- mapId
  title text not null,
  schema_version int not null default 1,
  data jsonb not null,           -- 完整 SceneJSON
  published boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 匿名可读已发布；写需要 service role 或后续再加 Auth
create policy "read published"
  on public.scenes for select
  using (published = true);
```

### 9.2 客户端

- env：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`。  
- 未配置时：仅 fixtures + 本地导出，不崩溃。  
- Free 档：500MB DB / 1GB Storage / 闲置约 1 周暂停——**只存 JSON 可长期待在 Free**；勿把大模型塞进 Storage 当主路径。

---

## 10. 软件工程与代码规范

### 10.1 TypeScript

- `strict: true`；开启 `noUncheckedIndexedAccess`、`noImplicitOverride`、`exactOptionalPropertyTypes`（若成本过高可记入债表再关一项，但默认全开）。  
- 禁止 `any`；必要时 `unknown` + 收窄。  
- 公共类型从 `core/scene/types.ts` 与 `catalog` 导出，不在 UI 里复制。

### 10.2 模块

- **工厂纯函数：** `(scene, instance) => AbstractMesh`（或节点），不读全局可变状态；随机必须来自 params/seed。  
- **注册表唯一入口：** 新增零件只改 catalog + factory 文件。  
- **副作用集中：** Babylon 的 side-effect import 放 `engine/sideEffects.ts`。

### 10.3 命名

- 文件/目录 `camelCase` 或 `PascalCase` 类文件；type id 用 `snake_case`（`road_straight`）。  
- 网格名：`${type}_${instanceId}` 便于调试。

### 10.4 测试与验收

- `npm run typecheck` / `build` 必过。  
- 最小：**schema 单测**（合法/非法 JSON）+ **fixtures 加载不丢实体数量**。  
- 人工：编辑器导出 → 清空场景 → 再加载 → 位姿一致。

### 10.5 Git

- 只 `main`。  
- commit 信息：`feat|fix|docs|chore: ...`。  
- 不提交 `.env`、密钥、`dist/`。

### 10.6 文档

- 行为变更同步改 **本文**。  
- 带日期的决策追加在 §12，不改写旧条。

---

## 11. 分阶段交付（顺序不可颠倒）

| 阶段 | 交付物 | 验收 |
| --- | --- | --- |
| **P0** | Vite+TS 工程、Babylon 空场景、Zod SceneJSON、`fixtures/demo_block.json`、Loader 能生成道路+草地+1 栋楼 | 刷新页面从 fixture 稳定复现 |
| **P1** | Catalog 注册表 + 上表 v0 全部工厂 | 每种 type 至少出现在 fixture 一次 |
| **P2** | EditorHost：点击选中、Gizmo 平移吸附、90° 旋转、删除、Palette 放置 | 导出 JSON 与画面一致 |
| **P3** | Inspector 按白名单编辑 params；本地下载/上传 JSON 文件 | 改 facade/marking 再加载仍在 |
| **P4** | Supabase 表 + getById + 编辑器保存（published） | 仅 mapId 冷启动加载成功 |
| **P5** | 只读 Play 模式；断网走 fixture | 闭环演示可录屏 |

之后才做：多格建筑、Prefab 组合件、AI 出图管道（LLM → 格子序列 → validateMap）、chunk 烘焙装配、地图列表页。~~Havok 行走~~ 已移出本项目（不是游戏，见 §1）。

---

## 12. 决策记录

- **2026-11-28** 新仓库 `scene_editor` 与 `dream` 剥离；主路径为 mapId 联网拉 JSON；固定 16m 格；城市零件 v0 如上；技术栈 Babylon 9 + Vite + TS strict + Zod + Supabase；自研薄编辑器 + 官方 GizmoManager；不采用桌面 Babylon Editor / 不以 GLB 城市场景为关卡主格式。  
- **2026-11-28** 参数策略：固定规格，不连续自由缩放。  
- **2026-11-28** 文档政策：仅 `CLAUDE.md` 一份权威说明。  
- **2026-11-29** 道路工厂重写为**接口驱动**：目录登记四向接口（`Connections`，本地 N/E/S/W），几何 = 中心垫 + 每个接口方向的沥青臂 + 未连接边的活水/人行道带 + 直通轴中心标线（十字路口不画标线）。转角/T/十字不再是"直路+补丁"。  
- **2026-11-29** 图层规则：目录新增 `layer`（base/overlay）。base（路/地/楼）每格最多一个，编辑器放置同格 base 自动替换；overlay（道具/逻辑）可与 base 共存。  
- **2026-11-29** 重复实体 id 校验收敛进 Zod schema（`superRefine`），导入/加载/导出共用同一校验入口。  
- **2026-11-29** 材质缓存按 Babylon Scene 实例隔离（WeakMap），实体网格 dispose 不再连带 dispose 共享材质（该 bug 曾导致删除一个零件后所有同材质零件失效）。  
- **2026-11-29** 修复 `scene.pick` 全部 miss 的隐藏 bug：`sideEffects.ts` 缺 `@babylonjs/core/Culling/ray` 副作用导入；Vite `optimizeDeps.include` 预打包全部依赖，避免中途新增依赖触发二次优化污染浏览器 chunk 缓存（曾致双 Babylon 实例/材质全挂/黑屏）。  
- **2026-11-29** 编辑器 Gizmo 关闭 Y 轴（`yGizmo.isEnabled=false`），网格编辑纯 2D；`EditorHost.dispose` 负责移除 pointer observer。  
- **2026-11-29** P3–P5 闭环完成：Inspector 按目录 `paramDefs` 自动生成表单；Supabase `scenesApi`（fetchSceneRow/saveSceneRow，env 缺失时报错并由调用方回退 fixture）；Play 模式 `?mode=play&mapId=xxx` 只读加载，云端失败回退内置 `demo_block.json`。  
- **2026-11-29** fixture 街区重排为完全连通的路网，`test-schema.ts` 增加相邻接口匹配断言（每个接口必须与邻居的对应接口互接，仅 `road_end` 允许断头），防止回归。  
- **2026-11-29** Supabase 已联调通过（项目 `llywuqhguvcscfpnldhm`，凭据在本地 `.env`，已 gitignore）：`scenes` 表 + RLS 建立；**写入策略决策：v1 开匿名可写**（insert/update 对 anon 开放），任何人拿到 mapId 可改图，收窄留给 Auth 阶段。闭环第 4 条验收实测通过：编辑器保存 → 落库 → 仅凭 mapId 在 Play/编辑器双端拉回生成（通过云端改 `data` 内字段验证非本地 fixture）。  
- **2026-11-29** **撤销/重做**落地：`SceneDocument` 快照栈（上限 100，`openUndoFrame/closeUndoFrame` 把整条笔画合并为一步），覆盖全部编辑操作与导入/云端替换。  
- **2026-11-29** **智能道路工具**落地：`catalog/autoTile.ts` 纯函数 `pickRoadType(mask)`（16 种接口掩码全覆盖，`test-schema.ts` 逐一断言），编辑器拖动画线 + 四邻自动重排；这是 §11「AI 铺路 API」的地基——后续 AI 生成只需产出格子序列。  
- **2026-11-29** 已知限制：手动删除道路后其邻居不自动重排（只保留形状）；撤销能兜底。  
- **2026-11-29** **项目定位收窄**：本仓库只是地图编辑器 + 格式契约，不做游戏、不做行为系统（`action`/`lit` 只是数据，由消费方游戏解释）；不上线部署（deploy workflow 已删）；仅自己使用。  
- **2026-11-29** **大地图渲染方案调研结论**：现有「JSON 意图 + 代码工厂」架构**不用换**。渲染层加装配策略即可——编辑态保持独立 mesh（拾取/选中需要，几十~几百实体流畅）；Play 态/大图按 chunk（如 8×8 格）把工厂产物烘焙合并（merge）成少量大 mesh：静态几何合并比 thin instances 略快、且按 chunk 分区保留视锥剔除（thin instances 是一整个大对象会杀掉剔除，且不支持拾取）。触发条件：实体数超阈值（如 500）或进入 Play 模式。  
- **2026-11-29** **title 双存约定**：`scenes` 行的 `title` 列是**冗余索引**（给列表页免拉大 JSON 用），真相永远是 `data.title`；保存时双写一致，读取以 `data` 为准，手改数据库列不算数。  
- **2026-11-29** **格式契约可执行化**：`core/scene/validate.ts` 导出 `validateMap()`——schema + 道路接口连通性（互接、仅 road_end 允许断头）一站式校验，返回带 code 的 issue 列表供 AI 出图循环消费；`npm run test:schema` 已覆盖正反用例。

---

## 13. 风险与红线

| 风险 | 应对 |
| --- | --- |
| 工厂与编辑器两套坐标 | 统一「格中心 + GRID」；单测锁死 |
| params 膨胀 | Zod 白名单；拒绝未知键 |
| Free 项目闲置暂停 | 文档注明；关键图可同时留 fixture |
| 大地图 draw call 爆炸 | 每实体多 mesh，仅够编辑态规模；Play/大图走 chunk 烘焙装配（§12 决策），触发阈值 500 实体 |
| AI 出图不合法 | `validateMap()` 把关；schema 拒未知键、连通性拒绝断头/错接 |
| 大文件进仓库 | 禁止提交二进制大地图；JSON 可提交 fixtures |

**红线：** 不把完整顶点缓冲写进 SceneJSON；不在未登记 type 的情况下「临时」在 Loader 里写特殊分支长期留存；不把密钥写进仓库。

---

## 14. 当前状态

- **P0–P5 全部完成，五条闭环验收全部实测通过（2026-11-29）**。Supabase 云端已接通：保存 → 落库 → 仅凭 mapId 双端拉回；断网/未配置时回退内置 fixture。  
- 编辑器：摆放（同格 base 自动替换）、点选、Gizmo 平移吸附（无 Y 轴）、R 旋转、Del 删除、Inspector 改 params、导入/导出 JSON、云端保存/加载、**撤销/重做（Ctrl+Z/Y）**、**✨智能道路画线（自动选型+邻居重排）**。  
- Play：`?mode=play&mapId=xxx`，云端优先、断网兜底。  
- 格式契约：`validateMap()` 可执行校验（schema + 道路连通性），AI 出图管道的把关入口；游戏侧按 §4 + `loadSceneFromData` 参考实现加载。  
- 测试：`npm run test:schema` 覆盖 schema 合法/非法 + fixture 连通性（经 validateMap）+ autoTile 全掩码 + validateMap 正反用例；`npm run build` 通过。  
- 暂不上线部署；RLS 匿名可写（见 §12），收紧留给需要时。  
- 下一步候选（按定位排序）：**AI 出图管道**（LLM prompt + 格子序列 → validateMap 回路）、大地图 chunk 烘焙装配、多格建筑（需要时）、地图列表页（自用）、「bldg_shop」等新零件（只改 catalog + factory）。
