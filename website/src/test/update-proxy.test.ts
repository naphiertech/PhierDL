import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/update/latest.json/route";
import {
  computeDailyDeviceHash,
  extractClientCountry,
  parseUpdateCheckParams,
  recordUpdateCheckInSupabase,
  UPSTREAM_LATEST_JSON_URL,
} from "@/lib/update-proxy";

describe("update-proxy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("validates allowed SemVer, target, and arch query parameters and rejects spoofed inputs", () => {
    expect(
      parseUpdateCheckParams(
        new URLSearchParams("v=1.2.2&target=windows&arch=x86_64"),
      ),
    ).toEqual({
      version: "1.2.2",
      target: "windows",
      arch: "x86_64",
    });

    expect(
      parseUpdateCheckParams(
        new URLSearchParams("v=v1.3.0-rc.1&target=Darwin&arch=aarch64"),
      ),
    ).toEqual({
      version: "1.3.0-rc.1",
      target: "darwin",
      arch: "aarch64",
    });

    // Rejects bogus major versions, unknown targets, unknown arches, or missing fields.
    expect(
      parseUpdateCheckParams(
        new URLSearchParams("v=999.0.0&target=windows&arch=x86_64"),
      ),
    ).toBeNull();
    expect(
      parseUpdateCheckParams(
        new URLSearchParams("v=1.2.2&target=android&arch=x86_64"),
      ),
    ).toBeNull();
    expect(
      parseUpdateCheckParams(
        new URLSearchParams("v=1.2.2&target=windows&arch=sparc"),
      ),
    ).toBeNull();
    expect(
      parseUpdateCheckParams(new URLSearchParams("target=windows&arch=x86_64")),
    ).toBeNull();
  });

  it("computes daily-salted SHA-256 device hashes without exposing raw IPs", () => {
    const ip = "203.0.113.42";
    const h1 = computeDailyDeviceHash("2026-12-06", ip, "secret-salt");
    const h1Again = computeDailyDeviceHash("2026-12-06", ip, "secret-salt");
    const hNextDay = computeDailyDeviceHash("2026-12-07", ip, "secret-salt");

    expect(h1).toHaveLength(64);
    expect(h1).toBe(h1Again);
    expect(h1).not.toBe(hNextDay);
    expect(h1).not.toContain(ip);
  });

  it("extracts valid 2-letter Vercel country headers with XX fallback", () => {
    expect(extractClientCountry(new Headers({ "x-vercel-ip-country": "ph" }))).toBe("PH");
    expect(extractClientCountry(new Headers({ "x-vercel-ip-country": "US" }))).toBe("US");
    expect(extractClientCountry(new Headers({ "x-vercel-ip-country": "USA" }))).toBe("XX");
    expect(extractClientCountry(new Headers())).toBe("XX");
  });

  it("posts expected RPC payload to Supabase, falls back on 404, and fails open when unconfigured or offline", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));

    const recorded = await recordUpdateCheckInSupabase({
      dayUtc: "2026-12-06",
      version: "1.2.2",
      target: "windows",
      arch: "x86_64",
      country: "ph",
      deviceHash: "abc123",
      supabaseUrl: "https://example.supabase.co/",
      serviceRoleKey: "srv_secret",
      fetchImpl: mockFetch,
    });

    expect(recorded).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://example.supabase.co/rest/v1/rpc/record_update_check",
      expect.objectContaining({
        method: "POST",
        headers: {
          apikey: "srv_secret",
          Authorization: "Bearer srv_secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_day: "2026-12-06",
          p_version: "1.2.2",
          p_target: "windows",
          p_arch: "x86_64",
          p_device_hash: "abc123",
          p_country: "PH",
        }),
      }),
    );

    // Falls back once when 6-arg RPC returns 404.
    const fallbackFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(
      await recordUpdateCheckInSupabase({
        dayUtc: "2026-12-06",
        version: "1.2.2",
        target: "windows",
        arch: "x86_64",
        country: "DE",
        deviceHash: "abc123",
        supabaseUrl: "https://example.supabase.co",
        serviceRoleKey: "srv_secret",
        fetchImpl: fallbackFetch,
      }),
    ).toBe(true);
    expect(fallbackFetch).toHaveBeenCalledTimes(2);
    expect(fallbackFetch).toHaveBeenLastCalledWith(
      "https://example.supabase.co/rest/v1/rpc/record_update_check",
      expect.objectContaining({
        body: JSON.stringify({
          p_day: "2026-12-06",
          p_version: "1.2.2",
          p_target: "windows",
          p_arch: "x86_64",
          p_device_hash: "abc123",
        }),
      }),
    );

    // Skips cleanly when env vars are missing.
    expect(
      await recordUpdateCheckInSupabase({
        dayUtc: "2026-12-06",
        version: "1.2.2",
        target: "windows",
        arch: "x86_64",
        deviceHash: "abc123",
        fetchImpl: mockFetch,
      }),
    ).toBe(false);

    // Swallows network errors cleanly.
    const failingFetch = vi.fn().mockRejectedValue(new Error("timeout"));
    expect(
      await recordUpdateCheckInSupabase({
        dayUtc: "2026-12-06",
        version: "1.2.2",
        target: "windows",
        arch: "x86_64",
        deviceHash: "abc123",
        supabaseUrl: "https://example.supabase.co",
        serviceRoleKey: "srv_secret",
        fetchImpl: failingFetch,
      }),
    ).toBe(false);
  });

  it("GET returns upstream latest.json verbatim and triggers Supabase recording with country when configured", async () => {
    const manifestJson = JSON.stringify({
      version: "1.2.2",
      platforms: { "windows-x86_64": { signature: "sig", url: "https://example.com/setup.exe" } },
    });

    const calledUrls: string[] = [];
    let rpcBody = "";
    const mockFetch = vi.fn().mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      if (url === UPSTREAM_LATEST_JSON_URL) {
        return new Response(manifestJson, { status: 200 });
      }
      rpcBody = typeof init?.body === "string" ? init.body : "";
      return new Response(null, { status: 204 });
    });

    vi.stubGlobal("fetch", mockFetch);
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv_secret");

    const req = new Request(
      "https://phierdl.vercel.app/api/update/latest.json?v=1.2.1&target=windows&arch=x86_64",
      {
        headers: {
          "x-forwarded-for": "198.51.100.9",
          "x-vercel-ip-country": "PH",
        },
      },
    );

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(manifestJson);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(calledUrls).toContain(UPSTREAM_LATEST_JSON_URL);
    expect(calledUrls).toContain(
      "https://example.supabase.co/rest/v1/rpc/record_update_check",
    );
    expect(JSON.parse(rpcBody)).toMatchObject({ p_country: "PH" });
  });
});
