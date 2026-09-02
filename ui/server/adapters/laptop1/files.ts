import fs from "fs/promises";
import path from "path";
import * as yaml from "js-yaml";
import { CanonicalTopology } from "./schemas";

// In production, the process runs from `ui/dist` or \ui/\.
// We can find the repo root by going up from process.cwd() or similar.
// Actually, let's use process.cwd() assuming we run from \ui/\.
const UI_DIR = process.cwd(); 
const REPO_ROOT = path.resolve(UI_DIR, "..");
const FRONTEND_DATA_DIR = path.join(REPO_ROOT, "laptop1", "frontend_data");
const LAPTOP1_DIR = path.join(REPO_ROOT, "laptop1");

const WHITELISTED_FILES = [
  "status.json",
  "raw_telemetry.json",
  "time_series.json",
  "analytics.json",
  "processed_incidents.json",
  "events_and_incidents.json",
  "chaos_history.json",
  "causality.json",
  "cost_and_roi.json",
  "context.json",
  "unified_master_dataset.json"
];

export async function readFrontendDataFile(filename: string): Promise<string | null> {
  if (!WHITELISTED_FILES.includes(filename)) {
    throw new Error(`File ${filename} is not whitelisted for frontend access.`);
  }

  // Prevent path traversal
  const normalizedFilename = path.basename(filename);
  const filePath = path.join(FRONTEND_DATA_DIR, normalizedFilename);

  try {
    const data = await fs.readFile(filePath, "utf-8");
    return data;
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return null; // Tolerate missing files
    }
    throw error;
  }
}

export async function readCanonicalTopology(): Promise<CanonicalTopology | null> {
  const filePath = path.join(LAPTOP1_DIR, "docker-compose.yml");
  try {
    const content = await fs.readFile(filePath, "utf-8");
    const parsed = yaml.load(content);
    return parsed as CanonicalTopology;
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return null;
    }
    console.error("Failed to read canonical topology:", error);
    return null;
  }
}
