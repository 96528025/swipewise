import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/notte", () => ({
  ensureProfile: async () => "profile",
  startAgentSession: async () => { throw new Error("session unavailable"); },
}));

it("leaves a failed run after browser startup rejects so reload allows retry", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-run-"));
  vi.stubEnv("DATA_DIR", dir);
  vi.stubEnv("TRACEROOT_API_KEY", "");
  try {
    const { startRunInBackground } = await import("@/lib/runner");
    const { read } = await import("@/lib/store");
    await expect(startRunInBackground("pay-electric-bill")).rejects.toThrow("session unavailable");
    expect(read().runs[0]).toMatchObject({ status: "failed", endedAt: expect.any(String) });
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true });
  }
});
