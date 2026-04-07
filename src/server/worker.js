const sessions = new Set();

export default {
  async fetch(request, env) {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader !== 'websocket') {
      return new Response('Expected Upgrade: websocket.', { status: 426 });
    }

    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);
    
    server.accept();
    sessions.add(server);

    server.addEventListener('message', event => {
      // Re-transmitir a todos los otros sockets conectados en esta instancia
      for (const session of sessions) {
        if (session !== server) {
          try {
             session.send(event.data);
          } catch(e) {}
        }
      }
    });

    server.addEventListener('close', () => sessions.delete(server));
    server.addEventListener('error', () => sessions.delete(server));

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }
};
