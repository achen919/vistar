import {
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatNumber,
  icon,
  loadingState,
  renderTags,
  statusBadge,
  today,
  unwrap,
} from "../ui.js?v=20260907-admin-1";

const ARTICLE_TEMPLATE_KEY = "vistar:article-template";

export async function renderArticles(context) {
  const { api, container, signal, confirm, toast, navigate } = context;
  const initialParams = new URLSearchParams(window.location.search);
  const validStatuses = new Set(["all", "published", "draft"]);
  const validSorts = new Set(["updated-desc", "date-desc", "words-desc", "title-asc"]);
  const initialCategory = initialParams.get("category") || "all";
  let posts = [];
  let filteredPosts = [];
  let activeStatus = validStatuses.has(initialParams.get("status")) ? initialParams.get("status") : "all";
  let applyInitialCategory = true;

  container.innerHTML = `
    <section class="page-section">
      <div class="page-toolbar">
        <div class="section-header">
          <div>
            <h2>全部文章</h2>
            <p id="articleCount">正在读取文章列表…</p>
          </div>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="button button-secondary" data-refresh title="重新读取文章列表">${icon("refresh", 16)}刷新</button>
          <a href="/admin/articles/new/" class="button button-primary" data-route>${icon("plus", 17)}新建文章</a>
        </div>
      </div>
      <div class="content-status-tabs" role="group" aria-label="按文章状态筛选">
        <button type="button" class="${activeStatus === "all" ? "active" : ""}" data-status-filter="all" aria-pressed="${activeStatus === "all"}">全部 <span data-status-count="all">0</span></button>
        <button type="button" class="${activeStatus === "published" ? "active" : ""}" data-status-filter="published" aria-pressed="${activeStatus === "published"}">已发布 <span data-status-count="published">0</span></button>
        <button type="button" class="${activeStatus === "draft" ? "active" : ""}" data-status-filter="draft" aria-pressed="${activeStatus === "draft"}">草稿 <span data-status-count="draft">0</span></button>
      </div>
      <section class="panel">
        <div class="panel-header filter-bar">
          <div class="filter-group">
            <div class="search-box">
              ${icon("search", 17)}
              <label class="sr-only" for="articleSearch">搜索文章</label>
              <input id="articleSearch" type="search" placeholder="搜索标题、slug、分类或标签…" data-search />
              <button type="button" class="search-clear is-hidden" data-clear-search aria-label="清除搜索">${icon("close", 14)}</button>
            </div>
            <select data-category aria-label="按分类筛选">
              <option value="all">全部分类</option>
            </select>
            <select data-sort aria-label="文章排序方式">
              <option value="updated-desc">最近更新</option>
              <option value="date-desc">发布日期</option>
              <option value="words-desc">字数最多</option>
              <option value="title-asc">标题 A–Z</option>
            </select>
            <button type="button" class="button button-ghost button-sm is-hidden" data-clear-filters>清除筛选</button>
          </div>
        </div>
        <div id="articleTable">${loadingState("正在加载文章…")}</div>
      </section>
    </section>
  `;

  const tableTarget = container.querySelector("#articleTable");
  const searchInput = container.querySelector("[data-search]");
  const categorySelect = container.querySelector("[data-category]");
  const sortSelect = container.querySelector("[data-sort]");
  const clearSearchButton = container.querySelector("[data-clear-search]");
  const clearFiltersButton = container.querySelector("[data-clear-filters]");
  searchInput.value = initialParams.get("q") || "";
  sortSelect.value = validSorts.has(initialParams.get("sort")) ? initialParams.get("sort") : "updated-desc";

  function syncFilterUrl() {
    const params = new URLSearchParams();
    const query = searchInput.value.trim();
    if (query) params.set("q", query);
    if (activeStatus !== "all") params.set("status", activeStatus);
    if (categorySelect.value !== "all") params.set("category", categorySelect.value);
    if (sortSelect.value !== "updated-desc") params.set("sort", sortSelect.value);
    const suffix = params.size ? `?${params}` : "";
    history.replaceState(history.state, "", `/admin/articles/${suffix}`);
  }

  function filterPosts() {
    const query = searchInput.value.trim().toLowerCase();
    const category = categorySelect.value;
    filteredPosts = posts.filter((post) => {
      const searchable = [
        post.title,
        post.slug,
        ...(Array.isArray(post.tags) ? post.tags : []),
        ...(Array.isArray(post.categories) ? post.categories : []),
      ].join(" ").toLowerCase();
      const matchesQuery = !query || searchable.includes(query);
      const matchesStatus = activeStatus === "all"
        || (activeStatus === "draft" && post.draft)
        || (activeStatus === "published" && !post.draft);
      const matchesCategory = category === "all" || post.categories?.includes(category);
      return matchesQuery && matchesStatus && matchesCategory;
    });
    const collator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
    filteredPosts.sort((left, right) => {
      if (sortSelect.value === "title-asc") return collator.compare(left.title || "", right.title || "");
      if (sortSelect.value === "words-desc") return (Number(right.wordCount) || 0) - (Number(left.wordCount) || 0);
      if (sortSelect.value === "date-desc") return String(right.date || "").localeCompare(String(left.date || ""));
      return String(right.updatedAt || right.date || "").localeCompare(String(left.updatedAt || left.date || ""));
    });
    clearSearchButton.classList.toggle("is-hidden", !query);
    clearFiltersButton.classList.toggle(
      "is-hidden",
      !query && activeStatus === "all" && category === "all" && sortSelect.value === "updated-desc",
    );
    syncFilterUrl();
    renderTable();
  }

  function renderTable() {
    container.querySelector("#articleCount").textContent = filteredPosts.length === posts.length
      ? `共 ${posts.length} 篇文章`
      : `筛选出 ${filteredPosts.length} / ${posts.length} 篇文章`;
    if (!filteredPosts.length) {
      tableTarget.innerHTML = emptyState(
        posts.length ? "没有匹配的文章" : "还没有文章",
        posts.length ? "尝试更换搜索词或筛选条件。" : "新建第一篇内容，开始维护你的博客。",
        posts.length ? "" : '<a href="/admin/articles/new/" class="button button-primary button-sm" data-route>新建文章</a>',
      );
      return;
    }
    tableTarget.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>文章</th>
              <th>状态</th>
              <th>分类</th>
              <th>篇幅</th>
              <th>更新日期</th>
              <th aria-label="操作"></th>
            </tr>
          </thead>
          <tbody>
            ${filteredPosts.map((post) => `
              <tr data-post-slug="${escapeHtml(post.slug)}">
                <td data-label="文章">
                  <a class="table-title" href="/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}" data-route>${escapeHtml(post.title || "未命名文章")}</a>
                  <span class="table-subtitle">${escapeHtml(post.slug || "")}${Array.isArray(post.tags) && post.tags.length ? ` · ${escapeHtml(post.tags.slice(0, 2).join(" / "))}` : ""}</span>
                </td>
                <td data-label="状态">${statusBadge(Boolean(post.draft))}</td>
                <td data-label="分类">${renderTags(post.categories)}</td>
                <td data-label="篇幅"><span class="reading-length"><strong>${formatNumber(post.wordCount)}</strong> 字<small>约 ${readingMinutes(post.wordCount)} 分钟</small></span></td>
                <td data-label="更新日期">${escapeHtml(formatDate(post.updatedAt || post.date, Boolean(post.updatedAt)))}</td>
                <td data-label="操作">
                  <div class="table-actions">
                    ${post.draft ? "" : `<a class="icon-button" href="/posts/${encodeURIComponent(post.slug)}/" target="_blank" rel="noopener noreferrer" aria-label="查看 ${escapeHtml(post.title || post.slug)}" title="查看前台">${icon("external", 16)}</a>`}
                    <button type="button" class="icon-button" data-duplicate="${escapeHtml(post.slug)}" aria-label="复制 ${escapeHtml(post.title || post.slug)}" title="复制为新草稿">${icon("copy", 16)}</button>
                    <a class="icon-button" href="/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}" data-route aria-label="编辑 ${escapeHtml(post.title || post.slug)}">${icon("edit", 16)}</a>
                    <button type="button" class="icon-button" data-delete="${escapeHtml(post.slug)}" aria-label="删除 ${escapeHtml(post.title || post.slug)}">${icon("trash", 16)}</button>
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderStatusCounts() {
    const counts = {
      all: posts.length,
      published: posts.filter((post) => !post.draft).length,
      draft: posts.filter((post) => post.draft).length,
    };
    for (const [status, count] of Object.entries(counts)) {
      container.querySelector(`[data-status-count="${status}"]`).textContent = formatNumber(count);
    }
  }

  function renderCategoryOptions() {
    const selected = categorySelect.value;
    const categories = [...new Set(posts.flatMap((post) => Array.isArray(post.categories) ? post.categories : []))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "zh-CN"));
    categorySelect.innerHTML = '<option value="all">全部分类</option>';
    for (const category of categories) {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categorySelect.append(option);
    }
    if ([...categorySelect.options].some((option) => option.value === selected)) {
      categorySelect.value = selected;
    }
  }

  async function load() {
    tableTarget.innerHTML = loadingState("正在加载文章…");
    try {
      const payload = await api.posts(signal);
      if (signal.aborted) return;
      const collection = unwrap(payload, "posts", []);
      posts = Array.isArray(collection) ? collection : [];
      posts.sort((a, b) => String(b.updatedAt || b.date || "").localeCompare(String(a.updatedAt || a.date || "")));
      renderStatusCounts();
      renderCategoryOptions();
      if (applyInitialCategory && [...categorySelect.options].some((option) => option.value === initialCategory)) {
        categorySelect.value = initialCategory;
      }
      applyInitialCategory = false;
      filterPosts();
    } catch (error) {
      if (error.name === "AbortError") return;
      tableTarget.innerHTML = errorState(error.message);
      tableTarget.querySelector("[data-retry]")?.addEventListener("click", load, { once: true });
    }
  }

  async function deletePost(slug) {
    const post = posts.find((item) => item.slug === slug);
    if (!post) return;
    const accepted = await confirm({
      title: "删除这篇文章？",
      message: `“${post.title || post.slug}”将从博客中删除。该操作发布后无法在管理端撤销。`,
      confirmLabel: "删除文章",
    });
    if (!accepted) return;
    const button = container.querySelector(`[data-delete="${CSS.escape(slug)}"]`);
    if (button) button.disabled = true;
    try {
      await api.deletePost(slug, post.version, signal);
      posts = posts.filter((item) => item.slug !== slug);
      renderStatusCounts();
      renderCategoryOptions();
      filterPosts();
      toast("文章已删除。");
    } catch (error) {
      if (error.name === "AbortError") return;
      const message = error.status === 409
        ? "文章已被其他会话修改，请刷新列表后重试。"
        : error.message;
      toast(message, "error");
      if (button) button.disabled = false;
    }
  }

  async function duplicatePost(slug) {
    const button = container.querySelector(`[data-duplicate="${CSS.escape(slug)}"]`);
    if (button) button.disabled = true;
    try {
      const payload = await api.post(slug, signal);
      if (signal.aborted) return;
      const source = payload.post || payload;
      const template = {
        title: `${source.title || "未命名文章"}（副本）`,
        slug: `${source.slug || slug}-copy`,
        date: today(),
        draft: true,
        tags: Array.isArray(source.tags) ? source.tags : [],
        categories: Array.isArray(source.categories) ? source.categories : [],
        content: source.content || "",
        duplicatedFrom: source.slug || slug,
      };
      sessionStorage.setItem(ARTICLE_TEMPLATE_KEY, JSON.stringify(template));
      await navigate("/admin/articles/new/?from=duplicate");
    } catch (error) {
      if (error.name === "AbortError") return;
      toast(error.message || "复制文章失败，请稍后重试。", "error");
      if (button) button.disabled = false;
    }
  }

  function clearFilters() {
    searchInput.value = "";
    categorySelect.value = "all";
    sortSelect.value = "updated-desc";
    activeStatus = "all";
    container.querySelectorAll("[data-status-filter]").forEach((button) => {
      const active = button.dataset.statusFilter === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    filterPosts();
    searchInput.focus();
  }

  function focusSearchShortcut(event) {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
    event.preventDefault();
    searchInput.focus();
  }

  searchInput.addEventListener("input", filterPosts);
  clearSearchButton.addEventListener("click", () => {
    searchInput.value = "";
    filterPosts();
    searchInput.focus();
  });
  categorySelect.addEventListener("change", filterPosts);
  sortSelect.addEventListener("change", filterPosts);
  clearFiltersButton.addEventListener("click", clearFilters);
  container.querySelector(".content-status-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-status-filter]");
    if (!button) return;
    activeStatus = button.dataset.statusFilter;
    container.querySelectorAll("[data-status-filter]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    filterPosts();
  });
  container.querySelector("[data-refresh]").addEventListener("click", load);
  tableTarget.addEventListener("click", (event) => {
    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton) deletePost(deleteButton.dataset.delete);
    const duplicateButton = event.target.closest("[data-duplicate]");
    if (duplicateButton) duplicatePost(duplicateButton.dataset.duplicate);
  });
  window.addEventListener("keydown", focusSearchShortcut);

  await load();
  return () => window.removeEventListener("keydown", focusSearchShortcut);
}

function readingMinutes(wordCount) {
  const words = Number(wordCount) || 0;
  return Math.max(1, Math.ceil(words / 400));
}
