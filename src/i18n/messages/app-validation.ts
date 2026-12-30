import { defineMessages } from "../define.ts";

const ptBR = {
  nameError: "Informe seu nome (mínimo 2 caracteres).",
  emailError: "Informe um e-mail válido.",
  passwordWeak: "A senha deve ter no mínimo 8 caracteres, com letra, número e caractere especial.",
  passwordLong: "A senha pode ter no máximo 72 bytes (letras acentuadas e emojis contam mais).",
  loginPasswordEmpty: "Informe sua senha.",
};

export const validationMessages = defineMessages(ptBR, {
  "en-US": {
    nameError: "Enter your name (at least 2 characters).",
    emailError: "Enter a valid email.",
    passwordWeak:
      "The password must have at least 8 characters, with a letter, a number and a special character.",
    passwordLong:
      "The password can have at most 72 bytes (accented letters and emojis count for more).",
    loginPasswordEmpty: "Enter your password.",
  },
  "es-ES": {
    nameError: "Escribe tu nombre (mínimo 2 caracteres).",
    emailError: "Escribe un correo electrónico válido.",
    passwordWeak:
      "La contraseña debe tener al menos 8 caracteres, con una letra, un número y un carácter especial.",
    passwordLong:
      "La contraseña puede tener como máximo 72 bytes (las letras acentuadas y los emojis cuentan más).",
    loginPasswordEmpty: "Escribe tu contraseña.",
  },
});
