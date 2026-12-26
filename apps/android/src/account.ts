import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { ApiError, message, request } from "./api";
import { askGoogle, leaveGoogle, sameGoogle } from "./google";
import { journalPrefix, prefix } from "./saved";
import {
  openJournal,
  waiting,
  type Followed,
  type FollowKind,
  type Inbox,
  type Me,
  type Session,
} from "./shared";

type Owner = { id: string; name: string };
type State = {
  // Who uses this phone, also while there is no connection.
  owner: Owner | null;
  session?: Session;
  me?: Me;
  follows?: Followed[];
  inbox?: Inbox;
  // Why the newest account details are missing.
  error: string;
};
let state: State = { owner: null, error: "" };
const listeners = new Set<() => void>();
function put(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((tell) => tell());
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const now = () => state;
export const useAccount = () => useSyncExternalStore(subscribe, now, now);

// The session itself is a cookie that this code cannot read. The phone only
// remembers whose it is. No Google token is ever kept.
const place = "account";
let remembered = false;
export async function restore() {
  try {
    const owner = JSON.parse((await AsyncStorage.getItem(place)) ?? "null");
    if (!owner?.id) return;
    remembered = true;
    put({ owner });
  } catch {
    // Unreadable means signed out.
  }
}
async function forget() {
  const { owner } = state;
  remembered = false;
  latest++;
  put({
    owner: null,
    me: undefined,
    follows: undefined,
    inbox: undefined,
    error: "",
  });
  await AsyncStorage.removeItem(place).catch(() => {});
  if (!owner) return;
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  // Balls that never reached the server stay. Only this account can open them.
  const matches = await AsyncStorage.multiGet(
    keys.filter((k) => k.startsWith(journalPrefix + owner.id)),
  ).catch(() => []);
  await AsyncStorage.multiRemove([
    ...keys.filter((k) => k.startsWith(prefix + owner.id)),
    ...matches
      .filter(([k, raw]) => !waiting(openJournal(raw, k.split(":").at(-1)!)))
      .map(([k]) => k),
  ]).catch(() => {});
}

// Signing in, signing out and checking never overlap.
let queue: Promise<unknown> = Promise.resolve();
function alone<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}
// Answers from before a change of account, or older than another, are dropped.
let latest = 0;

async function adopt(session: Session) {
  const user = session.user;
  if (!user) {
    if (state.owner) await forget();
    put({ session });
    return;
  }
  if (state.owner && state.owner.id !== user.id) await forget();
  const owner = { id: user.id, name: user.name };
  remembered = true;
  put({ session, owner });
  await AsyncStorage.setItem(place, JSON.stringify(owner)).catch(() => {});
}
async function enter(path: string, data: object) {
  const { csrf } = await request<Session>("/session");
  await request("/auth" + path, { method: "POST", data, csrf });
  await adopt(await request<Session>("/session"));
}
// Also renews a session that ended.
export const check = () =>
  alone(async () => {
    const session = await request<Session>("/session");
    // The server ends a session after twelve hours. Google still knows the
    // account, so the person does not have to choose it again every day.
    if (!session.user && remembered && session.googleClientId) {
      try {
        const credential = await sameGoogle(session.googleClientId);
        if (credential) return await enter("/google", { credential });
      } catch (error) {
        // Without a connection nothing is known yet. Try again later.
        if (!(error instanceof ApiError) || error.status >= 500) throw error;
      }
    }
    await adopt(session);
  });

async function pull() {
  const id = state.owner?.id;
  if (!id) return;
  const n = ++latest;
  const [me, follows, inbox] = await Promise.all([
    request<Me>("/me"),
    request<Followed[]>("/me/follows"),
    request<Inbox>("/me/notifications"),
  ]);
  if (n === latest) put({ me, follows, inbox, error: "" });
}
let refreshing: Promise<void> | undefined;
// Asks who is signed in and reads what belongs to them.
export function refresh() {
  refreshing ??= (async () => {
    try {
      await check();
      await pull();
    } catch (error) {
      put({ error: message(error) });
    } finally {
      refreshing = undefined;
    }
  })();
  return refreshing;
}

// True once somebody is signed in. False when they closed Google's window.
export const signIn = async () => {
  const done = await alone(async () => {
    const { googleClientId } = await request<Session>("/session");
    if (!googleClientId) throw new Error("Google Sign-In is unavailable.");
    const credential = await askGoogle(googleClientId);
    if (!credential) return false;
    await enter("/google", { credential });
    return true;
  });
  if (done) void refresh();
  return done;
};
export const signInDemo = async (identity: string) => {
  await alone(() => enter("/demo", { identity }));
  void refresh();
};
export const signOut = () =>
  alone(async () => {
    const { csrf } = await request<Session>("/session");
    await request("/logout", { method: "POST", data: {}, csrf });
    await leaveGoogle();
    await forget();
  });

// Saves something, usually for the signed-in account. When the session has ended or
// changed in the meantime, it is renewed once for the same person.
export async function send<T>(
  path: string,
  method: string,
  data: object,
  key?: string,
): Promise<T> {
  const id = state.owner?.id;
  const attempt = () =>
    request<T>(path, { method, data, key, csrf: state.session?.csrf });
  if (!state.session) await check();
  try {
    if (id !== state.owner?.id) throw new ApiError("Sign in to continue", 401);
    return await attempt();
  } catch (error) {
    const ended =
      error instanceof ApiError &&
      (error.status === 401 || error.message.startsWith("Session changed"));
    if (!ended) throw error;
    await check();
    if (state.owner?.id !== id || (!id && error.status === 401)) throw error;
    return attempt();
  }
}
export async function saveProfile(data: object) {
  await send("/profile", "PUT", data);
  await pull().catch(() => {});
}
export async function savePhoto(photo: FormData | null) {
  await send("/profile/photo", photo ? "POST" : "DELETE", photo ?? {});
  await pull().catch(() => {});
}
// A read that was on its way is out of date now, so its answer is dropped and
// it is asked for again.
function overtake() {
  latest++;
  void refreshing?.then(refresh);
}
// Answers can arrive out of order. Take only the item each one is about.
export async function follow(kind: FollowKind, id: string, on: boolean) {
  const owner = state.owner?.id;
  const list = await send<Followed[]>("/me/follows", "PUT", {
    kind,
    id,
    follow: on,
  });
  if (state.owner?.id !== owner) return;
  overtake();
  // Pressed before the list was there. The answer has all of it.
  if (!state.follows) return put({ follows: list });
  const same = (f: Followed) => f.kind === kind && f.id === id;
  put({
    follows: [
      ...state.follows.filter((f) => !same(f)),
      ...list.filter(same),
    ].sort((a, b) => a.name.localeCompare(b.name)),
  });
}
export async function read(what: { ids: string[] } | { through: string }) {
  const owner = state.owner?.id;
  const inbox = await send<Inbox>("/me/notifications/read", "POST", what);
  if (state.owner?.id !== owner) return;
  overtake();
  put({ inbox });
}

// Once for the whole app: on opening it, on coming back, and every minute.
export function useAccountUpdates(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const run = (front: boolean) => {
      clearInterval(timer);
      timer = undefined;
      if (!front) return;
      void refresh();
      // Asks about the session again only when reading fails.
      timer = setInterval(() => void pull().catch(refresh), 60_000);
    };
    run(AppState.currentState !== "background");
    const listener = AppState.addEventListener("change", (s) =>
      run(s === "active"),
    );
    return () => {
      run(false);
      listener.remove();
    };
  }, [on]);
}
