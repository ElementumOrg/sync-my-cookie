/** The server refused the access token: expired, revoked or for another server. */
export class TokenRejectedError extends Error {
  public name = 'TokenRejectedError';
}
