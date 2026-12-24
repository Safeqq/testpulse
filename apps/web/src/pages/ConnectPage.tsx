import { MAX_DESKTOP_TOKENS, type DeviceCodeInfoDto } from "@testpulse/shared";
import { CheckCircle2, Loader2, MonitorSmartphone, XCircle } from "lucide-react";
import { useCallback, useId, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { FormError } from "@/components/FormError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api";
import { errorMessage, useDocumentTitle } from "@/lib/forms";
import { formatDateTime } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";

const LINK_CLASS =
  "rounded-sm font-medium text-link underline underline-offset-4 hover:no-underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-hidden";

/**
 * `/connect?code=XXXX-XXXX`: pengguna yang sudah masuk menyetujui atau menolak kode yang tampil di aplikasi desktop
 * (spec Tahap 6 §3.1 dan §9). Anonim diarahkan masuk lalu kembali ke sini oleh RequireAuth.
 */
export function ConnectPage() {
  useDocumentTitle("Hubungkan aplikasi desktop");
  const [params, setParams] = useSearchParams();
  const code = params.get("code")?.trim() ?? "";
  return (
    <section className="enter mx-auto w-full max-w-md py-4 md:py-10" aria-labelledby="connect-title">
      <Card>
        <CardHeader className="items-center text-center">
          <MonitorSmartphone className="size-10 text-primary" aria-hidden="true" />
          <h1 id="connect-title" className="mt-2 text-2xl font-semibold tracking-tight">
            Hubungkan aplikasi desktop
          </h1>
          <CardDescription>Aplikasi desktop TestPulse memantau project Anda dan memberi notifikasi saat CI gagal.</CardDescription>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4">
          {code ? <CodeDecision key={code} code={code} /> : <CodeForm onSubmit={(value) => setParams({ code: value }, { replace: true })} />}
        </CardContent>
      </Card>
    </section>
  );
}

/** Info kode lalu keputusan; di-key dengan kode, jadi kode lain selalu mulai dari keadaan bersih. */
function CodeDecision({ code }: { code: string }) {
  const load = useLoad(useCallback(() => api.devices.info(code), [code]));
  const [outcome, setOutcome] = useState<"approved" | "denied" | "limit" | "not_found" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(action: "approve" | "deny") {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "approve") await api.devices.approve(code);
      else await api.devices.deny(code);
      setOutcome(action === "approve" ? "approved" : "denied");
    } catch (err) {
      if (err instanceof ApiError && err.code === "DESKTOP_TOKEN_LIMIT") setOutcome("limit");
      else if (err instanceof ApiError && err.status === 404) setOutcome("not_found");
      else setError(errorMessage(err, "Gagal memproses kode. Coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  if (load.state === "loading") {
    return (
      <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        Memeriksa kode…
      </p>
    );
  }
  if (outcome === "not_found" || (load.state === "error" && load.error instanceof ApiError && load.error.status === 404)) return <NotFound />;
  if (load.state === "error") return <LoadError error={load.error} fallback="Gagal memuat kode. Coba lagi." onRetry={load.reload} />;
  if (outcome !== null) return <Result outcome={outcome} />;

  const info: DeviceCodeInfoDto = load.data;
  return (
    <div className="grid min-w-0 gap-4">
      <FormError message={error} />
      <div className="grid min-w-0 gap-2 rounded-lg border bg-muted p-4 text-center">
        <p className="m-0 text-sm text-muted-foreground">Kode di aplikasi desktop</p>
        <p className="m-0 font-mono text-2xl font-semibold tracking-widest" data-testid="connect-code">
          {code.toUpperCase().replace(/[\s-]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2")}
        </p>
        <p className="m-0 text-sm [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">Aplikasi: </span>
          <strong className="font-semibold" data-testid="connect-client">
            {info.clientName}
          </strong>
        </p>
        <p className="m-0 text-xs text-muted-foreground">Berlaku sampai {formatDateTime(info.expiresAt)}.</p>
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        Aplikasi ini hanya bisa <strong className="font-semibold text-foreground">membaca kejadian dan ringkasan</strong> project Anda.
        Hanya setujui kode yang tampil di aplikasi desktop Anda sendiri.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" className="flex-1" disabled={busy} onClick={() => void decide("approve")} data-testid="connect-approve">
          {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : null}
          Hubungkan
        </Button>
        <Button type="button" variant="outline" className="flex-1" disabled={busy} onClick={() => void decide("deny")} data-testid="connect-deny">
          Tolak
        </Button>
      </div>
    </div>
  );
}

function CodeForm({ onSubmit }: { onSubmit: (code: string) => void }) {
  const id = useId();
  const [value, setValue] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (value.trim()) onSubmit(value.trim());
  }
  return (
    <form onSubmit={submit} className="grid min-w-0 gap-2">
      <Label htmlFor={id}>Kode dari aplikasi desktop</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="XXXX-XXXX"
        autoComplete="off"
        spellCheck={false}
        maxLength={12}
        className="font-mono uppercase"
        data-testid="connect-code-input"
      />
      <Button type="submit" data-testid="connect-code-submit">
        Lanjut
      </Button>
    </form>
  );
}

function NotFound() {
  const navigate = useNavigate();
  return (
    <EmptyState icon={XCircle} title="Kode tidak ditemukan" data-testid="connect-not-found">
      <p>Kode salah, sudah dipakai, atau kedaluwarsa (berlaku 10 menit). Mulai lagi dari aplikasi desktop.</p>
      <p>
        <Button type="button" variant="outline" onClick={() => navigate("/connect", { replace: true })}>
          Masukkan kode lain
        </Button>
      </p>
    </EmptyState>
  );
}

function Result({ outcome }: { outcome: "approved" | "denied" | "limit" }) {
  return (
    <div role="status" className="grid gap-2 rounded-lg border p-4 text-sm" data-testid="connect-result">
      {outcome === "approved" ? (
        <p className="m-0 flex items-center gap-2 font-medium">
          <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Aplikasi desktop terhubung. Kembali ke aplikasi desktop; jendela ini boleh ditutup.
        </p>
      ) : null}
      {outcome === "denied" ? <p className="m-0 font-medium">Permintaan ditolak. Aplikasi desktop tidak mendapat akses.</p> : null}
      {outcome === "limit" ? (
        <p className="m-0">
          Maksimal {MAX_DESKTOP_TOKENS} aplikasi desktop terhubung.{" "}
          <Link to="/account" className={LINK_CLASS} data-testid="connect-account-link">
            Cabut yang lama di halaman akun
          </Link>
          , lalu coba lagi.
        </p>
      ) : null}
    </div>
  );
}
