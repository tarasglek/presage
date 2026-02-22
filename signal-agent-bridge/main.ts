import { resolve } from "node:path";

type AgentSessionLike = {
  newSession: () => Promise<boolean>;
  abort: () => Promise<void>;
  prompt: (text: string) => Promise<void>;
  subscribe: (listener: (event: unknown) => void) => () => void;
  getLastAssistantText: () => string | null;
};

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
};

type PresageEvent = {
  schema?: string;
  type?: string;
  event?: string;
  kind?: string;
  direction?: string;
  timestamp?: number;
  text?: string;
  thread?: { kind?: string; uuid?: string; name?: string | null };
};

class Logger {
  constructor(private level: LogLevel) {}

  private enabled(level: LogLevel): boolean {
    return LOG_RANK[level] >= LOG_RANK[this.level];
  }

  private out(level: LogLevel, message: string, meta?: Record<string, unknown>) {
    if (!this.enabled(level)) return;
    const prefix = `[${new Date().toISOString()}] ${level.toUpperCase()}`;
    if (meta) console.log(prefix, message, JSON.stringify(meta));
    else console.log(prefix, message);
  }

  debug(message: string, meta?: Record<string, unknown>) {
    this.out("debug", message, meta);
  }
  info(message: string, meta?: Record<string, unknown>) {
    this.out("info", message, meta);
  }
  warn(message: string, meta?: Record<string, unknown>) {
    this.out("warn", message, meta);
  }
  error(message: string, meta?: Record<string, unknown>) {
    this.out("error", message, meta);
  }
}

function parseLogLevel(value: string | undefined): LogLevel {
  if (!value) return "info";
  if (value === "debug" || value === "info" || value === "warn" || value === "error") return value;
  return "info";
}

function parseArgs(argv: string[]): Args {
  let uuid = "";
  let presage = "";
  let pollMs = 1200;
  let cwd = Deno.cwd();
  let logLevel: LogLevel = "info";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--uuid" && i + 1 < argv.length) uuid = argv[++i];
    else if (arg === "--presage" && i + 1 < argv.length) presage = argv[++i];
    else if (arg === "--poll-ms" && i + 1 < argv.length) pollMs = Number(argv[++i]);
    else if (arg === "--cwd" && i + 1 < argv.length) cwd = resolve(argv[++i]);
    else if (arg === "--log-level" && i + 1 < argv.length) logLevel = parseLogLevel(argv[++i]);
  }

  if (!uuid || !presage) {
    console.error(
      "Usage: deno run -A main.ts --uuid <uuid> --presage <path> [--poll-ms 1200] [--cwd <dir>] [--log-level info]",
    );
    Deno.exit(1);
  }

  return { uuid, presage, pollMs, cwd, logLevel };
}

async function run(command: string, args: string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = new Deno.Command(command, { args, cwd, stdout: "piped", stderr: "piped" }).spawn();
  const [status, stdout, stderr] = await Promise.all([
    child.status,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code: status.code, stdout, stderr };
}

async function sendSignal(args: Args, message: string, log?: Logger): Promise<void> {
  const payload = message.length > 3500 ? `${message.slice(0, 3500)}\n...[truncated]` : message;
  const result = await run(args.presage, ["send", "--uuid", args.uuid, "--message", payload]);
  if (result.code !== 0) {
    log?.warn("Failed sending signal message", { stderr: result.stderr, stdout: result.stdout });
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
  if (normalized === "is typing..." || normalized.endsWith(" is typing...") || normalized === "/ is typing...") {
    return "ignore";
  }
  if (IGNORE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return "ignore";
  }
  return "message";
}

export function incomingFromTarget(line: string, targetUuid: string): { timestamp: number; text: string } | null {
  let parsed: PresageEvent;
  try {
    parsed = JSON.parse(line) as PresageEvent;
  } catch {
    return null;
  }
  if (parsed.schema !== "presage-cli.v1") return null;
  if (parsed.type !== "event" || parsed.event !== "message") return null;
  if (parsed.kind !== "data_message") return null;
  if (parsed.direction !== "received") return null;
  if (parsed.thread?.kind !== "contact" || parsed.thread.uuid !== targetUuid) return null;
  if (!parsed.text || typeof parsed.text !== "string") return null;
  if (typeof parsed.timestamp !== "number") return null;
  const text = parsed.text.trim();
  if (classifyIncomingText(text) !== "message") return null;
  return { timestamp: parsed.timestamp, text };
}

class AgentRuntime {
  private session!: AgentSessionLike;
  private cwd: string;

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  async init() {
    const { createAgentSession } = await import("@mariozechner/pi-coding-agent");
    const created = await createAgentSession({ cwd: this.cwd });
    this.session = created.session as AgentSessionLike;
  }

  async resetSession() {
    await this.session.newSession();
  }

  async abort() {
    await this.session.abort();
  }

  async prompt(text: string, onWorkEvent?: (line: string) => Promise<void>): Promise<string> {
    let unsubscribe: (() => void) | undefined;
    let queue = Promise.resolve();

    if (onWorkEvent) {
      unsubscribe = this.session.subscribe((event: unknown) => {
        const e = event as {
          type?: string;
          toolCallId?: string;
          toolName?: string;
          args?: Record<string, unknown>;
          result?: unknown;
          isError?: boolean;
          assistantMessageEvent?: {
            type?: string;
            toolCall?: { name?: string };
          };
        };

        let line: string | null = null;

        if (e.type === "tool_execution_start") {
          if (e.toolName === "bash" && typeof e.args?.command === "string") {
            line = `tool:bash start command=${e.args.command}`;
          } else {
            const args = e.args ? JSON.stringify(e.args) : "{}";
            line = `tool:${e.toolName ?? "unknown"} start args=${args}`;
          }
        } else if (e.type === "tool_execution_update") {
          line = `tool:${e.toolName ?? "unknown"} update`;
        } else if (e.type === "tool_execution_end") {
          const status = e.isError ? "error" : "ok";
          if (e.toolName === "bash") {
            line = `tool:bash end status=${status}`;
          } else {
            line = `tool:${e.toolName ?? "unknown"} end status=${status}`;
          }
        } else if (e.type === "message_update") {
          const msgEvent = e.assistantMessageEvent;
          if (msgEvent?.type === "thinking_start") line = "thinking:start";
          else if (msgEvent?.type === "toolcall_start") {
            line = `thinking:toolcall ${msgEvent.toolCall?.name ?? "unknown"}`;
          }
        }

        if (!line) return;
        queue = queue.then(() => onWorkEvent(line));
      });
    }

    try {
      await this.session.prompt(text);
      await queue;
    } finally {
      unsubscribe?.();
    }

    const last = this.session.getLastAssistantText();
    return last ?? "(no assistant text)";
  }

  async setCwd(path: string) {
    const next = resolve(this.cwd, path);
    const stat = await Deno.stat(next);
    if (!stat.isDirectory) throw new Error("not a directory");
    this.cwd = next;
    await this.init();
  }

  getCwd() {
    return this.cwd;
  }
}

async function handleCommand(text: string, runtime: AgentRuntime, args: Args, log: Logger): Promise<void> {
  if (text === "/abort") {
    log.info("Handling /abort");
    await runtime.abort();
    await sendSignal(args, "Aborted.", log);
    return;
  }
  if (text === "/new") {
    log.info("Handling /new");
    await runtime.resetSession();
    await sendSignal(args, "Started new session (history cleared).", log);
    return;
  }
  if (text.startsWith("/cd ")) {
    const requested = text.slice(4).trim();
    log.info("Handling /cd", { requested });
    await runtime.setCwd(requested);
    await runtime.resetSession();
    await sendSignal(args, `Changed directory to ${runtime.getCwd()} and reset history.`, log);
    return;
  }
  if (text === "/pwd") {
    log.info("Handling /pwd");
    await sendSignal(args, runtime.getCwd(), log);
    return;
  }

  if (text.startsWith("/ls")) {
    const suffix = text.slice(3).trim();
    const listPath = suffix ? resolve(runtime.getCwd(), suffix) : runtime.getCwd();
    log.info("Handling /ls", { listPath });

    const res = await run("ls", ["-la", listPath], runtime.getCwd());
    await sendSignal(args, (res.stdout || res.stderr || "(no output)").trim(), log);
    await runtime.resetSession();
    await sendSignal(args, "History reset after /ls.", log);
    return;
  }

  log.info("Handling prompt", { preview: text.slice(0, 80) });
  const reply = await runtime.prompt(text, async (workLine) => {
    await sendSignal(args, workLine, log);
  });
  await sendSignal(args, reply, log);
}

async function syncLines(presage: string): Promise<string[]> {
  const result = await run(presage, ["--json", "sync", "-q"]);
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || "presage sync failed");
  return result.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
}

async function main() {
  const args = parseArgs(Deno.args);
  const log = new Logger(args.logLevel);
  log.info("Starting signal bridge", { uuid: args.uuid, presage: args.presage, cwd: args.cwd, pollMs: args.pollMs });

  const runtime = new AgentRuntime(args.cwd);
  await runtime.init();

  const seen = new Set<number>();
  while (true) {
    try {
      log.debug("Sync cycle start");
      const lines = await syncLines(args.presage);
      let accepted = 0;
      for (const line of lines) {
        const msg = incomingFromTarget(line, args.uuid);
        if (!msg) continue;
        if (seen.has(msg.timestamp)) {
          log.debug("Skipping duplicate message", { timestamp: msg.timestamp });
          continue;
        }
        seen.add(msg.timestamp);
        accepted++;
        log.info("Accepted incoming message", { timestamp: msg.timestamp, textPreview: msg.text.slice(0, 80) });
        await handleCommand(msg.text, runtime, args, log);
      }
      log.debug("Sync cycle end", { lines: lines.length, accepted });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error("Bridge loop error", { message });
      await sendSignal(args, `Bridge error: ${message}`, log);
    }
    await new Promise((r) => setTimeout(r, args.pollMs));
  }
}

if (import.meta.main) await main();
