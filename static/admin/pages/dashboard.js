import {
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatNumber,
  icon,
  loadingState,
  renderTags,
  renderTrendChart,
  statusBadge,
  unwrap,
} from "../ui.js?v=20260907-admin-1";

export async function renderDashboard(context) {
  const { api, container, signal, toast, refreshPublishStatus } = context;
  const todayLabel = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());

  container.innerHTML = `
    <section class="page-section dashboard-page">
      <section class="dashboard-hero">
        <div>
          <p class="dashboard-kicker">${escapeHtml(todayLabel)}</p>
          <h2>把今天的想法，写成下一篇文章。</h2>
          <p id="dashboardSummary">正在整理内容概览…</p>
        </div>
        <div class="dashboard-hero-actions">
          <button type="button" class="button button-dark-ghost" data-command-open>${icon("search", 17)}搜索内容</button>
          <a class="button button-light" href="/admin/articles/new/" data-route>${icon("plus", 17)}新建文章</a>
        </div>
      </section>

      <section id="publishQueue" class="publish-card panel" aria-live="polite">
        <div class="publish-card-icon">${icon("gitBranch", 18)}</div>
        <div><strong>正在检查发布状态…</strong><p>确认本地内容是否已经同步到远端仓库。</p></div>
      </section>

      <div id="dashboardMetrics" class="metric-grid">
        ${Array.from({ length: 4 }, () => '<div class="metric-card"><div class="loading-state"><span class="spinner"></span></div></div>').join("")}
      </div>
      <div class="dashboard-grid">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2>访问趋势</h2>
              <p>近期网站浏览量与独立访客</p>
            </div>
            <a href="/admin/analytics/" class="button button-ghost button-sm" data-route>查看完整数据</a>
          </div>
          <div id="dashboardTrend" class="panel-body">${loadingState()}</div>
        </section>
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2>继续写作</h2>
              <p>最近尚未发布的草稿</p>
            </div>
            <a href="/admin/articles/?status=draft" class="button button-ghost button-sm" data-route>管理草稿</a>
          </div>
          <div id="draftPosts">${loadingState("正在读取草稿…")}</div>
        </section>
      </div>
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>最近更新</h2>
            <p>最近创建或编辑的文章</p>
          </div>
          <a href="/admin/articles/" class="button button-secondary button-sm" data-route>全部文章</a>
        </div>
        <div id="recentPosts">${loadingState("正在加载近期文章…")}</div>
      </section>
    </section>
  `;

  const publishTarget = container.querySelector("#publishQueue");

  async function loadPublishStatus({ retry = false } = {}) {
    const button = publishTarget.querySelector("[data-retry-publish], [data-refresh-publish]");
    if (button) button.disabled = true;
    publishTarget.classList.add("is-loading");
    try {
      const status = retry
        ? await api.retryPublish(signal)
        : await api.publishStatus(signal);
      if (signal.aborted) return;
      renderPublishStatus(publishTarget, status);
      refreshPublishStatus?.(status);
      if (retry) toast("待推送内容已同步到远端仓库。");
    } catch (error) {
      if (error.name === "AbortError") return;
      const failedStatus = { error: error.message || "无法检查发布状态。" };
      renderPublishStatus(publishTarget, failedStatus);
      refreshPublishStatus?.(failedStatus);
      if (retry) toast(error.message || "发布重试失败。", "error");
    } finally {
      publishTarget.classList.remove("is-loading");
    }
  }

  async function load() {
    try {
      const [payload, postsPayload] = await Promise.all([
        api.overview(signal),
        api.posts(signal),
      ]);
      if (signal.aborted) return;
      const posts = unwrap(postsPayload, "posts", []);
      const safePosts = Array.isArray(posts) ? posts : [];
      renderSummary(container.querySelector("#dashboardSummary"), safePosts, payload.totals || {});
      renderMetrics(container.querySelector("#dashboardMetrics"), payload.totals || {}, safePosts);
      container.querySelector("#dashboardTrend").innerHTML = renderTrendChart(payload.trend || []);
      renderDraftPosts(container.querySelector("#draftPosts"), safePosts);
      renderRecentPosts(container.querySelector("#recentPosts"), payload.recentPosts || []);
    } catch (error) {
      if (error.name === "AbortError") return;
      container.querySelector("#dashboardMetrics").innerHTML = `
        <div class="panel span-full">${errorState(error.message)}</div>
      `;
      container.querySelector("#dashboardTrend").innerHTML = errorState(error.message);
      container.querySelector("#draftPosts").innerHTML = errorState(error.message);
      container.querySelector("#recentPosts").innerHTML = errorState(error.message);
      container.querySelectorAll("[data-retry]").forEach((button) => {
        button.addEventListener("click", () => {
          container.querySelector("#dashboardTrend").innerHTML = loadingState();
          container.querySelector("#recentPosts").innerHTML = loadingState();
          load();
        }, { once: true });
      });
    }
  }

  publishTarget.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry-publish]")) loadPublishStatus({ retry: true });
    if (event.target.closest("[data-refresh-publish]")) loadPublishStatus();
  });

  await Promise.all([load(), loadPublishStatus()]);
}

function renderSummary(target, posts, totals) {
  const drafts = posts.filter((post) => post.draft).length;
  const published = posts.length - drafts;
  target.textContent = `当前共 ${published} 篇已发布、${drafts} 篇草稿，分布在 ${formatNumber(totals.categories)} 个分类中。`;
}

function renderMetrics(target, totals, posts) {
  const drafts = posts.filter((post) => post.draft).length;
  const published = posts.length - drafts;
  const metrics = [
    {
      label: "已发布文章",
      value: published,
      note: "读者当前可见内容",
      icon: "articles",
      style: "",
    },
    {
      label: "待完成草稿",
      value: drafts,
      note: drafts ? "继续完善并发布" : "目前没有积压草稿",
      icon: "edit",
      style: "warning",
    },
    {
      label: "今日浏览量",
      value: totals.todayPv,
      note: `日志累计 ${formatNumber(totals.pv)} PV`,
      icon: "analytics",
      style: "success",
    },
    {
      label: "今日访客",
      value: totals.todayUv,
      note: `日志累计 ${formatNumber(totals.uv)} UV`,
      icon: "dashboard",
      style: "",
    },
  ];
  target.innerHTML = metrics.map((metric) => `
    <article class="metric-card">
      <div class="metric-card-head">
        <span>${escapeHtml(metric.label)}</span>
        <span class="metric-icon ${metric.style}">${icon(metric.icon, 17)}</span>
      </div>
      <p class="metric-value">${formatNumber(metric.value)}</p>
      <p class="metric-note">${escapeHtml(metric.note)}</p>
    </article>
  `).join("");
}

function renderPublishStatus(target, status = {}) {
  if (status.error) {
    target.className = "publish-card panel is-unknown";
    target.innerHTML = `
      <div class="publish-card-icon">${icon("warning", 18)}</div>
      <div><strong>暂时无法确认发布状态</strong><p>${escapeHtml(status.error)}</p></div>
      <button type="button" class="button button-secondary button-sm" data-refresh-publish>${icon("refresh", 15)}重新检查</button>
    `;
    return;
  }
  if (status.pending) {
    const latest = Array.isArray(status.commits) ? status.commits[0] : null;
    target.className = "publish-card panel is-pending";
    target.innerHTML = `
      <div class="publish-card-icon">${icon("uploadCloud", 18)}</div>
      <div>
        <strong>${formatNumber(status.count)} 个提交等待推送</strong>
        <p>${latest ? `${escapeHtml(latest.commit)} · ${escapeHtml(latest.subject || "本地内容更新")}` : "内容已经安全提交到服务器，尚未同步到远端仓库。"}</p>
      </div>
      <button type="button" class="button button-primary button-sm" data-retry-publish>${icon("refresh", 15)}重试发布</button>
    `;
    return;
  }
  target.className = "publish-card panel is-synced";
  target.innerHTML = `
    <div class="publish-card-icon">${icon("check", 18)}</div>
    <div><strong>Git 内容仓库已同步</strong><p>${escapeHtml(status.branch || "main")} 分支没有待推送内容；线上部署状态需在发布平台确认。</p></div>
    <button type="button" class="icon-button" data-refresh-publish aria-label="刷新发布状态" title="刷新发布状态">${icon("refresh", 16)}</button>
  `;
}

function renderDraftPosts(target, posts) {
  const drafts = Array.isArray(posts)
    ? posts
      .filter((post) => post.draft)
      .sort((left, right) => String(right.updatedAt || right.date || "").localeCompare(String(left.updatedAt || left.date || "")))
      .slice(0, 4)
    : [];
  if (!drafts.length) {
    target.innerHTML = emptyState(
      "没有待完成草稿",
      "现在可以开始一篇新文章。",
      '<a href="/admin/articles/new/" class="button button-primary button-sm" data-route>新建文章</a>',
    );
    return;
  }
  target.innerHTML = `
    <div class="content-list content-list-compact">
      ${drafts.map((post) => `
        <a class="content-list-item" href="/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}" data-route>
          <span class="content-list-icon">${icon("edit", 17)}</span>
          <span class="content-list-copy">
            <strong>${escapeHtml(post.title || "未命名文章")}</strong>
            <small>${formatNumber(post.wordCount)} 字 · ${escapeHtml(formatDate(post.updatedAt || post.date, Boolean(post.updatedAt)))}</small>
          </span>
          ${icon("chevronRight", 16)}
        </a>
      `).join("")}
    </div>
  `;
}

function renderRecentPosts(target, posts) {
  if (!Array.isArray(posts) || !posts.length) {
    target.innerHTML = emptyState(
      "还没有文章",
      "创建第一篇文章后，它会显示在这里。",
      '<a href="/admin/articles/new/" class="button button-primary button-sm" data-route>新建文章</a>',
    );
    return;
  }

  target.innerHTML = `
    <div class="content-list">
      ${posts.slice(0, 6).map((post) => `
        <a class="content-list-item" href="/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}" data-route>
          <span class="content-list-icon">${icon("articles", 18)}</span>
          <span class="content-list-copy">
            <strong>${escapeHtml(post.title || "未命名文章")}</strong>
            <small>${escapeHtml(post.slug || "")} · ${escapeHtml(formatDate(post.updatedAt || post.date, Boolean(post.updatedAt)))}</small>
          </span>
          <span class="content-list-meta">${statusBadge(Boolean(post.draft))}${renderTags(post.categories)}</span>
          ${icon("chevronRight", 17)}
        </a>
      `).join("")}
    </div>
  `;
}
