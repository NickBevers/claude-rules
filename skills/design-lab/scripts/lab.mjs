#!/usr/bin/env node
// Usage: node lab.mjs doctor
//        node lab.mjs setup <lab folder>
//        node lab.mjs board <lab folder>/lab.json
// setup and board open a page, wait for the person, save the answer and exit.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const [command, file] = process.argv.slice(2);
const MAX_BODY = 1_000_000;

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const readAsset = (name) =>
  readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

function run(bin, args) {
  // npm installs CLIs as .cmd files on Windows, and those only start in a shell.
  const result = spawnSync(bin, args, {
    encoding: "utf8",
    timeout: 15_000,
    shell: process.platform === "win32",
  });
  return result.error || result.status !== 0
    ? null
    : (result.stdout || result.stderr).trim();
}

const claudeReady = () =>
  /"loggedIn":\s*true/.test(run("claude", ["auth", "status"]) ?? "");
const codexReady = () => run("codex", ["login", "status"]) !== null;

function doctor() {
  const claude = run("claude", ["--version"]);
  const codex = run("codex", ["--version"]);
  const blenderApp = "/Applications/Blender.app/Contents/MacOS/Blender";
  const row = (name, value) => console.log(`${name.padEnd(16)} ${value}`);

  row("Claude Code", claude ?? "not installed");
  if (claude) row("  login", claudeReady() ? "ok" : "not logged in");
  row("Codex", codex ?? "not installed");
  if (codex) row("  login", codexReady() ? "ok" : "not logged in");
  row(
    "Blender",
    run("blender", ["--version"])?.split("\n")[0] ??
      (existsSync(blenderApp) ? blenderApp : "not installed")
  );
  row(
    "NVIDIA GPU",
    run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"]) ??
      "none found"
  );
  row("ffmpeg", run("ffmpeg", ["-version"]) ? "ok" : "not installed");
  row("Meshy CLI", run("meshy", ["--version"]) ?? "not installed");
  row("Tripo CLI", run("tripo", ["--version"]) ?? "not installed");

  const results = join(homedir(), ".design-lab", "results.md");
  row("Past results", existsSync(results) ? results : "none yet");
}

// Serves one page on this machine only and resolves with what it sends back.
// The pages under comparison run in frames on other ports, so the secret path
// and the JSON content type keep them from answering for the person.
function ask(template, data) {
  const html = readAsset(template).replace("__DATA__", () =>
    JSON.stringify(data).replaceAll("<", "\\u003c")
  );
  const path = `/${randomBytes(16).toString("hex")}/`;

  return new Promise((done) => {
    const server = createServer((request, response) => {
      const host = `127.0.0.1:${server.address().port}`;
      const reply = (status, body = "", type = "text/plain") => {
        response.writeHead(status, {
          "content-type": `${type}; charset=utf-8`,
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
        });
        response.end(body);
      };

      if (request.url !== path || request.headers.host !== host) {
        return reply(404);
      }
      if (request.method === "GET") return reply(200, html, "text/html");
      if (
        request.method !== "POST" ||
        request.headers["content-type"] !== "application/json"
      ) {
        return reply(405);
      }

      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        body += chunk;
        if (body.length > MAX_BODY) request.destroy();
      });
      request.on("end", () => {
        let answer;
        try {
          answer = JSON.parse(body);
        } catch {
          return reply(400);
        }
        response.on("finish", () => {
          server.close();
          server.closeAllConnections();
          done(answer);
        });
        reply(204);
      });
    });

    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}${path}`;
      console.log(`Waiting for the person at ${url}`);
      if (process.env.DESIGN_LAB_NO_OPEN) return;
      const [opener, ...args] = {
        darwin: ["open"],
        win32: ["cmd", "/c", "start", '""'],
      }[process.platform] ?? ["xdg-open"];
      spawn(opener, [...args, url], {
        stdio: "ignore",
        windowsVerbatimArguments: true,
      }).on("error", () => {});
    });
  });
}

async function setup() {
  const folder = resolve(file);
  const target = join(folder, "setup.json");
  mkdirSync(folder, { recursive: true });

  const ready = { claude: claudeReady(), codex: codexReady() };
  const models = Object.entries(readJson(new URL("./models.json", import.meta.url)))
    .flatMap(([provider, list]) =>
      list.map((model) => ({ ...model, provider, ready: ready[provider] }))
    );
  // The agent can write a draft first, so the form opens with its suggestions.
  const draft = existsSync(target) ? readJson(target) : {};

  const answer = await ask("setup.html", { models, draft });
  writeFileSync(target, JSON.stringify(answer, null, 2));
  console.log(`Saved ${target}\n${JSON.stringify(answer, null, 2)}`);
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function board() {
  const path = resolve(file);
  const lab = readJson(path);
  if (!Array.isArray(lab.variants) || lab.variants.length < 2) {
    throw new Error("lab.json needs at least two variants");
  }
  for (const { url } of lab.variants) {
    if (!/^https?:$/.test(new URL(url).protocol)) {
      throw new Error(`Not a web address: ${url}`);
    }
  }

  const keyed = shuffle(lab.variants).map((variant, index) => ({
    letter: String.fromCharCode(65 + index),
    ...variant,
  }));
  // Only the letter and address reach the page, so the source gives nothing away.
  const data = {
    title: String(lab.title ?? "Design lab"),
    created: new Date().toISOString(),
    variants: keyed.map(({ letter, url }) => ({ letter, url })),
  };

  const folder = dirname(path);
  writeFileSync(join(folder, "key.json"), JSON.stringify(keyed, null, 2));

  const answer = await ask("board.html", data);
  writeFileSync(join(folder, "result.json"), JSON.stringify(answer, null, 2));
  console.log(`Result:\n${JSON.stringify(answer, null, 2)}`);
  console.log(`Key:\n${JSON.stringify(keyed, null, 2)}`);
}

if (command === "doctor") doctor();
else if (command === "setup" && file) await setup();
else if (command === "board" && file) await board();
else {
  console.error("Usage: lab.mjs doctor | setup <folder> | board <lab.json>");
  process.exit(1);
}
