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

export async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(base + "/v1" + path, {
    signal,
    headers: { Accept: "application/json" },
    // This part of the app only reads public pages.
    credentials: "omit",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(
      body?.error ?? "Cric360 is unavailable. Try again in a moment.",
      response.status,
    );
  if (body === null) throw new TypeError("Incomplete response");
  return body;
}
