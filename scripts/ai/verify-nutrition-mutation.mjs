import { run } from "./verify-backend-mutation.mjs";

run(["recipes", ...process.argv.slice(2)]);
