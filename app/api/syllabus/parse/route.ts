import "@/lib/polyfills";
import mime from "mime";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getGroqModel } from "@/lib/groq-syllabus";
import { parseDocumentToMarkdown } from "@/lib/llamaparse";
import { extractGrading } from "@/lib/syllabus/extract";
import { PROMPT_VERSION } from "@/lib/syllabus/prompt";
import {
  DAILY_PARSES,
  cachedParse,
  giveBackParse,
  hasParseLeft,
  parseCacheKey,
  saveParse,
  takeParse,
} from "@/lib/syllabus/parse-store";
import { isCompressed, decompressStream } from "@/lib/compression";
import type { SyllabusParseResponse } from "@/lib/syllabus-api";

// Configuration constants
const MAX_ATTEMPTS = 2;
const LLM_TIMEOUT_MS = 15000; // 15 seconds for LlamaParse (PDF or other docs)
// The model reasons before it answers, and a malformed answer gets one repair round.
const GROQ_TIMEOUT_MS = 30000;

const LIMIT_REACHED = `Daily limit reached. You can parse ${DAILY_PARSES} new syllabi a day; ones already parsed are free.`;

function unavailable(e: unknown) {
  console.error("Syllabus parse store failed:", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "Syllabus import is unavailable right now. Try again soon." }, { status: 503 });
}

/** Helper to enforce timeout on a promise */
function withTimeout<T>(promise: Promise<T>, ms: number, name: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${name} timed out after ${ms}ms`));
    }, ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export const maxDuration = 100;

/** Common syllabus uploads supported by LlamaParse (extension-based). */
const ALLOWED_EXT = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".txt",
  ".ppt",
  ".pptx",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".html",
  ".htm",
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function getExtension(filename: string): string {
  const i = filename.lastIndexOf(".");
  return i >= 0 ? filename.slice(i).toLowerCase() : "";
}

function resolveMime(file: File): string {
  if (file.type && file.type !== "application/octet-stream") {
    return file.type;
  }
  const fromName = file.name ? mime.getType(file.name) : null;
  return fromName ?? "application/octet-stream";
}

export async function POST(request: Request) {
  if (!process.env.GROQ_API_KEY) {
    return NextResponse.json(
      { error: "Server is not configured with GROQ_API_KEY." },
      { status: 503 },
    );
  }

  const adminTokenHeader = request.headers.get("x-admin-token");
  const serverAdminToken = process.env.ADMIN_TOKEN;
  const isAdmin = serverAdminToken && adminTokenHeader === serverAdminToken;

  const { userId } = await auth();

  if (!isAdmin && !userId) {
    return NextResponse.json(
      { error: "Unauthorized. Please sign in to parse syllabi." },
      { status: 401 },
    );
  }

  let currentRequest = request;
  if (isCompressed(request) && request.body) {
    try {
      // Read all compressed data into memory first
      const buf = await request.arrayBuffer();
      
      // Decompress fully before parsing form data to avoid streaming hangups in Node.js
      const compressedStream = new Blob([buf]).stream();
      const decompressedStream = decompressStream(compressedStream);
      const decompressedResponse = new Response(decompressedStream);
      const decompressedBuffer = await decompressedResponse.arrayBuffer();
      
      currentRequest = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: decompressedBuffer,
      });
    } catch (e) {
      console.error("Decompression failed:", e);
      return NextResponse.json({ error: "Failed to decompress body." }, { status: 400 });
    }
  }

  let form: FormData;
  try {
    form = await currentRequest.formData();
  } catch (e) {
    console.error("Form parse failed:", e);
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const textField = form.get("text");
  const fileField = form.get("file");

  let markdown: string;

  if (fileField instanceof File && fileField.size > 0) {
    if (!process.env.LLAMA_CLOUD_API_KEY) {
      return NextResponse.json(
        { error: "Server is not configured with LLAMA_CLOUD_API_KEY for file uploads." },
        { status: 503 },
      );
    }
    if (fileField.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File is too large (max 5 MB)." },
        { status: 400 },
      );
    }
    const ext = getExtension(fileField.name);
    if (!ext || !ALLOWED_EXT.has(ext)) {
      return NextResponse.json(
        {
          error: `Unsupported file type (${ext || "no extension"}). Use PDF, Word, PowerPoint, text, HTML, or common images.`,
        },
        { status: 400 },
      );
    }
    const mimeType = resolveMime(fileField);

    // LlamaParse is paid, so a user with no parses left stops before it. A PDF (read here)
    // or pasted text goes on to the cache, where a syllabus already parsed is still free.
    // This is only a quick check; takeParse below is the one that counts.
    if (mimeType !== "application/pdf" && !isAdmin && userId) {
      try {
        if (!(await hasParseLeft(userId))) {
          return NextResponse.json({ error: LIMIT_REACHED }, { status: 429 });
        }
      } catch (e) {
        return unavailable(e);
      }
    }

    // Turn it into buffer for pdf-parse
    const buf = new Uint8Array(await fileField.arrayBuffer());
    try {
      if (mimeType === "application/pdf") {
        const parsePromise = (async () => {
          // Await imported so dommatrix polyfill exists
          const { PDFParse } = await import("pdf-parse");
          const parser = new PDFParse({ data: buf });
          const data = await parser.getText();  
          return data.text;
        })();
        markdown = await withTimeout(parsePromise, LLM_TIMEOUT_MS, "PDFParse");
      } else {
        markdown = await withTimeout(
          parseDocumentToMarkdown(buf, fileField.name || "document", mimeType),
          LLM_TIMEOUT_MS,
          "LlamaParse"
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Parse failed. Non specified error";
      console.error(msg);
      return NextResponse.json({ error: "Parsing Failed" }, { status: 502 });
    }
  } else if (typeof textField === "string" && textField.trim().length > 0) {
    markdown = textField.trim();
  } else {
    return NextResponse.json(
      {
        error: 'Upload a supported file or paste syllabus text in the "text" field.',
      },
      { status: 400 },
    );
  }



  // A syllabus someone already parsed is served from the cache and doesn't use a parse.
  const model = getGroqModel();
  const key = parseCacheKey(PROMPT_VERSION, model, markdown);
  let parseId: number | null = null;
  try {
    const cached = await cachedParse(key);
    if (cached) {
      return NextResponse.json(cached);
    }
    if (!isAdmin && userId) {
      parseId = await takeParse(userId);
      if (parseId === null) {
        return NextResponse.json({ error: LIMIT_REACHED }, { status: 429 });
      }
    }
  } catch (e) {
    return unavailable(e);
  }

  try {
    let result: SyllabusParseResponse | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        const { extraction, truncated } = await withTimeout(
          extractGrading(markdown, { model }),
          GROQ_TIMEOUT_MS,
          "GroqAPI"
        );
        result = { extraction, truncated };
        break; // success
      } catch (e) {
        if (attempt + 1 >= MAX_ATTEMPTS) {
          throw e;
        }
        // exponential backoff
        const delay = 500 * Math.pow(2, attempt);
        await new Promise((res) => setTimeout(res, delay));
      }
    }

    if (!result) throw new Error("Extraction returned nothing.");

    // A failed cache write only means the next upload of this syllabus calls the model again.
    await saveParse(key, result).catch((e) =>
      console.error("Couldn't cache the parse:", e instanceof Error ? e.message : e),
    );
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to extract coursework.";
    console.error(msg);
    // A failed extraction shouldn't cost the user one of their daily parses.
    if (parseId !== null) {
      await giveBackParse(parseId).catch((err) =>
        console.error("Couldn't give the parse back:", err instanceof Error ? err.message : err),
      );
    }
    return NextResponse.json({ error: "Failed to extract coursework."}, { status: 502 });
  }
}
