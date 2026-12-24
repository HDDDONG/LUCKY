'use strict';

function drawPaymentQR(canvas, uri) {
  // Offline QR byte mode, low error correction. Keep the provisioning URI off the network.
  const bytes = new TextEncoder().encode(uri);
  const variants = [
    {version: 7, centers: [6, 22, 38], sizes: [78, 78], check: 20},
    {version: 9, centers: [6, 26, 46], sizes: [116, 116], check: 30},
    {version: 11, centers: [6, 30, 54], sizes: [81, 81, 81, 81], check: 20},
    {version: 15, centers: [6, 26, 48, 70], sizes: [87, 87, 87, 87, 87, 88], check: 22}
  ];
  const capacity = spec => spec.sizes.reduce((sum, n) => sum + n, 0);
  const spec = variants.find(v => bytes.length + (v.version < 10 ? 2 : 3) <= capacity(v));
  if (!spec) throw new RangeError('账号名称过长，无法生成二维码');
  const {version, centers, sizes, check} = spec;
  const data = new Uint8Array(capacity(spec));
  let cursor = 0;
  function write(value, length) {
    for (let bit = length - 1; bit >= 0; bit--) {
      data[cursor >> 3] |= ((value >> bit) & 1) << (7 - (cursor & 7));
      cursor++;
    }
  }
  write(4, 4);
  write(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach(byte => write(byte, 8));
  write(0, 4);
  for (let pad = 0; cursor < data.length * 8; pad++) write(pad % 2 ? 17 : 236, 8);

  // Reed–Solomon parity for each block over GF(256).
  function multiply(a, b) {
    let value = 0;
    while (b) {
      if (b & 1) value ^= a;
      b >>= 1;
      a = (a << 1) ^ ((a & 128) ? 0x11d : 0);
    }
    return value;
  }
  const generator = new Uint8Array(check);
  generator[check - 1] = 1;
  let factor = 1;
  for (let i = 0; i < check; i++) {
    for (let j = 0; j < check; j++) {
      generator[j] = multiply(generator[j], factor) ^ (generator[j + 1] || 0);
    }
    factor = multiply(factor, 2);
  }
  let offset = 0;
  const blocks = sizes.map(size => {
    const block = data.subarray(offset, offset + size);
    offset += size;
    const parity = new Uint8Array(check);
    for (const byte of block) {
      const scale = byte ^ parity[0];
      for (let j = 0; j < check; j++) {
        parity[j] = (parity[j + 1] || 0) ^ multiply(generator[j], scale);
      }
    }
    return {block, parity};
  });
  const words = [];
  for (const part of ['block', 'parity']) {
    for (let i = 0; i < blocks.at(-1)[part].length; i++) {
      for (const group of blocks) if (i < group[part].length) words.push(group[part][i]);
    }
  }

  const width = version * 4 + 17;
  const grid = Array.from({length:width}, () => Array(width).fill(null));
  for (let i = 0; i < width; i++) grid[i][6] = grid[6][i] = i % 2 === 0;
  function target(x, y, radius) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (grid[y + dy]?.[x + dx] === undefined) continue;
        grid[y + dy][x + dx] = radius === 4 ? distance !== 2 && distance !== 4 : distance !== 1;
      }
    }
  }
  target(3, 3, 4);
  target(width - 4, 3, 4);
  target(3, width - 4, 4);
  for (const x of centers) {
    for (const y of centers) {
      if ((x === 6 && (y === 6 || y === width - 7)) || (y === 6 && x === width - 7)) continue;
      target(x, y, 2);
    }
  }
  let remainder = version;
  for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >> 11) * 0x1f25);
  const versionBits = (version << 12) | remainder;
  for (let bit = 0; bit < 18; bit++) {
    const a = width - 11 + bit % 3, b = Math.floor(bit / 3);
    grid[a][b] = grid[b][a] = (versionBits >> bit) & 1;
  }
  // Format bits for level L, mask 0.
  const format = bit => (0x77c4 >> bit) & 1;
  for (let i = 0; i <= 5; i++) grid[i][8] = format(i);
  grid[7][8] = format(6);
  grid[8][8] = format(7);
  grid[8][7] = format(8);
  for (let i = 9; i < 15; i++) grid[8][14 - i] = format(i);
  for (let i = 0; i < 8; i++) grid[8][width - 1 - i] = format(i);
  for (let i = 8; i < 15; i++) grid[width - 15 + i][8] = format(i);
  grid[width - 8][8] = true;
  let bit = 0, upwards = true;
  for (let right = width - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < width; row++) {
      const y = upwards ? width - 1 - row : row;
      for (let x = right; x >= right - 1; x--) {
        if (grid[y][x] !== null) continue;
        const value = (words[bit >> 3] >> (7 - (bit & 7))) & 1;
        grid[y][x] = value ^ Number((x + y) % 2 === 0);
        bit++;
      }
    }
    upwards = !upwards;
  }
  const scale = 6;
  canvas.width = canvas.height = (width + 8) * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#101e32';
  grid.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  }));
}
