"use strict";

require("dotenv").config();

const crypto = require("crypto");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const compression = require("compression");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const { createProxyMiddleware } = require("http-proxy-middleware");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const UPSTREAM_URL = process.env.UPSTREAM_URL;
const PROXY_PREFIX = process.env.PROXY_PREFIX || "/proxy";
const APP_NAME = process.env.APP_NAME || "Aether Proxy";
const DASHBOARD_TOKEN = process.env.DASHBOARD_TOKEN || "";
const PROXY_TOKEN = process.env.PROXY_TOKEN || DASHBOARD_TOKEN;
const TRUST_PROXY = process.env.TRUST_PROXY !== "false";

if (!UPSTREAM_URL) {
  console.error("Missing required environment variable: UPSTREAM_URL");
  process.exit(1);
}

let upstream;
try {
  upstream = new URL(UPSTREAM_URL);
  if (!["http:", "https:"].includes(upstream.protocol)) {
    throw new Error("Only HTTP and HTTPS upstreams are supported.");
  }
} catch (error) {
  console.error(`Invalid UPSTREAM_URL: ${error.message}`);
  process.exit(1);
}

if (TRUST_PROXY) app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false
  })
);
app.use(compression());
app.use(morgan("combined"));

const startedAt = Date.now();
const metrics = {
  totalRequests: 0,
  proxyRequests: 0,
  blockedRequests: 0,
  errors: 0,
  statusCounts: {},
  recent: []
};

function safeEqual(actual, expected) {
  const a = Buffer.from(String(actual || ""));
  const b = Buffer.from(String(expected || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getBearerToken(req) {
  const header = req.get("authorization") || "";
  if (header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return req.get("x-proxy-token") || req.query.token || "";
}

function requireToken(expectedToken, scope) {
  return (req, res, next) => {
    if (!expectedToken) return next();

    const supplied = getBearerToken(req);
    if (!safeEqual(supplied, expectedToken)) {
      metrics.blockedRequests += 1;
      return res.status(401).json({
        error: "Unauthorized",
        message: `A valid ${scope} token is required.`
      });
    }
    next();
  };
}

function recordRequest(req, res, next) {
  const start = Date.now();
  metrics.totalRequests += 1;

  res.on("finish", () => {
    const durationMs = Date.now() - start;
    const status = String(res.statusCode);
    metrics.statusCounts[status] = (metrics.statusCounts[status] || 0) + 1;

    metrics.recent.unshift({
      time: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs
    });
    metrics.recent = metrics.recent.slice(0, 30);
  });

  next();
}

app.use(recordRequest);

const generalLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.GENERAL_RATE_LIMIT || 240),
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const proxyLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.PROXY_RATE_LIMIT || 120),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.blockedRequests += 1;
    res.status(429).json({
      error: "Too Many Requests",
      message: "Proxy request limit exceeded. Please retry shortly."
    });
  }
});

app.use(generalLimiter);
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.get("/api/status", requireToken(DASHBOARD_TOKEN, "dashboard"), (req, res) => {
  res.json({
    appName: APP_NAME,
    status: "online",
    upstreamHost: upstream.host,
    proxyPrefix: PROXY_PREFIX,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    metrics
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000)
  });
});

app.use(
  PROXY_PREFIX,
  proxyLimiter,
  requireToken(PROXY_TOKEN, "proxy"),
  (req, res, next) => {
    metrics.proxyRequests += 1;
    next();
  },
  createProxyMiddleware({
    target: UPSTREAM_URL,
    changeOrigin: true,
    xfwd: true,
    ws: true,
    secure: process.env.VERIFY_TLS !== "false",
    pathRewrite: (pathValue) => pathValue || "/",
    on: {
      proxyReq: (proxyReq) => {
        proxyReq.removeHeader("x-proxy-token");
        proxyReq.removeHeader("authorization");
      },
      proxyRes: (proxyRes) => {
        proxyRes.headers["x-proxy-by"] = APP_NAME;
      },
      error: (error, req, res) => {
        metrics.errors += 1;
        if (!res.headersSent) {
          res.status(502).json({
            error: "Bad Gateway",
            message: "The configured upstream service could not be reached."
          });
        }
        console.error("Proxy error:", error.message);
      }
    }
  })
);

app.use((req, res) => {
  res.status(404).json({
    error: "Not Found",
    message: "The requested route does not exist."
  });
});

app.use((error, req, res, next) => {
  metrics.errors += 1;
  console.error(error);
  res.status(500).json({
    error: "Internal Server Error",
    message: "An unexpected error occurred."
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`${APP_NAME} listening on port ${PORT}`);
  console.log(`Proxying ${PROXY_PREFIX} -> ${UPSTREAM_URL}`);
});
