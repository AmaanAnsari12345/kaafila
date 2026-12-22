import { BadRequestException, Body, Controller, Get, Module, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Transform } from "class-transformer";
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from "class-validator";
import { DTC_PATTERN, SCAN_KINDS, type ScanKind } from "@kaafila/shared";
import type { AuthenticatedUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";
import { FlagsService } from "../core/flags.service";
import { AiGateway } from "./ai-gateway.service";
import { MAX_PHOTO_BYTES, type UploadedPhoto } from "./image";
import { MechanicService } from "./mechanic.service";
import { ScanService } from "./scan.service";
import { TripService } from "./trip.service";

/** Accepts "P0301, P0420" from a form field or an array from JSON. */
const codes = ({ value }: { value: unknown }) => (typeof value === "string" ? value.split(/[\s,;]+/).filter(Boolean).map((c) => c.toUpperCase()) : value);

class MechanicDto {
  @IsOptional() @IsString() @MaxLength(40) vehicleId?: string;
  @IsOptional() @IsString() @MaxLength(1500) symptoms?: string;
  @IsOptional() @Transform(codes) @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @Matches(DTC_PATTERN, { each: true, message: "Fault codes look like P0301" }) dtcs?: string[];
}

class ScanDto {
  @IsIn(SCAN_KINDS as unknown as string[]) kind!: ScanKind;
  @IsOptional() @IsString() @MaxLength(40) vehicleId?: string;
}

class TripDto {
  @IsString() @Length(3, 600) text!: string;
  @IsInt() @Min(-720) @Max(840) utcOffsetMinutes!: number;
  @IsOptional() @IsLatitude() lat?: number;
  @IsOptional() @IsLongitude() lng?: number;
}

// Runs after the sign-in guard, so only signed-in people can send a large body. Kept in memory only.
const photoUpload = () => FileInterceptor("photo", { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 10 } });

@ApiTags("ai")
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller("ai")
export class AiController {
  constructor(
    private readonly flags: FlagsService,
    private readonly gateway: AiGateway,
    private readonly mechanic: MechanicService,
    private readonly scanner: ScanService,
    private readonly trips: TripService
  ) {}

  /** How many AI answers are left this month. */
  @Get("quota")
  quota(@CurrentUser() user: AuthenticatedUser) {
    return this.gateway.quota(user.id);
  }

  @Post("mechanic")
  @ApiConsumes("multipart/form-data", "application/json")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(photoUpload())
  async diagnose(@CurrentUser() user: AuthenticatedUser, @Body() dto: MechanicDto, @UploadedFile() photo?: UploadedPhoto) {
    await this.flags.require("ai_mechanic", user.id);
    const symptoms = dto.symptoms?.trim() ?? "";
    if (!symptoms && !dto.dtcs?.length && !photo) throw new BadRequestException("Describe the problem, add a fault code or add a photo");
    return this.mechanic.diagnose(user.id, { vehicleId: dto.vehicleId, symptoms, dtcs: dto.dtcs ?? [], photo });
  }

  @Post("scan")
  @ApiConsumes("multipart/form-data")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(photoUpload())
  async scan(@CurrentUser() user: AuthenticatedUser, @Body() dto: ScanDto, @UploadedFile() photo?: UploadedPhoto) {
    await this.flags.require("smart_scan", user.id);
    if (!photo) throw new BadRequestException("Add a photo");
    return this.scanner.scan(user.id, dto.kind, photo, dto.vehicleId);
  }

  @Post("trip")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async trip(@CurrentUser() user: AuthenticatedUser, @Body() dto: TripDto) {
    await this.flags.require("trip_architect", user.id);
    const position = dto.lat !== undefined && dto.lng !== undefined ? { lat: dto.lat, lng: dto.lng } : undefined;
    return this.trips.plan(user.id, { text: dto.text.trim(), utcOffsetMinutes: dto.utcOffsetMinutes, position });
  }
}

@Module({
  controllers: [AiController],
  providers: [MechanicService, ScanService, TripService]
})
export class AiModule {}
