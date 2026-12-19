const NAME_KEY = 'cointable.name.v1';

export function readName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name.slice(0, 16));
  } catch {
    /* ignore */
  }
}
