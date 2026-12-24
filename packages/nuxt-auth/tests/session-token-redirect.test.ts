import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SESSION_TOKEN_TIMEOUT_MS,
  createSessionTokenFetch,
} from "../shared/lib/session-token.ts";

// Real servers and a real `fetch`, because following a redirect is the
// platform's job and a stubbed one would prove nothing.
const PAGE_ORIGIN = "https://app.example.com";
const TOKEN = "header.payload.signature";

const seenByOtherServer: (string | undefined)[] = [];
const seenByApiServer: (string | undefined)[] = [];
const servers: Server[] = [];
let apiOrigin = "";
let otherPort = 0;

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  return (server.address() as AddressInfo).port;
}

beforeAll(async () => {
  otherPort = await listen(
    createServer((request, response) => {
      seenByOtherServer.push(request.headers.authorization);
      response.end();
    }),
  );
  const apiPort = await listen(
    createServer((request, response) => {
      seenByApiServer.push(request.headers.authorization);
      const target = new URL(request.url ?? "", apiOrigin).searchParams;
      response.writeHead(307, { location: target.get("to") ?? "" }).end();
    }),
  );
  apiOrigin = `http://127.0.0.1:${apiPort}`;
});

afterAll(() => {
  for (const server of servers) {
    server.close();
  }
});

describe("a redirect away from the API origin", () => {
  it.each([
    ["another port", "127.0.0.1"],
    ["another host", "localhost"],
  ])("never carries the token to %s", async (_label, host) => {
    seenByApiServer.length = 0;
    seenByOtherServer.length = 0;
    const wrapped = createSessionTokenFetch(
      fetch,
      async () => TOKEN,
      PAGE_ORIGIN,
      SESSION_TOKEN_TIMEOUT_MS,
      apiOrigin,
    );
    const target = encodeURIComponent(`http://${host}:${otherPort}/api/x`);
    await wrapped(`${apiOrigin}/api/redirect?to=${target}`);
    expect(seenByApiServer).toEqual([`Bearer ${TOKEN}`]);
    expect(seenByOtherServer).toEqual([undefined]);
  });
});
