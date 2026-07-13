# Aether Secure Proxy

A Render-ready, single-upstream reverse proxy with:

- A polished responsive dashboard
- Bearer-token protection
- Rate limiting
- Security headers
- Health checking
- Request counters and recent request telemetry
- WebSocket support
- A fixed upstream destination to prevent open-proxy abuse

## Important security model

This project is intentionally **not** an anonymous open proxy. It forwards only to the single host configured in `UPSTREAM_URL`.

Do not use it to bypass access controls, evade network restrictions, or relay traffic to systems you do not own or have permission to access.

## Deploy to Render

1. Create a new GitHub repository.
2. Upload all project files to the repository.
3. In Render, choose **New → Blueprint**.
4. Select the repository containing `render.yaml`.
5. During setup, set `UPSTREAM_URL` to the service you control, such as:
   `https://api.yourdomain.com`
6. Deploy.
7. Open the Render service's **Environment** page to copy:
   - `DASHBOARD_TOKEN`
   - `PROXY_TOKEN`

## Dashboard

Open your Render URL and enter `DASHBOARD_TOKEN`.

The dashboard token is saved only in the browser's session storage and is cleared when the browser session ends.

## Proxy usage

Assuming your Render URL is:

```text
https://aether-secure-proxy.onrender.com
```

And the configured prefix is `/proxy`, request:

```bash
curl \
  -H "Authorization: Bearer YOUR_PROXY_TOKEN" \
  "https://aether-secure-proxy.onrender.com/proxy/api/example"
```

This forwards the request to:

```text
UPSTREAM_URL/api/example
```

You may also send the token using:

```text
X-Proxy-Token: YOUR_PROXY_TOKEN
```

## Local development

```bash
cp .env.example .env
npm install
npm run dev
```

Then open:

```text
http://localhost:3000
```

## Environment variables

| Variable | Required | Description |
|---|---:|---|
| `UPSTREAM_URL` | Yes | Fixed destination for proxy traffic |
| `DASHBOARD_TOKEN` | Recommended | Protects dashboard status API |
| `PROXY_TOKEN` | Recommended | Protects proxy traffic |
| `PROXY_PREFIX` | No | Defaults to `/proxy` |
| `VERIFY_TLS` | No | Defaults to `true` |
| `GENERAL_RATE_LIMIT` | No | Requests per minute, defaults to 240 |
| `PROXY_RATE_LIMIT` | No | Proxy requests per minute, defaults to 120 |
