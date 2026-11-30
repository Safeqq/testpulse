import type { ViewState } from "../../preload/api";
import { desktop } from "../desktop";

const STATUS: Record<ViewState["signIn"]["phase"], string> = {
  idle: "Hubungkan aplikasi ini dengan akun TestPulse Anda lewat browser.",
  starting: "Meminta kode…",
  waiting: "Menunggu persetujuan di browser…",
  expired: "Kode kedaluwarsa. Minta kode baru.",
  denied: "Permintaan ditolak di browser.",
  error: "Gagal masuk.",
};

/** Layar Masuk: device login (spec §3.1 dan §8.2). */
export function SignIn({ state }: { state: ViewState }) {
  const { phase, userCode, message } = state.signIn;
  const openBrowser = () => {
    if (userCode) void desktop.openWeb(`/connect?code=${encodeURIComponent(userCode)}`);
  };

  return (
    <section className="card" aria-labelledby="signin-title">
      <h1 id="signin-title">Masuk</h1>
      {phase === "waiting" && userCode ? (
        <div className="code-box">
          <p className="muted">Pastikan kode di browser sama dengan kode ini:</p>
          <p className="code" data-testid="signin-code">
            {userCode}
          </p>
        </div>
      ) : null}
      <p role="status" data-testid="signin-status" className={phase === "error" || phase === "denied" ? "error-text" : undefined}>
        {STATUS[phase]}
        {message ? ` ${message}` : null}
      </p>
      <div className="actions">
        {phase === "idle" ? (
          <button type="button" className="button primary" onClick={() => void desktop.startSignIn()} data-testid="signin-start">
            Masuk dengan browser
          </button>
        ) : null}
        {phase === "waiting" ? (
          <>
            <button type="button" className="button primary" onClick={openBrowser} data-testid="signin-open-browser">
              Buka browser lagi
            </button>
            <button type="button" className="button" onClick={() => void desktop.cancelSignIn()}>
              Batal
            </button>
          </>
        ) : null}
        {phase === "expired" || phase === "denied" || phase === "error" ? (
          <button type="button" className="button primary" onClick={() => void desktop.startSignIn()} data-testid="signin-retry">
            Coba lagi
          </button>
        ) : null}
      </div>
      <p className="muted small">
        Server: <span className="mono">{state.settings.baseUrl}</span>. Ubah di tab Pengaturan bila memakai server lain.
      </p>
      {!state.encryptionAvailable ? (
        <p className="note" data-testid="signin-memory-only">
          Penyimpanan aman sistem tidak tersedia, jadi token hanya disimpan di memori. Anda perlu masuk lagi setiap kali aplikasi dibuka.
        </p>
      ) : null}
    </section>
  );
}
