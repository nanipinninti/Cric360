// Hears about changes in an auction room at once. It only says that something
// changed. While it is not live, the page keeps asking the server by itself.
export function watchRoom(
  id: string,
  changed: () => void,
  // Nothing was heard for too long, so what is shown may be old.
  silent: () => void,
) {
  let socket: WebSocket | undefined,
    live = false,
    failures = 0,
    stopped = false;
  let retry: ReturnType<typeof setTimeout>,
    watchdog: ReturnType<typeof setTimeout>;
  function drop() {
    clearTimeout(retry);
    clearTimeout(watchdog);
    live = false;
    const old = socket;
    socket = undefined;
    old?.close();
  }
  function open() {
    drop();
    if (stopped || document.hidden || !navigator.onLine) return;
    const mine = new WebSocket(
      location.origin.replace(/^http/, "ws") + "/v1/auctions/" + id + "/live",
    );
    socket = mine;
    const again = (soon: boolean) => {
      if (socket !== mine) return;
      drop();
      // Wait longer after each failure, and never all at the same moment.
      const wait = soon ? 200 : Math.min(60_000, 1000 * 2 ** failures++);
      retry = setTimeout(open, wait * (0.5 + Math.random()));
    };
    // The server speaks every five seconds. Silence means it is out of reach.
    const listen = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        const lost = live;
        again(false);
        if (lost) silent();
      }, 8000);
    };
    listen();
    mine.onmessage = ({ data }) => {
      if (socket !== mine) return;
      listen();
      if (data === "ready") {
        live = true;
        failures = 0;
      }
      if (data !== "beat") changed();
    };
    // 1012 is a planned restart of the connection.
    mine.onclose = (e) => again(e.code === 1012);
  }
  open();
  document.addEventListener("visibilitychange", open);
  window.addEventListener("online", open);
  window.addEventListener("offline", open);
  return {
    live: () => live,
    stop() {
      stopped = true;
      drop();
      document.removeEventListener("visibilitychange", open);
      window.removeEventListener("online", open);
      window.removeEventListener("offline", open);
    },
  };
}
