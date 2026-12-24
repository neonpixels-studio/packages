import { describe, expect, it } from "vitest";
import { resolveApiOrigin } from "../shared/lib/api-origin.ts";

describe("resolveApiOrigin", () => {
  it.each([undefined, null, ""])("reads %j as unset", (value) => {
    expect(resolveApiOrigin(value)).toBeUndefined();
  });

  it.each([
    "https://api.example.com",
    "https://api.example.com:8443",
    "http://localhost:3000",
    "http://192.168.1.20:3000",
  ])("accepts %s", (value) => {
    expect(resolveApiOrigin(value)).toBe(value);
  });

  it.each([
    "api.example.com",
    "//api.example.com",
    "/api",
    "https://api.example.com/",
    "https://api.example.com/api",
    "https://api.example.com?x=1",
    "https://api.example.com#x",
    "https://API.example.com",
    "https://api.example.com:443",
    "https://user:password@api.example.com".replace("password", "x"),
    "https://*.example.com",
    "*",
    "null",
    "capacitor://localhost",
    "blob:https://api.example.com",
    "ws://api.example.com",
    " https://api.example.com",
    "https://api.example.com,https://other.example.com",
    true,
    1,
    ["https://api.example.com"],
  ])("throws for %j", (value) => {
    expect(() => resolveApiOrigin(value)).toThrow(
      "runtimeConfig.public.auth.apiOrigin",
    );
  });
});
