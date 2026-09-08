import {
  api,
  ApiError,
  clearCsrfToken,
  setUnauthorizedHandler,
} from "./api.js?v=20260907-admin-1";
import { escapeHtml, icon } from "./ui.js?v=20260907-admin-1";

const ASSET_VERSION = "20260907-admin-1";
const ASSET_VERSION_TIMEOUT_MS = 10_000;
const ASSET_VERSION_CACHE_MS = 5 * 60 * 1000;
const app = document.querySelector("#app");
const confirmDialog = document.querySelector("#globalConfirmDialog");
const toastRegion = document.querySelector("#toastRegion");

const routes = [
  {
    match: /^\/admin\/?$/,
    section: "dashboard",
    title: "仪表盘",
    description: "博客运营概览",
    load: () => import("./pages/dashboard.js?v=20260907-admin-1")
      .then((module) => module.renderDashboard),
  },
  {
    match: /^\/admin\/articles\/?$/,
    section: "articles",
    title: "文章管理",
    description: "管理全部内容与发布状态",
    load: () => import("./pages/articles.js?v=20260907-admin-1")
      .then((module) => module.renderArticles),
  },
  {
    match: /^\/admin\/articles\/new\/?$/,
    section: "articles",
    title: "新建文章",
    description: "撰写并发布新的博客内容",
    load: () => import("./pages/editor.js?v=20260907-admin-1")
      .then((module) => module.renderEditor),
  },
  {
    match: /^\/admin\/articles\/edit\/?$/,
    section: "articles",
    title: "编辑文章",
    description: "修改文章内容与发布状态",
    load: () => import("./pages/editor.js?v=20260907-admin-1")
      .then((module) => module.renderEditor),
  },
  {
    match: /^\/admin\/categories\/?$/,
    section: "categories",
    title: "分类管理",
    description: "维护分类并调整前台展示顺序",
    load: () => import("./pages/categories.js?v=20260907-admin-1")
      .then((module) => module.renderCategories),
  },
  {
    match: /^\/admin\/todos\/?$/,
    section: "todos",
    title: "每日 Todo",
    description: "规划今日事项并回顾每日完成情况",
    load: () => import("./pages/todos.js?v=20260907-admin-1")
      .then((module) => module.renderTodos),
  },
  {
    match: /^\/admin\/analytics\/?$/,
    section: "analytics",
    title: "数据统计",
    description: "查看网站访问与内容表现",
    load: () => import("./pages/analytics.js?v=20260907-admin-1")
      .then((module) => module.renderAnalytics),
  },
];

const commandDestinations = [
  { label: "新建文章", description: "打开 Markdown 编辑器", href: "/admin/articles/new/", icon: "plus", keywords: "new write create 写作 创建" },
  { label: "文章管理", description: "搜索、筛选和管理全部内容", href: "/admin/articles/", icon: "articles", keywords: "posts content drafts 文章 草稿" },
  { label: "分类管理", description: "维护分类与前台顺序", href: "/admin/categories/", icon: "categories", keywords: "categories tags 分类" },
  { label: "每日 Todo", description: "安排今日任务与重复计划", href: "/admin/todos/", icon: "todos", keywords: "todo tasks 任务 计划" },
  { label: "数据统计", description: "查看访问趋势与热门内容", href: "/admin/analytics/", icon: "analytics", keywords: "analytics stats pv uv 数据 统计" },
  { label: "仪表盘", description: "返回博客运营概览", href: "/admin/", icon: "dashboard", keywords: "dashboard home overview 首页 概览" },
];

let sessionInfo = null;
let pageController = null;
let pageCleanup = null;
let leaveGuard = null;
let currentLocation = `${window.location.pathname}${window.location.search}`;
let assetVersionCheckPromise = null;
let assetVersionVerifiedAt = 0;
let commandPosts = null;
let commandLoadPromise = null;
let commandLoadError = "";
let commandActiveIndex = 0;
const routeModuleCache = new Map();

function markBootComplete() {
  if (window.__blogAdminBoot) window.__blogAdminBoot.complete();
}

function authenticated(payload) {
  if (!payload || payload.authenticated === false) return false;
  return payload.authenticated === true || Boolean(payload.user || payload.username || payload.ok);
}

function sessionUser(payload) {
  if (typeof payload?.user === "string") return payload.user;
  return payload?.user?.username || payload?.username || "管理员";
}

function renderLogin(message = "") {
  pageController?.abort();
  pageController = null;
  pageCleanup?.();
  pageCleanup = null;
  leaveGuard = null;
  sessionInfo = null;
  document.body.classList.remove("nav-open");
  document.title = "登录 | 博客管理后台";

  app.innerHTML = `
    <main class="login-screen">
      <section class="login-intro" aria-label="博客管理后台介绍">
        <a class="login-brand" href="/" target="_blank" rel="noopener noreferrer">
          <img class="brand-mark" src="/icons/chen-mark.svg?v=20260907-mono-1" alt="" aria-hidden="true" />
          <span>
            <strong>阿辰的博客</strong>
            <small>内容管理后台</small>
          </span>
        </a>
        <div class="login-message">
          <p class="eyebrow">CONTENT OPERATIONS</p>
          <h1>专注写作，清晰管理每一篇内容。</h1>
          <p>文章、分类与访问数据统一管理。登录后可进入安全的管理工作区。</p>
        </div>
        <p class="login-copyright">仅限授权管理员访问</p>
      </section>
      <section class="login-panel">
        <form id="loginForm" class="login-card">
          <div class="login-card-head">
            <img class="mobile-brand brand-mark" src="/icons/chen-mark.svg?v=20260907-mono-1" alt="" aria-hidden="true" />
            <p class="eyebrow">WELCOME BACK</p>
            <h2>登录管理后台</h2>
            <p>请输入你的管理员账号和密码。</p>
          </div>
          <div id="loginError" class="form-alert ${message ? "" : "is-hidden"}" role="alert">
            ${message ? escapeHtml(message) : ""}
          </div>
          <label class="field">
            <span class="field-label">用户名</span>
            <input name="username" type="text" autocomplete="username" required autofocus />
          </label>
          <label class="field">
            <span class="field-label">密码</span>
            <input name="password" type="password" autocomplete="current-password" required />
          </label>
          <button class="button button-primary button-lg button-block" type="submit">
            <span>登录</span>
          </button>
          <p class="login-hint">页面不包含默认账号或密码；凭据仅用于本次登录。</p>
        </form>
      </section>
    </main>
  `;

  const form = app.querySelector("#loginForm");
  const errorBox = app.querySelector("#loginError");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const data = new FormData(form);
    const username = String(data.get("username") || "").trim();
    const password = String(data.get("password") || "");
    if (!username || !password) return;

    button.disabled = true;
    button.innerHTML = '<span class="spinner spinner-light" aria-hidden="true"></span><span>正在登录…</span>';
    errorBox.classList.add("is-hidden");
    try {
      let payload = await api.login({ username, password });
      if (!authenticated(payload)) payload = await api.session();
      if (!authenticated(payload)) throw new ApiError("登录状态无效，请重试。", 401);
      sessionInfo = payload;
      renderShell();
      await renderRoute();
    } catch (error) {
      if (error.name === "AbortError") return;
      errorBox.textContent = error.message || "登录失败，请检查账号和密码。";
      errorBox.classList.remove("is-hidden");
      form.querySelector('input[name="password"]').value = "";
      form.querySelector('input[name="password"]').focus();
    } finally {
      button.disabled = false;
      button.innerHTML = "<span>登录</span>";
    }
  });
  markBootComplete();
}

function renderShell() {
  app.innerHTML = `
    <div class="admin-shell">
      <div class="mobile-overlay" data-close-nav></div>
      <aside id="adminSidebar" class="sidebar" aria-label="管理后台导航">
        <div class="sidebar-head">
          <a class="sidebar-brand" href="/admin/" data-route>
            <img class="brand-mark" src="/icons/chen-mark.svg?v=20260907-mono-1" alt="" aria-hidden="true" />
            <span>
              <strong>阿辰的博客</strong>
              <small>管理后台</small>
            </span>
          </a>
          <button type="button" class="icon-button sidebar-close" data-close-nav aria-label="关闭导航">${icon("close")}</button>
        </div>
        <nav class="sidebar-nav">
          <p class="nav-section-label">工作台</p>
          <a href="/admin/" data-route data-nav="dashboard">${icon("dashboard")}<span>仪表盘</span></a>
          <p class="nav-section-label">内容管理</p>
          <a href="/admin/articles/" data-route data-nav="articles">${icon("articles")}<span>文章管理</span></a>
          <a href="/admin/categories/" data-route data-nav="categories">${icon("categories")}<span>分类管理</span></a>
          <p class="nav-section-label">个人效率</p>
          <a href="/admin/todos/" data-route data-nav="todos">${icon("todos")}<span>每日 Todo</span></a>
          <p class="nav-section-label">运营分析</p>
          <a href="/admin/analytics/" data-route data-nav="analytics">${icon("analytics")}<span>数据统计</span></a>
        </nav>
        <div class="sidebar-foot">
          <a href="/" target="_blank" rel="noopener noreferrer">${icon("external")}<span>查看博客前台</span></a>
          <button type="button" data-logout>${icon("logout")}<span>退出登录</span></button>
        </div>
      </aside>
      <div class="admin-main">
        <header class="topbar">
          <button type="button" class="icon-button menu-button" data-open-nav aria-label="打开导航" aria-controls="adminSidebar" aria-expanded="false">${icon("menu")}</button>
          <div class="page-heading">
            <p id="pageDescription"></p>
            <h1 id="pageTitle">管理后台</h1>
          </div>
          <button type="button" class="command-trigger" data-command-open aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K">
            ${icon("search", 16)}
            <span>搜索文章或快速前往</span>
            <kbd>⌘ K</kbd>
          </button>
          <div class="topbar-actions">
            <button type="button" class="publish-indicator is-loading" data-publish-status title="点击刷新发布状态">
              <span class="publish-indicator-dot" aria-hidden="true"></span>
              <span data-publish-label>检查同步状态</span>
            </button>
            <a class="button button-primary button-sm topbar-create" href="/admin/articles/new/" data-route>${icon("plus", 16)}<span>新建文章</span></a>
            <div class="user-chip">
              <span class="user-avatar" aria-hidden="true">${escapeHtml(sessionUser(sessionInfo).slice(0, 1).toUpperCase())}</span>
              <span>
                <small>当前账号</small>
                <strong>${escapeHtml(sessionUser(sessionInfo))}</strong>
              </span>
            </div>
          </div>
        </header>
        <main id="pageContent" class="page-content" tabindex="-1"></main>
      </div>
      <dialog id="commandPalette" class="command-palette" aria-labelledby="commandPaletteTitle">
        <div class="command-card">
          <h2 id="commandPaletteTitle" class="sr-only">搜索文章或快速前往</h2>
          <div class="command-search-row">
            ${icon("search", 19)}
            <label class="sr-only" for="commandSearch">搜索文章或管理功能</label>
            <input id="commandSearch" type="search" placeholder="搜索文章、分类或管理功能…" autocomplete="off" data-command-search />
            <kbd>Esc</kbd>
          </div>
          <div class="command-results" data-command-results role="listbox" aria-label="搜索结果"></div>
          <div class="command-footer" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
            <span><kbd>↵</kbd> 打开</span>
            <span>支持标题、slug、分类与标签</span>
          </div>
        </div>
      </dialog>
    </div>
  `;

  commandPosts = null;
  commandLoadPromise = null;
  commandLoadError = "";
  commandActiveIndex = 0;
  setupCommandPalette();
  app.removeEventListener("click", handleShellClick);
  app.addEventListener("click", handleShellClick);
  setNavigationOpen(false);
  if (!/^\/admin\/?$/.test(window.location.pathname)) refreshGlobalPublishStatus();
  markBootComplete();
}

function setNavigationOpen(open, { restoreFocus = false } = {}) {
  const sidebar = app.querySelector("#adminSidebar");
  const trigger = app.querySelector("[data-open-nav]");
  if (!sidebar || !trigger) return;
  const mobile = window.matchMedia("(max-width: 900px)").matches;
  const expanded = mobile && Boolean(open);
  document.body.classList.toggle("nav-open", expanded);
  trigger.setAttribute("aria-expanded", String(expanded));
  if (mobile) {
    sidebar.inert = !expanded;
    sidebar.setAttribute("aria-hidden", String(!expanded));
  } else {
    sidebar.inert = false;
    sidebar.removeAttribute("aria-hidden");
  }
  if (restoreFocus && mobile) trigger.focus({ preventScroll: true });
}

function setupCommandPalette() {
  const dialog = app.querySelector("#commandPalette");
  const input = dialog?.querySelector("[data-command-search]");
  if (!dialog || !input) return;

  input.addEventListener("input", () => {
    commandActiveIndex = 0;
    renderCommandResults();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      return;
    }
    const options = [...dialog.querySelectorAll("[data-command-option]")];
    if (!options.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      commandActiveIndex = (commandActiveIndex + offset + options.length) % options.length;
      updateCommandSelection();
      return;
    }
    if (event.key === "Enter" && document.activeElement === input) {
      event.preventDefault();
      options[commandActiveIndex]?.click();
    }
  });
  dialog.addEventListener("pointerover", (event) => {
    const option = event.target.closest("[data-command-option]");
    if (!option) return;
    const options = [...dialog.querySelectorAll("[data-command-option]")];
    commandActiveIndex = Math.max(0, options.indexOf(option));
    updateCommandSelection({ scroll: false });
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function openCommandPalette() {
  const dialog = app.querySelector("#commandPalette");
  const input = dialog?.querySelector("[data-command-search]");
  if (!dialog || !input) return;
  const otherDialog = document.querySelector("dialog[open]");
  if (otherDialog && otherDialog !== dialog) return;
  if (!dialog.open) dialog.showModal();
  input.value = "";
  commandActiveIndex = 0;
  renderCommandResults();
  input.focus({ preventScroll: true });
  loadCommandPosts();
}

function closeCommandPalette() {
  const dialog = app.querySelector("#commandPalette");
  if (dialog?.open) dialog.close();
}

function commandMatches(item, query) {
  if (!query) return true;
  return [item.label, item.description, item.keywords]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("zh-CN")
    .includes(query);
}

function commandOption(item, index, type = "destination") {
  const meta = type === "post"
    ? `${item.draft ? "草稿" : "已发布"} · ${item.slug || "无 slug"}`
    : item.description;
  return `
    <a id="command-option-${index}" class="command-option" href="${item.href}" data-route data-command-option role="option" aria-selected="false">
      <span class="command-option-icon">${icon(item.icon, 17)}</span>
      <span><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(meta)}</small></span>
      ${type === "post" ? '<span class="command-option-type">文章</span>' : icon("chevronRight", 15)}
    </a>
  `;
}

function renderCommandResults() {
  const dialog = app.querySelector("#commandPalette");
  const target = dialog?.querySelector("[data-command-results]");
  const input = dialog?.querySelector("[data-command-search]");
  if (!target || !input) return;
  const query = input.value.trim().toLocaleLowerCase("zh-CN");
  const destinations = commandDestinations.filter((item) => commandMatches(item, query));
  const matchingPosts = Array.isArray(commandPosts)
    ? commandPosts
      .filter((post) => commandMatches({
        label: post.title,
        description: post.slug,
        keywords: [...(post.categories || []), ...(post.tags || [])].join(" "),
      }, query))
      .slice(0, query ? 8 : 5)
      .map((post) => ({
        ...post,
        label: post.title || "未命名文章",
        href: `/admin/articles/edit/?slug=${encodeURIComponent(post.slug)}`,
        icon: "articles",
      }))
    : [];
  let index = 0;
  const destinationHtml = destinations.length
    ? `<p class="command-group-label">快速前往</p>${destinations.map((item) => commandOption(item, index++)).join("")}`
    : "";
  const postHtml = matchingPosts.length
    ? `<p class="command-group-label">${query ? "匹配文章" : "最近内容"}</p>${matchingPosts.map((item) => commandOption(item, index++, "post")).join("")}`
    : "";
  let stateHtml = "";
  if (commandPosts === null && !commandLoadError) {
    stateHtml = '<div class="command-state"><span class="spinner"></span><span>正在读取文章…</span></div>';
  } else if (commandLoadError) {
    stateHtml = `<div class="command-state is-error">${icon("warning", 17)}<span>${escapeHtml(commandLoadError)}</span></div>`;
  } else if (!destinationHtml && !postHtml) {
    stateHtml = `<div class="command-empty">${icon("search", 22)}<strong>没有找到匹配结果</strong><span>试试文章标题、slug、分类或标签。</span></div>`;
  }
  target.innerHTML = `${destinationHtml}${postHtml}${stateHtml}`;
  commandActiveIndex = Math.min(commandActiveIndex, Math.max(0, index - 1));
  updateCommandSelection({ scroll: false });
}

function updateCommandSelection({ scroll = true } = {}) {
  const dialog = app.querySelector("#commandPalette");
  const input = dialog?.querySelector("[data-command-search]");
  const options = [...(dialog?.querySelectorAll("[data-command-option]") || [])];
  options.forEach((option, index) => {
    const active = index === commandActiveIndex;
    option.classList.toggle("active", active);
    option.setAttribute("aria-selected", String(active));
  });
  const activeOption = options[commandActiveIndex];
  if (input) {
    if (activeOption) input.setAttribute("aria-activedescendant", activeOption.id);
    else input.removeAttribute("aria-activedescendant");
  }
  if (scroll) activeOption?.scrollIntoView({ block: "nearest" });
}

function loadCommandPosts() {
  if (commandPosts !== null || commandLoadPromise) return commandLoadPromise;
  commandLoadError = "";
  commandLoadPromise = api.posts()
    .then((payload) => {
      const collection = payload?.posts ?? payload;
      commandPosts = Array.isArray(collection) ? collection : [];
      commandPosts.sort((a, b) => String(b.updatedAt || b.date || "").localeCompare(String(a.updatedAt || a.date || "")));
    })
    .catch((error) => {
      if (error.name === "AbortError" || error.status === 401) return;
      commandLoadError = error.message || "文章搜索暂时不可用。";
      commandPosts = [];
    })
    .finally(() => {
      commandLoadPromise = null;
      if (app.querySelector("#commandPalette")?.open) renderCommandResults();
    });
  return commandLoadPromise;
}

function renderGlobalPublishStatus(target, status = {}) {
  if (!target?.isConnected) return;
  target.className = "publish-indicator";
  if (status.error) {
    target.classList.add("is-unknown");
    target.dataset.state = "unknown";
    target.querySelector("[data-publish-label]").textContent = "状态未知";
    target.title = `${status.error}；点击重试`;
  } else if (status.pending) {
    target.classList.add("is-pending");
    target.dataset.state = "pending";
    target.querySelector("[data-publish-label]").textContent = `${status.count || 1} 个待推送`;
    target.title = "有内容等待推送，点击查看";
  } else {
    target.classList.add("is-synced");
    target.dataset.state = "synced";
    target.querySelector("[data-publish-label]").textContent = "仓库已同步";
    target.title = "Git 内容仓库已同步；这不代表线上部署完成。点击刷新";
  }
  target.disabled = false;
}

async function refreshGlobalPublishStatus(knownStatus = null) {
  const target = app.querySelector("[data-publish-status]");
  if (!target) return;
  if (knownStatus) {
    renderGlobalPublishStatus(target, knownStatus);
    return;
  }
  target.className = "publish-indicator is-loading";
  target.dataset.state = "loading";
  target.querySelector("[data-publish-label]").textContent = "检查同步状态";
  target.disabled = true;
  try {
    const status = await api.publishStatus();
    renderGlobalPublishStatus(target, status);
  } catch (error) {
    if (error.name === "AbortError" || error.status === 401) return;
    renderGlobalPublishStatus(target, { error: error.message || "无法检查发布状态。" });
  }
}

async function handleShellClick(event) {
  if (event.target.closest("[data-command-open]")) {
    openCommandPalette();
    return;
  }
  const publishIndicator = event.target.closest("[data-publish-status]");
  if (publishIndicator) {
    if (publishIndicator.dataset.state === "pending" && window.location.pathname !== "/admin/") {
      await navigate("/admin/");
    } else {
      refreshGlobalPublishStatus();
    }
    return;
  }
  const routeLink = event.target.closest("a[data-route]");
  if (routeLink) {
    event.preventDefault();
    closeCommandPalette();
    await navigate(`${routeLink.pathname}${routeLink.search}`);
    return;
  }
  if (event.target.closest("[data-open-nav]")) {
    setNavigationOpen(true);
  }
  if (event.target.closest("[data-close-nav]")) {
    setNavigationOpen(false, { restoreFocus: true });
  }
  if (event.target.closest("[data-logout]")) {
    if (!(await canLeave())) return;
    const confirmed = await confirmAction({
      title: "退出管理后台？",
      message: "退出后需要重新输入管理员账号和密码。",
      confirmLabel: "退出登录",
      danger: false,
    });
    if (!confirmed) return;
    try {
      await api.logout();
    } catch (error) {
      if (error.status !== 401) toast(error.message, "error");
    } finally {
      clearCsrfToken();
      renderLogin();
    }
  }
}

function routeFor(pathname) {
  return routes.find((route) => route.match.test(pathname));
}

function loadRoute(route) {
  if (!routeModuleCache.has(route)) {
    const promise = route.load().catch((error) => {
      routeModuleCache.delete(route);
      throw error;
    });
    routeModuleCache.set(route, promise);
  }
  return routeModuleCache.get(route);
}

async function checkCurrentAssetVersion() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    ASSET_VERSION_TIMEOUT_MS,
  );
  let response;
  try {
    response = await fetch(
      `/admin/version.json?expected=${encodeURIComponent(ASSET_VERSION)}`,
      {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      },
    );
  } catch (error) {
    if (error.name === "AbortError") {
      throw new ApiError("管理后台版本校验超时，请重新加载页面。");
    }
    throw new ApiError("无法确认管理后台版本，请重新加载页面。");
  } finally {
    window.clearTimeout(timeoutId);
  }
  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || !contentType.includes("application/json")) {
    throw new ApiError("无法确认管理后台版本，请重新加载页面。", response.status);
  }
  const payload = await response.json();
  if (payload.version !== ASSET_VERSION) {
    window.location.reload();
    return false;
  }
  assetVersionVerifiedAt = Date.now();
  return true;
}

function ensureCurrentAssetVersion() {
  if (Date.now() - assetVersionVerifiedAt < ASSET_VERSION_CACHE_MS) {
    return Promise.resolve(true);
  }
  if (!assetVersionCheckPromise) {
    assetVersionCheckPromise = checkCurrentAssetVersion()
      .finally(() => {
        assetVersionCheckPromise = null;
      });
  }
  return assetVersionCheckPromise;
}

function prepareRoute(route) {
  if (!route) return null;
  const versionPromise = ensureCurrentAssetVersion();
  const renderPromise = loadRoute(route);
  // Preloading starts before session validation. Attach handlers immediately so
  // a static resource failure cannot become an unhandled rejection while the
  // session request is still in flight.
  versionPromise.catch(() => {});
  renderPromise.catch(() => {});
  return { route, versionPromise, renderPromise };
}

function updateNavigation(route) {
  const section = route?.section || "";
  app.querySelectorAll("[data-nav]").forEach((link) => {
    const active = link.dataset.nav === section;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

async function renderRoute(preparedRoute = null) {
  const route = routeFor(window.location.pathname);
  const content = app.querySelector("#pageContent");
  if (!content) return;

  pageController?.abort();
  pageCleanup?.();
  pageCleanup = null;
  leaveGuard = null;
  const controller = new AbortController();
  pageController = controller;
  setNavigationOpen(false);
  currentLocation = `${window.location.pathname}${window.location.search}`;

  if (!route) {
    app.querySelector("#pageTitle").textContent = "页面不存在";
    app.querySelector("#pageDescription").textContent = "404";
    document.title = "页面不存在 | 博客管理后台";
    content.innerHTML = `
      <section class="not-found">
        <p>404</p>
        <h2>没有找到这个管理页面</h2>
        <a href="/admin/" class="button button-primary" data-route>返回仪表盘</a>
      </section>
    `;
    updateNavigation(null);
    return;
  }

  app.querySelector("#pageTitle").textContent = route.title;
  app.querySelector("#pageDescription").textContent = route.description;
  document.title = `${route.title} | 博客管理后台`;
  updateNavigation(route);
  content.innerHTML = '<div class="page-loader"><span class="spinner"></span><span>正在加载页面…</span></div>';

  const context = {
    api,
    container: content,
    signal: controller.signal,
    navigate,
    toast,
    confirm: confirmAction,
    refreshPublishStatus: refreshGlobalPublishStatus,
    setLeaveGuard(guard) {
      leaveGuard = typeof guard === "function" ? guard : null;
    },
    setTitle(title, description) {
      if (title) {
        app.querySelector("#pageTitle").textContent = title;
        document.title = `${title} | 博客管理后台`;
      }
      if (description) app.querySelector("#pageDescription").textContent = description;
    },
  };

  try {
    const prepared = preparedRoute?.route === route
      ? preparedRoute
      : prepareRoute(route);
    const [versionCurrent, render] = await Promise.all([
      prepared.versionPromise,
      prepared.renderPromise,
    ]);
    if (!versionCurrent) return;
    if (controller.signal.aborted || pageController !== controller) return;
    const cleanup = await render(context);
    if (controller.signal.aborted || pageController !== controller) {
      if (typeof cleanup === "function") cleanup();
      return;
    }
    if (typeof cleanup === "function") pageCleanup = cleanup;
    content.focus({ preventScroll: true });
  } catch (error) {
    if (
      controller.signal.aborted
      || pageController !== controller
      || error.name === "AbortError"
      || error.status === 401
    ) return;
    content.innerHTML = `
      <section class="fatal-page-error">
        ${icon("warning", 30)}
        <h2>页面暂时无法显示</h2>
        <p>${escapeHtml(error.message || "发生了未知错误。")}</p>
        <button type="button" class="button button-primary" data-page-reload>重新加载</button>
      </section>
    `;
    content.querySelector("[data-page-reload]").addEventListener("click", () => renderRoute());
  }
}

async function canLeave() {
  if (!leaveGuard) return true;
  return Boolean(await leaveGuard());
}

async function navigate(target, options = {}) {
  const url = new URL(target, window.location.origin);
  if (url.origin !== window.location.origin) {
    window.location.assign(url.href);
    return;
  }
  if (!options.force && !(await canLeave())) return;
  if (options.replace) history.replaceState({}, "", `${url.pathname}${url.search}`);
  else history.pushState({}, "", `${url.pathname}${url.search}`);
  await renderRoute();
}

function toast(message, type = "success") {
  const item = document.createElement("div");
  item.className = `toast toast-${type}`;
  item.setAttribute("role", type === "error" ? "alert" : "status");
  item.innerHTML = `
    <span class="toast-indicator" aria-hidden="true"></span>
    <span>${escapeHtml(message)}</span>
    <button type="button" aria-label="关闭提示">${icon("close", 16)}</button>
  `;
  item.querySelector("button").addEventListener("click", () => item.remove());
  toastRegion.append(item);
  window.setTimeout(() => {
    item.classList.add("toast-out");
    window.setTimeout(() => item.remove(), 220);
  }, type === "error" ? 7000 : 4000);
}

function confirmAction(options = {}) {
  const {
    title = "确认操作",
    message = "此操作无法撤销。",
    confirmLabel = "确认",
    danger = true,
  } = options;
  confirmDialog.querySelector("#confirmDialogTitle").textContent = title;
  confirmDialog.querySelector("[data-dialog-message]").textContent = message;
  confirmDialog.querySelector("[data-dialog-confirm]").textContent = confirmLabel;
  confirmDialog.querySelector("[data-dialog-confirm]").className = `button ${danger ? "button-danger" : "button-primary"}`;
  confirmDialog.querySelector("[data-dialog-icon]").classList.toggle("dialog-icon-neutral", !danger);
  confirmDialog.returnValue = "";
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmDialog.addEventListener("close", () => resolve(confirmDialog.returnValue === "confirm"), { once: true });
  });
}

setUnauthorizedHandler(() => {
  clearCsrfToken();
  renderLogin("登录已过期，请重新登录。");
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("nav-open")) {
    event.preventDefault();
    setNavigationOpen(false, { restoreFocus: true });
    return;
  }
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
  if (!app.querySelector("#commandPalette")) return;
  event.preventDefault();
  openCommandPalette();
});

window.matchMedia("(max-width: 900px)").addEventListener("change", () => {
  setNavigationOpen(false);
});

window.addEventListener("popstate", async () => {
  const nextLocation = `${window.location.pathname}${window.location.search}`;
  if (!(await canLeave())) {
    history.pushState({}, "", currentLocation);
    return;
  }
  currentLocation = nextLocation;
  await renderRoute();
});

window.addEventListener("beforeunload", (event) => {
  if (!leaveGuard) return;
  event.preventDefault();
  event.returnValue = "";
});

async function bootstrap() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);
  const preparedRoute = prepareRoute(routeFor(window.location.pathname));
  try {
    const payload = await api.session(controller.signal);
    window.clearTimeout(timeoutId);
    if (!authenticated(payload)) {
      controller.abort();
      renderLogin();
      return;
    }
    sessionInfo = payload;
    renderShell();
    await renderRoute(preparedRoute);
  } catch (error) {
    controller.abort();
    if (error.name === "AbortError") {
      renderLogin("会话验证超时，请检查网络后重试。");
    } else if (error.status === 401) renderLogin();
    else renderLogin(`暂时无法验证登录状态：${error.message}`);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

bootstrap();
