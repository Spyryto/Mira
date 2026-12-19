"""Exercise a real framed JSON-RPC session against the packaged server."""
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
import zipfile

HERE = Path(__file__).resolve().parent


class Session:
    def __init__(self, path):
        self.p = subprocess.Popen(
            ["node", str(path), "--stdio"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        self.timer = threading.Timer(30, self.p.kill)
        self.timer.daemon = True
        self.timer.start()

    def send(self, method, params=None, request_id=None):
        data = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            data["params"] = params
        if request_id is not None:
            data["id"] = request_id
        body = json.dumps(data).encode("utf-8")
        self.p.stdin.write(f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
        self.p.stdin.flush()

    def receive(self):
        headers = {}
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError(self.p.stderr.read().decode())
            if line == b"\r\n":
                break
            key, value = line.decode().split(":", 1)
            headers[key.lower()] = value.strip()
        return json.loads(self.p.stdout.read(int(headers["content-length"])))

    def close(self):
        self.timer.cancel()
        if self.p.poll() is None:
            self.p.kill()
        self.p.wait(timeout=5)
        for pipe in (self.p.stdin, self.p.stdout, self.p.stderr):
            pipe.close()


class LanguageServer(unittest.TestCase):
    def test_vsix_protocol(self):
        with tempfile.TemporaryDirectory() as tmp:
            with zipfile.ZipFile(HERE / "dist/mira-language-0.1.0.vsix") as archive:
                files = archive.namelist()
                for required in ("extension/dist/server.cjs", "extension/dist/extension.cjs",
                                 "extension/dist/compiler.cjs", "extension/package.json",
                                 "extension/syntaxes/mira.tmLanguage.json"):
                    self.assertIn(required, files)
                self.assertFalse(any(name.endswith(".mira") for name in files))
                archive.extractall(tmp)
            result = subprocess.run(["node", "--check", str(Path(tmp) / "extension/dist/extension.cjs")],
                                    capture_output=True, timeout=5)
            self.assertEqual(result.returncode, 0, result.stderr)
            client = Session(Path(tmp) / "extension/dist/server.cjs")
            try:
                client.send("initialize", {"processId": None, "rootUri": None, "capabilities": {}}, 1)
                reply = client.receive()
                self.assertEqual(reply["id"], 1)
                self.assertEqual(reply["result"]["capabilities"]["textDocumentSync"], 2)
                self.assertIn("completionProvider", reply["result"]["capabilities"])
                client.send("initialized", {})
                uri = "untitled:unsaved.mira"
                client.send("textDocument/didOpen", {"textDocument": {
                    "uri": uri, "languageId": "mira", "version": 1, "text": 'x = 2 + "foo";'
                }})
                batch = client.receive()["params"]
                self.assertEqual(batch["version"], 1)
                self.assertEqual(batch["uri"], uri)
                self.assertIn("expected Number", batch["diagnostics"][0]["message"])
                self.assertEqual(batch["diagnostics"][0]["range"]["start"], {"line": 0, "character": 6})
                # Incremental edit: no file created or saved.
                client.send("textDocument/didChange", {"textDocument": {"uri": uri, "version": 2},
                    "contentChanges": [{"range": {"start": {"line": 0, "character": 8},
                                                 "end": {"line": 0, "character": 13}}, "text": "3"}]})
                batch = client.receive()["params"]
                self.assertEqual(batch["version"], 2)
                self.assertEqual(batch["diagnostics"], [])
                # Bindings of the active file take precedence over globals.
                client.send("textDocument/didChange", {"textDocument": {"uri": uri, "version": 3},
                    "contentChanges": [{"text": 'x = "outer"; f: x (Number) = x + 1; y = f: 2;'}]})
                self.assertEqual(client.receive()["params"]["diagnostics"], [])
                client.send("textDocument/completion", {"textDocument": {"uri": uri},
                                                       "position": {"line": 0, "character": 29}}, 2)
                reply = client.receive()
                self.assertEqual(reply["id"], 2)
                choices = {item["label"]: item["detail"] for item in reply["result"]}
                self.assertEqual(choices.get("x"), "Number")
                self.assertIn("y", choices)
                client.send("textDocument/didChange", {"textDocument": {"uri": uri, "version": 4},
                    "contentChanges": [{"text": "x = "}]})
                self.assertEqual(client.receive()["params"]["diagnostics"][0]["severity"], 1)
                client.send("textDocument/didClose", {"textDocument": {"uri": uri}})
                self.assertEqual(client.receive()["params"]["diagnostics"], [])
                client.send("textDocument/completion", {"textDocument": {"uri": uri},
                                                       "position": {"line": 0, "character": 0}}, 3)
                self.assertEqual(client.receive()["result"], [])
                client.send("shutdown", request_id=4)
                self.assertIsNone(client.receive()["result"])
                client.send("exit")
                self.assertEqual(client.p.wait(timeout=5), 0)
            finally:
                client.close()


if __name__ == "__main__":
    unittest.main()
