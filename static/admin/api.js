const API_BASE = "/admin/api";

let csrfToken = "";
let unauthorizedHandler = null;

export class ApiError extends Error {
  constructor(message, status = 0, payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function clearCsrfToken() {
  csrfToken = "";
}

function captureCsrf(response, payload) {
  const token = response.headers.get("X-CSRF-Token") || payload?.csrfToken;
  if (typeof token === "string" && token) csrfToken = token;
}

async function request(path, options = {}) {
  const {
    method = "GET",
    body,
    signal,
    notifyUnauthorized = true,
  } = options;
  const upperMethod = method.toUpperCase();
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(upperMethod);
  const headers = new Headers(options.headers || {});

  headers.set("Accept", "application/json");
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (isWrite) headers.set("X-CSRF-Token", csrfToken);

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: upperMethod,
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("网络连接失败，请检查网络后重试。");
  }

  const contentType = response.headers.get("Content-Type") || "";
  let payload = null;
  if (response.status !== 204) {
    try {
      if (contentType.includes("application/json")) {
        payload = await response.json();
      } else {
        await response.text();
      }
    } catch {
      payload = null;
    }
  }
  captureCsrf(response, payload);

  if (!response.ok) {
    const error = new ApiError(payload?.error || `请求失败（${response.status}）`, response.status, payload);
    if (response.status === 401 && notifyUnauthorized && unauthorizedHandler) {
      unauthorizedHandler(error);
    }
    throw error;
  }
  return payload ?? {};
}

function reportUploadProgress(callback, value) {
  if (typeof callback !== "function") return;
  try {
    callback(value);
  } catch {
    // Upload progress is presentational and must not break the request.
  }
}

async function uploadImage(file, signal, onProgress) {
  if (!file || typeof file.name !== "string") {
    throw new ApiError("请选择要上传的图片。");
  }
  const form = new FormData();
  form.append("file", file, file.name);
  reportUploadProgress(onProgress, 0);

  let response;
  try {
    response = await fetch(`${API_BASE}/uploads/images`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: form,
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("图片上传失败，请检查网络后重试。");
  }

  const contentType = response.headers.get("Content-Type") || "";
  let payload = null;
  try {
    if (contentType.includes("application/json")) {
      payload = await response.json();
    } else {
      await response.text();
    }
  } catch {
    payload = null;
  }
  captureCsrf(response, payload);

  if (!response.ok) {
    const error = new ApiError(
      payload?.error || `图片上传失败（${response.status}）`,
      response.status,
      payload,
    );
    if (response.status === 401 && unauthorizedHandler) {
      unauthorizedHandler(error);
    }
    throw error;
  }
  reportUploadProgress(onProgress, 100);
  return payload ?? {};
}

export const api = {
  session(signal) {
    return request("/session", { signal, notifyUnauthorized: false });
  },
  login(credentials, signal) {
    return request("/login", {
      method: "POST",
      body: credentials,
      signal,
      notifyUnauthorized: false,
    });
  },
  logout(signal) {
    return request("/logout", { method: "POST", body: {}, signal });
  },
  publishStatus(signal) {
    return request("/publish/status", { signal });
  },
  publicationResult({ slug, version, commit }, signal) {
    const query = new URLSearchParams({ slug, version, commit });
    return request("/publish/result?" + query, { signal });
  },
  retryPublish(signal) {
    return request("/publish/retry", { method: "POST", body: {}, signal });
  },
  async posts(signal) {
    const [{ posts }, { drafts }] = await Promise.all([
      request("/posts", { signal }), request("/drafts", { signal }),
    ]);
    // "~" is outside the allowed post slug alphabet. Use it for private
    // editor links without confusing the public permalink or original post.
    const copies = drafts.map(draft => ({
      ...draft, targetSlug: draft.slug, slug: "~" + draft.draftId, version: draft.draftVersion,
    }));
    const edited = new Set(copies.map(copy => copy.originalSlug).filter(Boolean));
    // Show the latest working copy in place of a legacy, Git-backed draft.
    // A live article remains accessible alongside its unpublished revision.
    const originals = posts.filter(post => !post.draft || !edited.has(post.slug));
    return { posts: [...copies, ...originals] };
  },
  saveDraft(id, version, body, signal) {
    return request(`/drafts/${id}`, { method: "PUT", headers: { "If-Match": version }, body, signal });
  },
  deleteDraft(id, version, signal) {
    return request(`/drafts/${id}`, { method: "DELETE", headers: { "If-Match": version }, signal });
  },
  post(slug, signal) {
    if (slug.startsWith("~")) return request(`/drafts/${encodeURIComponent(slug.slice(1))}`, { signal });
    return request(`/posts/${encodeURIComponent(slug)}`, { signal });
  },
  createPost(post, signal) {
    return request("/posts", { method: "POST", body: post, signal });
  },
  updatePost(slug, post, signal) {
    return request(`/posts/${encodeURIComponent(slug)}`, {
      method: "PUT",
      body: post,
      signal,
    });
  },
  deletePost(slug, version, signal) {
    return request(`/posts/${encodeURIComponent(slug)}`, {
      method: "DELETE",
      headers: version !== undefined && version !== null
        ? { "If-Match": String(version) }
        : {},
      signal,
    });
  },
  categories(signal) {
    return request("/categories", { signal });
  },
  updateCategories(categories, version, signal) {
    return request("/categories", {
      method: "PUT",
      body: { categories, version },
      signal,
    });
  },
  stats(days, signal) {
    return request(`/stats?days=${encodeURIComponent(days)}`, { signal });
  },
  uploadImage(file, signal, onProgress) {
    return uploadImage(file, signal, onProgress);
  },
};
