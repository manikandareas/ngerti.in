import type { AvatarConfig } from "./config";
import { renderAvatarSvg } from "./render";

// Keep fur off the animation paint path. Face/state changes reuse the same pixels.
const textures = new Map<string, Promise<string>>();
type PendingTexture = { promise: Promise<string>; users: number };
const pendingTextures = new Map<string, PendingTexture>();
let rasterization: Promise<unknown> = Promise.resolve();

export function furTextureKey(config: AvatarConfig): string {
  return JSON.stringify([config.seed, config.shape, config.color]);
}

export function loadFurTexture(config: AvatarConfig, textureSize = 768, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const key = `${furTextureKey(config)}:${textureSize}`;
  const cached = textures.get(key);
  if (cached) return cached;
  const entry = pendingTextures.get(key);
  if (entry) return retain(entry, signal);
  // Yield before building the fur SVG and decode one surface at a time. A large
  // roster must not block the first conversation paint or flood the image decoder.
  const pendingEntry: PendingTexture = { users: 0, promise: Promise.resolve("") };
  function requireConsumer() {
    if (pendingEntry.users) return;
    if (pendingTextures.get(key) === pendingEntry) pendingTextures.delete(key);
    throw new DOMException("Avatar texture no longer needed.", "AbortError");
  }
  const pending = rasterization
    .then(async () => {
      requireConsumer();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      requireConsumer();
      return rasterize(config, textureSize);
    })
    .then((texture) => {
      // Evict completed textures only; the same recipe may still be requested while queued.
      textures.set(key, pending);
      const oldest = textures.keys().next().value;
      if (textures.size > 16 && oldest !== undefined) textures.delete(oldest);
      return texture;
    })
    .finally(() => {
      if (pendingTextures.get(key) === pendingEntry) pendingTextures.delete(key);
    });
  rasterization = pending.catch(() => {});
  pendingEntry.promise = pending;
  pendingTextures.set(key, pendingEntry);
  return retain(pendingEntry, signal);
}

function retain(entry: PendingTexture, signal?: AbortSignal): Promise<string> {
  entry.users++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    entry.users--;
    signal?.removeEventListener("abort", release);
  };
  signal?.addEventListener("abort", release, { once: true });
  return entry.promise.finally(release);
}

async function rasterize(config: AvatarConfig, textureSize: number): Promise<string> {
  const source = renderAvatarSvg(config, { surfaceOnly: true }).replace(
    'width="200" height="200"',
    `width="${textureSize}" height="${textureSize}"`,
  );
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (typeof createImageBitmap === "function")
      bitmap = await createImageBitmap(image).catch(() => undefined);
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = textureSize;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Avatar texture canvas unavailable.");
    context.drawImage(bitmap ?? image, 0, 0, textureSize, textureSize);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error("Avatar texture encoding failed."))),
        "image/png",
      ),
    );
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Avatar texture could not be read."));
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}
