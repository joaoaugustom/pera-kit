#!/usr/bin/env node
// Utilitário descartável de acesso HTTPS com HTTP Basic Auth exclusivo para readonlyComputerUse.
// Lê apenas TEST_SITE_URL, TEST_SITE_USERNAME e TEST_SITE_PASSWORD do .env do repositório principal.
// Nunca imprime credenciais, nunca executa .env como shell e nunca repassa Authorization em redirects cross-origin.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import { dirname, join, resolve } from "node:path";

const ALLOWED_KEYS = new Set(["TEST_SITE_URL", "TEST_SITE_USERNAME", "TEST_SITE_PASSWORD"]);
const MAX_REDIRECTS = 5;

function parseArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    url: null,
    method: "GET",
    timeoutMs: 15000,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--cwd" && argv[i + 1]) {
      opts.cwd = resolve(argv[++i]);
    } else if (arg === "--url" && argv[i + 1]) {
      opts.url = argv[++i];
    } else if (arg === "--method" && argv[i + 1]) {
      opts.method = argv[++i].toUpperCase();
    } else if (arg === "--timeout" && argv[i + 1]) {
      opts.timeoutMs = Number(argv[++i]);
    } else {
      return { error: `Opção desconhecida ou sem valor: ${arg}` };
    }
  }
  return { opts };
}

function discoverMainRepoRoot(cwd) {
  try {
    const commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const resolvedCommon = resolve(cwd, commonDir);
    if (resolvedCommon.endsWith(".git")) {
      return dirname(resolvedCommon);
    }
    return resolvedCommon;
  } catch {
    return resolve(cwd);
  }
}

function parseEnvSelective(envPath) {
  const values = {};
  if (!existsSync(envPath)) return values;
  const content = readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!ALLOWED_KEYS.has(key)) continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    values[key] = val;
  }
  return values;
}

function sanitizeMessage(msg, secrets) {
  let out = String(msg || "");
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

function requestOnce(targetUrl, { method, headers, timeoutMs }) {
  return new Promise((resolvePromise, reject) => {
    const req = https.request(
      targetUrl,
      {
        method,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          resolvePromise({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
    });
    req.on("error", reject);
    req.end();
  });
}

function outputAndExit(payload, asJson, exitCode = 0) {
  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else if (payload.error) {
    console.error(payload.error);
  } else {
    console.log(`HTTP ${payload.status} (${payload.finalOrigin})`);
  }
  process.exit(exitCode);
}

async function main() {
  const { opts, error } = parseArgs(process.argv.slice(2));
  if (error) {
    outputAndExit({ ok: false, error }, opts?.json ?? false, 1);
  }

  const mainRoot = discoverMainRepoRoot(opts.cwd);
  const envPath = join(mainRoot, ".env");
  const envVars = parseEnvSelective(envPath);
  const secrets = [envVars.TEST_SITE_USERNAME, envVars.TEST_SITE_PASSWORD];

  const baseUrlStr = envVars.TEST_SITE_URL || "";
  if (!baseUrlStr) {
    outputAndExit(
      { ok: false, error: "TEST_SITE_URL ausente no .env do repositório principal.", mainRepoRoot: mainRoot },
      opts.json,
      2,
    );
  }

  let authorizedUrl;
  try {
    authorizedUrl = new URL(baseUrlStr);
  } catch {
    outputAndExit({ ok: false, error: "TEST_SITE_URL inválida." }, opts.json, 2);
  }

  if (authorizedUrl.protocol !== "https:") {
    outputAndExit(
      { ok: false, error: "Acesso autenticado exige origem HTTPS autorizada." },
      opts.json,
      2,
    );
  }

  const targetStr = opts.url || authorizedUrl.toString();
  let currentUrl;
  try {
    currentUrl = new URL(targetStr);
  } catch {
    outputAndExit({ ok: false, error: "URL alvo inválida." }, opts.json, 2);
  }

  if (currentUrl.protocol !== "https:" || currentUrl.origin !== authorizedUrl.origin) {
    outputAndExit(
      { ok: false, error: "URL alvo fora da origem HTTPS autorizada." },
      opts.json,
      2,
    );
  }

  const hasUser = Boolean(envVars.TEST_SITE_USERNAME);
  const hasPass = Boolean(envVars.TEST_SITE_PASSWORD);
  if (!hasUser || !hasPass) {
    outputAndExit(
      { ok: false, error: "Credenciais TEST_SITE_USERNAME/TEST_SITE_PASSWORD ausentes no .env principal." },
      opts.json,
      2,
    );
  }

  const authHeader = `Basic ${Buffer.from(`${envVars.TEST_SITE_USERNAME}:${envVars.TEST_SITE_PASSWORD}`, "utf8").toString("base64")}`;
  const authorizedOrigin = authorizedUrl.origin;

  let redirects = 0;
  try {
    while (redirects <= MAX_REDIRECTS) {
      const sameOrigin = currentUrl.protocol === "https:" && currentUrl.origin === authorizedOrigin;
      const headers = sameOrigin ? { Authorization: authHeader } : {};

      const resp = await requestOnce(currentUrl, {
        method: opts.method,
        headers,
        timeoutMs: opts.timeoutMs,
      });

      const location = resp.headers.location;
      if (resp.status >= 300 && resp.status < 400 && location) {
        redirects += 1;
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      if (resp.status === 401) {
        outputAndExit(
          {
            ok: false,
            status: 401,
            authFailed: true,
            finalOrigin: currentUrl.origin,
            forwardedAuthToExternal: false,
            error: "Falha de autenticação HTTP Basic Auth (401). Credenciais omitidas.",
          },
          opts.json,
          3,
        );
      }

      outputAndExit(
        {
          ok: resp.status >= 200 && resp.status < 400,
          status: resp.status,
          finalOrigin: currentUrl.origin,
          finalPath: currentUrl.pathname,
          redirects,
          forwardedAuthToExternal: false,
          bodyPreview: sanitizeMessage(resp.body.slice(0, 500), secrets),
        },
        opts.json,
        resp.status >= 200 && resp.status < 400 ? 0 : 1,
      );
    }

    outputAndExit({ ok: false, error: "Limite de redirecionamentos excedido." }, opts.json, 1);
  } catch (err) {
    outputAndExit(
      { ok: false, error: sanitizeMessage(err?.message || "Erro na requisição HTTPS.", secrets) },
      opts.json,
      1,
    );
  }
}

main();
