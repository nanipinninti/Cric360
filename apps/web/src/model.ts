import type { components } from "../../../packages/contracts/src/index";
export type User = components["schemas"]["User"];
export type Session = components["schemas"]["Session"];
export type Role = components["schemas"]["Role"];
export type Tournament = components["schemas"]["Tournament"];
export type Photo = components["schemas"]["Photo"];
export type Profile = components["schemas"]["Profile"];
export type PublicProfile = components["schemas"]["PublicProfile"];
export type Application = components["schemas"]["Application"];
export type Me = components["schemas"]["Me"];
export type Admin = components["schemas"]["Admin"];
export type Guest = components["schemas"]["Guest"];
export type Mutate = (
  path: string,
  data: object,
  method?: string,
  message?: string,
) => Promise<boolean>;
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
export async function api<T>(
  path: string,
  method = "GET",
  data?: object,
  csrf = "",
  key?: string,
  signal?: AbortSignal,
  credentials: RequestCredentials = "same-origin",
): Promise<T> {
  const response = await fetch("/v1" + path, {
    method,
    cache: "no-store",
    signal,
    credentials,
    headers: {
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      ...(data && !(data instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
  const result = await response.json().catch(() => {
    // The connection dropped partway. The outcome is unknown, not empty.
    if (response.ok) throw new TypeError("Incomplete response");
    return null;
  });
  if (!response.ok)
    throw new ApiError(
      result?.error || "Service unavailable. Please try again.",
      response.status,
      result?.changed,
    );
  return result;
}
