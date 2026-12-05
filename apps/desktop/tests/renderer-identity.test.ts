import { expect, test } from "bun:test";
import {
  isWorkspaceRenderer,
  verifyRendererResponse,
  WORKSPACE_RENDERER_MARKER,
} from "../scripts/renderer-identity";

test("only the adopted product renderer is selected by the default desktop startup", async () => {
  expect(isWorkspaceRenderer("<title>Ngertiin</title>")).toBe(false);
  expect(isWorkspaceRenderer(`<meta ${WORKSPACE_RENDERER_MARKER}>`)).toBe(true);
  await expect(
    verifyRendererResponse(new Response("<title>Ngertiin</title>"), "http://127.0.0.1:8331"),
  ).rejects.toThrow("not the adopted Ngertiin workspace");
  await expect(
    verifyRendererResponse(
      new Response(`<meta ${WORKSPACE_RENDERER_MARKER}>`),
      "http://127.0.0.1:8331",
    ),
  ).resolves.toBeUndefined();
});

test("startup validates a split marker and stops consuming the response", async () => {
  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(WORKSPACE_RENDERER_MARKER.slice(0, 18)));
      controller.enqueue(encoder.encode(WORKSPACE_RENDERER_MARKER.slice(18)));
    },
    cancel() {
      cancelled = true;
    },
  });
  await verifyRendererResponse(new Response(body), "http://127.0.0.1:8331");
  expect(cancelled).toBe(true);
});
