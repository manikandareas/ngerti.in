import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Execute } from "./installed-api";
import { until } from "./installed-fixture";

type Sample = { pid: number; cpu: number; bytes: number };

// Look only at processes running this installed binary. No window titles,
// screen contents, command lines or environment values enter the report.
function processes(app: string): Sample[] {
  if (process.platform === "win32") {
    const result = Bun.spawnSync(
      [
        "powershell.exe",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `
      $ErrorActionPreference = "Stop"
      $rows = @(Get-Process -Name ngertiin-desktop | Where-Object { $_.Path -eq $env:TEST_APP } |
        ForEach-Object { @{pid=$_.Id;cpu=$_.TotalProcessorTime.TotalMilliseconds;bytes=$_.WorkingSet64} })
      ConvertTo-Json -InputObject $rows -Compress
    `,
      ],
      { env: { ...process.env, TEST_APP: app }, timeout: 7500 },
    );
    if (!result.success) throw Error("Could not measure the installed desktop processes.");
    return JSON.parse(result.stdout.toString());
  }
  const binary = realpathSync(app);
  const hz = Number(Bun.spawnSync(["getconf", "CLK_TCK"]).stdout.toString());
  if (!(hz > 0)) throw Error("Cannot read the process CPU time unit.");
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      try {
        const root = join("/proc", name);
        if (realpathSync(join(root, "exe")) !== binary) return [];
        const stat = readFileSync(join(root, "stat"), "utf8").split(" ");
        const rss = readFileSync(join(root, "status"), "utf8").match(/^VmRSS:\s+(\d+)/m);
        return [
          {
            pid: Number(name),
            cpu: ((Number(stat[13]) + Number(stat[14])) * 1000) / hz,
            bytes: Number(rss?.[1]) * 1024,
          },
        ];
      } catch {
        // Other applications may be private or have exited during enumeration.
        return [];
      }
    });
}

// Count visible changes separately from RFB updates. Compare the same
// changing patch with a static surface, without enforcing a runner speed.
export function watchCapture(app: string, home: string) {
  const initial = processes(app);
  if (initial.length !== 1) throw Error("Expected one installed desktop before sharing.");
  const host = initial[0].pid;
  const workers = () => {
    const all = processes(app);
    if (!all.some((p) => p.pid === host))
      throw Error("The installed desktop ended during capture.");
    return all.filter((p) => p.pid !== host);
  };
  const sample = () => {
    const current = workers();
    if (current.length !== 1) throw Error("Expected one installed display worker.");
    return { ...current[0], at: performance.now() };
  };
  const grant = () => {
    const line = readFileSync(join(home, "tauri.log"), "utf8")
      .split("\n")
      .findLast((l) => l.includes('"desktop.screen.granted"'));
    if (!line) throw Error("Missing screen permission receipt.");
    return Date.parse(JSON.parse(line).at);
  };
  return {
    first() {
      const when = grant();
      if (!Number.isFinite(when)) throw Error("Missing grant time.");
      console.log(
        "Grant to first decoded picture, upper bound in ms",
        Math.max(0, Date.now() - when),
      );
    },
    async exercise(runAsync: Execute) {
      const start = sample();
      const moving = (await runAsync(`
        const patch=document.getElementById("motion-proof");
        const display=window.installedDisplay;
        const before=display.state().updates;
        const start=performance.now(),changes=[];
        let prior=-1;
        try {
          while(performance.now()-start<5300){
            patch.style.width=(55+(Math.round((performance.now()-start)*.17)%225))+"px";
            const pixels=display.marker();
            if (prior!==pixels){prior=pixels;changes.push(performance.now());}
            await new Promise(resolve=>setTimeout(resolve,35));
          }
        } finally {
          patch.style.cssText="position:fixed;inset:0;background:white;z-index:50000";
        }
        const gaps=changes.slice(1).map((t,i)=>t-changes[i]).sort((a,b)=>a-b);
        return [changes.length, Math.round(performance.now()-start), Math.round(gaps[Math.floor(gaps.length*.95)]), display.state().updates-before];
      `)) as number[];
      const changed = sample();
      if (moving[0] < 2 || !moving.every(Number.isFinite))
        throw Error("Missing animated display updates.");
      const [changes, durationMs, gapP95Ms, updates] = moving;
      console.log(
        "Visible screen changes",
        JSON.stringify({ changes, durationMs, gapP95Ms, updates }),
      );
      await Bun.sleep(2200);
      const still = sample();
      await Bun.sleep(5100);
      const end = sample();
      for (const [a, b] of [
        [start, changed],
        [still, end],
      ]) {
        if (a.pid !== end.pid || b.pid !== end.pid || !Number.isFinite(b.bytes + b.cpu + a.cpu))
          throw Error("Display worker changed during sampling.");
        console.log(
          a === start ? "Moving patch" : "Static patch",
          "worker CPU % of one core",
          Math.round((100 * (b.cpu - a.cpu)) / (b.at - a.at)),
          "RSS MiB",
          Math.round(b.bytes / 1048576),
        );
      }
      await runAsync('document.getElementById("motion-proof").remove();return true;');
    },
    async released() {
      await until("all display workers to exit", async () => workers().length === 0, 10000);
      console.log("Verified display workers exited after local stop.");
    },
  };
}
