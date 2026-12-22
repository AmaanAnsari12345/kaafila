import { Global, Module } from "@nestjs/common";
import { ConvoyAccessService } from "./convoy-access.service";
import { EntitlementsService } from "./entitlements.service";
import { FlagsService } from "./flags.service";
import { RealtimeBus } from "./realtime-bus.service";

@Global()
@Module({
  providers: [ConvoyAccessService, EntitlementsService, FlagsService, RealtimeBus],
  exports: [ConvoyAccessService, EntitlementsService, FlagsService, RealtimeBus]
})
export class CoreModule {}
