import { ImageResponse } from "next/og";

import { SITE_CONFIG } from "@/config/site";

export const alt = "PhierDL — Downloads, built in Rust.";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const ASCII_BANNER_LINE =
  ". · : - = + * # % @ % # * + = - : · . . · : - = + * # % @ % # * + = - : · .";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          backgroundColor: "#0c0c0d",
          color: "#ededed",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontFamily: "monospace",
              fontSize: "16px",
              color: "#525252",
              letterSpacing: "2px",
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            {ASCII_BANNER_LINE}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
              fontSize: "24px",
              fontWeight: 600,
            }}
          >
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "6px",
                backgroundColor: "#ededed",
                color: "#0c0c0d",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "22px",
              }}
            >
              ↓
            </div>
            <span>{SITE_CONFIG.name}</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: "68px",
              fontWeight: 600,
              letterSpacing: "-2.8px",
              lineHeight: 1.02,
              maxWidth: "900px",
            }}
          >
            Downloads, built in Rust.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#a1a1a1",
              maxWidth: "820px",
              lineHeight: 1.4,
            }}
          >
            Multi-segment HTTP · Native BitTorrent &amp; Magnets · Universal
            Stream Sniffer · 100% Free &amp; Open Source
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255,255,255,0.12)",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#8f8f8f",
            fontFamily: "monospace",
          }}
        >
          <span>Windows 10/11 (x64) · Zero Telemetry</span>
          <span>github.com/naphiertech/PhierDL</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
