// API tiruan kecil untuk smoke test aplikasi terpaket: respons tetap untuk endpoint yang dipakai desktop.
import { createServer } from "node:http";

export const SMOKE_TOKEN = "tpd_smoke-test-token-for-packaged-desktop-app-1";

const SUMMARY = {
  projects: [
    {
      slug: "toko-demo",
      name: "Toko Demo",
      role: "admin",
      branch: "main",
      lastRun: { id: "11111111-1111-4111-8111-111111111111", status: "failed", failed: 3, total: 40, createdAt: "2026-11-30T10:00:00.000Z", path: "/p/toko-demo/runs/11111111-1111-4111-8111-111111111111" },
      flakyCount: 2,
      awaitingTriage: 1,
    },
  ],
};
const PROJECTS = [{ slug: "toko-demo", name: "Toko Demo", role: "admin" }];

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

/** Menjalankan API tiruan di port bebas; `requests` mencatat "METHOD path" setiap permintaan. */
export async function startMockApi() {
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    requests.push(`${req.method} ${url.pathname}`);
    if (url.pathname === "/api/v1/devices/codes" && req.method === "POST") {
      return send(res, 201, { deviceCode: "smoke-device-code", userCode: "ABCD-2345", verificationUrl: "http://127.0.0.1/connect?code=ABCD-2345", expiresIn: 600, interval: 5 });
    }
    if (url.pathname === "/api/v1/devices/token" && req.method === "POST") {
      return send(res, 400, { error: { code: "AUTHORIZATION_PENDING", message: "Menunggu persetujuan" } });
    }
    if (url.pathname.startsWith("/api/v1/desktop/")) {
      if (req.headers.authorization !== `Bearer ${SMOKE_TOKEN}`) return send(res, 401, { error: { code: "UNAUTHENTICATED", message: "Harus login" } });
      if (url.pathname === "/api/v1/desktop/feed") return send(res, 200, { events: [], nextCursor: "smoke-cursor", gap: false });
      if (url.pathname === "/api/v1/desktop/summary") return send(res, 200, SUMMARY);
      if (url.pathname === "/api/v1/desktop/projects") return send(res, 200, PROJECTS);
      if (url.pathname === "/api/v1/desktop/session" && req.method === "DELETE") return send(res, 204);
    }
    return send(res, 404, { error: { code: "NOT_FOUND", message: "Tidak ditemukan" } });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
