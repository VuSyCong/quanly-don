import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

// postgres.js chỉ kết nối khi có truy vấn đầu tiên, nên lúc build không cần DATABASE_URL thật
function client() {
  return postgres(process.env.DATABASE_URL ?? "postgres://localhost:5432/missing", { max: Number(process.env.DB_POOL_MAX ?? 10) });
}

const pg = globalForDb.pg ?? client();
if (process.env.NODE_ENV !== "production") globalForDb.pg = pg;

export const db = drizzle(pg, { schema });
export type Db = typeof db;
export { schema };
