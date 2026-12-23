import type { DesktopProjectDto } from "@testpulse/shared";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { ViewState } from "../../preload/api";
import { desktop } from "../desktop";

type ProjectsLoad = { state: "loading" } | { state: "ready"; projects: DesktopProjectDto[] } | { state: "error"; message: string };

const KINDS = [
  { key: "runs", label: "CI gagal atau kembali hijau" },
  { key: "flaky", label: "Test flaky baru" },
  { key: "crowd", label: "Laporan crowd baru" },
] as const;

/** Layar Project & notifikasi (spec §8.2). Saat belum masuk hanya bagian pengaturan yang tampil. */
export function Projects({ state, signedIn }: { state: ViewState; signedIn: boolean }) {
  const ids = useId();
  const { settings } = state;
  const [load, setLoad] = useState<ProjectsLoad>({ state: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [watched, setWatched] = useState<string[] | null>(settings.watchedProjects);
  const [kinds, setKinds] = useState(settings.kinds);
  const [pollSeconds, setPollSeconds] = useState(String(settings.pollSeconds));
  const [autoStart, setAutoStart] = useState(settings.autoStart);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void desktop.listProjects().then((r) => {
      if (!active) return;
      setLoad(r.ok ? { state: "ready", projects: r.projects } : { state: "error", message: r.message });
    });
    return () => {
      active = false;
    };
  }, [signedIn, reloadKey]);

  const isWatched = (slug: string) => watched === null || watched.includes(slug);
  function toggle(slug: string, projects: DesktopProjectDto[]) {
    const current = watched ?? projects.map((p) => p.slug);
    setWatched(current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug]);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const seconds = Number(pollSeconds);
    if (!Number.isInteger(seconds) || seconds < 30 || seconds > 900) {
      setResult({ ok: false, message: "Interval polling harus bilangan bulat 30–900 detik." });
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      const r = await desktop.setSettings({ watchedProjects: watched, kinds, pollSeconds: seconds, autoStart, baseUrl });
      setResult(r.ok ? { ok: true, message: "Pengaturan disimpan." } : { ok: false, message: r.message });
    } catch {
      setResult({ ok: false, message: "Pengaturan tidak valid. Base URL harus https (kecuali localhost)." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="stack" onSubmit={(e) => void save(e)} noValidate>
      {signedIn ? (
        <section className="card" aria-labelledby={`${ids}-projects`}>
          <h1 id={`${ids}-projects`}>Project yang dipantau</h1>
          {load.state === "loading" ? <p role="status">Memuat project…</p> : null}
          {load.state === "error" ? (
            <div role="alert" className="error-text">
              {load.message}{" "}
              <button type="button" className="button small" onClick={() => setReloadKey((k) => k + 1)}>
                Coba lagi
              </button>
            </div>
          ) : null}
          {load.state === "ready" && load.projects.length === 0 ? <p className="muted">Anda belum menjadi anggota project mana pun.</p> : null}
          {load.state === "ready" && load.projects.length > 0 ? (
            <ul className="checklist" data-testid="projects-list">
              {load.projects.map((p) => (
                <li key={p.slug}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={isWatched(p.slug)}
                      onChange={() => toggle(p.slug, load.projects)}
                      data-testid={`project-toggle-${p.slug}`}
                    />
                    <span>
                      {p.name} <span className="muted small">({p.slug})</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="card" aria-labelledby={`${ids}-settings`}>
        <h1 id={`${ids}-settings`}>{signedIn ? "Notifikasi" : "Pengaturan"}</h1>
        <fieldset className="fieldset">
          <legend>Jenis notifikasi</legend>
          {KINDS.map((k) => (
            <label key={k.key} className="check">
              <input type="checkbox" checked={kinds[k.key]} onChange={(e) => setKinds({ ...kinds, [k.key]: e.target.checked })} data-testid={`kind-${k.key}`} />
              <span>{k.label}</span>
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor={`${ids}-poll`}>Interval polling (detik, 30–900)</label>
          <input
            id={`${ids}-poll`}
            type="number"
            min={30}
            max={900}
            step={1}
            value={pollSeconds}
            onChange={(e) => setPollSeconds(e.target.value)}
            data-testid="poll-seconds"
          />
        </div>
        {state.autoStartSupported ? (
          <label className="check">
            <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} data-testid="auto-start" />
            <span>Jalankan saat komputer menyala</span>
          </label>
        ) : null}
        <div className="field">
          <label htmlFor={`${ids}-base`}>Base URL TestPulse</label>
          <input
            id={`${ids}-base`}
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            data-testid="base-url"
          />
          <p className="muted small">Harus https, kecuali localhost dan 127.0.0.1.</p>
          {signedIn && baseUrl !== settings.baseUrl ? (
            <p className="note" data-testid="base-url-warning">
              Menyimpan base URL baru akan mengeluarkan Anda dari akun saat ini.
            </p>
          ) : null}
        </div>
        <div className="actions">
          <button type="submit" className="button primary" disabled={saving} data-testid="settings-save">
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
        <p role={result?.ok === false ? "alert" : "status"} className={result?.ok === false ? "error-text" : "muted"} data-testid="settings-result">
          {result?.message}
        </p>
      </section>
    </form>
  );
}
