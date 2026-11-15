// The studio's writes (D42): when the sidecar is gone, the developer reads what happened and what to do, never the
// browser's own fetch message.
import { afterEach, expect, test, vi } from "vitest";
import { feedbackApi, windowApi } from "./capture.js";

afterEach(() => vi.unstubAllGlobals());

test("a write with the sidecar gone says the studio stopped and how to start it again", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const said = "The studio sidecar does not answer, so nothing changed. Run /jeyna:studio again, then retry.";
  await expect(feedbackApi("POST", undefined, { text: "x" })).rejects.toThrow(said);
  await expect(windowApi({ action: "save-draft", text: "x" })).rejects.toThrow(said);
});

test("a refused write gives the sidecar's own error; a reply that is not JSON gives its status", async () => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "text is empty" }), { status: 400 }));
  await expect(feedbackApi("PATCH", "FB-001", {})).rejects.toThrow("text is empty");
  vi.stubGlobal("fetch", async () => new Response("<h1>Bad gateway</h1>", { status: 502, statusText: "Bad Gateway" }));
  await expect(feedbackApi("DELETE", "FB-001")).rejects.toThrow("The studio sidecar answered 502 Bad Gateway, so nothing changed. Try again.");
});
