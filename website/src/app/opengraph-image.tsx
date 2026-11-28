import { ImageResponse } from "next/og";

import { SITE_CONFIG } from "@/config/site";

export const alt = "PhierDL — Local-first Rust Download Manager";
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
          backgroundColor: "#fafafa",
          backgroundImage:
            "radial-gradient(circle at 86% 16%, rgba(121, 40, 202, 0.16), transparent 42%), radial-gradient(circle at 14% 84%, rgba(0, 124, 240, 0.14), transparent 44%)",
          color: "#171717",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          <div
            style={{
              fontFamily: "monospace",
              fontSize: "16px",
              color: "#8f8f8f",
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
                backgroundColor: "#171717",
                color: "#ffffff",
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
              fontSize: "64px",
              fontWeight: 600,
              letterSpacing: "-2.4px",
              lineHeight: 1.05,
              maxWidth: "920px",
            }}
          >
            Downloads, engineered to the metal.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#4d4d4d",
              maxWidth: "820px",
              lineHeight: 1.4,
            }}
          >
            Multi-segment Rust HTTP engine · Universal MV3 HLS/DASH Stream
            Sniffer · 100% Free &amp; Open Source
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            borderTop: "1px solid #ebebeb",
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
