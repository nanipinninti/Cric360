// Vercel runs this file. "pnpm build:vercel" makes the server beside it from
// apps/api/src/vercel.ts, so Vercel does not have to translate TypeScript.
export { default } from "../apps/api/dist/vercel.js";
