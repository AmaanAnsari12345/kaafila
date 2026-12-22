/** Boots the compiled API (dist/) the way main.ts does, for the end-to-end tests. */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
export const fromDist = (file) => require(path.join(dist, file));

/** Set process.env before calling: configuration is read when the app module loads. */
export async function bootApi({ port = 0, origins = ["http://localhost:3000"] } = {}) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the end-to-end tests");
  const { Test } = require("@nestjs/testing");
  const { AppModule } = fromDist("app.module.js");
  const { configureHttp } = fromDist("app.setup.js");
  const { RedisService } = fromDist("shared/redis/redis.service.js");

  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (process.env.SMOKE_REDIS_MOCK === "1") {
    const RedisMock = require("ioredis-mock");
    const mock = Object.create(RedisService.prototype);
    mock.client = new RedisMock();
    mock.create = () => new RedisMock();
    mock.logger = { warn() {}, log() {} };
    builder = builder.overrideProvider(RedisService).useValue(mock);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ rawBody: true, logger: ["error", "warn"] });
  configureHttp(app, origins);
  await app.listen(port);
  const http = app.getHttpServer();
  return { app, http, baseUrl: `http://127.0.0.1:${http.address().port}` };
}
