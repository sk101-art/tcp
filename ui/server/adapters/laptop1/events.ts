import { Response, Request } from "express";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import * as yaml from "js-yaml";
import {
  parseLaptop1Status,
  parseTimeSeries,
  parseAnalytics,
  parseProcessedIncidents,
  parseStatusBarPipeline,
  Laptop1Status,
  CanonicalTopology,
} from "./schemas";
import { calculateFreshness } from "./freshness";
import {
  fetchCurrentEngineRun,
  fetchIntegrationHealth,
  fetchIntegrationPipeline,
} from "./client";
import {
  mapHealthResponse,
  mapPipelineResponse,
  mapSystemSummary,
  mapInfrastructure,
  mapTopology,
  mapIncidentList,
  normalizeServiceName,
} from "./mapper";
import {
  FRONTEND_DATA_DIR,
  LAPTOP1_DIR,
  readStatusBarPipeline,
  readCanonicalTopology,
} from "./files";

export type Laptop1EventType =
  | "laptop1.health.updated"
  | "laptop1.pipeline.updated"
  | "system.summary.updated"
  | "infrastructure.updated"
  | "infrastructure.service.updated"
  | "topology.updated"
  | "telemetry.point"
  | "health_history.point"
  | "incident.created"
  | "incident.updated"
  | "phase3.debate.turn"
  | "phase4.stage"
  | "stream.ready"
  | "stream.resync_required";

export interface Laptop1Event<T = any> {
  eventId: string;
  sequence: number;
  eventType: Laptop1EventType;
  source: "laptop1";
  schemaVersion: 1;
  occurredAt: string;
  generatedAt: string | null;
  payload: T;
}

export class EventRingBuffer {
  private buffer: Laptop1Event[];
  private maxSize: number;

  constructor(maxSize = 512) {
    this.maxSize = maxSize;
    this.buffer = [];
  }

  public push(event: Laptop1Event) {
    if (this.buffer.length >= this.maxSize) {
      this.buffer.shift();
    }
    this.buffer.push(event);
  }

  public getSince(
    lastSequence: number,
    currentSequence: number = this.buffer.length > 0
      ? this.buffer[this.buffer.length - 1].sequence
      : 0
  ): Laptop1Event[] | null {
    if (lastSequence > currentSequence) {
      return null;
    }
    if (lastSequence === currentSequence) {
      return [];
    }
    if (this.buffer.length === 0) {
      return lastSequence === 0 ? [] : null;
    }
    const oldest = this.buffer[0].sequence;
    if (lastSequence < oldest - 1) {
      return null;
    }
    return this.buffer.filter(e => e.sequence > lastSequence);
  }

  public getAll(): Laptop1Event[] {
    return [...this.buffer];
  }

  public get count(): number {
    return this.buffer.length;
  }

  public clear() {
    this.buffer = [];
  }
}

export interface EventHubOptions {
  gatewayInstanceId?: string;
  ringBufferSize?: number;
  debounceMs?: number;
  pipelinePollMs?: number;
  freshnessPollMs?: number;
  heartbeatMs?: number;
  autoStart?: boolean;
}

export class Laptop1EventHub {
  public readonly gatewayInstanceId: string;
  private sequence: number = 0;
  private ringBuffer: EventRingBuffer;
  private subscribers: Set<Response> = new Set();
  public isInitialized: boolean = false;

  private debounceMs: number;
  private pipelinePollMs: number;
  private freshnessPollMs: number;
  private heartbeatMs: number;

  private watchers: fs.FSWatcher[] = [];
  private debounceTimers: Map<string, NodeJS.Timeout> = new Map();
  private pipelineTimer: NodeJS.Timeout | null = null;
  private activeStreamTimer: NodeJS.Timeout | null = null;
  private freshnessTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  // Domain Baselines
  private baselineStatusData: Laptop1Status | null = null;
  private baselineFreshness: string = "stale";
  private baselineServices: Map<string, string> = new Map(); // serviceId -> JSON string
  private baselineSummaryComparable: string = "";
  private baselineTelemetryMaxTs: number = 0;
  private seenTelemetryKeys: Set<string> = new Set();
  private seenEngineStreamIds: Set<string> = new Set();
  private baselineHealthHistoryMaxTs: number = 0;
  private baselineIncidents: Map<string, string> = new Map(); // incidentId -> JSON string
  private baselineTopologyStructuralHash: string = "";
  private baselinePipelineComparable: string = "";
  private baselineHealthComparable: string = "";

  constructor(options: EventHubOptions = {}) {
    this.gatewayInstanceId =
      options.gatewayInstanceId ||
      `gw-${crypto.randomBytes(4).toString("hex")}`;
    this.ringBuffer = new EventRingBuffer(options.ringBufferSize || 512);
    this.debounceMs = options.debounceMs ?? 75;
    this.pipelinePollMs = options.pipelinePollMs ?? 2000;
    this.freshnessPollMs = options.freshnessPollMs ?? 5000;
    this.heartbeatMs = options.heartbeatMs ?? 15000;

    if (options.autoStart) {
      this.start().catch(err => {
        console.error("[event-hub] Failed to auto-start Event Hub:", err);
      });
    }
  }

  public get subscriberCount(): number {
    return this.subscribers.size;
  }

  public get currentSequence(): number {
    return this.sequence;
  }

  public get bufferSize(): number {
    return this.ringBuffer.count;
  }

  public async start(): Promise<void> {
    if (this.isInitialized) return;

    // 1. Build initial baseline from existing authoritative files
    await this.initializeBaselines();
    this.isInitialized = true;

    // 2. Set up file watchers
    this.setupWatchers();

    // 3. Set up shared timer loops
    this.pipelineTimer = setInterval(
      () => this.pollPipeline(),
      this.pipelinePollMs
    );
    this.freshnessTimer = setInterval(
      () => this.checkFreshness(),
      this.freshnessPollMs
    );
    this.heartbeatTimer = setInterval(
      () => this.sendHeartbeat(),
      this.heartbeatMs
    );

    console.log(
      `[event-hub] Started Laptop 1 Event Hub (instance: ${this.gatewayInstanceId}, debounce: ${this.debounceMs}ms, pipeline: ${this.pipelinePollMs}ms)`
    );
  }

  public stop(): void {
    for (const w of this.watchers) {
      try {
        w.close();
      } catch (e) {}
    }
    this.watchers = [];

    this.debounceTimers.forEach(timer => {
      clearTimeout(timer);
    });
    this.debounceTimers.clear();

    if (this.pipelineTimer) {
      clearInterval(this.pipelineTimer);
      this.pipelineTimer = null;
    }
    if (this.activeStreamTimer) {
      clearInterval(this.activeStreamTimer);
      this.activeStreamTimer = null;
    }
    if (this.freshnessTimer) {
      clearInterval(this.freshnessTimer);
      this.freshnessTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    this.subscribers.clear();
    this.isInitialized = false;
    console.log(`[event-hub] Stopped Laptop 1 Event Hub (${this.gatewayInstanceId})`);
  }

  public emitEvent<T>(
    eventType: Laptop1EventType,
    payload: T,
    generatedAt: string | null = null
  ): Laptop1Event<T> {
    this.sequence++;
    const eventId = `${this.gatewayInstanceId}:${this.sequence}`;
    const occurredAt = new Date().toISOString();

    const event: Laptop1Event<T> = {
      eventId,
      sequence: this.sequence,
      eventType,
      source: "laptop1",
      schemaVersion: 1,
      occurredAt,
      generatedAt,
      payload,
    };

    this.ringBuffer.push(event);

    const frame = `id: ${eventId}\nevent: ${eventType}\ndata: ${JSON.stringify(event)}\n\n`;
    this.subscribers.forEach(res => {
      try {
        res.write(frame);
      } catch (err) {
        // Handled on close
      }
    });

    return event;
  }

  public sendControlEvent<T>(
    res: Response,
    eventType: Laptop1EventType,
    payload: T
  ): void {
    const frame = `event: ${eventType}\ndata: ${JSON.stringify({
      eventType,
      source: "laptop1",
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      payload,
    })}\n\n`;
    try {
      res.write(frame);
    } catch (e) {}
  }

  public handleSseConnection(req: Request, res: Response): void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    // Send SSE retry recommendation
    res.write("retry: 1000\n\n");

    const rawLastEventId =
      (req.headers["last-event-id"] as string | undefined) ||
      (req.query.lastEventId as string | undefined);

    let replayApplied = false;
    let resyncRequired = false;

    if (rawLastEventId !== undefined && rawLastEventId !== "") {
      const parts = rawLastEventId.split(":");
      const isValidFormat =
        parts.length === 2 &&
        parts[0].length > 0 &&
        /^\d+$/.test(parts[1]);

      if (!isValidFormat) {
        resyncRequired = true;
        this.sendControlEvent(res, "stream.resync_required", {
          gatewayInstanceId: this.gatewayInstanceId,
          requestedLastEventId: rawLastEventId,
          reason: "invalid_last_event_id",
        });
      } else {
        const clientInstanceId = parts[0];
        const clientSeq = parseInt(parts[1], 10);

        if (clientInstanceId !== this.gatewayInstanceId) {
          resyncRequired = true;
          this.sendControlEvent(res, "stream.resync_required", {
            gatewayInstanceId: this.gatewayInstanceId,
            requestedLastEventId: rawLastEventId,
            reason: "gateway_instance_mismatch",
          });
        } else if (clientSeq > this.sequence) {
          resyncRequired = true;
          this.sendControlEvent(res, "stream.resync_required", {
            gatewayInstanceId: this.gatewayInstanceId,
            requestedLastEventId: rawLastEventId,
            reason: "sequence_ahead_of_gateway",
          });
        } else if (clientSeq === this.sequence) {
          // Exact current sequence -> in sync, 0 missed events
          replayApplied = true;
        } else {
          // clientSeq < this.sequence -> replay missing from ring buffer
          const missedEvents = this.ringBuffer.getSince(
            clientSeq,
            this.sequence
          );
          if (missedEvents !== null) {
            for (const ev of missedEvents) {
              const frame = `id: ${ev.eventId}\nevent: ${ev.eventType}\ndata: ${JSON.stringify(ev)}\n\n`;
              res.write(frame);
            }
            replayApplied = true;
          } else {
            // Evicted from ring buffer
            resyncRequired = true;
            this.sendControlEvent(res, "stream.resync_required", {
              gatewayInstanceId: this.gatewayInstanceId,
              requestedLastEventId: rawLastEventId,
              reason: "event_evicted_from_buffer",
            });
          }
        }
      }
    }

    // Send stream.ready control event
    this.sendControlEvent(res, "stream.ready", {
      gatewayInstanceId: this.gatewayInstanceId,
      latestSequence: this.sequence,
      connectedAt: new Date().toISOString(),
      replayApplied,
      resyncRequired,
    });

    this.subscribers.add(res);

    req.on("close", () => {
      this.subscribers.delete(res);
    });
  }

  // ==========================================
  // BASELINE INITIALIZATION (CRITICAL RULE)
  // ==========================================
  public async initializeBaselines(): Promise<void> {
    // 1. Status baseline
    try {
      const statusRaw = await fsp
        .readFile(path.join(FRONTEND_DATA_DIR, "status.json"), "utf-8")
        .catch(() => null);
      if (statusRaw) {
        this.processStatusContent(statusRaw, false);
      }
    } catch (e) {}

    // 2. Telemetry baseline (collect max ts and keys, emit nothing)
    try {
      const tsRaw = await fsp
        .readFile(path.join(FRONTEND_DATA_DIR, "time_series.json"), "utf-8")
        .catch(() => null);
      if (tsRaw) {
        this.processTimeSeriesContent(tsRaw, false);
      }
    } catch (e) {}

    // 3. Analytics baseline
    try {
      const analyticsRaw = await fsp
        .readFile(path.join(FRONTEND_DATA_DIR, "analytics.json"), "utf-8")
        .catch(() => null);
      if (analyticsRaw) {
        this.processAnalyticsContent(analyticsRaw, false);
      }
    } catch (e) {}

    // 4. Incidents baseline
    try {
      const incRaw = await fsp
        .readFile(
          path.join(FRONTEND_DATA_DIR, "processed_incidents.json"),
          "utf-8"
        )
        .catch(() => null);
      if (incRaw) {
        this.processIncidentsContent(incRaw, false);
      }
    } catch (e) {}

    // 5. Topology baseline
    try {
      const composeRaw = await fsp
        .readFile(path.join(LAPTOP1_DIR, "docker-compose.yml"), "utf-8")
        .catch(() => null);
      if (composeRaw) {
        this.processTopologyContent(composeRaw, false);
      }
    } catch (e) {}

    // 6. Pipeline baseline
    try {
      const integrationData = await fetchIntegrationPipeline().catch(
        () => null
      );
      let statusBarData = null;
      if (!integrationData) {
        const sbRaw = await readStatusBarPipeline().catch(() => null);
        statusBarData = sbRaw ? parseStatusBarPipeline(sbRaw) : null;
      }
      const pipelineRes = mapPipelineResponse(integrationData, statusBarData);
      this.baselinePipelineComparable = this.serializePipelineComparable(
        pipelineRes
      );
    } catch (e) {}
  }

  // ==========================================
  // FILE WATCHING SETUP
  // ==========================================
  private setupWatchers(): void {
    const frontendFiles = [
      "status.json",
      "time_series.json",
      "analytics.json",
      "processed_incidents.json",
    ];

    // 1. Watch individual files directly
    for (const file of frontendFiles) {
      const filePath = path.join(FRONTEND_DATA_DIR, file);
      if (fs.existsSync(filePath)) {
        try {
          const w = fs.watch(filePath, () => {
            this.scheduleFileProcessing(filePath, file);
          });
          this.watchers.push(w);
        } catch (e) {}
      }
    }

    // 2. Watch directory for renames / atomic replacements
    if (fs.existsSync(FRONTEND_DATA_DIR)) {
      try {
        const dirWatcher = fs.watch(
          FRONTEND_DATA_DIR,
          (eventType, filename) => {
            if (!filename) return;
            const base = path.basename(filename);
            if (frontendFiles.includes(base)) {
              this.scheduleFileProcessing(
                path.join(FRONTEND_DATA_DIR, base),
                base
              );
            }
          }
        );
        this.watchers.push(dirWatcher);
      } catch (err) {
        console.error("[event-hub] Error setting up watcher on frontend_data:", err);
      }
    }

    // 3. Watch docker-compose.yml
    const composePath = path.join(LAPTOP1_DIR, "docker-compose.yml");
    if (fs.existsSync(composePath)) {
      try {
        const composeWatcher = fs.watch(composePath, () => {
          this.scheduleFileProcessing(composePath, "docker-compose.yml");
        });
        this.watchers.push(composeWatcher);
      } catch (err) {}
    }
  }

  private scheduleFileProcessing(filePath: string, filename: string): void {
    const existing = this.debounceTimers.get(filename);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(async () => {
      this.debounceTimers.delete(filename);
      await this.readAndProcessFileWithRetry(filePath, filename);
    }, this.debounceMs);

    this.debounceTimers.set(filename, timer);
  }

  private async readAndProcessFileWithRetry(
    filePath: string,
    filename: string,
    retries = 3,
    delayMs = 25
  ): Promise<void> {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const content = await fsp.readFile(filePath, "utf-8");
        this.processFileContent(filename, content);
        return;
      } catch (err: any) {
        if (attempt === retries) {
          console.warn(
            `[event-hub] Failed to read ${filename} after ${retries} attempts:`,
            err.message
          );
        } else {
          await new Promise(r => setTimeout(r, delayMs));
        }
      }
    }
  }

  public processFileContent(filename: string, content: string): void {
    if (!this.isInitialized) return;

    switch (filename) {
      case "status.json":
        this.processStatusContent(content, true);
        break;
      case "time_series.json":
        this.processTimeSeriesContent(content, true);
        break;
      case "analytics.json":
        this.processAnalyticsContent(content, true);
        break;
      case "processed_incidents.json":
        this.processIncidentsContent(content, true);
        break;
      case "docker-compose.yml":
        this.processTopologyContent(content, true);
        break;
    }
  }

  // ==========================================
  // DOMAIN CONTENT PROCESSORS
  // ==========================================

  public processStatusContent(content: string, shouldEmit: boolean): void {
    const parsed = parseLaptop1Status(content);
    if (!parsed) return;

    this.baselineStatusData = parsed;
    this.baselineFreshness = calculateFreshness(
      parsed.timestamp,
      "operational"
    );

    // 1. System Summary check
    const summary = mapSystemSummary(parsed);
    if (summary) {
      const summaryComparable = JSON.stringify({
        healthScore: summary.healthScore,
        activeWarnings: summary.activeWarnings,
        serviceCount: summary.serviceCount,
        healthyServiceCount: summary.healthyServiceCount,
        degradedServiceCount: summary.degradedServiceCount,
        unhealthyServiceCount: summary.unhealthyServiceCount,
        sourceTimestamp: summary.sourceTimestamp,
      });

      if (summaryComparable !== this.baselineSummaryComparable) {
        this.baselineSummaryComparable = summaryComparable;
        if (shouldEmit) {
          this.emitEvent("system.summary.updated", summary, parsed.timestamp);
        }
      }
    }

    // 2. Infrastructure Services check
    const currentInfra = mapInfrastructure(parsed);
    let anyServiceChanged = false;

    for (const service of currentInfra) {
      const serialized = JSON.stringify(service);
      const oldSerialized = this.baselineServices.get(service.id);

      if (oldSerialized !== serialized) {
        this.baselineServices.set(service.id, serialized);
        anyServiceChanged = true;
        if (shouldEmit) {
          this.emitEvent(
            "infrastructure.service.updated",
            service,
            parsed.timestamp
          );
        }
      }
    }

    if (anyServiceChanged && shouldEmit) {
      this.emitEvent("infrastructure.updated", currentInfra, parsed.timestamp);
    }

    // 3. Health response check
    this.checkHealthState(shouldEmit);
  }

  public processTimeSeriesContent(content: string, shouldEmit: boolean): void {
    const points = parseTimeSeries(content);
    if (!points || points.length === 0) return;

    // Detect dataset reset / truncation
    let fileMaxTs = 0;
    for (const p of points) {
      const t = new Date(p.timestamp).getTime();
      if (!isNaN(t) && t > fileMaxTs) fileMaxTs = t;
    }

    if (
      this.baselineTelemetryMaxTs > 0 &&
      fileMaxTs < this.baselineTelemetryMaxTs - 60000
    ) {
      console.warn(
        `[event-hub] Telemetry reset/truncation detected (max timestamp moved from ${new Date(this.baselineTelemetryMaxTs).toISOString()} to ${new Date(fileMaxTs).toISOString()}). Re-establishing baseline.`
      );
      this.seenTelemetryKeys.clear();
      this.baselineTelemetryMaxTs = fileMaxTs;
      // Mark current points as baseline
      for (const p of points) {
        this.seenTelemetryKeys.add(
          `${p.timestamp}:${normalizeServiceName(p.container)}`
        );
      }
      return;
    }

    const newPoints = [];
    for (const p of points) {
      const normContainer = normalizeServiceName(p.container);
      const key = `${p.timestamp}:${normContainer}`;
      const ptTime = new Date(p.timestamp).getTime();

      if (!this.seenTelemetryKeys.has(key)) {
        this.seenTelemetryKeys.add(key);
        if (ptTime > this.baselineTelemetryMaxTs) {
          this.baselineTelemetryMaxTs = ptTime;
        }

        if (shouldEmit) {
          newPoints.push({
            timestamp: p.timestamp,
            container: normContainer,
            cpu: p.cpu_percent,
            memory: p.memory_percent,
            networkRx: p.network_rx,
            networkTx: p.network_tx,
          });
        }
      }
    }

    // Bound seen keys set size to avoid memory growth
    if (this.seenTelemetryKeys.size > 5000) {
      const keysArr = Array.from(this.seenTelemetryKeys);
      this.seenTelemetryKeys = new Set(keysArr.slice(-2500));
    }

    // Emit new points
    if (shouldEmit && newPoints.length > 0) {
      for (const pt of newPoints) {
        this.emitEvent("telemetry.point", pt, pt.timestamp);
      }
    }
  }

  public processAnalyticsContent(content: string, shouldEmit: boolean): void {
    const analytics = parseAnalytics(content);
    if (!analytics || !Array.isArray(analytics.health_history)) return;

    const newItems = [];
    for (const item of analytics.health_history) {
      const itemTs = new Date(item.timestamp).getTime();
      if (itemTs > this.baselineHealthHistoryMaxTs) {
        this.baselineHealthHistoryMaxTs = itemTs;
        if (shouldEmit) {
          newItems.push({
            timestamp: item.timestamp,
            score: item.score,
          });
        }
      }
    }

    if (shouldEmit && newItems.length > 0) {
      for (const item of newItems) {
        this.emitEvent("health_history.point", item, item.timestamp);
      }
    }
  }

  public processIncidentsContent(content: string, shouldEmit: boolean): void {
    const parsed = parseProcessedIncidents(content);
    if (!parsed) return;

    const list = mapIncidentList(parsed, { limit: 200 });

    for (const inc of list.data) {
      const serialized = JSON.stringify(inc);
      const oldSerialized = this.baselineIncidents.get(inc.id);

      if (!oldSerialized) {
        this.baselineIncidents.set(inc.id, serialized);
        if (shouldEmit) {
          this.emitEvent("incident.created", inc, inc.latestTimestamp);
        }
      } else if (oldSerialized !== serialized) {
        this.baselineIncidents.set(inc.id, serialized);
        if (shouldEmit) {
          this.emitEvent("incident.updated", inc, inc.latestTimestamp);
        }
      }
    }
  }

  public processTopologyContent(content: string, shouldEmit: boolean): void {
    try {
      const parsed = yaml.load(content) as CanonicalTopology;
      if (!parsed || !parsed.services) return;

      const structural = Object.entries(parsed.services).map(
        ([name, def]) => ({
          name: normalizeServiceName(name),
          labels: def.labels,
          depends_on: def.depends_on,
        })
      );
      const structuralHash = JSON.stringify(structural);

      if (structuralHash !== this.baselineTopologyStructuralHash) {
        this.baselineTopologyStructuralHash = structuralHash;
        if (shouldEmit) {
          const topo = mapTopology(parsed, this.baselineStatusData);
          this.emitEvent("topology.updated", topo);
        }
      }
    } catch (e) {}
  }

  // ==========================================
  // PERIODIC PROBES & CHECKS
  // ==========================================

  public async pollPipeline(): Promise<void> {
    if (!this.isInitialized) return;

    try {
      const integrationData = await fetchIntegrationPipeline().catch(
        () => null
      );
      let statusBarData = null;
      if (!integrationData) {
        const sbRaw = await readStatusBarPipeline().catch(() => null);
        statusBarData = sbRaw ? parseStatusBarPipeline(sbRaw) : null;
      }

      const pipelineRes = mapPipelineResponse(integrationData, statusBarData);
      const comparable = this.serializePipelineComparable(pipelineRes);

      if (comparable !== this.baselinePipelineComparable) {
        this.baselinePipelineComparable = comparable;
        this.emitEvent(
          "laptop1.pipeline.updated",
          pipelineRes,
          pipelineRes.generatedAt
        );
      }

      const engineRun = await fetchCurrentEngineRun().catch(() => null);
      if (engineRun && Array.isArray(engineRun.stream_events)) {
        for (const ev of engineRun.stream_events) {
          this.forwardEngineStreamEvent(ev);
        }
      }
      const isRunActive = Boolean(
        engineRun?.run_id &&
        (engineRun.state === "STARTING" || engineRun.state === "RUNNING")
      );
      if (isRunActive && !this.activeStreamTimer) {
        this.activeStreamTimer = setInterval(() => {
          void this.pollActiveEngineStream();
        }, 500);
      } else if (!isRunActive && this.activeStreamTimer) {
        clearInterval(this.activeStreamTimer);
        this.activeStreamTimer = null;
      }
    } catch (e) {}
  }

  private async pollActiveEngineStream(): Promise<void> {
    if (!this.isInitialized) return;
    try {
      const engineRun = await fetchCurrentEngineRun().catch(() => null);
      if (engineRun && Array.isArray(engineRun.stream_events)) {
        for (const ev of engineRun.stream_events) {
          this.forwardEngineStreamEvent(ev);
        }
      }
      const isRunActive = Boolean(
        engineRun?.run_id &&
        (engineRun.state === "STARTING" || engineRun.state === "RUNNING")
      );
      if (!isRunActive && this.activeStreamTimer) {
        clearInterval(this.activeStreamTimer);
        this.activeStreamTimer = null;
      }
    } catch (e) {}
  }

  public forwardEngineStreamEvent(ev: Record<string, any>): boolean {
    if (!ev || typeof ev !== "object") return false;
    const subject = ev.subject || ev.event_type;
    let sseType: Laptop1EventType | null = null;
    if (subject === "autosre.phase3.debate.turn.v1") {
      sseType = "phase3.debate.turn";
    } else if (subject === "autosre.phase4.stage.v1") {
      sseType = "phase4.stage";
    }
    if (!sseType) return false;

    const payload = ev.payload && typeof ev.payload === "object" ? ev.payload : {};
    const dedupKey =
      ev.event_id ||
      `${ev.correlation_id || "global"}:${sseType}:${payload.seq ?? ""}`;
    if (this.seenEngineStreamIds.has(dedupKey)) return false;
    this.seenEngineStreamIds.add(dedupKey);
    if (this.seenEngineStreamIds.size > 2048) {
      const first = this.seenEngineStreamIds.values().next().value;
      if (first) this.seenEngineStreamIds.delete(first);
    }

    this.emitEvent(
      sseType,
      {
        ...payload,
        eventId: ev.event_id ?? null,
        correlationId: ev.correlation_id ?? null,
        incidentId: ev.incident_id ?? null,
      },
      ev.timestamp ?? null
    );
    return true;
  }

  public async checkHealthState(shouldEmit: boolean): Promise<void> {
    try {
      const integrationHealth = await fetchIntegrationHealth().catch(
        () => null
      );
      const healthRes = mapHealthResponse(
        this.baselineStatusData,
        integrationHealth
      );
      const comparable = JSON.stringify({
        available: healthRes.available,
        frontendData: healthRes.frontendData,
        pipeline: healthRes.pipeline,
      });

      if (comparable !== this.baselineHealthComparable) {
        this.baselineHealthComparable = comparable;
        if (shouldEmit) {
          this.emitEvent(
            "laptop1.health.updated",
            healthRes,
            healthRes.frontendData.generatedAt
          );
        }
      }
    } catch (e) {}
  }

  public checkFreshness(): void {
    if (!this.isInitialized || !this.baselineStatusData) return;

    const currentFreshness = calculateFreshness(
      this.baselineStatusData.timestamp,
      "operational"
    );

    if (currentFreshness !== this.baselineFreshness) {
      this.baselineFreshness = currentFreshness;
      this.checkHealthState(true);

      const summary = mapSystemSummary(this.baselineStatusData);
      if (summary) {
        this.emitEvent(
          "system.summary.updated",
          summary,
          this.baselineStatusData.timestamp
        );
      }
    }
  }

  public sendHeartbeat(): void {
    if (this.subscribers.size === 0) return;
    const heartbeatFrame = ": heartbeat\n\n";
    this.subscribers.forEach(res => {
      try {
        res.write(heartbeatFrame);
      } catch (e) {}
    });
  }

  private serializePipelineComparable(res: any): string {
    return JSON.stringify({
      available: res.available,
      alive: res.alive,
      ready: res.ready,
      phase2Ready: res.phase2Ready,
      lastRunId: res.lastRunId,
      lastRunStatus: res.lastRunStatus,
      lastRunFinishedAt: res.lastRunFinishedAt,
      runStatusCounts: res.runStatusCounts,
      queueDepth: res.queueDepth,
      readiness: res.readiness,
      latestResultCount: res.latestResultCount,
      source: res.source,
      freshness: res.freshness,
    });
  }
}

// Global Process-Wide Event Hub Singleton
export const globalEventHub = new Laptop1EventHub({
  autoStart: true,
});
