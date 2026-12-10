const API_ROOT = '/api/v1';

export class ApiError extends Error {
  constructor(code, status, requestId, fields = {}) {
    super(code || 'REQUEST_FAILED');
    this.name = 'ApiError';
    this.code = code || 'REQUEST_FAILED';
    this.status = status;
    this.requestId = requestId;
    this.fields = fields;
  }
}

function createRequestIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  throw new Error('SECURE_UUID_UNAVAILABLE');
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, rawBody, idempotent = false, headers = {}, signal } = options;
  const requestHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (idempotent) requestHeaders['Idempotency-Key'] = createRequestIdempotencyKey();

  let response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      method,
      credentials: 'same-origin',
      headers: requestHeaders,
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('SERVICE_UNAVAILABLE', 0);
  }

  if (response.status === 204) return null;
  const raw = await response.text();
  let payload = null;
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new ApiError('INVALID_SERVER_RESPONSE', response.status);
    }
  }

  if (!response.ok) {
    const error = payload?.error || {};
    throw new ApiError(error.code, response.status, error.requestId, error.fields);
  }
  return payload;
}

export function collectionItems(payload) {
  if (Array.isArray(payload)) return payload;
  return payload?.items || payload?.results || payload?.data || [];
}

export function nextCursor(payload) {
  return payload?.nextCursor || null;
}

export function apiErrorCode(error) {
  if (error instanceof ApiError) return error.code;
  return error?.message || 'REQUEST_FAILED';
}
