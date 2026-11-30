import { useEffect, useState } from "react";
import type { ViewState } from "../preload/api";
import { desktop } from "./desktop";
import { About } from "./screens/About";
import { Projects } from "./screens/Projects";
import { SignIn } from "./screens/SignIn";

type Tab = "main" | "settings" | "about";

export function App() {
  const [state, setState] = useState<ViewState | null>(null);
  const [tab, setTab] = useState<Tab>("main");

  useEffect(() => {
    let active = true;
    void desktop.getState().then((s) => {
      if (active) setState(s);
    });
    const offState = desktop.onState(setState);
    const offSettings = desktop.onOpenSettings(() => setTab("settings"));
    return () => {
      active = false;
      offState();
      offSettings();
    };
  }, []);

  if (state === null) {
    return (
      <main className="shell">
        <p role="status">Memuat…</p>
      </main>
    );
  }

  const signedIn = state.status !== "signed_out";
  // Setelah masuk, layar utama sudah berisi pengaturan; tab Pengaturan terpisah hanya ada saat belum masuk.
  const tabs: Array<{ id: Tab; label: string }> = signedIn
    ? [
        { id: "main", label: "Project & notifikasi" },
        { id: "about", label: "Tentang" },
      ]
    : [
        { id: "main", label: "Masuk" },
        { id: "settings", label: "Pengaturan" },
        { id: "about", label: "Tentang" },
      ];
  const current = signedIn && tab === "settings" ? "main" : tab;

  return (
    <div className="shell">
      <header className="header">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          TestPulse Desktop
        </span>
        <StatusPill status={state.status} />
      </header>
      <nav className="tabs" aria-label="Layar">
        {tabs.map((t) => (
          <button key={t.id} type="button" className="tab" aria-current={current === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {current === "main" && !signedIn ? <SignIn state={state} /> : null}
        {current === "main" && signedIn ? <Projects key="signed-in" state={state} signedIn /> : null}
        {current === "settings" ? <Projects key="signed-out" state={state} signedIn={false} /> : null}
        {current === "about" ? <About state={state} /> : null}
      </main>
    </div>
  );
}

function StatusPill({ status }: { status: ViewState["status"] }) {
  const label = status === "connected" ? "Terhubung" : status === "offline" ? "Tidak terhubung" : "Belum masuk";
  return (
    <span className={`pill pill-${status}`} data-testid="connection-status">
      {label}
    </span>
  );
}
