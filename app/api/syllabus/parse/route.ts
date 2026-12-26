import "@/lib/polyfills";
import { createHash, timingSafeEqual } from "node:crypto";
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
  parseCacheKey,
  saveParse,
  takeParse,
} from "@/lib/syllabus/parse-store";
import { BodyTooLargeError, decompressStream, isCompressed, readWithLimit } from "@/lib/compression";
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
/** The whole form: the largest file plus room for the multipart wrapper. */
const MAX_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024;
/** About 150 pages of text. */
const MAX_TEXT_CHARS = 500_000;

/** Compares hashes in constant time, so response timing says nothing about the token. */
function sameToken(given: string, expected: string): boolean {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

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
  const isAdmin = Boolean(serverAdminToken && adminTokenHeader && sameToken(adminTokenHeader, serverAdminToken));

  const { userId } = await auth();

  if (!isAdmin && !userId) {
    return NextResponse.json(
      { error: "Unauthorized. Please sign in to parse syllabi." },
      { status: 401 },
    );
  }

  // Read the body with a limit at each step: a few KB of gzip can expand to gigabytes.
  let form: FormData;
  try {
    let body = await readWithLimit(request.body, MAX_BODY_BYTES);
    if (isCompressed(request)) {
      body = await readWithLimit(decompressStream(new Blob([body]).stream()), MAX_BODY_BYTES);
    }
    form = await new Response(body, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch (e) {
    if (e instanceof BodyTooLargeError) return NextResponse.json({ error: "Upload is too large (max 5 MB)." }, { status: 413 });
    console.error("Couldn't read the upload:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const textField = form.get("text");
  const fileField = form.get("file");

  const model = getGroqModel();
  let markdown: string;
  /** Set for files LlamaParse reads: the same file again is then free, without reading it. */
  let fileKey: string | null = null;
  /** The daily parse this request has taken, to give back if it fails. */
  let parseId: number | null = null;

  const takeOne = async (): Promise<boolean> => {
    if (isAdmin || !userId || parseId !== null) return true;
    parseId = await takeParse(userId);
    return parseId !== null;
  };
  // A failed import shouldn't cost the user one of their daily parses.
  const giveBack = async () => {
    if (parseId === null) return;
    await giveBackParse(parseId).catch((err) =>
      console.error("Couldn't give the parse back:", err instanceof Error ? err.message : err),
    );
  };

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

    // Turn it into buffer for pdf-parse
    const buf = new Uint8Array(await fileField.arrayBuffer());

    // LlamaParse is paid, so the parse is taken before calling it, not after: checking first and
    // taking later would let many uploads at once all pass the check.
    if (mimeType !== "application/pdf") {
      fileKey = parseCacheKey(PROMPT_VERSION, model, `file:${createHash("sha256").update(buf).digest("hex")}`);
      try {
        const cached = await cachedParse(fileKey);
        if (cached) return NextResponse.json(cached);
        if (!(await takeOne())) return NextResponse.json({ error: LIMIT_REACHED }, { status: 429 });
      } catch (e) {
        return unavailable(e);
      }
    }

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
      await giveBack();
      return NextResponse.json({ error: "Parsing Failed" }, { status: 502 });
    }
  } else if (typeof textField === "string" && textField.trim().length > 0) {
    markdown = textField.trim();
    if (markdown.length > MAX_TEXT_CHARS) {
      return NextResponse.json({ error: "That text is too long. Paste just the grading section." }, { status: 413 });
    }
  } else {
    return NextResponse.json(
      {
        error: 'Upload a supported file or paste syllabus text in the "text" field.',
      },
      { status: 400 },
    );
  }



  // A syllabus someone already parsed is served from the cache and doesn't use a parse.
  const key = parseCacheKey(PROMPT_VERSION, model, markdown);
  const save = (cacheKey: string, parsed: SyllabusParseResponse) =>
    // A failed cache write only means the next upload of this syllabus is parsed again.
    saveParse(cacheKey, parsed).catch((e) =>
      console.error("Couldn't cache the parse:", e instanceof Error ? e.message : e),
    );
  try {
    const cached = await cachedParse(key);
    if (cached) {
      if (fileKey) await save(fileKey, cached);
      return NextResponse.json(cached);
    }
    if (!(await takeOne())) return NextResponse.json({ error: LIMIT_REACHED }, { status: 429 });
  } catch (e) {
    await giveBack();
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

    await save(key, result);
    if (fileKey) await save(fileKey, result);
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to extract coursework.";
    console.error(msg);
    await giveBack();
    return NextResponse.json({ error: "Failed to extract coursework."}, { status: 502 });
  }
}
