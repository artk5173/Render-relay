const http = require("http");
const https = require("https");
const { URL } = require("url");

const TARGET_DOMAIN = (process.env.TARGET_DOMAIN || "").replace(/\/$/, "");
const PORT = process.env.PORT || 3000;

const HOP_BY_HOP = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
]);

const server = http.createServer(async (req, res) => {
  if (!TARGET_DOMAIN) {
    res.writeHead(500);
    return res.end("Misconfigured: TARGET_DOMAIN is not set");
  }

  try {
    const targetUrl = new URL(TARGET_DOMAIN + req.url);

    const outHeaders = {};
    let clientIp = null;

    for (const [key, value] of Object.entries(req.headers)) {
      const k = key.toLowerCase();
      if (HOP_BY_HOP.has(k)) continue;
      outHeaders[k] = value;

      if (k === "x-real-ip") clientIp = value;
      if (k === "x-forwarded-for") clientIp = clientIp || value;
    }

    if (clientIp) outHeaders["x-forwarded-for"] = clientIp;
    outHeaders["host"] = targetUrl.host;

    const lib = targetUrl.protocol === "https:" ? https : http;

    const proxyReq = lib.request(
      {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === "https:" ? 443 : 80),
        path: targetUrl.pathname + targetUrl.search,
        method: req.method,
        headers: outHeaders,
      },
      (proxyRes) => {
        const resHeaders = {};
        for (const [key, value] of Object.entries(proxyRes.headers)) {
          if (key.toLowerCase() !== "transfer-encoding") {
            resHeaders[key] = value;
          }
        }
        res.writeHead(proxyRes.statusCode, resHeaders);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", (err) => {
      console.error("Proxy error:", err.message);
      if (!res.headersSent) {
        res.writeHead(502);
        res.end("Bad Gateway: Relay Failed");
      }
    });

    req.pipe(proxyReq);
  } catch (err) {
    console.error("Relay error:", err.message);
    res.writeHead(502);
    res.end("Bad Gateway: Relay Failed");
  }
});

server.listen(PORT, () => {
  console.log(`Relay running on port ${PORT}`);
  console.log(`Target: ${TARGET_DOMAIN || "(not set)"}`);
});
