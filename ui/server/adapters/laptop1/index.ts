import { Router } from "express";
import { readFrontendDataFile } from "./files";
import { parseLaptop1Status } from "./schemas";
import { fetchIntegrationHealth } from "./client";
import { mapHealthResponse } from "./mapper";

const router = Router();

router.get("/health", async (req, res) => {
  try {
    // 1. Read frontend data
    const statusRaw = await readFrontendDataFile("status.json");
    const statusData = statusRaw ? parseLaptop1Status(statusRaw) : null;

    // 2. Read integration health
    const integrationHealth = await fetchIntegrationHealth();

    // 3. Map to UI response
    const uiHealth = mapHealthResponse(statusData, integrationHealth);

    res.json(uiHealth);
  } catch (error) {
    console.error("[laptop1-adapter] Error in /health:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;
