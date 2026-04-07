const os = require("os");

function getLocalIps() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((iface) => iface.family === "IPv4")
    .map((iface) => iface.address);
}

module.exports = { getLocalIps };
