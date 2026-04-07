const CryptoJS = require("crypto-js");
const SECRET_KEY = new Date().toISOString().slice(0, 10);

function encrypt(text) {
  return CryptoJS.AES.encrypt(text, SECRET_KEY).toString();
}

function decrypt(cipher) {
  try {
    const bytes = CryptoJS.AES.decrypt(cipher, SECRET_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  } catch {
    return null;
  }
}

module.exports = { encrypt, decrypt };
