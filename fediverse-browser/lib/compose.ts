import { LIMITS, type Network } from './types';

/**
 * v1 rule: one text for every target. Only when the text runs past a
 * network's limit does that network get its own version to trim.
 */
export function needsOwnVersion(text: string, network: Network): boolean {
  return [...text].length > LIMITS[network];
}

export function charsLeft(text: string, network: Network): number {
  return LIMITS[network] - [...text].length;
}
