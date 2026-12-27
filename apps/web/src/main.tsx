import { Tournaments } from "./Tournaments";
import { currentRoute, followLink, goTo, memberRoute } from "./routes";
import { Crash, Drawn, page } from "./Crash";
import { Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Navigation, Preferences } from "./Shell";
import { Action, Loading, Notice, Title } from "./ui";
import { QuickSetup, QuickMatch } from "./Quick";
import { rememberScorer, lastScorer } from "./quickSync";
import { Home } from "./Home";
import { StatsPage } from "./Stats";
import { EngageProvider } from "./Follow";
import { UpdatesPage } from "./Updates";
import { api, ApiError, type Session, type Me, type Mutate } from "./model";
import { Dashboard, Login, Organizer } from "./access";
import { Editor, Guests, PublicPlayer } from "./players";
import "@fontsource-variable/google-sans-flex/wdth.css";
import "./fonts.css";
import "../../../packages/design-tokens/colors.css";
import "./styles.css";
import "./interactions.css";
import { useTheme } from "./Theme";
import { Submission, Dialog, Actions, Button } from "./ui";

import "./buttons.css";
import "./controls.css";
import "./overlays.css";
import "./motion.css";
import "./site.css";
import "./home.css";
import "./nav.css";
import "./popups.css";
import "./largeText.css";
import { Footer } from "./identity";
import { usePageMotion } from "./motion";
import { usePageTitle } from "./pageTitle";
import { Skeleton } from "./ui";
import { startPace } from "./pace";
import { stopAsking, useGoogleAnswer, useGooglePrompt } from "./google";
const Showroom = page(() => import("./Showroom"));
const Auctions = page(() => import("./Auctions"));
function App() {
  const [route, navigate] = useState(currentRoute);
  const [session, setSession] = useState<Session>();
  const [me, setMe] = useState<Me>();
  const [revision, bump] = useState(0);
  const [sessionError, sessionFailure] = useState("");
  const [high, position] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);
  const guestKeys = useRef(new Map<string, string>());
  const [owner, setOwner] = useState<string | null>(null);
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [shellUnavailable, shellError] = useState(false);
  const user = session?.user;
  const matchRoute = /^(quick|card)\/([a-f0-9-]{36})$/.exec(route);
  const auctionRoute = /^(auction|projector)\/([a-f0-9-]{36})(\/join)?$/.exec(
    route,
  );
  const quickRoute = !!matchRoute || route === "quick";
  const before = useRef("");
  useEffect(() => {
    if (route !== "signin") before.current = route;
  }, [route]);
  // Pages with nothing to lose. Scoring, forms and live rooms are never
  // interrupted by a sign-in prompt.
  const browsing =
    ["home", "matches", "teams", "search", "tournaments", "auction"].includes(
      route,
    ) || /^(tournaments|stats|player)\//.test(route);
  useEffect(() => {
    if (!quickRoute || offline) return;
    if (!("serviceWorker" in navigator)) {
      shellError(true);
      return;
    }
    void navigator.serviceWorker
      .register("/sw.js")
      .then(() => shellError(false))
      .catch(() => shellError(true));
  }, [quickRoute, offline]);
  const events =
    me?.events.filter(
      (event) =>
        user?.admin ||
        me.roles.some((r) => r.eventId === event.id && r.role === "organizer"),
    ) || [];
  const guard = useRef(() => false);
  const [destination, leave] = useState<number | "logout" | null>(null);
  const bypass = useRef(false);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function unload(e: BeforeUnloadEvent) {
      if (guard.current()) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    // Keep the destination entry intact when a traversal needs confirmation.
    let index: number = history.state?.routeIndex ?? 0;
    history.replaceState({ ...history.state, routeIndex: index }, "");
    let restoring = 0;
    function change() {
      const next: number = history.state?.routeIndex ?? index + 1;
      if (history.state?.routeIndex == null)
        history.replaceState({ ...history.state, routeIndex: next }, "");
      if (restoring && next === index) {
        leave(restoring);
        restoring = 0;
        return;
      }
      if (!bypass.current && guard.current() && next !== index) {
        restoring = next - index;
        history.go(-restoring);
        return;
      }
      index = next;
      bypass.current = false;
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
      // At once, so the page never lags behind its address.
      flushSync(() => {
        leave(null);
        navigate(currentRoute());
        notify("");
        fail("");
      });
    }
    function invalidate() {
      leave(null);
      generation.current++;
      guestKeys.current.clear();
      setSession(undefined);
      setMe(undefined);
      notify("");
      fail("");
      bump((v) => v + 1);
    }
    function storage(e: StorageEvent) {
      if (e.key === "cric-account") invalidate();
    }
    function resume() {
      if (document.visibilityState === "visible") bump((v) => v + 1);
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) invalidate();
    }
    addEventListener("storage", storage);
    addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", resume);
    function network() {
      if (navigator.onLine) resume();
      setOffline(!navigator.onLine);
    }
    addEventListener("beforeunload", unload);
    addEventListener("popstate", change);
    addEventListener("cric:navigate", change);
    document.addEventListener("click", followLink);
    addEventListener("online", network);
    addEventListener("offline", network);
    return () => {
      removeEventListener("storage", storage);
      removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", resume);
      removeEventListener("beforeunload", unload);
      removeEventListener("popstate", change);
      removeEventListener("cric:navigate", change);
      document.removeEventListener("click", followLink);
      removeEventListener("online", network);
      removeEventListener("offline", network);
    };
  }, []);
  useEffect(() => {
    const epoch = generation.current;
    let current = true;
    async function load() {
      // A server that never answers must end in a message, not a frozen page.
      const wait = AbortSignal.timeout(12000);
      const get = <T,>(path: string) =>
        api<T>(path, "GET", undefined, "", undefined, wait);
      const next = await get<Session>("/session");
      if (
        current &&
        epoch === generation.current &&
        session?.user &&
        next.user?.id !== session.user.id
      ) {
        setMe(undefined);
        setSession(undefined);
        guestKeys.current.clear();
      }
      const account = next.user ? await get<Me>("/me") : undefined;
      if (current && epoch === generation.current) {
        rememberScorer(next.user?.id);
        sessionFailure("");
        setSession(next);
        setMe(account);
      }
    }
    load().catch((err) => {
      if (current && epoch === generation.current) {
        if (err instanceof ApiError && [401, 403].includes(err.status)) {
          setSession(undefined);
          setMe(undefined);
        }
        sessionFailure(
          "Could not load your session. Check the server and try again.",
        );
      }
    });
    return () => {
      current = false;
    };
  }, [revision, route]);
  // The first screen in index.html stands in until there is something to show.
  useEffect(() => {
    if (session || sessionError) document.getElementById("first")?.remove();
  }, [session, sessionError]);
  // Networks can return without an "online" event. Until the session loads, a
  // scorer's saved deliveries wait on this device, so keep asking.
  useEffect(() => {
    if (!sessionError) return;
    const timer = setInterval(() => {
      setOffline(!navigator.onLine);
      if (navigator.onLine && !document.hidden) bump((v) => v + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, [sessionError]);
  const save: Mutate = async (path, data, method = "POST", success = "") => {
    if (!session || pending.current) return false;
    if (path === "/logout" && !bypass.current && guard.current()) {
      leave("logout");
      return false;
    }
    setOwner(
      document.activeElement
        ?.closest("dialog")
        ?.getAttribute("aria-labelledby") ?? null,
    );
    if (sessionError && path !== "/logout") {
      notify("");
      fail("Changes not saved. Refresh your session, then save again.");
      return false;
    }
    const action = document.activeElement;
    position(!!action && action.getBoundingClientRect().top > innerHeight / 2);
    if (action instanceof HTMLButtonElement)
      action.setAttribute("aria-busy", "true");
    pending.current = true;
    setBusy(true);
    fail("");
    notify("");
    try {
      const guest = method === "POST" && path.endsWith("/guests");
      const fingerprint = JSON.stringify([user?.id, path, data]);
      if (guest && !guestKeys.current.has(fingerprint))
        guestKeys.current.set(fingerprint, crypto.randomUUID());
      await api(
        path,
        method,
        data,
        session.csrf,
        guestKeys.current.get(fingerprint),
      );
      guestKeys.current.delete(fingerprint);
      if (path === "/logout" || path.startsWith("/auth/")) {
        generation.current++;
        guestKeys.current.clear();
        setMe(undefined);
        setSession(undefined);
        try {
          rememberScorer();
          localStorage.setItem("cric-account", crypto.randomUUID());
        } catch {
          /* Session refresh still runs on tab focus. */
        }
        if (path !== "/logout" && auctionRoute)
          goTo("auction/" + auctionRoute[2]);
        // Someone who signs in to register returns to the form.
        else if (route === "signin" && before.current.startsWith("register/"))
          goTo(before.current);
        // Signing in from a prompt keeps the page the visitor is reading.
        else if (path === "/logout" || !(quickRoute || browsing)) goTo("home");
        if (path === "/logout") stopAsking();
      }
      notify(success);
      bump((v) => v + 1);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession(undefined);
        setMe(undefined);
        guestKeys.current.clear();
      }
      if (err instanceof ApiError && [401, 403, 409].includes(err.status))
        bump((v) => v + 1);
      fail(
        err instanceof ApiError
          ? err.message
          : "Connection lost. Check your changes before retrying.",
      );
      return false;
    } finally {
      action?.removeAttribute("aria-busy");
      pending.current = false;
      setBusy(false);
    }
  };

  const appearance = useTheme();
  useGoogleAnswer((credential) => void save("/auth/google", { credential }));
  useGooglePrompt(
    session && !user && browsing && !offline && session.googleClientId,
  );
  usePageMotion(route);
  usePageTitle(route);
  if (
    route === "showroom" &&
    session?.demo &&
    ["localhost", "127.0.0.1"].includes(location.hostname)
  )
    return (
      <Suspense fallback={<Skeleton label="Opening showroom…" />}>
        <Showroom appearance={appearance} />
      </Suspense>
    );
  function content() {
    const actor = user?.id ?? (!session && offline ? lastScorer() : null);
    if (matchRoute && (matchRoute[1] === "card" || actor))
      return (
        <QuickMatch
          key={route + actor}
          id={matchRoute[2]}
          actor={actor}
          session={session}
          card={matchRoute[1] === "card"}
          offline={offline}
        />
      );
    if (route === "quick" && session?.user)
      return <QuickSetup session={session} />;
    if (!session)
      return sessionError || error ? null : (
        <Skeleton label="Loading Cric360…" />
      );
    if (
      /^(tournaments|(register|people|tournaments)\/[a-f0-9-]{36}|people\/[a-f0-9-]{36}\/(categories|teams))$/.test(
        route,
      )
    )
      return (
        <Tournaments key={route + actor} session={session} route={route} />
      );
    if (/^stats\/[a-f0-9-]{36}$/.test(route))
      return (
        <StatsPage key={route + actor} id={route.slice(6)} session={session} />
      );
    if (["home", "matches", "teams", "search"].includes(route))
      return <Home session={session} me={me} route={route} />;
    if (auctionRoute?.[3] && !user)
      return <Login session={session} save={save} />;
    if (route === "auction" || auctionRoute)
      return (
        <Suspense fallback={<Skeleton label="Opening auction…" />}>
          <Auctions
            key={route + actor}
            session={session}
            id={auctionRoute?.[2]}
            projector={auctionRoute?.[1] === "projector"}
          />
        </Suspense>
      );
    if (route.startsWith("player/"))
      return (
        <PublicPlayer
          key={route + actor}
          id={route.slice(7)}
          session={session}
          me={me}
        />
      );
    if (!memberRoute(route) && !matchRoute)
      return (
        <>
          <Title label="Cric360" title="This page does not exist" />
          <Actions>
            <Action to="home">Back home</Action>
          </Actions>
        </>
      );
    if (!user || !me) return <Login session={session} save={save} />;
    if (route === "account" || route === "settings" || route === "signin")
      return <Preferences {...{ session, me, appearance, save, route }} />;
    if (route === "updates") return <UpdatesPage session={session} />;
    if (route === "admin")
      return user.admin ? (
        <Dashboard save={save} revision={revision} id={user.id} />
      ) : (
        <Notice tone="error">Super Admin access required.</Notice>
      );
    if (route === "organizer") return <Organizer me={me} save={save} />;
    if (
      route.startsWith("guests/") &&
      !events.some((e) => route === "guests/" + e.id)
    )
      return <Notice tone="error">Event unavailable or access denied.</Notice>;
    if (route === "guests" || route.startsWith("guests/"))
      return (
        <Guests
          key={route + events.map((e) => e.id).join()}
          events={[...events].sort(
            (a, b) =>
              Number(route.endsWith(b.id)) - Number(route.endsWith(a.id)),
          )}
          save={save}
          revision={revision}
        />
      );
    // Only photo, profile and privacy are left.
    return (
      <Editor
        guard={guard}
        key={route + user.id + String(Boolean(me.profile))}
        route={route}
        name={user.name}
        profile={me.profile}
        save={save}
        id={user.id}
      />
    );
  }
  return (
    <EngageProvider session={session}>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <Submission.Provider
        value={{ busy, error, owner, clear: () => fail("") }}
      >
        {destination && user && (
          <Dialog title="Discard profile changes?" onClose={() => leave(null)}>
            <p>
              Your edits have not been saved.
              {destination === "logout" &&
                " Discarding will also sign you out."}
            </p>
            <Actions>
              <Button
                disabled={busy}
                onClick={() => {
                  if (destination === "logout") fail("");
                  leave(null);
                }}
              >
                Keep editing
              </Button>
              <Button
                tone="danger"
                disabled={busy}
                onClick={() => {
                  bypass.current = true;
                  if (destination === "logout") {
                    void save("/logout", {}).finally(() => {
                      bypass.current = false;
                    });
                    return;
                  } else history.go(destination);
                  leave(null);
                }}
              >
                Discard changes
              </Button>
            </Actions>
          </Dialog>
        )}
        {auctionRoute?.[1] !== "projector" && (
          <Navigation
            offlineDraft={offline && matchRoute?.[1] === "quick"}
            {...{ session, me, route, save, busy, appearance }}
          />
        )}
        <main
          id="content"
          ref={main}
          tabIndex={-1}
          data-home={route === "home" || undefined}
        >
          {quickRoute && shellUnavailable && (
            <Notice tone="error">
              Offline restart unavailable. Keep this tab open.
            </Notice>
          )}
          {offline && !matchRoute && !auctionRoute && (
            <Notice tone="error">Offline · Reconnect to save changes.</Notice>
          )}
          {sessionError && !(offline && matchRoute) && (
            <Notice tone="error">
              {sessionError}{" "}
              <button
                className="text"
                onClick={() => {
                  fail("");
                  bump((v) => v + 1);
                }}
              >
                Refresh
              </button>
            </Notice>
          )}
          {(message || (!owner && (busy || error))) && (
            <div className={"feedback" + (high ? " high" : "")}>
              {busy ? (
                <Loading>Saving…</Loading>
              ) : error ? (
                <Notice tone="error">
                  {error}
                  <button
                    type="button"
                    className="text"
                    onClick={() => fail("")}
                  >
                    Dismiss
                  </button>
                </Notice>
              ) : (
                message && <Notice tone="success">{message}</Notice>
              )}
            </div>
          )}
          <fieldset
            className="appBody"
            aria-busy={busy}
            onBeforeInputCapture={(e) => {
              if (busy) e.preventDefault();
            }}
            onClickCapture={(e) => {
              if (
                busy &&
                (e.target as Element).closest(
                  "button,input,select,textarea,label",
                )
              ) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            key={user?.id || "anonymous"}
          >
            <Crash route={route}>
              <Drawn draw={content} />
            </Crash>
          </fieldset>
        </main>
        {auctionRoute?.[1] !== "projector" && <Footer signedIn={!!user} />}
      </Submission.Provider>
    </EngageProvider>
  );
}
startPace();
createRoot(document.getElementById("root")!).render(
  <Crash>
    <App />
  </Crash>,
);
