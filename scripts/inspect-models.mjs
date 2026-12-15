// inspect-models.mjs - print a summary of every public/models/*.glb file.
// Parses the GLB JSON chunk by hand (no dependencies).
// Usage: node scripts/inspect-models.mjs [dir]   (default: public/models)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(HERE, "..", "public", "models");

function readGlbJson(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 20 || buf.toString("ascii", 0, 4) !== "glTF") throw new Error("not a GLB");
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.toString("ascii", 16, 20);
  if (chunkType !== "JSON") throw new Error("first chunk is not JSON");
  return { json: JSON.parse(buf.toString("utf8", 20, 20 + chunkLen)), bytes: buf.length };
}

// column-major 4x4 helpers
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function localMatrix(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z] = n.translation || [0, 0, 0];
  const [qx, qy, qz, qw] = n.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale || [1, 1, 1];
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    x, y, z, 1,
  ];
}
function xform(m, p) {
  const [x, y, z] = p;
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function primTriangles(prim, json) {
  const mode = prim.mode ?? 4;
  const n = prim.indices !== undefined
    ? json.accessors[prim.indices].count
    : json.accessors[prim.attributes.POSITION].count;
  if (mode === 4) return Math.floor(n / 3);
  if (mode === 5 || mode === 6) return Math.max(0, n - 2);
  return 0;
}

function analyse(file) {
  const { json, bytes } = readGlbJson(file);
  const nodes = json.nodes || [];
  const meshes = json.meshes || [];
  const accessors = json.accessors || [];

  // world AABB via node hierarchy (corners of each primitive AABB transformed; approximate)
  const worldMat = new Array(nodes.length);
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach((c) => (parent[c] = i)));
  const worldOf = (i) => {
    if (worldMat[i]) return worldMat[i];
    const local = localMatrix(nodes[i]);
    worldMat[i] = parent[i] >= 0 ? mul(worldOf(parent[i]), local) : local;
    return worldMat[i];
  };
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let hasBox = false;
  const meshTris = meshes.map((m) => (m.primitives || []).reduce((s, p) => s + primTriangles(p, json), 0));
  let triangles = 0;
  const useNodes = nodes.some((n) => n.mesh !== undefined);
  const visitMesh = (meshIdx, matrix) => {
    for (const prim of meshes[meshIdx].primitives || []) {
      const acc = accessors[prim.attributes.POSITION];
      if (!acc || !acc.min || !acc.max) continue;
      hasBox = true;
      for (let c = 0; c < 8; c++) {
        const p = xform(matrix, [c & 1 ? acc.max[0] : acc.min[0], c & 2 ? acc.max[1] : acc.min[1], c & 4 ? acc.max[2] : acc.min[2]]);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
      }
    }
  };
  if (useNodes) {
    nodes.forEach((n, i) => {
      if (n.mesh === undefined) return;
      visitMesh(n.mesh, worldOf(i));
      triangles += meshTris[n.mesh];
    });
  } else {
    meshes.forEach((_, mi) => visitMesh(mi, I));
    triangles = meshTris.reduce((a, b) => a + b, 0);
  }

  const anims = (json.animations || []).map((a, idx) => {
    let dur = 0;
    for (const s of a.samplers || []) {
      const acc = accessors[s.input];
      if (acc && acc.max && acc.max[0] > dur) dur = acc.max[0];
    }
    return { name: a.name || `#${idx}`, duration: dur, channels: (a.channels || []).length };
  });

  return {
    bytes,
    bbox: hasBox ? { min, max, size: max.map((v, k) => v - min[k]) } : null,
    triangles,
    meshes: meshes.length,
    nodes: nodes.length,
    skins: (json.skins || []).length,
    materials: (json.materials || []).length,
    anims,
  };
}

const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".glb")).sort();
console.log(`# model report: ${files.length} files in ${dir}`);
console.log("# bbox = raw model units, AABB of POSITION accessors transformed by node hierarchy (approx.)");
console.log("");
let totalBytes = 0;
for (const f of files) {
  const file = path.join(dir, f);
  try {
    const r = analyse(file);
    totalBytes += r.bytes;
    console.log(`== ${f}  ${(r.bytes / 1024).toFixed(0)} KB`);
    if (r.bbox) {
      const s = r.bbox.size.map((v) => v.toFixed(2));
      console.log(`   bbox size: ${s[0]} x ${s[1]} x ${s[2]}   min [${r.bbox.min.map((v) => v.toFixed(2)).join(", ")}]  max [${r.bbox.max.map((v) => v.toFixed(2)).join(", ")}]`);
    } else {
      console.log("   bbox size: n/a");
    }
    console.log(`   triangles: ${r.triangles}   meshes: ${r.meshes}   nodes: ${r.nodes}   skins: ${r.skins}   materials: ${r.materials}`);
    if (r.anims.length === 0) {
      console.log("   animations: none");
    } else {
      console.log(`   animations: ${r.anims.length}`);
      for (const a of r.anims) console.log(`     - "${a.name}"  ${a.duration.toFixed(2)} s  (${a.channels} channels)`);
    }
  } catch (e) {
    console.log(`== ${f}  ERROR ${e.message}`);
  }
  console.log("");
}
console.log(`# total size: ${(totalBytes / 1048576).toFixed(2)} MB`);
