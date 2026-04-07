const dgram = require("dgram");
const readline = require("readline");
const { encrypt, decrypt } = require("../utils/crypto");
const { getLocalIps } = require("../utils/network");
const { getUserEmoji } = require("../utils/emojis");

function startChat(onExit) {
  console.clear();
  const PORT = 41234;
  const BROADCAST_IP = "172.16.41.255"; 
  const socket = dgram.createSocket("udp4");

  let username = "";
  let currentChat = "";
  let knownUsers = new Set();
  let typingUsers = new Map();
  let lastSeen = new Map();

  // Variables para Piedra Papel Tijera (RPS) P2P
  let pendingRPS = new Map(); 
  let incomingRPS = new Set();

  // Para animación de escritura 
  let dotCount = 0;
  let animationInterval;

  function completer(line) {
    const completions = [
      ...Array.from(knownUsers).map(u => `/chat ${u}`),
      ...Array.from(knownUsers).map(u => `/rps ${u} `),
      "/all",
      "/clear",
      "/help",
      "/users",
      "/exit",
      "/flip",
      "/blink ",
      "/chat ",
      "/rps "
    ];
    const hits = completions.filter((c) => c.startsWith(line));
    return [hits.length ? hits : completions, line];
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer: completer
  });

  // Animar los 3 puntos secuenciales (escribiendo. -> .. -> ...)
  animationInterval = setInterval(() => {
    if (typingUsers.size > 0 && username) {
      dotCount = (dotCount + 1) % 4; // 0, 1, 2, 3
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

  socket.on("listening", () => {
    socket.setBroadcast(true);
    console.log("🚀 Chat UDP seguro iniciado");

    rl.question("Nombre: ", (name) => {
      username = name.trim() || "Anon";
      console.log(`👋 Bienvenido ${username}`);
      console.log("💡 Escribe /help para ver la lista de comandos.");
      
      const joinPayload = { type: "join", from: username };
      const encrypted = encrypt(JSON.stringify(joinPayload));
      const buffer = Buffer.from(encrypted);
      socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);

      updatePrompt();
    });
  });

  socket.on("message", (msg, rinfo) => {
    if (getLocalIps().includes(rinfo.address)) return;

    const decrypted = decrypt(msg.toString());
    if (!decrypted) return;

    let data;
    try {
      data = JSON.parse(decrypted);
    } catch {
      return;
    }

    if (data.from && data.from !== username) {
      const isNew = !knownUsers.has(data.from);
      knownUsers.add(data.from);
      lastSeen.set(data.from, Date.now());

      if (isNew && data.type !== "leave") {
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`🟢 [${getUserEmoji(data.from)} ${data.from}] se ha unido al chat.`);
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
        console.log(`🔴 [${getUserEmoji(data.from)} ${data.from}] ha salido del chat.`);
        updatePrompt();
      }
      return;
    }

    // Comandos visuales globales
    if (data.type === "flip") {
      readline.clearLine(process.stdout, 0);
      readline.cursorTo(process.stdout, 0);
      console.log(`🪙  [${getUserEmoji(data.from)} ${data.from}] lanzó una moneda y salió: \x1b[1m\x1b[33m${data.result}\x1b[0m!`);
      updatePrompt();
      return;
    }

    // ---- Lógica Descentralizada RPS ----
    if (data.type === "rps_challenge") {
      if (data.to !== username) return; // ignore si no es para mí
      incomingRPS.add(data.from); // registro quién me reta
      readline.clearLine(process.stdout, 0);
      readline.cursorTo(process.stdout, 0);
      console.log(`\n\x1b[5m\x1b[35m🎮 ¡${data.from} te ha retado a Piedra, Papel o Tijera!\x1b[0m`);
      console.log(`👉 Escribe para aceptar: /rps ${data.from} <piedra|papel|tijera>\n`);
      updatePrompt();
      return;
    }

    if (data.type === "rps_response") {
      if (data.to !== username) return;
      if (pendingRPS.has(data.from)) {
        const miJugada = pendingRPS.get(data.from).miJugada;
        const suJugada = data.choice;
        pendingRPS.delete(data.from);

        let resultStr = "😐 Es un empate.";
        let win = false;
        if (miJugada === suJugada) {
          resultStr = "😐 Es un empate.";
        } else if (
          (miJugada === "piedra" && suJugada === "tijera") ||
          (miJugada === "papel" && suJugada === "piedra") ||
          (miJugada === "tijera" && suJugada === "papel")
        ) {
          resultStr = "🎉 ¡Tú ganas!";
          win = true;
        } else {
          resultStr = `💀 ¡Gana ${data.from}!`;
        }

        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`\n🎮 RESULTADO RPS CONTRA ${data.from}:`);
        console.log(`Tu jugada: ${miJugada} | Su jugada: ${suJugada}`);
        console.log(`${resultStr}\n`);
        
        // El retador transmite el resultado a la sala entera (Opcional pero genial)
        const theWinner = win ? username : (resultStr === "😐 Es un empate." ? "Nadie" : data.from);
        const broadcastPayload = {
          from: "Sistema",
          type: "message",
          text: `🕹️ RPS Resultado: \x1b[36m${username}\x1b[0m (${miJugada}) vs \x1b[36m${data.from}\x1b[0m (${suJugada}) -> Ganó: \x1b[33m${theWinner}!\x1b[0m`
        };
        const encryptBroad = encrypt(JSON.stringify(broadcastPayload));
        socket.send(Buffer.from(encryptBroad), 0, Buffer.from(encryptBroad).length, PORT, BROADCAST_IP);
        
        updatePrompt();
      }
      return;
    }

    if (data.type === "typing") {
      if (data.to && data.to !== username) return; // ignoramos typing privados que no son a mi
      if (typingUsers.has(data.from)) clearTimeout(typingUsers.get(data.from));

      typingUsers.set(data.from, setTimeout(() => {
        typingUsers.delete(data.from);
        updatePrompt();
      }, 3000));
      updatePrompt();
      return;
    }

    // Borramos a alguien de "typing" inmediatamente si nos manda un mensaje escrito
    if (typingUsers.has(data.from)) {
      clearTimeout(typingUsers.get(data.from));
      typingUsers.delete(data.from);
    }

    if (!data.text) return; // Mensajes sin texto son droppeados
    if (data.type === "message" && data.to && data.to !== username) return;

    readline.clearLine(process.stdout, 0);
    readline.cursorTo(process.stdout, 0);
    const senderEmoji = data.from === "Sistema" ? "🖥️" : getUserEmoji(data.from);

    // Parpadeo (Blink ANSI)
    let displayText = data.text;
    if (data.blink) {
      displayText = `\x1b[5m${data.text}\x1b[0m`;
    }

    if (data.to) {
      console.log(`🔒 [${senderEmoji} ${data.from} → tú]: ${displayText}`);
    } else {
      console.log(`🌍 [${senderEmoji} ${data.from}]: ${displayText}`);
    }
    updatePrompt();
  });

  socket.on("error", (err) => {
    console.log("\n⚠️ Error de socket (ignorado):", err.message);
  });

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
      socket.close();
      rl.close();
      if (onExit) onExit();
      return;
    }

    const leavePayload = { type: "leave", from: username };
    const encrypted = encrypt(JSON.stringify(leavePayload));
    const buffer = Buffer.from(encrypted);
    
    socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);
    socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP, () => {
      setTimeout(() => {
        socket.close();
        rl.close();
        if (onExit) onExit();
      }, 100);
    });
  }

  rl.on("line", (line) => {
    if (!username) return;
    const input = line.trim();

    if (input === "/exit") {
      cleanupAndExit();
      return;
    }

    if (input === "/users") {
      console.log("──────────── 👥 USUARIOS CONECTADOS ────────────");
      const usersArr = Array.from(knownUsers);
      if (usersArr.length === 0) {
        console.log(" 👻 No hay otros usuarios conocidos todavía.");
      } else {
        usersArr.forEach(u => console.log(`  ${getUserEmoji(u)} ${u}`));
      }
      console.log(`  (Tú) ${getUserEmoji(username)} ${username}`);
      console.log("────────────────────────────────────────────────");
      updatePrompt();
      return;
    }

    if (input === "/clear") {
      console.clear();
      updatePrompt();
      return;
    }

    if (input === "/help") {
      console.log("──────────── 💡 COMANDOS DISPONIBLES ────────────");
      console.log(" 💬 /chat <usuario>  → Iniciar chat privado");
      console.log(" 🌍 /all             → Volver al chat público");
      console.log(" 👥 /users           → Ver usuarios conectados");
      console.log(" 🪙 /flip            → Lanzar una moneda (Cara o Escudo)");
      console.log(" 🎮 /rps <usr> <j>   → Retar a alguien (Ej. /rps Pepe piedra)");
      console.log(" 🌟 /blink <msj>     → Enviar mensaje con texto parpadeante");
      console.log(" 🧹 /clear           → Limpiar la pantalla");
      console.log(" ❌ /exit            → Salir al menú principal");
      console.log(" ℹ️  /help           → Mostrar esta ayuda");
      console.log("────────────────────────────────────────────────");
      updatePrompt();
      return;
    }

    if (input === "/all") {
      currentChat = "";
      console.log("🌍 Chat público");
      updatePrompt();
      return;
    }

    if (input.startsWith("/chat ")) {
      currentChat = input.replace("/chat ", "").trim();
      console.log(`🔒 Chat privado con ${currentChat}`);
      updatePrompt();
      return;
    }

    // 🪙 Moneda
    if (input === "/flip") {
      const choices = ["CARA", "ESCUDO"];
      const result = choices[Math.floor(Math.random() * choices.length)];
      console.log(`🪙  Lanzaste la moneda y salió: \x1b[1m\x1b[33m${result}\x1b[0m`);
      
      const payload = { type: "flip", from: username, result: result };
      const encrypted = encrypt(JSON.stringify(payload));
      socket.send(Buffer.from(encrypted), 0, Buffer.from(encrypted).length, PORT, BROADCAST_IP);
      
      updatePrompt();
      return;
    }

    // 🎮 RPS P2P Logic
    if (input.startsWith("/rps ")) {
      const parts = input.split(" ");
      if (parts.length < 3) {
        console.log("❌ Formato: /rps <usuario> <piedra|papel|tijera>");
        updatePrompt();
        return;
      }
      
      const targetUser = parts[1];
      const jugada = parts[2].toLowerCase();

      if (!["piedra", "papel", "tijera"].includes(jugada)) {
        console.log("❌ Jugada inválida. Intenta con: piedra, papel o tijera.");
        updatePrompt();
        return;
      }
      
      if (targetUser === username) {
        console.log("❌ No puedes jugar contigo mismo.");
        updatePrompt();
        return;
      }

      if (incomingRPS.has(targetUser)) {
        // Somos los retados y estamos respondiendo 
        incomingRPS.delete(targetUser);
        console.log(`🎮 Enviaste tu respuesta (${jugada}) a ${targetUser}. Esperando resultados...`);
        const responsePayload = {
          type: "rps_response",
          from: username,
          to: targetUser,
          choice: jugada
        };
        const encryptRes = encrypt(JSON.stringify(responsePayload));
        socket.send(Buffer.from(encryptRes), 0, Buffer.from(encryptRes).length, PORT, BROADCAST_IP);
      } else {
        // Somos los que Inician el Reto
        pendingRPS.set(targetUser, { miJugada: jugada, time: Date.now() });
        console.log(`🎮 Retaste a ${targetUser}. Elegiste ${jugada}. Esperando que acepte...`);
        const challPayload = {
          type: "rps_challenge",
          from: username,
          to: targetUser
        };
        const encryptChall = encrypt(JSON.stringify(challPayload));
        socket.send(Buffer.from(encryptChall), 0, Buffer.from(encryptChall).length, PORT, BROADCAST_IP);
      }
      
      updatePrompt();
      return;
    }

    if (input.startsWith("/")) {
      if (!input.startsWith("/blink ")) {
        console.log("❌ Comando no reconocido.");
        console.log("💡 Escribe /help para ver los comandos válidos.");
        updatePrompt();
        return;
      }
    }

    let textToSend = input;
    let isBlink = false;

    if (input.startsWith("/blink ")) {
      isBlink = true;
      textToSend = input.replace("/blink ", "").trim();
      if (!textToSend) {
         updatePrompt();
         return;
      }
    } else if (!input) {
      updatePrompt();
      return;
    }

    const payload = {
      type: "message",
      from: username,
      to: currentChat || null,
      text: textToSend,
      blink: isBlink
    };

    const encrypted = encrypt(JSON.stringify(payload));
    const buffer = Buffer.from(encrypted);
    socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);

    readline.moveCursor(process.stdout, 0, -1);
    readline.clearLine(process.stdout, 0);

    const myEmoji = getUserEmoji(username);
    let myDisplayText = textToSend;
    if (isBlink) myDisplayText = `\x1b[5m${textToSend}\x1b[0m`;

    if (currentChat) {
      console.log(`🔒 [Tú ${myEmoji} → ${getUserEmoji(currentChat)} ${currentChat}]: ${myDisplayText}`);
    } else {
      console.log(`🌍 [Tú ${myEmoji}]: ${myDisplayText}`);
    }
    updatePrompt();
  });

  let lastTypedLine = "";
  typingInterval = setInterval(() => {
    if (username && rl.line && rl.line !== lastTypedLine && !rl.line.startsWith("/")) {
      const payload = {
        type: "typing",
        from: username,
        to: currentChat || null
      };
      const encrypted = encrypt(JSON.stringify(payload));
      const buffer = Buffer.from(encrypted);
      socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);
    }
    lastTypedLine = rl.line || "";
  }, 1500);

  heartbeatInterval = setInterval(() => {
    if (username) {
      const payload = { type: "heartbeat", from: username };
      const encrypted = encrypt(JSON.stringify(payload));
      const buffer = Buffer.from(encrypted);
      socket.send(buffer, 0, buffer.length, PORT, BROADCAST_IP);
    }
  }, 5000);

  pruneInterval = setInterval(() => {
    const now = Date.now();
    for (const [user, time] of lastSeen.entries()) {
      if (now - time > 15000) {
        knownUsers.delete(user);
        lastSeen.delete(user);
        
        // Remove from RPS logs if they disconnect
        incomingRPS.delete(user);
        pendingRPS.delete(user);

        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(`🔴 [${getUserEmoji(user)} ${user}] se ha desconectado.`);
        updatePrompt();
      }
    }
  }, 5000);

  socket.bind(PORT);
}

module.exports = { startChat };
