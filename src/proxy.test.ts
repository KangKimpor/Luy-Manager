import { createRequire } from "node:module";
import { beforeEach, expect, test, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  configured: vi.fn(() => true),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: mocks.configured }));

import { proxy, PROXY_MATCHER } from "./proxy";

const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as { pathToRegexp: (pattern: string) => RegExp };

beforeEach(() => {
  mocks.createServerClient.mockReset();
  mocks.configured.mockReturnValue(true);
});

test.each(["/", "/reports", "/api/rates/refresh", "/sw.js/private", "/manifest.webmanifest/private"])("protects %s", (path) => {
  expect(pathToRegexp(PROXY_MATCHER).test(path)).toBe(true);
});
test.each(["/sw.js", "/manifest.webmanifest", "/.well-known/assetlinks.json", "/_next/static/x.js", "/api/telegram/webhook", "/api/telegram/webhook/extra"])("skips %s", (path) => {
  expect(pathToRegexp(PROXY_MATCHER).test(path)).toBe(false);
});

test.each(["/api/rates/refresh", "/api/native/sync"])("stateless public route %s skips Supabase session lookup", async (pathname) => {
  const request = {
    nextUrl: new URL(`https://luy.example${pathname}`),
    cookies: { getAll: () => [] },
    headers: new Headers(),
  } as unknown as NextRequest;

  const response = await proxy(request);
  expect(response.status).toBe(200);
  expect(mocks.createServerClient).not.toHaveBeenCalled();
});
