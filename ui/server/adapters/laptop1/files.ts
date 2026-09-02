import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as yaml from "js-yaml";
import { CanonicalTopology } from "./schemas";

function findRepoRoot(): string {
  if (
    process.env.REPO_ROOT &&
    existsSync(path.join(process.env.REPO_ROOT, "laptop1", "frontend_data"))
  ) {
    return process.env.REPO_ROOT;
  }
  const cwd = process.cwd();
  if (existsSync(path.join(cwd, "laptop1", "frontend_data"))) {
    return cwd;
  }
  const parentCwd = path.resolve(cwd, "..");
  if (existsSync(path.join(parentCwd, "laptop1", "frontend_data"))) {
    return parentCwd;
  }
  try {
    const currentFile = fileURLToPath(import.meta.url);
    const candidate = path.resolve(path.dirname(currentFile), "../../../..");
    if (existsSync(path.join(candidate, "laptop1", "frontend_data"))) {
      return candidate;
    }
  } catch (e) {}

  return parentCwd;
}

export const REPO_ROOT = findRepoRoot();
export const FRONTEND_DATA_DIR = path.join(REPO_ROOT, "laptop1", "frontend_data");
export const LAPTOP1_DIR = path.join(REPO_ROOT, "laptop1");
export const STATUS_BAR_DIR = path.join(REPO_ROOT, "runtime", "status_bar");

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
  "unified_master_dataset.json",
];

// Lightweight cache for parsed topology with mtime check
let topologyCache: {
  mtimeMs: number;
  topology: CanonicalTopology | null;
} | null = null;

export async function readFrontendDataFile(
  filename: string
): Promise<string | null> {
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
    const stat = await fs.stat(filePath);
    if (topologyCache && topologyCache.mtimeMs === stat.mtimeMs) {
      return topologyCache.topology;
    }

    const content = await fs.readFile(filePath, "utf-8");
    const parsed = yaml.load(content) as CanonicalTopology;
    topologyCache = { mtimeMs: stat.mtimeMs, topology: parsed };
    return parsed;
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return null;
    }
    console.error("Failed to read canonical topology:", error);
    return null;
  }
}

export async function readStatusBarPipeline(): Promise<string | null> {
  const filePath = path.join(STATUS_BAR_DIR, "pipeline", "current.json");
  try {
    const data = await fs.readFile(filePath, "utf-8");
    return data;
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return null;
    }
    return null;
  }
}
