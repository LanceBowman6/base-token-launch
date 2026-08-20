import { execFileSync } from "child_process";

const WINDOWS_PROXY_CACHE_TTL_MS = 60_000;

let windowsProxyCache: { checkedAt: number; proxyUrl: string | null } | null = null;

export async function geckoTerminalFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));

  if (process.platform === "win32") {
    return requestThroughPowerShell(url, init);
  }

  const proxyUrl = getProxyUrl(url);

  if (!proxyUrl) {
    return fetch(input, init);
  }

  return fetch(input, init);
}

function requestThroughPowerShell(url: URL, init?: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (init?.signal?.aborted) {
      reject(abortError());
      return;
    }

    const headers = new Headers(init?.headers);
    const timeoutSeconds = "20";
    const script = [
      "$ErrorActionPreference = 'Stop'",
      "$ProgressPreference = 'SilentlyContinue'",
      "$headers = @{}",
      ...Array.from(headers.entries()).map(([key, value]) => `$headers[${toPowerShellString(key)}] = ${toPowerShellString(value)}`),
      `$response = Invoke-WebRequest -Uri ${toPowerShellString(url.toString())} -Method GET -Headers $headers -TimeoutSec ${timeoutSeconds} -UseBasicParsing`,
      "$payload = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($response.Content))",
      "$json = [pscustomobject]@{ status = [int]$response.StatusCode; body = $payload } | ConvertTo-Json -Compress",
      "[Console]::Out.WriteLine($json)"
    ].join("; ");
    const encodedScript = Buffer.from(script, "utf16le").toString("base64");
    const child = execFileSyncAsync("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodedScript]);
    const cleanupAbort = bindAbort(init?.signal, () => {
      child.kill();
      reject(abortError());
    });

    child.done.then(
      (output) => {
        cleanupAbort();
        try {
          const parsed = JSON.parse(output) as { status?: number; body?: string };
          const body = parsed.body ? Buffer.from(parsed.body, "base64") : Buffer.alloc(0);
          resolve(new Response(body, { status: parsed.status || 502 }));
        } catch (error) {
          reject(error);
        }
      },
      (error) => {
        cleanupAbort();
        reject(error);
      }
    );
  });
}

function execFileSyncAsync(command: string, args: string[]) {
  const { spawn } = require("child_process") as typeof import("child_process");
  const child = spawn(command, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];

  child.stdout.on("data", (chunk: Buffer) => stdout.push(Buffer.from(chunk)));
  child.stderr.on("data", (chunk: Buffer) => stderr.push(Buffer.from(chunk)));

  return {
    kill: () => child.kill(),
    done: new Promise<string>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code) => {
        const output = Buffer.concat(stdout).toString("utf8");
        if (code === 0) {
          resolve(output.trim());
          return;
        }

        const message = Buffer.concat(stderr).toString("utf8").trim() || `PowerShell request failed with exit code ${code}`;
        reject(new Error(message));
      });
    })
  };
}

function toPowerShellString(value: string) {
  return `'${value.replace(/'/g, "''")}'`;
}

function getProxyUrl(url: URL) {
  const envProxy = proxyFromEnv(url);
  if (envProxy) {
    return envProxy;
  }

  if (process.platform === "win32") {
    return getWindowsProxyUrl(url.protocol);
  }

  return null;
}

function proxyFromEnv(url: URL) {
  if (isNoProxyMatch(url.hostname)) {
    return null;
  }

  const protocol = url.protocol.replace(":", "").toLowerCase();
  const raw =
    process.env[`${protocol}_proxy`] ||
    process.env[`${protocol.toUpperCase()}_PROXY`] ||
    process.env.ALL_PROXY ||
    process.env.all_proxy ||
    "";

  if (!raw.trim()) {
    return null;
  }

  return raw.includes("://") ? raw : `${protocol}://${raw}`;
}

function isNoProxyMatch(hostname: string) {
  const value = process.env.NO_PROXY || process.env.no_proxy || "";
  if (!value.trim()) {
    return false;
  }

  return value
    .split(/[,\s]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => entry === "*" || hostname.toLowerCase() === entry || hostname.toLowerCase().endsWith(entry.replace(/^\*/, "")));
}

function getWindowsProxyUrl(targetProtocol: string) {
  const now = Date.now();
  if (windowsProxyCache && now - windowsProxyCache.checkedAt <= WINDOWS_PROXY_CACHE_TTL_MS) {
    return windowsProxyCache.proxyUrl;
  }

  const proxyUrl = readWindowsProxyUrl(targetProtocol);
  windowsProxyCache = {
    checkedAt: now,
    proxyUrl
  };

  return proxyUrl;
}

function readWindowsProxyUrl(targetProtocol: string) {
  try {
    const output = execFileSync(
      "reg",
      ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"],
      { encoding: "utf8", windowsHide: true, timeout: 1000 }
    );
    const enabled = /\bProxyEnable\s+REG_DWORD\s+0x1\b/i.test(output);
    if (!enabled) {
      return null;
    }

    const serverMatch = output.match(/\bProxyServer\s+REG_SZ\s+(.+)/i);
    const server = serverMatch?.[1]?.trim();
    if (!server) {
      return null;
    }

    return normalizeWindowsProxyServer(server, targetProtocol);
  } catch {
    return null;
  }
}

function normalizeWindowsProxyServer(server: string, targetProtocol: string) {
  const protocol = targetProtocol.replace(":", "").toLowerCase();
  const entries = server.includes(";") ? server.split(";") : [server];
  const explicit = entries
    .map((entry) => entry.trim())
    .find((entry) => entry.toLowerCase().startsWith(`${protocol}=`) || (protocol === "https" && entry.toLowerCase().startsWith("http=")));
  const raw = explicit ? explicit.split("=").slice(1).join("=") : entries[0]?.trim();

  if (!raw || raw.toLowerCase().startsWith("socks")) {
    return null;
  }

  return raw.includes("://") ? raw : `http://${raw}`;
}

function bindAbort(signal: AbortSignal | null | undefined, abort: () => void) {
  if (!signal) {
    return () => undefined;
  }

  signal.addEventListener("abort", abort, { once: true });
  return () => signal.removeEventListener("abort", abort);
}

function abortError() {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}
