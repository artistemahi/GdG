// hash.js
// Compute simple aHash (average hash) 8x8 => 64-bit hash returned as hex string

import sharp from "sharp";

/**
 * Compute aHash (8x8 average hash) from image Buffer
 * returns 16-byte hex string (64 bits)
 */
export async function getImageHash(buffer) {
  // Resize to 8x8 grayscale and get raw pixel values
  const { data, info } = await sharp(buffer)
    .resize(8, 8, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // data is 64 bytes (0-255)
  const vals = Array.from(data);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;

  // build 64-bit bitstring
  let bits = "";
  for (let v of vals) bits += v > avg ? "1" : "0";

  // convert bits to hex (pad to 16 hex chars)
  const hex = parseInt(bits, 2).toString(16).padStart(16, "0");
  return hex;
}

/**
 * Compute Hamming distance between two hex hashes
 */
export function hammingDistanceHex(h1, h2) {
  // convert to BigInt to XOR
  const a = BigInt("0x" + h1);
  const b = BigInt("0x" + h2);
  let x = a ^ b;

  // count bits
  let dist = 0;
  while (x) {
    dist += Number(x & 1n);
    x = x >> 1n;
  }
  return dist;
}

/**
 * Convert hamming distance (0..64) to similarity percentage (0..100)
 */
export function similarityFromHamming(dist) {
  return Math.round(((64 - dist) / 64) * 10000) / 100; // two decimals
}
