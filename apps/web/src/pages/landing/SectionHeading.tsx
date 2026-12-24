import type { ReactNode } from "react";

/** Judul bagian landing: h2 dan penjelasan singkat. */
export function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div data-reveal="" className="max-w-2xl">
      <h2 id={id} className="text-3xl leading-[1.08] font-medium tracking-[-0.025em] text-balance sm:text-[2.75rem]">
        {title}
      </h2>
      {children ? <p className="mt-4 text-lg text-pretty text-muted-foreground">{children}</p> : null}
    </div>
  );
}
