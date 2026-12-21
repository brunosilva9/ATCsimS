/** Junta clases de CSS Modules y descarta las que no aplican (`false`, `null` o una clase ausente). */
export function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === 'string' && part !== '').join(' ');
}
