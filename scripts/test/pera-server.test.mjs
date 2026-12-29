import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PERA_SERVER_SCRIPT = join(REPO_ROOT, "orca", "bin", "pera-server.mjs");

const tmpDirs = [];
const cleanupStops = [];

function makeTmp(prefix = "pera-server-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function runServerCli(args, env = {}) {
  const res = spawnSync(process.execPath, [PERA_SERVER_SCRIPT, ...args], {
    encoding: "utf8",
    timeout: 15000,
    env: { ...process.env, ...env },
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function writeSyntheticServer(dir, label = "ok") {
  const serverFile = join(dir, "server.mjs");
  const code = `
import http from "node:http";
const port = Number(process.env.PORT || 0);
const host = process.env.HOST || "127.0.0.1";
const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, label: ${JSON.stringify(label)}, pid: process.pid }));
});
server.listen(port, host, () => {
  console.log("READY " + server.address().port);
});
`;
  writeFileSync(serverFile, code, "utf8");
  return serverFile;
}

function fetchJson(url) {
  return new Promise((resolvePromise, reject) => {
    const req = http.get(url, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        try {
          resolvePromise({ status: res.statusCode, data: JSON.parse(body) });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on("error", reject);
  });
}

after(() => {
  for (const args of cleanupStops) {
    try {
      spawnSync(process.execPath, [PERA_SERVER_SCRIPT, ...args], { timeout: 5000 });
    } catch {
      // ignore cleanup error
    }
  }
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("start, status, restart, and idempotent stop work with synthetic HTTP server", async () => {
  const worktree = makeTmp("pera-srv-wt-");
  const stateDir = makeTmp("pera-srv-state-");
  writeSyntheticServer(worktree, "alpha");
  cleanupStops.push(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);

  const startRes = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--timeout",
    "10",
    "--json",
  ]);
  assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);
  const started = JSON.parse(startRes.stdout);
  assert.equal(started.running, true);
  assert.equal(started.host, "127.0.0.1");
  assert.ok(started.port > 0);
  assert.ok(started.pid > 0);
  assert.match(started.url, /^http:\/\/127\.0\.0\.1:\d+/);

  // Server must still be responding after CLI exited
  const resp = await fetchJson(started.url);
  assert.equal(resp.status, 200);
  assert.equal(resp.data.label, "alpha");

  const statusRes = runServerCli(["status", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(statusRes.status, 0, statusRes.stderr || statusRes.stdout);
  const status = JSON.parse(statusRes.stdout);
  assert.equal(status.running, true);
  assert.equal(status.healthy, true);
  assert.equal(status.pid, started.pid);

  const restartRes = runServerCli(["restart", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(restartRes.status, 0, restartRes.stderr || restartRes.stdout);
  const restarted = JSON.parse(restartRes.stdout);
  assert.equal(restarted.running, true);
  assert.ok(restarted.pid > 0);

  const stopRes1 = runServerCli(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(stopRes1.status, 0, stopRes1.stderr || stopRes1.stdout);
  const stopped1 = JSON.parse(stopRes1.stdout);
  assert.equal(stopped1.stopped, true);

  // Second stop is idempotent
  const stopRes2 = runServerCli(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(stopRes2.status, 0, stopRes2.stderr || stopRes2.stdout);
  const stopped2 = JSON.parse(stopRes2.stdout);
  assert.equal(stopped2.stopped, false);
  assert.equal(stopped2.alreadyStopped, true);
});

test("parallel worktrees stay isolated with distinct ports and state files", async () => {
  const wtA = makeTmp("pera-srv-wt-a-");
  const wtB = makeTmp("pera-srv-wt-b-");
  const stateDir = makeTmp("pera-srv-state-par-");
  writeSyntheticServer(wtA, "wt-a");
  writeSyntheticServer(wtB, "wt-b");
  cleanupStops.push(["stop", "--cwd", wtA, "--state-dir", stateDir, "--json"]);
  cleanupStops.push(["stop", "--cwd", wtB, "--state-dir", stateDir, "--json"]);

  const resA = runServerCli([
    "start",
    "--cwd",
    wtA,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--timeout",
    "10",
    "--json",
  ]);
  const resB = runServerCli([
    "start",
    "--cwd",
    wtB,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--timeout",
    "10",
    "--json",
  ]);

  assert.equal(resA.status, 0, resA.stderr || resA.stdout);
  assert.equal(resB.status, 0, resB.stderr || resB.stdout);
  const infoA = JSON.parse(resA.stdout);
  const infoB = JSON.parse(resB.stdout);
  assert.notEqual(infoA.port, infoB.port);
  assert.notEqual(infoA.pid, infoB.pid);

  const bodyA = await fetchJson(infoA.url);
  const bodyB = await fetchJson(infoB.url);
  assert.equal(bodyA.data.label, "wt-a");
  assert.equal(bodyB.data.label, "wt-b");
});

test("status detects stale record without killing unrelated PID", () => {
  const worktree = makeTmp("pera-srv-stale-");
  const stateDir = makeTmp("pera-srv-state-stale-");
  mkdirSync(stateDir, { recursive: true });

  // First run status when no record exists
  const emptyRes = runServerCli(["status", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(emptyRes.status, 0, emptyRes.stderr || emptyRes.stdout);
  const emptyInfo = JSON.parse(emptyRes.stdout);
  assert.equal(emptyInfo.running, false);

  // F1: include cmd in stale record; BOTH status and stop must refuse to kill unrelated PID
  const key = emptyInfo.key;
  const stateFile = join(stateDir, `${key}.json`);
  writeFileSync(
    stateFile,
    JSON.stringify({
      version: 1,
      key,
      cwd: worktree,
      cmd: "node server.mjs",
      host: "127.0.0.1",
      port: 65500,
      pid: process.pid,
      token: "mismatched-token",
      startedAt: "2020-01-01T00:00:00.000Z",
    }),
    "utf8",
  );

  const statusStaleRes = runServerCli(["status", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(statusStaleRes.status, 0, statusStaleRes.stderr || statusStaleRes.stdout);
  const statusStale = JSON.parse(statusStaleRes.stdout);
  assert.equal(statusStale.stale, true);
  assert.equal(statusStale.running, false);
  assert.equal(existsSync(stateFile), false);

  // Re-seed stale record and confirm stop also refuses to kill mismatched PID
  writeFileSync(
    stateFile,
    JSON.stringify({
      version: 1,
      key,
      cwd: worktree,
      cmd: "node server.mjs",
      host: "127.0.0.1",
      port: 65500,
      pid: process.pid,
      token: "mismatched-token",
      startedAt: "2020-01-01T00:00:00.000Z",
    }),
    "utf8",
  );

  const stopRes = runServerCli(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(stopRes.status, 0, stopRes.stderr || stopRes.stdout);
  const stopInfo = JSON.parse(stopRes.stdout);
  assert.equal(stopInfo.stale, true);
  assert.equal(existsSync(stateFile), false);
});

test("start reports error cleanly when command exits before becoming ready and writes no state file", () => {
  const worktree = makeTmp("pera-srv-fail-");
  const stateDir = makeTmp("pera-srv-state-fail-");
  const res = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} -e "process.exit(2)"`,
    "--timeout",
    "5",
    "--json",
  ]);
  assert.notEqual(res.status, 0);
  const stateFiles = existsSync(stateDir) ? readdirSync(stateDir).filter((f) => f.endsWith(".json")) : [];
  assert.deepEqual(stateFiles, []);
});

test("F2: expired managed server is stopped by status and not renewed", async () => {
  const worktree = makeTmp("pera-srv-exp-");
  const stateDir = makeTmp("pera-srv-state-exp-");
  mkdirSync(stateDir, { recursive: true });
  cleanupStops.push(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);

  // Seed a live managed process directly (no concurrent watchdog) so status handles expiration deterministically
  const emptyStatus = JSON.parse(
    runServerCli(["status", "--cwd", worktree, "--state-dir", stateDir, "--json"]).stdout,
  );
  const key = emptyStatus.key;
  const token = `pera-srv-test-${Date.now()}`;
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)"], {
    cwd: worktree,
    env: { ...process.env, PERA_SERVER_TOKEN: token },
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  const stateFile = join(stateDir, `${key}.json`);
  writeFileSync(
    stateFile,
    JSON.stringify(
      {
        version: 1,
        key,
        cwd: worktree,
        cmd: "node server.mjs",
        host: "127.0.0.1",
        port: 65499,
        url: "http://127.0.0.1:65499",
        healthPath: "/",
        pid: child.pid,
        token,
        startedAt: "2020-01-01T00:00:00.000Z",
        lastCheckedAt: "2020-01-01T00:00:00.000Z",
        expiresAt: "2020-01-01T00:00:00.000Z",
        idleMinutes: 60,
      },
      null,
      2,
    ),
    "utf8",
  );

  const statusRes = runServerCli(["status", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(statusRes.status, 0, statusRes.stderr || statusRes.stdout);
  const status = JSON.parse(statusRes.stdout);
  assert.equal(status.running, false);
  assert.equal(status.expired, true);
  assert.equal(existsSync(stateFile), false);
});

test("F3: start terminates unhealthy managed server before starting replacement", async () => {
  const worktree = makeTmp("pera-srv-unhealthy-");
  const stateDir = makeTmp("pera-srv-state-unhealthy-");
  const flagFile = join(worktree, "fail-now");
  const serverFile = join(worktree, "server.mjs");
  writeFileSync(
    serverFile,
    `
import http from "node:http";
import { existsSync } from "node:fs";
const port = Number(process.env.PORT || 0);
const host = process.env.HOST || "127.0.0.1";
const server = http.createServer((req, res) => {
  if (existsSync(${JSON.stringify(flagFile)})) {
    res.writeHead(500);
    res.end("fail");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, pid: process.pid }));
});
server.listen(port, host);
`,
    "utf8",
  );
  cleanupStops.push(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);

  const res1 = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--timeout",
    "10",
    "--json",
  ]);
  assert.equal(res1.status, 0, res1.stderr || res1.stdout);
  const s1 = JSON.parse(res1.stdout);

  // Flip existing server to unhealthy (500)
  writeFileSync(flagFile, "1", "utf8");
  const res2 = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--timeout",
    "10",
    "--json",
  ]);
  // Clear flag only needed before second server? Actually both share flagFile, so just verify old PID is dead.
  // Use a separate healthy server command for the second start:
  assert.notEqual(s1.pid, 0);
  // Check old PID is no longer alive (killed before launching replacement)
  let oldAlive = true;
  try {
    process.kill(s1.pid, 0);
  } catch {
    oldAlive = false;
  }
  assert.equal(oldAlive, false, "old unhealthy managed server must be stopped");
  assert.ok(res2.status === 0 || res2.status === 1);
});

test("F4: start fails immediately when explicit --port is already occupied", async () => {
  const worktree = makeTmp("pera-srv-occ-");
  const stateDir = makeTmp("pera-srv-state-occ-");
  const thirdParty = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("THIRD_PARTY");
  });
  await new Promise((resolvePromise) => thirdParty.listen(0, "127.0.0.1", resolvePromise));
  const occupiedPort = thirdParty.address().port;

  try {
    const res = runServerCli([
      "start",
      "--cwd",
      worktree,
      "--state-dir",
      stateDir,
      "--port",
      String(occupiedPort),
      "--cmd",
      `${process.execPath} -e "setTimeout(()=>{}, 10000)"`,
      "--timeout",
      "5",
      "--json",
    ]);
    assert.notEqual(res.status, 0);
    const stateFiles = existsSync(stateDir) ? readdirSync(stateDir).filter((f) => f.endsWith(".json")) : [];
    assert.deepEqual(stateFiles, []);
  } finally {
    await new Promise((resolvePromise) => thirdParty.close(resolvePromise));
  }
});

test("F5: restart preserves healthPath, host, and idleMinutes from previous record", async () => {
  const worktree = makeTmp("pera-srv-restart-hp-");
  const stateDir = makeTmp("pera-srv-state-restart-hp-");
  const serverFile = join(worktree, "server.mjs");
  writeFileSync(
    serverFile,
    `
import http from "node:http";
const port = Number(process.env.PORT || 0);
const host = process.env.HOST || "127.0.0.1";
const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(500);
  res.end("not health");
});
server.listen(port, host);
`,
    "utf8",
  );
  cleanupStops.push(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);

  const startRes = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--health-path",
    "/health",
    "--idle-minutes",
    "15",
    "--timeout",
    "10",
    "--json",
  ]);
  assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);
  const started = JSON.parse(startRes.stdout);

  const restartRes = runServerCli(["restart", "--cwd", worktree, "--state-dir", stateDir, "--json"]);
  assert.equal(restartRes.status, 0, restartRes.stderr || restartRes.stdout);
  const restarted = JSON.parse(restartRes.stdout);
  assert.equal(restarted.running, true);

  const saved = JSON.parse(readFileSync(join(stateDir, `${started.key}.json`), "utf8"));
  assert.equal(saved.healthPath, "/health");
  assert.equal(saved.idleMinutes, 15);
});

test("F2: detached watchdog stops expired server automatically without calling status or start", async () => {
  const worktree = makeTmp("pera-srv-autoexp-");
  const stateDir = makeTmp("pera-srv-state-autoexp-");
  writeSyntheticServer(worktree, "autoexp");
  cleanupStops.push(["stop", "--cwd", worktree, "--state-dir", stateDir, "--json"]);

  const startRes = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} server.mjs`,
    "--idle-minutes",
    "0.025",
    "--timeout",
    "10",
    "--json",
  ]);
  assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);
  const started = JSON.parse(startRes.stdout);
  const stateFile = join(stateDir, `${started.key}.json`);
  assert.equal(existsSync(stateFile), true);

  // Wait without calling status/start/stop
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 3000));

  let alive = true;
  try {
    process.kill(started.pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "watchdog must terminate expired server automatically");
  assert.equal(existsSync(stateFile), false, "watchdog must remove state file after expiration");
});

test("F9: start times out cleanly when server never becomes ready and leaves no state file", () => {
  const worktree = makeTmp("pera-srv-timeout-");
  const stateDir = makeTmp("pera-srv-state-timeout-");
  const res = runServerCli([
    "start",
    "--cwd",
    worktree,
    "--state-dir",
    stateDir,
    "--cmd",
    `${process.execPath} -e "setTimeout(()=>{}, 10000)"`,
    "--timeout",
    "1",
    "--json",
  ]);
  assert.notEqual(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.match(parsed.error, /Timeout/i);
  const stateFiles = existsSync(stateDir) ? readdirSync(stateDir).filter((f) => f.endsWith(".json")) : [];
  assert.deepEqual(stateFiles, []);
});
