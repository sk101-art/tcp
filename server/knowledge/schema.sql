-- Auto-SRE Run Knowledge Engine (RKE) SQLite Schema (v1)
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  correlation_id TEXT,
  scenario_id TEXT,
  scenario_title TEXT,
  mode TEXT CHECK(mode IN ('live','replay','simulated','test','legacy')),
  started_at TEXT,
  ended_at TEXT,
  final_state TEXT,
  outcome_class TEXT,
  target_service TEXT,
  fault_type TEXT,
  mttr_seconds REAL,
  confidence REAL,
  tier TEXT,
  policy_decision TEXT,
  safety_veto INTEGER,
  shadow_verdict TEXT,
  score_breakdown_json TEXT,
  debate_root_cause TEXT,
  skill_id_used TEXT,
  source_paths TEXT,
  ingested_at TEXT,
  content_hash TEXT
);

CREATE TABLE IF NOT EXISTS pages (
  page_id TEXT PRIMARY KEY,
  layer INTEGER CHECK(layer IN (1,2,3)),
  run_id TEXT REFERENCES runs(run_id) ON DELETE CASCADE,
  concept TEXT,
  title TEXT,
  body_layman TEXT,
  body_dev TEXT,
  facts_json TEXT,
  ts_start TEXT,
  ts_end TEXT,
  token_estimate INTEGER,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS page_links (
  parent_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  ord INTEGER DEFAULT 0,
  PRIMARY KEY(parent_id, child_id, relation)
);

CREATE TABLE IF NOT EXISTS evidence (
  evidence_id TEXT PRIMARY KEY,
  run_id TEXT,
  kind TEXT,
  ts TEXT,
  service TEXT,
  container TEXT,
  text TEXT,
  data_json TEXT,
  source TEXT,
  source_ref TEXT
);

CREATE TABLE IF NOT EXISTS timeline_steps (
  run_id TEXT NOT NULL,
  step_no INTEGER NOT NULL,
  phase TEXT,
  title TEXT,
  status TEXT,
  started_at TEXT,
  ended_at TEXT,
  duration_s REAL,
  inputs_json TEXT,
  outputs_json TEXT,
  summary_layman TEXT,
  summary_dev TEXT,
  evidence_ids TEXT,
  approach_tags TEXT,
  PRIMARY KEY(run_id, step_no)
);

CREATE TABLE IF NOT EXISTS entities (
  entity_id TEXT PRIMARY KEY,
  type TEXT,
  name TEXT,
  aliases TEXT
);

CREATE TABLE IF NOT EXISTS entity_mentions (
  entity_id TEXT NOT NULL,
  page_id TEXT,
  evidence_id TEXT,
  weight REAL DEFAULT 1.0
);

CREATE TABLE IF NOT EXISTS embeddings (
  owner_id TEXT PRIMARY KEY,
  owner_type TEXT,
  dim INTEGER,
  vector BLOB,
  model TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS fts_pages USING fts5(
  page_id UNINDEXED,
  title,
  body_layman,
  body_dev,
  concept,
  tokenize='porter unicode61'
);

CREATE VIRTUAL TABLE IF NOT EXISTS fts_evidence USING fts5(
  evidence_id UNINDEXED,
  text,
  service,
  kind,
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS skills (
  skill_id TEXT PRIMARY KEY,
  status TEXT CHECK(status IN ('candidate','approved','rejected','demoted','retired')),
  title TEXT,
  problem_text TEXT,
  signature_json TEXT,
  procedure_json TEXT,
  expected_outcome_json TEXT,
  source_run_id TEXT,
  created_at TEXT,
  approved_at TEXT,
  approved_by TEXT,
  uses INTEGER DEFAULT 0,
  successes INTEGER DEFAULT 0,
  failures INTEGER DEFAULT 0,
  alpha REAL DEFAULT 1.0,
  beta REAL DEFAULT 1.0,
  mean_mttr_s REAL,
  last_used_at TEXT,
  impact_score REAL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS skill_uses (
  use_id TEXT PRIMARY KEY,
  skill_id TEXT,
  run_id TEXT,
  match_score REAL,
  user_choice TEXT,
  outcome TEXT,
  mttr_seconds REAL,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS approach_stats (
  approach_tag TEXT NOT NULL,
  problem_class TEXT NOT NULL,
  attempts INTEGER DEFAULT 0,
  successes INTEGER DEFAULT 0,
  mean_mttr_s REAL,
  PRIMARY KEY(approach_tag, problem_class)
);

CREATE INDEX IF NOT EXISTS idx_pages_run_layer ON pages(run_id, layer);
CREATE INDEX IF NOT EXISTS idx_evidence_run ON evidence(run_id);
CREATE INDEX IF NOT EXISTS idx_entity_mentions_entity ON entity_mentions(entity_id);
CREATE INDEX IF NOT EXISTS idx_page_links_parent ON page_links(parent_id);
CREATE INDEX IF NOT EXISTS idx_page_links_child ON page_links(child_id);
