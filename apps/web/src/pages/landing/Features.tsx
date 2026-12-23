import { Bug, ClipboardCheck, FolderKanban, LayoutDashboard, Link2, MonitorSmartphone, UsersRound, Users, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SectionHeading } from "./SectionHeading";

interface Feature {
  slug: string;
  icon: LucideIcon;
  title: string;
  description: string;
  /** Tahap rencana bila fitur belum tersedia; kosong berarti sudah live. */
  stage?: number;
}

const FEATURES: Feature[] = [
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
  {
    slug: "dashboard",
    icon: LayoutDashboard,
    title: "Dashboard hasil test & deteksi flaky",
    description:
      "Kirim hasil test dari CI, lihat tren lulus/gagal, temukan test yang tidak stabil, dan lihat perbandingan versi otomatis untuk menangkap regresi sebelum rilis.",
  },
  {
    slug: "bug-tracker",
    icon: Bug,
    title: "Bug tracker",
    description:
      "Catat bug dari test yang gagal, lengkap dengan status, prioritas, penanggung jawab, komentar, dan riwayat perubahan.",
  },
  {
    slug: "manual-tests",
    icon: ClipboardCheck,
    title: "Test case manual",
    description:
      "Susun suite dan test case manual, tautkan ke automated test, lalu jalankan per langkah dan lihat hasilnya per versi di samping hasil CI.",
  },
  {
    slug: "crowdtesting",
    icon: UsersRound,
    title: "Crowdtesting",
    description:
      "Buka test cycle publik untuk penguji di luar tim, triase laporan mereka menjadi bug, dan beri poin reputasi di leaderboard.",
  },
  {
    slug: "desktop",
    icon: MonitorSmartphone,
    title: "Aplikasi desktop",
    description:
      "Aplikasi kecil di system tray untuk Windows, macOS, dan Linux: notifikasi saat CI gagal atau pulih, ada test flaky baru, atau laporan crowd masuk.",
  },
];

export function Features() {
  return (
    <section aria-labelledby="landing-features-title" data-testid="landing-features" className="grid gap-8">
      <SectionHeading id="landing-features-title" eyebrow="Fitur" title="Semua yang dibutuhkan tim QA, bertahap">
        Fondasi, dashboard hasil test, bug tracker, test case manual, crowdtesting, dan aplikasi desktop, semuanya sudah live hari ini.
      </SectionHeading>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ slug, icon: Icon, title, description, stage }) => (
          <li key={slug} className="min-w-0">
            <Card data-testid={`feature-${slug}`} className="h-full gap-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                {stage ? (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <Badge variant="secondary" data-testid="feature-soon-badge">
                      Segera
                    </Badge>
                    <Badge variant="outline">Tahap {stage}</Badge>
                  </div>
                ) : (
                  <Badge variant="default">Tersedia</Badge>
                )}
              </div>
              <h3 className="text-base font-semibold tracking-tight">{title}</h3>
              <p className="text-sm text-muted-foreground">{description}</p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
