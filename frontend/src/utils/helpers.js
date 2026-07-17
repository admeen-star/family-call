export const cleanName = (name) => {
  return name.trim().replace(/\s+/g, " ");
};

export const isValidName = (name) => {
  if (!name) return false;

  return cleanName(name).length > 0;
};