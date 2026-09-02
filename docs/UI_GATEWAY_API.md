# UI Gateway API Documentation

This document describes the frontend-agnostic domain APIs provided by the UI Gateway.

## Base URL
`/api`

## Endpoints

### 1. System Summary
`GET /api/system/summary`
Returns the high-level health score and service counts of the overall system.

### 2. Infrastructure
`GET /api/infrastructure`
Returns detailed health, telemetry, and status information for individual services.

### 3. Topology
`GET /api/topology`
Returns a node/edge graph representation of the microservice architecture, overlaying canonical `docker-compose.yml` topology with live health metrics.

### 4. Telemetry - Time Series
`GET /api/telemetry/timeseries`
Returns high-resolution time-series data for CPU, Memory, and Network I/O. Supports filtering via query parameters `?service=xxx&limit=100`.

### 5. Telemetry - Health History
`GET /api/telemetry/health-history`
Returns historical health score trending data.

### 6. Pipeline/Laptop1 Health
`GET /api/laptop1/health`
Returns the status of the underlying data producers and pipeline readiness.

## Semantics
- If backend data is unavailable or stale, these APIs return standard error payloads or gracefully degrade rather than sending mock data.
- The UI Gateway acts as a strict boundary isolating the frontend from backend filesystem dependencies.