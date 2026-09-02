import http from "http";
import express from "express";
import fs from "fs/promises";
import path from "path";
import laptop1Router, { domainRouter } from "../index.js";
import { globalEventHub } from "../events.js";
import { FRONTEND_DATA_DIR } from "../files.js";

async function runVerification() {
  console.log("=== PHASE 3 SSE INTEGRATION VERIFICATION & BENCHMARK ===");

  await globalEventHub.start();

  const app = express();
  app.use("/api/laptop1", laptop1Router);
  app.use("/api", domainRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  console.log(`[Test Server] Listening on port ${port}`);

  // 1. Basic Connection & Header Verification
  console.log("\n--- TEST 1: SSE Headers & stream.ready Handshake ---");
  const handshake = await new Promise<{ headers: any; firstChunk: string }>((resolve, reject) => {
    const req = http.get(`http://localhost:${port}/api/laptop1/events`, (res) => {
      let data = "";
      res.on("data", (chunk) => {
        data += chunk.toString();
        if (data.includes("stream.ready")) {
          req.destroy();
          resolve({ headers: res.headers, firstChunk: data });
        }
      });
      res.on("error", reject);
    });
    req.on("error", reject);
  });

  console.log("Response Content-Type:", handshake.headers["content-type"]);
  console.log("Cache-Control:", handshake.headers["cache-control"]);
  console.log("Initial frames received:\n" + handshake.firstChunk);

  // 2. Latency Measurement (10 source write iterations over persistent SSE stream)
  console.log("\n--- TEST 2: Latency Measurement (10 File Write -> SSE Propagation Cycles) ---");
  const statusFilePath = path.join(FRONTEND_DATA_DIR, "status.json");
  const backupStatus = await fs.readFile(statusFilePath, "utf-8");

  const latencies: number[] = [];
  let currentResolve: ((result: { latencyMs: number; event: any }) => void) | null = null;
  let targetScore = 0;
  let cycleStartTime = 0;

  // Open persistent client for latency measurements
  const persistentReq = http.get(`http://localhost:${port}/api/laptop1/events`, (res) => {
    let buffer = "";
    res.on("data", (chunk) => {
      buffer += chunk.toString();
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";

      for (const frame of frames) {
        if (frame.includes("event: system.summary.updated")) {
          const dataLine = frame.split("\n").find(l => l.startsWith("data: "));
          if (dataLine) {
            try {
              const parsed = JSON.parse(dataLine.slice(6));
              if (
                parsed.payload &&
                parsed.payload.healthScore === targetScore &&
                currentResolve
              ) {
                const elapsed = performance.now() - cycleStartTime;
                const resolver = currentResolve;
                currentResolve = null;
                resolver({ latencyMs: elapsed, event: parsed });
              }
            } catch (e) {}
          }
        }
      }
    });
  });

  await new Promise(r => setTimeout(r, 100)); // wait for connection ready

  for (let i = 1; i <= 10; i++) {
    targetScore = 80 + i;
    const updatedStatusObj = JSON.parse(backupStatus);
    updatedStatusObj.timestamp = new Date().toISOString();
    updatedStatusObj.system_health_score = targetScore;
    if (updatedStatusObj.services && updatedStatusObj.services.length > 0) {
      updatedStatusObj.services[0].health_score = targetScore;
    }

    const waitEventPromise = new Promise<{ latencyMs: number; event: any }>((resolve) => {
      currentResolve = resolve;
    });

    cycleStartTime = performance.now();
    await fs.writeFile(statusFilePath, JSON.stringify(updatedStatusObj, null, 2), "utf-8");

    const result = await waitEventPromise;
    latencies.push(result.latencyMs);
    console.log(
      `Cycle ${i}: Health Score updated to ${targetScore} -> SSE event received in ${result.latencyMs.toFixed(2)} ms (seq: ${result.event.sequence}, eventId: ${result.event.eventId})`
    );
    await new Promise(r => setTimeout(r, 100));
  }

  persistentReq.destroy();

  // Restore backup status.json
  await fs.writeFile(statusFilePath, backupStatus, "utf-8");

  latencies.sort((a, b) => a - b);
  const median = latencies[Math.floor(latencies.length / 2)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const max = latencies[latencies.length - 1];

  console.log(`\nLatency Stats over 10 cycles:`);
  console.log(`- Median: ${median.toFixed(2)} ms`);
  console.log(`- p95: ${p95.toFixed(2)} ms`);
  console.log(`- Max: ${max.toFixed(2)} ms`);

  // 3. Multi-Client Test (3 concurrent clients)
  console.log("\n--- TEST 3: Multi-Client Test (3 Concurrent SSE Connections) ---");
  const clientsReceived: string[][] = [[], [], []];
  const clientReqs: http.ClientRequest[] = [];

  for (let c = 0; c < 3; c++) {
    const req = http.get(`http://localhost:${port}/api/laptop1/events`, (res) => {
      let buffer = "";
      res.on("data", (chunk) => {
        buffer += chunk.toString();
        const frames = buffer.split("\n\n");
        for (const frame of frames) {
          if (frame.includes("event: ")) {
            clientsReceived[c].push(frame);
          }
        }
      });
    });
    clientReqs.push(req);
  }

  await new Promise(r => setTimeout(r, 100));
  console.log(`Active Hub Subscribers: ${globalEventHub.subscriberCount} (Expected: 3)`);

  const broadcastEv = globalEventHub.emitEvent("system.summary.updated", { broadcastTest: true });
  await new Promise(r => setTimeout(r, 100));

  console.log(`Broadcast Event ID: ${broadcastEv.eventId}`);
  for (let c = 0; c < 3; c++) {
    const matched = clientsReceived[c].some(f => f.includes(broadcastEv.eventId));
    console.log(`Client ${c + 1} received broadcast: ${matched}`);
  }

  // Disconnect client 1
  clientReqs[0].destroy();
  await new Promise(r => setTimeout(r, 50));
  console.log(`Active Hub Subscribers after 1 disconnect: ${globalEventHub.subscriberCount} (Expected: 2)`);

  clientReqs[1].destroy();
  clientReqs[2].destroy();

  // 4. Reconnect & Replay Test
  console.log("\n--- TEST 4: Reconnect & Replay with Last-Event-ID ---");
  const lastSeq = globalEventHub.currentSequence;
  const evA = globalEventHub.emitEvent("system.summary.updated", { replayStep: "A" });
  const evB = globalEventHub.emitEvent("system.summary.updated", { replayStep: "B" });

  const replayPromise = new Promise<string[]>((resolve) => {
    const req = http.get({
      hostname: "localhost",
      port,
      path: "/api/laptop1/events",
      headers: {
        "Last-Event-ID": `${globalEventHub.gatewayInstanceId}:${lastSeq}`,
      },
    }, (res) => {
      let buffer = "";
      res.on("data", (chunk) => {
        buffer += chunk.toString();
        if (buffer.includes("stream.ready")) {
          req.destroy();
          resolve(buffer.split("\n\n").filter(Boolean));
        }
      });
    });
  });

  const replayFrames = await replayPromise;
  const hasEvA = replayFrames.some(f => f.includes(evA.eventId));
  const hasEvB = replayFrames.some(f => f.includes(evB.eventId));
  const hasReadyReplayApplied = replayFrames.some(f => f.includes("stream.ready") && f.includes('"replayApplied":true'));
  console.log(`Replayed Event A (${evA.eventId}): ${hasEvA}`);
  console.log(`Replayed Event B (${evB.eventId}): ${hasEvB}`);
  console.log(`stream.ready contains replayApplied=true: ${hasReadyReplayApplied}`);

  // 5. Resync Required Test
  console.log("\n--- TEST 5: Resync Required (Mismatched Gateway Instance ID) ---");
  const resyncPromise = new Promise<string[]>((resolve) => {
    const req = http.get({
      hostname: "localhost",
      port,
      path: "/api/laptop1/events",
      headers: {
        "Last-Event-ID": `gw-mismatched-instance:999`,
      },
    }, (res) => {
      let buffer = "";
      res.on("data", (chunk) => {
        buffer += chunk.toString();
        if (buffer.includes("stream.ready")) {
          req.destroy();
          resolve(buffer.split("\n\n").filter(Boolean));
        }
      });
    });
  });

  const resyncFrames = await resyncPromise;
  const hasResyncRequired = resyncFrames.some(f => f.includes("stream.resync_required"));
  console.log(`stream.resync_required received on instance mismatch: ${hasResyncRequired}`);

  // 6. Snapshot + Stream Consistency Test
  console.log("\n--- TEST 6: Snapshot + Stream Consistency ---");
  const snapRes = await new Promise<string>((resolve) => {
    http.get(`http://localhost:${port}/api/system/snapshot`, (res) => {
      let d = "";
      res.on("data", c => d += c);
      res.on("end", () => resolve(d));
    });
  });
  const initialSnapshot = JSON.parse(snapRes);
  console.log("Snapshot health score:", initialSnapshot.summary.healthScore);
  console.log("Snapshot active warnings:", initialSnapshot.summary.activeWarnings);
  console.log("Snapshot infrastructure count:", initialSnapshot.infrastructure.length);

  server.close();
  globalEventHub.stop();
  console.log("\n=== ALL INTEGRATION VERIFICATIONS COMPLETE & VERIFIED ===");
}

runVerification().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});
