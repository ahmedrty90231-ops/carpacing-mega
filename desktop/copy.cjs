// copies the web build into the wrapper
const fs = require("node:fs");
const path = require("node:path");

const from = path.join(__dirname, "..", "dist");
const to = path.join(__dirname, "app");
if (!fs.existsSync(path.join(from, "index.html"))) {
  console.error("Сначала соберите игру: npm run build (в корне проекта)");
  process.exit(1);
}
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
