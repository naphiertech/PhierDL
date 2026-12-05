import { LandingPageView } from "@/components/LandingPageView";
import { fetchLatestRelease, fetchReleaseVersions } from "@/lib/releases";

export const revalidate = 300;

export default async function HomePage() {
  const [release, availableVersions] = await Promise.all([
    fetchLatestRelease(),
    fetchReleaseVersions(),
  ]);
  return (
    <LandingPageView
      release={release}
      availableVersions={availableVersions}
    />
  );
}
