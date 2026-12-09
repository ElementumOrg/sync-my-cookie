export function autoKey(domain: string, direction: 'push' | 'merge') {
  return `__AUTO_${direction.toUpperCase()}_${domain}__`;
}

export const AUTO_CONFIG_KEY = '__AUTO_CONFIG__';
export const PROVIDER_KEY = '__PROVIDER__';
