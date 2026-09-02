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
import { fetchIntegrationHealth, fetchIntegrationPipeline } from "./client";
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

export const laptop1Router = Router();
export const domainRouter = Router();

// ==========================================
// LAPTOP 1 PRODUCER & PIPELINE ENDPOINTS
// ==========================================

laptop1Router.get("/health", async (req, res) => {
  try {
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;
    const integrationHealth = await fetchIntegrationHealth();
    const uiHealth = mapHealthResponse(statusData, integrationHealth);
    res.json(uiHealth);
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
  try {
    const timeSeriesRaw = await readFrontendDataFile("time_series.json");
    const timeSeriesData = timeSeriesRaw
      ? parseTimeSeries(timeSeriesRaw)
      : null;

    const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
    const service = req.query.service as string | undefined;
    const window = req.query.window as string | undefined;
    const metric = req.query.metric as string | undefined;

    res.json(mapTimeSeries(timeSeriesData, { limit, service, window, metric }));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/telemetry/health-history", async (req, res) => {
  try {
    const analyticsRaw = await readFrontendDataFile("analytics.json");
    const analyticsData = analyticsRaw ? parseAnalytics(analyticsRaw) : null;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
    res.json(mapHealthHistory(analyticsData, limit));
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
  try {
    const incidentsData = await loadIncidentsData();

    const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
    const offset = req.query.offset ? parseInt(req.query.offset as string) : 0;
    const cursor = req.query.cursor
      ? parseInt(req.query.cursor as string)
      : undefined;
    const service = req.query.service as string | undefined;
    const severity = req.query.severity as string | undefined;
    const status = req.query.status as string | undefined;
    const since = req.query.since as string | undefined;

    const result = mapIncidentList(incidentsData, {
      limit,
      offset,
      cursor,
      service,
      severity,
      status,
      since,
    });

    res.json(result);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /incidents:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/incidents/:id", async (req, res) => {
  try {
    const incidentsData = await loadIncidentsData();
    const detail = mapIncidentDetail(incidentsData, req.params.id);

    if (!detail) {
      res.status(404).json({ error: "Incident not found", id: req.params.id });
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
    ] = await Promise.all([
      readFrontendDataFile("status.json").catch(() => null),
      fetchIntegrationPipeline().catch(() => null),
      readStatusBarPipeline().catch(() => null),
      readCanonicalTopology().catch(() => null),
      readFrontendDataFile("time_series.json").catch(() => null),
      readFrontendDataFile("analytics.json").catch(() => null),
      loadIncidentsData().catch(() => null),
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

    res.json(snapshot);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /system/snapshot:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default laptop1Router;
