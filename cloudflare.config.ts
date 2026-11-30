import { bindings, defineConfig } from "cf/config";

const localDatabase = "00000000-0000-4000-8000-000000000001";

export default defineConfig(({ mode }) => {
  const production = mode === "production";
  const id = production ? process.env.SHITI_D1_ID : localDatabase;
  if (
    production &&
    (!id ||
      id === localDatabase ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
  ) {
    throw new Error("请将 SHITI_D1_ID 设为线上 D1 数据库的 UUID。");
  }
  return {
    worker: {
      name: "shiti-quiz-studio",
      entrypoint: "src/worker.js",
      ...(production ? { domains: ["shiti.apexdaishi.xyz"] } : {}),
      compatibilityDate: "2026-11-27",
      assets: { runWorkerFirst: ["/admin", "/admin/*", "/api/*"] },
      env: {
        ASSETS: bindings.assets(),
        DB: bindings.d1({ name: "shiti-db", id }),
      },
      observability: {
        enabled: true,
        headSamplingRate: 0.03,
        traces: { enabled: true, headSamplingRate: 0.01 },
      },
    },
  };
});
