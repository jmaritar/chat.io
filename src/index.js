const readline = require("readline");
const { startChat } = require("./chat/index.js");
const { startRPS } = require("./games/rps.js");

function showMenu() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  console.clear();
  console.log("=====================================");
  console.log("   🚀 MULTI-HERRAMIENTA CLI 🚀");
  console.log("=====================================");
  console.log("1. Entrar al Chat P2P");
  console.log("2. Jugar Piedra, Papel o Tijera");
  console.log("3. Salir");
  console.log("=====================================");
  
  rl.question("Elige una opción: ", (opcion) => {
    const choice = opcion.trim();
    rl.close(); // Cerramos esta instancia para que las apps usen las suyas
    
    switch(choice) {
      case "1":
        startChat(showMenu);
        break;
      case "2":
        startRPS(showMenu);
        break;
      case "3":
        console.log("👋 ¡Hasta luego!");
        process.exit(0);
        break;
      default:
        console.log("❌ Opción inválida.");
        setTimeout(showMenu, 1000);
        break; // retry
    }
  });
}

// Iniciar aplicación
showMenu();
