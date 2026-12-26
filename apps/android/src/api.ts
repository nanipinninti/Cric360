// The live site by default. EXPO_PUBLIC_API_URL points a build elsewhere.
export const site = "https://cric360-omega.vercel.app";
export const base = process.env.EXPO_PUBLIC_API_URL ?? site;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Can't reach Cric360. Check your connection.";

// Images come as a path on the same server.
export const image = (path: string | null | undefined) =>
  path ? base + path : undefined;

// Only these answers depend on who is asking. Every other request goes out
// without the account.
const personal = (path: string) =>
  path === "/session" || path === "/feed" || /^\/(me|auth)(\/|$)/.test(path);

export async function request<T>(
  path: string,
  {
    method = "GET",
    data,
    csrf,
    signal,
  }: {
    method?: string;
    data?: object;
    csrf?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  // A connection can hang without ever failing.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, 15_000);
  signal?.addEventListener("abort", stop);
  if (signal?.aborted) stop();
  try {
    const response = await fetch(base + "/v1" + path, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data && JSON.stringify(data),
      credentials: method !== "GET" || personal(path) ? "include" : "omit",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        body?.error ?? "Cric360 is unavailable. Try again in a moment.",
        response.status,
      );
    if (body === null) throw new TypeError("Incomplete response");
    return body;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
