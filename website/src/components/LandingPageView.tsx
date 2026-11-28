import { CompanionSection } from "@/components/CompanionSection";
import { ComparisonSection } from "@/components/ComparisonSection";
import { CtaBand } from "@/components/CtaBand";
import { FeatureBento } from "@/components/FeatureBento";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { Navbar } from "@/components/Navbar";
import { SpecStrip } from "@/components/SpecStrip";
import type { ReleaseInfo } from "@/lib/releases";

interface LandingPageViewProps {
  release: ReleaseInfo;
}

export function LandingPageView({ release }: LandingPageViewProps) {
  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <Navbar release={release} />
      <main>
        <Hero release={release} />
        <SpecStrip />
        <FeatureBento />
        <CompanionSection />
        <ComparisonSection />
        <CtaBand release={release} />
      </main>
      <Footer release={release} />
    </div>
  );
}
