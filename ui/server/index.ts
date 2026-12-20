import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import laptop1Adapter, { domainRouter } from "./adapters/laptop1/index.js";

async function startServer() {
  const app = express();
  const server = createServer(app);

  // Proxy control engine endpoints to Python API on port 8100
  app.use(express.json());
  app.use(["/api/engine", "/api/runs", "/api/demo"], async (req, res, next) => {
    const targetUrl = `http://127.0.0.1:8100${req.originalUrl}`;
    try {
      const isStream = req.originalUrl.includes("/stream");
      const fetchOpts: RequestInit = {
        method: req.method,
        headers: { "Content-Type": req.headers["content-type"] || "application/json" },
      };
      if (["POST", "PUT", "PATCH"].includes(req.method) && req.body && Object.keys(req.body).length > 0) {
        fetchOpts.body = JSON.stringify(req.body);
      }

      const response = await fetch(targetUrl, fetchOpts);
      res.status(response.status);
      response.headers.forEach((val, key) => res.setHeader(key, val));

      if (isStream && response.body) {
        // Stream SSE response
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        res.end();
        return;
      }

      const data = await response.arrayBuffer();
      res.send(Buffer.from(data));
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({ error: "Engine API server unreachable on port 8100", detail: String(err) });
      }
    }
  });

  app.use("/api/laptop1", laptop1Adapter);
  app.use("/api", domainRouter);

  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  const port = process.env.PORT || process.env.UI_PORT || 3001;

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
