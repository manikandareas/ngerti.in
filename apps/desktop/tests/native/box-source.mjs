// A private RFB fixture for machines without a Unix X server. No TCP listener,
// external screen, clipboard or native input. Only the test pointer is recorded.
import { createServer } from "node:net";

export async function syntheticSource(pipe) {
  const width = 128;
  const height = 96;
  let pointed = false;
  const clients = new Set();
  const server = createServer((socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.write("RFB 003.008\n");
    let frame = Buffer.alloc(0);
    let handshake = 0;
    socket.on("data", (part) => {
      frame = Buffer.concat([frame, part]);
      while (frame.length) {
        const kind = frame[0];
        const size =
          handshake < 3
            ? [12, 1, 1][handshake]
            : kind === 0
              ? 20
              : kind === 2
                ? frame.length < 4
                  ? 4
                  : 4 + 4 * frame.readUInt16BE(2)
                : kind === 3
                  ? 10
                  : kind === 4
                    ? 8
                    : kind === 5
                      ? 6
                      : 0;
        if (!size) {
          socket.destroy();
          return;
        }
        if (frame.length < size) return;
        const message = frame.subarray(0, size);
        frame = frame.subarray(size);
        if (handshake < 3) {
          const reply = [
            [1, 1],
            [0, 0, 0, 0],
            [
              0,
              width,
              0,
              height,
              32,
              24,
              0,
              1,
              0,
              255,
              0,
              255,
              0,
              255,
              16,
              8,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              1,
              84,
            ],
          ][handshake++];
          socket.write(Buffer.from(reply));
        } else if (kind === 3 && message[1] === 0) {
          const pixels = Buffer.alloc(width * height * 4, Buffer.from([255, 0, 255, 0]));
          socket.write(
            Buffer.concat([
              Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, width, 0, height, 0, 0, 0, 0]),
              pixels,
            ]),
          );
        } else if (kind === 5 && message.readUInt16BE(2) === 44 && message.readUInt16BE(4) === 66) {
          pointed = true;
        }
      }
    });
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(pipe, ok));
  return {
    pointed: () => pointed,
    close() {
      for (const socket of clients) socket.destroy();
      server.close();
    },
  };
}
