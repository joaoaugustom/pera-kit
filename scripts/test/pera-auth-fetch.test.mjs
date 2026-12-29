import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const AUTH_FETCH_SCRIPT = join(REPO_ROOT, "orca", "bin", "pera-auth-fetch.mjs");

const tmpDirs = [];
function makeTmp(prefix = "pera-auth-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function generateSelfSignedCert(dir) {
  const keyPath = join(dir, "key.pem");
  const certPath = join(dir, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  return { keyPath, certPath };
}

function runAuthFetch(args, extraEnv = {}) {
  return new Promise((resolvePromise) => {
    execFile(
      process.execPath,
      [AUTH_FETCH_SCRIPT, ...args],
      { encoding: "utf8", timeout: 10000, env: { ...process.env, ...extraEnv } },
      (err, stdout, stderr) => {
        resolvePromise({
          status: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          stdout: stdout ?? "",
          stderr: stderr ?? "",
        });
      },
    );
  });
}

after(() => {
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pera-auth-fetch validates TLS with NODE_EXTRA_CA_CERTS, discovers linked git worktree .env, handles 401 without leaking secrets, and never forwards auth cross-origin", async () => {
  const certDir = makeTmp("pera-auth-cert-");
  const repoDir = makeTmp("pera-auth-repo-");
  const worktreeDir = join(makeTmp("pera-auth-wt-parent-"), "linked-wt");
  const { keyPath, certPath } = generateSelfSignedCert(certDir);
  const keyPem = readFileSync(keyPath);
  const certPem = readFileSync(certPath);

  // Initialize git repo and linked worktree (.env ONLY in repoDir, never copied to worktreeDir)
  execFileSync("git", ["init"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd: repoDir, stdio: "ignore" });
  writeFileSync(join(repoDir, "README.md"), "# test\n", "utf8");
  execFileSync("git", ["add", "README.md"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["worktree", "add", "-b", "wt-branch", worktreeDir], { cwd: repoDir, stdio: "ignore" });
  assert.equal(existsSync(join(worktreeDir, ".env")), false);

  const syntheticUser = "synthetic-user-xyz";
  const syntheticPass = "synthetic-secret-987";
  const expectedAuth = `Basic ${Buffer.from(`${syntheticUser}:${syntheticPass}`).toString("base64")}`;

  let externalReceivedAuth = null;

  const externalServer = https.createServer({ key: keyPem, cert: certPem }, (req, res) => {
    externalReceivedAuth = req.headers.authorization || null;
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("EXTERNAL_OK");
  });
  await new Promise((r) => externalServer.listen(0, "127.0.0.1", r));
  const extPort = externalServer.address().port;

  const primaryServer = https.createServer({ key: keyPem, cert: certPem }, (req, res) => {
    if (req.url === "/redirect-ext") {
      res.writeHead(302, { location: `https://127.0.0.1:${extPort}/landing` });
      res.end();
      return;
    }
    if (req.headers.authorization === expectedAuth) {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("PROTECTED_OK");
      return;
    }
    res.writeHead(401, { "www-authenticate": 'Basic realm="test"' });
    res.end("UNAUTHORIZED");
  });
  await new Promise((r) => primaryServer.listen(0, "127.0.0.1", r));
  const primaryPort = primaryServer.address().port;
  const primaryUrl = `https://127.0.0.1:${primaryPort}`;

  const caEnv = { NODE_EXTRA_CA_CERTS: certPath };

  try {
    // 1. Missing credentials in main repo .env (invoked from linked worktree)
    writeFileSync(join(repoDir, ".env"), `TEST_SITE_URL=${primaryUrl}\n`, "utf8");
    const missingRes = await runAuthFetch(["--cwd", worktreeDir, "--json"], caEnv);
    assert.equal(missingRes.status, 2);
    assert.ok(!missingRes.stdout.includes(syntheticPass));

    // 2. Valid credentials discovered from main repo .env while cwd is linked worktree -> 200 OK
    writeFileSync(
      join(repoDir, ".env"),
      `TEST_SITE_URL=${primaryUrl}\nTEST_SITE_USERNAME=${syntheticUser}\nTEST_SITE_PASSWORD=${syntheticPass}\n`,
      "utf8",
    );
    const okRes = await runAuthFetch(["--cwd", worktreeDir, "--json"], caEnv);
    assert.equal(okRes.status, 0, okRes.stderr || okRes.stdout);
    const okJson = JSON.parse(okRes.stdout);
    assert.equal(okJson.status, 200);
    assert.match(okJson.bodyPreview, /PROTECTED_OK/);
    assert.ok(!okRes.stdout.includes(syntheticPass));

    // 3. Cross-origin redirect never forwards Authorization header
    const redirRes = await runAuthFetch(
      ["--cwd", worktreeDir, "--url", `${primaryUrl}/redirect-ext`, "--json"],
      caEnv,
    );
    assert.equal(redirRes.status, 0, redirRes.stderr || redirRes.stdout);
    assert.equal(externalReceivedAuth, null, "Authorization header must never be forwarded cross-origin");

    // 4. Invalid credentials -> 401 without revealing secret
    const badPass = "wrong-secret-456";
    writeFileSync(
      join(repoDir, ".env"),
      `TEST_SITE_URL=${primaryUrl}\nTEST_SITE_USERNAME=${syntheticUser}\nTEST_SITE_PASSWORD=${badPass}\n`,
      "utf8",
    );
    const badRes = await runAuthFetch(["--cwd", worktreeDir, "--json"], caEnv);
    assert.equal(badRes.status, 3);
    assert.ok(!badRes.stdout.includes(badPass));
    assert.ok(!badRes.stderr.includes(badPass));
    const badJson = JSON.parse(badRes.stdout);
    assert.equal(badJson.authFailed, true);
  } finally {
    await new Promise((r) => primaryServer.close(r));
    await new Promise((r) => externalServer.close(r));
    try {
      execFileSync("git", ["worktree", "remove", "--force", worktreeDir], { cwd: repoDir, stdio: "ignore" });
    } catch {
      // ignore cleanup error
    }
  }
});
