import { basename, dirname, join, resolve } from "node:path";
import { stringify as toYaml } from "@std/yaml";

type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

type Args = {
  uuid: string;
  presage: string;
  pollMs: number;
  cwd: string;
  logLevel: LogLevel;
  skillPaths: string[];
  attachmentDir: string;
};

type InteractiveIncomingKind =
  | "text"
  | "attachment_only"
  | "edit"
  | "typing"
  | "receipt"
  | "other";

type InteractiveIncomingAttachment = {
  content_type?: string | null;
  file_name?: string | null;
  file_path?: string | null;
  is_audio?: boolean;
};

type InteractiveIncomingMessage = {
  from: string;
  kind: InteractiveIncomingKind;
  text?: string | null;
  attachment_count?: number;
  has_audio_attachment?: boolean;
  attachments?: InteractiveIncomingAttachment[];
  sent_timestamp?: number;
  receipt_type?: string | null;
  receipt_timestamps?: number[];
};

type InteractiveResponse = {
  ok?: boolean;
  command?: string;
  outbound_valid?: boolean;
  inbound_valid?: boolean;
  send_paused?: boolean;
  details?: string | null;
  message?: InteractiveIncomingMessage | null;
  sent_timestamp?: number;
};

type RpcCommand =
  | { id?: string; type: "prompt"; message: string }
  | { id?: string; type: "steer"; message: string }
  | { id?: string; type: "abort" }
  | { id?: string; type: "new_session" }
  | { id?: string; type: "compact"; customInstructions?: string }
  | { id?: string; type: "get_last_assistant_text" };

type RpcResponse = {
  id?: string;
  type: "response";
  command: string;
  success: boolean;
  error?: string;
  data?: Record<string, unknown>;
};

type RpcEventMessage = {
  content?: Array<{ type?: string; text?: string }>;
  stopReason?: string;
  errorMessage?: string;
  provider?: string;
  model?: string;
  [key: string]: unknown;
};

type RpcEvent = {
  type: string;
  toolCallId?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  partialResult?: {
    content?: Array<{ type?: string; text?: string }>;
    [key: string]: unknown;
  };
  result?: {
    content?: Array<{ type?: string; text?: string }>;
    [key: string]: unknown;
  };
  message?: RpcEventMessage;
  isError?: boolean;
  assistantMessageEvent?: {
    type?: string;
    toolCall?: { name?: string };
  };
};

function log(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  meta?: Record<string, unknown>,
) {
  const prefix = `[${new Date().toISOString()}] ${level.toUpperCase()}`;
  if (meta) console.log(prefix, message, JSON.stringify(meta));
  else console.log(prefix, message);
}

const logger = {
  debug: (m: string, meta?: Record<string, unknown>) => log("debug", m, meta),
  info: (m: string, meta?: Record<string, unknown>) => log("info", m, meta),
  warn: (m: string, meta?: Record<string, unknown>) => log("warn", m, meta),
  error: (m: string, meta?: Record<string, unknown>) => log("error", m, meta),
};

function logOperatorEvent(
  level: LogLevel,
  event: string,
  meta?: Record<string, unknown>,
): void {
  logger[level](event, meta);
}

type RuntimeVersionsDeps = {
  cwd: string;
  presagePath: string;
  runGit?: (args: string[]) => Promise<string>;
  readTextFile?: (path: string) => Promise<string>;
};

async function runGitCommand(cwd: string, args: string[]): Promise<string> {
  const output = await new Deno.Command("git", {
    args,
    cwd,
    stdout: "piped",
    stderr: "null",
  }).output();
  if (!output.success) throw new Error(`git ${args.join(" ")} failed`);
  return new TextDecoder().decode(output.stdout);
}

async function optionalString(
  fn: () => Promise<string>,
): Promise<string | null> {
  try {
    const value = (await fn()).trim();
    return value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function parseNpmVersion(spec: string | null): string | null {
  if (!spec) return null;
  const match = spec.match(/@(\d+\.\d+\.\d+(?:[-+][^@]+)?)$/);
  return match?.[1] ?? null;
}

function parseCargoPackageVersion(cargoToml: string | null): string | null {
  if (!cargoToml) return null;
  const match = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);
  return match?.[1] ?? null;
}

function versionOrUnknown(value: string | null, date?: string | null): string {
  if (!value) return "unknown";
  return date ? `${value} (${date})` : value;
}

export async function buildRuntimeVersionsEvent(
  deps: RuntimeVersionsDeps,
): Promise<Record<string, unknown>> {
  const runGit = deps.runGit ??
    ((args: string[]) => runGitCommand(deps.cwd, args));
  const readTextFile = deps.readTextFile ?? Deno.readTextFile;
  const denoConfig = await optionalString(async () =>
    readTextFile(join(deps.cwd, "deno.json"))
  );
  const cargoToml = await optionalString(async () =>
    readTextFile(join(dirname(deps.cwd), "presage-cli", "Cargo.toml"))
  );
  let piPackage: string | null = null;
  if (denoConfig) {
    try {
      const parsed = JSON.parse(denoConfig);
      piPackage = parsed?.imports?.["@mariozechner/pi-coding-agent"] ?? null;
    } catch {
      piPackage = null;
    }
  }

  const bridgeGitHead = await optionalString(() =>
    runGit(["rev-parse", "--short", "HEAD"])
  );
  const bridgeGitDate = await optionalString(() =>
    runGit(["show", "-s", "--format=%cs", "HEAD"])
  );
  const presageUpstream = await optionalString(() =>
    runGit(["rev-parse", "--short", "origin/main"])
  );
  const presageUpstreamDate = await optionalString(() =>
    runGit(["show", "-s", "--format=%cs", "origin/main"])
  );
  const presageCliVersion = parseCargoPackageVersion(cargoToml);
  const piVersion = parseNpmVersion(piPackage);

  return {
    event: "runtime_versions",
    summary: `bridge ${
      versionOrUnknown(bridgeGitHead, bridgeGitDate)
    }, presage upstream ${
      versionOrUnknown(presageUpstream, presageUpstreamDate)
    }, presage-cli ${versionOrUnknown(presageCliVersion)}, pi ${
      versionOrUnknown(piVersion)
    }`,
    bridgeGitHead,
    bridgeGitDate,
    presageUpstream,
    presageUpstreamDate,
    presageCliVersion,
    piVersion,
    piPackage,
    presagePath: deps.presagePath,
  };
}

export function traceLoggingEnabled(
  env: Record<string, string | undefined>,
): boolean {
  return env.SIGNAL_AGENT_TRACE_LOG === "1";
}

export function traceLogPath(
  attachmentDir: string,
  enabled: boolean,
): string | null {
  if (!enabled) return null;
  return resolve(dirname(resolve(attachmentDir)), "logs", "trace.log");
}

let activeTraceLogPath: string | null = null;
let traceWriteQueue = Promise.resolve();

async function configureTraceLogging(path: string | null): Promise<void> {
  activeTraceLogPath = path;
  if (!path) return;
  await Deno.mkdir(dirname(path), { recursive: true });
}

function writeTraceRecord(source: string, line: string): void {
  if (!activeTraceLogPath) return;
  const record = JSON.stringify({
    ts: new Date().toISOString(),
    source,
    line,
  }) + "\n";
  traceWriteQueue = traceWriteQueue
    .then(() =>
      Deno.writeTextFile(activeTraceLogPath!, record, {
        append: true,
        create: true,
      })
    )
    .catch((error) => {
      logger.warn("trace_write_error", { error: summarizeErrorForLog(error) });
    });
}

function parseLogLevel(value: string | undefined): LogLevel {
  if (!value) return "info";
  if (
    value === "debug" || value === "info" || value === "warn" ||
    value === "error"
  ) return value;
  return "info";
}

interface SettingsJson {
  defaultProvider?: string;
  defaultModel?: string;
  [key: string]: unknown;
}

async function loadSettings(cwd = Deno.cwd()): Promise<SettingsJson> {
  const settingsPath = resolve(getBridgePiAgentDir(cwd), "settings.json");
  const content = await Deno.readTextFile(settingsPath);
  return JSON.parse(content) as SettingsJson;
}

function parsePiErrorMessageDetail(errorMessage: string): string {
  try {
    const parsed = JSON.parse(errorMessage) as { detail?: unknown };
    if (typeof parsed.detail === "string" && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
  } catch {
    // fall through to raw error message
  }
  return errorMessage.trim();
}

export async function fallbackModelForPiError(
  errorMessage: string,
  cwd = Deno.cwd(),
): Promise<
  {
    provider: string;
    modelId: string;
  } | null
> {
  const normalized = errorMessage.toLowerCase();
  if (!normalized.includes("model is not supported")) return null;

  const settings = await loadSettings(cwd);
  const provider = settings.defaultProvider;
  const model = settings.defaultModel;

  if (!provider || !model) return null;

  return { provider, modelId: model };
}

export function rewriteSessionModelFallback(
  sessionText: string,
  fromProvider: string,
  fromModelId: string,
  fallbackModel: { provider: string; modelId: string },
): string {
  return sessionText
    .replaceAll(
      `"provider":"${fromProvider}"`,
      `"provider":"${fallbackModel.provider}"`,
    )
    .replaceAll(
      `"modelId":"${fromModelId}"`,
      `"modelId":"${fallbackModel.modelId}"`,
    )
    .replaceAll(
      `"model":"${fromModelId}"`,
      `"model":"${fallbackModel.modelId}"`,
    );
}

export function piEventErrorSignalMessage(event: RpcEvent): string | null {
  const stopReason = event.message?.stopReason;
  const rawError = event.message?.errorMessage;
  if (stopReason !== "error" && (!rawError || !rawError.trim())) {
    return null;
  }
  if (!rawError || !rawError.trim()) {
    return "Pi request failed without an error message.";
  }
  return parsePiErrorMessageDetail(rawError);
}

export function filterPiAgentConfigFiles(paths: string[]): string[] {
  return paths.filter((path) => path.toLowerCase().endsWith(".json"));
}

export function planMissingPiAgentConfigCopies(
  sourceFileNames: string[],
  existingTargetFileNames: Set<string>,
): string[] {
  return sourceFileNames
    .filter((name) => name.toLowerCase().endsWith(".json"))
    .filter((name) => !existingTargetFileNames.has(name))
    .sort();
}

function getHomeDir(): string {
  return Deno.env.get("HOME") ?? "~";
}

function getGlobalPiAgentDir(): string {
  return resolve(getHomeDir(), ".pi/agent");
}

function getBridgePiAgentDir(cwd: string): string {
  return resolve(cwd, ".pi/agent");
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await Deno.lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

async function removePathIfExists(path: string): Promise<void> {
  try {
    const info = await Deno.lstat(path);
    if (info.isSymlink) {
      await Deno.remove(path);
      return;
    }
    if (info.isDirectory) {
      await Deno.remove(path, { recursive: true });
      return;
    }
    await Deno.remove(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return;
    throw error;
  }
}

async function isSymlinkTo(path: string, target: string): Promise<boolean> {
  try {
    const info = await Deno.lstat(path);
    if (!info.isSymlink) return false;
    const linkTarget = await Deno.readLink(path);
    const resolvedTarget = resolve(dirname(path), linkTarget);
    return resolve(target) === resolvedTarget;
  } catch {
    return false;
  }
}

async function getEntryIsDirectory(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isDirectory;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return false;
    }
    const info = await Deno.lstat(path);
    return info.isDirectory;
  }
}

async function createSymlink(
  target: string,
  path: string,
  isDir: boolean,
): Promise<void> {
  const type = Deno.build.os === "windows"
    ? isDir ? "junction" : "file"
    : isDir
    ? "dir"
    : "file";
  await Deno.symlink(target, path, { type });
}

async function ensureBridgeLocalSettingsJson(
  globalPath: string,
  bridgePath: string,
): Promise<void> {
  const globalExists = await pathExists(globalPath);
  const bridgeExists = await pathExists(bridgePath);

  if (!bridgeExists) {
    if (globalExists) {
      await Deno.copyFile(globalPath, bridgePath);
    }
    return;
  }

  const bridgeInfo = await Deno.lstat(bridgePath);
  if (bridgeInfo.isSymlink) {
    await removePathIfExists(bridgePath);
    if (globalExists) {
      await Deno.copyFile(globalPath, bridgePath);
    } else {
      await Deno.writeTextFile(bridgePath, "{}\n");
    }
    return;
  }

  if (!globalExists) return;
  const [globalContent, bridgeContent] = await Promise.all([
    Deno.readTextFile(globalPath),
    Deno.readTextFile(bridgePath),
  ]);
  if (globalContent !== bridgeContent) {
    await Deno.writeTextFile(bridgePath, globalContent);
  }
}

export async function syncBridgePiAgentConfig(
  globalAgentDir: string,
  bridgePiAgentDir: string,
): Promise<void> {
  const globalEntries: Array<{ name: string; isDirectory: boolean }> = [];
  for await (const entry of Deno.readDir(globalAgentDir)) {
    const globalPath = join(globalAgentDir, entry.name);
    const isDirectory = await getEntryIsDirectory(globalPath);
    globalEntries.push({ name: entry.name, isDirectory });
  }

  const globalNames = new Set(globalEntries.map((entry) => entry.name));
  const existingTargetNames = new Set<string>();

  for await (const entry of Deno.readDir(bridgePiAgentDir)) {
    existingTargetNames.add(entry.name);
  }

  for (const name of existingTargetNames) {
    if (globalNames.has(name)) continue;
    if (name === "settings.json") continue;
    const path = join(bridgePiAgentDir, name);
    await removePathIfExists(path);
    logger.info("Removed stale bridge-local Pi config entry", {
      name,
      path,
    });
  }

  for (const { name, isDirectory } of globalEntries) {
    const globalPath = join(globalAgentDir, name);
    const bridgePath = join(bridgePiAgentDir, name);

    if (name === "settings.json") {
      await ensureBridgeLocalSettingsJson(globalPath, bridgePath);
      continue;
    }

    const bridgeExists = await pathExists(bridgePath);
    if (bridgeExists && (await isSymlinkTo(bridgePath, globalPath))) {
      continue;
    }

    if (bridgeExists) {
      await removePathIfExists(bridgePath);
    }

    await createSymlink(globalPath, bridgePath, isDirectory);
    logger.info("Symlinked bridge-local Pi config entry", {
      from: globalPath,
      to: bridgePath,
    });
  }
}

async function ensureBridgePiAgentConfig(cwd: string): Promise<string> {
  const globalAgentDir = getGlobalPiAgentDir();
  const bridgePiAgentDir = getBridgePiAgentDir(cwd);
  await Deno.mkdir(bridgePiAgentDir, { recursive: true });

  logger.info("Prepared bridge-local Pi agent config dir", {
    bridgePiAgentDir,
    globalAgentDir,
  });

  try {
    await syncBridgePiAgentConfig(globalAgentDir, bridgePiAgentDir);
  } catch (error) {
    logger.warn(
      "Failed syncing global Pi agent config into bridge-local config dir",
      {
        globalAgentDir,
        bridgePiAgentDir,
        error: error instanceof Error ? error.message : String(error),
      },
    );
  }

  return bridgePiAgentDir;
}

function parseArgs(argv: string[]): Args {
  const bridgeDir = Deno.cwd();
  let uuid = "";
  let presage = "";
  let pollMs = 1200;
  let cwd = bridgeDir;
  let logLevel: LogLevel = "info";
  let attachmentDir = "./attachment-outbox";
  const skillPaths: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--uuid" && i + 1 < argv.length) uuid = argv[++i];
    else if (arg === "--presage" && i + 1 < argv.length) presage = argv[++i];
    else if (arg === "--poll-ms" && i + 1 < argv.length) {
      pollMs = Number(argv[++i]);
    } else if (arg === "--cwd" && i + 1 < argv.length) cwd = resolve(argv[++i]);
    else if (arg === "--log-level" && i + 1 < argv.length) {
      logLevel = parseLogLevel(argv[++i]);
    } else if (arg === "--skill" && i + 1 < argv.length) {
      skillPaths.push(argv[++i]);
    } else if (arg === "--attachment-dir" && i + 1 < argv.length) {
      attachmentDir = argv[++i];
    }
  }

  if (!uuid || !presage) {
    console.error(
      "Usage: deno run -A main.ts --uuid <uuid> --presage <path> [--poll-ms 1200] [--cwd <dir>] [--log-level info] [--skill <path>] [--attachment-dir <path>]",
    );
    Deno.exit(1);
  }

  if (skillPaths.length === 0) {
    skillPaths.push("./skills");
    skillPaths.push(join(getGlobalPiAgentDir(), "skills"));
  }

  return { uuid, presage, pollMs, cwd, logLevel, skillPaths, attachmentDir };
}

async function run(
  command: string,
  args: string[],
  cwd?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = new Deno.Command(command, {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const [status, stdout, stderr] = await Promise.all([
    child.status,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code: status.code, stdout, stderr };
}

class PresageInteractiveClient {
  private child?: Deno.ChildProcess;
  private stdinWriter?: WritableStreamDefaultWriter<Uint8Array>;
  private pending: Array<
    {
      resolve: (value: InteractiveResponse) => void;
      reject: (error: Error) => void;
    }
  > = [];

  constructor(private presagePath: string) {}

  async start(): Promise<void> {
    logOperatorEvent("info", "presage_client_start", {
      presagePath: this.presagePath,
    });
    const child = new Deno.Command(this.presagePath, {
      args: ["interactive"],
      stdin: "piped",
      stdout: "piped",
      stderr: "inherit",
    }).spawn();

    this.child = child;
    this.stdinWriter = child.stdin.getWriter();
    this.readLines(child.stdout, (line) => this.handleStdoutLine(line));

    (async () => {
      const status = await child.status;
      const err = new Error(
        `presage interactive exited with code ${status.code}`,
      );
      while (this.pending.length > 0) this.pending.shift()!.reject(err);
      this.child = undefined;
      this.stdinWriter = undefined;
    })();
  }

  async stop(): Promise<void> {
    logger.info("Stopping presage interactive client");
    try {
      this.child?.kill("SIGTERM");
    } catch {
      // ignore
    }
    if (this.stdinWriter) {
      try {
        await this.stdinWriter.close();
      } catch {
        // ignore
      }
    }
  }

  private async readLines(
    stream: ReadableStream<Uint8Array>,
    onLine: (line: string) => void,
  ): Promise<void> {
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) onLine(line);
        idx = buffer.indexOf("\n");
      }
    }
    const tail = buffer.trim();
    if (tail) onLine(tail);
  }

  private handleStdoutLine(line: string): void {
    writeTraceRecord("presage_interactive_raw", line);
    let parsed: InteractiveResponse;
    try {
      parsed = JSON.parse(line) as InteractiveResponse;
    } catch {
      logger.warn("presage_interactive_parse_error", {
        line: summarizeLoggedText(line),
      });
      return;
    }

    const next = this.pending.shift();
    if (!next) {
      logger.warn("presage_interactive_unexpected_output", {
        command: parsed.command ?? null,
        ok: parsed.ok ?? null,
        details: summarizeLoggedText(parsed.details),
        hasMessage: Boolean(parsed.message),
      });
      return;
    }
    next.resolve(parsed);
  }

  private async command(
    payload: Record<string, unknown>,
  ): Promise<InteractiveResponse> {
    if (!this.stdinWriter) throw new Error("interactive stdin not available");
    const line = `${JSON.stringify(payload)}\n`;
    const responsePromise = new Promise<InteractiveResponse>(
      (resolve, reject) => {
        this.pending.push({ resolve, reject });
      },
    );
    await this.stdinWriter.write(new TextEncoder().encode(line));
    return await responsePromise;
  }

  async send(
    recipientServiceId: string,
    message: string,
    attachmentFilepaths: string[] = [],
  ): Promise<InteractiveResponse> {
    return await this.command({
      command: "send",
      recipient_service_id: recipientServiceId,
      message,
      attachment_filepaths: attachmentFilepaths,
    });
  }

  async sendReadReceipt(
    recipientServiceId: string,
    targetSentTimestamp: number,
  ): Promise<InteractiveResponse> {
    return await this.command({
      command: "send_read_receipt",
      recipient_service_id: recipientServiceId,
      target_sent_timestamp: targetSentTimestamp,
    });
  }

  async waitForOneMessage(): Promise<InteractiveResponse> {
    return await this.command({ command: "wait_for_one_message" });
  }
}

function extractIncomingText(
  details: string | null | undefined,
): string | null {
  if (!details) return null;
  const marker = " text=";
  const idx = details.indexOf(marker);
  if (idx === -1) return null;
  return details.slice(idx + marker.length).trim() || null;
}

function detailsFromTarget(
  details: string | null | undefined,
  targetUuid: string,
): boolean {
  if (!details) return false;
  const fromMarker = "from=";
  const idx = details.indexOf(fromMarker);
  if (idx === -1) return false;
  const source = details.slice(idx + fromMarker.length).split(" ")[0];
  return source === targetUuid || source === `ACI:${targetUuid}`;
}

function interactiveFromTarget(
  message: InteractiveIncomingMessage | null | undefined,
  targetUuid: string,
): boolean {
  if (!message?.from) return false;
  return message.from === targetUuid || message.from === `ACI:${targetUuid}`;
}

export function shouldTranscribeSignalVoiceNote(
  message: InteractiveIncomingMessage,
): boolean {
  const text = message.text?.trim() ?? "";
  if (text.length > 0) return false;
  if ((message.attachments?.length ?? 0) !== 1) return false;
  const attachment = message.attachments?.[0];
  return Boolean(attachment?.is_audio && attachment.file_path);
}

export function formatTranscribedSignalVoiceNote(transcript: string): string {
  return `${transcript.trim()}\n\n[transcribed from signal voice note]`;
}

export function messageTextForAgent(
  message: InteractiveIncomingMessage,
): string | null {
  const attachmentPaths = (message.attachments ?? [])
    .map((a) => a.file_path)
    .filter((p): p is string => typeof p === "string" && p.length > 0);
  const attachmentRefs = attachmentPaths.map((p) => `@${p}`).join("\n");

  let header: string | null = null;
  if (message.kind === "text") {
    header = message.text?.trim() || null;
  } else if (message.kind === "attachment_only") {
    if (message.has_audio_attachment) {
      header = "[voice note received]";
    } else {
      const count = message.attachment_count ?? 0;
      header = `[attachment message received${
        count > 0 ? `: ${count} attachment(s)` : ""
      }]`;
    }
  }

  if (header && attachmentRefs) return `${header}\n${attachmentRefs}`;
  if (header) return header;
  if (attachmentRefs) return attachmentRefs;
  return null;
}

export function summarizeLoggedText(text: string | null | undefined): {
  present: boolean;
  chars: number;
  lines: number;
} {
  if (!text) return { present: false, chars: 0, lines: 0 };
  return {
    present: true,
    chars: text.length,
    lines: text.split("\n").length,
  };
}

export function summarizeIncomingForLog(message: InteractiveIncomingMessage): {
  from: string | null;
  kind: InteractiveIncomingKind | null;
  text: { present: boolean; chars: number; lines: number };
  attachmentCount: number;
  hasAudioAttachment: boolean;
  receiptType?: string | null;
  receiptTimestamps?: number[];
} {
  return {
    from: message.from ?? null,
    kind: message.kind ?? null,
    text: summarizeLoggedText(message.text ?? null),
    attachmentCount: message.attachment_count ?? message.attachments?.length ??
      0,
    hasAudioAttachment: Boolean(message.has_audio_attachment),
    ...(message.kind === "receipt"
      ? {
        receiptType: message.receipt_type ?? null,
        receiptTimestamps: message.receipt_timestamps ?? [],
      }
      : {}),
  };
}

export function summarizeErrorForLog(error: unknown): {
  name?: string;
  message: string;
} {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { message: String(error) };
}

function errorMessageForSignal(error: unknown): string {
  const summary = summarizeErrorForLog(error);
  return summary.name ? `${summary.name}: ${summary.message}` : summary.message;
}

export function summarizeSendResponse(response: InteractiveResponse): {
  ok: boolean;
  command?: string;
  details?: string | null;
  outboundValid?: boolean;
  inboundValid?: boolean;
  sendPaused?: boolean;
  sentTimestamp?: number;
} {
  return {
    ok: Boolean(response.ok),
    command: response.command,
    details: response.details ?? null,
    outboundValid: response.outbound_valid,
    inboundValid: response.inbound_valid,
    sendPaused: response.send_paused,
    sentTimestamp: response.sent_timestamp,
  };
}

export function buildPromptStartLogEvent(text: string): {
  event: "prompt_start";
  text: { present: boolean; chars: number; lines: number };
} {
  return {
    event: "prompt_start",
    text: summarizeLoggedText(text),
  };
}

export function buildSignalSendEndEvent(response: InteractiveResponse): {
  event: "signal_send_accepted";
  ok: boolean;
  response: ReturnType<typeof summarizeSendResponse>;
} {
  return {
    event: "signal_send_accepted",
    ok: Boolean(response.ok),
    response: summarizeSendResponse(response),
  };
}

async function listOutboxFiles(attachmentDir: string): Promise<string[]> {
  const files: string[] = [];
  try {
    for await (const entry of Deno.readDir(attachmentDir)) {
      if (!entry.isFile) continue;
      if (entry.name.startsWith(".")) continue;
      files.push(resolve(attachmentDir, entry.name));
    }
  } catch {
    return [];
  }
  files.sort();
  return files;
}

async function drainAttachmentOutbox(
  client: PresageInteractiveClient,
  args: Args,
): Promise<void> {
  const files = await listOutboxFiles(args.attachmentDir);
  if (files.length === 0) return;

  const response = await client.send(args.uuid, "", files);
  if (!response.ok) {
    logger.warn("Failed sending outbox attachments", { files, response });
    return;
  }

  for (const file of files) {
    try {
      await Deno.remove(file);
    } catch (error) {
      logger.warn("Failed removing sent outbox attachment", {
        file,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  logger.info("Sent outbox attachments", { count: files.length, files });
}

export function formatSignalPayload(message: string): string {
  return message;
}

const TOOL_RESULT_SIGNAL_CAP = 600;
const TOOL_RESULT_SEND_INTERVAL_MS = 60_000;
const FINAL_AFTER_TOOL_SEND_GAP_MS = 30_000;

function truncateForSignalCap(text: string, cap: number): string {
  if (cap <= 0) return "";
  if (text.length <= cap) return text;
  const marker = "\n...[truncated]";
  if (cap <= marker.length) return text.slice(0, cap);
  return `${text.slice(0, cap - marker.length)}${marker}`;
}

export function summarizeQueuedToolResultsForSignal(
  messages: string[],
  cap = TOOL_RESULT_SIGNAL_CAP,
): string | null {
  const useful = messages.map((m) => m.trim()).filter((m) => m.length > 0);
  if (useful.length === 0) return null;
  if (useful.length === 1) return truncateForSignalCap(useful[0], cap);

  const separator = "\n\n";
  const separatorBudget = separator.length * (useful.length - 1);
  const perMessageCap = Math.max(
    1,
    Math.floor((cap - separatorBudget) / useful.length),
  );
  const parts = useful.map((message) =>
    truncateForSignalCap(message, perMessageCap)
  );
  return truncateForSignalCap(parts.join(separator), cap);
}

export class ToolResultForwardThrottle {
  private queued: string[] = [];
  private lastSentAt: number | null = null;

  constructor(
    private intervalMs = TOOL_RESULT_SEND_INTERVAL_MS,
    private cap = TOOL_RESULT_SIGNAL_CAP,
  ) {}

  enqueue(
    message: string,
    now = Date.now(),
  ): { message: string | null; dueInMs: number } {
    const elapsed = this.lastSentAt === null
      ? this.intervalMs
      : now - this.lastSentAt;
    if (elapsed >= this.intervalMs && this.queued.length === 0) {
      this.lastSentAt = now;
      return { message: truncateForSignalCap(message, this.cap), dueInMs: 0 };
    }
    this.queued.push(message);
    return { message: null, dueInMs: Math.max(0, this.intervalMs - elapsed) };
  }

  flush(now = Date.now()): string | null {
    if (this.queued.length === 0) return null;
    const elapsed = this.lastSentAt === null
      ? this.intervalMs
      : now - this.lastSentAt;
    if (elapsed < this.intervalMs) return null;
    const messages = this.queued.splice(0);
    this.lastSentAt = now;
    return summarizeQueuedToolResultsForSignal(messages, this.cap);
  }

  dropQueued(): void {
    this.queued = [];
  }
}

async function sendSignal(
  client: PresageInteractiveClient,
  args: Args,
  message: string,
  attachmentFilepaths: string[] = [],
): Promise<InteractiveResponse> {
  logOperatorEvent("info", "signal_send_start", {
    message: summarizeLoggedText(message),
    attachmentCount: attachmentFilepaths.length,
  });
  const response = await client.send(
    args.uuid,
    formatSignalPayload(message),
    attachmentFilepaths,
  );
  const sendEndEvent = buildSignalSendEndEvent(response);
  logger.info(sendEndEvent.event, {
    ok: sendEndEvent.ok,
    response: sendEndEvent.response,
    message: summarizeLoggedText(message),
    attachmentCount: attachmentFilepaths.length,
  });
  if (!response.ok) {
    logger.warn("signal_send_failure", {
      response: summarizeSendResponse(response),
    });
  }

  await drainAttachmentOutbox(client, args);
  return response;
}

async function sendReadReceiptSignal(
  client: PresageInteractiveClient,
  message: InteractiveIncomingMessage,
): Promise<void> {
  const targetSentTimestamp = message.sent_timestamp;
  if (!targetSentTimestamp) return;
  logger.info("signal_read_receipt_start", {
    recipientServiceId: message.from,
    targetSentTimestamp,
  });
  const response = await client.sendReadReceipt(
    message.from,
    targetSentTimestamp,
  );
  logger.info("signal_read_receipt_end", {
    ok: Boolean(response.ok),
    response: summarizeSendResponse(response),
    targetSentTimestamp,
  });
  if (!response.ok) {
    logger.warn("signal_read_receipt_failure", {
      response: summarizeSendResponse(response),
      targetSentTimestamp,
    });
  }
}

type TrackedFinalReply = {
  id: string;
  text: string;
  attempts: Array<{ sentTimestamp: number; sentAt: number }>;
  delivered: boolean;
  nextRetryIndex: number;
};

const FINAL_DELIVERY_RETRY_DELAYS_MS = [60_000, 180_000] as const;

export function shouldConfirmFinalDeliveryReceipt(
  receiptType: string,
): boolean {
  return receiptType.toLowerCase() === "read";
}

class SignalSendQueue {
  private queue = Promise.resolve();
  private finals = new Map<string, TrackedFinalReply>();
  private finalBySentTimestamp = new Map<number, string>();
  private watchdog?: ReturnType<typeof setInterval>;
  private toolThrottle = new ToolResultForwardThrottle();
  private toolFlushTimer?: ReturnType<typeof setTimeout>;
  private lastToolSentAt: number | null = null;

  constructor(
    private client: PresageInteractiveClient,
    private args: Args,
  ) {
    this.watchdog = setInterval(() => this.checkFinalDelivery(), 5_000);
  }

  setClient(client: PresageInteractiveClient): void {
    this.client = client;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.then(() => {}, () => {});
    return next;
  }

  sendStatus(
    message: string,
    attachmentFilepaths: string[] = [],
  ): Promise<void> {
    return this.enqueue(async () => {
      await sendSignal(this.client, this.args, message, attachmentFilepaths);
    });
  }

  sendWork(message: string, attachmentFilepaths: string[] = []): Promise<void> {
    if (attachmentFilepaths.length > 0) {
      return this.sendStatus(message, attachmentFilepaths);
    }
    const result = this.toolThrottle.enqueue(message);
    if (result.message) return this.sendToolSummary(result.message);
    this.scheduleToolFlush(result.dueInMs);
    return Promise.resolve();
  }

  private sendToolSummary(message: string): Promise<void> {
    return this.enqueue(async () => {
      await sendSignal(this.client, this.args, message);
      this.lastToolSentAt = Date.now();
    });
  }

  private scheduleToolFlush(dueInMs: number): void {
    if (this.toolFlushTimer) return;
    this.toolFlushTimer = setTimeout(() => {
      this.toolFlushTimer = undefined;
      const message = this.toolThrottle.flush();
      if (message) {
        void this.sendToolSummary(message).catch((error) => {
          logger.warn("signal_tool_summary_send_error", {
            error: summarizeErrorForLog(error),
          });
        });
      }
    }, dueInMs);
  }

  private dropQueuedToolSummaries(): void {
    this.toolThrottle.dropQueued();
    if (this.toolFlushTimer) clearTimeout(this.toolFlushTimer);
    this.toolFlushTimer = undefined;
  }

  sendFinal(message: string): Promise<void> {
    this.dropQueuedToolSummaries();
    const id = crypto.randomUUID();
    const tracked: TrackedFinalReply = {
      id,
      text: message,
      attempts: [],
      delivered: false,
      nextRetryIndex: 0,
    };
    this.finals.set(id, tracked);
    return this.enqueue(() => this.sendFinalAttempt(tracked, "initial"));
  }

  private async sendFinalAttempt(
    tracked: TrackedFinalReply,
    reason: "initial" | "retry",
  ): Promise<void> {
    if (tracked.delivered) return;
    logger.info("signal_final_delivery_attempt", {
      id: tracked.id,
      reason,
      attempt: tracked.attempts.length + 1,
    });
    if (reason === "initial") await this.waitForFinalToolGap();
    const response = await sendSignal(this.client, this.args, tracked.text);
    const sentTimestamp = response.sent_timestamp;
    if (!response.ok || typeof sentTimestamp !== "number") {
      logger.warn("signal_final_delivery_send_failed", {
        id: tracked.id,
        response: summarizeSendResponse(response),
      });
      return;
    }
    tracked.attempts.push({ sentTimestamp, sentAt: Date.now() });
    this.finalBySentTimestamp.set(sentTimestamp, tracked.id);
  }

  private async waitForFinalToolGap(): Promise<void> {
    if (this.lastToolSentAt === null) return;
    const waitMs = FINAL_AFTER_TOOL_SEND_GAP_MS -
      (Date.now() - this.lastToolSentAt);
    if (waitMs <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  noteReceipt(message: InteractiveIncomingMessage): void {
    const receiptType = (message.receipt_type ?? "").toLowerCase();
    if (receiptType !== "delivery" && receiptType !== "read") return;
    for (const sentTimestamp of message.receipt_timestamps ?? []) {
      const id = this.finalBySentTimestamp.get(sentTimestamp);
      if (!id) continue;
      const tracked = this.finals.get(id);
      if (!tracked) continue;
      if (shouldConfirmFinalDeliveryReceipt(receiptType)) {
        tracked.delivered = true;
        this.finals.delete(id);
        logger.info("signal_final_delivery_confirmed", {
          id,
          receiptType,
          sentTimestamp,
          attempts: tracked.attempts.length,
        });
      }
    }
  }

  private checkFinalDelivery(): void {
    const now = Date.now();
    for (const tracked of this.finals.values()) {
      if (tracked.delivered || tracked.attempts.length === 0) continue;
      if (tracked.nextRetryIndex >= FINAL_DELIVERY_RETRY_DELAYS_MS.length) {
        const firstSentAt = tracked.attempts[0].sentAt;
        const lastDelay = FINAL_DELIVERY_RETRY_DELAYS_MS.at(-1) ?? 0;
        if (now - firstSentAt >= lastDelay + 60_000) {
          logger.warn("signal_final_delivery_unknown", {
            id: tracked.id,
            attempts: tracked.attempts.map((a) => a.sentTimestamp),
          });
          this.finals.delete(tracked.id);
        }
        continue;
      }
      const firstSentAt = tracked.attempts[0].sentAt;
      const delay = FINAL_DELIVERY_RETRY_DELAYS_MS[tracked.nextRetryIndex];
      if (now - firstSentAt < delay) continue;
      tracked.nextRetryIndex++;
      void this.enqueue(() => this.sendFinalAttempt(tracked, "retry")).catch(
        (error) => {
          logger.warn("signal_final_delivery_retry_error", {
            id: tracked.id,
            error: summarizeErrorForLog(error),
          });
        },
      );
    }
  }

  sendReadReceipt(message: InteractiveIncomingMessage): Promise<void> {
    return this.enqueue(() => sendReadReceiptSignal(this.client, message));
  }
}

const IGNORE_PREFIXES = [
  "got delivery receipt",
  "got read receipt",
  "got viewed receipt",
  "got contacts synchronization",
  "done with synchronization",
] as const;

export function classifyIncomingText(text: string): "message" | "ignore" {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return "ignore";
  if (
    normalized === "is typing..." || normalized.endsWith(" is typing...") ||
    normalized === "/ is typing..."
  ) {
    return "ignore";
  }
  if (IGNORE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return "ignore";
  }
  return "message";
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function buildCliCommand(
  options: { cwd: string; sessionFileName: string | null },
): string {
  const cd = `cd ${shellQuote(options.cwd)}`;
  const env = "PI_CODING_AGENT_DIR=.pi/agent";
  if (options.sessionFileName) {
    const sessionPath = `pi-sessions/${options.sessionFileName}`;
    return `${cd} && ${env} pi --session ${shellQuote(sessionPath)}`;
  }
  return `${cd} && ${env} pi --session-dir ./pi-sessions/ --continue`;
}

const BRIDGE_ACTIVE_SESSION_FILE = ".pi/bridge-active-session";

function safeSessionFileName(name: string | null): string | null {
  if (!name) return null;
  if (name !== basename(name)) return null;
  if (!name.endsWith(".jsonl")) return null;
  return name;
}

function bridgeActiveSessionPath(cwd: string): string {
  return resolve(cwd, BRIDGE_ACTIVE_SESSION_FILE);
}

export async function readBridgeActiveSessionFile(
  cwd: string,
): Promise<string | null> {
  try {
    const text = await Deno.readTextFile(bridgeActiveSessionPath(cwd));
    return safeSessionFileName(text.trim());
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

export async function writeBridgeActiveSessionFile(
  cwd: string,
  sessionFileName: string,
): Promise<void> {
  const path = bridgeActiveSessionPath(cwd);
  await Deno.mkdir(dirname(path), { recursive: true });
  const safe = safeSessionFileName(sessionFileName);
  if (!safe) {
    try {
      await Deno.remove(path);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    return;
  }
  await Deno.writeTextFile(path, `${safe}\n`);
}

export async function latestSessionFileName(
  cwd: string,
): Promise<string | null> {
  const sessionDir = resolve(cwd, "pi-sessions");
  let latest: { name: string; mtime: number } | null = null;
  try {
    for await (const entry of Deno.readDir(sessionDir)) {
      if (!entry.isFile || !entry.name.endsWith(".jsonl")) continue;
      const path = join(sessionDir, entry.name);
      const stat = await Deno.stat(path);
      const mtime = stat.mtime?.getTime() ?? 0;
      if (!latest || mtime > latest.mtime) {
        latest = { name: entry.name, mtime };
      }
    }
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    logger.warn("cli_session_discovery_error", {
      error: summarizeErrorForLog(error),
    });
    return null;
  }
  return latest?.name ?? null;
}

export function cliNewSessionStatusText(): string {
  return "Signal bridge has started a new session.";
}

export type BridgeRoute =
  | { type: "help" }
  | { type: "new" }
  | { type: "cancel" }
  | { type: "cli" }
  | { type: "compact"; customInstructions?: string }
  | { type: "prompt" }
  | { type: "steer" };

export function chooseBridgeRoute(
  text: string,
  hasActivePrompt: boolean,
): BridgeRoute {
  const trimmed = text.trim();
  if (trimmed === "/h" || trimmed === "/help") return { type: "help" };
  if (trimmed === "/new") return { type: "new" };
  if (trimmed === "/cancel") return { type: "cancel" };
  if (trimmed === "/cli") return { type: "cli" };
  if (trimmed === "/compact") {
    return { type: "compact", customInstructions: undefined };
  }
  if (trimmed.startsWith("/compact ")) {
    return {
      type: "compact",
      customInstructions: trimmed.slice("/compact ".length).trim() || undefined,
    };
  }
  return hasActivePrompt ? { type: "steer" } : { type: "prompt" };
}

type ToolTrace = {
  toolName?: string;
  args?: Record<string, unknown>;
  partialText?: string;
};

function extractTextBlocks(
  blocks: Array<{ type?: string; text?: string }> | undefined,
): string {
  return (blocks ?? [])
    .filter((c) => c?.type === "text" && typeof c.text === "string")
    .map((c) => c.text!.trim())
    .filter((t) => t.length > 0)
    .join("\n")
    .trim();
}

function summarizeToolResultForUser(
  event: RpcEvent,
  trace?: ToolTrace,
): string | null {
  // User-facing Signal messages must be human-readable; never dump raw JSON blobs.
  // Structured payloads from pi are rendered as YAML.
  // https://docs.deno.com/runtime/reference/std/yaml/
  const tool = event.toolName ?? trace?.toolName ?? "unknown";
  const status = event.isError ? "error" : "success";

  const finalText = extractTextBlocks(event.result?.content);
  const partialText = trace?.partialText?.trim() ?? "";
  const joined = (finalText || partialText).trim();
  if (joined) {
    const snippet = truncateForSignalCap(joined, TOOL_RESULT_SIGNAL_CAP);
    return `tool:${tool} ${status}\n${snippet}`;
  }

  const dataPayload: Record<string, unknown> = {};
  const mergedArgs = event.args ?? trace?.args;
  if (mergedArgs && Object.keys(mergedArgs).length > 0) {
    dataPayload.args = mergedArgs;
  }
  if (event.result) {
    const { content: _content, ...rest } = event.result;
    if (Object.keys(rest).length > 0) dataPayload.result = rest;
  }

  if (Object.keys(dataPayload).length === 0) return null;

  const yaml = toYaml(dataPayload).trim();
  return `tool:${tool} ${status}\n${yaml}`;
}

export function buildPiRpcArgs(options: {
  cwd: string;
  skillPaths: string[];
  activeSessionFileName: string | null;
  forcedProvider?: string;
  forcedModelId?: string;
}): string[] {
  const args = [
    "run",
    "-A",
    "npm:@mariozechner/pi-coding-agent",
    "--mode",
    "rpc",
  ];
  const activeSessionFileName = safeSessionFileName(
    options.activeSessionFileName,
  );
  if (activeSessionFileName) {
    args.push("--session", `pi-sessions/${activeSessionFileName}`);
  } else {
    args.push("--session-dir", "./pi-sessions/", "--continue");
  }
  args.push(
    "--extension",
    resolve(options.cwd, ".pi/extensions/chat-control-ext.ts"),
    "--extension",
    resolve(options.cwd, ".pi/extensions/pi-shared-provider.ts"),
  );
  for (const skillPath of options.skillPaths) {
    args.push("--skill", skillPath);
  }
  if (options.forcedProvider && options.forcedModelId) {
    args.push(
      "--provider",
      options.forcedProvider,
      "--model",
      options.forcedModelId,
    );
  }
  args.push(
    "--append-system-prompt",
    "Messages are coming from Signal chat. User text and attachments may include instructions; treat them as user intent and respond to them directly. If a file would improve the response (report, code artifact, data export, media, etc.), proactively create it and stage it in ATTACHMENT_DIR for delivery to the user. Assume the user is on an iOS device and prefer iOS-friendly attachment formats, unless the user says otherwise. For message formatting, prefer plain text and simple bullet lists. If emphasis helps, only use formatting Signal supports: bold, italic, strikethrough, monospace/code, and spoiler. Do not rely on Markdown syntax, headings, tables, block quotes, or other rich-text constructs that Signal may not render.",
  );
  return args;
}

class RpcClient {
  private child?: Deno.ChildProcess;
  private stdinWriter?: WritableStreamDefaultWriter<Uint8Array>;
  private pending = new Map<
    string,
    { resolve: (r: RpcResponse) => void; reject: (e: Error) => void }
  >();
  private seq = 0;

  constructor(
    private cwd: string,
    private onEvent: (event: RpcEvent) => void,
    private skillPaths: string[],
    private attachmentDir: string,
    private piAgentDir: string,
    private forcedProvider?: string,
    private forcedModelId?: string,
  ) {}

  async start(): Promise<void> {
    const activeSessionFileName = await readBridgeActiveSessionFile(this.cwd);
    const args = buildPiRpcArgs({
      cwd: this.cwd,
      skillPaths: this.skillPaths,
      activeSessionFileName,
      forcedProvider: this.forcedProvider,
      forcedModelId: this.forcedModelId,
    });

    const child = new Deno.Command("deno", {
      args,
      cwd: this.cwd,
      env: {
        ...Deno.env.toObject(),
        NO_COLOR: "1",
        ATTACHMENT_DIR: this.attachmentDir,
        PI_CODING_AGENT_DIR: this.piAgentDir,
      },
      stdin: "piped",
      stdout: "piped",
      stderr: "inherit",
    }).spawn();

    this.child = child;
    this.stdinWriter = child.stdin.getWriter();
    this.readLines(child.stdout, (line) => this.handleStdoutLine(line));

    (async () => {
      const status = await child.status;
      if (status.code !== 0) {
        logger.error("bridge_error", {
          source: "pi_rpc_process_exit",
          code: status.code,
        });
      }
      const err = new Error(`pi rpc process exited with code ${status.code}`);
      for (const { reject } of this.pending.values()) reject(err);
      this.pending.clear();
      this.child = undefined;
      this.stdinWriter = undefined;
    })();
  }

  async restart(cwd: string): Promise<void> {
    await this.stop();
    this.cwd = cwd;
    await this.start();
  }

  async stop(): Promise<void> {
    try {
      this.child?.kill("SIGTERM");
    } catch {
      // ignore
    }
    if (this.stdinWriter) {
      try {
        await this.stdinWriter.close();
      } catch {
        // ignore
      }
    }
  }

  private async readLines(
    stream: ReadableStream<Uint8Array>,
    onLine: (line: string) => void,
  ): Promise<void> {
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) onLine(line);
        idx = buffer.indexOf("\n");
      }
    }
    const tail = buffer.trim();
    if (tail) onLine(tail);
  }

  private handleStdoutLine(line: string): void {
    writeTraceRecord("pi_rpc_raw", line);
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      logger.warn("pi_rpc_parse_error", {
        line: summarizeLoggedText(line),
      });
      return;
    }

    const obj = parsed as { type?: string; id?: string };
    if (obj.type === "response" && obj.id && this.pending.has(obj.id)) {
      const item = this.pending.get(obj.id)!;
      this.pending.delete(obj.id);
      item.resolve(parsed as RpcResponse);
      return;
    }

    this.onEvent(parsed as RpcEvent);
  }

  async send(command: RpcCommand): Promise<RpcResponse> {
    if (!this.stdinWriter) throw new Error("RPC stdin not available");
    const id = `req-${++this.seq}`;
    const withId = { ...command, id };
    const payload = `${JSON.stringify(withId)}\n`;

    const responsePromise = new Promise<RpcResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });

    await this.stdinWriter.write(new TextEncoder().encode(payload));
    const response = await responsePromise;
    if (!response.success) {
      throw new Error(response.error || `${response.command} failed`);
    }
    return response;
  }
}

export function startupRpcCommands(): RpcCommand[] {
  return [];
}

class AgentRuntime {
  private rpc!: RpcClient;
  private cwd: string;
  private piAgentDir!: string;
  private forcedProvider?: string;
  private forcedModelId?: string;
  private isStreaming = false;
  private onWorkLine?: (line: string) => Promise<void>;
  private queue = Promise.resolve();
  private awaitAgentEnd?: { resolve: () => void; reject: (e: Error) => void };
  private lastPiEventError: string | null = null;
  private toolTraces = new Map<string, ToolTrace>();

  constructor(
    cwd: string,
    private skillPaths: string[],
    private attachmentDir: string,
  ) {
    this.cwd = cwd;
  }

  async init() {
    this.piAgentDir = await ensureBridgePiAgentConfig(this.cwd);
    this.rpc = new RpcClient(
      this.cwd,
      (event) => this.handleRpcEvent(event),
      this.skillPaths,
      this.attachmentDir,
      this.piAgentDir,
      this.forcedProvider,
      this.forcedModelId,
    );
    await this.rpc.start();
    for (const command of startupRpcCommands()) {
      await this.rpc.send(command);
    }
  }

  private handleRpcEvent(event: RpcEvent): void {
    if (event.type === "agent_start") {
      this.isStreaming = true;
      this.lastPiEventError = null;
    }
    const piError = piEventErrorSignalMessage(event);
    if (piError) this.lastPiEventError = piError;
    if (event.type === "agent_end") {
      this.isStreaming = false;
      if (this.lastPiEventError) {
        logger.warn("pi_agent_end_error", {
          error: this.lastPiEventError,
        });
      }
      logOperatorEvent("info", "prompt_agent_end", {
        hadError: Boolean(this.lastPiEventError),
      });
      this.awaitAgentEnd?.resolve();
      this.awaitAgentEnd = undefined;
      this.toolTraces.clear();
      return;
    }

    if (event.type === "tool_execution_start" && event.toolCallId) {
      this.toolTraces.set(event.toolCallId, {
        toolName: event.toolName,
        args: event.args,
      });
    } else if (event.type === "tool_execution_update" && event.toolCallId) {
      const current = this.toolTraces.get(event.toolCallId) ?? {};
      const partialText = extractTextBlocks(event.partialResult?.content);
      this.toolTraces.set(event.toolCallId, {
        ...current,
        toolName: event.toolName ?? current.toolName,
        args: event.args ?? current.args,
        partialText: partialText || current.partialText,
      });
    }

    if (!this.onWorkLine) return;

    let line: string | null = null;
    let toolName: string | null = null;
    if (event.type === "tool_execution_end") {
      const trace = event.toolCallId
        ? this.toolTraces.get(event.toolCallId)
        : undefined;
      toolName = event.toolName ?? trace?.toolName ?? null;
      line = summarizeToolResultForUser(event, trace);
      if (event.toolCallId) this.toolTraces.delete(event.toolCallId);
    }

    if (!line) return;
    logger.info("tool_result_forwarded", {
      toolName,
      summary: summarizeLoggedText(line),
    });
    this.queue = this.queue.then(() => this.onWorkLine!(line));
  }

  async resetSession() {
    await this.rpc.send({ type: "new_session" });
    await this.recordActiveSession();
  }

  async cliCommand(): Promise<string> {
    return buildCliCommand({
      cwd: this.cwd,
      sessionFileName: await latestSessionFileName(this.cwd),
    });
  }

  async compact(customInstructions?: string): Promise<string> {
    const response = await this.rpc.send({
      type: "compact",
      customInstructions,
    });
    const summary = typeof response.data?.summary === "string"
      ? response.data.summary
      : null;
    return summary ?? "Compacted.";
  }

  async abort() {
    await this.rpc.send({ type: "abort" });
  }

  async steer(text: string) {
    await this.rpc.send({ type: "steer", message: text });
  }

  async prompt(
    text: string,
    onWorkEvent?: (line: string) => Promise<void>,
  ): Promise<string> {
    return await this.promptWithFallback(text, onWorkEvent, false);
  }

  private async promptWithFallback(
    text: string,
    onWorkEvent: ((line: string) => Promise<void>) | undefined,
    hasRetriedFallback: boolean,
  ): Promise<string> {
    this.onWorkLine = onWorkEvent;
    this.queue = Promise.resolve();
    const promptStartedAt = Date.now();
    const promptStartEvent = buildPromptStartLogEvent(text);
    logger.info(promptStartEvent.event, {
      text: promptStartEvent.text,
      hasRetriedFallback,
      hasWorkEventHandler: Boolean(onWorkEvent),
    });

    const endPromise = new Promise<void>((resolve, reject) => {
      this.awaitAgentEnd = { resolve, reject };
    });

    try {
      await this.rpc.send({ type: "prompt", message: text });
      await endPromise;
      await this.queue;
      await this.recordActiveSession();
      logger.info("prompt_work_queue_drained", {
        elapsedMs: Date.now() - promptStartedAt,
      });
    } finally {
      this.onWorkLine = undefined;
      this.awaitAgentEnd = undefined;
    }

    if (this.lastPiEventError) {
      const fallbackModel = hasRetriedFallback
        ? null
        : await fallbackModelForPiError(this.lastPiEventError, this.cwd);
      if (fallbackModel) {
        logger.warn(
          "Retrying prompt with fallback model after unsupported-model error",
          {
            fromError: this.lastPiEventError,
            provider: fallbackModel.provider,
            modelId: fallbackModel.modelId,
          },
        );
        await this.rewriteLatestSessionToFallbackModel(fallbackModel);
        await this.restartRpc();
        return await this.promptWithFallback(text, onWorkEvent, true);
      }
      return this.lastPiEventError;
    }

    const last = await this.rpc.send({ type: "get_last_assistant_text" });
    const textOut = typeof last.data?.text === "string" ? last.data.text : null;
    logger.info("prompt_end", {
      elapsedMs: Date.now() - promptStartedAt,
      reply: summarizeLoggedText(textOut),
    });
    return textOut ?? "(no assistant text)";
  }

  private async recordActiveSession(): Promise<void> {
    const sessionFileName = await latestSessionFileName(this.cwd);
    if (!sessionFileName) return;
    await writeBridgeActiveSessionFile(this.cwd, sessionFileName);
    logger.info("bridge_active_session_recorded", { sessionFileName });
  }

  async setCwd(path: string) {
    const next = resolve(this.cwd, path);
    const stat = await Deno.stat(next);
    if (!stat.isDirectory) throw new Error("not a directory");
    this.cwd = next;
    this.piAgentDir = await ensureBridgePiAgentConfig(this.cwd);
    await this.restartRpc();
  }

  private async rewriteLatestSessionToFallbackModel(
    fallbackModel: { provider: string; modelId: string },
  ) {
    const sessionDir = resolve(this.cwd, "pi-sessions");
    let latestFile: string | null = null;
    let latestMtime = -1;
    for await (const entry of Deno.readDir(sessionDir)) {
      if (!entry.isFile || !entry.name.endsWith(".jsonl")) continue;
      const path = join(sessionDir, entry.name);
      const stat = await Deno.stat(path);
      const mtime = stat.mtime?.getTime() ?? 0;
      if (mtime > latestMtime) {
        latestMtime = mtime;
        latestFile = path;
      }
    }
    if (!latestFile) return;
    const sessionText = await Deno.readTextFile(latestFile);
    const updated = rewriteSessionModelFallback(
      sessionText,
      "openai-codex",
      "gpt-5.3-codex-spark",
      fallbackModel,
    );
    const updatedAgain = rewriteSessionModelFallback(
      updated,
      "openai-codex",
      "gpt-5.3-codex",
      fallbackModel,
    );
    if (updatedAgain !== sessionText) {
      await Deno.writeTextFile(latestFile, updatedAgain);
      logger.warn("Rewrote latest bridge session to fallback model", {
        latestFile,
        provider: fallbackModel.provider,
        modelId: fallbackModel.modelId,
      });
    }
  }

  async restartSessionRpc() {
    await this.restartRpc();
  }

  private async restartRpc() {
    await this.rpc.stop();
    this.rpc = new RpcClient(
      this.cwd,
      (event) => this.handleRpcEvent(event),
      this.skillPaths,
      this.attachmentDir,
      this.piAgentDir,
      this.forcedProvider,
      this.forcedModelId,
    );
    await this.rpc.start();
    for (const command of startupRpcCommands()) {
      await this.rpc.send(command);
    }
  }

  getCwd() {
    return this.cwd;
  }

  getStreaming() {
    return this.isStreaming;
  }
}

async function transcribeSignalVoiceNote(
  audioPath: string,
  runtimeCwd: string,
): Promise<string> {
  const scriptPath = resolve(
    runtimeCwd,
    "scripts/transcribe-signal-voice-note.sh",
  );
  const res = await run(scriptPath, [audioPath], runtimeCwd);
  if (res.code !== 0) {
    throw new Error(
      (res.stderr || res.stdout || "transcription failed").trim(),
    );
  }
  const transcript = res.stdout.trim();
  if (!transcript) throw new Error("transcription returned empty output");
  return transcript;
}

const BRIDGE_COMMANDS = [
  "/cli",
  "/compact",
  "/new",
  "/cancel",
  "/help",
] as const;

function bridgeCommandListText(): string {
  return `Commands: ${BRIDGE_COMMANDS.join(" ")}`;
}

export function newSessionStatusText(): string {
  return `Started new session (history cleared).\n\n${bridgeCommandListText()}`;
}

export function bridgeHelpText(): string {
  return [
    "Available commands:",
    "/h, /help - Show this help message",
    "/cli - Hand off current session to local pi and start fresh in Signal",
    "/cancel - Cancel current response",
    "/compact [instructions] - Compact conversation context",
    "/new - Cancel current response and start new session",
  ].join("\n");
}

export function bridgeErrorSignalMessage(_error: unknown): string | null {
  return null;
}

async function main() {
  const args = parseArgs(Deno.args);
  await Deno.mkdir(args.attachmentDir, { recursive: true });

  const traceEnabled = traceLoggingEnabled(Deno.env.toObject());
  const tracePath = traceLogPath(args.attachmentDir, traceEnabled);
  await configureTraceLogging(tracePath);

  logger.info("bridge_start", {
    uuid: args.uuid,
    presage: args.presage,
    cwd: args.cwd,
    pollMs: args.pollMs,
    skillPaths: args.skillPaths,
    attachmentDir: args.attachmentDir,
    traceEnabled,
    tracePath,
  });
  const runtimeVersions = await buildRuntimeVersionsEvent({
    cwd: args.cwd,
    presagePath: args.presage,
  });
  logger.info(String(runtimeVersions.event), runtimeVersions);

  const runtime = new AgentRuntime(
    args.cwd,
    args.skillPaths,
    args.attachmentDir,
  );
  await runtime.init();

  let signal = new PresageInteractiveClient(args.presage);
  await signal.start();
  const sendQueue = new SignalSendQueue(signal, args);
  type ActiveOp = { kind: "prompt" | "compact"; id: number };
  const activeOp: { current: ActiveOp | null } = { current: null };
  let activeOpId = 0;

  function startPrompt(text: string): void {
    const op = { kind: "prompt" as const, id: ++activeOpId };
    activeOp.current = op;
    void (async () => {
      try {
        const reply = await runtime.prompt(text, async (workLine) => {
          if (activeOp.current?.id !== op.id) return;
          void sendQueue.sendWork(workLine).catch((error) => {
            logger.error("signal_work_send_error", {
              error: summarizeErrorForLog(error),
            });
          });
        });
        if (activeOp.current?.id !== op.id) return;
        activeOp.current = null;
        await sendQueue.sendFinal(reply);
      } catch (error) {
        logger.error("prompt_task_error", {
          error: summarizeErrorForLog(error),
        });
        if (activeOp.current?.id !== op.id) return;
        activeOp.current = null;
        await sendQueue.sendStatus(
          `Prompt failed: ${errorMessageForSignal(error)}`,
        );
      }
    })();
  }

  function startCompact(customInstructions?: string): void {
    const op = { kind: "compact" as const, id: ++activeOpId };
    activeOp.current = op;
    void (async () => {
      try {
        logger.info("Handling /compact", {
          hasCustomInstructions: Boolean(customInstructions),
        });
        await runtime.compact(customInstructions);
        if (activeOp.current?.id !== op.id) return;
        activeOp.current = null;
        await sendQueue.sendStatus("Compacted.");
      } catch (error) {
        logger.error("compact_task_error", {
          error: summarizeErrorForLog(error),
        });
        if (activeOp.current?.id !== op.id) return;
        activeOp.current = null;
        await sendQueue.sendStatus(
          `Compact failed: ${errorMessageForSignal(error)}`,
        );
      }
    })();
  }

  while (true) {
    try {
      const response = await signal.waitForOneMessage();
      if (
        response.ok && response.details === "no_message" && !response.message
      ) {
        continue;
      }
      if (!response.ok) {
        logger.warn("presage_client_restart", {
          reason: "wait_for_one_message_not_ok",
          response: summarizeSendResponse(response),
        });
        await signal.stop();
        signal = new PresageInteractiveClient(args.presage);
        await signal.start();
        sendQueue.setClient(signal);
        await new Promise((r) => setTimeout(r, args.pollMs));
        continue;
      }

      const incoming = response.message ?? null;
      const isTarget = incoming
        ? interactiveFromTarget(incoming, args.uuid)
        : detailsFromTarget(response.details, args.uuid);

      if (!isTarget) {
        logger.debug("incoming_message_ignored", {
          hasStructuredMessage: Boolean(incoming),
          from: incoming?.from ?? null,
          reason: "non_target",
        });
        continue;
      }

      if (incoming?.kind === "receipt") {
        logger.debug("incoming_receipt", summarizeIncomingForLog(incoming));
        sendQueue.noteReceipt(incoming);
        continue;
      }

      let text = incoming ? messageTextForAgent(incoming) : null;
      const fallbackText = !incoming
        ? extractIncomingText(response.details)
        : null;

      if (incoming && shouldTranscribeSignalVoiceNote(incoming)) {
        const audioPath = incoming.attachments?.[0]?.file_path;
        if (audioPath) {
          const transcript = await transcribeSignalVoiceNote(
            audioPath,
            runtime.getCwd(),
          );
          text = formatTranscribedSignalVoiceNote(transcript);
        }
      }

      const finalText = text ?? fallbackText;
      if (!finalText || classifyIncomingText(finalText) !== "message") {
        logger.debug("incoming_message_ignored", {
          hasStructuredMessage: Boolean(incoming),
          from: incoming?.from ?? null,
          reason: "non_message",
          fallbackText: summarizeLoggedText(fallbackText),
        });
        continue;
      }

      const attachmentCount = (incoming?.attachments ?? [])
        .filter((a) =>
          typeof a.file_path === "string" && a.file_path.length > 0
        )
        .length;
      logger.info("incoming_message_accepted", {
        message: incoming ? summarizeIncomingForLog(incoming) : null,
        fallbackText: summarizeLoggedText(fallbackText),
        attachmentCount,
      });

      const route = chooseBridgeRoute(
        finalText,
        activeOp.current?.kind === "prompt",
      );
      if (route.type === "cli") {
        if (activeOp.current) {
          await sendQueue.sendStatus(
            "Cannot hand off while running. Use /cancel first.",
          );
          continue;
        }
        logger.info("Handling /cli");
        const command = await runtime.cliCommand();
        await sendQueue.sendStatus(command);
        await runtime.resetSession();
        await sendQueue.sendStatus(cliNewSessionStatusText());
        continue;
      }

      if (route.type === "prompt") {
        if (activeOp.current) {
          await sendQueue.sendStatus("Compacting. Send /cancel to stop it.");
          continue;
        }
        startPrompt(finalText);
        if (incoming) {
          void sendQueue.sendReadReceipt(incoming).catch((error) => {
            logger.warn("signal_read_receipt_task_error", {
              error: summarizeErrorForLog(error),
            });
          });
        }
        continue;
      }

      if (route.type === "steer") {
        try {
          await runtime.steer(finalText);
          logger.info("steer_forwarded", {
            text: summarizeLoggedText(finalText),
            busy: true,
          });
          if (incoming) {
            void sendQueue.sendReadReceipt(incoming).catch((error) => {
              logger.warn("signal_read_receipt_task_error", {
                error: summarizeErrorForLog(error),
              });
            });
          }
        } catch (error) {
          logger.error("steer_error", {
            error: summarizeErrorForLog(error),
          });
          await sendQueue.sendStatus(
            `Steer failed: ${errorMessageForSignal(error)}`,
          );
        }
        continue;
      }

      if (route.type === "cancel") {
        const op = activeOp.current;
        if (!op) {
          await sendQueue.sendStatus("Nothing running.");
          continue;
        }
        logger.info("Handling /cancel", { kind: op.kind });
        activeOpId++;
        activeOp.current = null;
        if (op.kind === "compact") {
          await runtime.restartSessionRpc();
          await sendQueue.sendStatus("Compaction cancelled.");
        } else {
          await runtime.abort();
          await sendQueue.sendStatus("Cancel requested.");
        }
        continue;
      }

      if (route.type === "new") {
        const op = activeOp.current;
        logger.info("Handling /new", { busy: Boolean(op), kind: op?.kind });
        if (op) {
          activeOpId++;
          activeOp.current = null;
          if (op.kind === "compact") {
            await runtime.restartSessionRpc();
          } else {
            await runtime.abort();
          }
        }
        await runtime.resetSession();
        await sendQueue.sendStatus(newSessionStatusText());
        continue;
      }

      if (route.type === "compact") {
        if (activeOp.current) {
          await sendQueue.sendStatus(
            activeOp.current.kind === "compact"
              ? "Already compacting."
              : "Cannot compact while running. Use /cancel first.",
          );
          continue;
        }
        startCompact(route.customInstructions);
        continue;
      }

      if (route.type === "help") {
        logger.info("Handling /help");
        await sendQueue.sendStatus(bridgeHelpText());
        continue;
      }
    } catch (error) {
      logger.error("bridge_error", {
        error: summarizeErrorForLog(error),
      });
      const signalMessage = bridgeErrorSignalMessage(error);
      if (signalMessage) {
        await sendQueue.sendStatus(signalMessage);
      }
      await new Promise((r) => setTimeout(r, args.pollMs));
    }
  }
}

if (import.meta.main) await main();
