/** The calendar URL fetcher must never reach an address only our own server can. No test here uses the network. */
import type { LookupAddress } from "node:dns";
import { describe, expect, it, vi } from "vitest";
import { fetchRemoteIcs, isPrivateOrReservedIp, publicOnlyLookup } from "@/lib/remote-ics";

const resolvesTo = (...addresses: string[]) =>
  vi.fn((_host: string, _opts: unknown, cb: (e: null, a: LookupAddress[]) => void) =>
    cb(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))),
  );

describe("isPrivateOrReservedIp", () => {
  it.each([
    ["100.64.0.1", "carrier-grade NAT"],
    ["198.18.0.1", "benchmarking"],
    ["224.0.0.1", "multicast"],
    ["::", "unspecified"],
    ["::ffff:10.0.0.1", "private IPv4 written as IPv6"],
    ["::ffff:7f00:1", "loopback written as IPv6 in hex"],
    ["64:ff9b::a00:1", "NAT64 around a private address"],
    ["2002:a00:1::", "6to4 around a private address"],
    ["ff02::1", "IPv6 multicast"],
    ["not-an-ip", "anything unreadable"],
  ])("refuses %s (%s)", (address) => {
    expect(isPrivateOrReservedIp(address)).toBe(true);
  });

  it.each(["93.184.216.34", "100.128.0.1", "2606:4700::1111"])("allows the public address %s", (address) => {
    expect(isPrivateOrReservedIp(address)).toBe(false);
  });
});

describe("publicOnlyLookup", () => {
  const look = (resolve: ReturnType<typeof resolvesTo>, all = false) =>
    new Promise((done) =>
      publicOnlyLookup(resolve as never)("cal.example.com", { all }, (err, address) => done(err ? "blocked" : address)),
    );

  it("passes a public answer through in either form Node asks for", async () => {
    expect(await look(resolvesTo("93.184.216.34"))).toBe("93.184.216.34");
    expect(await look(resolvesTo("93.184.216.34"), true)).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("refuses a name if any of its addresses is private, or it has none", async () => {
    expect(await look(resolvesTo("93.184.216.34", "169.254.169.254"))).toBe("blocked");
    expect(await look(resolvesTo())).toBe("blocked");
  });
});

describe("fetchRemoteIcs", () => {
  it("checks the address the connection itself is about to use", async () => {
    // An innocent-looking name pointing at this machine: the DNS rebinding case.
    const resolve = resolvesTo("127.0.0.1");
    const result = await fetchRemoteIcs(new URL("https://cal.example.com/a.ics"), publicOnlyLookup(resolve as never));
    expect(result).toEqual({ error: "Calendar URL resolves to a blocked or private address." });
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});
