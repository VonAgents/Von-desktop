import { describe, expect, it } from "vite-plus/test";
import {
  isBlockedIpAddress,
  isBlockedIpv4,
  isBlockedIpv6,
  safeFetch,
  SafeFetchError,
  sniffContentKind,
  validateSafeUrl,
} from "./safeFetch.ts";

describe("safeFetch SSRF protection", () => {
  it("blocks private, loopback, link-local, CGNAT, and reserved IPv4 addresses", () => {
    expect(isBlockedIpv4("127.0.0.1")).toBe(true);
    expect(isBlockedIpv4("127.255.255.254")).toBe(true);
    expect(isBlockedIpv4("10.0.0.1")).toBe(true);
    expect(isBlockedIpv4("172.16.0.1")).toBe(true);
    expect(isBlockedIpv4("172.31.255.255")).toBe(true);
    expect(isBlockedIpv4("192.168.1.1")).toBe(true);
    expect(isBlockedIpv4("169.254.169.254")).toBe(true);
    expect(isBlockedIpv4("100.64.0.1")).toBe(true);
    expect(isBlockedIpv4("0.0.0.0")).toBe(true);
    expect(isBlockedIpv4("224.0.0.1")).toBe(true);
    // Public IPs pass
    expect(isBlockedIpv4("93.184.216.34")).toBe(false);
    expect(isBlockedIpv4("1.1.1.1")).toBe(false);
    expect(isBlockedIpv4("172.32.0.1")).toBe(false);
  });

  it("blocks loopback, ULA, link-local, and IPv4-mapped private IPv6 addresses", () => {
    expect(isBlockedIpv6("::1")).toBe(true);
    expect(isBlockedIpv6("::")).toBe(true);
    expect(isBlockedIpv6("fc00::1")).toBe(true);
    expect(isBlockedIpv6("fd12:3456:789a::1")).toBe(true);
    expect(isBlockedIpv6("fe80::1")).toBe(true);
    expect(isBlockedIpv6("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIpv6("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedIpv6("::ffff:10.0.0.5")).toBe(true);
    expect(isBlockedIpv6("64:ff9b::127.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("::ffff:93.184.216.34")).toBe(false);
    expect(isBlockedIpv6("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("blocks non-http protocols, localhost, metadata hostnames, and embedded credentials", async () => {
    await expect(validateSafeUrl("file:///etc/passwd")).rejects.toThrow(SafeFetchError);
    await expect(validateSafeUrl("ftp://example.com/file")).rejects.toThrow(SafeFetchError);
    await expect(validateSafeUrl("http://localhost:3000")).rejects.toThrow(SafeFetchError);
    await expect(validateSafeUrl("http://127.0.0.1/admin")).rejects.toThrow(SafeFetchError);
    await expect(
      validateSafeUrl("http://metadata.google.internal/computeMetadata/v1/"),
    ).rejects.toThrow(SafeFetchError);
    await expect(validateSafeUrl("https://user:pass@example.com/")).rejects.toThrow(SafeFetchError);
  });

  it("blocks DNS names that resolve to private IPs", async () => {
    await expect(
      validateSafeUrl("https://evil.example.com/", {
        lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
      }),
    ).rejects.toThrow(/blocked address/i);
  });

  it("blocks redirect-to-private-IP hops", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://public.example.com/")) {
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
      }
      return new Response("secret", { status: 200 });
    };

    await expect(
      safeFetch("https://public.example.com/start", {
        fetchImpl: mockFetch,
        lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
        minDomainIntervalMs: 0,
      }),
    ).rejects.toThrow(/blocked/i);
  });

  it("enforces max response byte limits", async () => {
    const big = new Uint8Array(2048).fill(65);
    const mockFetch: typeof fetch = async () =>
      new Response(big, {
        status: 200,
        headers: { "content-type": "text/plain" },
      });

    await expect(
      safeFetch("https://public.example.com/big.txt", {
        fetchImpl: mockFetch,
        lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
        maxBytes: 512,
        minDomainIntervalMs: 0,
      }),
    ).rejects.toThrow(/exceed/i);
  });

  it("retries 429 responses and succeeds with backoff", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        });
      }
      return new Response("<html><body>ok</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    };

    const res = await safeFetch("https://public.example.com/article", {
      fetchImpl: mockFetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
      minDomainIntervalMs: 0,
    });
    expect(calls).toBe(2);
    expect(res.ok).toBe(true);
    expect(res.contentKind).toBe("html");
  });

  it("sniffs PDF magic bytes and HTML content types", () => {
    expect(
      sniffContentKind(
        "application/octet-stream",
        new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
        "https://a.com/x",
      ),
    ).toBe("pdf");
    expect(sniffContentKind("text/html; charset=utf-8", new Uint8Array(), "https://a.com/x")).toBe(
      "html",
    );
    expect(sniffContentKind("text/plain", new Uint8Array(), "https://a.com/notes")).toBe("text");
  });
});
