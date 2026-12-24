import { CheckCircle2 } from "lucide-react";
import { stepStyle } from "@/lib/motion";
import { SectionHeading } from "./SectionHeading";

const STAGES = [
  { stage: 1, title: "Akun, project, tim, dan undangan" },
  { stage: 2, title: "Dashboard hasil test & deteksi flaky" },
  { stage: 3, title: "Bug tracker & perbandingan versi" },
  { stage: 4, title: "Test case manual & mutation testing" },
  { stage: 5, title: "Crowdtesting" },
  { stage: 6, title: "Aplikasi desktop" },
] as const;

export function Roadmap() {
  return (
    <section aria-labelledby="landing-roadmap-title" data-testid="landing-roadmap" className="grid gap-10 sm:gap-12">
      <SectionHeading id="landing-roadmap-title" title="Dikerjakan bertahap" />
      {/* Garis tegak di layar sempit, mendatar di layar lebar. */}
      <div data-reveal="" className="relative">
        <span aria-hidden="true" className="grow-y absolute top-3 bottom-10 left-[0.6875rem] w-0.5 bg-signal-ok/40 lg:hidden" />
        <span aria-hidden="true" className="grow-x absolute top-[0.6875rem] right-[16%] left-3 hidden h-0.5 bg-signal-ok/40 lg:block" />
        <ol className="relative m-0 grid list-none gap-7 p-0 lg:grid-cols-6 lg:gap-5">
          {STAGES.map((item, index) => (
            <li key={item.stage} className="flex min-w-0 gap-4 lg:flex-col">
              <span
                aria-hidden="true"
                style={stepStyle(index / 2)}
                className="step flex size-6 shrink-0 items-center justify-center rounded-full bg-background"
              >
                <CheckCircle2 className="size-6 text-link" />
              </span>
              <div className="min-w-0">
                <p className="flex items-baseline gap-2 text-sm">
                  <span className="font-semibold">Tahap {item.stage}</span>
                  <span className="text-xs text-link">Live</span>
                </p>
                <p className="mt-1 text-sm text-pretty text-muted-foreground">{item.title}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
