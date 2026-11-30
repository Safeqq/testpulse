import type { DesktopTokenDto } from "@testpulse/shared";
import { Download, ExternalLink, Loader2, MonitorSmartphone } from "lucide-react";
import { useCallback, useState } from "react";
import { LoadError } from "@/components/LoadError";
import { Loading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorMessage, useDocumentTitle } from "@/lib/forms";
import { formatDateTime, formatRelativeTime } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";

const RELEASES_URL = "https://github.com/Safeqq/testpulse/releases/latest";

/** `/account`: identitas pengguna dan aplikasi desktop yang terhubung (spec Tahap 6 §9). */
export function AccountPage() {
  useDocumentTitle("Akun");
  const { user } = useAuth();

  return (
    <section aria-labelledby="account-title" className="mx-auto grid w-full max-w-3xl min-w-0 grid-cols-1 gap-6">
      <header className="grid min-w-0 gap-1">
        <h1 id="account-title" className="text-2xl font-semibold tracking-tight">
          Akun
        </h1>
        {user ? (
          <p className="m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {user.name} · {user.email}
          </p>
        ) : null}
      </header>
      <DesktopTokens />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-semibold tracking-tight">Unduh TestPulse Desktop</h2>
          </CardTitle>
          <CardDescription>
            Aplikasi di system tray untuk Windows, macOS, dan Linux: notifikasi saat CI gagal atau pulih, ada test flaky baru, atau
            laporan crowd masuk.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" data-testid="desktop-download">
              <Download aria-hidden="true" />
              Unduh dari GitHub Releases
              <ExternalLink aria-hidden="true" className="opacity-60" />
              <span className="sr-only">(membuka tab baru)</span>
            </a>
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}

function DesktopTokens() {
  const [reloadKey, setReloadKey] = useState(0);
  const load = useLoad(
    useCallback(() => {
      void reloadKey;
      return api.desktopTokens.list();
    }, [reloadKey]),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-lg font-semibold tracking-tight">Aplikasi desktop terhubung</h2>
        </CardTitle>
        <CardDescription>Aplikasi ini hanya bisa membaca kejadian dan ringkasan project Anda. Cabut yang tidak Anda kenali.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3">
        {load.state === "loading" ? <Loading label="Memuat aplikasi terhubung…" /> : null}
        {load.state === "error" ? <LoadError error={load.error} fallback="Gagal memuat aplikasi terhubung. Coba lagi." onRetry={load.reload} /> : null}
        {load.state === "ready" && load.data.length === 0 ? (
          <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground" data-testid="desktop-tokens-empty">
            <MonitorSmartphone className="size-4 shrink-0" aria-hidden="true" />
            Belum ada aplikasi desktop yang terhubung.
          </p>
        ) : null}
        {load.state === "ready" && load.data.length > 0 ? (
          <ul className="m-0 grid list-none divide-y divide-border rounded-lg border p-0" data-testid="desktop-tokens">
            {load.data.map((token) => (
              <li key={token.id} data-testid={`desktop-token-${token.id}`}>
                <TokenRow token={token} onRevoked={() => setReloadKey((k) => k + 1)} />
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

function TokenRow({ token, onRevoked }: { token: DesktopTokenDto; onRevoked: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revoke() {
    setBusy(true);
    setError(null);
    try {
      await api.desktopTokens.revoke(token.id);
      onRevoked();
    } catch (err) {
      setError(errorMessage(err, "Gagal mencabut. Coba lagi."));
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-2 px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="grid min-w-0 gap-0.5">
          <span className="font-medium [overflow-wrap:anywhere]">{token.name}</span>
          <span className="text-sm text-muted-foreground">
            Terhubung {formatDateTime(token.createdAt)} ·{" "}
            {token.lastUsedAt ? `terakhir aktif ${formatRelativeTime(token.lastUsedAt)}` : "belum pernah dipakai"}
          </span>
        </span>
        {!confirming ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)} data-testid={`desktop-token-revoke-${token.id}`}>
            Cabut
          </Button>
        ) : null}
      </div>
      {confirming ? (
        <div role="group" aria-label={`Cabut ${token.name}`} className="flex flex-wrap items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm">
          <span>Cabut akses aplikasi ini? Aplikasinya harus masuk lagi.</span>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void revoke()} data-testid="desktop-token-revoke-confirm">
            {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : null}
            Cabut
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Batal
          </Button>
        </div>
      ) : null}
      <p role="alert" className={error ? "m-0 text-sm font-medium text-destructive" : "sr-only"}>
        {error}
      </p>
    </div>
  );
}
