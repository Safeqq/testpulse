import { stepStyle } from "@/lib/motion";
import { SectionHeading } from "./SectionHeading";

const STEPS = [
  {
    title: "Buat project & undang tim",
    description: "Daftar, buat project untuk aplikasi Anda, lalu undang rekan tim lewat link dengan role yang sesuai.",
  },
  {
    title: "Hubungkan CI dengan reporter",
    description: "Pasang reporter di pipeline CI agar hasil automated test terkirim otomatis setiap run.",
  },
  {
    title: "Pantau tren & perbaiki test flaky",
    description: "Lihat tren kesehatan testing dari waktu ke waktu dan tindak lanjuti test yang tidak stabil.",
  },
] as const;

export function HowItWorks() {
  return (
    <section
      aria-labelledby="landing-how-title"
      data-testid="landing-how-it-works"
      className="grid gap-10 lg:grid-cols-[1fr_1.35fr] lg:gap-16"
    >
      <div className="lg:sticky lg:top-28 lg:self-start">
        <SectionHeading id="landing-how-title" title="Tiga langkah dari nol ke dashboard" />
      </div>
      <ol className="m-0 grid list-none p-0">
        {STEPS.map((step, index) => (
          <li key={step.title} data-reveal="" className="group relative flex gap-5 pb-12 last:pb-0 sm:gap-7">
            {/* Garis penghubung yang tergambar turun ke langkah berikutnya. */}
            <span
              aria-hidden="true"
              style={stepStyle(1)}
              className="grow-y absolute top-14 bottom-2 left-[1.4375rem] w-0.5 rounded-full bg-signal-ok/40 group-last:hidden"
            />
            <span
              aria-hidden="true"
              className="flex size-12 shrink-0 items-center justify-center rounded-full border bg-card font-display text-lg font-medium text-link shadow-sm"
            >
              {index + 1}
            </span>
            <div className="min-w-0 pt-2">
              <h3 className="text-xl font-semibold tracking-tight">{step.title}</h3>
              <p className="mt-2 max-w-[52ch] text-pretty text-muted-foreground">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
