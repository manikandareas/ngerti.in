import { join } from "node:path";
import type { Execute } from "./installed-api";
import { until } from "./installed-fixture";
import { desktop, run } from "./toolchain";

export async function checkVoice(
  app: string,
  client: { evaluate: Execute; actions: (actions: unknown[]) => Promise<unknown> },
) {
  if (process.env.NGERTIIN_TEST_AUDIO !== "1") return;
  const linux = process.platform === "linux";
  const { evaluate, actions } = client;
  const dialog = (answer: string) =>
    run(["bash", join(desktop, "tests/native/linux-window.sh"), app, answer], desktop);
  const click = async (label: string) => {
    const { x, y } = await until(
      `the ${label} action`,
      async () =>
        (await evaluate(
          `const b=[...document.querySelectorAll('button')].find(e=>{
        if (e.ariaLabel!==arguments[0] || e.disabled || !e.getClientRects().length) return false;
        const r=e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
      if(!b)return false;
      const r=b.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};`,
          label,
        )) as { x: number; y: number } | false,
      12500,
    );
    await actions([
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", origin: "viewport", x, y, duration: 0 },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ]);
  };
  if (!linux) {
    // Keep physical devices out of hosted tests. The actual WebView2
    // MediaRecorder, multipart upload and composer remain in the loop.
    await evaluate(`let attempts=0;
      window.samples=[];
      // Hold the mock on the navigator for the entire test. A browser can
      // recreate the MediaDevices JS wrapper between WebDriver calls.
      const getUserMedia=async () => {
        attempts++;
        if(attempts===1)throw new DOMException('No consent','NotAllowedError');
        if(attempts===2)throw new DOMException('Missing device','NotFoundError');
        const ctx=new AudioContext();
        const tone=ctx.createOscillator(), output=ctx.createMediaStreamDestination();
        tone.connect(output);
        await ctx.resume();
        tone.start();
        window.samples.push({ctx,tone,track:output.stream.getAudioTracks()[0]});
        return output.stream;
      };
      Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia}});`);
  }
  try {
    if (linux) await dialog("focus");
    await click("Voice input");
    if (linux) {
      await dialog("deny");
      await Bun.sleep(550);
    } else {
      // The pointer can pause a toast over the compact composer. Explicitly
      // close the matching error before the next real pointer interaction.
      const acknowledge = async (message: string) => {
        const visible = () =>
          evaluate(
            `return [...document.querySelectorAll(".t-toast")].some(
          el=>el.getClientRects().length && el.innerText.includes(arguments[0])
        );`,
            message,
          );
        await until("the microphone message action", visible, 6000);
        await evaluate(
          `const toast=[...document.querySelectorAll(".t-toast")].find(
          el=>el.innerText.includes(arguments[0])
        );
        toast?.querySelector('[aria-label="Dismiss"]')?.click();`,
          message,
        );
        await until("the microphone dismissal action", async () => !(await visible()), 6000);
      };
      await acknowledge("Allow Ngertiin to use the microphone");
      await click("Voice input");
      await acknowledge("No microphone was found");
    }
    for (const label of ["Discard recording", "Stop and insert text"]) {
      if (linux) await dialog("focus");
      await click("Voice input");
      if (linux) await dialog("allow");
      await until(
        "the recording action",
        async () =>
          evaluate(`return !!document.querySelector('[aria-label="Recording voice input"]')`),
        15000,
      );
      await Bun.sleep(1550);
      await click(label);
      await until(
        "the stopped recording action",
        async () =>
          evaluate(
            `return !document.querySelector('[aria-label="Recording voice input"]') && (window.samples??[]).every(s=>s.track.readyState==="ended")`,
          ),
        15000,
      );
    }
    await until(
      "the dictation insertion action",
      async () =>
        evaluate(
          `return [...document.querySelectorAll('.atlas-composer')].some(e=>e.innerText.includes('Desktop sample 1 accepted'))`,
        ),
      12000,
    );
    console.log(
      "Verified microphone refusal, retry, recording, discard, multipart upload and insertion with synthetic audio and a local transcription reply.",
    );
  } catch (error) {
    // Only fixed action states are safe to copy out of the composer.
    const state =
      await evaluate(`const b=document.querySelector('button[aria-label="Voice input"]');
      const r=b?.getBoundingClientRect();
      const hit=r && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      const has=(text)=>[...document.querySelectorAll('.t-toast')].some(e=>e.innerText.includes(text));
      return {
        button:!!b, disabled:!!b?.disabled, covered:!!hit && !b.contains(hit),
        toast:!!hit?.closest('.t-toast'), recording:!!document.querySelector('[aria-label="Recording voice input"]'),
        error:has('Voice input failed'), empty:has('No speech was heard'),
        samples:window.samples?.length,
      };`).catch(() => undefined);
    if (state) console.error("Dictation state", state);
    throw error;
  } finally {
    if (!linux)
      await evaluate(
        `for(const {ctx,tone,track} of window.samples){track.stop();tone.stop();ctx.close()}delete window.samples;delete navigator.mediaDevices;`,
      );
  }
}
