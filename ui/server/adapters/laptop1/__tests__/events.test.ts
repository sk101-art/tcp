import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  Laptop1EventHub,
  EventRingBuffer,
  Laptop1Event,
} from "../events";
import { Response, Request } from "express";

function createMockResponse(): {
  res: Partial<Response>;
  written: string[];
  headers: Record<string, any>;
  statusCode: number;
} {
  const written: string[] = [];
  const headers: Record<string, any> = {};
  let statusCode = 200;

  const res: Partial<Response> = {
    writeHead: vi.fn((code: number, hdrs: any) => {
      statusCode = code;
      Object.assign(headers, hdrs);
      return res as Response;
    }),
    write: vi.fn((chunk: any) => {
      written.push(typeof chunk === "string" ? chunk : chunk.toString());
      return true;
    }),
    end: vi.fn(),
  };

  return { res, written, headers, statusCode };
}

describe("Laptop 1 Event Hub & SSE Test Suite (Phase 3)", () => {
  let hub: Laptop1EventHub;

  beforeEach(() => {
    hub = new Laptop1EventHub({
      gatewayInstanceId: "gw-test-1234",
      ringBufferSize: 10, // Small buffer for testing bounds
      debounceMs: 10,
      pipelinePollMs: 100,
      freshnessPollMs: 100,
      heartbeatMs: 100,
    });
  });

  afterEach(() => {
    hub.stop();
  });

  describe("1. Ring Buffer Semantics", () => {
    it("should maintain bounded size and drop oldest events", () => {
      const rb = new EventRingBuffer(3);
      const ev1 = { sequence: 1, eventId: "gw:1" } as Laptop1Event;
      const ev2 = { sequence: 2, eventId: "gw:2" } as Laptop1Event;
      const ev3 = { sequence: 3, eventId: "gw:3" } as Laptop1Event;
      const ev4 = { sequence: 4, eventId: "gw:4" } as Laptop1Event;

      rb.push(ev1);
      rb.push(ev2);
      rb.push(ev3);
      expect(rb.count).toBe(3);

      rb.push(ev4);
      expect(rb.count).toBe(3);
      expect(rb.getAll().map(e => e.sequence)).toEqual([2, 3, 4]);
    });

    it("should return missed events when sequence is within retained buffer", () => {
      const rb = new EventRingBuffer(5);
      rb.push({ sequence: 1 } as Laptop1Event);
      rb.push({ sequence: 2 } as Laptop1Event);
      rb.push({ sequence: 3 } as Laptop1Event);
      rb.push({ sequence: 4 } as Laptop1Event);

      const missed = rb.getSince(2);
      expect(missed).not.toBeNull();
      expect(missed?.map(e => e.sequence)).toEqual([3, 4]);
    });

    it("should return null (resync required) when requested sequence was evicted", () => {
      const rb = new EventRingBuffer(2);
      rb.push({ sequence: 10 } as Laptop1Event);
      rb.push({ sequence: 11 } as Laptop1Event);
      rb.push({ sequence: 12 } as Laptop1Event); // 10 is evicted

      const missed = rb.getSince(9);
      expect(missed).toBeNull();
    });

    it("should return empty array if client sequence is up to date", () => {
      const rb = new EventRingBuffer(5);
      rb.push({ sequence: 1 } as Laptop1Event);
      rb.push({ sequence: 2 } as Laptop1Event);

      const missed = rb.getSince(2);
      expect(missed).toEqual([]);
    });
  });

  describe("2. Sequence Numbers & Event IDs", () => {
    it("should generate monotonically increasing sequence numbers and unique event IDs", () => {
      hub.isInitialized = true;
      const ev1 = hub.emitEvent("system.summary.updated", { count: 1 });
      const ev2 = hub.emitEvent("system.summary.updated", { count: 2 });
      const ev3 = hub.emitEvent("system.summary.updated", { count: 3 });

      expect(ev1.sequence).toBe(1);
      expect(ev2.sequence).toBe(2);
      expect(ev3.sequence).toBe(3);

      expect(ev1.eventId).toBe("gw-test-1234:1");
      expect(ev2.eventId).toBe("gw-test-1234:2");
      expect(ev3.eventId).toBe("gw-test-1234:3");
    });
  });

  describe("3. SSE Connection Handshake & Reconnect", () => {
    it("should set SSE headers and send retry hint and stream.ready on fresh connection", () => {
      const { res, written, headers } = createMockResponse();
      const mockReq = { headers: {}, query: {}, on: vi.fn() } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      expect(headers["Content-Type"]).toBe("text/event-stream");
      expect(headers["Cache-Control"]).toBe("no-cache, no-transform");
      expect(written[0]).toBe("retry: 1000\n\n");
      expect(written[1]).toContain("event: stream.ready");
      expect(written[1]).toContain('"gatewayInstanceId":"gw-test-1234"');
      expect(written[1]).toContain('"replayApplied":false');
      expect(hub.subscriberCount).toBe(1);
    });

    it("should handle exact newest sequence with zero replay, no resync required, and replayApplied=true", () => {
      hub.isInitialized = true;
      hub.emitEvent("system.summary.updated", { step: 1 });
      hub.emitEvent("system.summary.updated", { step: 2 });
      hub.emitEvent("system.summary.updated", { step: 3 });

      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:3" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const replayedFrames = written.filter(w => w.startsWith("id: gw-test-1234:"));
      expect(replayedFrames.length).toBe(0); // 0 replayed

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeUndefined();

      const readyFrame = written.find(w => w.includes("stream.ready"));
      expect(readyFrame).toContain('"replayApplied":true');
      expect(readyFrame).toContain('"resyncRequired":false');
    });

    it("should replay missed events in order on reconnect with older retained sequence", () => {
      hub.isInitialized = true;
      hub.emitEvent("system.summary.updated", { step: 1 });
      hub.emitEvent("system.summary.updated", { step: 2 });
      hub.emitEvent("system.summary.updated", { step: 3 });

      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:1" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const replayedFrames = written.filter(w => w.startsWith("id: gw-test-1234:"));
      expect(replayedFrames.length).toBe(2);
      expect(replayedFrames[0]).toContain("id: gw-test-1234:2");
      expect(replayedFrames[1]).toContain("id: gw-test-1234:3");

      const readyFrame = written.find(w => w.includes("stream.ready"));
      expect(readyFrame).toContain('"replayApplied":true');
    });

    it("should send stream.resync_required when Last-Event-ID has gateway instance mismatch", () => {
      hub.isInitialized = true;
      hub.emitEvent("system.summary.updated", { step: 1 });

      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-old-instance:1" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"gateway_instance_mismatch"');

      const readyFrame = written.find(w => w.includes("stream.ready"));
      expect(readyFrame).toContain('"replayApplied":false');
      expect(readyFrame).toContain('"resyncRequired":true');
    });

    it("should send stream.resync_required when Last-Event-ID was evicted from ring buffer", () => {
      hub.isInitialized = true;
      for (let i = 1; i <= 15; i++) {
        hub.emitEvent("system.summary.updated", { step: i });
      }

      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:2" }, // 2 was evicted (buffer holds 6-15)
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"event_evicted_from_buffer"');

      const readyFrame = written.find(w => w.includes("stream.ready"));
      expect(readyFrame).toContain('"replayApplied":false');
      expect(readyFrame).toContain('"resyncRequired":true');
    });

    it("should send stream.resync_required with sequence_ahead_of_gateway for future sequence IDs", () => {
      hub.isInitialized = true;
      hub.emitEvent("system.summary.updated", { step: 1 });
      hub.emitEvent("system.summary.updated", { step: 2 });

      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:999" }, // Future sequence > 2
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"sequence_ahead_of_gateway"');

      const readyFrame = written.find(w => w.includes("stream.ready"));
      expect(readyFrame).toContain('"replayApplied":false');
      expect(readyFrame).toContain('"resyncRequired":true');
    });

    it("should send stream.resync_required with invalid_last_event_id for malformed ID without colon", () => {
      hub.isInitialized = true;
      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "abc" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"invalid_last_event_id"');
    });

    it("should send stream.resync_required with invalid_last_event_id for nonnumeric sequence", () => {
      hub.isInitialized = true;
      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:abc" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"invalid_last_event_id"');
    });

    it("should send stream.resync_required with invalid_last_event_id for negative sequence", () => {
      hub.isInitialized = true;
      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:-5" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"invalid_last_event_id"');
    });

    it("should send stream.resync_required with invalid_last_event_id for extra-colon malformed ID", () => {
      hub.isInitialized = true;
      const { res, written } = createMockResponse();
      const mockReq = {
        headers: { "last-event-id": "gw-test-1234:1:extra" },
        query: {},
        on: vi.fn(),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);

      const resyncFrame = written.find(w => w.includes("stream.resync_required"));
      expect(resyncFrame).toBeDefined();
      expect(resyncFrame).toContain('"reason":"invalid_last_event_id"');
    });

    it("should unregister client on close event (dead client cleanup)", () => {
      const { res } = createMockResponse();
      let closeHandler: (() => void) | null = null;
      const mockReq = {
        headers: {},
        query: {},
        on: vi.fn((evt: string, cb: () => void) => {
          if (evt === "close") closeHandler = cb;
        }),
      } as unknown as Request;

      hub.handleSseConnection(mockReq, res as Response);
      expect(hub.subscriberCount).toBe(1);

      // Trigger disconnect
      if (closeHandler) (closeHandler as () => void)();
      expect(hub.subscriberCount).toBe(0);
    });
  });

  describe("4. Domain Content Processors & Deduplication", () => {
    it("should not emit duplicate events when status.json is rewritten with identical normalized content", () => {
      hub.isInitialized = true;
      const initialStatus = JSON.stringify({
        timestamp: "2026-09-02T12:00:00Z",
        system_health_score: 95,
        active_warnings: 0,
        services: [
          {
            name: "auth-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 1.0,
            memory_percent: 50.0,
            anomaly_score: 0.0,
            health_score: 95,
            dependency_states: {},
          },
        ],
      });

      // Establish baseline
      hub.processStatusContent(initialStatus, false);
      expect(hub.currentSequence).toBe(0);

      // Rewrite with same content
      hub.processStatusContent(initialStatus, true);
      expect(hub.currentSequence).toBe(0); // No event emitted
    });

    it("should emit infrastructure.service.updated and infrastructure.updated on service state change", () => {
      hub.isInitialized = true;
      const initialStatus = JSON.stringify({
        timestamp: "2026-09-02T12:00:00Z",
        system_health_score: 95,
        active_warnings: 0,
        services: [
          {
            name: "auth-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 1.0,
            memory_percent: 50.0,
            anomaly_score: 0.0,
            health_score: 95,
            dependency_states: {},
          },
        ],
      });
      hub.processStatusContent(initialStatus, false);

      const updatedStatus = JSON.stringify({
        timestamp: "2026-09-02T12:00:05Z",
        system_health_score: 85,
        active_warnings: 1,
        services: [
          {
            name: "auth-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 85.0, // Changed
            memory_percent: 50.0,
            anomaly_score: 10.0,
            health_score: 85, // Changed: now degraded
            dependency_states: {},
          },
        ],
      });

      hub.processStatusContent(updatedStatus, true);

      const events = hub.getAllEvents();
      const eventTypes = events.map(e => e.eventType);
      expect(eventTypes).toContain("system.summary.updated");
      expect(eventTypes).toContain("infrastructure.service.updated");
      expect(eventTypes).toContain("infrastructure.updated");

      const serviceEvent = events.find(e => e.eventType === "infrastructure.service.updated");
      expect(serviceEvent?.payload.healthState).toBe("degraded");
      expect(serviceEvent?.payload.healthScore).toBe(85);
    });

    it("should emit telemetry.point for newly appended points and deduplicate rewrites", () => {
      hub.isInitialized = true;
      const basePoints = [
        {
          timestamp: "2026-09-02T12:00:00Z",
          container: "api-service",
          cpu_percent: 10,
          memory_percent: 40,
          network_rx: 100,
          network_tx: 200,
        },
      ];

      // Initial baseline
      hub.processTimeSeriesContent(JSON.stringify(basePoints), false);
      expect(hub.currentSequence).toBe(0);

      // Append new point
      const appendedPoints = [
        ...basePoints,
        {
          timestamp: "2026-09-02T12:00:05Z",
          container: "api-service",
          cpu_percent: 15,
          memory_percent: 42,
          network_rx: 150,
          network_tx: 250,
        },
      ];

      hub.processTimeSeriesContent(JSON.stringify(appendedPoints), true);
      expect(hub.currentSequence).toBe(1);

      const ev = hub.getAllEvents()[0];
      expect(ev.eventType).toBe("telemetry.point");
      expect(ev.payload.cpu).toBe(15);
      expect(ev.payload.container).toBe("api-service");

      // Re-process identical appended dataset -> no duplicate
      hub.processTimeSeriesContent(JSON.stringify(appendedPoints), true);
      expect(hub.currentSequence).toBe(1);
    });

    it("should safely handle telemetry truncation/rotation without flooding", () => {
      hub.isInitialized = true;
      const initialPoints = [
        {
          timestamp: "2026-09-02T12:00:00Z",
          container: "service-a",
          cpu_percent: 10,
          memory_percent: 20,
          network_rx: 0,
          network_tx: 0,
        },
      ];
      hub.processTimeSeriesContent(JSON.stringify(initialPoints), false);

      // Truncated/reset dataset with older or reset timestamps
      const resetPoints = [
        {
          timestamp: "2026-09-02T11:00:00Z", // 1 hour older
          container: "service-a",
          cpu_percent: 5,
          memory_percent: 10,
          network_rx: 0,
          network_tx: 0,
        },
      ];

      hub.processTimeSeriesContent(JSON.stringify(resetPoints), true);
      // Should detect reset and NOT emit historical items as new
      expect(hub.currentSequence).toBe(0);
    });

    it("should emit health_history.point for newly appended items", () => {
      hub.isInitialized = true;
      const initial = {
        health_history: [
          { timestamp: "2026-09-02T12:00:00Z", score: 100 },
        ],
      };
      hub.processAnalyticsContent(JSON.stringify(initial), false);

      const appended = {
        health_history: [
          { timestamp: "2026-09-02T12:00:00Z", score: 100 },
          { timestamp: "2026-09-02T12:00:05Z", score: 95 },
        ],
      };
      hub.processAnalyticsContent(JSON.stringify(appended), true);

      expect(hub.currentSequence).toBe(1);
      const ev = hub.getAllEvents()[0];
      expect(ev.eventType).toBe("health_history.point");
      expect(ev.payload.score).toBe(95);
    });

    it("should emit incident.created on new incident and incident.updated on modification", () => {
      hub.isInitialized = true;
      const initialIncidents = {
        generated_at: "2026-09-02T12:00:00Z",
        incidents: [
          {
            incident_event: {
              incident_id: "order-service_1",
              target_service: "order-service",
              severity: "LOW",
              priority_score: 20,
              occurrence_count: 1,
            },
            earliest_ts: "2026-09-02T12:00:00Z",
            latest_ts: "2026-09-02T12:00:00Z",
            telemetry_evidence: { log_cluster_template: "Error 1" },
          },
        ],
      };
      hub.processIncidentsContent(JSON.stringify(initialIncidents), false);
      expect(hub.currentSequence).toBe(0);

      // 1. Add new incident
      const newIncidents = {
        generated_at: "2026-09-02T12:05:00Z",
        incidents: [
          ...initialIncidents.incidents,
          {
            incident_event: {
              incident_id: "payment-service_2",
              target_service: "payment-service",
              severity: "HIGH",
              priority_score: 80,
              occurrence_count: 5,
            },
            earliest_ts: "2026-09-02T12:05:00Z",
            latest_ts: "2026-09-02T12:05:00Z",
            telemetry_evidence: { log_cluster_template: "Timeout" },
          },
        ],
      };
      hub.processIncidentsContent(JSON.stringify(newIncidents), true);

      expect(hub.currentSequence).toBe(1);
      expect(hub.getAllEvents()[0].eventType).toBe("incident.created");
      expect(hub.getAllEvents()[0].payload.id).toBe("payment-service_2");

      // 2. Update existing incident (occurrence count increased)
      const updatedIncidents = {
        generated_at: "2026-09-02T12:10:00Z",
        incidents: [
          initialIncidents.incidents[0],
          {
            incident_event: {
              incident_id: "payment-service_2",
              target_service: "payment-service",
              severity: "CRITICAL", // Changed
              priority_score: 95, // Changed
              occurrence_count: 15,
            },
            earliest_ts: "2026-09-02T12:05:00Z",
            latest_ts: "2026-09-02T12:10:00Z",
            telemetry_evidence: { log_cluster_template: "Timeout" },
          },
        ],
      };
      hub.processIncidentsContent(JSON.stringify(updatedIncidents), true);

      expect(hub.currentSequence).toBe(2);
      expect(hub.getAllEvents()[1].eventType).toBe("incident.updated");
      expect(hub.getAllEvents()[1].payload.severity).toBe("CRITICAL");
    });

    it("should emit topology.updated only on structural changes (not metrics changes)", () => {
      hub.isInitialized = true;
      const initialCompose = `
services:
  api-service:
    labels:
      - architecture.role=gateway
`;
      hub.processTopologyContent(initialCompose, false);
      expect(hub.currentSequence).toBe(0);

      // Re-processing identical compose -> no event
      hub.processTopologyContent(initialCompose, true);
      expect(hub.currentSequence).toBe(0);

      // Structural change: new service added
      const updatedCompose = `
services:
  api-service:
    labels:
      - architecture.role=gateway
  auth-service:
    labels:
      - architecture.role=auth
`;
      hub.processTopologyContent(updatedCompose, true);
      expect(hub.currentSequence).toBe(1);
      expect(hub.getAllEvents()[0].eventType).toBe("topology.updated");
    });
  });

  describe("5. Multi-Client & Heartbeat", () => {
    it("should broadcast events to all active subscribers simultaneously", () => {
      hub.isInitialized = true;
      const c1 = createMockResponse();
      const c2 = createMockResponse();
      const c3 = createMockResponse();

      const mockReq = { headers: {}, query: {}, on: vi.fn() } as unknown as Request;

      hub.handleSseConnection(mockReq, c1.res as Response);
      hub.handleSseConnection(mockReq, c2.res as Response);
      hub.handleSseConnection(mockReq, c3.res as Response);

      expect(hub.subscriberCount).toBe(3);

      hub.emitEvent("system.summary.updated", { healthy: 5 });

      const c1Event = c1.written.find(w => w.includes("system.summary.updated"));
      const c2Event = c2.written.find(w => w.includes("system.summary.updated"));
      const c3Event = c3.written.find(w => w.includes("system.summary.updated"));

      expect(c1Event).toBeDefined();
      expect(c2Event).toBeDefined();
      expect(c3Event).toBeDefined();
      expect(c1Event).toBe(c2Event);
      expect(c2Event).toBe(c3Event);
    });

    it("should broadcast heartbeat comment without incrementing sequence numbers", () => {
      hub.isInitialized = true;
      const c1 = createMockResponse();
      const mockReq = { headers: {}, query: {}, on: vi.fn() } as unknown as Request;

      hub.handleSseConnection(mockReq, c1.res as Response);
      const seqBefore = hub.currentSequence;

      hub.sendHeartbeat();

      expect(c1.written).toContain(": heartbeat\n\n");
      expect(hub.currentSequence).toBe(seqBefore); // Sequence unchanged
    });
  });
});

// Helper on Laptop1EventHub for test inspection
declare module "../events" {
  interface Laptop1EventHub {
    getAllEvents(): Laptop1Event[];
  }
}

Laptop1EventHub.prototype.getAllEvents = function (): Laptop1Event[] {
  return (this as any).ringBuffer.getAll();
};
