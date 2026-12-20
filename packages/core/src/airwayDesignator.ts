/**
 * Lo que dice la sigla de una aerovía (OACI, Anexo 11, apéndice 1), para filtrar el mapa (N-05)
 * sin pedirle al ATC que clasifique las rutas a mano.
 *
 * La letra básica dice a qué red pertenece la ruta y cómo se navega:
 *
 * - A, B, G, R: red regional, convencional.
 * - L, M, N, P: red regional, RNAV.
 * - H, J, V, W: nacional, convencional.
 * - Q, T, Y, Z: nacional, RNAV.
 *
 * La red regional es la internacional del plan de navegación aérea de la región: la usan los
 * vuelos internacionales, pero no les está reservada. El prefijo U marca el espacio aéreo
 * superior, K la ruta de helicópteros a baja altura y S la supersónica; el sufijo F, G, Y o Z, el
 * tipo de servicio o de viraje. Una sigla que no sigue la norma no se clasifica: se devuelve null
 * en lugar de adivinar.
 */

export type AirwayNetwork = 'regional' | 'national';
export type AirwayNavigation = 'rnav' | 'conventional';

export interface AirwayDesignator {
  readonly network: AirwayNetwork;
  readonly navigation: AirwayNavigation;
  /** Prefijo U: ruta del espacio aéreo superior. */
  readonly upper: boolean;
}

const BASIC_LETTERS: Readonly<Record<string, Omit<AirwayDesignator, 'upper'>>> = {
  A: { network: 'regional', navigation: 'conventional' },
  B: { network: 'regional', navigation: 'conventional' },
  G: { network: 'regional', navigation: 'conventional' },
  R: { network: 'regional', navigation: 'conventional' },
  L: { network: 'regional', navigation: 'rnav' },
  M: { network: 'regional', navigation: 'rnav' },
  N: { network: 'regional', navigation: 'rnav' },
  P: { network: 'regional', navigation: 'rnav' },
  H: { network: 'national', navigation: 'conventional' },
  J: { network: 'national', navigation: 'conventional' },
  V: { network: 'national', navigation: 'conventional' },
  W: { network: 'national', navigation: 'conventional' },
  Q: { network: 'national', navigation: 'rnav' },
  T: { network: 'national', navigation: 'rnav' },
  Y: { network: 'national', navigation: 'rnav' },
  Z: { network: 'national', navigation: 'rnav' },
};

/** Prefijo opcional, letra básica, número de 1 a 999 y sufijo opcional. */
const DESIGNATOR = /^([KUS])?([A-Z])([1-9]\d{0,2})([FGYZ])?$/;

/** Red, navegación y nivel que dice la sigla, o null si no sigue el Anexo 11. */
export function airwayDesignator(ident: string): AirwayDesignator | null {
  const match = DESIGNATOR.exec(ident.trim().toUpperCase());
  if (match === null) return null;
  const basic = BASIC_LETTERS[match[2] as string];
  return basic === undefined ? null : { ...basic, upper: match[1] === 'U' };
}
