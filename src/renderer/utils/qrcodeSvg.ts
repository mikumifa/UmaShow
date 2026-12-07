/* eslint-disable no-bitwise */
/**
 * Compact ISO/IEC 18004 Byte-mode QR code encoder (Error Correction Level L,
 * Versions 1–10, up to 271 UTF-8 bytes) producing an inline SVG data matrix.
 * Zero runtime dependencies; suitable for Bilibili Passport login URLs.
 */

type VersionSpec = {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: Array<{ count: number; dataCw: number }>;
  alignments: number[];
};

const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: [{ count: 1, dataCw: 19 }], alignments: [] },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: [{ count: 1, dataCw: 34 }], alignments: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: [{ count: 1, dataCw: 55 }], alignments: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: [{ count: 1, dataCw: 80 }], alignments: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: [{ count: 1, dataCw: 108 }], alignments: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: [{ count: 2, dataCw: 68 }], alignments: [6, 34] },
  { version: 7, size: 45, dataCodewords: 156, ecPerBlock: 20, blocks: [{ count: 2, dataCw: 78 }], alignments: [6, 22, 38] },
  { version: 8, size: 49, dataCodewords: 194, ecPerBlock: 24, blocks: [{ count: 2, dataCw: 97 }], alignments: [6, 24, 42] },
  { version: 9, size: 53, dataCodewords: 232, ecPerBlock: 30, blocks: [{ count: 2, dataCw: 116 }], alignments: [6, 26, 46] },
  {
    version: 10,
    size: 57,
    dataCodewords: 274,
    ecPerBlock: 18,
    blocks: [
      { count: 2, dataCw: 68 },
      { count: 2, dataCw: 69 },
    ],
    alignments: [6, 28, 50],
  },
];

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function chooseVersion(byteLength: number): VersionSpec {
  for (let i = 0; i < VERSION_SPECS.length; i += 1) {
    const spec = VERSION_SPECS[i];
    const countBits = spec.version <= 9 ? 8 : 16;
    const capacityBytes = Math.floor(
      (spec.dataCodewords * 8 - 4 - countBits) / 8,
    );
    if (byteLength <= capacityBytes) return spec;
  }
  throw new Error('二维码内容过长');
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };
  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }
  const totalBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords = new Uint8Array(spec.dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bits[i + b];
    codewords[idx] = byte;
    idx += 1;
  }
  const padBytes = [0xec, 0x11];
  let padIndex = 0;
  while (idx < spec.dataCodewords) {
    codewords[idx] = padBytes[padIndex];
    idx += 1;
    padIndex ^= 1;
  }
  return codewords;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  spec.blocks.forEach((group) => {
    for (let i = 0; i < group.count; i += 1) {
      const slice = data.slice(offset, offset + group.dataCw);
      offset += group.dataCw;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  });
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const result: number[] = [];
  for (let i = 0; i < maxDataLen; i += 1) {
    dataBlocks.forEach((block) => {
      if (i < block.length) result.push(block[i]);
    });
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    ecBlocks.forEach((block) => result.push(block[i]));
  }
  return new Uint8Array(result);
}

function formatBitsL(mask: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function versionBits(version: number): number {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: boolean[][]): number {
  const n = grid.length;
  let penalty = 0;
  // Rule 1: runs of 5+
  for (let r = 0; r < n; r += 1) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark balance
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) dark += 1;
    }
  }
  const ratio = (dark * 100) / (n * n);
  penalty += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return penalty;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseVersion(bytes.length);
  const { size } = spec;
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const finalCodewords = interleaveCodewords(dataCodewords, spec);

  const isFunction = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const baseGrid = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  const setFunction = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    isFunction[r][c] = true;
    baseGrid[r][c] = dark;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunction(top + dr, left + dc, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const { alignments } = spec;
  for (let i = 0; i < alignments.length; i += 1) {
    for (let j = 0; j < alignments.length; j += 1) {
      const r = alignments[i];
      const c = alignments[j];
      if (isFunction[r][c]) {
        // Skip overlaps with finder patterns
      } else {
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            setFunction(
              r + dr,
              c + dc,
              Math.max(Math.abs(dr), Math.abs(dc)) !== 1,
            );
          }
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunction(8, i, false);
      setFunction(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunction(8, size - 1 - i, false);
    setFunction(size - 1 - i, 8, false);
  }
  setFunction(size - 8, 8, true);

  // Version info for >= 7
  if (spec.version >= 7) {
    const bits = versionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, dark);
      setFunction(b, a, dark);
    }
  }

  // Place data bits
  const allBits: boolean[] = [];
  for (let i = 0; i < finalCodewords.length; i += 1) {
    const byte = finalCodewords[i];
    for (let b = 7; b >= 0; b -= 1) {
      allBits.push(((byte >>> b) & 1) === 1);
    }
  }

  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let colOffset = 0; colOffset < 2; colOffset += 1) {
        const col = right - colOffset;
        if (!isFunction[row][col]) {
          baseGrid[row][col] =
            bitIndex < allBits.length ? allBits[bitIndex] : false;
          bitIndex += 1;
        }
      }
    }
    upward = !upward;
  }

  let bestGrid = baseGrid;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row, r) =>
      row.map((val, c) =>
        isFunction[r][c] ? val : maskCondition(mask, r, c) ? !val : val,
      ),
    );
    const fmt = formatBitsL(mask);
    for (let i = 0; i <= 5; i += 1) {
      const dark = ((fmt >>> i) & 1) === 1;
      candidate[8][i] = dark;
      candidate[size - 1 - i][8] = dark;
    }
    candidate[8][7] = ((fmt >>> 6) & 1) === 1;
    candidate[8][8] = ((fmt >>> 7) & 1) === 1;
    candidate[7][8] = ((fmt >>> 8) & 1) === 1;
    for (let i = 9; i < 15; i += 1) {
      const dark = ((fmt >>> i) & 1) === 1;
      candidate[14 - i][8] = dark;
      candidate[8][size - 15 + i] = dark;
    }
    candidate[8][size - 8] = ((fmt >>> 7) & 1) === 1;
    candidate[size - 7][8] = ((fmt >>> 6) & 1) === 1;
    candidate[size - 8][8] = true;

    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  return bestGrid;
}

export function qrSvgPath(text: string, quietZone = 3): {
  viewBox: string;
  path: string;
} {
  const matrix = generateQrMatrix(text);
  const size = matrix.length;
  const total = size + quietZone * 2;
  const parts: string[] = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return {
    viewBox: `0 0 ${total} ${total}`,
    path: parts.join(''),
  };
}
