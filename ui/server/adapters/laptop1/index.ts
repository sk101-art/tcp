import { Router } from "express";
import {
  readFrontendDataFile,
  readCanonicalTopology,
  readStatusBarPipeline,
} from "./files";
import {
  parseLaptop1Status,
  parseTimeSeries,
  parseAnalytics,
  parseRawTelemetry,
  parseProcessedIncidents,
  parseStatusBarPipeline,
} from "./schemas";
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
  mapInfrastructureDetail,
  mapTopology,
  mapTimeSeries,
  mapHealthHistory,
  mapIncidentList,
  mapIncidentDetail,
  mapIncidentEvidence,
  mapSystemSnapshot,
} from "./mapper";
import {
  parsePositiveIntQuery,
  parseNonNegativeIntQuery,
  parseWindowQuery,
  parseMetricQuery,
} from "./validation";
import { globalEventHub } from "./events";
import {
  BusinessEngineHttpError,
  getBusinessProfile,
  setBusinessProfile,
  getIncidentImpact,
  calculateIncidentImpact,
  healthCheck as businessEngineHealthCheck,
  getIncidentsWithImpact,
  getImpactTrending,
  getSLACompliance,
  getROIProjections,
  getMonthlySummary,
} from "./business-engine-client";

export const laptop1Router = Router();
export const domainRouter = Router();

// ==========================================
// LAPTOP 1 PRODUCER, PIPELINE & SSE ENDPOINTS
// ==========================================

laptop1Router.get("/events", (req, res) => {
  globalEventHub.handleSseConnection(req, res);
});

laptop1Router.get("/health", async (req, res) => {
  try {
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    const integrationHealth = await fetchIntegrationHealth();
    const uiHealth = mapHealthResponse(statusData, integrationHealth);
    res.json({
      ...uiHealth,
      stream: {
        available: globalEventHub.isInitialized,
        clientCount: globalEventHub.subscriberCount,
        gatewayInstanceId: globalEventHub.gatewayInstanceId,
      },
    });
  } catch (error) {
    console.error("[laptop1-adapter] Error in /health:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

laptop1Router.get("/pipeline", async (req, res) => {
  try {
    const integrationData = await fetchIntegrationPipeline();
    let statusBarData = null;
    if (!integrationData) {
      const statusBarRaw = await readStatusBarPipeline();
      statusBarData = statusBarRaw
        ? parseStatusBarPipeline(statusBarRaw)
        : null;
    }
    const response = mapPipelineResponse(integrationData, statusBarData);
    res.json(response);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /pipeline:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// ==========================================
// DOMAIN REST ENDPOINTS
// ==========================================

domainRouter.get("/system/summary", async (req, res) => {
  try {
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    res.json(mapSystemSummary(statusData));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/infrastructure", async (req, res) => {
  try {
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    res.json(mapInfrastructure(statusData));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/infrastructure/:serviceId", async (req, res) => {
  try {
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    const rawTelemetryRaw = await readFrontendDataFile("raw_telemetry.json");
    const rawTelemetryData = rawTelemetryRaw
      ? parseRawTelemetry(rawTelemetryRaw)
      : null;

    const detail = mapInfrastructureDetail(
      statusData,
      rawTelemetryData,
      req.params.serviceId
    );
    if (!detail) {
      res
        .status(404)
        .json({ error: "Service not found", serviceId: req.params.serviceId });
      return;
    }

    res.json(detail);
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /infrastructure/:serviceId:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/topology", async (req, res) => {
  try {
    const canonical = await readCanonicalTopology();
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    res.json(mapTopology(canonical, statusData));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/telemetry/timeseries", async (req, res) => {
  // Strict query parameter validation
  const limitParsed = parsePositiveIntQuery(
    req.query.limit,
    "limit",
    100,
    1000
  );
  if (limitParsed.error) {
    res
      .status(400)
      .json({ error: limitParsed.error, code: "INVALID_QUERY_PARAM" });
    return;
  }

  const windowParsed = parseWindowQuery(req.query.window);
  if (windowParsed.error) {
    res.status(400).json({ error: windowParsed.error, code: "INVALID_WINDOW" });
    return;
  }

  const metricParsed = parseMetricQuery(req.query.metric);
  if (metricParsed.error) {
    res.status(400).json({ error: metricParsed.error, code: "INVALID_METRIC" });
    return;
  }

  try {
    const timeSeriesRaw = await readFrontendDataFile("time_series.json");
    const timeSeriesData = timeSeriesRaw
      ? parseTimeSeries(timeSeriesRaw)
      : null;

    const service = req.query.service as string | undefined;

    res.json(
      mapTimeSeries(timeSeriesData, {
        limit: limitParsed.value,
        service,
        window: windowParsed.value,
        metric: metricParsed.value,
      })
    );
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/telemetry/health-history", async (req, res) => {
  const limitParsed = parsePositiveIntQuery(req.query.limit, "limit", 100, 200);
  if (limitParsed.error) {
    res
      .status(400)
      .json({ error: limitParsed.error, code: "INVALID_QUERY_PARAM" });
    return;
  }

  try {
    const analyticsRaw = await readFrontendDataFile("analytics.json");
    const analyticsData = analyticsRaw ? parseAnalytics(analyticsRaw) : null;
    res.json(mapHealthHistory(analyticsData, limitParsed.value));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// Helper to load incidents data with fallback to unified_master_dataset.json
async function loadIncidentsData() {
  let incidentsRaw = await readFrontendDataFile("processed_incidents.json");
  let incidentsData = incidentsRaw
    ? parseProcessedIncidents(incidentsRaw)
    : null;
  if (!incidentsData || incidentsData.incidents.length === 0) {
    const masterRaw = await readFrontendDataFile("unified_master_dataset.json");
    if (masterRaw) {
      incidentsData = parseProcessedIncidents(masterRaw);
    }
  }
  return incidentsData;
}

domainRouter.get("/incidents", async (req, res) => {
  const limitParsed = parsePositiveIntQuery(req.query.limit, "limit", 50, 200);
  if (limitParsed.error) {
    res
      .status(400)
      .json({ error: limitParsed.error, code: "INVALID_QUERY_PARAM" });
    return;
  }

  const offsetParsed = parseNonNegativeIntQuery(req.query.offset, "offset", 0);
  if (offsetParsed.error) {
    res
      .status(400)
      .json({ error: offsetParsed.error, code: "INVALID_QUERY_PARAM" });
    return;
  }

  let cursorVal: number | undefined = undefined;
  if (req.query.cursor !== undefined) {
    const cursorParsed = parseNonNegativeIntQuery(req.query.cursor, "cursor");
    if (cursorParsed.error) {
      res
        .status(400)
        .json({ error: cursorParsed.error, code: "INVALID_QUERY_PARAM" });
      return;
    }
    cursorVal = cursorParsed.value;
  }

  try {
    const [incidentsData, engineRun] = await Promise.all([
      loadIncidentsData(),
      fetchCurrentEngineRun().catch(() => null),
    ]);

    const service = req.query.service as string | undefined;
    const severity = req.query.severity as string | undefined;
    const status = req.query.status as string | undefined;
    const since = req.query.since as string | undefined;

    const result = mapIncidentList(incidentsData, {
      limit: limitParsed.value,
      offset: offsetParsed.value,
      cursor: cursorVal,
      service,
      severity,
      status,
      since,
    });

    const engineSimulated = Boolean(
      engineRun?.simulated || engineRun?.result?.simulated
    );
    if (engineSimulated && engineRun?.incident_id && Array.isArray((result as any).items)) {
      (result as any).items = (result as any).items.map((item: any) =>
        item.id === engineRun.incident_id ? { ...item, simulated: true } : item
      );
    }

    res.json(result);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /incidents:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/incidents/:id", async (req, res) => {
  try {
    const [incidentsData, engineRun] = await Promise.all([
      loadIncidentsData(),
      fetchCurrentEngineRun().catch(() => null),
    ]);
    const detail = mapIncidentDetail(incidentsData, req.params.id);

    if (!detail) {
      res.status(404).json({ error: "Incident not found", id: req.params.id });
      return;
    }

    const engineSimulated = Boolean(
      engineRun?.simulated || engineRun?.result?.simulated
    );
    const streamPublishFailures = Number(
      engineRun?.stream_publish_failures ?? engineRun?.result?.stream_publish_failures ?? 0
    );
    if ((!engineRun?.incident_id || engineRun.incident_id === detail.id) && (engineSimulated || streamPublishFailures > 0)) {
      res.json({
        ...detail,
        ...(engineSimulated ? { simulated: true } : {}),
        ...(streamPublishFailures > 0 ? { stream_publish_failures: streamPublishFailures } : {}),
      });
      return;
    }

    res.json(detail);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /incidents/:id:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/incidents/:id/evidence", async (req, res) => {
  try {
    const incidentsData = await loadIncidentsData();
    const evidence = mapIncidentEvidence(incidentsData, req.params.id);

    if (!evidence) {
      res.status(404).json({ error: "Incident not found", id: req.params.id });
      return;
    }

    res.json(evidence);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /incidents/:id/evidence:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/system/snapshot", async (req, res) => {
  try {
    const [
      statusRaw,
      integrationData,
      statusBarRaw,
      canonical,
      timeSeriesRaw,
      analyticsRaw,
      incidentsData,
      engineRun,
    ] = await Promise.all([
      readFrontendDataFile("status.json").catch(() => null),
      fetchIntegrationPipeline().catch(() => null),
      readStatusBarPipeline().catch(() => null),
      readCanonicalTopology().catch(() => null),
      readFrontendDataFile("time_series.json").catch(() => null),
      readFrontendDataFile("analytics.json").catch(() => null),
      loadIncidentsData().catch(() => null),
      fetchCurrentEngineRun().catch(() => null),
    ]);

    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    const statusBarData = statusBarRaw
      ? parseStatusBarPipeline(statusBarRaw)
      : null;
    const timeSeriesData = timeSeriesRaw
      ? parseTimeSeries(timeSeriesRaw)
      : null;
    const analyticsData = analyticsRaw ? parseAnalytics(analyticsRaw) : null;

    const snapshot = mapSystemSnapshot(
      statusData,
      integrationData,
      statusBarData,
      canonical,
      timeSeriesData,
      analyticsData,
      incidentsData
    );

    const engineSimulated = Boolean(
      engineRun?.simulated || engineRun?.result?.simulated
    );
    const streamPublishFailures = Number(
      engineRun?.stream_publish_failures ?? engineRun?.result?.stream_publish_failures ?? 0
    );

    res.json({
      ...snapshot,
      simulated: engineSimulated,
      stream_publish_failures: streamPublishFailures,
    });
  } catch (error) {
    console.error("[laptop1-adapter] Error in /system/snapshot:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// ==========================================
// BUSINESS ENGINE ENDPOINTS (Native primary + optional external adapter)
// ==========================================

domainRouter.get("/business/health", async (_req, res) => {
  await proxyEngineJson("/api/business/health", "GET", res, undefined, 3000);
});

domainRouter.get("/business/presets", async (_req, res) => {
  await proxyEngineJson("/api/business/presets", "GET", res, undefined, 3000);
});

domainRouter.get("/business/profile", async (_req, res) => {
  await proxyEngineJson("/api/business/profile", "GET", res, undefined, 3000);
});

domainRouter.put("/business/profile", async (req, res) => {
  await proxyEngineJson("/api/business/profile", "PUT", res, req.body, 5000);
});

domainRouter.get("/business/live", async (_req, res) => {
  await proxyEngineJson("/api/business/live", "GET", res, undefined, 5000);
});

domainRouter.get("/topology/graph", async (_req, res) => {
  await proxyEngineJson("/api/topology/graph", "GET", res, undefined, 5000);
});

domainRouter.get("/business/runs", async (req, res) => {
  const limit = Number(req.query.limit || 20);
  const inc = req.query.include_replay ? "&include_replay=1" : "";
  await proxyEngineJson(`/api/business/runs?limit=${limit}${inc}`, "GET", res, undefined, 5000);
});

domainRouter.get("/business/runs/:runId", async (req, res) => {
  await proxyEngineJson(`/api/business/runs/${encodeURIComponent(req.params.runId)}`, "GET", res, undefined, 5000);
});

domainRouter.post("/business/runs/:runId/recompute", async (req, res) => {
  await proxyEngineJson(`/api/business/runs/${encodeURIComponent(req.params.runId)}/recompute`, "POST", res, req.body, 10000);
});

domainRouter.get("/business/summary", async (req, res) => {
  const w = encodeURIComponent(String(req.query.window || "7d"));
  await proxyEngineJson(`/api/business/summary?window=${w}`, "GET", res, undefined, 5000);
});

domainRouter.post("/business/what-if", async (req, res) => {
  await proxyEngineJson("/api/business/what-if", "POST", res, req.body, 5000);
});

domainRouter.get("/business/stream", async (req, res) => {
  const ctrl = new AbortController();
  req.on("close", () => ctrl.abort());
  try {
    const upstream = await fetch(`${ENGINE_API_BASE}/api/business/stream`, {
      signal: ctrl.signal,
    });
    if (!upstream.ok || !upstream.body) {
      res.status(502).json({ error: "Business stream unavailable" });
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) res.write(Buffer.from(value));
    }
    res.end();
  } catch {
    if (!res.headersSent) res.status(502).end();
  }
});

domainRouter.get("/incidents/:id/impact", async (req, res) => {
  try {
    const impact = await getIncidentImpact(req.params.id);
    if (impact) {
      res.json(impact);
    } else {
      res.status(404).json({ error: "Impact not calculated for incident" });
    }
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /incidents/:id/impact:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.post("/incidents/:id/calculate-impact", async (req, res) => {
  try {
    const incident = req.body ?? {};

    const requiredFields = [
      "fault_type",
      "severity",
      "service_type",
      "degraded_count",
      "incident_start_utc",
    ];

    const missingFields = requiredFields.filter(
      (field) =>
        incident[field] === undefined ||
        incident[field] === null ||
        incident[field] === ""
    );

    if (missingFields.length > 0) {
      res.status(400).json({
        error: "Missing authoritative incident fields",
        missing_fields: missingFields,
      });
      return;
    }

    const profileResponse = await getBusinessProfile();

    if (!profileResponse) {
      res.status(409).json({
        error: "Business profile not configured",
      });
      return;
    }

    const businessProfile =
      (profileResponse as any).profile ?? profileResponse;

    const elapsedRaw = incident.auto_sre_elapsed_minutes;

    const autoSreElapsedMinutes =
      elapsedRaw === undefined || elapsedRaw === null
        ? null
        : Number.isInteger(Number(elapsedRaw))
          ? Number(elapsedRaw)
          : null;

    if (
      elapsedRaw !== undefined &&
      elapsedRaw !== null &&
      autoSreElapsedMinutes === null
    ) {
      res.status(400).json({
        error: "auto_sre_elapsed_minutes must be an integer or null",
      });
      return;
    }

    const degradedCount = Number(incident.degraded_count);

    if (!Number.isInteger(degradedCount) || degradedCount < 0) {
      res.status(400).json({
        error: "degraded_count must be a non-negative integer",
      });
      return;
    }

    const impact = await calculateIncidentImpact(
      incident.incident_id || req.params.id,
      incident.fault_type,
      incident.severity,
      incident.service_type,
      degradedCount,
      incident.incident_start_utc,
      autoSreElapsedMinutes,
      businessProfile
    );

    if (impact) {
      res.json(impact);
    } else {
      res.status(502).json({
        error: "Business Engine calculation failed",
      });
    }
  } catch (error) {
    if (error instanceof BusinessEngineHttpError) {
      const body =
        typeof error.body === "object" && error.body !== null
          ? error.body
          : { error: String(error.body ?? "Business Engine request failed") };
      res.status(error.status).json(body);
      return;
    }
    console.error(
      "[laptop1-adapter] Error in POST /incidents/:id/calculate-impact:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/business/incidents-with-impact", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const offset = parseInt(req.query.offset as string) || 0;
    const incidents = await getIncidentsWithImpact(limit, offset);

    if (incidents) {
      res.json({ status: "ok", incidents, count: incidents.length });
    } else {
      res.json({ status: "ok", incidents: [], count: 0 });
    }
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /business/incidents-with-impact:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/business/impact-trending", async (req, res) => {
  try {
    const timeRangeDays = parseInt(req.query.days as string) || 30;
    const trends = await getImpactTrending(timeRangeDays);

    if (trends) {
      res.json({ status: "ok", trends, count: trends.length });
    } else {
      res.json({ status: "ok", trends: [], count: 0 });
    }
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /business/impact-trending:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/business/sla-compliance", async (req, res) => {
  try {
    const compliance = await getSLACompliance();

    if (compliance) {
      res.json({ status: "ok", compliance, count: compliance.length });
    } else {
      res.json({ status: "ok", compliance: [], count: 0 });
    }
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /business/sla-compliance:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/business/roi-projections", async (req, res) => {
  try {
    const projections = await getROIProjections();

    if (projections) {
      res.json({ status: "ok", projections, count: projections.length });
    } else {
      res.json({ status: "ok", projections: [], count: 0 });
    }
  } catch (error) {
    console.error(
      "[laptop1-adapter] Error in /business/roi-projections:",
      error
    );
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/business/monthly-summary", async (req, res) => {
  const months = Number(req.query.months || 6);
  await proxyEngineJson(`/api/business/monthly-summary?months=${months}`, "GET", res, undefined, 5000);
});

domainRouter.get("/reports/export.json", async (req, res) => {
  const runId = req.query.run_id ? `?run_id=${encodeURIComponent(String(req.query.run_id))}` : `?months=${Number(req.query.months || 12)}`;
  try {
    const upstream = await fetch(`${ENGINE_API_BASE}/api/reports/export.json${runId}`, { signal: AbortSignal.timeout(10000) });
    const txt = await upstream.text();
    res.status(upstream.status);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", upstream.headers.get("content-disposition") || 'attachment; filename="autosre-report.json"');
    res.send(txt);
  } catch {
    res.status(502).json({ error: "Engine service unreachable" });
  }
});

domainRouter.get("/reports/export.pdf", async (req, res) => {
  const runId = req.query.run_id ? `?run_id=${encodeURIComponent(String(req.query.run_id))}` : "";
  try {
    const upstream = await fetch(`${ENGINE_API_BASE}/api/reports/export.pdf${runId}`, { signal: AbortSignal.timeout(15000) });
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: "PDF generation failed" });
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", upstream.headers.get("content-disposition") || 'attachment; filename="autosre-report.pdf"');
    res.send(buf);
  } catch {
    res.status(502).json({ error: "Engine service unreachable" });
  }
});

domainRouter.get("/settings/policy", async (_req, res) => {
  await proxyEngineJson("/api/settings/policy", "GET", res, undefined, 5000);
});

domainRouter.put("/settings/policy", async (req, res) => {
  await proxyEngineJson("/api/settings/policy", "PUT", res, req.body, 5000);
});

domainRouter.get("/about", async (_req, res) => {
  await proxyEngineJson("/api/about", "GET", res, undefined, 5000);
});

// ==========================================
// WP4/WP5 ENGINE CONTROL, RUNS, AUDIT & ACTION APPROVAL ENDPOINTS
// ==========================================

const ENGINE_API_BASE = process.env.ENGINE_API_URL || "http://127.0.0.1:8100";

async function proxyEngineJson(
  upstreamPath: string,
  method: "GET" | "POST" | "PUT",
  res: any,
  body?: unknown,
  timeoutMs = 15000
) {
  try {
    const hasBody = method === "POST" || method === "PUT";
    const upstream = await fetch(`${ENGINE_API_BASE}${upstreamPath}`, {
      method,
      headers: hasBody ? { "Content-Type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(body ?? {}) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await upstream.json();
    res.status(upstream.status).json(data);
  } catch (error) {
    console.error(`[laptop1-adapter] Engine proxy error for ${method} ${upstreamPath}:`, error);
    res.status(502).json({ error: "Engine service unreachable" });
  }
}

domainRouter.get("/runs/current", async (_req, res) => {
  await proxyEngineJson("/api/runs/current", "GET", res, undefined, 3000);
});

domainRouter.get("/runs/:runId/audit", async (req, res) => {
  await proxyEngineJson(
    `/api/runs/${encodeURIComponent(req.params.runId)}/audit`,
    "GET",
    res,
    undefined,
    5000
  );
});

domainRouter.get("/audit", async (req, res) => {
  const limit = req.query.limit ? `?limit=${encodeURIComponent(String(req.query.limit))}` : "";
  await proxyEngineJson(`/api/audit${limit}`, "GET", res, undefined, 5000);
});

domainRouter.get("/policy", async (_req, res) => {
  await proxyEngineJson("/api/policy", "GET", res, undefined, 5000);
});

domainRouter.get("/rl/summary", async (_req, res) => {
  await proxyEngineJson("/api/rl/summary", "GET", res, undefined, 5000);
});

domainRouter.get("/scenarios", async (_req, res) => {
  await proxyEngineJson("/api/scenarios", "GET", res, undefined, 5000);
});

domainRouter.post("/scenarios/:id/run", async (req, res) => {
  await proxyEngineJson(
    `/api/scenarios/${encodeURIComponent(req.params.id)}/run`,
    "POST",
    res,
    req.body,
    15000
  );
});

domainRouter.post("/chaos/recover-all", async (req, res) => {
  await proxyEngineJson("/api/chaos/recover-all", "POST", res, req.body, 15000);
});

domainRouter.get("/replay/recordings", async (_req, res) => {
  await proxyEngineJson("/api/replay/recordings", "GET", res, undefined, 5000);
});

domainRouter.post("/replay/start", async (req, res) => {
  const speed = req.query.speed ? `?speed=${encodeURIComponent(String(req.query.speed))}` : "";
  await proxyEngineJson(`/api/replay/start${speed}`, "POST", res, req.body, 15000);
});

domainRouter.get("/live/snapshot", async (_req, res) => {
  await proxyEngineJson("/api/live/snapshot", "GET", res, undefined, 5000);
});

domainRouter.get("/live/stream", async (req, res) => {
  const controller = new AbortController();
  req.on("close", () => controller.abort());
  try {
    const upstream = await fetch(`${ENGINE_API_BASE}/api/live/stream`, {
      signal: controller.signal,
    });
    if (!upstream.ok || !upstream.body) {
      res.status(upstream.status || 502).json({ error: "Live stream unavailable" });
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const reader = upstream.body.getReader();
    const pump = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      res.end();
    };
    await pump();
  } catch (error) {
    if (!res.headersSent) {
      res.status(502).json({ error: "Live stream unreachable" });
    } else {
      res.end();
    }
  }
});

domainRouter.get("/copilot/status", async (_req, res) => {
  await proxyEngineJson("/api/copilot/status", "GET", res, undefined, 5000);
});

domainRouter.post("/copilot/ask", async (req, res) => {
  await proxyEngineJson("/api/copilot/ask", "POST", res, req.body, 45000);
});

domainRouter.get("/knowledge/runs", async (req, res) => {
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  await proxyEngineJson(`/api/knowledge/runs${qs}`, "GET", res, undefined, 5000);
});

domainRouter.get("/knowledge/runs/:runId/timeline", async (req, res) => {
  await proxyEngineJson(`/api/knowledge/runs/${encodeURIComponent(req.params.runId)}/timeline`, "GET", res, undefined, 5000);
});

domainRouter.get("/knowledge/page/:pageId(*)", async (req, res) => {
  await proxyEngineJson(`/api/knowledge/page/${encodeURIComponent(req.params.pageId)}`, "GET", res, undefined, 5000);
});

domainRouter.get("/knowledge/search", async (req, res) => {
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  await proxyEngineJson(`/api/knowledge/search${qs}`, "GET", res, undefined, 5000);
});

domainRouter.get("/skills", async (req, res) => {
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  await proxyEngineJson(`/api/skills${qs}`, "GET", res, undefined, 5000);
});

domainRouter.post("/skills/:skillId/:action", async (req, res) => {
  await proxyEngineJson(
    `/api/skills/${encodeURIComponent(req.params.skillId)}/${encodeURIComponent(req.params.action)}`,
    "POST",
    res,
    req.body,
    5000
  );
});

domainRouter.post("/runs/:runId/skill-choice", async (req, res) => {
  await proxyEngineJson(
    `/api/runs/${encodeURIComponent(req.params.runId)}/skill-choice`,
    "POST",
    res,
    req.body,
    5000
  );
});

domainRouter.post("/engine/start", async (req, res) => {
  await proxyEngineJson("/api/engine/start", "POST", res, req.body, 15000);
});

domainRouter.post("/engine/stop", async (req, res) => {
  await proxyEngineJson("/api/engine/stop", "POST", res, req.body, 15000);
});

domainRouter.post("/engine/reset", async (req, res) => {
  await proxyEngineJson("/api/engine/reset", "POST", res, req.body, 15000);
});

domainRouter.post("/demo/reset", async (req, res) => {
  await proxyEngineJson("/api/demo/reset", "POST", res, req.body, 15000);
});

domainRouter.post("/actions/:actionId/approve", async (req, res) => {
  await proxyEngineJson(
    `/api/actions/${encodeURIComponent(req.params.actionId)}/approve`,
    "POST",
    res,
    req.body,
    120000
  );
});

domainRouter.post("/actions/:actionId/reject", async (req, res) => {
  await proxyEngineJson(
    `/api/actions/${encodeURIComponent(req.params.actionId)}/reject`,
    "POST",
    res,
    req.body,
    10000
  );
});

export default laptop1Router;
