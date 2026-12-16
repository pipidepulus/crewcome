export function buildJobsiteGeocodeQuery(
  address: string,
  zipCode: string,
  stateCode: string,
): string {
  return [address.trim(), zipCode.trim(), stateCode.trim().toUpperCase()]
    .filter(Boolean)
    .join(" ");
}
