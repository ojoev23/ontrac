export class SnapTradeRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function snaptradeRequest<T>(action?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/snaptrade", {
    cache: "no-store", signal,
    ...(action && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) }),
  });
  const data = await response.json();
  if (!response.ok) throw new SnapTradeRequestError(response.status, data.error || "The request failed. Try again.");
  return data as T;
}
