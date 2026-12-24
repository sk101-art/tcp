/**
 * Showcase tape: record a real localhost session, replay it anywhere (GitHub Pages).
 *
 *  RECORD  (localhost, real backend):  open  http://localhost:3001/?record=1
 *          Every /api response and every SSE frame is captured with its time offset.
 *          Click "Save tape" in the recorder pill -> showcase-tape.json.
 *          Put it at ui/client/public/showcase/tape.json and commit.
 *
 *  PLAY    (VITE_SHOWCASE=1 build): fetch()/EventSource are served from the tape.
 *          Polled endpoints evolve over time exactly as recorded; streams replay with
 *          original timing; the whole session loops. Nothing is invented: requests
 *          the tape never saw get an honest "not in recording" answer.
 */

export interface HttpRec {
  t: number;
  method: string;
  url: string;
  body?: string;
  status: number;
  response: string;
}
export interface SseRec {
  t: number;
  event: string;
  data: string;
}
export interface Tape {
  version: 1;
  recorded_at: string;
  duration_ms: number;
  note?: string;
  http: HttpRec[];
  sse: Record<string, SseRec[]>;
}

const API = /^\/api\//;
const NativeFetch = window.fetch.bind(window);
const NativeES = window.EventSource;

function pathOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    const u = new URL(raw, window.location.origin);
    return u.pathname.replace(/^.*?(\/api\/)/, '/api/') + u.search;
  } catch {
    return raw;
  }
}
const stripQuery = (u: string) => u.split('?')[0];

/* ------------------------------------------------------------------ recorder */

export function installRecorder(): void {
  const t0 = performance.now();
  const tape: Tape = { version: 1, recorded_at: new Date().toISOString(), duration_ms: 0, http: [], sse: {} };
  const now = () => Math.round(performance.now() - t0);
  const MAX_HTTP = 6000;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = pathOf(input);
    const res = await NativeFetch(input as any, init);
    if (API.test(url) && tape.http.length < MAX_HTTP) {
      try {
        const text = await res.clone().text();
        tape.http.push({
          t: now(),
          method: (init?.method || 'GET').toUpperCase(),
          url,
          body: typeof init?.body === 'string' ? init.body : undefined,
          status: res.status,
          response: text,
        });
      } catch {
        /* unreadable body: skip */
      }
    }
    return res;
  };

  class RecordingES extends NativeES {
    private _key: string;
    private _seen = new Set<string>();
    constructor(url: string | URL, cfg?: EventSourceInit) {
      super(url, cfg);
      this._key = stripQuery(pathOf(url));
      tape.sse[this._key] = tape.sse[this._key] || [];
      this._tap('message');
    }
    private _tap(type: string) {
      if (this._seen.has(type)) return;
      this._seen.add(type);
      super.addEventListener(type, (ev: Event) => {
        const me = ev as MessageEvent;
        tape.sse[this._key].push({ t: now(), event: type, data: String(me.data ?? '') });
      });
    }
    addEventListener(type: string, l: any, o?: any) {
      this._tap(type);
      super.addEventListener(type, l, o);
    }
  }
  (window as any).EventSource = RecordingES;

  // Floating recorder pill (only on ?record=1)
  const pill = document.createElement('div');
  pill.setAttribute(
    'style',
    'position:fixed;z-index:9999;right:18px;bottom:18px;display:flex;gap:10px;align-items:center;' +
      'padding:10px 14px;border-radius:999px;background:#fff;border:1px solid #C2CDD9;' +
      'box-shadow:0 14px 32px -10px rgba(24,33,47,.3);font:500 13px Inter,sans-serif;color:#18212F',
  );
  const label = document.createElement('span');
  const btn = document.createElement('button');
  btn.textContent = 'Save tape';
  btn.setAttribute(
    'style',
    'border:0;border-radius:999px;padding:6px 12px;background:#4565C9;color:#fff;font:600 12px Inter,sans-serif;cursor:pointer',
  );
  btn.onclick = () => {
    tape.duration_ms = now();
    const blob = new Blob([JSON.stringify(tape)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'showcase-tape.json';
    a.click();
  };
  pill.append(label, btn);
  const tick = () => {
    const frames = Object.values(tape.sse).reduce((n, a) => n + a.length, 0);
    label.innerHTML = `<span style="color:#A33A26">●</span> Recording ${Math.round(now() / 1000)}s · ${tape.http.length} responses · ${frames} stream frames`;
  };
  window.setInterval(tick, 1000);
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(pill));
  if (document.body) document.body.appendChild(pill);
}

/* -------------------------------------------------------------------- player */

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9% ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1),
  );
function similarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => B.has(w) && inter++);
  return inter / (A.size + B.size - inter);
}
const msgOf = (body?: string) => {
  try {
    return String(JSON.parse(body || '{}').message || '');
  } catch {
    return '';
  }
};

export interface Player {
  tape: Tape;
  clock: () => number;
  restart: () => void;
  /** Recording time (ms) when the incident run started; 0 if none. */
  incidentAt: number;
  /** Move the timeline to just before the incident starts. */
  seekToIncident: () => void;
  copilotQuestions: string[];
}

export async function installPlayer(tapeUrl: string): Promise<Player> {
  const tape: Tape = await NativeFetch(tapeUrl).then((r) => r.json());
  const dur = Math.max(tape.duration_ms, 60_000);
  let t0 = performance.now();
  const clock = () => (performance.now() - t0) % dur;

  // Index GETs by exact url and by path; each list is time-ordered.
  const exact = new Map<string, HttpRec[]>();
  const byPath = new Map<string, HttpRec[]>();
  // A transient error during recording (e.g. one slow poll) shouldn't flash on the public
  // site: skip error responses for any URL that also has good ones.
  const okUrls = new Set(tape.http.filter((r) => r.status < 400).map((r) => stripQuery(r.url)));
  for (const r of tape.http) {
    if (r.method !== 'GET') continue;
    if (r.status >= 400 && okUrls.has(stripQuery(r.url))) continue;
    (exact.get(r.url) || exact.set(r.url, []).get(r.url)!).push(r);
    const p = stripQuery(r.url);
    (byPath.get(p) || byPath.set(p, []).get(p)!).push(r);
  }
  const pickAt = (list: HttpRec[]) => {
    const t = clock();
    let best = list[0];
    for (const r of list) if (r.t <= t) best = r;
    return best;
  };
  const posts = tape.http.filter((r) => r.method !== 'GET');
  const copilotRecs = posts.filter((r) => r.url.startsWith('/api/copilot/ask') && r.status < 400);

  const json = (obj: unknown, status = 200) =>
    new Response(typeof obj === 'string' ? obj : JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json', 'X-Showcase': 'recorded' },
    });

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = pathOf(input);
    if (!API.test(url)) return NativeFetch(input as any, init);
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    await new Promise((r) => setTimeout(r, 60 + Math.random() * 90)); // realistic latency

    if (method === 'GET') {
      const list = exact.get(url) || byPath.get(stripQuery(url));
      if (list?.length) {
        const r = pickAt(list);
        return json(r.response, r.status);
      }
      return json({ error: 'Not captured in this recording', showcase: true }, 404);
    }

    if (url.startsWith('/api/copilot/ask')) {
      const q = msgOf(body);
      let best: HttpRec | undefined;
      let score = 0;
      for (const r of copilotRecs) {
        const s = similarity(q, msgOf(r.body));
        if (s > score) {
          score = s;
          best = r;
        }
      }
      if (best && score >= 0.34) return json(best.response);
      const suggestions = Array.from(new Set(copilotRecs.map((r) => msgOf(r.body)).filter(Boolean))).slice(0, 4);
      return json({
        answer:
          "This public showcase replays a recorded session, so I can only answer the questions that were asked live. Try one of the suggestions below, or run Auto-SRE locally to talk to the live Copilot.",
        provider: 'showcase',
        model: 'recorded',
        latency_ms: 0,
        evidence: [],
        steps: [],
        follow_ups: suggestions,
      });
    }

    // Other actions (run scenario, approve, replay): use the recorded result if any,
    // and restart the timeline so the recorded incident plays again from the top.
    const rec =
      posts.find((r) => r.url === url && (r.body || '') === (body || '')) ||
      posts.find((r) => stripQuery(r.url) === stripQuery(url));
    if (/\/(run|start|replay|scenario|reset)/.test(url)) t0 = performance.now();
    return rec ? json(rec.response, rec.status) : json({ ok: true, showcase: true });
  };

  class TapeES extends EventTarget {
    readyState = 0;
    url: string;
    withCredentials = false;
    onopen: ((e: Event) => void) | null = null;
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    private timers: number[] = [];
    private frames: SseRec[];
    private loop = 0;
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor(url: string | URL) {
      super();
      this.url = String(url);
      this.frames = tape.sse[stripQuery(pathOf(url))] || [];
      setTimeout(() => {
        this.readyState = 1;
        const e = new Event('open');
        this.onopen?.(e);
        this.dispatchEvent(e);
        this.schedule();
      }, 30);
    }
    private schedule() {
      if (this.readyState === 2) return;
      const start = clock();
      for (const f of this.frames) {
        // Frames already in the past for this loop: replay the latest snapshot-like
        // frame immediately so the UI is never empty, skip older ones.
        const delay = f.t - start;
        if (delay < 0) continue;
        this.timers.push(window.setTimeout(() => this.emit(f), delay));
      }
      // Catch up a late subscriber: replay every past named frame (debate turns,
      // sandbox stages build up state) but only the latest whole-snapshot message.
      const past = this.frames.filter((f) => f.t <= start);
      past.filter((f) => f.event !== 'message').forEach((f) => this.emit(f));
      const lastMsg = [...past].reverse().find((f) => f.event === 'message');
      if (lastMsg) this.emit(lastMsg);
      this.timers.push(window.setTimeout(() => this.schedule(), dur - start + 5));
      this.loop++;
    }
    private emit(f: SseRec) {
      if (this.readyState === 2) return;
      const ev = new MessageEvent(f.event, { data: f.data });
      if (f.event === 'message') this.onmessage?.(ev);
      this.dispatchEvent(ev);
    }
    close() {
      this.readyState = 2;
      this.timers.forEach(clearTimeout);
    }
  }
  (window as any).EventSource = TapeES;

  // First moment a real run is active = start of the incident story.
  const firstRun = tape.http.find((r) => {
    if (r.url !== '/api/runs/current' && r.url !== '/api/engine/status') return false;
    try {
      const d = JSON.parse(r.response);
      return Boolean(d.run_id) && !['STOPPED', 'IDLE'].includes(String(d.state || '').toUpperCase());
    } catch {
      return false;
    }
  });
  // Land just before the first debate turn so a visitor sees the agents start arguing
  // within seconds (the fault itself is still visible: service red, burn running).
  const firstTurn = (tape.sse['/api/laptop1/events'] || []).find((f) => f.event === 'phase3.debate.turn');
  const runStart = firstRun ? firstRun.t : 0;
  const incidentAt = firstTurn ? Math.max(runStart, firstTurn.t - 12_000) : Math.max(0, runStart - 3000);

  return {
    tape,
    clock,
    incidentAt,
    seekToIncident: () => {
      if (clock() < incidentAt || clock() > incidentAt + 30_000) t0 = performance.now() - incidentAt;
    },
    restart: () => {
      t0 = performance.now();
    },
    copilotQuestions: Array.from(new Set(copilotRecs.map((r) => msgOf(r.body)).filter(Boolean))),
  };
}
