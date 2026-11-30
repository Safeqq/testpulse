import type { FeedEventDto, FeedPageDto } from "@testpulse/shared";

export type FeedEvent = FeedEventDto;
export type FeedPage = FeedPageDto;
export type FeedResult = { kind: "ok"; page: FeedPage } | { kind: "unauthorized" } | { kind: "error" };

const MAX_DELAY_SECONDS = 900;
const DEDUP_SIZE = 500;

/** Jeda polling berikutnya: interval pengguna, berlipat dua per galat beruntun, paling lama 15 menit. */
export function nextDelayMs(pollSeconds: number, consecutiveFailures: number): number {
  return Math.min(pollSeconds * 2 ** consecutiveFailures, MAX_DELAY_SECONDS) * 1000;
}

export interface PollerDeps {
  /** Dibaca ulang setiap tick, jadi perubahan pengaturan langsung berlaku. */
  pollSeconds(): number;
  fetchFeed(cursor: string | null): Promise<FeedResult>;
  onEvents(events: FeedEvent[], gap: boolean): void;
  onAuthLost(): void;
  onStatus(status: "connected" | "offline"): void;
  loadCursor(): string | null;
  saveCursor(c: string): void;
}

/** Satu polling feed per `tick()`; pemanggil menjadwalkan tick berikutnya setelah `delayMs`. */
export function createPoller(deps: PollerDeps): { tick(): Promise<{ delayMs: number }> } {
  let failures = 0;
  // Set mempertahankan urutan sisip, jadi id tertua adalah elemen pertamanya.
  const seen = new Set<string>();

  function remember(id: string) {
    seen.add(id);
    if (seen.size > DEDUP_SIZE) seen.delete(seen.values().next().value as string);
  }

  return {
    async tick() {
      let result: FeedResult;
      try {
        result = await deps.fetchFeed(deps.loadCursor());
      } catch {
        result = { kind: "error" };
      }
      if (result.kind === "unauthorized") {
        // Token dicabut: cursor tidak dimajukan; pemanggil menghentikan polling dan menampilkan layar Masuk.
        deps.onAuthLost();
        return { delayMs: nextDelayMs(deps.pollSeconds(), 0) };
      }
      if (result.kind === "error") {
        failures += 1;
        deps.onStatus("offline");
        return { delayMs: nextDelayMs(deps.pollSeconds(), failures) };
      }
      failures = 0;
      deps.onStatus("connected");
      const fresh = result.page.events.filter((event) => !seen.has(event.id));
      for (const event of fresh) remember(event.id);
      deps.saveCursor(result.page.nextCursor);
      if (fresh.length > 0 || result.page.gap) deps.onEvents(fresh, result.page.gap);
      return { delayMs: nextDelayMs(deps.pollSeconds(), 0) };
    },
  };
}
