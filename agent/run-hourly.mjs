import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { loadEnvFile } from "node:process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AGENT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(AGENT_DIRECTORY, "..");
const CONTRACTS_DIRECTORY = resolve(REPOSITORY_ROOT, "contracts");
const RUN_WINDOW_PATH = resolve(AGENT_DIRECTORY, "run-window.mjs");
const DEFAULT_RAW_WAIT_MS = 20_000;
const DEFAULT_RAW_RETRIES = 12;
const DEFAULT_RAW_RETRY_MS = 5_000;

if (isDirectRun(import.meta.url)) {
  await main().catch((error) => {
    console.error(`Hourly window failed: ${error.message}`);
    process.exitCode = 1;
  });
}

export function isDirectRun(moduleUrl) {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return resolve(entry) === fileURLToPath(moduleUrl);
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const envPath = resolve(REPOSITORY_ROOT, ".env");
  if (existsSync(envPath)) {
    loadEnvFile(envPath);
  }

  const publicationBaseUrl = requiredEnv(
    "PUBLICATION_BASE_URL",
    process.env.PUBLICATION_BASE_URL || options.publicBaseUrl,
  );
  const policy = options.policy || process.env.LAUNCH_POLICY || "testnet";

  const windowArgs = [
    options.dryRun ? "--dry-run" : "--live",
    "--policy",
    policy,
    "--public-base-url",
    publicationBaseUrl,
  ];
  if (options.dryRun) {
    windowArgs.push("--fresh-clock");
  }

  console.error("Producing window…");
  await runCommand(process.execPath, [RUN_WINDOW_PATH, ...windowArgs], {
    cwd: REPOSITORY_ROOT,
  });

  const summary = JSON.parse(
    await readFile(resolve(REPOSITORY_ROOT, "published/latest.json"), "utf8"),
  );
  if (!summary?.documentPath || !summary?.publicUri) {
    throw new Error("published/latest.json is missing documentPath or publicUri");
  }

  console.error(JSON.stringify(summary, null, 2));

  if (!options.skipHost) {
    console.error("Publishing files to GitHub…");
    await publishToGitHub(summary);
    console.error(`Waiting for ${summary.publicUri}`);
    await waitForPublicUri(summary.publicUri, {
      initialWaitMs: options.waitMs,
      retries: options.retries,
      retryMs: options.retryMs,
    });
  }

  if (!options.skipChain) {
    console.error("Broadcasting PublishWindow…");
    await broadcastPublishWindow(summary);
  }

  console.log(
    JSON.stringify(
      {
        ...summary,
        hosted: !options.skipHost,
        onChain: !options.skipChain,
      },
      null,
      2,
    ),
  );
}

export function parseArguments(argumentsList) {
  const options = {
    help: false,
    dryRun: false,
    skipHost: false,
    skipChain: false,
    policy: "",
    publicBaseUrl: "",
    waitMs: DEFAULT_RAW_WAIT_MS,
    retries: DEFAULT_RAW_RETRIES,
    retryMs: DEFAULT_RAW_RETRY_MS,
  };

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--dry-run") {
      options.dryRun = true;
    } else if (argument === "--skip-host") {
      options.skipHost = true;
    } else if (argument === "--skip-chain") {
      options.skipChain = true;
    } else if (argument === "--policy") {
      options.policy = argumentsList[index + 1] ?? "";
      index += 1;
    } else if (argument === "--public-base-url") {
      options.publicBaseUrl = argumentsList[index + 1] ?? "";
      index += 1;
    } else if (argument === "--wait-ms") {
      options.waitMs = parsePositiveInteger(argumentsList[index + 1], "--wait-ms");
      index += 1;
    } else if (argument === "--retries") {
      options.retries = parsePositiveInteger(argumentsList[index + 1], "--retries");
      index += 1;
    } else if (argument === "--retry-ms") {
      options.retryMs = parsePositiveInteger(argumentsList[index + 1], "--retry-ms");
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  return options;
}

function printHelp() {
  console.log(`Usage:
  node agent/run-hourly.mjs
  node agent/run-hourly.mjs --dry-run --skip-chain
  node agent/run-hourly.mjs --skip-host --skip-chain

Produces one window, commits published/ files to GitHub via the API so the
raw URL works, waits until that URL returns 200, then broadcasts PublishWindow.

Required env (root .env or process):
  PUBLICATION_BASE_URL, FACTORY, AGENT_ID, RPC_TESTNET, DEMO_DEPLOYER_PRIVATE_KEY
  GITHUB_TOKEN (contents:write) when hosting is enabled
  GITHUB_REPOSITORY (default MemeToro/memetoro), GITHUB_BRANCH (default main)`);
}

async function publishToGitHub(summary) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    throw new Error("GITHUB_TOKEN is required to publish files");
  }

  const repository = process.env.GITHUB_REPOSITORY || "MemeToro/memetoro";
  const branch = process.env.GITHUB_BRANCH || "main";
  const publishDir = resolve(REPOSITORY_ROOT, "published");
  const paths = [summary.documentPath, summary.imagePath].filter(Boolean);

  const treeItems = [];
  for (const relativePath of paths) {
    const absolutePath = resolve(publishDir, relativePath);
    const bytes = await readFile(absolutePath);
    const blob = await githubRequest(token, repository, "/git/blobs", {
      method: "POST",
      body: {
        content: Buffer.from(bytes).toString("base64"),
        encoding: "base64",
      },
    });
    treeItems.push({
      path: `published/${relativePath.replace(/\\/g, "/")}`,
      mode: "100644",
      type: "blob",
      sha: blob.sha,
    });
  }

  if (treeItems.length === 0) {
    throw new Error("No published files to upload");
  }

  const ref = await githubRequest(token, repository, `/git/ref/heads/${branch}`);
  const baseCommitSha = ref.object.sha;
  const baseCommit = await githubRequest(token, repository, `/git/commits/${baseCommitSha}`);
  const tree = await githubRequest(token, repository, "/git/trees", {
    method: "POST",
    body: {
      base_tree: baseCommit.tree.sha,
      tree: treeItems,
    },
  });
  const commit = await githubRequest(token, repository, "/git/commits", {
    method: "POST",
    body: {
      message: `Publish window ${summary.hash}`,
      tree: tree.sha,
      parents: [baseCommitSha],
      author: {
        name: process.env.GIT_AUTHOR_NAME || "MemeToro Agent",
        email: process.env.GIT_AUTHOR_EMAIL || "agent@memetoro.local",
      },
    },
  });
  await githubRequest(token, repository, `/git/refs/heads/${branch}`, {
    method: "PATCH",
    body: { sha: commit.sha },
  });
  console.error(`Committed ${treeItems.length} file(s) to ${repository}@${branch} (${commit.sha})`);
}

async function githubRequest(token, repository, path, { method = "GET", body } = {}) {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "memetoro-hourly",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }
  if (!response.ok) {
    throw new Error(
      `GitHub ${method} ${path} failed (${response.status}): ${payload?.message || text}`,
    );
  }
  return payload;
}

async function waitForPublicUri(uri, { initialWaitMs, retries, retryMs }) {
  await sleep(initialWaitMs);
  let lastError = "";
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(uri, { method: "GET", redirect: "follow" });
      if (response.ok) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    if (attempt < retries) {
      await sleep(retryMs);
    }
  }
  throw new Error(`Public URI never became reachable (${lastError}): ${uri}`);
}

async function broadcastPublishWindow(summary) {
  const rpcUrl = requiredEnv("RPC_TESTNET", process.env.RPC_TESTNET);
  const privateKey = requiredEnv(
    "DEMO_DEPLOYER_PRIVATE_KEY",
    process.env.DEMO_DEPLOYER_PRIVATE_KEY,
  );
  requiredEnv("FACTORY", process.env.FACTORY);
  requiredEnv("AGENT_ID", process.env.AGENT_ID);

  const documentPath = `../published/${summary.documentPath}`;
  const env = {
    ...process.env,
    DOCUMENT_PATH: documentPath,
    PUBLIC_URI: summary.publicUri,
  };

  await runCommand(
    "forge",
    [
      "script",
      "script/PublishWindow.s.sol",
      "--rpc-url",
      rpcUrl,
      "--broadcast",
      "--slow",
      "--legacy",
      "--with-gas-price",
      "100000000",
      "--private-key",
      privateKey,
    ],
    { cwd: CONTRACTS_DIRECTORY, env },
  );
}

function requiredEnv(name, value) {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function parsePositiveInteger(value, flag) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${flag} needs a non-negative integer`);
  }
  return parsed;
}

function sleep(ms) {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

function runCommand(command, args, { cwd, env = process.env, capture = false } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    if (capture) {
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
    }
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `${command} exited with status ${code}`));
        return;
      }
      resolvePromise({ stdout, stderr });
    });
  });
}
