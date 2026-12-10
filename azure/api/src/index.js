// Azure Static Web Apps API: runs the same Vercel-style handlers from /api (copied to ./vercel-api by the workflow).
const { app } = require("@azure/functions");

const ROUTES = [
  ["admin-login", "admin-login"],
  ["scada/admin-login", "scada/admin-login"],
  ["scada/auth", "scada/auth"],
  ["scada/device-logins", "scada/device-logins"],
  ["scada/password", "scada/password"],
  ["scada/report", "scada/report"],
  ["scada/report/latest", "scada/report/latest"],
  ["scada/plant/current", "scada/plant/current"],
  ["scada/plant/history", "scada/plant/history"],
  ["sb/rest/v1/rpc/{fn}", "sb/rest/v1/rpc/[fn]"],
  ["sb/rest/v1/{table}", "sb/rest/v1/[table]"]
];

function adapt(handler) {
  return async (request) => {
    const u = new URL(request.url);
    const query = Object.fromEntries(u.searchParams);
    Object.assign(query, request.params || {});
    const headers = {};
    request.headers.forEach((v, k) => { headers[k] = v; });
    let body;
    if (!["GET", "HEAD"].includes(request.method)) {
      const raw = await request.text();
      body = raw;
      if (raw && /json/i.test(headers["content-type"] || "")) {
        try { body = JSON.parse(raw); } catch (_) { body = raw; }
      }
    }
    const req = { method: request.method, url: u.pathname + u.search, headers, query, body };

    return new Promise((resolve, reject) => {
      const out = { status: 200, headers: {} };
      const res = {
        get statusCode() { return out.status; },
        set statusCode(v) { out.status = v; },
        setHeader(k, v) { out.headers[k] = String(v); return res; },
        getHeader(k) { return out.headers[k]; },
        status(code) { out.status = code; return res; },
        json(obj) {
          if (!out.headers["Content-Type"]) out.headers["Content-Type"] = "application/json";
          return res.end(JSON.stringify(obj));
        },
        send(data) { return typeof data === "object" && data !== null ? res.json(data) : res.end(data); },
        end(data) { resolve({ status: out.status, headers: out.headers, body: data == null ? "" : data }); return res; }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  };
}

ROUTES.forEach(([route, file], i) => {
  const handler = require("../vercel-api/" + file + ".js");
  app.http("route" + i, {
    route,
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    authLevel: "anonymous",
    handler: adapt(handler)
  });
});
