import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { canManageRoles } from "../src/commands";

async function signed(body: unknown) {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pub = Buffer.from(await crypto.subtle.exportKey("raw", kp.publicKey)).toString("hex");
  const ts = "1700000000";
  const text = JSON.stringify(body);
  const sig = Buffer.from(await crypto.subtle.sign("Ed25519", kp.privateKey, new TextEncoder().encode(ts + text))).toString("hex");
  return { pub, req: new Request("https://bot/", { method: "POST", body: text, headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": ts } }) };
}
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

describe("interactions endpoint", () => {
  it("answers PING when the signature is valid", async () => {
    const { pub, req } = await signed({ type: 1 });
    const res = await worker.fetch(req, { DISCORD_PUBLIC_KEY: pub } as any, ctx);
    expect(await res.json()).toEqual({ type: 1 });
  });
  it("rejects a bad signature", async () => {
    const { req } = await signed({ type: 1 });
    const other = await signed({ type: 1 });
    const res = await worker.fetch(req, { DISCORD_PUBLIC_KEY: other.pub } as any, ctx);
    expect(res.status).toBe(401);
  });
  it("only Manage Roles / Administrator may use commands", () => {
    expect(canManageRoles({ type: 2, token: "", member: { permissions: String(1n << 28n) } })).toBe(true);
    expect(canManageRoles({ type: 2, token: "", member: { permissions: "8" } })).toBe(true);
    expect(canManageRoles({ type: 2, token: "", member: { permissions: String(1n << 11n) } })).toBe(false);
  });
});
