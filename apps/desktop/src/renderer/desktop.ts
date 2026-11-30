import type { DesktopApi } from "../preload/api";

declare global {
  interface Window {
    testpulse: DesktopApi;
  }
}

/** API preload (`window.testpulse`); satu-satunya jalur renderer ke proses main. */
export const desktop: DesktopApi = window.testpulse;
