import { defineMessages } from "../define.ts";

const ptBR = {
  loginError: "E-mail ou senha incorretos.",
  signupError: "Não foi possível criar a conta. Verifique os dados e tente novamente.",
  rateLimit: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  serviceError: "Serviço indisponível no momento. Tente novamente em instantes.",
  passwordWeak: "A senha deve ter no mínimo 8 caracteres, com letra, número e caractere especial.",
  noSession: "Conta criada, mas não foi possível iniciar a sessão. Entre pela tela de login.",
  profileCurrentPasswordRequired: "Informe a senha atual para alterar e-mail ou senha.",
  profileCurrentPasswordWrong: "Senha atual incorreta.",
  profileError: "Não foi possível atualizar o perfil. Tente novamente.",
  notSignedIn: "Sessão expirada. Entre novamente.",
  passwordSameAsCurrent: "A nova senha deve ser diferente da atual.",
  emailInUse: "Este e-mail já está em uso.",
  profileUpdatedConfirmEmail:
    "Perfil atualizado. Confirme a mudança de e-mail pelo link enviado ao novo endereço.",
  profileUpdated: "Perfil atualizado.",
};

export const authActionMessages = defineMessages(ptBR, {
  "en-US": {
    loginError: "Incorrect email or password.",
    signupError: "Couldn't create the account. Check your details and try again.",
    rateLimit: "Too many attempts. Wait a few minutes and try again.",
    serviceError: "Service unavailable right now. Try again in a moment.",
    passwordWeak:
      "The password must have at least 8 characters, with a letter, a number and a special character.",
    noSession: "Account created, but we couldn't start your session. Sign in from the login screen.",
    profileCurrentPasswordRequired: "Enter your current password to change your email or password.",
    profileCurrentPasswordWrong: "Current password is incorrect.",
    profileError: "Couldn't update your profile. Try again.",
    notSignedIn: "Your session has expired. Sign in again.",
    passwordSameAsCurrent: "The new password must be different from the current one.",
    emailInUse: "This email is already in use.",
    profileUpdatedConfirmEmail:
      "Profile updated. Confirm the email change using the link sent to the new address.",
    profileUpdated: "Profile updated.",
  },
  "es-ES": {
    loginError: "Correo electrónico o contraseña incorrectos.",
    signupError: "No se pudo crear la cuenta. Revisa los datos e inténtalo de nuevo.",
    rateLimit: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    serviceError: "Servicio no disponible en este momento. Inténtalo de nuevo en unos instantes.",
    passwordWeak:
      "La contraseña debe tener al menos 8 caracteres, con una letra, un número y un carácter especial.",
    noSession:
      "Cuenta creada, pero no se pudo iniciar la sesión. Inicia sesión desde la pantalla de acceso.",
    profileCurrentPasswordRequired:
      "Escribe tu contraseña actual para cambiar el correo o la contraseña.",
    profileCurrentPasswordWrong: "La contraseña actual es incorrecta.",
    profileError: "No se pudo actualizar el perfil. Inténtalo de nuevo.",
    notSignedIn: "La sesión ha caducado. Inicia sesión de nuevo.",
    passwordSameAsCurrent: "La nueva contraseña debe ser distinta de la actual.",
    emailInUse: "Este correo electrónico ya está en uso.",
    profileUpdatedConfirmEmail:
      "Perfil actualizado. Confirma el cambio de correo con el enlace enviado a la nueva dirección.",
    profileUpdated: "Perfil actualizado.",
  },
});
