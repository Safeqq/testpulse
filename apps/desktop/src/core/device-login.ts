export type TokenPollResult =
  | { type: "pending" }
  | { type: "slow_down" }
  | { type: "denied" }
  | { type: "expired" }
  /** Jaringan putus atau server sedang bangun: coba lagi, kodenya masih berlaku. */
  | { type: "retry" }
  | { type: "success"; token: string; user: { id: string; name: string } }
  | { type: "error"; message: string };

const DESKTOP_TOKEN = /^tpd_[A-Za-z0-9_-]{43}$/;

const STATES: Record<string, TokenPollResult> = {
  AUTHORIZATION_PENDING: { type: "pending" },
  SLOW_DOWN: { type: "slow_down" },
  ACCESS_DENIED: { type: "denied" },
  EXPIRED_TOKEN: { type: "expired" },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Menerjemahkan respons `POST /devices/token` (spec §3.1) ke keadaan layar Masuk. */
export function interpretTokenResponse(status: number, body: unknown): TokenPollResult {
  const generic: TokenPollResult = { type: "error", message: `Gagal menghubungi TestPulse (HTTP ${status}). Coba lagi.` };
  if (status === 200) {
    if (!isRecord(body) || typeof body.token !== "string" || !DESKTOP_TOKEN.test(body.token)) return generic;
    const user = body.user;
    if (!isRecord(user) || typeof user.id !== "string" || typeof user.name !== "string") return generic;
    return { type: "success", token: body.token, user: { id: user.id, name: user.name } };
  }
  if (status >= 500) return { type: "retry" };
  if (status === 429) return { type: "slow_down" };
  const error = isRecord(body) && isRecord(body.error) ? body.error : null;
  if (status === 400 && error && typeof error.code === "string" && Object.hasOwn(STATES, error.code)) return STATES[error.code] as TokenPollResult;
  if (error && typeof error.message === "string") return { type: "error", message: error.message };
  return generic;
}
