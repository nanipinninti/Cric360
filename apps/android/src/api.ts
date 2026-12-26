// The live site by default. EXPO_PUBLIC_API_URL points a build elsewhere.
export const site = "https://cric360-omega.vercel.app";
export const base = process.env.EXPO_PUBLIC_API_URL ?? site;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // What is saved now, when somebody else changed it meanwhile.
    readonly changed?: unknown,
  ) {
    super(message);
  }
}
export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Can't reach Cric360. Check your connection.";

// Images come as a path on the same server, or as a file on this phone.
export const image = (path: string | null | undefined) =>
  path ? (path.startsWith("/") ? base + path : path) : undefined;

// Only these answers depend on who is asking. Every other request goes out
// without the account.
export const personal = (path: string) =>
  /^\/(session|feed|me|auth|quick|quick-squads|tournaments|auctions|admin|events|players\/[^/]+\/career)([/?]|$)/.test(
    path,
  );

export async function request<T>(
  path: string,
  {
    method = "GET",
    data,
    csrf,
    key,
    signal,
  }: {
    method?: string;
    data?: object;
    csrf?: string;
    // The server saves a repeated request with the same key only once.
    key?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  // A connection can hang without ever failing.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(
    stop,
    // A picture takes longer on a slow connection.
    data instanceof FormData ? 60_000 : 15_000,
  );
  signal?.addEventListener("abort", stop);
  if (signal?.aborted) stop();
  try {
    const response = await fetch(base + "/v1" + path, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
        ...(data && !(data instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body: data instanceof FormData ? data : data && JSON.stringify(data),
      credentials: method !== "GET" || personal(path) ? "include" : "omit",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        body?.error ?? "Cric360 is unavailable. Try again in a moment.",
        response.status,
        body?.changed,
      );
    if (body === null) throw new TypeError("Incomplete response");
    return body;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

// A photo only its owner may see. Pictures on the screen load without the
// account, so this one is read here.
export async function ownPhoto(path: string): Promise<string> {
  const response = await fetch(base + path, { credentials: "include" });
  if (!response.ok) throw new ApiError("Photo not found", response.status);
  const file = await response.blob();
  return new Promise((done, stop) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => stop(reader.error);
    reader.readAsDataURL(file);
  });
}
