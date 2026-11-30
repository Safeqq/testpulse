import type { ViewState } from "../../preload/api";
import { desktop } from "../desktop";

export function About({ state }: { state: ViewState }) {
  const signedIn = state.status !== "signed_out";
  return (
    <section className="card" aria-labelledby="about-title">
      <h1 id="about-title">Tentang</h1>
      <dl className="facts">
        <dt>Versi</dt>
        <dd data-testid="about-version">{state.version}</dd>
        <dt>Akun</dt>
        <dd>{signedIn ? (state.user?.name ?? "Terhubung") : "Belum masuk"}</dd>
      </dl>
      <p className="muted small">
        Token desktop hanya bisa membaca kejadian dan ringkasan project Anda, dan bisa dicabut dari halaman Akun di web.
      </p>
      {signedIn ? (
        <div className="actions">
          <button type="button" className="button danger" onClick={() => void desktop.signOut()} data-testid="sign-out">
            Keluar
          </button>
        </div>
      ) : null}
    </section>
  );
}
