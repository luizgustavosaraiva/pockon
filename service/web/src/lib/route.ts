// The dashboard's addresses. A handful of screens with no parameters: the browser's own history is enough.
import { useSyncExternalStore } from "react";

const changed = "pockon:route";
const listen = (fn: () => void) => {
  window.addEventListener("popstate", fn);
  window.addEventListener(changed, fn);
  return () => {
    window.removeEventListener("popstate", fn);
    window.removeEventListener(changed, fn);
  };
};
export const usePath = () => useSyncExternalStore(listen, () => window.location.pathname);

export function go(path: string) {
  if (path !== window.location.pathname) window.history.pushState(null, "", path);
  window.dispatchEvent(new Event(changed));
  window.scrollTo(0, 0);
}
