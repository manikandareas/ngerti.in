export function openSocket(path: string) {
  const url = new URL(`/_workspace/streams/teams/${path}`, location.origin)

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  return new WebSocket(url)
}

export function send(socket: WebSocket, data: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 256 * 1024) {
    socket.close(4000, 'The runtime connection is congested')

    return
  }
  socket.send(data)
}
