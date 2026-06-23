/**
 * KTX2 container constants (Khronos KTX2 spec) and the Khronos Data Format
 * Descriptor (DFD) values we need to author a valid, spec-clean uncompressed
 * KTX2 file by hand.
 */

/** « K T X   2 0 » \r \n \x1A \n */
export const KTX2_IDENTIFIER = new Uint8Array([
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
]);

// Vulkan formats we may emit.
export const VK_FORMAT_UNDEFINED = 0;
export const VK_FORMAT_R8G8B8A8_UNORM = 37;
export const VK_FORMAT_R8G8B8A8_SRGB = 43;

// Supercompression schemes.
export const KTX_SS_NONE = 0;
export const KTX_SS_BASISLZ = 1;
export const KTX_SS_ZSTD = 2;

// Khronos Data Format descriptor enums.
export const KHR_DF_VENDORID_KHRONOS = 0;
export const KHR_DF_KHR_DESCRIPTORTYPE_BASICFORMAT = 0;
export const KHR_DF_VERSIONNUMBER_1_3 = 2;
export const KHR_DF_MODEL_RGBSDA = 1;
export const KHR_DF_PRIMARIES_BT709 = 1;
export const KHR_DF_TRANSFER_LINEAR = 1;
export const KHR_DF_TRANSFER_SRGB = 2;
export const KHR_DF_FLAG_ALPHA_STRAIGHT = 0;
export const KHR_DF_FLAG_ALPHA_PREMULTIPLIED = 1;

// RGBSDA channel ids.
export const KHR_DF_CHANNEL_RGBSDA_RED = 0;
export const KHR_DF_CHANNEL_RGBSDA_GREEN = 1;
export const KHR_DF_CHANNEL_RGBSDA_BLUE = 2;
export const KHR_DF_CHANNEL_RGBSDA_ALPHA = 15;
/** Qualifier bit marking a channel as linearly encoded (used for alpha in sRGB). */
export const KHR_DF_SAMPLE_DATATYPE_LINEAR = 0x40;

export function align(value: number, alignment: number): number {
  const rem = value % alignment;
  return rem === 0 ? value : value + (alignment - rem);
}
