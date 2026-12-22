import { Global, Module } from "@nestjs/common";
import { AiGateway } from "./ai-gateway.service";

@Global()
@Module({ providers: [AiGateway], exports: [AiGateway] })
export class AiGatewayModule {}
