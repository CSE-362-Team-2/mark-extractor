const TOKEN_KEY = "result-desk-token";

let onUnauthorized = () => {};

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

// AuthProvider registers what happens when the session is no longer valid.
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};

// `status` is 0 when the server could not be reached.
export class ApiError extends Error {
  constructor(message, status, errCode) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errCode = errCode;
  }
}

async function request(path, { method = "GET", body, signal } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  // FormData sets its own Content-Type, including the multipart boundary.
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined || isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    // Ignore a late 401 that belongs to a session that has already ended.
    if (response.status === 401 && token && token === getToken()) onUnauthorized();
    throw new ApiError(
      data?.errMsg || "The request could not be completed.",
      response.status,
      data?.errCode,
    );
  }
  return response;
}

// JSON request. `body` may be a plain object or FormData.
export async function api(path, options) {
  const response = await request(path, options);
  return response.status === 204 ? null : response.json();
}

// For images and downloads: <img> and links cannot send the JWT themselves.
// Show the result with URL.createObjectURL() and revoke the URL afterwards.
export async function apiBlob(path, options) {
  const response = await request(path, options);
  return response.blob();
}
