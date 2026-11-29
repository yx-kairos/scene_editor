/**
 * LLM catalog prompt for the AI map pipeline (CLAUDE.md §15.1).
 * Generated from the live catalog registry — adding a part updates the
 * prompt automatically; no hand-maintained prompt document to rot.
 * Print via: npm run import:map -- --print-prompt
 */
import { listCatalog, rotateConnections } from "../src/core/catalog/registry";
import type { Connections, ParamDef } from "../src/core/catalog/types";
import type { RotY } from "../src/core/scene/types";

const DIRS = ["n", "e", "s", "w"] as const;
type Dir = (typeof DIRS)[number];

/** Format local connections compactly, e.g. {n,s} → "N+S". */
function formatConnections(c: Connections | undefined): string {
  if (!c) return "—";
  const parts = DIRS.filter((d) => c[d]).map((d) => d.toUpperCase());
  return parts.length > 0 ? parts.join("+") : "—";
}

function formatParams(
  paramDefs: readonly ParamDef[] | undefined,
): string {
  if (!paramDefs || paramDefs.length === 0) return "—";
  return paramDefs
    .map((p) => {
      if (p.type === "enum") {
        const opts = p.options.map((o) => `"${o}"`).join("|");
        return `${p.key}: ${opts}(默认 "${p.default}")`;
      }
      if (p.type === "boolean") {
        return `${p.key}: true|false(默认 ${p.default})`;
      }
      const len = p.maxLength ? `,≤${p.maxLength} 字` : "";
      return `${p.key}: 字符串${len}(默认 "${p.default}")`;
    })
    .join("; ");
}

/** Where does each local direction end up after rotY? Derived, not hand-written. */
function rotationTable(): string {
  const lines: string[] = [];
  for (const rotY of [0, 90, 180, 270] as const) {
    const mapped = DIRS.map((d) => {
      const single: Connections = { n: false, e: false, s: false, w: false };
      single[d] = true;
      const world = rotateConnections(single, rotY as RotY);
      const to = DIRS.find((d2) => world[d2]) as Dir;
      return `${d.toUpperCase()}→${to.toUpperCase()}`;
    });
    lines.push(`- rotY=${rotY}:${mapped.join(",")}`);
  }
  return lines.join("\n");
}

function catalogTable(): string {
  const rows = listCatalog().map((e) => {
    const params = formatParams(e.paramDefs);
    return `| \`${e.type}\` | ${e.layer} | ${e.category} | ${e.label} | ${formatConnections(e.connections)} | ${params} |`;
  });
  return [
    "| type | 层 | 分类 | 说明 | 本地接口(N/E/S/W) | params 白名单 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

export function buildCatalogPrompt(): string {
  return `你是城市格子地图生成器。请为「scene_editor」项目生成一份合法地图(SceneJSON v1)。

# 输出要求(违反即报废)
- 只输出**一个纯 JSON 对象**:不要 markdown 代码栅栏、不要注释、不要任何解释文字。
- 生成后自行逐条检查下方所有规则再输出。

# SceneJSON 结构
\`\`\`
{
  "schema": 1,
  "id": "地图 id,仅英文/数字/下划线,≤64 字符,全库唯一",
  "title": "标题,≤120 字符",
  "grid": 16,
  "entities": [ { 实体对象... }, ... ],
  "spawns": { "player": { "gx": 0, "gz": 0, "rotY": 0 } }
}
\`\`\`
- spawns 可省略,但建议给出;player 的 gx/gz 应指向图内实际有内容的格子(路面或地面),校验器不查它,但游戏会把玩家生成在那里。

# 实体(entity)字段
- \`id\`:图内唯一字符串; \`type\`:只能取下方目录表里的 type;
- \`gx\`/\`gz\`:格子坐标**整数**(可负);世界坐标 = (gx*16, 0, gz*16),格中心对齐;
- \`rotY\`:只允许 0 / 90 / 180 / 270;
- \`params\`:可选;只能用目录表里列出的键,**多写任何键会导致整份 JSON 被拒**。

# 图层规则
- **base** 类(道路/地面/建筑):**每格最多一个**;同格出现两个 base 会被拒(issue: cell-overlap)。
- **overlay** 类(道具/逻辑):可与 base 同格共存。

# 道路连通性(最容易出错,重点检查)
- 道路零件有 N/E/S/W 四向接口;方向定义:N = -Z(北),E = +X,S = +Z,W = -X。
- rotY 会旋转本地接口,旋转映射如下(由代码推导,权威):
${rotationTable()}
- **互接规则**:一条道路声明的每个接口,其相邻格必须存在道路零件,且对方的接口正好对着自己。例:A 在 (2,3) 有东向接口,则 (3,3) 必须有道路且西向接口为真。
- **断头规则**:仅 \`road_end\` 允许接口指向空格(故意断头);straight/corner/T/cross 的任何接口指向空格即拒(issue: road-void-interface);相邻两个道路接口没对上即拒(issue: road-mismatch)。
- 目录表给出的是**本地接口**(rotY 之前的);实际朝向 = 本地接口按 rotY 旋转。
- 推荐工作流:先设计连通路网(直线/转角/T/十字首尾相接),再向非路格填地面/建筑,最后撒 overlay 道具。

# 输出前自查(逐条过,一条不过就改完再输出;来自真实出图失败复盘)
1. **道路占格清单**:先把所有道路格坐标列成清单,再填地面/建筑/广场——**任何 base(含广场/草地)不得落在道路格上**,尤其路口格(实测最容易犯:广场压 T 口/十字口)。
2. **接口指空检查**:每个路口/转角/T 的每个世界朝向接口,其邻格必须是道路;**广场/建筑/草地格不是道路**(实测最容易犯:T 的第三臂指向广场)。
3. **cell-overlap 扫描**:把全部 base 实体按 (gx,gz) 分组,任何组里出现 >1 个 base 即错。
4. **地图边缘**:贴边道路的外向一侧没有邻格,该侧不得声明接口——贴边直线要用 \`road_end\`(单臂朝图内)而非 \`road_straight\`。

# 零件目录(唯一合法的 type 与 params,共 ${listCatalog().length} 种)
${catalogTable()}

# 关于 \`model_ref\`(自定义模型)
- 暂**不要**生成 model_ref 实体:它引用的参数化配方(models)无法凭空编造,除非用户在输入里显式给出可内嵌的 models 数组。

# 最小合法示例(可扩展,不可缩水掉必填字段)
\`\`\`
{
  "schema": 1,
  "id": "ai_map_001",
  "title": "AI 示例图",
  "grid": 16,
  "entities": [
    { "id": "e1", "type": "road_end", "gx": 0, "gz": 0, "rotY": 180 },
    { "id": "e2", "type": "road_end", "gx": 0, "gz": 1, "rotY": 0 },
    { "id": "b1", "type": "bldg_1f", "gx": 1, "gz": 1, "rotY": 0, "params": { "facade": "brick" } },
    { "id": "s1", "type": "prop_streetlight", "gx": 0, "gz": 1, "rotY": 0 }
  ],
  "spawns": { "player": { "gx": 1, "gz": 0, "rotY": 0 } }
}
\`\`\`
(示例里 e1 旋转后接口朝 S、e2 朝 N,在 (0,0)-(0,1) 之间互接;路灯是 overlay,可与路同格。)

# 校验回路(怎么交付)
1. 把 JSON 存为文件,运行:\`npm run import:map -- 你的文件.json\`
2. 失败会打印 issue 列表(带 code):schema=结构/字段非法;cell-overlap=同格多个 base;road-void-interface=道路接口指向空格;road-mismatch=相邻接口没对上。
3. 按 issue 修正后重试(最多 5 轮);通过会自动入库并打印 mapId。
`;
}
