import { describe, expect, it } from "vitest";
import { embedUrl, viewerAspectRatio } from "@/lib/notte";

describe("live viewer", () => {
  it("appends embed params to a viewer URL that already has a query", () =>
    expect(embedUrl("https://console.notte.cc/static/viewer?ws=wss://x&jwt=y")).toBe(
      "https://console.notte.cc/static/viewer?ws=wss://x&jwt=y&mode=embed-minimal&interactive=1",
    ));
  it("defaults to the 1280x800 desktop viewport", () => expect(viewerAspectRatio()).toBe("1280 / 800"));
});
