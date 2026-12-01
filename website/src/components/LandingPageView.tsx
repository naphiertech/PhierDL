import { BugReportSection } from "@/components/BugReportSection";
import { CompanionSection } from "@/components/CompanionSection";
import { ComparisonSection } from "@/components/ComparisonSection";
import { EngineChapter } from "@/components/EngineChapter";
import { FaqSection } from "@/components/FaqSection";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { Navbar } from "@/components/Navbar";
import { StackMarquee } from "@/components/StackMarquee";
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
        <StackMarquee />
        <EngineChapter />
        <CompanionSection release={release} />
        <ComparisonSection />
        <FaqSection />
        <BugReportSection release={release} />
      </main>
      <Footer release={release} />
    </div>
  );
}
