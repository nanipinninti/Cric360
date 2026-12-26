// Serves the app's browser build beside the test API, on one address.
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

const root = path.resolve("apps/android/dist/web"),
  api = 5174;
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
// The API only answers to its own address.
const own = (value) => value.replace("127.0.0.1:5175", "127.0.0.1:" + api);
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/v1/")) {
    const { method, url } = req;
    const headers = { ...req.headers, host: own(req.headers.host) };
    if (headers.origin) headers.origin = own(headers.origin);
    const up = http.request(
      { host: "127.0.0.1", port: api, method, headers, path: url },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      },
    );
    up.on("error", () => res.writeHead(502).end());
    return req.pipe(up);
  }
  const file = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  const found =
    file.startsWith(root + path.sep) &&
    existsSync(file) &&
    statSync(file).isFile()
      ? file
      : path.join(root, "index.html");
  res.setHeader(
    "Content-Type",
    types[path.extname(found)] ?? "application/octet-stream",
  );
  createReadStream(found).pipe(res);
});
server.on("upgrade", (req, socket, head) => {
  const up = net.connect(api, "127.0.0.1", () => {
    const { rawHeaders: h } = req;
    let text = `GET ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < h.length; i += 2) text += `${h[i]}: ${own(h[i + 1])}\r\n`;
    up.write(text + "\r\n");
    up.write(head);
    socket.pipe(up).pipe(socket);
  });
  const end = () => (up.destroy(), socket.destroy());
  up.on("error", end);
  socket.on("error", end);
});
server.listen(5175, "127.0.0.1");
