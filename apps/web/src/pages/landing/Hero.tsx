import { ArrowRight } from "lucide-react";
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { stepStyle } from "@/lib/motion";
import { LiveConsole } from "./LiveConsole";

const TITLE = "Pantau kesehatan testing tim Anda di satu tempat.".split(" ");

export function Hero() {
  return (
    <section aria-labelledby="landing-hero-title" data-testid="landing-hero" className="pt-6 sm:pt-12">
      <h1
        id="landing-hero-title"
        className="max-w-5xl text-[clamp(2.5rem,7.2vw,5.25rem)] leading-[1.02] font-medium tracking-[-0.035em] text-balance"
      >
        {TITLE.map((word, index) => (
          <Fragment key={word}>
            {index > 0 ? " " : null}
            <span className="enter-word inline-block" style={stepStyle(index)}>
              {word}
            </span>
          </Fragment>
        ))}
      </h1>

      <div className="enter mt-7 grid gap-7 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-16" style={stepStyle(6)}>
        <p className="max-w-[60ch] text-lg text-pretty text-muted-foreground">
          Kumpulkan hasil test dari CI, temukan test flaky, dan tangkap regresi sebelum rilis. Bug, test manual, dan
          crowdtesting ada di tempat yang sama, dan notifikasi desktop muncul saat CI gagal.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link to="/register" data-testid="landing-cta-register">
              Daftar gratis
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/p/testpulse" data-testid="landing-cta-demo">
              Lihat demo project publik
            </Link>
          </Button>
        </div>
      </div>

      <div className="enter mt-12 sm:mt-14" style={stepStyle(9)}>
        <LiveConsole />
      </div>
    </section>
  );
}
