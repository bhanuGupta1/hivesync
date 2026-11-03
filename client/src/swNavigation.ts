/**
 * Navigations the service worker must never answer with the cached app shell: the API, in any
 * letter case (Express matches routes case-insensitively), with or without a trailing part.
 */
export const API_PATH = /^\/api(?:[/?#]|$)/i;
