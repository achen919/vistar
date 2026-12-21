import {
  errorState,
  escapeHtml,
  formatDate,
  formatNumber,
  icon,
  loadingState,
  renderTrendChart,
  unwrap,
} from "../ui.js?v=20261221-admin-1";

export async function renderDashboard({ api, container, signal }) {
  container.innerHTML = `
    <section class="page-section dashboard">
      <div class="articles-heading">
        <h1>仪表盘</h1>
        <a href="/admin/articles/new/" class="button button-primary" data-route>${icon("edit", 17)}写文章</a>
      </div>
      <section class="panel">
        <div class="panel-header">
          <h2>近 7 天访问趋势</h2>
          <a class="button button-ghost button-sm" href="/admin/analytics/" data-route>完整统计 ${icon("chevronRight", 15)}</a>
        </div>
        <div class="panel-body" data-traffic></div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <h2>最近更新</h2>
          <a class="button button-ghost button-sm" href="/admin/articles/" data-route>全部文章 ${icon("chevronRight", 15)}</a>
        </div>
        <div data-recent></div>
      </section>
    </section>
  `;

  async function load(selector, request, render) {
    const target = container.querySelector(selector);
    target.innerHTML = loadingState();
    try {
      const data = await request();
      if (!signal.aborted) target.innerHTML = render(data);
    } catch (error) {
      if (signal.aborted || error.name === "AbortError") return;
      target.innerHTML = errorState(error.message);
      target.querySelector("[data-retry]").addEventListener("click", () => load(selector, request, render), { once: true });
    }
  }

  await Promise.all([
    load("[data-traffic]", () => api.stats(7, signal), renderTraffic),
    load("[data-recent]", () => api.posts(signal), renderPosts),
  ]);
}

function renderTraffic({ totals, daily, source }) {
  if (source && source.status !== "ok") {
    throw new Error(source.message || "访问数据暂时不可用。");
  }
  const metrics = [
    ["今日浏览量 PV", totals.todayPv],
    ["今日访客 UV", totals.todayUv],
    ["近 7 天浏览量 PV", totals.periodPv],
    ["近 7 天访客 UV", totals.periodUv],
  ];
  return `
    <dl class="traffic-totals">
      ${metrics.map(([label, value]) => `
        <div><dt>${label}</dt><dd>${formatNumber(value)}</dd></div>
      `).join("")}
    </dl>
    ${renderTrendChart(daily)}
    ${source?.truncated ? '<p class="data-notice">访问日志较大，统计仅包含最近读取的记录。</p>' : ""}
  `;
}

function renderPosts(payload) {
  const posts = unwrap(payload, "posts", []);
  const drafts = posts.filter((post) => post.draft).length;
  const updated = (post) => post.updatedAt || post.date || "";
  const recent = [...posts].sort((a, b) => updated(b).localeCompare(updated(a))).slice(0, 5);
  return `
    <div class="dashboard-counts">
      <a href="/admin/articles/?status=draft" data-route>草稿 ${formatNumber(drafts)}</a>
      <a href="/admin/articles/?status=published" data-route>已发布 ${formatNumber(posts.length - drafts)}</a>
    </div>
    ${recent.map((post) => `
      <a class="recent-post" href="/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}" data-route>
        <strong>${post.draft ? '<span class="draft-mark">草稿</span>' : ""}${escapeHtml(post.title || "未命名文章")}</strong>
        <span>${escapeHtml(formatDate(updated(post)))}</span>
      </a>
    `).join("") || '<p class="panel-body text-muted">还没有文章。</p>'}
  `;
}
