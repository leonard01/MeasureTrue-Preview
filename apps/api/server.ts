import { buildApp } from "./app.ts";
import { connect } from "./provider.ts";
const client = await connect();
const app = await buildApp(
  process.env.MT_DB ?? ".measuretrue/reviews.db",
  true,
  client?.reviewer,
  client?.tester,
  undefined,
);
console.log(
  "MeasureTrue • " +
    (await app.listen({
      host: "127.0.0.1",
      port: Number(process.env.PORT ?? 4289),
    })),
);
for (const s of ["SIGINT", "SIGTERM"]) process.once(s, () => app.close());
