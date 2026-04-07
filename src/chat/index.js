const dgram = require("dgram");
const WebSocket = require("ws");
const readline = require("readline");
const { encrypt, decrypt } = require("../utils/crypto");
const { getLocalIps } = require("../utils/network");
const { getUserEmoji } = require("../utils/emojis");

function startChat(onExit, mode = 'udp') {
  console.clear();
  const PORT = 41234;
  const BROADCAST_IP = "172.16.41.255"; 
  const CLOUD_URL = "wss://chat-backend.marioarita502.workers.dev";
  let socket;

  let username = "";
  let currentChat = "";
  let knownUsers = new Set();
  let typingUsers = new Map();
  let lastSeen = new Map();

  let pendingRPS = new Map(); 
  let incomingRPS = new Set();
  let dotCount = 0;
  let animationInterval;

  function completer(line) {
    const completions = [
      ...Array.from(knownUsers).map(u => `/chat ${u}`),
      ...Array.from(knownUsers).map(u => `/rps ${u} `),
      "/all", "/clear", "/help", "/users", "/exit", "/flip", "/blink ", "/chat ", "/rps "
    ];
    const hits = completions.filter((c) => c.startsWith(line));
    return [hits.length ? hits : completions, line];
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer: completer
  });

  animationInterval = setInterval(() => {
    if (typingUsers.size > 0 && username) {
      dotCount = (dotCount + 1) % 4; 
      updatePrompt();
    }
  }, 500);

  function updatePrompt() {
    const typers = Array.from(typingUsers.keys());
    let typingMsg = "";
    if (typers.length > 0) {
      const verb = typers.length > 1 ? "están escribiendo" : "escribiendo";
      const typersWithEmoji = typers.map(t => `${getUserEmoji(t)} ${t}`);
      const dots = ".".repeat(dotCount);
      typingMsg = ` (✏️  ${typersWithEmoji.join(", ")} ${verb}${dots})`;
    }
    rl.setPrompt(currentChat ? `[priv:${currentChat}]${typingMsg} > ` : `[all]${typingMsg} > `);
    rl.prompt(true);
  }

  function initChatUI() {
    rl.question("Nombre: ", (name) => {
      username = name.trim() || "Anon";
      console.log(`👋 Bienvenido ${username}`);
      console.log("💡 Escribe /help para ver los comandos.");
      
      const joinPayload = { type: "join", from: username };
      broadcastData(encrypt(JSON.stringify(joinPayload)));

      updatePrompt();
    });
  }

  function processMessage(cipherText) {
    const decrypted = decrypt(cipherText);
    if (!decrypted) return;

    let data;
    try { data = JSON.parse(decrypted); } catch { return; }

    if (data.from && data.from !== username) {
      const isNew = !knownUsers.has(data.from);
      knownUsers.add(data.from);
      lastSeen.set(data.from, Date.now());

      if (isNew && data.type !== "leave") {
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`🟢 [${getUserEmoji(data.from)} ${data.from}] conectado.`);
        updatePrompt();
      }
    }

    if (data.type === "heartbeat" || data.type === "present" || data.type === "join") return;

    if (data.type === "leave") {
      if (knownUsers.has(data.from)) {
        knownUsers.delete(data.from);
        lastSeen.delete(data.from);
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`🔴 [${getUserEmoji(data.from)} ${data.from}] salió del chat.`);
        updatePrompt();
      }
      return;
    }

    if (data.type === "flip") {
      readline.clearLine(process.stdout, 0);
      readline.cursorTo(process.stdout, 0);
      console.log(`🪙  [${getUserEmoji(data.from)} ${data.from}] lanzó moneda: \x1b[1m\x1b[33m${data.result}\x1b[0m!`);
      updatePrompt();
      return;
    }

    if (data.type === "rps_challenge" && data.to === username) {
      incomingRPS.add(data.from);
      readline.clearLine(process.stdout, 0);
      readline.cursorTo(process.stdout, 0);
      console.log(`\n\x1b[5m\x1b[35m🎮 ¡${data.from} te ha retado a Piedra, Papel o Tijera!\x1b[0m`);
      console.log(`👉 Acepta con: /rps ${data.from} <piedra|papel|tijera>\n`);
      updatePrompt();
      return;
    }

    if (data.type === "rps_response" && data.to === username) {
      if (pendingRPS.has(data.from)) {
        const miJugada = pendingRPS.get(data.from).miJugada;
        const suJugada = data.choice;
        pendingRPS.delete(data.from);

        let resultStr = "😐 Es un empate.";
        let win = false;
        if (miJugada === suJugada) { resultStr = "😐 Es un empate."; } 
        else if (
          (miJugada === "piedra" && suJugada === "tijera") ||
          (miJugada === "papel" && suJugada === "piedra") ||
          (miJugada === "tijera" && suJugada === "papel")
        ) { resultStr = "🎉 ¡Tú ganas!"; win = true; } 
        else { resultStr = `💀 ¡Gana ${data.from}!`; }

        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`\n🎮 RESULTADO RPS CONTRA ${data.from}:`);
        console.log(`Tu jugada: ${miJugada} | Su jugada: ${suJugada}`);
        console.log(`${resultStr}\n`);
        
        const theWinner = win ? username : (resultStr === "😐 Es un empate." ? "Nadie" : data.from);
        const broadPld = { type: "message", from: "Sistema", text: `🕹️ RPS Resultado: \x1b[36m${username}\x1b[0m (${miJugada}) vs \x1b[36m${data.from}\x1b[0m (${suJugada}) -> Ganó: \x1b[33m${theWinner}!\x1b[0m` };
        broadcastData(encrypt(JSON.stringify(broadPld)));
        updatePrompt();
      }
      return;
    }

    if (data.type === "typing") {
      if (data.to && data.to !== username) return;
      if (typingUsers.has(data.from)) clearTimeout(typingUsers.get(data.from));

      typingUsers.set(data.from, setTimeout(() => {
        typingUsers.delete(data.from);
        updatePrompt();
      }, 3000));
      updatePrompt();
      return;
    }

    if (typingUsers.has(data.from)) {
      clearTimeout(typingUsers.get(data.from));
      typingUsers.delete(data.from);
    }

    if (!data.text) return; 
    if (data.type === "message" && data.to && data.to !== username) return;

    readline.clearLine(process.stdout, 0);
    readline.cursorTo(process.stdout, 0);
    const senderEmoji = data.from === "Sistema" ? "🖥️" : getUserEmoji(data.from);

    let dTxt = data.blink ? `\x1b[5m${data.text}\x1b[0m` : data.text;
    if (data.to) { console.log(`🔒 [${senderEmoji} ${data.from} → tú]: ${dTxt}`); } 
    else { console.log(`🌍 [${senderEmoji} ${data.from}]: ${dTxt}`); }
    updatePrompt();
  }

  function broadcastData(textPayload) {
    const buffer = Buffer.from(textPayload);
    if (mode === 'cloud') {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(buffer);
      }
    } else {
      socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);
    }
  }

  // == ESTABLECER CONEXION ==
  if (mode === 'cloud') {
    console.log("☁️  Intentando conectar a Cloudflare...");
    socket = new WebSocket(CLOUD_URL);
    socket.on("open", () => {
      console.log("✅ Conectado a Servidor Global Cloudflare!");
      initChatUI();
    });
    socket.on("message", (msg) => {
      processMessage(msg.toString());
    });
    socket.on("error", (e) => console.log("⚠️ Error WS:", e.message));
  } else {
    socket = dgram.createSocket("udp4");
    socket.on("listening", () => {
      socket.setBroadcast(true);
      console.log("📡 Red P2P Local Activa.");
      initChatUI();
    });
    socket.on("message", (msg, rinfo) => {
      if (getLocalIps().includes(rinfo.address)) return;
      processMessage(msg.toString());
    });
    socket.on("error", (e) => console.log("⚠️ Error UDP:", e.message));
    socket.bind(PORT);
  }

  let typingInterval;
  let heartbeatInterval;
  let pruneInterval;
  let isClosing = false;

  function cleanupAndExit() {
    if (isClosing) return;
    isClosing = true;
    
    clearInterval(typingInterval);
    clearInterval(heartbeatInterval);
    clearInterval(pruneInterval);
    clearInterval(animationInterval);

    if (!username) {
      if (mode === 'cloud') {
          if (socket.readyState === WebSocket.OPEN) socket.close();
      } else socket.close();
      rl.close();
      if (onExit) onExit();
      return;
    }

    const lvPayload = encrypt(JSON.stringify({ type: "leave", from: username }));
    broadcastData(lvPayload);
    
    setTimeout(() => {
      if (mode === 'cloud') {
          if (socket.readyState === WebSocket.OPEN) socket.close();
      } else socket.close();
      rl.close();
      if (onExit) onExit();
    }, 200);
  }

  rl.on("line", (line) => {
    if (!username) return;
    const input = line.trim();

    if (input === "/exit") { cleanupAndExit(); return; }
    if (input === "/users") {
      console.log("──────────── 👥 USUARIOS CONECTADOS ────────────");
      const usersArr = Array.from(knownUsers);
      if (usersArr.length === 0) console.log(" 👻 No hay otros usuarios todavía.");
      else usersArr.forEach(u => console.log(`  ${getUserEmoji(u)} ${u}`));
      console.log(`  (Tú) ${getUserEmoji(username)} ${username}`);
      updatePrompt();
      return;
    }
    if (input === "/clear") { console.clear(); updatePrompt(); return; }
    if (input === "/help") {
      console.log("──────────── 💡 COMANDOS DISPONIBLES ────────────");
      console.log(" 💬 /chat <usuario>  → Iniciar chat privado");
      console.log(" 🌍 /all             → Volver al chat público");
      console.log(" 🪙 /flip            → Lanzar una moneda");
      console.log(" 🎮 /rps <usr> <j>   → Retar a Piedra/Papel/Tijera");
      console.log(" 🌟 /blink <msj>     → Enviar msj parpadeante");
      console.log(" ❌ /exit            → Salir al menú");
      updatePrompt();
      return;
    }
    if (input === "/all") { currentChat = ""; console.log("🌍 Chat público"); updatePrompt(); return; }
    if (input.startsWith("/chat ")) { currentChat = input.replace("/chat ", "").trim(); console.log(`🔒 Chat privado con ${currentChat}`); updatePrompt(); return; }
    
    if (input === "/flip") {
      const choices = ["CARA", "ESCUDO"];
      const result = choices[Math.floor(Math.random() * choices.length)];
      console.log(`🪙  Lanzaste la moneda y salió: \x1b[1m\x1b[33m${result}\x1b[0m`);
      broadcastData(encrypt(JSON.stringify({ type: "flip", from: username, result })));
      updatePrompt();
      return;
    }

    if (input.startsWith("/rps ")) {
      const parts = input.split(" ");
      if (parts.length < 3) { console.log("❌ Usa: /rps <usuario> <piedra|papel|tijera>"); updatePrompt(); return; }
      
      const targetUser = parts[1];
      const jugada = parts[2].toLowerCase();
      if (!["piedra", "papel", "tijera"].includes(jugada)) { console.log("❌ piedra, papel o tijera."); updatePrompt(); return; }
      if (targetUser === username) { console.log("❌ No puedes jugar contigo mismo."); updatePrompt(); return; }

      if (incomingRPS.has(targetUser)) {
        incomingRPS.delete(targetUser);
        console.log(`🎮 Respuesta enviada (${jugada})...`);
        broadcastData(encrypt(JSON.stringify({ type: "rps_response", from: username, to: targetUser, choice: jugada })));
      } else {
        pendingRPS.set(targetUser, { miJugada: jugada, time: Date.now() });
        console.log(`🎮 Retaste a ${targetUser} con ${jugada}...`);
        broadcastData(encrypt(JSON.stringify({ type: "rps_challenge", from: username, to: targetUser })));
      }
      updatePrompt();
      return;
    }

    if (input.startsWith("/") && !input.startsWith("/blink ")) {
      console.log("❌ Comando no reconocido.");
      updatePrompt();
      return;
    }

    let textToSend = input;
    let isBlink = false;
    if (input.startsWith("/blink ")) {
      isBlink = true;
      textToSend = input.replace("/blink ", "").trim();
      if (!textToSend) { updatePrompt(); return; }
    } else if (!input) { updatePrompt(); return; }

    broadcastData(encrypt(JSON.stringify({ type: "message", from: username, to: currentChat || null, text: textToSend, blink: isBlink })));

    readline.moveCursor(process.stdout, 0, -1);
    readline.clearLine(process.stdout, 0);

    const myEmoji = getUserEmoji(username);
    let txtView = isBlink ? `\x1b[5m${textToSend}\x1b[0m` : textToSend;

    if (currentChat) { console.log(`🔒 [Tú ${myEmoji} → ${getUserEmoji(currentChat)} ${currentChat}]: ${txtView}`); } 
    else { console.log(`🌍 [Tú ${myEmoji}]: ${txtView}`); }
    updatePrompt();
  });

  let lastTypedLine = "";
  typingInterval = setInterval(() => {
    if (username && rl.line && rl.line !== lastTypedLine && !rl.line.startsWith("/")) {
      broadcastData(encrypt(JSON.stringify({ type: "typing", from: username, to: currentChat || null })));
    }
    lastTypedLine = rl.line || "";
  }, 1500);

  heartbeatInterval = setInterval(() => {
    if (username) {
      broadcastData(encrypt(JSON.stringify({ type: "heartbeat", from: username })));
    }
  }, 3000); // 3 seconds heartbeat for WebSocket liveness

  pruneInterval = setInterval(() => {
    const now = Date.now();
    for (const [user, time] of lastSeen.entries()) {
      if (now - time > 15000) {
        knownUsers.delete(user);
        lastSeen.delete(user);
        incomingRPS.delete(user);
        pendingRPS.delete(user);
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`🔴 [${getUserEmoji(user)} ${user}] se ha desconectado.`);
        updatePrompt();
      }
    }
  }, 5000);
}

module.exports = { startChat };
