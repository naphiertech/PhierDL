import { LandingPageView } from "@/components/LandingPageView";
import { fetchLatestRelease } from "@/lib/releases";

export const revalidate = 300;

export default async function HomePage() {
  const release = await fetchLatestRelease();
  return <LandingPageView release={release} />;
}
