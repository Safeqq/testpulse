import { CheckCircle2, Eye, Pause, Play, Shuffle, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/format";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { alertAt, beatPath, landedIndex, MOTION_START, PULSE_AT, runAt, signalAt, STATIC_PROGRESS, type PulseStatus } from "./pulse";

const BEAT_MS = 2600;
const BEAT_WIDTH = 190;
/** Detak di kiri kepala garis yang tetap digambar; cukup untuk panel terlebar. */
const BEATS_KEPT = 6;
const HEIGHT = 224;
const BASELINE = 112;
const AMPLITUDE = 82;
const FEED_ROWS = 4;

const STATUS: Record<PulseStatus, { label: string; Icon: typeof XCircle; text: string; stroke: string; signal: string }> = {
  passed: { label: "Lulus", Icon: CheckCircle2, text: "text-signal-ok", stroke: "stroke-signal-ok", signal: "[--signal:var(--signal-ok)]" },
  flaky: { label: "Flaky", Icon: Shuffle, text: "text-signal-warn", stroke: "stroke-signal-warn", signal: "[--signal:var(--signal-warn)]" },
  failed: { label: "Gagal", Icon: XCircle, text: "text-signal-bad", stroke: "stroke-signal-bad", signal: "[--signal:var(--signal-bad)]" },
};

const PATHS = {
  passed: beatPath("passed", BEAT_WIDTH, AMPLITUDE, BASELINE),
  flaky: beatPath("flaky", BEAT_WIDTH, AMPLITUDE, BASELINE),
  failed: beatPath("failed", BEAT_WIDTH, AMPLITUDE, BASELINE),
} as const satisfies Record<PulseStatus, string>;

/**
 * Menggerakkan monitor. Posisi garis ditulis langsung ke SVG setiap frame; React hanya merender ulang saat detak baru
 * dimulai atau hasil run masuk. Berhenti saat dijeda, saat panel di luar layar, dan saat gerak dikurangi.
 */
function usePulse(paused: boolean) {
  const reduced = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const strip = useRef<SVGGElement>(null);
  const head = useRef<SVGGElement>(null);
  const [start] = useState(reduced ? STATIC_PROGRESS : MOTION_START);
  const progress = useRef(start);
  const [beat, setBeat] = useState(Math.floor(start));
  const [landed, setLanded] = useState(landedIndex(start));

  const draw = useCallback(() => {
    const p = progress.current;
    strip.current?.setAttribute("transform", `translate(${(-p * BEAT_WIDTH).toFixed(2)} 0)`);
    head.current?.setAttribute("transform", `translate(0 ${(BASELINE - signalAt(p) * AMPLITUDE).toFixed(2)})`);
    setBeat(Math.floor(p));
    setLanded(landedIndex(p));
  }, []);

  useEffect(() => {
    if (reduced) progress.current = STATIC_PROGRESS;
    draw();
    const el = panel.current;
    if (reduced || paused || !el) return;

    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      // Selisih dibatasi: setelah tab kembali aktif garis melanjutkan, bukan melompat.
      if (last) progress.current += Math.min(now - last, 50) / BEAT_MS;
      last = now;
      draw();
      frame = requestAnimationFrame(step);
    };
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (entry?.isIntersecting) frame = requestAnimationFrame(step);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [draw, paused, reduced]);

  return { panel, strip, head, beat, landed, reduced };
}

function Trace({ strip, head, beat, landed }: Pick<ReturnType<typeof usePulse>, "strip" | "head" | "beat" | "landed">) {
  const beats = useMemo(() => Array.from({ length: BEATS_KEPT + 1 }, (_, i) => beat - BEATS_KEPT + i).filter((i) => i >= 0), [beat]);
  return (
    <div className="relative h-56 [mask-image:linear-gradient(to_right,transparent,#000_22%)]">
      <svg className="absolute inset-0 size-full" height={HEIGHT} focusable="false">
        <defs>
          <clipPath id="pulse-drawn">
            <rect x={-4000} y={0} width={4000} height={HEIGHT} />
          </clipPath>
        </defs>
        {/* svg bersarang: x=0 di dalamnya adalah kepala garis, berapa pun lebar panelnya. */}
        <svg x="82%" overflow="visible">
          <line x1={0} x2={600} y1={BASELINE} y2={BASELINE} strokeWidth={1.5} strokeDasharray="2 7" className="stroke-muted-foreground/50" />
          <g clipPath="url(#pulse-drawn)">
            <g ref={strip}>
              {beats.map((index) => {
                const run = runAt(index);
                const { stroke } = STATUS[run.status];
                const x = PULSE_AT * BEAT_WIDTH;
                return (
                  <g key={index} transform={`translate(${index * BEAT_WIDTH} 0)`}>
                    <line x1={x} x2={x} y1={14} y2={HEIGHT - 28} strokeWidth={1} className="stroke-border" />
                    <path d={PATHS[run.status]} fill="none" strokeWidth={9} strokeLinejoin="round" className={cn(stroke, "opacity-15")} />
                    <path d={PATHS[run.status]} fill="none" strokeWidth={2.25} strokeLinejoin="round" className={stroke} />
                    {index <= landed ? (
                      <text x={x} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
                        #{run.number}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          </g>
          <g ref={head}>
            <circle r={13} className="fill-signal opacity-20" />
            <circle r={4.5} className="fill-signal" />
          </g>
        </svg>
      </svg>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="min-w-0 px-4 py-3.5 sm:px-5">
      <dt className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className={cn("size-1.5 shrink-0 rounded-full", tone)} />
        {label}
      </dt>
      <dd className="mt-1 overflow-hidden font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl">
        <span key={value} className="tick inline-block">
          {value}
        </span>
      </dd>
    </div>
  );
}

function Feed({ landed }: { landed: number }) {
  const rows = Array.from({ length: FEED_ROWS + 1 }, (_, i) => runAt(landed - i));
  return (
    <div className="h-56 overflow-hidden">
      {/* key: setiap run baru menggeser seluruh daftar turun satu baris. */}
      <ul key={landed} className="feed-shift m-0 list-none p-0">
        {rows.map((run) => {
          const { Icon, text, label } = STATUS[run.status];
          return (
            <li key={run.number} className="flex h-14 items-center gap-3 border-b px-4 sm:px-5">
              <Icon className={cn("size-4 shrink-0", text)} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{run.commit}</p>
                <p className="font-mono text-xs text-muted-foreground">
                  #{run.number} · {label}
                </p>
              </div>
              <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{formatDuration(run.durationMs)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Notification({ landed }: { landed: number }) {
  // Kabar pulih bertahan satu run lebih lama supaya sempat terbaca.
  const at = alertAt(landed) ? landed : alertAt(landed - 1) === "recovered" ? landed - 1 : null;
  if (at === null) return null;
  const run = runAt(at);
  const failed = alertAt(at) === "failed";
  return (
    <div
      key={at}
      className="toast-in absolute right-4 -bottom-14 flex w-72 max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border bg-popover p-3 pr-4 text-popover-foreground shadow-console lg:-right-6 lg:-bottom-9"
    >
      <BrandMark size={34} />
      <div className="min-w-0">
        <p className="text-sm font-semibold">{failed ? "CI gagal di main" : "CI pulih di main"}</p>
        <p className="truncate text-xs text-muted-foreground">
          {failed ? `${run.failed} test gagal di run #${run.number}` : `Run #${run.number} lulus semua`}
        </p>
      </div>
    </div>
  );
}

/**
 * Monitor hidup di hero: setiap denyut adalah satu run CI, dan saat ada run gagal seluruh panel ikut memerah sampai CI
 * pulih. Data contoh. Isi yang bergerak disembunyikan dari pembaca layar dan diganti satu kalimat; tombol jeda tersedia
 * karena geraknya tidak berhenti sendiri (WCAG 2.2.2).
 */
export function LiveConsole() {
  const [paused, setPaused] = useState(false);
  const { panel, strip, head, beat, landed, reduced } = usePulse(paused);
  const latest = runAt(landed);

  return (
    <div
      ref={panel}
      role="group"
      aria-label="Pratinjau dashboard TestPulse"
      data-testid="live-console"
      data-status={latest.status}
      className={cn("relative transition-[--signal] duration-700", STATUS[latest.status].signal)}
    >
      <p className="sr-only">
        Contoh tampilan: setiap denyut mewakili satu run CI di branch main. Saat ada run yang gagal, notifikasi desktop
        muncul, dan muncul lagi ketika CI pulih.
      </p>
      <div
        aria-hidden="true"
        data-backdrop=""
        className="pointer-events-none absolute -inset-x-10 -inset-y-14 -z-10 bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--signal)_20%,transparent),transparent)]"
      />

      <div className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-console">
        <div className="flex items-center gap-3 border-b px-4 py-2.5 sm:px-5">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-signal shadow-[0_0_10px_var(--signal)]" />
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">proyek-contoh / main</span>
          <Badge variant="outline" className="ml-auto">
            <Eye aria-hidden="true" />
            Pratinjau
          </Badge>
          {reduced ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-mr-2 size-8"
              aria-label={paused ? "Lanjutkan animasi" : "Jeda animasi"}
              data-testid="live-console-toggle"
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            </Button>
          )}
        </div>

        <div aria-hidden="true" className="grid grid-cols-1 lg:grid-cols-[1.75fr_1fr]">
          <div className="min-w-0 lg:border-r">
            <dl className="m-0 grid grid-cols-3 divide-x border-b">
              <Stat label="Lulus" value={latest.passed} tone="bg-signal-ok" />
              <Stat label="Gagal" value={latest.failed} tone="bg-signal-bad" />
              <Stat label="Flaky" value={latest.flaky} tone="bg-signal-warn" />
            </dl>
            <Trace strip={strip} head={head} beat={beat} landed={landed} />
          </div>
          <div className="hidden min-w-0 flex-col lg:flex">
            <p className="border-b px-5 py-3 text-sm font-medium">Run terbaru</p>
            <Feed landed={landed} />
          </div>
        </div>

        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">Data contoh, bukan data nyata.</p>
      </div>

      <div aria-hidden="true">
        <Notification landed={landed} />
      </div>
    </div>
  );
}
