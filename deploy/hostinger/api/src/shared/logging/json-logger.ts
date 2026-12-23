import { ConsoleLogger, type LogLevel } from "@nestjs/common";
import { redact } from "./redact";
import { currentRequestId } from "./request-context";

/**
 * Nest logger that writes one JSON object per line (production) or Nest's usual coloured lines
 * (development). Both carry the request ID and go through the redaction rules.
 */
export class AppLogger extends ConsoleLogger {
  constructor(private readonly json: boolean) {
    super();
  }

  protected override printMessages(messages: unknown[], context = "", logLevel: LogLevel = "log", writeStreamType?: "stdout" | "stderr") {
    const safe = messages.map((m) => redact(typeof m === "string" ? m : safeStringify(m)));
    if (!this.json) return super.printMessages(safe, context, logLevel, writeStreamType);
    for (const msg of safe) this.write({ level: logLevel, context: context || undefined, msg }, writeStreamType);
  }

  protected override printStackTrace(stack: string) {
    if (!stack) return;
    if (!this.json) return super.printStackTrace(redact(stack));
    this.write({ level: "error", stack: redact(stack) }, "stderr");
  }

  private write(entry: Record<string, unknown>, stream: "stdout" | "stderr" = "stdout") {
    process[stream].write(`${JSON.stringify({ ts: new Date().toISOString(), requestId: currentRequestId(), ...entry })}\n`);
  }
}

function safeStringify(value: unknown): string {
  if (value instanceof Error) return value.stack ?? value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
