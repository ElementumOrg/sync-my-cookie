function getHostname(url: string): string {
  try {
    const { protocol, hostname } = new URL(url);
    // Browser and extension pages have a hostname too, but are not websites.
    return protocol === 'http:' || protocol === 'https:' ? hostname : '';
  } catch (e) {
    return '';
  }
}

export function getDomain(url: string): string {
  const hostname = getHostname(url);
  const lastDot = hostname.lastIndexOf('.');
  const nextDot = hostname.lastIndexOf('.', lastDot - 1);
  if (nextDot !== -1) {
    return hostname.substr(nextDot + 1);
  } else {
    return hostname;
  }
}

export function move2Front(array: string[], ele: string): string[] {
  let result = [...array];
  result = result.filter((e) => e !== ele);
  if (result.length < array.length) {
    result.unshift(ele);
  }
  return result;
}
