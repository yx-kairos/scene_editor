import { isScenesApiConfigured, listSceneRows } from "../core/net/scenesApi";

/**
 * Map list page (§15.5): tiny self-use index over the cloud scenes table —
 * id/title/updated_at via the redundant title column, links straight into
 * play/edit mode. No framework, matching the thin-DOM editor shell.
 */

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} not found`);
  return node as T;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function render(rows: Array<{ id: string; title: string; updated_at: string }>): void {
  const list = el<HTMLDivElement>("list");
  if (rows.length === 0) {
    list.innerHTML =
      '<div class="empty">云端还没有地图 — 先在编辑器里画一张存上去，或用 npm run import:map 入库。</div>';
    return;
  }
  const rowsHtml = rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.title)}</td>
        <td><span class="id">${escapeHtml(r.id)}</span></td>
        <td><time>${fmtTime(r.updated_at)}</time></td>
        <td>
          <a href="/?mode=play&mapId=${encodeURIComponent(r.id)}">试玩</a>
          <a href="/?mapId=${encodeURIComponent(r.id)}">编辑</a>
        </td>
      </tr>`,
    )
    .join("");
  list.innerHTML = `<table>
    <thead><tr><th>标题</th><th>mapId</th><th>更新时间</th><th>打开</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function refresh(): Promise<void> {
  const status = el<HTMLDivElement>("status");
  if (!isScenesApiConfigured()) {
    status.textContent = "云端未配置（.env 缺 VITE_SUPABASE_*）—— 仅能离线用 fixtures。";
    el<HTMLDivElement>("list").innerHTML = "";
    return;
  }
  status.textContent = "加载中…";
  try {
    const rows = await listSceneRows();
    status.textContent = `共 ${rows.length} 张图`;
    render(rows);
  } catch (err) {
    status.textContent = `读取失败: ${err instanceof Error ? err.message : String(err)}`;
  }
}

el<HTMLButtonElement>("btn-refresh").addEventListener("click", () => {
  void refresh();
});
void refresh();
