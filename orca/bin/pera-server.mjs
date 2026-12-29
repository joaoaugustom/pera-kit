#!/usr/bin/env node
// Gerenciador compartilhado de servidores locais isolados por worktree para o PERA.
// Zero dependências externas. Uso: pera-server.mjs <start|status|restart|stop> [opções]

import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_TIMEOUT_SEC = 120;
const DEFAULT_IDLE_MINUTES = 60;
const DEFAULT_HEALTH_PATH = "/";

function usage() {
  console.error(
    [
      "Uso:",
      "  pera-server.mjs start   [--cwd DIR] [--cmd CMD] [--port N] [--host IP] [--health-path PATH] [--timeout SEC] [--idle-minutes MIN] [--state-dir DIR] [--json]",
      "  pera-server.mjs status  [--cwd DIR] [--state-dir DIR] [--json]",
      "  pera-server.mjs restart [--cwd DIR] [--cmd CMD] [--port N] [--host IP] [--health-path PATH] [--timeout SEC] [--idle-minutes MIN] [--state-dir DIR] [--json]",
      "  pera-server.mjs stop    [--cwd DIR] [--state-dir DIR] [--json]",
    ].join("\n"),
  );
  process.exit(1);
}

function parseArgs(argv) {
  const cmd = argv[0];
  if (!cmd || !new Set(["start", "status", "restart", "stop", "_watch"]).has(cmd)) {
    return { error: "Comando inválido." };
  }
  const opts = {
    action: cmd,
    cwd: process.cwd(),
    cmd: null,
    explicitCmd: false,
    port: null,
    host: DEFAULT_HOST,
    explicitHost: false,
    healthPath: DEFAULT_HEALTH_PATH,
    explicitHealthPath: false,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    idleMinutes: DEFAULT_IDLE_MINUTES,
    explicitIdleMinutes: false,
    stateDir: join(homedir(), ".agents", "pera", "servers"),
    json: false,
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--cwd" && argv[i + 1]) {
      opts.cwd = resolve(argv[++i]);
    } else if (arg === "--cmd" && argv[i + 1]) {
      opts.cmd = argv[++i];
      opts.explicitCmd = true;
    } else if (arg === "--port" && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (arg === "--host" && argv[i + 1]) {
      opts.host = argv[++i];
      opts.explicitHost = true;
    } else if (arg === "--health-path" && argv[i + 1]) {
      opts.healthPath = argv[++i];
      opts.explicitHealthPath = true;
    } else if (arg === "--timeout" && argv[i + 1]) {
      opts.timeoutSec = Number(argv[++i]);
    } else if (arg === "--idle-minutes" && argv[i + 1]) {
      opts.idleMinutes = Number(argv[++i]);
      opts.explicitIdleMinutes = true;
    } else if (arg === "--state-dir" && argv[i + 1]) {
      opts.stateDir = resolve(argv[++i]);
    } else {
      return { error: `Opção desconhecida ou sem valor: ${arg}` };
    }
  }
  if (!Number.isFinite(opts.timeoutSec) || opts.timeoutSec <= 0) {
    return { error: "Valor inválido para --timeout." };
  }
  if (!Number.isFinite(opts.idleMinutes) || opts.idleMinutes <= 0) {
    return { error: "Valor inválido para --idle-minutes." };
  }
  if (opts.port !== null && (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)) {
    return { error: "Valor inválido para --port." };
  }
  return { opts };
}

function canonicalCwd(dir) {
  const resolved = resolve(dir);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function worktreeKey(cwd) {
  return createHash("sha256").update(canonicalCwd(cwd)).digest("hex").slice(0, 16);
}

function stateFilePath(stateDir, key) {
  return join(stateDir, `${key}.json`);
}

function logFilePath(stateDir, key) {
  return join(stateDir, `${key}.log`);
}

function writeJsonAtomic(filePath, data) {
  mkdirSync(resolve(filePath, ".."), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, filePath);
}

function readState(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function removeState(filePath) {
  try {
    if (existsSync(filePath)) unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function getWindowsProcessInfo(pid) {
  try {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object -Property ProcessId,CommandLine,CreationDate | ConvertTo-Json -Compress`,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    if (!out) return null;
    const parsed = JSON.parse(out);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      commandLine: typeof parsed.CommandLine === "string" ? parsed.CommandLine : "",
      creationDate: parsed.CreationDate ? String(parsed.CreationDate) : "",
    };
  } catch {
    return null;
  }
}

function verifyProcessIdentity(record) {
  if (!record || !isPidAlive(record.pid)) return false;
  if (process.platform === "win32") {
    // Fail-safe: require concrete identity match (token in CommandLine or exact CreationDate)
    if (!record.token && !record.winCreationDate) return false;
    const info = getWindowsProcessInfo(record.pid);
    if (!info) return false;
    if (record.token && info.commandLine.includes(record.token)) return true;
    if (record.winCreationDate && info.creationDate && info.creationDate === record.winCreationDate) {
      return true;
    }
    return false;
  }
  try {
    const out = execFileSync("ps", ["eww", "-p", String(record.pid), "-o", "command="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!out) return false;
    if (record.token && out.includes(`PERA_SERVER_TOKEN=${record.token}`)) return true;
    if (record.token && out.includes(record.token)) return true;
    // Also verify via env marker if accessible (Linux /proc)
    if (record.token && existsSync(`/proc/${record.pid}/environ`)) {
      const envRaw = readFileSync(`/proc/${record.pid}/environ`, "utf8");
      if (envRaw.includes(`PERA_SERVER_TOKEN=${record.token}`)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isRecordExpired(record) {
  if (!record || !record.expiresAt) return false;
  const ts = Date.parse(record.expiresAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() >= ts;
}

function checkPortAvailable(port, host = DEFAULT_HOST) {
  return new Promise((resolvePromise) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", () => resolvePromise(false));
    srv.listen(port, host, () => {
      srv.close(() => resolvePromise(true));
    });
  });
}

function findAvailablePort(host = DEFAULT_HOST) {
  return new Promise((resolvePromise, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : null;
      srv.close(() => {
        if (port) resolvePromise(port);
        else reject(new Error("Não foi possível obter porta disponível."));
      });
    });
  });
}

function checkHttpReady(url, timeoutMs = 1500) {
  return new Promise((resolvePromise) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolvePromise({ ok: res.statusCode >= 200 && res.statusCode < 500, status: res.statusCode });
    });
    req.on("timeout", () => {
      req.destroy();
      resolvePromise({ ok: false, status: null });
    });
    req.on("error", () => {
      resolvePromise({ ok: false, status: null });
    });
  });
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function detectCommand(cwd) {
  const pkgPath = join(cwd, "package.json");
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    const scripts = pkg.scripts ?? {};
    if (scripts.dev) return "npm run dev";
    if (scripts.start) return "npm start";
  } catch {
    return null;
  }
  return null;
}

function killProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      // ignore if already exited
    }
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // ignore if already exited
    }
  }
}

async function waitForExit(pid, maxMs = 4000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await sleep(100);
  }
  return !isPidAlive(pid);
}

async function handleWatch(opts) {
  const cwd = canonicalCwd(opts.cwd);
  const key = worktreeKey(cwd);
  const file = stateFilePath(opts.stateDir, key);

  while (true) {
    const record = readState(file);
    if (!record) return;
    if (!isPidAlive(record.pid) || !verifyProcessIdentity(record)) {
      removeState(file);
      return;
    }
    const expTs = record.expiresAt ? Date.parse(record.expiresAt) : NaN;
    if (!Number.isFinite(expTs)) return;
    const remaining = expTs - Date.now();
    if (remaining <= 0) {
      killProcessTree(record.pid);
      await waitForExit(record.pid, 3000);
      removeState(file);
      return;
    }
    await sleep(Math.min(Math.max(remaining, 100), 5000));
  }
}

function spawnWatchdog(cwd, stateDir) {
  const scriptPath = fileURLToPath(import.meta.url);
  const child = spawn(process.execPath, [scriptPath, "_watch", "--cwd", cwd, "--state-dir", stateDir], {
    cwd,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}
function printResult(obj, asJson, textLine) {
  if (asJson) {
    console.log(JSON.stringify(obj, null, 2));
  } else {
    console.log(textLine);
  }
}

async function handleStatus(opts) {
  const cwd = canonicalCwd(opts.cwd);
  const key = worktreeKey(cwd);
  const file = stateFilePath(opts.stateDir, key);
  const record = readState(file);

  if (!record) {
    const res = { key, cwd, running: false, healthy: false, stale: false };
    printResult(res, opts.json, `Parado (${key})`);
    return;
  }

  const alive = isPidAlive(record.pid);
  const verified = alive && verifyProcessIdentity(record);
  if (!alive || !verified) {
    removeState(file);
    const res = { key, cwd, running: false, healthy: false, stale: true, pid: record.pid };
    printResult(res, opts.json, `Registro obsoleto removido (${key}, PID ${record.pid})`);
    return;
  }

  // F2: Enforce inactivity expiration without renewing expired records
  if (isRecordExpired(record)) {
    killProcessTree(record.pid);
    await waitForExit(record.pid, 3000);
    removeState(file);
    const res = {
      key,
      cwd,
      running: false,
      healthy: false,
      stale: false,
      expired: true,
      pid: record.pid,
    };
    printResult(res, opts.json, `Servidor expirado encerrado (${key}, PID ${record.pid})`);
    return;
  }

  const health = await checkHttpReady(`${record.url}${record.healthPath || "/"}`);
  // F2: Renew expiresAt only when healthy
  if (health.ok) {
    const now = new Date();
    record.lastCheckedAt = now.toISOString();
    record.expiresAt = new Date(
      now.getTime() + (record.idleMinutes || DEFAULT_IDLE_MINUTES) * 60_000,
    ).toISOString();
    writeJsonAtomic(file, record);
  }

  const res = {
    key,
    cwd,
    running: true,
    healthy: health.ok,
    httpStatus: health.status,
    host: record.host,
    port: record.port,
    url: record.url,
    pid: record.pid,
    startedAt: record.startedAt,
    expiresAt: record.expiresAt,
  };
  printResult(
    res,
    opts.json,
    `${health.ok ? "Ativo" : "Não saudável"} (${key}): ${record.url} (PID ${record.pid})`,
  );
}

async function handleStop(opts, { silent = false } = {}) {
  const cwd = canonicalCwd(opts.cwd);
  const key = worktreeKey(cwd);
  const file = stateFilePath(opts.stateDir, key);
  const record = readState(file);

  if (!record) {
    const res = { key, cwd, stopped: false, alreadyStopped: true, stale: false };
    if (!silent) printResult(res, opts.json, `Já parado (${key})`);
    return res;
  }

  const alive = isPidAlive(record.pid);
  const verified = alive && verifyProcessIdentity(record);
  if (!alive || !verified) {
    removeState(file);
    const res = { key, cwd, stopped: false, alreadyStopped: false, stale: true, pid: record.pid };
    if (!silent) printResult(res, opts.json, `Registro obsoleto removido sem encerrar PID ${record.pid} (${key})`);
    return res;
  }

  killProcessTree(record.pid);
  let exited = await waitForExit(record.pid, 3000);
  if (!exited && process.platform !== "win32") {
    try {
      process.kill(-record.pid, "SIGKILL");
    } catch {
      try {
        process.kill(record.pid, "SIGKILL");
      } catch {
        // ignore
      }
    }
    exited = await waitForExit(record.pid, 1500);
  }
  removeState(file);

  const res = { key, cwd, stopped: true, alreadyStopped: false, stale: false, pid: record.pid, exited };
  if (!silent) printResult(res, opts.json, `Encerrado (${key}, PID ${record.pid})`);
  return res;
}

async function handleStart(opts, overrideCmd = null) {
  const cwd = canonicalCwd(opts.cwd);
  const key = worktreeKey(cwd);
  const file = stateFilePath(opts.stateDir, key);
  const existing = readState(file);

  if (existing && isPidAlive(existing.pid) && verifyProcessIdentity(existing)) {
    // F2: Stop expired managed server instead of reusing it
    if (isRecordExpired(existing)) {
      await handleStop(opts, { silent: true });
    } else {
      const health = await checkHttpReady(`${existing.url}${existing.healthPath || "/"}`);
      if (health.ok) {
        const now = new Date();
        existing.lastCheckedAt = now.toISOString();
        existing.expiresAt = new Date(
          now.getTime() + (existing.idleMinutes || DEFAULT_IDLE_MINUTES) * 60_000,
        ).toISOString();
        writeJsonAtomic(file, existing);
        const res = {
          key,
          cwd,
          running: true,
          alreadyRunning: true,
          host: existing.host,
          port: existing.port,
          url: existing.url,
          pid: existing.pid,
          startedAt: existing.startedAt,
          expiresAt: existing.expiresAt,
        };
        printResult(res, opts.json, `Já ativo (${key}): ${existing.url} (PID ${existing.pid})`);
        return;
      }
      // F3: Terminate unhealthy managed server cleanly before starting a replacement
      await handleStop(opts, { silent: true });
    }
  } else if (existing) {
    removeState(file);
  }

  const command = overrideCmd || opts.cmd || detectCommand(cwd);
  if (!command) {
    const err = { error: "Não foi possível determinar comando de inicialização. Informe --cmd." };
    printResult(err, opts.json, err.error);
    process.exit(1);
  }

  // F4: Fail immediately when explicit --port is already occupied
  if (opts.port !== null) {
    const free = await checkPortAvailable(opts.port, opts.host);
    if (!free) {
      const err = {
        error: `Porta ${opts.host}:${opts.port} já está ocupada por outro processo.`,
        key,
        cwd,
      };
      printResult(err, opts.json, err.error);
      process.exit(1);
    }
  }

  const port = opts.port || (await findAvailablePort(opts.host));
  const url = `http://${opts.host}:${port}`;
  const token = `pera-srv-${randomBytes(8).toString("hex")}`;
  const logFile = logFilePath(opts.stateDir, key);
  mkdirSync(opts.stateDir, { recursive: true });
  const logFd = openSync(logFile, "a");

  const childEnv = {
    ...process.env,
    HOST: opts.host,
    HOSTNAME: opts.host,
    PORT: String(port),
    PERA_SERVER_TOKEN: token,
  };

  let exitedEarly = null;
  const shellCmd = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "/bin/sh";
  const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", command] : ["-c", `${command} # ${token}`];

  const child = spawn(shellCmd, shellArgs, {
    cwd,
    env: childEnv,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });

  child.on("exit", (code, signal) => {
    exitedEarly = { code, signal };
  });

  const pid = child.pid;
  child.unref();

  const deadline = Date.now() + opts.timeoutSec * 1000;
  let ready = false;
  while (Date.now() < deadline) {
    if (exitedEarly !== null) {
      break;
    }
    const health = await checkHttpReady(`${url}${opts.healthPath || "/"}`, 1000);
    if (health.ok) {
      ready = true;
      break;
    }
    await sleep(200);
  }

  if (!ready) {
    if (pid && isPidAlive(pid)) {
      killProcessTree(pid);
    }
    removeState(file);
    const err = {
      error: exitedEarly
        ? `Servidor encerrou antes de ficar disponível (code=${exitedEarly.code}, signal=${exitedEarly.signal}).`
        : `Timeout de ${opts.timeoutSec}s aguardando ${url}.`,
      key,
      cwd,
      logFile,
    };
    printResult(err, opts.json, err.error);
    process.exit(1);
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + opts.idleMinutes * 60_000).toISOString();
  const winCreationDate = process.platform === "win32" ? getWindowsProcessInfo(pid)?.creationDate || null : null;
  const record = {
    version: 1,
    key,
    cwd,
    cmd: command,
    host: opts.host,
    port,
    url,
    healthPath: opts.healthPath || "/",
    pid,
    token,
    ...(winCreationDate ? { winCreationDate } : {}),
    startedAt: now.toISOString(),
    lastCheckedAt: now.toISOString(),
    expiresAt,
    idleMinutes: opts.idleMinutes,
  };
  writeJsonAtomic(file, record);
  spawnWatchdog(cwd, opts.stateDir);

  const res = {
    key,
    cwd,
    running: true,
    alreadyRunning: false,
    host: record.host,
    port: record.port,
    url: record.url,
    pid: record.pid,
    startedAt: record.startedAt,
    expiresAt: record.expiresAt,
  };
  printResult(res, opts.json, `Ativo (${key}): ${record.url} (PID ${record.pid})`);
}

async function handleRestart(opts) {
  const cwd = canonicalCwd(opts.cwd);
  const key = worktreeKey(cwd);
  const file = stateFilePath(opts.stateDir, key);
  const prev = readState(file);
  const mergedOpts = {
    ...opts,
    cmd: opts.explicitCmd ? opts.cmd : prev?.cmd || opts.cmd,
    host: opts.explicitHost ? opts.host : prev?.host || opts.host,
    healthPath: opts.explicitHealthPath ? opts.healthPath : prev?.healthPath || opts.healthPath,
    idleMinutes: opts.explicitIdleMinutes ? opts.idleMinutes : prev?.idleMinutes || opts.idleMinutes,
  };

  await handleStop(mergedOpts, { silent: true });
  await handleStart(mergedOpts, mergedOpts.cmd);
}

const parsed = parseArgs(process.argv.slice(2));
if (parsed.error) {
  console.error(parsed.error);
  usage();
}

const { opts } = parsed;
if (opts.action === "_watch") {
  await handleWatch(opts);
} else if (opts.action === "status") {
  await handleStatus(opts);
} else if (opts.action === "stop") {
  await handleStop(opts);
} else if (opts.action === "start") {
  await handleStart(opts);
} else if (opts.action === "restart") {
  await handleRestart(opts);
}
