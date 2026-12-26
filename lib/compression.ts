/**
 * Gzip compression utilities using native CompressionStream/DecompressionStream.
 * Supported in modern browsers (Chrome 103+, Safari 16+, Firefox 113+)
 * and Node.js 18+.
 */

export const MAX_COMPRESSED_SIZE = 4 * 1024 * 1024; // 4MB

/**
 * Compresses a ReadableStream using Gzip.
 */
export function compressStream(stream: ReadableStream): ReadableStream {
  return stream.pipeThrough(new CompressionStream("gzip"));
}

/**
 * Decompresses a ReadableStream using Gzip.
 */
export function decompressStream(stream: ReadableStream): ReadableStream {
  return stream.pipeThrough(new DecompressionStream("gzip"));
}

export class BodyTooLargeError extends Error {}

/** Reads a whole stream into memory, stopping as soon as it goes over the limit. */
export async function readWithLimit(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError(`Body is over ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Checks if a Request is gzipped based on headers.
 */
export function isCompressed(request: Request): boolean {
  return request.headers.get("content-encoding") === "gzip";
}

/**
 * Compresses a Blob/File/String into a Gzip Blob.
 */
export async function compressToBlob(data: Blob | string): Promise<Blob> {
  const stream = (typeof data === "string" ? new Blob([data]) : data).stream();
  const compressedStream = compressStream(stream);
  const response = new Response(compressedStream);
  return await response.blob();
}
