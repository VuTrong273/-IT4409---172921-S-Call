export const phonePattern = /^\+?[0-9]{8,15}$/;
export const normalizePhone = (value) => value.replace(/[\s.()-]/g, '');
