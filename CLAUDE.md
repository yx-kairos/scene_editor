# scene_editor — 项目唯一文档

> 最后更新：2026-11-29（P0–P5 闭环 + AI 出图管道实弹验证 + cell-overlap 契约 + 删路邻居重排（含 palette 替换） + 地图列表页 + **模型编辑器 MVP（§15.6）**；详见 §14/§15）  
> 适用对象：本项目维护者与 AI 编码助手  
> **仓库里只维护这一份说明文档。** 不新增 README / PLAN / 其它 `.md`（代码旁注释除外）。  
> **新会话必读顺序：§0 → §1 → §14 → §15（待办） → §16（踩坑速查）。**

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
| 物理 | ~~Havok~~ **已移出本项目**（本项目不是游戏，行走/碰撞归消费方游戏，见 §1） | — | 本仓库不做任何物理 |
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
  models?: ModelDef[];     // 内嵌参数化模型配方（model_ref 渲染源，地图自包含）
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
| `trigger_box` | 触发体积 | `action?: string`（**只是数据**；含义由消费方游戏解释，本项目不做行为系统） |

**扩展规则：** 新零件 = ① 目录登记 ② Zod 白名单 ③ 工厂函数 ④（可选）行为模块。禁止在 Loader 里写死 `if (type === ...)` 长链；统一 `registry.get(type).create(ctx, instance)`。

---

## 7. 目录结构（实际落地，与仓库一致）

```
src/
  main.ts                 # 入口：?mode=play|edit、?mapId=
  app/
    EditorApp.ts          # 编辑器壳：引擎+文档+Host+UI 装配、云端加载、相机取景
    PlayApp.ts            # 只读加载试玩（云端优先、fixture 兜底）
    MapListApp.ts         # 地图列表页（/list.html，原生 DOM 表格 + 试玩/编辑直达）
  core/
    scene/
      types.ts            # SceneJSON 类型 + GRID_SIZE + gridToWorld
      schema.ts           # Zod schema（单一真相，含重复 id 校验 + 内嵌 models）
      loadScene.ts        # 参考消费方：校验 + 逐实体经工厂生成（游戏加载地图照它抄）
      exportScene.ts      # sceneToPrettyJSON（导出前再过一遍 schema）
      validate.ts         # validateMap()：格式契约可执行校验（AI 管道把关入口）
      retile.ts           # 道路自动重排纯函数（接口掩码/重选型/删路收缩为 stub；host 可 mock 可无头测试）
      Document.ts         # SceneDocument：内存文档、撤销栈、图层替换、网格增删改
    models/
      types.ts            # ModelDef 参数化配方类型（原语 parts + 参数绑定 NumOrBinding）
      schema.ts           # ModelDef Zod 契约（id/layer/category/params/parts）
      evaluate.ts         # 纯函数求值：默认值←实例覆盖，绑定解析（headless 可测）
    catalog/
      registry.ts         # CatalogEntry 表（含 connections/paramDefs/layer）+ re-export；model_ref 静态 entry
      types.ts            # CATALOG_TYPE_IDS、Connections、rotateConnections、ParamDef
      autoTile.ts         # pickRoadType(mask)：接口掩码 → 零件+rotY（AI 铺路地基）
    factory/
      roads.ts            # 接口驱动的道路几何（中心垫+臂+人行道+标线）
      ground.ts / buildings.ts / props.ts / logic.ts
      composite.ts        # model_ref 工厂：evaluate → TransformNode + 逐部件 mesh
      materials.ts        # 按 Scene 隔离的材质缓存（WeakMap）+ flatColorMat(hex)
    net/
      scenesApi.ts        # Supabase：fetchSceneRow / saveSceneRow / isScenesApiConfigured
      modelsApi.ts        # Supabase models 表：fetchModelRow / saveModelRow / listModelRows
  editor/
    EditorHost.ts         # 拾取、Gizmo 吸附、智能道路画线、快捷键
    ui.ts                 # 面板 DOM：零件库、Inspector、撤销/重做、导入导出、云端、自定义模型
    ModelDocument.ts      # 模型编辑器文档：ModelDef 快照撤销 + 预览参数
    modelUi.ts            # 模型编辑器面板：原语库/部件/参数滑杆/绑定/模型库
  engine/
    createEngine.ts
    createScene.ts        # 相机/光/基底地面/辅助格（helpers 开关）
    sideEffects.ts        # Babylon 副作用导入（含 Culling/ray！勿删）
fixtures/
  demo_block.json         # 包内兜底小街区（路网全连通，勿破坏连通性）
scripts/
  test-schema.ts          # 无头测试（schema + 连通性 + autoTile 全掩码 + validateMap + cell-overlap）
  aiPrompt.ts             # AI 出图 prompt 生成器（从 registry 动态生成目录表，勿手写）
  import-map.ts           # AI 出图 CLI：读 JSON → validateMap → 入库 → 打印 mapId（npm run import:map）
tsconfig.scripts.json    # scripts 专用严格 tsconfig（@types/node 仅此处引用）
.github/                  # 已清空（不上线，无 CI）
.env                      # 本地凭据（已 gitignore，勿提交）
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

## 9. Supabase（已接通，真实状态）

### 9.1 项目与表（已建）

- 项目 ref：`llywuqhguvcscfpnldhm`，URL：`https://llywuqhguvcscfpnldhm.supabase.co`。  
- 凭据在本地 `.env`（`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`，后者是新式 `sb_publishable_` key，等价旧 anon key；已 gitignore，**不提交、不写进本文**）。  
- 云端已有一张图：`demo_block`（演示街区，与 fixtures 同源）。  
- 表结构：

```sql
create table public.scenes (
  id text primary key,           -- mapId
  title text not null,           -- 冗余索引（给列表页用）；真相永远是 data.title
  schema_version int not null default 1,
  data jsonb not null,           -- 完整 SceneJSON
  published boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.scenes enable row level security;

create policy "read published" on public.scenes for select to anon using (published = true);
create policy "anon insert"   on public.scenes for insert to anon with check (true);
create policy "anon update"   on public.scenes for update to anon using (true) with check (true);
```

- **RLS 现状 = 匿名可读写**（用户拍板，v1 自用）。将来要收紧：drop 后两条 insert/update policy 即变只读。  
- **没有 delete policy**：anon 删不掉行（DELETE 静默 0 行）。清行要走 Supabase Dashboard（Table Editor 手删）或 Management API token（`sbp_...`，用完 revoke）。
- Management API 操作（远程执行 SQL）需要用户提供的 Personal Access Token（`sbp_...`，Dashboard → Account → Access Tokens 生成）；token 不进仓库、不进本文。
- **models 表（模型编辑器库，2026-11-29 已建立**：经 Management API + 用户提供的 Personal Access Token 远程执行下列 SQL；库内已有 `demo_tower` 种子配方）：

```sql
create table public.models (
  id text primary key,           -- modelId
  title text not null,
  category text not null default 'custom',   -- 冗余索引（palette 免拉 jsonb）
  schema_version int not null default 1,
  data jsonb not null,           -- 完整 ModelDef 配方
  published boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.models enable row level security;
create policy "read published" on public.models for select to anon using (published = true);
create policy "anon insert"   on public.models for insert to anon with check (true);
create policy "anon update"   on public.models for update to anon using (true) with check (true);
```

### 9.2 客户端

- env：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`。改 env 后**必须重启 dev server**（Vite 只在启动时读）。  
- 未配置时：云端按钮禁用、仅 fixtures + 本地导出，不崩溃。  
- Free 档：500MB DB / 1GB Storage / 闲置约 1 周暂停（用户已知，接受）——只存 JSON 可长期留在 Free。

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

- `npm run typecheck` / `npm run build` / `npm run test:schema` 三样必过再提交。  
- `npm run test:schema` 覆盖：schema 合法/非法、fixture 经 `validateMap` 连通性、autoTile 16 种掩码、validateMap 正反用例（cell-overlap / overlay 共存 / 断头 / 错接）、删路重排 retile 纯函数（孤立收缩/封口十字/完好零改动，结果再过 `validateMap`）。  
- **注意：`scripts/` 类型检查已覆盖（2026-11-29 起，`tsconfig.scripts.json`）**，但类型对 ≠ 行为对，改完测试脚本仍要真跑 `npm run test:schema`。  
- 人工：编辑器导出 → 清空场景 → 再加载 → 位姿一致。

### 10.5 Git

- 只 `main`。  
- commit 信息：`feat|fix|docs|chore: ...`。  
- 不提交 `.env`、密钥、`dist/`。

### 10.6 文档

- 行为变更同步改 **本文**。  
- 带日期的决策追加在 §12，不改写旧条。

---

## 11. 分阶段交付（**P0–P5 已全部完成**，此表留作历史）

| 阶段 | 交付物 | 验收 | 状态 |
| --- | --- | --- | --- |
| **P0** | Vite+TS 工程、Babylon 空场景、Zod SceneJSON、fixture、Loader | 刷新稳定复现 | ✅ |
| **P1** | Catalog 注册表 + v0 全部工厂 | 每 type 出现于 fixture | ✅ |
| **P2** | 点击选中、Gizmo 吸附、旋转、删除、Palette | 导出与画面一致 | ✅ |
| **P3** | Inspector params 表单；本地导入/导出 | 改 facade/marking 重载仍在 | ✅ |
| **P4** | Supabase 表 + getById + 云端保存 | 仅 mapId 冷启动加载成功 | ✅ |
| **P5** | 只读 Play 模式；断网走 fixture | 闭环演示 | ✅ |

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
- **2026-11-29** 已知限制：手动删除道路后其邻居不自动重排（只保留形状）；撤销能兜底。**（→ 当日晚些已由 §15.4 删路邻居重排解决，此条仅存档。）**  
- **2026-11-29** **项目定位收窄**：本仓库只是地图编辑器 + 格式契约，不做游戏、不做行为系统（`action`/`lit` 只是数据，由消费方游戏解释）；不上线部署（deploy workflow 已删）；仅自己使用。  
- **2026-11-29** **大地图渲染方案调研结论**：现有「JSON 意图 + 代码工厂」架构**不用换**。渲染层加装配策略即可——编辑态保持独立 mesh（拾取/选中需要，几十~几百实体流畅）；Play 态/大图按 chunk（如 8×8 格）把工厂产物烘焙合并（merge）成少量大 mesh：静态几何合并比 thin instances 略快、且按 chunk 分区保留视锥剔除（thin instances 是一整个大对象会杀掉剔除，且不支持拾取）。触发条件：实体数超阈值（如 500）或进入 Play 模式。  
- **2026-11-29** **title 双存约定**：`scenes` 行的 `title` 列是**冗余索引**（给列表页免拉大 JSON 用），真相永远是 `data.title`；保存时双写一致，读取以 `data` 为准，手改数据库列不算数。  
- **2026-11-29** **格式契约可执行化**：`core/scene/validate.ts` 导出 `validateMap()`——schema + 道路接口连通性（互接、仅 road_end 允许断头）一站式校验，返回带 code 的 issue 列表供 AI 出图循环消费；`npm run test:schema` 已覆盖正反用例。
- **2026-11-29** **validateMap 补占格冲突校验（§15.2）**：同格 base 零件 >1 即 issue（`code: "cell-overlap"`）。手工/AI 写的 JSON 绕过编辑器同格替换，此检查在契约层补齐该不变量；Loader/Play 路径**不加**此闸（消费方宽容，生产方严格）。fixture 中草地垫建筑的 4 处叠放已清理（编辑器摆楼本就会替换草地）。
- **2026-11-29** **AI 出图管道三件套落地（§15.1，用户主目标）**：
  1. **零件目录 prompt**：`scripts/aiPrompt.ts` 从 registry **动态生成**（目录表、params 白名单、接口掩码、rotY 旋转映射全部由代码推导）——目录加新零件 prompt 自动更新，禁止手写目录表；`npm run import:map -- --print-prompt` 输出。不新增 .md 文档（仓库红线）。
  2. **CLI**：`npm run import:map -- <map.json>`（`--offline` 仅校验）——读 JSON（容忍 markdown 栅栏/BOM）→ `validateMap` → 失败打印可读 issue + 末行机器可读 JSON（喂回 LLM）→ 通过 `saveSceneRow` 入库 → 打印 mapId + 试玩/编辑 URL。退出码 0/1/2 = 成功/校验失败/用法·IO·云端错误。**LLM 调用不在本仓库**（外部 LLM 完成）。
  3. **回路约定**：外部 LLM 生成 → CLI 校验失败带 issue 重试（prompt 里约定 ≤5 轮）→ 通过入库 → 编辑器/Play 打开微调。
- **2026-11-29** **scenesApi env 读取兼容 Node**：`getEnv()` 先查 `import.meta.env`（Vite 浏览器）再查 `process.env`（tsx CLI）；`process` 以模块内 `declare` 声明、不装 `@types/node`（避免污染浏览器全局类型）。CLI 由脚本自带迷你 `.env` 解析器读根目录 `.env`（已有真实环境变量优先）。
- **2026-11-29** **AI 管道实弹验证通过**：按 prompt 规则生成 41 实体环路街区 `ai_block_01`，一发过 `validateMap` 入库；列表页 / Play 双端打开渲染正确（路网互接、标线、立面、道具全对）。回路「生成 → 校验 → 入库 → 打开」全链路走通。
- **2026-11-29** **§15.4 删路邻居重排落地**：EditorHost 私有 retile 逻辑下沉为 `core/scene/retile.ts` 纯函数（`RoadTilerHost` 接口 mock 即可无头测试）；删路（Del 键与按钮）统一走 `Document.removeEntityRetilingRoads`，删除+重排**一步撤销**（外层有 stroke frame 时不越权关闭）。空掩码收缩为 `road_end` stub，朝向优先级 = **指向被删格** > 保持原朝向 > 任一空侧；画线放置的邻居重排共用同一实现，`test-schema` 覆盖孤立收缩/封口十字/完好零改动 + 结果过 `validateMap`。已知边界：palette 放 base 压掉同格道路的**替换**路径仍不重排（原行为，未改）。
- **2026-11-29** **§15.5 地图列表页落地**：`list.html` + `MapListApp`（原生 DOM 表格），`scenesApi.listSceneRows()` 只拉 `id,title,updated_at`（title 冗余列的用途兑现），按更新时间倒序，试玩/编辑直达链接；`vite build` 双入口（main/list）。仅匿名已发布图可见（RLS）。
- **2026-11-29** **AI 管道第二轮实弹（新机克隆）**：仓库重新克隆、重建 `.env` 后核验三绿，再以「外部 LLM」身份按 prompt 生成 2 张新图（`ai_town_center_01` 环路+主街小镇中心 93 实体、`ai_downtown_01` 双街网格中心区 86 实体），**均第 1 轮通过 `validateMap`** 入库；匿名 REST 拉回 + Play 渲染 + 列表页三端验收通过，云端共 4 图。地图 JSON 存仓库外（`workspace/maps/`），不入库。  
- **2026-11-29** **§15.7 Play 相机构图完成**：`frameContent` 由「均值中心 + 继承编辑器相机」改为「包围盒中心 + 对角线缩放半径（clamp 70–600）+ beta=π/2.6 斜俯视」；编辑器相机不受影响。  
- **2026-11-29** **scripts 类型检查补齐（消 §16 坑）**：新增 `tsconfig.scripts.json`（strict 全开同 src），`@types/node` 装了但**仅被 scripts tsconfig 引用**——当年「不装 @types/node」的禁令本意是保护 src 浏览器类型，此处按本意收窄而非推翻；顺带修掉 `import-map.ts` 里 `value[0]` 可能 undefined 的真 bug（其余 20+ 条报错全是缺 node 类型的下游噪音，装上即消）；`npm run typecheck` 与 `build` 现在双 tsconfig 全查。  
- **2026-11-29** **管道第三轮实弹**：`ai_lakeside_park_01`（湖畔公园 62 实体，corner 链 + 双断头观景点）与 `ai_suburb_culdesac_01`（郊区 79 实体，5 个 T 口 + 6 条 cul-de-sac）入库，云端 6 图。公园图首稿经手查接口发现 plaza 压 T 口 + T 接口指空两处错，重写 1 轮后通过——「生成 → 校验 → 修 → 重试」回路按设计发挥作用。  
- **2026-11-29** **黑屏归因修正**：IAB/嵌入式环境里 Play 黑屏的主因是**面板遮挡时 Chromium 停发 rAF**（页内 fps 探针实测 0 帧、零报错），几何生成耗时是次要因素；判黑屏先探 fps，别急着定性成 bug。  
- **2026-11-29** **prompt 补「输出前自查」段（§15.1 打磨）**：来自真实出图失败复盘的 4 条硬规则——先列道路占格清单（任何 base 不得落路格）、逐接口指空检查（广场/建筑不算道路）、base 按 (gx,gz) 分组查 cell-overlap、贴边道路用 road_end。目录表仍动态生成，自查属方法论不触「禁止手写目录」红线。  
- **2026-11-29** **管道第四轮实弹（规模测试）**：`ai_city_district_01`（三横三纵城区 15×15，253 实体 = 81 路格 9 十字 12 贴边端点 + 144 填格 + 28 overlay），自查方法生效后**第 1 轮通过**，入库；云端 7 图。此图为最大图，兼作 §15.3 chunk 烘焙的性能观察样本（未到 500 阈值，暂不动）。  
- **2026-11-29** **§15.4 已知边界补完（palette 替换重排）**：`Document.addEntity` 换掉同格道路时，在新实体落位后重排四邻（邻居看最终状态：新路参与组网、草地/广场缺口收成指向缺口的 stub）；整步操作收进一个 undo frame（含外层 stroke 保护，修掉旧实现替换路径吞两个 undo 步的小疣）。headless 新增「封口十字被 road_straight 替换」用例（2 个孤立臂收口、E/W 直线保留、结果过 validateMap）。  
- **2026-11-29** **模型编辑器模块落地（维护者拍板：四件套原语+轮廓拉伸 / 模型级+实例级参数 / 云库+内嵌双轨 / 低多边形基调）**：
  1. **契约**：新增 `core/models/`（ModelDef Zod 契约 + 纯函数 evaluate）——模型 = 参数化配方数据（primitives + `NumOrBinding` 绑定 `{param,mult,add}`），不是几何文件；SceneJSON 增可选 `models` 内嵌（地图自包含、离线/fixture 兼容），红线「不存顶点缓冲」不破。
  2. **注册**：第 16 个静态类型 `model_ref`（注册表保持冻结，不走动态注册）；`FactoryContext` 增可选 `models` map；palette「自定义模型」分类 = 云端库（点选即内嵌进地图）+ 当前图内嵌列表。
  3. **校验**：validateMap 新增 `model-missing` / `model-param-unknown` / `model-eval`（内嵌配方逐个求值兜底），cell-overlap 按**有效 layer**（model_ref 从其 ModelDef 解析）。
  4. **编辑器**：`model.html` 第三入口 + `ModelEditorApp/ModelDocument/modelUi`——原语库、部件列表、参数滑杆实时预览、数值字段 ƒ 绑定、position/rotation gizmo（0.25m/5° 吸附）、撤销重做、导出导入、云端库；`modelsApi.ts` 镜像 scenesApi（models 表 SQL 见 §9.1）。
  5. **实例级参数**：同一模型不同实例可覆盖参数（演示图两座塔 floors=2/4 高度不同）；Inspector 对 model_ref 按 ModelDef.paramDefs 出表单。
  6. **E2E 实弹**：`ai_model_demo_01`（10 实体）内嵌配方入库 → 云端拉回 → Play 双塔渲染（fps≈37）。实弹揪出两个真 bug 并修复：evaluate 漏解析 **pos 绑定**（屋顶悬空——roof pos.y 绑 floors 是核心用法，schema 补 pos 可绑定 + evaluate 补 resolveNum3）；模型编辑器 Inspector 对缺 rot 字段的部件路径读写崩溃（路径守卫 + 默认部件补 rot）。
  7. **AI 管道**：prompt 增补「暂勿凭空生成 model_ref」（配方不可凭空编造）；AI 产配方留待后续条目。  
  8. **自查修复轮（用户要求复查后）**：揪出并修复 3 个真 bug——① Inspector 编辑直改 live 对象导致撤销失效（统一 editPart 克隆模式）；② addPart 在 onChange 后才设 selection（加部件后选中/gizmo 不生效）；③ extrude 的 gizmo 旋转提交未扣除 -90° 基准（每次拖拽累积漂移）。「克隆→改→提交」进 §16。  
  9. **起步模型库（6 配方入云库）+ 展示图实弹**：`tree_styled`/`streetlight_modern`/`kiosk`/`fountain`/`cottage`/`pavilion`；`ai_model_showcase_01`（119 实体，第 1 轮过 validateMap）云端拉回 Play 渲染 fps≈34——**extrude 屋顶棱柱 + rot 用法实测可用**（小屋双坡顶四向旋转、门朝中心）。  
  10. **AI 产配方解锁（2026-11-30）**：prompt 删「禁用 model_ref」，改发完整配方规则（五原语模板/中心锚点/绑定/visibleIf/±8m 纪律/自查 6 条）；校验回路补 model-* 三个 issue code 说明。实弹：`ai_street_life_01`（21 实体）——AI 按规则新造 `bus_stop`/`billboard`/`planter`/`cafe_parasol` 4 配方（花坛用实例级 `hasFlowers` 摆出开花/不开花两变体）+ 库树/路灯，第 1 轮过 validateMap 入库。管道自此能产「图 + 配方」完整包。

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

## 14. 当前状态（截至 2026-11-29，交接快照）

- **P0–P5 + §15.1–15.5 + §15.6（模型编辑器 MVP）全部完成。** 五条闭环验收实测通过；AI 出图管道已实弹打通过全链路。云端（Supabase `llywuqhguvcscfpnldhm`）已接通：保存 → 落库 → 仅凭 mapId 双端拉回；断网/未配置回退内置 fixture。  
- **云端现有十张图**：`demo_block`（演示街区，30 实体）、`ai_block_01`（AI 环路街区，41 实体）、`ai_town_center_01`（环路+主街小镇中心，93 实体）、`ai_downtown_01`（双街网格中心区，86 实体）、`ai_lakeside_park_01`（湖畔公园蜿蜒步道，62 实体）、`ai_suburb_culdesac_01`（郊区死胡同住宅区，79 实体）、`ai_city_district_01`（三横三纵大城区 **253 实体，现有最大图**）、`ai_model_demo_01`（模型编辑器演示：内嵌参数化塔楼配方，双实例 floors=2/4）、`ai_model_showcase_01`（**模型展示公园：6 种自定义模型 119 实体**，双坡顶小屋×4/喷泉/凉亭/岗亭/树×12/路灯×6）、`ai_street_life_01`（**AI 产配方首图**：新造公交站/广告牌/花坛×2（开花与否两变体）/遮阳伞 4 配方，21 实体）——后八张为 2026-11-29/30 管道/模型实弹产物。地图总入口：`/list.html`。  
- 编辑器全功能：摆放（同格 base 自动替换）、点选、Gizmo 平移吸附（无 Y 轴）、R 旋转、Del 删除（**删路自动重排四邻，一步撤销**；palette 压路同样重排）、Inspector 改 params、导入/导出 JSON、云端保存/加载、撤销/重做（Ctrl+Z/Y）、✨智能道路画线（自动选型+四邻重排）、自定义模型摆放（palette「自定义模型」→ Inspector 出模型参数表单）。  
- **模型编辑器**：`/model.html`（`?modelId=` 载入库中模型）。原语五件套、参数绑定、实时预览、撤销、导出导入、云端库（models 表已建，**库内 7 个模型**：demo_tower + 树/路灯/岗亭/喷泉/小屋/凉亭）。  
- Play：`?mode=play&mapId=xxx`，云端优先、断网兜底。列表页：`/list.html`（试玩/编辑直达）。  
- 格式契约：`validateMap()`（schema + cell-overlap + 道路连通性）= AI 出图把关入口；游戏侧加载参考 `loadSceneFromData`。  
- 质量门：`npm run typecheck`（src + scripts 双 tsconfig）/ `npm run test:schema` / `npm run build` 三绿；改动提交前必须三绿。  
- 代码全部在 `main` 并已推送 `origin/main`（主题 commit 分组，每个可独立编译）；`.env` 不入库。  
- 本仓库**暂不上线、无 CI**；RLS 匿名可读+可写、**无 delete**（清行走 Dashboard；见 §9.1）。  
- 本地运行：`npm install` → `npm run dev`（默认 5173）→ 浏览器打开。Play 直达：`?mode=play&mapId=demo_block`；模型编辑器：`/model.html`。  
- **AI 出图管道用法**：`npm run import:map -- --print-prompt` 拿 prompt → 外部 LLM 生成 JSON → `npm run import:map -- 文件.json` 校验入库拿 mapId（`--offline` 仅校验；失败末行有机器可读 JSON 喂回 LLM 重试）。  
- **唯一待人工确认**（10 秒）：删路重排的逻辑/接线已被 headless 测试与代码评审覆盖，但真机鼠标链路未自动化——编辑器里画 3 格路、删中间一格，两条 stub 应指向缺口。

---

## 15. 待办清单（新会话从这里接活）

按优先级排序；**动工前先读 §0/§1 定位，做完同步更新本文（§12 决策 + 本清单）。**  
**当前状态：§15.1–15.5 已全部完成，主线无欠账。** 剩下的都是「条件触发才做」；下一步最值钱的事 = **用管道多出图、真实使用中打磨 prompt**（§15.1 回路），或有新需求开新条目。

### 15.1 AI 出图管道（✅ 2026-11-29 完成，用户主目标）

- 三件套已落地（细节见 §12 决策）：
  1. **零件目录 prompt**：`scripts/aiPrompt.ts` 从 registry 动态生成；`npm run import:map -- --print-prompt` 输出。
  2. **CLI**：`npm run import:map -- <map.json>`（`--offline` 仅校验）；非法 JSON 报可读 issue + 机器可读 JSON。
  3. **回路约定**：外部 LLM 生成 → CLI 带 issue 重试（≤5 轮）→ 通过入库 → 编辑器/Play 微调。
- **验收已实测**：坏图（断头直线 + 同格叠放）退出码 1、5 条 issue 可读；好图一条命令入库 `ai_smoke_test`，匿名 REST 凭 mapId 拉回成功。
- **注意**：CLI 需要 `.env`（脚本自带迷你解析器，不用额外依赖）；LLM 调用本身**不在本仓库**。

### 15.2 validateMap 补占格冲突校验（✅ 2026-11-29 随 15.1 完成）

- 已加：同格 base 零件 >1 即 issue（`code: "cell-overlap"`），测试补正反例（叠 base 拒 / overlay 压 base 过）。
- fixture 中草地垫建筑的 4 处叠放已清理；Loader/Play 不加此闸（生产方严格、消费方宽容）。

### 15.3 大地图 chunk 烘焙装配（实体 >500 卡了再做）

- 编辑态保持独立 mesh；Play 态/大图按 8×8 chunk merge 工厂产物（结论见 §12 决策）。  
- 触发：实体数阈值或 Play 模式。别提前做。

### 15.4 删除道路后的邻居重排（✅ 2026-11-29 完成）

- 已落地：retile 逻辑下沉 `core/scene/retile.ts` 纯函数；删除（Del/按钮）经 `removeEntityRetilingRoads` 自动重排四邻、一步撤销；空掩码收缩为指向缺口的 road_end stub。测试覆盖三场景 + validateMap 终检。
- ✅ 已知边界已补完（2026-11-29）：palette 用 base **替换**同格道路的路径现在也重排四邻（`addEntity` 内收进同一 undo 步），headless 有「封口十字被 road_straight 替换」用例。
- 待人工顺手确认（headless 已验、真机鼠标链路未自动化，见 §16 末行）：画 3 格路删中间格，两条 stub 应指向缺口。

### 15.5 地图列表页（✅ 2026-11-29 完成）

- `/list.html`：id/title/updated_at 倒序表格，试玩/编辑直达；`vite build` 已加 list 入口。

### 15.6 模型编辑器（✅ 2026-11-29 MVP 落地）

- 已完成：参数化配方契约（`core/models/`）+ `model_ref` 类型 + 复合工厂 + validateMap 模型检查 + `/model.html` 编辑器 + 地图编辑器 palette/Inspector 接入 + `modelsApi`（models 表 SQL 见 §9.1，**表未建时仅模型库列表报错，内嵌/离线路径不受影响**）。
- 实例级参数可用：palette 摆放 → Inspector 按模型声明出表单 → 同图多变体（见 `ai_model_demo_01` 双塔）。
- **后续条目（需求出现再做）**：多格 footprint 模型（并入多格建筑立项）；✅ AI 产配方已解锁（2026-11-30，prompt 内置配方规则与自查，实弹 `ai_street_life_01`）；`glb_prop` 英雄道具入口（小体积、非主路径）；scale gizmo / 布尔运算 / 贴图材质。

### 15.7 新零件（需求出现才做）

- `bldg_shop` 等：只改 catalog + factory + schema 枚举 + 测试，管道不变。  
- 多格建筑（2×2/L 形）：**影响 schema**（footprint 字段）与占格检测，需求出现再立项。

### 15.8 杂项

- ✅ 2026-11-29 Play 相机构图已改：目标点=实体包围盒中心（原为均值中心，会被密集区拉偏）、半径随包围盒对角线缩放（clamp 70–600，上限同步放宽）、beta 压平至 π/2.6 斜俯视；编辑器相机不变。
- 构建产物 1.4MB（gzip 345KB）：上线前可代码分割（Play 不打编辑器代码），暂无压力。  

---

## 16. 踩坑速查（新会话先看，别再交一遍学费）

| 症状 | 原因 | 解法 |
| --- | --- | --- |
| 画面全黑、`scene.pick` 全 miss、材质永远 not ready | 缺 Babylon 副作用导入（曾缺 `Culling/ray`） | `engine/sideEffects.ts` 按需补导入；删导入前先全局搜用途 |
| dev 环境双 Babylon 实例/材质全挂 | 中途新增依赖触发 Vite 二次优化，浏览器缓存两代 chunk | `vite.config.ts` 已 `optimizeDeps.include` 全量预打包；复发时换端口（新 origin 绕开 immutable 缓存）+ 删 `node_modules/.vite` |
| 删除零件后全场变黑/失效 | mesh dispose 连带销毁共享材质（Babylon 不查共享） | Document 里统一 `dispose(false, false)`，材质归缓存管 |
| 编辑器测试脚本点击无效/行为诡异 | 合成 PointerEvent 的 move 带 `button:0`，Babylon 按 button 翻转按键状态，把拖拽切成按下/抬起 | 注入 move 必须 `button:-1`（真实鼠标如此） |
| 浏览器自动化（ZCode 内置浏览器）验证编辑器交互全部失效：locator 点击挂起、真实坐标点击/合成 PointerEvent 都打不进 Babylon 画布（2026-11-29 实测，DOM 读态/导航/截图不受影响） | IAB 的输入递送层到不了页面事件管线，非本仓库 bug；页内 `el.click()` 对 **DOM 按钮**有效（画线工具激活可用此法），但画布拾取/画线无法合成 | 编辑器交互验证走两条路：① `npm run test:schema` 的 headless 断言（retile 等纯逻辑）；② 维护者真机鼠标。别再尝试自动化点击画布 |
| 改了 `.env` 不生效 | Vite 只在启动读 env | 重启 dev server |
| Play 打开先黑屏、HUD 已显示实体数（自动化截图时更明显） | 两个原因叠加：① 首次几何生成需数秒；② **主因**：IAB 面板实际被遮挡/失焦时 Chromium 停发 rAF（页内探针实测 fps=0、无任何报错），画布永远不呈现首帧 | 页内注入 rAF 计数探针判别（fps=0 ⇒ 环境节流非 bug）；把面板带回屏幕即恢复；截图判黑屏前先探 fps |
| 改了 `scripts/*.ts` 的类型错误 tsc 没报 | ~~tsconfig 只 include src~~ **已修（2026-11-29）**：新增 `tsconfig.scripts.json`（`@types/node` 仅此处引用，src 浏览器类型不受污染），`npm run typecheck` 双 tsconfig 全查 | 改完测试脚本仍要真跑 `npm run test:schema`（类型对 ≠ 行为对） |
| 编辑器操作没报错但场景没变化 | 多数方法对"无变化"做静默早退（同格/同值/同型） | 属设计行为；调试时在 Document 方法里临时加 trace |
| Git 历史拆 commit 后中间态编译不过 | 文件跨主题共用（registry 被道路/编辑器同轮依赖） | 拆提交前想清依赖方向：底层（catalog）先进，消费方（editor/app）后进；提交后逐 commit `tsc` 验证 |
| 编辑器编辑回调直接改 live 对象再 replace/replacePart | 撤销快照拍在**改动之后**，该编辑永远撤销不掉（表面无异常） | 一律「克隆→改→提交」（`editPart` 模式）；事件回调里禁止摸 live 对象 |
| src 里用 `process` 报 TS2580 / tsx 下 `import.meta.env` 不存在 | src 是纯浏览器 tsconfig（无 @types/node）；tsx 没有 Vite 的 env 注入 | 跨端读 env 一律走 `scenesApi.getEnv()`（先 import.meta.env 再 process.env）；`process` 用模块内 declare，别装 @types/node |

---

## 17. 协作偏好（维护者的工作习惯）

- 交流用**中文大白话**；给维护者汇报要**清单化、分优先级**，重要决策列成「现状 / 风险 / 需要你拍板什么」让他直接回答。  
- 维护者决策风格：给推荐项 + 让他拍板；拍板后放心执行、不必反复确认。  
- 有凭据类信息（密码/token）时：用完提醒去 revoke/reset；**任何密钥不进仓库、不进本文**。  
- 完成一轮工作后：三绿（typecheck/test/build）→ 按 `feat|fix|docs|chore:` 规范分组提交 → 同步更新本文。
