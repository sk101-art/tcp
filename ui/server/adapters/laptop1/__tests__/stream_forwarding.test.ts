import { describe, it, expect } from "vitest";
import { Laptop1EventHub } from "../events";

describe("Gateway WP3 SSE forwarding", () => {
  it("forwards phase3.debate.turn and phase4.stage and deduplicates by event_id", () => {
    const hub = new Laptop1EventHub({ autoStart: false });

    const first = hub.forwardEngineStreamEvent({
      event_id: "evt_turn_1",
      subject: "autosre.phase3.debate.turn.v1",
      correlation_id: "corr_1",
      incident_id: "order-service_51",
      timestamp: "2026-12-20T09:00:00Z",
      payload: { seq: 1, stream_type: "agent_turn", agent: "optimist", confidence: 0.9 },
    });
    const dup = hub.forwardEngineStreamEvent({
      event_id: "evt_turn_1",
      subject: "autosre.phase3.debate.turn.v1",
      correlation_id: "corr_1",
      incident_id: "order-service_51",
      timestamp: "2026-12-20T09:00:00Z",
      payload: { seq: 1, stream_type: "agent_turn", agent: "optimist", confidence: 0.9 },
    });
    const stage = hub.forwardEngineStreamEvent({
      event_id: "evt_stage_1",
      subject: "autosre.phase4.stage.v1",
      correlation_id: "corr_1",
      incident_id: "order-service_51",
      timestamp: "2026-12-20T09:00:05Z",
      payload: { seq: 2, stream_type: "phase4_stage", stage: "attestation", status: "ATTESTED" },
    });

    expect(first).toBe(true);
    expect(dup).toBe(false);
    expect(stage).toBe(true);
    expect(hub.currentSequence).toBe(2);
  });
});
