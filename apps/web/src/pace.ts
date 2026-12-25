// Some phones cannot keep background motion and glass blur smooth. They get the
// same picture standing still. The choice lasts until the tab closes.
const key = "cric-pace";
const slowFrame = 28;
type Hints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};
const remembered = () => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
function settle(pace: "full" | "lite") {
  document.documentElement.toggleAttribute("data-lite", pace === "lite");
  try {
    sessionStorage.setItem(key, pace);
  } catch {
    // Private windows may refuse storage. The page still has its pace.
  }
}
export function startPace() {
  const known = remembered();
  const { deviceMemory, hardwareConcurrency, connection } = navigator as Hints;
  if (known === "full" || known === "lite") settle(known);
  else if (
    connection?.saveData ||
    (deviceMemory ?? 8) <= 2 ||
    (hardwareConcurrency || 8) <= 2
  )
    settle("lite");
}
// Time real frames once the opening has finished. Call while motion is running.
export function measurePace() {
  if (remembered() || document.documentElement.hasAttribute("data-lite"))
    return () => {};
  let frame = 0;
  const gaps: number[] = [];
  let last = 0;
  const tick = (now: number) => {
    // A hidden tab is slowed by the browser, so start again when it returns.
    if (document.hidden) gaps.length = last = 0;
    else {
      if (last) gaps.push(now - last);
      last = now;
    }
    if (gaps.length < 45) frame = requestAnimationFrame(tick);
    else {
      gaps.sort((a, b) => a - b);
      settle(gaps[22] > slowFrame ? "lite" : "full");
    }
  };
  const timer = setTimeout(() => (frame = requestAnimationFrame(tick)), 2200);
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}
