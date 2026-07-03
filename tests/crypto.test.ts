import { beforeAll, describe, expect, it } from "vitest";
import { decrypt, encrypt, isEncryptedPayload } from "@/lib/crypto";

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = "a".repeat(64);
});

describe("crypto", () => {
  it("round-trips plaintext", () => {
    const secret = "my-reddit-password-🔑";
    const enc = encrypt(secret);
    expect(enc).not.toContain(secret);
    expect(decrypt(enc)).toBe(secret);
  });

  it("produces different ciphertexts for the same input (random IV)", () => {
    expect(encrypt("x")).not.toBe(encrypt("x"));
  });

  it("detects tampering via auth tag", () => {
    const enc = encrypt("hello");
    const [iv, tag, ct] = enc.split(".");
    const flipped = Buffer.from(ct, "base64");
    flipped[0] ^= 0xff;
    expect(() => decrypt([iv, tag, flipped.toString("base64")].join("."))).toThrow();
  });

  it("rejects malformed payloads", () => {
    expect(() => decrypt("not-encrypted")).toThrow(/Invalid encrypted payload/);
  });

  it("rejects bad key lengths", () => {
    const prev = process.env.APP_ENCRYPTION_KEY;
    process.env.APP_ENCRYPTION_KEY = "deadbeef";
    expect(() => encrypt("x")).toThrow(/64-char hex/);
    process.env.APP_ENCRYPTION_KEY = prev;
  });

  it("identifies encrypted payloads", () => {
    expect(isEncryptedPayload(encrypt("x"))).toBe(true);
    expect(isEncryptedPayload("plain text")).toBe(false);
  });
});
