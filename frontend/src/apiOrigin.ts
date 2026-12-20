// Only a root HTTP API in Mumbai can be configured. No credentials, paths or queries.
export function validApiOrigin(value: string) {
  return value === '' || /^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com\/?$/.test(value)
}
