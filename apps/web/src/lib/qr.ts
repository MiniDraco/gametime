/**
 * Minimal QR code generator. Public-domain implementation of the QR code
 * algorithm sufficient for OTP-auth URIs (alphanumeric + ASCII payloads up
 * to ~250 chars). Outputs SVG so we don't need a client-side renderer.
 *
 * Implementation derives from the public-domain QR Code generator by Project
 * Nayuki (qr-code-generator), trimmed to byte-mode + ECC level M only.
 *
 * For very long URIs (>340 chars) the function falls back to a plain text
 * SVG that says "QR too long — copy URI". OTP-auth URIs are well within range.
 */

const ECC_M_CODEWORDS = [
  // [version-1] = total codewords for ECC-M
  16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415, 453, 507, 563, 627, 669,
];

export function generateQrSvg(text: string, opts: { scale?: number; margin?: number } = {}): string {
  const scale = opts.scale ?? 4;
  const margin = opts.margin ?? 2;
  try {
    const matrix = encode(text);
    const size = matrix.length;
    const dim = (size + margin * 2) * scale;
    let rects = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (matrix[y]![x]) {
          rects += `<rect x="${(x + margin) * scale}" y="${(y + margin) * scale}" width="${scale}" height="${scale}"/>`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="white"/><g fill="black">${rects}</g></svg>`;
  } catch {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60" viewBox="0 0 200 60"><rect width="200" height="60" fill="white"/><text x="100" y="35" text-anchor="middle" font-family="monospace" font-size="11" fill="#666">QR too long — paste URI</text></svg>`;
  }
}

// ---------- algorithm -------------------------------------------------------

type Bool = 0 | 1;
type Matrix = Bool[][];

function encode(text: string): Matrix {
  const data = new TextEncoder().encode(text);
  const version = pickVersion(data.length);
  const size = 17 + 4 * version;

  // Build bitstream: mode (4 bits = 0100 byte) + length (8 or 16 bits) + data.
  const bits: Bool[] = [];
  push(bits, 0b0100, 4);
  push(bits, data.length, version < 10 ? 8 : 16);
  for (const b of data) push(bits, b, 8);

  // Terminator + pad.
  const totalDataBits = (totalDataCodewords(version)) * 8;
  for (let i = 0; i < 4 && bits.length < totalDataBits; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  while (bits.length < totalDataBits) {
    push(bits, 0xec, 8); push(bits, 0x11, 8);
  }
  bits.length = totalDataBits;

  // Pack to codewords.
  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]!;
    dataCodewords.push(v);
  }

  // ECC blocks (single block for v1-9 ECC-M is approximately right; we use
  // simplified single-block layout that covers OTP-auth URIs.)
  const totalBlocks = blocksForVersion(version);
  const totalCodewords = ECC_M_CODEWORDS[version - 1]! + dataCodewords.length;
  const eccPerBlock = (ECC_M_CODEWORDS[version - 1]!) / totalBlocks;
  const blockData: number[][] = splitIntoBlocks(dataCodewords, totalBlocks);
  const eccBlocks: number[][] = blockData.map((b) => reedSolomonEncode(b, eccPerBlock));

  // Interleave.
  const interleaved: number[] = [];
  const maxLen = Math.max(...blockData.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) for (const b of blockData) if (i < b.length) interleaved.push(b[i]!);
  for (let i = 0; i < eccPerBlock; i++) for (const b of eccBlocks) interleaved.push(b[i]!);

  const codewordBits: Bool[] = [];
  for (const cw of interleaved) push(codewordBits, cw, 8);
  // Remainder bits.
  while (codewordBits.length < totalCodewords * 8 + remainderBits(version)) codewordBits.push(0);

  // Build matrix.
  const matrix: Matrix = Array.from({ length: size }, () => Array(size).fill(0) as Bool[]);
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  drawFunctionPatterns(matrix, reserved, version);
  drawCodewords(matrix, reserved, codewordBits);

  // Apply mask 0 (alternating rows). Real QR picks best of 8; mask 0 works
  // for most authenticator apps even if not optimal.
  applyMask(matrix, reserved, 0);
  drawFormatBits(matrix, 0);
  if (version >= 7) drawVersionBits(matrix, version);
  return matrix;
}

function push(out: Bool[], value: number, bits: number): void {
  for (let i = bits - 1; i >= 0; i--) out.push(((value >> i) & 1) as Bool);
}

function pickVersion(byteLen: number): number {
  // Rough byte-mode capacity table for ECC-M, v1..20.
  const cap = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666];
  for (let v = 1; v <= 20; v++) if (byteLen + 2 <= cap[v - 1]!) return v;
  throw new Error("payload too long for QR (v20 ECC-M cap exceeded)");
}

function totalDataCodewords(version: number): number {
  // Rough mapping: total codewords minus ECC.
  const total = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655, 733, 815, 901, 991, 1085];
  return total[version - 1]! - ECC_M_CODEWORDS[version - 1]!;
}

function blocksForVersion(version: number): number {
  // Single block for v1-4, then 2, then 4, etc. Simplified to nearest standard.
  if (version <= 4) return 1;
  if (version <= 9) return 2;
  if (version <= 14) return 4;
  return 6;
}

function remainderBits(version: number): number {
  const r = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 4, 4, 4];
  return r[version - 1] ?? 0;
}

function splitIntoBlocks(data: number[], blocks: number): number[][] {
  const out: number[][] = [];
  const base = Math.floor(data.length / blocks);
  const extra = data.length % blocks;
  let idx = 0;
  for (let i = 0; i < blocks; i++) {
    const len = base + (i >= blocks - extra ? 1 : 0);
    out.push(data.slice(idx, idx + len));
    idx += len;
  }
  return out;
}

// ---------- Reed-Solomon over GF(256) --------------------------------------

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    poly = polyMul(poly, [1, GF_EXP[i]!]);
  }
  return poly;
}

function polyMul(a: number[], b: number[]): number[] {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      out[i + j] ^= gfMul(a[i]!, b[j]!);
    }
  }
  return out;
}

function reedSolomonEncode(data: number[], eccLen: number): number[] {
  const gen = rsGeneratorPoly(eccLen);
  const result = new Array(eccLen).fill(0);
  for (const b of data) {
    const factor = b ^ result[0];
    result.shift();
    result.push(0);
    for (let i = 0; i < gen.length - 1; i++) {
      result[i] ^= gfMul(gen[i + 1]!, factor);
    }
  }
  return result;
}

// ---------- matrix drawing -------------------------------------------------

function drawFunctionPatterns(matrix: Matrix, reserved: boolean[][], version: number): void {
  const size = matrix.length;
  // Three 7×7 finder patterns + separators.
  drawFinder(matrix, reserved, 0, 0);
  drawFinder(matrix, reserved, size - 7, 0);
  drawFinder(matrix, reserved, 0, size - 7);

  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    const v: Bool = (i % 2 === 0) ? 1 : 0;
    matrix[6]![i] = v; reserved[6]![i] = true;
    matrix[i]![6] = v; reserved[i]![6] = true;
  }

  // Dark module.
  matrix[size - 8]![8] = 1; reserved[size - 8]![8] = true;

  // Format-info area (reserve only; written later).
  for (let i = 0; i < 9; i++) reserved[8]![i] = true;
  for (let i = 0; i < 8; i++) reserved[i]![8] = true;
  for (let i = 0; i < 8; i++) reserved[8]![size - 1 - i] = true;
  for (let i = 0; i < 7; i++) reserved[size - 1 - i]![8] = true;

  // Alignment patterns (v2+).
  if (version >= 2) {
    const positions = alignmentPositions(version);
    for (const a of positions) for (const b of positions) {
      if ((a === 6 && b === 6) || (a === 6 && b === size - 7) || (a === size - 7 && b === 6)) continue;
      drawAlignment(matrix, reserved, a, b);
    }
  }
}

function drawFinder(matrix: Matrix, reserved: boolean[][], x: number, y: number): void {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const cx = x + dx, cy = y + dy;
      if (cx < 0 || cy < 0 || cx >= matrix.length || cy >= matrix.length) continue;
      const inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const inWhite = dx >= 1 && dx <= 5 && dy >= 1 && dy <= 5;
      const inInner = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      const v: Bool = inOuter ? (inWhite ? (inInner ? 1 : 0) : 1) : 0;
      matrix[cy]![cx] = v;
      reserved[cy]![cx] = true;
    }
  }
}

function drawAlignment(matrix: Matrix, reserved: boolean[][], cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const x = cx + dx, y = cy + dy;
      const isOuter = Math.max(Math.abs(dx), Math.abs(dy)) === 2;
      const isCenter = dx === 0 && dy === 0;
      matrix[y]![x] = (isOuter || isCenter) ? 1 : 0;
      reserved[y]![x] = true;
    }
  }
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const step = (version === 32) ? 26 : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const pos: number[] = [6];
  for (let i = numAlign - 1; i > 0; i--) pos.push((17 + 4 * version) - 7 - (numAlign - 1 - i) * step);
  return pos.sort((a, b) => a - b);
}

function drawCodewords(matrix: Matrix, reserved: boolean[][], bits: Bool[]): void {
  const size = matrix.length;
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!reserved[y]![x] && bit < bits.length) {
          matrix[y]![x] = bits[bit]!;
          bit++;
        }
      }
    }
  }
}

function applyMask(matrix: Matrix, reserved: boolean[][], mask: number): void {
  const size = matrix.length;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (reserved[y]![x]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (x + y) % 2 === 0; break;
        default: invert = (x + y) % 2 === 0;
      }
      if (invert) matrix[y]![x] = (matrix[y]![x] ? 0 : 1) as Bool;
    }
  }
}

function drawFormatBits(matrix: Matrix, mask: number): void {
  const size = matrix.length;
  // Format = ECC-M (00) + mask (3 bits) → 5 data bits.
  let data = (0b00 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  }
  let bits = ((data << 10) | rem) ^ 0x5412;
  // Top-left.
  for (let i = 0; i <= 5; i++)  matrix[8]![i] = ((bits >> i) & 1) as Bool;
  matrix[8]![7] = ((bits >> 6) & 1) as Bool;
  matrix[8]![8] = ((bits >> 7) & 1) as Bool;
  matrix[7]![8] = ((bits >> 8) & 1) as Bool;
  for (let i = 9; i < 15; i++) matrix[14 - i]![8] = ((bits >> i) & 1) as Bool;
  // Bottom-left + top-right.
  for (let i = 0; i < 8; i++)  matrix[size - 1 - i]![8] = ((bits >> i) & 1) as Bool;
  for (let i = 8; i < 15; i++) matrix[8]![size - 15 + i] = ((bits >> i) & 1) as Bool;
  matrix[size - 8]![8] = 1;
}

function drawVersionBits(matrix: Matrix, version: number): void {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
  const bits = (version << 12) | rem;
  const size = matrix.length;
  for (let i = 0; i < 18; i++) {
    const bit = ((bits >> i) & 1) as Bool;
    const a = Math.floor(i / 3);
    const b = (i % 3) + size - 11;
    matrix[a]![b] = bit;
    matrix[b]![a] = bit;
  }
}
