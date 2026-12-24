import { Bug, ClipboardCheck, FolderKanban, LayoutDashboard, Link2, MonitorSmartphone, UsersRound, Users, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { stepStyle, trackSpotlight } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { BugFlowVisual, HistoryVisual, NoticesVisual, StepsVisual } from "./FeatureVisuals";
import { SectionHeading } from "./SectionHeading";

interface Feature {
  slug: string;
  icon: LucideIcon;
  title: string;
  description: string;
}

interface MainFeature extends Feature {
  span: string;
  Visual: ComponentType;
}

/** Kartu besar dengan ilustrasi; lebarnya sengaja tidak sama supaya fitur inti menonjol. */
const MAIN: MainFeature[] = [
  {
    slug: "dashboard",
    icon: LayoutDashboard,
    title: "Dashboard hasil test & deteksi flaky",
    description:
      "Kirim hasil test dari CI, lihat tren lulus/gagal, temukan test yang tidak stabil, dan lihat perbandingan versi otomatis untuk menangkap regresi sebelum rilis.",
    span: "lg:col-span-8",
    Visual: HistoryVisual,
  },
  {
    slug: "desktop",
    icon: MonitorSmartphone,
    title: "Aplikasi desktop",
    description:
      "Aplikasi kecil di system tray untuk Windows, macOS, dan Linux: notifikasi saat CI gagal atau pulih, ada test flaky baru, atau laporan crowd masuk.",
    span: "lg:col-span-4",
    Visual: NoticesVisual,
  },
  {
    slug: "bug-tracker",
    icon: Bug,
    title: "Bug tracker",
    description:
      "Catat bug dari test yang gagal, lengkap dengan status, prioritas, penanggung jawab, komentar, dan riwayat perubahan.",
    span: "lg:col-span-7",
    Visual: BugFlowVisual,
  },
  {
    slug: "manual-tests",
    icon: ClipboardCheck,
    title: "Test case manual",
    description:
      "Susun suite dan test case manual, tautkan ke automated test, lalu jalankan per langkah dan lihat hasilnya per versi di samping hasil CI.",
    span: "lg:col-span-5",
    Visual: StepsVisual,
  },
];

const SUPPORTING: Feature[] = [
  {
    slug: "crowdtesting",
    icon: UsersRound,
    title: "Crowdtesting",
    description:
      "Buka test cycle publik untuk penguji di luar tim, triase laporan mereka menjadi bug, dan beri poin reputasi di leaderboard.",
  },
  {
    slug: "projects",
    icon: FolderKanban,
    title: "Project & visibilitas",
    description: "Satu project per aplikasi yang diuji. Atur publik (hanya-baca untuk siapa saja) atau privat (khusus anggota).",
  },
  {
    slug: "team",
    icon: Users,
    title: "Tim & role",
    description: "Kelola anggota dengan tiga role: admin, tester, dan viewer. Setiap role punya hak akses yang jelas.",
  },
  {
    slug: "invitations",
    icon: Link2,
    title: "Undangan lewat link",
    description: "Undang rekan tim dengan satu link sekali pakai. Tanpa tukar email, tanpa konfigurasi.",
  },
];

function Available() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-signal-ok" />
      Tersedia
    </span>
  );
}

export function Features() {
  return (
    <section aria-labelledby="landing-features-title" data-testid="landing-features" className="grid gap-10 sm:gap-12">
      <SectionHeading id="landing-features-title" title="Semua yang dibutuhkan tim QA, bertahap">
        Dari hasil CI sampai laporan penguji di luar tim. Semuanya sudah live hari ini.
      </SectionHeading>

      <div className="grid gap-4">
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-12">
          {MAIN.map(({ slug, icon: Icon, title, description, span, Visual }, index) => (
            <li key={slug} data-reveal="" style={stepStyle(index % 2)} className={cn("min-w-0", span)}>
              <div
                data-testid={`feature-${slug}`}
                onPointerMove={trackSpotlight}
                className="spotlight flex h-full flex-col rounded-2xl border bg-card p-6 text-card-foreground shadow-sm sm:p-7"
              >
                <div className="flex items-center gap-3">
                  <Icon className="size-5 shrink-0 text-link" aria-hidden="true" />
                  <h3 className="min-w-0 flex-1 text-lg font-semibold tracking-tight">{title}</h3>
                  <Available />
                </div>
                <p className="mt-3 max-w-[58ch] text-sm text-pretty text-muted-foreground">{description}</p>
                <div aria-hidden="true" className="mt-auto pt-8">
                  <Visual />
                </div>
              </div>
            </li>
          ))}
        </ul>

        <ul className="m-0 grid list-none grid-cols-1 gap-x-8 gap-y-8 p-0 pt-8 sm:grid-cols-2 lg:grid-cols-4">
          {SUPPORTING.map(({ slug, icon: Icon, title, description }, index) => (
            <li key={slug} data-reveal="" style={stepStyle(index)} className="min-w-0">
              <div data-testid={`feature-${slug}`}>
                <div className="flex items-center gap-2.5">
                  <Icon className="size-4 shrink-0 text-link" aria-hidden="true" />
                  <h3 className="min-w-0 flex-1 text-base font-semibold tracking-tight">{title}</h3>
                </div>
                <p className="mt-2 text-sm text-pretty text-muted-foreground">{description}</p>
                <div className="mt-3">
                  <Available />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
