// Canvas encoders can label a PNG as 96 dpi. A pHYs chunk sets its physical
// print size without resampling the pixels or recompressing the photographs.
function densityChunk(dpi: number) {
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9); // Nine data bytes after the four-byte chunk type.
  chunk.set([112, 72, 89, 115], 4); // pHYs
  const perMeter = Math.round(dpi / 0.0254);
  view.setUint32(8, perMeter);
  view.setUint32(12, perMeter);
  chunk[16] = 1; // Metres.

  // PNG CRC-32 includes the type and payload.
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  view.setUint32(17, ~crc);
  return chunk;
}

export async function printBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not save the print. Please try again."));
    }, "image/png");
  });

  // Replace the original density if present, or insert it before the image data.
  const view = new DataView(await png.arrayBuffer());
  for (let start = 8; start + 12 <= view.byteLength; ) {
    const end = start + 12 + view.getUint32(start);
    const type = view.getUint32(start + 4);
    const density = type === 0x70485973; // pHYs
    if (density || type === 0x49444154 /* IDAT */) {
      return new Blob([png.slice(0, start), densityChunk(300), png.slice(density ? end : start)], {
        type: "image/png",
      });
    }
    start = end;
  }
  throw new Error("The browser did not produce a valid PNG.");
}
