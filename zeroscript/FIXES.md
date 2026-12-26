# ZeroScript 2.3.1 — fixes in this build

Base: the released 2.3.1 package (extension + bridge both report 1.5.5).
Same folder layout as before: run `start.bat` (Windows) or
`MacOS_Start.command` (macOS), then load `zeroscript-extension` unpacked.

## bridge.py

1. **A malformed WebSocket frame killed the whole connection.**
   Any frame that was valid JSON but not an object (`[1,2,3]`, `"text"`, `7`,
   `null`) crashed the message loop, which closed the socket and dropped every
   request in flight. Such a frame is now answered with an error message and the
   connection stays open.
2. **Any unexpected error in a message handler did the same.**
   Each message is now handled in isolation: an exception is logged, reported
   back to the sender as an error reply, and the socket survives.
3. **`call_tool` with bad fields killed the connection.**
   `arguments` that was not an object (string/list), a missing or non-string
   `name`, and a non-numeric or negative `timeout` all raised inside the message
   loop. They are now validated; a bad call gets `ok:false` with a clear reason,
   and `timeout` is clamped to 1–600 seconds.
4. **Adding an MCP server with `args` as a string produced a broken config.**
   `"--port 8080"` used to become one argument *per character* (`['-','-','p',…]`),
   so the server never started and nothing said why. `args` must now be a list of
   strings (a clear error is returned otherwise); `env` must be an object of
   strings; `command` must be a string.
5. **Removing a server with a non-string id raised `AttributeError`**
   (`(server_id or "").strip()` on an int), killing the connection. Ids are now
   coerced to strings.
6. **Any web page could drive Roblox Studio.**
   The bridge listens on 127.0.0.1, which every page you have open can reach, so
   a plain `http://` site could open the socket and call `execute_luau` — i.e.
   run arbitrary Luau in your Studio session. The handshake now accepts only the
   extension (`chrome-extension://…`) and non-browser clients (no `Origin`
   header); web-page origins get `403`. `ZS_ALLOW_WEB_ORIGIN=1` disables the
   check. Works across websockets versions (old and new callback signatures),
   and fails open if the installed library changes again, so it can never lock
   the extension out.
7. **Port-conflict advice was a dead end.**
   The message told the user to set `ZS_BRIDGE_PORT`, but the extension always
   dials 17613 — it now says that the extension side must be changed too.

## zeroscript-extension/core/parser.js

8. **Parser helpers threw on non-string turn text.**
   `hasCommandShape`, `hasToolSignature`, `hasOpenToolBlock`, `parseToolCalls`
   and `toolNameFromText` all assumed a string. A provider extractor returning
   `null`/`undefined` (turn node recycled mid-read, a selector that missed) threw
   — inside the decoration sweep and the agent loop, so one bad read took the
   whole pass with it. Input is now coerced; the worst case is "no command
   found". Verified with a 4 000-case fuzz run: 0 throws (was 18).

## zeroscript-extension/core/main.js

9. **`P.findToolBlockSpot` was called unguarded** in `chip()`. A provider without
   it threw a `TypeError` out of the sweep pass (no chips, no hiding until the
   next mutation). Now guarded.
10. **A screenshot from a cancelled turn could be re-sent later.**
    A tool's images are stashed in `A.pendingImages` until the next result
    message. If the loop ended in between (Stop while the tool was running), the
    stash survived, and the next session's first tool result re-attached the old
    image. Cleared when the loop ends.

## start.bat / MacOS_Start.command

11. **The launcher killed whatever process held the port.**
    `taskkill /F /T` (Windows) and `kill -TERM`/`-9` (macOS) were applied to any
    process listening on 17613 — an unrelated app using that port got killed.
    Only a Python process is treated as a stale bridge now; anything else is
    reported and left alone.
12. **`start.bat` ignored `ZS_BRIDGE_PORT`.**
    `bridge.py` honours it, but start.bat tested the hard-coded 17613, so after a
    port change it never noticed a previous instance (and reported the wrong port
    as free). It now uses the same variable.
13. **Manifest:** `minimum_chrome_version` added — the manifest uses
    `"world": "MAIN"` (Chrome 111+), which older Chrome rejects with a cryptic
    manifest error.

## Verified after the changes

- `test-parser.js` 37/37 PASS, `test-chatgpt.js` 8/8 PASS.
- `node --check` on every JS file; `py_compile` + `pyflakes` clean on the Python
  side; `bash -n` clean on the macOS launcher.
- Live bridge run against a fake MCP server (5 tools): connect, ping,
  list_tools, successful call, tool error, image result, unknown tool, timeout
  and recovery after timeout, restart, unknown message type.
- Malformed-frame and origin tests as described above.
- Core loop loaded in a simulated page (jsdom): bar renders, Start works, the
  bootstrap turn is sent, tool call is parsed, result is fed back, no errors.
