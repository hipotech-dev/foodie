export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export async function api<T>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const form = opts.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: opts.method ?? 'GET', signal: AbortSignal.timeout(20_000),
      headers: { 'x-requested-with': 'platepack', ...(opts.body && !form ? { 'content-type': 'application/json' } : {}), ...opts.headers },
      body: opts.body ? (form ? (opts.body as FormData) : JSON.stringify(opts.body)) : undefined,
    });
  } catch { throw new ApiError(0, 'NETWORK', 'Cannot reach the kitchen. Check your connection and try again.'); }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Something went wrong');
  return json.data as T;
}
