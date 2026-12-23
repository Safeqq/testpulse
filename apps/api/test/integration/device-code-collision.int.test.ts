import { deviceCodeDto } from "@testpulse/shared";
import { beforeAll, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestApp } from "./helpers.js";

const codes = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock("../../src/modules/devices/domain/codes.js", async (original) => {
  const actual = await original<typeof import("../../src/modules/devices/domain/codes.js")>();
  return { ...actual, generateUserCode: () => codes.queue.shift() ?? actual.generateUserCode() };
});

let app: FastifyInstance;
beforeAll(async () => {
  app = await createTestApp();
});

const create = () => app.inject({ method: "POST", url: "/api/v1/devices/codes", payload: { clientName: "TestPulse Desktop" } });

it("kode pengguna yang sama dengan kode aktif lain diganti kode baru, bukan galat 500", async () => {
  codes.queue = ["TABR-AKAN", "TABR-AKAN", "BARU-2345"];
  const first = await create();
  expect(deviceCodeDto.parse(first.json()).userCode).toBe("TABR-AKAN");
  const second = await create();
  expect(second.statusCode, second.body).toBe(201);
  expect(deviceCodeDto.parse(second.json()).userCode).toBe("BARU-2345");
});
