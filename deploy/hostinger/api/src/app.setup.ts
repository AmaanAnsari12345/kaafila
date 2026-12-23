import { ValidationPipe } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { HttpErrorFilter, requestLogging } from "./shared/logging/http-logging";
import { REQUEST_ID_HEADER } from "./shared/logging/request-context";

/** HTTP behaviour shared by the real server and the smoke test, so tests exercise what ships. */
export function configureHttp(app: NestExpressApplication, origins: string[]) {
  app.set("trust proxy", 1);
  app.use(requestLogging);
  app.enableCors({ origin: origins, credentials: true, exposedHeaders: [REQUEST_ID_HEADER] });
  app.useBodyParser("json", { limit: "1mb" });
  app.setGlobalPrefix("v1");
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new HttpErrorFilter());
}
