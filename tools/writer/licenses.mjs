import { readFile, writeFile } from "node:fs/promises";
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const notices = [];
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path || info.dev) continue;
  notices.push(path.slice("node_modules/".length) + " " + info.version + "\n" + await readFile(path + "/LICENSE", "utf8"));
}
await writeFile("../../static/admin/writer-LICENSE.txt", notices.join("\n"));
