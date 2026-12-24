import { AlertTriangle, Check, Users, XCircle } from "lucide-react";
import { BUG_STATUS_LABEL } from "@/lib/bugs";
import { stepStyle } from "@/lib/motion";
import { cn } from "@/lib/utils";

/* Ilustrasi kecil di kartu fitur, dibangun dari bentuk yang sama dengan aplikasinya. Data contoh dan dekoratif:
   pemakainya membungkus dengan aria-hidden. */

// p = lulus, f = gagal. Terlama di kiri. Test pertama naik-turun (flaky), dua lainnya stabil.
const HISTORY = [
  { name: "pembayaran berhasil", score: "67", results: "ppfppfpfpppfpfppfppf" },
  { name: "link undangan kedaluwarsa", score: "33", results: "pppppfppppfpppppfppp" },
  { name: "keranjang tersimpan", score: "0", results: "pppppppppppppppppppp" },
] as const;

export function HistoryVisual() {
  return (
    <div className="grid gap-4">
      {HISTORY.map((test) => (
        <div key={test.name} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2">
          <span className="truncate font-mono text-xs text-muted-foreground">{test.name}</span>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">Skor flaky {test.score}</span>
          <div className="col-span-2 grid grid-cols-20 gap-1">
            {[...test.results].map((result, index) => (
              <span
                key={index}
                style={stepStyle(index)}
                className={cn("cell h-5 rounded-[3px] sm:h-7", result === "f" ? "bg-signal-bad" : "bg-signal-ok/35")}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const NOTICES = [
  { Icon: XCircle, tone: "text-signal-bad", title: "CI gagal", detail: "6 test gagal di main" },
  { Icon: AlertTriangle, tone: "text-signal-warn", title: "Test flaky baru", detail: "pembayaran berhasil" },
  { Icon: Users, tone: "text-muted-foreground", title: "Laporan crowd masuk", detail: "Tombol bayar tertutup keyboard" },
] as const;

export function NoticesVisual() {
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {NOTICES.map(({ Icon, tone, title, detail }, index) => (
        <li key={title} style={stepStyle(index)} className="slide flex items-center gap-3 rounded-lg border bg-background px-3 py-2.5">
          <Icon className={cn("size-4 shrink-0", tone)} />
          <div className="min-w-0">
            <p className="text-sm font-medium">{title}</p>
            <p className="truncate text-xs text-muted-foreground">{detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const BUG_FLOW = ["open", "in_progress", "resolved", "closed"] as const;

export function BugFlowVisual() {
  return (
    <div className="relative">
      <div className="grow-x absolute inset-x-[12.5%] top-[0.4375rem] h-0.5 bg-signal-ok/45" />
      <ol className="relative m-0 grid list-none grid-cols-4 p-0">
        {BUG_FLOW.map((status, index) => (
          <li key={status} className="grid justify-items-center gap-2.5 text-center">
            <span style={stepStyle(index)} className="step size-4 rounded-full border-[3px] border-signal-ok bg-card" />
            <span className="font-mono text-[0.6875rem] text-muted-foreground sm:text-xs">{BUG_STATUS_LABEL[status]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const CASE_STEPS = ["Tambah barang ke keranjang", "Pilih transfer bank", "Pesanan tercatat"] as const;

export function StepsVisual() {
  return (
    <ol className="m-0 grid list-none gap-2.5 p-0">
      {CASE_STEPS.map((step, index) => (
        <li key={step} className="flex items-center gap-3 text-sm">
          <span className="relative flex size-5 shrink-0 items-center justify-center rounded-md border border-input">
            <span style={stepStyle(index)} className="step absolute -inset-px flex items-center justify-center rounded-md bg-signal-ok text-card">
              <Check className="size-3.5" strokeWidth={3} />
            </span>
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{step}</span>
        </li>
      ))}
    </ol>
  );
}

