import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import { domainRouter } from "../index";
import * as files from "../files";

function createTestApp() {
  const app = express();
  app.use("/api", domainRouter);
  return app;
}

describe("Gateway simulated flag forwarding", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards simulated: true on /api/system/snapshot and /api/incidents/:id when engine run is simulated", async () => {
    vi.spyOn(files, "readFrontendDataFile").mockImplementation(async (name: string) => {
      if (name === "processed_incidents.json") {
        return JSON.stringify({
          generated_at: "2026-09-05T00:00:00Z",
          incidents: [
            {
              incident_event: {
                incident_id: "order-service_51",
                target_service: "order-service",
                severity: "HIGH",
                status: "OPEN",
                summary: "Test simulated incident",
              },
            },
          ],
        });
      }
      return null;
    });

    vi.spyOn(files, "readCanonicalTopology").mockResolvedValue(null as any);
    vi.spyOn(files, "readStatusBarPipeline").mockResolvedValue(null as any);

    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes("/api/runs/current")) {
        return new Response(
          JSON.stringify({
            run_id: "run_sim_1",
            incident_id: "order-service_51",
            state: "COMPLETED",
            simulated: true,
            result: { simulated: true },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return realFetch(input, init);
    });

    const app = createTestApp();
    const server = app.listen(0);
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const snapRes = await fetch(`${baseUrl}/api/system/snapshot`);
      expect(snapRes.status).toBe(200);
      const snapJson = await snapRes.json();
      expect(snapJson.simulated).toBe(true);

      const incRes = await fetch(`${baseUrl}/api/incidents/order-service_51`);
      expect(incRes.status).toBe(200);
      const incJson = await incRes.json();
      expect(incJson.simulated).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
