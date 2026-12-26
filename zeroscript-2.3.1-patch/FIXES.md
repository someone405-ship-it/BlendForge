# ZeroScript 2.3.1 — fixes in this build

Same package as the official 2.3.1 release (ZeroScript.exe + ZeroScript-Windows-Update.zip,
app version 2.3.1, extension 1.9.5, bridge 1.9.5). Only the files listed below were changed.
Nothing was removed; the .exe and every asset are the originals.

## bridge.py

1. **A malformed WebSocket frame closed the whole connection.**
   A frame that parsed as JSON but was not an object (`[1,2,3]`, `"text"`, `7`, `null`)
   crashed the message loop, which dropped the socket and every request in flight
   (the agent loop died mid-turn with "bridge unreachable"). Such a frame is now
   answered with an error message and the connection stays open.

2. **Any unexpected exception in a message handler did the same.**
   Each message is now handled in isolation: the error is logged and reported back to
   the sender as an error reply, and the socket survives.

3. **`call_tool` with bad fields killed the connection.**
   `arguments` that was not an object (string/list), a missing or non-string `name`, and
   a non-numeric or negative `timeout` all raised inside the message loop. They are now
   validated: a bad call gets `ok:false` with a clear reason, and `timeout` is clamped to
   1–600 seconds (a `1e12` value no longer hangs a call forever).

4. **Adding an MCP server with `args` as a string produced a broken config.**
   `"--port 8080"` became one argument *per character* (`['-','-','p','o','r','t',' ','8',…]`),
   so the server never started and nothing explained why. `args` must now be a list of
   strings (clear error otherwise); `env` must be an object; `command` must be a string;
   a config without an `mcpServers` key no longer raises.

5. **Removing a server with a non-string id raised `AttributeError`** (`(server_id or "").strip()`
   on an int), killing the connection. Ids are coerced to strings now.

6. **Any web page could drive Roblox Studio.**
   The bridge listens on 127.0.0.1, which any page the user has open can reach, so a plain
   `http://` site could open the socket and call `execute_luau` — arbitrary Luau in the
   user's Studio session. The handshake now accepts only the extension
   (`chrome-extension://…`) and non-browser clients (no `Origin` header); web-page origins
   get `403`. `ZS_ALLOW_WEB_ORIGIN=1` disables the check. Works with old and new websockets
   versions (both callback signatures) and fails open if a future release changes it again.

7. **Port-conflict advice was a dead end.** The message told the user to set
   `ZS_BRIDGE_PORT`, but the extension always dials 17613 — it now says both sides must change.

## zeroscript-extension/core/parser.js

8. **Parser helpers threw on non-string turn text.**
   `hasCommandShape`, `hasToolSignature`, `parseToolCalls`, `toolNameFromText`,
   `hasOpenToolBlock`, `salvageCutOff`, `findLuaStart`, `findLuaEnd`, `matchBrace` and
   `extractJson` all assumed a string. A provider extractor returning `null`/`undefined`
   (a turn node recycled mid-read) threw — inside the decoration sweep and the agent loop,
   so one bad read took the whole pass with it. Every entry point now coerces its input
   (verified: 0 throws across all 12 exported helpers for `null`, `undefined`, numbers,
   objects, arrays, booleans); the worst case is now "no command found".

## zeroscript-extension/core/main.js

9. **`findToolBlockSpot` was called unguarded** in the chip builder. A provider without it
   threw a `TypeError` out of the sweep pass (no chips, no hiding until the next mutation).
   Now guarded.

10. **A screenshot from a cancelled turn could be re-sent later.**
    Tool images are stashed in `pendingImages` until the next result message. If the loop
    ended in between (Stop pressed while the tool ran), the stash survived and the next
    session's first tool result re-attached the cancelled image. Cleared when the loop ends.

## zeroscript-extension/manifest.json

11. **`minimum_chrome_version: "111"`** — the manifest uses `content_scripts[].world: "MAIN"`,
    which older Chrome rejects with a cryptic manifest error instead of a clear message.

## Verified after the changes

- Bridge run against a real MCP stdio server (5 tools): connect, ping, list_tools, successful
  call, tool error, image result, unknown tool, timeout + recovery after timeout, unknown
  message type — plus 3 malformed frames, 7 bad `call_tool` shapes and 4 origin cases
  (no-origin/extension accepted; web page/localhost page refused with 403), with the socket
  still answering afterwards.
- Bundled suites: `test-parser.js` 37/37 PASS, `test-chatgpt.js` 17/17 PASS.
- `node --check` on every changed JS file, `py_compile` + `pyflakes` clean on `bridge.py`,
  `manifest.json` still valid JSON.
