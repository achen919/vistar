import { createWriter, formattingToolbar, renderFormatted, alignedLine } from "../format.js?v=20261221-admin-2";
import {
  errorState,
  escapeHtml,
  formatDate,
  icon,
  loadingState,
  slugify,
  today,
  unwrap,
} from "../ui.js?v=20261221-admin-2";

const ARTICLE_TEMPLATE_KEY = "vistar:article-template";
const LOCAL_DRAFT_PREFIX = "vistar:local-draft:";
const LOCAL_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function showReader({ container, setTitle, navigate }, post) {
  const title = post.title || (post.draft ? "未命名草稿" : post.slug);
  setTitle(title);
  container.innerHTML = `
    <section class="editor-page">
      <div class="editor-commandbar">
        <div class="editor-commandbar-status">
          <a href="/admin/articles/" class="back-link" data-route>${icon("arrowLeft", 17)}文章列表</a>
          <span class="save-state">${post.draft ? "草稿" : "文章"} · 只读</span>
        </div>
        <button type="button" class="button button-primary" data-edit-article>${icon("edit", 16)}编辑</button>
      </div>
      <article class="article-reader">
        <h1>${escapeHtml(title)}</h1>
        <p class="text-muted">${escapeHtml([post.date, ...post.categories, ...post.tags.map(t => "#" + t)].filter(Boolean).join(" · "))}</p>
        <div class="markdown-preview">${post.content ? renderMarkdown(post.content) : "暂无正文"}</div>
      </article>
    </section>`;
  container.querySelector("[data-edit-article]").addEventListener("click", () => {
    navigate(window.location.href, { replace: true, startEditing: true });
  });
}

export async function renderEditor(context) {
  const {
    api,
    container,
    signal,
    navigate,
    toast,
    confirm,
    refreshPublishStatus,
    setLeaveGuard,
    setTitle,
  } = context;
  const params = new URLSearchParams(window.location.search);
  const routeSlug = params.get("slug") || "";
  let originalSlug = routeSlug;
  let draftVersion = "new";
  let draftId = crypto.randomUUID().replaceAll("-", "");
  const editing = window.location.pathname.includes("/edit/");
  let duplicatedTemplate = null;
  if (!editing) {
    try {
      const storedTemplate = sessionStorage.getItem(ARTICLE_TEMPLATE_KEY);
      sessionStorage.removeItem(ARTICLE_TEMPLATE_KEY);
      duplicatedTemplate = storedTemplate ? JSON.parse(storedTemplate) : null;
    } catch {
      duplicatedTemplate = null;
    }
  }
  let version = null;
  let categories = [];
  let post = {
    slug: "",
    title: "",
    date: today(),
    draft: true,
    tags: [],
    categories: [],
    content: "",
    updatedAt: "",
  };

  container.innerHTML = `
    <section class="panel">
      ${loadingState(editing ? "正在加载文章内容…" : "正在准备编辑器…")}
    </section>
  `;

  if (editing && !originalSlug) {
    container.innerHTML = errorState("缺少要编辑的文章 slug。");
    return;
  }

  try {
    // Never mount a writer, keyboard shortcuts or autosave while reading.
    if (editing && !context.startEditing) {
      const result = context.savedArticle || await api.post(routeSlug, signal);
      if (!signal.aborted) showReader(context, result.post || result);
      return;
    }
    const [categoryPayload, postPayload] = await Promise.all([
      api.categories(signal),
      editing ? api.post(originalSlug, signal) : Promise.resolve(null),
    ]);
    if (signal.aborted) return;
    categories = unwrap(categoryPayload, "categories", []);
    if (!Array.isArray(categories)) categories = [];
    if (postPayload) {
      const rawPost = postPayload.post || postPayload;
      post = {
        ...post,
        ...rawPost,
        tags: Array.isArray(rawPost.tags) ? rawPost.tags : [],
        categories: Array.isArray(rawPost.categories) ? rawPost.categories : [],
      };
      version = postPayload.version ?? rawPost.version ?? null;
      if (rawPost.draftId) {
        draftId = rawPost.draftId;
        draftVersion = rawPost.draftVersion;
        originalSlug = rawPost.originalSlug;
        version = rawPost.baseVersion || null;
      } else {
        originalSlug = rawPost.slug || originalSlug;
      }
      setTitle(rawPost.draftId ? "编辑草稿" : "编辑文章");
    } else if (duplicatedTemplate && typeof duplicatedTemplate === "object") {
      post = {
        ...post,
        ...duplicatedTemplate,
        draft: true,
        tags: Array.isArray(duplicatedTemplate.tags) ? duplicatedTemplate.tags : [],
        categories: Array.isArray(duplicatedTemplate.categories) ? duplicatedTemplate.categories : [],
      };
      setTitle("复制文章");
    } else {
      setTitle("新建文章");
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    container.innerHTML = errorState(error.message, "返回文章列表");
    container.querySelector("[data-retry]")?.addEventListener("click", () => navigate("/admin/articles/", { force: true }));
    return;
  }

  container.innerHTML = `
    <form id="articleForm" class="editor-page" novalidate>
      <div class="editor-commandbar">
        <div class="editor-commandbar-status">
          <a href="/admin/articles/" class="back-link" data-route>${icon("arrowLeft", 17)}文章列表</a>
          <span id="saveState" class="save-state" aria-live="polite">已保存</span>
        </div>
        <div class="editor-commandbar-actions">
          <button type="button" class="button button-secondary" data-save="draft">保存草稿</button>
          <button type="button" class="button button-primary" data-save="publish">${editing && !post.draft ? "保存并发布" : "发布文章"}</button>
        </div>
      </div>

      <div class="editor-local-backup is-hidden" data-local-draft-notice role="status">
        <span class="editor-local-backup-icon">${icon("history", 17)}</span>
        <p><strong>发现本地备份</strong><span data-local-draft-time></span></p>
        <div>
          <button type="button" class="button button-ghost button-sm" data-discard-local-draft>忽略</button>
          <button type="button" class="button button-secondary button-sm" data-restore-local-draft>恢复内容</button>
        </div>
      </div>

      <label class="field">
        <span class="sr-only">文章标题</span>
        <input class="editor-title-input" name="title" type="text" maxlength="200" value="${escapeHtml(post.title)}" placeholder="文章标题" autocomplete="off" required />
        <span class="field-error is-hidden" data-error-for="title"></span>
      </label>
      <details class="editor-meta">
        <summary>${icon("chevronDown", 16)}分类与发布设置<span data-selected-categories></span></summary>
        <div class="editor-meta-fields">
          <label class="field">
            <span class="field-label">文章网址 <small>Slug</small></span>
            <input name="slug" type="text" maxlength="160" value="${escapeHtml(post.slug)}" placeholder="根据标题自动生成" autocomplete="off" required />
            <span class="field-error is-hidden" data-error-for="slug"></span>
          </label>
          <label class="field">
            <span class="field-label">发布日期</span>
            <input name="date" type="date" value="${escapeHtml(post.date || today())}" required />
            <span class="field-error is-hidden" data-error-for="date"></span>
          </label>
          <label class="field">
            <span class="field-label">标签 <small>用英文逗号分隔</small></span>
            <input name="tags" type="text" value="${escapeHtml(post.tags.join(", "))}" placeholder="Hugo, LLM, 随笔" autocomplete="off" />
          </label>
        </div>
        <div class="field category-field">
          <span class="field-label">文章分类 <small>至少选择一个分类</small></span>
          <div class="category-checks">
            ${categories.map((category) => `
              <label class="category-check">
                <input type="checkbox" name="categories" value="${escapeHtml(category.name)}" ${post.categories.includes(category.name) ? "checked" : ""} />
                <span>${escapeHtml(category.name)}</span>
              </label>
            `).join("") || '<p class="text-muted">暂无分类，请先到<a class="back-link" href="/admin/categories/" data-route>分类管理</a>中新增。</p>'}
          </div>
          <span class="field-error is-hidden" data-error-for="categories"></span>
        </div>
        ${post.draft ? "" : '<button type="button" class="button button-secondary button-sm" data-unpublish>下线并转为草稿</button>'}
      </details>

      <div class="editor-toolbar">
        <div class="editor-view-switch" role="group" aria-label="编辑器视图">
          <button type="button" data-editor-view="write">写作</button>
          <button type="button" data-editor-view="split">分栏</button>
          <button type="button" data-editor-view="preview">预览</button>
        </div>
        <span id="wordCount" class="editor-counter"></span>
        <button type="button" class="button button-ghost button-sm" data-insert-image>
          ${icon("image", 16)}插入图片
        </button>
      </div>

      ${formattingToolbar}
      <section class="editor-workspace" data-editor-view="write">
        <div class="editor-area">
          <textarea name="content" hidden>${escapeHtml(post.content)}</textarea>
          <div class="writer-host"></div>
          <span class="field-error is-hidden" data-error-for="content"></span>
        </div>
        <div class="preview-area">
          <article id="markdownPreview" class="markdown-preview"></article>
        </div>
      </section>

      <div id="editorAlert" class="form-alert is-hidden" role="alert"></div>
    </form>

    <dialog id="imageUploadDialog" class="dialog" aria-labelledby="imageUploadDialogTitle">
      <form id="imageUploadForm" class="dialog-card" novalidate>
        <div class="dialog-header">
          <div>
            <h2 id="imageUploadDialogTitle">插入图片</h2>
            <p>上传完成后，图片 Markdown 会插入到正文当前光标位置。</p>
          </div>
          <button type="button" class="icon-button" data-close-image-dialog aria-label="关闭">${icon("close", 18)}</button>
        </div>
        <div class="dialog-body">
          <input
            class="is-hidden"
            name="imageFile"
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            data-image-file
          />
          <button type="button" class="image-file-picker" data-choose-image>
            <span class="image-file-picker-icon" aria-hidden="true">${icon("image", 22)}</span>
            <span>
              <strong>选择本地图片</strong>
              <small>支持 PNG、JPEG、GIF、WebP；上传后会安全重编码，不接受 SVG</small>
            </span>
          </button>

          <div class="image-upload-preview is-hidden" data-image-preview>
            <img data-image-preview-img alt="待上传图片预览" />
            <div class="image-upload-file-copy">
              <strong data-image-file-name></strong>
              <small data-image-file-meta></small>
            </div>
            <button type="button" class="button button-secondary button-sm" data-replace-image>更换图片</button>
          </div>

          <label class="field">
            <span class="field-label">图片说明 <small>用于无障碍访问和图片加载失败时展示</small></span>
            <input name="imageAlt" type="text" maxlength="160" autocomplete="off" placeholder="例如：后台访问量趋势图" required />
            <span class="field-error is-hidden" data-image-alt-error></span>
          </label>

          <div class="image-upload-progress is-hidden" data-image-progress role="status" aria-live="polite">
            <div>
              <span data-image-progress-label>准备上传…</span>
              <span data-image-progress-value></span>
            </div>
            <progress max="100" value="0" data-image-progress-bar>0%</progress>
          </div>
          <p class="form-alert is-hidden" data-image-error role="alert"></p>
        </div>
        <div class="dialog-actions">
          <button type="button" class="button button-secondary" data-close-image-dialog>取消</button>
          <button type="submit" class="button button-primary" data-upload-image disabled>上传并插入</button>
        </div>
      </form>
    </dialog>
  `;

  const form = container.querySelector("#articleForm");
  const titleInput = form.elements.title;
  const slugInput = form.elements.slug;
  const contentInput = form.elements.content;
  const toolbar = form.querySelector(".format-tools");
  const writerHost = form.querySelector(".writer-host");
  const writer = createWriter(writerHost, toolbar, contentInput);
  const saveState = container.querySelector("#saveState");
  const preview = container.querySelector("#markdownPreview");
  const wordCount = container.querySelector("#wordCount");
  const alertBox = container.querySelector("#editorAlert");
  const workspace = container.querySelector(".editor-workspace");
  const settings = form.querySelector(".editor-meta");
  const viewButtons = [...form.querySelectorAll("button[data-editor-view]")];
  const localDraftNotice = container.querySelector("[data-local-draft-notice]");
  const localDraftTime = container.querySelector("[data-local-draft-time]");
  const imageDialog = container.querySelector("#imageUploadDialog");
  const imageForm = container.querySelector("#imageUploadForm");
  const imageFileInput = imageForm.elements.imageFile;
  const imageAltInput = imageForm.elements.imageAlt;
  const imagePreview = imageForm.querySelector("[data-image-preview]");
  const imagePreviewImg = imageForm.querySelector("[data-image-preview-img]");
  const imageError = imageForm.querySelector("[data-image-error]");
  const imageAltError = imageForm.querySelector("[data-image-alt-error]");
  const imageProgress = imageForm.querySelector("[data-image-progress]");
  const imageProgressBar = imageForm.querySelector("[data-image-progress-bar]");
  const imageProgressLabel = imageForm.querySelector("[data-image-progress-label]");
  const imageProgressValue = imageForm.querySelector("[data-image-progress-value]");
  const uploadImageButton = imageForm.querySelector("[data-upload-image]");
  const allowedImageTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
  ]);
  let slugTouched = Boolean(originalSlug || post.slug);
  let baseline = "";
  let saving = false;
  let uploadingImage = false;
  let selectedImage = null;
  let imagePreviewUrl = "";
  let uploadController = null;
  let draftTimer;
  let checkpointTimer;
  let draftRequest = null;
  let draftError = "";
  let localBackupTimer = null;
  let localBackupSavedAt = 0;
  let localBackupKey = `${LOCAL_DRAFT_PREFIX}${editing ? routeSlug : "new"}`;
  let recoverableLocalDraft = null;

  function snapshot() {
    return JSON.stringify(collectPost());
  }

  function collectPost() {
    const data = new FormData(form);
    return {
      slug: String(data.get("slug") || "").trim(),
      title: String(data.get("title") || "").trim(),
      date: String(data.get("date") || ""),
      draft: post.draft,
      tags: String(data.get("tags") || "").split(",").map((tag) => tag.trim()).filter(Boolean),
      categories: data.getAll("categories").map((category) => String(category)),
      content: String(data.get("content") || ""),
    };
  }

  function isDirty() {
    return snapshot() !== baseline;
  }

  function syncDirtyState() {
    const current = collectPost();
    form.querySelector("[data-selected-categories]").textContent = current.categories.join("、");
    const dirty = JSON.stringify(current) !== baseline;
    saveState.textContent = saving ? "正在提交…"
      : draftRequest ? "保存草稿中…"
      : draftError ? (localBackupSavedAt ? "仅本机备份" : "保存失败")
      : dirty ? "未保存"
      : draftVersion !== "new" ? "草稿已保存"
      : editing ? "已保存" : "新草稿";
    saveState.classList.toggle("dirty", dirty || !!draftError);
    setLeaveGuard(saving ? () => false : dirty || draftRequest ? async () => {
      if (await saveDraft()) return true;
      return confirm({
        title: "草稿还没有同步",
        message: localBackupSavedAt
          ? "更改只备份在当前浏览器中，稍后可以恢复。"
          : "本地备份失败，离开会丢失尚未保存的更改。",
        confirmLabel: "暂时离开",
        danger: false,
      });
    } : null);
  }

  function queueDraft() {
    window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(() => saveDraft(), 2000);
    // Periodically checkpoint even when typing continuously.
    checkpointTimer ??= window.setTimeout(() => saveDraft(), 30000);
  }

  function clearDraftTimers() {
    window.clearTimeout(draftTimer);
    window.clearTimeout(checkpointTimer);
    checkpointTimer = null;
  }

  async function saveDraft(manual = false) {
    clearDraftTimers();
    if (saving || signal.aborted) return false;
    if (draftRequest) {
      const ok = await draftRequest;
      if (!ok || signal.aborted) return false;
      return isDirty() ? saveDraft(manual) : true;
    }
    const sent = snapshot();
    if (sent === baseline && !(manual && editing && draftVersion === "new")) {
      if (manual) toast(editing || draftVersion !== "new" ? "没有新的更改。" : "先写点内容吧。");
      return true;
    }
    writeLocalDraft();
    const body = { ...JSON.parse(sent), originalSlug, baseVersion: version || "" };
    draftRequest = api.saveDraft(draftId, draftVersion, body, signal)
      .then(result => {
        if (signal.aborted) return false;
        draftVersion = result.draftVersion;
        baseline = sent;
        draftError = "";
        alertBox.classList.add("is-hidden");
        const nextKey = LOCAL_DRAFT_PREFIX + "~" + draftId;
        if (nextKey !== localBackupKey) {
          removeLocalDraft();
          localBackupKey = nextKey;
          context.replaceEditorUrl("/admin/articles/edit/?slug=~" + draftId);
          setTitle("编辑草稿");
        }
        if (!isDirty()) {
          removeLocalDraft();
          localBackupSavedAt = 0;
          hideLocalDraftNotice();
        } else {
          writeLocalDraft();
          if (!saving) queueDraft();
        }
        if (manual && !isDirty()) toast("草稿已保存。");
        return true;
      })
      .catch(error => {
        if (signal.aborted) return false;
        draftError = error.message || "未能同步草稿。";
        alertBox.textContent = draftError;
        alertBox.classList.remove("is-hidden");
        if (manual || error.status === 409) toast(draftError, "error");
        return false;
      })
      .finally(() => {
        draftRequest = null;
        if (!signal.aborted) syncDirtyState();
      });
    syncDirtyState();
    return draftRequest;
  }

  function updatePreview() {
    const text = contentInput.value;
    if (workspace.dataset.editorView !== "write") preview.innerHTML = renderMarkdown(text);
    const characters = writer.count();
    const minutes = Math.max(1, Math.ceil(characters / 400));
    wordCount.textContent = characters ? `${characters} 字 · 约 ${minutes} 分钟` : "0 字";
  }

  function removeLocalDraft(key = localBackupKey) {
    try {
      localStorage.removeItem(key);
    } catch {
      // A local backup is best-effort and must never block editing.
    }
  }

  function readLocalDraft() {
    try {
      const stored = localStorage.getItem(localBackupKey);
      if (!stored) return null;
      const backup = JSON.parse(stored);
      const savedAt = Date.parse(backup?.savedAt || "");
      if (!backup?.post || !Number.isFinite(savedAt) || Date.now() - savedAt > LOCAL_DRAFT_MAX_AGE_MS) {
        removeLocalDraft();
        return null;
      }
      return backup;
    } catch {
      removeLocalDraft();
      return null;
    }
  }

  function writeLocalDraft() {
    window.clearTimeout(localBackupTimer);
    localBackupTimer = null;
    if (!isDirty()) {
      removeLocalDraft();
      localBackupSavedAt = 0;
      syncDirtyState();
      return;
    }
    try {
      const savedAt = new Date().toISOString();
      localStorage.setItem(localBackupKey, JSON.stringify({ savedAt, post: collectPost() }));
      localBackupSavedAt = Date.parse(savedAt);
      syncDirtyState();
    } catch {
      localBackupSavedAt = 0;
    }
  }

  function scheduleLocalDraft() {
    window.clearTimeout(localBackupTimer);
    localBackupTimer = window.setTimeout(writeLocalDraft, 400);
    queueDraft();
  }

  function hideLocalDraftNotice() {
    recoverableLocalDraft = null;
    localDraftNotice.classList.add("is-hidden");
  }

  function showLocalDraftNotice() {
    recoverableLocalDraft = readLocalDraft();
    if (!recoverableLocalDraft || JSON.stringify(recoverableLocalDraft.post) === snapshot()) return;
    localDraftTime.textContent = `${formatDate(recoverableLocalDraft.savedAt, true)} 保存在此浏览器，尚未提交到服务器。`;
    localDraftNotice.classList.remove("is-hidden");
  }

  function restoreLocalDraft() {
    const saved = recoverableLocalDraft?.post;
    if (!saved) return;
    titleInput.value = saved.title || "";
    slugInput.value = saved.slug || "";
    form.elements.date.value = saved.date || today();
    form.elements.tags.value = Array.isArray(saved.tags) ? saved.tags.join(", ") : "";
    form.querySelectorAll('input[name="categories"]').forEach((checkbox) => {
      checkbox.checked = Array.isArray(saved.categories) && saved.categories.includes(checkbox.value);
    });
    contentInput.value = saved.content || "";
    writer.reset();
    slugTouched = Boolean(slugInput.value);
    localBackupSavedAt = Date.parse(recoverableLocalDraft.savedAt) || Date.now();
    hideLocalDraftNotice();
    updatePreview();
    syncDirtyState();
    scheduleLocalDraft();
    toast("已恢复浏览器中的本地备份。");
    writer.focus();
  }

  function setEditorView(view) {
    if (!workspace || !["write", "split", "preview"].includes(view)) return;
    workspace.dataset.editorView = view;
    toolbar.hidden = view === "preview";
    if (toolbar.hidden) writer.cancelPaint();
    updatePreview();
    viewButtons.forEach((button) => {
      const active = button.dataset.editorView === view;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function revokeImagePreview() {
    if (!imagePreviewUrl) return;
    URL.revokeObjectURL(imagePreviewUrl);
    imagePreviewUrl = "";
  }

  function setImageError(message = "") {
    imageError.textContent = message;
    imageError.classList.toggle("is-hidden", !message);
  }

  function resetImageDialog() {
    uploadController?.abort();
    uploadController = null;
    uploadingImage = false;
    selectedImage = null;
    revokeImagePreview();
    imageForm.reset();
    imagePreview.classList.add("is-hidden");
    imageProgress.classList.add("is-hidden");
    imageProgressBar.value = 0;
    imageProgressLabel.textContent = "准备上传…";
    imageProgressValue.textContent = "";
    imageAltError.textContent = "";
    imageAltError.classList.add("is-hidden");
    setImageError();
    imageForm.querySelectorAll("button, input").forEach((element) => {
      element.disabled = false;
    });
    uploadImageButton.disabled = true;
  }

  function setImageUploadControls(disabled) {
    imageFileInput.disabled = disabled;
    imageAltInput.disabled = disabled;
    imageForm.querySelector("[data-choose-image]").disabled = disabled;
    imageForm.querySelector("[data-replace-image]").disabled = disabled;
    uploadImageButton.disabled = disabled || !selectedImage;
  }

  function closeImageDialog() {
    uploadController?.abort();
    if (imageDialog.open) imageDialog.close();
    resetImageDialog();
    writer.focus();
  }

  function openImageDialog() {
    if (saving || uploadingImage) return;
    resetImageDialog();
    imageDialog.showModal();
    window.setTimeout(() => imageForm.querySelector("[data-choose-image]")?.focus(), 0);
  }

  function selectImage(file) {
    setImageError();
    imageAltError.textContent = "";
    imageAltError.classList.add("is-hidden");
    if (!file) return;
    const looksLikeSvg = file.type === "image/svg+xml" || /\.svgz?$/i.test(file.name);
    if (looksLikeSvg || !allowedImageTypes.has(file.type)) {
      selectedImage = null;
      imageFileInput.value = "";
      uploadImageButton.disabled = true;
      setImageError("仅支持 PNG、JPEG、GIF 或 WebP 图片，不能上传 SVG。");
      return;
    }

    selectedImage = file;
    revokeImagePreview();
    imagePreviewUrl = URL.createObjectURL(file);
    imagePreviewImg.src = imagePreviewUrl;
    imagePreviewImg.alt = imageAltInput.value.trim() || "待上传图片预览";
    imageForm.querySelector("[data-image-file-name]").textContent = file.name;
    imageForm.querySelector("[data-image-file-meta]").textContent = `${formatFileSize(file.size)} · ${file.type}`;
    if (!imageAltInput.value.trim()) {
      imageAltInput.value = file.name.replace(/\.[^.]+$/, "").replaceAll(/[-_]+/g, " ").trim();
    }
    imagePreviewImg.alt = imageAltInput.value.trim() || "待上传图片预览";
    imagePreview.classList.remove("is-hidden");
    uploadImageButton.disabled = false;
    imageAltInput.focus();
    imageAltInput.select();
  }

  function setUploadProgress(value) {
    const progress = Number(value);
    imageProgress.classList.remove("is-hidden");
    if (!Number.isFinite(progress) || progress <= 0) {
      imageProgressBar.removeAttribute("value");
      imageProgressLabel.textContent = "正在上传图片…";
      imageProgressValue.textContent = "";
      return;
    }
    const normalized = Math.min(100, Math.max(0, Math.round(progress)));
    imageProgressBar.value = normalized;
    imageProgressLabel.textContent = normalized >= 100 ? "正在处理图片…" : "正在上传图片…";
    imageProgressValue.textContent = `${normalized}%`;
  }

  function insertImageMarkdown(url, alt) {
    const safeUrl = validateUploadedImageUrl(url);
    const safeAlt = String(alt || "")
      .replaceAll("\\", "\\\\")
      .replaceAll("]", "\\]")
      .replaceAll(/\s+/g, " ")
      .trim();
    const markdown = `![${safeAlt}](${safeUrl})`;
    if (workspace.dataset.editorView === "preview") setEditorView("write");
    writer.insertImage(markdown);
  }

  async function uploadImage(event) {
    event.preventDefault();
    if (uploadingImage || !selectedImage) return;
    const alt = imageAltInput.value.trim();
    if (!alt) {
      imageAltError.textContent = "请填写能说明图片内容的文字。";
      imageAltError.classList.remove("is-hidden");
      imageAltInput.focus();
      return;
    }

    uploadingImage = true;
    setImageError();
    imageAltError.textContent = "";
    imageAltError.classList.add("is-hidden");
    setImageUploadControls(true);
    uploadImageButton.innerHTML = '<span class="spinner spinner-light" aria-hidden="true"></span>正在上传';
    setUploadProgress(0);

    const controller = new AbortController();
    uploadController = controller;
    const abortUpload = () => controller.abort();
    signal.addEventListener("abort", abortUpload, { once: true });
    try {
      const result = await api.uploadImage(selectedImage, controller.signal, setUploadProgress);
      if (signal.aborted || controller.signal.aborted) return;
      const uploadedUrl = result?.url || extractImageUrl(result?.markdown);
      insertImageMarkdown(uploadedUrl, alt);
      toast("图片已上传并插入正文。");
      closeImageDialog();
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.payload?.code === "publish_pending") refreshPublishStatus?.();
      setImageError(error.message || "图片上传失败，请稍后重试。");
      toast(error.message || "图片上传失败，请稍后重试。", "error");
    } finally {
      signal.removeEventListener("abort", abortUpload);
      uploadingImage = false;
      if (uploadController === controller) uploadController = null;
      if (imageDialog.open) {
        setImageUploadControls(false);
        uploadImageButton.textContent = "上传并插入";
        if (imageProgressBar.value < 100) imageProgress.classList.add("is-hidden");
      }
    }
  }

  function clearErrors() {
    form.querySelectorAll(".input-error").forEach((element) => element.classList.remove("input-error"));
    form.querySelectorAll("[data-error-for]").forEach((element) => {
      element.textContent = "";
      element.classList.add("is-hidden");
    });
    alertBox.classList.add("is-hidden");
  }

  function showFieldError(field, message) {
    const error = form.querySelector(`[data-error-for="${field}"]`);
    if (error) {
      error.textContent = message;
      error.classList.remove("is-hidden");
    }
    if (settings.contains(error)) settings.open = true;
    if (field === "content" && workspace.dataset.editorView === "preview") setEditorView("write");
    form.elements[field]?.classList?.add("input-error");
  }

  function validate(payload) {
    clearErrors();
    let valid = true;
    if (!payload.title) {
      showFieldError("title", "请输入文章标题。");
      valid = false;
    }
    if (!payload.slug) {
      showFieldError("slug", "请输入文章 slug。");
      valid = false;
    } else if (payload.slug.length > 160 || !/^[\p{L}\p{N}_-]+$/u.test(payload.slug)) {
      showFieldError("slug", "Slug 最多 160 个字符，仅支持中文、字母、数字、下划线和中划线。");
      valid = false;
    } else if (new TextEncoder().encode(`${payload.slug}.md`).length > 255) {
      showFieldError("slug", "Slug 的 UTF-8 文件名过长，请缩短中文或其他多字节字符。");
      valid = false;
    }
    const parsedDate = new Date(`${payload.date}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)
      || Number.isNaN(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== payload.date
    ) {
      showFieldError("date", "请选择有效的发布日期。");
      valid = false;
    }
    if (!payload.categories.length) {
      showFieldError("categories", "请至少选择一个分类。");
      valid = false;
    }
    if (!payload.content.trim()) {
      showFieldError("content", "请输入文章正文。");
      valid = false;
    }
    return valid;
  }

  function setSavingState(active, asDraft = post.draft) {
    saving = active;
    writerHost.inert = active;
    toolbar.inert = active;
    if (active) clearDraftTimers();
    // Keep the form values available to FormData during an in-flight save.
    form.querySelectorAll("input, textarea, [data-restore-local-draft]").forEach((field) => {
      field.inert = active;
    });
    form.querySelectorAll("[data-save]").forEach((button) => {
      button.disabled = active;
    });
    form.querySelector("[data-insert-image]").disabled = active;
    if (active) {
      setLeaveGuard(() => false);
      window.clearTimeout(localBackupTimer);
      if (isDirty()) writeLocalDraft();
      saveState.textContent = asDraft ? "正在保存草稿…" : "正在保存并发布…";
    }
  }

  async function submitPost(payload) {
    try {
      const result = originalSlug
        ? await api.updatePost(originalSlug, payload, signal)
        : await api.createPost(payload, signal);
      return { savedPost: result.post || result, version: result.version, pending: false };
    } catch (error) {
      if (error.payload?.code !== "publish_pending") throw error;
      // The queue may contain this write or an earlier one. Only mark this
      // form saved if the server checkout already has the submitted content.
      const result = await api.post(payload.slug, signal).catch(() => null);
      if (signal.aborted) throw signal.reason;
      const savedPost = result?.post || result;
      if (!savedPost || savedPost.content?.trim() !== payload.content.trim()
          || !["slug", "title", "date", "draft", "categories", "tags"].every(
            (field) => JSON.stringify(savedPost[field]) === JSON.stringify(payload[field]),
          )) throw error;
      return { savedPost, pending: true };
    }
  }

  async function save(asDraft) {
    if (saving || document.querySelector("dialog[open]")) return;
    if (asDraft && post.draft === false) {
      const accepted = await confirm({
        title: "将文章转为草稿？",
        message: "保存后这篇文章会从博客前台下线，之后可再次发布。",
        confirmLabel: "转为草稿",
        danger: false,
      });
      if (!accepted) return;
    }
    const payload = collectPost();
    payload.draft = asDraft;
    if (!validate(payload)) {
      const reason = form.querySelector(".field-error:not(.is-hidden)")?.textContent;
      toast((asDraft ? "下线失败，" : "发布失败，") + (reason || "请检查文章信息。"), "error");
      const invalid = form.querySelector(".input-error, .field-error:not(.is-hidden)");
      invalid?.scrollIntoView({ block: "center" });
      const target = invalid?.matches("input, textarea") ? invalid : form.querySelector('[name="categories"]');
      if (invalid === contentInput) writer.focus();
      else target?.focus({ preventScroll: true });
      return;
    }
    if (originalSlug) payload.version = version;

    setSavingState(true, asDraft);
    try {
      if (draftRequest) await draftRequest;
      if (signal.aborted) return;
      if (draftVersion !== "new") {
        payload.workingCopy = { id: draftId, version: draftVersion };
      }
      const previousLocalBackupKey = localBackupKey;
      const { savedPost, version: savedVersion, pending } = await submitPost(payload);
      if (signal.aborted) return;
      if (savedPost.draftRetained) {
        toast("草稿在提交期间发生变化或未能清理，已保留供核对。", "error", 0);
      }
      version = savedVersion ?? savedPost.version ?? version;
      originalSlug = savedPost.slug || payload.slug;
      post = { ...post, ...payload, ...savedPost, draft: asDraft };
      baseline = snapshot();
      window.clearTimeout(localBackupTimer);
      localBackupTimer = null;
      removeLocalDraft(previousLocalBackupKey);
      localBackupKey = `${LOCAL_DRAFT_PREFIX}${originalSlug}`;
      removeLocalDraft(localBackupKey);
      localBackupSavedAt = 0;
      duplicatedTemplate = null;
      hideLocalDraftNotice();
      setLeaveGuard(null);
      if (pending) {
        toast("发布未完成，文章已保存在服务器。请点「重试推送」。", "error", 0);
        refreshPublishStatus?.();
      } else if (asDraft) {
        toast("已保存为草稿，下线请求已提交。");
      } else if (savedPost.commit === "no-change") {
        toast("保存成功，内容没有变化，无需重新发布。");
      } else {
        context.watchPublication(savedPost);
      }
      const nextUrl = `/admin/articles/edit/?slug=${encodeURIComponent(originalSlug)}`;
      await navigate(nextUrl, { replace: true, force: true, savedArticle: savedPost });
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.payload?.code === "slug_conflict") {
        showFieldError("slug", error.message);
        slugInput.focus();
      }
      const message = error.payload?.code === "version_conflict"
        ? "文章已被其他会话修改，请刷新页面后重新编辑。"
        : error.message;
      if (error.payload?.code === "publish_pending") refreshPublishStatus?.();
      alertBox.textContent = message;
      alertBox.classList.remove("is-hidden");
      toast((asDraft ? "下线失败，" : "发布失败，") + message, "error", 10000);
      syncDirtyState();
    } finally {
      setSavingState(false, asDraft);
      if (!signal.aborted) {
        syncDirtyState();
        if (isDirty() && !draftError) queueDraft();
      }
    }
  }

  function handleEditorShortcut(event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!document.querySelector("dialog[open]")) saveDraft(true);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === "Enter") {
      event.preventDefault();
      save(false);
    }
  }

  function retryDraftWhenOnline() {
    if (isDirty() && !saving) saveDraft();
  }

  function persistLocalDraftOnPageHide() {
    if (isDirty()) writeLocalDraft();
  }

  titleInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    if (workspace.dataset.editorView === "preview") setEditorView("write");
    writer.focus();
  });
  titleInput.addEventListener("input", () => {
    if (!slugTouched) slugInput.value = slugify(titleInput.value);
  });
  slugInput.addEventListener("input", () => {
    slugTouched = true;
  });
  form.addEventListener("input", (event) => {
    if (!event.target.name) return;
    if (event.target === contentInput) updatePreview();
    const error = form.querySelector(`[data-error-for="${event.target.name}"]`);
    error?.classList.add("is-hidden");
    event.target.classList.remove("input-error");
    localBackupSavedAt = 0;
    syncDirtyState();
    scheduleLocalDraft();
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  form.querySelector('[data-save="publish"]').addEventListener("click", () => save(false));
  form.querySelector('[data-save="draft"]').addEventListener("click", () => saveDraft(true));
  form.querySelector("[data-unpublish]")?.addEventListener("click", () => save(true));
  viewButtons.forEach((button) => {
    button.addEventListener("click", () => setEditorView(button.dataset.editorView));
  });
  container.querySelector("[data-restore-local-draft]").addEventListener("click", restoreLocalDraft);
  container.querySelector("[data-discard-local-draft]").addEventListener("click", () => {
    removeLocalDraft();
    hideLocalDraftNotice();
    toast("已忽略这份本地备份。");
  });
  form.querySelector("[data-insert-image]").addEventListener("click", openImageDialog);
  imageForm.querySelector("[data-choose-image]").addEventListener("click", () => imageFileInput.click());
  imageForm.querySelector("[data-replace-image]").addEventListener("click", () => imageFileInput.click());
  imageFileInput.addEventListener("change", () => selectImage(imageFileInput.files?.[0]));
  imageAltInput.addEventListener("input", () => {
    imagePreviewImg.alt = imageAltInput.value.trim() || "待上传图片预览";
    imageAltError.textContent = "";
    imageAltError.classList.add("is-hidden");
  });
  imageForm.addEventListener("submit", uploadImage);
  imageDialog.querySelectorAll("[data-close-image-dialog]").forEach((button) => {
    button.addEventListener("click", closeImageDialog);
  });
  imageDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeImageDialog();
  });
  window.addEventListener("keydown", handleEditorShortcut);
  window.addEventListener("pagehide", persistLocalDraftOnPageHide);
  window.addEventListener("online", retryDraftWhenOnline);

  baseline = duplicatedTemplate
    ? JSON.stringify({
      slug: "",
      title: "",
      date: today(),
      draft: true,
      tags: [],
      categories: [],
      content: "",
    })
    : snapshot();
  setEditorView("write");
  syncDirtyState();
  showLocalDraftNotice();
  if (duplicatedTemplate) scheduleLocalDraft();
  if (!editing && !recoverableLocalDraft && !window.matchMedia("(pointer: coarse)").matches) {
    titleInput.focus({ preventScroll: true });
  }

  return () => {
    if (isDirty()) writeLocalDraft();
    window.clearTimeout(localBackupTimer);
    clearDraftTimers();
    writer.destroy();
    window.removeEventListener("keydown", handleEditorShortcut);
    window.removeEventListener("pagehide", persistLocalDraftOnPageHide);
    window.removeEventListener("online", retryDraftWhenOnline);
    uploadController?.abort();
    revokeImagePreview();
  };
}

function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) return "未知大小";
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 ** 2).toFixed(1)} MB`;
}

function extractImageUrl(markdown) {
  const match = String(markdown || "").match(/^!\[[^\]]*\]\(([^)]+)\)$/);
  return match?.[1] || "";
}

function validateUploadedImageUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) throw new Error("上传接口没有返回图片地址。");
  const url = new URL(raw, window.location.origin);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("上传接口返回了无效的图片地址。");
  }
  return url.origin === window.location.origin
    ? `${url.pathname}${url.search}${url.hash}`
    : url.href;
}

function renderMarkdown(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const html = [];
  let paragraph = [];
  let list = [];
  let orderedList = [];
  let inCode = false;
  let code = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const flushLists = () => {
    if (list.length) {
      html.push(`<ul>${list.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</ul>`);
      list = [];
    }
    if (orderedList.length) {
      html.push(`<ol>${orderedList.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</ol>`);
      orderedList = [];
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        code = [];
        inCode = false;
      } else {
        flushParagraph();
        flushLists();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushLists();
      continue;
    }
    const alignment = alignedLine(line);
    if (alignment) {
      flushParagraph();
      flushLists();
      html.push(`<p class="fmt-${alignment[1]}">${inlineMarkdown(alignment[2])}</p>`);
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushLists();
      html.push(`<h${heading[1].length}>${inlineMarkdown(heading[2])}</h${heading[1].length}>`);
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      orderedList = [];
      list.push(bullet[1]);
      continue;
    }
    const ordered = line.match(/^\d+\.\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      list = [];
      orderedList.push(ordered[1]);
      continue;
    }
    const quote = line.match(/^>\s+(.+)$/);
    if (quote) {
      flushParagraph();
      flushLists();
      html.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`);
      continue;
    }
    paragraph.push(line.trim());
  }

  flushParagraph();
  flushLists();
  if (inCode) html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
  return html.join("\n") || '<p class="text-muted">正文预览会显示在这里。</p>';
}

function inlineMarkdown(value) {
  return renderFormatted(value, renderInlineText);
}

function renderInlineText(value) {
  const imageTokens = [];
  const withImageTokens = escapeHtml(value).replace(
    /!\[((?:\\.|[^\]])*)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g,
    (_, rawAlt, source) => {
      const token = `\uE000${imageTokens.length}\uE001`;
      const alt = rawAlt.replace(/\\([\\\]])/g, "$1");
      imageTokens.push(`<img src="${source}" alt="${alt}" loading="lazy" decoding="async">`);
      return token;
    },
  );
  return withImageTokens
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\uE000(\d+)\uE001/g, (_, index) => imageTokens[Number(index)] || "");
}
