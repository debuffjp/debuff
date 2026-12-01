// Differential fuzzing: random programs from gen.ts run on WebGL2, WebGPU and the CPU twin with verify. Integer
// results must match exactly; float results within a relative tolerance, since the twin computes in doubles. Programs
// run 16 to a shader; a failing one is shrunk to the smallest program that still fails the same way, and printed.
// node fuzz/run.mts [count] [first seed]
import { launchBrowser, verify } from "../src/verify.ts";
import { batch, type Program, program, shrinks, source, text } from "./gen.ts";

const count = Number(process.argv[2] ?? 200);
const first = Number(process.argv[3] ?? 1);
const W = 16;
const H = 8;
const BATCH = 16;
const REL = 1e-3;

type Browser = Awaited<ReturnType<typeof launchBrowser>>;

/** The first disagreement of each program, or undefined where it agrees. */
async function checkAll(ps: Program[], browser: Browser): Promise<(string | undefined)[]> {
  const one = async () => {
    const out: (string | undefined)[] = [];
    for (const p of ps) out.push((await checkAll([p], browser))[0]);
    return out;
  };
  let r: Awaited<ReturnType<typeof verify>>;
  try {
    const src = ps.length === 1 ? source(ps[0] as Program) : batch(ps);
    r = await verify({
      source: src,
      entry: "fz",
      width: W,
      height: H * ps.length,
      tolerance: Number.POSITIVE_INFINITY,
      f32: true,
      browser,
    });
  } catch (e) {
    return ps.length > 1 ? one() : [`compile: ${(e as Error).message.split("\n")[0]}`];
  }
  const out: (string | undefined)[] = ps.map(() => undefined);
  for (const t of ["webgl2", "webgpu"] as const) {
    const rep = r[t];
    if (!rep || rep.error || !rep.values) return ps.length > 1 ? one() : [`${t}: ${rep?.error?.split("\n")[0] ?? "no values"}`];
    for (let i = 0; i < r.cpu.length; i++) {
      const g = rep.values[i] as number;
      const c = r.cpu[i] as number;
      const k = i & 3;
      const y = Math.floor((i >> 2) / W);
      const n = Math.floor(y / H);
      // An integer made from a float (i32(x), vec2i(v)) can land one apart when x sits on a whole number.
      const slack = k >= 2 && /[iu]32\(clamp|vec2i\((?!i)/.test(text((ps[n] as Program)[k] as Program[number])) ? 1 : 0;
      const bad = k >= 2 ? Math.abs(g - c) > slack : !(Math.abs(g - c) <= REL * (1 + Math.abs(c)) || (Number.isNaN(g) && Number.isNaN(c)));
      if (bad && !out[n]) out[n] = `${t}: r${k} at (${(i >> 2) % W}, ${y % H}): gpu ${g}, cpu ${c}`;
    }
  }
  return out;
}
async function check(p: Program, _: Browser): Promise<string | undefined> {
  let w = (await checkAll([p], browser))[0];
  if (lost(w)) {
    await browser.close();
    browser = await launchBrowser();
    w = (await checkAll([p], browser))[0];
  }
  return w;
}

async function shrink(p: Program, browser: Browser, why: string): Promise<[Program, string]> {
  // Same target and result, so shrinking doesn't wander to another bug.
  const kind = (w: string) => w.split(" at ")[0];
  for (let changed = true; changed; ) {
    changed = false;
    for (const q of shrinks(p)) {
      const w = await check(q, browser);
      if (w && kind(w) === kind(why)) {
        p = q;
        why = w;
        changed = true;
        break;
      }
    }
  }
  return [p, why];
}

// GLSL ES and WGSL give these no exact precision, so one that feeds a rounding step (floor, i32, a comparison) can
// land on the other side of it. A shrunk failure built on one is reported apart from the failures.
const IMPRECISE = /\b(pow|exp|log|sin|cos|tanh|atan2|sqrt|length|distance)\(/;

// Chromium's WebGPU adapter can go away after some hundreds of devices; a fresh browser brings it back.
let browser = await launchBrowser();
const lost = (w: string | undefined) => !!w && /no WebGPU adapter|device (was )?lost|Instance dropped/i.test(w);
const failures: string[] = [];
let imprecise = 0;
let angle = 0;
// The same Chromium on ANGLE's GL backend, to tell an ANGLE D3D11 bug from lockstep's.
let alt: Browser | undefined;
const t0 = performance.now();
try {
  for (let base = first; base < first + count; base += BATCH) {
    const seeds = Array.from({ length: Math.min(BATCH, first + count - base) }, (_, j) => base + j);
    let results = await checkAll(
      seeds.map((s) => program(s)),
      browser,
    );
    if (results.some(lost)) {
      await browser.close();
      browser = await launchBrowser();
      results = await checkAll(
        seeds.map((s) => program(s)),
        browser,
      );
    }
    for (const [j, seed] of seeds.entries()) {
      const why = results[j];
      if (!why) continue;
      const [small, smallWhy] = await shrink(program(seed), browser, why);
      const k = Number(/: r(\d)/.exec(smallWhy)?.[1] ?? -1);
      const culprit = k >= 0 ? text(small[k] as Program[number]) : "";
      if (smallWhy.startsWith("webgl2:")) {
        alt ??= await launchBrowser(["--use-angle=gl"]);
        // WebGPU doesn't start on this backend, so only WebGL2 counts here.
        if (!(await checkAll([small], alt))[0]?.startsWith("webgl2:")) {
          angle++;
          console.log(
            `seed ${seed}: ANGLE D3D11 only (ANGLE GL agrees), ${smallWhy}\n${small.map((n, i) => `  r${i} = ${text(n)}`).join("\n")}`,
          );
          continue;
        }
      }
      if (IMPRECISE.test(culprit)) {
        imprecise++;
        console.log(`seed ${seed}: imprecise builtin, ${smallWhy}\n  r${k} = ${culprit}`);
        continue;
      }
      // Float division isn't correctly rounded on GPUs, so a float remainder whose quotient sits on a whole number
      // can come out as 0 on one side and the divisor on the other.
      if (/% \(abs\(|mod\(/.test(culprit)) {
        imprecise++;
        console.log(`seed ${seed}: float remainder, ${smallWhy}\n  r${k} = ${culprit}`);
        continue;
      }
      if (lost(smallWhy)) {
        console.log(`seed ${seed}: skipped, ${smallWhy}`);
        continue;
      }
      const msg = `seed ${seed}: ${smallWhy}\n${small.map((n, i) => `  r${i} = ${text(n)}`).join("\n")}`;
      console.log(msg);
      failures.push(msg);
    }
  }
} finally {
  await browser.close();
  await alt?.close();
}
const s = (performance.now() - t0) / 1000;
console.log(`${count} programs, ${failures.length} failing, ${imprecise} on GPU rounding, ${angle} ANGLE D3D11 only, ${s.toFixed(1)} s`);
process.exitCode = failures.length ? 1 : 0;
