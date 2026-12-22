import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { currentRequestId, REQUEST_ID_HEADER, requestIdFrom, runWithRequestId } from "./request-context";

type Req = IncomingMessage & { route?: { path?: string } };

const log = new Logger("Http");

/**
 * Gives every request an ID (sent back as x-request-id) and logs one line when it ends.
 * The route pattern is logged, not the URL: URLs carry share tokens, ids and coordinates.
 */
export function requestLogging(req: Req, res: ServerResponse, next: () => void) {
  const requestId = requestIdFrom(req.headers[REQUEST_ID_HEADER]);
  res.setHeader(REQUEST_ID_HEADER, requestId);
  const started = process.hrtime.bigint();
  runWithRequestId(requestId, () => {
    res.once("close", () => {
      const route = req.route?.path ?? "(no route)";
      if (route.startsWith("/v1/health")) return;
      const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
      const line = `${req.method} ${route} ${res.writableFinished ? res.statusCode : "aborted"} ${ms}ms`;
      runWithRequestId(requestId, () => (res.statusCode >= 500 ? log.warn(line) : log.log(line)));
    });
    next();
  });
}

/** Same bodies as Nest's default filter plus the request ID, so people can quote it in a report. */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger("Unhandled");

  catch(err: unknown, host: ArgumentsHost) {
    if (host.getType() !== "http") throw err;
    const res = host.switchToHttp().getResponse<ServerResponse & { status(code: number): { json(body: unknown): void } }>();
    const requestId = currentRequestId();
    const known = err instanceof HttpException;
    // body-parser and multer raise plain errors that already carry a 4xx status.
    const plain = (err as { status?: unknown; statusCode?: unknown } | null) ?? {};
    const plainStatus = Number(plain.status ?? plain.statusCode);
    const status = known ? err.getStatus() : plainStatus >= 400 && plainStatus < 500 ? plainStatus : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= 500 && !known) this.logger.error((err as Error)?.message ?? String(err), (err as Error)?.stack);
    if (res.headersSent) {
      res.end();
      return;
    }
    const base = known ? err.getResponse() : { statusCode: status, message: status >= 500 ? "Internal server error" : (err as Error).message };
    const body = typeof base === "string" ? { statusCode: status, message: base } : base;
    res.status(status).json({ ...body, requestId });
  }
}
