import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { deflateRawSync } from "node:zlib";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");
const releaseDir = path.join(rootDir, "release");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(mtime) {
  const date = new Date(mtime);
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function assertManifestValid(manifest) {
  if (manifest.manifest_version !== 3) {
    throw new Error(
      `Expected manifest_version 3, got ${manifest.manifest_version}`,
    );
  }
  if (
    typeof manifest.name !== "string" ||
    manifest.name.length === 0 ||
    manifest.name.length > 75
  ) {
    throw new Error("manifest.json name must be 1..75 characters.");
  }
  if (
    typeof manifest.description !== "string" ||
    manifest.description.length === 0 ||
    manifest.description.length > 132
  ) {
    throw new Error(
      `manifest.json description must be 1..132 characters (got ${manifest.description?.length ?? 0}).`,
    );
  }
  if (
    typeof manifest.version !== "string" ||
    !/^\d+(?:\.\d+){0,3}$/.test(manifest.version)
  ) {
    throw new Error(`Invalid extension version: ${manifest.version}`);
  }
}

function declaredPaths(manifest) {
  const paths = new Set(["manifest.json"]);
  for (const icon of Object.values(manifest.icons ?? {})) paths.add(icon);
  for (const icon of Object.values(manifest.action?.default_icon ?? {})) {
    paths.add(icon);
  }
  if (manifest.background?.service_worker) {
    paths.add(manifest.background.service_worker);
  }
  if (manifest.action?.default_popup) {
    paths.add(manifest.action.default_popup);
  }
  for (const script of manifest.content_scripts ?? []) {
    for (const file of script.js ?? []) paths.add(file);
    for (const file of script.css ?? []) paths.add(file);
  }
  return [...paths];
}

async function collectFiles(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(dir, entry.name);
    const zipPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath, zipPath)));
    } else if (entry.isFile() && !entry.name.endsWith(".map")) {
      files.push({ fullPath, zipPath });
    }
  }
  return files;
}

function buildZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.zipPath, "utf8");
    const crc = crc32(entry.data);
    const deflated = deflateRawSync(entry.data, { level: 9 });
    const useDeflate = deflated.length < entry.data.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : entry.data;
    const { dosTime, dosDate } = toDosDateTime(entry.mtimeMs);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localChunks.push(local, payload);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralChunks.push(central);
    offset += local.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

const manifest = JSON.parse(
  await readFile(path.join(rootDir, "manifest.json"), "utf8"),
);
assertManifestValid(manifest);

execFileSync(process.execPath, ["build.mjs"], {
  cwd: rootDir,
  stdio: "inherit",
});

const fileList = await collectFiles(distDir);
const zipPaths = new Set(fileList.map((file) => file.zipPath));
for (const required of declaredPaths(manifest)) {
  if (!zipPaths.has(required)) {
    throw new Error(`Missing required dist file for store zip: ${required}`);
  }
}

const entries = await Promise.all(
  fileList.map(async ({ fullPath, zipPath }) => {
    const [data, info] = await Promise.all([
      readFile(fullPath),
      stat(fullPath),
    ]);
    return { zipPath, data, mtimeMs: info.mtimeMs };
  }),
);

await mkdir(releaseDir, { recursive: true });
const outFile = path.join(
  releaseDir,
  `autofill-email-codes-v${manifest.version}.zip`,
);
const archive = buildZip(entries);
await writeFile(outFile, archive);

process.stdout.write(
  `Packed ${entries.length} files (${archive.length} bytes) -> ${outFile}\n`,
);
