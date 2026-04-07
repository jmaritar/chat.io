const readline = require("readline");

function startRPS(onExit) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  console.clear();
  console.log("=====================================");
  console.log("   🎮 PIEDRA, PAPEL O TIJERA 🎮");
  console.log("=====================================");
  console.log("Escribe 'piedra', 'papel' o 'tijera' para jugar.");
  console.log("Escribe 'salir' para volver al menú principal.");
  console.log("=====================================");

  const options = ["piedra", "papel", "tijera"];

  function play() {
    rl.question("\nTu jugada: ", (answer) => {
      const userChoice = answer.trim().toLowerCase();
      
      if (userChoice === "salir" || userChoice === "/exit") {
        rl.close();
        if (onExit) onExit();
        return;
      }

      if (!options.includes(userChoice)) {
        console.log("❌ Opción inválida. Usa: piedra, papel, tijera o salir.");
        return play();
      }

      const botChoice = options[Math.floor(Math.random() * options.length)];
      console.log(`🤖 La IA eligió: ${botChoice}`);

      if (userChoice === botChoice) {
        console.log("😐 ¡Es un empate!");
      } else if (
        (userChoice === "piedra" && botChoice === "tijera") ||
        (userChoice === "papel" && botChoice === "piedra") ||
        (userChoice === "tijera" && botChoice === "papel")
      ) {
        console.log("🎉 ¡Ganaste!");
      } else {
        console.log("💀 ¡Perdiste!");
      }

      play();
    });
  }

  play();
}

module.exports = { startRPS };
