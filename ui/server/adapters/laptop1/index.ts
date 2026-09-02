import { Router } from "express";
import { readFrontendDataFile, readCanonicalTopology } from "./files";
import { parseLaptop1Status, parseTimeSeries, parseAnalytics } from "./schemas";
import { fetchIntegrationHealth } from "./client";
import { 
  mapHealthResponse, 
  mapSystemSummary, 
  mapInfrastructure, 
  mapTopology, 
  mapTimeSeries, 
  mapHealthHistory 
} from "./mapper";

export const laptop1Router = Router();
export const domainRouter = Router();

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
    const timeSeriesData = timeSeriesRaw ? parseTimeSeries(timeSeriesRaw) : null;
    
    // We can accept query params
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
    
    res.json(mapTimeSeries(timeSeriesData, { limit }));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

domainRouter.get("/telemetry/health-history", async (req, res) => {
  try {
    const analyticsRaw = await readFrontendDataFile("analytics.json");
    const analyticsData = analyticsRaw ? parseAnalytics(analyticsRaw) : null;
    res.json(mapHealthHistory(analyticsData));
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default laptop1Router;
