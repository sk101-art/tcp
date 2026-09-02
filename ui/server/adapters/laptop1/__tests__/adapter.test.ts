import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { calculateFreshness } from "../freshness";
import { parseLaptop1Status } from "../schemas";
import { mapHealthResponse } from "../mapper";
import { readFrontendDataFile } from "../files";

vi.mock("../files", () => ({
  readFrontendDataFile: vi.fn(),
}));

describe("Laptop 1 Adapter", () => {
  describe("freshness", () => {
    it("should return fresh for < 15s", () => {
      const now = Date.now();
      const freshTime = new Date(now - 5000).toISOString();
      expect(calculateFreshness(freshTime)).toBe("fresh");
    });

    it("should return delayed for 15-30s", () => {
      const now = Date.now();
      const delayedTime = new Date(now - 20000).toISOString();
      expect(calculateFreshness(delayedTime)).toBe("delayed");
    });

    it("should return stale for > 30s", () => {
      const now = Date.now();
      const staleTime = new Date(now - 40000).toISOString();
      expect(calculateFreshness(staleTime)).toBe("stale");
    });
  });

  describe("schemas", () => {
    it("should parse valid status.json", () => {
      const valid = JSON.stringify({
        timestamp: "2026-09-01T10:02:45Z",
        system_health_score: 100,
        active_warnings: 0,
        services: []
      });
      expect(parseLaptop1Status(valid)).not.toBeNull();
    });

    it("should reject malformed JSON", () => {
      expect(parseLaptop1Status("invalid")).toBeNull();
      expect(parseLaptop1Status("{}")).toBeNull();
    });
  });

  describe("mapper", () => {
    it("should map health response correctly when available", () => {
      const statusData = { timestamp: new Date().toISOString(), system_health_score: 100, active_warnings: 0, services: [] };
      const integrationData = { alive: true, ready: true, phase2Ready: true };
      const res = mapHealthResponse(statusData, integrationData);
      expect(res.available).toBe(true);
      expect(res.frontendData.freshness).toBe("fresh");
      expect(res.pipeline.ready).toBe(true);
    });

    it("should map correctly when integration unavailable", () => {
      const res = mapHealthResponse(null, null);
      expect(res.available).toBe(false);
      expect(res.pipeline.alive).toBe(false);
    });
  });
});
