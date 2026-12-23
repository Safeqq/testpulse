import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
    <section aria-labelledby="landing-roadmap-title" data-testid="landing-roadmap" className="grid gap-8">
      <SectionHeading id="landing-roadmap-title" eyebrow="Roadmap" title="Dikerjakan bertahap" />
      <ol className="grid max-w-2xl gap-0">
        {STAGES.map((item, index) => {
          const last = index === STAGES.length - 1;
          return (
            <li key={item.stage} className="relative flex gap-4 pb-6 last:pb-0">
              {!last ? <span aria-hidden="true" className="absolute top-8 bottom-0 left-[0.8125rem] w-px bg-border" /> : null}
              <span
                aria-hidden="true"
                className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full bg-background"
              >
                <CheckCircle2 className="size-6 text-link" />
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold">Tahap {item.stage}</span>
                  <Badge variant="default">Live</Badge>
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{item.title}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
