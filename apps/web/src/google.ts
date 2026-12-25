import { useEffect, useRef } from "react";

type Answer = (credential: string) => void;
type Identity = {
  initialize: (options: {
    client_id: string;
    callback: (r: { credential: string }) => void;
    auto_select: boolean;
    use_fedcm_for_prompt: boolean;
    context: string;
  }) => void;
  renderButton: (target: HTMLElement, options: object) => void;
  prompt: () => void;
  cancel: () => void;
};
type GoogleWindow = Window & { google?: { accounts: { id: Identity } } };

// Google accepts one setup per page, so the button and the prompt share it.
let loading: { client: string; ready: Promise<Identity> } | undefined;
let answer: Answer = () => {};
export function loadGoogle(client: string) {
  // The server may have changed its Google client since this page was opened.
  if (loading?.client === client) return loading.ready;
  const script = document.createElement("script");
  const ready = new Promise<Identity>((done, stop) => {
    // A connection can hang without ever reporting an error.
    const timer = setTimeout(() => stop(new Error("Google timed out")), 12000);
    script.src = "https://accounts.google.com/gsi/client";
    script.onerror = () => stop(new Error("Google could not load"));
    script.onload = () => {
      clearTimeout(timer);
      // A newer client took over while this one was loading.
      if (loading !== mine) return stop(new Error("Replaced"));
      try {
        const id = (window as GoogleWindow).google!.accounts.id;
        id.initialize({
          client_id: client,
          callback: (r) => answer(r.credential),
          // People always choose. Nobody is signed in without a tap.
          auto_select: false,
          use_fedcm_for_prompt: true,
          context: "signin",
        });
        done(id);
      } catch (error) {
        stop(error);
      }
    };
    document.head.append(script);
  });
  const mine = { client, ready };
  loading = mine;
  // Let the next attempt start again instead of repeating this failure.
  ready.catch(() => {
    script.onload = null;
    script.remove();
    if (loading === mine) loading = undefined;
  });
  return ready;
}
export function useGoogleAnswer(save: Answer) {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    answer = (credential) => latest.current(credential);
  }, []);
}

// Someone who has just signed out should not be asked straight back in.
const key = "cric-ask";
let quiet = false;
export function stopAsking() {
  quiet = true;
  try {
    sessionStorage.setItem(key, "off");
  } catch {
    // Without storage this lasts until the page is reloaded.
  }
}
function mayAsk() {
  if (quiet) return false;
  try {
    return sessionStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}
// Offer the Google account already in this browser. Google decides whether to
// show it, and waits longer each time somebody closes it.
export function useGooglePrompt(client?: string | null | false) {
  useEffect(() => {
    if (!client || !mayAsk()) return;
    let live = true;
    let id: Identity | undefined;
    // The page comes first, above all on a slow phone.
    const timer = setTimeout(() => {
      loadGoogle(client)
        .then((google) => {
          if (!live) return;
          id = google;
          id.prompt();
        })
        // The Sign in page explains a failure. Nobody asked for this one.
        .catch(() => {});
    }, 1500);
    return () => {
      live = false;
      clearTimeout(timer);
      id?.cancel();
    };
  }, [client]);
}
