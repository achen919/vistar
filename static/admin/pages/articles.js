import {
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatNumber,
  icon,
  loadingState,
  today,
  unwrap,
} from "../ui.js?v=20261221-admin-2";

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
    <section class="articles-page">
      <div class="articles-heading">
        <h1>我的文章</h1>
        <a href="/admin/articles/new/" class="button button-primary" data-route>${icon("edit", 17)}写文章</a>
      </div>
      <div class="articles-tools">
        <div class="content-status-tabs" role="group" aria-label="按文章状态筛选">
          <button type="button" class="${activeStatus === "all" ? "active" : ""}" data-status-filter="all" aria-pressed="${activeStatus === "all"}">全部 <span data-status-count="all">0</span></button>
          <button type="button" class="${activeStatus === "published" ? "active" : ""}" data-status-filter="published" aria-pressed="${activeStatus === "published"}">已发布 <span data-status-count="published">0</span></button>
          <button type="button" class="${activeStatus === "draft" ? "active" : ""}" data-status-filter="draft" aria-pressed="${activeStatus === "draft"}">草稿 <span data-status-count="draft">0</span></button>
        </div>
        <div class="search-box">
          ${icon("search", 17)}
          <label class="sr-only" for="articleSearch">搜索文章</label>
          <input id="articleSearch" type="search" placeholder="搜索文章…" data-search />
          <button type="button" class="search-clear is-hidden" data-clear-search aria-label="清除搜索">${icon("close", 14)}</button>
        </div>
        <details class="menu filter-menu">
          <summary>${icon("categories", 16)}<span data-filter-label>筛选</span>${icon("chevronDown", 14)}</summary>
          <div class="menu-items">
            <label class="field">分类
              <select data-category aria-label="按分类筛选">
                <option value="all">全部分类</option>
              </select>
            </label>
            <label class="field">排序
              <select data-sort aria-label="文章排序方式">
                <option value="updated-desc">最近更新</option>
                <option value="date-desc">发布日期</option>
                <option value="words-desc">字数最多</option>
                <option value="title-asc">标题 A–Z</option>
              </select>
            </label>
            <button type="button" class="is-hidden" data-clear-filters>清除筛选</button>
          </div>
        </details>
      </div>
      <span id="articleCount" class="sr-only" role="status"></span>
      <div id="articleList">${loadingState("正在加载文章…")}</div>
    </section>
  `;

  const listTarget = container.querySelector("#articleList");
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
    history.replaceState(history.state, "", `${window.location.pathname}${suffix}`);
  }

  function filterPosts() {
    const query = searchInput.value.trim().toLowerCase();
    const category = categorySelect.value;
    filteredPosts = posts.filter((post) => {
      const searchable = [
        post.title,
        post.targetSlug ?? post.slug,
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
    container.querySelector("[data-filter-label]").textContent =
      category !== "all" ? category : sortSelect.value !== "updated-desc" ? sortSelect.selectedOptions[0].text : "筛选";
    syncFilterUrl();
    renderList();
  }

  function renderList() {
    container.querySelector("#articleCount").textContent = filteredPosts.length === posts.length
      ? `共 ${posts.length} 篇文章`
      : `筛选出 ${filteredPosts.length} / ${posts.length} 篇文章`;
    if (!filteredPosts.length) {
      listTarget.innerHTML = emptyState(
        posts.length ? "没有匹配的文章" : "还没有文章",
        posts.length ? "尝试更换搜索词或筛选条件。" : "点击「写文章」，开始你的第一篇博客。",
        posts.length ? '<button type="button" class="button button-secondary button-sm" data-reset>清除筛选</button>' : "",
      );
      return;
    }
    listTarget.innerHTML = filteredPosts.map((post) => {
      const title = escapeHtml(post.title || post.targetSlug || (post.draftId ? "未命名草稿" : post.slug));
      const slug = encodeURIComponent(post.slug);
      const meta = [
        formatDate(post.updatedAt || post.date),
        ...(post.categories || []),
        `${formatNumber(post.wordCount)} 字`,
      ];
      return `
        <article class="post-row" data-post-slug="${escapeHtml(post.slug)}">
          <a class="post-link" href="/admin/articles/edit/?slug=${slug}" data-route>
            <h2>${title}</h2>
            <div class="post-meta">
              ${post.draft ? '<span class="draft-mark">草稿</span>' : '<span class="sr-only">已发布</span>'}
              ${escapeHtml(meta.join(" · "))}
            </div>
          </a>
          <details class="menu">
            <summary aria-label="${title} 的更多操作">${icon("more")}</summary>
            <div class="menu-items">
              <a href="/admin/articles/edit/?slug=${slug}" data-route data-start-edit>${icon("edit", 16)}编辑</a>
              ${post.draft ? "" : `<a href="/posts/${slug}/" target="_blank" rel="noopener noreferrer">${icon("external", 16)}查看原文</a>`}
              <button type="button" data-duplicate="${escapeHtml(post.slug)}">${icon("copy", 16)}复制为草稿</button>
              <button type="button" data-delete="${escapeHtml(post.slug)}">${icon("trash", 16)}${post.draftId ? "删除草稿" : "删除文章"}</button>
            </div>
          </details>
        </article>
      `;
    }).join("");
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
    listTarget.innerHTML = loadingState("正在加载文章…");
    try {
      const payload = await api.posts(signal);
      if (signal.aborted) return;
      const collection = unwrap(payload, "posts", []);
      posts = Array.isArray(collection) ? collection : [];
      renderStatusCounts();
      renderCategoryOptions();
      if (applyInitialCategory && [...categorySelect.options].some((option) => option.value === initialCategory)) {
        categorySelect.value = initialCategory;
      }
      applyInitialCategory = false;
      filterPosts();
    } catch (error) {
      if (error.name === "AbortError") return;
      listTarget.innerHTML = errorState(error.message);
      listTarget.querySelector("[data-retry]")?.addEventListener("click", load, { once: true });
    }
  }

  async function deletePost(slug) {
    const post = posts.find((item) => item.slug === slug);
    if (!post) return;
    const accepted = await confirm({
      title: post.draftId ? "删除这份草稿？" : "删除这篇文章？",
      message: post.draftId ? "只删除这份私有草稿，原文章不受影响。" : `“${post.title || post.slug}”将从博客中删除。该操作发布后无法在管理端撤销。`,
      confirmLabel: post.draftId ? "删除草稿" : "删除文章",
    });
    if (!accepted) return;
    const button = container.querySelector(`[data-delete="${CSS.escape(slug)}"]`);
    if (button) button.disabled = true;
    try {
      if (post.draftId) await api.deleteDraft(post.draftId, post.draftVersion, signal);
      else await api.deletePost(slug, post.version, signal);
      if (post.draftId && post.originalSlug) {
        await load();
        toast("修订草稿已删除，原文已保留。");
        return;
      }
      posts = posts.filter((item) => item.slug !== slug);
      renderStatusCounts();
      renderCategoryOptions();
      filterPosts();
      toast(post.draftId ? "草稿已删除。" : "文章已删除。");
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.payload?.code === "publish_pending") context.refreshPublishStatus();
      const message = error.status === 409 && error.payload?.code !== "publish_pending"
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
        slug: source.slug ? `${source.slug}-copy` : "",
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
  listTarget.addEventListener("click", (event) => {
    if (event.target.closest("[data-reset]")) clearFilters();
    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton) deletePost(deleteButton.dataset.delete);
    const duplicateButton = event.target.closest("[data-duplicate]");
    if (duplicateButton) duplicatePost(duplicateButton.dataset.duplicate);
  });
  window.addEventListener("keydown", focusSearchShortcut);

  await load();
  return () => window.removeEventListener("keydown", focusSearchShortcut);
}
