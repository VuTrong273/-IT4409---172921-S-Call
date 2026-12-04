export const usernamePattern = '[A-Za-z0-9_.]{3,30}';
const usernameRegex = new RegExp(`^${usernamePattern}$`);
const emailRegex = /^[^\s@]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;

export function isValidUsername(username) {
  return usernameRegex.test(username);
}

export function isValidAccountIdentifier(value) {
  const identifier = value.trim();
  return identifier.includes('@') ? identifier.length <= 254 && emailRegex.test(identifier) : isValidUsername(identifier);
}

export function isValidNewPassword(password) {
  return /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/.test(password);
}
