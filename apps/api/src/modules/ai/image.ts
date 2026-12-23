import { BadRequestException } from "@nestjs/common";
import type Anthropic from "@anthropic-ai/sdk";

/** What multer's memory storage hands over. */
export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

type MediaType = "image/jpeg" | "image/png" | "image/webp";

/** Decides the type from the file's first bytes; the name and type the client sent are ignored. */
export function sniffImage(b: Buffer): MediaType | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** The photo goes to the model for this one request and is not stored. */
export function imageBlock(photo: UploadedPhoto): Anthropic.Beta.BetaImageBlockParam {
  const type = sniffImage(photo.buffer);
  if (!type) throw new BadRequestException("Use a JPEG, PNG or WebP photo");
  return { type: "image", source: { type: "base64", media_type: type, data: photo.buffer.toString("base64") } };
}
