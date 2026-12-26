/**
 * Fetches a calendar from a URL the user typed. Server-only.
 *
 * The danger is SSRF: a URL that makes our server call something only it can
 * reach, like a cloud metadata address. Checking the hostname's address and then
 * calling fetch() isn't enough, because fetch() looks the name up again and an
 * attacker's DNS can answer differently the second time (DNS rebinding). So the
 * check runs inside the lookup the connection itself uses.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

const MAX_ICS_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT, also used inside clouds
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, including cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 3], // multicast and reserved
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}

// Public IPv6 addresses are all in 2000::/3, so everything outside it is refused.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23], // IETF protocol assignments, including Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4, which can wrap a private IPv4 address
  ["3fff::", 20], // documentation
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** True unless the address is an ordinary public IPv4 or IPv6 one. */
export function isPrivateOrReservedIp(rawAddress: string): boolean {
  const address = rawAddress.trim().replace(/^\[|\]$/g, "").split("%")[0];
  const family = isIP(address);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family === 6) return !publicV6.check(address, "ipv6") || blocked.check(address, "ipv6");
  return true;
}

/** Validates an external LMS .ics/webcal URL and blocks SSRF-prone targets. */
export function validateRemoteIcsUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: "Please enter a calendar URL." };

  const normalized = trimmed.replace(/^webcal:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return { ok: false, error: "Please enter a valid HTTPS or webcal:// URL." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS and webcal:// calendar URLs are allowed." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Calendar URLs cannot contain embedded credentials." };
  }
  if (url.port !== "" && url.port !== "443") {
    return { ok: false, error: "Custom ports are not allowed for calendar URLs." };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return { ok: false, error: "Private or local calendar URLs are not allowed." };
  }

  // A connection to a literal address does no DNS lookup, so it has to be checked here.
  const bareHost = hostname.replace(/^\[|\]$/g, "");
  if (isIP(bareHost) !== 0 && isPrivateOrReservedIp(bareHost)) {
    return { ok: false, error: "Private or local IP addresses are not allowed." };
  }

  return { ok: true, url };
}

class BlockedAddressError extends Error {}

type Resolve = (
  hostname: string,
  options: { all: true; verbatim: true },
  callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/** A DNS lookup that fails if any address the name resolves to isn't public. */
export function publicOnlyLookup(resolve: Resolve = dnsLookup as Resolve): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      if (addresses.length === 0 || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
        return callback(new BlockedAddressError("Blocked address"), "", 0);
      }
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** Downloads a calendar over HTTPS: no redirects, 8 seconds, 2 MB. Pass a URL from `validateRemoteIcsUrl`. */
export function fetchRemoteIcs(
  url: URL,
  lookup: LookupFunction = publicOnlyLookup(),
): Promise<{ text: string } | { error: string }> {
  return new Promise((resolve) => {
    const req = request(
      url,
      {
        lookup,
        agent: false, // Never reuse a connection that skipped this lookup.
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: "text/calendar, text/plain;q=0.9", "Accept-Encoding": "identity" },
      },
      (res) => {
        const stop = (error: string) => {
          resolve({ error });
          res.destroy();
        };
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) return stop(`Calendar feed returned HTTP ${status}.`);
        if (Number(res.headers["content-length"]) > MAX_ICS_BYTES) {
          return stop("Calendar feed exceeds the 2 MB size limit.");
        }

        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ICS_BYTES) return stop("Calendar feed exceeds the 2 MB size limit.");
          chunks.push(chunk);
        });
        res.on("error", () => resolve({ error: "Failed while reading the calendar feed." }));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve(
            text.includes("BEGIN:VCALENDAR")
              ? { text }
              : { error: "The URL did not return a valid iCalendar (.ics) file." },
          );
        });
      },
    );
    req.on("error", (err) =>
      resolve({
        error:
          err instanceof BlockedAddressError
            ? "Calendar URL resolves to a blocked or private address."
            : "Could not fetch the calendar feed. Check the URL and try again.",
      }),
    );
    req.end();
  });
}
