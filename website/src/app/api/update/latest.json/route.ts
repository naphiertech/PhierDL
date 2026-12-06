import { NextResponse } from "next/server";

import {
  computeDailyDeviceHash,
  extractClientCountry,
  extractClientIp,
  fetchUpstreamLatestJson,
  parseUpdateCheckParams,
  recordUpdateCheckInSupabase,
} from "@/lib/update-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const params = parseUpdateCheckParams(url.searchParams);

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const salt = process.env.SUPABASE_STATS_SALT?.trim() || serviceRoleKey || "";
  const dayUtc = new Date().toISOString().slice(0, 10);

  const upstreamPromise = fetchUpstreamLatestJson(
    fetch,
    process.env.GITHUB_RELEASES_TOKEN,
  );

  const statsPromise =
    params && supabaseUrl && serviceRoleKey && salt
      ? recordUpdateCheckInSupabase({
          dayUtc,
          version: params.version,
          target: params.target,
          arch: params.arch,
          country: extractClientCountry(request.headers),
          deviceHash: computeDailyDeviceHash(
            dayUtc,
            extractClientIp(request.headers),
            salt,
          ),
          supabaseUrl,
          serviceRoleKey,
        })
      : Promise.resolve(false);

  const [upstreamResult] = await Promise.allSettled([
    upstreamPromise,
    statsPromise,
  ]);

  const upstream =
    upstreamResult.status === "fulfilled" ? upstreamResult.value : null;

  if (!upstream) {
    return NextResponse.json(
      { error: "Unable to fetch upstream release manifest." },
      { status: 502 },
    );
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
