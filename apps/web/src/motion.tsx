import { useLayoutEffect, useRef } from "react";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// Animate only the incoming route. Keeping the same React tree protects draft
// values and focus, and avoids keeping a previous account's content on screen.
export function usePageMotion(route: string) {
  const previous = useRef(route);
  useLayoutEffect(() => {
    if (route === previous.current) return;
    previous.current = route;
    const body = document.querySelector(".appBody");
    if (!body || reduced.matches) return;
    const animation = body.animate([{ opacity: 0.72 }, { opacity: 1 }], {
      duration: 210,
      easing: "cubic-bezier(.16,1,.3,1)",
    });
    const cancel = () => animation.cancel();
    reduced.addEventListener("change", cancel);
    return () => {
      cancel();
      reduced.removeEventListener("change", cancel);
    };
  }, [route]);
}

// React unmounts the dialog synchronously. Only fade its decorative shade,
// so focus, scroll and pointer input return immediately to the underlying page.
export function exitOverlay(dialog: HTMLDialogElement) {
  if (!dialog.open || reduced.matches || !document.hasFocus()) return;
  const opacity = getComputedStyle(dialog, "::backdrop").opacity;
  document.querySelector(".departingShade")?.remove();
  const shade = document.createElement("div");
  shade.className = "departingShade";
  shade.setAttribute("aria-hidden", "true");
  document.body.append(shade);
  const fade = shade.animate([{ opacity }, { opacity: 0 }], {
    duration: 145,
    easing: "ease-out",
  });
  fade.onfinish = fade.oncancel = () => shade.remove();
}
