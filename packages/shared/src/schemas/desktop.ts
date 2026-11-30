import { z } from "zod";
import { ROLES } from "../roles.js";
import { CONTROL_CHARS_MESSAGE, noControlChars, userRefDto } from "./bugs.js";

// Tahap 6: aplikasi desktop (device login, token desktop, feed kejadian). Spec 2026-11-30.

/** Masa berlaku kode device (detik) dan jeda minimum antar-polling penukaran (detik). */
export const DEVICE_CODE_TTL_SECONDS = 600;
export const DEVICE_POLL_INTERVAL_SECONDS = 5;
/** Alfabet kode pengguna: tanpa 0/O dan 1/I agar tidak tertukar saat dibaca. */
export const USER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MAX_DESKTOP_TOKENS = 10;
/** Batas percobaan menyetujui kode per pengguna per jam (menahan tebakan kode). */
export const DEVICE_APPROVALS_PER_HOUR = 20;
export const NOTIFICATION_RETENTION_DAYS = 30;
export const FEED_PAGE_SIZE = 100;
export const NOTIFICATION_KINDS = ["run_failed", "run_recovered", "flaky_new", "crowd_report_submitted"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

// --- Body ------------------------------------------------------------------------------------------------------

export const createDeviceCodeBody = z.object({
  clientName: z
    .string()
    .trim()
    .min(1, "Nama aplikasi wajib diisi")
    .max(80, "Nama aplikasi maksimal 80 karakter")
    .refine(noControlChars, CONTROL_CHARS_MESSAGE),
});
export type CreateDeviceCodeBody = z.infer<typeof createDeviceCodeBody>;

export const deviceTokenBody = z.object({ deviceCode: z.string().min(1, "Kode device wajib diisi").max(200) });
export type DeviceTokenBody = z.infer<typeof deviceTokenBody>;

// --- DTO -------------------------------------------------------------------------------------------------------
// Privasi: tidak ada email di DTO desktop; objek zod default "strip".

export const deviceCodeDto = z.object({
  deviceCode: z.string(),
  userCode: z.string(),
  verificationUrl: z.string(),
  expiresIn: z.number(),
  interval: z.number(),
});
export type DeviceCodeDto = z.infer<typeof deviceCodeDto>;

export const deviceCodeInfoDto = z.object({ clientName: z.string(), expiresAt: z.string() });
export type DeviceCodeInfoDto = z.infer<typeof deviceCodeInfoDto>;

export const deviceApprovalDto = z.object({ clientName: z.string() });
export type DeviceApprovalDto = z.infer<typeof deviceApprovalDto>;

export const deviceTokenDto = z.object({ token: z.string(), tokenId: z.string(), user: userRefDto });
export type DeviceTokenDto = z.infer<typeof deviceTokenDto>;

export const desktopTokenDto = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type DesktopTokenDto = z.infer<typeof desktopTokenDto>;

const eventBase = {
  id: z.string(),
  project: z.object({ slug: z.string(), name: z.string() }),
  branch: z.string().nullable(),
  createdAt: z.string(),
  path: z.string(),
};

const runData = z.object({
  runName: z.string().nullable(),
  failed: z.number(),
  total: z.number(),
  version: z.string().nullable(),
});

export const feedEventDto = z.discriminatedUnion("kind", [
  z.object({ ...eventBase, kind: z.literal("run_failed"), data: runData }),
  z.object({ ...eventBase, kind: z.literal("run_recovered"), data: runData }),
  z.object({
    ...eventBase,
    kind: z.literal("flaky_new"),
    data: z.object({ count: z.number(), names: z.array(z.string()).max(5) }),
  }),
  z.object({
    ...eventBase,
    kind: z.literal("crowd_report_submitted"),
    data: z.object({ number: z.number(), title: z.string(), cycleNumber: z.number(), cycleTitle: z.string() }),
  }),
]);
export type FeedEventDto = z.infer<typeof feedEventDto>;

export const feedPageDto = z.object({ events: z.array(feedEventDto), nextCursor: z.string(), gap: z.boolean() });
export type FeedPageDto = z.infer<typeof feedPageDto>;

export const desktopProjectDto = z.object({ slug: z.string(), name: z.string(), role: z.enum(ROLES) });
export type DesktopProjectDto = z.infer<typeof desktopProjectDto>;

export const desktopSummaryDto = z.object({
  projects: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      role: z.enum(ROLES),
      branch: z.string().nullable(),
      lastRun: z
        .object({
          id: z.string(),
          status: z.enum(["passed", "failed"]),
          failed: z.number(),
          total: z.number(),
          createdAt: z.string(),
          path: z.string(),
        })
        .nullable(),
      flakyCount: z.number(),
      awaitingTriage: z.number().nullable(),
    }),
  ),
});
export type DesktopSummaryDto = z.infer<typeof desktopSummaryDto>;
