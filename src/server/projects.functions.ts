import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";

export type CloudProject = {
  id: string;
  name: string;
  payload: string;
  updatedAt: string;
};

function cleanId(value: unknown): string {
  const id = String(value ?? "");
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) throw new Error("Invalid project id");
  return id;
}

export const listCloudProjects = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{ id: string; name: string; payload: string; updated_at: string }>`
      select id, name, payload, updated_at::text as updated_at
      from studio_projects
      where user_id = ${context.userId}
      order by updated_at desc
    `;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      payload: row.payload,
      updatedAt: row.updated_at,
    })) satisfies CloudProject[];
  });

export const saveCloudProject = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Missing project");
    const raw = input as { id?: unknown; name?: unknown; payload?: unknown };
    const id = cleanId(raw.id);
    const name = String(raw.name ?? "Untitled").trim().slice(0, 80) || "Untitled";
    const payload = String(raw.payload ?? "");
    if (payload.length < 2 || payload.length > 400_000) throw new Error("Project payload is the wrong size");
    JSON.parse(payload);
    return { id, name, payload };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`
      insert into studio_projects (id, user_id, name, payload, updated_at)
      values (${data.id}, ${context.userId}, ${data.name}, ${data.payload}, now())
      on conflict (id) do update
        set name = excluded.name,
            payload = excluded.payload,
            updated_at = now()
        where studio_projects.user_id = ${context.userId}
    `;
    return { ok: true as const };
  });

export const deleteCloudProject = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanId(input))
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    await sql`delete from studio_projects where id = ${id} and user_id = ${context.userId}`;
    return { ok: true as const };
  });
