// Opening or closing a dialog puts something else under the finger. Ignore
// repeated taps at the same spot so they cannot confirm a review, dismiss it or
// follow a link. Each repeat restarts the wait. Keyboard clicks have no detail.
const quiet = 500;
let last: MouseEvent | undefined;
window.addEventListener("click", (event) => (last = event), true);

export function ignoreRepeatTap() {
  const tap = last;
  // A form submission follows its click, so look back a moment.
  if (!tap?.detail || performance.now() - tap.timeStamp > 250) return;
  const { clientX, clientY } = tap;
  const release = () => window.removeEventListener("click", stop, true);
  let timer = setTimeout(release, quiet);
  function stop(next: MouseEvent) {
    if (
      !next.detail ||
      Math.hypot(next.clientX - clientX, next.clientY - clientY) >= 30
    )
      return;
    next.preventDefault();
    next.stopImmediatePropagation();
    clearTimeout(timer);
    timer = setTimeout(release, quiet);
  }
  window.addEventListener("click", stop, true);
}
