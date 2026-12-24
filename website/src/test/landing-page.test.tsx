import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BugReportSection } from "@/components/BugReportSection";
import {
  computePlaybackState,
  getCursorPose,
  SCENE_DURATION_MS,
} from "@/components/companion-tutorial/timeline";
import { LandingPageView } from "@/components/LandingPageView";
import {
  advancePreviewTransfers,
  INITIAL_TRANSFERS,
  toggleTransferPause,
} from "@/components/laptop-preview/state";
import { SITE_CONFIG } from "@/config/site";
import type { ReleaseInfo } from "@/lib/releases";

const TEST_RELEASE: ReleaseInfo = {
  version: "v1.0.0",
  downloadUrl:
    "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_x64-setup.exe",
  assetName: "PhierDL_1.0.0_x64-setup.exe",
  macDownloadUrl:
    "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/PhierDL_1.0.0_universal.dmg",
  macAssetName: "PhierDL_1.0.0_universal.dmg",
  companionZipUrl:
    "https://github.com/naphiertech/PhierDL/releases/download/v1.0.0/phierdl-browser-companion.zip",
  publishedAt: "2026-12-01T10:00:00Z",
  isFallback: false,
};

function stubBrowserApis(reducedMotion: boolean) {
  const fillText = vi.fn();
  const clearRect = vi.fn();
  const setTransform = vi.fn();
  const mockCtx = {
    clearRect,
    fillText,
    setTransform,
    font: "",
    fillStyle: "",
    textBaseline: "top",
  } as unknown as CanvasRenderingContext2D;

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(mockCtx);

  const raf = vi.fn().mockReturnValue(42);
  const caf = vi.fn();
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", caf);

  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches:
        query === "(prefers-reduced-motion: reduce)" ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );

  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );

  const intersectionCallbacks: IntersectionObserverCallback[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: IntersectionObserverCallback) {
        intersectionCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );

  const triggerIntersection = (isIntersecting: boolean) => {
    act(() => {
      for (const cb of intersectionCallbacks) {
        cb(
          [{ isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      }
    });
  };

  return { fillText, mockCtx, raf, caf, triggerIntersection };
}

describe("LandingPageView", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the Windows GitHub Releases CTA, honest platform note, Companion guide, and Naphier creator support links", () => {
    stubBrowserApis(true);

    render(<LandingPageView release={TEST_RELEASE} />);

    const downloadLinks = screen.getAllByRole("link", {
      name: /download for windows/i,
    });
    expect(downloadLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of downloadLinks) {
      expect(link).toHaveAttribute("href", TEST_RELEASE.downloadUrl);
    }

    const macDownloadLinks = screen.getAllByRole("link", {
      name: /download for macos/i,
    });
    expect(macDownloadLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of macDownloadLinks) {
      expect(link).toHaveAttribute("href", TEST_RELEASE.macDownloadUrl);
    }

    expect(screen.getAllByText(/v1\.0\.0/i).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/Linux builds planned/i).length,
    ).toBeGreaterThanOrEqual(1);

    // Browser Companion onboarding section & direct companion zip link
    expect(
      screen.getByRole("heading", { level: 2, name: /phierdl browser companion/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /download companion \(\.zip\)/i }),
    ).toHaveAttribute("href", TEST_RELEASE.companionZipUrl);
    expect(
      screen.getAllByText(/chrome:\/\/extensions/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/BitTorrent & Magnets/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByRole("button", {
        name: /does phierdl support bittorrent and magnet links/i,
      }),
    ).toBeInTheDocument();

    // Footer "Support the Creator" crediting Naphier with exact links
    const footer = screen.getByRole("contentinfo");
    expect(
      within(footer).getByText(/support the creator/i),
    ).toBeInTheDocument();
    expect(
      within(footer).getAllByText(/Naphier/i).length,
    ).toBeGreaterThanOrEqual(1);

    const creatorSiteLink = within(footer).getByRole("link", {
      name: /naphierawalie\.tech/i,
    });
    expect(creatorSiteLink).toHaveAttribute(
      "href",
      SITE_CONFIG.creator.websiteUrl,
    );

    const githubProfileLink = within(footer).getByRole("link", {
      name: /@naphiertech/i,
    });
    expect(githubProfileLink).toHaveAttribute(
      "href",
      SITE_CONFIG.creator.githubUrl,
    );

    const sponsorsLink = within(footer).getByRole("link", {
      name: /sponsor on github/i,
    });
    expect(sponsorsLink).toHaveAttribute(
      "href",
      SITE_CONFIG.creator.sponsorsUrl,
    );
  });

  it("lets visitors interact with the laptop PhierDL UI preview (filter transfers, pause/resume, inspect HLS ~ telemetry, toggle theme)", async () => {
    stubBrowserApis(true);
    const user = userEvent.setup();

    render(<LandingPageView release={TEST_RELEASE} />);

    const preview = screen.getByRole("region", {
      name: /interactive phierdl desktop preview/i,
    });

    // Shows seeded HLS stream with honest `~` estimated total
    expect(
      within(preview).getAllByText(/~166\.2 MB/i).length,
    ).toBeGreaterThanOrEqual(1);

    // Filter to Completed transfers — active HLS row hides, completed ISO stays visible
    await user.click(
      within(preview).getAllByRole("button", { name: /^completed/i })[0],
    );
    expect(
      within(preview).queryByText(/~166\.2 MB/i),
    ).not.toBeInTheDocument();
    expect(
      within(preview).getAllByText(/ubuntu-24\.04\.2-desktop-amd64\.iso/i)
        .length,
    ).toBeGreaterThanOrEqual(1);

    // Return to All transfers and select the HLS row to verify fragment telemetry in Inspector
    await user.click(
      within(preview).getAllByRole("button", { name: /^all/i })[0],
    );
    await user.click(
      within(preview).getByRole("button", {
        name: /select transfer.*episode 04/i,
      }),
    );
    expect(
      within(preview).getAllByText(/seg 48\/142/i).length,
    ).toBeGreaterThanOrEqual(1);

    // Pause a running transfer and verify status toggles to Paused
    const pauseButton = within(preview).getByRole("button", {
      name: /pause.*episode 04/i,
    });
    await user.click(pauseButton);
    expect(
      within(preview).getByRole("button", { name: /resume.*episode 04/i }),
    ).toBeInTheDocument();

    // Toggle inner preview light/dark chrome
    const themeToggle = within(preview).getByRole("button", {
      name: /switch preview to dark theme/i,
    });
    await user.click(themeToggle);
    expect(
      within(preview).getByRole("button", {
        name: /switch preview to light theme/i,
      }),
    ).toBeInTheDocument();
  });

  it("honors prefers-reduced-motion on the ASCII hero canvas, resolves valid Canvas 2D font, and cancels animation frames on unmount", () => {
    const reduced = stubBrowserApis(true);
    const { unmount: unmountReduced } = render(
      <LandingPageView release={TEST_RELEASE} />,
    );
    expect(reduced.raf).not.toHaveBeenCalled();
    expect(reduced.fillText).toHaveBeenCalled();
    expect(reduced.mockCtx.font).not.toContain("var(");
    unmountReduced();

    vi.restoreAllMocks();
    const animated = stubBrowserApis(false);
    const { unmount: unmountAnimated } = render(
      <LandingPageView release={TEST_RELEASE} />,
    );
    expect(animated.raf).toHaveBeenCalled();
    unmountAnimated();
    expect(animated.caf).toHaveBeenCalledWith(42);
  });

  it("reveals the interactive Rust engine popover on hover/focus and renders the dual-row tech stack marquee", async () => {
    stubBrowserApis(true);
    const user = userEvent.setup();

    render(<LandingPageView release={TEST_RELEASE} />);

    // Dual-row tech stack marquee exposes real PhierDL languages & packages (each with 1 seamless aria-hidden duplicate)
    const stackSection = screen.getByRole("region", {
      name: /technologies and packages powering phierdl/i,
    });
    for (const label of ["Tokio", "Tauri v2", "rusqlite", "yt-dlp", "FFmpeg"]) {
      expect(within(stackSection).getAllByText(label)).toHaveLength(2);
    }

    // Interactive "Rust" word in the hero headline reveals engine specs + emblem on hover and closes on Escape
    const rustButton = screen.getByRole("button", { name: /^rust$/i });
    const emblem = document.querySelector("[data-rust-emblem]");
    expect(rustButton).toHaveAttribute("aria-expanded", "false");
    expect(emblem).toHaveAttribute("data-rust-emblem", "hidden");

    await user.hover(rustButton);
    expect(rustButton).toHaveAttribute("aria-expanded", "true");
    expect(emblem).toHaveAttribute("data-rust-emblem", "visible");
    const tooltip = screen.getByRole("tooltip");
    expect(within(tooltip).getByText(/Rust Edition 2024/i)).toBeInTheDocument();
    expect(
      within(tooltip).getByText(/#!\[forbid\(unsafe_code\)\]/i),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(rustButton).toHaveAttribute("aria-expanded", "false");
    expect(emblem).toHaveAttribute("data-rust-emblem", "hidden");
  });

  it("plays the Browser Companion setup tutorial on scroll intersection and lets visitors jump across all 3 scenes", async () => {
    const { triggerIntersection } = stubBrowserApis(false);
    const user = userEvent.setup();

    render(<LandingPageView release={TEST_RELEASE} />);

    // Starts paused above the fold until scrolled into view
    expect(
      screen.getByRole("button", { name: /play setup tutorial/i }),
    ).toBeInTheDocument();

    // Scrolling into the Companion section auto-starts playback
    triggerIntersection(true);
    expect(
      screen.getByRole("button", { name: /pause setup tutorial/i }),
    ).toBeInTheDocument();

    // Clicking step 2 switches to Pair locally scene (PhierDL Settings → Browser integration + 127.0.0.1:47832)
    const companionSection = screen
      .getByRole("heading", { level: 2, name: /phierdl browser companion/i })
      .closest("section");
    expect(companionSection).not.toBeNull();
    await user.click(
      within(companionSection!).getByRole("button", { name: /pair locally/i }),
    );
    expect(
      within(companionSection!).getByText(/2\/3 · Pair locally/i),
    ).toBeInTheDocument();
    expect(
      within(companionSection!).getByText(/browser integration/i),
    ).toBeInTheDocument();
    expect(
      within(companionSection!).getAllByText(/127\.0\.0\.1:47832/i).length,
    ).toBeGreaterThanOrEqual(1);

    // Clicking step 3 switches to One-click handoff scene (real browser + Companion popup + Desktop handoff)
    await user.click(
      screen.getByRole("button", { name: /one-click handoff/i }),
    );
    expect(screen.getByText(/3\/3 · One-click handoff/i)).toBeInTheDocument();
    expect(screen.getByText(/Detected media/i)).toBeInTheDocument();
    expect(screen.getByText(/Intercept downloads/i)).toBeInTheDocument();

    // Pure timeline module steps through 4 beats per scene and settles on beat 3 under reduced motion
    expect(computePlaybackState(0, false).beat).toBe(0);
    expect(computePlaybackState(SCENE_DURATION_MS * 0.8, false).beat).toBe(3);
    expect(computePlaybackState(SCENE_DURATION_MS, true)).toMatchObject({
      sceneIndex: 1,
      beat: 3,
      sceneProgress: 1,
    });
    expect(getCursorPose(2, 2).clicking).toBe(true);

    // User can pause playback manually
    await user.click(
      screen.getByRole("button", { name: /pause setup tutorial/i }),
    );
    expect(
      screen.getByRole("button", { name: /play setup tutorial/i }),
    ).toBeInTheDocument();
  });

  it("transitions 2x2 showcase tiles between 3D artwork and interactive real-time PhierDL app views", async () => {
    stubBrowserApis(true);
    const user = userEvent.setup();

    render(<LandingPageView release={TEST_RELEASE} />);

    // Under reduced motion, all 4 tiles start on their 3D artwork
    const snifferToggle = screen.getByRole("button", {
      name: /show live app view for universal stream sniffer/i,
    });
    expect(snifferToggle).toHaveAttribute("aria-pressed", "false");

    // Clicking toggles smoothly to the live PhierDL Media Format Picker
    await user.click(snifferToggle);
    expect(
      screen.getByRole("button", {
        name: /show artwork for universal stream sniffer/i,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // Interactive format presets inside the live tile respond to clicks
    const audioPreset = screen.getByRole("button", {
      name: /audio only · m4a/i,
    });
    await user.click(audioPreset);
    expect(audioPreset).toHaveAttribute("aria-pressed", "true");

    // Clicking again flips back to the 3D monochrome sculpture
    await user.click(
      screen.getByRole("button", {
        name: /show artwork for universal stream sniffer/i,
      }),
    );
    expect(
      screen.getByRole("button", {
        name: /show live app view for universal stream sniffer/i,
      }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("advances active hero preview transfers in real time, freezes paused rows, and clears ~ estimate on HLS completion", () => {
    const ticked = advancePreviewTransfers(INITIAL_TRANSFERS, 1);
    const hlsTicked = ticked.find((t) => t.id === "hls-ep04");
    const httpTicked = ticked.find((t) => t.id === "blender-zip");

    expect(hlsTicked?.fragmentIndex).toBe(50);
    expect(hlsTicked?.downloadedMb).toBeGreaterThan(
      INITIAL_TRANSFERS[0].downloadedMb,
    );
    expect(httpTicked?.downloadedMb).toBeGreaterThan(
      INITIAL_TRANSFERS[1].downloadedMb,
    );

    // Paused transfers stay frozen on subsequent ticks
    const paused = toggleTransferPause(ticked, "blender-zip");
    const afterPauseTick = advancePreviewTransfers(paused, 2);
    expect(
      afterPauseTick.find((t) => t.id === "blender-zip")?.downloadedMb,
    ).toBe(httpTicked?.downloadedMb);

    // Running HLS to its final fragment clears totalIsEstimate (~) and marks completed
    let current = INITIAL_TRANSFERS;
    for (let step = 1; step <= 60; step++) {
      current = advancePreviewTransfers(current, step);
    }
    const hlsDone = current.find((t) => t.id === "hls-ep04");
    expect(hlsDone?.status).toBe("completed");
    expect(hlsDone?.totalIsEstimate).toBe(false);
    expect(hlsDone?.percent).toBe(100);
  });

  it("renders the 6-item collapsible FAQ accordion collapsed by default and toggles answers on click", async () => {
    stubBrowserApis(true);
    const user = userEvent.setup();

    render(<LandingPageView release={TEST_RELEASE} />);

    const faqSection = screen.getByRole("region", {
      name: /questions, answered\./i,
    });
    const triggers = within(faqSection).getAllByRole("button");
    expect(triggers).toHaveLength(6);
    for (const btn of triggers) {
      expect(btn).toHaveAttribute("aria-expanded", "false");
    }

    const ytDlpQuestion = within(faqSection).getByRole("button", {
      name: /do i need to install yt-dlp or ffmpeg manually/i,
    });
    await user.click(ytDlpQuestion);
    expect(ytDlpQuestion).toHaveAttribute("aria-expanded", "true");
    expect(
      within(faqSection).getByText(/Settings → Media tools/i),
    ).toBeInTheDocument();

    await user.click(ytDlpQuestion);
    expect(ytDlpQuestion).toHaveAttribute("aria-expanded", "false");
  });

  it("validates and submits the Bug Report form to /api/bug-report and displays the created GitHub Issue link", async () => {
    stubBrowserApis(true);
    const mockFetch = vi.fn().mockImplementation(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/bug-report" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({ ok: true, token: "1700000000000.abcdef1234567890.sig" }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/bug-report" && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              ok: true,
              issueNumber: 42,
              issueUrl: "https://github.com/naphiertech/PhierDL/issues/42",
            }),
            { status: 201, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    );
    vi.stubGlobal("fetch", mockFetch);

    const user = userEvent.setup();
    render(<LandingPageView release={TEST_RELEASE} />);

    const bugSection = screen.getByRole("region", { name: /report a bug\./i });
    const submitBtn = within(bugSection).getByRole("button", {
      name: /submit bug report/i,
    });

    // Submitting empty form surfaces accessible inline validation errors
    await user.click(submitBtn);
    expect(
      within(bugSection).getByText(/enter a short summary between 6 and 120 characters/i),
    ).toBeInTheDocument();

    // PhierDL version selector lists released desktop versions as a dropdown
    const versionSelect = within(bugSection).getByLabelText(
      /phierdl version/i,
    ) as HTMLSelectElement;
    expect(versionSelect.tagName).toBe("SELECT");
    expect(
      Array.from(versionSelect.options).map((o) => o.value),
    ).toEqual(expect.arrayContaining(["v1.2.0", "v1.1.0", "v1.0.0"]));
    await user.selectOptions(versionSelect, "v1.2.0");
    expect(versionSelect.value).toBe("v1.2.0");

    // Fill valid fields and submit
    await user.type(
      within(bugSection).getByLabelText(/short summary/i),
      "Stalls when resuming HLS stream",
    );
    await user.type(
      within(bugSection).getByLabelText(/what happened\?/i),
      "Paused an HLS stream midway and clicking resume left the transfer stuck at 0 B/s.",
    );
    await user.type(
      within(bugSection).getByLabelText(/error message or log output/i),
      "yt-dlp exited with code 1",
    );
    await user.click(submitBtn);

    expect(
      await within(bugSection).findByText(/bug report filed \(#42\)/i),
    ).toBeInTheDocument();
    expect(
      within(bugSection).getByRole("link", { name: /view github issue/i }),
    ).toHaveAttribute(
      "href",
      "https://github.com/naphiertech/PhierDL/issues/42",
    );
  });

  it("blocks gibberish on the client and requires + forwards the Turnstile token when configured", async () => {
    stubBrowserApis(true);

    let capturedCallback: ((token: string) => void) | undefined;
    const renderMock = vi.fn().mockImplementation(
      (
        _el: HTMLElement,
        opts: { callback?: (token: string) => void },
      ) => {
        capturedCallback = opts.callback;
        return "widget-1";
      },
    );
    const resetMock = vi.fn();
    const removeMock = vi.fn();
    window.turnstile = {
      render: renderMock,
      reset: resetMock,
      remove: removeMock,
    };

    const postedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn().mockImplementation(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/bug-report" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({ ok: true, token: "1700000000000.abcdef1234567890.sig" }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/bug-report" && init?.method === "POST") {
          postedBodies.push(JSON.parse(String(init.body)));
          return new Response(
            JSON.stringify({
              ok: true,
              issueNumber: 99,
              issueUrl: "https://github.com/naphiertech/PhierDL/issues/99",
            }),
            { status: 201, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    );
    vi.stubGlobal("fetch", mockFetch);

    const user = userEvent.setup();
    const { unmount } = render(
      <BugReportSection
        release={TEST_RELEASE}
        turnstileSiteKey="0x4AAAAAA_test_site_key"
      />,
    );

    await waitFor(() => {
      expect(renderMock).toHaveBeenCalledTimes(1);
    });

    const summaryInput = screen.getByLabelText(/short summary/i);
    const versionSelect = screen.getByLabelText(/phierdl version/i);
    const descriptionInput = screen.getByLabelText(/what happened\?/i);
    const submitBtn = screen.getByRole("button", { name: /submit bug report/i });

    // Keyboard mash is blocked client-side before any POST.
    await user.type(summaryInput, "dasdasasdasdsadasddasdasasdasdsadasd");
    await user.type(
      descriptionInput,
      "dasdasasdasdsadasddasdasasdasdsadasddasdasasdasdsadasd",
    );
    await user.click(submitBtn);

    expect(screen.getByText(/clear, readable summary/i)).toBeInTheDocument();
    expect(screen.getByText(/clear description/i)).toBeInTheDocument();
    expect(postedBodies).toHaveLength(0);

    // Fix fields, attempt submit before completing Turnstile -> blocked locally.
    await user.selectOptions(versionSelect, "v1.1.0");
    await user.clear(summaryInput);
    await user.type(summaryInput, "Installer icon missing on taskbar");
    await user.clear(descriptionInput);
    await user.type(
      descriptionInput,
      "Installed PhierDL on Windows 11 and pinned it to the taskbar, but the icon rendered blank.",
    );
    await user.click(submitBtn);

    expect(
      screen.getByText(/complete the human verification check/i),
    ).toBeInTheDocument();
    expect(postedBodies).toHaveLength(0);

    // Simulate Turnstile verification passing, then submit succeeds with token.
    act(() => {
      capturedCallback?.("cf-turnstile-test-token-123");
    });
    await user.click(submitBtn);

    expect(
      await screen.findByText(/bug report filed \(#99\)/i),
    ).toBeInTheDocument();
    expect(postedBodies).toHaveLength(1);
    expect(postedBodies[0]?.turnstileToken).toBe("cf-turnstile-test-token-123");

    unmount();
    delete window.turnstile;
  });
});
