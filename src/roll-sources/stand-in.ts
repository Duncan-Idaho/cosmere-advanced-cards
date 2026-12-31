/** Une action jetée par un personnage, mais jouée d'ailleurs : le jeton d'où se mesurent la portée et les états. */
const tokens = new WeakMap<object, string>();

export const rollFrom = (item: object, token: string): void => void tokens.set(item, token);

export const standInOf = (item: object | null | undefined): string | undefined =>
  item ? tokens.get(item) : undefined;
